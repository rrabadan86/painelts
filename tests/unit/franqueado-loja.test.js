// Franqueado = admin da loja dele (decisão do dono): sobe o painel de verdade (dados temporários + coletor de mentira)
// e confere, pelo que o servidor responde, que ele faz tudo na loja dele, nada na loja dos outros,
// e que gerente e vendedora continuam barrados. Também: não recebe destinatários nem segredos de outras lojas.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'frq-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const NOTIF_ARQ = path.join(tmp, 'notificacoes.json');
const PORTA = require('./_porta')(4600, 300);
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-teste-123';
const TOKEN_TG = '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
let srv, col, C;
const chamadas = []; // o que chegou ao coletor de mentira: "POST /rodar/l1"
const cookies = {};
let ipSeq = 10;

const pedir = (nome, url, opt = {}) => fetch(BASE + url, { ...opt, headers: { Cookie: cookies[nome] || '', 'X-Painel': '1', 'Content-Type': 'application/json', ...(opt.headers || {}) } });
const status = async (nome, url, opt) => (await pedir(nome, url, opt)).status;
const post = (nome, url, corpo) => pedir(nome, url, { method: 'POST', body: JSON.stringify(corpo || {}) });
const lerNotif = () => JSON.parse(fs.readFileSync(NOTIF_ARQ, 'utf8'));

before(async () => {
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
  C = require('../../src/config');
  const senha = await C.hashSenhaAsync(SENHA);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um' }, { id: 'l2', nome: 'Loja Dois' }],
    usuarios: {
      chefe: { senha, perfil: 'admin', lojas: ['*'], ativo: true },
      dono1: { senha, perfil: 'franqueado', lojas: ['l1'], ativo: true },
      ger1: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['pedido', 'notas', 'estoque'], telasV: 8 },
      ger2: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['pedido', 'estoque'], telasV: 8 },
      vend1: { senha, perfil: 'vendedor', lojas: ['l1'], ativo: true, vendedor: 'ANA' },
    },
  }));
  // acesso ao AppNext e ao FIXE das duas lojas (valores de mentira)
  fs.mkdirSync(C.COLETOR_DIR, { recursive: true });
  for (const id of ['l1', 'l2']) fs.writeFileSync(path.join(C.COLETOR_DIR, `${id}.env`), 'APPNEXT_REDE=rede\nAPPNEXT_USER=u\nAPPNEXT_PASS=x\nFIXE_URL=https://fixe.exemplo.com.br\nFIXE_USER=u\nFIXE_PASS=x\n');
  fs.writeFileSync(NOTIF_ARQ, JSON.stringify({
    ativo: true, horario: '08:00',
    telegram: { token: TOKEN_TG, destinos: [{ chatId: '111111', nome: 'Rede TG', lojas: ['*'] }, { chatId: '222222', nome: 'TG da loja dois', lojas: ['l2'] }, { chatId: '333333', nome: 'TG da loja um', lojas: ['l1'] }] },
    email: { host: 'smtp.rede.exemplo.com.br', port: 587, user: 'rede@exemplo.com.br', pass: 'segredo-smtp', from: 'Rede <rede@exemplo.com.br>',
      destinos: [{ email: 'todas@exemplo.com.br', nome: 'Franqueador', lojas: ['*'] }, { email: 'dois@exemplo.com.br', nome: 'Da dois', lojas: ['l2'] }, { email: 'ambas@exemplo.com.br', nome: 'Das duas', lojas: ['l1', 'l2'] }, { email: 'um@exemplo.com.br', nome: 'Da um', lojas: ['l1'] }] },
    avisos: { email: 'avisos-rede@exemplo.com.br' },
  }));
  // coletor de mentira: aceita tudo e anota o que foi pedido
  col = http.createServer((req, res) => {
    if (req.method !== 'GET') chamadas.push(`${req.method} ${req.url}`);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.url.startsWith('/status/') ? { configurada: true, horarios: [], estado: 'parado', temPedido: true } : { ok: true }));
  });
  await new Promise((ok) => col.listen(0, '127.0.0.1', ok)); // porta livre escolhida pelo sistema: sorteio fixo já colidiu no GitHub
  const PORTA_COL = col.address().port;
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '../..'), stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-franqueado', NODE_ENV: 'test', IA_FALSO: '1', COLETOR_URL: `http://127.0.0.1:${PORTA_COL}`, COLETOR_TOKEN: 'token-de-teste', GITHUB_TOKEN: '' } });
  await require('./_subir')(srv, BASE); // até 90 s, e mostra o erro do servidor se ele cair
  for (const nome of ['chefe', 'dono1', 'ger1', 'ger2', 'vend1']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `203.0.113.${ipSeq++}` }, body: `usuario=${nome}&senha=${encodeURIComponent(SENHA)}` });
    const c = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(c.startsWith('ts_sess='), `login de ${nome}`);
    cookies[nome] = c;
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  if (col) await new Promise((ok) => col.close(ok));
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

// ---------- coletor por loja (Configurações) ----------
const ROTAS_COLETOR = [
  ['rodar', 'POST /rodar/', {}],
  ['historico', 'POST /historico/', { de: '2025-01', ate: '2025-02' }],
  ['cancelar', 'POST /cancelar/', {}],
  ['fixe/rodar', 'POST /fixe/', {}],
  ['fixe/saldos', 'POST /fixe-saldos/', {}],
];
for (const [rota, noColetor, corpo] of ROTAS_COLETOR) {
  test(`coletor · ${rota}: franqueado só na loja dele; gerente e vendedora barrados`, async () => {
    chamadas.length = 0;
    assert.strictEqual(await status('ger1', `/api/admin/lojas/l1/${rota}`, { method: 'POST', body: JSON.stringify(corpo) }), 403, 'gerente');
    assert.strictEqual(await status('vend1', `/api/admin/lojas/l1/${rota}`, { method: 'POST', body: JSON.stringify(corpo) }), 403, 'vendedora');
    assert.strictEqual((await post('dono1', `/api/admin/lojas/l2/${rota}`, corpo)).status, 404, 'franqueado na loja dos outros');
    assert.deepStrictEqual(chamadas, [], 'nada chegou ao coletor');
    assert.strictEqual((await post('dono1', `/api/admin/lojas/l1/${rota}`, corpo)).status, 200, 'franqueado na loja dele');
    assert.deepStrictEqual(chamadas, [noColetor + 'l1']);
    chamadas.length = 0;
    assert.strictEqual((await post('chefe', `/api/admin/lojas/l2/${rota}`, corpo)).status, 200, 'admin em qualquer loja');
    assert.deepStrictEqual(chamadas, [noColetor + 'l2']);
  });
}
test('coletor: sem o cabeçalho X-Painel o franqueado não dispara nada', async () => {
  chamadas.length = 0;
  assert.strictEqual(await status('dono1', '/api/admin/lojas/l1/rodar', { method: 'POST', headers: { 'X-Painel': '' } }), 403);
  assert.deepStrictEqual(chamadas, []);
});

// ---------- botões fora das Configurações ----------
test('NF-SINC-GER-01: Sincronizar agora (notas de entrada): franqueado só na loja dele; gerente só com a tela Notas fiscais e só na loja dela', async () => {
  chamadas.length = 0;
  const corpo = (loja) => ({ method: 'POST', body: JSON.stringify({ loja }) });
  assert.strictEqual(await status('ger2', '/api/estoque/notas/sincronizar', corpo('l1')), 403, 'gerente sem a tela Notas fiscais');
  assert.strictEqual(await status('vend1', '/api/estoque/notas/sincronizar', corpo('l1')), 403);
  assert.strictEqual(await status('dono1', '/api/estoque/notas/sincronizar', corpo('l2')), 400);
  assert.strictEqual(await status('ger1', '/api/estoque/notas/sincronizar', corpo('l2')), 400, 'gerente: loja de outro');
  assert.strictEqual(await status('ger2', '/api/estoque/notas/sincronizar?loja=l1'), 403);
  assert.strictEqual(await status('dono1', '/api/estoque/notas/sincronizar?loja=l2'), 400);
  assert.deepStrictEqual(chamadas, []);
  assert.strictEqual(await status('dono1', '/api/estoque/notas/sincronizar?loja=l1'), 200);
  assert.strictEqual(await status('dono1', '/api/estoque/notas/sincronizar', corpo('l1')), 200);
  assert.strictEqual(await status('ger1', '/api/estoque/notas/sincronizar?loja=l1'), 200, 'gerente com Notas fiscais acompanha');
  assert.strictEqual(await status('ger1', '/api/estoque/notas/sincronizar', corpo('l1')), 200, 'gerente com Notas fiscais sincroniza');
  assert.deepStrictEqual(chamadas, ['POST /rodar/l1', 'POST /rodar/l1']);
  // só o botão das notas: as outras ações do coletor continuam só do admin e do franqueado
  assert.strictEqual(await status('ger1', '/api/admin/lojas/l1/rodar', { method: 'POST' }), 403);
});
test('Buscar dados (topo) e Atualizar estoque (Pedido): franqueado só na loja dele', async () => {
  chamadas.length = 0;
  const corpo = { method: 'POST', body: JSON.stringify({ itens: ['estoque'] }) };
  assert.strictEqual(await status('ger1', '/api/script?loja=l1', corpo), 403);
  assert.strictEqual(await status('vend1', '/api/script?loja=l1', corpo), 403);
  assert.strictEqual(await status('dono1', '/api/script?loja=l2', corpo), 400);
  assert.deepStrictEqual(chamadas, []);
  assert.strictEqual(await status('dono1', '/api/script?loja=l1', corpo), 200);
  assert.deepStrictEqual(chamadas, ['POST /rodar/l1']);
});
test('robô do Sistema de Pedidos: franqueado só na loja dele', async () => {
  chamadas.length = 0;
  const corpo = { method: 'POST', body: JSON.stringify({ acao: 'catalogo' }) };
  assert.strictEqual(await status('ger1', '/api/pedido/robo?loja=l1', corpo), 403);
  assert.strictEqual(await status('vend1', '/api/pedido/robo?loja=l1', corpo), 403);
  assert.strictEqual(await status('dono1', '/api/pedido/robo?loja=l2', corpo), 400);
  assert.deepStrictEqual(chamadas, []);
  const r = await pedir('dono1', '/api/pedido/robo?loja=l1', corpo);
  assert.notStrictEqual(r.status, 403);
  assert.ok(chamadas.every((c) => c.endsWith('/l1')), 'só a loja dele chega ao coletor: ' + chamadas.join(', '));
  // a tela do Pedido avisa quem pode acionar o robô
  assert.strictEqual((await (await pedir('dono1', '/api/pedido?loja=l1')).json()).podeRobo, true);
  assert.strictEqual((await (await pedir('ger1', '/api/pedido?loja=l1')).json()).podeRobo, false);
});

// ---------- o que continua só do admin (é da rede) ----------
test('da rede continua só do admin: lojas, horários e janela da rede, sistema, backup, SMTP/token/horário do resumo, classificação', async () => {
  const put = (corpo) => ({ method: 'PUT', body: JSON.stringify(corpo) });
  assert.strictEqual(await status('dono1', '/api/admin/lojas', { method: 'POST', body: JSON.stringify({ id: 'nova', nome: 'Nova' }) }), 403);
  assert.strictEqual(await status('dono1', '/api/admin/lojas/l1', { method: 'DELETE' }), 403);
  assert.strictEqual(await status('dono1', '/api/admin/horarios', put({ semana: { 1: ['10:00'] } })), 403);
  assert.strictEqual(await status('dono1', '/api/admin/janela', put({ dias: 3 })), 403);
  assert.strictEqual(await status('dono1', '/api/admin/sistema'), 403);
  assert.strictEqual(await status('dono1', '/api/admin/backup'), 403);
  assert.strictEqual(await status('dono1', '/api/admin/backup', { method: 'POST' }), 403);
  assert.strictEqual(await status('dono1', '/api/admin/notif/telegram/conversas'), 403);
  assert.strictEqual(await status('dono1', '/api/classificacao', put({ produto: 'X', classe: 'fora' })), 403);
  for (const corpo of [{ horario: '05:00' }, { ativo: false }, { telegram: { token: '' } }, { email: { host: 'smtp.outro.exemplo.com.br' } }, { avisos: { email: 'x@exemplo.com.br' } }]) {
    assert.strictEqual(await status('dono1', '/api/admin/notif', put(corpo)), 403, JSON.stringify(corpo));
  }
  const c = lerNotif();
  assert.strictEqual(c.horario, '08:00'); assert.strictEqual(c.ativo, true); assert.strictEqual(c.telegram.token, TOKEN_TG); assert.strictEqual(c.email.host, 'smtp.rede.exemplo.com.br');
});

// ---------- resumo diário ----------
test('resumo diário: o franqueado abre a tela e recebe só os destinatários das lojas dele, sem SMTP, token nem e-mail dos avisos', async () => {
  assert.strictEqual(await status('ger1', '/api/admin/notif'), 403);
  assert.strictEqual(await status('vend1', '/api/admin/notif'), 403);
  const r = await pedir('dono1', '/api/admin/notif');
  assert.strictEqual(r.status, 200);
  const txt = await r.text(), j = JSON.parse(txt);
  assert.strictEqual(j.restrito, true);
  assert.deepStrictEqual(j.email.destinos.map((d) => d.email), ['um@exemplo.com.br']);
  assert.deepStrictEqual(j.telegram.destinos.map((d) => d.chatId), ['333333']);
  assert.deepStrictEqual(Object.keys(j.email).sort(), ['configurado', 'destinos']);
  for (const proibido of ['todas@', 'dois@', 'ambas@', '111111', '222222', 'smtp.rede', 'rede@exemplo', 'segredo-smtp', TOKEN_TG, 'avisos-rede', 'l2', 'Loja Dois']) assert.ok(!txt.includes(proibido), 'vazou: ' + proibido);
  // o admin continua vendo tudo (menos a senha e o token)
  const a = await (await pedir('chefe', '/api/admin/notif')).text();
  assert.ok(a.includes('dois@exemplo.com.br') && a.includes('smtp.rede') && !a.includes('segredo-smtp') && !a.includes(TOKEN_TG));
  // /estado: lojas, usuários e seletor só com as lojas dele
  const e = await (await pedir('dono1', '/api/admin/estado')).json();
  assert.deepStrictEqual(e.lojas.map((l) => l.id), ['l1']);
  assert.deepStrictEqual(e.todasLojas.map((l) => l.id), ['l1']);
  assert.ok(!e.usuarios.some((u) => u.nome === 'chefe'));
});
test('resumo diário · destinatários: o franqueado cria, edita e remove só os das lojas dele', async () => {
  const dest = (nome, corpo) => post(nome, '/api/admin/notif/destinos', corpo);
  assert.strictEqual((await dest('ger1', { canal: 'email', id: 'g@exemplo.com.br', lojas: ['l1'] })).status, 403);
  assert.strictEqual((await dest('vend1', { canal: 'email', id: 'g@exemplo.com.br', lojas: ['l1'] })).status, 403);
  // loja alheia, '*', lista vazia (viraria '*') e mistura: recusados
  for (const lojas of [['l2'], ['*'], [], undefined, ['l1', 'l2'], ['l1', '*']]) assert.strictEqual((await dest('dono1', { canal: 'email', id: 'novo@exemplo.com.br', nome: 'Novo', lojas })).status, 403, JSON.stringify(lojas));
  // não sobrescreve nem remove destinatário da rede ou de outra loja
  for (const id of ['todas@exemplo.com.br', 'dois@exemplo.com.br', 'ambas@exemplo.com.br']) {
    assert.strictEqual((await dest('dono1', { canal: 'email', id, nome: 'Meu', lojas: ['l1'] })).status, 403, 'sobrescrever ' + id);
    assert.strictEqual((await dest('dono1', { canal: 'email', id, remover: true })).status, 403, 'remover ' + id);
  }
  assert.strictEqual((await dest('dono1', { canal: 'telegram', id: '222222', remover: true })).status, 403);
  assert.strictEqual((await dest('dono1', { canal: 'telegram', id: '111111', nome: 'x', lojas: ['l1'] })).status, 403);
  assert.strictEqual((await dest('dono1', { canal: 'telegram', id: '999999', nome: 'conversa nova', lojas: ['l1'] })).status, 403, 'conversa nova do Telegram é do admin');
  assert.strictEqual((await dest('dono1', { canal: 'email', id: 'nao-existe@exemplo.com.br', remover: true })).status, 404);
  let c = lerNotif();
  assert.deepStrictEqual(c.email.destinos.map((d) => d.email), ['todas@exemplo.com.br', 'dois@exemplo.com.br', 'ambas@exemplo.com.br', 'um@exemplo.com.br']);
  assert.strictEqual(c.telegram.destinos.length, 3);
  // os dele: cria, edita, remove
  assert.strictEqual((await dest('dono1', { canal: 'email', id: 'novo@exemplo.com.br', nome: 'Novo', lojas: ['l1'] })).status, 200);
  assert.strictEqual((await dest('dono1', { canal: 'email', id: 'novo@exemplo.com.br', nome: 'Novo nome', lojas: ['l1'] })).status, 200);
  assert.strictEqual((await dest('dono1', { canal: 'email', id: 'novo@exemplo.com.br', nome: 'Fuga', lojas: ['l2'] })).status, 403, 'não leva o dele para a loja dos outros');
  assert.strictEqual((await dest('dono1', { canal: 'telegram', id: '333333', nome: 'TG renomeado', lojas: ['l1'] })).status, 200);
  c = lerNotif();
  assert.deepStrictEqual(c.email.destinos.find((d) => d.email === 'novo@exemplo.com.br'), { email: 'novo@exemplo.com.br', nome: 'Novo nome', lojas: ['l1'] });
  assert.strictEqual(c.telegram.destinos.find((d) => d.chatId === '333333').nome, 'TG renomeado');
  assert.strictEqual((await dest('dono1', { canal: 'email', id: 'novo@exemplo.com.br', remover: true })).status, 200);
  assert.ok(!lerNotif().email.destinos.some((d) => d.email === 'novo@exemplo.com.br'));
});
test('resumo diário · teste, prévia e "enviar fechamento agora": só para as lojas do franqueado', async () => {
  // teste: destinatário de outra loja ou da rede "não existe" para ele (nada é enviado)
  for (const [canal, id] of [['email', 'dois@exemplo.com.br'], ['email', 'todas@exemplo.com.br'], ['email', 'ambas@exemplo.com.br'], ['telegram', '222222'], ['telegram', '111111']]) {
    assert.strictEqual((await post('dono1', '/api/admin/notif/teste', { canal, id })).status, 404, `${canal} ${id}`);
    assert.strictEqual((await post('dono1', '/api/admin/notif/teste', { canal, id, tipo: 'fechamento' })).status, 404, `fechamento ${canal} ${id}`);
  }
  assert.strictEqual((await post('ger1', '/api/admin/notif/teste', { canal: 'email', id: 'um@exemplo.com.br' })).status, 403);
  assert.strictEqual((await post('vend1', '/api/admin/notif/fechamento/enviar')).status, 403);
  assert.strictEqual((await post('ger1', '/api/admin/notif/fechamento/enviar')).status, 403);
  // prévia
  assert.strictEqual(await status('ger1', '/api/admin/notif/previa?loja=l1'), 403);
  assert.strictEqual(await status('dono1', '/api/admin/notif/previa?loja=l2'), 404);
  for (const q of ['*', 'l1', '']) {
    const r = await pedir('dono1', '/api/admin/notif/previa?loja=' + q);
    assert.strictEqual(r.status, 200);
    const t = (await r.json()).texto;
    assert.ok(!/l2|Loja Dois/.test(t), 'prévia com a loja dos outros: ' + t);
  }
  // enviar agora: só o fechamento da loja dele (sem servidor de e-mail nem robô aqui: nada sai de verdade, cada envio volta como falha)
  const c = lerNotif(); c.telegram.token = ''; c.email.host = ''; fs.writeFileSync(NOTIF_ARQ, JSON.stringify(c));
  const r = await post('dono1', '/api/admin/notif/fechamento/enviar');
  assert.strictEqual(r.status, 200);
  const envios = (await r.json()).envios;
  assert.ok(envios.length && envios.every((x) => x.loja === 'Loja Um' && !x.ok), JSON.stringify(envios));
  assert.ok(!envios.some((x) => x.para === 'dois@exemplo.com.br'));
  const todos = (await (await post('chefe', '/api/admin/notif/fechamento/enviar')).json()).envios;
  assert.ok(todos.some((x) => x.loja === 'Loja Dois'), 'o admin continua enviando o de todas');
});
test('NOTIF.enviarFechamento({ lojas }): só monta o fechamento das lojas pedidas', async () => {
  const NOTIF = require('../../src/notificacoes');
  const vistas = [];
  await NOTIF.enviarFechamento(async (id) => { vistas.push(id); return null; }, { lojas: ['l1'] });
  assert.deepStrictEqual(vistas, ['l1']);
  vistas.length = 0;
  await NOTIF.enviarFechamento(async (id) => { vistas.push(id); return null; });
  assert.deepStrictEqual(vistas, ['l1', 'l2']);
});

// ---------- configuração guiada (os 4 acessos da loja no primeiro uso) ----------
test('configuração guiada: abre sozinha uma vez para o franqueado, só na loja dele; gerente e vendedora barrados; nunca devolve usuário nem senha', async () => {
  assert.strictEqual(await status('ger1', '/api/admin/guia'), 403, 'gerente');
  assert.strictEqual(await status('vend1', '/api/admin/guia'), 403, 'vendedora');
  const ler = async (nome) => (await pedir(nome, '/api/admin/guia')).json();
  let g = await ler('dono1');
  assert.deepStrictEqual(g.lojas.map((l) => l.id), ['l1'], 'só a loja dele');
  assert.deepStrictEqual(Object.keys(g.lojas[0].passos), ['appnext', 'pedido', 'fixe', 'email', 'nfe'], 'os 4 acessos + o passo opcional do CFOP');
  assert.ok(Object.values(g.lojas[0].passos).some((v) => v === false), 'tem acesso faltando');
  assert.strictEqual(g.lojas[0].abrir, true, 'primeira vez: abre sozinha');
  assert.deepStrictEqual(Object.keys(g.lojas[0]).sort(), ['abrir', 'id', 'nome', 'passos', 'visto'], 'só sim/não: nenhum usuário nem senha');
  assert.ok(Object.values(g.lojas[0].passos).every((v) => typeof v === 'boolean'));
  // marcar como vista: só na loja dele e só com X-Painel
  assert.strictEqual((await post('dono1', '/api/admin/lojas/l2/guia/visto')).status, 404, 'loja dos outros');
  assert.strictEqual(await status('dono1', '/api/admin/lojas/l1/guia/visto', { method: 'POST', headers: { 'X-Painel': '' } }), 403, 'sem X-Painel');
  assert.strictEqual(await status('ger1', '/api/admin/lojas/l1/guia/visto', { method: 'POST' }), 403, 'gerente');
  assert.strictEqual((await post('dono1', '/api/admin/lojas/l1/guia/visto')).status, 200);
  g = await ler('dono1');
  assert.strictEqual(g.lojas[0].visto, true);
  assert.strictEqual(g.lojas[0].abrir, false, 'não abre de novo sozinha');
  // admin: vê todas as lojas, mas a janela nunca abre sozinha para ele
  g = await ler('chefe');
  assert.ok(g.lojas.length >= 2 && g.lojas.every((l) => l.abrir === false));
});

// ---------- carrinho salvo do Pedido ----------
test('carrinho salvo: quem tem a tela Pedido salva e descarta, só na loja dele; vendedora barrada; X-Painel obrigatório', async () => {
  const corpo = JSON.stringify({ itens: { 100: 2, 200: 0 } });
  assert.strictEqual(await status('vend1', '/api/pedido/rascunho?loja=l1', { method: 'PUT', body: corpo }), 403, 'vendedora');
  assert.strictEqual(await status('dono1', '/api/pedido/rascunho?loja=l2', { method: 'PUT', body: corpo }), 400, 'loja dos outros');
  assert.strictEqual(await status('dono1', '/api/pedido/rascunho?loja=l1', { method: 'PUT', body: corpo, headers: { 'X-Painel': '' } }), 403, 'sem X-Painel');
  assert.strictEqual(await status('dono1', '/api/pedido/rascunho?loja=l1', { method: 'PUT', body: JSON.stringify({ itens: {} }) }), 400, 'vazio');
  const r = await pedir('dono1', '/api/pedido/rascunho?loja=l1', { method: 'PUT', body: corpo });
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.deepStrictEqual(j.rascunho.itens, { 100: 2, 200: 0 }); assert.strictEqual(j.rascunho.por, 'dono1');
  // a tela do Pedido recebe o carrinho salvo; o admin também vê (é da loja, não da pessoa)
  assert.deepStrictEqual((await (await pedir('chefe', '/api/pedido?loja=l1')).json()).rascunho.itens, { 100: 2, 200: 0 });
  assert.strictEqual((await (await pedir('chefe', '/api/pedido?loja=l2')).json()).rascunho, null);
  assert.strictEqual(await status('vend1', '/api/pedido/rascunho?loja=l1', { method: 'DELETE' }), 403);
  assert.strictEqual(await status('dono1', '/api/pedido/rascunho?loja=l1', { method: 'DELETE' }), 200);
  assert.strictEqual((await (await pedir('dono1', '/api/pedido?loja=l1')).json()).rascunho, null);
});

test('carrinho montado: confirmar e excluir só para quem tem a tela Pedido, na loja dele e com X-Painel', async () => {
  for (const rota of ['confirmar', 'excluir']) {
    assert.strictEqual(await status('vend1', `/api/pedido/carrinho/${rota}?loja=l1`, { method: 'POST' }), 403, 'vendedora');
    assert.strictEqual(await status('dono1', `/api/pedido/carrinho/${rota}?loja=l2`, { method: 'POST' }), 400, 'loja dos outros');
    assert.strictEqual(await status('dono1', `/api/pedido/carrinho/${rota}?loja=l1`, { method: 'POST', headers: { 'X-Painel': '' } }), 403, 'sem X-Painel');
    const r = await pedir('dono1', `/api/pedido/carrinho/${rota}?loja=l1`, { method: 'POST' });
    assert.strictEqual(r.status, 400); assert.match((await r.json()).erro, /Não há carrinho montado/);
  }
});


test('CFOP das NF-e (passo 5 da configuração guiada): franqueado e admin gravam na loja deles; gerente, vendedora e outra loja não; valor inválido é recusado', async () => {
  const put = (nome, loja, corpo) => pedir(nome, `/api/admin/lojas/${loja}/nfe-cfop`, { method: 'PUT', body: JSON.stringify(corpo) });
  assert.strictEqual((await put('ger1', 'l1', { venda: '5102' })).status, 403, 'gerente não configura');
  assert.strictEqual((await put('vend1', 'l1', { venda: '5102' })).status, 403, 'vendedora não configura');
  assert.strictEqual((await put('dono1', 'l2', { venda: '5102' })).status, 404, 'franqueado não mexe na loja dos outros (nem a enxerga)');
  assert.strictEqual((await put('dono1', 'l1', { venda: '9999' })).status, 400, 'CFOP de entrada/inválido recusado');
  assert.strictEqual((await put('dono1', 'l1', { devolucao: 'abc' })).status, 400);
  const r = await put('dono1', 'l1', { venda: '5405', devolucao: '' });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual((await r.json()).nfeCfop, { venda: '5405', devolucao: '' });
  const est = await (await pedir('dono1', '/api/admin/estado')).json();
  const l1 = est.lojas.find((l) => l.id === 'l1');
  assert.deepStrictEqual(l1.nfeCfop, { venda: '5405', devolucao: '' });
  assert.ok(Array.isArray(l1.cfopsAppNext.lista));
  // o passo opcional fica "pronto" depois de salvo, sem virar pendência antes
  const g = await (await pedir('dono1', '/api/admin/guia')).json();
  assert.strictEqual(g.lojas.find((l) => l.id === 'l1').passos.nfe, true);
  assert.strictEqual((await put('chefe', 'l2', { venda: '', devolucao: '6202' })).status, 200, 'admin grava em qualquer loja');
  // leitura depois do "Buscar no AppNext": a mesma permissão da gravação
  const ler = (nome, loja) => pedir(nome, `/api/admin/lojas/${loja}/nfe-cfop`);
  const lido = await ler('dono1', 'l1');
  assert.strictEqual(lido.status, 200);
  const lj = await lido.json();
  assert.deepStrictEqual(lj.nfeCfop, { venda: '5405', devolucao: '' });
  assert.ok(Array.isArray(lj.cfopsAppNext.lista));
  assert.strictEqual((await ler('ger1', 'l1')).status, 403, 'gerente não lê');
  assert.strictEqual((await ler('vend1', 'l1')).status, 403, 'vendedora não lê');
  assert.strictEqual((await ler('dono1', 'l2')).status, 404, 'franqueado não lê a loja dos outros');
});

test('CONV-07: Conversas do WhatsApp — admin e franqueado da loja (gerente e vendedora só com a liberação do admin, CONV-PERF-01); marcar lida exige X-Painel', async () => {
  for (const u of ['ger1', 'vend1']) {
    assert.strictEqual((await pedir(u, '/api/conversas?loja=l1')).status, 403, u + ': lista');
    assert.strictEqual((await pedir(u, '/api/conversas/mensagens?loja=l1&chave=5562999990001')).status, 403, u + ': mensagens');
    assert.strictEqual((await pedir(u, '/api/conversas/lida', { method: 'POST', body: JSON.stringify({ loja: 'l1', chave: '5562999990001' }) })).status, 403, u + ': lida');
  }
  assert.strictEqual((await pedir('dono1', '/api/conversas?loja=l2')).status, 400, 'franqueado não vê a loja dos outros');
  const r = await pedir('dono1', '/api/conversas?loja=l1');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual((await r.json()).conversas, []);
  assert.strictEqual((await pedir('chefe', '/api/conversas/mensagens?loja=l2&chave=..%2F..%2Fx')).status, 400, 'chave inválida');
  assert.strictEqual((await pedir('dono1', '/api/conversas/lida', { method: 'POST', headers: { 'X-Painel': '' }, body: JSON.stringify({ loja: 'l1', chave: '5562999990001' }) })).status, 403, 'sem X-Painel');
});

test('CONV-PERF-01: Conversas para gerente e vendedora — só o admin libera; leem, respondem e veem a ficha; importar, religar e vincular continuam de fora', async () => {
  const lib = (quem, u, v) => pedir(quem, '/api/admin/usuarios/' + u, { method: 'PUT', body: JSON.stringify({ conversas: v }) });
  // o franqueado não libera (a gerente e a vendedora são dele, mas quem decide é o admin)
  assert.strictEqual((await lib('dono1', 'ger1', true)).status, 200);
  assert.strictEqual((await pedir('ger1', '/api/conversas?loja=l1')).status, 403, 'franqueado não libera');
  for (const u of ['ger1', 'vend1']) {
    assert.strictEqual((await lib('chefe', u, true)).status, 200);
    assert.strictEqual(JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).usuarios[u].conversas, true);
    assert.strictEqual((await pedir(u, '/api/conversas?loja=l1')).status, 200, u + ': lista');
    assert.strictEqual((await pedir(u, '/api/conversas?loja=l2')).status, 400, u + ': outra loja');
    const f = await pedir(u, '/api/conversas/fichas?loja=l1');
    assert.strictEqual(f.status, 200, u + ': fichas');
    assert.deepStrictEqual((await f.json()).fichas, {});
    assert.strictEqual((await pedir(u, '/api/conversas/historico', { method: 'POST', body: JSON.stringify({ loja: 'l1', dias: 30 }) })).status, 403, u + ': histórico');
    assert.strictEqual((await pedir(u, '/api/conversas/religar', { method: 'POST', body: JSON.stringify({ loja: 'l1' }) })).status, 403, u + ': religar');
    assert.strictEqual((await pedir(u, '/api/clientes/celular', { method: 'POST', body: JSON.stringify({ loja: 'l1', cpf: '11111111111', cel: '5562999990001' }) })).status, 403, u + ': vínculo');
    const eu = await (await pedir(u, '/api/eu')).json();
    assert.strictEqual(eu.pode.conversas, true);
  }
  // editar outra coisa não tira; o franqueado editando a gerente também não muda a marca
  assert.strictEqual((await pedir('dono1', '/api/admin/usuarios/ger1', { method: 'PUT', body: JSON.stringify({ conversas: false }) })).status, 200);
  assert.strictEqual((await pedir('ger1', '/api/conversas?loja=l1')).status, 200, 'franqueado não tira');
  for (const u of ['ger1', 'vend1']) {
    assert.strictEqual((await lib('chefe', u, false)).status, 200);
    assert.strictEqual((await pedir(u, '/api/conversas?loja=l1')).status, 403, u + ': tirada');
    assert.strictEqual((await pedir(u, '/api/conversas/fichas?loja=l1')).status, 403, u + ': fichas tiradas');
  }
  const aud = fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8');
  assert.match(aud, /"conversas":"liberadas"/);
  assert.match(aud, /"conversas":"tiradas"/);
});

test('ACESSO-ADMIN-01: só o admin define o prazo de acesso (dias); franqueado recebe 403 e o prazo não muda', async () => {
  let r = await pedir('dono1', '/api/admin/usuarios', { method: 'POST', body: JSON.stringify({ nome: 'teste_prazo', senha: 'Senha-Forte-123', perfil: 'vendedor', lojas: ['l1'], vendedor: 'BIA', acessoDias: 14 }) });
  assert.equal(r.status, 403);
  r = await pedir('chefe', '/api/admin/usuarios', { method: 'POST', body: JSON.stringify({ nome: 'teste_prazo', senha: 'Senha-Forte-123', perfil: 'vendedor', lojas: ['l1'], vendedor: 'BIA', acessoDias: 14 }) });
  assert.ok(r.ok, await r.text());
  r = await pedir('dono1', '/api/admin/usuarios/teste_prazo', { method: 'PUT', body: JSON.stringify({ acessoDias: 90 }) });
  assert.equal(r.status, 403);
  r = await pedir('dono1', '/api/admin/usuarios/teste_prazo', { method: 'PUT', body: JSON.stringify({ acessoAte: null }) });
  assert.equal(r.status, 403);
  const u = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).usuarios.teste_prazo;
  assert.ok(u && u.acessoAte, 'o prazo dado pelo admin continua');
  r = await pedir('dono1', '/api/admin/usuarios/teste_prazo', { method: 'PUT', body: JSON.stringify({ acessoAte: u.acessoAte, vendedor: 'BIA' }) });
  assert.ok(r.ok, 'franqueado edita o resto sem mexer no prazo');
  await pedir('chefe', '/api/admin/usuarios/teste_prazo', { method: 'DELETE' });
});

// ---------- Prêmios da fidelidade (PREMIO-01): lista da rede; só o admin muda, todos consultam a loja deles ----------
test('PREMIO-01: prêmios — só o admin grava/importa/lista produtos; todos os perfis consultam a própria loja; X-Painel obrigatório', async () => {
  const lista = { itens: [{ cod: '200011', desc: 'African Sunset 50G - Fidelidade', pontos: 8 }, { cod: '86002', desc: 'Medida Bambu - Fidelidade', pontos: 6, ativo: false }] };
  for (const nome of ['dono1', 'ger1', 'vend1']) {
    assert.strictEqual(await status(nome, '/api/premios', { method: 'PUT', body: JSON.stringify(lista) }), 403, `${nome} não grava`);
    assert.strictEqual(await status(nome, '/api/premios/planilha', { method: 'POST', body: 'x', headers: { 'Content-Type': 'application/octet-stream' } }), 403, `${nome} não importa`);
    assert.strictEqual(await status(nome, '/api/premios/produtos?loja=l1'), 403, `${nome} não lista produtos`);
  }
  // sem o X-Painel, nem o admin grava
  const semX = await fetch(BASE + '/api/premios', { method: 'PUT', headers: { Cookie: cookies.chefe, 'Content-Type': 'application/json' }, body: JSON.stringify(lista) });
  assert.strictEqual(semX.status, 403);
  assert.strictEqual((await pedir('chefe', '/api/premios', { method: 'PUT', body: JSON.stringify(lista) })).status, 200);
  // pontos inválidos: recusa
  assert.strictEqual(await status('chefe', '/api/premios', { method: 'PUT', body: JSON.stringify({ itens: [{ cod: '1', desc: 'X', pontos: 0 }] }) }), 400);
  // todos consultam a própria loja; o desligado só o admin vê; ninguém consulta loja de fora
  for (const nome of ['dono1', 'ger1', 'vend1']) {
    const r = await pedir(nome, '/api/premios?loja=l1');
    assert.strictEqual(r.status, 200, nome);
    const j = await r.json();
    assert.deepStrictEqual(j.itens.map((x) => x.cod), ['200011'], `${nome}: só os ligados`);
    assert.strictEqual(j.pode.editar, false);
    assert.ok(!JSON.stringify(j).match(/"(custo|preco|margem)"/), 'sem custo nem preço');
    if (nome === 'vend1') assert.ok(!('qtd' in j.itens[0]), 'a vendedora não recebe a quantidade');
    assert.strictEqual(await status(nome, '/api/premios?loja=l2'), 400, `${nome} não consulta a outra loja`);
  }
  const adm = await (await pedir('chefe', '/api/premios?loja=l2')).json();
  assert.strictEqual(adm.itens.length, 2);
  assert.strictEqual(adm.pode.editar, true);
});
