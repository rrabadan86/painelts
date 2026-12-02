'use strict';
/* Etapa 5 dos testes que faltavam: NF-e (NFE-*), dinheiro com a franquia (FRQ-*), coletor e robôs (COL-*) e EXTRATO-01.
   Sobe o painel de verdade duas vezes, em pastas temporárias apagadas no fim:
   - servidor 1: com um coletor de mentira (listen(0), anota cada pedido e os cabeçalhos) e um servidor de e-mail de mentira
     (SMTP mínimo em 127.0.0.1, guarda as mensagens na memória) — nada sai para o AppNext, a SEFAZ ou a internet;
   - servidor 2: sem coletor (COLETOR_URL vazio), para NFE-05.
   O resultado do robô é simulado escrevendo o <id>.resultado.json que o coletor escreveria. CNPJ, CPF, e-mails e senhas
   abaixo são de mentira. Robô Python que entra no AppNext/FIXE de verdade não roda aqui (sem Playwright nem login real):
   dele só se confere o texto do código. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const vm = require('vm');
const { spawn, spawnSync } = require('child_process');

const RAIZ = path.join(__dirname, '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'etapa5-nfe-'));
const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'etapa5-nfe-semcol-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const PORTA = require('./_porta')(7500, 30); // faixa só deste arquivo (7500–7529; o servidor sem coletor usa 7530–7549)
const PORTA2 = require('./_porta')(7530, 20);
const BASE = `http://127.0.0.1:${PORTA}`;
const BASE2 = `http://127.0.0.1:${PORTA2}`;
const SENHA = 'senha-teste-etapa5';
const TOKEN_COL = 'token-coletor-de-teste-e5';
const NOTA_ID = '0a1b2c3d-0000-4000-8000-00000000abcd'; // id de mentira no formato do AppNext

let srv, srv2, col, smtp, C, DEV;
const cookies = {}, cookies2 = {};
const noColetor = []; // { url, corpo, cab }
const emails = []; // mensagens que chegaram no SMTP de mentira
let ipSeq = 10;

const pedirEm = (base, ck) => (nome, url, opt = {}) => fetch(base + url, { redirect: 'manual', ...opt, headers: { Cookie: ck[nome] || '', 'X-Painel': '1', 'Content-Type': 'application/json', ...(opt.headers || {}) } });
const pedir = pedirEm(BASE, cookies);
const pedir2 = pedirEm(BASE2, cookies2);
const corpo = (method, b) => ({ method, body: JSON.stringify(b || {}) });
const status = async (nome, url, opt) => (await pedir(nome, url, opt)).status;
const aud = () => { try { return fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const envio = (loja = 'l1') => path.join(tmp, loja, 'nfe', 'envio');
const gravarResultado = (rid, r) => { fs.mkdirSync(envio(), { recursive: true }); fs.writeFileSync(path.join(envio(), rid + '.resultado.json'), JSON.stringify({ em: new Date(Date.now() + 1000).toISOString(), ...r })); };
const rascunhos = (base = tmp) => { try { return JSON.parse(fs.readFileSync(path.join(base, 'l1', 'nfe', 'rascunhos.json'), 'utf8')); } catch { return []; } };
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** SMTP mínimo (EHLO, MAIL, RCPT, DATA, QUIT): o painel "envia" e a mensagem fica aqui */
function smtpFalso() {
  return net.createServer((s) => {
    s.write('220 teste ESMTP\r\n');
    let buf = '', dados = false;
    s.on('data', (d) => {
      buf += d.toString('utf8');
      for (;;) {
        if (dados) {
          const fim = buf.indexOf('\r\n.\r\n');
          if (fim < 0) return;
          emails.push(buf.slice(0, fim)); buf = buf.slice(fim + 5); dados = false; s.write('250 ok\r\n'); continue;
        }
        const i = buf.indexOf('\r\n'); if (i < 0) return;
        const cmd = buf.slice(0, 4).toUpperCase(); buf = buf.slice(i + 2);
        if (cmd === 'EHLO' || cmd === 'HELO') s.write('250 teste\r\n');
        else if (cmd === 'DATA') { dados = true; s.write('354 pode mandar\r\n'); }
        else if (cmd === 'QUIT') { s.end('221 tchau\r\n'); return; }
        else s.write('250 ok\r\n');
      }
    });
    s.on('error', () => {});
  });
}

async function subir(dir, porta, base, envExtra, ck) {
  const cfgFile = path.join(dir, 'lojas.json');
  const p = spawn(process.execPath, ['server.js'], { cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(porta), DATA_DIR: dir, CONFIG_FILE: cfgFile, COLETOR_CONFIG_DIR: path.join(dir, 'coletor'), SESSION_SECRET: 'teste-etapa5-nfe', NODE_ENV: 'test', IA_FALSO: '1', UPLOAD_TOKEN: '', COOKIE_SECURE: '',
      PAINEL_AMBIENTE: '', PEDIDO_SITE: '', ZAP_URL: '', ZAP_TOKEN: '', GITHUB_TOKEN: '', COLETOR_URL: '', COLETOR_TOKEN: '', ...envExtra } });
  await require('./_subir')(p, base);
  for (const nome of ['chefe', 'dono', 'dono2', 'ger_notas', 'ger_precos', 'ger_sem', 'vend']) {
    const r = await fetch(base + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `198.51.100.${ipSeq++}` }, body: new URLSearchParams({ usuario: nome, senha: SENHA }).toString() });
    const c = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(c.startsWith('ts_sess='), `login de ${nome}`);
    ck[nome] = c;
  }
  return p;
}

before(async () => {
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
  C = require('../../src/config');
  DEV = require('../../src/devolucao');
  const senha = await C.hashSenhaAsync(SENHA);
  const u = (perfil, lojas, extra) => ({ senha, perfil, lojas, ativo: true, ...extra });
  const config = JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um' }, { id: 'l2', nome: 'Loja Dois' }, { id: 'l3', nome: 'Loja Tres' }],
    usuarios: {
      chefe: u('admin', ['*']),
      dono: u('franqueado', ['l1']),
      dono2: u('franqueado', ['l2']),
      ger_notas: u('gerente', ['l1'], { telas: ['resumo', 'notas'], telasV: 8 }),
      ger_precos: u('gerente', ['l1'], { telas: ['resumo', 'precos'], telasV: 8 }),
      ger_sem: u('gerente', ['l1'], { telas: ['resumo'], telasV: 8 }),
      vend: u('vendedor', ['l1'], { vendedor: 'ANA' }),
    },
  });
  for (const d of [tmp, tmp2]) {
    fs.writeFileSync(path.join(d, 'lojas.json'), config);
    fs.mkdirSync(path.join(d, 'coletor'), { recursive: true });
    fs.writeFileSync(path.join(d, 'coletor', 'l1.env'), 'APPNEXT_REDE=rede-de-mentira\n'); // só para a loja ter "acesso ao AppNext"
  }
  // cadastros do AppNext (o que o robô leria na tela): parceiro, vendedor, produto e pagamento de mentira
  fs.mkdirSync(envio(), { recursive: true });
  fs.writeFileSync(path.join(envio(), 'cadastros.resultado.json'), JSON.stringify({ ok: true, em: new Date().toISOString(), cadastros: {
    parceiros: [{ id: 'p1', nome: 'EMPRESA DE MENTIRA LTDA', doc: '00000000000191' }], vendedores: [{ id: 'v1', nome: 'ANA' }],
    produtos: [{ id: 'pr1', codigo: '100', nome: 'Chá Verde Sencha' }], pagamentos: [{ codigo: 1, descricao: 'Dinheiro' }] } }));
  // coletor de mentira
  col = http.createServer((req, res) => {
    let b = '';
    req.on('data', (x) => { b += x; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (!req.url.startsWith('/status/')) noColetor.push({ url: req.url, corpo: b, cab: req.headers });
      if (req.headers['x-coletor-token'] !== TOKEN_COL) { res.statusCode = 401; return res.end('{"erro":"token"}'); }
      res.end(JSON.stringify(req.url.startsWith('/status/') ? { configurada: true, horarios: [], estado: 'parado', nfe: { estado: 'parado' } } : { ok: true }));
    });
  });
  await new Promise((ok) => col.listen(0, '127.0.0.1', ok));
  smtp = smtpFalso();
  await new Promise((ok) => smtp.listen(0, '127.0.0.1', ok));
  fs.writeFileSync(path.join(tmp, 'notificacoes.json'), JSON.stringify({ lojas: { l1: { email: { host: '127.0.0.1', port: smtp.address().port, secure: false, user: '', pass: '', from: 'loja@exemplo.com.br' } } } }));
  srv = await subir(tmp, PORTA, BASE, { COLETOR_URL: `http://127.0.0.1:${col.address().port}`, COLETOR_TOKEN: TOKEN_COL }, cookies);
  srv2 = await subir(tmp2, PORTA2, BASE2, {}, cookies2);
});
after(async () => {
  for (const p of [srv, srv2]) if (p) { const fim = new Promise((ok) => p.once('exit', ok)); p.kill(); await fim; }
  if (col) await new Promise((ok) => col.close(ok));
  if (smtp) await new Promise((ok) => smtp.close(ok));
  for (const d of [tmp, tmp2]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários: apaga
});

/** devolução registrada direto pelo módulo (a rota pede a nota de entrada da planilha; aqui a nota é de mentira) */
function novaDevolucao(nf) {
  const nota = { id: NOTA_ID, nf: String(nf), chave: '', fornecedor: 'TSB FRANQUIAS', itens: [{ cod: '100', nome: 'Chá Verde Sencha', un: 'UN', qtd: 50, vu: 10 }] };
  const r = DEV.criar('l1', nota, { itens: [{ cod: '100', tipo: 'faltou', qtd: 1 }] }, 'dono');
  assert.ok(r.ok, r.erro);
  return r.ok;
}
const RASCUNHO = { loja: 'l1', parceiroId: 'p1', vendedorId: 'v1', pagamento: 1, itens: [{ produtoId: 'pr1', qtd: 2, preco: 10 }] };

// =============================================== NFE-02 ===============================================
test('NFE-02: NF-e de venda — só admin, franqueado da loja e gerente com Notas fiscais (gerente sem a tela e vendedora: 403)', async () => {
  for (const nome of ['ger_sem', 'ger_precos', 'vend']) {
    assert.strictEqual(await status(nome, '/api/nfe?loja=l1'), 403, `${nome} lê`);
    for (const r of ['rascunho', 'emitir', 'parceiro', 'cadastros']) assert.strictEqual(await status(nome, '/api/nfe/' + r, corpo('POST', { loja: 'l1' })), 403, `${nome} → ${r}`);
  }
  assert.strictEqual(await status('dono2', '/api/nfe?loja=l1'), 400, 'franqueado de outra loja não acha a loja');
  for (const nome of ['chefe', 'dono', 'ger_notas']) assert.strictEqual(await status(nome, '/api/nfe?loja=l1'), 200, nome);
  // devolução: sem Notas nem Preços, nada
  const d = novaDevolucao(9001);
  for (const nome of ['ger_sem', 'vend']) {
    assert.strictEqual(await status(nome, '/api/devolucoes?loja=l1'), 403, nome);
    assert.strictEqual(await status(nome, `/api/devolucoes/${d.id}/nfe`, corpo('POST', { loja: 'l1', simular: true })), 403, nome);
  }
});

test('NFE-02: gerente só com a tela Preços não manda o robô gravar nem emitir a NF-e de devolução', async () => {
  const d = novaDevolucao(9002);
  const antes = noColetor.length;
  assert.strictEqual(await status('ger_precos', `/api/devolucoes/${d.id}/nfe`, corpo('POST', { loja: 'l1', simular: true })), 403);
  assert.strictEqual(noColetor.length, antes, 'nada foi para o coletor');
});

// =============================================== NFE-03 / NFE-04 / NFE-12 ===============================================
test('NFE-03: teste, resultado do robô, emitir e NF-e autorizada vão para a auditoria; NFE-04: emitir de novo → 409; NFE-12: pede o XML do dia', async () => {
  const r1 = await pedir('ger_notas', '/api/nfe/rascunho', corpo('POST', { ...RASCUNHO, simular: true }));
  assert.strictEqual(r1.status, 200);
  const t = (await r1.json()).rascunho;
  const pedido = noColetor.filter((x) => x.url === '/nfe/l1').pop();
  assert.deepStrictEqual(JSON.parse(pedido.corpo), { id: t.id, acao: 'rascunho' });
  assert.ok(aud().some((a) => a.por === 'ger_notas' && /pediu teste de NF-e no AppNext/.test(a.acao)), 'teste auditado');
  gravarResultado(t.id, { ok: true, simulado: true, nota: { total: 20 } });
  assert.strictEqual(await status('ger_notas', '/api/nfe?loja=l1'), 200);
  assert.ok(aud().some((a) => /robô testou uma NF-e/.test(a.acao)), 'resultado do teste auditado');
  const e1 = await pedir('ger_notas', '/api/nfe/emitir', corpo('POST', { loja: 'l1', id: t.id }));
  assert.strictEqual(e1.status, 200);
  const emi = (await e1.json()).rascunho;
  assert.ok(aud().some((a) => /mandou EMITIR NF-e de venda/.test(a.acao) && a.detalhe.total === 20), 'emitir auditado com o total do teste');
  assert.strictEqual(await status('ger_notas', '/api/nfe/emitir', corpo('POST', { loja: 'l1', id: t.id })), 409, 'NFE-04: a mesma nota de novo');
  // o robô devolve a nota autorizada: auditoria + pedido do XML do dia ao coletor (NFE-12)
  const antes = noColetor.length;
  gravarResultado(emi.id, { ok: true, emitida: true, nota: { total: 20 }, nfe: { numero: 77, serie: 1, chave: '5'.repeat(44), protocolo: '1' } });
  assert.strictEqual(await status('ger_notas', '/api/nfe?loja=l1'), 200);
  assert.ok(aud().some((a) => /robô emitiu NF-e \(autorizada pela SEFAZ\)/.test(a.acao)));
  const hist = noColetor.slice(antes).find((x) => x.url === '/historico/l1');
  assert.ok(hist, 'pediu a importação ao coletor');
  assert.strictEqual(JSON.parse(hist.corpo).tipo, 'xml', 'só o XML');
  const reg = rascunhos().find((x) => x.id === emi.id);
  assert.strictEqual(reg.estado, 'autorizada');
  assert.strictEqual(reg.xml, 'pedido');
});

test('NFE-01: NF-e de venda só é emitida a partir de um teste com o total conferido', async () => {
  const r = await pedir('dono', '/api/nfe/rascunho', corpo('POST', { ...RASCUNHO, simular: true }));
  const t = (await r.json()).rascunho;
  gravarResultado(t.id, { ok: true, simulado: true, nota: {} }); // o robô não informou o total
  await pedir('dono', '/api/nfe?loja=l1');
  assert.strictEqual(rascunhos().find((x) => x.id === t.id).estado, 'teste');
  const e = await pedir('dono', '/api/nfe/emitir', corpo('POST', { loja: 'l1', id: t.id }));
  assert.strictEqual(e.status, 400, 'sem o total do teste não emite');
});

test('NFE-03: devolução — pedido do teste auditado; o resultado do robô e o reenvio do e-mail também', async () => {
  const d = novaDevolucao(9003);
  assert.strictEqual(await status('dono', `/api/devolucoes/${d.id}/nfe`, corpo('POST', { loja: 'l1', simular: true })), 200);
  assert.ok(aud().some((a) => a.por === 'dono' && /pediu teste da NF-e de devolução/.test(a.acao)), 'pedido auditado (isto já funciona)');
  gravarResultado(d.id, { ok: true, simulado: true, nota: { total: 10 } });
  const j = await (await pedir('dono', '/api/devolucoes?loja=l1')).json();
  assert.strictEqual(j.devolucoes.find((x) => x.id === d.id).nfe.estado, 'teste');
  assert.ok(aud().some((a) => /robô/.test(a.acao) && /devolução/.test(a.acao)), 'resultado do robô na devolução auditado');
  assert.strictEqual(await status('dono', `/api/devolucoes/${d.id}/reenviar`, corpo('POST', { loja: 'l1' })), 200);
  assert.ok(aud().some((a) => /reenvi/.test(a.acao)), 'reenvio auditado');
});

test('NFE-01/NFE-DEV-02: devolução emite direto (o robô confere o valor dos produtos da nota); com teste recente, confere também o total do teste', async () => {
  // direto, sem teste: o robô recebe o valor dos produtos pela nota (1 × R$ 10) e nenhum total de teste
  const d0 = novaDevolucao(9014);
  assert.strictEqual(await status('dono', `/api/devolucoes/${d0.id}/nfe`, corpo('POST', { loja: 'l1', emitir: true })), 200);
  const a0 = JSON.parse(fs.readFileSync(path.join(envio(), d0.id + '.json'), 'utf8'));
  assert.deepEqual([a0.emitir, a0.totalTeste, a0.produtosEsperados], [true, null, 10]);
  const d = novaDevolucao(9004);
  DEV.atualizar('l1', d.id, (x) => { x.nfe = { estado: 'teste', em: new Date(Date.now() - 3 * 3600e3).toISOString(), fim: new Date(Date.now() - 3 * 3600e3).toISOString(), total: 10 }; });
  assert.strictEqual(await status('dono', `/api/devolucoes/${d.id}/nfe`, corpo('POST', { loja: 'l1', emitir: true })), 200, 'teste velho não impede: vale a conferência do valor dos produtos');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(envio(), d.id + '.json'), 'utf8')).totalTeste, null, 'teste de 3 h atrás não manda total');
  DEV.atualizar('l1', d.id, (x) => { x.nfe = { estado: 'teste', em: new Date().toISOString(), fim: new Date().toISOString(), total: 10 }; });
  assert.strictEqual(await status('dono', `/api/devolucoes/${d.id}/nfe`, corpo('POST', { loja: 'l1', emitir: true })), 200);
  const arq = JSON.parse(fs.readFileSync(path.join(envio(), d.id + '.json'), 'utf8'));
  assert.strictEqual(arq.emitir, true);
  assert.strictEqual(arq.totalTeste, 10, 'o robô recebe o total do teste para conferir');
  assert.ok(aud().some((a) => /mandou EMITIR a NF-e de devolução/.test(a.acao) && a.detalhe.total === 10));
  assert.strictEqual(await status('dono', `/api/devolucoes/${d.id}/nfe`, corpo('POST', { loja: 'l1', emitir: true })), 409, 'NFE-04: já na fila');
});

// =============================================== NFE-05 ===============================================
test('NFE-05: sem coletor ligado, as rotas da NF-e respondem erro e nada fica "na fila"', async () => {
  fs.mkdirSync(path.join(tmp2, 'l1', 'nfe', 'envio'), { recursive: true });
  fs.copyFileSync(path.join(envio(), 'cadastros.resultado.json'), path.join(tmp2, 'l1', 'nfe', 'envio', 'cadastros.resultado.json'));
  for (const [rota, b] of [['rascunho', RASCUNHO], ['emitir', { loja: 'l1', id: 'x' }], ['parceiro', { loja: 'l1' }], ['cadastros', { loja: 'l1' }]]) {
    const r = await pedir2('dono', '/api/nfe/' + rota, corpo('POST', b));
    assert.strictEqual(r.status, 400, rota);
    assert.match((await r.json()).erro, /coletor não está ligado/, rota);
  }
  assert.deepStrictEqual(rascunhos(tmp2), [], 'nenhum pedido registrado');
  const j = await (await pedir2('dono', '/api/nfe?loja=l1')).json();
  assert.strictEqual(j.podeRobo, false, 'a tela sabe que não há robô');
  const r = await pedir2('dono', '/api/admin/lojas/l1/extrato', corpo('POST', { desde: '2025-06-01' }));
  assert.strictEqual(r.status, 400, 'extrato também');
});

test('NFE-05: devolução sem coletor responde erro de verdade (400 "o coletor não está ligado"), nunca "ok" nem "na fila"', async () => {
  // a devolução é gravada pelo módulo na pasta do servidor 2 (o módulo deste processo grava na do servidor 1: copiamos)
  const d = novaDevolucao(9005);
  const de = path.join(tmp, 'l1', 'devolucoes'), para = path.join(tmp2, 'l1', 'devolucoes');
  fs.cpSync(de, para, { recursive: true });
  const r = await pedir2('dono', `/api/devolucoes/${d.id}/nfe`, corpo('POST', { loja: 'l1', simular: true }));
  assert.strictEqual(r.status, 400, 'erro de verdade, como na NF-e de venda');
  assert.match((await r.json()).erro, /coletor não está ligado/);
  for (const b of [{ emitir: true }]) assert.strictEqual((await pedir2('dono', `/api/devolucoes/${d.id}/nfe`, corpo('POST', { loja: 'l1', ...b }))).status, 400, 'emitir também');
  const lida = JSON.parse(fs.readFileSync(path.join(para, d.id, 'devolucao.json'), 'utf8'));
  assert.ok(!lida.nfe || lida.nfe.estado !== 'na_fila', 'nada fica "na fila"');
  assert.ok(!fs.existsSync(path.join(tmp2, 'l1', 'nfe', 'envio', d.id + '.json')), 'nenhum pedido para o robô');
});

// =============================================== NFE-08 ===============================================
test('NFE-08: na apresentação nada vai para o robô — as rotas /api/demo da NF-e e da devolução não chegam ao coletor', async () => {
  const antes = noColetor.length;
  for (const u of ['/api/demo/nfe/rascunho', '/api/demo/nfe/emitir', '/api/demo/nfe/parceiro', '/api/demo/nfe/cadastros', '/api/demo/devolucoes', '/api/demo/devolucoes/x/nfe']) {
    const r = await fetch(BASE + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loja: 'demo-centro', simular: true }) });
    assert.ok(r.status >= 400, `${u} → ${r.status}`);
  }
  assert.strictEqual(noColetor.length, antes);
});

test('NFE-08: o navegador da apresentação barra todo POST fora de /api/demo (o pedido nem sai)', async () => {
  const saiu = [];
  const ctx = vm.createContext({ console, location: { pathname: '/apresentacao', hash: '' }, Response, Promise, JSON, URL });
  ctx.window = ctx; ctx.fetch = (url, opt) => { saiu.push([url, (opt && opt.method) || 'GET']); return Promise.resolve(new Response('{}')); };
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'public/js/core.js'), 'utf8'), ctx, { filename: 'core.js' });
  for (const u of ['/api/nfe/emitir', '/api/nfe/rascunho', '/api/devolucoes/abc/nfe']) {
    const r = await ctx.window.fetch(u, { method: 'POST', body: '{}' });
    assert.strictEqual(r.status, 403, u);
  }
  assert.deepStrictEqual(saiu, [], 'nenhum POST saiu do navegador');
  await ctx.window.fetch('/api/nfe?loja=demo-centro');
  assert.deepStrictEqual(saiu, [['/api/demo/nfe?loja=demo-centro', 'GET']], 'leitura vai para os dados fictícios');
});

// =============================================== NFE-06 / NFE-07 / NFE-10 / COL ===============================================
const NFE_PY = () => fs.readFileSync(path.join(RAIZ, 'coletor/nextsoft_nfe.py'), 'utf8');

test('NFE-06/NFE-07: no robô da NF-e, a conferência que falha para antes de salvar e o teste (SIMULAR) para antes do clique final', () => {
  const py = NFE_PY();
  // nos três fluxos (venda, devolução e parceiro) o "parei antes" vem antes do passo que salva
  const blocos = [...py.matchAll(/if SIMULAR or pedido\.get\("simular"\):\n(\s+)log\("   TESTE: parei antes[^\n]*\n\s+gravar\(\{"ok": True, "simulado": True/g)];
  assert.strictEqual(blocos.length, 3, 'venda, devolução e parceiro param no teste e gravam "simulado"');
  for (const m of blocos) {
    const depois = py.slice(m.index, m.index + 2500);
    const salvar = depois.search(/salvarRascunho|formCadastrar|Concluir|Salvar o parceiro|step\("5\)|step\("4\)/);
    const volta = depois.indexOf('return 0');
    assert.ok(volta > 0 && (salvar < 0 || volta < salvar), 'o teste volta (return 0) antes de salvar');
  }
  // conferência que falha: erro "nada foi salvo" antes do "tudo confere"
  for (const m of py.matchAll(/raise RuntimeError\("conferência falhou, nada foi salvo: "/g)) {
    const resto = py.slice(m.index);
    assert.ok(resto.indexOf('✓ tudo confere') < resto.search(/TESTE: parei antes/), 'a conferência vem antes do teste e do salvar');
  }
  // emitir confere o total do teste (venda e devolução)
  assert.strictEqual((py.match(/pedido\.get\("totalTeste"\) is not None and abs\(r\["total"\] - float\(pedido\["totalTeste"\]\)\) > 0\.011/g) || []).length, 2);
});

test('NFE-10: o robô da NF-e aceita a ação "parceiro" que o coletor manda', () => {
  const col = fs.readFileSync(path.join(RAIZ, 'coletor/coletor.py'), 'utf8');
  assert.match(col, /acao not in \("cadastros", "rascunho", "devolucao", "parceiro"\)/, 'o coletor aceita e repassa');
  assert.match(NFE_PY(), /if ACAO not in \([^)]*"parceiro"/);
});

test('COL-07: o log do robô não mostra CPF/CNPJ completo do parceiro', () => {
  const py = NFE_PY();
  const parc = py.slice(py.indexOf('def parceiro(page'), py.indexOf('def parceiro(page') + 1200);
  assert.doesNotMatch(parc, /log\(f"[^"\n]*\{r\[['"]doc['"]\]\}/);
});

test('COL-07: o coletor não passa segredo para os robôs pelo ambiente e não escreve senha nem token no log', () => {
  const col = fs.readFileSync(path.join(RAIZ, 'coletor/coletor.py'), 'utf8');
  const filtros = col.match(/SEGREDO = re\.compile\(r"\(SECRET\|TOKEN\|PASS\|SENHA\|SMTP\|GITHUB\|KEY\)", re\.I\)\n\s+env = \{k: v for k, v in os\.environ\.items\(\) if not k\.startswith\("COLETOR_"\) and not SEGREDO\.search\(k\)\}/g) || [];
  assert.ok(filtros.length >= 5, 'cada robô roda com o ambiente sem os segredos do coletor');
  for (const m of col.matchAll(/log\(f?"([^"\n]*)"/g)) assert.doesNotMatch(m[1], /\{(TOKEN|senha|SENHA|PASS|pass)\b/, m[0]);
});

test('COL-05: o painel fala com o coletor sempre com o token; o coletor recusa token errado ou vazio; credenciais fora do Git', async (t) => {
  // tudo o que chegou no coletor de mentira veio com o token certo
  assert.ok(noColetor.length > 0);
  for (const x of noColetor) assert.strictEqual(x.cab['x-coletor-token'], TOKEN_COL, x.url);
  // o coletor (Python): compara o token em tempo constante e recusa vazio
  const src = fs.readFileSync(path.join(RAIZ, 'coletor/coletor.py'), 'utf8');
  assert.match(src, /return bool\(TOKEN\) and hmac\.compare_digest\(dado\.encode\(\), TOKEN\.encode\(\)\)/);
  assert.match(src, /def do_POST\(self\):  # noqa: N802\n\s+if not self\._autorizado\(\):\n\s+return self\._json\(401/);
  assert.match(src, /if not TOKEN:\n\s+log\("ERRO: defina COLETOR_TOKEN no \.env"\)\n\s+sys\.exit\(1\)/, 'sem token o coletor não sobe');
  if (spawnSync('python3', ['--version']).status === 0) {
    const prog = `import sys, json\nsys.path.insert(0, ${JSON.stringify(path.join(RAIZ, 'coletor'))})\nimport coletor as K\nclass F: pass\nout = []\nfor tok, dado in [('abc', 'abc'), ('abc', 'abd'), ('abc', ''), ('', '')]:\n    K.TOKEN = tok; f = F(); f.headers = {'X-Coletor-Token': dado}; out.append(K.API._autorizado(f))\nprint(json.dumps(out))`;
    const r = spawnSync('python3', ['-I', '-c', prog], { encoding: 'utf8', cwd: tmp, env: { ...process.env, COLETOR_TOKEN: 'x', COLETOR_CONFIG: path.join(tmp, 'py-cfg'), DATA_DIR: path.join(tmp, 'py-dados'), COLETOR_WORK: path.join(tmp, 'py-work') } });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.deepStrictEqual(JSON.parse(r.stdout.trim().split('\n').pop()), [true, false, false, false]);
  } else t.diagnostic('sem python3: a checagem do _autorizado ficou só pelo texto');
  // credenciais e token fora do Git
  const ign = spawnSync('git', ['check-ignore', '.env', 'config/coletor/loja1.env', 'config/lojas.json'], { cwd: RAIZ, encoding: 'utf8' });
  assert.deepStrictEqual(ign.stdout.trim().split('\n').sort(), ['.env', 'config/coletor/loja1.env', 'config/lojas.json']);
});

test('COL-06: o JSON que o robô da NF-e grava tem os campos que o painel lê (ok, simulado, emitida, concluida, erro, nota.total, nfe.*, em)', () => {
  const py = NFE_PY();
  assert.match(py, /json\.dumps\(\{\*\*res, "em": datetime\.now\(\)\.astimezone\(\)\.isoformat\(\)\}/, 'todo resultado leva "em" (o painel ignora resultado mais velho que o pedido)');
  for (const campo of ['"simulado": True', '"emitida": True', '"concluida": True', '"ok": False']) assert.ok(py.includes(campo), campo);
  assert.match(py, /"nfe": /, 'o resultado leva o bloco "nfe" da nota autorizada');
  for (const k of ['numero', 'serie', 'chave', 'protocolo']) assert.match(py, new RegExp(`(?:"${k}"|\\b${k}: )`), `nfe.${k}`);
  // e o painel lê exatamente esses nomes
  const nfe = fs.readFileSync(path.join(RAIZ, 'src/nfe.js'), 'utf8');
  assert.match(nfe, /x\.ok && x\.simulado/); assert.match(nfe, /x\.ok && x\.emitida/); assert.match(nfe, /x\.concluida/);
  assert.match(nfe, /x\.nfe\.numero, serie: x\.nfe\.serie, chave: x\.nfe\.chave, protocolo: x\.nfe\.protocolo/);
});

test('COL-03/COL-04: robôs só de leitura (AppNext e FIXE) não clicam em Salvar, Concluir, Homologar, Excluir nem chamam o que grava', () => {
  const SO_LEITURA = ['nextsoft_extrato.py', 'nextsoft_estoque.py', 'nextsoft_compras.py', 'nextsoft_caixa.py', 'nextsoft_produtos.py', 'nextsoft_xml.py', 'nextsoft_invhist.py', 'nextsoft_sessao.py', 'nextsoft_export_to_drive.py', 'fixe_export.py', 'fixe_saldos.py'];
  const PROIBIDO = /(name=re\.compile\(r?["'][^"']*(Salvar|Concluir|Homologar|Excluir|Gravar|Cancelar nota)|has_text=["'][^"']*(Salvar|Concluir|Homologar|Excluir)|salvarRascunho|formCadastrar|concluirSaida|homologar\w*\(|excluir\w*\(|method:\s*['"](PUT|DELETE)['"])/i;
  for (const f of SO_LEITURA) {
    const p = path.join(RAIZ, 'coletor', f);
    if (!fs.existsSync(p)) continue;
    const codigo = fs.readFileSync(p, 'utf8').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
    assert.doesNotMatch(codigo, PROIBIDO, f);
  }
  // o FIXE só é lido: o único POST do saldo é a consulta paginada de clientes
  const fx = fs.readFileSync(path.join(RAIZ, 'coletor/fixe_saldos.py'), 'utf8');
  assert.deepStrictEqual([...fx.matchAll(/fetch\('([^']+)', \{ method: 'POST'/g)].map((m) => m[1]), ['/bff/api/usersPaginateMulti']);
});

// =============================================== EXTRATO-01 ===============================================
test('EXTRATO-01: pedir a leitura do extrato — só admin e franqueado da loja, com X-Painel, auditado, e só leva a data ao coletor', async () => {
  for (const nome of ['ger_notas', 'ger_sem', 'vend']) assert.strictEqual(await status(nome, '/api/admin/lojas/l1/extrato', corpo('POST', { desde: '2025-06-01' })), 403, nome);
  assert.ok([403, 404].includes(await status('dono2', '/api/admin/lojas/l1/extrato', corpo('POST', { desde: '2025-06-01' }))), 'franqueado de outra loja');
  assert.ok((await pedir('dono', '/api/admin/lojas/l1/extrato', { method: 'POST', body: '{}', headers: { 'X-Painel': '' } })).status >= 400, 'sem X-Painel');
  assert.strictEqual(await status('dono', '/api/admin/lojas/l1/extrato', corpo('POST', { desde: '2099-01-01' })), 400, 'data no futuro');
  const antes = noColetor.length;
  assert.strictEqual(await status('dono', '/api/admin/lojas/l1/extrato', corpo('POST', { desde: '2025-06-01' })), 200);
  const x = noColetor.slice(antes).find((y) => y.url === '/extrato/l1');
  assert.deepStrictEqual(JSON.parse(x.corpo), { desde: '2025-06-01' });
  assert.ok(aud().some((a) => a.por === 'dono' && /pediu a leitura do extrato de estoque/.test(a.acao)));
  // o quadro (diagnóstico) também é só da gestão
  assert.strictEqual(await status('ger_notas', '/api/admin/lojas/l1/extrato'), 403);
  const j = await (await pedir('dono', '/api/admin/lojas/l1/extrato')).json();
  assert.strictEqual(j.diag, null, 'ainda sem leitura');
});

// =============================================== FRQ ===============================================
const ITENS_REAJ = [{ cod: '100', nome: 'Chá Verde Sencha', antes: 100, depois: 120 }];

test('FRQ-01: reajuste à franquia — só admin e franqueado (gerente com Notas e vendedora: 403); outra loja: 400', async () => {
  for (const nome of ['ger_notas', 'vend']) {
    assert.strictEqual(await status(nome, '/api/reajuste/para?loja=l1'), 403, nome);
    assert.strictEqual(await status(nome, '/api/reajuste/enviar', corpo('POST', { loja: 'l1', para: ['f@exemplo.com.br'], itens: ITENS_REAJ, assunto: 'x' })), 403, nome);
  }
  assert.strictEqual(await status('dono2', '/api/reajuste/para?loja=l1'), 400);
  for (const nome of ['chefe', 'dono']) assert.strictEqual(await status(nome, '/api/reajuste/para?loja=l1'), 200, nome);
  assert.strictEqual((await pedir('dono', '/api/reajuste/enviar', { method: 'POST', body: '{}', headers: { 'X-Painel': '' } })).status, 403, 'sem X-Painel');
});

test('FRQ-04: reajuste enviado fica registrado (destinatários lembrados) e auditado; o e-mail sai pelo servidor da loja', async () => {
  const n = emails.length;
  const r = await pedir('dono', '/api/reajuste/enviar', corpo('POST', { loja: 'l1', nf: '123', para: ['Compras@Franquia-Exemplo.com.br'], itens: ITENS_REAJ, assunto: 'Reajuste da NF 123', mensagem: 'Olá' }));
  assert.strictEqual(r.status, 200, await r.clone().text());
  assert.strictEqual(emails.length, n + 1, 'uma mensagem');
  assert.match(emails[emails.length - 1], /Reajuste da NF 123/);
  const cob = JSON.parse(fs.readFileSync(path.join(tmp, 'l1', 'cobrancas.json'), 'utf8'));
  assert.deepStrictEqual(cob.emails.reajuste, ['compras@franquia-exemplo.com.br']);
  assert.strictEqual(cob.enviadas[0].tipo, 'reajuste');
  assert.strictEqual(cob.enviadas[0].por, 'dono');
  const a = aud().find((x) => /reclamação de reajuste/.test(x.acao));
  assert.ok(a && a.detalhe.nf === '123' && a.detalhe.itens[0] === 'Chá Verde Sencha: 100 → 120');
  assert.deepStrictEqual((await (await pedir('dono', '/api/reajuste/para?loja=l1')).json()).para, ['compras@franquia-exemplo.com.br'], 'a próxima já vem com o destinatário');
  // sem itens ou e-mail inválido: nada sai
  assert.strictEqual(await status('dono', '/api/reajuste/enviar', corpo('POST', { loja: 'l1', para: ['nao-e-email'], itens: ITENS_REAJ, assunto: 'x' })), 400);
  assert.strictEqual(await status('dono', '/api/reajuste/enviar', corpo('POST', { loja: 'l1', para: ['a@exemplo.com.br'], itens: [], assunto: 'x' })), 400);
  assert.strictEqual(emails.length, n + 1);
});

test('FRQ-06: cobrança de devoluções — prévia para revisar, envio com um clique só de admin/franqueado, registrado e auditado', async () => {
  // uma devolução com NF-e autorizada (número 555, R$ 10) ainda não compensada vira crédito a cobrar
  const d = novaDevolucao(9006);
  DEV.atualizar('l1', d.id, (x) => { x.nfe = { estado: 'ok', em: new Date().toISOString(), fim: new Date().toISOString(), total: 10, emitida: { numero: 555, serie: 1, chave: '', protocolo: '1' } }; });
  for (const nome of ['ger_notas', 'vend']) {
    assert.strictEqual(await status(nome, '/api/conta-franquia/email/previa', corpo('POST', { loja: 'l1', tipo: 'devolucoes' })), 403, nome);
    assert.strictEqual(await status(nome, '/api/conta-franquia/email/enviar', corpo('POST', { loja: 'l1', tipo: 'devolucoes', para: ['f@exemplo.com.br'] })), 403, nome);
  }
  const pv = await pedir('dono', '/api/conta-franquia/email/previa', corpo('POST', { loja: 'l1', tipo: 'devolucoes', ids: ['dev-' + d.id] }));
  assert.strictEqual(pv.status, 200);
  const p = await pv.json();
  assert.ok(p.itens.includes('dev-' + d.id), 'a devolução está na prévia');
  assert.ok(p.assunto && p.mensagem, 'assunto e mensagem para revisar');
  const n = emails.length;
  assert.strictEqual((await pedir('dono', '/api/conta-franquia/email/enviar', { method: 'POST', body: JSON.stringify({ loja: 'l1', tipo: 'devolucoes', para: ['f@exemplo.com.br'] }), headers: { 'X-Painel': '' } })).status, 403, 'sem X-Painel');
  assert.strictEqual(emails.length, n, 'a prévia e o pedido recusado não mandam nada');
  const r = await pedir('dono', '/api/conta-franquia/email/enviar', corpo('POST', { loja: 'l1', tipo: 'devolucoes', para: ['f@exemplo.com.br'], ids: ['dev-' + d.id], assunto: 'Cobrança revisada' }));
  assert.strictEqual(r.status, 200, await r.clone().text());
  assert.strictEqual(emails.length, n + 1);
  assert.match(emails[emails.length - 1], /Cobran/);
  const j = await r.json();
  assert.strictEqual(j.historico[0].tipo, 'devolucoes');
  assert.deepStrictEqual(j.historico[0].itens, ['dev-' + d.id]);
  assert.ok(aud().some((a) => a.por === 'dono' && /enviou cobrança à franquia \(devoluções\)$/.test(a.acao) && a.detalhe.total === 10));
});

test('FRQ-07: envio automático — no dia e horário, uma vez por mês e por tipo (ligado separadamente)', () => {
  const COB = require('../../src/cobranca');
  assert.strictEqual(COB.devidoAgora('l3', 'devolucoes', '2026-12-05T10:00'), false, 'desligado: nunca');
  assert.ok(COB.salvarAuto('l3', { devolucoes: true, dia: 5, hora: '09:00' }).ok);
  assert.match(COB.salvarAuto('l3', { dia: 29 }).erro, /entre 1 e 28/);
  assert.match(COB.salvarAuto('l3', { hora: '25:00' }).erro, /Horário/);
  assert.strictEqual(COB.devidoAgora('l3', 'devolucoes', '2026-12-05T08:59'), false, 'antes da hora');
  assert.strictEqual(COB.devidoAgora('l3', 'devolucoes', '2026-12-05T09:00'), true);
  assert.strictEqual(COB.devidoAgora('l3', 'fidelidade', '2026-12-05T09:00'), false, 'o outro tipo continua desligado');
  COB.marcarAuto('l3', 'devolucoes', '2026-12', { ok: true, itens: 1, total: 10 });
  assert.strictEqual(COB.devidoAgora('l3', 'devolucoes', '2026-12-05T15:00'), false, 'uma vez por mês');
  assert.strictEqual(COB.devidoAgora('l3', 'devolucoes', '2027-01-05T09:30'), true, 'no mês seguinte, de novo');
});

test('FRQ-07: servidor fora do ar no dia do envio — a cobrança sai quando ele volta, ainda no mesmo mês', () => {
  const COB = require('../../src/cobranca');
  COB.salvarAuto('l3', { fidelidade: true, dia: 5, hora: '09:00' });
  assert.strictEqual(COB.devidoAgora('l3', 'fidelidade', '2026-12-06T08:00'), true);
});

test('FRQ-07: depois de uma falha de envio, tenta de novo no mesmo mês', () => {
  const COB = require('../../src/cobranca');
  COB.salvarAuto('l3', { devolucoes: true, dia: 7, hora: '09:00' });
  COB.marcarAuto('l3', 'devolucoes', '2027-02', { ok: false, erro: 'O e-mail não saiu: timeout' });
  assert.strictEqual(COB.devidoAgora('l3', 'devolucoes', '2027-02-07T10:00'), true);
});

test('FRQ-09: desconto nos royalties e ações da conta com a franquia exigem X-Painel e vão para a auditoria', async () => {
  const semCab = { headers: { 'X-Painel': '' } };
  assert.strictEqual((await pedir('dono', '/api/conta-franquia/royalties', { method: 'POST', body: JSON.stringify({ loja: 'l1', ref: '2026-10', valor: '50,00' }), ...semCab })).status, 403);
  assert.strictEqual((await pedir('dono', '/api/conta-franquia/acao', { method: 'POST', body: JSON.stringify({ loja: 'l1', tipo: 'ignorar', nota: 'n1' }), ...semCab })).status, 403);
  assert.strictEqual(await status('ger_sem', '/api/conta-franquia/royalties', corpo('POST', { loja: 'l1', ref: '2026-10', valor: '50,00' })), 403, 'sem a tela Notas fiscais');
  const r = await pedir('ger_notas', '/api/conta-franquia/royalties', corpo('POST', { loja: 'l1', ref: '2026-10', valor: '1.234,56' }));
  assert.strictEqual(r.status, 200);
  assert.ok(aud().some((a) => a.por === 'ger_notas' && /lançou desconto nos royalties/.test(a.acao) && a.detalhe.ref === '2026-10'));
  assert.strictEqual(await status('ger_notas', '/api/conta-franquia/royalties', corpo('POST', { loja: 'l1', ref: '10/2026', valor: '50' })), 400, 'mês inválido');
  assert.strictEqual(await status('ger_notas', '/api/conta-franquia/acao', corpo('POST', { loja: 'l1', tipo: 'ignorar', nota: 'n1' })), 200);
  assert.ok(aud().some((a) => /conta com a franquia: ignorar/.test(a.acao) && a.detalhe.nota === 'n1'));
});

test('FRQ-12: salvar a cobrança automática grava os destinatários com a loja no corpo ou no endereço (só admin e franqueado)', async () => {
  assert.strictEqual(await status('ger_notas', '/api/conta-franquia/auto', corpo('PUT', { loja: 'l1', devolucoes: true })), 403);
  assert.strictEqual(await status('dono', '/api/conta-franquia/auto', corpo('PUT', { loja: 'l1', devolucoes: true, dia: 10, hora: '08:30', para: { devolucoes: ['A@exemplo.com.br'] } })), 200);
  let j = await (await pedir('dono', '/api/conta-franquia/auto?loja=l1')).json();
  assert.deepStrictEqual(j.para.devolucoes, ['a@exemplo.com.br']);
  assert.strictEqual(j.dia, 10);
  assert.strictEqual(await status('dono', '/api/conta-franquia/auto?loja=l1', corpo('PUT', { fidelidade: true, para: { fidelidade: ['b@exemplo.com.br'] } })), 200, 'loja só no endereço');
  j = await (await pedir('dono', '/api/conta-franquia/auto?loja=l1')).json();
  assert.deepStrictEqual(j.para.fidelidade, ['b@exemplo.com.br']);
  assert.strictEqual(j.fidelidade, true);
  assert.strictEqual(await status('dono', '/api/conta-franquia/auto', corpo('PUT', { loja: 'l1', para: { devolucoes: ['ruim'] } })), 400, 'e-mail inválido não grava');
  assert.ok(aud().some((a) => /configurou a cobrança automática/.test(a.acao)));
  void esperar;
});

test('NFE-XML-02: "Buscar notas de hoje no AppNext" pede ao coletor só o XML do dia (quem tem Notas fiscais), auditado', async () => {
  const antes = noColetor.length;
  const r = await pedir('ger_notas', '/api/nfe/buscar-xml?loja=l1', corpo('POST', {}));
  assert.strictEqual(r.status, 200);
  const hist = noColetor.slice(antes).find((x) => x.url === '/historico/l1');
  assert.ok(hist, 'pediu ao coletor');
  const b = JSON.parse(hist.corpo);
  assert.strictEqual(b.tipo, 'xml', 'só o XML');
  assert.strictEqual(b.partes[0].de, (await r.json()).dia);
  assert.ok(aud().some((a) => a.por === 'ger_notas' && /pediu ao coletor as NF-e do dia/.test(a.acao)));
  // dia antigo demais, sem a tela Notas fiscais e sem X-Painel: recusa e nada vai para o coletor
  const n = noColetor.length;
  assert.strictEqual(await status('ger_notas', '/api/nfe/buscar-xml?loja=l1', corpo('POST', { dia: '2020-01-01' })), 400);
  assert.strictEqual(await status('ger_precos', '/api/nfe/buscar-xml?loja=l1', corpo('POST', {})), 403);
  assert.strictEqual(await status('vend', '/api/nfe/buscar-xml?loja=l1', corpo('POST', {})), 403);
  assert.strictEqual(noColetor.length, n);
});
