'use strict';
/* EST-PED-CONJ-03: venda conjunta do site (mug → infusor) no Pedido. O par guardado pelo favorito/robô (pedido/conjuntos.json)
   entra no valor e na proporção do pedido; a quantidade do que vem junto arredonda para cima; sem par guardado, nada muda.
   Como em pedido-regras.test.js, `calcular` só é exposto NA MEMÓRIA do teste (o arquivo de produção não muda). */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '../../public/js');
const FIM = '2026-11-20';

function carregar() {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' }; var document = { addEventListener() {}, title: 'Painel', hidden: false };", ctx);
  vm.runInContext(fs.readFileSync(path.join(JS, 'core.js'), 'utf8'), ctx, { filename: 'core.js' });
  vm.runInContext('TS.pages = TS.pages || {};', ctx);
  const src = fs.readFileSync(path.join(JS, 'pedido.js'), 'utf8');
  const marca = '  // ---------- tela ----------';
  assert.ok(src.includes(marca));
  vm.runInContext(src.replace(marca, '  TS.__ped = { calcular };\n' + marca), ctx, { filename: 'pedido.js' });
  return vm.runInContext('TS', ctx);
}
const TS = carregar();
const dia = (iso) => TS.isoToDay(iso);
const antes = (n) => TS.dayToIso(dia(FIM) - n);
const GRP = { cha: 0, acess: 1, env: 2 };

function cenario(vendas, estoque) {
  const itens = new Map(estoque.map((it) => [String(it.cod), it]));
  const db = { n: vendas.length, day: [], vt: [], cat: [], grupo: [], ym: [], D: { cat: ['LOJA', 'ESPAÇO GOURMET', 'Envasados'] } };
  for (const v of vendas) { db.day.push(dia(v.d)); db.vt.push(v.vt || 0); db.ym.push(v.d.slice(0, 7)); db.cat.push(v.g === 'env' ? 2 : 0); db.grupo.push(GRP[v.g || 'acess']); }
  db.maxDay = dia(FIM);
  db.minDay = dia(FIM) - 100;
  TS.db = db;
  TS.rules = { ids: { eg: new Set([1]), chaTotal: new Set([GRP.cha]) } };
  TS.classeOficial = () => ({ get: () => undefined, meses: 6 });
  return { ded: null, taxa: () => false, casar: () => null, custo: () => null, custoHoje: () => null,
    consumo: (i) => (vendas[i].cons || []).map(([cod, q]) => [itens.get(String(cod)) || { cod: String(cod), un: 'UN' }, q]), porCod: itens };
}
const PCFG = { dias: 14, folgaPct: 10, cmvPct: null, crescimentoPct: null, proporcao: null };
const calc = (M, est, { pcfg = {}, catalogo, obrig = null, conj = null } = {}) =>
  TS.__ped.calcular(M, { itens: est }, { entregaDias: 7 }, catalogo, { ...PCFG, ...pcfg }, 'repor', null, null, {}, obrig, {}, null, conj);
const linha = (R, cod) => R.linhas.find((r) => String(r.cod) === String(cod) && !r.obrig);
const { juntoDe, valorLinha, valorJunto } = TS.pedidoCalc;

// mug M1 (vende 1 por dia), outra mug M2 sem par guardado; o infusor I1 só no catálogo do site
const EST = [{ cod: 'M1', desc: 'Mug Ocean', un: 'UN', custo: 50, qtd: 0 }, { cod: 'M2', desc: 'Mug Uki', un: 'UN', custo: 40, qtd: 0 }];
const CAT = { itens: [
  { cod: 'M1', nome: 'Mug Ocean', preco: 50, disp: true, mult: 1 },
  { cod: 'M2', nome: 'Mug Uki', preco: 40, disp: true, mult: 1 },
  { cod: 'I1', nome: 'Infusor Ocean', preco: 10, disp: true, mult: 1 },
] };
const VENDAS = [...Array.from({ length: 30 }, (_, k) => ({ d: antes(k), vt: 0, g: 'acess', cons: [['M1', 1], ['M2', 1]] })), { d: antes(1), vt: 1000, g: 'acess' }];
const CONJ = { M1: { nome: 'Mug Ocean', junto: [{ cod: 'I1', nome: 'Infusor Ocean', porUnidade: 1, preco: 10 }], em: '2026-11-18T15:00:00.000Z' } };

test('EST-PED-CONJ-03: o infusor que vem junto da mug entra no valor do pedido (qtd × porUnidade, preço do conjunto)', () => {
  const R = calc(cenario(VENDAS, EST), EST, { catalogo: CAT, conj: CONJ });
  const m1 = linha(R, 'M1');
  assert.strictEqual(m1.pedir, 21, 'sem limite de valor: 1/dia × (7 + 14 dias)');
  assert.deepStrictEqual(juntoDe(m1).map((j) => [j.cod, j.qtd, j.valor, j.grupo]), [['I1', 21, 210, 'acess']]);
  assert.strictEqual(valorLinha(m1), 21 * 50 + 210);
  // o item que vem junto não vira linha do carrinho: a linha do infusor no catálogo continua sem pedido
  assert.strictEqual(linha(R, 'I1').pedir, 0);
  // preço do conjunto ausente: vale o preço do catálogo
  const R2 = calc(cenario(VENDAS, EST), EST, { catalogo: CAT, conj: { M1: { ...CONJ.M1, junto: [{ cod: 'I1', nome: 'Infusor Ocean', porUnidade: 1, preco: null }] } } });
  assert.strictEqual(valorJunto(linha(R2, 'M1')), 210);
});

test('EST-PED-CONJ-03: mug sem conjunto guardado não soma nada (o painel não chuta infusor)', () => {
  const R = calc(cenario(VENDAS, EST), EST, { catalogo: CAT, conj: CONJ });
  const m2 = linha(R, 'M2');
  assert.strictEqual(m2.conj, undefined);
  assert.strictEqual(juntoDe(m2).length, 0);
  assert.strictEqual(valorLinha(m2), m2.pedir * 40);
  // sem nenhum conjunto: a conta é a mesma de antes
  const R0 = calc(cenario(VENDAS, EST), EST, { catalogo: CAT });
  assert.strictEqual(valorLinha(linha(R0, 'M1')), 21 * 50);
  // par sem proporção conhecida (porUnidade null) também não soma
  const R3 = calc(cenario(VENDAS, EST), EST, { catalogo: CAT, conj: { M1: { ...CONJ.M1, junto: [{ cod: 'I1', nome: 'x', porUnidade: null, preco: 10 }] } } });
  assert.strictEqual(linha(R3, 'M1').conj, undefined);
});

test('EST-PED-CONJ-03: a quantidade do que vem junto arredonda para cima', () => {
  const R = calc(cenario(VENDAS, EST), EST, { catalogo: CAT, conj: { M1: { ...CONJ.M1, junto: [{ cod: 'I1', nome: 'Infusor Ocean', porUnidade: 0.5, preco: 10 }] } } });
  const m1 = linha(R, 'M1');
  assert.deepStrictEqual(juntoDe(m1, 3).map((j) => j.qtd), [2], '3 mugs × 0,5 = 1,5 → 2 infusores');
  assert.deepStrictEqual(juntoDe(m1, 4).map((j) => j.qtd), [2]);
  assert.strictEqual(juntoDe(m1, 0).length, 0, 'fora do pedido não vem nada');
  assert.strictEqual(valorLinha(m1, 3), 3 * 50 + 20);
});

test('EST-PED-CONJ-03: o limite do pedido conta o infusor (cabem menos mugs) e o obrigatório soma o que vem junto na parte dele', () => {
  // 30% de R$ 1.000 = R$ 300: sem o infusor caberiam 6 mugs; com ele (R$ 60 cada) cabem 5
  const est = [EST[0]];
  const R = calc(cenario(VENDAS, est), est, { catalogo: CAT, conj: CONJ, pcfg: { cmvPct: 30 } });
  assert.strictEqual(R.orcamento, 300);
  assert.strictEqual(linha(R, 'M1').pedir, 5);
  assert.strictEqual(valorLinha(linha(R, 'M1')), 300);
  const R0 = calc(cenario(VENDAS, est), est, { catalogo: CAT, pcfg: { cmvPct: 30 } });
  assert.strictEqual(linha(R0, 'M1').pedir, 6);
  // pedido obrigatório com 2 mugs: chega com 2 infusores, na parte dos acessórios
  const obrig = { lista: [{ ativo: true, nome: 'Lançamento', itens: [{ cod: 'M1', qtd: 2, preco: 50 }] }] };
  const R2 = calc(cenario(VENDAS, est), est, { catalogo: CAT, conj: CONJ, obrig });
  assert.strictEqual(R2.obG.acess, 2 * 50 + 2 * 10);
  assert.strictEqual(R2.obTotal, 120);
});
