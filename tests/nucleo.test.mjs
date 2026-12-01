// Pruebas del núcleo sin Firebase:  node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  comprimir, descomprimir, partir, unir, armarDocumento, extraerDatosDeHtml, extraerFerias, unirFerias, miembroConAcceso, MARCA, BLOQUES,
} from '../web/compras-core.mjs';

const shell = readFileSync(new URL('../web/app.html', import.meta.url), 'utf8');

test('comprimir y partir en trozos ida y vuelta', async () => {
  const texto = JSON.stringify({ a: 'ñandú </script> <!-- x', n: Array.from({ length: 50000 }, (_, i) => i * 7) });
  const gz = await comprimir(texto);
  const trozos = partir(gz, 1000);
  assert.ok(trozos.length > 2);
  assert.equal(await descomprimir(unir(trozos)), texto);
});

test('la app publicada tiene los cuatro marcadores y ningún dato', () => {
  for (const n of BLOQUES) assert.equal(shell.split(MARCA(n)).length, 2, n);
});

test('armar documento con datos que traen </script> no corta la página', () => {
  const datos = { modelo: JSON.stringify({ corte: '2026-11-24', d: '</script><script>alert(1)</script>' }), qt: '{"q":1}' };
  const doc = armarDocumento(shell, datos, { kv: {}, usuario: 'a@b.cl <x>', vacio: false });
  assert.ok(!doc.includes('/*FP:DATOS:'));
  assert.ok(!doc.includes('alert(1)</script>'));
  const m = doc.match(/<script id="model"[^>]*>([\s\S]*?)<\/script>/);
  assert.equal(JSON.parse(m[1]).d, '</script><script>alert(1)</script>');
  assert.equal(doc.match(/<script id="catpdata"[^>]*>([\s\S]*?)<\/script>/)[1], 'null');
  assert.ok(doc.includes('window.__NUBE__='));
});

test('sin datos: modelo vacío válido', () => {
  const doc = armarDocumento(shell, {}, { kv: {}, vacio: true });
  const m = doc.match(/<script id="model"[^>]*>([\s\S]*?)<\/script>/);
  assert.equal(JSON.parse(m[1]).vacio, true);
});

test('extraer datos rechaza la versión sin datos', () => {
  assert.throws(() => extraerDatosDeHtml(shell), /sin datos/);
});

test('permisos como Turpial (admin o permiso venta, activo)', () => {
  assert.equal(miembroConAcceso({ rol: 'admin', estado: 'activo' }), true);
  assert.equal(miembroConAcceso({ rol: 'meson', permisos: 'corte, venta', activo: true }), true);
  assert.equal(miembroConAcceso({ rol: 'meson', permisos: ['venta'], estado: 'activo' }), true);
  assert.equal(miembroConAcceso({ rol: 'corte', permisos: 'corte', estado: 'activo' }), false);
  assert.equal(miembroConAcceso({ rol: 'admin', estado: 'pendiente', activo: true }), false);
  assert.equal(miembroConAcceso({ rol: 'admin', activo: false, estado: 'activo' }), false);
  assert.equal(miembroConAcceso(null), false);
});

test('la app publicada no trae compromisos de feria', () => {
  assert.equal(extraerFerias(shell), null);
  assert.match(shell, /^const FERIA_EMB = \{\};/m);
  assert.match(shell, /fp2_ferias\)\$\//);   // las ferias se comparten en la nube
});

test('extraer ferias de un HTML completo y unirlas con las compartidas', () => {
  const html = 'x\nconst FERIA_EMB = {"ago-2026":{"nombre":"Feria agosto 2026","R":[{"prov":"A","monto":1}]},"mal":{"R":"no"}};\ny';
  const f = extraerFerias(html);
  assert.deepEqual(Object.keys(f), ['ago-2026']);
  const u = unirFerias({ 'mar-2026': { nombre: 'Feria marzo', R: [] }, 'ago-2026': { nombre: 'vieja', R: [] } }, f);
  assert.deepEqual(Object.keys(u).sort(), ['ago-2026', 'mar-2026']);
  assert.equal(u['ago-2026'].nombre, 'Feria agosto 2026');
  assert.deepEqual(unirFerias(undefined, f), f);
  assert.equal(extraerFerias('const FERIA_EMB = {};'), null);
});
