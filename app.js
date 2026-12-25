/* INSTELEC · App del técnico — 1 entrar · 2 Mi trabajo · 3 ficha · 4 hacer parte */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var DEMO = /[?&]demo=1/.test(location.search);
  var auth = null, usuario = null, datos = null, refrescando = false;
  var pestana = leer('mt_pestana') || 'avisos';
  var PREG_DEF = ['¿Funciona bien y la has probado varias veces?', '¿Estás seguro de que no volverá a fallar por lo mismo?',
    '¿Has terminado todo lo que tenías que hacer en este trabajo?', '¿Queda todo como el cliente espera?', '¿Te irías tranquilo si esta puerta fuera la de tu casa?'];
  var TOMA_ACT = null, tGuardarT = null, FUERA = '';
  var PARTES = {}, colaPend = [], PARTE_ACT = null, enviando = false, tGuardar = null, DBP = null;

  function leer(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function guardar(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function borrar(k) { try { localStorage.removeItem(k); } catch (e) {} }

  function vista(id) {
    document.querySelectorAll('.vista').forEach(function (v) { v.classList.toggle('activa', v.id === id); });
  }
  function flot(txt) {
    var f = $('aviso-flot'); f.textContent = txt; f.hidden = false;
    clearTimeout(flot.t); flot.t = setTimeout(function () { f.hidden = true; }, 3200);
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function hora(ts) { var d = new Date(ts); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }

  // ---------- Arranque ----------
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
  $('m-version').textContent = 'Versión ' + (window.APP_VERSION || '');

  prepararFicha();
  if (DEMO) { arrancarDemo(); return; }

  try {
    firebase.initializeApp(window.FIREBASE_CONFIG);
    auth = firebase.auth();
    auth.languageCode = 'es';
    auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(function () {});
  } catch (e) {
    // Sin conexión la primera vez: no se ha podido cargar Firebase
    vista('v-login'); mostrarError('No hay conexión. La primera vez hace falta cobertura para entrar.'); return;
  }

  auth.onAuthStateChanged(function (u) {
    usuario = u;
    if (!u) { datos = null; vista('v-login'); return; }
    var c = leer('mt_datos_' + u.uid);
    datos = c ? JSON.parse(c) : null;
    vista('v-trabajo');
    $('t-hola').textContent = datos && datos.tecnico ? 'Hola, ' + datos.tecnico.nombre : u.email;
    pintar();
    cargarPartes().then(function () { pintar(); enviarCola(); refrescar(); });
  });

  // ---------- 1 · Entrar ----------
  function mostrarError(txt, ok) { var e = $('l-error'); e.textContent = txt; e.hidden = !txt; e.classList.toggle('ok', !!ok); }
  function textoError(code) {
    return ({
      'auth/invalid-credential': 'Correo o contraseña incorrectos.',
      'auth/wrong-password': 'Correo o contraseña incorrectos.',
      'auth/user-not-found': 'Correo o contraseña incorrectos.',
      'auth/invalid-email': 'El correo no es válido.',
      'auth/user-disabled': 'Este usuario está desactivado. Habla con la oficina.',
      'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos y vuelve a probar.',
      'auth/network-request-failed': 'No hay conexión. Para entrar la primera vez hace falta cobertura.'
    })[code] || 'No se ha podido entrar. Vuelve a probar.';
  }
  $('f-login').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var b = $('l-entrar'); b.disabled = true; b.textContent = 'Entrando…'; mostrarError('');
    auth.signInWithEmailAndPassword($('l-correo').value.trim(), $('l-clave').value)
      .catch(function (e) { mostrarError(textoError(e.code)); })
      .then(function () { b.disabled = false; b.textContent = 'ENTRAR'; });
  });
  $('l-ver').addEventListener('click', function () {
    var i = $('l-clave'), v = i.type === 'password'; i.type = v ? 'text' : 'password'; this.textContent = v ? 'Ocultar' : 'Ver';
  });
  $('l-olvido').addEventListener('click', function () {
    var correo = $('l-correo').value.trim();
    if (!correo) { mostrarError('Escribe tu correo arriba y vuelve a pulsar «¿Has olvidado la contraseña?».'); return; }
    auth.sendPasswordResetEmail(correo)
      .then(function () { mostrarError('Si el correo está dado de alta, te hemos enviado un enlace para crear una contraseña nueva.', true); })
      .catch(function (e) { mostrarError(e.code === 'auth/network-request-failed' ? textoError(e.code) : 'Si el correo está dado de alta, te hemos enviado un enlace para crear una contraseña nueva.', e.code !== 'auth/network-request-failed'); });
  });

  // ---------- 2 · Mi trabajo ----------
  function estado(txt, sin) { var e = $('t-estado'); e.textContent = txt; e.classList.toggle('sin', !!sin); }

  function refrescar() {
    if (refrescando || !usuario) return;
    enviarCola();
    if (!window.API_URL) { estado(datos ? 'Datos guardados de las ' + hora(datos._ts) : 'La conexión con la oficina se activará en breve.', true); return; }
    if (!navigator.onLine) { estado(datos ? 'Sin cobertura · datos de las ' + hora(datos._ts) : 'Sin cobertura', true); return; }
    refrescando = true; estado('Actualizando…');
    usuario.getIdToken()
      .then(function (token) {
        return fetch(window.API_URL, { method: 'POST', body: JSON.stringify({ idToken: token, accion: 'miTrabajo' }) });
      })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (!r.ok && r.fueraHorario) { FUERA = r.error; estado(r.error, true); pintar(); return; }
        if (!r.ok) throw new Error(r.error || 'Error');
        FUERA = '';
        r._ts = Date.now();
        datos = r; guardar('mt_datos_' + usuario.uid, JSON.stringify(r));
        $('t-hola').textContent = 'Hola, ' + r.tecnico.nombre;
        estado('Actualizado a las ' + hora(r._ts));
        pintar();
      })
      .catch(function (e) {
        var m = String(e && e.message || '');
        if (/no autorizado|desactivado/i.test(m)) { estado(m, true); pintar(); return; }
        estado(datos ? 'Sin conexión con la oficina · datos de las ' + hora(datos._ts) : 'No se ha podido conectar con la oficina.', true);
      })
      .then(function () { refrescando = false; });
  }

  function tarjeta(it) {
    var hecho = it.hecho;
    var h = '<button class="tarjeta' + (hecho ? ' hecho' : '') + '" data-id="' + esc(it.id) + '">';
    if (it.fecha) h += '<span class="fecha">' + esc(it.fecha) + '</span>';
    h += '<div class="edif">' + esc(it.cliente || 'Sin cliente') + '</div>';
    h += '<div class="puerta">' + esc(it.puerta || '') + (it.poblacion ? ' · ' + esc(it.poblacion) : '') + '</div>';
    h += '<div class="meta">';
    if (it.urgente && !hecho) h += '<span class="chip urg">URGENTE</span>';
    if (pestana === 'todo') h += '<span class="chip tipo">' + (it.clase === 'mant' ? 'Mantenimiento' : 'Aviso') + '</span>';
    if (it.ruta) h += '<span class="chip">Ruta: ' + esc(it.ruta) + '</span>';
    if (it.vencido) h += '<span class="chip">Tocaba el ' + esc(it.vencido) + '</span>';
    if (!hecho && it.clase === 'mant' && it.ficha && it.ficha.checklist) h += '<span class="chip chk">☑ Checklist</span>';
    if (!hecho && it.ficha && it.ficha.toma && !tomaHecha(it)) h += '<span class="chip toma">📋 Toma de datos</span>';
    if (!hecho) h += chipLlamar(it);
    h += '</div>';
    if (it.motivo && !hecho) h += '<div class="motivo">' + esc(it.motivo) + '</div>';
    if (hecho) h += '<div class="estado-h">Hecho hoy · ' + esc(it.estadoTxt || 'enviado a la oficina') + '</div>';
    return h.replace('<button class="tarjeta', '<button class="tarjeta' + (!hecho && citaPronto(it) ? ' cita' : '')) + '</button>';
  }

  function pintar() {
    var L = $('t-lista');
    document.querySelectorAll('#t-pestanas button').forEach(function (b) { b.classList.toggle('on', b.dataset.p === pestana); });
    if (FUERA) { L.innerHTML = '<div class="vacio">🕒 ' + esc(FUERA) + (colaPend.length ? '<br><br>Lo que tienes guardado se enviará igualmente.' : '') + '</div>'; return; }
    if (!datos) { L.innerHTML = '<div class="vacio">' + (window.API_URL ? 'Cargando tu trabajo…' : 'Aquí verás tus avisos y mantenimientos.') + '</div>'; $('n-avisos').textContent = ''; $('n-mant').textContent = ''; return; }
    var av = (datos.avisos || []).map(function (x) { x.clase = 'aviso'; return marcarLocal(x); });
    var mt = (datos.mantenimientos || []).map(function (x) { x.clase = 'mant'; return marcarLocal(x); });
    var pend = function (a) { return a.filter(function (x) { return !x.hecho; }); };
    $('n-avisos').textContent = '(' + pend(av).length + ')';
    $('n-mant').textContent = '(' + pend(mt).length + ')';
    var lista = pestana === 'avisos' ? av : pestana === 'mant' ? mt : av.concat(mt);
    var p = pend(lista), hechos = lista.filter(function (x) { return x.hecho; });
    p.sort(function (a, b) { return grupoOrden(a) - grupoOrden(b) || String(a.orden || '').localeCompare(String(b.orden || '')); });
    var h = datos.demo ? '<div class="demo">Datos de ejemplo: así se verá la pantalla.</div>' : '';
    var nCola = colaPend.length;
    if (nCola) h += '<div class="cola-aviso">' + nCola + (nCola === 1 ? ' envío guardado' : ' envíos guardados') + ' en el dispositivo · se enviarán solos en cuanto haya cobertura.</div>';
    var porLlamar = p.filter(function (x) { return grupoOrden(x) === 2; }).length;
    if (porLlamar) h += '<div class="grupo llam">📞 ' + porLlamar + ' por llamar antes de ir</div>';
    if (!p.length && !hechos.length) h += '<div class="vacio">' + (pestana === 'mant' ? 'No tienes mantenimientos vencidos.' : pestana === 'avisos' ? 'No tienes avisos pendientes.' : 'No tienes trabajo pendiente.') + '</div>';
    else if (!p.length) h += '<div class="vacio">Todo hecho. ¡Buen trabajo!</div>';
    h += p.map(tarjeta).join('');
    if (hechos.length) h += '<div class="grupo">Hecho hoy</div>' + hechos.map(tarjeta).join('');
    L.innerHTML = h;
  }

  $('t-pestanas').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    pestana = b.dataset.p; guardar('mt_pestana', pestana); pintar(); window.scrollTo(0, 0);
  });
  $('t-lista').addEventListener('click', function (e) {
    var t = e.target.closest('.tarjeta'); if (t) abrirFicha(t.dataset.id);
  });
  $('t-menu').addEventListener('click', function (e) { e.stopPropagation(); $('t-menu-caja').hidden = !$('t-menu-caja').hidden; });
  document.addEventListener('click', function () { $('t-menu-caja').hidden = true; });
  $('m-actualizar').addEventListener('click', function () { refrescar(); });
  $('m-salir').addEventListener('click', function () {
    if (!confirm('¿Cerrar sesión? Tendrás que volver a poner tu contraseña.')) return;
    if (usuario) borrar('mt_datos_' + usuario.uid);
    auth.signOut();
  });
  window.addEventListener('online', refrescar);
  window.addEventListener('offline', function () { estado(datos ? 'Sin cobertura · datos de las ' + hora(datos._ts) : 'Sin cobertura', true); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refrescar(); });
  setInterval(function () { if (!document.hidden) refrescar(); }, 5 * 60 * 1000);


  // ---------- 3 · Ficha del aviso ----------
  var fichaActual = null;
  function buscarItem(id) {
    if (!datos) return null;
    var todos = (datos.avisos || []).map(function (x) { x.clase = 'aviso'; return x; })
      .concat((datos.mantenimientos || []).map(function (x) { x.clase = 'mant'; return x; }));
    return todos.filter(function (x) { return String(x.id) === String(id); })[0] || null;
  }
  function claveLeido(it) {
    var t = ((it.ficha || {}).obligatorias || []).join('|'), h = 0;
    for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
    return 'mt_leido_' + it.id + '_' + h;
  }
  function leido(it) { return !!leer(claveLeido(it)); }

  function abrirFicha(id) {
    var it = buscarItem(id); if (!it) return;
    fichaActual = it;
    pintarFicha();
    vista('v-ficha'); window.scrollTo(0, 0);
    if (!history.state || history.state.v !== 'ficha') history.pushState({ v: 'ficha', id: id }, '');
  }
  function cerrarFicha() { fichaActual = null; vista('v-trabajo'); }

  function filaEnt(nombre, valor) { return valor ? '<div class="fila"><span>' + esc(nombre) + '</span><span>' + esc(valor) + '</span></div>' : ''; }

  function pintarFicha() {
    var it = fichaActual, f = it.ficha || {};
    $('f-edif').textContent = it.cliente || 'Sin cliente';
    $('f-puerta').textContent = (it.puerta || '') + (it.poblacion ? ' · ' + it.poblacion : '');
    $('f-ruta').textContent = it.ruta ? 'Ruta: ' + it.ruta : '';
    $('f-ruta').hidden = !it.ruta;
    var h = '';
    // 1 · Foto
    h += f.foto ? '<img class="f-foto" src="' + esc(f.foto) + '" alt="Foto de la puerta" onerror="this.outerHTML=\'<div class=f-sinfoto>Foto no disponible sin cobertura</div>\'">'
                : '<div class="f-sinfoto">Sin foto de la puerta</div>';
    // 2 · Cómo ir
    var destino = f.coordenadas || f.direccion || ((it.cliente || '') + ' ' + (it.poblacion || ''));
    h += '<a class="f-ir" href="https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(destino) + '" target="_blank" rel="noopener">📍 Cómo ir</a>';
    // 3 · Indicaciones
    var obl = f.obligatorias || [], inf = f.informativas || [];
    if (obl.length) {
      h += '<div class="f-caja f-obl"><div class="tit">⚠ IMPORTANTE</div>' + obl.map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('');
      h += leido(it) ? '<div class="leido-ok">✓ Leído</div>' : '<button class="leido" id="f-leido">LEÍDO</button>';
      h += '</div>';
    }
    if (inf.length) h += '<div class="f-caja f-inf"><div class="tit">ⓘ A TENER EN CUENTA</div>' + inf.map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') + '</div>';
    // 4 · Cómo entrar
    var ent = filaEnt('Llave', f.llave) + filaEnt('Mando', f.mando) + filaEnt('Código', f.trinario);
    if (ent) h += '<div class="f-caja f-ent"><div class="tit">CÓMO ENTRAR</div>' + ent + '</div>';
    // 5 · Llamar antes de ir
    if (hayLlamar(it)) {
      var ll = llamada(it);
      h += '<button class="f-concertar llamar-antes' + (ll ? ' ok' : '') + '" id="f-concertar"><span>📞 Llamar antes de ir' +
        (ll ? '<small>' + esc(textoLlamada(ll)) + '</small>' : '<small>Hay que llamar antes de ir</small>') + '</span><span>›</span></button>';
    }
    // 6 · El aviso
    h += '<div class="f-caja f-aviso"><div class="tit">' + (it.clase === 'mant' ? 'MANTENIMIENTO' : 'EL AVISO') + '</div>';
    if (it.urgente) h += '<p><span class="chip urg">URGENTE</span></p>';
    if (it.clase === 'mant' && it.vencido) h += '<p>Tocaba el ' + esc(it.vencido) + '</p>';
    if (it.motivo) h += '<p><b>' + esc(it.motivo) + '</b></p>';
    if (f.queDice) h += '<p class="cliente">«' + esc(f.queDice) + '»</p>';
    if (!it.urgente && !it.motivo && !f.queDice && !(it.clase === 'mant' && it.vencido)) h += '<p>Sin más detalles.</p>';
    h += '</div>';
    if (f.toma && !it.soloToma) {
      var rt = PARTES[claveToma(it)];
      h += '<button class="f-concertar f-toma' + (tomaHecha(it) ? ' ok' : '') + '" id="f-toma"><span>📋 Toma de datos' +
        '<small>' + (tomaHecha(it) ? 'Guardada · ' + (rt.estado === 'enviado' ? 'enviada a la oficina' : 'se enviará con cobertura') : rt ? 'A medias · pulsa para seguir' : 'Jesús te pide la toma de datos de esta puerta') + '</small></span><span>›</span></button>';
    }
    $('f-cuerpo').innerHTML = h;
    // Pie
    var falta = obl.length && !leido(it), faltaLl = hayLlamar(it) && !llamada(it);
    if (it.soloToma) faltaLl = false;
    $('f-hacer').disabled = !!falta || !!faltaLl || !!it.hecho;
    $('f-hacer').textContent = it.soloToma ? (it.hecho ? 'TOMA DE DATOS GUARDADA' : PARTES[claveToma(it)] ? 'SEGUIR CON LA TOMA DE DATOS' : 'HACER TOMA DE DATOS')
      : it.hecho ? 'PARTE ENVIADO' : borradorDe(it.id) ? 'SEGUIR CON EL PARTE' : 'HACER PARTE';
    $('f-pie-txt').textContent = it.hecho ? '' : falta ? 'Lee lo IMPORTANTE y pulsa «LEÍDO» para poder empezar.' : faltaLl ? 'Antes de empezar, pulsa «Llamar antes de ir».' : '';
  }

  function abrirHoja(titulo, html) { $('hoja-tit').textContent = titulo; $('hoja-cuerpo').innerHTML = html; $('hoja').hidden = false; }
  function cerrarHoja() { $('hoja').hidden = true; }

  function prepararFicha() {
    $('f-volver').addEventListener('click', function () { if (history.state && history.state.v === 'ficha') history.back(); else cerrarFicha(); });
    window.addEventListener('popstate', function () {
      cerrarHoja();
      if (PARTE_ACT && $('v-parte').classList.contains('activa')) { dbPut(PARTE_ACT); PARTE_ACT = null; if (fichaActual) { pintarFicha(); vista('v-ficha'); return; } }
      if (TOMA_ACT && $('v-toma').classList.contains('activa')) { dbPut(TOMA_ACT); TOMA_ACT = null; if (fichaActual) { pintarFicha(); vista('v-ficha'); return; } }
      if (fichaActual) cerrarFicha();
    });
    $('f-cuerpo').addEventListener('click', function (e) {
      if (!fichaActual) return;
      if (e.target.id === 'f-leido') {
        // Se guarda en el dispositivo; se enviará a la oficina con el parte
        guardar(claveLeido(fichaActual), JSON.stringify({ ts: Date.now() }));
        pintarFicha(); flot('Anotado: indicaciones leídas.');
      }
      if (e.target.closest('#f-concertar')) hojaLlamar();
      if (e.target.closest('#f-toma')) { if (tomaHecha(fichaActual)) flot('La toma de datos ya está guardada.'); else abrirToma(fichaActual); }
    });
    $('hoja-cuerpo').addEventListener('click', clicHoja);
    $('hoja-cerrar').addEventListener('click', cerrarHoja);
    $('hoja').addEventListener('click', function (e) { if (e.target.id === 'hoja') cerrarHoja(); });
    $('f-hacer').addEventListener('click', function () { if (fichaActual && !this.disabled) { if (fichaActual.soloToma) abrirToma(fichaActual); else abrirParte(fichaActual); } });
    prepararParte();
    prepararToma();
  }

  // ---------- 3b · Llamar antes de ir ----------
  function hayLlamar(it) { var c = (it.ficha || {}).concertar; return !!(c && (c.texto || c.nombre || c.telefono)); }
  function claveLl(it) { return 'mt_llamada_' + it.id; }
  function llamada(it) { try { return JSON.parse(leer(claveLl(it)) || 'null'); } catch (e) { return null; } }
  function guardarLlamada(it, cambios) {
    var ll = llamada(it) || { ts: Date.now(), historial: [] };
    Object.keys(cambios).forEach(function (k) { ll[k] = cambios[k]; });
    ll.historial = (ll.historial || []).concat([{ ts: Date.now(), que: cambios._que || '' }]).slice(-10);
    delete ll._que;
    guardar(claveLl(it), JSON.stringify(ll));
    return ll;
  }
  function dosD(n) { return ('0' + n).slice(-2); }
  function isoDia(d) { return d.getFullYear() + '-' + dosD(d.getMonth() + 1) + '-' + dosD(d.getDate()); }
  function fechaCorta(iso) {
    var m = String(iso || '').match(/(\d{4})-(\d{2})-(\d{2})/); if (!m) return '';
    var d = new Date(+m[1], +m[2] - 1, +m[3]), hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    var dif = Math.round((d - hoy) / 86400000);
    if (dif === 0) return 'hoy'; if (dif === 1) return 'mañana';
    return ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
  }
  function textoLlamada(ll) {
    var t = (ll.tipo === 'hablado' ? 'Hablado' : 'Llamado') + ' a las ' + hora(ll.ts);
    if (ll.nocontesta) return t + ' · no contesta, vuelve a llamar';
    if (ll.cita && ll.cita.dia) return t + ' · quedado ' + fechaCorta(ll.cita.dia) + (ll.cita.hora ? ' a las ' + ll.cita.hora : '') + (ll.cita.nota ? ' · ' + ll.cita.nota : '');
    return t + ' · sin hora';
  }
  function citaPronto(it) {
    if (!hayLlamar(it)) return false;
    var ll = llamada(it); if (!ll || !ll.cita || !ll.cita.dia || ll.nocontesta) return false;
    var m = ll.cita.dia.split('-'), h = String(ll.cita.hora || '00:00').split(':');
    var t = new Date(+m[0], +m[1] - 1, +m[2], +h[0] || 0, +h[1] || 0).getTime();
    return Date.now() >= t - ((datos && datos.margenCita) || 60) * 60000;
  }
  function porLlamar(it) { if (!hayLlamar(it)) return false; var ll = llamada(it); return !ll || !!ll.nocontesta; }
  function grupoOrden(it) { return citaPronto(it) ? 0 : it.urgente ? 1 : porLlamar(it) ? 2 : 3; }
  function chipLlamar(it) {
    if (!hayLlamar(it)) return '';
    var ll = llamada(it);
    if (!ll) return '<span class="chip llam">📞 Llamar antes de ir</span>';
    if (ll.nocontesta) return '<span class="chip llam">📞 No contestó · volver a llamar</span>';
    if (ll.cita && ll.cita.dia) return '<span class="chip cita">Quedado: ' + esc(fechaCorta(ll.cita.dia)) + (ll.cita.hora ? ' · ' + esc(ll.cita.hora) : '') + '</span>';
    return '<span class="chip ok">📞 Hablado</span>';
  }

  function hojaLlamar() {
    var it = fichaActual, c = (it.ficha || {}).concertar || {}, ll = llamada(it), h = '';
    if (ll) h += '<div class="ll-estado">✓ ' + esc(textoLlamada(ll)) + '</div>';
    if (c.texto) h += '<div class="dato"><small>Persona de contacto</small>' + esc(c.texto) + '</div>';
    if (c.nombre) h += '<div class="dato"><small>Nombre</small>' + esc(c.nombre) + (c.cargo ? ' · ' + esc(c.cargo) : '') + '</div>';
    if (c.notas) h += '<div class="dato"><small>Notas de la oficina</small>' + esc(c.notas) + '</div>';
    if (c.telefono) h += '<a class="llamar" data-acc="llamar" href="tel:' + esc(String(c.telefono).replace(/\s/g, '')) + '">Llamar · ' + esc(c.telefono) + '</a>';
    h += '<button class="btn gris" data-acc="hablado">Ya he hablado con él</button>';
    if (ll) h += '<button class="btn gris" data-acc="quedado">Cambiar lo que hemos quedado</button>';
    abrirHoja('Llamar antes de ir', h);
  }
  function hojaQuedado() {
    var hoy = new Date(), man = new Date(); man.setDate(man.getDate() + 1);
    var h = '<p class="preg">¿Habéis quedado?</p>' +
      '<button class="btn verde" data-acc="q-si">Sí, hemos quedado</button>' +
      '<div id="q-form" class="q-form" hidden>' +
        '<div class="q-dias"><button data-acc="q-dia" data-d="' + isoDia(hoy) + '">Hoy</button><button data-acc="q-dia" data-d="' + isoDia(man) + '">Mañana</button><button data-acc="q-otro">Otro día</button></div>' +
        '<input type="date" id="q-fecha" hidden>' +
        '<label>Hora (si la hay)<input type="time" id="q-hora"></label>' +
        '<label>Nota (opcional)<input id="q-nota" placeholder="Ej.: abre el conserje"></label>' +
        '<button class="btn principal" data-acc="q-guardar">GUARDAR</button>' +
      '</div>' +
      '<button class="btn gris" data-acc="q-sinhora">Sin hora · voy cuando me toque</button>' +
      '<button class="btn gris" data-acc="q-nocontesta">No contesta</button>';
    abrirHoja('Llamar antes de ir', h);
  }
  function clicHoja(e) {
    var b = e.target.closest('[data-acc]'); if (!b || !fichaActual) return;
    var it = fichaActual, acc = b.dataset.acc;
    if (acc === 'llamar') { guardarLlamada(it, { tipo: 'llamado', _que: 'llamar' }); setTimeout(hojaQuedado, 700); pintarFicha(); return; }
    if (acc === 'hablado') { guardarLlamada(it, { tipo: 'hablado', _que: 'hablado' }); hojaQuedado(); pintarFicha(); return; }
    if (acc === 'quedado') { hojaQuedado(); return; }
    if (acc === 'q-si') { $('q-form').hidden = false; b.hidden = true; return; }
    if (acc === 'q-dia' || acc === 'q-otro') {
      document.querySelectorAll('.q-dias button').forEach(function (x) { x.classList.toggle('on', x === b); });
      var fi = $('q-fecha');
      if (acc === 'q-otro') { fi.hidden = false; fi.focus(); } else { fi.hidden = true; fi.value = b.dataset.d; }
      return;
    }
    if (acc === 'q-guardar') {
      var dia = $('q-fecha').value;
      if (!dia) { flot('Elige el día: hoy, mañana u otro día.'); return; }
      guardarLlamada(it, { cita: { dia: dia, hora: $('q-hora').value, nota: $('q-nota').value.trim() }, nocontesta: false, _que: 'quedado' });
      cerrarHoja(); pintarFicha(); flot('Anotado. Ese día te sale arriba una hora antes.'); return;
    }
    if (acc === 'q-sinhora') { guardarLlamada(it, { cita: null, nocontesta: false, _que: 'sin hora' }); cerrarHoja(); pintarFicha(); flot('Anotado: sin hora.'); return; }
    if (acc === 'q-nocontesta') { guardarLlamada(it, { cita: null, nocontesta: true, _que: 'no contesta' }); cerrarHoja(); pintarFicha(); flot('Anotado. Te sale arriba para volver a llamar.'); }
  }

  // ---------- 4 · Hacer parte (se guarda en el dispositivo; se envía cuando hay cobertura) ----------
  function uid() { return usuario ? usuario.uid : 'demo'; }
  function db() {
    if (DBP) return DBP;
    DBP = new Promise(function (ok, mal) {
      var r = indexedDB.open('instelec-partes', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('partes', { keyPath: 'clave' }); };
      r.onsuccess = function () { ok(r.result); }; r.onerror = function () { mal(r.error); };
    });
    return DBP;
  }
  function dbTx(modo, fn) {
    return db().then(function (d) {
      return new Promise(function (ok, mal) {
        var tx = d.transaction('partes', modo), st = tx.objectStore('partes'), res = fn(st);
        tx.oncomplete = function () { ok(res && res.result !== undefined ? res.result : undefined); };
        tx.onerror = function () { mal(tx.error); };
      });
    });
  }
  function dbPut(o) { o.clave = o.uid + '|' + o.id; return dbTx('readwrite', function (st) { st.put(o); }); }
  function dbDel(o) { return dbTx('readwrite', function (st) { st.delete(o.uid + '|' + o.id); }); }
  function cargarPartes() {
    return dbTx('readonly', function (st) { return st.getAll(); }).then(function (todos) {
      PARTES = {}; var hoyIso = isoDia(new Date());
      (todos || []).forEach(function (r) {
        if (r.uid !== uid()) return;
        if (r.estado === 'enviado' && isoDia(new Date(r.enviadoTs || 0)) !== hoyIso) { dbDel(r); return; }
        PARTES[r.id] = r;
      });
      recalcCola();
    }).catch(function () { flot('Este dispositivo no deja guardar partes sin cobertura.'); });
  }
  function recalcCola() { colaPend = Object.keys(PARTES).map(function (k) { return PARTES[k]; }).filter(function (r) { return r.estado === 'cola'; }); }
  function borradorDe(id) { var r = PARTES[id]; return r && r.estado === 'borrador' ? r : null; }
  function marcarLocal(x) {
    if (x.soloToma) {
      var rt = PARTES[claveToma(x)];
      if (rt && rt.estado === 'cola') { x.hecho = true; x.estadoTxt = 'toma de datos guardada · se enviará con cobertura'; }
      else if (rt && rt.estado === 'enviado') { x.hecho = true; x.estadoTxt = 'toma de datos enviada a la oficina'; }
      else if (rt && rt.estado === 'error') { x.hecho = false; x.motivo = '⚠ No se pudo entregar la toma: ' + (rt.error || '') + ' · llama a la oficina'; }
      return x;
    }
    var r = PARTES[x.id];
    if (r && r.estado === 'cola') { x.hecho = true; x.estadoTxt = 'guardado · se enviará con cobertura'; }
    else if (r && r.estado === 'enviado') { x.hecho = true; x.estadoTxt = 'enviado a la oficina'; }
    else if (r && r.estado === 'error') { x.hecho = false; x.motivo = '⚠ No se pudo entregar: ' + (r.error || '') + ' · llama a la oficina'; }
    return x;
  }

  function abrirParte(it) {
    var r = PARTES[it.id];
    if (!r || r.estado === 'error') {
      r = r || { id: it.id, uid: uid(), clase: it.clase, cliente: it.cliente, puerta: it.puerta, estado: 'borrador',
        uuid: Date.now().toString(36) + Math.random().toString(36).slice(2, 10), abierto: Date.now(),
        que: '', material: [''], fotoAntes: '', fotoDespues: '', remate: { v: '', que: '', cuando: '' }, auto: {}, chk: {}, firma: '', firmante: '' };
      r.estado = 'borrador'; PARTES[it.id] = r; dbPut(r);
    }
    r.chk = r.chk || {};
    PARTE_ACT = r;
    $('p-edif').textContent = it.cliente || 'Sin cliente';
    $('p-puerta').textContent = (it.puerta || '') + (it.poblacion ? ' · ' + it.poblacion : '');
    $('p-pie-txt').textContent = 'Se guarda solo mientras escribes.'; $('p-pie-txt').classList.add('gris');
    vista('v-parte'); pintarParte(); window.scrollTo(0, 0);
    var cabP = document.querySelector('#v-parte .cab'); if (cabP) document.documentElement.style.setProperty('--cabH', cabP.offsetHeight + 'px');
    history.pushState({ v: 'parte', id: it.id }, '');
  }
  function checklistDe(r) { var it = buscarItem(r.id); var c = it && it.ficha && it.ficha.checklist; return c && c.length ? c : null; }
  function preguntas() { var p = (datos && datos.verificacion) || []; return p.length ? p : PREG_DEF; }
  function sec(t, html, cls) { return '<section class="p-sec' + (cls ? ' ' + cls : '') + '"><h3>' + t + '</h3>' + html + '</section>'; }
  function sino(acc, val, extra) {
    return '<div class="sino"><button data-acc="' + acc + '" data-v="no"' + (extra || '') + ' class="' + (val === 'no' ? 'on no' : '') + '">No</button>' +
      '<button data-acc="' + acc + '" data-v="si"' + (extra || '') + ' class="' + (val === 'si' ? 'on si' : '') + '">Sí</button></div>';
  }
  function cajaFoto(k, txt) {
    var v = PARTE_ACT[k];
    return v ? '<div class="p-foto"><img src="' + v + '" alt="' + txt + '"><span>' + txt + '</span><button data-acc="foto-x" data-k="' + k + '">Quitar</button></div>'
             : '<label class="p-foto-btn">📷 ' + txt + '<input type="file" accept="image/*" capture="environment" data-foto="' + k + '" hidden></label>';
  }
  function pintarParte() {
    var r = PARTE_ACT, aviso = r.clase === 'aviso', h = '';
    h += sec('¿Qué has hecho?' + (aviso ? ' <em>obligatorio</em>' : ''), '<textarea id="p-que" rows="5" placeholder="' + (aviso ? 'Cuenta lo que has hecho en esta puerta.' : 'Si has hecho algo además de la revisión, cuéntalo aquí.') + '">' + esc(r.que) + '</textarea>');
    h += sec('Material puesto', r.material.map(function (m, i) {
      return '<div class="p-mat"><input data-mat="' + i + '" value="' + esc(m) + '" placeholder="Pieza y cantidad (ej.: 1 fotocélula)"><button data-acc="mat-x" data-i="' + i + '" aria-label="Quitar">✕</button></div>';
    }).join('') + '<button class="btn borde" data-acc="mat-mas">+ Añadir otra línea</button>');
    h += sec('Fotos', '<div class="p-fotos">' + cajaFoto('fotoAntes', 'Antes') + cajaFoto('fotoDespues', 'Después') + '</div>');
    var chk = checklistDe(r);
    if (chk) {
      var tot = 0, hech = 0;
      chk.forEach(function (f) { f.puntos.forEach(function (q) { tot++; if ((r.chk[q.id] || {}).e) hech++; }); });
      h += sec('Revisión <em>obligatorio · ' + hech + ' de ' + tot + '</em>', '<div class="p-prog"><span style="width:' + Math.round(hech * 100 / tot) + '%"></span></div>' +
        chk.map(function (f) {
          return '<div class="p-fam">' + esc(f.nombre) + '</div>' + f.puntos.map(function (q) {
            var v = r.chk[q.id] || {};
            return '<div class="p-chk ' + (v.e || '') + '"><p>' + esc(q.texto) + '</p><div class="p-chk-b">' +
              '<button data-acc="chk" data-id="' + esc(q.id) + '" data-v="ok" class="' + (v.e === 'ok' ? 'on' : '') + '">✓</button>' +
              '<button data-acc="chk" data-id="' + esc(q.id) + '" data-v="mal" class="' + (v.e === 'mal' ? 'on' : '') + '">✗</button>' +
              '<button data-acc="chk" data-id="' + esc(q.id) + '" data-v="na" class="' + (v.e === 'na' ? 'on' : '') + '">No aplica</button></div>' +
              (v.e === 'mal' ? '<textarea data-chkm="' + esc(q.id) + '" rows="2" placeholder="¿Qué falla? (obligatorio)">' + esc(v.m || '') + '</textarea>' +
                '<textarea data-chks="' + esc(q.id) + '" rows="2" placeholder="Solución, si la sabes">' + esc(v.s || '') + '</textarea>' : '') + '</div>';
          }).join('');
        }).join(''), 'p-chkl');
    }
    h += sec('¿Queda algo por rematar en este trabajo? <em>obligatorio</em>', sino('rem', r.remate.v) +
      (r.remate.v === 'si' ? '<input id="p-rem-que" value="' + esc(r.remate.que) + '" placeholder="¿Qué queda?"><input id="p-rem-cuando" value="' + esc(r.remate.cuando) + '" placeholder="¿Cuándo lo rematas?">' : ''));
    if (aviso) {
      h += sec('Antes de terminar <em>obligatorio</em>', preguntas().map(function (q, i) {
        var a = r.auto[q] || {};
        return '<div class="p-preg"><p>' + esc(q) + '</p>' + sino('aut', a.v, ' data-q="' + i + '"') +
          (a.v === 'no' ? '<textarea data-autm="' + i + '" rows="2" placeholder="Cuenta por qué">' + esc(a.m || '') + '</textarea>' : '') + '</div>';
      }).join(''), 'p-auto');
    }
    h += sec('Firma del cliente <em>si está presente</em>', '<div class="p-firma-caja"><canvas id="p-firma"></canvas>' +
      (r.firma ? '' : '<span id="p-firma-vacia" class="p-firma-vacia">Firme aquí con el dedo</span>') + '</div>' +
      '<button class="btn borde" data-acc="firma-x">Borrar firma</button>' +
      '<input id="p-firmante" value="' + esc(r.firmante) + '" placeholder="Nombre de quien firma">');
    $('p-cuerpo').innerHTML = h;
    ponerLeer($('p-cuerpo'));
    prepararFirma();
  }
  function limpiarAviso() { var t = $('p-pie-txt'); if (!t.classList.contains('gris')) { t.textContent = 'Se guarda solo mientras escribes.'; t.classList.add('gris'); } }
  function guardarBorrador() { clearTimeout(tGuardar); tGuardar = setTimeout(function () { if (PARTE_ACT) dbPut(PARTE_ACT); }, 400); }
  function prepararFirma() {
    var c = $('p-firma'); if (!c) return;
    var dpr = window.devicePixelRatio || 1, w = c.clientWidth || 300, hh = 190;
    c.width = w * dpr; c.height = hh * dpr; c.style.height = hh + 'px';
    var x = c.getContext('2d'); x.scale(dpr, dpr); x.lineWidth = 2.6; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#0A0A0F';
    if (PARTE_ACT.firma) { var im = new Image(); im.onload = function () { x.drawImage(im, 0, 0, w, hh); }; im.src = PARTE_ACT.firma; }
    var dib = false, ult = null, trazo = false;
    function pos(e) { var b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
    c.onpointerdown = function (e) { dib = true; trazo = false; ult = pos(e); try { c.setPointerCapture(e.pointerId); } catch (er) {} e.preventDefault(); };
    c.onpointermove = function (e) { if (!dib) return; var p = pos(e); x.beginPath(); x.moveTo(ult[0], ult[1]); x.lineTo(p[0], p[1]); x.stroke(); ult = p; trazo = true; };
    c.onpointerup = c.onpointercancel = function () {
      if (!dib) return; dib = false; if (!trazo) return;
      var o = document.createElement('canvas'); o.width = 600; o.height = Math.round(600 * hh / w);
      var ox = o.getContext('2d'); ox.fillStyle = '#fff'; ox.fillRect(0, 0, o.width, o.height); ox.drawImage(c, 0, 0, o.width, o.height);
      PARTE_ACT.firma = o.toDataURL('image/png'); guardarBorrador();
      var v = $('p-firma-vacia'); if (v) v.hidden = true;
    };
  }
  function comprimir(file) {
    return new Promise(function (ok, mal) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var max = 1280, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        ok(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = function () { URL.revokeObjectURL(url); mal(new Error('No se ha podido leer la foto')); };
      img.src = url;
    });
  }
  function faltaEnParte(r) {
    var aviso = r.clase === 'aviso';
    if (aviso && !String(r.que).trim()) return 'Escribe qué has hecho.';
    var chk = checklistDe(r);
    if (chk) {
      for (var fi = 0; fi < chk.length; fi++) for (var qi = 0; qi < chk[fi].puntos.length; qi++) {
        var q = chk[fi].puntos[qi], v = r.chk[q.id] || {};
        if (!v.e) return 'Falta marcar en la revisión: «' + q.texto + '».';
        if (v.e === 'mal' && !String(v.m || '').trim()) return 'En los puntos en rojo, escribe qué falla: «' + q.texto + '».';
      }
    }
    if (!r.remate.v) return 'Contesta si queda algo por rematar.';
    if (r.remate.v === 'si' && !String(r.remate.que).trim()) return 'Escribe qué queda por rematar.';
    if (aviso) {
      var ps = preguntas();
      for (var i = 0; i < ps.length; i++) {
        var a = r.auto[ps[i]] || {};
        if (!a.v) return 'Contesta todas las preguntas de «Antes de terminar».';
        if (a.v === 'no' && !String(a.m || '').trim()) return 'Donde has puesto «No», cuenta por qué.';
      }
    }
    if (r.firma && !String(r.firmante).trim()) return 'Escribe el nombre de quien ha firmado.';
    return '';
  }
  function enviarParte() {
    var r = PARTE_ACT; if (!r) return;
    var f = faltaEnParte(r);
    if (f) { var t = $('p-pie-txt'); t.textContent = f; t.classList.remove('gris'); flot(f); return; }
    if (!confirm('¿Enviar el parte a la oficina? Después ya no podrás cambiarlo.')) return;
    var it = buscarItem(r.id) || {};
    var le = leer(claveLeido(it)); try { r.leido = le ? JSON.parse(le).ts : null; } catch (e) { r.leido = null; }
    r.llamada = hayLlamar(it) ? llamada(it) : null;
    r.material = r.material.filter(function (m) { return String(m).trim(); });
    if (r.remate.v !== 'si') r.remate = { v: 'no', que: '', cuando: '' };
    r.estado = 'cola'; r.enviadoTs = Date.now(); r.error = '';
    dbPut(r).then(function () {
      recalcCola(); PARTE_ACT = null; fichaActual = null;
      vista('v-trabajo'); pintar(); window.scrollTo(0, 0);
      if (history.state && history.state.v === 'parte') history.go(-2);
      flot(navigator.onLine ? 'Parte guardado. Enviando a la oficina…' : 'Parte guardado en el dispositivo. Se enviará solo cuando haya cobertura.');
      enviarCola();
    }).catch(function () { flot('No se ha podido guardar el parte. Vuelve a probar.'); });
  }
  function cargaUtil(r) {
    return { uuid: r.uuid, itemId: r.id, clase: r.clase, que: r.que, material: r.material, fotoAntes: r.fotoAntes, fotoDespues: r.fotoDespues,
      remate: r.remate, auto: preguntasRespondidas(r), checklist: checklistEnviar(r), firma: r.firma, firmante: r.firmante, abierto: r.abierto, enviado: r.enviadoTs,
      leido: r.leido, llamada: r.llamada };
  }
  function checklistEnviar(r) {
    var c = checklistDe(r); if (!c) return null;
    return c.map(function (f) { return { nombre: f.nombre, puntos: f.puntos.map(function (q) { var v = r.chk[q.id] || {}; return { id: q.id, texto: q.texto, estado: v.e || 'na', ocurre: v.m || '', solucion: v.s || '' }; }) }; });
  }
  function preguntasRespondidas(r) { return Object.keys(r.auto || {}).map(function (q) { return { p: q, v: r.auto[q].v, m: r.auto[q].m || '' }; }); }
  function enviarCola() {
    if (enviando || !colaPend.length) return;
    if (DEMO) { enviando = true; setTimeout(function () { colaPend.forEach(function (r) { r.estado = 'enviado'; dbPut(r); }); recalcCola(); enviando = false; pintar(); flot('Enviado a la oficina (ejemplo).'); }, 900); return; }
    if (!usuario || !window.API_URL || !navigator.onLine) return;
    enviando = true;
    var lista = colaPend.slice(), algo = false;
    var uno = function (i) {
      if (i >= lista.length) return Promise.resolve();
      var r = lista[i];
      return usuario.getIdToken().then(function (token) {
        var cuerpo = r.tipo === 'toma' ? { idToken: token, accion: 'enviarToma', toma: { uuid: r.uuid, puerta: r.puerta, plantilla: r.plantilla, datos: r.datos, fotos: r.fotos || {}, enviado: r.enviadoTs } }
          : { idToken: token, accion: 'enviarParte', parte: cargaUtil(r) };
        return fetch(window.API_URL, { method: 'POST', body: JSON.stringify(cuerpo) });
      }).then(function (x) { return x.json(); }).then(function (x) {
        if (x.ok) { r.estado = 'enviado'; r.idOficina = x.id; algo = true; }
        else { r.estado = 'error'; r.error = x.error || 'error'; }
        return dbPut(r);
      }).then(function () { return uno(i + 1); });
    };
    uno(0).catch(function () { /* sin conexión: se reintenta más tarde */ }).then(function () {
      enviando = false; recalcCola(); pintar();
      if (algo) { flot('Enviado a la oficina.'); refrescando = false; refrescar(); }
    });
  }
  function prepararParte() {
    $('p-volver').addEventListener('click', function () { if (PARTE_ACT) dbPut(PARTE_ACT); history.back(); });
    $('p-enviar').addEventListener('click', enviarParte);
    var cu = $('p-cuerpo');
    cu.addEventListener('input', function (e) {
      var r = PARTE_ACT, t = e.target; if (!r) return;
      if (t.id === 'p-que') r.que = t.value;
      else if (t.dataset.mat !== undefined) r.material[+t.dataset.mat] = t.value;
      else if (t.id === 'p-rem-que') r.remate.que = t.value;
      else if (t.id === 'p-rem-cuando') r.remate.cuando = t.value;
      else if (t.dataset.autm !== undefined) { var q = preguntas()[+t.dataset.autm]; r.auto[q] = r.auto[q] || {}; r.auto[q].m = t.value; }
      else if (t.id === 'p-firmante') r.firmante = t.value;
      else if (t.dataset.chkm !== undefined) { r.chk[t.dataset.chkm] = r.chk[t.dataset.chkm] || {}; r.chk[t.dataset.chkm].m = t.value; }
      else if (t.dataset.chks !== undefined) { r.chk[t.dataset.chks] = r.chk[t.dataset.chks] || {}; r.chk[t.dataset.chks].s = t.value; }
      else return;
      limpiarAviso(); guardarBorrador();
    });
    cu.addEventListener('change', function (e) {
      var k = e.target.dataset && e.target.dataset.foto; if (!k || !e.target.files[0] || !PARTE_ACT) return;
      var r = PARTE_ACT; flot('Preparando la foto…');
      comprimir(e.target.files[0]).then(function (d) { r[k] = d; dbPut(r); if (PARTE_ACT === r) pintarParte(); })
        .catch(function (er) { flot(er.message); });
    });
    cu.addEventListener('click', function (e) {
      var b = e.target.closest('[data-acc]'), r = PARTE_ACT; if (!b || !r) return;
      var acc = b.dataset.acc;
      if (acc === 'mat-mas') { r.material.push(''); pintarParte(); var ins = cu.querySelectorAll('[data-mat]'); ins[ins.length - 1].focus(); }
      else if (acc === 'mat-x') { r.material.splice(+b.dataset.i, 1); if (!r.material.length) r.material.push(''); pintarParte(); }
      else if (acc === 'foto-x') { if (!confirm('¿Quitar esta foto?')) return; r[b.dataset.k] = ''; pintarParte(); }
      else if (acc === 'rem') { r.remate.v = b.dataset.v; pintarParte(); }
      else if (acc === 'aut') { var q = preguntas()[+b.dataset.q]; r.auto[q] = r.auto[q] || {}; r.auto[q].v = b.dataset.v; pintarParte(); }
      else if (acc === 'firma-x') { r.firma = ''; pintarParte(); }
      else if (acc === 'chk') {
        var sy = window.scrollY; r.chk[b.dataset.id] = r.chk[b.dataset.id] || {}; r.chk[b.dataset.id].e = b.dataset.v; pintarParte(); window.scrollTo(0, sy);
        if (b.dataset.v === 'mal') { var ta = cu.querySelector('[data-chkm="' + b.dataset.id + '"]'); if (ta) ta.focus(); }
      }
      else return;
      limpiarAviso(); guardarBorrador();
    });
  }

  // ---------- Leer en voz alta lo escrito o dictado (funciona sin cobertura con la voz del móvil) ----------
  function ponerLeer(cont) {
    if (!('speechSynthesis' in window)) return;
    cont.querySelectorAll('textarea').forEach(function (ta) {
      if (ta.nextElementSibling && ta.nextElementSibling.classList.contains('leer')) return;
      var b = document.createElement('button'); b.type = 'button'; b.className = 'leer'; b.textContent = '🔊 Escuchar lo escrito';
      b.addEventListener('click', function (e) { e.stopPropagation(); leerTexto(ta.value); });
      ta.insertAdjacentElement('afterend', b);
    });
  }
  function leerTexto(t) {
    t = String(t || '').trim();
    if (!t) { flot('No hay nada escrito.'); return; }
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(t); u.lang = 'es-ES'; u.rate = 0.95;
      var v = speechSynthesis.getVoices().filter(function (x) { return /^es/i.test(x.lang) && x.localService; })[0] || speechSynthesis.getVoices().filter(function (x) { return /^es/i.test(x.lang); })[0];
      if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch (e) { flot('Este dispositivo no puede leer en voz alta.'); }
  }

  // ---------- 5 · Toma de datos (pedida desde la oficina; se guarda sin cobertura) ----------
  function claveToma(it) { return 'TOMA|' + (it.puertaId || it.id); }
  function tomaHecha(it) { var r = PARTES[claveToma(it)]; return !!(r && (r.estado === 'cola' || r.estado === 'enviado')); }
  function plantillasToma() { return (datos && datos.plantillasToma) || {}; }
  function abrirToma(it) {
    var k = claveToma(it), r = PARTES[k], t = (it.ficha && it.ficha.toma) || {};
    if (!r || r.estado === 'error') {
      var datosIni = {}; Object.keys(t.anterior || {}).forEach(function (q) { datosIni[q] = t.anterior[q]; });
      r = r || { id: k, uid: uid(), tipo: 'toma', puerta: it.puertaId || it.id, cliente: it.cliente, puertaNombre: it.puerta,
        uuid: Date.now().toString(36) + Math.random().toString(36).slice(2, 10), abierto: Date.now(),
        plantilla: plantillasToma()[t.plantilla] ? t.plantilla : '', datos: datosIni, fechaAnterior: t.fechaAnterior || '' };
      r.estado = 'borrador'; PARTES[k] = r; dbPut(r);
    }
    TOMA_ACT = r;
    $('t2-edif').textContent = it.cliente || 'Sin cliente';
    $('t2-puerta').textContent = (it.puerta || '') + (it.poblacion ? ' · ' + it.poblacion : '');
    $('t2-pie-txt').textContent = 'Se guarda solo mientras escribes.'; $('t2-pie-txt').classList.add('gris');
    vista('v-toma'); pintarToma(); window.scrollTo(0, 0);
    history.pushState({ v: 'toma', id: k }, '');
  }
  function pintarToma() {
    var r = TOMA_ACT; if (!r) return;
    var P = plantillasToma(), h = '';
    if (!Object.keys(P).length) { $('t2-cuerpo').innerHTML = '<div class="vacio">No hay plantillas de toma de datos. Actualiza con cobertura o avisa a la oficina.</div>'; return; }
    if (!r.plantilla) {
      h += sec('¿Qué tipo de puerta es?', '<div class="t2-tipos">' + Object.keys(P).map(function (n) { return '<button class="btn borde" data-acc="tipo" data-v="' + esc(n) + '">' + esc(n) + '</button>'; }).join('') + '</div>');
      $('t2-cuerpo').innerHTML = h; return;
    }
    var qs = P[r.plantilla] || [], secs = [], porSec = {};
    qs.forEach(function (q) { if (!porSec[q.sec]) { porSec[q.sec] = []; secs.push(q.sec); } porSec[q.sec].push(q); });
    h += '<div class="t2-tipo">Tipo: <b>' + esc(r.plantilla) + '</b> <button class="enlace" data-acc="tipo-x">Cambiar</button></div>';
    if (r.fechaAnterior) h += '<div class="t2-nota">Vienen rellenos los datos de la toma anterior (' + esc(r.fechaAnterior.split('-').reverse().join('/')) + '). Cambia solo lo que no coincida.</div>';
    h += secs.map(function (sn) {
      var lista = porSec[sn], hechas = lista.filter(function (q) { return String(r.datos[q.id] || '').trim(); }).length;
      var pideF = lista.some(function (q) { return q.foto !== false; }), fs = (r.fotos || {})[sn] || [];
      var fotosH = pideF ? '<div class="t2-fotos">' + fs.map(function (d, i) { return '<div class="t2-foto"><img src="' + d + '" alt=""><button data-acc="tfoto-x" data-sec="' + esc(sn) + '" data-i="' + i + '">Quitar</button></div>'; }).join('') +
        (fs.length < 2 ? '<label class="t2-foto-btn">📷 Foto<input type="file" accept="image/*" capture="environment" data-tfoto="' + esc(sn) + '" hidden></label>' : '') + '</div>' : '';
      return '<details class="t2-sec"' + (r.abierta === sn ? ' open' : '') + '><summary>' + esc(sn) + ' <span>' + hechas + '/' + lista.length + (fs.length ? ' · 📷' + fs.length : '') + '</span></summary>' + fotosH + lista.map(campoToma).join('') + '</details>';
    }).join('');
    $('t2-cuerpo').innerHTML = h;
    ponerLeer($('t2-cuerpo'));
  }
  function campoToma(q) {
    var v = String(TOMA_ACT.datos[q.id] || ''), lab = q.txt.charAt(0) + q.txt.slice(1).toLowerCase(), c;
    if (q.tipo === 'Opciones' && q.ops.length) {
      var dentro = !v || q.ops.indexOf(v) >= 0;
      c = '<select data-q="' + esc(q.id) + '"><option value="">— Elige —</option>' + q.ops.map(function (o) { return '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') +
        '<option value="__otro"' + (!dentro ? ' selected' : '') + '>Otra respuesta…</option></select>' + (!dentro ? '<input data-q="' + esc(q.id) + '" value="' + esc(v) + '">' : '');
    } else if (q.tipo === 'Número') c = '<input inputmode="decimal" data-q="' + esc(q.id) + '" value="' + esc(v) + '">';
    else c = '<textarea rows="2" data-q="' + esc(q.id) + '">' + esc(v) + '</textarea>';
    return '<div class="t2-q"><p>' + esc(lab) + '</p>' + c + '</div>';
  }
  function guardarToma() { clearTimeout(tGuardarT); tGuardarT = setTimeout(function () { if (TOMA_ACT) dbPut(TOMA_ACT); }, 400); }
  function enviarToma() {
    var r = TOMA_ACT; if (!r) return;
    if (!r.plantilla) { flot('Elige primero el tipo de puerta.'); return; }
    if (!confirm('¿Enviar la toma de datos a la oficina?')) return;
    var qs = plantillasToma()[r.plantilla] || [], limpio = {};
    qs.forEach(function (q) { var v = String(r.datos[q.id] || '').trim(); if (v && v !== '__otro') limpio[q.id] = v; });
    r.datos = limpio; r.estado = 'cola'; r.enviadoTs = Date.now(); r.error = '';
    dbPut(r).then(function () {
      recalcCola(); TOMA_ACT = null;
      var sola = fichaActual && fichaActual.soloToma;
      if (sola) { fichaActual = null; vista('v-trabajo'); pintar(); if (history.state && history.state.v === 'toma') history.go(-2); }
      else { pintarFicha(); vista('v-ficha'); if (history.state && history.state.v === 'toma') history.back(); }
      window.scrollTo(0, 0);
      flot(navigator.onLine ? 'Toma de datos guardada. Enviando a la oficina…' : 'Toma de datos guardada. Se enviará sola cuando haya cobertura.');
      enviarCola();
    }).catch(function () { flot('No se ha podido guardar. Vuelve a probar.'); });
  }
  function prepararToma() {
    $('t2-volver').addEventListener('click', function () { if (TOMA_ACT) dbPut(TOMA_ACT); history.back(); });
    $('t2-enviar').addEventListener('click', enviarToma);
    var cu = $('t2-cuerpo');
    var poner = function (t) {
      var r = TOMA_ACT, q = t.dataset && t.dataset.q; if (!r || !q) return false;
      if (t.tagName === 'SELECT' && t.value === '__otro') { r.datos[q] = ''; pintarToma(); var d = cu.querySelector('details:has([data-q="' + q + '"])'); if (d) d.open = true; var i = cu.querySelector('input[data-q="' + q + '"]'); if (i) i.focus(); return true; }
      r.datos[q] = t.value; return true;
    };
    cu.addEventListener('input', function (e) { if (e.target.tagName !== 'SELECT' && poner(e.target)) guardarToma(); });
    cu.addEventListener('change', function (e) {
      var sec = e.target.dataset && e.target.dataset.tfoto;
      if (sec !== undefined && e.target.files && e.target.files[0] && TOMA_ACT) {
        var r = TOMA_ACT; flot('Preparando la foto…');
        comprimir(e.target.files[0]).then(function (d) { r.fotos = r.fotos || {}; (r.fotos[sec] = r.fotos[sec] || []).push(d); r.abierta = sec; dbPut(r); if (TOMA_ACT === r) pintarToma(); })
          .catch(function (er) { flot(er.message); });
        return;
      }
      if (e.target.tagName === 'SELECT' && poner(e.target)) { guardarToma(); var s = e.target.closest('details'); if (s) { var n = s.querySelectorAll('[data-q]'), ok = 0, ids = {}; n.forEach(function (x) { ids[x.dataset.q] = 1; }); Object.keys(ids).forEach(function (k) { if (String(TOMA_ACT.datos[k] || '').trim()) ok++; }); s.querySelector('summary span').textContent = ok + '/' + Object.keys(ids).length; } } });
    cu.addEventListener('click', function (e) {
      var b = e.target.closest('[data-acc]'), r = TOMA_ACT; if (!b || !r) return;
      if (b.dataset.acc === 'tipo') { r.plantilla = b.dataset.v; dbPut(r); pintarToma(); }
      else if (b.dataset.acc === 'tfoto-x') { if (!confirm('¿Quitar esta foto?')) return; (r.fotos[b.dataset.sec] || []).splice(+b.dataset.i, 1); r.abierta = b.dataset.sec; dbPut(r); pintarToma(); }
      else if (b.dataset.acc === 'tipo-x') { if (!confirm('¿Cambiar el tipo de puerta? Las respuestas que ya has puesto se conservan.')) return; r.plantilla = ''; dbPut(r); pintarToma(); }
    });
  }

  // ---------- Modo ejemplo (?demo=1): solo para ver el diseño, sin datos reales ----------
  function arrancarDemo() {
    datos = { demo: true, _ts: Date.now(), tecnico: { nombre: 'Antonio' },
      avisos: [
        { id: 'N-1', cliente: 'Comunidad Altos del Río', puerta: 'PEA-01 Portal', poblacion: 'Lorca', ruta: 'Lorca 12', urgente: true, motivo: 'Rotura por golpe', fecha: '23/12', orden: '1',
          ficha: { direccion: 'Calle Río Guadalentín 12, Lorca', obligatorias: ['Antes de abrir el cuadro, avisar al conserje: la puerta da a la salida de emergencia.'],
            informativas: ['El perro del bajo suele estar suelto por las mañanas.'], llave: 'Llavero Lorca 12 · llave azul', mando: 'Mando 3 del llavero', trinario: '',
            concertar: { nombre: 'María López', cargo: 'Presidenta', telefono: '600000000', notas: 'Mejor llamar por la tarde.' },
            queDice: 'Un coche ha golpeado la hoja y no cierra del todo.' } },
        { id: 'N-2', cliente: 'Comunidad Las Palmeras', puerta: 'BAR-01 Barrera parking', poblacion: 'Águilas', ruta: 'Águilas 2', motivo: 'Hace ruido al cerrar', fecha: '22/12', orden: '2' },
        { id: 'N-3', cliente: 'Edificio Torre Guadalentín', puerta: 'GAR-01 Garaje salida', poblacion: 'Lorca', ruta: 'Lorca 05', motivo: 'Mando no funciona', fecha: '21/12', hecho: true, estadoTxt: 'enviado a la oficina' }
      ],
      mantenimientos: [
        { id: 'P1', cliente: 'Residencial Puerta del Sol', puerta: 'GAR-01 Garaje entrada', poblacion: 'Lorca', ruta: 'Lorca 04', vencido: '20/12/2026', orden: '1',
          ficha: { direccion: 'Avenida de Europa 4, Lorca', obligatorias: [], informativas: ['Rampa con mucha pendiente: dejar el coche arriba.'], llave: 'Llavero Lorca 04', mando: '', trinario: '1-0-1-1-0-0-1-0',
            checklist: [{ nombre: 'Elementos mecánicos', puntos: [{ id: 'M1', texto: 'Verificar que el movimiento de la puerta no origina ruido ni chirrido' }, { id: 'M2', texto: 'Cerradura y pestillera: verificar firmeza, funcionamiento, limpieza y engrase' }] },
              { nombre: 'Elementos de seguridad', puntos: [{ id: 'S1', texto: 'Fotocélula exterior: verificar funcionamiento y limpieza' }] }] } },
        { id: 'P2', puertaId: 'P2', cliente: 'Edificio Alameda', puerta: 'GAR-01 Garaje', poblacion: 'Águilas', ruta: 'Águilas 1', vencido: '22/12/2026', orden: '2',
          ficha: { direccion: 'Calle Mayor 3, Águilas', obligatorias: [], informativas: [], toma: { plantilla: 'Batiente 1 hoja', fechaAnterior: '2021-05-04', anterior: { Q11: 'CHAPA CIEGA', Q14: '2300', Q22: 'Sí' } } } },
        { id: 'TD-P9', puertaId: 'P9', soloToma: true, cliente: 'Comunidad Mirasol', puerta: 'Puerta principal', poblacion: 'Lorca', ruta: 'Lorca 07', motivo: 'Toma de datos de la puerta', orden: '9',
          ficha: { direccion: 'Calle Río 7, Lorca', obligatorias: [], informativas: [], toma: { plantilla: '', anterior: {} } } }
      ],
      plantillasToma: {
        'Batiente 1 hoja': [{ sec: 'Hoja: acabado y medidas', orden: 1, id: 'Q11', txt: 'ACABADO', tipo: 'Opciones', ops: ['CHAPA CIEGA', 'CHAPA PERFORADA', 'BARROTERA'] },
          { sec: 'Hoja: acabado y medidas', orden: 2, id: 'Q14', txt: 'ALTO HOJA (En Mm , medida la hoja móvil de abajo a arriba)', tipo: 'Número', ops: [] },
          { sec: 'Banda de seguridad', orden: 3, id: 'Q22', txt: 'DISPONE DE BANDA DE SEGURIDAD', tipo: 'Opciones', ops: ['Sí', 'No'] },
          { sec: 'Observaciones', orden: 4, id: 'Q57', txt: 'CUALQUIER COMENTARIO,SUGERENCIA SOBRE TODA LA INSTALACIÓN', tipo: 'Texto', ops: [] }],
        'Corredera': [{ sec: 'Motor y cuadro', orden: 1, id: 'Q116', txt: 'MARCA DEL MOTOR', tipo: 'Texto', ops: [] }]
      } };
    vista('v-trabajo'); $('t-hola').textContent = 'Hola, Antonio'; estado('Modo ejemplo'); cargarPartes().then(pintar);
    $('t-pestanas').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; pestana = b.dataset.p; pintar(); });
    $('t-lista').addEventListener('click', function (e) { var t = e.target.closest('.tarjeta'); if (t) abrirFicha(t.dataset.id); });
  }
})();
