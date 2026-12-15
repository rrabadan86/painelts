// Widget do celular (WIDGET-01…06): números pelas contas oficiais, chave própria (só o hash guardado, aparece uma vez),
// só admin e franqueado, as lojas da pessoa conferidas a cada pedido, e o ↻ que pede a busca das vendas.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const W = require('../../src/widget');
const CT = require('../../public/js/contas');

const linha = (data, vt, cupom, grupoC = 'CHÁ AROMATIZADO', cat = 'CHÁ') => ({ data, vendedor: 'ANA', vt, grupoC, cat, grupo: 'CHÁ VERDE AROMATIZADO', qtdCha: 0.1, descricao: 'Chá', vu: vt, qtd: 1, cupom });

test('WIDGET-01: Hoje, Semana e Mês pelas contas oficiais (TS.contas.resumo), com a comparação e a meta', () => {
  const HOJE = '2026-12-16'; // quarta
  const v = [];
  for (let d = 1; d <= 16; d++) { const iso = `2026-12-${String(d).padStart(2, '0')}`; v.push(linha(iso, 100, 'a' + d), linha(iso, 50, 'b' + d)); }
  for (let d = 1; d <= 16; d++) v.push(linha(`2026-11-${String(d).padStart(2, '0')}`, 120, 'n' + d));
  v.push(linha('2026-12-16', 30, 'eg', 'ESPAÇO GOURMET', 'ESPAÇO GOURMET')); // EG entra no faturamento, não na meta
  v.push({ ...linha('2026-12-16', 10, 'tx'), descricao: 'Taxa de Serviço' }); // taxa não é venda
  const loja = { id: 'l1', nome: 'L', metas: { '2026-12': 6200 } };
  const r = W.numeros({ loja, vendas: v, metaPlanilha: null, hoje: HOJE });
  const of = (de, ate) => CT.resumo(v.filter((x) => x.data >= de && x.data <= ate));
  assert.strictEqual(r.temHoje, true);
  assert.strictEqual(r.hoje.fat, of(HOJE, HOJE).fat); // 180: 100 + 50 + 30 do EG, sem a taxa
  assert.strictEqual(r.hoje.fat, 180);
  assert.strictEqual(r.hoje.cupons, 3);
  assert.strictEqual(r.hoje.eg, 30);
  assert.strictEqual(r.hoje.vs, Math.round((180 / 150 - 1) * 1000) / 1000); // quarta passada (09/12): 150
  assert.match(r.hoje.vsTxt, /qua/);
  assert.ok(r.hoje.meta && r.hoje.meta.valor > 0);
  // semana: segunda 14/12 até hoje, contra 07 a 09/12
  assert.strictEqual(r.semana.fat, of('2026-12-14', HOJE).fat);
  assert.strictEqual(r.semana.vs, Math.round((r.semana.fat / of('2026-12-07', '2026-12-09').fat - 1) * 1000) / 1000);
  // mês: 01 a 16/12, contra 01 a 16/11; % da meta pelas vendas da meta (sem EG)
  assert.strictEqual(r.mes.fat, of('2026-12-01', HOJE).fat);
  assert.strictEqual(r.mes.vs, Math.round((r.mes.fat / of('2026-11-01', '2026-11-16').fat - 1) * 1000) / 1000);
  assert.strictEqual(r.mes.meta.pct, Math.round(16 * 150 / 6200 * 1000) / 1000);
  assert.strictEqual(r.mes.meta.esperado, Math.round(15 / 30 * 1000) / 1000); // loja sem horário: todo dia aberto, menos 25/12 (FER-FECHA-01)
  assert.ok(r.mes.proj > r.mes.fat);
  // nunca custo, margem nem cliente
  const txt = JSON.stringify(r);
  for (const k of ['custo', 'margem', 'cpf', 'cliente', 'vendasMeta']) assert.ok(!txt.includes(k), k);
});

test('WIDGET-07: mesmo período do ano anterior — hoje e semana 364 dias antes, mês nas mesmas datas, até o horário de dadosEm', () => {
  const HOJE = '2026-12-16'; // quarta; 364 dias antes = quarta 17/12/2025
  const l = (data, vt, cupom, min) => ({ ...linha(data, vt, cupom), min });
  const v = [
    l('2026-12-16', 300, 'h1', 600), l('2026-12-14', 200, 's1', 600), l('2026-12-02', 500, 'm1', 600),
    // ano passado: quarta 17/12/2025 às 10:00 e às 18:00 (depois do corte de 14:00: fora), segunda 15/12, 02/12
    l('2025-12-17', 250, 'H1', 600), l('2025-12-17', 999, 'H2', 1080), l('2025-12-15', 100, 'S1', 600),
    l('2025-12-02', 400, 'M1', 600), l('2025-12-16', 50, 'M2', 600), // 16/12/2025 entra no mês (1 a 16), não na semana (15 a 17)
    l('2025-12-18', 777, 'fora', 600), // depois do dia comparado: fora de tudo
  ];
  const r = W.numeros({ loja: { id: 'l1', nome: 'L' }, vendas: v, metaPlanilha: null, hoje: HOJE, corte: 14 * 60 });
  assert.deepStrictEqual(r.hoje.anoAnt, { fat: 250, cupons: 1, tkm: 250, vs: { fat: 0.2, cupons: 0, tkm: 0.2 }, txt: 'vs. qua. 17/12/2025' });
  // semana: seg 15/12 a qua 17/12/2025 (até 14:00) = 100 + 50 + 250
  assert.deepStrictEqual(r.semana.anoAnt, { fat: 400, cupons: 3, tkm: 133.33, vs: { fat: 0.25, cupons: -0.333, tkm: 0.875 }, txt: 'vs. 15/12 a 17/12/2025' });
  // mês: 01 a 16/12/2025 = 400 + 100 + 50 (o 17/12 não entra)
  assert.deepStrictEqual(r.mes.anoAnt, { fat: 550, cupons: 3, tkm: 183.33, vs: { fat: 0.818, cupons: 0, tkm: 0.818 }, txt: 'vs. 01/12 a 16/12/2025' });
  // sem venda no período do ano passado: null; os campos de antes continuam iguais
  const s = W.numeros({ loja: { id: 'l1', nome: 'L' }, vendas: v.filter((x) => x.data >= '2026-01-01'), metaPlanilha: null, hoje: HOJE, corte: null });
  assert.deepStrictEqual([s.hoje.anoAnt, s.semana.anoAnt, s.mes.anoAnt], [null, null, null]);
  assert.strictEqual(s.mes.fat, 1000);
  // horário de dadosEm em Brasília; de um dia anterior = hoje ainda sem venda
  assert.strictEqual(W.corteDe(Date.parse('2026-12-16T17:00:00Z'), HOJE), 14 * 60);
  assert.strictEqual(W.corteDe(Date.parse('2026-12-15T23:00:00Z'), HOJE), -1);
  // 29/02 do ano bissexto compara com 01 a 28/02 do ano anterior
  const b = W.numeros({ loja: { id: 'l1', nome: 'L' }, vendas: [l('2028-02-29', 10, 'a', 600), l('2027-02-28', 10, 'b', 600)], metaPlanilha: null, hoje: '2028-02-29' });
  assert.strictEqual(b.mes.anoAnt.txt, 'vs. 01/02 a 28/02/2027');
});

test('WIDGET-02: robô do WhatsApp em uma palavra — enviando, pausado com o motivo, desconectado, fora do horário', () => {
  const s = (o) => ({ servico: true, ligado: true, pausa: null, hoje: { n: 12, teto: 30 }, proximoEm: null, motivo: null, conexao: { estado: 'conectado', qr: 'data:image/png;x' }, ...o });
  assert.strictEqual(W.resumoRobo({ servico: false }), null);
  assert.deepStrictEqual(W.resumoRobo(s({})), { hoje: 12, teto: 30, proximaEm: null, estado: 'enviando', texto: 'Enviando' });
  const p = W.resumoRobo(s({ pausa: { auto: true, em: '2026-12-16T17:12:00Z', motivo: '5 clientes seguidos sem WhatsApp' } }));
  assert.deepStrictEqual([p.estado, p.texto, p.desde], ['pausado', '5 clientes seguidos sem WhatsApp', '2026-12-16T17:12:00Z']);
  assert.strictEqual(W.resumoRobo(s({ motivo: { cod: 'desconectado', texto: 'x' } })).estado, 'desconectado');
  assert.strictEqual(W.resumoRobo(s({ motivo: { cod: 'fora_janela', texto: 'x' } })).estado, 'fora');
  assert.strictEqual(W.resumoRobo(s({ ligado: false })).estado, 'desligado');
  assert.ok(!JSON.stringify(W.resumoRobo(s({}))).includes('data:image'), 'nunca o QR');
});

test('WIDGET-06: ↻ sem chave — 1 pedido a cada 5 min por loja (erro "Aguarde N min"), podeAtualizar acompanha, limite por IP', async () => {
  const express = require('express');
  const C = require('../../src/config');
  const orig = { get: C.get, auditar: C.auditar };
  const loja = { id: 'lx', nome: 'Loja X', widgetAberto: true };
  C.get = () => ({ lojas: [loja], usuarios: {} });
  const auditoria = [];
  C.auditar = (...a) => auditoria.push(a);
  let rodou = 0;
  const app = express(); app.set('trust proxy', true);
  W.registrarPublico(app, { dadosLoja: async () => ({ raw: { vendas: [], metaPlanilha: null }, sig: 's', at: Date.now() }), situacaoRobo: async () => null, COL: { ativo: () => true, rodar: async () => { rodou++; return { status: 200, json: {} }; } } });
  const s = app.listen(0); const base = `http://127.0.0.1:${s.address().port}`;
  try {
    const ler = async () => (await (await fetch(base + '/api/widget?loja=lx')).json()).podeAtualizar;
    const pedir1 = (ip = '10.0.0.1') => fetch(base + '/api/widget/atualizar?loja=lx', { method: 'POST', headers: { 'X-Forwarded-For': ip } });
    assert.strictEqual(await ler(), true);
    const a = await pedir1();
    assert.strictEqual(a.status, 200);
    assert.strictEqual(rodou, 1);
    assert.deepStrictEqual(auditoria.map((x) => [x[0], x[2], x[3].semChave]), [['widget sem chave', 'lx', true]]);
    assert.strictEqual(await ler(), false);
    const b = await pedir1('10.0.0.2');
    assert.strictEqual(b.status, 429);
    assert.match((await b.json()).erro, /^Aguarde [1-5] min para atualizar de novo$/);
    assert.strictEqual(rodou, 1);
    // limite por IP: 6 pedidos em 15 min (mesmo recusados pelo cooldown)
    let st = 0;
    for (let i = 0; i < 7; i++) st = (await pedir1('10.0.0.3')).status;
    assert.strictEqual(st, 429);
    assert.match((await (await pedir1('10.0.0.3')).json()).erro, /Muitos pedidos/);
  } finally { s.close(); C.get = orig.get; C.auditar = orig.auditar; }
});

// ---------- pelo painel de verdade ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const PORTA = require('./_porta')(8300, 50); // faixa só deste arquivo
const BASE = `http://127.0.0.1:${PORTA}`;
let srv;
const cookies = {};
const pedir = (nome, url, opt = {}) => fetch(BASE + url, { redirect: 'manual', ...opt, headers: { Cookie: cookies[nome] || '', 'X-Painel': '1', ...(opt.headers || {}) } });
const comChave = (chave, url, opt = {}) => fetch(BASE + url, { ...opt, headers: { Authorization: 'Bearer ' + chave, 'X-Forwarded-For': '198.51.100.7' } });

before(async () => {
  const C = require('../../src/config');
  const senha = await C.hashSenhaAsync('senha-teste-123');
  const u = (perfil, lojas, extra) => ({ senha, perfil, lojas, ativo: true, ...extra });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja 1' }, { id: 'l2', nome: 'Loja 2' }], usuarios: { dono: u('franqueado', ['l1']), ger: u('gerente', ['l1']), adm: u('admin', ['*']) } }));
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '../..'), env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-widget', NODE_ENV: 'test', COLETOR_URL: '', GITHUB_TOKEN: '' }, stdio: ['ignore', 'ignore', 'pipe'] });
  await require('./_subir')(srv, BASE);
  let ip = 20;
  for (const nome of ['dono', 'ger', 'adm']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `203.0.113.${ip++}` }, body: `usuario=${nome}&senha=senha-teste-123` });
    cookies[nome] = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookies[nome].startsWith('ts_sess='), `login de ${nome}`);
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

test('WIDGET-03: a chave — só admin e franqueado, aparece uma vez, o painel guarda só o hash; gerar outra e apagar cortam na hora', async () => {
  assert.strictEqual((await pedir('ger', '/api/widget-chave')).status, 403); // gerente não tem widget
  assert.strictEqual((await pedir('ger', '/api/widget-chave', { method: 'POST' })).status, 403);
  assert.strictEqual((await pedir('dono', '/api/widget-chave', { method: 'POST', headers: { 'X-Painel': '' } })).status, 403); // sem X-Painel
  assert.deepStrictEqual(await (await pedir('dono', '/api/widget-chave')).json(), { tem: false });
  const g = await (await pedir('dono', '/api/widget-chave', { method: 'POST' })).json();
  assert.match(g.chave, /^tsw_[A-Za-z0-9_-]{32}$/);
  assert.strictEqual(g.fim, g.chave.slice(-4));
  // depois: só o fim, nunca a chave; no arquivo, só o hash
  const info = await (await pedir('dono', '/api/widget-chave')).json();
  assert.deepStrictEqual(Object.keys(info).sort(), ['em', 'fim', 'tem']);
  const cru = fs.readFileSync(CONFIG_FILE, 'utf8');
  assert.ok(!cru.includes(g.chave) && cru.includes(W.hashDe(g.chave)));
  // a chave lê só as lojas da pessoa
  const r = await comChave(g.chave, '/api/widget');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get('access-control-allow-origin'), '*');
  const j = await r.json();
  assert.deepStrictEqual(j.lojas.map((l) => l.id), ['l1']);
  assert.ok(j.lojas[0].vendas && 'hoje' in j.lojas[0].vendas);
  assert.strictEqual((await comChave(g.chave, '/api/widget?loja=l2')).status, 403);
  // ?k= para o widget que só faz um GET simples
  assert.strictEqual((await fetch(`${BASE}/api/widget?k=${g.chave}`)).status, 200);
  // a chave não abre o painel
  assert.strictEqual((await comChave(g.chave, '/api/dados?loja=l1')).status, 401);
  assert.strictEqual((await comChave(g.chave, '/api/widget-chave')).status, 401);
  // gerar outra: a antiga para na hora
  const g2 = await (await pedir('dono', '/api/widget-chave', { method: 'POST' })).json();
  assert.strictEqual((await comChave(g.chave, '/api/widget')).status, 401);
  assert.strictEqual((await comChave(g2.chave, '/api/widget')).status, 200);
  // ↻: sem o coletor nesta máquina (e na homologação) não roda, e avisa
  const at = await comChave(g2.chave, '/api/widget/atualizar?loja=l1', { method: 'POST' });
  assert.strictEqual(at.status, 400);
  assert.match((await at.json()).erro, /não está ligada/);
  // apagar
  assert.deepStrictEqual(await (await pedir('dono', '/api/widget-chave', { method: 'DELETE' })).json(), { tem: false });
  assert.strictEqual((await comChave(g2.chave, '/api/widget')).status, 401);
});

test('WIDGET-06: sem chave só a loja que o admin liberou — mesmo formato, limite por IP, cooldown no ↻, outras lojas pedem a chave', async () => {
  const sem = (url, opt = {}, ip = '198.51.100.60') => fetch(BASE + url, { ...opt, headers: { 'X-Forwarded-For': ip } });
  // antes de liberar: sem chave não abre
  assert.strictEqual((await sem('/api/widget?loja=l1')).status, 401);
  // só o admin libera (o franqueado não), com X-Painel, auditado
  assert.strictEqual((await pedir('dono', '/api/widget-aberto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loja: 'l1', aberto: true }) })).status, 403);
  assert.ok(!('lojas' in await (await pedir('dono', '/api/widget-chave')).json()));
  const lib = await pedir('adm', '/api/widget-aberto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loja: 'l1', aberto: true }) });
  assert.strictEqual(lib.status, 200);
  assert.deepStrictEqual((await lib.json()).lojas.filter((l) => l.aberto).map((l) => l.id), ['l1']);
  // leitura sem cabeçalho: só a loja pedida, o mesmo formato, sem cliente
  const r = await sem('/api/widget?loja=l1');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get('access-control-allow-origin'), '*');
  const j = await r.json();
  assert.deepStrictEqual(Object.keys(j).sort(), ['agora', 'lojas', 'podeAtualizar']);
  assert.deepStrictEqual(j.lojas.map((l) => l.id), ['l1']);
  assert.deepStrictEqual(Object.keys(j.lojas[0]).sort(), ['dadosEm', 'id', 'nome', 'robo', 'vendas']);
  assert.strictEqual(j.podeAtualizar, false); // sem o coletor nesta máquina
  for (const k of ['custo', 'margem', 'cpf', 'celular', 'cliente']) assert.ok(!JSON.stringify(j).includes(k), k);
  // outra loja e o resto da API continuam pedindo a chave/login
  assert.strictEqual((await sem('/api/widget?loja=l2')).status, 401);
  assert.strictEqual((await sem('/api/widget')).status, 401);
  assert.strictEqual((await sem('/api/dados?loja=l1')).status, 401);
  assert.strictEqual((await sem('/api/widget-chave')).status, 401);
  // ↻ sem cabeçalho: recusa com { erro } curto (aqui o coletor está desligado)
  const at = await sem('/api/widget/atualizar?loja=l1', { method: 'POST' });
  assert.strictEqual(at.status, 400);
  assert.match((await at.json()).erro, /não está ligada/);
  // limite por IP: 30 leituras por minuto
  let st = 200;
  for (let i = 0; i < 31 && st === 200; i++) st = (await sem('/api/widget?loja=l1', {}, '198.51.100.61')).status;
  assert.strictEqual(st, 429);
  assert.strictEqual((await sem('/api/widget?loja=l1', {}, '198.51.100.62')).status, 200); // outro IP segue
  // voltar a exigir a chave
  await pedir('adm', '/api/widget-aberto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loja: 'l1', aberto: false }) });
  assert.strictEqual((await sem('/api/widget?loja=l1', {}, '198.51.100.63')).status, 401);
});

test('WIDGET-05: quem deixou de ser admin/franqueado ou foi desativado perde o widget na hora; chave errada não diz nada', async () => {
  const g = await (await pedir('adm', '/api/widget-chave', { method: 'POST' })).json();
  assert.deepStrictEqual((await (await comChave(g.chave, '/api/widget')).json()).lojas.map((l) => l.id), ['l1', 'l2']);
  const C = require('../../src/config');
  const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  cfg.usuarios.adm.ativo = false;
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg));
  // o servidor relê o lojas.json pela data do arquivo
  await new Promise((ok) => setTimeout(ok, 1100));
  fs.utimesSync(CONFIG_FILE, new Date(), new Date());
  let st = 0;
  for (let i = 0; i < 20 && st !== 401; i++) { st = (await comChave(g.chave, '/api/widget')).status; if (st !== 401) await new Promise((ok) => setTimeout(ok, 300)); }
  assert.strictEqual(st, 401);
  assert.ok(C);
  const r = await comChave('tsw_' + 'x'.repeat(32), '/api/widget');
  assert.strictEqual(r.status, 401);
  assert.ok(!JSON.stringify(await r.json()).includes('adm'));
});
