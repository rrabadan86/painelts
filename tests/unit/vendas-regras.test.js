'use strict';
/* Regras de Vendas que não tinham teste na matriz (docs/rastreabilidade.md): VEN-01, VEN-02, VEN-03, VEN-05, VEN-09, VEN-11,
   VEN-12 e APP-08 (páginas do TS.table).
   Sem mudar código de produção:
   - core.js, contas.js, rules.js e pages.js rodam no Node (vm) como em margem-resultado.test.js, com as peças de tela
     (TS.h, TS.card, TS.table, TS.chart, TS.heroi…) trocadas por um desenho em memória;
   - main.js mexe na página ao carregar: as funções desdeParcial e precisaCompleto são recortadas do texto do arquivo
     e rodam num contexto com o TS falso (o recorte falha se o nome mudar, e o teste avisa);
   - TS.table (components.js) também é recortado do arquivo e roda com o desenho em memória;
   - o servidor sobe de verdade (faixa de portas 7000–7099, só deste arquivo) com vendas gravadas na base mensal, para
     conferir o histórico parcial de /api/dados (?desde=). */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const { spawn } = require('child_process');

const RAIZ = path.join(__dirname, '../..');
const JS = path.join(RAIZ, 'public/js');
const ler = (f) => fs.readFileSync(path.join(JS, f), 'utf8');
const LOJA = 'LOJA TESTE';

// ---------------------------------------------------------------------------------------------------------------
// desenho em memória (nenhuma peça toca em document)
const PECAS = `
class N {
  constructor(tag, attrs, kids) { this.tag = tag; this.attrs = attrs || {}; this.kids = []; this.isConnected = true; this.value = this.attrs.value ?? '';
    this.style = {}; this.dataset = {}; const cl = this.cls = new Set(String(this.attrs.class || '').split(/\\s+/).filter(Boolean));
    this.classList = { toggle() {}, add: (...c) => c.forEach((x) => cl.add(x)), remove: (...c) => c.forEach((x) => cl.delete(x)), contains: (c) => cl.has(c) }; this.append(...kids); }
  append(...k) { for (const x of k.flat(Infinity)) if (x != null && x !== false) this.kids.push(x); }
  prepend(...k) { const v = []; for (const x of k.flat(Infinity)) if (x != null && x !== false) v.push(x); this.kids.unshift(...v); }
  replaceChildren(...k) { this.kids = []; this.append(...k); }
  remove() {} after() {} addEventListener() {} setAttribute() {} replaceWith() {} querySelector() { return null; }
  get textContent() { return this.kids.map((k) => (k && typeof k === 'object' && 'kids' in k ? k.textContent : String(k))).join(''); }
  set textContent(v) { this.kids = v === '' ? [] : [String(v)]; }
}
TS.h = (tag, attrs, ...kids) => new N(tag, attrs, kids);
TS.card = (titulo, sub, ...k) => new N('card', { titulo, sub }, k);
TS.cardWithTools = TS.card;
TS.__tabelas = []; TS.__graficos = []; TS.__herois = [];
TS.table = (o) => { TS.__tabelas.push(o); return new N('table', { o }, []); };
TS.chart = (cfg) => { TS.__graficos.push(cfg); return new N('chart', { cfg }, []); };
TS.heroi = (cols, o) => { TS.__herois.push({ cols, o }); return new N('heroi', { cols, o }, [...cols.filter(Boolean).flatMap((c) => [c.num, ...(c.linhas || [])]), o && o.extra]); };
TS.deltaSpan = (d) => new N('delta', { d }, [(d > 0 ? '+' : '') + Math.round(d * 1000) / 10 + '%']);
for (const k of ['seg', 'segFolha', 'dica', 'empty', 'section', 'subEstoque', 'subGrupo', 'botoesExpandir', 'etqPrazo', 'cardSec']) TS[k] = (...a) => new N(k, { a }, []);
TS.linhasNum = (itens) => new N('linhasNum', {}, itens.map((x) => new N('linha', { x }, [x.rot, x.num])));
TS.ehCelular = () => false; TS.teclado = () => {}; TS.render = () => {}; TS.periodoTexto = () => ''; TS.aoConfirmar = () => {};
TS.axisNum = () => ({}); TS.axisCat = {}; TS.axisBRL = {}; TS.pages = {}; TS.ativoVisivel = (x) => x;
TS.color = () => '#000000'; TS.alpha = (c) => c; TS.dsMedia = (label, data) => ({ label, data, media: true });
TS.mediaSeries = (ss) => (ss[0] || []).map((_, k) => ss.reduce((s, x) => s + (x[k] || 0), 0) / ss.length);
TS.mediaPontos = (a) => a.reduce((s, x) => s + (x || 0), 0) / (a.length || 1);
TS.cartaoRede = () => new N('rede', {}, []); TS.metaMes = () => null; TS.heroiProjecao = () => null; TS.msgWpp = { nomeProprio: (n) => n };
TS.eu = { perfil: 'admin', pode: { configurar: true, custos: true } };
`;

/** linha de venda como o servidor guarda */
const venda = (data, x = {}) => {
  const l = { data, cupom: 1, vendedor: 'ANA', qtd: 1, du: 0, soNumeros: null, qtdCha: 0, min: null, cod: '', vu: 100, descricao: 'Infusor', produto: 'Infusor', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'Acessórios, LOJA', ...x };
  if (x.vt == null) l.vt = (l.vu - (l.du || 0)) * (l.qtd ?? 1);
  return l;
};

/** core, contas, rules e pages num contexto novo; TS.db montado das linhas; relógio do contexto parado em `hoje` */
function painel(linhas, { hoje = '2026-11-20', desde = null, inicio = null } = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  ctx.__hoje = Date.parse(hoje + 'T15:00:00Z');
  vm.runInContext(`var window = globalThis; var location = { pathname: '/', hash: '' };
    Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(__hoje); } static now() { return __hoje; } };`, ctx);
  const run = (f) => vm.runInContext(ler(f), ctx, { filename: f });
  for (const f of ['core.js', 'contas.js', 'rules.js']) run(f);
  vm.runInContext(PECAS, ctx);
  for (const f of ['grupoprod.js', 'pages.js']) run(f);
  const dict = { loja: [], vendedor: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [], cod: [] };
  const id = (c, t) => { let i = dict[c].indexOf(t); if (i < 0) { dict[c].push(t); i = dict[c].length - 1; } return i; };
  const v = { data: [], cupom: [], min: [], qtd: [], soNumeros: [], qtdCha: [], vu: [], du: [], vt: [], loja: [], vendedor: [], cod: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [] };
  linhas.forEach((l, k) => {
    for (const c of ['data', 'min', 'qtd', 'soNumeros', 'qtdCha', 'vu', 'du', 'vt']) v[c].push(l[c] ?? null);
    v.cupom.push(l.cupomN ?? k + 1);
    for (const c of ['vendedor', 'descricao', 'produto', 'grupo', 'grupoC', 'cat', 'cod']) v[c].push(id(c, l[c] ?? ''));
    v.loja.push(id('loja', LOJA));
  });
  ctx.__raw = JSON.stringify({ vendas: v, dict, desde, inicio, metas: [{ id: 'l1', nomesVenda: [LOJA], padrao: null }] });
  vm.runInContext(`TS.db = TS.decode(JSON.parse(__raw)); TS.rules.prepare(); TS.state.loja = 'l1';
    globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });`, ctx);
  return vm.runInContext('TS', ctx);
}
const dia = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / 86400e3);
const js = (x) => JSON.parse(JSON.stringify(x));
/** todos os nós do desenho em memória que passam no teste */
function achar(no, ok, out = []) {
  if (!no || typeof no !== 'object' || !('kids' in no)) return out;
  if (ok(no)) out.push(no);
  for (const k of no.kids) achar(k, ok, out);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// recortes do main.js (a página inteira não roda no Node)
const MAIN = ler('main.js');
function recorte(src, inicio, fim) {
  const a = src.indexOf(inicio);
  assert.ok(a >= 0, `não achei "${inicio}" (o código mudou de nome? atualize o teste)`);
  const b = src.indexOf(fim, a + inicio.length);
  assert.ok(b > a, `não achei o fim de "${inicio}"`);
  return src.slice(a, b + fim.length);
}
/** desdeParcial do main.js com o "hoje" de Brasília em `hoje` */
function desdeParcialMain(hoje) {
  const src = recorte(MAIN, 'const desdeParcial = () => {', '\n  };');
  return vm.runInNewContext(`${src}; desdeParcial()`, { TS: { hojeSP: () => hoje } });
}
/** precisaCompleto do main.js com um TS/state falsos */
function precisaCompletoMain({ page = 'resumo', f = {}, desde = '2024-11-01', historicoCompleto = false } = {}) {
  const src = recorte(MAIN, 'function precisaCompleto() {', '\n  }');
  const TS = { db: desde ? { desde } : { desde: null }, historicoCompleto, isoToDay: (iso) => dia(iso) };
  const state = { page, f: { de: null, ate: null, ano: null, mes: null, ...f } };
  return !!vm.runInNewContext(`${src}; precisaCompleto()`, { TS, state });
}

// ======================================= VEN-01 =======================================
test('VEN-01: o painel pede as vendas desde o dia 1 de 24 meses atrás (24 meses + o mês atual)', () => {
  assert.strictEqual(desdeParcialMain('2026-11-27'), '2024-11-01');
  assert.strictEqual(desdeParcialMain('2026-01-01'), '2024-01-01', 'virada do ano');
  assert.strictEqual(desdeParcialMain('2026-02-28'), '2024-02-01');
  // 24 meses inteiros antes do mês atual + o mês atual = 25 meses distintos no pacote
  const ini = desdeParcialMain('2026-11-27');
  const meses = (+'2026' - +ini.slice(0, 4)) * 12 + (11 - +ini.slice(5, 7)) + 1;
  assert.strictEqual(meses, 25);
});

test('VEN-01: o servidor usa a mesma conta para deixar "Todas as lojas" pronto (desdeParcialSrv)', () => {
  const srvSrc = fs.readFileSync(path.join(RAIZ, 'server.js'), 'utf8');
  const src = recorte(srvSrc, 'function desdeParcialSrv() {', '\n}');
  for (const hoje of ['2026-11-27', '2026-01-01', '2025-03-31']) {
    const r = vm.runInNewContext(`${src}; desdeParcialSrv()`, { C: { diaSP: () => hoje } });
    assert.strictEqual(r, desdeParcialMain(hoje), `hoje ${hoje}`);
  }
});

// ======================================= VEN-02 =======================================
test('VEN-02: o histórico completo carrega sozinho quando a tela precisa (precisaCompleto)', () => {
  const de = (iso) => dia(iso);
  // períodos que cabem no parcial (o ano anterior também está nele): não precisa
  assert.strictEqual(precisaCompletoMain({ f: { de: de('2026-10-01'), ate: de('2026-10-31') } }), false, 'outubro/26: o ano anterior (out/25) já veio');
  assert.strictEqual(precisaCompletoMain({ f: { ano: 2026, mes: 3, de: de('2026-03-01'), ate: de('2026-03-31') } }), false, 'mar/26 com ano');
  // precisa
  assert.strictEqual(precisaCompletoMain({ page: 'clientes', f: { de: de('2026-10-01') } }), true, 'Clientes usa todo o histórico');
  assert.strictEqual(precisaCompletoMain({ page: 'clilista', f: { de: de('2026-10-01') } }), true, 'Lista de clientes');
  assert.strictEqual(precisaCompletoMain({ page: 'campanhas', f: { de: de('2026-10-01') } }), true, 'Campanhas');
  assert.strictEqual(precisaCompletoMain({ f: { de: null } }), true, '"Tudo" (sem data de início)');
  assert.strictEqual(precisaCompletoMain({ f: { mes: 5, de: null } }), true, 'só o mês (todos os anos)');
  assert.strictEqual(precisaCompletoMain({ f: { de: de('2025-06-01'), ate: de('2025-06-30') } }), true, 'jun/25: o ano anterior (jun/24) fica antes do que veio');
  assert.strictEqual(precisaCompletoMain({ f: { ano: 2025, de: de('2025-01-01'), ate: de('2025-12-31') } }), true, 'ano de 2025 inteiro compara com 2024');
  // já completo, ou o pacote não é parcial: não pede de novo
  assert.strictEqual(precisaCompletoMain({ f: { de: null }, historicoCompleto: true }), false, 'já carregou tudo');
  assert.strictEqual(precisaCompletoMain({ f: { de: null }, desde: null }), false, 'o pacote já é completo (sem desde)');
});

test('VEN-02: TS.render pede o completo antes de desenhar e carregar() já abre Clientes/Campanhas com o completo', () => {
  const render = recorte(MAIN, 'TS.render = function () {', '\n  };');
  assert.match(render, /^TS\.render = function \(\) \{\s*if \(precisaCompleto\(\)\) TS\.carregarTudo\(\);/, 'a primeira coisa do render é conferir se precisa do completo');
  const carregarTudo = recorte(MAIN, 'TS.carregarTudo = function () {', '\n  };');
  assert.match(carregarTudo, /if \(TS\.historicoCompleto \|\| buscandoCompleto\) return;/, 'não pede duas vezes');
  assert.match(carregarTudo, /TS\.historicoCompleto = true/);
  const carregar = recorte(MAIN, 'async function carregar(forcar, repetindo) {', "qs.set('desde', desdeParcial());");
  assert.match(carregar, /\['clientes', 'clilista', 'campanhas'\]\.includes\(pagAlvo\)\) TS\.historicoCompleto = true/);
  assert.match(carregar, /if \(!TS\.historicoCompleto\) qs\.set\('desde', desdeParcial\(\)\)/);
});

// ======================================= VEN-03 =======================================
test('VEN-03: com o histórico parcial, o filtro de período mostra "Carregar desde…" e o botão busca tudo', () => {
  const linhas = [venda('2024-11-05'), venda('2026-11-10')];
  const TS = painel(linhas, { desde: '2024-11-01', inicio: '2021-03-02' });
  TS.aplicarPreset('30d');
  let pediu = 0;
  TS.carregarTudo = () => { pediu++; };
  const blocos = TS.blocoPeriodo(TS.state.f, () => {});
  const raiz = TS.h('div', null, blocos);
  const btn = achar(raiz, (n) => n.tag === 'button' && /^Carregar desde/.test(n.textContent))[0];
  assert.ok(btn, 'botão "Carregar desde…" aparece');
  assert.strictEqual(btn.textContent, 'Carregar desde 02/03/2021', 'mostra a data da primeira venda que existe');
  assert.match(raiz.textContent, /Carregado desde 01\/11\/2024 \(mais leve\)/);
  btn.attrs.onclick();
  assert.strictEqual(pediu, 1, 'o botão chama TS.carregarTudo');
  // o seletor de ano oferece os anos desde a primeira venda (não só os do parcial)
  const anos = achar(raiz, (n) => n.tag === 'option' && /^\d{4}$/.test(n.textContent)).map((n) => +n.textContent);
  assert.deepStrictEqual([Math.min(...anos), Math.max(...anos)], [2021, 2026]);
});

test('VEN-03: com o histórico completo (ou pacote sem "desde"), o botão não aparece', () => {
  const linhas = [venda('2024-11-05'), venda('2026-11-10')];
  for (const [opts, completo, msg] of [[{ desde: '2024-11-01', inicio: '2021-03-02' }, true, 'já carregou tudo'], [{ desde: null, inicio: '2024-11-05' }, false, 'sem desde']]) {
    const TS = painel(linhas, opts);
    TS.aplicarPreset('30d');
    TS.historicoCompleto = completo;
    const raiz = TS.h('div', null, TS.blocoPeriodo(TS.state.f, () => {}));
    assert.ok(!/Carregar desde/.test(raiz.textContent), msg);
  }
});

// ======================================= VEN-05 =======================================
test('VEN-05: só o mês (sem ano) = aquele mês em todos os anos', () => {
  const linhas = [venda('2024-03-10'), venda('2024-04-01'), venda('2025-03-31'), venda('2025-02-28'), venda('2026-03-01'), venda('2026-11-10')];
  const TS = painel(linhas);
  TS.aplicarAnoMes(null, 3);
  const f = TS.state.f;
  assert.deepStrictEqual([f.de, f.ate, f.ano, f.mes, f.preset], [null, null, null, 3, 'anomes'], 'sem datas: o mês vale em todos os anos');
  assert.deepStrictEqual(js(TS.filtrar().map((i) => TS.db.iso[i])), ['2024-03-10', '2025-03-31', '2026-03-01']);
  // a comparação deslocada (ano anterior) também fica só no mês
  assert.deepStrictEqual(js(TS.filtrar({ de: dia('2024-01-01'), ate: dia('2025-12-31') }).map((i) => TS.db.iso[i])), ['2024-03-10', '2025-03-31']);
  // mesLivre (quem precisa do ano inteiro) e "ignorar datas" não aplicam o mês
  assert.strictEqual(TS.filtrar({ mesLivre: true }).length, linhas.length);
  assert.strictEqual(TS.filtrar({ ignorar: ['datas'] }).length, linhas.length);
});

test('VEN-05: com ano e mês = só aquele mês daquele ano; só o ano = o ano todo; nada = volta ao padrão', () => {
  const linhas = [venda('2025-03-10'), venda('2026-03-05'), venda('2026-07-01'), venda('2026-11-10')];
  const TS = painel(linhas);
  TS.aplicarAnoMes(2026, 3);
  assert.deepStrictEqual(js(TS.filtrar().map((i) => TS.db.iso[i])), ['2026-03-05']);
  TS.aplicarAnoMes(2026, null);
  assert.deepStrictEqual(js(TS.filtrar().map((i) => TS.db.iso[i])), ['2026-03-05', '2026-07-01', '2026-11-10']);
  TS.aplicarAnoMes(null, null, TS.state.f, '30d');
  assert.strictEqual(TS.state.f.preset, '30d');
  assert.strictEqual(TS.state.f.mes, null);
});

test('VEN-05: a tela explica a regra embaixo de Ano e Mês', () => {
  const TS = painel([venda('2026-11-10')]);
  TS.aplicarPreset('30d');
  const raiz = TS.h('div', null, TS.blocoPeriodo(TS.state.f, () => {}));
  assert.match(raiz.textContent, /Só o mês = aquele mês em todos os anos\./);
});

// ======================================= VEN-09 =======================================
test('VEN-09: "Desconto Unitário" por unidade quando o Valor Total fecha com (preço − desconto) × quantidade', () => {
  // 3 un. a R$ 10, desconto 2: por unidade = 24; por linha = 28
  const linhas = [venda('2026-11-10', { qtd: 3, vu: 10, du: 2, vt: 24 }), venda('2026-11-11', { qtd: 2, vu: 50, du: 5, vt: 90 }), venda('2026-11-12', { qtd: 1, vu: 30, du: 3, vt: 27 })];
  const TS = painel(linhas);
  assert.strictEqual(TS.descontoPorUnidade(), true);
  const todos = linhas.map((_, i) => i);
  assert.strictEqual(TS.descontos(todos), 3 * 2 + 2 * 5 + 1 * 3, 'desconto × quantidade');
  assert.strictEqual(TS.metricas(todos).du, 19, 'as métricas usam a mesma detecção');
});

test('VEN-09: "Desconto Unitário" por linha quando o Valor Total fecha com preço × quantidade − desconto', () => {
  const linhas = [venda('2026-11-10', { qtd: 3, vu: 10, du: 2, vt: 28 }), venda('2026-11-11', { qtd: 2, vu: 50, du: 5, vt: 95 }), venda('2026-11-12', { qtd: 1, vu: 30, du: 3, vt: 27 })];
  const TS = painel(linhas);
  assert.strictEqual(TS.descontoPorUnidade(), false);
  assert.strictEqual(TS.descontos(linhas.map((_, i) => i)), 2 + 5 + 3, 'o desconto já é o da linha');
});

test('VEN-09: decide pela maioria (a conta que erra menos) e, sem linha que diferencie, fica por unidade', () => {
  // 3 linhas por linha e 1 por unidade (um erro de arredondamento não vira a regra)
  const porLinha = [venda('2026-11-10', { qtd: 3, vu: 10, du: 2, vt: 28 }), venda('2026-11-11', { qtd: 2, vu: 50, du: 5, vt: 95 }), venda('2026-11-12', { qtd: 4, vu: 20, du: 8, vt: 72 })];
  const TS = painel([...porLinha, venda('2026-11-13', { qtd: 2, vu: 10, du: 1, vt: 18 })]);
  assert.strictEqual(TS.descontoPorUnidade(), false);
  // só linhas de 1 unidade (ou sem desconto): as duas contas dão igual → padrão por unidade
  const TS2 = painel([venda('2026-11-10', { qtd: 1, vu: 30, du: 3, vt: 27 }), venda('2026-11-11', { qtd: 5, vu: 10 })]);
  assert.strictEqual(TS2.descontoPorUnidade(), true);
  assert.strictEqual(TS2.descontos([0, 1]), 3);
});

// ======================================= VEN-11 =======================================
/** Comparativos de outubro/2026 com ANA, BIA e as vendas sem vendedor */
function comparativos() {
  const L = [];
  for (const [d, vend] of [['2026-10-05', 'ANA'], ['2026-10-06', 'BIA'], ['2026-10-07', 'SEM VENDEDOR'], ['2026-10-08', 'SEM VENDEDOR'], ['2026-10-09', 'ANA'], ['2026-10-09', '']]) {
    L.push(venda(d, { vendedor: vend }));
    L.push(venda(d, { vendedor: vend, qtd: 2, vu: 25, soNumeros: 50, qtdCha: 0.1, descricao: 'Chá Preto 50G', produto: 'Chá Preto', grupo: 'CHÁ PRETO AROMATIZADO', grupoC: 'CHÁ AROMATIZADO', cat: 'Chás aromatizados, Chás, Rooibos e Infusões Aromatizados, LOJA', cupomN: L.length }));
  }
  const TS = painel(L);
  TS.state.page = 'comparativos';
  TS.state.f.preset = 'custom'; TS.state.f.de = dia('2026-10-01'); TS.state.f.ate = dia('2026-10-31');
  const raiz = TS.h('div');
  TS.pages.comparativos(raiz);
  return { TS, raiz };
}

test('VEN-11: Comparativos → indicadores por vendedor sem "SEM VENDEDOR" (nem vendedor em branco)', () => {
  const { TS } = comparativos();
  const g = TS.__graficos.find((c) => c.type === 'line' && c.data.datasets.some((d) => d.label === 'ANA') && c.data.datasets.some((d) => d.label === 'Média da loja') && c.options.interaction);
  assert.ok(g, 'gráfico "… por vendedor" desenhado');
  const nomes = js(g.data.datasets.map((d) => d.label));
  assert.deepStrictEqual(nomes.filter((n) => n !== 'Média da loja').sort(), ['ANA', 'BIA']);
});

test('VEN-11: Comparativos → pacotes por tamanho sem "SEM VENDEDOR"', () => {
  const { TS } = comparativos();
  const g = TS.__graficos.find((c) => c.type === 'bar' && c.data.labels.includes('Média da loja') && c.data.datasets.some((d) => d.label === '50g'));
  assert.ok(g, 'gráfico "Pacotes por tamanho" desenhado');
  assert.deepStrictEqual(js(g.data.labels).filter((n) => n !== 'Média da loja').sort(), ['ANA', 'BIA']);
});

test('VEN-11: Comparativos → mix de vendas por vendedor sem "SEM VENDEDOR"', () => {
  const { TS } = comparativos();
  const g = TS.__graficos.find((c) => c.type === 'bar' && c.data.datasets.some((d) => d.label === 'Chá aromatizado'));
  assert.ok(g, 'gráfico do mix desenhado');
  const nomes = js(g.data.labels).filter((n) => !/^Média/.test(n));
  assert.deepStrictEqual(nomes.sort(), ['ANA', 'BIA']);
});

test('VEN-11: o faturamento dos Comparativos e do Resumo continua com as vendas sem vendedor (só as listas por vendedor tiram)', () => {
  const { TS } = comparativos();
  const h = TS.__herois.find((x) => x.cols.some((c) => c && c.rot === 'Faturamento'));
  // 6 dias × (100 do infusor + 50 do chá) = 900, contando ANA, BIA, SEM VENDEDOR e o vendedor em branco
  assert.strictEqual(h.cols.find((c) => c.rot === 'Faturamento').num.replace(/\s/g, ' '), 'R$ 900');
});

// ======================================= VEN-12 =======================================
test('VEN-12: mês inteiro no filtro compara com o mês anterior inteiro e o mesmo mês do ano anterior inteiro', () => {
  const TS = painel([venda('2025-10-01'), venda('2026-11-10')]);
  const p = TS.periodosIguais(dia('2026-10-01'), dia('2026-10-31'));
  assert.strictEqual(p.mesInteiro, '2026-10');
  assert.deepStrictEqual([TS.dayToIso(p.mes.de), TS.dayToIso(p.mes.ate), p.mes.txt], ['2026-09-01', '2026-09-30', 'vs. set/26']);
  assert.deepStrictEqual([TS.dayToIso(p.ano.de), TS.dayToIso(p.ano.ate), p.ano.txt], ['2025-10-01', '2025-10-31', 'vs. out/25']);
  assert.strictEqual(p.ano.dica, 'comparado com 01/10/2025 a 31/10/2025');
  // fevereiro: o mês anterior é janeiro inteiro e o ano anterior é fevereiro inteiro (28 dias)
  const f = TS.periodosIguais(dia('2026-02-01'), dia('2026-02-28'));
  assert.deepStrictEqual([TS.dayToIso(f.mes.de), TS.dayToIso(f.mes.ate)], ['2026-01-01', '2026-01-31']);
  assert.deepStrictEqual([TS.dayToIso(f.ano.de), TS.dayToIso(f.ano.ate)], ['2025-02-01', '2025-02-28']);
});

test('VEN-12: outros períodos comparam os mesmos dias da semana 364 dias antes e o mesmo número de dias do mês anterior (CMP-DIAS-01)', () => {
  const TS = painel([venda('2025-10-01'), venda('2026-11-20')]);
  // 10 a 16/11/2026 (terça a segunda)
  const p = TS.periodosIguais(dia('2026-11-10'), dia('2026-11-16'));
  assert.strictEqual(p.mesInteiro, null);
  assert.deepStrictEqual([TS.dayToIso(p.ano.de), TS.dayToIso(p.ano.ate), p.ano.txt], ['2025-11-11', '2025-11-17', 'vs. ano anterior']);
  assert.strictEqual(new Date(p.ano.de * 864e5).getUTCDay(), new Date(dia('2026-11-10') * 864e5).getUTCDay(), 'mesmo dia da semana');
  assert.deepStrictEqual([TS.dayToIso(p.mes.de), TS.dayToIso(p.mes.ate), p.mes.txt], ['2026-10-10', '2026-10-16', 'vs. mês anterior']);
  // período que passa da última venda compara só até o último dia com vendas
  const q = TS.periodosIguais(dia('2026-11-01'), dia('2026-11-30'));
  assert.strictEqual(q.mesInteiro, null, 'mês ainda em andamento não é mês inteiro');
  assert.deepStrictEqual([TS.dayToIso(q.mes.de), TS.dayToIso(q.mes.ate)], ['2026-10-01', '2026-10-20']);
  // 31/03 → o mês anterior para no último dia de fevereiro
  const r = TS.periodosIguais(dia('2026-03-31'), dia('2026-03-31'));
  assert.strictEqual(TS.dayToIso(r.mes.de), '2026-02-28');
  assert.strictEqual(TS.periodosIguais(null, null), null, '"Tudo" não tem período para comparar');
});

/** Resumo com vendas em out/25, set/26, out/26 e nov/26 (última venda 20/11/2026) */
function resumo(ajustar) {
  const L = [];
  const add = (d, vu, n = 1) => { for (let k = 0; k < n; k++) L.push(venda(d, { vu, cupomN: L.length + 1 })); };
  add('2025-10-15', 100, 2); // out/25: 200
  add('2025-11-11', 100, 1); // 364 dias antes de 10/11/2026
  add('2026-09-15', 100, 4); // set/26: 400
  add('2026-10-10', 100, 1); add('2026-10-15', 100, 4); // out/26: 500
  add('2026-11-10', 100, 2); add('2026-11-20', 100, 1);
  const TS = painel(L);
  TS.state.page = 'resumo';
  ajustar(TS);
  const raiz = TS.h('div');
  TS.pages.resumo(raiz);
  const fat = TS.__herois[0].cols.find((c) => c && c.rot === 'Faturamento');
  const vars = achar(TS.h('div', null, fat.linhas), (n) => n.tag === 'span' && n.attrs['data-dica'] !== undefined && n.kids.some((k) => k && k.tag === 'delta'));
  return vars.map((s) => ({ txt: s.textContent.replace(/\s/g, ' '), title: s.attrs['data-dica'] }));
}

test('VEN-12: Resumo de outubro inteiro → "vs. set/26" e "vs. out/25" com as datas no ⓘ', () => {
  const v = resumo((TS) => TS.aplicarAnoMes(2026, 10));
  assert.deepStrictEqual(v.map((x) => x.txt), ['+25% vs. set/26', '+150% vs. out/25'], '500 contra 400 e contra 200');
  assert.match(v[0].title, /01\/09\/2026 a 30\/09\/2026/);
  assert.match(v[1].title, /01\/10\/2025 a 31\/10\/2025/);
});

test('VEN-12: Resumo de 28 dias → contra os 28 dias anteriores e os mesmos dias da semana do ano anterior', () => {
  const v = resumo((TS) => { TS.state.f.preset = 'custom'; TS.state.f.de = dia('2026-11-10'); TS.state.f.ate = dia('2026-11-16'); });
  // 10 a 16/11/2026 = 200; 7 dias antes (03 a 09/11) = 0 → some; 364 dias antes (11 a 17/11/2025) = 100
  assert.deepStrictEqual(v.map((x) => x.txt), ['+100% vs. 11/11 a 17/11/25'], 'CMP-DATA-01: as datas no texto da linha');
  assert.match(v[0].title, /364 dias antes/);
  assert.match(v[0].title, /11\/11\/2025 a 17\/11\/2025/);
});

test('VEN-12: Resumo do mês atual → contra o mesmo período do mês anterior e do ano anterior', () => {
  const v = resumo((TS) => TS.aplicarPreset('mes'));
  // 01 a 20/11/2026 = 300; 01 a 20/10/2026 = 500 (10/10 e 15/10); 364 dias antes (02 a 21/11/2025) = 100
  assert.deepStrictEqual(v.map((x) => x.txt), ['-40% vs. 01/10 a 20/10', '+200% vs. 02/11 a 21/11/25']);
  assert.match(v[0].title, /01\/10\/2026 a 20\/10\/2026/, 'só até o último dia com vendas (20/11 → 20/10)');
});

test('CMP-DATA-01: um dia só mostra o dia da semana e a data comparada (o "ano" é 364 dias antes: terça com terça)', () => {
  // print do dono de 02/12/2026: "Hoje · 01/12/2026" (terça) dizia "+158% · ano", e a conta era contra terça 02/12/2025
  const v = resumo((TS) => { TS.state.f.preset = 'custom'; TS.state.f.de = dia('2026-11-10'); TS.state.f.ate = dia('2026-11-10'); });
  // 10/11/2026 (terça) = 200; o dia anterior (09/11) não vendeu e some; 364 dias antes = terça 11/11/2025 = 100
  assert.deepStrictEqual(v.map((x) => x.txt), ['+100% vs. ter 11/11/25']);
  assert.match(v[0].title, /364 dias antes/, 'a explicação continua no title');
});

// ======================================= APP-08 =======================================
/** TS.table recortado de components.js, com o desenho em memória; celular = TS.ehCelular() */
function tabela({ celular, n, ncols = 5, extra = {} }) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' };", ctx);
  vm.runInContext(ler('core.js'), ctx, { filename: 'core.js' });
  vm.runInContext(PECAS, ctx);
  const src = recorte(ler('components.js'), '  TS.table = function (', '\n  };');
  vm.runInContext(`(function () { const { h, fmt } = TS; ${src} })();`, ctx, { filename: 'components.js (TS.table)' });
  const TS = vm.runInContext('TS', ctx);
  TS.ehCelular = () => celular;
  const cols = Array.from({ length: ncols }, (_, k) => ({ key: 'c' + k, label: 'Coluna ' + k, align: k ? null : 'l' }));
  const rows = Array.from({ length: n }, (_, i) => Object.fromEntries(cols.map((c, k) => [c.key, k ? i : 'Item ' + i])));
  const w = TS.table({ cols, rows, sortKey: 'c1', ...extra });
  const linhas = achar(w, (x) => x.tag === 'tbody')[0];
  const lmob = achar(w, (x) => x.cls && x.cls.has('lmob'))[0];
  const pager = achar(w, (x) => x.cls && x.cls.has('pager'))[0];
  return { mostradas: linhas ? linhas.kids.length : lmob.kids.length, pager: pager.textContent };
}

test('APP-08: computador pagina sozinho a partir de 151 linhas, 100 por página', () => {
  assert.deepStrictEqual(tabela({ celular: false, n: 150 }), { mostradas: 150, pager: '' }, '150 linhas: tudo numa página');
  const t = tabela({ celular: false, n: 151 });
  assert.strictEqual(t.mostradas, 100);
  assert.match(t.pager, /^1–100 de 151/);
  assert.strictEqual(tabela({ celular: false, n: 400 }).mostradas, 100);
});

test('APP-08: celular com cartões pagina de 40 em 40 (listas longas)', () => {
  const t = tabela({ celular: true, n: 100 });
  assert.strictEqual(t.mostradas, 40);
  assert.match(t.pager, /^1–40 de 100/);
});

test('APP-08: celular com cartões pagina de 40 em 40 também entre 41 e 60 itens', () => {
  const t = tabela({ celular: true, n: 50 });
  assert.strictEqual(t.mostradas, 40);
  assert.match(t.pager, /^1–40 de 50/);
});

test('APP-08: no celular, lista curta (até 40) fica numa página só e a busca/ordem valem para todas', () => {
  assert.deepStrictEqual(tabela({ celular: true, n: 40 }), { mostradas: 40, pager: '' });
});

// ======================================= VEN-01 no servidor =======================================
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ven-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const PORTA = require('./_porta')(7000, 100); // faixa só deste arquivo
const BASE = `http://127.0.0.1:${PORTA}`;
let srv, cookie = '';
const CAMPOS = ['data', 'cupom', 'loja', 'vendedor', 'descricao', 'produto', 'grupo', 'grupoC', 'cat', 'subgrupo', 'qtd', 'soNumeros', 'qtdCha', 'vu', 'du', 'vt', 'min', 'cod'];
const VENDAS = ['2023-05-10', '2024-10-31', '2024-11-01', '2025-06-15', '2026-11-20'];

before(async () => {
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
  const C = require('../../src/config');
  const senha = await C.hashSenhaAsync('senha-teste-123');
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja Um' }], usuarios: { dono: { senha, perfil: 'franqueado', lojas: ['l1'], ativo: true } } }));
  // vendas já tratadas na base mensal (dados/<loja>/base/AAAA-MM.json.gz), como o coletor deixa
  const pasta = path.join(tmp, 'l1', 'base');
  fs.mkdirSync(pasta, { recursive: true });
  const porMes = new Map();
  VENDAS.forEach((d, k) => { const ym = d.slice(0, 7); (porMes.get(ym) || porMes.set(ym, []).get(ym)).push(CAMPOS.map((c) => ({ data: d, cupom: k + 1, loja: 'LOJA UM', vendedor: 'ANA', descricao: 'Infusor', produto: 'Infusor', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'Acessórios, LOJA', subgrupo: '', qtd: 1, soNumeros: null, qtdCha: 0, vu: 10, du: 0, vt: 10, min: 600, cod: '500' })[c])); });
  for (const [ym, rows] of porMes) fs.writeFileSync(path.join(pasta, `${ym}.json.gz`), zlib.gzipSync(JSON.stringify(rows)));
  srv = spawn(process.execPath, ['server.js'], { cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-vendas', NODE_ENV: 'test', IA_FALSO: '1', ZAP_URL: '', ZAP_TOKEN: '', COLETOR_URL: '', COLETOR_TOKEN: '', GITHUB_TOKEN: '' } });
  await require('./_subir')(srv, BASE);
  const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'usuario=dono&senha=senha-teste-123' });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

async function dados(qs) {
  const r = await fetch(BASE + '/api/dados?' + qs, { headers: { Cookie: cookie, 'Accept-Encoding': 'identity' } });
  assert.strictEqual(r.status, 200);
  return r.json();
}

test('VEN-01: /api/dados?desde= manda só as vendas a partir da data e diz desde quando (e a primeira venda que existe)', async () => {
  const p = await dados('loja=l1&desde=2024-11-01');
  assert.deepStrictEqual([...p.vendas.data].sort(), ['2024-11-01', '2025-06-15', '2026-11-20']);
  assert.strictEqual(p.desde, '2024-11-01');
  assert.strictEqual(p.inicio, '2023-05-10', 'o botão "Carregar desde…" usa a primeira venda que existe');
});

test('VEN-01: sem "desde" (ou com o histórico todo dentro dele) o pacote é completo', async () => {
  const p = await dados('loja=l1');
  assert.strictEqual(p.vendas.data.length, VENDAS.length);
  assert.strictEqual(p.desde, null);
  const q = await dados('loja=l1&desde=2020-01-01');
  assert.strictEqual(q.vendas.data.length, VENDAS.length);
  assert.strictEqual(q.desde, null, 'nada ficou de fora: não marca como parcial (não oferece "Carregar desde…")');
  const lixo = await dados('loja=l1&desde=ontem');
  assert.strictEqual(lixo.vendas.data.length, VENDAS.length, 'data inválida é ignorada');
});
