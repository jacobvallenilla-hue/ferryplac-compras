// Ferryplac · Compras inteligentes — lógica de la página compartida (sin Firebase).
// Aquí está todo lo que no depende de la nube: comprimir, partir en trozos, armar
// la app con sus datos y el puente de mensajes con la app (iframe).
// La conexión real con Firebase está en nube-firebase.mjs.

export const BLOQUES = ['modelo', 'catp', 'qt', 'masisa'];
export const MARCA = n => `/*FP:DATOS:${n}*/`;
export const TROZO = 900_000; // bytes por documento de Firestore (límite 1 MiB)
export const ROLES_TEXTO = 'administrador o con permiso de Ventas';

/* ---------- compresión ---------- */
export async function comprimir(texto) {
  const s = new Blob([texto]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
export async function descomprimir(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(s).text();
}
export function partir(bytes, tam = TROZO) {
  const out = [];
  for (let i = 0; i < bytes.length; i += tam) out.push(bytes.subarray(i, i + tam));
  return out.length ? out : [new Uint8Array(0)];
}
export function unir(partes) {
  const total = partes.reduce((s, p) => s + p.length, 0);
  const u = new Uint8Array(total);
  let o = 0;
  for (const p of partes) { u.set(p, o); o += p.length; }
  return u;
}

/* ---------- datos del HTML ---------- */
const ID_HTML = { modelo: 'model', catp: 'catpdata', qt: 'qtdata', masisa: 'masisaTpl' };

// Lee un Ferryplac_Compras_<fecha>.html completo y devuelve sus datos.
export function extraerDatosDeHtml(html) {
  const datos = {};
  for (const n of BLOQUES) {
    const re = new RegExp(`<script id="${ID_HTML[n]}"[^>]*>([\\s\\S]*?)</script>`);
    const m = html.match(re);
    if (!m) { if (n === 'modelo') throw new Error('El archivo no parece un HTML de Ferryplac Compras (no trae datos del ERP).'); continue; }
    const t = m[1].trim();
    if (!t || t.startsWith('/*FP:DATOS')) continue;
    if (n !== 'masisa') {
      try { JSON.parse(t); } catch { throw new Error(`Los datos «${n}» del archivo están dañados.`); }
    }
    datos[n] = t;
  }
  if (!datos.modelo) throw new Error('El archivo no trae datos del ERP (es la versión sin datos).');
  const corte = (() => { try { return JSON.parse(datos.modelo).corte || ''; } catch { return ''; } })();
  return { datos, corte, ferias: extraerFerias(html) };
}

// Compromisos de feria que el HTML trae escritos en el código (const FERIA_EMB = {...};).
// En la nube no van en la app pública: se guardan en compras_estado/fp2_ferias.
export function extraerFerias(html) {
  const m = html.match(/^const FERIA_EMB = (.*);[ \t]*$/m);
  if (!m) return null;
  let f;
  try { f = JSON.parse(m[1]); } catch { return null; }
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  const limpio = {};
  for (const [k, v] of Object.entries(f)) {
    if (/^[A-Za-z0-9_-]{1,40}$/.test(k) && v && typeof v === 'object' && Array.isArray(v.R)) limpio[k] = v;
  }
  return Object.keys(limpio).length ? limpio : null;
}

// Suma las ferias del HTML a las compartidas: la misma feria se reemplaza por la del HTML,
// las demás (cargadas a mano con el PDF) se mantienen.
export function unirFerias(compartidas, delHtml) {
  const base = compartidas && typeof compartidas === 'object' && !Array.isArray(compartidas) ? compartidas : {};
  return Object.assign({}, base, delHtml || {});
}

/* ---------- armar la app ---------- */
export function modeloVacio(hoy = new Date().toISOString().slice(0, 10)) {
  return JSON.stringify({
    vacio: true, corte: hoy, inicio: hoy, weeks: [], months: [{ k: hoy.slice(0, 7), dias: 1, total: 30, parcial: true }],
    skus: {}, ocs: [], rec: {}, hist: {}, precioVenta: {}, lastOC: {}, precios: {}, masisa: { lineas: [], corte: '' },
    reqs: [], pdfOcs: [], ventas: { docs: [], lin: [], desc: {}, tp: {} }, compras: [], fletes: [], costoMes: {}, provHist: {},
  });
}
// JSON dentro de <script>: "<" solo aparece dentro de textos, así que < es equivalente y evita cortar el script.
const seguroJson = t => t.replace(/</g, '\\u003c');

export function armarDocumento(shell, datos, nube) {
  for (const n of BLOQUES) {
    if (!shell.includes(MARCA(n))) throw new Error(`La app publicada no tiene el marcador de «${n}». Vuelve a prepararla con scripts/preparar_app.py.`);
  }
  const contenido = {
    modelo: seguroJson(datos.modelo || modeloVacio()),
    catp: seguroJson(datos.catp || 'null'),
    qt: seguroJson(datos.qt || 'null'),
    masisa: (datos.masisa || '').replace(/[^A-Za-z0-9+/=\s]/g, ''),
  };
  const iny = `<script>window.__NUBE__=${seguroJson(JSON.stringify(nube))}</script>`;
  let doc = shell.replace('<head>', () => '<head>' + iny);
  for (const n of BLOQUES) doc = doc.split(MARCA(n)).join(contenido[n]);
  return doc;
}

/* ---------- permisos (espejo de Turpial: web/ventas/contratos.mjs) ---------- */
export function miembroConAcceso(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
  const conEstado = m.estado !== undefined && m.estado !== null && m.estado !== '';
  if (m.activo === false || (conEstado ? m.estado !== 'activo' : m.activo !== true)) return false;
  const ps = Array.isArray(m.permisos) ? m.permisos : typeof m.permisos === 'string' ? m.permisos.split(',') : [];
  return m.rol === 'admin' || ps.some(p => typeof p === 'string' && p.trim().toLowerCase() === 'venta');
}

/* ---------- puente con la app ---------- */
// nube: { guardarKv(k, v), borrarKv(k), guardarDato(nombre, texto, extra) }
// avisar(texto, {error, fijo}) muestra el estado en la página.
export function crearPuente({ iframe, nube, avisar, demora = 700 }) {
  const pendientes = new Map();
  let enCurso = 0;
  const responder = m => { try { iframe.contentWindow && iframe.contentWindow.postMessage(m, '*'); } catch { /* app cerrada */ } };
  const tarea = async (fn, ok, fallo) => {
    enCurso++;
    avisar('Guardando…', { fijo: true });
    try { await fn(); avisar(ok); return true; }
    catch (e) { avisar(`${fallo}: ${mensajeError(e)}`, { error: true }); return false; }
    finally { enCurso--; }
  };
  const onMsg = e => {
    if (!iframe.contentWindow || e.source !== iframe.contentWindow) return;
    const m = e.data;
    if (!m || m.fp !== 1) return;
    if (m.t === 'kv' && m.k) {
      const k = String(m.k), v = m.v;
      clearTimeout(pendientes.get(k));
      pendientes.set(k, setTimeout(() => {
        pendientes.delete(k);
        tarea(() => (v == null ? nube.borrarKv(k) : nube.guardarKv(k, v)), 'Guardado para todos', 'No se pudo guardar');
      }, demora));
    } else if (m.t === 'modelo' && m.data) {
      tarea(async () => {
        await nube.guardarDato('modelo', JSON.stringify(m.data), { corte: String(m.data.corte || '') });
        responder({ fpResp: 'toast', texto: 'Datos del ERP compartidos: los demás equipos los verán al abrir la app' });
      }, 'Datos del ERP compartidos', 'No se pudieron subir los datos del ERP');
    } else if (m.t === 'precios' && m.data) {
      const p = m.data;
      tarea(() => nube.guardarDato('precios_turpial', JSON.stringify(p), {
        corte: String(p.corte || ''), hash: String(p.hash || ''), n: Array.isArray(p.productos) ? p.productos.length : 0,
      }), 'Precios para Turpial actualizados', 'No se pudieron guardar los precios');
    } else if (m.t === 'turpial-clave') {
      responder({ fpResp: 'turpial-clave', error: 'En la versión Firebase no se usa clave: Turpial leerá los precios directo de Firebase con la cuenta de cada persona.' });
    }
  };
  window.addEventListener('message', onMsg);
  const antesDeSalir = ev => { if (pendientes.size || enCurso) { ev.preventDefault(); ev.returnValue = ''; } };
  window.addEventListener('beforeunload', antesDeSalir);
  return {
    ocupado: () => pendientes.size > 0 || enCurso > 0,
    cerrar() { window.removeEventListener('message', onMsg); window.removeEventListener('beforeunload', antesDeSalir); },
  };
}

/* ---------- mensajes de error en español ---------- */
export function mensajeError(e) {
  const c = String((e && (e.code || e.message)) || e || '');
  if (/auth\/(invalid-credential|wrong-password|user-not-found|invalid-email|invalid-login-credentials)/.test(c)) return 'Correo o contraseña incorrectos.';
  if (/auth\/(popup-closed-by-user|cancelled-popup-request|user-cancelled)/.test(c)) return 'Se cerró la ventana de Google antes de terminar.';
  if (/auth\/unauthorized-domain/.test(c)) return 'Google todavía no acepta esta dirección. Falta autorizar el dominio en Firebase (lo hace el flujo de publicación).';
  if (/auth\/account-exists-with-different-credential/.test(c)) return 'Ese correo ya tiene otra forma de ingreso. Entra con correo y contraseña.';
  if (/auth\/too-many-requests/.test(c)) return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
  if (/auth\/network-request-failed|unavailable|Failed to fetch/i.test(c)) return 'Sin conexión a internet o Firebase no responde.';
  if (/REFERER|referer|API_KEY_HTTP_REFERRER_BLOCKED|requests-from-referer/i.test(c)) return 'La clave web de Firebase no acepta esta dirección. Hay que agregar la dirección de la página en Google Cloud (restricciones de la clave).';
  if (/permission-denied|PERMISSION_DENIED|insufficient permissions/i.test(c)) return `Tu cuenta no tiene permiso (debe ser ${ROLES_TEXTO} en Turpial), o faltan publicar las reglas de Compras.`;
  if (/resource-exhausted|quota/i.test(c)) return 'Se alcanzó el límite gratis de Firebase por hoy. Vuelve a intentar mañana.';
  if (/invalid-argument|longer than|exceeds the maximum/i.test(c)) return 'El dato es demasiado grande para guardarlo.';
  return (e && e.message) || c || 'Error desconocido';
}
