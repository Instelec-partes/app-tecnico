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
    if (b.accion === 'miTrabajo') return apiJson_(apiMiTrabajo_(t));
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
  return { ss: ss, correo: correo, nombre: nombre, rutas: rutas };
}

function apiIso_(dmy) {
  var m = String(dmy || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? m[3] + ('0' + m[2]).slice(-2) + ('0' + m[1]).slice(-2) : '';
}

function apiMiTrabajo_(t) {
  var ss = t.ss;
  var hoy = Utilities.formatDate(new Date(), ZONA, 'yyyyMMdd');
  var clientes = {}, puertas = {};
  apiTabla_(ss, 'Clientes').forEach(function (c) { clientes[c['ID']] = c; });
  apiTabla_(ss, 'Puertas').forEach(function (p) { puertas[p['ID']] = p; });
  var nombre = String(t.nombre).toLowerCase();
  var rutas = t.rutas.map(function (r) { return r.toLowerCase(); });

  function datosPuerta(idP) {
    var p = puertas[idP] || {}, c = clientes[p['Cliente']] || {};
    return { cliente: c['Nombre'] || '', puerta: p['Nombre'] || idP || '', poblacion: c['Población'] || '',
      ruta: p['Ruta propia'] || c['Ruta'] || '', ficha: apiFicha_(p, c) };
  }

  var avisos = [], mant = [], conAvisoPendiente = {};
  apiTabla_(ss, 'Avisos').forEach(function (a) {
    if (String(a['Operario']).toLowerCase() !== nombre) return;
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
    var it = { id: a['ID'], ficha: d.ficha, cliente: d.cliente, puerta: d.puerta, poblacion: d.poblacion, ruta: d.ruta,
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
    var d = datosPuerta(id);
    if (rutas.indexOf(String(d.ruta).toLowerCase()) < 0) return;
    mant.push({ id: id, ficha: d.ficha, cliente: d.cliente, puerta: d.puerta, poblacion: d.poblacion, ruta: d.ruta,
      vencido: p['Próxima revisión'], orden: prox, hecho: false });
  });

  return { ok: true, tecnico: { nombre: t.nombre }, rutas: t.rutas, avisos: avisos, mantenimientos: mant, hoy: hoy };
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

// Prueba desde el editor (no hace falta usuario de Firebase)
function probarMiTrabajo() {
  var ss = SpreadsheetApp.openById(HOJA_ID);
  var t = { ss: ss, correo: 'prueba', nombre: 'Antonio', rutas: [] };
  t.rutas = apiTabla_(ss, 'Rutas').filter(function (r) { return r['Operario'] === 'Antonio'; }).map(function (r) { return r['Ruta']; });
  Logger.log(JSON.stringify(apiMiTrabajo_(t), null, 1));
}
