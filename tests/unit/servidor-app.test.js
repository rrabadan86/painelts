'use strict';
// APP-02 (304 quando nada mudou), APP-03 (compressão brotli/gzip) e APP-07 (atualizações só com versões que passaram
// nos testes do GitHub). Sobe o painel de verdade numa pasta temporária (com uma loja de mentira) e roda o atualizador
// da VPS (scripts/atualizador.sh) em repositórios git de mentira, com um "docker" de mentira — nada é instalado de
// verdade, o git do projeto não é tocado e nada sai para a internet. Tudo é apagado no fim.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { spawn, execFileSync } = require('child_process');

const RAIZ = path.join(__dirname, '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'servidor-app-'));
const DADOS = path.join(tmp, 'dados');
const CONFIG_FILE = path.join(DADOS, 'lojas.json');
const PORTA = require('./_porta')(7100, 100); // faixa só deste arquivo (7100–7199)
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-teste-123';
let srv;
const cookies = {};
const saida = []; // o que o servidor escreveu no console (CARGA-01 conta as montagens do pacote)

/** pedido HTTP cru (o fetch do Node descomprime sozinho; aqui o teste vê os bytes e os cabeçalhos como chegaram) */
function cru(url, headers = {}, method = 'GET') {
  return new Promise((ok, erro) => {
    const req = http.request(BASE + url, { method, headers }, (res) => {
      const partes = [];
      res.on('data', (x) => partes.push(x));
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, corpo: Buffer.concat(partes) }));
    });
    req.on('error', erro);
    req.end();
  });
}
const descomprimir = (r) => (r.headers['content-encoding'] === 'br' ? zlib.brotliDecompressSync(r.corpo) : r.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(r.corpo) : r.corpo);

async function planilhaClientes(n) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Planilha1');
  ws.addRow(['CPF', 'NOME', 'CELULAR', 'DATA NASC.', 'EMAIL', 'CIDADE']);
  for (let i = 0; i < n; i++) ws.addRow([String(10000000000 + i), `CLIENTE DE TESTE ${i}`, `62 99999-${String(1000 + i)}`, '', '', 'GOIANIA']);
  fs.mkdirSync(path.join(DADOS, 'l1'), { recursive: true });
  await wb.xlsx.writeFile(path.join(DADOS, 'l1', 'Dados_Clientes.xlsx'));
}

before(async () => {
  fs.mkdirSync(DADOS, { recursive: true });
  process.env.DATA_DIR = DADOS; process.env.CONFIG_FILE = CONFIG_FILE;
  const C = require('../../src/config');
  const senha = await C.hashSenhaAsync(SENHA);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um', drive: {} }],
    usuarios: { chefe: { senha, perfil: 'admin', lojas: ['*'], ativo: true }, dono: { senha, perfil: 'franqueado', lojas: ['l1'], ativo: true } },
  }));
  await planilhaClientes(40); // pacote com mais de 1 KB: sai comprimido
  srv = spawn(process.execPath, ['server.js'], { cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: DADOS, CONFIG_FILE, SESSION_SECRET: 'teste-servidor-app', NODE_ENV: 'test', IA_FALSO: '1', PAINEL_AMBIENTE: '',
      ZAP_URL: '', ZAP_TOKEN: '', COLETOR_URL: '', COLETOR_TOKEN: '', GITHUB_TOKEN: '', UPLOAD_TOKEN: '', COOKIE_SECURE: '' } });
  srv.stdout.on('data', (x) => saida.push(...String(x).split('\n').filter(Boolean)));
  await require('./_subir')(srv, BASE);
  let ip = 30;
  for (const nome of ['chefe', 'dono']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `203.0.113.${ip++}` }, body: `usuario=${nome}&senha=${encodeURIComponent(SENHA)}` });
    cookies[nome] = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookies[nome].startsWith('ts_sess='), `login de ${nome}`);
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

// ============================================ CARGA-01 ============================================
test('CARGA-01: 30 pessoas abrindo ao mesmo tempo esperam a mesma montagem do pacote (não montam 30)', async () => {
  // pacote ainda não montado: um "desde" que nenhum outro teste pede
  const url = '/api/dados?loja=l1&desde=2020-02-03';
  const antes = saida.length;
  const rs = await Promise.all(Array.from({ length: 30 }, () => cru(url, { Cookie: cookies.dono, 'Accept-Encoding': 'br' })));
  assert.ok(rs.every((r) => r.status === 200), 'todas recebem os dados');
  assert.strictEqual(new Set(rs.map((r) => r.headers.etag)).size, 1, 'o mesmo pacote para todas');
  assert.ok(rs.every((r) => r.corpo.equals(rs[0].corpo)));
  await new Promise((ok) => setTimeout(ok, 200)); // o console chega ao teste um pouco depois
  const montagens = saida.slice(antes).filter((l) => l.includes('pacote montado') && l.includes('desde 2020-02-03'));
  assert.strictEqual(montagens.length, 1, montagens.join('\n'));
  assert.doesNotMatch(montagens[0], /dono/, 'o registro não leva o nome da pessoa');
  // depois de pronto, quem chega usa o guardado (nenhuma montagem nova)
  const r = await cru(url, { Cookie: cookies.dono, 'Accept-Encoding': 'br' });
  assert.strictEqual(r.status, 200);
  await new Promise((ok) => setTimeout(ok, 200));
  assert.strictEqual(saida.slice(antes).filter((l) => l.includes('desde 2020-02-03')).length, 1);
});

// ============================================ APP-02 ============================================
test('APP-02: /api/dados responde 304 (sem corpo) quando nada mudou e 200 com outro ETag quando os dados mudam', async () => {
  const ck = { Cookie: cookies.chefe, 'Accept-Encoding': 'identity' };
  const r1 = await cru('/api/dados?loja=l1', ck);
  assert.strictEqual(r1.status, 200);
  const etag = r1.headers.etag;
  assert.ok(etag, 'manda o ETag');
  assert.strictEqual(r1.headers['cache-control'], 'no-store');
  assert.ok(JSON.parse(r1.corpo).clientes.length >= 40);
  const r2 = await cru('/api/dados?loja=l1', { ...ck, 'If-None-Match': etag });
  assert.strictEqual(r2.status, 304);
  assert.strictEqual(r2.corpo.length, 0, 'não baixa tudo de novo');
  assert.ok(r2.headers['x-dados-em'], 'diz de quando são os dados');
  // ETag velho: manda tudo
  const r3 = await cru('/api/dados?loja=l1', { ...ck, 'If-None-Match': '"outro"' });
  assert.strictEqual(r3.status, 200);
  assert.strictEqual(r3.headers.etag, etag);
  // os dados mudaram (cliente novo na planilha): o mesmo ETag não vale mais
  await new Promise((ok) => setTimeout(ok, 20));
  await planilhaClientes(41);
  const r4 = await cru('/api/dados?loja=l1', { ...ck, 'If-None-Match': etag });
  assert.strictEqual(r4.status, 200);
  assert.notStrictEqual(r4.headers.etag, etag);
  assert.ok(JSON.parse(r4.corpo).clientes.length >= 41);
});

test('APP-02: o ETag é por pessoa/perfil — o pacote de quem vê tudo não vale para outro recorte', async () => {
  const ckA = { Cookie: cookies.chefe, 'Accept-Encoding': 'identity' };
  const a = await cru('/api/dados?loja=l1', ckA);
  // histórico parcial (desde) é outro pacote: o ETag do completo não serve
  const p = await cru('/api/dados?loja=l1&desde=2026-01-01', { ...ckA, 'If-None-Match': a.headers.etag });
  assert.strictEqual(p.status, 200);
  // sem login: nada (nem 304)
  const semLogin = await cru('/api/dados?loja=l1', { 'If-None-Match': a.headers.etag });
  assert.notStrictEqual(semLogin.status, 304);
  assert.notStrictEqual(semLogin.status, 200);
});

test('APP-02: arquivos da tela (app.js, styles.css, página) respondem 304 pelo ETag; com a versão no endereço, cache imutável', async () => {
  const pag = await cru('/', { Cookie: cookies.chefe, 'Accept-Encoding': 'identity' });
  assert.strictEqual(pag.status, 200);
  const v = String(pag.corpo).match(/\/app\.js\?v=([0-9a-f]{12})/)[1];
  assert.match(String(pag.corpo), new RegExp(`/styles\\.css\\?v=${v}`));
  const js = await cru(`/app.js?v=${v}`, { 'Accept-Encoding': 'identity' });
  assert.strictEqual(js.status, 200);
  assert.match(js.headers['cache-control'], /immutable/);
  assert.strictEqual((await cru(`/app.js?v=${v}`, { 'If-None-Match': js.headers.etag })).status, 304);
  const css = await cru('/styles.css', { 'Accept-Encoding': 'identity' });
  assert.strictEqual(css.headers['cache-control'], 'no-cache', 'sem a versão: sempre confere');
  assert.strictEqual((await cru('/styles.css', { 'If-None-Match': css.headers.etag })).status, 304);
  assert.strictEqual((await cru('/', { Cookie: cookies.chefe, 'If-None-Match': pag.headers.etag })).status, 304);
  // a versão que a aba compara para o aviso "O painel foi atualizado" (APP-06) é a mesma do endereço dos arquivos
  const ver = await (await fetch(BASE + '/api/versao', { headers: { Cookie: cookies.chefe } })).json();
  assert.strictEqual(ver.v, v);
});

// ============================================ APP-03 ============================================
test('APP-03: /api/dados sai em brotli para quem aceita, gzip para quem só aceita gzip e sem compressão para quem não aceita — o mesmo conteúdo', async () => {
  const ck = { Cookie: cookies.chefe };
  const id = await cru('/api/dados?loja=l1', { ...ck, 'Accept-Encoding': 'identity' });
  const br = await cru('/api/dados?loja=l1', { ...ck, 'Accept-Encoding': 'gzip, deflate, br' });
  const gz = await cru('/api/dados?loja=l1', { ...ck, 'Accept-Encoding': 'gzip, deflate' });
  assert.strictEqual(id.headers['content-encoding'], undefined);
  assert.strictEqual(br.headers['content-encoding'], 'br');
  assert.strictEqual(gz.headers['content-encoding'], 'gzip');
  for (const r of [id, br, gz]) assert.match(r.headers.vary || '', /Accept-Encoding/i);
  assert.ok(br.corpo.length < id.corpo.length && gz.corpo.length < id.corpo.length, 'comprimido é menor');
  assert.deepStrictEqual(descomprimir(br), id.corpo);
  assert.deepStrictEqual(descomprimir(gz), id.corpo);
});

test('APP-03: o pacote da tela (app.js) e as outras páginas também saem comprimidos (brotli ou gzip)', async () => {
  const id = await cru('/app.js', { 'Accept-Encoding': 'identity' });
  const br = await cru('/app.js', { 'Accept-Encoding': 'br, gzip' });
  const gz = await cru('/app.js', { 'Accept-Encoding': 'gzip' });
  assert.strictEqual(br.headers['content-encoding'], 'br');
  assert.strictEqual(gz.headers['content-encoding'], 'gzip');
  assert.deepStrictEqual(descomprimir(br), id.corpo);
  assert.deepStrictEqual(descomprimir(gz), id.corpo);
  assert.ok(br.corpo.length < gz.corpo.length, 'brotli sai menor que o gzip');
  // páginas comuns passam pelo compression() do Express
  const site = await cru('/site', { 'Accept-Encoding': 'gzip' });
  assert.strictEqual(site.status, 200);
  assert.strictEqual(site.headers['content-encoding'], 'gzip');
  assert.match(String(zlib.gunzipSync(site.corpo)), /<html/i);
});

test('APP-03: a apresentação também comprime e responde 304 pelo ETag', async () => {
  const br = await cru('/api/demo/dados', { 'Accept-Encoding': 'br' });
  assert.strictEqual(br.status, 200);
  assert.strictEqual(br.headers['content-encoding'], 'br');
  assert.ok(JSON.parse(descomprimir(br)).vendas);
  assert.strictEqual((await cru('/api/demo/dados', { 'If-None-Match': br.headers.etag })).status, 304);
});

// ============================================ APP-07 (rota do painel) ============================================
const SIS = path.join(DADOS, '_sistema');
const versaoTxt = (linhas) => { fs.mkdirSync(SIS, { recursive: true }); fs.writeFileSync(path.join(SIS, 'versao.txt'), [`verificado\t${new Date().toISOString()}`, 'atual\taaaaaaa\t2026-11-20T10:00:00-03:00\tversão instalada', ...linhas].join('\n') + '\n'); };
const pedirAtualizar = (q = '') => fetch(BASE + '/api/admin/sistema/atualizar' + q, { method: 'POST', headers: { Cookie: cookies.chefe, 'X-Painel': '1' } });

test('APP-07: com os testes do GitHub ligados e nenhuma novidade aprovada, "Atualizar agora" é recusado e nada é pedido', async () => {
  fs.rmSync(path.join(SIS, 'atualizar.pedido'), { force: true });
  versaoTxt(['novo\tbbbbbbb\t2026-11-21T10:00:00-03:00\tnovidade que falhou', 'novo\tccccccc\t2026-11-21T11:00:00-03:00\tnovidade em teste', 'testes\ton', 'teste\tbbbbbbb\tfailure\thttps://github.com/x/y/actions/runs/1']);
  const s = await (await fetch(BASE + '/api/admin/sistema', { headers: { Cookie: cookies.chefe } })).json();
  assert.strictEqual(s.testes, true);
  assert.strictEqual(s.alvo, null);
  assert.deepStrictEqual(s.novidades.map((n) => [n.sha, n.teste]), [['bbbbbbb', 'falhou'], ['ccccccc', 'testando']]);
  const r = await pedirAtualizar();
  assert.strictEqual(r.status, 409);
  assert.match((await r.json()).erro, /Nenhuma novidade passou nos testes/);
  assert.ok(!fs.existsSync(path.join(SIS, 'atualizar.pedido')), 'nenhum pedido para o atualizador da VPS');
});

test('APP-07: com uma novidade aprovada, o pedido vai para o atualizador (que instala só até ela); só o administrador pede', async () => {
  fs.rmSync(path.join(SIS, 'atualizar.pedido'), { force: true });
  versaoTxt(['novo\tddddddd\t2026-11-21T12:00:00-03:00\tem teste', 'novo\tbbbbbbb\t2026-11-21T10:00:00-03:00\taprovada', 'testes\ton', 'teste\tbbbbbbb\tsuccess\thttps://github.com/x/y/actions/runs/2', 'alvo\tbbbbbbb']);
  const s = await (await fetch(BASE + '/api/admin/sistema', { headers: { Cookie: cookies.chefe } })).json();
  assert.strictEqual(s.alvo, 'bbbbbbb');
  assert.deepStrictEqual(s.novidades.map((n) => n.teste), ['testando', 'ok']);
  const franq = await fetch(BASE + '/api/admin/sistema/atualizar', { method: 'POST', headers: { Cookie: cookies.dono, 'X-Painel': '1' } });
  assert.strictEqual(franq.status, 403);
  assert.ok(!fs.existsSync(path.join(SIS, 'atualizar.pedido')));
  const r = await pedirAtualizar();
  assert.strictEqual(r.status, 200);
  const ped = fs.readFileSync(path.join(SIS, 'atualizar.pedido'), 'utf8');
  assert.match(ped, /^chefe /);
  assert.doesNotMatch(ped, /forcar/);
  const aud = fs.readFileSync(path.join(DADOS, 'auditoria.jsonl'), 'utf8');
  assert.match(aud, /"pediu atualização do painel".*"para":"bbbbbbb"/);
  fs.rmSync(path.join(SIS, 'atualizar.pedido'), { force: true });
});

test('APP-07: "sem esperar os testes" é exceção explícita do administrador e fica na auditoria', async () => {
  versaoTxt(['novo\tccccccc\t2026-11-21T11:00:00-03:00\tem teste', 'testes\ton']);
  const r = await pedirAtualizar('?forcar=1');
  assert.strictEqual(r.status, 200);
  assert.match(fs.readFileSync(path.join(SIS, 'atualizar.pedido'), 'utf8'), / forcar\n$/);
  assert.match(fs.readFileSync(path.join(DADOS, 'auditoria.jsonl'), 'utf8'), /pediu atualização do painel SEM esperar os testes/);
  fs.rmSync(path.join(SIS, 'atualizar.pedido'), { force: true });
});

// ============================================ APP-07 (atualizador da VPS) ============================================
// repositório de mentira: c1 instalado; c2 passou nos testes, c3 falhou, c4 ainda testando
const REPO = path.join(tmp, 'repos');
const SCRIPT = path.join(RAIZ, 'scripts', 'atualizador.sh');
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...a], { cwd, encoding: 'utf8' }).trim();
const sha = {};
function resultados(linhas) {
  const trab = path.join(REPO, 'trab-testes');
  fs.writeFileSync(path.join(trab, 'resultados.txt'), linhas.map(([n, r]) => `${sha[n]}\t${r}\t2026-11-24\thttps://github.com/x/y/actions/runs/${n}\n`).join(''));
  git(trab, 'add', 'resultados.txt'); git(trab, 'commit', '-q', '-m', 'testes'); git(trab, 'push', '-q', 'origin', 'HEAD:testes');
}
function preparar() {
  fs.mkdirSync(path.join(REPO, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(REPO, 'bin', 'docker'), '#!/bin/sh\necho "docker $*" >> "$DOCKER_LOG"\nexit 0\n', { mode: 0o755 });
  const origem = path.join(REPO, 'origem.git');
  git(REPO, 'init', '-q', '--bare', origem);
  const trab = path.join(REPO, 'trab');
  git(REPO, 'clone', '-q', origem, trab);
  for (const n of ['c1', 'c2', 'c3', 'c4']) { fs.writeFileSync(path.join(trab, 'v.txt'), n); git(trab, 'add', '.'); git(trab, 'commit', '-q', '-m', n); sha[n] = git(trab, 'rev-parse', 'HEAD'); }
  git(trab, 'push', '-q', 'origin', 'HEAD:main');
  const tt = path.join(REPO, 'trab-testes');
  git(REPO, 'clone', '-q', origem, tt);
  git(tt, 'checkout', '-q', '--orphan', 'testes'); git(tt, 'rm', '-rq', '--cached', '.');
  for (const f of fs.readdirSync(tt)) if (f !== '.git') fs.rmSync(path.join(tt, f), { recursive: true, force: true });
}
function instalacao(nome) {
  const dir = path.join(REPO, nome);
  git(REPO, 'clone', '-q', path.join(REPO, 'origem.git'), dir);
  git(dir, 'reset', '-q', '--hard', sha.c1);
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(dir, 'scripts', 'atualizador.sh'));
  fs.writeFileSync(path.join(dir, '.git', 'info', 'exclude'), 'scripts/\n.env\ndados/\n.atualizador/\ndocker.log\n');
  return dir;
}
const rodar = (dir) => execFileSync('bash', [path.join(dir, 'scripts', 'atualizador.sh')], { env: { ...process.env, ATUALIZADOR_PATH_TESTE: path.join(REPO, 'bin'), DOCKER_LOG: path.join(dir, 'docker.log'), PROD_DIR: path.join(REPO, 'sem-producao') }, encoding: 'utf8' });
const pedir = (dir, extra = '') => fs.writeFileSync(path.join(dir, 'dados', '_sistema', 'atualizar.pedido'), `chefe 2026-11-24T10:00:00Z${extra}\n`);
const instalado = (dir) => git(dir, 'rev-parse', 'HEAD');
const statusDe = (dir) => fs.readFileSync(path.join(dir, 'dados', '_sistema', 'status.txt'), 'utf8');
const versaoDe = (dir) => fs.readFileSync(path.join(dir, 'dados', '_sistema', 'versao.txt'), 'utf8');

test('APP-07: o atualizador instala só até a versão mais nova que passou nos testes (nunca a que falhou nem a que ainda está testando)', () => {
  preparar();
  resultados([['c2', 'success'], ['c3', 'failure']]); // c4: ainda testando
  const dir = instalacao('prod');
  rodar(dir); // verifica: grava a versão e o alvo
  const v = versaoDe(dir);
  assert.match(v, /^testes\ton$/m);
  assert.match(v, new RegExp(`^alvo\\t${sha.c2.slice(0, 7)}$`, 'm'));
  assert.match(v, new RegExp(`^teste\\t${sha.c3.slice(0, 7)}\\tfailure\\t`, 'm'));
  assert.ok(!fs.existsSync(path.join(dir, 'dados', '_sistema', 'atualizar.pedido')), 'a produção nunca instala sozinha');
  pedir(dir); rodar(dir);
  assert.strictEqual(instalado(dir), sha.c2, 'parou na c2 (a c3 falhou, a c4 está testando)');
  assert.match(statusDe(dir), new RegExp(`^ok\\t.*Atualizado para a versão ${sha.c2.slice(0, 7)}`));
  assert.match(fs.readFileSync(path.join(dir, 'docker.log'), 'utf8'), /docker compose up -d --build/);
  // pedir de novo sem novidade aprovada: nada muda e a tela diz por quê
  pedir(dir); rodar(dir);
  assert.strictEqual(instalado(dir), sha.c2);
  assert.match(statusDe(dir), /^erro\t.*Nenhuma novidade passou nos testes automáticos ainda\. Nada foi instalado\./);
  // a c4 passou: agora instala até ela
  resultados([['c2', 'success'], ['c3', 'failure'], ['c4', 'success']]);
  pedir(dir); rodar(dir);
  assert.strictEqual(instalado(dir), sha.c4);
});

test('APP-07: teste cancelado não conta como aprovado', () => {
  resultados([['c2', 'cancelled'], ['c3', 'cancelled'], ['c4', 'cancelled']]);
  const dir = instalacao('prod-cancelado');
  rodar(dir);
  pedir(dir); rodar(dir);
  assert.strictEqual(instalado(dir), sha.c1);
  assert.match(statusDe(dir), /Nenhuma novidade passou nos testes/);
  assert.doesNotMatch(versaoDe(dir), /^alvo\t/m);
});

test('APP-07: o pedido "sem esperar os testes" (forcar) é a exceção: instala o main inteiro', () => {
  resultados([['c2', 'failure']]);
  const dir = instalacao('prod-forcar');
  rodar(dir);
  pedir(dir, ' forcar'); rodar(dir);
  assert.strictEqual(instalado(dir), sha.c4);
});
