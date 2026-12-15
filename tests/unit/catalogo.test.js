// Catálogo online de chás (CAT-01…22): a conta pura, o link e as rotas com permissão (dados fictícios)
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
fs.writeFileSync(CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja 1' }, { id: 'l2', nome: 'Loja 2' }], usuarios: {} }));
const C = require('../../src/config');
const CAT = require('../../src/catalogo');
const PAG = require('../../src/catalogo-pagina');

const ITENS = [
  { cod: '11124', desc: 'CHÁ FICTÍCIO DA MANHÃ', un: 'Kg', qtd: 0.5, tipoProd: 'granel', custo: 99 },
  { cod: '11125', desc: 'INFUSÃO FICTÍCIA CALMA', un: 'Kg', qtd: 1.2, tipoProd: 'granel', custo: 99 },
  { cod: '11126', desc: 'CHÁ ACABADO', un: 'Kg', qtd: 0, tipoProd: 'granel' },
  { cod: '50001', desc: 'LATA FICTÍCIA 100G', un: 'Un', qtd: 2, tipoProd: 'envasado' },
  { cod: '50002', desc: 'LATA FICTÍCIA GRANDE', un: 'Un', qtd: 3, tipoProd: 'envasado' },
  { cod: '70001', desc: 'CANECA', un: 'Un', qtd: 10, tipoProd: null },
  { cod: '80149', desc: 'SACO KRAFT PEQUENO', un: 'Kg', qtd: 5, tipoProd: 'granel' },
];
const GRUPOS = { 11124: 'CHÁ VERDE AROMATIZADO', 11125: 'INFUSÕES', 50001: 'CHÁS ENVASADOS', 50002: 'TEA MOMENTS', 80149: 'ACESSÓRIOS' };
const SITE = [
  { sku: '111242', produto: 'Chá Fictício da Manhã - Tea Shop', url: '/products/cha-ficticio?variant=1', imgs: ['https://cdn.shopify.com/a.jpg'] },
  { sku: '111252', produto: 'Infusão Fictícia Calma', url: '/products/infusao-calma?variant=2', imgs: ['https://cdn.shopify.com/b.jpg'] },
  { sku: '50001', produto: 'Lata Fictícia', url: '/products/lata-ficticia', imgs: ['https://cdn.shopify.com/c.jpg'] },
];
const FICHAS = {
  'cha-ficticio': { descricao: 'Texto fictício.', beneficios: 'Energético e rico em antioxidantes, ajuda no foco.', ingredientes: 'Chá verde, limão.', preparo: 'Temperatura da água: 80°C' },
  'infusao-calma': { descricao: 'Outro texto.', beneficios: 'Calmante, ajuda a relaxar e favorece o sono.', ingredientes: 'Camomila, maçã.' },
};
const montar = (funcs) => CAT.montar({ estoque: { itens: ITENS }, grupoDe: (c) => GRUPOS[c] || '', idx: CAT.indiceSite(SITE), fichas: FICHAS, funcs });

test('CAT-01: só chá a granel e envasado com estoque; nada de acessório, saco ou zerado', () => {
  const chas = montar();
  assert.deepStrictEqual(chas.map((c) => c.cod).sort(), ['11124', '11125', '50001', '50002']);
});

test('CAT-14: acessórios do grupo ACESSÓRIOS entram num grupo próprio no fim, com a opção da loja (vem ligada)', () => {
  const itens = [...ITENS,
    { cod: '20018', desc: 'MUG FICTÍCIA AZUL', un: 'Un', qtd: 2, tipoProd: null },
    { cod: '20019', desc: 'BULE FICTÍCIO', un: 'Un', qtd: 6, tipoProd: null },
    { cod: '20020', desc: 'SACOLA FICTÍCIA', un: 'Un', qtd: 40, tipoProd: null },
    { cod: '20021', desc: 'INFUSOR ESGOTADO', un: 'Un', qtd: 0, tipoProd: null },
    { cod: '20022', desc: 'COPO DO TEA ROOM', un: 'Un', qtd: 9, tipoProd: null }];
  const grupos = { ...GRUPOS, 20018: 'ACESSÓRIOS', 20019: 'ACESSORIOS', 20020: 'ACESSÓRIOS', 20021: 'ACESSÓRIOS', 20022: 'TEA ROOM' };
  const site = [...SITE, { sku: '20018', produto: 'Mug Fictícia Azul - Tea Shop', url: '/products/mug-azul', imgs: ['https://cdn.shopify.com/m.jpg'] }];
  const chas = CAT.montar({ estoque: { itens }, grupoDe: CAT.grupoDoMapa(grupos), idx: CAT.indiceSite(site), fichas: FICHAS });
  const ac = chas.filter((c) => c.acess);
  assert.deepStrictEqual(ac.map((c) => c.cod).sort(), ['20018', '20019'], 'sem sacola, sem zerado e só do grupo ACESSÓRIOS');
  const mug = ac.find((c) => c.cod === '20018');
  assert.strictEqual(mug.tipo, 'Acessórios');
  assert.strictEqual(mug.nome, 'Mug Fictícia Azul');
  assert.strictEqual(mug.ultimas, true, '2 unidades ou menos');
  assert.deepStrictEqual(mug.funcs, [], 'acessório não ganha funcionalidade sozinho');
  assert.strictEqual(CAT.cfgDe({}).acessorios, true);
  const cfg = CAT.cfgDe({ catalogo: { semFoto: true } });
  const pub = CAT.paraPublico(chas, cfg, CAT.FUNCS_PADRAO);
  const g = CAT.agrupar(pub, CAT.FUNCS_PADRAO);
  assert.strictEqual(g.tipos[g.tipos.length - 1].nome, 'Acessórios', 'no fim, por tipo');
  assert.strictEqual(g.funcs[g.funcs.length - 1].nome, 'Acessórios', 'no fim, por funcionalidade (não se mistura com "Outros")');
  assert.ok(!g.funcs.find((x) => x.nome === 'Outros').chas.some((c) => c.acess));
  const fora = CAT.paraPublico(chas, CAT.cfgDe({ catalogo: { semFoto: true, acessorios: false } }), CAT.FUNCS_PADRAO);
  assert.ok(!fora.some((c) => c.acess), 'desligado, nenhum acessório');
  assert.deepStrictEqual(CAT.validarCfg({ acessorios: false }, CAT.cfgDe({})).ok.acessorios, false);
  assert.match(CAT.mensagemPedido('L', ['Mug Fictícia Azul', 'Lata Fictícia'], pub), /quero estes produtos:/);
  assert.match(CAT.mensagemPedido('L', ['Lata Fictícia'], pub), /quero este chá:/);
  const html = PAG.pagina({ loja: 'L', pub, todos: pub, grupos: g, ordem: 'tipo', whats: '' });
  assert.match(html, /<h1>Nossos chás e acessórios de hoje<\/h1>/);
  assert.ok(!/20018|20019/.test(html), 'sem código');
});

test('CAT-16: margem de segurança — chá a granel só acima de 130 g livres; envasado e acessório só com 2 ou mais', () => {
  const itens = [
    { cod: '11124', desc: 'CHÁ A', un: 'Kg', qtd: 0.13, tipoProd: 'granel' },
    { cod: '11125', desc: 'CHÁ B', un: 'Kg', qtd: 0.131, tipoProd: 'granel' },
    { cod: '50001', desc: 'LATA', un: 'Un', qtd: 1, tipoProd: 'envasado' },
    { cod: '50002', desc: 'LATA DUAS', un: 'Un', qtd: 2, tipoProd: 'envasado' },
    { cod: '20018', desc: 'MUG UMA', un: 'Un', qtd: 1, tipoProd: null },
    { cod: '20019', desc: 'MUG DUAS', un: 'Un', qtd: 2, tipoProd: null }];
  const grupos = { 11124: 'INFUSÕES', 11125: 'INFUSÕES', 50001: 'CHÁS ENVASADOS', 50002: 'CHÁS ENVASADOS', 20018: 'ACESSÓRIOS', 20019: 'ACESSÓRIOS' };
  const cods = CAT.montar({ estoque: { itens }, grupoDe: CAT.grupoDoMapa(grupos) }).map((c) => c.cod).sort();
  assert.deepStrictEqual(cods, ['11125', '20019', '50002']);
  // a margem conta sobre o livre (depois da reserva de encomenda)
  const res = CAT.montar({ estoque: { itens }, grupoDe: CAT.grupoDoMapa(grupos), livreDe: (i) => (i.cod === '11125' ? 0.1 : Number(i.qtd)) }).map((c) => c.cod);
  assert.ok(!res.includes('11125'));
  assert.strictEqual(CAT.MIN_GRANEL_KG, 0.13);
  assert.strictEqual(CAT.MIN_ACESS_UN, 2);
  assert.strictEqual(CAT.MIN_ENVASADO_UN, 2);
});

test('CAT-03: selo "Últimas unidades" — granel < 700 g, envasado ≤ 2', () => {
  const s = Object.fromEntries(montar().map((c) => [c.cod, c.ultimas]));
  assert.deepStrictEqual(s, { 11124: true, 11125: false, 50001: true, 50002: false });
});

test('CAT-04: foto do chá a granel pelo código do pacote do site; nome do site sem " - Tea Shop"; tipo sem puro/aromatizado', () => {
  const c = montar().find((x) => x.cod === '11124');
  assert.strictEqual(c.foto, 'https://cdn.shopify.com/a.jpg');
  assert.strictEqual(c.nome, 'Chá Fictício da Manhã');
  assert.strictEqual(c.tipo, 'Chá verde');
  assert.strictEqual(CAT.tipoNome('TEA MOMENTS'), 'Chás envasados');
  assert.strictEqual(CAT.tipoNome(''), 'Outros chás');
  assert.strictEqual(montar().find((x) => x.cod === '50002').foto, null);
});

test('CAT-04: chá a granel cadastrado como MATÉRIA PRIMA ganha o tipo dos pacotes (sem sachê) ou, sem pacote, do nome', () => {
  const g = CAT.grupoDoMapa(new Map([
    ['11124', 'MATÉRIA PRIMA'], ['111241', 'CHÁ BRANCO AROMATIZADO'], ['111242', 'CHÁ BRANCO AROMATIZADO'], ['11124.I', 'SACHÊS PIRAMIDAIS'],
    ['29114', 'MATERIA PRIMA'], ['291141', 'SACHÊS PIRAMIDAIS'], ['291142', 'SACHÊS PIRAMIDAIS'], ['29114.50g', 'INFUSÕES'],
    ['33333', 'MATÉRIA PRIMA'], ['50001', 'CHÁS ENVASADOS'],
  ]));
  assert.strictEqual(g('11124', true), 'CHÁ BRANCO AROMATIZADO');
  assert.strictEqual(g('29114', true), 'INFUSÕES');
  assert.strictEqual(g('33333', true), '');
  assert.strictEqual(g('50001', false), 'CHÁS ENVASADOS');
  assert.strictEqual(CAT.tipoNome('MATÉRIA PRIMA'), 'Outros chás');
  assert.strictEqual(CAT.tipoPeloNome('Chá Branco Fresh Melon'), 'Chá branco');
  assert.strictEqual(CAT.tipoPeloNome('Rooibos Laranja'), 'Infusões');
  const chas = CAT.montar({ estoque: { itens: [{ cod: '33333', desc: 'CHA VERDE TESTE', qtd: 1, tipoProd: 'granel' }, { cod: '11124', desc: 'X', qtd: 1, tipoProd: 'granel' }] }, grupoDe: g });
  assert.deepStrictEqual(chas.map((c) => c.tipo).sort(), ['Chá branco', 'Chá verde']);
});

test('CAT-05: Antioxidante, Diurético e Depurativo pelos benefícios e na lista já salva da loja', () => {
  assert.deepStrictEqual(CAT.autoFuncs({ beneficios: 'Rico em antioxidantes, diurético e depurativo do sangue.' }, 'CHÁ VERDE').sort(), ['antioxidante', 'depurativo', 'diuretico']);
  const dir = path.join(tmp, 'l2'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'catalogo-funcs.json'), JSON.stringify({ lista: [{ id: 'relaxar', nome: 'Relaxar' }, { id: 'f-x', nome: 'diuretico' }], marc: {} }));
  const ids = CAT.lerFuncs('l2').lista.map((f) => f.id);
  assert.ok(ids.includes('antioxidante') && ids.includes('depurativo') && ids.includes('sono'));
  assert.ok(!ids.includes('diuretico'), 'a loja já tinha criado "diuretico": não repete');
});

test('CAT-05: funcionalidades marcadas sozinhas pelos benefícios; "Sem cafeína" só na infusão sem ingrediente com cafeína', () => {
  const ch = Object.fromEntries(montar().map((c) => [c.cod, c.funcs]));
  assert.deepStrictEqual(ch['11124'].sort(), ['antioxidante', 'energia', 'foco']);
  assert.deepStrictEqual(ch['11125'].sort(), ['relaxar', 'semcafeina', 'sono']);
  assert.deepStrictEqual(CAT.autoFuncs({ beneficios: 'x', ingredientes: 'Hibisco, chá verde' }, 'INFUSÕES'), []);
});

test('CAT-05: a marcação da equipe vale mais que a do site', () => {
  const c = montar({ lista: CAT.FUNCS_PADRAO, marc: { 11124: ['detox'] } }).find((x) => x.cod === '11124');
  assert.deepStrictEqual(c.funcs, ['detox']);
  assert.strictEqual(c.auto, false);
});

test('CAT-02: a página pública recebe só nome, tipo, funcionalidades, foto, selo e ficha (nunca código, quantidade, custo)', () => {
  const pub = CAT.paraPublico(montar(), CAT.cfgDe({}), CAT.FUNCS_PADRAO);
  assert.strictEqual(pub.length, 3, 'sem foto fica de fora por padrão');
  for (const p of pub) assert.deepStrictEqual(Object.keys(p).sort(), ['acess', 'ficha', 'foto', 'fotos', 'funcs', 'nome', 'tipo', 'ultimas']);
  assert.strictEqual(CAT.paraPublico(montar(), CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO).length, 4);
  assert.ok(CAT.paraPublico(montar(), CAT.cfgDe({ catalogo: { selo: false } }), CAT.FUNCS_PADRAO).every((p) => p.ultimas === false));
  const html = PAG.pagina({ loja: 'Loja Fictícia', em: new Date().toISOString(), pub, grupos: CAT.agrupar(pub, CAT.FUNCS_PADRAO), ordem: 'tipo', whats: '5562999990000' });
  assert.ok(!/11124|R\$|0,5|custo/i.test(html), 'sem código, preço nem quantidade');
  assert.ok(!/<script/i.test(html), 'sem JavaScript');
  assert.match(html, /wa\.me\/5562999990000/);
  assert.match(html, /Os valores a loja informa pelo WhatsApp/);
  const semWhats = PAG.pagina({ loja: 'L', pub, grupos: CAT.agrupar(pub), ordem: 'tipo', whats: '' });
  assert.ok(!/wa\.me|WhatsApp/.test(semWhats), 'sem número, sem botão e sem falar em WhatsApp');
  assert.match(semWhats, /Pergunte na loja sobre este chá/);
  assert.ok(!/<img src="javascript/i.test(PAG.pagina({ loja: 'L', pub: [{ ...pub[0], foto: 'javascript:alert(1)' }], grupos: { tipos: [], funcs: [] }, ordem: 'tipo' })));
});

test('CAT-21: a foto abre grande numa janela sem JavaScript, com as outras fotos do site (até 4, só de HOSTS_FOTO)', () => {
  const f = (n) => `https://cdn.shopify.com/s/files/1/x/mug-${n}.jpg`;
  const pub = [{ nome: 'Mug Fictícia', tipo: 'Acessórios', acess: true, funcs: [], foto: f(1), fotos: [f(1), f(2), 'https://outro.site/m.jpg', f(3), f(4), f(5)], ultimas: false, ficha: null },
    { nome: 'Chá Sem Foto', tipo: 'Chás', funcs: [], foto: null, fotos: [], ultimas: false, ficha: null }];
  const html = PAG.pagina({ loja: 'L', pub, todos: pub, grupos: CAT.agrupar(pub), ordem: 'tipo', whats: '5562999990000' });
  assert.ok(!/<script/i.test(html), 'sem JavaScript');
  assert.strictEqual((html.match(/class="zoom-in"/g) || []).length, 1, 'uma janela só para quem tem foto');
  assert.match(html, /<label class="foto zoomavel" for="z0"/);
  assert.ok(!/outro\.site/.test(html), 'foto de outro servidor nunca');
  assert.strictEqual((html.match(/class="zth"/g) || []).length, 4, 'até 4 fotos');
  assert.match(html, /mug-1\.jpg\?width=900/);
  assert.match(html, /form="sem-envio"/, 'a troca de foto não vai no formulário');
  assert.match(html, /<label class="sel zq" for="s\d+"/, '"＋ Quero" na janela marca a mesma caixinha');
  assert.ok(!/id="z0"[^>]*name=/.test(html), 'a caixinha da janela não vai no formulário');
  // paraPublico leva as fotos do site, nunca mais de 4
  const um = CAT.paraPublico([{ nome: 'X', tipo: 'T', funcs: [], foto: f(1), fotos: [f(1), f(2), f(3), f(4), f(5)], ultimas: false }], CAT.cfgDe({}), CAT.FUNCS_PADRAO);
  assert.strictEqual(um[0].fotos.length, 4);
});

test('CAT-07: agrupar por tipo e por funcionalidade, com "Outros" para quem não tem nenhuma', () => {
  const pub = CAT.paraPublico(montar(), CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO);
  const g = CAT.agrupar(pub, CAT.FUNCS_PADRAO);
  assert.deepStrictEqual(g.tipos.map((t) => t.nome), ['Infusões', 'Chá verde', 'Chás envasados']);
  assert.strictEqual(g.funcs[g.funcs.length - 1].nome, 'Outros');
});

test('CAT-09: WhatsApp da loja aceita DDD + número e põe o 55', () => {
  assert.deepStrictEqual(CAT.validarWhats('(62) 99999-0000'), { ok: '5562999990000' });
  assert.deepStrictEqual(CAT.validarWhats(''), { ok: '' });
  assert.ok(CAT.validarWhats('123').erro);
});

test('CAT-08: o link é fixo por loja, muda com a versão e o código errado não abre nada', () => {
  const a = CAT.codigoDe('l1', 0);
  assert.strictEqual(a, CAT.codigoDe('l1', 0));
  assert.notStrictEqual(a, CAT.codigoDe('l1', 1));
  assert.notStrictEqual(a, CAT.codigoDe('l2', 0));
  assert.strictEqual(CAT.lojaDoCodigo(a).id, 'l1');
  assert.strictEqual(CAT.lojaDoCodigo('x'.repeat(24)), null);
  assert.strictEqual(CAT.lojaDoCodigo('../../etc'), null);
  assert.strictEqual(fs.statSync(path.join(C.CONFIG_DIR, 'catalogo.key')).mode & 0o077, 0, 'chave só do dono do arquivo');
});

test('CAT-05: lista de funcionalidades por loja — criar, renomear, sem repetir', () => {
  const f = CAT.criarFunc('l1', 'Gestantes');
  assert.throws(() => CAT.criarFunc('l1', 'gestantes'), /Já existe/);
  assert.throws(() => CAT.criarFunc('l1', 'x'), /2 a 30/);
  CAT.renomearFunc('l1', f.id, 'Para gestantes');
  assert.ok(CAT.lerFuncs('l1').lista.some((x) => x.nome === 'Para gestantes'));
  assert.ok(!CAT.lerFuncs('l2').lista.some((x) => x.id === f.id), 'a lista é de cada loja');
  assert.throws(() => CAT.marcar('l1', '11124', ['nao-existe']), /não encontrada/);
  assert.deepStrictEqual(CAT.marcar('l1', '11124', ['sono']), ['sono']);
  assert.strictEqual(CAT.marcar('l1', '11124', null), null);
});

// ---------- rotas ----------
const PORTA = require('./_porta')(8250, 50); // faixa só deste arquivo
const BASE = `http://127.0.0.1:${PORTA}`;
let srv;
const cookies = {};
before(async () => {
  const senha = await C.hashSenhaAsync('senha-teste-123');
  const u = (perfil, extra) => ({ senha, perfil, lojas: ['l1'], ativo: true, ...extra });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja 1', whatsapp: '5562999990000' }, { id: 'l2', nome: 'Loja 2' }],
    usuarios: { dono: u('franqueado'), ger_est: u('gerente', { telas: ['estoque'], telasV: 8 }), ger_sem: u('gerente', { telas: ['resumo'], telasV: 8 }), ger_cat: u('gerente', { telas: ['catalogo'], telasV: 9 }), ger_so_est: u('gerente', { telas: ['estoque'], telasV: 9 }), vend: u('vendedor', { vendedor: 'ANA' }) },
  }));
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '../..'), env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-catalogo', NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] });
  await require('./_subir')(srv, BASE);
  for (const nome of ['dono', 'ger_est', 'ger_sem', 'ger_cat', 'ger_so_est', 'vend']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `usuario=${nome}&senha=senha-teste-123` });
    cookies[nome] = (r.headers.get('set-cookie') || '').split(';')[0];
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});
const pedir = (nome, url, opt = {}) => fetch(BASE + url, { ...opt, headers: { Cookie: cookies[nome] || '', 'Content-Type': 'application/json', ...(opt.headers || {}) } });

test('CAT-06/15: a tela é do franqueado e do gerente com Compartilhar catálogo; vendedora e gerente sem a tela, não', async () => {
  assert.strictEqual((await pedir('dono', '/api/catalogo?loja=l1')).status, 200);
  assert.strictEqual((await pedir('ger_est', '/api/catalogo?loja=l1')).status, 200);
  assert.strictEqual((await pedir('ger_sem', '/api/catalogo?loja=l1')).status, 403);
  assert.strictEqual((await pedir('vend', '/api/catalogo?loja=l1')).status, 403);
  assert.strictEqual((await pedir('dono', '/api/catalogo?loja=l2')).status, 400, 'loja de outro franqueado');
  // CAT-15: tela própria — o gerente com só "Compartilhar catálogo" entra; com só o Estoque (já na lista nova), não;
  // quem já tinha o Estoque antes ganhou a tela na mudança (ger_est, telasV 8)
  assert.strictEqual((await pedir('ger_cat', '/api/catalogo?loja=l1')).status, 200);
  assert.strictEqual((await pedir('ger_so_est', '/api/catalogo?loja=l1')).status, 403);
  const d = await (await pedir('dono', '/api/catalogo?loja=l1')).json();
  assert.match(d.link, /^\/catalogo\/[A-Za-z0-9_-]{24}$/);
  assert.strictEqual(d.podeLink, true);
  assert.strictEqual((await (await pedir('ger_est', '/api/catalogo?loja=l1')).json()).podeLink, false);
});

test('CAT-11: "Ler as fichas agora" exige X-Painel e é só de admin e franqueado', async () => {
  const H = { 'X-Painel': '1' };
  assert.strictEqual((await pedir('dono', '/api/catalogo/fichas-agora?loja=l1', { method: 'POST' })).status, 403);
  assert.strictEqual((await pedir('ger_est', '/api/catalogo/fichas-agora?loja=l1', { method: 'POST', headers: H })).status, 403);
  assert.strictEqual((await pedir('dono', '/api/catalogo/fichas-agora?loja=l2', { method: 'POST', headers: H })).status, 400, 'loja de outro franqueado');
  const r = await pedir('dono', '/api/catalogo/fichas-agora?loja=l1', { method: 'POST', headers: H });
  assert.strictEqual(r.status, 400, 'sem chá em estoque na loja de teste: nada para ler (e nada vai ao site)');
  assert.match((await r.json()).erro, /Nenhum chá em estoque/);
});

test('CAT-12: busca de um campo só — nome, tipo, funcionalidade ou ingrediente, sem acento; todas as palavras', () => {
  const pub = CAT.paraPublico(montar(), CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO);
  assert.deepStrictEqual(CAT.buscar(pub, 'CAMOMÍLA').map((c) => c.nome), ['Infusão Fictícia Calma']);
  assert.deepStrictEqual(CAT.buscar(pub, 'cha verde limao').map((c) => c.nome), ['Chá Fictício da Manhã'], 'tipo + ingrediente');
  assert.strictEqual(CAT.buscar(pub, '').length, pub.length);
  assert.strictEqual(CAT.buscar(pub, 'xyz').length, 0);
  const p = CAT.lerPedido({ q: ' a'.repeat(80), c: ['A', 'A', { x: 1 }, 'B'], v: 'func', acao: 'enviar' });
  assert.ok(p.q.length <= 60);
  assert.deepStrictEqual(p.sel, ['A', 'B'], 'sem repetir e sem lixo');
  assert.strictEqual(CAT.lerPedido({ q: 'x', limpar: '1' }).q, '');
});

test('CAT-13: a lista enviada à loja só leva chás que estão no catálogo agora; a página continua sem JavaScript', () => {
  const pub = CAT.paraPublico(montar(), CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO);
  const msg = CAT.mensagemPedido('Loja X', ['Infusão Fictícia Calma', 'Chá que não existe', 'Lata Fictícia'], pub);
  assert.strictEqual(msg, 'Olá! Vi o catálogo da Loja X e quero estes chás:\n• Infusão Fictícia Calma\n• Lata Fictícia');
  assert.strictEqual(CAT.mensagemPedido('Loja X', ['nada'], pub), null);
  const html = PAG.pagina({ loja: 'L', pub, todos: pub, grupos: CAT.agrupar(pub), ordem: 'tipo', whats: '5562999990000', sel: ['Lata Fictícia'], q: '' });
  assert.ok(!/<script/i.test(html));
  assert.match(html, /<form method="get"/);
  assert.match(html, /name="c"[^>]*value="Lata Fictícia"[^>]*checked/);
  assert.match(html, /name="acao" value="enviar"/);
  const sem = PAG.pagina({ loja: 'L', pub, todos: pub, grupos: CAT.agrupar(pub), ordem: 'tipo', whats: '' });
  assert.ok(!/name="c"/.test(sem) && !/value="enviar"/.test(sem), 'sem WhatsApp da loja, sem escolher nem enviar');
  assert.match(sem, /name="q"/, 'a busca continua');
});

test('CAT-13: a lista pronta abre o aplicativo do WhatsApp pelo toque (whatsapp://) e deixa o site de reserva', () => {
  const msg = 'Olá! Vi o catálogo da L e quero este chá:\n• Chá & Cia';
  const h = PAG.paginaPronta({ loja: 'L', msg, whats: '5562999990000', voltar: '/catalogo/X?c=Ch%C3%A1', demo: false });
  const t = encodeURIComponent(msg);
  assert.ok(h.includes('href="whatsapp://send?phone=5562999990000&amp;text=' + t + '"'));
  assert.ok(h.includes('href="https://wa.me/5562999990000?text=' + t + '"'), 'reserva: o site do WhatsApp');
  assert.ok(!/<script|<form/i.test(h), 'sem JavaScript e sem formulário');
  assert.match(h, /Chá &amp; Cia/);
});

test('CAT-13: "Enviar" na apresentação só mostra a mensagem; nome que não está no catálogo volta para a página', async () => {
  const pag = await (await fetch(BASE + '/catalogo/demo')).text();
  const nome = /class="sel-in"[^>]*value="([^"]+)"/.exec(pag)[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  const r = await fetch(BASE + '/catalogo/demo?acao=enviar&c=' + encodeURIComponent(nome), { redirect: 'manual' });
  assert.strictEqual(r.status, 200);
  const t = await r.text();
  assert.match(t, /Sua lista está pronta/);
  assert.match(t, /Apresentação: na loja de verdade/);
  assert.ok(!/whatsapp:\/\/|wa\.me/.test(t), 'a apresentação nunca leva ao WhatsApp');
  assert.match(t, /href="\/catalogo\/demo\?c=[^"]+"[^>]*>← Voltar/, 'voltar sem o enviar, com a escolha');
  assert.ok(t.includes('• '));
  const r2 = await fetch(BASE + '/catalogo/demo?acao=enviar&c=Inventado', { redirect: 'manual' });
  assert.match(await r2.text(), /<form method="get"/);
  assert.match(r2.headers.get('content-security-policy'), /form-action 'self';/);
});

test('CAT-06: gravar exige X-Painel; link novo só admin e franqueado e derruba o antigo', async () => {
  assert.strictEqual((await pedir('dono', '/api/catalogo/cfg?loja=l1', { method: 'PUT', body: JSON.stringify({ selo: false }) })).status, 403);
  const H = { 'X-Painel': '1' };
  assert.strictEqual((await pedir('dono', '/api/catalogo/cfg?loja=l1', { method: 'PUT', headers: H, body: JSON.stringify({ ordem: 'func' }) })).status, 200);
  assert.strictEqual((await pedir('ger_est', '/api/catalogo/link-novo?loja=l1', { method: 'POST', headers: H })).status, 403);
  const antes = (await (await pedir('dono', '/api/catalogo?loja=l1')).json()).link;
  assert.strictEqual((await fetch(BASE + antes)).status, 200, 'página pública sem login');
  const novo = await (await pedir('dono', '/api/catalogo/link-novo?loja=l1', { method: 'POST', headers: H })).json();
  assert.notStrictEqual(novo.link, antes);
  const r = await fetch(BASE + antes);
  assert.strictEqual(r.status, 404);
  assert.match(await r.text(), /Peça o link novo à loja/);
  const pub = await fetch(BASE + novo.link);
  assert.strictEqual(pub.status, 200);
  assert.match(pub.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(pub.headers.get('x-robots-tag'), /noindex/);
});

test('CAT-09: WhatsApp da loja — o franqueado grava em Configurações; número inválido é recusado', async () => {
  const H = { 'X-Painel': '1' };
  assert.strictEqual((await pedir('dono', '/api/admin/lojas/l1', { method: 'PUT', headers: H, body: JSON.stringify({ whatsapp: '123' }) })).status, 400);
  assert.strictEqual((await pedir('dono', '/api/admin/lojas/l1', { method: 'PUT', headers: H, body: JSON.stringify({ whatsapp: '62 98888-7777' }) })).status, 200);
  assert.strictEqual(JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).lojas.find((l) => l.id === 'l1').whatsapp, '5562988887777');
});

test('CAT-10: apresentação — página e tela com chás fictícios, sem login', async () => {
  const r = await fetch(BASE + '/catalogo/demo?loja=demo-centro');
  assert.strictEqual(r.status, 200);
  assert.match(await r.text(), /Apresentação: chás e loja fictícios/);
  const d = await (await fetch(BASE + '/api/demo/catalogo?loja=demo-centro')).json();
  assert.ok(d.chas.length > 10 && d.demo === true);
  assert.ok(d.chas.every((c) => !('qtd' in c) && !('custo' in c)));
});

// ---------- Espaço Gourmet (CAT-18) ----------
const EG = require('../../src/catalogo-eg');
const TAB_EG = { itens: [
  { cod: '9001', desc: 'CHA NA XICARA', grupo: 'ESPAÇO GOURMET (Xícara EG)', preco: 14 },
  { cod: '9002', desc: 'CHA TAKE AWAY 400ML', grupo: 'ESPAÇO GOURMET (Take Aways)', preco: 12 },
  { cod: '9003', desc: 'PÃO DE QUEIJO', grupo: 'ESPAÇO GOURMET', preco: 9 },
  { cod: '9004', desc: 'CHAI LATTE', grupo: 'ESPAÇO GOURMET (Take Aways)', preco: 18.5 },
  { cod: '9005', desc: 'TAXA DE SERVICO', grupo: 'ESPAÇO GOURMET', preco: 3 },
  { cod: '9006', desc: 'BULE PARA 2 PESSOAS', grupo: 'TEA ROOM (BULE PARA 2 PESSOAS)', preco: 32 },
  { cod: '9007', desc: 'BOLO DE CHÁ VERDE', grupo: 'TEA ROOM', preco: 11 },
  { cod: '9008', desc: 'ADICIONAL DE LEITE', grupo: 'TEA ROOM', preco: 3.9 },
  { cod: '11124', desc: 'CHÁ FICTÍCIO DA MANHÃ', grupo: 'CHÁ VERDE AROMATIZADO', preco: 40 },
] };

test('CAT-18: itens do EG pelo grupo do cadastro (ESPAÇO GOURMET / TEA ROOM), sem taxa; xícara e take away sugeridos pelo nome', () => {
  const it = EG.itensEg(TAB_EG);
  assert.deepStrictEqual(it.map((i) => i.cod).sort(), ['9001', '9002', '9003', '9004', '9006', '9007', '9008']);
  const r = EG.resolver(EG.ler('l1'), it);
  assert.strictEqual(r.xicara, '9001'); assert.strictEqual(r.take, '9002');
  assert.strictEqual(r.precoXicara, 14); assert.strictEqual(r.precoTake, 12);
  assert.ok(!r.itens.some((i) => i.cod === '9001' || i.cod === '9002'), 'xícara e take away não viram item');
  assert.ok(r.itens.every((i) => i.disp === false), 'item novo começa fora (decisão do dono)');
  const sec = Object.fromEntries(r.itens.map((i) => [i.cod, i.secao]));
  assert.deepStrictEqual(sec, { 9003: 'com', 9004: 'beb', 9006: 'bule', 9007: 'com', 9008: 'comp' }, '"Aparece em" adivinhado pelo nome (bolo de chá é de comer; "Bule…" é bule)');
});

test('CAT-18: alterar — uma mudança por vez, só itens do cadastro e chás da loja', () => {
  const it = EG.itensEg(TAB_EG), chas = new Set(['11124', '11125']);
  assert.throws(() => EG.alterar('l1', { disp: { cod: '9999', on: true } }, it, chas), /não encontrado/);
  assert.throws(() => EG.alterar('l1', { disp: { cod: '9005', on: true } }, it, chas), /não encontrado/, 'taxa não é item');
  assert.throws(() => EG.alterar('l1', { secao: { cod: '9003', v: 'xx' } }, it, chas), /Bebidas, Para comer, Bule ou Complemento/);
  assert.throws(() => EG.alterar('l1', { cha: { cod: '99999', on: true } }, it, chas), /não encontrado/);
  assert.throws(() => EG.alterar('l1', {}, it, chas), /Nada para mudar/);
  EG.alterar('l1', { disp: { cod: '9003', on: true } }, it, chas);
  EG.alterar('l1', { disp: { cod: '9004', on: true } }, it, chas);
  EG.alterar('l1', { secao: { cod: '9003', v: 'beb' } }, it, chas);
  EG.alterar('l1', { cha: { cod: '11124', on: true } }, it, chas);
  EG.alterar('l1', { take: '' }, it, chas);
  const r = EG.resolver(EG.ler('l1'), it);
  assert.strictEqual(r.xicara, '9001', 'a primeira escolha guarda a outra sugestão');
  assert.strictEqual(r.take, null);
  assert.ok(r.itens.some((i) => i.cod === '9002'), 'sem take away escolhido, o item volta à lista');
  assert.deepStrictEqual([...r.chas], ['11124']);
  assert.strictEqual(r.itens.find((i) => i.cod === '9003').secao, 'beb');
  EG.alterar('l1', { secao: { cod: '9003', v: null } }, it, chas);
  assert.strictEqual(EG.resolver(EG.ler('l1'), it).itens.find((i) => i.cod === '9003').secao, 'com', '"voltar" ao sugerido');
  assert.deepStrictEqual(EG.ler('l2').chas, [], 'cada loja tem o seu');
});

test('CAT-18: a aba mostra preço só no EG (preço de venda), chás marcados sem depender do estoque; lista da cliente com os nomes do EG', () => {
  const it = EG.itensEg(TAB_EG);
  const r = EG.resolver({ xicara: null, take: null, escolheu: false, disp: { 9003: true, 9006: true }, secao: {}, chas: ['11126'] }, it);
  const base = { estoque: { itens: ITENS }, grupoDe: (c) => GRUPOS[c] || '', idx: CAT.indiceSite(SITE), fichas: FICHAS, funcs: CAT.lerFuncs('l2') };
  const chasEg = CAT.todosChas({ ...base, so: r.chas });
  assert.deepStrictEqual(chasEg.map((c) => c.cod), ['11126'], 'chá zerado no estoque entra no EG');
  const pub = EG.paraPublico(r, chasEg, CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO);
  assert.deepStrictEqual(Object.keys(pub).sort(), ['chas', 'comps', 'secoes', 'take', 'xicara']);
  assert.deepStrictEqual(pub.comps, [], 'complemento fora (não disponível) não aparece');
  assert.strictEqual(pub.xicara, 14);
  for (const c of pub.chas) assert.deepStrictEqual(Object.keys(c).sort(), ['bules', 'eg', 'ficha', 'foto', 'fotos', 'funcs', 'nome', 'take', 'tipo', 'ultimas', 'xicara']);
  assert.deepStrictEqual(pub.chas[0].bules, [{ nome: 'Bule para 2 Pessoas', preco: 32 }], 'o bule é forma de servir do chá (CAT-20), não item solto');
  assert.deepStrictEqual(pub.secoes, [{ nome: 'Para comer', itens: [{ nome: 'Pão de Queijo', preco: 9, desc: '', foto: null }] }]);
  assert.strictEqual(EG.paraPublico(r, chasEg, CAT.cfgDe({}), CAT.FUNCS_PADRAO).chas.length, 0, 'sem foto fica fora, como no catálogo');
  const pubCat = CAT.paraPublico(montar(), CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO);
  const nomes = EG.nomesPedido(pub);
  const msg = CAT.mensagemPedido('Loja X', [nomes[0], 'Pão de Queijo', 'Inventado'], pubCat, nomes);
  assert.match(msg, /• .+ \(Espaço Gourmet\)\n• Pão de Queijo$/);
  assert.ok(!/R\$/.test(msg), 'nunca preço na mensagem');
  const html = PAG.pagina({ loja: 'L', pub: pubCat, todos: pubCat, grupos: CAT.agrupar(pubCat), ordem: 'eg', whats: '5562999990000', eg: pub, egNomes: nomes });
  assert.ok(!/<script/i.test(html));
  assert.match(html, /id="v-eg"[^>]*checked/);
  assert.match(html, /Xícara R\$\s?14,00 · Take away R\$\s?12,00/);
  assert.match(html, /Pão de Queijo[\s\S]*R\$\s?9,00/);
  // a janela do chá do EG (CAT-19, fora do <main>) também é do Espaço Gourmet
  const fora = html.replace(/<div class="vista vista-eg"[\s\S]*$/, '').replace(/<div class="pop-bg"[\s\S]*?<\/div><\/div>/g, '');
  assert.ok(!/R\$/.test(fora), 'preço só dentro da aba do Espaço Gourmet');
  const semEg = PAG.pagina({ loja: 'L', pub: pubCat, todos: pubCat, grupos: CAT.agrupar(pubCat), ordem: 'tipo', whats: '' });
  assert.ok(!/id="v-eg"|vista-eg"|R\$/.test(semEg), 'aba desligada ou vazia: nada do EG');
  assert.strictEqual(EG.buscarEg(pub, 'queijo', CAT.buscar).secoes.length, 1);
});

test('CAT-18: mudar o Espaço Gourmet exige X-Painel e a tela; item fora do cadastro é recusado', async () => {
  const H = { 'X-Painel': '1' }, corpo = JSON.stringify({ disp: { cod: '9003', on: true } });
  assert.strictEqual((await pedir('dono', '/api/catalogo/eg?loja=l1', { method: 'PUT', body: corpo })).status, 403);
  assert.strictEqual((await pedir('vend', '/api/catalogo/eg?loja=l1', { method: 'PUT', headers: H, body: corpo })).status, 403);
  assert.strictEqual((await pedir('ger_sem', '/api/catalogo/eg?loja=l1', { method: 'PUT', headers: H, body: corpo })).status, 403);
  assert.strictEqual((await pedir('dono', '/api/catalogo/eg?loja=l2', { method: 'PUT', headers: H, body: corpo })).status, 400, 'loja de outro franqueado');
  const r = await pedir('ger_cat', '/api/catalogo/eg?loja=l1', { method: 'PUT', headers: H, body: corpo });
  assert.strictEqual(r.status, 400, 'sem cadastro de produtos na loja de teste: item não encontrado');
  const d = await (await pedir('dono', '/api/catalogo?loja=l1')).json();
  assert.strictEqual(d.eg.cadastro, false);
  assert.strictEqual(d.cfg.eg, true, 'a aba vem ligada');
  const demo = await (await fetch(BASE + '/api/demo/catalogo?loja=demo-centro')).json();
  assert.ok(demo.eg.itens.every((i) => !('custo' in i)) && demo.eg.chas.length > 0);
  const pag = await (await fetch(BASE + '/catalogo/demo?loja=demo-centro&v=eg')).text();
  assert.match(pag, /Chás servidos aqui/);
});

test('CAT-18: complemento (Adicional de Leite) sai da lista e aparece dentro de cada chá servido, com o preço', () => {
  const it = EG.itensEg(TAB_EG), chas = new Set(['11124', '11125', '11126']);
  assert.strictEqual(EG.secaoSugerida({ nome: 'Adicional de Leite' }), 'comp');
  assert.strictEqual(EG.secaoSugerida({ nome: 'Leite Vaporizado' }), 'beb', 'só o nome que começa com Adicional/Extra/Acréscimo');
  EG.alterar('l9', { secao: { cod: '9006', v: 'comp' } }, it, chas);
  assert.strictEqual(EG.resolver(EG.ler('l9'), it).itens.find((i) => i.cod === '9006').secao, 'comp', 'a equipe marca Complemento');
  assert.throws(() => EG.alterar('l9', { secao: { cod: '9006', v: 'toString' } }, it, chas), /Complemento/);
  const r = EG.resolver({ xicara: null, take: null, escolheu: false, disp: { 9003: true, 9008: true }, secao: {}, chas: ['11126'] }, it);
  assert.strictEqual(r.itens.find((i) => i.cod === '9008').secao, 'comp');
  const base = { estoque: { itens: ITENS }, grupoDe: (c) => GRUPOS[c] || '', idx: CAT.indiceSite(SITE), fichas: FICHAS, funcs: CAT.lerFuncs('l2') };
  const chasEg = CAT.todosChas({ ...base, so: r.chas });
  const pub = EG.paraPublico(r, chasEg, CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO);
  assert.deepStrictEqual(pub.comps, [{ nome: 'Adicional de Leite', preco: 3.9 }]);
  assert.ok(!pub.secoes.some((s) => s.itens.some((i) => i.nome === 'Adicional de Leite')), 'não fica solto em Bebidas');
  assert.ok(!EG.nomesPedido(pub).includes('Adicional de Leite'), 'não é escolha da lista da cliente');
  const pubCat = CAT.paraPublico(montar(), CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO);
  const html = PAG.pagina({ loja: 'L', pub: pubCat, todos: pubCat, grupos: CAT.agrupar(pubCat), ordem: 'eg', whats: '', eg: pub, egNomes: EG.nomesPedido(pub) });
  assert.match(html, /class="pr-comp">\+ Adicional de Leite R\$\s?3,90</);
  const fora = html.replace(/<div class="vista vista-eg"[\s\S]*$/, '');
  assert.ok(!/pr-comp">/.test(fora), 'complemento só na aba do Espaço Gourmet');
  // só complemento disponível, sem chá: a aba não aparece
  const soComp = EG.paraPublico(EG.resolver({ xicara: null, take: null, escolheu: false, disp: { 9008: true }, secao: {}, chas: [] }, it), [], CAT.cfgDe({}), CAT.FUNCS_PADRAO);
  assert.ok(EG.vazio(soComp));
});

test('CAT-22: preço especial (Seleção Especial, Matcha) — itens e chás sugeridos pelo nome, preço do grupo no chá, na janela e na mensagem', () => {
  const tab = { itens: [...TAB_EG.itens, { cod: '9101', desc: 'XICARA SELECAO ESPECIAL', grupo: 'ESPAÇO GOURMET (Xícara EG)', preco: 19.9 },
    { cod: '9102', desc: 'TAKE AWAY SELEÇÃO ESPECIAL', grupo: 'ESPAÇO GOURMET (Take Aways)', preco: 17.9 }] };
  const it = EG.itensEg(tab), chas = new Set(['11124', '11125', '11126']);
  const nomes = new Map([['11124', 'Chá Verde Dragon Pearls *Seleção Especial'], ['11125', 'Camomila'], ['11126', 'Matcha Original - 30 gr']]);
  for (const c of chas) EG.alterar('l22', { cha: { cod: c, on: true } }, it, chas, new Set(), nomes);
  assert.throws(() => EG.alterar('l22', { preco: { novo: 'x' } }, it, chas, new Set(), nomes), /2 a 30 letras/);
  const o = EG.alterar('l22', { preco: { novo: 'Seleção Especial' } }, it, chas, new Set(), nomes);
  assert.strictEqual(o.chas, 1, 'o chá com "Seleção Especial" no nome entra sozinho');
  assert.throws(() => EG.alterar('l22', { preco: { novo: 'seleção especial' } }, it, chas, new Set(), nomes), /Já existe/);
  let d = EG.ler('l22');
  assert.deepStrictEqual([d.precos[0].xicara, d.precos[0].take], ['9101', '9102'], 'xícara e take away do grupo sugeridos pelo nome');
  assert.strictEqual(d.precoCha['11124'], d.precos[0].id);
  assert.throws(() => EG.alterar('l22', { precoCha: { cod: '11125', id: 'nao-existe' } }, it, chas), /não encontrado/);
  const r = EG.resolver(d, it);
  assert.ok(!r.itens.some((i) => ['9101', '9102', '9001', '9002'].includes(i.cod)), 'os itens dos preços não ficam soltos na lista');
  assert.deepStrictEqual(EG.precoDoCha(r, '11124'), { xicara: 19.9, take: 17.9 });
  assert.deepStrictEqual(EG.precoDoCha(r, '11125'), { xicara: 14, take: 12 }, 'sem grupo: Todos os chás');
  // item do grupo sem escolha usa o de Todos os chás
  EG.alterar('l22', { preco: { id: d.precos[0].id, take: null } }, it, chas);
  assert.deepStrictEqual(EG.precoDoCha(EG.resolver(EG.ler('l22'), it), '11124'), { xicara: 19.9, take: 12 });
  EG.alterar('l22', { preco: { id: d.precos[0].id, take: '9102' } }, it, chas);
  // o nome do chá no EG sai sem o peso do pacote
  assert.strictEqual(EG.semPeso('Matcha Original - 30 gr'), 'Matcha Original');
  assert.strictEqual(EG.semPeso('Chá Verde 250g'), 'Chá Verde');
  assert.strictEqual(EG.semPeso('Earl Grey'), 'Earl Grey');
  // a página: o preço do grupo ao lado do chá e na janela; a mensagem confere a opção com o preço do chá
  d = EG.ler('l22');
  const fake = [...chas].map((cod) => ({ cod, nome: nomes.get(cod), tipo: 'Chá verde', funcs: [], foto: null, ficha: null }));
  const pub = EG.paraPublico(EG.resolver(d, it), fake, CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO);
  const esp = pub.chas.find((c) => /Dragon/.test(c.nome)), mat = pub.chas.find((c) => /Matcha/.test(c.nome));
  assert.strictEqual(mat.nome, 'Matcha Original', 'sem o "- 30 gr"');
  assert.deepStrictEqual([esp.xicara, esp.take, mat.xicara], [19.9, 17.9, 14]);
  const nomesP = EG.nomesPedido(pub);
  const html = PAG.pagina({ loja: 'L', pub: [], todos: [], grupos: { tipos: [], funcs: [] }, ordem: 'eg', whats: '5562999990000', eg: pub, egTodo: pub, egNomes: nomesP });
  assert.match(html, /Dragon Pearls[^<]*<\/b>[\s\S]{0,400}Xícara R\$\s?19,90 · Take away R\$\s?17,90/);
  assert.match(html, /Na xícara<\/b><span>R\$\s?19,90 cada/);
  assert.ok(!/30 gr/.test(html));
  // EG_DEMO sem o grupo: remover tira o preço dos chás
  EG.alterar('l22', { preco: { id: d.precos[0].id, remover: true } }, it, chas);
  assert.deepStrictEqual(EG.ler('l22').precoCha, {});
});

test('CAT-19: janela do Espaço Gourmet — quantidade de cada opção entra na mensagem, conferida contra a aba', () => {
  const it = EG.itensEg(TAB_EG);
  const r = EG.resolver({ xicara: null, take: null, escolheu: false, disp: { 9003: true, 9006: true, 9008: true }, secao: {}, chas: ['11126'] }, it);
  const base = { estoque: { itens: ITENS }, grupoDe: (c) => GRUPOS[c] || '', idx: CAT.indiceSite(SITE), fichas: FICHAS, funcs: CAT.lerFuncs('l2') };
  const pub = EG.paraPublico(r, CAT.todosChas({ ...base, so: r.chas }), CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO);
  const cha = EG.nomesPedido(pub)[0];
  assert.match(cha, /\(Espaço Gourmet\)$/);
  // pode misturar: 2 na xícara e 1 bule (pedido do dono, 13/12/2026)
  const ped = CAT.lerPedido({ c: [cha, 'Pão de Queijo'], o: [`${cha}|x|2`, `${cha}|b:Bule para 2 Pessoas|1`, `${cha}|+Adicional de Leite|1`, `${cha}|+Inventado|1`, `${cha}|b:Bule Inventado|1`,
    `${cha}|t|11`, `${cha}|t|0`, 'Outro chá (Espaço Gourmet)|x|1', 'Pão de Queijo|q|3', 'Bolo Inventado|q|1', ''], p: cha, acao: 'enviar' });
  assert.deepStrictEqual(ped.prontos, [cha]);
  const det = EG.detalhePedido(pub, ped.ops);
  assert.deepStrictEqual([...det], [[cha, '2 na xícara, 1 Bule para 2 Pessoas, 1 Adicional de Leite'], ['Pão de Queijo', '3']],
    'complemento e bule inventados, quantidade fora de 1 a 10, chá fora da aba e item que não existe não entram');
  const pubCat = CAT.paraPublico(montar(), CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO);
  const msg = CAT.mensagemPedido('Loja X', ped.sel, pubCat, EG.nomesPedido(pub), det);
  assert.match(msg, /• .+ \(Espaço Gourmet\): 2 na xícara, 1 Bule para 2 Pessoas, 1 Adicional de Leite\n• Pão de Queijo: 3$/);
  assert.ok(!/R\$/.test(msg), 'nunca preço na mensagem');
  // a página: uma quantidade em cada linha, submenu fixo com as partes que existem
  const html = PAG.pagina({ loja: 'L', pub: pubCat, todos: pubCat, grupos: CAT.agrupar(pubCat), ordem: 'eg', whats: '5562999990000', eg: pub, egTodo: pub, egNomes: EG.nomesPedido(pub), ops: ped.ops, prontos: [] });
  assert.ok(!/<script/i.test(html), 'continua sem JavaScript');
  assert.match(html, /class="pop-bg" id="p(s\d+)"[\s\S]*Na xícara[\s\S]*Take away[\s\S]*Bule para 2 Pessoas[\s\S]*Adicional de Leite[\s\S]*class="pronto" for="ok\1"/);
  assert.match(html, /value="[^"]+\|x\|2" selected/, 'a quantidade volta escolhida depois da busca');
  assert.match(html, /value="Pão de Queijo\|q\|3" selected/, 'comida também tem a janela da quantidade (CAT-20)');
  assert.match(html, /<option value="" selected>0<\/option>/, 'o que não foi escolhido fica em 0');
  assert.match(html, /<nav class="egnav"[^>]*><a href="#e-chas">Chás servidos<span>1<\/span><\/a><a href="#e0">Para comer<span>1<\/span><\/a><\/nav>/);
  assert.match(html, /#(s\d+):checked~#ok\1:not\(:checked\)~#p\1\{display:flex\}/);
  // janela nova (sem escolha ainda): 1 na xícara já vem escolhido
  const novo = PAG.pagina({ loja: 'L', pub: pubCat, todos: pubCat, grupos: CAT.agrupar(pubCat), ordem: 'eg', whats: '5562999990000', eg: pub, egTodo: pub, egNomes: EG.nomesPedido(pub) });
  assert.match(novo, /value="[^"]+\(Espaço Gourmet\)\|x\|1" selected/);
  assert.match(novo, /value="Pão de Queijo\|q\|1" selected/);
  const semWhats = PAG.pagina({ loja: 'L', pub: pubCat, todos: pubCat, grupos: CAT.agrupar(pubCat), ordem: 'eg', whats: '', eg: pub, egTodo: pub, egNomes: [] });
  assert.ok(!/class="pop-bg"/.test(semWhats), 'sem WhatsApp da loja não há lista, nem janela');
});

test('CAT-20: bule é forma de servir só nos chás do tipo escolhido (sugerido pelo nome); "Todos os chás" vale para todos', () => {
  const tipos = ['Infusões', 'Chá verde', 'Chá preto'];
  assert.strictEqual(EG.tipoSugerido('Bule Infusão', tipos), 'Infusões', 'plural e acento não atrapalham');
  assert.strictEqual(EG.tipoSugerido('BULE CHA VERDE 500ML', tipos), 'Chá verde');
  assert.strictEqual(EG.tipoSugerido('Bule para 2 Pessoas', tipos), EG.TODOS);
  assert.ok(EG.tipoCasa('Infusões', 'Infusões') && EG.tipoCasa(EG.TODOS, 'Chá preto') && !EG.tipoCasa('Infusões', 'Chá verde'));
  const it = EG.itensEg({ itens: [...TAB_EG.itens, { cod: '9009', desc: 'BULE INFUSAO', grupo: 'TEA ROOM', preco: 29.9 }] });
  const chas = new Set(['11124', '11125']), tset = new Set(tipos);
  assert.throws(() => EG.alterar('l7', { tipoBule: { cod: '9009', v: 'Chá inventado' } }, it, chas, tset), /tipo de chá da loja/);
  assert.throws(() => EG.alterar('l7', { tipoBule: { cod: '9999', v: 'Infusões' } }, it, chas, tset), /não encontrado/);
  let r = EG.resolver({ ...EG.ler('l7'), disp: { 9006: true, 9009: true }, chas: ['11124', '11125'] }, it, tipos);
  assert.strictEqual(r.itens.find((i) => i.cod === '9009').tipo, 'Infusões');
  const base = { estoque: { itens: ITENS }, grupoDe: (c) => GRUPOS[c] || '', idx: CAT.indiceSite(SITE), fichas: FICHAS, funcs: CAT.lerFuncs('l2') };
  const pubDe = (rr) => EG.paraPublico(rr, CAT.todosChas({ ...base, so: rr.chas }), CAT.cfgDe({ catalogo: { semFoto: true } }), CAT.FUNCS_PADRAO);
  let pub = pubDe(r);
  const bulesDe = (p, tipo) => p.chas.find((c) => c.tipo === tipo).bules.map((b) => b.nome);
  assert.deepStrictEqual(bulesDe(pub, 'Infusões').sort(), ['Bule Infusao', 'Bule para 2 Pessoas']);
  assert.deepStrictEqual(bulesDe(pub, 'Chá verde'), ['Bule para 2 Pessoas'], 'Bule Infusão não aparece no chá verde');
  const inf = EG.nomesPedido(pub).find((n) => /Infus/.test(n)), verde = EG.nomesPedido(pub).find((n) => !/Infus/.test(n));
  assert.strictEqual(EG.detalhePedido(pub, [`${verde}|b:Bule Infusao|1`]).size, 0, 'bule de outro tipo não entra na mensagem');
  assert.strictEqual(EG.detalhePedido(pub, [`${inf}|b:Bule Infusao|2`]).get(inf), '2 Bule Infusao');
  EG.alterar('l7', { tipoBule: { cod: '9009', v: EG.TODOS } }, it, chas, tset);
  r = EG.resolver({ ...EG.ler('l7'), disp: { 9009: true }, chas: ['11124', '11125'] }, it, tipos);
  assert.deepStrictEqual(bulesDe(pubDe(r), 'Chá verde'), ['Bule Infusao'], 'a equipe escolhe "Todos os chás"');
  const html = PAG.pagina({ loja: 'L', pub: [], todos: [], grupos: CAT.agrupar([]), ordem: 'eg', whats: '', eg: pubDe(r), egNomes: [] });
  assert.match(html, /Xícara R\$\s?14,00 · Take away R\$\s?12,00 · Bule Infusao R\$\s?29,90/);
});

test('CAT-20: foto e descrição das comidas e bebidas — só JPG/PNG/WebP até 2 MB, descrição até 160 letras, foto pelo endereço do catálogo', () => {
  const it = EG.itensEg(TAB_EG), chas = new Set(['11124']);
  assert.throws(() => EG.alterar('l8', { desc: { cod: '9003', txt: 'x'.repeat(161) } }, it, chas), /até 160/);
  assert.throws(() => EG.alterar('l8', { desc: { cod: '9999', txt: 'oi' } }, it, chas), /não encontrado/);
  EG.alterar('l8', { desc: { cod: '9003', txt: '  Porção  com\n6 unidades ' } }, it, chas);
  assert.strictEqual(EG.ler('l8').desc['9003'], 'Porção com 6 unidades');
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
  const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]);
  assert.strictEqual(EG.extDaFoto(PNG), 'png'); assert.strictEqual(EG.extDaFoto(JPG), 'jpg');
  assert.strictEqual(EG.extDaFoto(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null, 'SVG (pode ter script) nunca');
  assert.throws(() => EG.gravarFoto('l8', '9003', Buffer.from('<html><script>alert(1)</script></html>'), it), /JPG, PNG ou WebP/);
  assert.throws(() => EG.gravarFoto('l8', '9003', Buffer.concat([JPG, Buffer.alloc(EG.FOTO_MAX)]), it), /2 MB/);
  assert.throws(() => EG.gravarFoto('l8', '../x', JPG, it), /não encontrado/);
  EG.gravarFoto('l8', '9003', PNG, it);
  EG.gravarFoto('l8', '9003', JPG, it); // trocar: a antiga sai
  const a = EG.arquivoFoto('l8', '9003');
  assert.ok(a.f.endsWith('9003.jpg') && a.tipo === 'image/jpeg');
  assert.ok(!fs.existsSync(a.f.replace(/jpg$/, 'png')), 'a foto antiga foi apagada');
  assert.strictEqual(EG.arquivoFoto('l8', '../../lojas'), null);
  const r = EG.resolver({ ...EG.ler('l8'), disp: { 9003: true } }, it);
  const pub = EG.paraPublico(r, [], CAT.cfgDe({}), CAT.FUNCS_PADRAO, (cod, f) => `/catalogo/COD/eg-foto?i=${cod}&v=${f.v}`);
  const pq = pub.secoes[0].itens[0];
  assert.strictEqual(pq.desc, 'Porção com 6 unidades');
  assert.match(pq.foto, /^\/catalogo\/COD\/eg-foto\?i=9003&v=\d+$/);
  const html = PAG.pagina({ loja: 'L', pub: [], todos: [], grupos: CAT.agrupar([]), ordem: 'eg', whats: '', eg: pub, egNomes: [] });
  assert.match(html, /<img src="\/catalogo\/COD\/eg-foto\?i=9003&amp;v=\d+"[\s\S]*Porção com 6 unidades[\s\S]*R\$\s?9,00/);
  const fora = PAG.pagina({ loja: 'L', pub: [], todos: [], grupos: CAT.agrupar([]), ordem: 'eg', whats: '', eg: { ...pub, secoes: [{ nome: 'Para comer', itens: [{ ...pq, foto: 'https://outro.site/x.jpg' }] }] }, egNomes: [] });
  assert.ok(!/outro\.site/.test(fora), 'foto de fora do catálogo nunca');
  assert.strictEqual(EG.buscarEg(pub, '6 unidades', CAT.buscar).secoes.length, 1, 'a busca acha pela descrição');
  EG.gravarFoto('l8', '9003', null, it);
  assert.strictEqual(EG.arquivoFoto('l8', '9003'), null);
});

test('CAT-20: foto do item exige X-Painel e a tela; a página pública só entrega foto guardada', async () => {
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
  const op = (h) => ({ method: 'PUT', body: PNG, headers: { 'Content-Type': 'image/png', ...h } });
  assert.strictEqual((await pedir('dono', '/api/catalogo/eg/foto?loja=l1&cod=9003', op({}))).status, 403);
  assert.strictEqual((await pedir('vend', '/api/catalogo/eg/foto?loja=l1&cod=9003', op({ 'X-Painel': '1' }))).status, 403);
  assert.strictEqual((await pedir('ger_sem', '/api/catalogo/eg/foto?loja=l1&cod=9003', op({ 'X-Painel': '1' }))).status, 403);
  assert.strictEqual((await pedir('dono', '/api/catalogo/eg/foto?loja=l2&cod=9003', op({ 'X-Painel': '1' }))).status, 400, 'loja de outro franqueado');
  const r = await pedir('ger_cat', '/api/catalogo/eg/foto?loja=l1&cod=9003', op({ 'X-Painel': '1' }));
  assert.strictEqual(r.status, 400, 'sem cadastro de produtos na loja de teste: item não encontrado');
  const t = await pedir('ger_cat', '/api/catalogo/eg/foto?loja=l1&cod=9003', { method: 'PUT', body: 'oi', headers: { 'Content-Type': 'text/plain', 'X-Painel': '1' } });
  assert.strictEqual(t.status, 400);
  const cod = CAT.codigoDe('l1', 0);
  assert.strictEqual((await fetch(`${BASE}/catalogo/${cod}/eg-foto?i=9003`)).status, 404);
  assert.strictEqual((await fetch(`${BASE}/catalogo/inventado/eg-foto?i=9003`)).status, 404);
  const demo = await (await fetch(BASE + '/api/demo/catalogo?loja=demo-centro')).json();
  assert.ok(demo.eg.itens.some((i) => i.secao === 'bule' && i.tipo) && demo.eg.itens.some((i) => i.foto && i.desc) && demo.eg.tipos.length > 0);
});
