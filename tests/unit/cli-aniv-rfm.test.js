'use strict';
// Clientes (public/js/clientes.js): aniversário de 29/02 em ano comum (CLI-ANIV-29F-01) e mínimo de compras para
// 🏆 Campeão e 💚 Leal no RFM (CLI-RFM-MIN-01, decisão do dono B9, 16/12/2026)
const { test, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = path.join(__dirname, '../..');
const PUB = path.join(RAIZ, 'public/js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-aniv-rfm-'));
process.env.DATA_DIR = tmp;
process.env.CONFIG_FILE = path.join(tmp, 'lojas.json');
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja Um' }], usuarios: {} }));
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

/** contexto isolado com os arquivos da tela e o relógio parado em `agora` */
function telaVm(arquivos, agora) {
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, URLSearchParams, Intl, __agora: agora });
  vm.runInContext(`var window = globalThis; var location = { pathname: '/', hash: '' };
    (function () { var D = Date, t = __agora; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(t); } static now() { return t; } }; })();`, ctx);
  for (const f of arquivos) { vm.runInContext(fs.readFileSync(path.join(PUB, f), 'utf8'), ctx, { filename: 'public/js/' + f }); if (f === 'core.js') vm.runInContext('TS.pages = TS.pages || {};', ctx); }
  return ctx;
}
/** compras: [[cpf, diasAtrás, valor]]; cad: { cpf: { nascimento } } → TS.cli.lista resumida */
function clientes(agora, compras, cad = {}) {
  const { pack } = require('../../src/sources');
  const ctx = telaVm(['core.js', 'contas.js', 'rules.js', 'fidelidade.js', 'msgwpp.js', 'clientes.js'], agora);
  const hoje = vm.runInContext('TS.todayDay()', ctx);
  const iso = (n) => vm.runInContext(`TS.dayToIso(${hoje - n})`, ctx);
  const vendas = [], xml = []; let cupom = 1000;
  for (const [cpf, n, vt] of compras) { const c = cupom++, data = iso(n); vendas.push({ data, cupom: c, loja: 'LOJA UM', vendedor: 'MARIA', descricao: 'CANECA AZUL', produto: 'CANECA AZUL', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: '', subgrupo: '', cod: '9', qtd: 1, soNumeros: null, qtdCha: 0, vu: vt, du: 0, vt, min: null }); xml.push({ cpf, cupom: c, loja: 'LOJA UM', data }); }
  const cpfs = [...new Set(compras.map((x) => x[0]))];
  const corpo = JSON.stringify(pack({ vendas, meta: null, avisos: [], fontes: [], fidelidade: [], metaCfgs: [{ id: 'l1', nome: 'Loja Um', nomesVenda: ['LOJA UM'] }], xml,
    clientes: cpfs.map((cpf, k) => ({ cpf, nome: 'CLIENTE ' + k, celular: '61999990000', ...(cad[cpf] || {}) })) }, { lojas: [{ id: 'l1', nome: 'Loja Um' }], perfil: 'completo' }));
  const r = vm.runInContext(`(function (corpo) {
    TS.state.loja = 'l1'; TS.lojas = [{ id: 'l1', nome: 'Loja Um' }];
    TS.db = TS.decode(JSON.parse(corpo)); TS.rules.prepare(); TS.prepararClientes();
    return JSON.stringify(TS.cli.lista.map(function (c) { return { cpf: c.cpf, rfm: c.rfm, tags: Array.from(c.tags) }; }));
  })`, ctx)(corpo);
  return Object.fromEntries(JSON.parse(r).map((c) => [c.cpf, c]));
}

test('CLI-ANIV-29F-01: quem faz aniversário em 29/02 entra em "Aniversário (7 dias)" no 28/02 dos anos comuns', () => {
  const B = '11111111111', M = '22222222222';
  const cad = { [B]: { nascimento: '2000-02-29' }, [M]: { nascimento: '2000-03-01' } };
  const aniv = (agora) => { const l = clientes(Date.parse(agora), [[B, 10, 50], [M, 10, 50]], cad); return [l[B].tags.includes('aniv'), l[M].tags.includes('aniv')]; };
  assert.deepStrictEqual(aniv('2027-02-26T15:00:00Z'), [true, true], 'ano comum: 29/02 vira 28/02 (antes nunca entrava)');
  assert.deepStrictEqual(aniv('2027-02-21T15:00:00Z'), [true, false], 'ano comum: 28/02 é o último dia da janela');
  assert.deepStrictEqual(aniv('2027-03-01T15:00:00Z'), [false, true], 'ano comum: depois do 28/02 já passou');
  assert.deepStrictEqual(aniv('2028-02-26T15:00:00Z'), [true, true], 'ano bissexto: o próprio 29/02');
  assert.deepStrictEqual(aniv('2028-02-21T15:00:00Z'), [false, false], 'ano bissexto: 28/02 não é o aniversário de quem nasceu em 29/02');
  assert.deepStrictEqual(aniv('2026-12-28T15:00:00Z'), [false, false]);
});

test('CLI-RFM-MIN-01: 🏆 Campeão só com 3 compras ou mais no ano e 💚 Leal com 2 ou mais (antes 1 compra grande virava Campeão)', () => {
  const c = [];
  for (let k = 0; k < 9; k++) c.push(['3000000000' + k, 20 + k, 40]);        // 9 clientes: 1 compra pequena no ano
  for (let k = 0; k < 5; k++) c.push(['39999999999', 10 + 60 * k, 60]);       // frequente: 5 compras no ano
  const X = '11111111111', Y = '12222222222', Z = '13333333333', W = '14444444444';
  c.push([X, 5, 500], [X, 400, 30]);                                          // 1 compra no ano (grande, há 5 dias) + 1 há 400 dias
  c.push([Y, 5, 400], [Y, 100, 400]);                                         // 2 compras no ano, grandes, a última há 5 dias
  for (let k = 0; k < 3; k++) c.push([Z, 5 + 50 * k, 300]);                   // 3 compras no ano, grandes
  c.push([W, 100, 900], [W, 400, 30]);                                        // 1 compra no ano, grande, há 100 dias (recência 3)
  const l = clientes(Date.parse('2026-11-20T18:00:00Z'), c);
  assert.strictEqual(l['39999999999'].rfm.g, 'campeao');
  assert.strictEqual(l[Z].rfm.g, 'campeao', '3 compras no ano bastam');
  // X: notas de campeão ou leal (recência 5, valor alto), mas 1 compra no ano → cai em Promissor (veio há pouco, compra pouco)
  assert.ok(l[X].rfm.r >= 4 && Math.round((l[X].rfm.f + l[X].rfm.m) / 2) >= 3, JSON.stringify(l[X].rfm));
  assert.strictEqual(l[X].rfm.g, 'promissor');
  // Y: notas de campeão, mas só 2 compras → Leal
  assert.ok(Math.round((l[Y].rfm.f + l[Y].rfm.m) / 2) >= 4, JSON.stringify(l[Y].rfm));
  assert.strictEqual(l[Y].rfm.g, 'leal');
  // W: notas de leal (recência 3), 1 compra no ano → Precisa de atenção (a classe da recência 3)
  assert.strictEqual(l[W].rfm.r, 3); assert.ok(Math.round((l[W].rfm.f + l[W].rfm.m) / 2) >= 3, JSON.stringify(l[W].rfm));
  assert.strictEqual(l[W].rfm.g, 'atencao');
});
