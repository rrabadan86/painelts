'use strict';
// Cobertura de ponta a ponta das regras que estavam parciais na matriz, com o painel de verdade (dados temporários):
//   PERF-22  "Consultar o site" pelo franqueado lê o catálogo (o site é de mentira) e grava a consulta;
//   EST-ABERTO-04  o chá aberto que entra nos últimos 30 dias do prazo chega ao aparelho, uma vez por pacote;
//   ZAP-06  as funções que o server.js passa à tarefa do robô (pacote de /api/dados, estoque disponível, validade) funcionam
//           com o servidor de verdade e a conta da tela roda por cima do pacote;
//   APP-20  "produto chegou" da Lista de espera e a ⭐ sugestão nova chegam ao aparelho de quem pode (menos quem sugeriu).
// Nada sai daqui: tests/unit/_stub-saidas.js troca o envio das notificações e o site da Tea Shop antes do server.js subir.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cob-srv-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const PUSH_LOG = path.join(tmp, 'push.log'), SITE_LOG = path.join(tmp, 'site.log'), ZAPAUTO_LOG = path.join(tmp, 'zapauto.log');
const PORTA = require('./_porta')(8050, 50);
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-teste-123';
const USUARIOS = ['dono1', 'gerped', 'gersem', 'vend1'];
let srv;
const cookies = {};
const pedir = (nome, url, opt = {}) => fetch(BASE + url, { ...opt, headers: { Cookie: cookies[nome] || '', 'X-Painel': '1', 'Content-Type': 'application/json', ...(opt.headers || {}) } });
const post = (nome, url, corpo) => pedir(nome, url, { method: 'POST', body: JSON.stringify(corpo || {}) });
const linhas = (arq) => { try { return fs.readFileSync(arq, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const avisos = (tag) => linhas(PUSH_LOG).filter((x) => x.tag === tag);
const esperar = async (cond, ms = 5000) => { for (let t = 0; t < ms && !cond(); t += 50) await new Promise((ok) => setTimeout(ok, 50)); };

const diaSP = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(ms));
const HOJE = diaSP(Date.now());
const diasAtras = (n) => diaSP(Date.now() - n * 864e5);
const nota = (id, nf, entrada, cod, nome, qtd) => ({ id, nf, serie: '1', motivo: 'Compra', status: 'Concluída', entrada, emissao: entrada, fornecedor: 'TSB FRANQUIAS', itens: [{ cod, nome, un: 'Kg', qtd, vu: 100, custo: 100 }] });
const pastaEst = path.join(tmp, 'l1', 'estoque');
const gravarCompras = (notas) => fs.writeFileSync(path.join(pastaEst, 'compras.json'), JSON.stringify({ atualizado: new Date().toISOString(), notas }));
const NOTAS = [nota('n1', '101', diasAtras(200), '10', 'BERRY FIELD', 1), nota('n2', '102', diasAtras(20), '11', 'SENCHA', 1)];

before(async () => {
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
  const C = require('../../src/config');
  const senha = await C.hashSenhaAsync(SENHA);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um' }],
    usuarios: {
      dono1: { senha, perfil: 'franqueado', lojas: ['l1'], ativo: true },
      gerped: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['pedido'], telasV: 8 },
      gersem: { senha, perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['estoque'], telasV: 8 },
      vend1: { senha, perfil: 'vendedor', lojas: ['l1'], ativo: true, vendedor: 'ANA' },
    },
  }));
  // todos ativaram todos os avisos no aparelho: quem recebe é decidido a cada envio (podeReceber)
  const ap = (id) => [{ id, endpoint: 'https://fcm.googleapis.com/fcm/send/' + id, keys: { p256dh: 'x', auth: 'y' }, nome: 'Celular', tipos: ['espera', 'validade', 'sugestao', 'zap'] }];
  fs.writeFileSync(path.join(tmp, 'push.json'), JSON.stringify({ usuarios: Object.fromEntries(USUARIOS.map((u) => [u, ap('a-' + u)])), avisados: {} }));
  // estoque: BERRY FIELD com 400 g de um pacote que chegou há 200 dias (aberto há mais de 5 meses) · SENCHA com 700 g de um
  // pacote de 20 dias atrás (longe do prazo) · MATE zerado (a cliente espera)
  fs.mkdirSync(pastaEst, { recursive: true });
  fs.writeFileSync(path.join(pastaEst, 'atual.json'), JSON.stringify({ em: new Date().toISOString(), itens: [
    { cod: '10', desc: 'BERRY FIELD', un: 'Kg', qtd: 0.4, custo: 100 }, { cod: '11', desc: 'SENCHA', un: 'Kg', qtd: 0.7, custo: 100 },
    { cod: '20', desc: 'MATE LIMAO', un: 'Kg', qtd: 0, custo: 100 }] }));
  gravarCompras(NOTAS);
  srv = spawn(process.execPath, ['-r', path.join(__dirname, '_stub-saidas.js'), 'server.js'], { cwd: path.join(__dirname, '../..'), stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-cobertura', NODE_ENV: 'test', IA_FALSO: '1', COLETOR_URL: '', COLETOR_TOKEN: '', ZAP_URL: '', ZAP_TOKEN: '', GITHUB_TOKEN: '', STUB_PUSH_LOG: PUSH_LOG, STUB_SITE_LOG: SITE_LOG, STUB_ZAPAUTO_LOG: ZAPAUTO_LOG } });
  await require('./_subir')(srv, BASE);
  let ip = 40;
  for (const nome of USUARIOS) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `203.0.113.${ip++}` }, body: `usuario=${nome}&senha=${encodeURIComponent(SENHA)}` });
    const c = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(c.startsWith('ts_sess='), `login de ${nome}`);
    cookies[nome] = c;
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

test('PERF-22: o franqueado consulta o site (só o catálogo público da Tea Shop, com a identificação do painel) e a consulta fica gravada; gerente e vendedora não', async () => {
  for (const quem of ['gersem', 'gerped', 'vend1']) assert.strictEqual((await post(quem, '/api/site/consultar')).status, 403, quem);
  assert.strictEqual(linhas(SITE_LOG).filter((x) => x.pagina).length, 0, 'recusado antes de sair para o site');
  const r = await post('dono1', '/api/site/consultar');
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.deepStrictEqual([j.ok, j.n], [true, 2]);
  const ida = linhas(SITE_LOG);
  assert.ok(ida.length >= 1 && ida.every((x) => x.host === 'www.teashop.com.br' && x.caminho === '/products.json'), 'só o catálogo do site, nenhum outro endereço');
  assert.ok(ida.every((x) => /PainelTeaShop/.test(x.ua)));
  const site = await (await pedir('dono1', '/api/site?loja=l1')).json();
  assert.strictEqual(site.quem, 'dono1');
  assert.strictEqual(site.origem, 'manual');
  const earl = site.itens.find((x) => x.sku === '00406');
  assert.deepStrictEqual([earl.preco, earl.de, earl.variante], [49.9, 59.9, '100g']);
  assert.strictEqual(site.itens.find((x) => x.sku === '9001').disponivel, false);
  // de novo em menos de um minuto: recusado sem sair para o site
  const antes = linhas(SITE_LOG).length;
  assert.strictEqual((await post('dono1', '/api/site/consultar')).status, 429);
  assert.strictEqual(linhas(SITE_LOG).length, antes);
});

test('EST-ABERTO-04 e APP-20: chá aberto perto do prazo e "produto chegou" da Lista de espera chegam ao aparelho de quem usa a tela, uma vez só', async () => {
  // a vendedora anota a cliente esperando o MATE (zerado)
  const r = await post('vend1', '/api/espera?loja=l1', { loja: 'l1', cliente: { nome: 'Cliente Teste', celular: '62911112222' }, itens: [{ desc: 'MATE LIMAO', cod: '20', qtd: 1 }], pedir: false }); // só o aviso de chegada (a ⭐ da Lista de espera é o ESP-SUG-01)
  assert.strictEqual(r.status, 200, await r.clone().text());
  // chegou a nota com o MATE hoje
  gravarCompras([...NOTAS, nota('n3', '103', HOJE, '20', 'MATE LIMAO', 1)]);
  assert.strictEqual((await pedir('dono1', '/api/espera?loja=l1')).status, 200);
  await esperar(() => avisos('validade').length >= 1 && avisos('espera').length >= 1);
  await new Promise((ok) => setTimeout(ok, 300)); // os outros aparelhos
  // validade: o BERRY FIELD (aberto há mais de 5 meses), não o SENCHA; para quem tem a tela Validade
  const val = avisos('validade');
  assert.ok(val.length >= 1);
  assert.ok(val.every((x) => /BERRY FIELD/.test(x.texto) && !/SENCHA/.test(x.texto)));
  assert.ok(val.every((x) => /Chá aberto perto do prazo · Loja Um/.test(x.titulo) && x.link === '/#validade'));
  const quemVal = val.map((x) => x.ap);
  assert.ok(quemVal.includes('a-dono1'));
  assert.ok(!quemVal.includes('a-gersem') && !quemVal.includes('a-gerped'), 'gerente sem a tela Validade não recebe');
  // espera: o produto e quantas clientes, sem o nome nem o celular da cliente
  const esp = avisos('espera');
  assert.ok(esp.map((x) => x.ap).includes('a-dono1') && esp.map((x) => x.ap).includes('a-vend1'));
  assert.ok(!esp.map((x) => x.ap).includes('a-gersem'), 'gerente sem a Lista de espera não recebe');
  assert.ok(esp.every((x) => /MATE LIMAO \(1 cliente\)/.test(x.texto) && !/Cliente Teste|2222/.test(x.texto) && x.link === '/#espera'));
  // abrir a Lista de espera de novo (e a rotina de 15 min) não repete nenhum dos dois avisos
  const n = linhas(PUSH_LOG).length;
  await pedir('vend1', '/api/espera?loja=l1');
  await pedir('dono1', '/api/espera?loja=l1');
  await new Promise((ok) => setTimeout(ok, 400));
  assert.strictEqual(linhas(PUSH_LOG).length, n, 'nenhum aviso repetido');
});

test('APP-20: ⭐ sugestão nova chega a quem decide o pedido (admin/franqueado e gerente com Pedido), nunca à vendedora nem a quem sugeriu', async () => {
  const a = await post('vend1', '/api/sugestoes?loja=l1', { loja: 'l1', cod: '20', recado: 'cliente pediu' });
  assert.strictEqual(a.status, 200, await a.clone().text());
  await esperar(() => avisos('sugestao').length >= 2);
  await new Promise((ok) => setTimeout(ok, 200));
  let sug = avisos('sugestao');
  assert.deepStrictEqual(sug.map((x) => x.ap).sort(), ['a-dono1', 'a-gerped']);
  assert.ok(sug.every((x) => /ANA sugeriu MATE LIMAO/.test(x.texto) && x.link === '/#pedido'));
  // o franqueado sugere: só a gerente do Pedido recebe (quem sugeriu não recebe o próprio aviso)
  const b = await post('dono1', '/api/sugestoes?loja=l1', { loja: 'l1', cod: '11', justificativa: 'cliente leva sempre 3' });
  assert.strictEqual(b.status, 200, await b.clone().text());
  await esperar(() => avisos('sugestao').length >= 3);
  await new Promise((ok) => setTimeout(ok, 200));
  sug = avisos('sugestao').slice(2);
  assert.deepStrictEqual(sug.map((x) => x.ap), ['a-gerped']);
  assert.match(sug[0].texto, /SENCHA/);
});

test('ZAP-06: a tarefa do robô recebe do server.js o pacote de /api/dados, o estoque disponível e a validade da loja, e a conta da tela roda por cima', async () => {
  await esperar(() => linhas(ZAPAUTO_LOG).length > 0, 20000);
  const r = linhas(ZAPAUTO_LOG).find((x) => x.loja === 'l1');
  assert.ok(r, 'a tarefa foi ligada com as funções do server.js');
  assert.strictEqual(r.erro, undefined, r.erro);
  assert.strictEqual(r.sig, true, 'o pacote tem assinatura (a tarefa só refaz quando os dados mudam)');
  assert.ok(r.chaves.length > 3, 'o pacote é o mesmo JSON de /api/dados: ' + r.chaves.join(','));
  assert.ok(r.dispN >= 1, 'o estoque disponível da loja chega (BERRY FIELD e SENCHA no estoque de mentira)');
  assert.strictEqual(r.lotes, true, 'a validade chega como lista de lotes');
  assert.ok(r.clientes >= 0, 'a conta das campanhas da própria tela roda sobre o pacote do servidor');
});

test('ESP-SUG-01: anotar na Lista de espera com "Pedir no próximo pedido" marca a ⭐ (contagem de clientes, sem o nome); desmarcado não marca; cancelar tira', async () => {
  const sugDe = async (cod) => ((await (await pedir('dono1', '/api/sugestoes?loja=l1')).json()).itens || []).filter((s) => s.cod === cod && s.st === 'aberta');
  // BERRY FIELD ainda sem estrela, com 400 g na loja: entra mesmo assim (qualquer produto), sem justificativa
  assert.strictEqual((await sugDe('10')).length, 0);
  const r = await post('vend1', '/api/espera?loja=l1', { loja: 'l1', cliente: { nome: 'Fulana Espera', celular: '62933334444' }, itens: [{ desc: 'BERRY FIELD', cod: '10', qtd: 1 }], pedir: true });
  assert.strictEqual(r.status, 200, await r.clone().text());
  const j = await r.json();
  assert.deepStrictEqual(j.estrelas.map((x) => x.desc), ['BERRY FIELD']);
  const [s] = await sugDe('10');
  assert.ok(s, 'a estrela apareceu nas Sugestões');
  assert.strictEqual(s.esperando, 1, 'com quantos clientes esperam');
  assert.doesNotMatch(JSON.stringify(await (await pedir('dono1', '/api/sugestoes?loja=l1')).json()), /Fulana|33334444/, 'nunca o cliente nas Sugestões');
  // desmarcado: só a lista de espera, nenhuma estrela
  const r2 = await post('vend1', '/api/espera?loja=l1', { loja: 'l1', cliente: { nome: 'Beltrana', celular: '62955556666' }, itens: [{ desc: 'SENCHA', cod: '11', qtd: 1 }], pedir: false });
  assert.deepStrictEqual((await r2.json()).estrelas, []);
  // cancelar o pedido: ninguém mais espera o BERRY FIELD → a estrela que nasceu da Lista de espera sai
  assert.strictEqual((await post('vend1', `/api/espera/${j.pedido.id}/cancelar?loja=l1`, { loja: 'l1' })).status, 200);
  assert.strictEqual((await sugDe('10')).length, 0);
});
