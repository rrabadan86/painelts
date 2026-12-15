'use strict';
// ESP-ZAP-01 (pedido do dono, 15/12/2026): o aviso da Lista de espera sai pelo WhatsApp da loja conectado no painel.
// Quem tem a Lista de espera avisa; o número vem do pedido no servidor; só "não quer mensagens" trava; o texto nunca vai
// para a auditoria; robô desligado devolve `semRobo` (a tela oferece o WhatsApp Web).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'espzap-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const PORTA = require('./_porta')(8350, 50); // faixa só deste arquivo
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-teste-123';
const TOKEN = 'token-zap-teste';
const TEXTO = 'Oi, Clay! O Formosa chegou. SEGREDO-DO-TEXTO';
const CPF = '12345678909';
let srv, zap;
const enviados = [];
const robo = { falha: null };
const cookies = {};
let ipSeq = 80;
const postar = (nome, id, corpo, xp = true) => fetch(BASE + `/api/espera/${id}/enviar-zap`, { method: 'POST', headers: { Cookie: cookies[nome] || '', 'Content-Type': 'application/json', ...(xp ? { 'X-Painel': '1' } : {}) }, body: JSON.stringify(corpo) });
const pedido = (id, st, extra = {}) => ({ id, criadoEm: '2026-12-02T12:00:00.000Z', por: 'gabi', cliente: { cpf: null, nome: 'Clay Teste', celular: '62981112222' }, itens: [{ desc: 'Formosa 100G', qtd: 1 }], estoqueCods: ['44010'], st, ...(st !== 'esperando' ? { chegou: { em: '2026-12-12T12:00:00.000Z', origem: 'nota' } } : {}), ...extra });
const espera = () => JSON.parse(fs.readFileSync(path.join(tmp, 'l1', 'espera.json'), 'utf8'));

before(async () => {
  zap = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (req.headers['x-zap-token'] !== TOKEN) { res.writeHead(401); return res.end('{}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.method === 'POST' && req.url === '/enviar/l1') {
        if (robo.falha) return res.end(JSON.stringify({ ok: false, motivo: robo.falha }));
        enviados.push(JSON.parse(b || '{}')); return res.end(JSON.stringify({ ok: true, idMsg: 'esp-msg-' + enviados.length }));
      }
      res.end('{}');
    });
  });
  await new Promise((ok) => zap.listen(0, '127.0.0.1', ok));
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
  const C = require('../../src/config');
  const senha = await C.hashSenhaAsync(SENHA);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um', drive: {} }, { id: 'l2', nome: 'Loja Dois', drive: {} }],
    usuarios: {
      dono2: { senha, perfil: 'franqueado', lojas: ['l2'], ativo: true },
      gersem: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['estoque'], telasV: 8 },
      vend1: { senha, perfil: 'vendedor', lojas: ['l1'], ativo: true, vendedor: 'ANA' },
      vendc: { senha, perfil: 'vendedor', lojas: ['l1'], ativo: true, vendedor: 'BIA', conversas: true },
      gerconv: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['estoque'], telasV: 8, conversas: true },
    },
  }));
  fs.mkdirSync(path.join(tmp, 'l1'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'l1', 'espera.json'), JSON.stringify({ pedidos: [
    pedido('aaa111', 'chegou'), pedido('bbb222', 'esperando'), pedido('ccc333', 'chegou', { cliente: { cpf: CPF, nome: 'Não Quer', celular: '62981113333' } }),
    pedido('ddd444', 'chegou', { cliente: { cpf: null, nome: 'Sem Cel', celular: '123' } }), pedido('eee555', 'chegou', { cliente: { cpf: null, nome: 'Desligado', celular: '62981114444' } }),
  ] }));
  fs.writeFileSync(path.join(tmp, 'l1', 'contatos.json'), JSON.stringify({ [CPF]: { optout: true } }));
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '../..'), stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-espzap', NODE_ENV: 'test', IA_FALSO: '1', ZAP_URL: `http://127.0.0.1:${zap.address().port}`, ZAP_TOKEN: TOKEN, COLETOR_URL: '', COLETOR_TOKEN: '', GITHUB_TOKEN: '' } });
  await require('./_subir')(srv, BASE);
  for (const nome of ['dono2', 'gersem', 'vend1', 'vendc', 'gerconv']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `203.0.113.${ipSeq++}` }, body: `usuario=${nome}&senha=${encodeURIComponent(SENHA)}` });
    cookies[nome] = (r.headers.get('set-cookie') || '').split(';')[0];
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  if (zap) await new Promise((ok) => zap.close(ok));
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

test('ESP-ZAP-01: só quem tem a Lista de espera da loja, com X-Painel; pedido que não chegou, sem celular ou que não quer não sai', async () => {
  assert.strictEqual((await postar('gersem', 'aaa111', { loja: 'l1', texto: TEXTO })).status, 403, 'gerente sem a Lista de espera');
  assert.strictEqual((await postar('dono2', 'aaa111', { loja: 'l1', texto: TEXTO })).status, 400, 'loja dos outros');
  assert.strictEqual((await postar('vend1', 'aaa111', { loja: 'l1', texto: TEXTO }, false)).status, 403, 'sem X-Painel');
  assert.strictEqual((await postar('vend1', 'aaa111', { loja: 'l1', texto: '  ' })).status, 400, 'texto vazio');
  assert.strictEqual((await postar('vend1', 'zzz999', { loja: 'l1', texto: TEXTO })).status, 404);
  assert.strictEqual((await postar('vend1', 'bbb222', { loja: 'l1', texto: TEXTO })).status, 400, 'ainda esperando');
  assert.strictEqual((await postar('vend1', 'ddd444', { loja: 'l1', texto: TEXTO })).status, 400, 'sem celular');
  const nq = await postar('vend1', 'ccc333', { loja: 'l1', texto: TEXTO });
  assert.strictEqual(nq.status, 409);
  assert.ok((await nq.json()).bloqueado);
  assert.strictEqual(enviados.length, 0);
});

test('ESP-ZAP-01: o aviso sai pelo número do pedido, marca avisado e a auditoria não leva o texto nem o número', async () => {
  const r = await postar('vend1', 'aaa111', { loja: 'l1', texto: TEXTO, vendedora: 'Gabrielly' });
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.deepStrictEqual([j.pedido.st, j.pedido.avisado.vendedora], ['avisado', 'Gabrielly']);
  assert.deepStrictEqual(enviados, [{ id: 'esp-aaa111', para: '5562981112222', texto: TEXTO }]);
  assert.strictEqual(espera().pedidos.find((p) => p.id === 'aaa111').st, 'avisado');
  assert.strictEqual((await postar('vend1', 'aaa111', { loja: 'l1', texto: TEXTO })).status, 400, 'já avisado: não manda de novo');
  const aud = fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8');
  assert.match(aud, /avisou pelo WhatsApp do painel/);
  assert.ok(!aud.includes('SEGREDO-DO-TEXTO') && !aud.includes('5562981112222'));
});

test('ESP-ZAP-01: WhatsApp da loja desconectado → semRobo (a tela oferece o WhatsApp Web) e o pedido continua "chegou"', async () => {
  robo.falha = 'desconectado';
  const r = await postar('vend1', 'eee555', { loja: 'l1', texto: TEXTO });
  robo.falha = null;
  assert.strictEqual(r.status, 502);
  assert.ok((await r.json()).semRobo);
  assert.strictEqual(espera().pedidos.find((p) => p.id === 'eee555').st, 'chegou');
});

// ESP-CONV-01 (pedido do dono, 15/12/2026): ao abrir a conversa, o que o cliente espera na Lista de espera (pelo celular do
// pedido, com e sem o 9º dígito, ou pelo CPF); só quem vê as Conversas; o texto do aviso só para quem tem a Lista de espera
test('ESP-CONV-01: a Lista de espera do cliente da conversa — só quem vê as Conversas, sem dado de outra pessoa', async () => {
  const ler = (nome, q) => fetch(BASE + '/api/conversas/espera?' + q, { headers: { Cookie: cookies[nome] || '' } });
  assert.strictEqual((await ler('vend1', 'loja=l1&chave=5562981112222')).status, 403, 'sem as Conversas');
  assert.strictEqual((await ler('dono2', 'loja=l1&chave=5562981112222')).status, 400, 'loja dos outros');
  const r = await ler('vendc', 'loja=l1&chave=556281112222'); // sem o 9º dígito: o mesmo número
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.deepStrictEqual(j.pedidos.map((p) => [p.id, p.st]), [['bbb222', 'esperando'], ['aaa111', 'avisado']], 'esperando antes de avisado; cancelado e de outro número fora');
  const txt = JSON.stringify(j);
  assert.ok(!txt.includes('62981112222') && !txt.includes('gabi') && !txt.includes('Clay'), 'sem celular, quem anotou nem o nome do cliente');
  assert.ok(j.podeAvisar, 'a vendedora tem a Lista de espera');
  // pelo CPF do cadastro ligado à conversa (o número da conversa é outro); o aviso pronto só no que chegou
  const porCpf = await (await ler('vendc', `loja=l1&chave=5562999990000&cpf=${CPF}`)).json();
  assert.deepStrictEqual(porCpf.pedidos.map((p) => p.id), ['ccc333']);
  assert.match(porCpf.pedidos[0].aviso, /Formosa 100G/);
  // gerente com as Conversas e sem a Lista de espera: vê, mas sem o aviso pronto
  const ger = await (await ler('gerconv', `loja=l1&chave=5562999990000&cpf=${CPF}`)).json();
  assert.strictEqual(ger.podeAvisar, false);
  assert.strictEqual(ger.pedidos[0].aviso, undefined);
});

test('LOTE-PEND-01: o resumo dos lotes sem preencher vale para todos os perfis da loja, só com nº, entrada e quantos', async () => {
  const ler = (nome, q) => fetch(BASE + '/api/lotes/pendentes?' + q, { headers: { Cookie: cookies[nome] || '' } });
  assert.strictEqual((await ler('dono2', 'loja=l1')).status, 400, 'loja dos outros');
  const v = await ler('vend1', 'loja=l1');
  assert.strictEqual(v.status, 200, 'a vendedora também recebe');
  const j = await v.json();
  assert.deepStrictEqual(Object.keys(j).sort(), ['notas', 'podePreencher', 'total']);
  assert.strictEqual(j.podePreencher, false, 'a vendedora não abre Notas fiscais');
  assert.deepStrictEqual(j.notas, []);
  assert.strictEqual((await (await ler('gersem', 'loja=l1')).json()).podePreencher, false, 'gerente sem a tela Notas fiscais');
});
