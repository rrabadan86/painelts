'use strict';
/* Reserva de estoque para encomenda (orçamento aprovado): RES-ENC-01…08.
   A conta única é src/reservas.js; o Estoque e o Pedido leem o `livre` pronto de /api/estoque e a trava de estoque das
   mensagens (src/lotes.js → disponivel) usa o mesmo livre. O servidor sobe de verdade (faixa 7800–7899) com dados numa pasta
   temporária, apagada no fim; nada sai para fora (sem coletor, WhatsApp, e-mail nem IA). */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawn } = require('child_process');

const RAIZ = path.join(__dirname, '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'resenc-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
const PORTA = require('./_porta')(7800, 100);
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-teste-123';
const RSV = require('../../src/reservas');
const ORC = require('../../src/orcamentos');
const LOT = require('../../src/lotes');

const ESTOQUE = { em: '2026-11-20T10:00:00-03:00', itens: [
  { cod: '100', desc: 'Caneca Exemplo', un: 'Un', qtd: 5, custo: 20 },
  { cod: '200', desc: 'Bule Exemplo', un: 'Un', qtd: 1, custo: 50 },
  { cod: '300', desc: 'Infusor Exemplo', un: 'Un', qtd: 4, custo: 8 },
] };
const orc = (x) => ({ id: 'a'.repeat(12), numero: 7, situacao: 'aprovado', cliente: { empresa: 'Empresa Secreta' }, itens: [], ...x });
const it = (cod, qtd, preco = 99.9) => ({ cod, nome: 'P' + cod, qtd, preco, desc: 0, custo: 10 });

let srv;
const cookies = {};
before(async () => {
  const C = require('../../src/config');
  const senha = await C.hashSenhaAsync(SENHA);
  const u = (perfil, lojas, x = {}) => ({ senha, perfil, lojas, ativo: true, nome: perfil, ...x });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um' }, { id: 'l2', nome: 'Loja Dois' }],
    usuarios: { adm: u('admin', ['*']), dono: u('franqueado', ['l1']), dono2: u('franqueado', ['l2']), ger: u('gerente', ['l1'], { telas: ['estoque'] }), vend: u('vendedor', ['l1'], { vendedor: 'ANA' }) },
  }));
  fs.mkdirSync(path.join(tmp, 'l1', 'estoque'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'l1', 'estoque', 'atual.json'), JSON.stringify(ESTOQUE));
  srv = spawn(process.execPath, ['server.js'], { cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-reservas', NODE_ENV: 'test', IA_FALSO: '1', ZAP_URL: '', ZAP_TOKEN: '', COLETOR_URL: '', COLETOR_TOKEN: '', GITHUB_TOKEN: '', SMTP_HOST: '', TELEGRAM_TOKEN: '' } });
  await require('./_subir')(srv, BASE);
  for (const nome of ['adm', 'dono', 'dono2', 'ger', 'vend']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `usuario=${nome}&senha=${SENHA}` });
    cookies[nome] = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookies[nome], 'login de ' + nome);
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});
async function pedir(quem, metodo, rota, corpo, { painel = true } = {}) {
  const headers = { Cookie: cookies[quem] };
  if (corpo) headers['Content-Type'] = 'application/json';
  if (painel && metodo !== 'GET') headers['X-Painel'] = '1';
  const r = await fetch(BASE + rota, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
  const txt = await r.text();
  let j = null; try { j = JSON.parse(txt); } catch { /* não é JSON */ }
  return { status: r.status, j, txt };
}
const auditoria = () => { try { return fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8'); } catch { return ''; } };

// ======================================= conta (src/reservas.js) =======================================
test('RES-ENC-01: orçamento aprovado reserva os itens que existem no estoque; rascunho, enviado e perdido não reservam', () => {
  const r = RSV.calcular([
    orc({ itens: [it('100', 2), it('200', 3)], entregarAte: '2026-12-01' }),
    orc({ id: 'b'.repeat(12), numero: 8, situacao: 'enviado', itens: [it('100', 9)] }),
    orc({ id: 'c'.repeat(12), numero: 9, situacao: 'rascunho', itens: [it('100', 9)] }),
    orc({ id: 'd'.repeat(12), numero: 10, situacao: 'perdido', itens: [it('300', 9)] }),
  ], ESTOQUE);
  assert.deepStrictEqual(Object.keys(r.porCod).sort(), ['100', '200']);
  assert.strictEqual(r.porCod['100'].qtd, 2);
  assert.deepStrictEqual(r.porCod['100'].orcs, [{ id: 'a'.repeat(12), numero: 7, qtd: 2, ate: '2026-12-01' }]);
  assert.deepStrictEqual(r.orcs, [{ id: 'a'.repeat(12), numero: 7, ate: '2026-12-01', itens: 2 }]);
  // dois aprovados com o mesmo produto somam
  const r2 = RSV.calcular([orc({ itens: [it('100', 2)] }), orc({ id: 'e'.repeat(12), numero: 11, itens: [it('100', 1), it('100', 1)] })], ESTOQUE);
  assert.strictEqual(r2.porCod['100'].qtd, 4);
  assert.deepStrictEqual(r2.porCod['100'].orcs.map((o) => [o.numero, o.qtd]), [[7, 2], [11, 2]]);
});

test('RES-ENC-02: "Entregue" e "Liberar a reserva" soltam a reserva', () => {
  assert.deepStrictEqual(RSV.calcular([orc({ itens: [it('100', 2)], entregueEm: '2026-11-21T10:00:00Z' })], ESTOQUE).porCod, {});
  assert.deepStrictEqual(RSV.calcular([orc({ itens: [it('100', 2)], reservaLiberadaEm: '2026-11-21T10:00:00Z' })], ESTOQUE).porCod, {});
  assert.deepStrictEqual([orc({}), orc({ entregueEm: 'x' }), orc({ reservaLiberadaEm: 'x' }), orc({ situacao: 'enviado' })].map(RSV.estadoReserva), ['reservado', 'entregue', 'liberada', null]);
});

test('RES-ENC-03: produto sem código, com código fora do estoque ou com quantidade zero não reserva', () => {
  const r = RSV.calcular([orc({ itens: [it('', 3), { nome: 'sem cod', qtd: 2 }, it('9999', 4), it('3001', 1), it('300', 0)] })], ESTOQUE);
  assert.deepStrictEqual(r.porCod, {});
  assert.strictEqual(r.orcs[0].itens, 0, 'o orçamento aparece (para o aviso da entrega), sem itens reservados');
});

test('RES-ENC-04: livre = saldo − reservado (nunca negativo) e falta = o que o saldo não cobre', () => {
  const r = RSV.calcular([orc({ itens: [it('100', 2), it('200', 3)] })], ESTOQUE);
  assert.deepStrictEqual(['saldo', 'qtd', 'livre', 'falta'].map((k) => r.porCod['100'][k]), [5, 2, 3, 0]);
  assert.deepStrictEqual(['saldo', 'qtd', 'livre', 'falta'].map((k) => r.porCod['200'][k]), [1, 3, 0, 2]);
  assert.strictEqual(RSV.livre(5, r, '100'), 3);
  assert.strictEqual(RSV.livre(4, r, '300'), 4, 'sem reserva, o livre é o saldo');
  assert.strictEqual(RSV.livre(-2, r, '999'), 0);
});

test('RES-ENC-05: trava de estoque das mensagens (disponivel) usa o livre — o que está separado não é oferecido', () => {
  const sem = LOT.disponivel({ estoque: ESTOQUE, compras: null });
  assert.deepStrictEqual(sem.itens.map((x) => x[2]), [1, 1, 1]);
  // a nota que chegou depois da planilha não libera o produto reservado (ela pode ser a que cobre a encomenda)
  const compras = { itens: { 200: [['2026-11-22', 5, 50]] } };
  const res = RSV.calcular([orc({ itens: [it('100', 5), it('200', 1)] })], ESTOQUE);
  const com = LOT.disponivel({ estoque: ESTOQUE, compras, reservas: res });
  assert.deepStrictEqual(com.itens.map((x) => [x[0], x[2]]), [['Caneca Exemplo', 0], ['Bule Exemplo', 0], ['Infusor Exemplo', 1]]);
  const parcial = LOT.disponivel({ estoque: ESTOQUE, compras: null, reservas: RSV.calcular([orc({ itens: [it('100', 4)] })], ESTOQUE) });
  assert.strictEqual(parcial.itens[0][2], 1, 'sobrou 1 livre: continua oferecido');
});

// ======================================= Pedido (public/js/pedido.js) =======================================
/** core.js + pedido.js num contexto novo, com `calcular` exposto só na memória do teste (como pedido-regras.test.js) */
function pedidoCalc() {
  const JS = path.join(RAIZ, 'public/js');
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' }; var document = { addEventListener() {}, title: 'Painel', hidden: false };", ctx);
  vm.runInContext(fs.readFileSync(path.join(JS, 'core.js'), 'utf8'), ctx, { filename: 'core.js' });
  vm.runInContext('TS.pages = TS.pages || {};', ctx);
  const src = fs.readFileSync(path.join(JS, 'pedido.js'), 'utf8');
  const marca = '  // ---------- tela ----------';
  assert.ok(src.includes(marca));
  vm.runInContext(src.replace(marca, '  TS.__ped = { calcular, setVal: (v) => { VAL = v; } };\n' + marca), ctx, { filename: 'pedido.js' });
  const TS = vm.runInContext('TS', ctx);
  const FIM = '2026-11-20', dia = (iso) => TS.isoToDay(iso);
  /** A1 vende 1 por dia nos últimos 30 dias; B1 não vende */
  const vendas = Array.from({ length: 30 }, (_, k) => ({ d: TS.dayToIso(dia(FIM) - k), cons: [['A1', 1]] }));
  const est = [{ cod: 'A1', desc: 'Bule', un: 'UN', custo: 10, qtd: 30 }, { cod: 'B1', desc: 'Caneca', un: 'UN', custo: 10, qtd: 1 }];
  const itens = new Map(est.map((x) => [x.cod, x]));
  TS.db = { n: vendas.length, day: vendas.map((v) => dia(v.d)), vt: vendas.map(() => 0), cat: vendas.map(() => 0), grupo: vendas.map(() => 1), ym: vendas.map((v) => v.d.slice(0, 7)), D: { cat: ['LOJA'] }, maxDay: dia(FIM), minDay: dia(FIM) - 100 };
  TS.rules = { ids: { eg: new Set([1]), chaTotal: new Set([0]) } };
  TS.classeOficial = () => ({ get: () => undefined, meses: 6 });
  const M = { ded: null, taxa: () => false, casar: () => null, custo: () => null, custoHoje: () => null, consumo: (i) => vendas[i].cons.map(([c, q]) => [itens.get(c), q]), porCod: itens };
  TS.__ped.setVal(new Map());
  return (resv) => TS.__ped.calcular(M, { itens: est }, { entregaDias: 7 }, null, { dias: 14, folgaPct: 0, cmvPct: null, crescimentoPct: null, proporcao: null }, 'reposicao', null, null, {}, null, {}, null, null, resv);
}

test('RES-ENC-04: o Pedido usa o estoque livre e o que a encomenda pede além do saldo entra como demanda', () => {
  const calc = pedidoCalc();
  const l = (R, cod) => R.linhas.find((r) => String(r.cod) === cod);
  const sem = calc(null);
  assert.ok(!l(sem, 'A1'), 'sem reserva: 30 em estoque cobrem os 21 dias de 1/dia (fora do pedido)');
  assert.ok(!l(sem, 'B1') || !(l(sem, 'B1').precisa > 0), 'B1 não vende: fora do pedido');
  const resv = { porCod: { A1: { qtd: 25, saldo: 30, livre: 5, falta: 0, orcs: [{ id: 'x', numero: 7, qtd: 25, ate: null }] }, B1: { qtd: 4, saldo: 1, livre: 0, falta: 3, orcs: [{ id: 'x', numero: 7, qtd: 4, ate: null }] } } };
  const com = calc(resv);
  assert.strictEqual(l(com, 'A1').qtd, 5, 'o estoque da linha é o livre');
  assert.strictEqual(Math.round(l(com, 'A1').precisa), 21 - 5, 'previsão 1/dia × (7 + 14) − livre 5');
  assert.match(l(com, 'A1').conta, /estoque livre/);
  assert.match(l(com, 'A1').conta, /orçamento nº 7/);
  assert.strictEqual(l(com, 'B1').precisa, 3, 'sem venda, mas faltam 3 para a encomenda: entra no pedido');
});

// ======================================= rotas =======================================
test('RES-ENC-06: rotas da entrega exigem X-Painel e perfil (só admin e franqueado da loja), não mudam a situação e são auditadas', async () => {
  const corpo = { loja: 'l1', cliente: { empresa: 'Empresa Secreta Ltda' }, itens: [{ cod: '100', nome: 'Caneca Exemplo', qtd: 2, preco: 87.65, desc: 0, custo: 20 }, { cod: '200', nome: 'Bule Exemplo', qtd: 3, preco: 87.65, desc: 0, custo: 50 }] };
  const o = await pedir('dono', 'POST', '/api/orcamentos', corpo);
  assert.strictEqual(o.status, 200, o.txt);
  const id = o.j.ok.id, rota = `/api/orcamentos/${id}/entrega`;
  // rascunho não tem entrega
  assert.strictEqual((await pedir('dono', 'POST', rota, { loja: 'l1', acao: 'entregue' })).status, 400);
  assert.strictEqual((await pedir('dono', 'POST', `/api/orcamentos/${id}/situacao`, { loja: 'l1', situacao: 'aprovado' })).j.ok.reserva, 'reservado');
  assert.strictEqual((await pedir('dono', 'POST', rota, { loja: 'l1', acao: 'entregue' }, { painel: false })).status, 403, 'sem X-Painel');
  for (const q of ['ger', 'vend']) assert.strictEqual((await pedir(q, 'POST', rota, { loja: 'l1', acao: 'entregue' })).status, 403, q);
  assert.strictEqual((await pedir('dono2', 'POST', rota, { loja: 'l1', acao: 'entregue' })).status, 400, 'franqueado de outra loja');
  assert.strictEqual((await pedir('dono', 'POST', rota, { loja: 'l1', acao: 'ate', ate: '2026-13-45' })).status, 400, 'data inválida');
  const ate = await pedir('dono', 'POST', rota, { loja: 'l1', acao: 'ate', ate: '2026-12-10' });
  assert.strictEqual(ate.status, 200, ate.txt);
  assert.strictEqual(ate.j.ok.entregarAte, '2026-12-10');
  // o Estoque vê a reserva: livre e falta prontos
  const e1 = await pedir('dono', 'GET', '/api/estoque?loja=l1');
  assert.deepStrictEqual(['qtd', 'livre', 'falta'].map((k) => e1.j.reservas.porCod['100'][k]), [2, 3, 0]);
  assert.deepStrictEqual(['qtd', 'livre', 'falta'].map((k) => e1.j.reservas.porCod['200'][k]), [3, 0, 2]);
  assert.deepStrictEqual(e1.j.reservas.orcs, [{ id, numero: o.j.ok.numero, ate: '2026-12-10', itens: 2 }]);
  // GET /api/orcamentos marca o estado
  assert.strictEqual((await pedir('dono', 'GET', '/api/orcamentos?loja=l1')).j.orcamentos.find((x) => x.id === id).reserva, 'reservado');
  // entregue: a reserva acaba, a situação continua "aprovado" (ORC-03) e não dá para marcar de novo nem liberar
  const ent = await pedir('dono', 'POST', rota, { loja: 'l1', acao: 'entregue' });
  assert.strictEqual(ent.status, 200, ent.txt);
  assert.deepStrictEqual([ent.j.ok.situacao, ent.j.ok.reserva, ent.j.ok.entreguePor], ['aprovado', 'entregue', 'dono']);
  assert.strictEqual((await pedir('dono', 'POST', rota, { loja: 'l1', acao: 'liberar' })).status, 400);
  assert.deepStrictEqual((await pedir('dono', 'GET', '/api/estoque?loja=l1')).j.reservas.porCod, {});
  assert.match(auditoria(), /orçamento \d+: entregar até 2026-12-10/);
  assert.match(auditoria(), /orçamento \d+: entregue/);
  // liberar a reserva (outro orçamento): o admin também pode
  const o2 = await pedir('dono', 'POST', '/api/orcamentos', corpo);
  await pedir('dono', 'POST', `/api/orcamentos/${o2.j.ok.id}/situacao`, { loja: 'l1', situacao: 'aprovado' });
  const lib = await pedir('adm', 'POST', `/api/orcamentos/${o2.j.ok.id}/entrega`, { loja: 'l1', acao: 'liberar' });
  assert.strictEqual(lib.status, 200, lib.txt);
  assert.deepStrictEqual([lib.j.ok.situacao, lib.j.ok.reserva], ['aprovado', 'liberada']);
  assert.match(auditoria(), /reserva do estoque liberada/);
  assert.deepStrictEqual((await pedir('dono', 'GET', '/api/estoque?loja=l1')).j.reservas.porCod, {});
});

test('RES-ENC-07: gerente com a tela Estoque recebe a quantidade reservada e o nº do orçamento, nunca o cliente nem o preço', async () => {
  const corpo = { loja: 'l1', cliente: { empresa: 'Empresa Secreta Ltda', contato: 'Fulana Secreta', telefone: '62999998888' }, itens: [{ cod: '300', nome: 'Infusor Exemplo', qtd: 1, preco: 87.65, desc: 0, custo: 8 }] };
  const o = await pedir('dono', 'POST', '/api/orcamentos', corpo);
  await pedir('dono', 'POST', `/api/orcamentos/${o.j.ok.id}/situacao`, { loja: 'l1', situacao: 'aprovado' });
  const g = await pedir('ger', 'GET', '/api/estoque?loja=l1');
  assert.strictEqual(g.status, 200, g.txt);
  const r = g.j.reservas;
  assert.strictEqual(r.porCod['300'].qtd, 1);
  assert.strictEqual(r.porCod['300'].orcs[0].numero, o.j.ok.numero);
  const txt = JSON.stringify(r);
  assert.ok(!/Secreta|Fulana|62999998888|87\.65|preco|cliente/.test(txt), txt);
  assert.deepStrictEqual(Object.keys(r.porCod['300']).sort(), ['falta', 'livre', 'orcs', 'qtd', 'saldo']);
  assert.deepStrictEqual(Object.keys(r.porCod['300'].orcs[0]).sort(), ['ate', 'id', 'numero', 'qtd']);
  // a gerente continua sem orçamento e a vendedora sem estoque
  assert.strictEqual((await pedir('ger', 'GET', '/api/orcamentos?loja=l1')).status, 403);
  assert.strictEqual((await pedir('vend', 'GET', '/api/estoque?loja=l1')).status, 403);
});

test('RES-ENC-08: orçamento aprovado continua sem editar; a entrega não abre brecha para mudar itens nem situação', () => {
  // direto no módulo (pasta temporária do teste)
  const o = ORC.salvar('l2', { cliente: { empresa: 'X' }, itens: [it('100', 1)] }, 'franq').ok;
  assert.match(ORC.entrega('l2', o.id, 'entregue', null, 'f').erro, /aprovado/);
  ORC.situacao('l2', o.id, 'aprovado', '', 'f');
  assert.match(ORC.entrega('l2', o.id, 'outra', null, 'f').erro, /inválida/);
  const r = ORC.entrega('l2', o.id, 'ate', '', 'f');
  assert.ok(r.ok && !('entregarAte' in r.ok), 'data vazia apaga');
  assert.ok(ORC.entrega('l2', o.id, 'liberar', null, 'f').ok.reservaLiberadaEm);
  assert.match(ORC.entrega('l2', o.id, 'entregue', null, 'f').erro, /liberada/);
  assert.strictEqual(ORC.ler('l2', o.id).situacao, 'aprovado');
  assert.match(ORC.salvar('l2', { id: o.id, cliente: { empresa: 'X' }, itens: [it('100', 9)] }, 'f').erro, /aprovado/);
});
