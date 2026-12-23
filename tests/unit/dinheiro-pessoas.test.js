'use strict';
/* Dinheiro e pessoas (rodada de testes de 23/12/2026): cada teste reproduz um erro achado e confere a correção.
   As telas rodam no Node (vm) com o desenho em memória de vendas-regras.test.js; as rotas, num servidor de teste. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawn } = require('child_process');

const RAIZ = path.join(__dirname, '../..');
const ler = (f) => fs.readFileSync(path.join(RAIZ, 'public/js', f), 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dinpes-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
const IND = require('../../src/indicadores');
const MH = require('../../src/metahoje');
const W = require('../../src/widget');
const CF = require('../../src/contafranquia');
const BH = require('../../public/js/bancohoras');

// o mesmo desenho em memória (TS.h, TS.card, TS.table…) de vendas-regras.test.js
const srcVR = fs.readFileSync(path.join(__dirname, 'vendas-regras.test.js'), 'utf8');
const iP = srcVR.indexOf('const PECAS = `');
const PECAS = srcVR.slice(iP + 15, srcVR.indexOf('`;', iP));
const LOJA = 'LOJA TESTE';
const dia = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / 864e5);
const js = (x) => JSON.parse(JSON.stringify(x));
const venda = (data, x = {}) => {
  const l = { data, cupom: 1, vendedor: 'ANA', qtd: 1, du: 0, soNumeros: null, qtdCha: 0, min: null, cod: '', vu: 100, descricao: 'Infusor', produto: 'Infusor', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'Acessórios, LOJA', ...x };
  if (x.vt == null) l.vt = (l.vu - (l.du || 0)) * (l.qtd ?? 1);
  return l;
};
/** painel no Node com o relógio parado em `hoje` */
function painel(linhas, { hoje = '2026-11-20', metas = null, mais = [], respostas = {} } = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, __respostas: respostas });
  ctx.__hoje = Date.parse(hoje + 'T15:00:00Z');
  vm.runInContext(`var window = globalThis; var location = { pathname: '/', hash: '' };
    Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(__hoje); } static now() { return __hoje; } };`, ctx);
  const run = (f) => vm.runInContext(ler(f), ctx, { filename: f });
  for (const f of ['core.js', 'contas.js', 'vigencia.js', 'rules.js']) run(f);
  vm.runInContext(PECAS, ctx);
  for (const f of ['grupoprod.js', 'pages.js', 'metadia.js', 'extras.js', ...mais]) run(f);
  const dict = { loja: [], vendedor: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [], cod: [] };
  const id = (c, t) => { let i = dict[c].indexOf(t); if (i < 0) { dict[c].push(t); i = dict[c].length - 1; } return i; };
  const v = { data: [], cupom: [], min: [], qtd: [], soNumeros: [], qtdCha: [], vu: [], du: [], vt: [], loja: [], vendedor: [], cod: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [] };
  linhas.forEach((l, k) => {
    for (const c of ['data', 'min', 'qtd', 'soNumeros', 'qtdCha', 'vu', 'du', 'vt']) v[c].push(l[c] ?? null);
    v.cupom.push(l.cupomN ?? k + 1);
    for (const c of ['vendedor', 'descricao', 'produto', 'grupo', 'grupoC', 'cat', 'cod']) v[c].push(id(c, l[c] ?? ''));
    v.loja.push(id('loja', l.loja || LOJA));
  });
  ctx.__raw = JSON.stringify({ vendas: v, dict, metas: metas || [{ id: 'l1', nomesVenda: [LOJA], padrao: null }] });
  vm.runInContext(`TS.db = TS.decode(JSON.parse(__raw)); TS.rules.prepare(); TS.state.loja = 'l1';
    globalThis.fetch = async (u) => { const k = Object.keys(__respostas).find((x) => String(u).includes(x)); return { ok: true, status: 200, json: async () => (k ? __respostas[k] : {}) }; };`, ctx);
  return vm.runInContext('TS', ctx);
}
const D2 = (d) => String(d).padStart(2, '0');
const texto = (no) => { // todo o texto de um desenho, inclusive o que foi passado para o herói e os cartões
  const vistos = new Set();
  const t = (x) => { if (x == null || typeof x === 'function') return ''; if (typeof x !== 'object') return String(x) + ' '; if (vistos.has(x)) return ''; vistos.add(x); return Object.values(x).map(t).join(''); };
  return t(no).replace(/\s+/g, ' ');
};

// --------------------------------------------------------------------------------------------- EG-FECH-01
const EG = { grupo: 'ESPAÇO GOURMET', grupoC: 'ESPAÇO GOURMET', cat: 'ESPAÇO GOURMET' };
/** ANA vende infusor todo dia; BIA só Espaço Gourmet (R$ 200 + R$ 20 de taxa), em 20 dias */
function mesComGourmet(regras, quem = 'BIA') {
  const L = [];
  for (let d = 1; d <= 20; d++) {
    const dt = `2026-10-${D2(d)}`;
    L.push(venda(dt, { cupomN: d, vu: 1000 }));
    L.push(venda(dt, { cupomN: 100 + d, vendedor: quem, vu: 200, descricao: 'Cappuccino', produto: 'Cappuccino', ...EG }));
    L.push(venda(dt, { cupomN: 100 + d, vendedor: quem, vu: 20, descricao: 'Taxa de Serviço', produto: 'Taxa de Serviço', ...EG }));
  }
  const TS = painel(L, { metas: [{ id: 'l1', nomesVenda: [LOJA], padrao: 20000, ...(regras ? { regras } : {}) }] });
  const idx = TS.filtrar({ de: dia('2026-10-01'), ate: dia('2026-10-31') });
  const res = TS.rules.comissionamento({ base: idx, baseSemVend: idx, metaLoja: 20000, vendBonus: '', ym: '2026-10' });
  const eg = TS.rules.espacoGourmet({ base: idx, baseSemVend: idx });
  const pg = TS.paginasFechamento({ res, eg, meta: 20000, periodo: 'out/26', loja: LOJA, feriados: null });
  return { TS, res, eg, pg, linhas: pg.dados.linhas };
}

test('EG-FECH-01: quem no mês só vendeu Espaço Gourmet entra no fechamento e no e-mail com a gorjeta, sem comissão nem premiação', () => {
  const { TS, res, eg, pg, linhas } = mesComGourmet();
  const gorjeta = eg.rows.find((r) => r.vendedor === 'BIA').gorjeta;
  assert.ok(gorjeta > 0);
  assert.deepEqual(js(linhas.map((r) => r.vendedor)), ['ANA', 'BIA']);
  const bia = linhas.find((r) => r.vendedor === 'BIA');
  assert.equal(pg.dados.totalDe(bia), gorjeta, 'só a gorjeta, sem comissão nem premiação');
  assert.equal(bia.premiacao, 0);
  assert.equal(pg.length, 3, 'resumo + uma folha por pessoa');
  assert.ok(!/undefined|NaN|null/.test(pg[2].textContent), pg[2].textContent);
  // as outras tabelas (Comissionamento, rateio) continuam só com quem vendeu item da meta
  assert.deepEqual(js(res.rows.map((r) => r.vendedor)), ['ANA']);
  // com o filtro de vendedor na ANA, o fechamento é só dela
  const todas = TS.filtrar({ de: dia('2026-10-01'), ate: dia('2026-10-31') }), daAna = todas.filter((i) => TS.db.D.vendedor[TS.db.vend[i]] === 'ANA');
  const egAna = TS.rules.espacoGourmet({ base: daAna, baseSemVend: todas });
  assert.deepEqual(js(TS.paginasFechamento({ res, eg: egAna, meta: 20000, periodo: 'out/26', loja: LOJA, feriados: null }).dados.linhas.map((r) => r.vendedor)), ['ANA']);
});

test('EG-FECH-01: as exclusões continuam — fora do rateio e SEM VENDEDOR não aparecem; "Não recebem comissão" fica só com a gorjeta', () => {
  assert.deepEqual(js(mesComGourmet({ rateio: { ativo: true, exclui: ['BIA'] } }).linhas.map((r) => r.vendedor)), ['ANA']);
  assert.deepEqual(js(mesComGourmet(null, 'SEM VENDEDOR').linhas.map((r) => r.vendedor)), ['ANA']);
  const { eg, pg, linhas } = mesComGourmet({ semComissao: ['BIA'] });
  assert.equal(pg.dados.totalDe(linhas.find((r) => r.vendedor === 'BIA')), eg.rows.find((r) => r.vendedor === 'BIA').gorjeta);
});

test('EG-FECH-01: Minha comissão de quem só vendeu Espaço Gourmet mostra a gorjeta, não "Sem vendas"', () => {
  const { TS, eg } = mesComGourmet();
  TS.eu = { perfil: 'vendedor', vendedor: 'BIA', lojas: [{ id: 'l1' }] };
  const raiz = TS.h('div');
  TS.pages.minha(raiz);
  const t = texto(raiz), g = eg.rows.find((r) => r.vendedor === 'BIA').gorjeta;
  assert.ok(!/Sem vendas de/.test(t), t.slice(0, 400));
  assert.ok(t.includes(`gorjeta ${TS.fmt.brl(g)}`.replace(/\s+/g, ' ')), t.slice(0, 600));
});

// --------------------------------------------------------------------------------------------- FER-LOJA-01
test('FER-LOJA-01: horas automáticas no feriado só para quem vendeu nesta loja, sem o SEM VENDEDOR', () => {
  const F = '2026-11-02'; // Finados
  const metas = [{ id: 'l1', nomesVenda: [LOJA], padrao: null }, { id: 'l2', nomesVenda: ['OUTRA LOJA'], padrao: null }];
  const TS = painel([venda(F), venda(F, { vendedor: 'SEM VENDEDOR' }), venda(F, { vendedor: 'CARLA', loja: 'OUTRA LOJA' })], { metas, mais: ['feriados.js'] });
  const [l1, l2] = TS.db.metas;
  assert.deepEqual(js(Object.keys(TS.horasFeriados(l1, '2026-11').horas[F])), ['ANA']);
  assert.deepEqual(js(Object.keys(TS.horasFeriados(l2, '2026-11').horas[F])), ['CARLA']);
  // o que foi editado à mão continua valendo para qualquer nome
  assert.equal(TS.horasFeriados({ ...l1, feriadosHoras: { '2026-11': { [F]: { CARLA: 120 } } } }, '2026-11').horas[F].CARLA, 120);
});

// --------------------------------------------------------------------------------------------- APG-ROY-01
test('APG-ROY-01: A pagar mostra os royalties já com o desconto da franquia do mês, como o Resultado', async () => {
  const L = [];
  for (let d = 1; d <= 31; d++) L.push(venda(`2026-10-${D2(d)}`, { vu: 1000 }));
  for (let d = 1; d <= 4; d++) L.push(venda(`2026-11-${D2(d)}`, { vu: 1000 }));
  const TS = painel(L, { hoje: '2026-11-05', mais: ['classeprod.js', 'custodata.js', 'ruptura.js', 'visaodono.js', 'estoque.js', 'dre.js', 'apagar.js'],
    respostas: { 'estoque?': { estoque: { em: '2026-11-05T10:00:00Z', itens: [{ cod: '500', desc: 'Infusor', un: 'UN', tipo: 'PN', custo: 20, qtd: 5 }] }, cfg: { simplesPct: 6, cartaoPct: 2, outros: [] }, tabela: null, classe: { meses: 6, fixas: {} }, historico: null, compras: null },
      'descontos-royalties': { porMes: { '2026-10': [{ texto: 'devolução NF 12', valor: 300 }], '2026-11': [{ texto: 'prêmios', valor: 50 }] } } } });
  const M = await TS.custosLoja();
  const descRoy = await TS.dreDescRoy('l1');
  const D = (x) => ({ e: { cfg: { royaltiesDia: 10 } }, notas: [], extra: { pagos: {}, cartao: null }, ...x });
  const roy = (d) => Object.fromEntries(TS.aPagar.montar(M, d, 60).itens.filter((x) => x.origem === 'royalties').map((x) => [x.vence, x.valor]));
  const com = roy(D({ descRoy })), sem = roy(D({}));
  assert.ok(sem['2026-11-10'] > 300);
  assert.equal(Math.round((sem['2026-11-10'] - com['2026-11-10']) * 100), 30000, 'outubro: menos os R$ 300 de desconto');
  assert.equal(Math.round(com['2026-11-10'] * 100), Math.round(TS.dreCalcular(M, { descRoy }).find((m) => m.ym === '2026-10').roy * 100), 'igual ao Resultado');
  assert.equal(Math.round((sem['2026-12-10'] - com['2026-12-10']) * 100), 5000, 'mês em andamento: menos o desconto dele, uma vez só');
  assert.equal(com['2027-01-10'], sem['2027-01-10'], 'mês que não começou: o desconto deste mês não vira % do próximo');
  assert.match(ler('apagar.js'), /TS\.dreDescRoy\(loja\)/, 'a tela busca os descontos');
});

// --------------------------------------------------------------------------------------------- FER-HORA-01
test('FER-HORA-01: feriado com horário próprio num dia da semana fechado é dia de loja aberta (tela, servidor e meta de hoje)', () => {
  const H = { abre: '10:00', fecha: '22:00', fechado: false }, f = { dom: { fechado: true } };
  for (const k of ['seg', 'ter', 'qua', 'qui', 'sex', 'sab']) f[k] = H;
  const base = { id: 'l1', nomesVenda: [LOJA], padrao: 20000, meta: 20000, operacao: { funcionamento: f } };
  const com = (x) => ({ ...base, feriadosHorario: x });
  const F = '2026-11-15'; // domingo, Proclamação da República
  const casos = [
    [com({ [F]: { abre: '10:00', fecha: '18:00', fechado: false } }), F, true, 'domingo fechado, feriado com horário próprio'],
    [base, F, false, 'sem horário próprio vale o domingo fechado'],
    [com({ [F]: { fechado: true } }), F, false, 'marcado fechada'],
    [com({ '2026-11-22': { abre: '10:00', fecha: '18:00', fechado: false } }), '2026-11-22', false, 'horário solto em dia que não é feriado não abre a loja'],
    [com({ '2026-11-02': { fechado: true } }), '2026-11-02', false, 'segunda, feriado fechado'],
    [base, '2026-11-02', true, 'segunda, feriado aberto'],
  ];
  casos.forEach(([cfg, iso, ok, txt], k) => {
    const TS = painel([venda('2026-11-03')], { metas: [cfg], mais: ['feriados.js'] });
    assert.equal(TS.lojaAberta({ ...cfg, id: 'x' + k }, iso), ok, 'tela: ' + txt);
    assert.equal(IND.lojaAberta(cfg, iso), ok, 'servidor: ' + txt);
  });
  const vendas = []; for (let d = 1; d <= 13; d++) vendas.push(venda(`2026-11-${D2(d)}`, { vu: 100 }));
  const restam = (l) => MH.calcular({ loja: l, vendas, hoje: '2026-11-14' }).restam;
  assert.equal(restam(casos[0][0]), restam(base) + 1);
});

// --------------------------------------------------------------------------------------------- WIDGET-PROJ-01
test('WIDGET-PROJ-01: projeção do widget com a atualização atrasada é a da tela, e nunca fica abaixo do já vendido', () => {
  const L = [];
  for (let t = Date.parse('2026-08-01'); t <= Date.parse('2026-11-12'); t += 864e5) L.push(venda(new Date(t).toISOString().slice(0, 10), { vu: 1000 }));
  const loja = { id: 'l1', nomesVenda: [LOJA], metas: { '2026-11': 30000 } };
  const r = W.numeros({ loja, vendas: L, metaPlanilha: null, hoje: '2026-11-16' });
  assert.equal(r.mes.proj, 30000, 'R$ 1.000 por dia: os dias 13 a 15, sem dados ainda, não são dias zerados');
  const TS = painel(L, { hoje: '2026-11-16', metas: [{ ...loja, padrao: 30000 }], mais: ['feriados.js'] });
  assert.equal(Math.round(TS.projecaoMes('2026-11', { base: 'loja' }).proj), Math.round(r.mes.proj), 'a mesma da tela');
  // último dia do mês com uma venda grande: o já vendido passa da média
  const M = [];
  for (let t = Date.parse('2026-09-01'); t <= Date.parse('2026-11-29'); t += 864e5) M.push(venda(new Date(t).toISOString().slice(0, 10), { vu: 1000 }));
  M.push(venda('2026-11-30', { vu: 9000 }));
  const u = W.numeros({ loja, vendas: M, metaPlanilha: null, hoje: '2026-11-30' });
  assert.equal(u.mes.fat, 38000);
  assert.equal(u.mes.proj, 38000);
});

// --------------------------------------------------------------------------------------------- FRQ-CANC-01
test('FRQ-CANC-01: devolução cancelada não conta como compensada (servidor e cópia da apresentação)', () => {
  const forn = 'TSB FRANQUIAS';
  const compras = [{ id: 'c1', nf: 100, chave: '1'.padStart(44, '3'), emissao: '2026-09-01', entrada: '2026-09-01', fornecedor: forn, total: 5000, desconto: 0, itens: [] }];
  const dev = (n, valor) => ({ chave: String(n).padStart(44, '4'), numero: n, emissao: '2026-10-10', finalidade: 'Devolução', situacao: 'autorizada', valor, refs: [compras[0].chave] });
  const conta = () => CF.conta('fc', { saidas: [dev(1, 800), dev(2, 150)], compras, devsPainel: [], hoje: '2026-11-20' });
  const id = (n) => conta().creditos.find((c) => c.numero === n).id;
  const op = { compras, hoje: '2026-11-20' };
  assert.ok(CF.acao('fc', { tipo: 'cancelar', credito: id(1), obs: 'anulada' }, 'dono', op).ok);
  assert.ok(CF.acao('fc', { tipo: 'compensar', credito: id(2), como: 'outro', obs: 'pix' }, 'dono', op).ok);
  const r = conta().resumo;
  assert.deepEqual([r.compensado, r.cancelado, r.aberto], [150, 800, 0]);
  // a apresentação refaz o resumo na memória: a mesma conta
  const s = ler('creditos.js'), a = s.indexOf('  function aplicarNaMemoria'), fn = s.slice(a, s.indexOf('\n  }\n', a) + 5);
  const d = { creditos: [{ id: 'x', valor: 800, situacao: 'aberto' }, { id: 'y', valor: 150, situacao: 'compensado', compensado: { como: 'nota' } }], notas: [], resumo: {} };
  new Function('d', `${fn}; aplicarNaMemoria(d, 'x', { como: 'cancelado', nota: null });`)(d);
  assert.deepEqual([d.resumo.compensado, d.resumo.cancelado, d.resumo.aberto], [150, 800, 0]);
});

// --------------------------------------------------------------------------------------------- rotas (servidor de teste)
const PORTA = require('./_porta')(9150, 50); // faixa só deste arquivo (9150–9199)
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-de-teste-9';
const cookies = {};
let srv;
const pedir = (nome, url, metodo, b) => fetch(BASE + url, { method: metodo || 'GET', headers: { Cookie: cookies[nome], 'X-Painel': '1', 'Content-Type': 'application/json' }, ...(b ? { body: JSON.stringify(b) } : {}) });
const lojaSalva = () => JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).lojas[0];
const metasDe = async (nome) => (await (await pedir(nome, '/api/dados?loja=l1')).json()).metas[0];

before(async () => {
  const senha = await require('../../src/config').hashSenhaAsync(SENHA);
  const u = (perfil, x) => ({ senha, perfil, lojas: ['l1'], ativo: true, ...x });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um', nomesVenda: [LOJA], drive: {}, escalaAjustes: { '2026-11': { '2026-11-03': { ANA: { tipo: 'folga' } } } }, feriadosHoras: { '2026-11': { '2026-11-02': { ANA: 300 } } } }],
    usuarios: { dono1: u('franqueado'), ger1: u('gerente', { telas: ['resumo', 'mapa', 'comissionamento'], telasV: 8 }), vend1: u('vendedor', { vendedor: 'ANA' }) },
  }));
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Sheet1');
  ws.addRow(['Relatório de vendas']);
  ws.addRow(['Data', 'Número Cupom', 'Loja', 'Descrição', 'Quantidade', 'Valor Unitário', 'Desconto Unitário', 'Valor Total', 'Vendedor', 'Qtd. Itens no Cupom', 'Grupo', 'Código']);
  ws.addRow([new Date('2026-11-20T15:00:00Z'), 1, LOJA, 'CANECA', 1, 50, 0, 50, 'ANA', 1, 'ACESSÓRIOS', '500']);
  fs.mkdirSync(path.join(tmp, 'l1'), { recursive: true });
  await wb.xlsx.writeFile(path.join(tmp, 'l1', 'importacaoA.xlsx'));
  srv = spawn(process.execPath, ['server.js'], { cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-dinpes', NODE_ENV: 'test', IA_FALSO: '1', ZAP_URL: '', ZAP_TOKEN: '', COLETOR_URL: '', COLETOR_TOKEN: '', GITHUB_TOKEN: '', PAINEL_AMBIENTE: '', UPLOAD_TOKEN: '', COOKIE_SECURE: '' } });
  await require('./_subir')(srv, BASE);
  let ip = 1;
  for (const nome of ['dono1', 'ger1', 'vend1']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `203.0.113.${ip++}` }, body: new URLSearchParams({ usuario: nome, senha: SENHA }).toString() });
    cookies[nome] = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookies[nome].startsWith('ts_sess='), `login de ${nome}`);
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

test('ESC-CONF-01: escala — quem salva com a versão antiga recebe 409 e nada é gravado por cima; salvar em sequência não acusa', async () => {
  const url = (ym) => `/api/escala-ajustes?loja=l1&ym=${ym}`;
  const dono = (await metasDe('dono1')).versoes, ger = (await metasDe('ger1')).versoes;
  assert.equal(dono.escala['2026-11'], ger.escala['2026-11'], 'as duas telas leram a mesma versão');
  const ana = (ini) => ({ '2026-11-03': { ana: { tipo: 'trab', ini, fim: '18:00' } } });
  const r1 = await pedir('dono1', url('2026-11'), 'PUT', { ajustes: ana('10:00'), versao: dono.escala['2026-11'] });
  assert.equal(r1.status, 200);
  const v2 = (await r1.json()).versao;
  const r2 = await pedir('ger1', url('2026-11'), 'PUT', { ajustes: {}, versao: ger.escala['2026-11'] });
  assert.equal(r2.status, 409);
  assert.match((await r2.json()).erro, /Outra pessoa mudou a escala.*Recarregue/);
  assert.equal(lojaSalva().escalaAjustes['2026-11']['2026-11-03'].ANA.ini, '10:00', 'o que o dono salvou ficou');
  // a mesma tela salva de novo com a versão que voltou, e a que recarregou também consegue
  assert.equal((await pedir('dono1', url('2026-11'), 'PUT', { ajustes: ana('11:00'), versao: v2 })).status, 200);
  assert.equal((await pedir('ger1', url('2026-11'), 'PUT', { ajustes: ana('12:00'), versao: (await metasDe('ger1')).versoes.escala['2026-11'] })).status, 200);
  // mês sem nada salvo ("vazio") e tela antiga, sem versão
  const rv = await pedir('dono1', url('2026-12'), 'PUT', { ajustes: { '2026-12-03': { ANA: { tipo: 'folga' } } }, versao: 'vazio' });
  assert.equal(rv.status, 200);
  assert.equal((await pedir('ger1', url('2026-12'), 'PUT', { ajustes: {}, versao: 'vazio' })).status, 409);
  assert.equal((await pedir('ger1', url('2026-12'), 'PUT', { ajustes: {} })).status, 200, 'sem versão continua aceito');
  assert.equal((await metasDe('vend1')).versoes, undefined, 'a vendedora não salva: não recebe');
});

test('ESC-CONF-01: feriados — conflito nas horas do mês ou nos feriados locais dá 409; outro mês não atrapalha', async () => {
  const url = '/api/feriados?loja=l1';
  const v = (await metasDe('dono1')).versoes;
  const ver = (ym) => ({ mes: v.feriados[ym] || 'vazio', locais: v.locais });
  const corpo = (ym, d, min, x) => ({ ym, horas: { [d]: { ANA: min } }, locais: [], horarios: {}, ...x });
  const r1 = await pedir('dono1', url, 'PUT', corpo('2026-11', '2026-11-02', 360, { versao: ver('2026-11') }));
  assert.equal(r1.status, 200);
  const v2 = (await r1.json()).versao;
  const r2 = await pedir('ger1', url, 'PUT', corpo('2026-11', '2026-11-02', 60, { versao: ver('2026-11') }));
  assert.equal(r2.status, 409);
  assert.match((await r2.json()).erro, /Outra pessoa mudou os feriados.*Recarregue/);
  assert.equal(lojaSalva().feriadosHoras['2026-11']['2026-11-02'].ANA, 360);
  assert.equal((await pedir('ger1', url, 'PUT', corpo('2026-12', '2026-12-08', 60, { versao: ver('2026-12') }))).status, 200, 'outro mês, sem conflito');
  // a tela do dono salva de novo, agora com um feriado local; quem leu antes dele não apaga
  assert.equal((await pedir('dono1', url, 'PUT', corpo('2026-11', '2026-11-02', 300, { versao: v2, locais: [{ data: '2026-10-24', nome: 'Aniversário', anual: true }] }))).status, 200);
  assert.equal((await pedir('ger1', url, 'PUT', corpo('2027-01', '2027-01-01', 60, { versao: ver('2027-01') }))).status, 409, 'os locais valem para todos os meses');
  assert.equal(lojaSalva().feriadosLocais.length, 1);
  assert.equal((await pedir('ger1', url, 'PUT', { ym: '2027-01', horas: {} })).status, 200, 'sem versão continua aceito');
});

test('ESC-CONF-01: as telas mandam a versão que leram e guardam a que voltou', () => {
  const m = ler('mapa.js'), f = ler('feriados.js');
  assert.match(m, /velha\(state\.escAj\)\) state\.escAj = \{ ver: verAj,/, 'sem nada por salvar, a cópia acompanha os dados novos');
  assert.match(m, /AJ\.ver \|\|= verAj/);
  assert.match(m, /JSON\.stringify\(\{ ajustes: dados, versao: AJ\.ver\[m\] \}\)/);
  assert.match(m, /AJ\.ver\[m\] = j\.versao/);
  assert.match(f, /\.\.\.\(versao \? \{ versao \} : \{\}\)/);
  assert.match(f, /if \(j\.versao\) \{ versao = j\.versao;/);
});

test('BANCO-IMP-02: importar de novo o saldo da mesma pessoa na mesma data substitui, não soma em dobro', async () => {
  const imp = (saldos, data = '2026-11-01') => pedir('dono1', '/api/banco-horas/importar?loja=l1', 'POST', { data, saldos, motivo: 'planilha' });
  assert.equal((await imp([{ nome: 'ANA', min: 720 }, { nome: 'BIA', min: -60 }])).status, 200);
  assert.equal((await imp([{ nome: 'ana', min: 600 }])).status, 200);
  const lanc = () => lojaSalva().bancoHoras.lanc.map((x) => [x.nome, x.data, x.min]);
  assert.deepEqual(lanc(), [['BIA', '2026-11-01', -60], ['ANA', '2026-11-01', 600]], 'a outra pessoa não muda');
  assert.equal(BH.calcular(lojaSalva(), { ate: '2026-11-20', feriadosDoMes: null }).pessoas.get('ANA').saldo, 600);
  assert.equal((await imp([{ nome: 'ANA', min: 30 }], '2026-11-05')).status, 200);
  assert.equal(lanc().length, 3, 'outra data é outro saldo');
  assert.match(ler('bancohoras.js'), /const troca = \(y\) => y && y\.imp && y\.data === data\.value/, 'a tela troca na memória do mesmo jeito');
});
