// Conexión con Firebase (proyecto ferryplac-a7a18, el mismo de Turpialcut).
// Ingreso con correo y contraseña de Turpial; datos en Firestore bajo
// organizaciones/{local}/compras_estado y organizaciones/{local}/compras_datos.
// Las reglas de Firestore (reglas/compras.rules) son la autoridad final.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore, doc, getDoc, getDocs, setDoc, deleteDoc, collection, Bytes, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { comprimir, descomprimir, partir, unir, TROZO } from './compras-core.mjs';

// Configuración pública (la misma de web/ventas/firebase-public.js de Turpial). No es un secreto.
export const firebaseOptions = {
  apiKey: 'AIzaSyD8y0BjYOPYA04C3P2EpRbnBMgPJ2H0-bo',
  authDomain: 'ferryplac-a7a18.firebaseapp.com',
  projectId: 'ferryplac-a7a18',
};

/* caché local de los datos grandes: solo se descargan de nuevo si cambió la versión */
const cache = {
  abrir() {
    return new Promise((ok, ko) => {
      const r = indexedDB.open('fp-compras-nube', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('datos');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
  },
  async get(k) {
    try {
      const db = await this.abrir();
      return await new Promise(ok => { const t = db.transaction('datos').objectStore('datos').get(k); t.onsuccess = () => ok(t.result || null); t.onerror = () => ok(null); });
    } catch { return null; }
  },
  async set(k, v) {
    try {
      const db = await this.abrir();
      await new Promise(ok => { const t = db.transaction('datos', 'readwrite'); t.objectStore('datos').put(v, k); t.oncomplete = () => ok(); t.onerror = () => ok(); });
    } catch { /* sin caché: no pasa nada */ }
  },
  async limpiar() {
    try { const db = await this.abrir(); db.transaction('datos', 'readwrite').objectStore('datos').clear(); } catch { /* nada */ }
  },
};

export function conectar() {
  const app = initializeApp(firebaseOptions);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const correo = () => (auth.currentUser && auth.currentUser.email) || '';

  return {
    alCambiarSesion: fn => onAuthStateChanged(auth, fn),
    entrar: (c, p) => signInWithEmailAndPassword(auth, c, p),
    // Igual que Turpialcut (web/auth/google-puente.mjs): ventana de Google; si el navegador
    // la bloquea, se usa la página completa de Google y se vuelve aquí.
    async entrarGoogle() {
      const g = new GoogleAuthProvider();
      g.setCustomParameters({ prompt: 'select_account' });
      try { return await signInWithPopup(auth, g); }
      catch (e) {
        if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) return signInWithRedirect(auth, g);
        throw e;
      }
    },
    resultadoGoogle: () => getRedirectResult(auth),
    olvide: c => sendPasswordResetEmail(auth, c),
    async salir() { await cache.limpiar(); await signOut(auth); },

    // Locales (organizaciones) del usuario, como los guarda Turpial en usuarios/{uid}/empresas.
    async locales(uid) {
      const s = await getDocs(collection(db, 'usuarios', uid, 'empresas'));
      const out = [];
      for (const d of s.docs) {
        const e = d.data() || {};
        let miembro = null;
        try {
          const m = await getDoc(doc(db, 'organizaciones', d.id, 'miembros', uid));
          if (m.exists()) miembro = m.data();
        } catch { /* si las reglas no dejan leerlo, se usa lo guardado en usuarios/ */ }
        out.push({ org: d.id, nombre: e.nombre || d.id, miembro: miembro || { rol: e.rol, permisos: e.permisos, estado: 'activo' }, verificado: !!miembro });
      }
      return out;
    },

    local(org) {
      const estadoCol = collection(db, 'organizaciones', org, 'compras_estado');
      const datoRef = n => doc(db, 'organizaciones', org, 'compras_datos', n);
      const partesCol = n => collection(db, 'organizaciones', org, 'compras_datos', n, 'partes');
      const claveCache = n => `${org}/${n}`;

      return {
        async leerEstado() {
          const s = await getDocs(estadoCol);
          const kv = {};
          for (const d of s.docs) {
            const x = d.data();
            try {
              if (typeof x.j === 'string') kv[d.id] = JSON.parse(x.j);
              else if (x.gz) kv[d.id] = JSON.parse(await descomprimir(x.gz.toUint8Array()));
            } catch { /* dato dañado: se ignora */ }
          }
          return kv;
        },
        async guardarKv(k, v) {
          const s = JSON.stringify(v);
          const base = { act: serverTimestamp(), por: correo() };
          if (s.length < 600_000) return setDoc(doc(estadoCol, k), { j: s, ...base });
          const gz = await comprimir(s);
          if (gz.length > TROZO) throw new Error('El dato es demasiado grande para guardarlo');
          return setDoc(doc(estadoCol, k), { gz: Bytes.fromUint8Array(gz), ...base });
        },
        borrarKv: k => deleteDoc(doc(estadoCol, k)),

        async leerMeta(n) {
          const m = await getDoc(datoRef(n));
          return m.exists() ? m.data() : null;
        },
        // Devuelve { texto, meta } o null si nunca se subió.
        async leerDato(n) {
          const meta = await this.leerMeta(n);
          if (!meta || !meta.version) return null;
          const c = await cache.get(claveCache(n));
          if (c && c.version === meta.version && typeof c.texto === 'string') return { texto: c.texto, meta };
          const partes = await Promise.all(Array.from({ length: meta.partes || 0 }, async (_, i) => {
            const p = await getDoc(doc(partesCol(n), `${meta.version}_${i}`));
            if (!p.exists()) throw new Error(`Faltan partes de «${n}». Vuelve a subir los datos.`);
            return p.data().b.toUint8Array();
          }));
          const texto = await descomprimir(unir(partes));
          await cache.set(claveCache(n), { version: meta.version, texto });
          return { texto, meta };
        },
        // Sube un dato grande en trozos. Primero las partes, al final la ficha: quien
        // abra la app en medio ve la versión anterior completa, nunca una mezcla.
        async guardarDato(n, texto, extra = {}) {
          const gz = await comprimir(texto);
          const trozos = partir(gz);
          const version = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          for (let i = 0; i < trozos.length; i++) {
            await setDoc(doc(partesCol(n), `${version}_${i}`), { b: Bytes.fromUint8Array(trozos[i]), i, v: version });
          }
          const meta = { version, partes: trozos.length, bytes: gz.length, corte: String(extra.corte || ''), subido: serverTimestamp(), por: correo() };
          if (extra.hash) meta.hash = String(extra.hash);
          if (extra.n != null) meta.n = Number(extra.n) || 0;
          await setDoc(datoRef(n), meta);
          await cache.set(claveCache(n), { version, texto });
          // borrar trozos de versiones anteriores
          try {
            const viejas = await getDocs(partesCol(n));
            await Promise.all(viejas.docs.filter(d => d.data().v !== version).map(d => deleteDoc(d.ref)));
          } catch { /* quedan trozos viejos: no afecta */ }
          return meta;
        },
      };
    },
  };
}
