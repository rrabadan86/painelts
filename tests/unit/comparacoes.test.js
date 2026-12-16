'use strict';
/* Contas das comparações de Vendas (Resumo e Comparativos), revisão de 16/12/2026:
   - PCTEG-01: % Espaço Gourmet da tela = a do servidor (só linhas TS.contaFat no numerador e no denominador);
   - HIST-FAT-01: Histórico de faturamento (linha da loja) = faturamento oficial (TS.contaFat), como o herói;
   - CMP-DIAS-01 (decisão do dono B3): "vs. mês anterior" com o mesmo número de dias, terminando no mesmo dia do mês anterior;
   - CMP-HORA-01 (decisão do dono B4): com o dia de hoje em andamento, o dia comparado só conta até a hora da última venda de hoje.
   core.js, contas.js, rules.js e pages.js rodam no Node (vm) com as peças de tela em memória de vendas-regras.test.js. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = path.join(__dirname, '../..');
const JS = path.join(RAIZ, 'public/js');
const ler = (f) => fs.readFileSync(path.join(JS, f), 'utf8');
const LOJA = 'LOJA TESTE';
// as mesmas peças de tela em memória de vendas-regras.test.js (uma definição só)
const SRC_VR = fs.readFileSync(path.join(__dirname, 'vendas-regras.test.js'), 'utf8');
const ini = SRC_VR.indexOf('const PECAS = `');
assert.ok(ini >= 0, 'não achei as peças de tela em vendas-regras.test.js (mudou de nome? atualize este teste)');
const PECAS = new Function('return `' + SRC_VR.slice(ini + 15, SRC_VR.indexOf('`;', ini)) + '`')(); // o texto do arquivo vira o valor do template (\\s → \s)

const venda = (data, x = {}) => {
  const l = { data, cupom: 1, vendedor: 'ANA', qtd: 1, du: 0, soNumeros: null, qtdCha: 0, min: null, cod: '', vu: 100, descricao: 'Infusor', produto: 'Infusor', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'Acessórios, LOJA', ...x };
  if (x.vt == null) l.vt = (l.vu - (l.du || 0)) * (l.qtd ?? 1);
  return l;
};
/** painel no Node com o relógio parado em `hoje` `hora` UTC (15:00 UTC = 12:00 em Brasília) */
function painel(linhas, { hoje = '2026-11-20', hora = '15:00' } = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  ctx.__hoje = Date.parse(hoje + 'T' + hora + ':00Z');
  vm.runInContext(`var window = globalThis; var location = { pathname: '/', hash: '' };
    Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(__hoje); } static now() { return __hoje; } };`, ctx);
  const run = (f) => vm.runInContext(ler(f), ctx, { filename: f });
  for (const f of ['core.js', 'contas.js', 'rules.js']) run(f);
  vm.runInContext(PECAS, ctx);
  // o Total do "Dia a dia" mexe no filho da célula (children/querySelector): basta um alvo que aceite o texto
  vm.runInContext(`Object.defineProperty(N.prototype, 'children', { get() { return this.kids.filter((k) => k && typeof k === 'object'); } });
    N.prototype.querySelector = function () { return {}; };
    TS.dsAnoAnterior = (label, data) => ({ label, data, anoAnterior: true }); TS.DS_ANO_ANT = 'traço longo';`, ctx);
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
  ctx.__raw = JSON.stringify({ vendas: v, dict, metas: [{ id: 'l1', nomesVenda: [LOJA], padrao: null }] });
  vm.runInContext(`TS.db = TS.decode(JSON.parse(__raw)); TS.rules.prepare(); TS.state.loja = 'l1';
    globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });`, ctx);
  return vm.runInContext('TS', ctx);
}
const dia = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / 86400e3);
const isoDe = (t) => new Date(t).toISOString().slice(0, 10);
function achar(no, ok, out = []) {
  if (!no || typeof no !== 'object' || !('kids' in no)) return out;
  if (ok(no)) out.push(no);
  for (const k of no.kids) achar(k, ok, out);
  return out;
}
/** as linhas de variação (texto e balão) de uma coluna do herói */
const variacoes = (TS, col) => achar(TS.h('div', null, col.linhas), (n) => n.tag === 'span' && n.attrs['data-dica'] !== undefined && n.kids.some((k) => k && k.tag === 'delta'))
  .map((s) => ({ txt: s.textContent.replace(/\s/g, ' '), dica: s.attrs['data-dica'], valores: s.attrs['data-valores'] }));
const EG = { grupo: 'ESPAÇO GOURMET', grupoC: 'ESPAÇO GOURMET', cat: 'ESPAÇO GOURMET' };

// ======================================= PCTEG-01 =======================================
test('PCTEG-01: % Espaço Gourmet da tela = a do servidor (sem a Taxa de Serviço do EG e sem itens a R$ 0,01)', () => {
  const linhas = [
    venda('2026-11-10', { cupomN: 1, vu: 100 }),
    venda('2026-11-10', { cupomN: 2, vu: 100, descricao: 'Chá da casa', ...EG }),
    venda('2026-11-10', { cupomN: 2, vu: 10, descricao: 'Taxa de Serviço', ...EG }), // taxa de serviço: grupo EG, não é venda
    venda('2026-11-10', { cupomN: 3, vu: 0.01, descricao: 'Infusor', grupoC: 'FIDELIDADE', grupo: 'FIDELIDADE', cat: 'FIDELIDADE' }),
  ];
  const TS = painel(linhas);
  const tela = TS.rules.pctEG(TS.filtrar({}));
  const servidor = require('../../src/indicadores').metricas(linhas.map((l) => ({ ...l, loja: 'L' }))).pctEG;
  assert.strictEqual(servidor, 0.5, 'servidor: 100 de EG em 200 de faturamento');
  assert.ok(Math.abs(tela - servidor) < 1e-9, `tela ${tela} ≠ servidor ${servidor}`);
});

// ======================================= HIST-FAT-01 =======================================
test('HIST-FAT-01: Histórico de faturamento → a linha da loja soma o faturamento oficial (o mesmo do herói), sem taxas e itens a R$ 0,01', () => {
  const L = [];
  for (let d = 1; d <= 10; d++) {
    const iso = `2026-11-${String(d).padStart(2, '0')}`;
    L.push(venda(iso, { cupomN: d * 10 + 1, vu: 1000 }));
    L.push(venda(iso, { cupomN: d * 10 + 2, vu: 300, descricao: 'Chá da casa', ...EG }));
    L.push(venda(iso, { cupomN: d * 10 + 2, vu: 30, descricao: 'Taxa de Serviço', ...EG }));
    L.push(venda(iso, { cupomN: d * 10 + 3, vu: 15, descricao: 'Taxa Delivery', grupo: 'SERVIÇOS', grupoC: 'SERVIÇOS', cat: 'SERVIÇOS' }));
    L.push(venda(iso, { cupomN: d * 10 + 4, vu: 0.01, grupoC: 'FIDELIDADE', grupo: 'FIDELIDADE', cat: 'FIDELIDADE' }));
  }
  const TS = painel(L, { hoje: '2026-11-11' });
  Object.assign(TS.state.f, { de: dia('2026-11-01'), ate: dia('2026-11-10'), preset: 'custom' });
  TS.pages.comparativos(TS.h('div', {}));
  const fat = TS.indicadores(TS.filtrar({})).vt;
  assert.strictEqual(fat, 13000);
  const g = TS.__graficos.find((c) => c.type === 'line' && c.data.datasets.some((x) => x.label === LOJA));
  const soma = g.data.datasets.find((x) => x.label === LOJA).data.reduce((s, x) => s + (x || 0), 0);
  assert.ok(Math.abs(soma - fat) < 1e-6, `histórico ${soma} ≠ faturamento ${fat}`);
});

// ======================================= CMP-DIAS-01 =======================================
test('CMP-DIAS-01: "vs. mês anterior" compara o mesmo número de dias, terminando no mesmo dia do mês anterior', () => {
  const TS = painel([venda('2025-01-01'), venda('2027-04-30')], { hoje: '2027-05-01' });
  const casos = [
    // [de, até, de comparado, até comparado, texto curto]
    ['2027-03-29', '2027-03-31', '2027-02-26', '2027-02-28', 'vs. 26/02 a 28/02'], // fevereiro menor: termina em 28/02, 3 dias
    ['2027-03-29', '2027-04-04', '2027-02-26', '2027-03-04', 'vs. 26/02 a 04/03'], // semana 29/03–04/04
    ['2027-03-29', '2027-04-25', '2027-02-26', '2027-03-25', 'vs. 26/02 a 25/03'], // "28 dias" começando em 29/03
    ['2026-11-19', '2026-12-16', '2026-10-20', '2026-11-16', 'vs. 20/10 a 16/11'], // "28 dias" → 28 dias (antes 29)
    ['2026-11-10', '2026-11-16', '2026-10-10', '2026-10-16', 'vs. 10/10 a 16/10'], // meio do mês: as mesmas datas, como antes
  ];
  for (const [a, b, ca, cb, curto] of casos) {
    const p = TS.periodosIguais(dia(a), dia(b));
    assert.deepStrictEqual([TS.dayToIso(p.mes.de), TS.dayToIso(p.mes.ate)], [ca, cb], `${a} a ${b}`);
    assert.strictEqual(p.mes.ate - p.mes.de, dia(b) - dia(a), `${a} a ${b}: mesmo número de dias`);
    assert.strictEqual(p.mes.curto, curto);
    assert.strictEqual(p.mes.dica, `comparado com ${ca.split('-').reverse().join('/')} a ${cb.split('-').reverse().join('/')}`);
  }
  // mês inteiro continua contra o mês anterior inteiro (CMP-MES-01)
  const m = TS.periodosIguais(dia('2027-03-01'), dia('2027-03-31'));
  assert.deepStrictEqual([m.mesInteiro, TS.dayToIso(m.mes.de), TS.dayToIso(m.mes.ate)], ['2027-03', '2027-02-01', '2027-02-28']);
  // o ano anterior não muda (364 dias antes)
  const p = TS.periodosIguais(dia('2027-03-29'), dia('2027-03-31'));
  assert.deepStrictEqual([p.ano.de, p.ano.ate], [dia('2027-03-29') - 364, dia('2027-03-31') - 364]);
});

test('CMP-DIAS-01: Resumo com "Mês atual" em andamento → o mesmo número de dias até o último dia do mês anterior', () => {
  const L = [];
  for (let t = Date.parse('2027-01-01'); t <= Date.parse('2027-03-30'); t += 864e5) L.push(venda(isoDe(t), { vu: 100, cupomN: L.length + 1 }));
  const TS = painel(L, { hoje: '2027-03-30' });
  TS.state.page = 'resumo';
  TS.aplicarPreset('mes');
  TS.pages.resumo(TS.h('div'));
  const fat = TS.__herois[0].cols.find((c) => c && c.rot === 'Faturamento');
  const v = variacoes(TS, fat);
  // 01 a 30/03 (30 dias, R$ 3.000) contra 30/01 a 28/02 (30 dias, R$ 3.000): antes 01 a 28/02 (28 dias, +7%)
  assert.strictEqual(v[0].txt, '0% vs. 30/01 a 28/02');
  assert.match(v[0].dica, /30\/01\/2027 a 28\/02\/2027/);
});

// ======================================= CMP-HORA-01 =======================================
/** todo dia 10 cupons de R$ 100, um por hora das 10h às 19h; hoje (sex 20/11/2026, 12h em Brasília) só os das 10h e 11h */
function diasComHora() {
  const L = [];
  for (let t = Date.parse('2025-11-01'); t <= Date.parse('2026-11-20'); t += 864e5) {
    if (isoDe(t) > '2025-11-30' && isoDe(t) < '2026-10-01') continue;
    for (let h = 10; h < 20; h++) {
      if (isoDe(t) === '2026-11-20' && h >= 12) break;
      L.push(venda(isoDe(t), { vu: 100, min: h * 60, cupomN: h }));
    }
  }
  return painel(L, { hoje: '2026-11-20', hora: '15:00' });
}

test('CMP-HORA-01: corte do dia de hoje (função pura) — só com venda de hoje; o dia comparado fica até a mesma hora', () => {
  const TS = diasComHora();
  const hoje = TS.corteHoje(TS.filtrar({ de: dia('2026-11-14'), ate: dia('2026-11-20') }));
  assert.deepStrictEqual({ ...hoje }, { dia: dia('2026-11-20'), min: 660, hhmm: '11:00' });
  assert.strictEqual(TS.corteHoje(TS.filtrar({ de: dia('2026-11-10'), ate: dia('2026-11-16') })), null, 'período sem hoje: dias fechados não mudam');
  const semana = TS.filtrar({ de: dia('2026-11-07'), ate: dia('2026-11-13') });
  const cortado = TS.ateCorte(semana, dia('2026-11-13'), hoje);
  assert.strictEqual(semana.length - cortado.length, 8, 'só o dia 13/11 perde as vendas das 12h às 19h');
  assert.strictEqual(TS.ateCorte(semana, dia('2026-11-13'), null), semana, 'sem corte, nada muda');
  assert.match(TS.dicaCorte(hoje), /até 11:00/);
});

test('CMP-HORA-01: Resumo com "Hoje" compara com a semana passada e o ano anterior só até a hora da última venda de hoje', () => {
  const TS = diasComHora();
  TS.state.page = 'resumo';
  TS.aplicarPreset('hoje');
  TS.pages.resumo(TS.h('div'));
  const cols = TS.__herois[0].cols;
  const fat = variacoes(TS, cols.find((c) => c && c.rot === 'Faturamento'));
  // hoje R$ 200 (2 cupons até 11h) contra sex 13/11 até 11h (R$ 200) e sex 21/11/2025 até 11h (R$ 200) — antes, -80% e -80%
  assert.deepStrictEqual(fat.map((x) => x.txt), ['0% vs. sex 13/11', '0% vs. sex 21/11/25']);
  for (const x of fat) assert.match(x.dica, /até 11:00/, 'o balão diz até que hora');
  const cup = variacoes(TS, cols.find((c) => c && /Atendimentos/.test(c.rot)));
  assert.deepStrictEqual(cup.map((x) => x.txt.split(' ')[0]), ['0%', '0%'], 'cupons também até a mesma hora');
});

test('CMP-HORA-01: Comparativos e o "Dia a dia" comparam o dia de hoje só até a hora da última venda', () => {
  const TS = diasComHora();
  Object.assign(TS.state.f, { de: dia('2026-11-14'), ate: dia('2026-11-20'), preset: 'custom' });
  TS.state.page = 'comparativos';
  TS.state.evoModo = 'dia';
  const raiz = TS.h('div', {});
  TS.pages.comparativos(raiz);
  const fat = variacoes(TS, TS.__herois[0].cols.find((c) => c && c.rot === 'Faturamento'));
  // 14 a 20/11/2026 = 6 × 1.000 + 200; ano (15 a 21/11/2025) e mês (14 a 20/10/2026) com o último dia até 11h = 6.200
  assert.deepStrictEqual(fat.map((x) => x.txt.split(' ')[0]), ['0%', '0%']);
  for (const x of fat) assert.match(x.dica, /até 11:00/);
  // Dia a dia: a linha de hoje contra sex 21/11/2025 até 11h; a de ontem (dia fechado) contra o dia inteiro
  const tds = achar(raiz, (n) => n.tag === 'td' && n.cls && n.cls.has('evd-fat') && n.attrs.title);
  const hoje = tds.find((n) => /21\/11\/25/.test(n.attrs.title)), ontem = tds.find((n) => /20\/11\/25/.test(n.attrs.title));
  assert.ok(hoje && ontem, 'achei as linhas de hoje e de ontem');
  assert.match(hoje.attrs.title, /^(R\$\s?200,00) contra \1 em sex 21\/11\/25 até 11:00/);
  assert.match(ontem.attrs.title, /^(R\$\s?1\.000,00) contra \1 em qui 20\/11\/25 \(/, 'dia fechado: sem corte');
});
