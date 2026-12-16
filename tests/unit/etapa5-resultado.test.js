'use strict';
/* Etapa 5 da matriz (docs/rastreabilidade.md): Resultado e Rentabilidade — RES-01 (o ⓘ do mês em andamento bate com a conta
   dos fixos cheios, D-02), RES-03 (cada linha da DRE contra o mesmo mês do ano anterior), RES-05 (lucro, contribuição, curva
   ABC e lucro por vendedora) e RES-06 (qual pacote oferecer, por tamanho).
   Sem mudar código de produção: o mesmo jeito de margem-resultado.test.js (cópia do montador, não importado) — os arquivos
   do navegador rodam no Node (vm), o /api/estoque vem de um fetch falso e as peças de tela são um desenho em memória. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '../../public/js');
const LOJA = 'LOJA TESTE';
const HOJE = '2026-11-20';
const CAT_AROM = 'Chás aromatizados, Chás, Rooibos e Infusões Aromatizados, LOJA';

// peças de tela trocadas por nós em memória (nenhuma toca em document)
const PECAS = `
class N {
  constructor(tag, attrs, kids) { this.tag = tag; this.attrs = attrs || {}; this.kids = []; this.isConnected = true; this.value = this.attrs.value ?? '';
    this.style = {}; this.dataset = {}; this.classList = { toggle() {}, add() {}, remove() {}, contains() { return false; } }; this.append(...kids); }
  append(...k) { for (const x of k.flat(Infinity)) if (x != null && x !== false) this.kids.push(x); }
  replaceChildren(...k) { this.kids = []; this.append(...k); }
  remove() {} after() {} addEventListener() {} setAttribute() {} replaceWith() {} querySelector() { return null; }
  get textContent() { return this.kids.map((k) => (k && typeof k === 'object' && 'kids' in k ? k.textContent : String(k))).join(''); }
}
TS.h = (tag, attrs, ...kids) => new N(tag, attrs, kids);
TS.card = (titulo, sub, ...k) => new N('card', { titulo, sub }, k);
TS.cardWithTools = TS.card;
TS.table = (o) => new N('table', { o }, []);
for (const k of ['heroi', 'seg', 'segFolha', 'dica', 'chart', 'empty', 'linhasNum', 'subEstoque', 'subGrupo', 'botoesExpandir', 'deltaSpan']) TS[k] = (...a) => new N(k, { a }, []);
TS.ehCelular = () => false; TS.teclado = () => {}; TS.render = () => {}; TS.telasEstoque = []; TS.periodoTexto = () => '';
TS.axisNum = () => ({}); TS.axisCat = () => ({}); TS.pages = {};
TS.eu = { pode: { configurar: true, custos: true } };
TS.hojeSP = () => '${HOJE}';
`;

/** linha de venda como o servidor guarda */
const venda = (data, x) => ({ data, cupom: 1, vendedor: 'ANA', qtd: 1, du: 0, soNumeros: null, qtdCha: 0, min: null, cod: '', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'Acessórios, LOJA', ...x, vt: x.vt ?? (x.vu - (x.du || 0)) * (x.qtd ?? 1) });
const cha50 = (data, qtd, x = {}) => venda(data, { qtd, vu: 25, cod: '270101', soNumeros: 50, qtdCha: 0.05 * qtd, descricao: 'Chá Preto 50G', produto: 'Chá Preto', grupo: 'CHÁ PRETO AROMATIZADO', grupoC: 'CHÁ AROMATIZADO', cat: CAT_AROM, ...x });
const infusor = (data, qtd, x = {}) => venda(data, { qtd, vu: 50, cod: '500', descricao: 'Infusor', produto: 'Infusor', vendedor: 'BIA', ...x });
const bule = (data, qtd, x = {}) => venda(data, { qtd, vu: 50, cod: '502', descricao: 'Bule', produto: 'Bule', ...x });
const xicara = (data, qtd, x = {}) => venda(data, { qtd, vu: 50, du: 30, cod: '503', descricao: 'Xícara', produto: 'Xícara', ...x });
const EG = { grupo: 'ESPAÇO GOURMET', grupoC: 'ESPAÇO GOURMET', cat: 'ESPAÇO GOURMET' };
const taxaServico = (data, vt) => venda(data, { vu: vt, descricao: 'Taxa de Serviço', produto: 'Taxa de Serviço', ...EG });
const taxaDelivery = (data, vt) => venda(data, { vu: vt, descricao: 'Taxa Delivery', produto: 'Taxa Delivery', grupo: 'OUTROS', grupoC: 'OUTROS', cat: 'x' });

const ESTOQUE = { em: `${HOJE}T10:00:00Z`, itens: [
  { cod: '27010', desc: 'Chá Preto', un: 'Kg', tipo: 'IN', custo: 200, qtd: 2 },
  { cod: '900', desc: 'Saco kraft', un: 'UN', tipo: 'IN', custo: 1, qtd: 100 },
  { cod: '500', desc: 'Infusor', un: 'UN', tipo: 'PN', custo: 20, qtd: 5 },
  { cod: '501', desc: 'Caneca', un: 'UN', tipo: 'PN', custo: 0, qtd: 5 },
  { cod: '502', desc: 'Bule', un: 'UN', tipo: 'PN', custo: 45, qtd: 5 },
  { cod: '503', desc: 'Xícara', un: 'UN', tipo: 'PN', custo: 15, qtd: 5 },
] };
const CFG = { simplesPct: 6, cartaoPct: 2, margemMin: 15, margemAlvo: 30, entregaDias: 7, coberturaDias: 14, paradoDias: 60,
  embalagens: { 50: [{ cod: '900', qtd: 1 }], 100: [{ cod: '900', qtd: 1 }] },
  outros: [{ nome: 'Aluguel', tipo: 'mes', valor: 1000, aplica: 'tudo', cat: 'imovel' }, { nome: 'Sistema', tipo: 'pct', valor: 1, aplica: 'tudo', cat: 'outros' }] };
// comissão fixa por tipo (5% aromatizado, 6% puro, 2% acessórios), sem premiação nem bônus: a conta fica legível
const REGRAS = { comissao: { modo: 'simples', arom: { acima120: 0.05, bate: 0.05, abaixo: 0.05 }, puro: { acima120: 0.06, bate: 0.06, abaixo: 0.06 }, acess: { acima120: 0.02, bate: 0.02, abaixo: 0.02 } },
  premiacao: { ativa: false }, bonus: { abaixo: 0, bate: 0, acima120: 0 } };

/** os arquivos do navegador (core, contas, rules, classeprod, custodata, grupoprod, ruptura, visaodono, estoque, dre) num contexto novo */
function painel(linhas, { cfg = CFG, estoque = ESTOQUE, tabela = null, regras = REGRAS, classe = { meses: 6, fixas: {} } } = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' };", ctx);
  const run = (f) => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), ctx, { filename: f });
  for (const f of ['core.js', 'contas.js', 'rules.js', 'classeprod.js', 'custodata.js']) run(f);
  vm.runInContext(PECAS, ctx);
  for (const f of ['grupoprod.js', 'ruptura.js', 'visaodono.js', 'estoque.js', 'dre.js']) run(f);
  const dict = { loja: [], vendedor: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [], cod: [] };
  const id = (c, t) => { let i = dict[c].indexOf(t); if (i < 0) { dict[c].push(t); i = dict[c].length - 1; } return i; };
  const v = { data: [], cupom: [], min: [], qtd: [], soNumeros: [], qtdCha: [], vu: [], du: [], vt: [], loja: [], vendedor: [], cod: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [] };
  linhas.forEach((l, k) => {
    for (const c of ['data', 'min', 'qtd', 'soNumeros', 'qtdCha', 'vu', 'du', 'vt']) v[c].push(l[c] ?? null);
    v.cupom.push(k + 1);
    for (const c of ['vendedor', 'descricao', 'produto', 'grupo', 'grupoC', 'cat', 'cod']) v[c].push(id(c, l[c] ?? ''));
    v.loja.push(id('loja', LOJA));
  });
  ctx.__raw = JSON.stringify({ vendas: v, dict, metas: [{ id: 'l1', nomesVenda: [LOJA], padrao: 0, ...(regras ? { regras } : {}) }] });
  ctx.__estoque = JSON.parse(JSON.stringify({ estoque, cfg, tabela, classe, historico: null, compras: null }));
  vm.runInContext(`TS.db = TS.decode(JSON.parse(__raw)); TS.rules.prepare(); TS.state.loja = 'l1';
    globalThis.fetch = async (u) => ({ ok: true, json: async () => (String(u).includes('estoque?') ? __estoque : {}) });`, ctx);
  return vm.runInContext('TS', ctx);
}
const espera = () => new Promise((ok) => setTimeout(ok, 30));
/** todos os nós do desenho em memória que passam no teste */
function achar(no, ok, out = []) {
  if (!no || typeof no !== 'object' || !('kids' in no)) return out;
  if (ok(no)) out.push(no);
  for (const k of no.kids) achar(k, ok, out);
  return out;
}
const cartao = (raiz, ini) => achar(raiz, (n) => n.tag === 'card' && String(n.attrs.titulo || '').startsWith(ini))[0];
const tabelaDe = (no) => achar(no, (n) => n.tag === 'table')[0].attrs.o;
const perto = (a, b, msg, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${msg || ''} esperado ${b}, veio ${a}`);
const dia = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / 86400e3);
/** cópia no contexto do teste (arrays e objetos do vm têm outro protótipo) */
const js = (x) => JSON.parse(JSON.stringify(x));
/** texto exato numa expressão regular; espaço vale qualquer espaço (o Intl põe espaço inseparável em "R$ 1.234") */
const re = (t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s'));

/** Rentabilidade da loja em outubro/2026 (mês fechado) */
const OUT = [
  cha50('2026-10-05', 4),                    // 100, custo 4 × (50 g × 200/kg + saco 1) = 44
  infusor('2026-10-06', 2),                  // 100, custo 40
  bule('2026-10-07', 2),                     // 100, custo 90: contribuição negativa pelo custo
  xicara('2026-10-08', 2),                   // preço cheio 100, desconto 60 → 40; custo 30: contribuição baixa pelo desconto
  venda('2026-10-09', { vu: 80, cod: '999', descricao: 'Livro Raro', produto: 'Livro Raro', grupo: 'LIVROS', grupoC: 'LIVROS', cat: 'Livros, LOJA' }), // fora do estoque
  venda('2026-10-09', { vu: 30, cod: '501', descricao: 'Caneca', produto: 'Caneca' }), // custo zero no AppNext
  venda('2026-10-10', { qtd: 2, vu: 25, cod: '280101', soNumeros: 50, qtdCha: 0.1, descricao: 'Chá Verde 50G', produto: 'Chá Verde', grupo: 'CHÁ VERDE AROMATIZADO', grupoC: 'CHÁ AROMATIZADO', cat: CAT_AROM }), // matéria-prima fora da planilha
  venda('2026-10-11', { vu: 40, descricao: 'Chá da casa', produto: 'Chá da casa', ...EG }),
  taxaServico('2026-10-11', 4),
  taxaDelivery('2026-10-12', 12),
  infusor('2026-10-12', 1, { vu: 0.01 }),   // prêmio de fidelidade a R$ 0,01
];
const OUTUBRO = (TS) => { TS.state.f.de = dia('2026-10-01'); TS.state.f.ate = dia('2026-10-31'); };

async function rentab(linhas, opts, antes) {
  const TS = painel(linhas, opts);
  OUTUBRO(TS);
  if (antes) antes(TS);
  const raiz = TS.h('div');
  TS.pages.rentab(raiz);
  await espera();
  const erro = achar(raiz, (n) => n.tag === 'div' && /notice err/.test(n.attrs.class || ''))[0];
  assert.ok(!erro, 'a tela montou sem erro: ' + (erro && erro.textContent));
  return { TS, raiz };
}


const cha100 = (data, qtd, x = {}) => venda(data, { qtd, vu: 45, cod: '270102', soNumeros: 100, qtdCha: 0.1 * qtd, descricao: 'Chá Preto 100G', produto: 'Chá Preto', grupo: 'CHÁ PRETO AROMATIZADO', grupoC: 'CHÁ AROMATIZADO', cat: CAT_AROM, ...x });
const NOV = [cha50('2026-11-05', 4), infusor('2026-11-06', 2)];

// ======================= RES-01 =======================
test('RES-01: mês em andamento — os custos fixos entram cheios no "até hoje" e o ⓘ diz o mesmo (D-02: cheios, nunca proporcionais)', async () => {
  const TS = painel([...OUT, ...NOV]);
  const M = await TS.custosLoja();
  const m = TS.dreCalcular(M, {}).find((x) => x.ym === '2026-11');
  assert.strictEqual(m.parcial, true);
  perto(m.fixoTot, 1000, 'aluguel cheio (R$ 1.000) com 6 de 30 dias decorridos — não R$ 200');
  perto(m.resultado, m.contrib - m.fixoTot + m.fin);
  const raiz = TS.h('div');
  TS.pages.dre(raiz);
  await espera();
  const txt = achar(raiz, (n) => n.tag === 'dica' || n.tag === 'div' || n.tag === 'span' || n.tag === 'p')
    .map((n) => (n.tag === 'dica' ? String(n.attrs.a[0] || '') : '')).join(' ') + ' ' + raiz.textContent;
  assert.match(txt, /está em andamento/, 'a linha do mês em andamento aparece');
  assert.match(txt, /custos fixos inteiros/);
  assert.doesNotMatch(txt, /proporcion/i, 'nenhum texto da tela fala em fixos proporcionais');
  // e o ⓘ de cada custo fixo também
  assert.match(fs.readFileSync(path.join(JS, 'dre.js'), 'utf8'), /Custo fixo: entra pelo valor cheio do mês, também no mês em andamento/);
});

// ======================= RES-03 =======================
const ANOS = [infusor('2025-10-05', 2), cha50('2025-10-06', 4), infusor('2026-10-05', 3), cha50('2026-10-06', 8), bule('2026-10-07', 1)];
const CFG_ANOS = { ...CFG, outros: [{ nome: 'Aluguel', tipo: 'mes', valor: 100, aplica: 'tudo', cat: 'imovel' }, { nome: 'Sistema', tipo: 'pct', valor: 1, aplica: 'tudo', cat: 'outros' }] };
const linhaDre = (raiz, rot) => achar(raiz, (n) => n.tag === 'tr' && n.kids[0] && String(n.kids[0].textContent).startsWith(rot))[0];
test('RES-03: mês fechado — cada linha da DRE compara com a mesma linha do mesmo mês inteiro do ano anterior', async () => {
  const TS = painel(ANOS, { cfg: CFG_ANOS });
  const M = await TS.custosLoja();
  const meses = TS.dreCalcular(M, {});
  const m = meses.find((x) => x.ym === '2026-10'), a = meses.find((x) => x.ym === '2025-10');
  assert.ok(m && a);
  TS.state.dreMes = '2026-10';
  const raiz = TS.h('div');
  TS.pages.dre(raiz);
  await espera();
  const ultima = (rot) => { const tr = linhaDre(raiz, rot); assert.ok(tr, `linha "${rot}" na DRE`); return tr.kids[tr.kids.length - 1].textContent; };
  // (atual − antes) ÷ |antes| (DRE-VAR-NEG-01): de −25 para +25 é +200%, não −200%
  const delta = (x, y) => (y ? TS.fmt.delta((x - y) / Math.abs(y)) : '—');
  const casos = [['Receita bruta', 'recBruta'], ['= Receita líquida', 'recLiq'], ['− CMV', 'cmvTot'], ['Custo dos produtos vendidos', 'cmv'], ['= Lucro bruto', 'lucroBruto'], ['= Margem de contribuição', 'contrib'], ['= Resultado operacional', 'resOper'], ['= Resultado líquido', 'resultado']];
  let conferidas = 0;
  for (const [rot, k] of casos) {
    if (m[k] == null || a[k] == null) continue;
    assert.strictEqual(ultima(rot), delta(m[k], a[k]), `${rot}: ${m[k]} × ${a[k]}`);
    conferidas++;
  }
  assert.strictEqual(conferidas, casos.length, 'todas as linhas conferidas');
  // as vendas mudaram, o aluguel não: as linhas que dependem das vendas variam, o custo fixo fica igual
  perto(m.fixoTot, a.fixoTot);
  assert.notStrictEqual(ultima('Receita bruta'), ultima('= Resultado líquido'));
});

// ======================= RES-05 =======================
test('RES-05: Rentabilidade — lucro bruto = venda − Simples − custo, contribuição sem os fixos e curva ABC pelo lucro (80% / 95%)', async () => {
  const { raiz } = await rentab(OUT, {}, (T) => { T.state.rentAba = 'produtos'; });
  const rows = tabelaDe(cartao(raiz, 'Produtos por lucro')).rows;
  const por = Object.fromEntries(rows.map((r) => [r.produto, r]));
  // Chá Preto: 4 × R$ 25 = 100; custo 44; Simples 6% = 6 → lucro bruto 50
  perto(por['Chá Preto'].lucro, 100 - 6 - 44, 'lucro bruto do chá', 1e-6);
  perto(por['Infusor'].lucro, 100 - 6 - 40, 'lucro bruto do infusor');
  // ABC: ordenado pelo lucro, A até 80% do lucro positivo, B até 95%, C o resto
  const ord = [...rows].sort((x, y) => y.lucro - x.lucro);
  const pos = ord.reduce((s, r) => s + Math.max(0, r.lucro), 0);
  let ac = 0;
  for (const r of ord) { ac += Math.max(0, r.lucro); assert.strictEqual(r.abc, ac / pos <= 0.8 ? 'A' : ac / pos <= 0.95 ? 'B' : 'C', r.produto); }
  assert.ok(ord.some((r) => r.abc === 'A') && ord.some((r) => r.abc === 'C'));
  // prejuízo (Bule, custo 90 > venda − Simples) é C
  assert.strictEqual(por['Bule'].abc, 'C');
});

test('RES-05: Lucro por vendedora — lucro, margem de contribuição e parte do faturamento de cada uma', async () => {
  const { raiz } = await rentab(OUT, {}, (T) => { T.state.rentAba = 'vendedoras'; });
  const rows = tabelaDe(cartao(raiz, 'Lucro por vendedora')).rows;
  const bia = rows.find((r) => r.vendedor === 'BIA'); // só o infusor de R$ 100 (custo 40) e o prêmio a R$ 0,01
  assert.ok(bia, 'BIA na lista');
  perto(bia.vt, 100, 'só vendas com custo');
  perto(bia.lucro, 100 - 6 - 40);
  perto(bia.margem, 54 / 100);
  assert.ok(bia.contrib < bia.lucro, 'contribuição tira também as despesas variáveis (comissão, royalties, maquininha…)');
  perto(bia.margemContrib, bia.contrib / bia.vt);
  assert.ok(bia.lucroLiq <= bia.contrib, 'o lucro líquido ainda tira o rateio dos fixos');
  const ana = rows.find((r) => r.vendedor === 'ANA');
  assert.ok(ana && ana.vt > bia.vt);
});

// ======================= RES-06 =======================
test('RES-06: Qual pacote oferecer — margem de contribuição a cada 100 g em cada tamanho, e o melhor tamanho', async () => {
  const linhas = [cha50('2026-10-05', 4), cha100('2026-10-06', 2)];
  const { raiz } = await rentab(linhas, {}, (T) => { T.state.rentAba = 'pacotes'; });
  const card = cartao(raiz, 'Qual pacote oferecer');
  assert.ok(card, 'cartão do pacote');
  const rows = tabelaDe(card).rows;
  assert.strictEqual(rows.length, 1);
  const r = rows[0];
  assert.strictEqual(r.produto, 'Chá Preto');
  assert.ok(r.g50 != null && r.g100 != null, 'os dois tamanhos');
  // 100 g de chá em 50 g: dois pacotes (R$ 50, custo 22); em 100 g: um pacote (R$ 45, custo 21)
  assert.ok(r.g50 > r.g100, `por 100 g: 50 g ${r.g50} × 100 g ${r.g100}`);
  assert.strictEqual(r.melhor, '50g');
  perto(r.ganho, r.g50 / r.g100 - 1);
  assert.match(r.dica, /Cada 100 g vendidos em 50g deixam R\$\s?[\d.,]+ a mais de margem de contribuição do que em 100g/);
  // um tamanho só: sem cartão (frase pedindo período maior)
  const { raiz: r2 } = await rentab([cha50('2026-10-05', 4)], {}, (T) => { T.state.rentAba = 'pacotes'; });
  assert.match(r2.textContent, /Nenhum chá a granel vendeu em dois tamanhos/);
});
