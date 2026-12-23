// AUTOCONF-01…06 — auto-conferência diária das contas com os dados de verdade (pedido do dono, 01/12/2026): cada conferência
// pega o erro que ela promete, uma fonte que falha vira "não consegui conferir" (as outras seguem), roda uma vez por dia e
// só admin e franqueado (das lojas dele) veem e rodam.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'autoconf-'));
process.env.DATA_DIR = tmp;
const AC = require('../../src/autoconferencia');

const HOJE = '2026-12-10';
const venda = (data, vt, extra) => ({ data, vt, qtd: 1, vu: vt, descricao: 'CHÁ', grupoC: 'CHÁ AROMATIZADO', cat: 'CHÁ', vendedor: 'ANA', ...extra });
const base = () => ({
  hoje: HOJE,
  vendas: [venda('2026-12-01', 100), venda('2026-12-02', 50), venda('2026-11-20', 30)],
  meta: { metaHoje: 300, divisao: { partes: [{ nome: 'ANA', alvo: 150 }, { nome: 'BIA', alvo: 150 }] } },
  proj: { proj: 5000, realizado: 150, restantes: 20 },
  estoque: { itens: [{ cod: '1', qtd: 1.5, custo: 100, tipoProd: 'granel' }, { cod: '2', qtd: 3, custo: 10, tipoProd: 'envasado' }] },
  lotes: [{ cod: '1', saldo: 1 }, { cod: '1', saldo: 0.5 }],
  reservas: { porCod: { 2: { qtd: 1, saldo: 3, livre: 2, falta: 0 } } },
});
const item = (r, id) => r.itens.find((i) => i.id === id);

test('AUTOCONF-01: com as contas certas, todas fecham', () => {
  const r = AC.conferir(base());
  assert.deepStrictEqual(r.itens.map((i) => i.id), ['VENDAS', 'FAT', 'META', 'PROJ', 'LOTES', 'ESTOQUE', 'RESERVAS']);
  assert.ok(r.itens.every((i) => i.ok), JSON.stringify(r.itens));
});

test('AUTOCONF-02: cada conferência acha o erro que promete', () => {
  const casos = [
    ['VENDAS', (f) => f.vendas.push(venda('2026-12-03', NaN))],
    ['VENDAS', (f) => f.vendas.push(venda('03/12/2026', 10))],
    ['META', (f) => { f.meta.metaHoje = NaN; }],
    ['META', (f) => { f.meta.divisao.partes[1].alvo = 100; }],
    ['PROJ', (f) => { f.proj.proj = 100; }],
    ['PROJ', (f) => { f.proj.proj = Infinity; }],
    ['LOTES', (f) => { f.lotes[1].saldo = 0.4; }],
    ['ESTOQUE', (f) => { f.estoque.itens[1].custo = -5; }],
    ['ESTOQUE', (f) => { f.estoque.itens[1].qtd = 'x'; }],
    ['RESERVAS', (f) => { f.reservas.porCod[2].livre = 3; }],
  ];
  for (const [id, quebrar] of casos) {
    const f = base(); quebrar(f);
    const r = AC.conferir(f);
    assert.strictEqual(item(r, id).ok, false, `${id} devia acusar: ${quebrar}`);
    assert.ok(r.itens.filter((i) => i.id !== id).every((i) => i.ok), `só ${id} acusa: ${JSON.stringify(r.itens)}`);
  }
  // o detalhe diz o código do produto, nunca o custo
  const f = base(); f.lotes[1].saldo = 0.4;
  assert.match(item(AC.conferir(f), 'LOTES').detalhe, /códigos 1\b/);
  assert.doesNotMatch(JSON.stringify(AC.conferir(f).itens.map((i) => i.detalhe)), /\b100\b|R\$/, 'sem valor de custo no detalhe');
});

test('AUTOCONF-07: valor vazio não conta como zero — dia sem valor, estoque sem quantidade; uma linha solta vazia passa', () => {
  const f = base(); f.vendas.push(venda('2026-12-03', null), venda('2026-12-03', null), venda('2026-12-03', 5));
  assert.strictEqual(item(AC.conferir(f), 'VENDAS').ok, false); assert.match(item(AC.conferir(f), 'VENDAS').detalhe, /12-03|03\/12/);
  const s = base(); s.vendas.push(venda('2026-12-03', null), venda('2026-12-03', 5), venda('2026-12-03', 5));
  assert.strictEqual(item(AC.conferir(s), 'VENDAS').ok, true);
  for (const q of [null, '']) { const e = base(); e.estoque.itens[1].qtd = q; assert.strictEqual(item(AC.conferir(e), 'ESTOQUE').ok, false); }
});

test('AUTOCONF-03: fonte que falha vira "não consegui conferir"; sem dados a conferência não aparece; erro dentro dela não derruba as outras', async () => {
  const deps = {
    hoje: () => HOJE, hora: () => 6,
    dados: async () => ({ vendas: base().vendas, metaPlanilha: null }),
    lotes: () => { throw new Error('planilha de estoque ilegível'); },
    reservas: () => ({ porCod: {} }),
  };
  const r = await AC.rodarLoja({ id: 'l1', nome: 'L1', metas: {} }, deps);
  assert.strictEqual(item(r, 'LOTES').ok, false); assert.match(item(r, 'LOTES').detalhe, /Não consegui conferir: planilha de estoque ilegível/);
  assert.strictEqual(item(r, 'ESTOQUE').erro, true);
  assert.ok(item(r, 'VENDAS').ok && item(r, 'FAT').ok, 'as outras seguem');
  assert.strictEqual(item(r, 'META'), undefined, 'sem meta no mês: não aparece');
  // sem reservas: não aparece
  assert.strictEqual(item(AC.conferir({ ...base(), reservas: null }), 'RESERVAS'), undefined);
  // uma conferência que quebra por dentro não derruba as outras
  const f = base(); f.estoque = { itens: [null] };
  const r2 = AC.conferir(f);
  assert.strictEqual(item(r2, 'ESTOQUE').erro, true);
  assert.ok(item(r2, 'VENDAS').ok);
});

test('AUTOCONF-04: roda uma vez por dia por loja (o "Conferir agora" força) e guarda o resultado', async () => {
  let n = 0;
  const deps = { hoje: () => HOJE, hora: () => 6, dados: async () => { n++; return { vendas: base().vendas }; }, lotes: () => ({ lotes: [], estoque: { itens: [] } }), reservas: () => null };
  const lojas = [{ id: 'l1', nome: 'L1' }, { id: 'l2', nome: 'L2' }];
  assert.strictEqual(await AC.rodarTodas(lojas, deps), 2);
  assert.strictEqual(await AC.rodarTodas(lojas, deps), 0, 'no mesmo dia não roda de novo');
  assert.strictEqual(await AC.rodarTodas(lojas, deps, { forcar: true }), 2);
  assert.strictEqual(n, 4);
  const g = AC.ler('l1');
  assert.strictEqual(g.hoje, HOJE); assert.ok(g.itens.length >= 2);
  assert.deepStrictEqual(AC.problemas(g), []);
});

// ---------- rotas ----------
const PORTA = require('./_porta')(8100, 50); // faixa só deste arquivo
const BASE = `http://127.0.0.1:${PORTA}`;
const srvTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'autoconf-srv-'));
const CONFIG_FILE = path.join(srvTmp, 'lojas.json');
let srv = null;
const cookies = {};
const pedir = (nome, url, opt = {}) => fetch(BASE + url, { redirect: 'manual', ...opt, headers: { Cookie: cookies[nome] || '', 'X-Painel': '1', 'Content-Type': 'application/json', ...(opt.headers || {}) } });
before(async () => {
  const C = require('../../src/config');
  const senha = await C.hashSenhaAsync('senha-teste-123');
  const u = (perfil, lojas, extra) => ({ senha, perfil, lojas, ativo: true, ...extra });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja 1' }, { id: 'l2', nome: 'Loja 2' }],
    usuarios: { adm: u('admin', ['l1', 'l2']), fr1: u('franqueado', ['l1']), ger: u('gerente', ['l2'], { telasV: 8 }), vend: u('vendedor', ['l2'], { vendedor: 'ANA' }) } }));
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '../..'), env: { ...process.env, PORT: String(PORTA), DATA_DIR: srvTmp, CONFIG_FILE, SESSION_SECRET: 'teste-autoconf', NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] });
  await require('./_subir')(srv, BASE);
  let ip = 40;
  for (const nome of ['adm', 'fr1', 'ger', 'vend']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `203.0.113.${ip++}` }, body: `usuario=${nome}&senha=senha-teste-123` });
    cookies[nome] = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookies[nome].startsWith('ts_sess='), `login de ${nome}`);
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  for (const d of [tmp, srvTmp]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste
});

test('AUTOCONF-05: só admin e franqueado (das lojas dele) veem e rodam; rodar pede X-Painel; a apresentação não roda nada', async () => {
  assert.strictEqual((await pedir('ger', '/api/autoconferencia')).status, 403);
  assert.strictEqual((await pedir('vend', '/api/autoconferencia')).status, 403);
  assert.strictEqual((await pedir('ger', '/api/autoconferencia/rodar', { method: 'POST', body: JSON.stringify({ loja: 'l2' }) })).status, 403);
  assert.strictEqual((await pedir('fr1', '/api/autoconferencia/rodar', { method: 'POST', body: JSON.stringify({ loja: 'l2' }) })).status, 400, 'franqueado não roda a loja dos outros');
  assert.strictEqual((await pedir('fr1', '/api/autoconferencia/rodar', { method: 'POST', body: JSON.stringify({ loja: 'l1' }), headers: { 'X-Painel': '' } })).status, 403, 'sem X-Painel');
  const r = await pedir('fr1', '/api/autoconferencia/rodar', { method: 'POST', body: JSON.stringify({ loja: 'l1' }) });
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.ok(Array.isArray(j.itens));
  assert.ok(fs.existsSync(path.join(srvTmp, 'l1', 'autoconferencia.json')), 'gravou o resultado da loja');
  const fr = await (await pedir('fr1', '/api/autoconferencia')).json();
  assert.deepStrictEqual(fr.lojas.map((l) => l.id), ['l1'], 'franqueado vê só a loja dele');
  const adm = await (await pedir('adm', '/api/autoconferencia')).json();
  assert.deepStrictEqual(adm.lojas.map((l) => l.id), ['l1', 'l2']);
  assert.strictEqual(adm.lojas[1].itens, null, 'loja ainda não conferida');
  // apresentação: exemplo fixo, nada gravado
  const d = await (await fetch(BASE + '/api/demo/autoconferencia')).json();
  assert.strictEqual(d.demo, true); assert.ok(d.lojas.length >= 2);
  assert.ok(d.lojas[0].itens.length >= 5 && d.lojas.every((l) => l.itens.every((i) => i.ok)), 'o exemplo mostra as contas conferidas, todas fechando');
  const dr = await fetch(BASE + '/api/demo/autoconferencia/rodar', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel': '1' }, body: JSON.stringify({ loja: 'demo-centro' }) });
  assert.strictEqual(dr.status, 200);
  assert.ok(!fs.existsSync(path.join(srvTmp, 'demo-centro')), 'a apresentação não grava');
});
