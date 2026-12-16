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
