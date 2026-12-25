// =====================================================================
//  INSTELEC · Servicio para la app del técnico (proyecto aparte)
//  Comprueba el usuario de Firebase y devuelve solo SU trabajo.
//  Copia de referencia: el código que se ejecuta está en Apps Script.
// =====================================================================
var HOJA_ID = '1pqg7IYO4ADbTpSK1xbMJsEeuVxfq0LE4lA_DWoVMNzI';
var FIREBASE_API_KEY = 'AIzaSyAggQR3CRkjrq7auppKX0hlrvQgr51lmdo'; // clave pública del proyecto (no es una contraseña)
var ZONA = 'Europe/Madrid';

function doGet() {
  return ContentService.createTextOutput('INSTELEC · servicio del técnico');
}

function doPost(e) {
  try {
    var b = JSON.parse(e.postData.contents || '{}');
    var correo = apiVerificar_(b.idToken);
    var t = apiTecnico_(correo);
    if (b.accion === 'miTrabajo') { var fh = apiFueraHorario_(t.p); if (fh) return apiJson_({ ok: false, error: fh, fueraHorario: true }); return apiJson_(apiMiTrabajo_(t)); }
    if (b.accion === 'enviarParte') return apiJson_(apiEnviarParte_(t, b.parte || {}));
    if (b.accion === 'enviarToma') return apiJson_(apiEnviarToma_(t, b.toma || {}));
    throw new Error('Acción desconocida');
  } catch (err) {
    return apiJson_({ ok: false, error: String(err && err.message || err) });
  }
}

function apiJson_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Comprueba con Google que el pase de sesión es válido y devuelve el correo
function apiVerificar_(token) {
  if (!token) throw new Error('No autorizado');
  var cache = CacheService.getScriptCache();
  var clave = 'tk_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  var c = cache.get(clave);
  if (c) return c;
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) throw new Error('No autorizado');
  var u = (JSON.parse(r.getContentText()).users || [])[0];
  if (!u || !u.email || u.disabled) throw new Error('No autorizado');
  var correo = String(u.email).toLowerCase();
  cache.put(clave, correo, 600);
  return correo;
}

function apiTabla_(ss, nombre) {
  var sh = ss.getSheetByName(nombre);
  if (!sh || sh.getLastRow() < 1) return [];
  var v = sh.getDataRange().getDisplayValues(), cab = v.shift();
  return v.filter(function (f) { return f.join('') !== ''; }).map(function (f) {
    var o = {}; cab.forEach(function (c, i) { if (c) o[c] = String(f[i]).trim(); }); return o;
  });
}

function apiSi_(v) { return /^s/i.test(String(v || '').trim()); }

// Busca al técnico en «Personal» por su correo
function apiTecnico_(correo) {
  var ss = SpreadsheetApp.openById(HOJA_ID);
  var p = apiTabla_(ss, 'Personal').filter(function (x) { return String(x['Correo']).toLowerCase() === correo; })[0];
  if (!p) throw new Error('No autorizado: este correo no está en Personal');
  if (!apiSi_(p['Activo'])) throw new Error('Usuario desactivado. Habla con la oficina.');
  var nombre = p['Nombre'];
  var rutas = String(p['Rutas'] || '').split(/[,;\n]/).map(function (s) { return s.trim(); }).filter(String);
  if (!rutas.length) {
    rutas = apiTabla_(ss, 'Rutas').filter(function (r) {
      return String(r['Operario']).toLowerCase() === String(nombre).toLowerCase();
    }).map(function (r) { return r['Ruta']; });
  }
  return { ss: ss, correo: correo, nombre: nombre, rutas: rutas, p: p };
}

function apiIso_(dmy) {
  var m = String(dmy || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? m[3] + ('0' + m[2]).slice(-2) + ('0' + m[1]).slice(-2) : '';
}

function apiMiTrabajo_(t) {
  var ss = t.ss;
  var hoy = Utilities.formatDate(new Date(), ZONA, 'yyyyMMdd');
  var clientes = {}, puertas = {};
  var tareas = apiTabla_(ss, 'Tareas'), familias = apiTabla_(ss, 'Familias').sort(function (x, y) { return (Number(x['Orden']) || 0) - (Number(y['Orden']) || 0); });
  // Checklist de una puerta (las tareas que tiene asignadas, por familias)
  function checklistDe(p) {
    var ids = String(p['Checklist'] || '').split(',').map(function (x) { return x.trim(); }).filter(String);
    if (!ids.length) return null;
    var fs = familias.map(function (f) {
      return { nombre: f['Familia'], puntos: tareas.filter(function (t) { return t['Familia'] === f['Letra'] && ids.indexOf(t['ID']) >= 0; })
        .map(function (t) { return { id: t['ID'], texto: t['Tarea'] }; }) };
    }).filter(function (f) { return f.puntos.length; });
    return fs.length ? fs : null;
  }
  apiTabla_(ss, 'Clientes').forEach(function (c) { clientes[c['ID']] = c; });
  apiTabla_(ss, 'Puertas').forEach(function (p) { puertas[p['ID']] = p; });
  var nombre = String(t.nombre).toLowerCase();
  var rutas = t.rutas.map(function (r) { return r.toLowerCase(); });

  function datosPuerta(idP) {
    var p = puertas[idP] || {}, c = clientes[p['Cliente']] || {};
    return { cliente: c['Nombre'] || '', puerta: p['Nombre'] || idP || '', poblacion: c['Población'] || '',
      ruta: p['Ruta propia'] || c['Ruta'] || '', ficha: apiFicha_(p, c) };
  }

  var avisos = [], mant = [], conAvisoPendiente = {}, mantHecho = {}, listados = {};
  // Toma de datos pedida desde la oficina: la última toma de esa puerta sirve para rellenar el formulario
  var hayToma = Object.keys(puertas).some(function (id) { return apiSi_(puertas[id]['Pedir toma de datos']); });
  var tomasAct = {};
  if (hayToma && ss.getSheetByName('Tomas de datos')) apiTabla_(ss, 'Tomas de datos').forEach(function (x) {
    if (x['Puerta'] && x['Estado'] === 'Actual') tomasAct[x['Puerta']] = x;
  });
  function tomaDe(idP) {
    var x = tomasAct[idP], d = {};
    if (x) { try { d = JSON.parse(x['Datos'] || '{}'); } catch (e) {} }
    return { plantilla: x ? x['Plantilla'] : String((puertas[idP] || {})['Plantilla toma'] || ''), anterior: d, fechaAnterior: x ? String(x['Fecha'] || '').slice(0, 10) : '' };
  }
  var tablaAv = apiTabla_(ss, 'Avisos');
  tablaAv.forEach(function (a) {
    if (/anulad/i.test(a['Estado'] || '')) return; // los anulados no cuentan como hechos
    if (/manten/i.test(a['Tipo'] || '') && !/^pendiente/i.test(a['Estado'] || '')) {
      var f = apiIso_(a['Fecha firma']) || apiIso_(a['Salida']) || apiIso_(a['Fecha']);
      if (f && (!mantHecho[a['Puerta']] || f > mantHecho[a['Puerta']])) mantHecho[a['Puerta']] = f;
    }
  });
  tablaAv.forEach(function (a) {
    if (String(a['Operario']).toLowerCase() !== nombre) return;
    if (/anulad/i.test(a['Estado'] || '')) return;
    var tipo = String(a['Tipo'] || '');
    if (/gesti/i.test(tipo)) return;
    var estado = String(a['Estado'] || '');
    var pendiente = /^pendiente/i.test(estado);
    var hechoEl = apiIso_(a['Fecha firma']) || apiIso_(a['Salida']);
    var hecho = !pendiente && hechoEl === hoy;
    if (!pendiente && !hecho) return;
    if (pendiente) conAvisoPendiente[a['Puerta']] = true;
    var d = datosPuerta(a['Puerta']);
    d.ficha.queDice = a['Qué dice el cliente'] || '';
    var pA = puertas[a['Puerta']] || {};
    if (/manten/i.test(tipo) ? apiSi_(pA['Checklist activo']) : apiSi_(a['Checklist en el parte'])) d.ficha.checklist = checklistDe(pA);
    if (apiSi_(pA['Pedir toma de datos'])) { d.ficha.toma = tomaDe(a['Puerta']); listados[a['Puerta']] = true; }
    var it = { id: a['ID'], puertaId: a['Puerta'], ficha: d.ficha, cliente: d.cliente, puerta: d.puerta, poblacion: d.poblacion, ruta: d.ruta,
      urgente: apiSi_(a['Urgente']), motivo: a['Motivo'] || a['Qué dice el cliente'] || '',
      fecha: String(a['Fecha'] || '').slice(0, 5), orden: apiIso_(a['Fecha']) + String(a['Fecha']).slice(11),
      hecho: hecho, estadoTxt: hecho ? 'enviado a la oficina' : '' };
    (/manten/i.test(tipo) ? mant : avisos).push(it);
  });

  // Mantenimientos vencidos de sus rutas que aún no tienen aviso
  Object.keys(puertas).forEach(function (id) {
    var p = puertas[id];
    if (!apiSi_(p['Tiene mantenimiento']) || conAvisoPendiente[id]) return;
    var prox = apiIso_(p['Próxima revisión']);
    if (!prox || prox > hoy) return;
    if (mantHecho[id] && mantHecho[id] >= prox) return; // ya hecho, pendiente de que la oficina lo revise
    var d = datosPuerta(id);
    if (rutas.indexOf(String(d.ruta).toLowerCase()) < 0) return;
    if (apiSi_(p['Checklist activo'])) d.ficha.checklist = checklistDe(p);
    if (apiSi_(p['Pedir toma de datos'])) { d.ficha.toma = tomaDe(id); listados[id] = true; }
    mant.push({ id: id, puertaId: id, ficha: d.ficha, cliente: d.cliente, puerta: d.puerta, poblacion: d.poblacion, ruta: d.ruta,
      vencido: p['Próxima revisión'], orden: prox, hecho: false });
  });

  // Puertas con toma de datos pedida que no tienen ningún trabajo en su lista (de sus rutas o sin ruta)
  Object.keys(puertas).forEach(function (id) {
    var p = puertas[id];
    if (!apiSi_(p['Pedir toma de datos']) || listados[id]) return;
    var d = datosPuerta(id);
    if (d.ruta && rutas.indexOf(String(d.ruta).toLowerCase()) < 0) return;
    d.ficha.toma = tomaDe(id);
    mant.push({ id: 'TD-' + id, puertaId: id, soloToma: true, ficha: d.ficha, cliente: d.cliente, puerta: d.puerta, poblacion: d.poblacion, ruta: d.ruta,
      motivo: 'Toma de datos de la puerta', orden: '99999999', hecho: false });
  });
  var plantillasToma = null;
  if (hayToma && ss.getSheetByName('Plantillas toma de datos')) {
    plantillasToma = {};
    apiTabla_(ss, 'Plantillas toma de datos').forEach(function (q) {
      if (/^n/i.test(q['Activa'] || '')) return;
      (plantillasToma[q['Plantilla']] = plantillasToma[q['Plantilla']] || []).push({ sec: q['Sección'], orden: Number(q['Orden']) || 0, id: q['ID pregunta'],
        txt: q['Pregunta'], tipo: q['Tipo'], ops: String(q['Opciones'] || '').split(' ; ').filter(String), foto: !/^n/i.test(q['Pide foto'] || 'Sí') });
    });
    Object.keys(plantillasToma).forEach(function (k) { plantillasToma[k].sort(function (a, b) { return a.orden - b.orden; }); });
  }

  var cfg = {};
  apiTabla_(ss, 'Configuración').forEach(function (f) { cfg[f['Clave']] = f['Valor']; });
  var preg = apiTabla_(ss, 'Listas').filter(function (x) { return x['Lista'] === 'Preguntas de verificación final' && (!('Activa' in x) || x['Activa'] === '' || apiSi_(x['Activa'])); })
    .map(function (x) { return x['Valor']; }).filter(String);
  return { ok: true, tecnico: { nombre: t.nombre }, rutas: t.rutas, avisos: avisos, mantenimientos: mant, hoy: hoy,
    verificacion: preg, plantillasToma: plantillasToma, margenCita: Number(cfg['Llamar antes de ir · minutos antes']) || 60 };
}

// Datos de la ficha del aviso (lo que ve el técnico antes de empezar)
function apiFicha_(p, c) {
  var ind = String(p['Indicaciones antes de intervenir'] || '').trim();
  var conc = String(p['Concertar visita'] || '').trim();
  var tel = (conc.match(/(\+?\d[\d\s]{7,}\d)/) || [])[1] || '';
  var foto = String(p['Foto'] || '').trim();
  return {
    direccion: [c['Dirección'], c['Población']].filter(String).join(', '),
    coordenadas: String(p['Coordenadas'] || c['Coordenadas'] || '').replace(/\s+/g, ''),
    foto: /^https?:\/\//.test(foto) ? foto : '',
    obligatorias: ind ? [ind] : [],
    informativas: [],
    llave: apiSi_(p['Llave mecánica']) ? 'En el llavero de la ruta' : '',
    mando: apiSi_(p['Mando']) ? 'En el llavero de la ruta' : '',
    trinario: String(p['Código trinario'] || '').trim(),
    concertar: conc ? { texto: conc, telefono: tel.replace(/\s/g, ''), notas: String(p['Concertar visita · notas'] || '').trim() } : null
  };
}

// ---------- Recibir un parte del técnico ----------
var API_COLS_PARTE = ['ID envío app', 'Rematar', 'Autoevaluación', 'Llamar antes de ir', 'Checklist operario'];

function apiFecha_(ms, conHora) { return ms ? Utilities.formatDate(new Date(Number(ms)), ZONA, conHora ? 'dd/MM/yyyy HH:mm' : 'dd/MM/yyyy') : ''; }

function apiCarpetaFotos_() {
  var it = DriveApp.getFoldersByName('Fotos partes');
  return it.hasNext() ? it.next() : DriveApp.createFolder('Fotos partes');
}
// Guarda una imagen (dataURL) en Drive y devuelve la ruta que entiende la oficina
function apiGuardarImagen_(dataUrl, nombre) {
  var m = String(dataUrl || '').match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (!m) return '';
  var ext = m[1] === 'image/png' ? 'png' : 'jpg';
  var f = apiCarpetaFotos_().createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], nombre + '.' + ext));
  return 'Fotos partes/' + f.getName();
}

function apiAsegurarColumnas_(sh, nombres) {
  var cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  var falta = nombres.filter(function (n) { return cab.indexOf(n) < 0; });
  if (falta.length) sh.getRange(1, cab.length + 1, 1, falta.length).setValues([falta]);
  return cab.concat(falta);
}

function apiEnviarParte_(t, p) {
  if (!p.uuid || !p.itemId) throw new Error('Parte incompleto');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var ss = t.ss, sh = ss.getSheetByName('Avisos');
    var cab = apiAsegurarColumnas_(sh, API_COLS_PARTE);
    var col = function (c) { return cab.indexOf(c); };
    var v = sh.getDataRange().getValues(), dv = sh.getDataRange().getDisplayValues();
    var fila = -1, i;
    for (i = 1; i < v.length; i++) if (String(v[i][col('ID envío app')]) === p.uuid) return { ok: true, id: v[i][col('ID')], repetido: true };
    var ahora = new Date(), nombre = String(t.nombre);
    var esMant = false, idAviso = '', puertaId = '';
    for (i = 1; i < v.length; i++) if (String(v[i][col('ID')]) === String(p.itemId)) { fila = i; break; }
    if (fila >= 0) {
      if (String(v[fila][col('Operario')]).toLowerCase() !== nombre.toLowerCase()) throw new Error('Este aviso ya no está asignado a ti');
      if (!/^pendiente/i.test(String(v[fila][col('Estado')]))) throw new Error('Este aviso ya no está pendiente (lo ha cambiado la oficina)');
      idAviso = String(v[fila][col('ID')]); puertaId = String(v[fila][col('Puerta')]);
      esMant = /manten/i.test(String(v[fila][col('Tipo')]));
    } else {
      // Mantenimiento de una puerta de sus rutas: se crea el aviso
      var pu = apiTabla_(ss, 'Puertas').filter(function (x) { return x['ID'] === String(p.itemId); })[0];
      if (!pu) throw new Error('No encuentro esta puerta en la oficina');
      var cl = apiTabla_(ss, 'Clientes').filter(function (x) { return x['ID'] === pu['Cliente']; })[0] || {};
      var ruta = String(pu['Ruta propia'] || cl['Ruta'] || '').toLowerCase();
      if (t.rutas.map(function (r) { return r.toLowerCase(); }).indexOf(ruta) < 0) throw new Error('Esta puerta ya no es de tus rutas');
      esMant = true; puertaId = pu['ID'];
      var anio = Utilities.formatDate(ahora, ZONA, 'yyyy'), max = 0;
      for (i = 1; i < v.length; i++) { var mm = String(v[i][col('ID')]).match(/^[A-Z]-(\d{4})-(\d+)$/); if (mm && mm[1] === anio) max = Math.max(max, Number(mm[2])); }
      idAviso = 'M-' + anio + '-' + ('000' + (max + 1)).slice(-4);
      var nueva = cab.map(function () { return ''; });
      var pon = function (c, x) { if (col(c) >= 0) nueva[col(c)] = x; };
      pon('ID', idAviso); pon('Tipo', 'Mantenimiento'); pon('Puerta', puertaId); pon('Cliente', pu['Cliente']); pon('Fecha', ahora);
      pon('Motivo', 'Mantenimiento preventivo programado'); pon('Trabajo realizado', 'Labores de mantenimiento'); pon('Operario', nombre);
      pon('Urgente', 'No'); pon('Enviar urgente', 'No'); pon('Checklist en el parte', 'No'); pon('Cargo', 'Sin cargo'); pon('Estado', 'Pendiente');
      sh.appendRow(nueva);
      fila = sh.getLastRow() - 1;
    }
    var r = fila + 1, base = idAviso + '_' + Utilities.formatDate(ahora, ZONA, 'yyyyMMdd-HHmmss');
    var poner = function (c, x) { if (col(c) >= 0) sh.getRange(r, col(c) + 1).setValue(x); };
    var mat = (p.material || []).filter(function (x) { return String(x).trim(); }).join('\n');
    var rem = p.remate && p.remate.v === 'si' ? 'Sí: ' + p.remate.que + (p.remate.cuando ? ' · cuándo: ' + p.remate.cuando : '') : 'No';
    var auto = (p.auto || []).map(function (a) { return (a.v === 'si' ? '✔ ' : '✘ ') + a.p + (a.v === 'no' && a.m ? ' — ' + a.m : ''); }).join('\n');
    var ll = '';
    if (p.llamada) {
      ll = (p.llamada.tipo === 'hablado' ? 'Ha hablado con él' : 'Ha llamado') + ' el ' + apiFecha_(p.llamada.ts, true);
      if (p.llamada.cita && p.llamada.cita.dia) ll += ' · quedado el ' + p.llamada.cita.dia.split('-').reverse().join('/') + (p.llamada.cita.hora ? ' a las ' + p.llamada.cita.hora : '') + (p.llamada.cita.nota ? ' (' + p.llamada.cita.nota + ')' : '');
      if (p.llamada.nocontesta) ll += ' · no contestaba';
    }
    poner('Qué has hecho', String(p.que || ''));
    poner('Material', mat);
    if (p.fotoAntes) poner('Foto antes', apiGuardarImagen_(p.fotoAntes, base + '_antes'));
    if (p.fotoDespues) poner('Foto después', apiGuardarImagen_(p.fotoDespues, base + '_despues'));
    if (p.firma) { poner('Firma', apiGuardarImagen_(p.firma, base + '_firma')); poner('Firmante', String(p.firmante || '')); poner('Fecha firma', apiFecha_(p.enviado, false)); }
    poner('Llegada', apiFecha_(p.abierto, true));
    poner('Salida', apiFecha_(p.enviado, true));
    if (p.leido) { poner('Leído por', nombre); poner('Leído el', apiFecha_(p.leido, true)); }
    poner('Rematar', rem);
    if (auto) poner('Autoevaluación', auto);
    if (ll) poner('Llamar antes de ir', ll);
    if (p.checklist && p.checklist.length) {
      var chk = p.checklist.map(function (f) {
        return { nombre: String(f.nombre || ''), puntos: (f.puntos || []).map(function (q) {
          var e = /^(ok|mal|na)$/.test(q.estado) ? q.estado : 'na', o = { id: String(q.id || ''), texto: String(q.texto || ''), estado: e };
          if (e === 'mal') { o.ocurre = String(q.ocurre || '').trim().slice(0, 300); o.solucion = String(q.solucion || '').trim().slice(0, 300); }
          return o;
        }) };
      });
      poner('Checklist operario', JSON.stringify(chk));
    }
    poner('ID envío app', p.uuid);
    poner('Estado', 'Por revisar');
    SpreadsheetApp.flush();
    if (esMant) apiProximaRevision_(ss, puertaId, new Date(Number(p.enviado) || ahora.getTime()));
    return { ok: true, id: idAviso };
  } finally { lock.releaseLock(); }
}

// La próxima revisión se cuenta desde el día de la revisión
function apiProximaRevision_(ss, puertaId, dia) {
  var sh = ss.getSheetByName('Puertas'), v = sh.getDataRange().getValues(), cab = v[0].map(String);
  var cId = cab.indexOf('ID'), cMes = cab.indexOf('Revisión cada (meses)'), cProx = cab.indexOf('Próxima revisión');
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][cId]) !== puertaId) continue;
    var meses = Number(v[i][cMes]);
    if (!meses) return; // sin periodo: la decide la oficina
    var d = new Date(dia.getFullYear(), dia.getMonth() + meses, dia.getDate());
    sh.getRange(i + 1, cProx + 1).setValue(d);
    return;
  }
}

// Prueba desde el editor (no hace falta usuario de Firebase)
function probarMiTrabajo() {
  var ss = SpreadsheetApp.openById(HOJA_ID);
  var t = { ss: ss, correo: 'prueba', nombre: 'Antonio', rutas: [] };
  t.rutas = apiTabla_(ss, 'Rutas').filter(function (r) { return r['Operario'] === 'Antonio'; }).map(function (r) { return r['Ruta']; });
  Logger.log(JSON.stringify(apiMiTrabajo_(t), null, 1));
}

// Prueba del parte desde el editor: comprueba permisos de Drive (no escribe en la hoja)
function probarPermisosParte() {
  var c = apiCarpetaFotos_();
  Logger.log('Carpeta de fotos: ' + c.getName() + ' · ' + c.getUrl());
}

// ---------- Recibir una toma de datos del técnico ----------
function apiEnviarToma_(t, x) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var ss = t.ss, sh = ss.getSheetByName('Tomas de datos');
    if (!sh) throw new Error('Falta la pestaña «Tomas de datos»');
    apiAsegurarColumnas_(sh, ['ID envío app', 'Fotos']);
    var v = sh.getDataRange().getValues(), cab = v[0].map(String), col = function (c) { return cab.indexOf(c); };
    var uuid = String(x.uuid || '');
    for (var i = 1; i < v.length; i++) if (uuid && String(v[i][col('ID envío app')]) === uuid) return { ok: true, id: String(v[i][col('ID')]), repetido: true };
    var idP = String(x.puerta || '');
    var pu = apiTabla_(ss, 'Puertas').filter(function (p) { return p['ID'] === idP; })[0];
    if (!pu) throw new Error('No encuentro la puerta');
    if (!x.plantilla) throw new Error('Falta el tipo de puerta (plantilla)');
    var ahora = new Date(Number(x.enviado) || Date.now());
    var id = 'T-A' + Utilities.formatDate(ahora, ZONA, 'yyMMddHHmmss');
    var fila = cab.map(function () { return ''; });
    var pon = function (c, val) { if (col(c) >= 0) fila[col(c)] = val; };
    pon('ID', id); pon('Puerta', idP); pon('Cliente', pu['Cliente']); pon('Fecha', Utilities.formatDate(ahora, ZONA, 'yyyy-MM-dd HH:mm'));
    var fotos = {};
    Object.keys(x.fotos || {}).forEach(function (sec, i) {
      fotos[sec] = (x.fotos[sec] || []).slice(0, 2).map(function (d, k) {
        return apiGuardarImagen_(d, 'Toma_' + idP + '_' + id + '_' + i + '_' + (k + 1));
      }).filter(String);
    });
    pon('Fotos', JSON.stringify(fotos));
    pon('Plantilla', String(x.plantilla)); pon('Estado', 'Por revisar'); pon('Realizada por', t.nombre); pon('Origen', 'App del técnico');
    pon('Datos', JSON.stringify(x.datos || {})); pon('ID envío app', uuid);
    sh.getRange(sh.getLastRow() + 1, 1, 1, fila.length).setNumberFormat('@').setValues([fila]);
    var shP = ss.getSheetByName('Puertas'), vp = shP.getDataRange().getValues(), cp = vp[0].map(String);
    for (var k = 1; k < vp.length; k++) if (String(vp[k][cp.indexOf('ID')]) === idP) { if (cp.indexOf('Pedir toma de datos') >= 0) shP.getRange(k + 1, cp.indexOf('Pedir toma de datos') + 1).setValue('No'); break; }
    return { ok: true, id: id };
  } finally { lock.releaseLock(); }
}

// Horario en que el técnico puede usar la app (Personal › «Horario app»). Vacío = sin límite.
// Los partes hechos dentro del horario se reciben siempre, aunque lleguen después (sin cobertura).
function apiFueraHorario_(p) {
  var o = {}; try { o = JSON.parse((p && p['Horario app']) || '{}') || {}; } catch (e) { return ''; }
  if (!Object.keys(o).length) return '';
  var ahora = new Date(), dia = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab'][Number(Utilities.formatDate(ahora, ZONA, 'u')) % 7];
  var hm = Utilities.formatDate(ahora, ZONA, 'HH:mm'), x = o[dia] || {};
  if (!x.on) return 'Hoy no tienes la app disponible. Si lo necesitas, habla con la oficina.';
  var tramos = [x.m, x.t].filter(Boolean);
  if (!tramos.length) return '';
  var dentro = tramos.some(function (tr) { var m = String(tr).match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/); if (!m) return true;
    var a = ('0' + m[1]).slice(-2) + ':' + m[2], b = ('0' + m[3]).slice(-2) + ':' + m[4]; return hm >= a && hm <= b; });
  return dentro ? '' : 'Fuera de tu horario (' + tramos.join(' y ') + '). Si lo necesitas, habla con la oficina.';
}
