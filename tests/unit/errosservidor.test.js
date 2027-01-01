// ERRSRV-01…05 — erros do servidor guardados saneados (pedido do dono, 01/12/2026): só bug de código e erro de sistema,
// sem dado pessoal nem pasta do servidor, com o molde da rota e o arquivo:linha do painel; só o admin vê.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'errsrv-'));
process.env.DATA_DIR = tmp;
const C = require('../../src/config');
const ES = require('../../src/errosservidor');

test('ERRSRV-01: só bug de código e erro de sistema são guardados; validação escrita à mão e JSON inválido do cliente não', () => {
  assert.strictEqual(ES.ehBug(new TypeError("Cannot read properties of undefined (reading 'qtd')")), true);
  assert.strictEqual(ES.ehBug(new ReferenceError('x is not defined')), true);
  assert.strictEqual(ES.ehBug(Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT', path: '/x' })), true);
  assert.strictEqual(ES.ehBug(new Error('Escolha uma loja.')), false);
  assert.strictEqual(ES.ehBug(Object.assign(new SyntaxError('Unexpected token } in JSON'), { expose: true, status: 400 })), false);
  assert.strictEqual(ES.registro(new Error('Escolha uma loja.'), { origem: 'rota' }), null);
  // promessa sem tratamento e exceção: sempre guardadas
  assert.ok(ES.registro(new Error('qualquer'), { origem: 'promessa' }));
});

test('ERRSRV-02: a mensagem sai sem e-mail, CPF, telefone, pasta do servidor nem endereço com parâmetros; a rota é o molde', () => {
  const e = new TypeError(`falhou ao ler ${path.join(C.DATA_DIR, 'loja1', 'clientes.json')} de maria@exemplo.com.br cpf 123.456.789-09 tel (62) 98171-8205 em https://x.com/a?cpf=1`);
  const r = ES.registro(e, { origem: 'rota', req: { method: 'post', baseUrl: '/api', route: { path: '/campanhas/:id/marcar' }, path: '/campanhas/123/marcar' } });
  assert.doesNotMatch(r.msg, /maria@|123\.456|98171|cpf=1/);
  assert.ok(!r.msg.includes(C.DATA_DIR), 'sem a pasta do servidor');
  assert.strictEqual(r.rota, 'POST /api/campanhas/:id/marcar');
  // sem molde: os números do endereço viram :id
  assert.strictEqual(ES.rotaDe({ method: 'GET', path: '/api/orcamentos/OR-2026-0042' }), 'GET /api/orcamentos/:id');
  // arquivo:linha do código do painel (não da biblioteca nem pasta absoluta)
  assert.match(r.arq, /^tests\/|^$|^src\/|^server\.js$/);
  const onde = ES.ondeNaPilha(`TypeError: x\n    at f (${path.join(__dirname, '..', '..', 'node_modules', 'express', 'lib', 'router.js')}:10:5)\n    at g (${path.join(__dirname, '..', '..', 'src', 'pedido.js')}:812:7)`);
  assert.deepStrictEqual(onde, { arq: 'src/pedido.js', ln: 812 });
});

test('ERRSRV-03: o mesmo erro só é gravado de novo depois de 1 minuto; resumo agrupa e marca o novo; 30 dias e 2 MB', () => {
  const e = new TypeError('quebrou');
  const t0 = Date.parse('2026-12-01T12:00:00Z');
  assert.strictEqual(ES.anotar(e, { origem: 'promessa', agora: t0 }), true);
  assert.strictEqual(ES.anotar(e, { origem: 'promessa', agora: t0 + 10e3 }), false, 'repetido dentro de 1 minuto');
  assert.strictEqual(ES.anotar(e, { origem: 'promessa', agora: t0 + 61e3 }), true);
  const it = ES.resumo(ES.ler(), { dias: 7, agora: t0 + 62e3 });
  assert.strictEqual(it.length, 1); assert.strictEqual(it[0].vezes, 2);
  assert.strictEqual(ES.novos(it, t0 + 62e3).length, 1);
  assert.strictEqual(ES.DIAS, 30); assert.strictEqual(ES.MAX_BYTES, 2 * 1024 * 1024);
  // um registro velho some na limpeza
  fs.writeFileSync(ES.ARQ(), JSON.stringify({ em: '2026-09-01T00:00:00.000Z', ass: 'velho', msg: 'x' }) + '\n' + fs.readFileSync(ES.ARQ(), 'utf8'));
  ES.anotar(new RangeError('outro'), { origem: 'excecao', agora: t0 + 120e3 });
  assert.ok(!ES.ler().some((r) => r.ass === 'velho'), 'mais de 30 dias: apagado');
});

test('ERRSRV-04: C.msgErro guarda o bug que chegou a um catch de rota (e continua respondendo a mesma frase)', () => {
  fs.rmSync(ES.ARQ(), { force: true }); // os registros do ERRSRV-03 têm data fixa (01/12/2026): depois de 30 dias a limpeza os apagaria no meio da conta
  const antes = ES.ler().length;
  ES.instalar();
  const txt = C.msgErro(new TypeError('a.b is not a function'));
  assert.strictEqual(txt, 'a.b is not a function');
  assert.strictEqual(ES.ler().length, antes + 1);
  assert.strictEqual(C.msgErro(new Error('Escolha uma loja.')), 'Escolha uma loja.');
  assert.strictEqual(ES.ler().length, antes + 1, 'validação não é guardada');
});

// ---------- rota (só admin) ----------
const PORTA = require('./_porta')(8150, 50); // faixa só deste arquivo
const BASE = `http://127.0.0.1:${PORTA}`;
const srvTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'errsrv-srv-'));
const CONFIG_FILE = path.join(srvTmp, 'lojas.json');
let srv = null;
const cookies = {};
before(async () => {
  const senha = await C.hashSenhaAsync('senha-teste-123');
  const u = (perfil, lojas) => ({ senha, perfil, lojas, ativo: true, telasV: 8 });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja 1' }], usuarios: { adm: u('admin', ['l1']), fr1: u('franqueado', ['l1']), ger: u('gerente', ['l1']) } }));
  fs.writeFileSync(path.join(srvTmp, 'erros-servidor.jsonl'), JSON.stringify({ em: new Date().toISOString(), origem: 'rota', msg: 'TypeError: x', arq: 'src/pedido.js', ln: 10, rota: 'GET /api/pedido', ass: 'abc123abc123' }) + '\n');
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '../..'), env: { ...process.env, PORT: String(PORTA), DATA_DIR: srvTmp, CONFIG_FILE, SESSION_SECRET: 'teste-errsrv', NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] });
  await require('./_subir')(srv, BASE);
  let ip = 70;
  for (const nome of ['adm', 'fr1', 'ger']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `203.0.113.${ip++}` }, body: `usuario=${nome}&senha=senha-teste-123` });
    cookies[nome] = (r.headers.get('set-cookie') || '').split(';')[0];
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  for (const d of [tmp, srvTmp]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste
});

test('ERRSRV-05: só o admin vê os erros do servidor; JSON quebrado responde em português sem virar erro guardado; a apresentação devolve lista vazia', async () => {
  const ver = (n) => fetch(BASE + '/api/erros-servidor', { headers: { Cookie: cookies[n] } });
  const a = await ver('adm'); assert.strictEqual(a.status, 200);
  const j = await a.json(); assert.strictEqual(j.itens.length, 1); assert.strictEqual(j.itens[0].arq, 'src/pedido.js');
  assert.strictEqual((await ver('fr1')).status, 403); assert.strictEqual((await ver('ger')).status, 403);
  // corpo JSON inválido numa rota que grava: 400 em português, sem pilha, e não é guardado como bug
  const r = await fetch(BASE + '/api/autoconferencia/rodar', { method: 'POST', headers: { Cookie: cookies.adm, 'X-Painel': '1', 'Content-Type': 'application/json' }, body: '{quebrado' });
  assert.strictEqual(r.status, 400);
  const corpo = await r.text();
  assert.doesNotMatch(corpo, /at |node_modules|SyntaxError/);
  assert.strictEqual((await (await ver('adm')).json()).itens.length, 1, 'JSON do cliente não é bug');
  const d = await (await fetch(BASE + '/api/demo/erros-servidor')).json();
  assert.deepStrictEqual(d.itens, []);
});
