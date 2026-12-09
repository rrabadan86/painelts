'use strict';
// CAMP-RET-HORA-01 (pedido do dono, 09/12/2026): "Quem voltou" e o faturamento do retorno das campanhas contam a compra do
// MESMO DIA do envio quando ela foi depois da mensagem. Antes o cupom do cliente (resumo() em clientes.js) não guardava a
// hora da venda (k.em) e toda compra do dia do envio ficava de fora. Caso real (Torres): envio da Campanha Resumo diário em
// 07/12/2026 às 12:02, compra no mesmo dia às 17:33 (cupom 11311) — não aparecia em "Quem voltou".
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pack } = require('../../src/sources');
const R = require('../../public/js/campretorno');

const PUB = path.join(__dirname, '../../public/js');
const AGORA = Date.parse('2026-12-09T15:00:00Z');

function telaVm() {
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, URLSearchParams, Intl, __agora: AGORA });
  vm.runInContext(`var window = globalThis; var location = { pathname: '/', hash: '' };
    (function () { var D = Date, t = __agora; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(t); } static now() { return t; } }; })();`, ctx);
  for (const f of ['core.js', 'contas.js', 'rules.js', 'fidelidade.js', 'msgwpp.js', 'clientes.js']) {
    vm.runInContext(fs.readFileSync(path.join(PUB, f), 'utf8'), ctx, { filename: 'public/js/' + f });
    if (f === 'core.js') vm.runInContext('TS.pages = TS.pages || {};', ctx);
  }
  return ctx;
}

const ENVIO = '2026-12-07T15:02:00.000Z'; // 07/12/2026 às 12:02 de Brasília
const hm = (h, m) => h * 60 + m;

/** cupons do cliente montados pela própria tela (TS.prepararClientes) a partir de vendas com/sem hora */
function cuponsDe(vendasCli) {
  const ctx = telaVm();
  const vendas = [], xml = [];
  for (const [cpf, data, cupom, min] of vendasCli) {
    vendas.push({ data, cupom, loja: 'LOJA UM', vendedor: 'MARIA', descricao: 'CANECA AZUL', produto: 'CANECA AZUL', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: '', subgrupo: '', cod: '9', qtd: 1, soNumeros: null, qtdCha: 0, vu: 50, du: 0, vt: 50, min });
    xml.push({ cpf, cupom, loja: 'LOJA UM', data });
  }
  // compras antigas para todos serem clientes de verdade
  const cpfs = [...new Set(vendasCli.map((v) => v[0]))];
  const corpo = JSON.stringify(pack({ vendas, meta: null, avisos: [], fontes: [], fidelidade: [], metaCfgs: [{ id: 'l1', nome: 'Loja Um', nomesVenda: ['LOJA UM'] }], xml,
    clientes: cpfs.map((cpf, k) => ({ cpf, nome: 'CLIENTE ' + k, celular: '' })) }, { lojas: [{ id: 'l1', nome: 'Loja Um' }], perfil: 'completo' }));
  const r = vm.runInContext(`(function (corpo) {
    TS.state.loja = 'l1'; TS.lojas = [{ id: 'l1', nome: 'Loja Um' }];
    TS.db = TS.decode(JSON.parse(corpo)); TS.rules.prepare(); TS.prepararClientes();
    return JSON.stringify(TS.cli.lista.map(function (c) { return [c.cpf, c.cupons.map(function (k) { return { cupom: k.cupom, day: k.day, vt: k.vt, em: k.em || null }; })]; }));
  })`, ctx)(corpo);
  return Object.fromEntries(JSON.parse(r));
}

test('CAMP-RET-HORA-01: o cupom do cliente guarda a hora da venda (em), no mesmo dia de Brasília (diaDe)', () => {
  const c = cuponsDe([['10000000001', '2026-12-07', 11311, hm(17, 33)], ['10000000002', '2026-12-07', 11200, null]]);
  const k = c['10000000001'][0];
  assert.strictEqual(k.em, '2026-12-07T20:33:00.000Z', '17:33 de Brasília = 20:33 UTC');
  assert.strictEqual(R.diaDe(k.em), k.day, 'diaDe(em) devolve o mesmo dia do cupom');
  assert.strictEqual(c['10000000002'][0].em, null, 'sem hora: sem em (fica como antes)');
});

test('CAMP-RET-HORA-01: envio 12:02 — compra 17:33 do mesmo dia conta; 10:00 não; sem hora não; dia seguinte conta', () => {
  const c = cuponsDe([
    ['10000000001', '2026-12-07', 11311, hm(17, 33)], // Luana: depois do envio
    ['10000000002', '2026-12-07', 11100, hm(10, 0)], //  antes do envio
    ['10000000003', '2026-12-07', 11200, null], //       sem hora
    ['10000000004', '2026-12-08', 11400, null], //       dia seguinte (mesmo sem hora)
  ]);
  const item = (cpf) => ({ cpf, st: 'e', em: ENVIO });
  const fim = R.diaDe(ENVIO) + 40;
  const volta = (cpf) => R.retornoItem(item(cpf), c[cpf], 30, fim);
  assert.strictEqual(volta('10000000001').voltou, true); assert.strictEqual(volta('10000000001').vt, 50);
  assert.deepStrictEqual(R.cuponsDoEnvio(item('10000000001'), c['10000000001'], 30).map((k) => k.cupom), [11311], 'aparece em "Quem voltou" com o cupom 11311');
  assert.strictEqual(volta('10000000002').voltou, false, 'compra às 10:00, antes da mensagem');
  assert.strictEqual(volta('10000000003').voltou, false, 'sem hora no mesmo dia: não arrisca');
  assert.strictEqual(volta('10000000004').voltou, true, 'dia seguinte');
});

test('CAMP-RET-HORA-01: os cupons do FIXE passam pelo mesmo resumo (a hora vale para eles também)', () => {
  const src = fs.readFileSync(path.join(PUB, 'clientes.js'), 'utf8');
  assert.match(src, /origem: 'fixe', fxMov: m, \.\.\.resumo\(cv\.itens\)/);
  assert.match(src, /day \* 864e5 \+ 3 \* 3600e3 \+ min \* 6e4/);
});
