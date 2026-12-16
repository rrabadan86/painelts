'use strict';
/* Revisão das contas de Vendas e Equipe (16/12/2026): cada teste reproduz um erro achado na revisão e confere a correção.
   As telas (core, contas, rules, pages, metadia, extras) rodam no Node (vm) com o desenho em memória de vendas-regras.test.js;
   o servidor (src/indicadores.js, src/metahoje.js, src/redecomp.js) é chamado direto. Nada grava nem sobe servidor. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = path.join(__dirname, '../..');
const JS = path.join(RAIZ, 'public/js');
const ler = (f) => fs.readFileSync(path.join(JS, f), 'utf8');
const CT = require('../../public/js/contas');
const IND = require('../../src/indicadores');
const MH = require('../../src/metahoje');
const RC = require('../../src/redecomp');

// o mesmo desenho em memória (TS.h, TS.card, TS.table…) de vendas-regras.test.js
const srcVR = fs.readFileSync(path.join(__dirname, 'vendas-regras.test.js'), 'utf8');
const ini = srcVR.indexOf('const PECAS = `');
const PECAS = srcVR.slice(ini + 15, srcVR.indexOf('`;', ini));
const LOJA = 'LOJA TESTE';
const DIA = 864e5;
const isoT = (t) => new Date(t).toISOString().slice(0, 10);

const venda = (data, x = {}) => {
  const l = { data, cupom: 1, vendedor: 'ANA', qtd: 1, du: 0, soNumeros: null, qtdCha: 0, min: null, cod: '', vu: 100, descricao: 'Infusor', produto: 'Infusor', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'Acessórios, LOJA', ...x };
  if (x.vt == null) l.vt = (l.vu - (l.du || 0)) * (l.qtd ?? 1);
  return l;
};
/** painel no Node com o relógio parado em `hoje` (UTC) */
function painel(linhas, { hoje = '2026-11-20', hora = '15:00', metas = null } = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  ctx.__hoje = Date.parse(hoje + 'T' + hora + ':00Z');
  vm.runInContext(`var window = globalThis; var location = { pathname: '/', hash: '' };
    Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(__hoje); } static now() { return __hoje; } };`, ctx);
  const run = (f) => vm.runInContext(ler(f), ctx, { filename: f });
  for (const f of ['core.js', 'contas.js', 'rules.js']) run(f);
  vm.runInContext(PECAS, ctx);
  for (const f of ['grupoprod.js', 'pages.js', 'metadia.js', 'extras.js']) run(f);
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
    globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });`, ctx);
  return vm.runInContext('TS', ctx);
}
const diaDe = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / DIA);

// ---------------------------------------------------------------------------------------------------------------
test('META-PISO-01: dia só com resgate a R$ 0,01 não conta no piso de quem divide a meta (tela)', () => {
  const L = [];
  for (let d = 1; d <= 20; d++) L.push(venda(`2026-10-${String(d).padStart(2, '0')}`, { cupomN: d, vendedor: 'ANA', vu: 1000 }));
  L.push(venda('2026-10-05', { cupomN: 100, vendedor: 'BIA', vu: 500 }));
  for (const d of ['06', '07', '08']) L.push(venda(`2026-10-${d}`, { cupomN: 100 + +d, vendedor: 'BIA', vu: 0.01, descricao: 'Sunny Peach 50G Fidelidade', grupoC: 'FIDELIDADE', grupo: 'FIDELIDADE', cat: 'FIDELIDADE' }));
  L.push(venda('2026-10-09', { cupomN: 120, vendedor: 'BIA', vu: 15, descricao: 'Taxa de Serviço', grupoC: 'ESPAÇO GOURMET', grupo: 'ESPAÇO GOURMET', cat: 'x' }));
  const TS = painel(L, { metas: [{ id: 'l1', nomesVenda: [LOJA], padrao: 20000 }] });
  const idx = TS.filtrar({ de: diaDe('2026-10-01'), ate: diaDe('2026-10-31') });
  const r = TS.rules.comissionamento({ base: idx, baseSemVend: idx, metaLoja: 20000, vendBonus: '', ym: '2026-10' });
  const bia = r.rows.find((x) => x.vendedor === 'BIA');
  assert.equal(bia.diasVenda, 1, 'BIA só vendeu de verdade em 1 dia');
  assert.equal(bia.divide, false);
  assert.equal(r.qtdVend, 1);
  assert.equal(Math.round(r.rows.find((x) => x.vendedor === 'ANA').metaInd), 20000);
});

test('META-PISO-01: dia só com resgate a R$ 0,01 não conta no piso do alerta "abaixo da meta individual" (servidor)', () => {
  const v = (data, vt, vendedor, x = {}) => ({ data, cupom: 1, vendedor, descricao: 'Infusor', vu: vt, vt, qtd: 1, grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'x', ...x });
  const vendas = [];
  for (const ym of ['2026-08', '2026-09', '2026-10']) {
    for (let d = 1; d <= CT.diasNoMes(ym); d++) vendas.push(v(`${ym}-${String(d).padStart(2, '0')}`, 800, 'ANA'));
    vendas.push(v(`${ym}-05`, 100, 'BIA'));
    for (const d of ['06', '07', '08']) vendas.push(v(`${ym}-${d}`, 0.01, 'BIA', { descricao: 'Brinde', grupoC: 'FIDELIDADE', grupo: 'FIDELIDADE' }));
  }
  vendas.push(v('2026-11-10', 1, 'ANA'));
  const al = IND.alertas({ loja: { meta: 30000, regras: { semMeta: [] } }, vendas, hoje: '2026-11-11' }).filter((a) => a.tipo === 'vendedor').map((a) => a.texto);
  // BIA não divide a meta (1 dia de venda de verdade): ANA fica com a meta inteira (30.000) e vende ~24.800
  assert.ok(al.some((t) => t.startsWith('ANA ')), 'ANA abaixo da meta individual inteira: ' + JSON.stringify(al));
});

test('META-FERIAS-02: alerta do servidor conta quem tem férias no mês na divisão da meta, como a tela (META-04)', () => {
  const v = (data, vt, vendedor) => ({ data, cupom: 1, vendedor, descricao: 'Infusor', vu: vt, vt, qtd: 1, grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'x' });
  const vendas = [], ferias = [];
  for (const ym of ['2026-08', '2026-09', '2026-10']) {
    const n = CT.diasNoMes(ym);
    for (let d = 1; d <= n; d++) vendas.push(v(`${ym}-${String(d).padStart(2, '0')}`, 950, 'ANA'));
    for (let d = n - 2; d <= n; d++) vendas.push(v(`${ym}-${String(d).padStart(2, '0')}`, 800, 'BIA'));
    ferias.push({ vendedor: 'BIA', de: `${ym}-01`, ate: `${ym}-${String(n - 3).padStart(2, '0')}` });
  }
  vendas.push(v('2026-11-10', 1, 'ANA'));
  const al = IND.alertas({ loja: { meta: 30000, ferias, regras: { semMeta: [] } }, vendas, hoje: '2026-11-11' }).filter((a) => a.tipo === 'vendedor');
  assert.deepEqual(al, [], 'BIA divide (férias) com meta proporcional e bate; ANA bate a meta dela');
});

test('REDE-03: "Sua loja × rede" tira o dia de hoje em andamento do corte (ritmo e crescimento)', () => {
  const vendas = (hojeParcial) => {
    const out = [];
    for (let t = Date.parse('2025-10-01'); t <= Date.parse('2026-11-16'); t += DIA) {
      const d = isoT(t), vt = d === '2026-11-16' ? hojeParcial : 1000;
      out.push({ data: d, cupom: 1, descricao: 'Infusor', vu: vt, vt, qtd: 1, grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'x' });
    }
    return out;
  };
  const mk = (id, hp) => ({ id, loja: { id, metas: { '2026-11': 30000 } }, vendas: vendas(hp) });
  const r = IND.rede(['a', 'b', 'c', 'd'].map((id) => mk(id, 100)), '2026-11', 'a', 4, { de: '2026-11-01', ate: '2026-11-16' }, '2026-11-16');
  const k = (x) => r.indicadores.find((i) => i.k === x).minha;
  assert.equal(r.ate, '2026-11-15', 'corte no último dia completo');
  assert.ok(Math.abs(k('cresc')) < 1e-9, 'vendas iguais às do ano anterior: crescimento 0, não ' + k('cresc'));
  assert.ok(Math.abs(k('pctMeta') - 1) < 0.01, 'R$ 1.000/dia × 30 = meta: ritmo 100%, não ' + k('pctMeta'));
});

test('REDE-03: ritmo da meta é do mês do período (projeção enquanto o mês não acabou), com qualquer período', () => {
  const vendas = [];
  for (let t = Date.parse('2025-09-01'); t <= Date.parse('2026-11-15'); t += DIA) vendas.push({ data: isoT(t), cupom: 1, descricao: 'Infusor', vu: 1000, vt: 1000, qtd: 1, grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'x' });
  const partes = ['a', 'b', 'c', 'd'].map((id) => ({ id, loja: { id, metas: { '2026-11': 30000 } }, vendas }));
  const k = (per, hoje) => IND.rede(partes, '2026-11', 'a', 4, per, hoje).indicadores.find((x) => x.k === 'pctMeta').minha;
  for (const [nome, per] of [['Mês atual', { de: '2026-11-01', ate: '2026-11-15' }], ['Semana anterior', { de: '2026-11-09', ate: '2026-11-15' }], ['Ontem', { de: '2026-11-15', ate: '2026-11-15' }]]) {
    const x = k(per, '2026-11-16');
    assert.ok(Math.abs(x - 1) < 0.01, `${nome}: ritmo ${x}`);
  }
  // "Hoje" (o período é só o dia em andamento): a projeção usa os dias completos até ontem
  assert.ok(Math.abs(k({ de: '2026-11-15', ate: '2026-11-15' }, '2026-11-15') - 1) < 0.01);
  // mês que acabou: vendas da meta do mês ÷ meta
  const out = IND.rede(partes, '2026-10', 'a', 4, null, '2026-11-16').indicadores.find((x) => x.k === 'pctMeta');
  assert.equal(out, undefined, 'outubro sem meta: sem ritmo');
});

test('PROJ-INI-01: projeção de uma loja com "Todas as lojas" começa na 1ª venda da loja, não do pacote', () => {
  const L = [];
  for (let t = Date.parse('2026-01-01'); t <= Date.parse('2026-11-19'); t += DIA) L.push(venda(isoT(t), { loja: 'VELHA', vu: 1000 }));
  for (let t = Date.parse('2026-11-10'); t <= Date.parse('2026-11-19'); t += DIA) L.push(venda(isoT(t), { loja: 'NOVA', vu: 1000 }));
  const TS = painel(L, { metas: [{ id: 'v', nomesVenda: ['VELHA'], padrao: 30000 }, { id: 'n', nomesVenda: ['NOVA'], padrao: 30000 }] });
  TS.state.loja = 'todas';
  const P = TS.projecaoMes('2026-11', { base: 'loja', lojaId: 'n' });
  assert.equal(P.metodo, 'simples', 'loja com 10 dias de venda: média simples');
  assert.equal(Math.round(P.proj), 21000, 'igual ao servidor (IND.projecaoMes): 10.000 + 11 × 1.000');
  const S = IND.projecaoMes({ loja: { id: 'n' }, vendas: L.filter((l) => l.loja === 'NOVA'), ym: '2026-11', ate: '2026-11-19', base: 'loja' });
  assert.equal(Math.round(S.proj), Math.round(P.proj));
});

test('META-DIA-02: com a atualização atrasada, "faltam R$ X/dia" conta os dias a partir de hoje (igual à Meta de hoje)', () => {
  const L = [];
  for (let t = Date.parse('2026-08-01'); t <= Date.parse('2026-11-16'); t += DIA) L.push(venda(isoT(t), { vu: 1000 }));
  const TS = painel(L, { hoje: '2026-11-20', metas: [{ id: 'l1', nomesVenda: [LOJA], padrao: 40000 }] });
  const idx = TS.filtrar({ de: diaDe('2026-11-01'), ate: diaDe('2026-11-30') });
  const valor = TS.rules.vendasMeta(idx);
  const p = TS.projecao(valor, 40000, '2026-11', { base: 'meta' });
  assert.equal(p.restantes, 11, 'de 20/11 (hoje) a 30/11');
  assert.equal(Math.round(p.porDia), Math.round((40000 - 16000) / 11));
});

test('META-FECHADA-02: dia marcado fechado em que a loja vendeu entra nos dias que faltam (/api/meta-hoje)', () => {
  const loja = { id: 'l', metas: { '2026-12': 31000 }, operacao: { funcionamento: { dom: { fechado: true } } } };
  const v = (data, vt) => ({ data, cupom: 1, vendedor: 'ANA', descricao: 'Infusor', vu: vt, vt, qtd: 1, grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'x' });
  const vendas = [];
  for (let d = 1; d <= 12; d++) vendas.push(v(`2026-12-${String(d).padStart(2, '0')}`, 1000));
  vendas.push(v('2026-12-13', 200)); // domingo 13/12: abriu e vendeu
  const r = MH.calcular({ loja, vendas, hoje: '2026-12-13' });
  assert.equal(r.fechadaHoje, false);
  assert.equal(r.falta, 19000);
  // 13/12 (hoje, abriu) + os dias abertos de 14 a 31/12 (sem domingos 20 e 27; 25/12 fechado) = 16
  assert.equal(r.restam, 16);
  assert.equal(r.metaHoje, 19000 / 16);
  // sem venda no domingo: fechada, hoje fora dos dias que faltam (META-FECHADA-01 continua)
  const f = MH.calcular({ loja, vendas: vendas.slice(0, -1), hoje: '2026-12-13' });
  assert.equal(f.fechadaHoje, true);
  assert.equal(f.restam, 15);
});

test('META-BASE-01: item a R$ 0,01 de grupo da meta fica fora das vendas da meta em todas as contas', () => {
  const L = [];
  for (let t = Date.parse('2026-08-01'); t <= Date.parse('2026-11-19'); t += DIA) {
    L.push(venda(isoT(t), { vu: 1000 }));
    L.push(venda(isoT(t), { vu: 0.01, descricao: 'Infusor Brinde' })); // ACESSÓRIOS a R$ 0,01 (brinde)
  }
  const TS = painel(L, { metas: [{ id: 'l1', nomesVenda: [LOJA], padrao: 30000 }] });
  const idxOut = TS.filtrar({ de: diaDe('2026-10-01'), ate: diaDe('2026-10-31') });
  const oficial = CT.resumo(L.filter((l) => l.data.startsWith('2026-10'))).vendasMeta;
  assert.equal(oficial, 31000);
  assert.equal(TS.rules.vendasMeta(idxOut), oficial);
  assert.equal(TS.fatMesInteiro('2026-10', { base: 'meta' }), oficial, 'fatMesInteiro');
  const P = TS.projecaoMes('2026-11', { base: 'meta' });
  assert.equal(P.realizado, 19000, 'projeção: só R$ 1.000 por dia');
  assert.ok(TS.rules.naMeta(L.findIndex((l) => l.vu === 1000)) && !TS.rules.naMeta(1));
  assert.equal(CT.valorMeta(L[1]), 0);
  assert.equal(CT.valorMeta(L[0]), 1000);
  assert.ok(!/I\.arom\.has\(g\) \|\| I\.puro\.has\(g\) \|\| I\.acess\.has\(g\)\) \? db\.vt/.test(ler('extras.js')), 'extras.js sem lista de grupos própria');
  assert.ok(!/I\.arom\.has\(g\) \|\| I\.puro\.has\(g\) \|\| I\.acess\.has\(g\)/.test(ler('clientes.js')), 'clientes.js sem lista de grupos própria');
});

test('META-ESP-01: marca do esperado = dias de loja aberta completos ÷ dias de loja aberta do mês (uma definição)', () => {
  // novembro/2026 com domingo fechado: 1, 8, 15, 22 e 29 → 25 dias abertos; até 19/11, 16 completos
  const domFechado = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay() !== 0;
  assert.deepEqual(CT.marcaEsperado({ ym: '2026-11', ate: '2026-11-19', aberto: domFechado }), { abertos: 25, passados: 16, esperado: 16 / 25 });
  assert.equal(CT.marcaEsperado({ ym: '2026-11', ate: null }).esperado, 0);
  const L = [];
  for (let t = Date.parse('2026-08-01'); t <= Date.parse('2026-11-20'); t += DIA) if (domFechado(isoT(t))) L.push(venda(isoT(t), { vu: 1000 }));
  const metas = [{ id: 'l1', nomesVenda: [LOJA], padrao: 30000, operacao: { funcionamento: { dom: { fechado: true } } } }];
  const TS = painel(L, { hoje: '2026-11-20', metas });
  const idx = TS.filtrar({ de: diaDe('2026-11-01'), ate: diaDe('2026-11-20') });
  const p = TS.projecao(TS.rules.vendasMeta(idx), 30000, '2026-11', { base: 'meta' });
  assert.equal(p.esperado, 16 / 25, 'Comissionamento e Minha comissão (TS.projecao)');
  assert.equal(TS.metaMes('2026-11').esperado, 16 / 25, 'Evolução mensal e Metas (TS.metaMes)');
  // as telas leem a marca da conta única (nenhuma faz dias corridos ÷ dias do mês)
  assert.ok(!/pEsp\.d \/ pEsp\.n/.test(ler('pages.js') + ler('extras.js')));
});

test('MIX-CLASSE-01: envasado puro é PURO na comissão e no mix; o mix por vendedor fecha 100% (tela)', () => {
  assert.equal(CT.classeMeta('CHÁS ENVASADOS', 'Chás Envasados Puros, Chás Puros, LOJA'), 'puro');
  assert.equal(CT.classeMeta('CHÁS ENVASADOS', 'Chás Envasados Aromatizados, Chás, Rooibos e Infusões Aromatizados, LOJA'), 'arom');
  assert.equal(CT.classeMeta('CHÁS ENVASADOS', 'x'), 'arom');
  assert.equal(CT.classeMeta('CHÁS ENVASADOS PUROS', 'Chás Envasados Puros, Chás Puros, LOJA'), 'puro');
  assert.equal(CT.classeMeta('CHÁ AROMATIZADO', 'Chás Envasados Puros, LOJA'), 'arom', 'só o envasado olha a categoria');
  assert.equal(CT.classeMeta('COSMÉTICOS', 'COSMÉTICOS, LOJA'), 'acess');
  assert.equal(CT.classeMeta('CHÁS ENVASADOS', CT.EG), null);
  const L = [
    venda('2026-11-10', { cupomN: 1, vu: 100, descricao: 'Kit Natal', grupo: 'CHÁS ENVASADOS', grupoC: 'CHÁS ENVASADOS', cat: 'Chás Envasados Aromatizados, Chás, Rooibos e Infusões Aromatizados, LOJA' }),
    venda('2026-11-10', { cupomN: 2, vu: 100, descricao: 'Sabonete', grupo: 'COSMÉTICOS', grupoC: 'COSMÉTICOS', cat: 'COSMÉTICOS, LOJA' }),
    venda('2026-11-10', { cupomN: 3, vu: 100, descricao: 'Sencha', grupo: 'CHÁ VERDE PURO', grupoC: 'CHÁ PURO', cat: 'Chás Puros, Chás, Rooibos e Infusões Puros, LOJA' }),
    venda('2026-11-10', { cupomN: 4, vu: 100, descricao: 'Miracle Matcha', grupo: 'CHÁS ENVASADOS', grupoC: 'CHÁS ENVASADOS', cat: 'Chás Envasados Puros, Chás Puros, LOJA' }),
  ];
  const TS = painel(L);
  const idx = TS.filtrar({});
  const mx = TS.rules.mix(idx), mp = TS.rules.mixPct(idx);
  assert.deepEqual([mx.arom, mx.puro, mx.acess], [100, 200, 100], 'comissão: Miracle Matcha em puro');
  assert.deepEqual([mp.arom, mp.puro, mp.acess], [0.25, 0.5, 0.25], 'mix: as mesmas classes');
  assert.equal(mp.arom + mp.puro + mp.acess, 1);
  const r = TS.rules.comissionamento({ base: idx, baseSemVend: idx, metaLoja: 1000, vendBonus: '', ym: '2026-11' });
  assert.equal(r.rows[0].puro, 200);
});

test('MIX-CLASSE-01: a média da franquia (src/redecomp.js) usa a mesma classe e fecha 100%', () => {
  const dia = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / DIA);
  const v = (vend, vt, grupoC, cat) => ({ data: '2026-11-02', cupom: 1, vendedor: vend, vt, vu: vt, qtd: 1, grupoC, grupo: grupoC, cat });
  const partes = [1, 2, 3, 4].map((n) => ({ id: 'l' + n, vendas: [
    v('ANA', 100, 'CHÁS ENVASADOS', 'Chás Envasados Puros, Chás Puros, LOJA'),
    v('ANA', 100, 'CHÁS ENVASADOS', 'Chás Envasados Aromatizados, Chás, Rooibos e Infusões Aromatizados, LOJA'),
    v('ANA', 100, 'COSMÉTICOS', 'COSMÉTICOS, LOJA'),
    v('ANA', 100, 'CHÁ PURO', 'Chás Puros, Chás, Rooibos e Infusões Puros, LOJA'),
  ] }));
  const r = RC.comparativos(partes, dia('2026-11-01'), dia('2026-11-30'), 'dia');
  assert.deepEqual(r.mix, { arom: 0.25, puro: 0.5, acess: 0.25 });
});
