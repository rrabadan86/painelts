'use strict';
/* Regras de PREÇOS e CUSTOS (PRC-10, 11, 14, 30, 35, 36, 37, 38, 40, 43, 46, 47, 50): as contas que vivem dentro das telas
   Preços, Notas fiscais e Site (public/js/precos.js, public/js/site.js) e o motor de custos (public/js/estoque.js).
   Sem mudar código de produção: os arquivos do navegador rodam no Node (vm) como em estoque-regras.test.js, com o TS.db
   montado das linhas de venda, as rotas respondidas por um fetch falso e as peças de tela (TS.h, TS.card, TS.table…)
   trocadas por um desenho em memória — o teste lê as linhas que a TS.table receberia.
   O harness é uma CÓPIA do de estoque-regras.test.js (de propósito, para não acoplar os dois arquivos).
   Datas fixas: "hoje" é 20/11/2026 (sexta-feira). */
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
  prepend(...k) { this.kids.unshift(...k.filter((x) => x != null && x !== false)); } remove() {} after() {} addEventListener() {} setAttribute() {} replaceWith() {} querySelector() { return null; } querySelectorAll() { return []; } scrollIntoView() {}
  get textContent() { return this.kids.map((k) => (k && typeof k === 'object' && 'kids' in k ? k.textContent : String(k))).join(''); }
  set textContent(v) { this.kids = [String(v)]; }
}
TS.h = (tag, attrs, ...kids) => new N(tag, attrs, kids);
TS.card = (titulo, sub, ...k) => new N('card', { titulo, sub }, k);
TS.cardWithTools = TS.card;
TS.table = (o) => new N('table', { o }, []);
for (const k of ['heroi', 'seg', 'segFolha', 'dica', 'chart', 'empty', 'linhasNum', 'subEstoque', 'subGrupo', 'botoesExpandir', 'deltaSpan']) TS[k] = (...a) => new N(k, { a }, []);
TS.segMarcar = () => {}; TS.aoConfirmar = () => {};
TS.ehCelular = () => false; TS.teclado = () => {}; TS.render = () => {}; TS.telasEstoque = []; TS.periodoTexto = () => '';
TS.axisNum = () => ({}); TS.axisCat = () => ({}); TS.pages = {};
TS.eu = { perfil: 'franqueado', pode: { configurar: true, custos: true } };
TS.hojeSP = () => '${HOJE}';
`;

/** linha de venda como o servidor guarda */
const venda = (data, x) => ({ data, cupom: 1, vendedor: 'ANA', qtd: 1, du: 0, soNumeros: null, qtdCha: 0, min: null, cod: '', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'Acessórios, LOJA', ...x, vt: x.vt ?? (x.vu - (x.du || 0)) * (x.qtd ?? 1) });

/** os arquivos do navegador num contexto novo; rotas: { 'estoque?': {...}, 'estoque/notas': {...}, 'site': {...} } */
function painel(linhas, rotas = {}, { arquivos = [] } = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, Intl });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' };", ctx);
  // a janela do produto e a da nota vão para document.body: guardamos o que entrou
  ctx.__body = [];
  ctx.document = { body: { append: (x) => ctx.__body.push(x), classList: { add() {}, remove() {} } }, documentElement: {}, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  ctx.getComputedStyle = () => ({ getPropertyValue: () => '' });
  const run = (f) => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), ctx, { filename: f });
  for (const f of ['core.js', 'contas.js', 'rules.js', 'classeprod.js', 'custodata.js']) run(f);
  vm.runInContext(PECAS, ctx);
  for (const f of ['grupoprod.js', 'ruptura.js', 'visaodono.js', 'estoque.js', 'precos.js', ...arquivos]) run(f);
  const dict = { loja: [], vendedor: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [], cod: [] };
  const id = (c, t) => { let i = dict[c].indexOf(t); if (i < 0) { dict[c].push(t); i = dict[c].length - 1; } return i; };
  const v = { data: [], cupom: [], min: [], qtd: [], soNumeros: [], qtdCha: [], vu: [], du: [], vt: [], loja: [], vendedor: [], cod: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [] };
  linhas.forEach((l, k) => {
    for (const c of ['data', 'min', 'qtd', 'soNumeros', 'qtdCha', 'vu', 'du', 'vt']) v[c].push(l[c] ?? null);
    v.cupom.push(k + 1);
    for (const c of ['vendedor', 'descricao', 'produto', 'grupo', 'grupoC', 'cat', 'cod']) v[c].push(id(c, l[c] ?? ''));
    v.loja.push(id('loja', LOJA));
  });
  ctx.__raw = JSON.stringify({ vendas: v, dict, metas: [{ id: 'l1', nomesVenda: [LOJA], padrao: 0 }] });
  ctx.__rotas = JSON.parse(JSON.stringify(rotas));
  vm.runInContext(`TS.db = TS.decode(JSON.parse(__raw)); TS.rules.prepare(); TS.state.loja = 'l1';
    globalThis.fetch = async (u) => { u = String(u); const k = Object.keys(__rotas).sort((a, b) => b.length - a.length).find((x) => u.includes('/api/' + x));
      return { ok: true, json: async () => (k ? JSON.parse(JSON.stringify(__rotas[k])) : {}) }; };`, ctx);
  const TS = vm.runInContext('TS', ctx);
  TS.__ctx = ctx;
  return TS;
}
const espera = () => new Promise((ok) => setTimeout(ok, 40));
function achar(no, ok, out = []) {
  if (!no || typeof no !== 'object' || !('kids' in no)) return out;
  if (ok(no)) out.push(no);
  for (const k of no.kids) achar(k, ok, out);
  for (const k of ['a']) if (Array.isArray(no.attrs && no.attrs[k])) for (const x of no.attrs[k].flat(Infinity)) achar(x, ok, out);
  return out;
}
const tabelas = (raiz) => achar(raiz, (n) => n.tag === 'table').map((n) => n.attrs.o);
const perto = (a, b, msg, tol = 1e-6) => assert.ok(a != null && Math.abs(a - b) < tol, `${msg || ''} esperado ${b}, veio ${a}`);
const dia = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / 86400e3);
const iso = (d) => new Date(d * 86400e3).toISOString().slice(0, 10);
const js = (x) => JSON.parse(JSON.stringify(x));
const texto = (x) => (x && typeof x === 'object' && 'kids' in x ? x.textContent : String(x ?? ''));

// ---------- estoque e custos da loja ----------
const ITENS = [
  { cod: '27010', desc: 'Chá Preto', un: 'Kg', tipo: 'IN', custo: 200, qtd: 2 },
  { cod: '900', desc: 'Saco kraft', un: 'UN', tipo: 'IN', custo: 1, qtd: 100 },
  { cod: '901', desc: 'Etiqueta', un: 'UN', tipo: 'IN', custo: 0.1, qtd: 100 },
  { cod: '500', desc: 'Infusor', un: 'UN', tipo: 'PN', custo: 20, qtd: 5 },
  { cod: '502', desc: 'Bule', un: 'UN', tipo: 'PN', custo: 45, qtd: 5 },
  { cod: '503', desc: 'Xícara', un: 'UN', tipo: 'PN', custo: 15, qtd: 5 },
  { cod: '600.1', desc: 'Kit com ponto', un: 'UN', tipo: 'PN', custo: 30, qtd: 1 },
];
const ESTOQUE = { em: `${HOJE}T10:00:00Z`, itens: ITENS };
const CFG = { simplesPct: 6, cartaoPct: 2, margemMin: 15, margemAlvo: 30, entregaDias: 7, coberturaDias: 14, paradoDias: 60,
  embalagens: { 50: [{ cod: '900', qtd: 1 }], 100: [{ cod: '900', qtd: 1 }, { cod: '901', qtd: 2 }] }, outros: [] };
// fotos do custo (custos.json) e notas de compra (compras.json) da matéria-prima do Chá Preto
const HISTORICO = { 27010: [['2026-08-01', 180], ['2026-09-10', 181], ['2026-10-15', 205]] }; // 181: menos de 1% → não vira ponto
const COMPRAS = { itens: { 27010: [['2026-10-15', 200, 123, 5, 'TSB FRANQUIAS']] } };             // mesma data da foto: vale a nota
// cadastro de preços (tabela do AppNext): o infusor reajustado no cadastro em 20/10; a xícara cadastrada mais cara que o caixa
const TABELA = { itens: [{ cod: '500', desc: 'Infusor', preco: 55 }, { cod: '503', desc: 'Xícara', preco: 45 }, { cod: '270101', desc: 'Chá Preto 50G', preco: 25 }, { cod: '270102', desc: 'Chá Preto 100G', preco: 45 }],
  historico: { 500: [['2026-09-01', 50], ['2026-10-20', 55]] }, historicoDesde: '2026-09-01' };

const ini = dia('2026-08-01'), FIM = dia(HOJE);
const seg = (d) => (d + 3) % 7 === 0; // segunda-feira (dias desde 1970: 01/01/1970 foi quinta)
function vendasBase() {
  const l = [];
  const cha = (d) => venda(iso(d), { vu: 25, cod: '270101', soNumeros: 50, qtdCha: 0.05, descricao: 'Chá Preto 50G', produto: 'Chá Preto', grupo: 'CHÁ PRETO AROMATIZADO', grupoC: 'CHÁ AROMATIZADO', cat: CAT_AROM });
  const inf = (d, vu) => venda(iso(d), { vu, cod: '500', descricao: 'Infusor', produto: 'Infusor' });
  const bule = (d, vu) => venda(iso(d), { vu, cod: '502', descricao: 'Bule', produto: 'Bule' });
  const xic = (d) => venda(iso(d), { vu: 40, cod: '503', descricao: 'Xícara', produto: 'Xícara' });
  for (let d = ini; d <= FIM; d++) {
    l.push(cha(d), xic(d));
    // infusor: R$ 50 até 04/10; uma semana a R$ 45 (07–13/09) que não se mantém; R$ 55 desde 05/10 (e um a R$ 50 toda segunda)
    if (d >= dia('2026-09-07') && d <= dia('2026-09-13')) l.push(inf(d, 45));
    else if (d < dia('2026-10-05')) l.push(inf(d, 50));
    else { l.push(inf(d, 55)); if (seg(d)) l.push(inf(d, 50)); }
    // bule: R$ 100, com uma semana de promoção a R$ 90 dentro do período (12–18/10) que não se mantém
    l.push(bule(d, d >= dia('2026-10-12') && d <= dia('2026-10-18') ? 90 : 100));
  }
  return l;
}
const ROTAS = { 'estoque?': { estoque: ESTOQUE, cfg: CFG, tabela: TABELA, classe: { meses: 6, fixas: {} }, historico: HISTORICO, compras: COMPRAS } };

/** monta a tela Preços com o período [de, até] e devolve { TS, raiz, linhas (aba Todos), heroi } */
async function telaPrecos({ de = '2026-10-01', ate = HOJE, aba = 'todos', linhas = vendasBase(), rotas = ROTAS } = {}) {
  const TS = painel(linhas, rotas);
  TS.state.f.de = dia(de); TS.state.f.ate = dia(ate);
  TS.state.precoFil = aba;
  const raiz = TS.h('div');
  TS.pages.precos(raiz);
  await espera();
  const erro = achar(raiz, (n) => /notice/.test(n.attrs.class || ''))[0];
  assert.ok(!erro, 'a tela montou sem erro: ' + (erro && erro.textContent));
  const tab = tabelas(raiz)[0];
  const heroi = achar(raiz, (n) => n.tag === 'heroi')[0].attrs.a[0];
  return { TS, raiz, tab, rows: tab.rows, heroi };
}
const porNome = (rows) => Object.fromEntries(rows.map((r) => [r.nome, r]));

// ======================= PRC-10 e PRC-11: motor de custos =======================
/** o motor de custos (estoque.js) sobre um TS.db com as linhas dadas */
function motor(linhas, estoque = ESTOQUE, cfg = CFG) {
  const TS = painel(linhas);
  return { TS, M: TS.motorEstoque(estoque, cfg) };
}

test('PRC-11: venda casa com o estoque pelo código, código + gramas, dígito do tamanho ou nome (granel sem gramas não casa)', () => {
  const L = [
    venda('2026-11-10', { vu: 50, cod: '500', descricao: 'Infusor X', produto: 'Infusor X' }),                         // 0 código exato
    venda('2026-11-10', { vu: 30, cod: '27010.100g', descricao: 'Chá Preto', produto: 'Chá Preto' }),                // 1 código + ".100g"
    venda('2026-11-10', { vu: 30, cod: '27010.75', soNumeros: 75, descricao: 'Chá Preto 75G', produto: 'Chá Preto' }), // 2 código + "." com os gramas da linha
    venda('2026-11-10', { vu: 45, cod: '270102', descricao: 'Chá Preto 100G', produto: 'Chá Preto' }),               // 3 matéria-prima + dígito 2 = 100 g
    venda('2026-11-10', { vu: 25, cod: '270101', soNumeros: 50, descricao: 'Chá Preto 50G', produto: 'Chá Preto' }), // 4 dígito com os gramas da linha
    venda('2026-11-10', { vu: 25, cod: '999999', soNumeros: 50, descricao: 'Chá Preto 50G', produto: 'Chá Preto' }), // 5 código desconhecido: pelo nome do produto (kg)
    venda('2026-11-10', { vu: 100, cod: '', descricao: 'Bule', produto: 'Bule Grande' }),                            // 6 sem código: pela descrição (un)
    venda('2026-11-10', { vu: 100, cod: '', descricao: 'Bule Azul', produto: 'BULE' }),                              // 7 pelo nome do produto, sem acento/caixa
    venda('2026-11-10', { vu: 25, cod: '', descricao: 'Chá Preto granel', produto: 'Chá Preto' }),                   // 8 granel pelo nome, sem saber os gramas → não casa
    venda('2026-11-10', { vu: 25, cod: '270109', descricao: 'Chá Preto ?', produto: 'Chá Preto' }),                  // 9 dígito sem tamanho (9) e sem gramas → não casa
    venda('2026-11-10', { vu: 30, cod: '600.1', descricao: 'Kit com ponto', produto: 'Kit com ponto' }),             // 10 código com ponto de item em UN: código exato
    venda('2026-11-10', { vu: 30, cod: '502.50', soNumeros: 50, descricao: 'Bule 50', produto: 'Bule 50' }),         // 11 "." de item que não é kg: não casa pela base
  ];
  const { M } = motor(L);
  const c = (i) => { const r = M.casar(i); return r && { cod: r.it.cod, kg: r.kg, g: r.g, via: r.via }; };
  assert.deepStrictEqual(js(c(0)), { cod: '500', kg: false, g: null, via: 'código' });
  assert.deepStrictEqual(js(c(1)), { cod: '27010', kg: true, g: 100, via: 'código' });
  assert.deepStrictEqual(js(c(2)), { cod: '27010', kg: true, g: 75, via: 'código' });
  assert.deepStrictEqual(js(c(3)), { cod: '27010', kg: true, g: 100, via: 'código' });
  assert.deepStrictEqual(js(c(4)), { cod: '27010', kg: true, g: 50, via: 'código' });
  assert.deepStrictEqual(js(c(5)), { cod: '27010', kg: true, g: 50, via: 'nome' });
  assert.deepStrictEqual(js(c(6)), { cod: '502', kg: false, g: null, via: 'nome' });
  assert.deepStrictEqual(js(c(7)), { cod: '502', kg: false, g: null, via: 'nome' });
  assert.strictEqual(M.casar(8), null, 'chá a granel sem os gramas: não dá para custear');
  assert.strictEqual(M.casar(9), null);
  assert.deepStrictEqual(js(c(10)), { cod: '600.1', kg: false, g: null, via: 'código' });
  assert.strictEqual(M.casar(11), null, 'a base antes do ponto só vale para matéria-prima em kg');
});

test('PRC-10: custo do pacote de chá = gramas × custo do kg + embalagem do tamanho; unidade = custo do item × quantidade', () => {
  const L = [
    venda('2026-11-10', { qtd: 2, vu: 25, cod: '270101', soNumeros: 50, qtdCha: 0.1, descricao: 'Chá Preto 50G', produto: 'Chá Preto' }),
    venda('2026-11-10', { qtd: 1, vu: 45, cod: '270102', soNumeros: 100, qtdCha: 0.1, descricao: 'Chá Preto 100G', produto: 'Chá Preto' }),
    venda('2026-11-10', { qtd: 1, vu: 60, cod: '270103', soNumeros: 250, qtdCha: 0.25, descricao: 'Chá Preto 250G', produto: 'Chá Preto' }),
    venda('2026-11-10', { qtd: 3, vu: 50, cod: '500', descricao: 'Infusor', produto: 'Infusor' }),
  ];
  const { M } = motor(L);
  perto(M.custoHoje(0), 2 * (0.05 * 200 + 1), '50 g: 0,05 kg × R$ 200 + saco R$ 1, vezes 2 pacotes');
  perto(M.custoHoje(1), 0.1 * 200 + 1 + 2 * 0.1, '100 g: 0,1 × 200 + saco + 2 etiquetas');
  perto(M.custoHoje(2), 0.25 * 200, '250 g: sem embalagem configurada, só o chá');
  perto(M.custoHoje(3), 3 * 20);
  perto(M.custoEmbLinha(0), 2 * 1, 'a parte da embalagem da linha');
  // mês em andamento: o custo da venda é o de hoje (o mesmo do custoHoje)
  perto(M.custo(0), M.custoHoje(0));
  // custo do cadastro (produto vendido ou não): código da matéria-prima + dígito; gramas do nome valem sobre o dígito
  perto(M.custoCadastro('270101', 'Chá Preto 50G').custo, 0.05 * 200 + 1);
  perto(M.custoCadastro('270102', 'Chá Preto 100g').custo, 0.1 * 200 + 1.2);
  perto(M.custoCadastro('270101', 'Chá Preto 100G').custo, 0.1 * 200 + 1.2, 'os gramas do nome valem sobre o dígito');
  perto(M.custoCadastro('500', 'Infusor').custo, 20);
  perto(M.custoCadastro('', 'xícara').custo, 15, 'sem código: pelo nome, sem acento nem caixa');
  assert.strictEqual(M.custoCadastro('270109', 'Chá Preto'), null, 'sem tamanho conhecido');
  // item sem custo no estoque: sem custo (não entra como zero)
  const est0 = { ...ESTOQUE, itens: ITENS.map((i) => (i.cod === '500' ? { ...i, custo: 0 } : i)) };
  assert.strictEqual(motor(L, est0).M.custoHoje(3), null);
});

// ======================= Preços: PRC-14, 30, 35, 36, 37 =======================
test('PRC-35: reajuste pelo caixa = preço mais comum da semana que se mantém; semana isolada (promoção) não conta', async () => {
  const { rows } = await telaPrecos();
  const r = porNome(rows);
  // infusor: R$ 50 desde a primeira venda, R$ 55 a partir de 05/10 (a semana a R$ 45 de setembro não se manteve)
  assert.deepStrictEqual(js(r.Infusor.vendaEv.map((e) => [iso(e.dia), e.v, e.de ?? null])), [['2026-08-01', 50, null], ['2026-10-05', 55, 50]]);
  // o caixa (coluna "No caixa") guarda o reajuste pelos cupons, mesmo com o cadastro valendo para a margem
  assert.deepStrictEqual([r.Infusor.cx.vAnt, r.Infusor.cx.vAt, iso(r.Infusor.cx.vDia)], [50, 55, '2026-10-05']);
  perto(r.Infusor.cx.vVar, 0.1);
  // bule: a semana a R$ 90 dentro do período não vira reajuste
  assert.deepStrictEqual(js(r.Bule.vendaEv.map((e) => e.v)), [100]);
  assert.strictEqual(r.Bule.nV, 0); assert.strictEqual(r.Bule.vVar, null); assert.strictEqual(r.Bule.vAt, 100);
  // um preço novo que se mantém em 2 das 3 semanas seguintes vira reajuste (aqui o bule muda para R$ 120 em 26/10)
  const l2 = vendasBase().map((x) => (x.descricao === 'Bule' && dia(x.data) >= dia('2026-10-26') ? { ...x, vu: 120, vt: 120 } : x));
  const b2 = porNome((await telaPrecos({ linhas: l2 })).rows).Bule;
  assert.deepStrictEqual([iso(b2.vDia), b2.vAnt, b2.vAt, b2.nV], ['2026-10-26', 100, 120, 1]);
  perto(b2.vVar, 0.2);
});

test('PRC-36: custo histórico do produto = notas de compra + fotos do estoque; na mesma data vale a nota; antes do primeiro, estimado', async () => {
  const { rows } = await telaPrecos();
  const cha = porNome(rows)['Chá Preto 50G'];
  // pacote de 50 g = 0,05 × custo do kg + saco: 01/08 (foto 180) → 10; 10/09 (181, menos de 1%) não muda; 15/10 nota 200 (a foto do dia, 205, não vale) → 11
  assert.deepStrictEqual(js(cha.custoEv.map((e) => [iso(e.dia), e.v, e.de ?? null])), [['2026-08-01', 10, null], ['2026-10-15', 11, 10]]);
  assert.deepStrictEqual(js(cha.custoEv[1].nfs.map((o) => o.nf)), [123], 'o reajuste aponta a nota de compra de origem');
  assert.deepStrictEqual(js(cha.custoEv[0].nfs), [], 'o primeiro ponto veio da foto do estoque');
  perto(cha.custoNoDia(dia('2026-07-01')).v, 10, 'antes do primeiro ponto: o mais antigo conhecido');
  const mp = cha.comp.find(([it]) => it.cod === '27010')[0];
  assert.deepStrictEqual(js(cha.custoEm(mp, dia('2026-07-01'))), { v: 180, est: true }, 'a matéria-prima antes do primeiro ponto: estimada');
  assert.deepStrictEqual(js(cha.custoEm(mp, dia('2026-10-20'))), { v: 200, est: false });
  assert.strictEqual(cha.custoNoDia(dia('2026-10-20')).est, true, 'o saco não tem histórico: o pacote fica marcado como estimado');
  // produto sem histórico nenhum: um ponto só, sem data, com o custo de hoje, estimado
  const inf = porNome(rows).Infusor;
  assert.deepStrictEqual(js(inf.custoEv), [{ dia: null, v: 20, inicio: true, est: true }]);
  // no período 01/10–20/11: custo antes 10, no fim 11, +10%
  assert.deepStrictEqual([cha.cAnt, cha.cAt, cha.nC, iso(cha.cDia)], [10, 11, 1, '2026-10-15']);
  perto(cha.cVar, 0.1);
});

test('PRC-14: margem bruta = (venda − custo) ÷ venda, sem impostos (antes e no fim do período)', async () => {
  const r = porNome((await telaPrecos()).rows);
  perto(r['Chá Preto 50G'].mAnt, (25 - 10) / 25); perto(r['Chá Preto 50G'].mAt, (25 - 11) / 25);
  perto(r.Bule.mAt, (100 - 45) / 100);
  perto(r.Infusor.mAnt, (50 - 20) / 50, 'venda de antes pelo cadastro (50)'); perto(r.Infusor.mAt, (55 - 20) / 55);
  perto(r['Chá Preto 50G'].difMargem, (14 - 15) / 25, 'a diferença em pontos');
});

test('PRC-37: "Perderam margem" = margem no fim do período menor que antes; herói, aba "Margem reduzida" e etiqueta', async () => {
  const { rows, heroi } = await telaPrecos();
  const r = porNome(rows);
  assert.strictEqual(r['Chá Preto 50G'].perdeu, true, 'custo subiu e a venda não');
  assert.strictEqual(r['Chá Preto 50G'].status, 'custo');
  for (const n of ['Infusor', 'Bule', 'Xícara']) assert.strictEqual(r[n].perdeu, false, n);
  const col = heroi.find((c) => c.rot === 'Perderam margem');
  assert.strictEqual(col.num, '1'); assert.strictEqual(col.estado, 'ruim');
  const { rows: so } = await telaPrecos({ aba: 'margem' });
  assert.deepStrictEqual(js(so.map((x) => x.nome)), ['Chá Preto 50G']);
  // período antes do reajuste de custo: ninguém perdeu margem
  const { heroi: h2 } = await telaPrecos({ de: '2026-08-15', ate: '2026-09-30' });
  assert.strictEqual(h2.find((c) => c.rot === 'Perderam margem').num, '0');
  assert.strictEqual(h2.find((c) => c.rot === 'Perderam margem').estado, null);
});

test('PRC-30: venda e margem pelo preço do CADASTRO (com o histórico do cadastro); sem cadastro, pelo caixa e marcado', async () => {
  const { rows, tab } = await telaPrecos();
  const r = porNome(rows);
  // infusor: o reajuste que vale é o do cadastro (20/10), não o do caixa (05/10)
  assert.deepStrictEqual([r.Infusor.base, r.Infusor.vAnt, r.Infusor.vAt, iso(r.Infusor.vDia), r.Infusor.nV], ['cadastro', 50, 55, '2026-10-20', 1]);
  // xícara: cadastro R$ 45, caixa R$ 40 → a margem é pelo cadastro e a diferença fica marcada
  assert.deepStrictEqual([r.Xícara.base, r.Xícara.vAt, r.Xícara.vCx], ['cadastro', 45, 40]);
  perto(r.Xícara.mAt, (45 - 15) / 45);
  perto(r.Xícara.tabDif, 40 / 45 - 1);
  assert.ok(r.Xícara.tabPor && r.Xícara.tabPor.tipo === 'pdv', 'o motivo provável aparece');
  // bule: sem cadastro → margem pelo caixa, com "sem cadastro · margem pelo caixa" embaixo do preço
  assert.strictEqual(r.Bule.base, 'caixa');
  perto(r.Bule.mAt, 0.55);
  const cPreco = tab.cols.find((c) => c.key === 'vVar');
  assert.match(texto(cPreco.render(r.Bule)), /sem cadastro · margem pelo caixa/);
  assert.doesNotMatch(texto(cPreco.render(r.Infusor)), /sem cadastro/);
  assert.match(texto(cPreco.render(r.Xícara)), /caixa R\$\s?40,00/);
  // período que termina antes do reajuste do cadastro: o preço daquela data
  const r2 = porNome((await telaPrecos({ de: '2026-09-15', ate: '2026-10-10' })).rows);
  assert.deepStrictEqual([r2.Infusor.vAt, r2.Infusor.nV], [50, 0]);
  // sem planilha de preços: tudo pelo caixa
  const semTab = { 'estoque?': { ...ROTAS['estoque?'], tabela: null } };
  const r3 = porNome((await telaPrecos({ rotas: semTab })).rows);
  assert.deepStrictEqual([r3.Infusor.base, r3.Infusor.vAt, iso(r3.Infusor.vDia)], ['caixa', 55, '2026-10-05']);
});

test('PRC-38: preço para voltar à margem de antes — "O custo subiu" e a janela do produto arredondam para ,90 de cima (decisão do dono, 29/11/2026)', async () => {
  const { TS, rows, tab } = await telaPrecos();
  const cha = porNome(rows)['Chá Preto 50G'];
  // "O custo subiu" (nota de entrada): custo novo ÷ (1 − margem de antes) = 11 ÷ 0,4 = 27,50 → R$ 27,90
  const { M } = motor(vendasBase());
  const tabela = [{ cod: '270101', desc: 'Chá Preto 50G', preco: 25 }, { cod: '270102', desc: 'Chá Preto 100G', preco: 45 }, { cod: '500', desc: 'Infusor', preco: 55 }];
  const imp = TS.impactoCusto(M, tabela, [{ cod: '27010', nome: 'Chá Preto', antes: 180, depois: 200 }]);
  const p50 = imp.find((x) => x.cod === '270101'), p100 = imp.find((x) => x.cod === '270102');
  perto(p50.cA, 0.05 * 180 + 1); perto(p50.cD, 0.05 * 200 + 1);
  perto(p50.mA, (25 - 10) / 25); perto(p50.sug, 27.9, '11 ÷ 0,4 = 27,50 → ,90 de cima');
  perto(p100.sug, 49.9, '100 g: (0,1 × 200 + 1,2) ÷ (1 − (45 − 19,2) ÷ 45) = 49,69 → 49,90');
  assert.ok(!imp.some((x) => x.cod === '500'), 'produto que não usa o item não entra');
  // custo que subiu menos de 0,5%: não entra
  assert.deepStrictEqual(js(TS.impactoCusto(M, tabela, [{ cod: '27010', nome: 'Chá Preto', antes: 200, depois: 200.5 }])), []);
  // janela do produto: botão "Voltar à margem de antes (60%)" = 11 ÷ 0,4 = 27,50 → R$ 27,90 (o mesmo ,90 do aviso)
  const cNome = tab.cols.find((c) => c.key === 'nome');
  const link = achar(cNome.render(cha), (n) => n.tag === 'a')[0];
  link.attrs.onclick({ preventDefault() {} });
  const janela = TS.__ctx.__body[TS.__ctx.__body.length - 1];
  const bt = achar(janela, (n) => n.tag === 'button' && /Voltar à margem de antes/.test(n.textContent))[0];
  assert.ok(bt, 'a janela tem o botão de voltar à margem de antes');
  assert.match(bt.textContent, /60,0\s?%\): R\$\s?27,90/);
});

// ======================= PRC-40, 46, 47: notas de entrada =======================
test('PRC-40: custo antes de uma nota = a entrada anterior (outra nota) ou a foto do estoque anterior, a mais recente das duas', () => {
  const TS = painel([]);
  const D = { comprasItens: { A: [['2026-09-01', 10, 1], ['2026-10-01', 12, 2], ['2026-10-01', 13, 3]] },
    hist: { A: [['2026-08-01', 9], ['2026-09-15', 11], ['2026-10-01', 99]] } };
  const em = (iso) => TS.isoToDay(iso);
  // nota 3 de 01/10: a nota 2 do mesmo dia é a anterior (uma foto do mesmo dia não conta)
  assert.deepStrictEqual(js(TS.custoAntesNota(D, 'A', em('2026-10-01'), 3)), { v: 12, origem: 'NF 2 de 01/10/26' });
  // nota 2 de 01/10: a 3 do mesmo dia também é "outra nota" (a ordem no dia não é conhecida)
  assert.strictEqual(TS.custoAntesNota(D, 'A', em('2026-10-01'), 2).v, 13);
  // nota de 20/09: a foto de 15/09 é mais nova que a nota de 01/09
  assert.deepStrictEqual(js(TS.custoAntesNota(D, 'A', em('2026-09-20'), 9)), { v: 11, origem: 'estoque de 15/09/26' });
  // nota de 01/09: só a foto de 01/08
  assert.deepStrictEqual(js(TS.custoAntesNota(D, 'A', em('2026-09-01'), 1)), { v: 9, origem: 'estoque de 01/08/26' });
  // nada antes: null
  assert.strictEqual(TS.custoAntesNota(D, 'A', em('2026-07-01'), 1), null);
  assert.strictEqual(TS.custoAntesNota(D, 'B', em('2026-10-01'), 1), null);
});

// notas de entrada (estoque/notas): desconto lido na nota, desconto só nos itens, sem desconto e nota antiga sem o campo
const NOTAS = { atualizado: '2026-11-20T12:00:00Z', notas: [
  { id: 'n1', nf: 101, entrada: '2026-11-18', emissao: '2026-11-17', status: 'Concluída', motivo: 'Compra', fornecedor: 'TSB FRANQUIAS', total: 1000, desconto: 50,
    itens: [{ cod: '27010', nome: 'Chá Preto', un: 'Kg', qtd: 2, custo: 220, desc: 30 }, { cod: '500', nome: 'Infusor', un: 'UN', qtd: 5, custo: 20, desc: 10 }] },
  { id: 'n2', nf: 102, entrada: '2026-11-05', status: 'Concluída', motivo: 'Compra', fornecedor: 'TSB FRANQUIAS', total: 500, desconto: null,
    itens: [{ cod: '502', nome: 'Bule', un: 'UN', qtd: 5, custo: 45, desc: 12.5 }, { cod: '503', nome: 'Xícara', un: 'UN', qtd: 5, custo: 15, desc: 0 }] },
  { id: 'n3', nf: 103, entrada: '2026-09-10', status: 'Concluída', motivo: 'Compra', fornecedor: 'OUTRO', total: 80, desconto: 0,
    itens: [{ cod: '503', nome: 'Xícara', un: 'UN', qtd: 4, custo: 14 }] },
  { id: 'n4', nf: 104, entrada: '2026-08-20', status: 'Concluída', motivo: 'Devolução', fornecedor: 'CLIENTE', total: 20,
    itens: [{ cod: '500', nome: 'Infusor', un: 'UN', qtd: 1, custo: 20 }] },
] };
async function telaNotas({ de = '2026-11-01', ate = HOJE, fil = 'todas', rotas = {}, validade = null } = {}) {
  const TS = painel(vendasBase(), { ...ROTAS, 'estoque/notas': NOTAS, devolucoes: { devolucoes: [] }, nfsaida: { notas: [] }, ...rotas });
  if (validade) TS.validade = validade;
  TS.state.f.de = dia(de); TS.state.f.ate = dia(ate);
  TS.state.prcNotasFil = fil;
  const raiz = TS.h('div');
  TS.pages.notas(raiz);
  await espera(); await espera();
  const card = achar(raiz, (n) => n.tag === 'card' && n.attrs.titulo === 'Notas fiscais de entrada')[0];
  assert.ok(card, 'o cartão das notas aparece');
  const abas = achar(card, (n) => n.tag === 'segFolha')[0].attrs.a[0];
  return { TS, card, tab: tabelas(card)[0], abas: Object.fromEntries(abas.map(([t, k]) => [k, t])) };
}

test('PRC-47: desconto da nota = o lido na nota ou, sem ele, a soma dos itens; coluna, total e "Com desconto"', async () => {
  const { tab, abas } = await telaNotas();
  const d = Object.fromEntries(tab.rows.map((r) => [r.nf, r.desconto]));
  assert.deepStrictEqual(d, { 101: 50, 102: 12.5, 103: 0, 104: null }, 'n1 lido (vale sobre os itens), n2 pelos itens, n3 zero, n4 sem informação');
  const col = tab.cols.find((c) => c.key === 'desconto');
  assert.ok(col, 'com desconto lido em alguma nota, a coluna Desconto aparece');
  assert.match(texto(col.render(tab.rows.find((r) => r.nf === 101))), /R\$\s?50,00/);
  assert.match(texto(col.render(tab.rows.find((r) => r.nf === 103))), /R\$\s?0,00/);
  assert.strictEqual(texto(col.render(tab.rows.find((r) => r.nf === 104))), '—');
  assert.match(tab.total.desconto, /R\$\s?62,50/, 'o total soma os descontos das notas da aba');
  assert.strictEqual(abas.desc, 'Com desconto (2)');
  // nenhuma nota com desconto lido: sem a coluna e sem a aba
  const sem = { atualizado: NOTAS.atualizado, notas: NOTAS.notas.map((n) => ({ ...n, desconto: null, itens: n.itens.map(({ desc, ...i }) => i) })) };
  const x = await telaNotas({ rotas: { 'estoque/notas': sem } });
  assert.ok(!x.tab.cols.some((c) => c.key === 'desconto'));
  assert.ok(!('desc' in x.abas));
});

test('PRC-46: filtros da lista de notas — Todas (abre aqui), No período, Com desconto, Custo subiu, Com devolução, Lote pendente', async () => {
  const lotes = { pendentes: async () => ({ n2: 1 }), lotesDaNota: async () => null };
  const devs = { devolucoes: [{ nota: { id: 'n3', nf: 103 }, itens: [] }] };
  const { tab, abas } = await telaNotas({ rotas: { devolucoes: devs }, validade: lotes });
  assert.deepStrictEqual(js(tab.rows.map((r) => r.nf).sort()), [101, 102, 103, 104], 'abre em Todas');
  assert.strictEqual(abas.todas, 'Todas (4)');
  assert.strictEqual(abas.per, 'No período (2)', 'entrada de 01/11 a 20/11: n1 e n2');
  assert.strictEqual(abas.subiu, 'Custo subiu (1)', 'n1: Chá Preto a R$ 220 contra a nota de R$ 200 de 15/10');
  assert.strictEqual(abas.dev, 'Com devolução (1)');
  assert.strictEqual(abas.lote, 'Lote pendente (1)');
  const so = async (fil) => js((await telaNotas({ fil, rotas: { devolucoes: devs }, validade: lotes })).tab.rows.map((r) => r.nf).sort());
  assert.deepStrictEqual(await so('per'), [101, 102]);
  assert.deepStrictEqual(await so('subiu'), [101]);
  assert.deepStrictEqual(await so('desc'), [101, 102]);
  assert.deepStrictEqual(await so('dev'), [103]);
  assert.deepStrictEqual(await so('lote'), [102]);
  // sem devolução e sem lote pendente: essas abas não aparecem
  const { abas: a2 } = await telaNotas();
  assert.ok(!('dev' in a2) && !('lote' in a2));
  // o período dos filtros muda a aba "No período"
  const { abas: a3 } = await telaNotas({ de: '2026-11-06', ate: '2026-11-19' });
  assert.strictEqual(a3.per, 'No período (1)', 'só a n1 (18/11)');
});

test('PRC-43: janela de pacotes do chá na nota — os pacotes feitos com o item, do mais barato ao mais caro, com o preço para manter a margem', async () => {
  const { TS, tab } = await telaNotas();
  tab.onRowClick(tab.rows.find((r) => r.nf === 101));
  await espera(); await espera();
  const janela = TS.__ctx.__body.find((x) => /prc-drawer-largo/.test(x.kids[0] && x.kids[0].attrs.class));
  assert.ok(janela, 'a nota abriu');
  const aviso = achar(janela, (n) => /nf-impacto$/.test(n.attrs.class || ''))[0];
  assert.ok(aviso, 'aviso "O custo subiu"');
  assert.match(aviso.textContent, /O custo subiu: 2 produtos à venda ficaram com margem menor/);
  const itens = tabelas(janela).find((o) => o.rows.some((r) => r.cod === '27010'));
  const cha = itens.rows.find((r) => r.cod === '27010');
  const cel = itens.cols.map((c) => (c.render ? c.render(cha) : null));
  const bt = cel.flatMap((c) => achar(c, (n) => n.tag === 'button' && /nf-marg-btn/.test(n.attrs.class || '')))[0];
  assert.ok(bt, 'o chá a granel tem o botão "ver" dos pacotes');
  assert.match(bt.textContent, /Margem menor em 2 pacotes · ver ›/);
  const antes = TS.__ctx.__body.length;
  bt.attrs.onclick({ stopPropagation() {} });
  const pop = TS.__ctx.__body[antes];
  assert.ok(pop, 'a janela dos pacotes abriu');
  const t = tabelas(pop)[0];
  const rows = [...t.rows].sort((a, b) => a.preco - b.preco);
  assert.deepStrictEqual(rows.map((x) => x.cod), ['270101', '270102'], 'do mais barato ao mais caro');
  // custo antes = a nota de 15/10 (200; a foto do mesmo dia, 205, não vale sobre a nota); depois = 220.
  // Pacote 50 g: 0,05 × 200 + 1 = 11 → 0,05 × 220 + 1 = 12; manter 56%: 12 ÷ 0,44 = 27,27 → R$ 27,90
  perto(rows[0].cA, 11); perto(rows[0].cD, 12);
  perto(rows[0].sug, 27.9);
  assert.ok(achar(pop, (n) => /arredondado para ,90/.test(n.textContent || '')).length, 'a janela explica a conta');
});

// ======================= PRC-50: "Nosso preço" no Site =======================
test('PRC-50: "Nosso preço" = cadastro do AppNext pelo código; sem cadastro, o preço mais vendido nas 4 semanas da última venda', async () => {
  const L = [];
  for (let d = FIM - 60; d <= FIM; d++) {
    // Infusor (com cadastro): o caixa vende a 50, mas o nosso preço é o do cadastro (55)
    L.push(venda(iso(d), { vu: 50, cod: '500', descricao: 'Infusor', produto: 'Infusor' }));
    // Bule (sem cadastro): R$ 100 até 4 semanas antes da última venda; nas últimas 4 semanas, 2 a R$ 110 e 1 a R$ 100 por dia
    if (d < FIM - 27) L.push(venda(iso(d), { vu: 100, qtd: 3, cod: '502', descricao: 'Bule', produto: 'Bule' }));
    else L.push(venda(iso(d), { vu: 110, qtd: 2, cod: '502', descricao: 'Bule', produto: 'Bule' }), venda(iso(d), { vu: 100, cod: '502', descricao: 'Bule', produto: 'Bule' }));
  }
  // Caneca (sem cadastro): parou de vender há 40 dias; vale o preço das 4 semanas antes da última venda dela
  for (let d = FIM - 90; d <= FIM - 40; d++) L.push(venda(iso(d), { vu: d > FIM - 60 ? 39.9 : 35, cod: '504', descricao: 'Caneca', produto: 'Caneca' }));
  // empate: o preço mais alto
  L.push(venda(iso(FIM), { vu: 20, cod: '505', descricao: 'Pires', produto: 'Pires' }), venda(iso(FIM), { vu: 22, cod: '505', descricao: 'Pires', produto: 'Pires' }));
  const site = { em: '2026-11-20T13:00:00Z', origem: 'auto', itens: [
    { id: 's1', produto: 'Infusor', variante: '', sku: '0500', preco: 59.9, de: null, disponivel: true, url: '#' },
    { id: 's2', produto: 'Bule', variante: '', sku: '502', preco: 99, de: 120, disponivel: true, url: '#' },
    { id: 's3', produto: 'Caneca', variante: '', sku: '504', preco: 39.9, de: null, disponivel: true, url: '#' },
    { id: 's4', produto: 'Pires', variante: '', sku: '505', preco: 22, de: null, disponivel: true, url: '#' },
    { id: 's5', produto: 'Kit só do site', variante: '', sku: '', preco: 189.9, de: null, disponivel: true, url: '#' },
    { id: 's6', produto: 'Chá Verde Valeriana Garden', variante: '100g', sku: '', preco: 45, de: null, disponivel: true, url: '#' },
  ], tabela: [{ cod: '500', desc: 'Infusor', preco: 55 }, { cod: '310202', desc: 'Valeriana Garden 100G', preco: 42 }, { cod: '310201', desc: 'Valeriana Garden 50G', preco: 25 }], consultas: ['2026-11-20T13:00:00Z'], historico: {} };
  const TS = painel(L, { site }, { arquivos: ['sitedia.js', 'site.js'] });
  TS.state.f.de = null; TS.state.f.ate = null; TS.state.siteFiltro = 'todos';
  const raiz = TS.h('div');
  TS.pages.site(raiz);
  await espera();
  const tab = tabelas(raiz)[0];
  assert.ok(tab, 'a tabela de produtos do site aparece: ' + raiz.textContent.slice(0, 300));
  assert.strictEqual(tab.rows.length, 6, 'aba Todos');
  const r = Object.fromEntries(tab.rows.map((x) => [x.id, x]));
  assert.deepStrictEqual([r.s1.nosso, r.s1.nos.fonte, r.s1.como], [55, 'cadastro', 'sku'], 'pelo código sem os zeros da frente; o cadastro vale sobre o caixa');
  assert.strictEqual(r.s1.sit, 'dif'); perto(r.s1.difV, 4.9);
  assert.deepStrictEqual([r.s2.nosso, r.s2.nos.fonte, r.s2.sit], [110, 'vendas', 'promodif'], 'o mais vendido nas últimas 4 semanas; promoção no site: compara o preço "de"');
  assert.strictEqual(r.s3.nosso, 39.9, 'as 4 semanas contam a partir da última venda do produto');
  assert.strictEqual(r.s3.sit, 'igual');
  assert.strictEqual(r.s4.nosso, 22, 'empate na quantidade: o preço mais alto');
  assert.deepStrictEqual([r.s5.nos, r.s5.sit], [null, 'sem']);
  assert.deepStrictEqual([r.s6.nosso, r.s6.nos.cod, r.s6.nos.fonte, r.s6.como], [42, '310202', 'cadastro', 'nome'], 'produto do cadastro que não vendeu entra pelo nome (sem "Chá Verde") e pelo tamanho');
  const col = tab.cols.find((c) => c.key === 'nosso');
  assert.match(texto(col.render(r.s1)), /R\$\s?55,00cadastro/);
  assert.match(texto(col.render(r.s2)), /R\$\s?110,00vendas/);
});

// ======================= KIT-LOJA-01: "Todas as lojas" × a própria loja =======================
test('KIT-LOJA-01: o chá à escolha do kit é pesado só pelas vendas da loja — chá que só a outra vende não conta como vendido aqui', () => {
  const est = { em: `${HOJE}T10:00:00Z`, itens: [...ITENS, { cod: '27020', desc: 'Chá Verde', un: 'Kg', tipo: 'IN', custo: 100, qtd: 2 }] };
  const kits = { kits: { 9000: { cod: '9000', nome: 'Set', versoes: [{ desde: null, itens: [], cha: { n: 1, g: 20 } }] } } };
  const cha = (cod, nome) => venda(HOJE, { vu: 25, cod: cod + '1', soNumeros: 50, qtdCha: 0.05, descricao: nome + ' 50G', produto: nome });
  const linhas = [cha('27010', 'Chá Preto'), venda(HOJE, { vu: 90, cod: '9000', descricao: 'Set', produto: 'Set' }), cha('27020', 'Chá Verde')];
  const TS = painel(linhas, {}, { arquivos: ['kits.js'] });
  TS.db.loja[2] = 1; TS.db.D.loja.push('OUTRA LOJA'); // o chá verde só vendeu na outra
  const cods = (h) => js(TS.motorEstoque(est, CFG, { kits, ...h }).consumo(1)).map(([it]) => it.cod);
  assert.deepStrictEqual(cods({}), ['27010', '27020']); // sem dizer a loja, vale tudo o que está carregado
  TS.__ctx.__so = [0];
  assert.deepStrictEqual(cods({ soLoja: vm.runInContext('new Set(__so)', TS.__ctx) }), ['27010']);
  // e os 90 dias terminam no último dia com venda DELA
  assert.deepStrictEqual(cods({ fim: TS.db.maxDay + 200 }), []);
});

test('MSG-DIA-01 (tela): TS.diaSP dá o dia de Brasília; depois das 21h o ISO já é o dia seguinte', () => {
  const TS = painel([]);
  assert.strictEqual(TS.diaSP('2026-12-15T00:30:00.000Z'), '2026-12-14');
  assert.strictEqual(TS.diaSP('2026-12-15T13:00:00.000Z'), '2026-12-15');
  assert.strictEqual(TS.diaSP('2026-12-15'), '2026-12-15');
  assert.strictEqual(TS.diaSP(''), '');
});
