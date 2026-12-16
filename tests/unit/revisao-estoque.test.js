'use strict';
/* Revisão das contas do Estoque, do Pedido e da Validade (16/12/2026): erros de conta achados na revisão, cada um com o
   caso que reproduzia o erro.
   PED-RES-NOTA-01  Pedido: encomenda reservada maior que o saldo + nota que chegou depois da planilha / pedido obrigatório
                    (o que chega cobre primeiro a encomenda; antes contava duas vezes)
   PED-TXT-UN-01    Pedido e Estoque: previsão em unidade abaixo de 1 por dia aparece com casas ("0,19 un/dia", não "0 un/dia")
   EST-ARRED-01     Estoque: "Pedir" em kg e mínimo sugerido arredondam para cima sem pegar o erro do ponto flutuante
   VAL-RISCO-ABERTO-01  Validade: aviso do Pedido e promoção contam só o que está na lata quando o prazo é o da abertura
   LOT-FAIXA-FECH-01    Lotes: os pacotes fechados de um lote aberto entram na faixa pela validade do pacote
   LOT-DIA-SP-01        Lotes: o dia da planilha é o de Brasília (não o UTC)
   VD-PERDE-INI-01      Lojas lado a lado: "Perdendo venda" começa no primeiro dia com venda DA loja
   A conta do Pedido vive dentro da tela (public/js/pedido.js, `calcular`): roda no Node (vm) como em pedido-regras.test.js. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const RAIZ = path.join(__dirname, '../..');
const JS = path.join(RAIZ, 'public/js');

// o servidor (src/lotes.js) grava numa pasta de rascunho, nunca em dados/
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'rev-estoque-'));
process.env.DATA_DIR = TMP;
process.env.CONFIG_FILE = path.join(TMP, 'lojas.json');
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja 1' }], usuarios: {} }));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* nada */ } });

// ======================================= Pedido =======================================
/** core.js + notasdepois.js + pedido.js num contexto novo; `calcular` exposto só na memória do teste */
function carregarPedido() {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' }; var document = { addEventListener() {}, title: 'Painel', hidden: false };", ctx);
  vm.runInContext(fs.readFileSync(path.join(JS, 'core.js'), 'utf8'), ctx, { filename: 'core.js' });
  vm.runInContext('TS.pages = TS.pages || {};', ctx);
  vm.runInContext(fs.readFileSync(path.join(JS, 'notasdepois.js'), 'utf8'), ctx, { filename: 'notasdepois.js' });
  const src = fs.readFileSync(path.join(JS, 'pedido.js'), 'utf8');
  const marca = '  // ---------- tela ----------';
  assert.ok(src.includes(marca), 'pedido.js mudou: o teste procura a marca "// ---------- tela ----------" depois de calcular()');
  vm.runInContext(src.replace(marca, '  TS.__ped = { calcular, setVal: (v) => { VAL = v; } };\n' + marca), ctx, { filename: 'pedido.js' });
  return vm.runInContext('TS', ctx);
}
const TS = carregarPedido();
const FIM = '2026-11-20';
const dia = (iso) => TS.isoToDay(iso);

/** cons: [[cod, q por venda, nº de dias]]; uma venda por dia nos últimos n dias */
function pedido(est, cons, { resv = null, nd = null, obrig = null, modo = 'reposicao', ev = null, extra = [] } = {}) {
  const vendas = [];
  for (const [cod, q, n] of cons) for (let k = 0; k < (n || 30); k++) vendas.push({ d: TS.dayToIso(dia(FIM) - k), cons: [[cod, q]] });
  vendas.push(...extra);
  const itens = new Map(est.map((x) => [x.cod, x]));
  TS.db = { n: vendas.length, day: vendas.map((v) => dia(v.d)), vt: vendas.map(() => 0), cat: vendas.map(() => 0), grupo: vendas.map(() => 1),
    ym: vendas.map((v) => v.d.slice(0, 7)), D: { cat: ['LOJA'] }, maxDay: dia(FIM), minDay: Math.min(dia(FIM) - 100, ...vendas.map((v) => dia(v.d))) };
  TS.rules = { ids: { eg: new Set([1]), chaTotal: new Set([0]) } };
  TS.classeOficial = () => ({ get: () => undefined, meses: 6 });
  const M = { ded: null, taxa: () => false, casar: () => null, custo: () => null, custoHoje: () => null,
    consumo: (i) => vendas[i].cons.map(([c, q]) => [itens.get(c), q]), porCod: itens };
  TS.__ped.setVal(new Map());
  return TS.__ped.calcular(M, { itens: est }, { entregaDias: 7 }, null, { dias: 14, folgaPct: 0, cmvPct: null, crescimentoPct: 0, proporcao: null },
    modo, ev, null, {}, obrig, {}, nd, null, resv);
}
const lin = (R, cod) => R.linhas.find((r) => String(r.cod) === cod && !r.obrig);
const CANECA = [{ cod: 'B1', desc: 'Caneca', un: 'UN', custo: 10, qtd: 2 }];
// saldo 2, encomenda reservada de 5 (falta 3)
const RESV = { porCod: { B1: { qtd: 5, saldo: 2, livre: 0, falta: 3, orcs: [{ id: 'x', numero: 7, qtd: 5, ate: null }] } } };
// 4 un em 21 dias (entrega 7 + 14 até o próximo pedido)
const RITMO = [['B1', 4 / 21]];

test('PED-RES-NOTA-01: encomenda maior que o saldo + nota lançada depois da planilha: o que chegou cobre a encomenda e não conta duas vezes', () => {
  const nd = TS.notasDepois([{ nf: 9, entrada: '2026-11-21', status: 'Concluída', motivo: 'Compra', itens: [{ cod: 'B1', qtd: 3 }] }], '2026-11-20T13:00:00Z');
  const sem = lin(pedido(CANECA, RITMO, { resv: RESV }), 'B1');
  assert.strictEqual(Math.round(sem.precisa * 1000) / 1000, 7, 'sem a nota: 4 da previsão + 3 que faltam para a encomenda');
  const r = lin(pedido(CANECA, RITMO, { resv: RESV, nd }), 'B1');
  // saldo 2 + chegou 3 = 5 = a encomenda; livre 0: a previsão inteira (4) continua a pedir
  assert.strictEqual(Math.round(r.precisa * 1000) / 1000, 4, 'pede 4 (antes pedia 1)');
  assert.strictEqual(r.sugerido, 4);
  assert.match(r.conta, /estoque livre 0 un \(saldo 2 un \+ 3 un que já chegaram na NF 9 de 21\/11 \(Compra\), ainda fora da planilha − 🔒 5 un reservado para encomenda do orçamento nº 7\)/);
  assert.doesNotMatch(r.conta, /não cobre da encomenda/, 'a encomenda está coberta');
  // chegou mais do que a encomenda: o que sobra vira estoque livre
  const nd6 = TS.notasDepois([{ nf: 9, entrada: '2026-11-21', status: 'Concluída', motivo: 'Compra', itens: [{ cod: 'B1', qtd: 6 }] }], '2026-11-20T13:00:00Z');
  assert.strictEqual(Math.round(lin(pedido(CANECA, RITMO, { resv: RESV, nd: nd6 }), 'B1').precisa * 1000) / 1000, 1, '2 + 6 − 5 = 3 livres; 4 − 3 = 1');
  // chegou menos: o resto da encomenda continua como demanda
  const nd1 = TS.notasDepois([{ nf: 9, entrada: '2026-11-21', status: 'Concluída', motivo: 'Compra', itens: [{ cod: 'B1', qtd: 1 }] }], '2026-11-20T13:00:00Z');
  const r1 = lin(pedido(CANECA, RITMO, { resv: RESV, nd: nd1 }), 'B1');
  assert.strictEqual(Math.round(r1.precisa * 1000) / 1000, 6, '4 da previsão + 2 que ainda faltam para a encomenda');
  assert.match(r1.conta, /Mais 2 un que o estoque não cobre da encomenda reservada/);
});

test('PED-RES-NOTA-01: encomenda maior que o saldo + pedido obrigatório: o que chega cobre a encomenda e não conta duas vezes', () => {
  const obrig = { lista: [{ ativo: true, nome: 'Pedido de Natal', itens: [{ cod: 'B1', nome: 'Caneca', qtd: 3 }] }] };
  const r = lin(pedido(CANECA, RITMO, { resv: RESV, obrig }), 'B1');
  assert.strictEqual(Math.round(r.precisa * 1000) / 1000, 4, 'pede 4 (antes pedia 1)');
  assert.match(r.conta, /saldo 2 un \+ 3 un que vêm no pedido obrigatório − 🔒 5 un reservado/);
});

test('PED-RES-NOTA-01: data comemorativa usa a mesma conta (encomenda coberta pelo que chegou)', () => {
  const nd = TS.notasDepois([{ nf: 9, entrada: '2026-11-21', status: 'Concluída', motivo: 'Compra', itens: [{ cod: 'B1', qtd: 3 }] }], '2026-11-20T13:00:00Z');
  const natal = require('../../src/pedido').EVENTOS.find((e) => e.id === 'natal');
  const extra = [{ d: '2025-12-10', cons: [['B1', 10]] }]; // Natal do ano passado: 10 un
  const r = lin(pedido(CANECA, [], { resv: RESV, nd, modo: 'evento', ev: natal, extra }), 'B1');
  // 10 × 1 (crescimento 0%) + 0 de consumo − livre 0 (2 + 3 − 5) = 10
  assert.strictEqual(Math.round(r.precisa * 1000) / 1000, 10, 'antes: 10 − 3 + 0 = 7');
  assert.doesNotMatch(r.conta, /não cobre da encomenda/);
});

test('PED-RES-NOTA-01: sem reserva a conta não muda (estoque + o que chega)', () => {
  const nd = TS.notasDepois([{ nf: 9, entrada: '2026-11-21', status: 'Concluída', motivo: 'Compra', itens: [{ cod: 'B1', qtd: 1 }] }], '2026-11-20T13:00:00Z');
  const r = lin(pedido(CANECA, RITMO, { nd }), 'B1');
  assert.strictEqual(Math.round(r.precisa * 1000) / 1000, 1, '4 − 2 − 1');
  assert.match(r.conta, /− estoque 2 un − 1 un que já chegaram na NF 9 de 21\/11 \(Compra\), ainda fora da planilha\./);
});

test('PED-TXT-UN-01: Pedido — previsão em unidade abaixo de 1 por dia aparece com casas na conta; quantidades inteiras continuam inteiras', () => {
  const r = lin(pedido(CANECA, RITMO), 'B1');
  assert.match(r.conta, /^Previsão 0,19 un\/dia × \(7 dias de entrega \+ 14 dias até o próximo pedido\) = 4 un − estoque 2 un\./, r.conta);
  assert.strictEqual(TS.fmt.un(3), '3');
  assert.strictEqual(TS.fmt.un(2.6), '3', 'de 1 para cima continua inteiro');
  assert.strictEqual(TS.fmt.un(0.5), '0,5');
  assert.strictEqual(TS.fmt.un(0.004), '0,004');
  assert.strictEqual(TS.fmt.un(0), '0');
  assert.strictEqual(TS.fmt.un(null), '—');
});

// ======================================= Lotes do chá a granel (src/lotes.js) =======================================
const LOT = require('../../src/lotes');
const HOJE_L = '2026-12-16';
/** 1001: aberto em 15/07 (lata vence 15/01/2027, 30 dias) + 3 kg fechados com a validade do pacote 01/10/2027;
 *  1002: aberto em 01/05 (lata vencida em 01/11) + 2 kg fechados com o pacote de 10/01/2027 (25 dias) */
function lotesAbertos() {
  const estoque = { em: '2026-12-15T10:00:00-03:00', itens: [
    { cod: '1001', desc: 'CHA VERDE X', un: 'Kg', qtd: 3.4, custo: 100, tipoProd: 'granel' },
    { cod: '1002', desc: 'CHA PRETO Y', un: 'Kg', qtd: 2.3, custo: 100, tipoProd: 'granel' }] };
  const compras = { itens: { 1001: [['2026-07-01', null, '55', 10]], 1002: [['2026-01-10', null, '60', 5]] } };
  const edits = { lotes: { '55|1001|2026-07-01': { validade: '2027-10-01' } },
    aberturas: { '55|1001|2026-07-01#7': { dia: '2026-07-15', por: 'x' }, '60|1002|2026-01-10#3': { dia: '2026-05-01', por: 'x' } } };
  return LOT.calcular({ estoque, compras, tabela: null, edits, ajustes: {}, hoje: HOJE_L }).lotes;
}

test('LOT-FAIXA-FECH-01: os pacotes fechados de um lote aberto entram na faixa pela validade do pacote (soma das faixas = saldo do AppNext)', () => {
  const lotes = lotesAbertos();
  const l1 = lotes.find((l) => l.cod === '1001'), l2 = lotes.find((l) => l.cod === '1002');
  assert.deepStrictEqual([l1.kgVence, l1.fechado, l1.dias, l1.faixa], [0.4, 3, 30, 'acao'], 'o lote continua com a data da lata');
  assert.deepStrictEqual(l1.partes, [{ kg: 3, venceEm: '2027-10-01', motivo: 'pacote', dias: 289, faixa: 'ok' }]);
  assert.deepStrictEqual(l2.partes, [{ kg: 2, venceEm: '2027-01-10', motivo: 'pacote', dias: 25, faixa: 'critica' }]);
  const s = LOT.resumo(lotes);
  const kg = (f) => s.porFaixa[f].kg;
  assert.deepStrictEqual([kg('vencido'), kg('critica'), kg('acao'), kg('atencao'), kg('ok'), kg('sem')], [0.3, 2, 0.4, 0, 3, 0]);
  const soma = Object.values(s.porFaixa).reduce((a, p) => a + p.kg, 0);
  assert.strictEqual(Math.round(soma * 1000) / 1000, 5.7, 'soma das faixas = 3,4 + 2,3 kg do AppNext (antes 0,7)');
  assert.strictEqual(Object.values(s.porFaixa).reduce((a, p) => a + p.custo, 0), 570, 'a custo: 5,7 kg × R$ 100');
  assert.deepStrictEqual(Object.values(s.porFaixa).map((p) => p.lotes), [1, 0, 1, 0, 0, 0], 'cada lote conta uma vez, na faixa da data dele');
  // valor em risco (< 60 dias): a lata vencida (0,3), a lata de 30 dias (0,4) e os 2 kg fechados que vencem em 25 dias
  assert.deepStrictEqual([s.risco.lotes, s.risco.kg, s.risco.custo], [2, 2.7, 270]);
});

test('LOT-FAIXA-FECH-01: valor em risco inclui os pacotes fechados cuja validade do pacote vence antes da lata', () => {
  const estoque = { em: '2026-12-15T10:00:00-03:00', itens: [{ cod: '1001', desc: 'CHA VERDE X', un: 'Kg', qtd: 3.9, custo: 100, tipoProd: 'granel' }] };
  const lotes = LOT.calcular({ estoque, compras: { itens: { 1001: [['2026-01-01', null, '55', 10]] } }, tabela: null, edits: { lotes: {}, aberturas: {} }, ajustes: {}, hoje: HOJE_L }).lotes;
  assert.strictEqual(lotes[0].faixa, 'ok', 'a lata (aberta há poucos dias) vence daqui a 6 meses');
  const s = LOT.resumo(lotes);
  assert.deepStrictEqual([s.risco.lotes, s.risco.kg, s.risco.custo], [1, 3, 300], 'os 3 kg fechados vencem em 16 dias (pacote de 01/01/2027)');
  assert.deepStrictEqual([s.porFaixa.ok.kg, s.porFaixa.critica.kg], [0.9, 3]);
});

test('LOT-DIA-SP-01: o dia da planilha é o de Brasília — planilha de 20/11 22h (21/11 01h UTC) não leva a nota de 21/11', () => {
  const est = { em: '2026-11-21T01:00:00.000Z', itens: [{ cod: '1001', desc: 'CHA VERDE X', un: 'Kg', qtd: 1, custo: 100, tipoProd: 'granel' }] };
  const comp = { itens: { 1001: [['2026-11-21', null, '99', 2], ['2026-03-01', null, '10', 3]] } };
  const r = LOT.calcular({ estoque: est, compras: comp, tabela: null, edits: { lotes: {}, aberturas: {} }, ajustes: {}, hoje: '2026-11-21' });
  assert.deepStrictEqual(r.lotes.map((x) => [x.nf, x.entrada, x.saldo]), [['10', '2026-03-01', 1]], 'o 1 kg da planilha é da nota antiga; a de 21/11 chegou depois');
  // granelEstoque / disponivel: a nota de 21/11 é "chegou depois da planilha"
  assert.deepStrictEqual(LOT.granelEstoque({ estoque: est, compras: comp }), [['CHA VERDE X', 1, 1]]);
  const dispAntes = LOT.disponivel({ estoque: { ...est, itens: [{ ...est.itens[0], qtd: 0 }] }, compras: comp });
  assert.strictEqual(dispAntes.itens[0][2], 1, 'saldo zero, mas chegou nota depois da planilha: tem');
  // a hora local de Brasília e a data sem hora continuam iguais
  const r2 = LOT.calcular({ estoque: { ...est, em: '2026-11-21T10:00:00-03:00' }, compras: comp, tabela: null, edits: { lotes: {}, aberturas: {} }, ajustes: {}, hoje: '2026-11-21' });
  assert.strictEqual(r2.lotes[0].nf, '99', 'planilha de 21/11 já tem a nota de 21/11');
  const r3 = LOT.calcular({ estoque: { ...est, em: '2026-11-21' }, compras: comp, tabela: null, edits: { lotes: {}, aberturas: {} }, ajustes: {}, hoje: '2026-11-21' });
  assert.strictEqual(r3.lotes[0].nf, '99');
});

// ======================================= Validade (public/js/validade.js) =======================================
class No {
  constructor(tag, attrs, kids) { this.tag = tag; this.attrs = attrs || {}; this.kids = []; this.isConnected = true; this.append(...kids); }
  append(...k) { for (const x of k.flat(Infinity)) if (x != null && x !== false) this.kids.push(x); }
  replaceChildren(...k) { this.kids = []; this.append(...k); }
  get textContent() { return this.kids.map((k) => (k && typeof k === 'object' && 'kids' in k ? k.textContent : String(k))).join(''); }
}
/** core.js + validade.js num contexto novo; /api/validade responde `lotes` */
function validade(lotes) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' }; var document = { addEventListener() {}, title: 'Painel', hidden: false };", ctx);
  vm.runInContext(fs.readFileSync(path.join(JS, 'core.js'), 'utf8'), ctx, { filename: 'core.js' });
  ctx.__lotes = JSON.stringify(lotes);
  ctx.No = No;
  vm.runInContext(`TS.h = (tag, attrs, ...kids) => new No(tag, attrs, kids); TS.card = (t, sub, ...k) => new No('card', { t, sub }, k);
    TS.pages = TS.pages || {}; TS.custosLoja = async () => null; TS.paginas = () => []; TS.db = null;
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ lotes: JSON.parse(__lotes), outros: [] }) });`, ctx);
  vm.runInContext(fs.readFileSync(path.join(JS, 'validade.js'), 'utf8'), ctx, { filename: 'validade.js' });
  return vm.runInContext('TS', ctx);
}

test('VAL-RISCO-ABERTO-01: aviso do Pedido (riscoPorCod) conta só o que está na lata quando o prazo é o da abertura, e os fechados pela validade do pacote', async () => {
  const lotes = lotesAbertos();
  const m = await validade(lotes).validade.riscoPorCod('l1');
  const v = Object.fromEntries([...m].map(([k, x]) => [k, { ...x, kg: Math.round(x.kg * 1000) / 1000 }]));
  // 1001: só os 0,4 kg da lata vencem em 30 dias (os 3 kg fechados vão até 01/10/2027); antes dizia 3,4 kg
  assert.deepStrictEqual(v['1001'], { dias: 30, faixa: 'acao', kg: 0.4 });
  // 1002: a lata vencida (0,3) + os 2 kg fechados que vencem em 25 dias; o mais urgente é a lata
  assert.deepStrictEqual(v['1002'], { dias: -45, faixa: 'vencido', kg: 2.3 });
});

test('VAL-RISCO-ABERTO-01: Vendas → Promoção ("Vender primeiro") conta em kg e em R$ só o que está na lata', async () => {
  const lotes = lotesAbertos().map((l) => ({ ...l, precoKg: 200 }));
  const TSv = validade(lotes);
  const box = TSv.validade.secaoPromocao('l1');
  await new Promise((ok) => setTimeout(ok, 30));
  const txt = box.textContent;
  const cards = []; const juntar = (n) => { if (n && n.kids) { if (n.tag === 'card') cards.push(n.attrs); n.kids.forEach(juntar); } }; juntar(box);
  const sub = cards.find((c) => c.t === '🍃 Vender primeiro').sub;
  assert.match(sub, /^1 lote vencem em menos de 60 dias · R\$\s?80 a preço de venda$/, sub); // 0,4 kg × R$ 200 (antes R$ 680)
  assert.match(txt, /400 g · 30 d/);
  assert.match(txt, /1 lote vencido \(300 g\) não entram aqui/);
});

// ======================================= Início: lojas lado a lado (public/js/visaodono.js) =======================================
/** core.js + ruptura.js + visaodono.js (parte da tela) num contexto novo; `estoqueDe` exposto só na memória do teste */
function visaoDono() {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' }; var document = { addEventListener() {}, title: 'Painel', hidden: false };", ctx);
  vm.runInContext(fs.readFileSync(path.join(JS, 'core.js'), 'utf8'), ctx, { filename: 'core.js' });
  vm.runInContext(fs.readFileSync(path.join(JS, 'ruptura.js'), 'utf8'), ctx, { filename: 'ruptura.js' });
  const src = fs.readFileSync(path.join(JS, 'visaodono.js'), 'utf8');
  const marca = '  TS.visaoDono = API;';
  assert.ok(src.includes(marca), 'visaodono.js mudou: o teste procura "TS.visaoDono = API;"');
  vm.runInContext(src.replace(marca, marca + ' TS.__estoqueDe = estoqueDe;'), ctx, { filename: 'visaodono.js' });
  return vm.runInContext('TS', ctx);
}

test('VD-PERDE-INI-01: "Perdendo venda" das lojas lado a lado começa no primeiro dia com venda DA loja (o mesmo número da tela Estoque dela)', async () => {
  const TSv = visaoDono();
  const X = dia('2026-11-20');
  // loja 0 vende desde X−200; loja 1 abriu em X−19 e vendeu o produto Z (hoje zerado) 1 un/dia por R$ 10 de X−19 a X−5
  const linhas = [];
  for (let d = X - 200; d <= X; d++) linhas.push({ loja: 0, d, cod: 'OUT' });
  for (let d = X - 19; d <= X - 5; d++) linhas.push({ loja: 1, d, cod: 'Z' });
  linhas.push({ loja: 1, d: X, cod: 'OUT' });
  TSv.db = { n: linhas.length, loja: linhas.map((l) => l.loja), day: linhas.map((l) => l.d), qtd: linhas.map(() => 1), vt: linhas.map(() => 10),
    minDay: X - 200, maxDay: X, D: { cod: ['Z'], loja: ['LOJA A', 'LOJA B'] } };
  const itens = [{ cod: 'Z', un: 'UN', qtd: 0, custo: 4 }, { cod: 'OUT', un: 'UN', qtd: 50, custo: 1 }];
  const porCod = new Map(itens.map((it) => [it.cod, it]));
  TSv.eu = { pode: { custos: true } };
  TSv.estoqueBuscar = async () => ({ estoque: { itens }, cfg: { paradoDias: 60 } });
  TSv.motorEstoque = () => ({ consumo: (i) => [[porCod.get(linhas[i].cod), 1]], taxa: () => false, casar: (i) => ({ it: porCod.get(linhas[i].cod), kg: false }) });
  const r = await TSv.__estoqueDe('l2', new Set([1]));
  // a conta da tela Estoque da loja B (TS.db só dela: começa em X−19): R$ 150 em 15 dias = R$ 10 por dia
  const est = TSv.ruptura.perda({ vendas: linhas.filter((l) => l.cod === 'Z').map((l) => ({ d: l.d, q: 1, v: 10 })), qtd: 0, un: 'UN', hoje: X, inicio: X - 19 });
  assert.strictEqual(est.perdaDia, 10);
  assert.strictEqual(r.zerados.n, 1);
  assert.strictEqual(r.zerados.perdaDia, 10, 'antes: R$ 150 ÷ 60 dias (começava na primeira venda da loja A) = R$ 2,50');
});
