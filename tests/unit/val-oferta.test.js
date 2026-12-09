// VAL-OFERTA-01 (decisão do dono, 09/12/2026): o motivo "Chá dele perto da validade" (Clientes → Hoje e Campanha Resumo
// diário do robô) oferece só o chá FAVORITO. O último chá comprado só entra sem favorito e com a compra nos últimos 90 dias.
// Caso real: cliente com o Golden Cake de favorito recebeu "o Caprice que você tanto adora" por uma compra de 456 dias antes.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '../../public/js');
const ctx = vm.createContext({ console, setTimeout, clearTimeout, Intl, URLSearchParams });
vm.runInContext('var window = globalThis; var location = { pathname: "/", hash: "" };', ctx);
for (const f of ['core.js', 'contas.js', 'rules.js', 'fidelidade.js', 'msgwpp.js', 'clientes.js']) {
  vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), ctx, { filename: f });
  if (f === 'core.js') vm.runInContext('TS.pages = TS.pages || {};', ctx);
}
const oferta = (c, hoje) => [...ctx.TS.chasDaOferta(c, hoje)];

test('VAL-OFERTA-01: com favorito, só ele (nunca o último chá comprado)', () => {
  assert.deepStrictEqual(oferta({ chaFavorito: 'Golden Cake', chaUltimo: 'Caprice', ultimaCha: 1000 }, 1456), ['Golden Cake']);
  assert.deepStrictEqual(oferta({ chaFavorito: 'Golden Cake', chaUltimo: 'Caprice', ultimaCha: 1450 }, 1456), ['Golden Cake'], 'mesmo com compra recente');
});

test('VAL-OFERTA-01: sem favorito, o último só com compra nos últimos 90 dias', () => {
  assert.deepStrictEqual(oferta({ chaFavorito: null, chaUltimo: 'Caprice', ultimaCha: 1366 }, 1456), ['Caprice']);
  assert.deepStrictEqual(oferta({ chaFavorito: null, chaUltimo: 'Caprice', ultimaCha: 1365 }, 1456), [], '91 dias: não');
  assert.deepStrictEqual(oferta({ chaFavorito: null, chaUltimo: null, ultimaCha: null }, 1456), []);
});

test('VAL-OFERTA-01: a lista do Hoje (e do robô) usa a regra, e a dica não fala mais em "o último que comprou"', () => {
  const src = fs.readFileSync(path.join(JS, 'clientes.js'), 'utf8');
  assert.match(src, /for \(const t of chasDaOferta\(c, hojeD\)\)/);
  assert.doesNotMatch(src, /for \(const t of \[c\.chaFavorito, c\.chaUltimo\]\)/);
  assert.doesNotMatch(src + fs.readFileSync(path.join(JS, 'campanhas.js'), 'utf8'), /favorito \(ou o último/);
});
