'use strict';
/* Etapa 5 da matriz (docs/rastreabilidade.md): regras de Vendas, Equipe, Meta e Visão do dono que estavam 🟡/❌.
   VEN-04, VEN-08, VEN-10, VEN-13/EQP-01, VEN-15, VEN-17, VEN-18, VEN-19, EQP-05, EQP-06, EQP-08, DONO-04, META-VEND-01.
   Sem mudar código de produção: os arquivos do navegador rodam no Node (vm) como em vendas-regras.test.js, com as peças de
   tela trocadas por um desenho em memória; funções internas (grade do mapa, ordemGrupos do Início) são recortadas do texto do
   arquivo (o recorte falha se o nome mudar, e o teste avisa). O "hoje" do contexto é fixo (relógio parado). */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const RAIZ = path.join(__dirname, '../..');
const JS = path.join(RAIZ, 'public/js');
const ler = (f) => fs.readFileSync(path.join(JS, f), 'utf8');
const LOJA = 'LOJA TESTE';
const CAT_AROM = 'Chás aromatizados, Chás, Rooibos e Infusões Aromatizados, LOJA';

// desenho em memória (nenhuma peça toca em document)
const PECAS = `
class N {
  constructor(tag, attrs, kids) { this.tag = tag; this.attrs = attrs || {}; this.kids = []; this.isConnected = true; this.value = this.attrs.value ?? '';
    this.style = {}; this.dataset = {}; const cl = this.cls = new Set(String(this.attrs.class || '').split(/\\s+/).filter(Boolean));
    this.classList = { toggle() {}, add: (...c) => c.forEach((x) => cl.add(x)), remove: (...c) => c.forEach((x) => cl.delete(x)), contains: (c) => cl.has(c) }; this.append(...kids); }
  append(...k) { for (const x of k.flat(Infinity)) if (x != null && x !== false) this.kids.push(x); }
  prepend(...k) { const v = []; for (const x of k.flat(Infinity)) if (x != null && x !== false) v.push(x); this.kids.unshift(...v); }
  replaceChildren(...k) { this.kids = []; this.append(...k); }
  remove() {} after() {} addEventListener() {} setAttribute() {} replaceWith() {} querySelector() { return null; } querySelectorAll() { return []; }
  get textContent() { return this.kids.map((k) => (k && typeof k === 'object' && 'kids' in k ? k.textContent : String(k))).join(''); }
  set textContent(v) { this.kids = v === '' ? [] : [String(v)]; }
}
TS.h = (tag, attrs, ...kids) => new N(tag, attrs, kids);
TS.card = (titulo, sub, ...k) => new N('card', { titulo, sub }, k);
TS.cardWithTools = TS.card;
TS.__herois = [];
TS.table = (o) => new N('table', { o }, []);
TS.chart = (cfg) => new N('chart', { cfg }, []);
TS.heroi = (cols, o) => { TS.__herois.push({ cols, o }); return new N('heroi', { cols, o }, [...cols.filter(Boolean).flatMap((c) => [c.num, ...(c.linhas || [])]), o && o.extra]); };
TS.deltaSpan = (d) => new N('delta', { d }, [(d > 0 ? '+' : '') + Math.round(d * 1000) / 10 + '%']);
for (const k of ['seg', 'segFolha', 'dica', 'empty', 'section', 'subEstoque', 'subGrupo', 'botoesExpandir', 'etqPrazo', 'cardSec']) TS[k] = (...a) => new N(k, { a }, []);
TS.linhasNum = (itens) => new N('linhasNum', {}, itens.map((x) => new N('linha', { x }, [x.rot, x.num])));
TS.ehCelular = () => false; TS.teclado = () => {}; TS.render = () => {}; TS.periodoTexto = () => ''; TS.aoConfirmar = () => {};
TS.axisNum = () => ({}); TS.axisCat = {}; TS.axisBRL = {}; TS.pages = TS.pages || {}; TS.ativoVisivel = (x) => x;
TS.color = () => '#000000'; TS.alpha = (c) => c; TS.dsMedia = (label, data) => ({ label, data, media: true });
TS.cartaoRede = () => new N('rede', {}, []); TS.heroiProjecao = () => null;
TS.eu = { perfil: 'admin', pode: { configurar: true, custos: true } };
`;

const venda = (data, x = {}) => {
  const l = { data, cupom: 1, vendedor: 'ANA', qtd: 1, du: 0, soNumeros: null, qtdCha: 0, min: null, cod: '', vu: 100, descricao: 'Infusor', produto: 'Infusor', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'Acessórios, LOJA', ...x };
  if (x.vt == null) l.vt = (l.vu - (l.du || 0)) * (l.qtd ?? 1);
  return l;
};

/** arquivos do navegador num contexto novo, TS.db montado das linhas; relógio parado em `hoje` (15:00 UTC = 12:00 em SP) */
function painel(linhas, { hoje = '2026-11-20', arquivos = ['grupoprod.js', 'pages.js'], meta = {} } = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, Intl });
  ctx.__hoje = Date.parse(hoje + 'T15:00:00Z');
  vm.runInContext(`var window = globalThis; var location = { pathname: '/', hash: '' };
    Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(__hoje); } static now() { return __hoje; } };`, ctx);
  const run = (f) => vm.runInContext(ler(f), ctx, { filename: f });
  run('core.js');
  vm.runInContext('TS.pages = {};', ctx);
  for (const f of ['contas.js', 'rules.js']) run(f);
  vm.runInContext(PECAS, ctx);
  for (const f of arquivos) run(f);
  const dict = { loja: [], vendedor: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [], cod: [] };
  const id = (c, t) => { let i = dict[c].indexOf(t); if (i < 0) { dict[c].push(t); i = dict[c].length - 1; } return i; };
  const v = { data: [], cupom: [], min: [], qtd: [], soNumeros: [], qtdCha: [], vu: [], du: [], vt: [], loja: [], vendedor: [], cod: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [] };
  linhas.forEach((l, k) => {
    for (const c of ['data', 'min', 'qtd', 'soNumeros', 'qtdCha', 'vu', 'du', 'vt']) v[c].push(l[c] ?? null);
    v.cupom.push(l.cupomN ?? k + 1);
    for (const c of ['vendedor', 'descricao', 'produto', 'grupo', 'grupoC', 'cat', 'cod']) v[c].push(id(c, l[c] ?? ''));
    v.loja.push(id('loja', LOJA));
  });
  ctx.__raw = JSON.stringify({ vendas: v, dict, metas: [{ id: 'l1', nomesVenda: [LOJA], padrao: null, ...meta }] });
  vm.runInContext(`TS.db = TS.decode(JSON.parse(__raw)); TS.rules.prepare(); TS.state.loja = 'l1';
    globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });`, ctx);
  return vm.runInContext('TS', ctx);
}
const dia = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / 86400e3);
const iso = (d) => new Date(d * 86400e3).toISOString().slice(0, 10);
const perto = (a, b, msg, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${msg || ''} esperado ${b}, veio ${a}`);
function recorte(src, inicio, fim) {
  const a = src.indexOf(inicio);
  assert.ok(a >= 0, `não achei "${inicio}" (o código mudou de nome? atualize o teste)`);
  const b = src.indexOf(fim, a + inicio.length);
  assert.ok(b > a, `não achei o fim de "${inicio}"`);
  return src.slice(a, b + fim.length);
}
function achar(no, ok, out = []) {
  if (!no || typeof no !== 'object' || !('kids' in no)) return out;
  if (ok(no)) out.push(no);
  for (const k of no.kids) achar(k, ok, out);
  return out;
}

// ======================================= VEN-04 =======================================
test('VEN-04 e PER-CAL-01: Mês atual, Mês anterior e Ano atual pelo calendário; 28 dias e 12 meses até o último dia com venda', () => {
  // hoje = 20/11/2026, a última venda é de 31/10 (planilha atrasada). Decisão do dono (01/12/2026): "Mês atual" é novembro
  // (do dia 1º até hoje, ainda sem venda) e "Mês anterior" é outubro; "28 dias" e "12 meses" não perdem dias pelo atraso
  const TS = painel([venda('2025-01-15'), venda('2026-10-31')], { hoje: '2026-11-20' });
  const f = {};
  const p = (k) => { TS.aplicarPreset(k, f); return [f.de == null ? null : iso(f.de), f.ate == null ? null : iso(f.ate)]; };
  assert.deepStrictEqual(p('mes'), ['2026-11-01', '2026-11-20'], 'sem venda no mês: do dia 1º até hoje');
  assert.deepStrictEqual(p('mesAnt'), ['2026-10-01', '2026-10-31']);
  assert.deepStrictEqual(p('30d'), ['2026-10-04', '2026-10-31'], '28 dias inteiros terminando no último dia com venda');
  assert.deepStrictEqual(p('ano'), ['2026-01-01', '2026-10-31']);
  assert.deepStrictEqual(p('12m'), ['2025-11-01', '2026-10-31']);
  assert.deepStrictEqual(p('tudo'), [null, null]);
  assert.strictEqual(f.preset, 'tudo');
});

test('VEN-04: Hoje, Ontem e Semana atual seguem o dia de hoje em Brasília (de propósito: são do dia, não do último dia com venda)', () => {
  const TS = painel([venda('2026-10-31')], { hoje: '2026-11-20' }); // sexta-feira
  const f = {};
  TS.aplicarPreset('hoje', f); assert.deepStrictEqual([iso(f.de), iso(f.ate)], ['2026-11-20', '2026-11-20']);
  TS.aplicarPreset('ontem', f); assert.deepStrictEqual([iso(f.de), iso(f.ate)], ['2026-11-19', '2026-11-19']);
  TS.aplicarPreset('semana', f); assert.deepStrictEqual([iso(f.de), iso(f.ate)], ['2026-11-16', '2026-11-22'], 'segunda a domingo');
  // virada do mês (PER-CAL-01, pedido do dono 01/12/2026): no dia 1º, antes da primeira venda, "Mês atual" já é dezembro e
  // "Mês anterior" é novembro; a tela vazia diz "Ainda não há vendas de dezembro" e leva a novembro
  const T2 = painel([venda('2026-11-30')], { hoje: '2026-12-01' });
  T2.aplicarPreset('mes', f); assert.deepStrictEqual([iso(f.de), iso(f.ate)], ['2026-12-01', '2026-12-01']);
  Object.assign(T2.state.f, f);
  const vazio = T2.vazioMes();
  assert.match(vazio.textContent, /Ainda não há vendas de dezembro/);
  assert.match(vazio.textContent, /Ver novembro/);
  T2.aplicarPreset('mesAnt', f); assert.deepStrictEqual([iso(f.de), iso(f.ate)], ['2026-11-01', '2026-11-30']);
  Object.assign(T2.state.f, f);
  assert.strictEqual(T2.vazioMes(), null, 'em outro período, a frase de sempre');
});

// ======================================= VEN-08 =======================================
const CONSUMIVEL = { descricao: 'Saco amostra', produto: 'Saco amostra', grupo: 'CONSUMÍVEIS - SEM CONTROLE DE ESTOQUE', grupoC: 'CONSUMÍVEIS - SEM CONTROLE DE ESTOQUE', cat: 'Consumíveis, LOJA' };
test('VEN-08: consumível sem controle de estoque entra no faturamento e no cupom, mas não conta como item (PMA e IPA)', () => {
  const linhas = [
    venda('2026-11-10', { cupomN: 1, vu: 100 }),                          // 1 infusor de R$ 100
    venda('2026-11-10', { cupomN: 1, vu: 0.5, qtd: 200, ...CONSUMIVEL }),  // 200 sacos de amostra (R$ 100)
    venda('2026-11-10', { cupomN: 2, vu: 50, qtd: 10, ...CONSUMIVEL }),    // cupom só de consumível
  ];
  const TS = painel(linhas);
  const m = TS.metricas(TS.filtrar({ de: null, ate: null }));
  perto(m.vt, 100 + 100 + 500, 'faturamento com o consumível');
  assert.strictEqual(m.qtd, 1, 'só o infusor é item');
  assert.strictEqual(m.cupons, 2, 'o cupom só de consumível é atendimento');
  const ind = TS.indicadores(TS.filtrar({ de: null, ate: null }));
  perto(ind.pma, 700 / 1, 'PMA = faturamento ÷ itens (sem os 210 consumíveis)');
  perto(ind.ipa, 1 / 2, 'IPA = itens ÷ atendimentos');
});

test('VEN-08: a mesma regra no servidor (contas.js e fechamento do dia): consumível fora dos itens, dentro do faturamento', () => {
  const CT = require('../../public/js/contas');
  assert.strictEqual(CT.semItem('CONSUMÍVEIS - SEM CONTROLE DE ESTOQUE'), true);
  assert.strictEqual(CT.semItem('CONSUMIVEIS SEM CONTROLE'), true, 'sem acento também');
  assert.strictEqual(CT.semItem('CONSUMÍVEIS'), false, 'consumível COM controle conta como item');
  assert.strictEqual(CT.semItem('ACESSÓRIOS'), false);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e5v-'));
  process.env.DATA_DIR = tmp;
  try {
    const FE = require('../../src/fechamento');
    const vs = [
      { data: '2026-11-10', cupom: 1, loja: 'L', vendedor: 'ANA', descricao: 'Infusor', grupoC: 'ACESSÓRIOS', qtd: 1, vt: 100 },
      { data: '2026-11-10', cupom: 1, loja: 'L', vendedor: 'ANA', descricao: 'Saco amostra', grupoC: 'CONSUMÍVEIS - SEM CONTROLE DE ESTOQUE', qtd: 200, vt: 100 },
    ];
    const f = FE.calcular({ loja: { id: 'x', nome: 'X', meta: 3000 }, vendas: vs, metaPlanilha: null }, '2026-11-10');
    assert.strictEqual(f.vendas.realizadas, 200);
    assert.strictEqual(f.itens, 1);
    perto(f.pma, 200);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

// ======================================= VEN-10 =======================================
test('VEN-10: item a R$ 0,01 é prêmio de fidelidade quando o mesmo produto tem venda normal ou o nome tem "Fidelidade"', () => {
  const linhas = [
    venda('2026-11-10', { descricao: 'Sunny Peach 50G', vu: 25 }),                 // venda normal
    venda('2026-11-11', { descricao: 'Sunny Peach 50G', vu: 0.01 }),               // prêmio: o mesmo nome tem venda normal
    venda('2026-11-11', { descricao: 'sunny-peach 50g fidelidade', vu: 0.01 }),    // o nome casa sem acento/caixa/"Fidelidade"
    venda('2026-11-12', { descricao: 'Caneca Natal Fidelidade', vu: 0.01 }),       // "Fidelidade" no nome
    venda('2026-11-12', { descricao: 'Promo Chaveiro', vu: 0.01 }),                // R$ 0,01 de outro nome: brinde, não resgate
    venda('2026-11-13', { descricao: 'Caneca Natal Fidelidade', vu: 30 }),         // a R$ 30 não é resgate
  ];
  const TS = painel(linhas);
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5].map((i) => TS.ehResgate(i)), [false, true, true, true, false, false]);
  // fora do faturamento todos os itens a R$ 0,01 (resgate ou brinde)
  const m = TS.metricas(TS.filtrar({ de: null, ate: null }));
  perto(m.vt, 25 + 30);
  assert.strictEqual(m.cupons, 2);
});

// ======================================= VEN-13 / EQP-01 =======================================
const IND = require('../../src/indicadores');
test('EQP-01/VEN-13: meta do mês na tela — digitada no mês > automática (ano anterior sem Espaço Gourmet + %) > padrão', () => {
  const linhas = [
    venda('2025-11-10', { vu: 1000 }),
    venda('2025-11-11', { vu: 500, descricao: 'Chá da casa', grupo: 'ESPAÇO GOURMET', grupoC: 'ESPAÇO GOURMET', cat: 'ESPAÇO GOURMET' }), // EG: fora da base
    venda('2025-11-11', { vu: 50, descricao: 'Taxa de Serviço' }), // taxa: fora da base
    venda('2026-11-10'),
  ];
  const T = (meta) => painel(linhas, { meta }).metaCalc('2026-11');
  assert.deepStrictEqual({ ...T({ meses: { '2026-11': 7000 }, metaAuto: { ativo: true, pct: 10 }, padrao: 5000 }) }, { valor: 7000, origem: 'mes' });
  assert.deepStrictEqual({ ...T({ metaAuto: { ativo: true, pct: 10 }, padrao: 5000 }) }, { valor: 1100, origem: 'auto' });
  assert.deepStrictEqual({ ...T({ metaAuto: { ativo: false, pct: 10 }, padrao: 5000 }) }, { valor: 5000, origem: 'padrao' });
  // automática sem venda no ano anterior: cai para o padrão
  assert.deepStrictEqual({ ...painel([venda('2026-11-10')], { meta: { metaAuto: { ativo: true, pct: 10 }, padrao: 5000 } }).metaCalc('2026-11') }, { valor: 5000, origem: 'padrao' });
});

test('EQP-01/VEN-13: meta do mês no servidor (e-mail do fechamento, meta de hoje, rede) — a mesma ordem', () => {
  const vs = [{ data: '2025-11-10', vt: 1000, grupoC: 'ACESSÓRIOS', descricao: 'Infusor' }, { data: '2025-11-11', vt: 500, grupoC: 'ESPAÇO GOURMET', descricao: 'Chá' }, { data: '2025-11-11', vt: 50, grupoC: 'ACESSÓRIOS', descricao: 'Taxa de Serviço' }];
  assert.strictEqual(IND.metaMes({ metas: { '2026-11': 7000 }, metaAuto: { ativo: true, pct: 10 }, meta: 5000 }, '2026-11', 4000, vs), 7000);
  assert.strictEqual(IND.metaMes({ metaAuto: { ativo: true, pct: 10 }, meta: 5000 }, '2026-11', 4000, vs), 1100);
  assert.strictEqual(IND.metaMes({ meta: 5000 }, '2026-11', 4000, vs), 5000);
  assert.strictEqual(IND.metaMes({}, '2026-11', 4000, vs), 4000, 'sem meta da loja: a da planilha Meta');
  assert.strictEqual(IND.metaMes({}, '2026-11', null, vs), null);
});

test('EQP-01/VEN-13: tela e servidor dão a MESMA meta automática (taxas pela definição única TS.contas.ehTaxa)', () => {
  // nov/2025: R$ 1.000 de venda + "taxa de serviço " (outra caixa, espaço no fim: TS.contas.ehTaxa diz que é taxa) R$ 100
  const linhas = [venda('2025-11-10', { vu: 1000 }), venda('2025-11-10', { vu: 100, descricao: 'taxa de serviço ' }), venda('2026-11-10')];
  const tela = painel(linhas, { meta: { metaAuto: { ativo: true, pct: 10 }, padrao: null } }).metaCalc('2026-11').valor;
  const srv = IND.metaMes({ metaAuto: { ativo: true, pct: 10 } }, '2026-11', null, linhas);
  assert.strictEqual(srv, 1100, 'servidor: base 1.000 + 10%');
  assert.strictEqual(tela, srv, 'tela tem de dar o mesmo valor do e-mail do fechamento');
});

test('META-AUTO-01: meta automática pela base das vendas da meta do ano anterior (decisão do dono B2) — vender igual com 0% dá 100%, na tela e no servidor', () => {
  // nov/2025: R$ 1.000 de acessório (meta) + R$ 200 de consumível sem controle e R$ 0,01 de prêmio (fora da meta)
  const linhas = [
    venda('2025-11-10', { vu: 1000 }),
    venda('2025-11-10', { vu: 200, descricao: 'Copo', grupo: 'CONSUMÍVEIS - SEM CONTROLE DE ESTOQUE', grupoC: 'CONSUMÍVEIS - SEM CONTROLE DE ESTOQUE', cat: 'Consumíveis' }),
    venda('2025-11-10', { vu: 0.01, descricao: 'Prêmio' }),
    venda('2026-11-10', { vu: 1000 }),
  ];
  const TS = painel(linhas, { meta: { metaAuto: { ativo: true, pct: 0 }, padrao: null } });
  const tela = TS.metaCalc('2026-11');
  const srv = IND.metaMes({ metaAuto: { ativo: true, pct: 0 } }, '2026-11', null, linhas);
  assert.deepStrictEqual({ ...tela }, { valor: 1000, origem: 'auto' }, 'base = só as vendas da meta (sem o grupo fora da meta nem o R$ 0,01)');
  assert.strictEqual(srv, 1000);
  assert.strictEqual(IND.vendasMetaPorMes(linhas)['2026-11'] / tela.valor, 1, 'vendeu igual ao ano passado com 0% → 100% da meta');
  assert.strictEqual(IND.metaMes({ metaAuto: { ativo: true, pct: 10 } }, '2026-11', null, linhas), 1100);
});

// ======================================= VEN-15 =======================================
test('VEN-15: Promoção — período × os N dias antes, com a variação pela média por dia (períodos de tamanhos diferentes)', () => {
  // promoção de 5 dias (16 a 20/11) com R$ 200/dia; os 30 dias antes (17/10 a 15/11) com R$ 100/dia
  const linhas = [];
  for (let d = dia('2026-10-17'); d <= dia('2026-11-15'); d++) linhas.push(venda(iso(d), { vu: 100 }));
  for (let d = dia('2026-11-16'); d <= dia('2026-11-20'); d++) linhas.push(venda(iso(d), { vu: 200 }));
  linhas.push(venda('2026-10-16', { vu: 5000 })); // antes da janela de 30 dias: não entra no "antes"
  const TS = painel(linhas);
  TS.state.f.de = dia('2026-11-16'); TS.state.f.ate = dia('2026-11-20');
  TS.state.promo = { dias: 30 };
  const raiz = TS.h('div');
  TS.pages.promocao(raiz);
  const h = TS.__herois[0];
  const fat = h.cols.find((c) => c.rot === 'Faturamento');
  assert.match(fat.dica, /R\$\s?200\/dia em 5 dia\(s\) contra R\$\s?100\/dia nos 30 dias anteriores/);
  const delta = achar(fat.linhas[0], (n) => n.tag === 'delta')[0];
  perto(delta.attrs.d, 1, '+100% pela média por dia (não 1.000 × 3.000 = −67%)');
  assert.match(fat.linhas[0].textContent, /antes R\$\s?3\.000 em 30 dias/);
  const at = h.cols.find((c) => c.rot === 'Atendimentos');
  perto(achar(at.linhas[0], (n) => n.tag === 'delta')[0].attrs.d, 0, '1 cupom/dia nos dois períodos');
  assert.match(h.o.legenda, /Comparado com 17\/10\/2026 a 15\/11\/2026 \(os 30 dias antes de 16\/11\/2026\)/); // CARDS-NUM-01: no cabeçalho dos cards
  // TKM não é total: compara direto (R$ 200 × R$ 100)
  const tkm = h.cols.find((c) => c.rot === 'TKM');
  perto(achar(tkm.linhas[0], (n) => n.tag === 'delta')[0].attrs.d, 1);
});

test('VEN-15: Promoção sem período escolhido pede as datas (não compara "tudo")', () => {
  const TS = painel([venda('2026-11-10')]);
  TS.state.f.de = null; TS.state.f.ate = null;
  const raiz = TS.h('div');
  TS.pages.promocao(raiz);
  assert.match(raiz.textContent, /Escolha um período/);
  assert.strictEqual(TS.__herois.length, 0);
});

// ======================================= VEN-17 =======================================
test('VEN-17: média da franquia é anônima — nada de id ou nome de outra loja; com menos de 4 lojas, nenhum indicador', () => {
  const RCOMP = require('../../src/redecomp');
  const parte = (id, nome, vt) => ({ id, loja: { id, nome, meta: 10000 }, metaPlanilha: null, xml: null,
    vendas: [5, 6, 7].map((d) => ({ data: `2026-10-0${d}`, cupom: d, loja: nome, vendedor: 'VEND ' + nome, descricao: 'Infusor', grupoC: 'ACESSÓRIOS', cat: 'Acessórios, LOJA', qtd: 1, vu: vt, vt })) });
  const partes = [parte('minha', 'LOJA MINHA', 100), parte('outra1', 'LOJA SEGREDO UM', 200), parte('outra2', 'LOJA SEGREDO DOIS', 300), parte('outra3', 'LOJA SEGREDO TRES', 400)];
  const r = IND.rede(partes, '2026-10', 'minha');
  assert.strictEqual(r.lojas, 4);
  assert.ok(r.indicadores.length > 0);
  const vt = r.indicadores.find((x) => x.k === 'vt');
  perto(vt.media, (300 + 600 + 900 + 1200) / 4); perto(vt.minha, 300); assert.strictEqual(vt.posicao, 0);
  const txt = JSON.stringify(r);
  for (const s of ['outra1', 'outra2', 'outra3', 'SEGREDO', 'VEND ']) assert.ok(!txt.includes(s), `"${s}" não pode sair na resposta da rede`);
  // só 3 lojas: a média revelaria demais
  const r3 = IND.rede(partes.slice(0, 3), '2026-10', 'minha');
  assert.strictEqual(r3.lojas, 3); assert.deepStrictEqual(r3.indicadores, []);
  // gráficos dos Comparativos: também sem identificar as outras lojas
  const c = RCOMP.comparativos(partes, dia('2026-10-01'), dia('2026-10-31'), 'dia');
  const tc = JSON.stringify(c);
  for (const s of ['outra1', 'outra2', 'outra3', 'SEGREDO', 'VEND ']) assert.ok(!tc.includes(s), `"${s}" não pode sair nos comparativos da rede`);
});

// ======================================= VEN-18 =======================================
test('VEN-18: Mapa de calor — feriado não conta como dia nem soma movimento na média do dia da semana', () => {
  const src = recorte(ler('mapa.js'), '  function grade(cs, de, ate, metrica, ehFeriado) {', '\n  }');
  const grade = vm.runInNewContext(`(${src.trim().replace(/^function grade/, 'function')})`);
  // 3 sextas: 06/11, 13/11, 20/11 (20/11 = Consciência Negra); 10 cupons às 15h em cada sexta normal, 40 no feriado
  const cs = [];
  const sexta = 4; // segunda = 0
  for (const [d, n] of [['2026-11-06', 10], ['2026-11-13', 10], ['2026-11-20', 40]]) for (let k = 0; k < n; k++) cs.push({ day: dia(d), wd: sexta, min: 15 * 60, vt: 10, qtd: 1 });
  const fer = new Set(['2026-11-20']);
  const ehFer = (d) => fer.has(iso(d));
  // a tela tira os cupons do feriado antes (lista0.filter(!ehFeriado)) e passa ehFeriado para não contar o dia
  const sem = grade(cs.filter((c) => !ehFer(c.day)), dia('2026-11-02'), dia('2026-11-22'), 'cupons', ehFer);
  assert.strictEqual(sem.nDias[sexta], 2, 'duas sextas sem o feriado');
  perto(sem.media[sexta][15], 10, 'média de 10 cupons às 15h');
  const com = grade(cs, dia('2026-11-02'), dia('2026-11-22'), 'cupons', null);
  perto(com.media[sexta][15], 20, 'com o feriado a média subiria para 20');
  // o filtro dos cupons de feriado está na tela do mapa, com as datas de TS.datasFeriado
  const tela = ler('mapa.js');
  assert.match(tela, /const lista = lista0\.filter\(\(c\) => !ehFeriado\(c\.day\)\);/);
  assert.match(tela, /const g = grade\(lista, de, ate, met, ehFeriado\);/);
});

test('VEN-18: TS.datasFeriado traz os feriados nacionais e os locais da loja', () => {
  const ctx = vm.createContext({ console });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' };", ctx);
  vm.runInContext(ler('core.js'), ctx);
  vm.runInContext(ler('feriados.js'), ctx);
  const TS = vm.runInContext('TS', ctx);
  const s = TS.datasFeriado({ feriadosLocais: [{ data: '2020-10-24', nome: 'Aniversário da cidade' }] }, 2026, 2026);
  assert.ok(s.has('2026-10-24'), 'feriado local anual');
  for (const d of ['2026-01-01', '2026-04-21', '2026-09-07', '2026-11-20', '2026-12-25']) assert.ok(s.has(d), d);
  assert.ok(!s.has('2026-11-19'));
});

// ======================================= VEN-19 =======================================
test('VEN-19: Início — "Dados e configuração" sempre primeiro; os outros grupos pelo pior aviso (vermelho > amarelo > azul); dentro do grupo, vermelhos primeiro', () => {
  const src = ler('inicio.js');
  const consts = recorte(src, '  const AREAS = [', ';\n') + recorte(src, '  const NIVEL = {', ';\n');
  const fn = recorte(src, '  function ordemGrupos(avisos) {', '\n  }');
  const ordemGrupos = vm.runInNewContext(`${consts}\n${fn}\nordemGrupos`);
  const r = JSON.parse(JSON.stringify(ordemGrupos([
    { area: 'vendas', nivel: 'info', t: 'v1' },
    { area: 'franquia', nivel: 'erro', t: 'f1' },
    { area: 'dados', nivel: 'info', t: 'd1' },
    { area: 'estoque', nivel: 'warn', t: 'e1' },
    { area: 'estoque', nivel: 'erro', t: 'e2' },
    { area: 'inventario', nivel: 'warn', t: 'i1' },
    { area: 'qualquer', nivel: 'warn', t: 'o1' }, // área desconhecida vai para "Outros"
  ])));
  assert.deepStrictEqual(r.map((g) => g.area), ['dados', 'estoque', 'franquia', 'inventario', 'outros', 'vendas']);
  assert.deepStrictEqual(r.find((g) => g.area === 'estoque').avisos.map((a) => a.t), ['e2', 'e1']);
  assert.strictEqual(r[0].rotulo, 'Dados e configuração');
  // sem aviso de dados: o grupo não aparece vazio
  assert.ok(!ordemGrupos([{ area: 'vendas', nivel: 'warn' }]).some((g) => g.area === 'dados'));
});

// ======================================= EQP-05 =======================================
test('EQP-05: premiação — R$ por indicador batido (TKM, IPA, PMA), só a partir do mínimo de indicadores', () => {
  const TS = painel([venda('2026-11-10')]);
  const R = TS.rules;
  const rg = R.fundir(R.MODELOS.padrao.regras, { premiacao: { ativa: true, valor: 50, tkm: 260, ipa: 3, pma: 86.66, minimo: 2, minAtend: 0 } });
  const p = (tkm, ipa, pma) => R.premiacao({ tkm, ipa, pma, cupons: 100 }, rg);
  assert.strictEqual(p(300, 4, 90), 150, 'os três batidos');
  assert.strictEqual(p(300, 4, 80), 100, 'dois batidos (TKM e IPA)');
  assert.strictEqual(p(250, 4, 90), 100, 'IPA e PMA');
  assert.strictEqual(p(300, 2, 80), 0, 'só um: abaixo do mínimo de 2');
  assert.strictEqual(p(260, 3, 86.66), 150, 'igual à meta conta como batido');
  assert.strictEqual(R.premiacao({ tkm: 300, ipa: 4, pma: 90, cupons: 100 }, R.fundir(rg, { premiacao: { minimo: 3 } })), 150);
  assert.strictEqual(R.premiacao({ tkm: 300, ipa: 4, pma: 80, cupons: 100 }, R.fundir(rg, { premiacao: { minimo: 3 } })), 0);
  assert.strictEqual(R.premiacao({ tkm: 300, ipa: 4, pma: 90, cupons: 100 }, R.fundir(rg, { premiacao: { ativa: false } })), 0, 'desligada');
});

test('EQP-05: na tabela do Comissionamento, a premiação de cada vendedora sai dos indicadores dela no mês', () => {
  // ANA: 25 cupons de R$ 300 com 4 itens de R$ 75 → TKM 300 ✓, IPA 4 ✓, PMA 75 ✗ → 2 de 3 = R$ 100
  // BIA: 25 cupons de R$ 100 com 1 item → TKM ✗, IPA ✗, PMA 100 ✓ → 1 de 3 = 0
  const linhas = [];
  for (let k = 0; k < 25; k++) {
    linhas.push(venda(`2026-10-${String(1 + (k % 28)).padStart(2, '0')}`, { cupomN: 1000 + k, vendedor: 'ANA', qtd: 4, vu: 75 }));
    linhas.push(venda(`2026-10-${String(1 + (k % 28)).padStart(2, '0')}`, { cupomN: 2000 + k, vendedor: 'BIA', qtd: 1, vu: 100 }));
  }
  const TS = painel(linhas, { meta: { regras: { premiacao: { ativa: true, valor: 50, tkm: 260, ipa: 3, pma: 86.66, minimo: 2, minAtend: 20 } } } });
  const b = TS.filtrar({ de: dia('2026-10-01'), ate: dia('2026-10-31') });
  const res = TS.rules.comissionamento({ base: b, baseSemVend: b, metaLoja: 30000, vendBonus: '', ym: '2026-10' });
  const row = (n) => res.rows.find((r) => r.vendedor === n);
  perto(row('ANA').tkm, 300); perto(row('ANA').ipa, 4); perto(row('ANA').pma, 75);
  assert.strictEqual(row('ANA').premiacao, 100);
  assert.strictEqual(row('BIA').premiacao, 0);
});

// ======================================= EQP-06 =======================================
test('EQP-06: bônus sobre os outros vendedores — faixas abaixo / bateu / 120% da meta e só na linha escolhida', () => {
  const TS = painel([venda('2026-10-10')]);
  const R = TS.rules, b = { abaixo: 0.005, bate: 0.01, acima120: 0.015 };
  assert.strictEqual(R.aliquotaBonus(9999, 10000, b), 0.005);
  assert.strictEqual(R.aliquotaBonus(10000, 10000, b), 0.01, 'bateu exatamente');
  assert.strictEqual(R.aliquotaBonus(11999, 10000, b), 0.01);
  assert.strictEqual(R.aliquotaBonus(12000, 10000, b), 0.015, '120% exatos');
  assert.strictEqual(R.aliquotaBonus(50000, 0, b), 0.005, 'sem meta da loja: menor faixa');
  // tabela: ANA 6.000, BIA 4.000 (vendas da meta 10.000 = meta) → ANA recebe 1% das vendas de BIA; BIA não tem bônus
  const linhas = [venda('2026-10-05', { cupomN: 1, vendedor: 'ANA', vu: 6000 }), venda('2026-10-06', { cupomN: 2, vendedor: 'BIA', vu: 4000 }),
    venda('2026-10-06', { cupomN: 3, vendedor: 'BIA', vu: 40, descricao: 'Taxa de Serviço', grupo: 'ESPAÇO GOURMET', grupoC: 'ESPAÇO GOURMET', cat: 'ESPAÇO GOURMET' })];
  const T2 = painel(linhas, { meta: { regras: { bonus: b, premiacao: { ativa: false } } } });
  const base = T2.filtrar({ de: dia('2026-10-01'), ate: dia('2026-10-31') });
  const res = T2.rules.comissionamento({ base, baseSemVend: base, metaLoja: 10000, vendBonus: 'ANA', ym: '2026-10' });
  perto(res.rows.find((r) => r.vendedor === 'ANA').bonus, 4000 * 0.01, 'sobre as vendas dos outros, sem a taxa de serviço');
  assert.strictEqual(res.rows.find((r) => r.vendedor === 'BIA').bonus, null);
  perto(res.rows.find((r) => r.vendedor === 'ANA').base, res.rows.find((r) => r.vendedor === 'ANA').cArom + res.rows.find((r) => r.vendedor === 'ANA').cPuro + res.rows.find((r) => r.vendedor === 'ANA').cAcess + 40, 'o bônus entra no a pagar');
});

// ======================================= EQP-08 / DONO-04 / META-VEND-01 =======================================
const MH = require('../../src/metahoje');
const MD = require('../../public/js/metadia');
/** core, contas, rules, feriados, extras, metadia, msgwpp, fidelidade e clientes (cartaoMetaDia) */
function telaMeta(linhas, meta, hoje) {
  return painel(linhas, { hoje, meta, arquivos: ['feriados.js', 'extras.js', 'metadia.js', 'msgwpp.js', 'fidelidade.js', 'clientes.js'] });
}
const ARO = { descricao: 'Chá Preto 50G', produto: 'Chá Preto', grupo: 'CHÁ PRETO AROMATIZADO', grupoC: 'CHÁ AROMATIZADO', cat: CAT_AROM };
test('EQP-08: meta de hoje = (meta do mês − vendas da meta até ontem) ÷ dias de loja aberta que faltam, com hoje; partes iguais sem escala', () => {
  // novembro/2026, meta 30.000; até ontem (1 a 19) 19 × 1.000 = 19.000 de vendas da meta (+ Espaço Gourmet, fora)
  // hoje = sexta 20/11; a loja fecha no domingo → dias abertos de 20 a 30: 11 − 2 domingos (22 e 29) = 9
  const linhas = [];
  for (let d = 1; d <= 19; d++) {
    linhas.push(venda(`2026-11-${String(d).padStart(2, '0')}`, { ...ARO, vendedor: d % 2 ? 'ANA' : 'BIA', vu: 1000 }));
    linhas.push(venda(`2026-11-${String(d).padStart(2, '0')}`, { vu: 300, descricao: 'Chá da casa', grupo: 'ESPAÇO GOURMET', grupoC: 'ESPAÇO GOURMET', cat: 'ESPAÇO GOURMET' }));
  }
  const operacao = { funcionamento: { dom: { fechado: true }, seg: { abre: '10:00', fecha: '22:00' }, ter: { abre: '10:00', fecha: '22:00' }, qua: { abre: '10:00', fecha: '22:00' }, qui: { abre: '10:00', fecha: '22:00' }, sex: { abre: '10:00', fecha: '22:00' }, sab: { abre: '10:00', fecha: '22:00' }, feriado: { mesmoDoDia: true } } };
  // servidor (meta de hoje da vendedora)
  const r = MH.calcular({ loja: { id: 'l1', metas: { '2026-11': 30000 }, operacao }, vendas: linhas, metaPlanilha: null, hoje: '2026-11-20' });
  assert.strictEqual(r.ateOntem, 19000);
  assert.strictEqual(r.restam, 9);
  perto(r.metaHoje, 11000 / 9);
  assert.deepStrictEqual(r.divisao.partes.map((p) => [p.nome, Math.round(p.alvo * 100) / 100]).sort(), [['ANA', 611.11], ['BIA', 611.11]]);
  // tela (cartão do Início): os mesmos números
  const TS = telaMeta(linhas, { meses: { '2026-11': 30000 }, operacao }, '2026-11-20');
  TS.eu = { perfil: 'admin', pode: { configurar: true } };
  const card = TS.cartaoMetaDia();
  assert.ok(card, 'cartão montado');
  const txt = card.textContent;
  assert.match(txt, new RegExp(TS.fmt.brl0(11000 / 9).replace(/[.$]/g, '\\$&').replace(/\s/g, '\\s')), 'meta de hoje R$ 1.222 no cartão: ' + txt);
  assert.match(txt, /9 dias/, 'dias de loja aberta que faltam: ' + txt);
});

test('DONO-04: com escala, a meta de hoje vai pelas horas; a soma das partes é a meta de hoje (a meta do mês e a comissão não mudam)', () => {
  const r = MD.dividir({ meta: 1200, pessoas: ['ANA', 'BIA', 'CAU'], horas: [['ANA', 480], ['BIA', 240]], semEscala: 'nao-lancada', ferias: [], hoje: '2026-11-20' });
  assert.strictEqual(r.modo, 'escala');
  const alvo = Object.fromEntries(r.partes.map((p) => [p.nome, p.alvo]));
  perto(alvo.ANA, 800); perto(alvo.BIA, 400);
  perto(r.partes.reduce((s, p) => s + p.alvo, 0), 1200, 'a meta de hoje inteira, só dividida de outro jeito');
  // a vendedora (sem a escala dos colegas): partes iguais, com o motivo dito no cartão
  const v = MD.dividir({ meta: 1200, pessoas: ['ANA', 'BIA', 'CAU'], horas: null, semEscala: 'sem-acesso', ferias: [], hoje: '2026-11-20' });
  assert.strictEqual(v.modo, 'igual'); assert.strictEqual(v.motivo, 'sem-acesso');
  for (const p of v.partes) perto(p.alvo, 400);
});

test('META-VEND-01: feriado com o horário padrão de feriados "fechado" conta como loja fechada no servidor e na tela', () => {
  const operacao = { funcionamento: { dom: { abre: '14:00', fecha: '20:00' }, seg: { abre: '10:00', fecha: '22:00' }, ter: { abre: '10:00', fecha: '22:00' }, qua: { abre: '10:00', fecha: '22:00' }, qui: { abre: '10:00', fecha: '22:00' }, sex: { abre: '10:00', fecha: '22:00' }, sab: { abre: '10:00', fecha: '22:00' }, feriado: { mesmoDoDia: false, fechado: true, abre: '14:00', fecha: '20:00' } } };
  const TS = telaMeta([venda('2026-12-01')], { operacao }, '2026-12-20');
  const cfg = TS.db.metas[0];
  assert.strictEqual(TS.lojaAberta(cfg, '2026-12-25'), false, 'tela: Natal fechado pelo horário de feriados');
  assert.strictEqual(TS.lojaAberta(cfg, '2026-12-24'), true);
  assert.strictEqual(IND.lojaAberta({ id: 'l1', operacao }, '2026-12-25'), false, 'servidor: a mesma resposta');
});
