// Regras de PERFIS (PERF-*) e SEGURANÇA (SEG-*) que na matriz (docs/rastreabilidade.md) estavam com teste parcial ou sem
// teste. Sobe o painel de verdade (dados temporários: vendas fictícias da apresentação, um cupom com CPF, um resgate da
// fidelidade, estoque com custo, coletor de mentira, IA simulada) com um usuário de cada perfil e confere pelo que o
// servidor responde. Nada de segredo real: senhas, chaves e CPFs abaixo são de mentira (CPFs válidos de exemplo).
// Testes marcados { todo: 'BUG: …' } mostram o comportamento CERTO que o painel ainda não tem (achados da matriz).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { spawn, execFileSync } = require('child_process');

const RAIZ = path.join(__dirname, '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perfseg2-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const PORTA = require('./_porta')(7200, 100); // faixa só deste arquivo (7200–7299); coletor de mentira em listen(0)
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-teste-123';
const CHAVE_IA = 'sk-ant-api03-' + 'q'.repeat(40) + 'QQ77';
// dados de cliente de mentira (CPFs válidos de exemplo, nomes inventados)
const CPF_CUPOM = '39053344705', NOME_CUPOM = 'MARIA CUPOM TESTE';
const CPF_FID = '52998224725', NOME_FID = 'JOANA FIDELIDADE TESTE';
const MARCA_L2 = 'MARCAL2ZQ'; // aparece só nos dados da loja l2 (franqueado de l1 nunca pode receber)
// 3 casas: nunca coincide com um valor de venda (R$ 123,45 apareceu numa venda fictícia de 02/12/2026 e o PERF-04 acusou vazamento sem haver)
const CUSTO = 123.457;
const ORC_ID = 'abcdefabcdef', ESP_ID = 'eeeeeeeeeeee';

let srv, col, colegas = [], euVend = '';
const cookies = {};
let ipSeq = 20;
const proximoIp = () => `198.51.100.${ipSeq++ % 250}`;
const pedir = (nome, url, opt = {}) => fetch(BASE + url, { redirect: 'manual', ...opt, headers: { Cookie: cookies[nome] || '', 'X-Painel': '1', 'Content-Type': 'application/json', 'Accept-Encoding': 'identity', ...(opt.headers || {}) } });
const status = async (nome, url, opt) => (await pedir(nome, url, opt)).status;
const texto = async (nome, url, opt) => (await pedir(nome, url, opt)).text();
const corpo = (method, b) => ({ method, body: JSON.stringify(b || {}) });
const semX = (nome, url, opt = {}) => fetch(BASE + url, { redirect: 'manual', ...opt, headers: { Cookie: cookies[nome] || '', 'Content-Type': 'application/json', ...(opt.headers || {}) } });
const lerAud = () => { try { return fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const lerCfg = () => JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
/** muda o lojas.json como o admin faria por fora e espera o servidor reler (ele confere a data do arquivo a cada 400 ms) */
async function mudarCfg(fn) { const c = lerCfg(); fn(c); fs.writeFileSync(CONFIG_FILE, JSON.stringify(c)); await espera(700); }

async function entrar(nome, senha = SENHA) {
  const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': proximoIp() }, body: new URLSearchParams({ usuario: nome, senha }).toString() });
  const sc = r.headers.get('set-cookie') || '';
  const c = sc.split(';')[0];
  return { r, sc, cookie: c.startsWith('ts_sess=') ? c : null, para: r.headers.get('location') || '' };
}

const USUARIOS = ['chefe', 'dono', 'dono2', 'ger_min', 'ger_notas', 'ger_cli', 'ger_pedido', 'ger_com', 'ger_inv', 'ger_conta', 'ger_dre', 'vend', 'vend2', 'muda', 'sai'];

before(async () => {
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
  const C = require('../../src/config');
  const B = require('../../src/base');
  const D = require('../../src/demo');
  // vendas fictícias da apresentação: l1 inteira; l2 com a marca no nome dos produtos
  const partes = D.partes();
  const vendas = partes[0].vendas;
  // as vendedoras dos últimos 30 dias (no dia 1º o mês da última venda tem só uma vendedora e o teste ficava sem colegas)
  const ult = vendas[vendas.length - 1].data, desde = new Date(Date.parse(ult + 'T12:00:00Z') - 30 * 864e5).toISOString().slice(0, 10), conta = new Map();
  for (const v of vendas) if (v.data >= desde && v.vendedor && !/SEM VENDEDOR/i.test(v.vendedor)) conta.set(v.vendedor, (conta.get(v.vendedor) || 0) + 1);
  const vendedoras = [...conta].sort((a, b) => b[1] - a[1]).map(([n]) => n);
  euVend = vendedoras[0]; colegas = vendedoras.slice(1);
  B.substituirTudo('l1', vendas, { origem: 'teste' });
  B.substituirTudo('l2', partes[1].vendas.slice(-3000).map((v) => ({ ...v, descricao: `${MARCA_L2} ${v.descricao}` })), { origem: 'teste' });
  // estoque com custo nas duas lojas (a de l2 com a marca)
  for (const [id, desc] of [['l1', 'CHA VERDE TESTE'], ['l2', `CHA ${MARCA_L2}`]]) {
    const p = path.join(C.pastaLoja(id), 'estoque');
    fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(path.join(p, 'atual.json'), JSON.stringify({ em: new Date().toISOString(), itens: [{ cod: '101', desc, un: 'KG', qtd: 2, custo: CUSTO }] }));
  }
  // cupom com CPF (base de XML do coletor) e resgate da fidelidade (logs do FIXE) na l1
  const hoje = C.diaSP();
  fs.mkdirSync(path.join(C.pastaLoja('l1'), 'base'), { recursive: true });
  fs.writeFileSync(path.join(C.pastaLoja('l1'), 'base', 'xml.json.gz'), zlib.gzipSync(JSON.stringify({ notas: { k1: { c: '999001', d: hoje, m: '65', cpf: CPF_CUPOM, n: NOME_CUPOM } }, importacoes: [{ de: hoje, ate: hoje }] })));
  fs.mkdirSync(path.join(C.pastaLoja('l1'), 'fixe'), { recursive: true });
  fs.writeFileSync(path.join(C.pastaLoja('l1'), 'fixe', 'eventos.json.gz'), zlib.gzipSync(JSON.stringify({ em: new Date().toISOString(), eventos: [{ tipo: 'resgate', data: hoje, min: 600, cpf: CPF_FID, nome: NOME_FID, pontos: 100, produtos: ['CHA VERDE TESTE 50G'] }] })));
  // Lista de espera com um pedido anotado pela colega (o nome dela e o login dela)
  fs.writeFileSync(path.join(C.pastaLoja('l1'), 'espera.json'), JSON.stringify({ pedidos: [{ id: ESP_ID, criadoEm: new Date().toISOString(), por: 'vend2', vendedora: vendedoras[1], cliente: { cpf: CPF_CUPOM, nome: NOME_CUPOM, celular: '62999990000' }, itens: [{ desc: 'CHA VERDE TESTE', cod: '101' }], st: 'esperando' }] }));
  // orçamento gravado (para conferir a auditoria da exclusão)
  fs.mkdirSync(path.join(C.pastaLoja('l1'), 'orcamentos'), { recursive: true });
  fs.writeFileSync(path.join(C.pastaLoja('l1'), 'orcamentos', ORC_ID + '.json'), JSON.stringify({ id: ORC_ID, numero: 7, situacao: 'rascunho', criadoEm: new Date().toISOString(), por: 'dono', cliente: { empresa: 'Empresa Teste' }, itens: [] }));

  const senha = await C.hashSenhaAsync(SENHA);
  const u = (perfil, lojas, extra) => ({ senha, perfil, lojas, ativo: true, ...extra });
  const g = (telas, extra) => u('gerente', ['l1'], { telas, telasV: 8, ...extra });
  const ontem = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um' }, { id: 'l2', nome: `Loja ${MARCA_L2}` }],
    usuarios: {
      chefe: u('admin', ['*']),
      dono: u('franqueado', ['l1']),
      dono2: u('franqueado', ['l2']),
      ger_min: g(['resumo']),
      ger_notas: g(['resumo', 'notas']),
      ger_cli: g(['resumo', 'clientes']),
      ger_pedido: g(['resumo', 'pedido']),
      ger_com: g(['resumo', 'comissionamento']),
      ger_inv: g(['resumo', 'inventario', 'estoque', 'validade', 'site']),
      ger_conta: g(['resumo', 'inventario']), // INV-CUSTO-01: conta, mas não vê custo
      ger_dre: g(['resumo', 'dre']),
      vend: u('vendedor', ['l1'], { vendedor: euVend }),
      vend2: u('vendedor', ['l1'], { vendedor: vendedoras[1] }),
      muda: g(['resumo']),
      sai: g(['resumo']),
      // PERF-01: estes nunca entram
      inativo: u('gerente', ['l1'], { ativo: false, telas: ['resumo'], telasV: 8 }),
      vencido: g(['resumo'], { acessoAte: ontem }),
      franq_vencido: u('franqueado', ['l1'], { acessoAte: ontem }), // PLANO-FIM-01
      semloja: u('gerente', ['nao-existe'], { telas: ['resumo'], telasV: 8 }),
      // SEG-06: senha antiga em texto puro vira scrypt no primeiro login
      antigo: g(['resumo'], { senha: 'plain$' + SENHA }),
    },
  }));
  // coletor de mentira: loja configurada, aceita tudo
  col = http.createServer((req, res) => {
    let b = '';
    req.on('data', (x) => { b += x; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(req.url.startsWith('/status/') ? { configurada: true, horarios: [], estado: 'parado' } : { ok: true }));
    });
  });
  await new Promise((ok) => col.listen(0, '127.0.0.1', ok));
  srv = spawn(process.execPath, ['server.js'], { cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-perfis-seguranca2', NODE_ENV: 'test', IA_FALSO: '1', UPLOAD_TOKEN: '',
      COOKIE_SECURE: 'true', PAINEL_AMBIENTE: '', COLETOR_URL: `http://127.0.0.1:${col.address().port}`, COLETOR_TOKEN: 'token-coletor-de-teste', GITHUB_TOKEN: '' } });
  await require('./_subir')(srv, BASE);
  for (const nome of USUARIOS) {
    const { cookie } = await entrar(nome);
    assert.ok(cookie, `login de ${nome}`);
    cookies[nome] = cookie;
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  if (col) await new Promise((ok) => col.close(ok));
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

// ================================================================ PERF ================================================================
test('PERF-01: inativo, fora do prazo ou sem loja não entra; o perfil vem do cadastro, nunca do pedido', async () => {
  // PLANO-FIM-01: o franqueado fora do prazo vê "plano encerrado, fale com o desenvolvedor"; os outros perfis, "acesso terminou"
  for (const [nome, motivo] of [['inativo', /e=1/], ['vencido', /e=expirou/], ['franq_vencido', /e=plano&ate=\d{4}-\d{2}-\d{2}/], ['semloja', /e=1/], ['ninguem', /e=1/]]) {
    const x = await entrar(nome);
    assert.strictEqual(x.cookie, null, `${nome} ganhou sessão`);
    assert.match(x.para, motivo, `${nome}: para onde voltou (${x.para})`);
  }
  // quem estava dentro e foi desativado (ou passou do prazo) cai na próxima chamada
  assert.strictEqual(await status('sai', '/api/eu'), 200);
  await mudarCfg((c) => { c.usuarios.sai.ativo = false; });
  assert.strictEqual(await status('sai', '/api/eu'), 401, 'desativado continua dentro');
  await mudarCfg((c) => { c.usuarios.sai.ativo = true; c.usuarios.sai.acessoAte = '2020-01-01'; });
  assert.strictEqual(await status('sai', '/api/eu'), 401, 'fora do prazo continua dentro');
  await mudarCfg((c) => { c.usuarios.sai.lojas = []; delete c.usuarios.sai.acessoAte; });
  assert.strictEqual(await status('sai', '/api/eu'), 401, 'sem loja continua dentro');
  // o perfil é o do cadastro: cabeçalho ou parâmetro dizendo "admin" não muda nada
  assert.strictEqual(await status('muda', '/api/admin/estado?perfil=admin', { headers: { 'X-Perfil': 'admin' } }), 403);
  assert.strictEqual((await (await pedir('muda', '/api/eu')).json()).perfil, 'gerente');
  await mudarCfg((c) => { c.usuarios.muda.perfil = 'vendedor'; c.usuarios.muda.vendedor = euVend; delete c.usuarios.muda.telas; });
  const eu = await pedir('muda', '/api/eu');
  // mudar o perfil no cadastro vale na hora (ou derruba a sessão): nunca continua gerente
  if (eu.status === 200) assert.strictEqual((await eu.json()).perfil, 'vendedor');
  else assert.strictEqual(eu.status, 401);
});

test('PERF-03: franqueado de uma loja não recebe nada da loja dos outros em nenhuma leitura (varredura das rotas GET)', async () => {
  const fontes = [
    ['server.js', ''], ['src/admin-api.js', '/api/admin'], ['src/zap-api.js', ''], ['src/push-api.js', '/api/push'], ['src/errostela.js', '/api/erros-tela'],
  ];
  const rotas = new Set();
  for (const [arq, pre] of fontes) {
    const s = fs.readFileSync(path.join(RAIZ, arq), 'utf8');
    for (const m of s.matchAll(/\b(?:app|r)\.get\(\s*'([^']+)'/g)) {
      const p = (pre && !m[1].startsWith('/api') ? pre + (m[1] === '/' ? '' : m[1]) : m[1]);
      if (!p.startsWith('/api/') || p.startsWith('/api/demo') || p.startsWith('/api/pedido-site')) continue;
      rotas.add(p.replace(/:id\b|:loja\b/g, 'l2').replace(/:[a-z]+/gi, 'x'));
    }
  }
  assert.ok(rotas.size > 60, `poucas rotas lidas (${rotas.size})`);
  const vazou = [];
  let respostas = 0;
  for (const r of rotas) {
    for (const q of ['loja=l2', 'loja=todas']) {
      const url = r + (r.includes('?') ? '&' : '?') + q + '&ym=2026-11&id=x&q=chax&dia=2026-11-01';
      const res = await pedir('dono', url);
      const t = await res.text();
      if (res.status === 200) respostas++;
      if (res.status === 200 && t.includes(MARCA_L2)) vazou.push(`${url} (${res.status})`);
    }
  }
  assert.deepStrictEqual(vazou, [], 'rotas que entregaram dado da loja l2 ao franqueado de l1');
  assert.ok(respostas > 30, `a varredura quase não teve resposta 200 (${respostas}): o teste não está olhando nada`);
  // controle: o franqueado de l2 recebe a marca (os dados de l2 existem)
  assert.ok((await texto('dono2', '/api/dados?loja=l2')).includes(MARCA_L2), 'controle: dados de l2');
});

test('PERF-04: vendedora nunca recebe custo nem margem — rotas de custo dão 403 e as dela vêm sem custo', async () => {
  for (const url of ['/api/estoque?loja=l1', '/api/estoque/notas?loja=l1', '/api/perdas?loja=l1', '/api/apagar?loja=l1', '/api/pedido?loja=l1',
    '/api/orcamentos?loja=l1', '/api/conta-franquia?loja=l1', '/api/resultado/descontos-royalties?loja=l1&ym=2026-11', '/api/site?loja=l1']) {
    assert.strictEqual(await status('vend', url), 403, url);
  }
  const dados = await texto('vend', '/api/dados?loja=l1');
  assert.ok(dados.length > 1000);
  assert.ok(!dados.includes(String(CUSTO)) && !/"(custo|margem|lucro)[A-Za-z]*"\s*:\s*-?\d/i.test(dados), 'custo/margem em /api/dados da vendedora');
  for (const url of ['/api/validade?loja=l1', '/api/inventario?loja=l1', '/api/inventario/itens?loja=l1&q=cha', '/api/sugestoes?loja=l1', '/api/meta-hoje?loja=l1']) {
    const r = await pedir('vend', url);
    assert.strictEqual(r.status, 200, url);
    assert.ok(!(await r.text()).includes(String(CUSTO)), `custo em ${url}`);
  }
  // controle: quem tem tela de custo recebe
  assert.ok((await texto('ger_inv', '/api/estoque?loja=l1')).includes(String(CUSTO)));
});

test('PERF-06: vendedora não recebe dados de clientes em /api/dados (CPF, nome e celular ficam fora do pacote)', async () => {
  const d = await texto('dono', '/api/dados?loja=l1');
  assert.ok(d.includes(CPF_CUPOM) && d.includes(NOME_CUPOM), 'controle: o franqueado recebe o cliente');
  for (const quem of ['vend', 'vend2']) {
    const t = await texto(quem, '/api/dados?loja=l1');
    assert.ok(!t.includes(CPF_CUPOM) && !t.includes(NOME_CUPOM), `${quem}: cliente no pacote`);
    assert.ok(!t.includes(CPF_FID) && !t.includes(NOME_FID), `${quem}: fidelidade no pacote`);
  }
  assert.strictEqual(await status('vend', '/api/clientes/semwpp?loja=l1'), 403);
  assert.strictEqual(await status('vend', '/api/conversas?loja=l1'), 403);
});

test('PERF-07: gerente sem a tela Clientes não recebe dados de clientes; com a tela recebe', async () => {
  const sem = await texto('ger_min', '/api/dados?loja=l1');
  assert.ok(!sem.includes(CPF_CUPOM) && !sem.includes(NOME_CUPOM), 'gerente sem Clientes recebeu o cliente');
  assert.ok((await texto('ger_cli', '/api/dados?loja=l1')).includes(CPF_CUPOM), 'gerente com Clientes');
  for (const url of ['/api/contatos?loja=l1', '/api/campanhas?loja=l1', '/api/clientes/semwpp?loja=l1']) assert.strictEqual(await status('ger_notas', url), 403, url);
  assert.strictEqual(await status('ger_cli', '/api/contatos?loja=l1'), 200);
});

test('PERF-07: conta com a franquia — gerente com Notas e sem Clientes não recebe CPF nem nome de quem resgatou (A-02)', async () => {
  const d = await texto('dono', '/api/conta-franquia?loja=l1');
  assert.ok(d.includes(CPF_FID), 'controle: o franqueado vê o resgate');
  const g = await texto('ger_notas', '/api/conta-franquia?loja=l1');
  assert.ok(!g.includes(CPF_FID), 'CPF de quem resgatou foi para a gerente sem Clientes');
  assert.ok(!g.includes(NOME_FID), 'nome de quem resgatou foi para a gerente sem Clientes');
});

test('PERF-08: vendedora não vê o nome das colegas nas vendas (viram "COLEGA N") nem nas regras', async () => {
  assert.ok(colegas.length >= 2, 'a loja fictícia precisa de colegas');
  const t = await texto('vend', '/api/dados?loja=l1');
  for (const n of colegas) assert.ok(!t.includes(`"${n}"`), `nome da colega ${n} em /api/dados`);
  assert.ok(/COLEGA \d+/.test(t), 'as vendas das colegas vêm como COLEGA N');
  assert.ok(t.includes(euVend), 'o nome dela continua');
  const d = await texto('dono', '/api/dados?loja=l1');
  assert.ok(colegas.every((n) => d.includes(n)), 'controle: a gestão vê os nomes');
});

test('PERF-08: Lista de espera — a vendedora não recebe o nome nem o login das colegas (A-01)', async () => {
  const r = await pedir('vend', '/api/espera?loja=l1');
  assert.strictEqual(r.status, 200);
  const t = await r.text(), j = JSON.parse(t);
  assert.ok(t.includes(CPF_CUPOM), 'o cliente continua (exceção D-01)');
  for (const n of colegas) assert.ok(!t.includes(n), `nome da colega ${n} na Lista de espera`);
  assert.ok(!t.includes('"vend2"'), 'login da colega na Lista de espera');
  assert.ok((j.vendedoras || []).every((n) => n === euVend || /^COLEGA/i.test(n)), 'lista de vendedoras com nomes reais');
});

test('PERF-09: orçamento — vendedora e gerente 403; franqueado só na loja dele; admin em qualquer loja', async () => {
  for (const quem of ['vend', 'ger_min', 'ger_notas', 'ger_dre']) assert.strictEqual(await status(quem, '/api/orcamentos?loja=l1'), 403, quem);
  assert.strictEqual(await status('dono', '/api/orcamentos?loja=l1'), 200);
  assert.strictEqual(await status('dono2', '/api/orcamentos?loja=l1'), 400, 'franqueado de outra loja');
  assert.strictEqual(await status('dono2', `/api/orcamentos/${ORC_ID}?loja=l1`, { method: 'DELETE' }), 400, 'franqueado de outra loja não exclui');
  assert.strictEqual(await status('chefe', '/api/orcamentos?loja=l2'), 200);
});

test('PERF-10: reajuste de custo à franquia — só admin e franqueado (gerente com Notas e vendedora 403)', async () => {
  const envio = { loja: 'l1', para: ['compras@exemplo.com.br'], assunto: 'Teste', itens: [] };
  for (const quem of ['ger_notas', 'ger_min', 'vend']) {
    assert.strictEqual(await status(quem, '/api/reajuste/para?loja=l1'), 403, `${quem} lê os destinatários`);
    assert.strictEqual(await status(quem, '/api/reajuste/enviar', corpo('POST', envio)), 403, `${quem} envia`);
  }
  assert.strictEqual(await status('dono', '/api/reajuste/para?loja=l1'), 200);
  assert.strictEqual(await status('chefe', '/api/reajuste/para?loja=l1'), 200);
  assert.strictEqual(await status('dono', '/api/reajuste/para?loja=l2'), 400, 'loja de outro franqueado');
  assert.strictEqual(await status('dono', '/api/reajuste/enviar', corpo('POST', envio)), 400, 'passa da permissão e para na validação (sem itens)');
});

test('PERF-12: IA — gerente e vendedora não usam nenhuma rota /api/ia (só admin e franqueado)', async () => {
  const rotas = [
    ['/api/ia/perguntar', corpo('POST', { loja: 'l1', mensagens: [{ role: 'user', content: 'oi' }] })],
    ['/api/ia/diagnostico', corpo('POST', { loja: 'l1', fatos: {} })],
    ['/api/ia/pedido', corpo('POST', { loja: 'l1', dados: { itens: [] } })],
    ['/api/ia/conversas?loja=l1', {}],
    ['/api/ia/conversas/abc?loja=l1', {}],
    ['/api/ia/conversas/abc', corpo('PUT', { loja: 'l1', mensagens: [] })],
    ['/api/ia/conversas/abc?loja=l1', { method: 'DELETE' }],
    ['/api/ia/config?loja=l1', {}],
    ['/api/ia/chave', corpo('PUT', { loja: 'l1', chave: CHAVE_IA })],
    ['/api/ia/chave', corpo('PATCH', { loja: 'l1', ligada: false })],
    ['/api/ia/chave?loja=l1', { method: 'DELETE' }],
  ];
  for (const quem of ['vend', 'ger_notas', 'ger_pedido', 'ger_cli']) {
    for (const [url, opt] of rotas) assert.strictEqual(await status(quem, url, opt), 403, `${quem} ${opt.method || 'GET'} ${url}`);
    const e = await (await pedir(quem, '/api/ia/estado?loja=l1')).json();
    assert.strictEqual(e.pode, false, `${quem}: /api/ia/estado`);
  }
  assert.strictEqual((await (await pedir('dono', '/api/ia/estado?loja=l1')).json()).pode, true);
  assert.strictEqual(await status('dono', '/api/ia/conversas?loja=l1'), 200);
});

test('PERF-13: a IA só recebe as ferramentas que o perfil pode — sem as de custo em "todas as lojas"', async () => {
  assert.strictEqual(await status('dono', '/api/ia/chave', corpo('PUT', { loja: 'l1', chave: CHAVE_IA })), 200);
  // a IA simulada (IA_FALSO=1) chama consultar_compras quando a ferramenta foi oferecida e a pergunta é de compras
  const pergunta = (loja) => pedir('dono', '/api/ia/perguntar', corpo('POST', { loja, mensagens: [{ role: 'user', content: 'Como foram as compras e a margem?' }] })).then((r) => r.json());
  const uma = await pergunta('l1');
  assert.ok(uma.content.some((b) => b.type === 'tool_use' && b.name === 'consultar_compras'), 'na loja, a ferramenta de custo é oferecida');
  const todas = await pergunta('todas');
  assert.ok(!todas.content.some((b) => b.type === 'tool_use' && b.name === 'consultar_compras'), 'em "todas as lojas" a ferramenta de custo não pode ir');
  assert.ok(todas.content.some((b) => b.type === 'tool_use' && b.name === 'consultar_vendas'));
  // as mesmas regras na função (o que o servidor monta para cada perfil)
  const IAP = require('../../src/iaprompts');
  const nomes = (p) => IAP.ferramentas(p).map((t) => t.name);
  assert.ok(!nomes({ clientes: false, custos: false }).some((n) => /clientes|estoque|compras/.test(n)));
  assert.ok(nomes({ clientes: true, custos: true }).includes('consultar_clientes'));
});

test('PERF-14: NF-e (rascunho, emitir, parceiro, cadastros) — admin, franqueado e gerente com Notas fiscais; os outros 403', async () => {
  const rotas = [['/api/nfe/rascunho', { loja: 'l1' }], ['/api/nfe/emitir', { loja: 'l1', id: 'x' }], ['/api/nfe/parceiro', { loja: 'l1' }]];
  for (const quem of ['vend', 'ger_min', 'ger_pedido', 'ger_inv']) {
    for (const [url, b] of rotas) assert.strictEqual(await status(quem, url, corpo('POST', b)), 403, `${quem} ${url}`);
    assert.strictEqual(await status(quem, '/api/nfe?loja=l1'), 403, `${quem} lê as NF-e`);
  }
  for (const quem of ['ger_notas', 'dono', 'chefe']) {
    for (const [url, b] of rotas) assert.strictEqual(await status(quem, url, corpo('POST', b)), 400, `${quem} ${url}: passa da permissão e para na validação`);
  }
  assert.strictEqual(await status('ger_notas', '/api/nfe/rascunho', corpo('POST', { loja: 'l2' })), 400, 'loja dos outros');
  assert.strictEqual(await status('dono2', '/api/nfe/emitir', corpo('POST', { loja: 'l1', id: 'x' })), 400, 'franqueado de outra loja');
});

test('PERF-15: conta com a franquia — gerente com Notas lê; sem Notas e vendedora 403; envio automático só admin/franqueado', async () => {
  assert.strictEqual(await status('ger_notas', '/api/conta-franquia?loja=l1'), 200);
  for (const quem of ['ger_min', 'ger_pedido', 'vend']) assert.strictEqual(await status(quem, '/api/conta-franquia?loja=l1'), 403, quem);
  assert.strictEqual(await status('ger_notas', '/api/conta-franquia?loja=l2'), 400);
  assert.strictEqual(await status('ger_notas', '/api/conta-franquia/auto?loja=l1'), 403);
  assert.strictEqual(await status('ger_notas', '/api/conta-franquia/auto?loja=l1', corpo('PUT', { loja: 'l1', ativo: true })), 403);
  assert.strictEqual(await status('dono', '/api/conta-franquia/auto?loja=l1'), 200);
});

test('PERF-19: gerente só usa as telas marcadas — cada tela que ele escolhe é conferida no servidor (D-05: vendas só escondidas)', async () => {
  // [tela, rota de leitura da tela, quem tem a tela]
  const casos = [
    ['notas', '/api/nfe?loja=l1', 'ger_notas'], ['notas', '/api/conta-franquia?loja=l1', 'ger_notas'],
    ['clientes', '/api/contatos?loja=l1', 'ger_cli'], ['clientes', '/api/campanhas?loja=l1', 'ger_cli'],
    ['pedido', '/api/pedido?loja=l1', 'ger_pedido'], ['inventario', '/api/inventario?loja=l1', 'ger_inv'],
    ['estoque', '/api/estoque?loja=l1', 'ger_inv'], ['validade', '/api/validade?loja=l1', 'ger_inv'], ['site', '/api/site?loja=l1', 'ger_inv'],
    ['dre', '/api/apagar?loja=l1', 'ger_dre'], ['conferencia', '/api/conferencia?loja=l1', null],
    ['espera', '/api/espera?loja=l1', null], ['sugestoes', '/api/sugestoes?loja=l1', null],
  ];
  for (const [tela, url, com] of casos) {
    assert.strictEqual(await status('ger_min', url), 403, `gerente sem a tela ${tela}: ${url}`);
    if (com) assert.strictEqual(await status(com, url), 200, `gerente com a tela ${tela}: ${url}`);
  }
  // D-05 (decisão do dono): telas de vendas só escondidas — o gerente recebe as vendas mesmo sem elas
  await mudarCfg((c) => { c.usuarios.ger_min.telas = ['mapa']; });
  const r = await pedir('ger_min', '/api/dados?loja=l1');
  assert.strictEqual(r.status, 200);
  assert.ok((await r.text()).length > 1000);
  await mudarCfg((c) => { c.usuarios.ger_min.telas = ['resumo']; });
});

test('PERF-20: contador e A pagar com a tela Resultado; envio por e-mail à contabilidade só admin e franqueado', async () => {
  const env = { loja: 'l1', ym: '2026-10', para: [], assunto: 'Fechamento' };
  assert.strictEqual(await status('ger_dre', '/api/apagar?loja=l1'), 200, 'gerente com Resultado lê o A pagar');
  for (const quem of ['ger_dre', 'ger_min', 'vend']) {
    assert.strictEqual(await status(quem, '/api/contabilidade/enviar', corpo('POST', env)), 403, `${quem} envia o fechamento`);
    assert.strictEqual(await status(quem, '/api/faturamento/enviar', corpo('POST', env)), 403, `${quem} envia o XML`);
    assert.strictEqual(await status(quem, '/api/xmls/resumo?loja=l1&ym=2026-10'), 403, `${quem} lê o resumo dos XMLs`);
  }
  // admin e franqueado passam da permissão (param na validação: sem destinatário)
  for (const quem of ['dono', 'chefe']) {
    assert.strictEqual(await status(quem, '/api/contabilidade/enviar', corpo('POST', env)), 400, quem);
    assert.strictEqual(await status(quem, '/api/faturamento/enviar', corpo('POST', env)), 400, quem);
  }
  assert.strictEqual(await status('dono', '/api/contabilidade/enviar', corpo('POST', { ...env, loja: 'l2', para: ['c@exemplo.com.br'] })), 400, 'loja dos outros');
});

test('PERF-21: feriados trabalhados — gerente com Comissionamento; ajuste de escala — gerente com Mapa', async () => {
  const fer = corpo('PUT', { ym: '2026-11', horas: {} });
  assert.notStrictEqual(await status('ger_com', '/api/feriados?loja=l1&ym=2026-11', fer), 403, 'gerente com Comissionamento');
  for (const quem of ['ger_min', 'ger_notas', 'vend']) assert.strictEqual(await status(quem, '/api/feriados?loja=l1&ym=2026-11', fer), 403, quem);
  assert.notStrictEqual(await status('dono', '/api/feriados?loja=l1&ym=2026-11', fer), 403);
  assert.strictEqual(await status('dono', '/api/feriados?loja=l2&ym=2026-11', fer), 404, 'loja dos outros');
  const esc = corpo('PUT', { ajustes: {} });
  assert.strictEqual(await status('ger_com', '/api/escala-ajustes?loja=l1&ym=2026-11', esc), 403, 'Comissionamento não é o Mapa');
  assert.strictEqual(await status('vend', '/api/escala-ajustes?loja=l1&ym=2026-11', esc), 403);
});

test('PERF-22: configuração do estoque e "consultar o site" — só admin e franqueado; classificação da rede só admin', async () => {
  const cfg = { entregaDias: 10, coberturaDias: 30, paradoDias: 90, segurancaPct: 20, simplesPct: 6, cartaoPct: 2 };
  for (const quem of ['ger_inv', 'ger_min', 'vend']) {
    assert.strictEqual(await status(quem, '/api/estoque/cfg?loja=l1', corpo('PUT', cfg)), 403, `${quem} cfg`);
    assert.strictEqual(await status(quem, '/api/site/consultar', corpo('POST', {})), 403, `${quem} consulta o site`);
  }
  assert.strictEqual((await (await pedir('ger_inv', '/api/site?loja=l1')).json()).podeConsultar, false);
  assert.strictEqual((await (await pedir('dono', '/api/site?loja=l1')).json()).podeConsultar, true);
  assert.strictEqual(await status('dono', '/api/estoque/cfg?loja=l1', corpo('PUT', cfg)), 200);
  assert.strictEqual(await status('dono', '/api/estoque/cfg?loja=l2', corpo('PUT', cfg)), 400, 'loja dos outros');
  // sem X-Painel a consulta do site é recusada antes de sair para a internet
  assert.strictEqual((await semX('dono', '/api/site/consultar', { method: 'POST', body: '{}' })).status, 403);
  assert.strictEqual(await status('dono', '/api/classificacao', corpo('PUT', { produto: 'CHA TESTE', classe: null })), 403, 'classificação da rede');
});

test('PERF-23: pedido sugerido, obrigatório e configuração do pedido — admin, franqueado e gerente com Pedido', async () => {
  for (const quem of ['ger_min', 'ger_inv', 'vend']) {
    assert.strictEqual(await status(quem, '/api/pedido?loja=l1'), 403, `${quem} lê o pedido`);
    assert.strictEqual(await status(quem, '/api/pedido/obrigatorio?loja=l1', corpo('PUT', { nome: 'X', itens: [] })), 403, `${quem} obrigatório`);
    assert.strictEqual(await status(quem, '/api/pedido/cfg?loja=l1', corpo('PUT', { dias: 14 })), 403, `${quem} cfg`);
  }
  assert.strictEqual(await status('ger_pedido', '/api/pedido?loja=l1'), 200);
  assert.notStrictEqual(await status('ger_pedido', '/api/pedido/obrigatorio?loja=l1', corpo('PUT', { nome: 'X', itens: [] })), 403);
  assert.notStrictEqual(await status('ger_pedido', '/api/pedido/cfg?loja=l1', corpo('PUT', { dias: 14 })), 403);
  assert.strictEqual(await status('ger_pedido', '/api/pedido?loja=l2'), 400, 'loja dos outros');
  const j = await (await pedir('ger_pedido', '/api/pedido?loja=l1')).json();
  assert.strictEqual(j.podeRobo, false, 'o robô do Sistema de Pedidos é só de admin e franqueado');
});

test('PERF-24: inventário — vendedora conta às cegas e sem custo; não envia, não zera, não desfaz nem gera a planilha', async () => {
  // contagem cega aberta pela gerência: a vendedora não vê a quantidade do sistema nem o custo
  const c = await (await pedir('dono', '/api/inventario', corpo('POST', { loja: 'l1', cods: ['101'], nome: 'Contagem de teste', cega: true }))).json();
  assert.ok(c.id, 'contagem criada');
  const base = `/api/inventario/contagem/${c.id}`;
  const r = await pedir('vend', `/api/inventario/contagem?loja=l1&id=${c.id}`);
  assert.strictEqual(r.status, 200);
  const t = await r.text(), j = JSON.parse(t);
  assert.ok(!t.includes(String(CUSTO)), 'custo na contagem da vendedora');
  assert.ok(j.itens.every((i) => i.sis == null && i.custo == null), 'quantidade do sistema ou custo para a vendedora');
  const cont = await (await pedir('vend', `${base}/item/101?loja=l1`, corpo('PUT', { cont: 2 }))).json();
  assert.strictEqual(cont.item.sis, null); assert.strictEqual(cont.item.custo, null);
  for (const [m, url] of [['POST', `${base}/enviar`], ['PUT', `${base}/zerar`], ['POST', `${base}/desfazer`], ['POST', `${base}/planilha`], ['GET', `${base}/planilha`], ['GET', `${base}/desfazer`], ['POST', `${base}/fechar`]]) {
    assert.strictEqual(await status('vend', url + '?loja=l1', m === 'GET' ? {} : corpo(m, { loja: 'l1' })), 403, `vendedora ${m} ${url}`);
  }
  // contagem NÃO cega (escolha da gerência): a vendedora vê o sistema, mas nunca o custo
  const nc = await (await pedir('dono', '/api/inventario', corpo('POST', { loja: 'l1', cods: ['101'], cega: false }))).json();
  const tnc = await texto('vend', `/api/inventario/contagem?loja=l1&id=${nc.id}`);
  assert.ok(!tnc.includes(String(CUSTO)) && JSON.parse(tnc).itens.every((i) => i.custo == null), 'custo na contagem não cega');
  // a contagem aberta pela vendedora nasce cega e sem "zerar o resto"
  const v = await (await pedir('vend', '/api/inventario', corpo('POST', { loja: 'l1', cods: ['101'], cega: false, zerarResto: true }))).json();
  assert.ok(v.id);
  const dj = await (await pedir('dono', `/api/inventario/contagem?loja=l1&id=${v.id}`)).json();
  assert.strictEqual(dj.cega, true); assert.strictEqual(dj.zerar.ativo, false);
  // controle: a gestão vê o custo e o sistema
  const dc = await (await pedir('dono', `/api/inventario/contagem?loja=l1&id=${c.id}`)).json();
  assert.strictEqual(dc.itens[0].custo, CUSTO);
  assert.strictEqual(await status('ger_min', '/api/inventario?loja=l1'), 403, 'gerente sem a tela Inventário');
  // INV-CUSTO-01: gerente com o Inventário e sem tela de custo não recebe o custo em nenhuma resposta nem baixa as planilhas (o modelo do AppNext exige a coluna)
  const url = `/api/inventario/contagem?loja=l1&id=${nc.id}`, tg = await texto('ger_conta', url);
  assert.ok(!tg.includes(String(CUSTO)), 'custo na contagem do gerente sem custo'); assert.strictEqual(JSON.parse(tg).podePlanilha, false);
  const it = await (await pedir('ger_conta', `/api/inventario/contagem/${nc.id}/item/101?loja=l1`, corpo('PUT', { cont: 3 }))).json();
  assert.ok(!JSON.stringify(it).includes(String(CUSTO)), 'custo ao salvar a contagem');
  for (const [m, r] of [['POST', 'planilha'], ['GET', 'planilha'], ['POST', 'desfazer'], ['GET', 'desfazer']]) assert.strictEqual(await status('ger_conta', `/api/inventario/contagem/${nc.id}/${r}?loja=l1`, m === 'GET' ? {} : corpo(m, { loja: 'l1' })), 403, `${m} ${r}`);
  assert.strictEqual((await (await pedir('ger_inv', url)).json()).podePlanilha, true, 'gerente com o Estoque (vê custo) continua baixando');
});

test('PERF-25: Validade — custo do lote só para quem vê custos (rota)', async () => {
  const lote = async (quem) => { const r = await pedir(quem, '/api/validade?loja=l1'); assert.strictEqual(r.status, 200, quem); const t = await r.text(); return { t, j: JSON.parse(t) }; };
  const d = await lote('dono');
  assert.strictEqual(d.j.lotes.find((x) => x.cod === '101').custoKg, CUSTO);
  assert.strictEqual((await lote('ger_inv')).j.lotes.find((x) => x.cod === '101').custoKg, CUSTO, 'gerente com Estoque');
  const v = await lote('vend');
  assert.strictEqual(v.j.custos, false);
  assert.strictEqual(v.j.lotes.find((x) => x.cod === '101').custoKg, null);
  assert.ok(!v.t.includes(String(CUSTO)));
  // gerente com a Validade mas sem tela de custo
  await mudarCfg((c) => { c.usuarios.ger_min.telas = ['resumo', 'validade']; });
  const g = await lote('ger_min');
  assert.ok(!g.t.includes(String(CUSTO)), 'gerente sem tela de custo');
  await mudarCfg((c) => { c.usuarios.ger_min.telas = ['resumo']; });
});

test('PERF-27: checklist — todos marcam; só quem não é vendedora edita a lista', async () => {
  const r0 = await (await pedir('dono', '/api/checklist?loja=l1')).json();
  const lista = { loja: 'l1', ...r0.itens };
  assert.strictEqual(await status('vend', '/api/checklist/itens', corpo('PUT', lista)), 403, 'vendedora edita a lista');
  assert.strictEqual((await (await pedir('vend', '/api/checklist?loja=l1')).json()).podeEditar, false);
  assert.strictEqual(await status('ger_min', '/api/checklist/itens', corpo('PUT', lista)), 200, 'gerente edita');
  assert.strictEqual(await status('dono', '/api/checklist/itens', corpo('PUT', lista)), 200);
  assert.strictEqual(await status('dono', '/api/checklist/itens', corpo('PUT', { ...lista, loja: 'l2' })), 400, 'loja dos outros');
  assert.ok(lerAud().some((e) => e.por === 'ger_min' && /checklist/.test(e.acao)), 'edição da lista vai para a auditoria');
});

test('PERF-28: contatos e campanhas de WhatsApp só para quem vê clientes (vendedora e gerente sem Clientes: 403)', async () => {
  for (const quem of ['vend', 'ger_min', 'ger_notas']) {
    assert.strictEqual(await status(quem, '/api/contatos?loja=l1'), 403, `${quem} lê contatos`);
    assert.strictEqual(await status(quem, '/api/contatos', corpo('POST', { loja: 'l1', cpf: CPF_CUPOM, acao: 'contatado' })), 403, `${quem} marca contato`);
    assert.strictEqual(await status(quem, '/api/contatos/conferir', corpo('POST', { loja: 'l1', cpf: CPF_CUPOM })), 403, `${quem} confere contato`);
    assert.strictEqual(await status(quem, '/api/campanhas?loja=l1'), 403, `${quem} lê campanhas`);
    assert.strictEqual(await status(quem, '/api/campanhas', corpo('POST', { loja: 'l1', nome: 'X' })), 403, `${quem} cria campanha`);
  }
  // exceção da Lista de espera: a vendedora confere só "não quer mensagens" de quem pediu aviso
  assert.notStrictEqual(await status('vend', '/api/contatos/conferir', corpo('POST', { loja: 'l1', cpf: CPF_CUPOM, espera: true })), 403);
  assert.strictEqual(await status('ger_cli', '/api/contatos?loja=l1'), 200);
  assert.strictEqual(await status('ger_cli', '/api/campanhas?loja=l1'), 200);
});

// ================================================================ SEG ================================================================
test('SEG-01: segredos e dados ficam fora do Git — .gitignore segura e o hook bloqueia o commit forçado', (t) => {
  const SEGREDOS = ['.env', 'config/lojas.json', 'config/coletor/l1.env', 'config/ia.json', 'config/ia-mestra.key', 'config/push-vapid.json', 'config/push.json',
    'config/notificacoes.json', 'config/acessos.json', 'config/auditoria.jsonl', 'dados/l1/vendas.json', 'zap-work/sessao.json', 'config/backups/x.zip'];
  let versionados = null;
  try { versionados = execFileSync('git', ['ls-files'], { cwd: RAIZ, encoding: 'utf8' }).split('\n'); } catch { t.skip('sem git'); return; }
  const ignorados = execFileSync('git', ['check-ignore', '--no-index', ...SEGREDOS], { cwd: RAIZ, encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.deepStrictEqual(SEGREDOS.filter((f) => !ignorados.includes(f)), [], 'o .gitignore não segura');
  const proibido = /(^|\/)\.env$|^config\/(lojas|ia|push|push-vapid|notificacoes|acessos)\.json$|^config\/ia-mestra\.key$|^config\/coletor\/.*\.env|^dados\/|^zap-work\//;
  assert.deepStrictEqual(versionados.filter((f) => proibido.test(f) && !/\.(example|exemplo|modelo|sample)$/i.test(f)), [], 'segredo versionado');
  // hook: `git add -f` de cada segredo é bloqueado (código 2)
  const hook = (arq) => { try { execFileSync(process.execPath, [path.join(RAIZ, '.claude/hooks/segredos.js')], { input: JSON.stringify({ tool_input: { command: `git add -f ${arq}` }, cwd: tmp }), stdio: ['pipe', 'pipe', 'pipe'] }); return 0; } catch (e) { return e.status; } };
  for (const f of ['.env', 'config/lojas.json', 'config/coletor/l1.env', 'config/ia.json', 'config/ia-mestra.key', 'config/push-vapid.json', 'config/push.json', 'dados/l1/x.json']) assert.strictEqual(hook(f), 2, `hook deixou passar ${f}`);
  assert.strictEqual(hook('src/config.js'), 0, 'arquivo comum passa');
});

test('SEG-01: o hook de segredos também bloqueia notificações (SMTP/Telegram), acessos e auditoria (C-09)', () => {
  const hook = (arq) => { try { execFileSync(process.execPath, [path.join(RAIZ, '.claude/hooks/segredos.js')], { input: JSON.stringify({ tool_input: { command: `git add -f ${arq}` }, cwd: tmp }), stdio: ['pipe', 'pipe', 'pipe'] }); return 0; } catch (e) { return e.status; } };
  for (const f of ['config/notificacoes.json', 'config/acessos.json', 'config/auditoria.jsonl']) assert.strictEqual(hook(f), 2, `hook deixou passar ${f}`);
});

test('SEG-04: senha do Sistema de Pedidos nunca volta e sai de uso quando a loja é removida', async () => {
  const SENHA_PED = 'senha-pedido-falsa-987';
  assert.strictEqual(await status('chefe', '/api/admin/lojas', corpo('POST', { id: 'l9', nome: 'Loja Nove' })), 200);
  const gr = await pedir('chefe', '/api/pedido/acesso?loja=l9', corpo('PUT', { usuario: 'loja9', senha: SENHA_PED }));
  assert.strictEqual(gr.status, 200);
  const tg = await gr.text();
  assert.ok(!tg.includes(SENHA_PED) && JSON.parse(tg).temSenha === true, 'a resposta da gravação trouxe a senha');
  const tl = await texto('chefe', '/api/pedido/acesso?loja=l9');
  assert.ok(!tl.includes(SENHA_PED) && JSON.parse(tl).temSenha === true);
  for (const url of ['/api/admin/estado', '/api/pedido?loja=l9', '/api/admin/lojas/l9/nfe-cfop']) assert.ok(!(await texto('chefe', url)).includes(SENHA_PED), url);
  const f = require('../../src/pedido').arqAcesso('l9');
  assert.ok(fs.existsSync(f));
  assert.strictEqual(fs.statSync(f).mode & 0o077, 0, 'arquivo da senha legível por outros usuários');
  assert.strictEqual(await status('chefe', '/api/admin/lojas/l9', { method: 'PUT', body: JSON.stringify({ nome: {} }), headers: { 'Content-Type': 'application/json' } }), 400, 'LOJA-NOME-01: nome que não é texto (virava "[object Object]")');
  assert.strictEqual(await status('chefe', '/api/admin/lojas/l9', { method: 'DELETE' }), 200);
  assert.ok(!fs.existsSync(f), 'o arquivo em uso continuou');
  // recriada com o mesmo id, a loja não herda usuário nem senha
  assert.strictEqual(await status('chefe', '/api/admin/lojas', corpo('POST', { id: 'l9', nome: 'Loja Nove de novo' })), 200);
  assert.strictEqual((await (await pedir('chefe', '/api/pedido/acesso?loja=l9')).json()).temSenha, false);
  // o arquivo antigo fica renomeado (".removida-…", como o .env do coletor), só legível pelo dono do processo
  const sobras = fs.readdirSync(path.dirname(f)).filter((x) => x.startsWith('l9.json.removida-'));
  for (const x of sobras) assert.strictEqual(fs.statSync(path.join(path.dirname(f), x)).mode & 0o077, 0);
  assert.strictEqual(await status('chefe', '/api/admin/lojas/l9', { method: 'DELETE' }), 200);
});

test('SEG-06: senha com scrypt (sal próprio), conferida em tempo parecido para usuário inexistente; senha antiga em texto vira scrypt', async () => {
  const C = require('../../src/config');
  const a = await C.hashSenhaAsync('uma-senha-qualquer'), b = await C.hashSenhaAsync('uma-senha-qualquer');
  assert.match(a, /^scrypt\$[^$]+\$[^$]+$/);
  assert.notStrictEqual(a, b, 'mesmo sal em duas senhas');
  assert.strictEqual(await C.confereSenhaAsync('uma-senha-qualquer', a), true);
  assert.strictEqual(await C.confereSenhaAsync('outra', a), false);
  assert.strictEqual(await C.confereSenhaAsync('uma-senha-qualquer', null), false);
  assert.strictEqual(await C.confereSenhaAsync('x', 'lixo$sem$formato'), false);
  const tempo = async (g) => { const ts = []; for (let i = 0; i < 5; i++) { const t0 = process.hrtime.bigint(); await C.confereSenhaAsync('tentativa', g); ts.push(Number(process.hrtime.bigint() - t0)); } return ts.sort((x, y) => x - y)[2]; };
  const real = await tempo(a), fantasma = await tempo(null);
  assert.ok(fantasma > real / 4 && fantasma < real * 4, `usuário inexistente responde em tempo bem diferente (${fantasma} × ${real} ns)`);
  // login com a senha antiga em texto puro: entra e o cadastro passa a guardar scrypt
  const x = await entrar('antigo');
  assert.ok(x.cookie, 'senha antiga não entrou');
  await espera(300);
  assert.match(lerCfg().usuarios.antigo.senha, /^scrypt\$/);
});

test('SEG-07: cookie de sessão assinado, HttpOnly, SameSite=Lax, Secure (COOKIE_SECURE) e com validade', async () => {
  const x = await entrar('ger_min');
  assert.ok(x.cookie);
  assert.match(x.sc, /HttpOnly/i); assert.match(x.sc, /SameSite=Lax/i); assert.match(x.sc, /;\s*Secure/i); assert.match(x.sc, /Max-Age=\d+/i);
  // assinatura: trocar o usuário dentro do cookie (mantendo a assinatura) não entra
  const val = cookies.vend.slice('ts_sess='.length);
  const [payload, sig] = val.split('.');
  const p = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const forjado = Buffer.from(JSON.stringify({ ...p, u: 'chefe' })).toString('base64url');
  assert.strictEqual((await fetch(BASE + '/api/eu', { headers: { Cookie: `ts_sess=${forjado}.${sig}` } })).status, 401, 'cookie forjado entrou');
  const longo = Buffer.from(JSON.stringify({ ...p, exp: p.exp + 365 * 864e5 })).toString('base64url');
  assert.strictEqual((await fetch(BASE + '/api/eu', { headers: { Cookie: `ts_sess=${longo}.${sig}` } })).status, 401, 'validade esticada entrou');
  assert.strictEqual((await fetch(BASE + '/api/eu', { headers: { Cookie: `ts_sess=${payload}.${sig.slice(0, -2)}xx` } })).status, 401);
  assert.strictEqual((await fetch(BASE + '/api/eu', { headers: { Cookie: cookies.vend } })).status, 200, 'controle');
  // Sair limpa o cookie com os mesmos atributos
  const sair = await fetch(BASE + '/logout', { method: 'POST', redirect: 'manual', headers: { Cookie: x.cookie } });
  assert.match(sair.headers.get('set-cookie') || '', /ts_sess=;.*HttpOnly/i);
  assert.strictEqual((await fetch(BASE + '/api/eu', { headers: { Cookie: x.cookie } })).status, 401);
});

test('SEG-08: limite de tentativas na chave da IA (por pessoa) e na consulta de CNPJ', async () => {
  // chave com formato errado: cada tentativa conta; a 11ª em 15 min é recusada
  let n429 = 0, k = 0;
  for (; k < 12; k++) { const s = await status('dono2', '/api/ia/chave', corpo('PUT', { loja: 'l2', chave: 'nao-e-chave' })); if (s === 429) { n429++; break; } assert.strictEqual(s, 400); }
  assert.strictEqual(n429, 1, 'chave da IA sem limite');
  assert.ok(k <= 10, `limite depois de ${k} tentativas`);
  // CNPJ inválido não sai para a internet, mas conta no limite (60 por pessoa)
  let s = 0, j = 0;
  for (; j < 62; j++) { s = await status('ger_notas', '/api/brasil/cnpj/11111111111111'); if (s === 429) break; assert.strictEqual(s, 400); }
  assert.strictEqual(s, 429, 'consulta de CNPJ sem limite');
  assert.strictEqual(await status('vend', '/api/brasil/cnpj/11111111111111'), 403, 'vendedora não consulta');
});

const TODO_AUD = () => ({}); // corrigido em 29/11/2026 (C-01)
test('SEG-13: excluir orçamento vai para a auditoria (C-01)', TODO_AUD('server.js DELETE /api/orcamentos/:id (~linha 2252)'), async () => {
  const antes = lerAud().length;
  assert.strictEqual(await status('dono', `/api/orcamentos/${ORC_ID}?loja=l1`, { method: 'DELETE' }), 200);
  assert.ok(lerAud().slice(antes).some((e) => e.por === 'dono' && /orçamento/i.test(e.acao)), 'excluir orçamento sem auditoria');
});
test('SEG-13: ação na Lista de espera (avisado, cancelar…) vai para a auditoria (C-01)', TODO_AUD('server.js POST /api/espera/:id/:acao (~linha 3126)'), async () => {
  const antes = lerAud().length;
  assert.strictEqual(await status('vend', `/api/espera/${ESP_ID}/cancelar?loja=l1`, corpo('POST', { loja: 'l1' })), 200);
  assert.ok(lerAud().slice(antes).some((e) => e.por === 'vend' && /espera/i.test(e.acao)), 'ação da Lista de espera sem auditoria');
});
test('SEG-13: "Sincronizar agora" (coleta pedida pelo painel) vai para a auditoria (C-01)', TODO_AUD('server.js POST /api/script (~linha 3645, caminho do coletor da VPS)'), async () => {
  const antes = lerAud().length;
  assert.strictEqual(await status('dono', '/api/script?loja=l1', corpo('POST', { loja: 'l1' })), 200);
  await espera(200);
  assert.ok(lerAud().slice(antes).some((e) => e.por === 'dono'), '"Sincronizar agora" sem auditoria');
});
test('SEG-13: ações que já vão para a auditoria continuam indo (lista do checklist, chave da IA, loja e login do Pedido)', () => {
  const aud = lerAud();
  for (const [quem, re] of [['ger_min', /checklist/], ['dono', /chave da IA/], ['chefe', /removeu loja/], ['chefe', /login do Sistema de Pedidos/]]) {
    assert.ok(aud.some((e) => e.por === quem && re.test(e.acao)), `${quem}: ${re}`);
  }
  assert.ok(!JSON.stringify(aud).includes('senha-pedido-falsa'), 'senha na auditoria');
});

test('SEG-14: apresentação nunca grava (nenhum arquivo muda nos dados) e o que não existe nela dá 404', async () => {
  const foto = () => {
    const m = new Map();
    const andar = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) andar(p); else m.set(p, fs.statSync(p).mtimeMs + ':' + fs.statSync(p).size); } };
    andar(tmp);
    return m;
  };
  await espera(1500); // deixa o servidor terminar o que começou nos testes anteriores
  const antes = foto();
  const s = fs.readFileSync(path.join(RAIZ, 'server.js'), 'utf8') + fs.readFileSync(path.join(RAIZ, 'src/zap-api.js'), 'utf8') + fs.readFileSync(path.join(RAIZ, 'src/errostela.js'), 'utf8');
  const rotas = [...s.matchAll(/app\.(post|put|delete|patch)\('(\/api\/demo\/[^']+)'/g)].map((m) => [m[1].toUpperCase(), m[2].replace(/:[a-z]+/gi, 'x')]);
  assert.ok(rotas.length >= 25, `poucas rotas da apresentação (${rotas.length})`);
  const b = JSON.stringify({ loja: 'demo', mensagens: [{ role: 'user', content: 'oi' }], itens: [], para: ['a@exemplo.com.br'], cpf: CPF_CUPOM, texto: 'oi', valor: 10, ym: '2026-11' });
  for (const [m, url] of rotas) {
    const r = await fetch(BASE + url, { method: m, headers: { 'Content-Type': 'application/json' }, body: m === 'DELETE' ? undefined : b });
    assert.ok(r.status < 500, `${m} ${url}: ${r.status}`);
  }
  // rotas de gravação do painel de verdade pedidas pela apresentação caem no curinga
  for (const url of ['/api/demo/estoque/cfg', '/api/demo/admin/usuarios', '/api/demo/pedido/acesso', '/api/demo/orcamentos', '/api/demo/inventario']) {
    assert.strictEqual((await fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 404, url);
  }
  await espera(300);
  const depois = foto();
  const mudou = [...depois].filter(([p, v]) => antes.get(p) !== v).map(([p]) => path.relative(tmp, p))
    .filter((p) => !/^(sessoes-encerradas|acessos)\.json$/.test(p)); // nada de sessão: a apresentação não entra
  assert.deepStrictEqual(mudou, [], 'a apresentação gravou nos dados');
  assert.ok(!lerAud().some((e) => /demo/i.test(String(e.loja || ''))), 'a apresentação foi para a auditoria');
});

test('SEG-18: permissão no servidor — o que a tela esconde da vendedora o servidor também recusa', async () => {
  // as telas que a vendedora não tem (src/telas.js) e a rota que dá os dados de cada uma
  const T = require('../../src/telas');
  const naoTem = new Set(T.TODAS.filter((t) => t.vendedor === 'nunca').map((t) => t.id));
  const rotas = { conferencia: '/api/conferencia?loja=l1', orcamento: '/api/orcamentos?loja=l1', clientes: '/api/contatos?loja=l1', conversas: '/api/conversas?loja=l1',
    estoque: '/api/estoque?loja=l1', pedido: '/api/pedido?loja=l1', notas: '/api/nfe?loja=l1', dre: '/api/apagar?loja=l1', site: '/api/site?loja=l1', config: '/api/admin/estado' };
  for (const [tela, url] of Object.entries(rotas)) {
    assert.ok(naoTem.has(tela), `${tela} deveria ser tela que a vendedora não tem`);
    assert.strictEqual(await status('vend', url), 403, `vendedora: ${tela} (${url})`);
  }
});

test('SEG-12: toda rota que grava exige X-Painel: 1 (varredura de todas as rotas POST/PUT/DELETE/PATCH)', async () => {
  const fontes = [['server.js', ''], ['src/admin-api.js', '/api/admin'], ['src/zap-api.js', ''], ['src/push-api.js', '/api/push'], ['src/errostela.js', '/api/erros-tela']];
  // sem o cabeçalho por natureza: o envio das planilhas (token) e o progresso do favorito, que roda no site da franquia (código de uso único)
  const FORA = /^\/api\/(upload|pedido-site)\//;
  const rotas = [];
  for (const [arq, pre] of fontes) {
    const s = fs.readFileSync(path.join(RAIZ, arq), 'utf8');
    for (const m of s.matchAll(/\b(?:app|r)\.(post|put|delete|patch)\(\s*'([^']+)'/g)) {
      const p = pre && !m[2].startsWith('/api') ? pre + (m[2] === '/' ? '' : m[2]) : m[2];
      if (!p.startsWith('/api/') || p.startsWith('/api/demo') || FORA.test(p)) continue;
      rotas.push([m[1].toUpperCase(), p.replace(/:id\b|:loja\b/g, 'l1').replace(/:nome\b/g, 'ninguem').replace(/:[a-z]+/gi, 'zz')]);
    }
  }
  assert.ok(rotas.length > 100, `poucas rotas lidas (${rotas.length})`);
  const passou = [];
  for (const [m, url] of rotas) {
    const r = await semX('chefe', url + (url.includes('?') ? '&' : '?') + 'loja=l1', { method: m, body: m === 'DELETE' ? undefined : JSON.stringify({ loja: 'l1' }) });
    const erro = r.status === 403 ? ((await r.json().catch(() => ({}))).erro || '') : '';
    if (r.status !== 403 || !/inválid/i.test(erro)) passou.push(`${m} ${url} → ${r.status} ${erro}`);
  }
  assert.deepStrictEqual(passou, [], 'rotas que não recusaram o pedido sem X-Painel');
});

test('PLANO-FIM-01: a tela de entrar mostra o contato do desenvolvedor (o do site público) e o texto do plano encerrado', async () => {
  const r = await fetch(BASE + '/login/contato.json');
  assert.strictEqual(r.status, 200, 'rota pública (sem sessão)');
  const j = await r.json();
  assert.ok('contato' in j);
  const js = fs.readFileSync(path.join(__dirname, '../../public/login.js'), 'utf8');
  assert.match(js, /e === 'plano' \? 'Seu plano do painel foi encerrado'/);
  assert.match(js, /Entre em contato com o desenvolvedor para renovar/);
});
