'use strict';
// Robô do WhatsApp: quem pode o quê nas rotas /api/zap/* e na opção "Enviar pelo robô" das campanhas.
// Sobe o painel de verdade (dados temporários) e um robô de mentira em HTTP que só anota o que foi pedido.
//   admin, franqueado da loja e gerente com a tela Clientes → tudo (decisão do dono: a gerente lê o QR) · vendedora e gerente sem Clientes → nada
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zapr-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const PORTA = require('./_porta')(5600, 300); // faixa só deste arquivo (3200–3799 permissões, 3900–4099 segurança, 4100–4299 conferência, 4300–4499 perdas, 4600–4899 franqueado); serviço de mentira sempre em listen(0): faixas sobrepostas derrubam o vizinho quando o sorteio coincide
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-teste-123';
const QR = 'data:image/png;base64,AAAA';
let srv, zap, C, portaZap;
const chamadas = []; // o que chegou ao robô de mentira: "POST /conectar/l1"
const robo = { estado: 'conectado' };
const cookies = {};
let ipSeq = 60;

const pedir = (nome, url, opt = {}) => fetch(BASE + url, { ...opt, headers: { Cookie: cookies[nome] || '', 'X-Painel': '1', 'Content-Type': 'application/json', ...(opt.headers || {}) } });
const post = (nome, url, corpo) => pedir(nome, url, { method: 'POST', body: JSON.stringify(corpo || {}) });
const put = (nome, url, corpo) => pedir(nome, url, { method: 'PUT', body: JSON.stringify(corpo || {}) });
const estado = (loja) => { try { return JSON.parse(fs.readFileSync(path.join(tmp, loja, 'zap', 'estado.json'), 'utf8')); } catch { return null; } };
const auditoria = () => fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const CFG = { horario: 'proprio', min: 600, max: 900, das: '10:00', as: '17:00', dias: [1, 2, 3], teto: 12, falhas: 2, esperaConversa: 5, bloco: 3, atualizaSeg: 6 };

before(async () => {
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
  C = require('../../src/config');
  const senha = await C.hashSenhaAsync(SENHA);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um' }, { id: 'l2', nome: 'Loja Dois' }, { id: 'l3', nome: 'Loja Três', zap: { teto: 20 } }],
    usuarios: {
      chefe: { senha, perfil: 'admin', lojas: ['*'], ativo: true },
      dono1: { senha, perfil: 'franqueado', lojas: ['l1'], ativo: true, robo: true },
      gercli: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['clientes'], telasV: 8, robo: true },
      // ZAP-PERM: sem a liberação do admin para o robô; dono2 também sem as Conversas
      dono2: { senha, perfil: 'franqueado', lojas: ['l1'], ativo: true, robo: false, conversas: false },
      gerno: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['clientes'], telasV: 8, robo: false },
      // de antes da regra (sem o campo): quem tinha loja com o robô continua; quem não tinha fica desligado
      velho: { senha, perfil: 'franqueado', lojas: ['l3'], ativo: true },
      velho2: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['clientes'], telasV: 8 },
      gersem: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['estoque'], telasV: 8 },
      vend1: { senha, perfil: 'vendedor', lojas: ['l1'], ativo: true, vendedor: 'ANA' },
    },
  }));
  zap = http.createServer((req, res) => {
    if (req.method !== 'GET') chamadas.push(`${req.method} ${req.url}`);
    res.setHeader('Content-Type', 'application/json');
    if (req.headers['x-zap-token'] !== 'token-zap-teste') { res.statusCode = 401; return res.end('{}'); }
    if (req.url.startsWith('/status/')) return res.end(JSON.stringify({ estado: robo.estado, qr: robo.estado === 'qr' ? QR : null, codigo: robo.estado === 'codigo' ? 'ABCD1234' : null, numeroFim: robo.estado === 'conectado' ? '5562999998888' : null, desde: null, erro: null }));
    if (req.url.startsWith('/optouts/')) return res.end(JSON.stringify({ itens: [] }));
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((ok) => zap.listen(0, '127.0.0.1', ok));
  portaZap = zap.address().port;
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '../..'), stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-zap', NODE_ENV: 'test', IA_FALSO: '1', ZAP_URL: `http://127.0.0.1:${portaZap}`, ZAP_TOKEN: 'token-zap-teste', COLETOR_URL: '', COLETOR_TOKEN: '', GITHUB_TOKEN: '' } });
  await require('./_subir')(srv, BASE); // até 90 s, e mostra o erro do servidor se ele cair
  for (const nome of ['chefe', 'dono1', 'gercli', 'gersem', 'vend1', 'dono2', 'gerno', 'velho']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `203.0.113.${ipSeq++}` }, body: `usuario=${nome}&senha=${encodeURIComponent(SENHA)}` });
    const c = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(c.startsWith('ts_sess='), `login de ${nome}`);
    cookies[nome] = c;
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  if (zap) await new Promise((ok) => zap.close(ok));
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

test('situação: admin, franqueado da loja e gerente com Clientes veem; vendedora e gerente sem Clientes não', async () => {
  for (const [nome, st] of [['chefe', 200], ['dono1', 200], ['gercli', 200], ['gersem', 403], ['vend1', 403]]) assert.strictEqual((await pedir(nome, '/api/zap/situacao?loja=l1')).status, st, nome);
  assert.strictEqual((await pedir('dono1', '/api/zap/situacao?loja=l2')).status, 400, 'franqueado na loja dos outros');
  assert.strictEqual((await pedir('gercli', '/api/zap/situacao?loja=l2')).status, 400, 'gerente na loja dos outros');
  assert.strictEqual((await fetch(BASE + '/api/zap/situacao?loja=l1', { redirect: 'manual' })).status !== 200, true, 'sem entrar no painel');
  const s = await (await pedir('dono1', '/api/zap/situacao?loja=l1')).json();
  assert.strictEqual(s.servico, true);
  assert.strictEqual(s.conexao.numeroFim, '8888', 'só os 4 últimos dígitos do número');
  assert.ok(!JSON.stringify(s).includes('5562999998888'));
  assert.deepStrictEqual(s.cfg, { horario: 'loja', min: 900, max: 1200, das: '09:00', as: '18:30', dias: [1, 2, 3, 4, 5, 6], teto: 30, falhas: 3, esperaConversa: 3, bloco: 5, atualizaSeg: 4 }, 'padrões do dono');
  // ZAP-HORA-LOJA: a situação traz a agenda dos próximos 21 dias (loja sem horário cadastrado: cai no horário próprio)
  assert.strictEqual(s.agenda.length, 21);
  assert.ok(s.agenda.every((a) => a === null || (/^\d{4}-\d\d-\d\d$/.test(a.dia) && a.das === '09:00' && a.as === '18:30')));
  assert.strictEqual(s.horarioLoja, null, 'loja sem horário de funcionamento cadastrado');
  assert.strictEqual(s.ligado, false, 'começa desligado');
  assert.deepStrictEqual(s.pode, { configurar: true, pausar: true });
  assert.deepStrictEqual((await (await pedir('gercli', '/api/zap/situacao?loja=l1')).json()).pode, { configurar: true, pausar: true }, 'gerente com Clientes também configura');
});

test('ZAP-PERM-01: robô do WhatsApp só com a liberação do admin — sem ela, franqueado e gerente veem a situação sem QR e não conectam, configuram nem ligam campanha', async () => {
  robo.estado = 'qr';
  try {
    for (const nome of ['dono2', 'gerno']) {
      const r = await pedir(nome, '/api/zap/situacao?loja=l1');
      assert.strictEqual(r.status, 200, nome);
      const s = await r.json();
      assert.strictEqual(s.conexao.qr, undefined, `${nome}: sem o QR`);
      assert.deepStrictEqual(s.pode, { configurar: false, pausar: true });
    }
  } finally { robo.estado = 'conectado'; }
  chamadas.length = 0;
  for (const nome of ['dono2', 'gerno']) {
    for (const rota of ['conectar', 'desconectar', 'ligar']) assert.strictEqual((await post(nome, `/api/zap/${rota}`, { loja: 'l1' })).status, 403, `${nome} ${rota}`);
    assert.strictEqual((await put(nome, '/api/zap/config', { loja: 'l1', ...CFG })).status, 403, `${nome} configura`);
    const c = await post(nome, '/api/campanhas', { loja: 'l1', nome: 'Teste perm', mensagem: 'Oi {nome}', filtros: {}, lista: [{ cpf: '11144477735', nome: 'Ana', wpp: '62999998888' }], robo: true });
    assert.strictEqual(c.status, 403, `${nome} liga campanha no robô`);
  }
  assert.deepStrictEqual(chamadas, [], 'nada chegou ao robô');
  const eu = async (n) => (await (await pedir(n, '/api/eu')).json()).pode;
  assert.strictEqual((await eu('dono2')).robo, false);
  assert.strictEqual((await eu('dono1')).robo, true);
  assert.strictEqual((await eu('chefe')).robo, true, 'admin sempre');
  // de antes da regra: gravado uma vez na subida pelo que a loja já usava
  const cru = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).usuarios;
  assert.strictEqual(cru.velho.robo, true, 'franqueado de loja que já tinha o robô continua liberado');
  assert.strictEqual(cru.velho2.robo, false, 'gerente de loja sem o robô fica desligado');
  assert.strictEqual(cru.vend1.robo, undefined, 'vendedora não ganha o campo');
  assert.strictEqual((await eu('velho')).robo, true);
});

test('ZAP-PERM-02: Conversas do WhatsApp vêm liberadas para o franqueado e o admin pode tirar; só o admin muda robô e Conversas', async () => {
  assert.strictEqual((await pedir('dono1', '/api/conversas?loja=l1')).status, 200, 'franqueado com Conversas');
  assert.strictEqual((await pedir('dono2', '/api/conversas?loja=l1')).status, 403, 'franqueado sem Conversas');
  assert.strictEqual((await post('dono2', '/api/conversas/responder', { loja: 'l1', chat: '5562999998888', texto: 'oi' })).status, 403);
  assert.strictEqual((await (await pedir('dono2', '/api/eu')).json()).pode.conversas, false);
  // o franqueado não consegue se liberar nem liberar a gerente dele
  assert.strictEqual((await put('dono1', '/api/admin/usuarios/gerno', { robo: true })).status, 200);
  assert.strictEqual(JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).usuarios.gerno.robo, false, 'franqueado não libera o robô');
  // o admin libera e tira
  assert.strictEqual((await put('chefe', '/api/admin/usuarios/dono2', { robo: true, conversas: true })).status, 200);
  let u = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).usuarios.dono2;
  assert.strictEqual(u.robo, true); assert.strictEqual(u.conversas, undefined, 'liberada = sem a marca');
  assert.strictEqual((await pedir('dono2', '/api/conversas?loja=l1')).status, 200);
  assert.strictEqual((await post('dono2', '/api/zap/conectar', { loja: 'l1' })).status, 200, 'liberado conecta');
  assert.strictEqual((await put('chefe', '/api/admin/usuarios/dono2', { robo: false, conversas: false })).status, 200);
  u = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).usuarios.dono2;
  assert.strictEqual(u.robo, false); assert.strictEqual(u.conversas, false);
  assert.ok(auditoria().some((a) => a.acao === 'alterou usuário' && a.alvo === 'dono2' && a.detalhe.roboWhatsapp === 'tirado' && a.detalhe.conversas === 'tiradas'));
  // a lista de Usuários mostra o que vale
  const est = await (await pedir('chefe', '/api/admin/estado')).json();
  const lin = (n) => est.usuarios.find((x) => x.nome === n);
  assert.deepStrictEqual([lin('dono1').robo, lin('dono1').conversas, lin('dono2').robo, lin('dono2').conversas, lin('chefe').robo], [true, true, false, false, true]);
});

test('QR e código de pareamento só chegam a quem conecta (admin, franqueado e gerente com Clientes); nunca à vendedora nem ao gerente sem Clientes', async () => {
  robo.estado = 'qr';
  try {
    assert.strictEqual((await (await pedir('dono1', '/api/zap/situacao?loja=l1')).json()).conexao.qr, QR);
    const g = await (await pedir('gercli', '/api/zap/situacao?loja=l1')).json();
    assert.strictEqual(g.conexao.estado, 'qr');
    assert.strictEqual(g.conexao.qr, QR, 'a gerente com Clientes lê o QR');
    for (const nome of ['gersem', 'vend1']) { const r = await pedir(nome, '/api/zap/situacao?loja=l1'); assert.strictEqual(r.status, 403, nome); assert.ok(!(await r.text()).includes(QR)); }
    robo.estado = 'codigo';
    assert.strictEqual((await (await pedir('chefe', '/api/zap/situacao?loja=l1')).json()).conexao.codigo, 'ABCD1234');
    assert.strictEqual((await (await pedir('gercli', '/api/zap/situacao?loja=l1')).json()).conexao.codigo, 'ABCD1234');
    for (const nome of ['gersem', 'vend1']) assert.ok(!(await (await pedir(nome, '/api/zap/situacao?loja=l1')).text()).includes('ABCD1234'), nome);
  } finally { robo.estado = 'conectado'; }
});

for (const [rota, noRobo] of [['conectar', 'POST /conectar/'], ['desconectar', 'POST /desconectar/']]) {
  test(`${rota}: admin, franqueado da loja e gerente com Clientes; nada chega ao robô para os outros`, async () => {
    chamadas.length = 0;
    assert.strictEqual((await post('gercli', `/api/zap/${rota}`, { loja: 'l2' })).status, 400, 'gerente na loja dos outros');
    for (const nome of ['gersem', 'vend1']) assert.strictEqual((await post(nome, `/api/zap/${rota}`, { loja: 'l1' })).status, 403, nome);
    assert.strictEqual((await post('dono1', `/api/zap/${rota}`, { loja: 'l2' })).status, 400, 'franqueado na loja dos outros');
    assert.strictEqual((await pedir('dono1', `/api/zap/${rota}`, { method: 'POST', body: JSON.stringify({ loja: 'l1' }), headers: { 'X-Painel': '' } })).status, 403, 'sem X-Painel');
    assert.deepStrictEqual(chamadas, []);
    assert.strictEqual((await post('dono1', `/api/zap/${rota}`, { loja: 'l1' })).status, 200, 'franqueado na loja dele');
    assert.strictEqual((await post('chefe', `/api/zap/${rota}`, { loja: 'l2' })).status, 200, 'admin em qualquer loja');
    assert.strictEqual((await post('gercli', `/api/zap/${rota}`, { loja: 'l1' })).status, 200, 'gerente com Clientes na loja dele');
    assert.deepStrictEqual(chamadas, [noRobo + 'l1', noRobo + 'l2', noRobo + 'l1']);
  });
}
test('conectar com código: valida o número e a auditoria guarda só os 4 últimos dígitos', async () => {
  assert.strictEqual((await post('dono1', '/api/zap/conectar', { loja: 'l1', numero: '123' })).status, 400);
  assert.strictEqual((await post('dono1', '/api/zap/conectar', { loja: 'l1', numero: '(62) 97777-1234' })).status, 200);
  const txt = fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8');
  assert.ok(!txt.includes('62977771234'), 'número completo fora da auditoria');
  assert.ok(auditoria().some((a) => a.acao === 'robô do WhatsApp: pediu para conectar' && a.detalhe.fim === '1234' && a.detalhe.modo === 'código'));
});

test('ligar e pausar: admin, franqueado e gerente com Clientes; ligar só com o WhatsApp conectado', async () => {
  for (const nome of ['gersem', 'vend1']) assert.strictEqual((await post(nome, '/api/zap/ligar', { loja: 'l1' })).status, 403, nome);
  assert.strictEqual((await post('dono1', '/api/zap/ligar', { loja: 'l2' })).status, 400);
  assert.ok(!(estado('l1') || {}).ligado);
  robo.estado = 'caiu';
  assert.strictEqual((await post('dono1', '/api/zap/ligar', { loja: 'l1' })).status, 400, 'desconectado não liga');
  robo.estado = 'conectado';
  const r = await post('dono1', '/api/zap/ligar', { loja: 'l1' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.json()).ligado, true);
  assert.strictEqual(estado('l1').ligado, true);
  // pausar
  for (const nome of ['gersem', 'vend1']) assert.strictEqual((await post(nome, '/api/zap/pausar', { loja: 'l1' })).status, 403, nome);
  assert.strictEqual(estado('l1').pausa, null);
  assert.strictEqual((await post('gercli', '/api/zap/pausar', { loja: 'l2' })).status, 400, 'gerente na loja dos outros');
  assert.strictEqual((await pedir('gercli', '/api/zap/pausar', { method: 'POST', body: JSON.stringify({ loja: 'l1' }), headers: { 'X-Painel': '' } })).status, 403, 'sem X-Painel');
  const p = await post('gercli', '/api/zap/pausar', { loja: 'l1' });
  assert.strictEqual(p.status, 200);
  assert.strictEqual(estado('l1').pausa.por, 'gercli');
  assert.strictEqual((await p.json()).motivo.cod, 'pausado');
  // o gerente com Clientes também liga de novo (só na loja dele)
  assert.strictEqual((await post('gercli', '/api/zap/ligar', { loja: 'l2' })).status, 400);
  assert.ok(estado('l1').pausa);
  assert.strictEqual((await post('gercli', '/api/zap/ligar', { loja: 'l1' })).status, 200);
  assert.strictEqual(estado('l1').pausa, null);
  assert.strictEqual((await post('chefe', '/api/zap/ligar', { loja: 'l1' })).status, 200);
  const acoes = auditoria().map((a) => `${a.por}: ${a.acao}`);
  for (const a of ['dono1: robô do WhatsApp: ligou', 'gercli: robô do WhatsApp: pausou', 'gercli: robô do WhatsApp: ligou', 'chefe: robô do WhatsApp: ligou']) assert.ok(acoes.includes(a), a);
});

test('configuração: admin, franqueado da loja e gerente com Clientes; valores validados no servidor e auditados', async () => {
  assert.strictEqual((await put('gercli', '/api/zap/config', { loja: 'l2', ...CFG })).status, 400, 'gerente na loja dos outros');
  for (const nome of ['gersem', 'vend1']) assert.strictEqual((await put(nome, '/api/zap/config', { loja: 'l1', ...CFG })).status, 403, nome);
  assert.strictEqual((await put('dono1', '/api/zap/config', { loja: 'l2', ...CFG })).status, 400, 'franqueado na loja dos outros');
  for (const ruim of [{ horario: 'sempre' }, { min: 59 }, { min: 1000, max: 900 }, { max: 7201 }, { das: '18:00', as: '09:00' }, { das: '25:00' }, { dias: [] }, { dias: [9] }, { teto: 0 }, { teto: 201 }, { falhas: 0 }, { falhas: 11 }, { esperaConversa: 31 }, { esperaConversa: -1 }, { bloco: 0 }, { bloco: 51 }, { atualizaSeg: 2 }, { atualizaSeg: 61 }])
    assert.strictEqual((await put('dono1', '/api/zap/config', { loja: 'l1', ...CFG, ...ruim })).status, 400, JSON.stringify(ruim));
  assert.strictEqual(JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).lojas[0].zap, undefined, 'nada gravado até aqui');
  const r = await put('dono1', '/api/zap/config', { loja: 'l1', ...CFG });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual((await r.json()).cfg, CFG);
  const lojas = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).lojas;
  assert.deepStrictEqual(lojas[0].zap, CFG);
  assert.strictEqual(lojas[1].zap, undefined, 'a outra loja não muda');
  assert.ok(auditoria().some((a) => a.por === 'dono1' && a.acao === 'robô do WhatsApp: mudou a configuração' && a.detalhe.teto === 12));
  assert.strictEqual((await put('gercli', '/api/zap/config', { loja: 'l1', ...CFG })).status, 200, 'gerente com Clientes configura a loja dele');
  assert.ok(auditoria().some((a) => a.por === 'gercli' && a.acao === 'robô do WhatsApp: mudou a configuração'));
});

test('campanha "Enviar pelo robô": admin, franqueado e gerente com Clientes ligam e alteram; vendedora e gerente sem Clientes não', async () => {
  const lista = [{ cpf: '11111111111', nome: 'Ana' }, { cpf: '22222222222', nome: 'Bia' }];
  const nova = (nome, extra) => post(nome, '/api/campanhas', { loja: 'l1', nome: 'Teste', mensagem: 'Oi, {nome}!', lista, ...extra });
  for (const nome of ['gersem', 'vend1']) assert.notStrictEqual((await nova(nome, { robo: true })).status, 200, nome);
  const c = (await (await nova('gercli')).json()).campanha;
  assert.strictEqual(c.robo, false, 'padrão desligado');
  const r = await put('gercli', `/api/campanhas/${c.id}`, { loja: 'l1', robo: true });
  assert.strictEqual(r.status, 200, 'gerente com Clientes liga o robô na campanha');
  assert.strictEqual((await r.json()).campanha.robo, true);
  // editar sem falar do robô não desliga
  assert.strictEqual((await (await put('dono1', `/api/campanhas/${c.id}`, { loja: 'l1', nome: 'Teste 2' })).json()).campanha.robo, true);
  // gerente com Clientes muda a mensagem de uma campanha do robô
  assert.strictEqual((await put('gercli', `/api/campanhas/${c.id}`, { loja: 'l1', mensagem: 'Outra coisa' })).status, 200);
  // quem não tem a tela Clientes não alcança a campanha
  for (const nome of ['gersem', 'vend1']) assert.notStrictEqual((await put(nome, `/api/campanhas/${c.id}`, { loja: 'l1', robo: false })).status, 200, nome);
  assert.strictEqual((await (await put('gercli', `/api/campanhas/${c.id}`, { loja: 'l1', robo: false })).json()).campanha.robo, false);
  const acoes = auditoria().map((a) => `${a.por}: ${a.acao}`);
  assert.ok(acoes.includes('gercli: campanha: ligou o envio pelo robô'));
  assert.ok(acoes.includes('gercli: campanha: tirou do robô'));
});

test('lista conferida (preparo): quem tem a tela Clientes manda; vendedora não; mudar a mensagem invalida', async () => {
  const c = (await (await post('dono1', '/api/campanhas', { loja: 'l1', nome: 'Prep', mensagem: 'Oi, {nome}!', robo: true, lista: [{ cpf: '33333333333', nome: 'Caio' }] })).json()).campanha;
  const corpo = { loja: 'l1', campanha: c.id, itens: [{ cpf: '33333333333', para: '5562933330000', v: { nome: 'Caio' } }, { cpf: '99999999999', para: '5562999990000', v: { nome: 'Intruso' } }] };
  assert.strictEqual((await put('vend1', '/api/zap/preparo', corpo)).status, 403);
  assert.strictEqual((await put('gersem', '/api/zap/preparo', corpo)).status, 403);
  assert.strictEqual((await put('dono1', '/api/zap/preparo', { ...corpo, loja: 'l2' })).status, 400);
  assert.strictEqual((await put('dono1', '/api/zap/preparo', { ...corpo, campanha: 'nao-existe' })).status, 400);
  const r = await put('gercli', '/api/zap/preparo', corpo);
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.json()).clientes, 1, 'só quem está pendente na campanha');
  const arq = path.join(tmp, 'l1', 'zap', 'preparo.json');
  assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(arq, 'utf8'))[c.id].itens), ['33333333333']);
  await put('dono1', `/api/campanhas/${c.id}`, { loja: 'l1', mensagem: 'Texto novo, {nome}!' });
  assert.strictEqual(JSON.parse(fs.readFileSync(arq, 'utf8'))[c.id], undefined, 'mensagem mudou: precisa conferir de novo');
});

test('"Voltou a aceitar" na ficha desfaz o "parar" que veio pelo WhatsApp', async () => {
  const pasta = path.join(tmp, 'l1');
  fs.mkdirSync(path.join(pasta, 'zap'), { recursive: true });
  fs.writeFileSync(path.join(pasta, 'zap', 'naoquer.json'), JSON.stringify({ 5562944440000: { em: '2026-03-04T12:00:00.000Z', cpfs: ['44444444444'] }, 5562955550000: { em: '2026-03-04T12:00:00.000Z', cpfs: ['55555555555'] } }));
  const contatos = JSON.parse(fs.existsSync(path.join(pasta, 'contatos.json')) ? fs.readFileSync(path.join(pasta, 'contatos.json'), 'utf8') : '{}');
  contatos['44444444444'] = { optout: true, optoutEm: '2026-03-04T12:00:00.000Z', optoutPor: 'robô', optoutOrigem: 'respondeu parar pelo WhatsApp' };
  fs.writeFileSync(path.join(pasta, 'contatos.json'), JSON.stringify(contatos));
  const ct = (await (await pedir('dono1', '/api/contatos?loja=l1')).json()).contatos['44444444444'];
  assert.strictEqual(ct.optoutOrigem, 'respondeu parar pelo WhatsApp', 'a loja vê de onde veio');
  assert.strictEqual((await post('dono1', '/api/contatos', { loja: 'l1', cpf: '44444444444', acao: 'aceita' })).status, 200);
  assert.strictEqual((await (await pedir('dono1', '/api/contatos?loja=l1')).json()).contatos['44444444444'], undefined);
  assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(pasta, 'zap', 'naoquer.json'), 'utf8'))), ['5562955550000'], 'só o número desse cliente saiu');
});

test('RESUMO-05: envio manual (Hoje, ficha, Campanhas): o servidor recusa com 409 e a explicação quem já recebeu no intervalo; sem "envio" só registra', async () => {
  const cpf = '66666666666';
  const ok = await post('dono1', '/api/contatos', { loja: 'l1', cpf, acao: 'contatado', motivo: 'Hoje · Hora de repor', envio: true });
  assert.strictEqual(ok.status, 200, 'primeira mensagem: pode');
  const r = await post('dono1', '/api/contatos', { loja: 'l1', cpf, acao: 'contatado', motivo: 'Campanha: X', envio: true });
  assert.strictEqual(r.status, 409, 'segunda dentro do intervalo: não pode');
  const j = await r.json();
  assert.strictEqual(j.bloqueado, true);
  assert.match(j.erro, /já recebeu mensagem em .* \(Hoje · Hora de repor\)\. Regra da loja: uma mensagem a cada \d+ dias/);
  // "Marcar como contatado" (ligação) não é envio: só registra
  assert.strictEqual((await post('dono1', '/api/contatos', { loja: 'l1', cpf, acao: 'contatado', motivo: 'ligação/outro' })).status, 200);
});

test('RESUMO-07: link que abre a conversa vazia (Clientes, ficha, janelas) passa pela mesma regra forte e não marca contatado; Lista de espera só trava quem não quer', async () => {
  const cpf = '77777777777', livre = '77777777770';
  const lerC = () => JSON.parse(fs.readFileSync(path.join(tmp, 'l1', 'contatos.json'), 'utf8'));
  // livre: pode abrir e nada é gravado
  const a = await post('gercli', '/api/contatos/conferir', { loja: 'l1', cpf: livre });
  assert.strictEqual(a.status, 200);
  assert.strictEqual(lerC()[livre], undefined, 'conferir não marca contatado');
  // recebeu mensagem agora: o link vazio também é recusado, com a explicação
  assert.strictEqual((await post('dono1', '/api/contatos', { loja: 'l1', cpf, acao: 'contatado', motivo: 'Hoje · Aniversário', envio: true })).status, 200);
  const b = await post('gercli', '/api/contatos/conferir', { loja: 'l1', cpf });
  assert.strictEqual(b.status, 409);
  const jb = await b.json();
  assert.strictEqual(jb.bloqueado, true);
  assert.match(jb.erro, /^O WhatsApp não foi aberto: este cliente já recebeu mensagem em .*a partir de/);
  // Lista de espera: avisar que chegou é pedido do cliente — o intervalo não trava, só "não quer"
  assert.strictEqual((await post('vend1', '/api/contatos/conferir', { loja: 'l1', cpf, espera: true })).status, 200, 'espera: intervalo não trava (a vendedora usa a Lista de espera)');
  assert.strictEqual((await post('dono1', '/api/contatos', { loja: 'l1', cpf, acao: 'optout' })).status, 200);
  const c = await post('vend1', '/api/contatos/conferir', { loja: 'l1', cpf, espera: true });
  assert.strictEqual(c.status, 409, 'espera: quem não quer mensagens trava');
  assert.match((await c.json()).erro, /pediu para não receber mensagens/);
  // vendedora fora da Lista de espera, sem X-Painel e loja dos outros: não
  assert.strictEqual((await post('vend1', '/api/contatos/conferir', { loja: 'l1', cpf: livre })).status, 403);
  assert.strictEqual((await pedir('gercli', '/api/contatos/conferir', { method: 'POST', body: JSON.stringify({ loja: 'l1', cpf: livre }), headers: { 'X-Painel': '' } })).status, 403);
  assert.strictEqual((await post('dono1', '/api/contatos/conferir', { loja: 'l2', cpf: livre })).status, 400);
  assert.strictEqual((await (await fetch(BASE + '/api/demo/contatos/conferir', { method: 'POST' })).json()).ok, true, 'apresentação: responde sem gravar');
});

test('RESUMO-08: "Desfazer" depois de abrir o WhatsApp volta a marca de antes — só quem enviou, só o último envio, auditado sem o texto', async () => {
  const cpf = '88888888888', novo = '88888888880';
  const lerC = () => JSON.parse(fs.readFileSync(path.join(tmp, 'l1', 'contatos.json'), 'utf8'));
  // cliente sem marca: envio + desfazer → some a marca (volta a aparecer no Hoje)
  const e1 = await post('gercli', '/api/contatos', { loja: 'l1', cpf: novo, acao: 'contatado', motivo: 'Hoje · Hora de repor', envio: true });
  const j1 = await e1.json();
  assert.ok(j1.desfazerAte, 'o envio avisa até quando dá para desfazer');
  assert.strictEqual(j1.contato.desfazer, undefined, 'a marca de antes fica só no servidor');
  assert.strictEqual((await post('dono1', '/api/contatos/desfazer', { loja: 'l1', cpf: novo })).status, 409, 'outra pessoa não desfaz');
  const d1 = await post('gercli', '/api/contatos/desfazer', { loja: 'l1', cpf: novo });
  assert.strictEqual(d1.status, 200);
  assert.strictEqual((await d1.json()).contato, null);
  assert.strictEqual(lerC()[novo], undefined);
  assert.strictEqual((await post('gercli', '/api/contatos/desfazer', { loja: 'l1', cpf: novo })).status, 409, 'desfazer duas vezes não');
  // cliente com marca antiga (fora do intervalo): desfazer volta a marca antiga, não apaga
  const todos = lerC();
  todos[cpf] = { em: new Date(Date.now() - 60 * 864e5).toISOString(), por: 'chefe', motivo: 'Campanha: antiga' };
  fs.writeFileSync(path.join(tmp, 'l1', 'contatos.json'), JSON.stringify(todos));
  assert.strictEqual((await post('gercli', '/api/contatos', { loja: 'l1', cpf, acao: 'contatado', motivo: 'Hoje · Em risco', envio: true, resumo: 'risco' })).status, 200);
  // RESUMO-MOTIVO-01: o envio pelo Hoje guarda o motivo ("sumiu" junta Em risco/Não pode perder/Precisa de atenção)
  assert.ok(Date.now() - Date.parse(lerC()[cpf].mot.sumiu) < 60e3, 'o motivo do envio fica no contato');
  const d2 = await (await post('gercli', '/api/contatos/desfazer', { loja: 'l1', cpf })).json();
  assert.strictEqual(d2.contato.motivo, 'Campanha: antiga');
  assert.strictEqual(d2.contato.por, 'chefe');
  assert.strictEqual(d2.contato.mot, undefined, 'desfazer também tira o motivo anotado');
  // passou o tempo: não desfaz
  assert.strictEqual((await post('gercli', '/api/contatos', { loja: 'l1', cpf: novo, acao: 'contatado', motivo: 'Hoje', envio: true })).status, 200);
  const t = lerC(); t[novo].em = new Date(Date.now() - 3 * 60e3).toISOString();
  fs.writeFileSync(path.join(tmp, 'l1', 'contatos.json'), JSON.stringify(t));
  assert.strictEqual((await post('gercli', '/api/contatos/desfazer', { loja: 'l1', cpf: novo })).status, 409, 'depois de 2 minutos não');
  // GET não devolve a marca de antes; vendedora não desfaz; auditoria sem texto de mensagem
  const g = await (await pedir('gercli', '/api/contatos?loja=l1')).json();
  assert.ok(!JSON.stringify(g).includes('desfazer'));
  assert.strictEqual((await post('vend1', '/api/contatos/desfazer', { loja: 'l1', cpf: novo })).status, 403);
  const aud = auditoria().filter((x) => /desfez a marca/.test(x.acao || ''));
  assert.strictEqual(aud.length, 2);
  assert.ok(!JSON.stringify(aud).includes(cpf), 'CPF só abreviado');
});

test('CAMP-SEMWPP-MAO-01: "O número não tem WhatsApp" no envio à mão — sai do retorno, desfaz a marca de contatado e o número fica guardado sem WhatsApp', async () => {
  const cpf = '77711122233', outro = '77711122244', para = '5562977771111';
  const c = (await (await post('gercli', '/api/campanhas', { loja: 'l1', nome: 'Mão', mensagem: 'Oi, {nome}!', lista: [{ cpf, nome: 'Bia' }, { cpf: outro, nome: 'Rui' }] })).json()).campanha;
  const rid = c.rodadas[0].id;
  // envio à mão: o servidor aceita, marca contatado e guarda o número; a fila marca enviada
  assert.strictEqual((await post('gercli', '/api/contatos', { loja: 'l1', cpf, acao: 'contatado', motivo: 'Campanha: Mão', envio: true, para, campanha: c.id })).status, 200);
  assert.strictEqual((await post('gercli', `/api/campanhas/${c.id}/marcar`, { loja: 'l1', rodada: rid, cpf, st: 'e' })).status, 200);
  const lerJ = (n) => { try { return JSON.parse(fs.readFileSync(path.join(tmp, 'l1', n), 'utf8')); } catch { return {}; } };
  assert.ok(Object.values(lerJ('zap/enviados.json')).some((x) => x.cpf === cpf), 'o envio guardou o número');
  // pendente não pode; vendedora e sem X-Painel não podem
  assert.strictEqual((await post('gercli', `/api/campanhas/${c.id}/semwpp`, { loja: 'l1', rodada: rid, cpf: outro, para })).status, 400, 'só enviada');
  assert.strictEqual((await post('vend1', `/api/campanhas/${c.id}/semwpp`, { loja: 'l1', rodada: rid, cpf, para })).status, 403);
  assert.strictEqual((await pedir('gercli', `/api/campanhas/${c.id}/semwpp`, { method: 'POST', headers: { 'X-Painel': '' }, body: JSON.stringify({ loja: 'l1', rodada: rid, cpf, para }) })).status, 403);
  const r = await post('gercli', `/api/campanhas/${c.id}/semwpp`, { loja: 'l1', rodada: rid, cpf, para });
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.strictEqual(j.item.st, 'x');
  assert.match(j.item.motivo, /WhatsApp/, 'cai em "Sem WhatsApp" na aba Não enviadas');
  assert.strictEqual(j.contato, null, 'a marca de contatado do envio foi desfeita');
  assert.strictEqual(lerJ('contatos.json')[cpf], undefined);
  assert.ok(!Object.values(lerJ('zap/enviados.json')).some((x) => x.cpf === cpf), 'o número saiu do registro de envios');
  assert.ok(Object.values(lerJ('zap/semwpp.json')).some((x) => x.cpf === cpf), 'o robô não tenta o número');
  assert.strictEqual((await post('gercli', `/api/campanhas/${c.id}/semwpp`, { loja: 'l1', rodada: rid, cpf, para })).status, 400, 'duas vezes não');
  // enviada pelo robô: o WhatsApp aceitou, não pode
  const camps = JSON.parse(fs.readFileSync(path.join(tmp, 'l1', 'campanhas.json'), 'utf8'));
  const it = camps.find((x) => x.id === c.id).rodadas[0].lista.find((x) => x.cpf === outro);
  Object.assign(it, { st: 'e', em: new Date().toISOString(), por: 'robô' });
  fs.writeFileSync(path.join(tmp, 'l1', 'campanhas.json'), JSON.stringify(camps));
  assert.strictEqual((await post('gercli', `/api/campanhas/${c.id}/semwpp`, { loja: 'l1', rodada: rid, cpf: outro, para })).status, 400);
  // voltar para a fila esquece a marca
  assert.strictEqual((await post('gercli', `/api/campanhas/${c.id}/marcar`, { loja: 'l1', rodada: rid, cpf, st: 'p' })).status, 200);
  assert.ok(!Object.values(lerJ('zap/semwpp.json')).some((x) => x.cpf === cpf));
  const aud = auditoria().filter((x) => /não tem WhatsApp/.test(x.acao || ''));
  assert.strictEqual(aud.length, 1);
  assert.ok(!JSON.stringify(aud).includes(cpf) && !JSON.stringify(aud).includes(para), 'sem CPF nem número completos');
});

test('apresentação: tudo simulado, nada chega ao robô nem é gravado', async () => {
  chamadas.length = 0;
  const antes = JSON.stringify(estado('l1'));
  const s = await (await fetch(BASE + '/api/demo/zap/situacao?loja=demo')).json();
  assert.strictEqual(s.demo, true); assert.strictEqual(s.conexao.estado, 'conectado'); assert.strictEqual(s.hoje.teto, 30);
  const sem = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' };
  assert.strictEqual((await (await fetch(BASE + '/api/demo/zap/pausar', sem)).json()).pausa.auto, false);
  assert.strictEqual((await (await fetch(BASE + '/api/demo/zap/ligar', sem)).json()).ligado, true);
  assert.strictEqual((await (await fetch(BASE + '/api/demo/zap/conectar', sem)).json()).conexao.estado, 'qr');
  assert.strictEqual((await (await fetch(BASE + '/api/demo/zap/desconectar', sem)).json()).conexao.estado, 'desligado');
  assert.strictEqual((await fetch(BASE + '/api/demo/zap/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...CFG, min: 10 }) })).status, 400);
  assert.strictEqual((await (await fetch(BASE + '/api/demo/zap/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...CFG, teto: 50 }) })).json()).cfg.teto, 50);
  assert.deepStrictEqual(chamadas, [], 'nada chegou ao robô');
  assert.strictEqual(JSON.stringify(estado('l1')), antes, 'nada gravado');
});

test('ZAP-NUMERO-02: envio à mão com o link que a tela manda trava o número; "Desfazer" libera para o outro cliente; "não tem WhatsApp" guarda o número', async () => {
  const mae = '66611122233', filha = '66611122244', link = 'https://wa.me/5562977773333';
  const env = (cpf, para = link) => post('gercli', '/api/contatos', { loja: 'l1', cpf, acao: 'contatado', motivo: 'Hoje', envio: true, para });
  assert.strictEqual((await env(mae)).status, 200);
  const b = await env(filha);
  assert.strictEqual(b.status, 409, 'o mesmo celular em outro cliente');
  assert.match((await b.json()).erro, /mesmo de outro cliente/);
  assert.strictEqual((await post('gercli', '/api/contatos/conferir', { loja: 'l1', cpf: filha, para: link })).status, 409);
  assert.strictEqual((await post('gercli', '/api/contatos/desfazer', { loja: 'l1', cpf: mae })).status, 200);
  assert.strictEqual((await env(filha)).status, 200, 'a mensagem não saiu: o número fica livre');
  const c = (await (await post('gercli', '/api/campanhas', { loja: 'l1', nome: 'Link', mensagem: 'Oi!', lista: [{ cpf: mae, nome: 'Bia' }] })).json()).campanha, rodada = c.rodadas[0].id;
  await post('gercli', `/api/campanhas/${c.id}/marcar`, { loja: 'l1', rodada, cpf: mae, st: 'e' });
  assert.strictEqual((await post('gercli', `/api/campanhas/${c.id}/semwpp`, { loja: 'l1', rodada, cpf: mae, para: 'https://wa.me/5562977774444' })).status, 200);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'l1', 'zap', 'semwpp.json'), 'utf8'))['5562977774444'].cpf, mae);
});

test('ZAP-NAOQUER-NUM-01: a Lista de espera confere o "não quer" pelo número, também sem CPF; "Voltar para a fila" desfaz o envio incerto', async () => {
  const arq = path.join(tmp, 'l1', 'zap', 'naoquer.json'), conf = (o) => post('vend1', '/api/contatos/conferir', { loja: 'l1', espera: true, ...o });
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, JSON.stringify({ 5562977775555: { em: new Date().toISOString(), cpfs: ['66611122255'] } }));
  try {
    assert.strictEqual((await conf({ cpf: '66611122266', para: 'https://wa.me/5562977775555' })).status, 409);
    assert.strictEqual((await conf({ para: 'https://wa.me/5562977775555' })).status, 409, 'pedido sem CPF');
    assert.strictEqual((await conf({ para: 'https://wa.me/5562977776666' })).status, 200);
    assert.strictEqual((await conf({})).status, 400);
    assert.strictEqual((await post('gercli', '/api/contatos/conferir', { loja: 'l1', para: 'https://wa.me/5562977776666' })).status, 400, 'fora da Lista de espera o CPF é obrigatório');
  } finally { fs.rmSync(arq); }
  // ZAP-INCERTO-01: a marca do envio sem confirmação não vai para a tela e some ao devolver à fila
  const cpf = '66611122277', em = new Date().toISOString(), arqC = path.join(tmp, 'l1', 'contatos.json'), arqK = path.join(tmp, 'l1', 'campanhas.json');
  const c = (await (await post('gercli', '/api/campanhas', { loja: 'l1', nome: 'Inc', mensagem: 'Oi!', lista: [{ cpf, nome: 'Bia' }] })).json()).campanha;
  const camps = JSON.parse(fs.readFileSync(arqK, 'utf8'));
  Object.assign(camps.find((x) => x.id === c.id).rodadas[0].lista[0], { st: 'x', em, por: 'robô', motivo: 'pode ter saído: confira na conversa' });
  fs.writeFileSync(arqK, JSON.stringify(camps));
  const todos = JSON.parse(fs.readFileSync(arqC, 'utf8')); todos[cpf] = { em, por: 'robô', motivo: 'Campanha: Inc', incerto: { em, antes: {} } };
  fs.writeFileSync(arqC, JSON.stringify(todos));
  const vistos = (await (await pedir('gercli', '/api/contatos?loja=l1')).json()).contatos;
  assert.ok(vistos[cpf].em); assert.strictEqual(vistos[cpf].incerto, undefined);
  // devolver o cliente em outra campanha não libera: o envio incerto é desta
  const o = (await (await post('gercli', '/api/campanhas', { loja: 'l1', nome: 'Outra', mensagem: 'Oi!', lista: [{ cpf, nome: 'Bia' }] })).json()).campanha;
  for (const st of ['x', 'p']) await post('gercli', `/api/campanhas/${o.id}/marcar`, { loja: 'l1', rodada: o.rodadas[0].id, cpf, st, motivo: st === 'x' ? 'já recebeu' : 'liberado' });
  assert.strictEqual(JSON.parse(fs.readFileSync(arqC, 'utf8'))[cpf].em, em);
  assert.strictEqual((await post('gercli', `/api/campanhas/${c.id}/marcar`, { loja: 'l1', rodada: c.rodadas[0].id, cpf, st: 'p', motivo: 'liberado' })).status, 200);
  assert.strictEqual((JSON.parse(fs.readFileSync(arqC, 'utf8'))[cpf] || {}).em, undefined);
});

test('ZAP-NAOQUER-FICHA-01: marcar "não quer" na ficha trava o mesmo celular em outro CPF; "Voltou a aceitar" libera', async () => {
  const A1 = '66611122288', B1 = '66611122299', para = 'https://wa.me/5562977778888';
  const conf = () => post('gercli', '/api/contatos/conferir', { loja: 'l1', cpf: B1, para });
  assert.strictEqual((await conf()).status, 200);
  assert.strictEqual((await post('gercli', '/api/contatos', { loja: 'l1', cpf: A1, acao: 'optout', para })).status, 200);
  const r = await conf();
  assert.strictEqual(r.status, 409);
  assert.match((await r.json()).erro, /mesmo de outro cliente/);
  assert.strictEqual((await post('gercli', '/api/contatos', { loja: 'l1', cpf: B1, acao: 'contatado', envio: true, para, motivo: 'x' })).status, 409);
  assert.strictEqual((await (await pedir('gercli', '/api/contatos?loja=l1')).json()).contatos[B1], undefined, 'a ficha do outro não é marcada');
  assert.strictEqual((await post('gercli', '/api/contatos', { loja: 'l1', cpf: A1, acao: 'aceita' })).status, 200);
  assert.strictEqual((await conf()).status, 200);
});
