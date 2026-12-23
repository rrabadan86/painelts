'use strict';
/* O painel conversando com o coletor quando a conversa falha (22/12/2026): NFE-PERDIDO-01 (a NF-e nunca vira "perdida" por falha de
   comunicação e o resultado que chega depois vale), NF-SINC-409-01 (rota) e ATUALIZA-01 (atualização interrompida). Sobe o painel de
   verdade com um coletor de mentira; nada sai para o AppNext nem para a SEFAZ. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'robos-painel-'));
const PORTA = require('./_porta')(8400, 50); // faixa só deste arquivo
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-teste-robos';
let srv, col, ck;
const c = { status: {}, cai: false, aoStatus: null, rodar: [200, { ok: true }], pedidos: [] }; // o coletor de mentira

before(async () => {
  const envAntes = { DATA_DIR: process.env.DATA_DIR, CONFIG_FILE: process.env.CONFIG_FILE };
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = path.join(tmp, 'lojas.json');
  const C = require('../../src/config');
  fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja Um' }], usuarios: { chefe: { senha: await C.hashSenhaAsync(SENHA), perfil: 'admin', lojas: ['*'], ativo: true } } }));
  Object.assign(process.env, Object.fromEntries(Object.entries(envAntes).filter(([, v]) => v != null)));
  col = http.createServer((q, r) => {
    r.setHeader('Content-Type', 'application/json');
    if (q.url.startsWith('/status/')) {
      if (c.cai) return q.socket.destroy();
      if (c.aoStatus) c.aoStatus();
      return r.end(JSON.stringify({ configurada: true, estado: 'parado', ultima: null, ...c.status }));
    }
    c.pedidos.push(q.url);
    q.resume();
    if (q.url.startsWith('/rodar/')) { r.statusCode = c.rodar[0]; return r.end(JSON.stringify(c.rodar[1])); }
    r.end('{"ok":true}');
  });
  await new Promise((ok) => col.listen(0, '127.0.0.1', ok));
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '../..'), stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE: path.join(tmp, 'lojas.json'), COLETOR_CONFIG_DIR: path.join(tmp, 'coletor'), SESSION_SECRET: 'teste-robos', NODE_ENV: 'test', IA_FALSO: '1', UPLOAD_TOKEN: '', COOKIE_SECURE: '',
      PAINEL_AMBIENTE: '', PEDIDO_SITE: '', ZAP_URL: '', ZAP_TOKEN: '', GITHUB_TOKEN: '', COLETOR_URL: `http://127.0.0.1:${col.address().port}`, COLETOR_TOKEN: 't' } });
  await require('./_subir')(srv, BASE);
  const l = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `usuario=chefe&senha=${SENHA}` });
  ck = l.headers.get('set-cookie').split(';')[0];
});
after(async () => {
  if (srv && srv.exitCode === null) { srv.kill(); await new Promise((ok) => srv.once('exit', ok)); }
  if (col) { col.closeAllConnections(); col.close(); }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

const get = async (u) => (await fetch(BASE + u, { headers: { Cookie: ck } })).json();
const post = (u, b) => fetch(BASE + u, { method: 'POST', headers: { Cookie: ck, 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const ha1min = () => new Date(Date.now() - 60e3).toISOString();
const envio = path.join(tmp, 'l1', 'nfe', 'envio');
const gravar = (f, j) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(j)); };
const autorizar = (id, extra) => gravar(path.join(envio, id + '.resultado.json'), { ok: true, emitida: true, em: new Date().toISOString(), nota: { total: 100 }, nfe: { numero: 74, serie: 1, chave: 'C'.repeat(44), protocolo: '1' }, ...extra });
const venda = (id, extra) => gravar(path.join(tmp, 'l1', 'nfe', 'rascunhos.json'), [{ id, em: ha1min(), por: 'chefe', parceiro: { nome: 'P', doc: '1' }, itens: [], total: 100, emitir: true, estado: 'na_fila', ...extra }]);
const devolucao = (did) => gravar(path.join(tmp, 'l1', 'devolucoes', did, 'devolucao.json'), { id: did, em: ha1min(), por: 'chefe', nota: { id: '11111111-1111-1111-1111-111111111111', nf: '1', fornecedor: 'F' }, itens: [{ cod: '1', nome: 'a', qtd: 1, vu: 1, tipo: 'faltou' }], email: { estado: 'pendente' }, nfe: { estado: 'na_fila', em: ha1min(), emitir: true } });
const nota = async () => (await get('/api/nfe?loja=l1')).rascunhos[0];
const dev = async (id) => (await get('/api/devolucoes?loja=l1')).devolucoes.find((d) => d.id === id).nfe;
const limpo = () => { Object.assign(c, { status: { nfe: { estado: 'parado' } }, cai: false, aoStatus: null, rodar: [200, { ok: true }] }); c.pedidos.length = 0; };
const auditoria = (re) => fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8').split('\n').filter((l) => re.test(l)).length;

test('NFE-PERDIDO-01: o status do coletor falhou no meio: a venda continua na fila e, autorizada, aparece autorizada', async () => {
  limpo(); venda('aaaaaaaaaaaa'); c.cai = true;
  assert.strictEqual((await nota()).estado, 'na_fila', 'falha de comunicação não é pedido perdido');
  c.cai = false; autorizar('aaaaaaaaaaaa');
  const r = await nota();
  assert.strictEqual(r.estado, 'autorizada'); assert.strictEqual(r.nfe.numero, 74);
});

test('NFE-PERDIDO-01: o robô grava o resultado e termina na hora da consulta: vale o resultado, não "terminou sem confirmar"', async () => {
  limpo(); venda('bbbbbbbbbbbb');
  c.status = { nfe: { estado: 'parado', ultima: { id: 'bbbbbbbbbbbb', ok: true, codigo: 0 } } };
  c.aoStatus = () => autorizar('bbbbbbbbbbbb');
  assert.strictEqual((await nota()).estado, 'autorizada');
});

test('NFE-PERDIDO-01: nota já marcada com erro vira autorizada quando o resultado chega, e a auditoria registra uma vez só', async () => {
  limpo(); venda('dddddddddddd', { estado: 'erro', erro: 'sem resposta do coletor', fim: new Date(Date.now() - 30e3).toISOString() });
  assert.strictEqual((await nota()).estado, 'erro');
  autorizar('dddddddddddd');
  const r = await nota();
  assert.strictEqual(r.estado, 'autorizada'); assert.strictEqual(r.erro, undefined);
  // resultado com erro: lido uma vez, não a cada abertura da tela
  venda('eeeeeeeeeeee'); autorizar('eeeeeeeeeeee', { ok: false, emitida: false, erro: 'recusada de teste' });
  for (let k = 0; k < 3; k++) assert.strictEqual((await nota()).erro, 'recusada de teste');
  assert.strictEqual(auditoria(/recusada de teste/), 1);
});

test('NFE-PERDIDO-01: coletor respondeu que não tem o pedido: aí sim vira erro, com o motivo do reinício e sem mandar criar outra às cegas', async () => {
  limpo(); venda('ffffffffffff');
  let r = await nota();
  assert.strictEqual(r.estado, 'erro'); assert.match(r.erro, /se perdeu.*confira no AppNext se a nota saiu/);
  venda('abababababab');
  c.status = { nfe: { estado: 'parado', ultima: { id: 'abababababab', ok: false, codigo: 'reinicio', motivo: 'interrompida por reinício do coletor: confira no AppNext' } } };
  r = await nota();
  assert.match(r.erro, /interrompida por reinício do coletor/);
});

test('NFE-PERDIDO-01: devolução — a mesma regra, e "Emitir" de novo é recusado se a nota já saiu ou o robô ainda está nela (nunca em dobro)', async () => {
  const id = 'cccccccccccc';
  limpo(); devolucao(id); c.cai = true;
  assert.strictEqual((await dev(id)).estado, 'na_fila');
  c.cai = false;
  const pasta = path.join(tmp, 'l1', 'devolucoes', id, 'devolucao.json');
  const errar = () => { const d = JSON.parse(fs.readFileSync(pasta, 'utf8')); d.nfe = { estado: 'erro', erro: 'sem resposta do coletor', em: ha1min(), fim: new Date(Date.now() - 30e3).toISOString(), emitir: true }; gravar(pasta, d); };
  // marcada com erro, mas o robô ainda está nela
  errar(); c.status = { nfe: { estado: 'rodando', id } };
  let r = await post(`/api/devolucoes/${id}/nfe?loja=l1`, { loja: 'l1', emitir: true });
  assert.strictEqual(r.status, 409); assert.match((await r.json()).erro, /já está cuidando/);
  // terminou e a nota saiu: o clique em Emitir não manda outra
  c.status = { nfe: { estado: 'parado' } }; autorizar(id);
  r = await post(`/api/devolucoes/${id}/nfe?loja=l1`, { loja: 'l1', emitir: true });
  assert.strictEqual(r.status, 409); assert.match((await r.json()).erro, /já foi emitida/);
  assert.ok(!c.pedidos.some((u) => u.startsWith('/nfe/')), 'nenhum pedido novo ao robô');
  const n = await dev(id);
  assert.strictEqual(n.estado, 'ok'); assert.strictEqual(n.emitida.numero, 74);
});

test('NFE-PERDIDO-01: cadastro de parceiro — status que falha não perde o pedido e o resultado tardio vale', async () => {
  limpo(); const id = '121212121212';
  const arq = path.join(tmp, 'l1', 'nfe', 'parceiros.json');
  const parc = async () => (await get('/api/nfe?loja=l1')).parceiros[0];
  gravar(arq, [{ id, em: ha1min(), por: 'chefe', tipo: 'PF', doc: '0', nome: 'FULANO', estado: 'na_fila' }]);
  c.cai = true; assert.strictEqual((await parc()).estado, 'na_fila');
  c.cai = false; assert.strictEqual((await parc()).estado, 'erro');
  gravar(path.join(envio, id + '.resultado.json'), { ok: true, em: new Date().toISOString(), parceiro: { id: 'p9' } });
  const p = await parc();
  assert.strictEqual(p.estado, 'ok'); assert.strictEqual(p.novoId, 'p9');
});

test('NF-SINC-409-01: a rota diz se o robô ocupado já busca as notas e o que a última coleta leu', async () => {
  limpo();
  const u = '/api/estoque/notas/sincronizar';
  c.rodar = [409, { erro: 'ocupado', estado: 'rodando', atual: { gatilho: 'historico', tipo: 'xml', criado: 'X' } }];
  let r = await post(u, { loja: 'l1' }), j = await r.json();
  assert.strictEqual(r.status, 409); assert.strictEqual(j.buscaNotas, false); assert.match(j.erro, /não entrou na fila/);
  c.rodar = [409, { erro: 'ocupado', estado: 'rodando', atual: { gatilho: 'manual', itens: ['estoque'], criado: 'Y' } }];
  j = await (await post(u, { loja: 'l1' })).json();
  assert.deepStrictEqual([j.buscaNotas, j.criado], [true, 'Y']);
  c.rodar = [200, { ok: true, criado: 'Z' }];
  assert.deepStrictEqual(await (await post(u, { loja: 'l1' })).json(), { ok: true, criado: 'Z' });
  c.status = { estado: 'rodando', atual: { gatilho: 'historico', tipo: 'xml' }, ultima: { criado: 'Z', fim: 'f', ok: true, codigo: 0, estoque: { ok: true, codigo: 0, compras: false }, log: ['linha do log'] } };
  j = await get(u + '?loja=l1');
  assert.strictEqual(j.buscaNotas, false); assert.deepStrictEqual(j.ultima, { criado: 'Z', fim: 'f', notas: { estoque: true, compras: false } });
});

test('ATUALIZA-01: atualização que ficou "em andamento" há mais de 1 hora (a VPS reiniciou no meio) vira erro e deixa pedir de novo', async () => {
  const sis = path.join(tmp, '_sistema'); fs.mkdirSync(sis, { recursive: true });
  fs.writeFileSync(path.join(sis, 'versao.txt'), `verificado\t${new Date().toISOString()}\natual\tabc1234\t${ha1min()}\tteste\nnovo\tdef5678\t${ha1min()}\tnova\n`);
  const st = (min) => fs.writeFileSync(path.join(sis, 'status.txt'), `atualizando\t${new Date(Date.now() - min * 60e3).toISOString()}\tBaixando\n`);
  st(10); assert.strictEqual((await post('/api/admin/sistema/atualizar', {})).status, 409, 'em andamento de verdade');
  st(61); assert.strictEqual((await post('/api/admin/sistema/atualizar', {})).status, 200);
});
