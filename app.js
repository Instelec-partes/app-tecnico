/* INSTELEC · App del técnico — piezas 1 (entrar) y 2 (Mi trabajo) */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var DEMO = /[?&]demo=1/.test(location.search);
  var auth = null, usuario = null, datos = null, refrescando = false;
  var pestana = leer('mt_pestana') || 'avisos';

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
    refrescar();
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
    if (!window.API_URL) { estado(datos ? 'Datos guardados de las ' + hora(datos._ts) : 'La conexión con la oficina se activará en breve.', true); return; }
    if (!navigator.onLine) { estado(datos ? 'Sin cobertura · datos de las ' + hora(datos._ts) : 'Sin cobertura', true); return; }
    refrescando = true; estado('Actualizando…');
    usuario.getIdToken()
      .then(function (token) {
        return fetch(window.API_URL, { method: 'POST', body: JSON.stringify({ idToken: token, accion: 'miTrabajo' }) });
      })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.error || 'Error');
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
    h += '</div>';
    if (it.motivo && !hecho) h += '<div class="motivo">' + esc(it.motivo) + '</div>';
    if (hecho) h += '<div class="estado-h">Hecho hoy · ' + esc(it.estadoTxt || 'enviado a la oficina') + '</div>';
    return h + '</button>';
  }

  function pintar() {
    var L = $('t-lista');
    document.querySelectorAll('#t-pestanas button').forEach(function (b) { b.classList.toggle('on', b.dataset.p === pestana); });
    if (!datos) { L.innerHTML = '<div class="vacio">' + (window.API_URL ? 'Cargando tu trabajo…' : 'Aquí verás tus avisos y mantenimientos.') + '</div>'; $('n-avisos').textContent = ''; $('n-mant').textContent = ''; return; }
    var av = (datos.avisos || []).map(function (x) { x.clase = 'aviso'; return x; });
    var mt = (datos.mantenimientos || []).map(function (x) { x.clase = 'mant'; return x; });
    var pend = function (a) { return a.filter(function (x) { return !x.hecho; }); };
    $('n-avisos').textContent = '(' + pend(av).length + ')';
    $('n-mant').textContent = '(' + pend(mt).length + ')';
    var lista = pestana === 'avisos' ? av : pestana === 'mant' ? mt : av.concat(mt);
    var p = pend(lista), hechos = lista.filter(function (x) { return x.hecho; });
    p.sort(function (a, b) { return (b.urgente ? 1 : 0) - (a.urgente ? 1 : 0) || String(a.orden || '').localeCompare(String(b.orden || '')); });
    var h = datos.demo ? '<div class="demo">Datos de ejemplo: así se verá la pantalla.</div>' : '';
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
    // 5 · Concertar visita
    if (f.concertar && (f.concertar.texto || f.concertar.nombre || f.concertar.telefono)) h += '<button class="f-concertar" id="f-concertar"><span>📞 Concertar visita</span><span>›</span></button>';
    // 6 · El aviso
    h += '<div class="f-caja f-aviso"><div class="tit">' + (it.clase === 'mant' ? 'MANTENIMIENTO' : 'EL AVISO') + '</div>';
    if (it.urgente) h += '<p><span class="chip urg">URGENTE</span></p>';
    if (it.clase === 'mant' && it.vencido) h += '<p>Tocaba el ' + esc(it.vencido) + '</p>';
    if (it.motivo) h += '<p><b>' + esc(it.motivo) + '</b></p>';
    if (f.queDice) h += '<p class="cliente">«' + esc(f.queDice) + '»</p>';
    if (!it.urgente && !it.motivo && !f.queDice && !(it.clase === 'mant' && it.vencido)) h += '<p>Sin más detalles.</p>';
    h += '</div>';
    $('f-cuerpo').innerHTML = h;
    // Pie
    var falta = obl.length && !leido(it);
    $('f-hacer').disabled = !!falta || !!it.hecho;
    $('f-hacer').textContent = it.hecho ? 'PARTE ENVIADO' : 'HACER PARTE';
    $('f-pie-txt').textContent = it.hecho ? '' : falta ? 'Lee lo IMPORTANTE y pulsa «LEÍDO» para poder empezar.' : '';
  }

  function abrirHoja(titulo, html) { $('hoja-tit').textContent = titulo; $('hoja-cuerpo').innerHTML = html; $('hoja').hidden = false; }
  function cerrarHoja() { $('hoja').hidden = true; }

  function prepararFicha() {
    $('f-volver').addEventListener('click', function () { if (history.state && history.state.v === 'ficha') history.back(); else cerrarFicha(); });
    window.addEventListener('popstate', function () { cerrarHoja(); if (fichaActual) cerrarFicha(); });
    $('f-cuerpo').addEventListener('click', function (e) {
      if (!fichaActual) return;
      if (e.target.id === 'f-leido') {
        // Se guarda en el dispositivo; se enviará a la oficina con el parte
        guardar(claveLeido(fichaActual), JSON.stringify({ ts: Date.now() }));
        pintarFicha(); flot('Anotado: indicaciones leídas.');
      }
      if (e.target.closest('#f-concertar')) {
        var c = (fichaActual.ficha || {}).concertar || {};
        var h = '';
        if (c.texto) h += '<div class="dato"><small>Persona de contacto</small>' + esc(c.texto) + '</div>';
        if (c.nombre) h += '<div class="dato"><small>Nombre</small>' + esc(c.nombre) + (c.cargo ? ' · ' + esc(c.cargo) : '') + '</div>';
        if (c.notas) h += '<div class="dato"><small>Notas de la oficina</small>' + esc(c.notas) + '</div>';
        if (c.telefono) h += '<a class="llamar" href="tel:' + esc(String(c.telefono).replace(/\s/g, '')) + '">Llamar · ' + esc(c.telefono) + '</a>';
        abrirHoja('Concertar visita', h);
      }
    });
    $('hoja-cerrar').addEventListener('click', cerrarHoja);
    $('hoja').addEventListener('click', function (e) { if (e.target.id === 'hoja') cerrarHoja(); });
    $('f-hacer').addEventListener('click', function () { flot('El parte llegará en la próxima versión.'); });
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
          ficha: { direccion: 'Avenida de Europa 4, Lorca', obligatorias: [], informativas: ['Rampa con mucha pendiente: dejar el coche arriba.'], llave: 'Llavero Lorca 04', mando: '', trinario: '1-0-1-1-0-0-1-0' } },
        { id: 'P2', cliente: 'Edificio Alameda', puerta: 'GAR-01 Garaje', poblacion: 'Águilas', ruta: 'Águilas 1', vencido: '22/12/2026', orden: '2' }
      ] };
    vista('v-trabajo'); $('t-hola').textContent = 'Hola, Antonio'; estado('Modo ejemplo'); pintar();
    $('t-pestanas').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; pestana = b.dataset.p; pintar(); });
    $('t-lista').addEventListener('click', function (e) { var t = e.target.closest('.tarjeta'); if (t) abrirFicha(t.dataset.id); });
  }
})();
