// GOOGLE-01…06 (decisão do dono, 04/12/2026): "Entrar com o Google" com a senha de reserva. Sobe o painel de verdade com um
// "Google" de mentira (só a troca do código, NODE_ENV=test) e confere quem entra, quem não entra e o e-mail no cadastro.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const GL = require('../../src/googlelogin');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'glogin-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const PORTA = require('./_porta')(8200, 50); // faixa só deste arquivo
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-teste-123';
const CLIENT_ID = 'cliente-teste.apps.googleusercontent.com';
let srv, google, C;
let ipSeq = 10;
const proximoIp = () => `198.51.100.${ipSeq++ % 250}`;
/** o que o Google de mentira responde na próxima troca de código */
let resposta = { email: 'ana@exemplo.com' };
let ultimoCorpo = null;

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const idToken = (claims) => `${b64({ alg: 'RS256' })}.${b64(claims)}.assinatura`;
const lerCfg = () => JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function mudarCfg(fn) { const c = lerCfg(); fn(c); fs.writeFileSync(CONFIG_FILE, JSON.stringify(c)); await espera(700); }

/** faz o caminho inteiro: /login/google → (Google) → /login/google/volta; `mexer` muda a volta para os casos de ataque */
async function entrarGoogle(claims = {}, mexer = {}) {
  const ip = proximoIp();
  const r1 = await fetch(BASE + '/login/google', { redirect: 'manual', headers: { 'X-Forwarded-For': ip } });
  const ir = new URL(r1.headers.get('location'));
  const cookieG = (r1.headers.get('set-cookie') || '').split(';')[0];
  const nonce = ir.searchParams.get('nonce'), state = ir.searchParams.get('state');
  resposta = { iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 600, nonce, email_verified: true, email: 'ana@exemplo.com', ...claims };
  const q = new URLSearchParams({ code: 'codigo-do-google', state: mexer.state ?? state });
  const r2 = await fetch(BASE + '/login/google/volta?' + q, { redirect: 'manual', headers: { Cookie: mexer.semCookie ? '' : cookieG, 'X-Forwarded-For': ip } });
  const sc = r2.headers.get('set-cookie') || '';
  const m = sc.match(/ts_sess=[^;]+/);
  return { ir, para: r2.headers.get('location') || '', cookie: m ? m[0] : null };
}
async function entrarSenha(nome) {
  const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': proximoIp() }, body: new URLSearchParams({ usuario: nome, senha: SENHA }).toString() });
  const m = (r.headers.get('set-cookie') || '').match(/ts_sess=[^;]+/);
  return m ? m[0] : null;
}
const api = async (cookie, metodo, url, corpo) => {
  const r = await fetch(BASE + '/api/admin' + url, { method: metodo, headers: { Cookie: cookie, 'X-Painel': '1', 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined });
  return { st: r.status, j: await r.json().catch(() => ({})) };
};

before(async () => {
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
  C = require('../../src/config');
  const senha = await C.hashSenhaAsync(SENHA);
  const ontem = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um' }, { id: 'l2', nome: 'Loja Dois' }],
    usuarios: {
      chefe: { senha, perfil: 'admin', lojas: ['*'], ativo: true },
      dono1: { senha, perfil: 'franqueado', lojas: ['l1'], ativo: true },
      ana: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, email: 'ana@exemplo.com' },
      bia: { senha, perfil: 'gerente', lojas: ['l1'], ativo: false, email: 'bia@exemplo.com' },
      dono_venc: { senha, perfil: 'franqueado', lojas: ['l1'], ativo: true, email: 'venc@exemplo.com', acessoAte: ontem },
      ger2: { senha, perfil: 'gerente', lojas: ['l2'], ativo: true },
      nova: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, email: 'nova@exemplo.com', trocarSenha: true },
    },
  }));
  google = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', (d) => { corpo += d; });
    req.on('end', () => {
      ultimoCorpo = new URLSearchParams(corpo);
      if (resposta.recusa) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end('{"error":"invalid_grant"}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'x', id_token: idToken(resposta) }));
    });
  });
  await new Promise((ok) => google.listen(0, '127.0.0.1', ok));
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '../..'), stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-google', NODE_ENV: 'test',
      GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: 'segredo-teste', GOOGLE_REDIRECT_URI: `${BASE}/login/google/volta`,
      GOOGLE_TOKEN_URL_TESTE: `http://127.0.0.1:${google.address().port}/token` } });
  await require('./_subir')(srv, BASE);
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  if (google) google.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

test('GOOGLE-01: o botão vai ao Google com o endereço de volta, só o e-mail pedido, state e nonce de cada tentativa', async () => {
  const c = await (await fetch(BASE + '/login/contato.json')).json();
  assert.strictEqual(c.google, true, 'configurado: a tela de entrar mostra o botão');
  const { ir } = await entrarGoogle();
  assert.strictEqual(ir.origin + ir.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.strictEqual(ir.searchParams.get('client_id'), CLIENT_ID);
  assert.strictEqual(ir.searchParams.get('redirect_uri'), `${BASE}/login/google/volta`);
  assert.strictEqual(ir.searchParams.get('scope'), 'openid email');
  assert.ok(ir.searchParams.get('state').length >= 30 && ir.searchParams.get('nonce').length >= 30);
  const outro = await entrarGoogle();
  assert.notStrictEqual(outro.ir.searchParams.get('state'), ir.searchParams.get('state'), 'cada tentativa com o próprio state');
  assert.strictEqual(ultimoCorpo.get('client_secret'), 'segredo-teste', 'a chave secreta só vai na troca do código, servidor com servidor');
});

test('GOOGLE-04: e-mail do cadastro entra (sessão normal, registro do acesso e auditoria "entrou pelo Google")', async () => {
  const r = await entrarGoogle({ email: 'ANA@Exemplo.com' });
  assert.strictEqual(r.para, '/');
  assert.ok(r.cookie, 'ganhou a sessão');
  const eu = await fetch(BASE + '/api/eu', { headers: { Cookie: r.cookie } });
  assert.strictEqual(eu.status, 200);
  assert.strictEqual((await eu.json()).usuario, 'ana');
  C.flushAcessos && C.flushAcessos();
  const aud = fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8');
  assert.match(aud, /"por":"ana","acao":"entrou pelo Google"/);
});

test('GOOGLE-05: não entra — e-mail sem cadastro, usuário desativado, e-mail não verificado, outro aplicativo, nonce ou state trocado, sem o cookie', async () => {
  const casos = [
    [{ email: 'estranho@exemplo.com' }, {}, /e=google-sem/],
    [{ email: 'bia@exemplo.com' }, {}, /e=google-sem/],
    [{ email_verified: false }, {}, /e=google-erro/],
    [{ aud: 'outro.apps.googleusercontent.com' }, {}, /e=google-erro/],
    [{ iss: 'https://falso.example.com' }, {}, /e=google-erro/],
    [{ nonce: 'outro-nonce' }, {}, /e=google-erro/],
    [{ exp: Math.floor(Date.now() / 1000) - 3600 }, {}, /e=google-erro/],
    [{}, { state: 'state-de-outro' }, /e=google-erro/],
    [{}, { semCookie: true }, /e=google-erro/],
    [{ recusa: true }, {}, /e=google-erro/],
  ];
  for (const [claims, mexer, esperado] of casos) {
    const r = await entrarGoogle(claims, mexer);
    assert.match(r.para, esperado, JSON.stringify({ claims, mexer }));
    assert.strictEqual(r.cookie, null, 'sem sessão: ' + JSON.stringify({ claims, mexer }));
  }
  const aud = fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8');
  assert.match(aud, /e-mail sem cadastro.*"email":"e\*\*\*@exemplo\.com"/, 'auditoria com o e-mail mascarado');
  assert.doesNotMatch(aud, /estranho@exemplo/, 'nunca o e-mail inteiro de quem não tem cadastro');
});

test('GOOGLE-05: as mesmas travas da senha — franqueado vencido vê o plano encerrado; senha provisória ainda pede a troca', async () => {
  const v = await entrarGoogle({ email: 'venc@exemplo.com' });
  assert.match(v.para, /e=plano&ate=\d{4}-\d{2}-\d{2}/);
  assert.strictEqual(v.cookie, null);
  const n = await entrarGoogle({ email: 'nova@exemplo.com' });
  assert.strictEqual(n.para, '/trocar-senha?primeiro=1');
});

test('GOOGLE-02: e-mail no cadastro — válido, único, só em quem a pessoa pode editar; a senha continua de reserva', async () => {
  const chefe = await entrarSenha('chefe');
  const dono = await entrarSenha('dono1');
  assert.ok(chefe && dono);
  let r = await api(chefe, 'PUT', '/usuarios/ger2', { perfil: 'gerente', lojas: ['l2'], email: 'nao-e-email' });
  assert.strictEqual(r.st, 400); assert.match(r.j.erro, /E-mail inválido/);
  r = await api(chefe, 'PUT', '/usuarios/ger2', { perfil: 'gerente', lojas: ['l2'], email: 'ana@exemplo.com' });
  assert.strictEqual(r.st, 400); assert.match(r.j.erro, /já está em outro usuário/);
  r = await api(chefe, 'PUT', '/usuarios/ger2', { perfil: 'gerente', lojas: ['l2'], email: ' Ger2@Exemplo.COM ' });
  assert.strictEqual(r.st, 200);
  assert.strictEqual(lerCfg().usuarios.ger2.email, 'ger2@exemplo.com', 'guardado em minúsculas');
  // salvar de novo com o próprio e-mail não conta como repetido
  r = await api(chefe, 'PUT', '/usuarios/ger2', { perfil: 'gerente', lojas: ['l2'], email: 'ger2@exemplo.com' });
  assert.strictEqual(r.st, 200);
  // o franqueado põe o e-mail da gerente dele, nunca de quem é de outra loja
  r = await api(dono, 'PUT', '/usuarios/ana', { perfil: 'gerente', lojas: ['l1'], email: 'ana.nova@exemplo.com' });
  assert.strictEqual(r.st, 200);
  r = await api(dono, 'PUT', '/usuarios/ger2', { perfil: 'gerente', lojas: ['l2'], email: 'x@exemplo.com' });
  assert.strictEqual(r.st, 403);
  // usuário novo com e-mail
  r = await api(chefe, 'POST', '/usuarios', { nome: 'caio', senha: SENHA, perfil: 'gerente', lojas: ['l1'], email: 'caio@exemplo.com', trocarSenha: false });
  assert.strictEqual(r.st, 200);
  // a lista entrega o e-mail para quem edita
  const lista = (await api(dono, 'GET', '/estado')).j.usuarios;
  assert.strictEqual(lista.find((u) => u.nome === 'ana').email, 'ana.nova@exemplo.com');
  // em branco tira o e-mail (só entra com a senha)
  r = await api(chefe, 'PUT', '/usuarios/caio', { perfil: 'gerente', lojas: ['l1'], email: '' });
  assert.strictEqual(r.st, 200);
  assert.strictEqual(lerCfg().usuarios.caio.email, undefined);
  await espera(700);
  assert.match((await entrarGoogle({ email: 'caio@exemplo.com' })).para, /e=google-sem/);
  // a senha continua valendo para quem tem e-mail
  assert.ok(await entrarSenha('ana'), 'senha de reserva');
  const g = await entrarGoogle({ email: 'ana.nova@exemplo.com' });
  assert.strictEqual(g.para, '/');
});

test('GOOGLE-06: sem as três chaves no .env (ou com endereço de volta errado), nada de Google', () => {
  const salvo = { ...process.env };
  try {
    process.env.GOOGLE_CLIENT_ID = 'a'; process.env.GOOGLE_CLIENT_SECRET = 'b';
    delete process.env.GOOGLE_REDIRECT_URI;
    assert.strictEqual(GL.configurado(), false);
    for (const [uri, ok] of [['https://painel.exemplo.com/login/google/volta', true], ['http://painel.exemplo.com/login/google/volta', false],
      ['https://painel.exemplo.com/outro', false], ['https://painel.exemplo.com/login/google/volta?x=1', false], ['http://127.0.0.1:3000/login/google/volta', true]]) {
      process.env.GOOGLE_REDIRECT_URI = uri;
      assert.strictEqual(GL.configurado(), ok, uri);
    }
    // fora do teste automático, o endereço da troca do código é sempre o do Google
    process.env.NODE_ENV = 'production'; process.env.GOOGLE_TOKEN_URL_TESTE = 'http://127.0.0.1:1/token';
    assert.strictEqual(GL.urlInicio('s', 'n').startsWith('https://accounts.google.com/'), true);
  } finally { for (const k of Object.keys(process.env)) if (!(k in salvo)) delete process.env[k]; Object.assign(process.env, salvo); }
});

test('GOOGLE-02: e-mail — normaliza, recusa o inválido e acha o dono (nunca o "*")', () => {
  assert.strictEqual(GL.normalizarEmail(' Ana@Exemplo.COM '), 'ana@exemplo.com');
  assert.strictEqual(GL.normalizarEmail(''), '');
  assert.strictEqual(GL.normalizarEmail('sem-arroba'), null);
  assert.strictEqual(GL.normalizarEmail('a@b'), null);
  assert.strictEqual(GL.usuarioDoEmail({ '*': { email: 'x@y.com' }, ana: { email: 'ana@exemplo.com' } }, 'ANA@exemplo.com'), 'ana');
  assert.strictEqual(GL.usuarioDoEmail({ '*': { email: 'x@y.com' } }, 'x@y.com'), null);
});
