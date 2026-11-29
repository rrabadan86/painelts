'use strict';
/* Etapa 5 dos testes que faltavam: escala (ESC-*), banco de horas (BANCO-09), clientes e WhatsApp manual (CLI-*),
   qualidade do cadastro (QUAL-CAD-05) e o achado E-22/E-26.
   - Escala: core.js, feriados.js e mapa.js rodam no Node (vm), com as peças de tela trocadas por um desenho em memória e o
     relógio parado (mesmo jeito de escala-regras.test.js, copiado aqui, sem importar de lá).
   - Banco de horas: bancohoras.js num contexto próprio, com a loja e o "hoje" do teste.
   - Clientes: sobe o painel de verdade numa pasta temporária (cadastro de clientes de mentira numa planilha), sem coletor e
     sem o serviço do WhatsApp — nada é enviado; tudo é apagado no fim. CPFs e celulares são de mentira. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawn } = require('child_process');

const RAIZ = path.join(__dirname, '../..');
const JS = path.join(RAIZ, 'public/js');

// ======================================================================================================================
// Escala no Node (vm)
// ======================================================================================================================
const PECAS = `
class N {
  constructor(tag, attrs, kids) { this.tag = tag; this.attrs = attrs || {}; this.kids = []; this.isConnected = true; this.value = this.attrs.value ?? '';
    this.style = {}; this.dataset = {}; this.classList = { toggle() {}, add() {}, remove() {}, contains() { return false; } }; this.append(...kids); }
  append(...k) { for (const x of k.flat(Infinity)) if (x != null && x !== false) this.kids.push(x); }
  replaceChildren(...k) { this.kids = []; this.append(...k); }
  remove() {} after() {} addEventListener() {} setAttribute() {} replaceWith() {} querySelector() { return null; }
  get textContent() { return this.kids.map((k) => (k && typeof k === 'object' && 'kids' in k ? k.textContent : String(k))).join(''); }
  set textContent(v) { this.kids = [String(v)]; }
}
TS.h = (tag, attrs, ...kids) => new N(tag, attrs, kids);
TS.card = (titulo, sub, ...k) => new N('card', { titulo, sub }, k);
TS.cardWithTools = TS.card;
TS.table = (o) => new N('table', { o }, []);
for (const k of ['heroi', 'seg', 'segFolha', 'dica', 'chart', 'empty', 'linhasNum', 'subEstoque', 'subGrupo', 'etqPrazo']) TS[k] = (...a) => new N(k, { a }, []);
TS.ativoVisivel = (x) => x; TS.aoConfirmar = () => {};
TS.ehCelular = () => false; TS.teclado = () => {}; TS.render = () => {}; TS.periodoTexto = () => '';
TS.pages = {};
TS.MESES_LONGOS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
TS.eu = { perfil: 'admin', pode: { configurar: true } };
`;
function painel(hoje = '2026-09-10T15:00:00Z') {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  ctx.__hoje = Date.parse(hoje);
  vm.runInContext(`var window = globalThis; var location = { pathname: '/', hash: '' };
    Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(__hoje); } static now() { return __hoje; } };`, ctx);
  const run = (f) => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), ctx, { filename: f });
  run('core.js');
  vm.runInContext(PECAS, ctx);
  run('feriados.js');
  run('mapa.js');
  const TS = vm.runInContext('TS', ctx);
  TS.carregar = (cupons, cfg) => {
    const dict = { loja: ['L'], vendedor: ['ANA'], descricao: ['X'], produto: ['X'], grupo: ['ACESSÓRIOS'], grupoC: ['ACESSÓRIOS'], cat: ['Acessórios, LOJA'], cod: [''] };
    const v = { data: [], cupom: [], min: [], qtd: [], soNumeros: [], qtdCha: [], vu: [], du: [], vt: [], loja: [], vendedor: [], cod: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [] };
    cupons.forEach(([data, min], k) => {
      v.data.push(data); v.cupom.push(k + 1); v.min.push(min); v.qtd.push(1); v.soNumeros.push(null); v.qtdCha.push(0); v.vu.push(10); v.du.push(0); v.vt.push(10);
      for (const c of ['loja', 'vendedor', 'cod', 'descricao', 'produto', 'grupo', 'grupoC', 'cat']) v[c].push(0);
    });
    ctx.__raw = JSON.stringify({ vendas: v, dict, metas: [cfg] });
    vm.runInContext(`TS.db = TS.decode(JSON.parse(__raw)); TS.state.loja = ${JSON.stringify(cfg.id)}; TS.state.mapaOp = null; TS.state.escAj = null;`, ctx);
  };
  return TS;
}
function achar(no, ok, out = []) {
  if (!no || typeof no !== 'object' || !('kids' in no)) return out;
  if (ok(no)) out.push(no);
  for (const k of no.kids) achar(k, ok, out);
  return out;
}
const js = (x) => JSON.parse(JSON.stringify(x));
const desenhar = (TS, aba, ym = '2026-09') => { TS.state.mapaAba = aba; TS.state.escMesYm = ym; const raiz = TS.h('div'); TS.pages.mapa(raiz); return raiz; };
const hm = (s) => +s.slice(0, 2) * 60 + +s.slice(3, 5);
const H = (abre, fecha) => ({ abre, fecha, fechado: false });
const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
const func = (abre = '10:00', fecha = '18:00') => Object.fromEntries(DIAS.map((d) => [d, H(abre, fecha)]));
const needDe = (f, n = 1) => DIAS.map((d) => Array.from({ length: 24 }, (_, hr) => (f[d].fechado || hr * 60 + 60 <= hm(f[d].abre) || hr * 60 >= hm(f[d].fecha) ? 0 : n)));
const P = (nome, x = {}) => ({ nome, folga: 'auto', folga2: 'auto', turno: 'tanto', ...x });
const isoAdd = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const vendasCalmas = (de = '2026-08-03', ate = '2026-08-30') => { const out = []; for (let d = de; d <= ate; d = isoAdd(d, 1)) out.push([d, 14 * 60]); return out; };
const loja = (op, x = {}) => ({ id: 'l1', nome: 'Loja', nomesVenda: ['L'], operacao: op, ...x });
const equipe3 = (x = {}) => ({ funcionarios: 3, cargaSemanal: 44, escala: '6x1', intervalo: 60, capacidade: 4, pessoas: [{ nome: 'ANA' }, { nome: 'BIA' }, { nome: 'CAU' }], ...x });
const turnosDe = (r, iso) => r.turnos.filter((t) => t.iso === iso);
const alertasMes = (raiz) => achar(raiz, (n) => n.tag === 'div' && n.attrs.class === 'notice' && /Atenção/.test(n.textContent)).map((n) => n.textContent).join(' ');

test('ESC-02: escala livre — quem abre entra na hora exata da abertura e quem fecha sai no fechamento (09:40, 21:50)', () => {
  const TS = painel();
  const f = func('09:40', '21:50');
  for (const n of [2, 3, 4]) {
    const es = js(TS._escala.montarEscala(needDe(f), { funcionamento: f, equipe: { funcionarios: n, cargaSemanal: 44, escala: '6x1', intervalo: 60, capacidade: 4 } }, n));
    for (let wd = 0; wd < 7; wd++) {
      const t = es.pessoas.map((p) => p[wd]).filter(Boolean);
      assert.ok(t.length, `${n} pessoas, dia ${wd}: alguém trabalha`);
      if (t.length < 2) continue; // uma pessoa só no dia (a outra de folga): não dá para abrir e fechar
      assert.strictEqual(Math.min(...t.map((x) => x.ini)), hm('09:40'), `${n} pessoas, dia ${wd}: alguém abre às 09:40`);
      assert.strictEqual(Math.max(...t.map((x) => x.fim)), hm('21:50'), `${n} pessoas, dia ${wd}: alguém fecha às 21:50`);
      assert.ok(t.every((x) => x.ini >= hm('09:40') && x.fim <= hm('21:50')), 'ninguém fora do horário da loja');
    }
  }
});

test('ESC-11: folgas de domingo giram igualmente (de 4 a 8 pessoas, 1 folga por domingo): cada um folga 1 vez no ciclo', () => {
  const TS = painel();
  const f = func();
  for (let n = 4; n <= 8; n++) {
    const r = js(TS._escala.montarRodizio(needDe(f, n - 1), { funcionamento: f, equipe: { funcionarios: n, cargaSemanal: 44, escala: '6x1', intervalo: 60, capacidade: 4, modelo: 'rodizio', maxFolgaDia: 1 } }, Array.from({ length: n }, (_, i) => P('P' + i))));
    const domingos = Array.from({ length: n }, (_, i) => r.semanas.filter((s) => !s.turnosP[i][6]).length);
    assert.strictEqual(r.L, n, `${n} pessoas: ciclo de ${n} semanas`);
    assert.deepStrictEqual(domingos, Array(n).fill(1), `${n} pessoas: um domingo de folga para cada`);
  }
});

test('ESC-11: com 9 ou mais pessoas e 1 folga por domingo, todo mundo folga algum domingo no ciclo', () => {
  const TS = painel();
  const f = func();
  const n = 9;
  const r = js(TS._escala.montarRodizio(needDe(f, n - 1), { funcionamento: f, equipe: { funcionarios: n, cargaSemanal: 44, escala: '6x1', intervalo: 60, capacidade: 4, modelo: 'rodizio', maxFolgaDia: 1 } }, Array.from({ length: n }, (_, i) => P('P' + i))));
  const domingos = Array.from({ length: n }, (_, i) => r.semanas.filter((s) => !s.turnosP[i][6]).length);
  assert.ok(domingos.every((x) => x >= 1), `domingos de folga por pessoa: ${domingos}`);
});

test('ESC-12: semana Dom–Sáb (o padrão) — quem folga no domingo folga na segunda da mesma semana ("Folga (após domingo)")', () => {
  const TS = painel();
  const f = func();
  for (const [esc, n] of [['6x1', 4], ['6x1', 5], ['5x2', 4]]) {
    const r = js(TS._escala.montarRodizio(needDe(f), { funcionamento: f, equipe: { funcionarios: n, cargaSemanal: 44, escala: esc, intervalo: 60, capacidade: 4, modelo: 'rodizio' } }, Array.from({ length: n }, (_, i) => P('P' + i))));
    let vistos = 0;
    r.semanas.forEach((s, w) => s.turnosP.forEach((p, i) => {
      if (p[6]) return;
      vistos++;
      assert.strictEqual(s.motivos[i][6], 'Folga (rodízio)', `${esc}/${n}, semana ${w + 1}, P${i}`);
      assert.strictEqual(p[0], null, `${esc}/${n}, semana ${w + 1}: P${i} folga na segunda da mesma semana`);
      assert.strictEqual(s.motivos[i][0], 'Folga (após domingo)');
    }));
    assert.ok(vistos >= r.L, `${esc}/${n}: cada semana tem folga de domingo`);
  }
});

test('ESC-19: férias aparecem na escala do mês ("Férias", sem clique) e a pessoa não tem turno — o nome vale sem diferença de maiúsculas', () => {
  const TS = painel();
  TS.carregar(vendasCalmas(), loja({ funcionamento: func(), equipe: equipe3() }, { ferias: [{ vendedor: ' Ana ', de: '2026-09-14', ate: '2026-09-18' }] }));
  const out = js(TS.escalaTurnos('2026-09-01', '2026-09-30'));
  for (let d = '2026-09-14'; d <= '2026-09-18'; d = isoAdd(d, 1)) assert.ok(!turnosDe(out, d).some((t) => t.nome === 'ANA'), `ANA sem turno em ${d}`);
  assert.ok(out.turnos.some((t) => t.nome === 'ANA' && t.iso > '2026-09-18'), 'depois das férias, volta');
  const raiz = desenhar(TS, 'escala');
  const cel = achar(raiz, (n) => n.tag === 'td' && /^ferias\b/.test(n.attrs.class || ''));
  assert.strictEqual(cel.length, 5, '5 dias de férias de ANA');
  assert.ok(cel.every((c) => c.textContent === 'Férias' && !c.attrs.onclick), 'mostra "Férias" e o dia fica travado (sem abrir o ajuste)');
});

test('ESC-21: ajuste manual trava a escolha da pessoa e refaz o turno das colegas no dia', () => {
  const TS = painel();
  const f = func('10:00', '22:00');
  const base = () => { TS.carregar(vendasCalmas(), loja({ funcionamento: f, equipe: equipe3() }, { escalaAjustes: aj })); return js(TS.escalaTurnos('2026-09-01', '2026-09-30')); };
  let aj = {};
  const antes = base();
  const dia = antes.turnos.filter((t) => t.nome === 'ANA')[3].iso; // um dia em que ANA trabalha
  aj = { '2026-09': { [dia]: { ANA: { tipo: 'trab', ini: '12:00', fim: '18:00' } } } };
  const depois = base();
  const ana = turnosDe(depois, dia).find((t) => t.nome === 'ANA');
  assert.deepStrictEqual([ana.ini, ana.fim], [hm('12:00'), hm('18:00')], 'o horário digitado vale');
  const outras = turnosDe(depois, dia).filter((t) => t.nome !== 'ANA');
  assert.ok(outras.length, 'as colegas continuam no dia');
  assert.strictEqual(Math.min(...turnosDe(depois, dia).map((t) => t.ini)), hm('10:00'), 'alguém ainda abre');
  assert.strictEqual(Math.max(...turnosDe(depois, dia).map((t) => t.fim)), hm('22:00'), 'alguém ainda fecha');
  // folga pelo ajuste: ANA sai do dia
  aj = { '2026-09': { [dia]: { ANA: { tipo: 'folga' } } } };
  assert.ok(!turnosDe(base(), dia).some((t) => t.nome === 'ANA'));
});

test('ESC-21: ajuste manual não passa por cima das férias', () => {
  const TS = painel();
  TS.carregar(vendasCalmas(), loja({ funcionamento: func(), equipe: equipe3() }, {
    ferias: [{ vendedor: 'ANA', de: '2026-09-14', ate: '2026-09-18' }], escalaAjustes: { '2026-09': { '2026-09-15': { ANA: { tipo: 'trab', ini: '10:00', fim: '16:00' } } } } }));
  assert.ok(!turnosDe(js(TS.escalaTurnos('2026-09-01', '2026-09-30')), '2026-09-15').some((t) => t.nome === 'ANA'), 'ANA de férias não trabalha');
});

test('ESC-21: ajuste manual não põe ninguém para trabalhar em dia fechado', () => {
  const TS = painel();
  const f = func(); f.qua = { abre: '10:00', fecha: '18:00', fechado: true };
  TS.carregar(vendasCalmas(), loja({ funcionamento: f, equipe: equipe3() }, { escalaAjustes: { '2026-09': { '2026-09-16': { BIA: { tipo: 'trab', ini: '10:00', fim: '16:00' } } } } }));
  assert.deepStrictEqual(turnosDe(js(TS.escalaTurnos('2026-09-01', '2026-09-30')), '2026-09-16'), []);
});

test('ESC-27: alerta do dia — menos gente que o mínimo do dia aparece em "Atenção" (com a marca de férias quando é o motivo)', () => {
  const TS = painel();
  TS.carregar(vendasCalmas(), loja({ funcionamento: func(), equipe: equipe3({ minimoDia: { qua: 3 } }) }, { ferias: [{ vendedor: 'BIA', de: '2026-09-09', ate: '2026-09-09' }] }));
  const txt = alertasMes(desenhar(TS, 'escala'));
  assert.match(txt, /09\/09: [0-2] pessoa\(s\) na loja, mínimo 3 \(férias\)/, 'quarta 09/09 com BIA de férias');
  // sem mínimo maior que 1 e sem férias, nenhum alerta
  const TS2 = painel();
  TS2.carregar(vendasCalmas(), loja({ funcionamento: func(), equipe: equipe3() }));
  assert.strictEqual(alertasMes(desenhar(TS2, 'escala')), '');
});

test('ESC-27: feriado fechado com alguém de férias não dá alerta falso de "0 pessoas"', () => {
  const TS = painel();
  TS.carregar(vendasCalmas(), loja({ funcionamento: func(), equipe: equipe3() }, {
    feriadosLocais: [{ data: '2026-09-16', nome: 'Padroeira', anual: true }], feriadosHorario: { '2026-09-16': { fechado: true } }, ferias: [{ vendedor: 'ANA', de: '2026-09-14', ate: '2026-09-18' }] }));
  assert.doesNotMatch(alertasMes(desenhar(TS, 'escala')), /16\/09/);
});

test('E-22: feriado que abre num dia normalmente fechado tem gente escalada ou alerta', () => {
  const TS = painel();
  const f = func(); f.dom = { abre: '10:00', fecha: '18:00', fechado: true };
  TS.carregar(vendasCalmas(), loja({ funcionamento: f, equipe: equipe3() }, {
    feriadosLocais: [{ data: '2026-09-20', nome: 'Festa da cidade', anual: true }], feriadosHorario: { '2026-09-20': { abre: '12:00', fecha: '18:00', fechado: false } } }));
  const escalados = turnosDe(js(TS.escalaTurnos('2026-09-01', '2026-09-30')), '2026-09-20').length;
  const alerta = /20\/09/.test(alertasMes(desenhar(TS, 'escala')));
  assert.ok(escalados > 0 || alerta, 'loja aberta no feriado sem ninguém e sem aviso');
});

// ======================================================================================================================
// BANCO-09: aviso do Início
// ======================================================================================================================
function banco({ perfil = 'admin', telas = [], hoje = '2027-06-01', lanc = [] } = {}) {
  const TS = { eu: { perfil, telas }, state: { loja: 'l1' }, hojeSP: () => hoje };
  TS.db = { metas: [{ id: 'l1', operacao: { equipe: { escala: '6x1', cargaSemanal: 44 } }, bancoHoras: { prazo: 6, lanc } }] };
  const ctx = vm.createContext({ TS, console });
  vm.runInContext(fs.readFileSync(path.join(JS, 'bancohoras.js'), 'utf8'), ctx, { filename: 'bancohoras.js' });
  const lista = [];
  TS.bancoHoras.avisos(lista);
  return js(lista);
}
test('BANCO-09: aviso do Início — crédito que passou do prazo ("dê a folga ou pague") e crédito que chega ao prazo em 30 dias; dívida não avisa', () => {
  const lanc = [
    { id: 'a', nome: 'ANA', data: '2026-11-20', min: 720, motivo: 'feriado' },   // prazo 20/05/2027: passou
    { id: 'b', nome: 'BIA', data: '2026-12-15', min: 360, motivo: 'feriado' },   // prazo 15/06/2027: em 30 dias
    { id: 'c', nome: 'CAU', data: '2027-03-01', min: 120, motivo: 'feriado' },   // prazo 01/09/2027: longe
    { id: 'd', nome: 'DANI', data: '2026-11-01', min: -480, motivo: 'devendo' }, // hora devida: vence e some, sem aviso
  ];
  const l = banco({ lanc });
  const atr = l.find((x) => x.id === 'bh-prazo'), perto = l.find((x) => x.id === 'bh-perto');
  assert.ok(atr && atr.nivel === 'warn' && /1 pessoa com crédito que passou do prazo de 6 meses/.test(atr.titulo), JSON.stringify(l));
  assert.match(atr.texto, /^Dê a folga ou pague: ANA 12h00\.$/);
  assert.ok(perto && perto.nivel === 'info');
  assert.match(perto.texto, /BIA 6h00 até 15\/06/);
  assert.ok(!JSON.stringify(l).includes('CAU') && !JSON.stringify(l).includes('DANI'));
  assert.strictEqual(atr.link, '#mapa', 'leva ao Banco de horas');
  // quem não é gestão (vendedora, gerente sem Movimento e escala) não recebe; gerente com a tela recebe
  assert.deepStrictEqual(banco({ perfil: 'vendedor', lanc }), []);
  assert.deepStrictEqual(banco({ perfil: 'gerente', telas: ['resumo'], lanc }), []);
  assert.strictEqual(banco({ perfil: 'gerente', telas: ['mapa'], lanc }).length, 2);
  assert.deepStrictEqual(banco({ lanc: [] }), [], 'sem saldo, sem aviso');
});

// ======================================================================================================================
// CLI-05: variações e limite por dia (conta única de msgwpp.js e do robô)
// ======================================================================================================================
test('CLI-05: rodízio das variações pela quantidade já enviada e limite por dia da campanha (fila manual e robô usam a mesma regra)', () => {
  const M = require('../../public/js/msgwpp.js');
  const camp = { mensagem: 'A {nome}', variacoes: ['B {nome}', 'C {nome}'] };
  assert.deepStrictEqual(M.textos(camp), ['A {nome}', 'B {nome}', 'C {nome}'], 'a mensagem e as variações, nesta ordem');
  assert.match(fs.readFileSync(path.join(JS, 'campanhas.js'), 'utf8'), /const textosVar = \(\) => variacoes\.map\(\(t\) => t\.value\.trim\(\)\)\.filter\(Boolean\);/, 'a tela não salva variação vazia');
  const lista = (enviados) => [...Array(enviados).fill({ st: 'e' }), { st: 'p' }, { st: 'x' }, { st: 'c' }];
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5].map((n) => M.variacaoDaVez(lista(n), 3)), [0, 1, 2, 0, 1, 2], 'cada variação recebe mais ou menos o mesmo número');
  assert.strictEqual(M.variacaoDaVez(lista(4), 0), 0);
  // a fila manual (campanhas.js) usa o mesmo rodízio e o limite padrão de 20, contado só com os enviados de hoje
  const cp = fs.readFileSync(path.join(JS, 'campanhas.js'), 'utf8');
  assert.match(cp, /const limiteDia = camp\.limiteDia != null \? camp\.limiteDia : 20;/);
  assert.match(cp, /const noLimite = limiteDia > 0 && enviadosHoje >= limiteDia;/);
  assert.match(cp, /TS\.msgWpp\.variacaoDaVez\(r\.lista, textosAtual\.length\)/);
  const zf = fs.readFileSync(path.join(RAIZ, 'src/zapfila.js'), 'utf8');
  assert.match(zf, /const limiteDia = c\.limiteDia != null \? c\.limiteDia : 20;/, 'o robô: mesmo padrão');
  assert.match(zf, /M\.variacaoDaVez\(rod\.lista, textos\.length\)/);
});

// ======================================================================================================================
// Servidor: clientes, contatos, Lista de espera, qualidade do cadastro, escala e E-26
// ======================================================================================================================
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'etapa5-cli-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const PORTA = require('./_porta')(7550, 50); // faixa só deste arquivo (7550–7599)
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-teste-etapa5-cli';
const CPF_A = '52998224725', CPF_B = '11144477735', CPF_C = '39053344705'; // CPFs de mentira (só passam no dígito)
const LOJA_VILA = 'SÃO PAULO - TEA SHOP VILA MADALENA'; // o modelo de regras dessa loja tem um nome na lista "fora do rateio"
let srv;
const cookies = {};
let ipSeq = 30;
const pedir = (nome, url, opt = {}) => fetch(BASE + url, { redirect: 'manual', ...opt, headers: { Cookie: cookies[nome] || '', 'X-Painel': '1', 'Content-Type': 'application/json', ...(opt.headers || {}) } });
const corpo = (method, b) => ({ method, body: JSON.stringify(b || {}) });
const status = async (nome, url, opt) => (await pedir(nome, url, opt)).status;
const contatos = () => { try { return JSON.parse(fs.readFileSync(path.join(tmp, 'l1', 'contatos.json'), 'utf8')); } catch { return {}; } };
const gravarContatos = (o) => fs.writeFileSync(path.join(tmp, 'l1', 'contatos.json'), JSON.stringify(o));
const aud = () => { try { return fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const diasAtras = (n) => new Date(Date.now() - n * 864e5).toISOString();

before(async () => {
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
  const C = require('../../src/config');
  const senha = await C.hashSenhaAsync(SENHA);
  const u = (perfil, lojas, extra) => ({ senha, perfil, lojas, ativo: true, ...extra });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um', nomesVenda: [LOJA_VILA], drive: {} }, { id: 'l2', nome: 'Loja Dois', drive: {}, wppIntervalo: 30 }],
    usuarios: {
      chefe: u('admin', ['*']),
      dono1: u('franqueado', ['l1']),
      dono2: u('franqueado', ['l2']),
      gercli: u('gerente', ['l1'], { telas: ['resumo', 'clientes'], telasV: 8 }),
      germapa: u('gerente', ['l1'], { telas: ['resumo', 'mapa'], telasV: 8 }),
      gersem: u('gerente', ['l1'], { telas: ['resumo'], telasV: 8 }),
      vend1: u('vendedor', ['l1'], { vendedor: 'ANA' }),
    },
  }));
  const ExcelJS = require('exceljs');
  for (const [id, linhas] of [['l1', [[CPF_A, 'ANA ANTIGA', '62 99999-0001'], [CPF_B, 'BETO BARROS', '62 98111-2222'], [CPF_C, 'CARLA COSTA', '62 97777-0003']]], ['l2', [[CPF_A, 'ANA ANTIGA', '62 99999-0001']]]]) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Planilha1');
    ws.addRow(['CPF', 'NOME', 'CELULAR', 'DATA NASC.', 'EMAIL', 'CIDADE']);
    for (const [cpf, nome, cel] of linhas) ws.addRow([cpf, nome, cel, '', '', 'GOIANIA']);
    fs.mkdirSync(path.join(tmp, id), { recursive: true });
    await wb.xlsx.writeFile(path.join(tmp, id, 'Dados_Clientes.xlsx'));
  }
  // vendas da loja l1 (planilha do AppNext): o nome da loja nas vendas escolhe o modelo de regras (E-26)
  {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['Relatório de vendas']);
    ws.addRow(['Data', 'Número Cupom', 'Loja', 'Descrição', 'Quantidade', 'Valor Unitário', 'Desconto Unitário', 'Valor Total', 'Vendedor', 'Qtd. Itens no Cupom', 'Grupo', 'Código']);
    ws.addRow([new Date('2026-11-20T15:00:00Z'), 1, LOJA_VILA, 'CANECA', 1, 50, 0, 50, 'ANA', 1, 'ACESSÓRIOS', '500']);
    ws.addRow([new Date('2026-11-20T16:00:00Z'), 2, LOJA_VILA, 'CANECA', 1, 50, 0, 50, 'BIA', 1, 'ACESSÓRIOS', '500']);
    await wb.xlsx.writeFile(path.join(tmp, 'l1', 'importacaoA.xlsx'));
  }
  srv = spawn(process.execPath, ['server.js'], { cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-etapa5-cli', NODE_ENV: 'test', IA_FALSO: '1', ZAP_URL: '', ZAP_TOKEN: '', COLETOR_URL: '', COLETOR_TOKEN: '', GITHUB_TOKEN: '', PAINEL_AMBIENTE: '', UPLOAD_TOKEN: '', COOKIE_SECURE: '' } });
  await require('./_subir')(srv, BASE);
  for (const nome of ['chefe', 'dono1', 'dono2', 'gercli', 'germapa', 'gersem', 'vend1']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `203.0.113.${ipSeq++}` }, body: new URLSearchParams({ usuario: nome, senha: SENHA }).toString() });
    cookies[nome] = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookies[nome].startsWith('ts_sess='), `login de ${nome}`);
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

test('CLI-01: vendedora (e gerente sem a tela Clientes) não recebe clientes — contatos, campanhas, conversas, "sem WhatsApp" e o pacote de dados', async () => {
  for (const nome of ['vend1', 'gersem']) {
    assert.strictEqual(await status(nome, '/api/contatos?loja=l1'), 403, `${nome}: contatos`);
    assert.strictEqual(await status(nome, '/api/contatos', corpo('POST', { loja: 'l1', cpf: CPF_A, acao: 'contatado' })), 403, `${nome}: marcar contato`);
    assert.strictEqual(await status(nome, '/api/contatos/conferir', corpo('POST', { loja: 'l1', cpf: CPF_A })), 403, `${nome}: conferir`);
    assert.strictEqual(await status(nome, '/api/campanhas?loja=l1'), 403, `${nome}: campanhas`);
    assert.strictEqual(await status(nome, '/api/conversas?loja=l1'), 403, `${nome}: conversas`);
    assert.strictEqual(await status(nome, '/api/clientes/semwpp?loja=l1'), 403, `${nome}: sem WhatsApp`);
  }
  const r = await pedir('vend1', '/api/dados?loja=l1', { headers: { 'Accept-Encoding': 'identity' } });
  assert.strictEqual(r.status, 200);
  const txt = await r.text(), j = JSON.parse(txt);
  assert.deepStrictEqual(j.clientes || [], []);
  for (const s of [CPF_A, CPF_B, '99999-0001', '999990001', 'ANTIGA', 'BARROS']) assert.ok(!txt.includes(s), `o pacote da vendedora não tem ${s}`);
  assert.strictEqual(await status('gercli', '/api/contatos?loja=l1'), 200, 'gerente com Clientes recebe');
});

test('CLI-13: na Lista de espera a vendedora busca e vê só nome, CPF e celular (até 8 clientes) e pode conferir o "não quer"', async () => {
  const j = await (await pedir('vend1', '/api/espera/clientes?loja=l1&q=barros')).json();
  assert.deepStrictEqual(j.clientes, [{ cpf: CPF_B, nome: 'BETO BARROS', celular: '62981112222' }]);
  const porCel = await (await pedir('vend1', '/api/espera/clientes?loja=l1&q=999990001')).json();
  assert.deepStrictEqual(porCel.clientes.map((c) => Object.keys(c).sort()), [['celular', 'cpf', 'nome']], 'só os três campos');
  assert.strictEqual(await status('vend1', '/api/contatos/conferir', corpo('POST', { loja: 'l1', cpf: CPF_B, espera: true })), 200, 'avisar que chegou (pedido do cliente)');
});

test('CLI-02: WhatsApp manual — um clique = uma mensagem: marca contatado (quem, quando, motivo) e o "Desfazer" vale só para quem enviou, por 2 min', async () => {
  gravarContatos({});
  const r = await pedir('gercli', '/api/contatos', corpo('POST', { loja: 'l1', cpf: CPF_C, acao: 'contatado', envio: true, motivo: 'Aniversário' }));
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.ok(j.desfazerAte, 'o "Desfazer" fica disponível');
  const c = contatos()[CPF_C];
  assert.strictEqual(c.por, 'gercli'); assert.strictEqual(c.motivo, 'Aniversário'); assert.ok(Date.now() - Date.parse(c.em) < 60e3);
  assert.ok(!('desfazer' in (await (await pedir('gercli', '/api/contatos?loja=l1')).json()).contatos[CPF_C]), 'a marca do desfazer não vai para a tela');
  assert.strictEqual(await status('dono1', '/api/contatos/desfazer', corpo('POST', { loja: 'l1', cpf: CPF_C })), 409, 'outra pessoa não desfaz');
  assert.strictEqual(await status('gercli', '/api/contatos/desfazer', corpo('POST', { loja: 'l1', cpf: CPF_C })), 200);
  assert.strictEqual(contatos()[CPF_C], undefined, 'voltou a como estava');
  assert.ok(aud().some((a) => /desfez a marca de contatado/.test(a.acao) && !JSON.stringify(a).includes(CPF_C)), 'auditado sem o CPF completo');
  assert.strictEqual((await pedir('gercli', '/api/contatos', { method: 'POST', body: JSON.stringify({ loja: 'l1', cpf: CPF_C, acao: 'contatado' }), headers: { 'X-Painel': '' } })).status, 403, 'sem X-Painel');
});

test('CLI-03: intervalo mínimo entre mensagens ao mesmo cliente vale no servidor (padrão 21 dias; a loja pode mudar)', async () => {
  gravarContatos({ [CPF_A]: { em: diasAtras(10), por: 'dono1', motivo: 'Campanha: Outono' } });
  const r = await pedir('gercli', '/api/contatos', corpo('POST', { loja: 'l1', cpf: CPF_A, acao: 'contatado', envio: true }));
  assert.strictEqual(r.status, 409);
  const j = await r.json();
  assert.strictEqual(j.bloqueado, true);
  assert.match(j.erro, /já recebeu mensagem em .* por dono1 \(campanha Outono\)\. Regra da loja: uma mensagem a cada 21 dias/);
  assert.strictEqual(contatos()[CPF_A].por, 'dono1', 'a marca de antes não muda');
  assert.strictEqual(await status('gercli', '/api/contatos/conferir', corpo('POST', { loja: 'l1', cpf: CPF_A })), 409, 'nem o link que abre a conversa vazia');
  gravarContatos({ [CPF_A]: { em: diasAtras(22), por: 'dono1' } });
  assert.strictEqual(await status('gercli', '/api/contatos', corpo('POST', { loja: 'l1', cpf: CPF_A, acao: 'contatado', envio: true })), 200, '22 dias depois: pode');
  // loja com intervalo de 30 dias: 22 dias ainda é pouco
  fs.writeFileSync(path.join(tmp, 'l2', 'contatos.json'), JSON.stringify({ [CPF_A]: { em: diasAtras(22), por: 'dono2' } }));
  const r2 = await pedir('dono2', '/api/contatos', corpo('POST', { loja: 'l2', cpf: CPF_A, acao: 'contatado', envio: true }));
  assert.strictEqual(r2.status, 409);
  assert.match((await r2.json()).erro, /a cada 30 dias/);
  // marcar "contatado" sem envio (registro à mão) não é mensagem: não passa pela trava
  assert.strictEqual(await status('dono2', '/api/contatos', corpo('POST', { loja: 'l2', cpf: CPF_A, acao: 'contatado' })), 200);
});

test('CLI-04: "não quer mensagens" tira o cliente de tudo — envio manual, link da conversa, Lista de espera e pendentes das campanhas; "aceita" volta', async () => {
  gravarContatos({});
  const cp = await pedir('gercli', '/api/campanhas', corpo('POST', { loja: 'l1', nome: 'Teste etapa 5', mensagem: 'Oi {nome}', comparar: false, lista: [{ cpf: CPF_B, nome: 'BETO BARROS' }, { cpf: CPF_C, nome: 'CARLA COSTA' }] }));
  assert.strictEqual(cp.status, 200, await cp.clone().text());
  const r = await pedir('gercli', '/api/contatos', corpo('POST', { loja: 'l1', cpf: CPF_B, acao: 'optout' }));
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual((await r.json()).campanhas, ['Teste etapa 5'], 'a tela diz de quais campanhas saiu');
  const camp = (await (await pedir('gercli', '/api/campanhas?loja=l1')).json()).campanhas.find((c) => c.nome === 'Teste etapa 5');
  const st = Object.fromEntries(camp.rodadas[0].lista.map((x) => [x.cpf, x.st]));
  assert.deepStrictEqual(st, { [CPF_B]: 'o', [CPF_C]: 'p' }, 'saiu dos pendentes; a outra cliente continua');
  for (const [url, b] of [['/api/contatos', { loja: 'l1', cpf: CPF_B, acao: 'contatado', envio: true }], ['/api/contatos/conferir', { loja: 'l1', cpf: CPF_B }], ['/api/contatos/conferir', { loja: 'l1', cpf: CPF_B, espera: true }]]) {
    const x = await pedir('gercli', url, corpo('POST', b));
    assert.strictEqual(x.status, 409, `${url} ${JSON.stringify(b)}`);
    assert.match((await x.json()).erro, /pediu para não receber mensagens/);
  }
  assert.strictEqual(await status('vend1', '/api/contatos/conferir', corpo('POST', { loja: 'l1', cpf: CPF_B, espera: true })), 409, 'vale também para a vendedora na Lista de espera');
  assert.ok(aud().some((a) => /cliente não quer contato/.test(a.acao)));
  assert.strictEqual(await status('gercli', '/api/contatos', corpo('POST', { loja: 'l1', cpf: CPF_B, acao: 'aceita' })), 200);
  assert.strictEqual(await status('gercli', '/api/contatos/conferir', corpo('POST', { loja: 'l1', cpf: CPF_B })), 200, 'voltou a aceitar');
});

test('QUAL-CAD-05: o quadro "Qualidade do cadastro" e a lista "sem WhatsApp" são só de admin e franqueado da loja', async () => {
  assert.strictEqual(await status('gercli', '/api/clientes/semwpp?loja=l1'), 403, 'gerente com a tela Clientes não');
  assert.strictEqual(await status('dono2', '/api/clientes/semwpp?loja=l1'), 400, 'franqueado de outra loja');
  for (const nome of ['chefe', 'dono1']) assert.deepStrictEqual(await (await pedir(nome, '/api/clientes/semwpp?loja=l1')).json(), { cpfs: [] }, nome);
  const tela = fs.readFileSync(path.join(JS, 'clientes.js'), 'utf8');
  assert.match(tela, /if \(TS\.qualidadeCad && TS\.eu && \['admin', 'franqueado'\]\.includes\(TS\.eu\.perfil\)\) root\.append\(\.\.\.TS\.qualidadeCad\.secao\(\)\);/, 'a tela só desenha para admin e franqueado');
});

test('ESC-21: salvar os ajustes da escala — admin, franqueado e gerente com Movimento e escala; horário conferido; auditado', async () => {
  const aj = { '2026-09-15': { ana: { tipo: 'trab', ini: '12:00', fim: '18:00', repete: true }, BIA: { tipo: 'folga', banco: true } } };
  for (const nome of ['vend1', 'gersem', 'gercli']) assert.strictEqual(await status(nome, '/api/escala-ajustes?loja=l1&ym=2026-09', corpo('PUT', { ajustes: aj })), 403, nome);
  assert.strictEqual((await pedir('germapa', '/api/escala-ajustes?loja=l1&ym=2026-09', { method: 'PUT', body: JSON.stringify({ ajustes: aj }), headers: { 'X-Painel': '' } })).status, 403, 'sem X-Painel');
  assert.strictEqual(await status('germapa', '/api/escala-ajustes?loja=l1&ym=2026-09', corpo('PUT', { ajustes: { '2026-09-15': { ANA: { tipo: 'trab', ini: '18:00', fim: '12:00' } } } })), 400, 'saída antes da entrada');
  assert.strictEqual(await status('germapa', '/api/escala-ajustes?loja=l1&ym=2026-09', corpo('PUT', { ajustes: { '2026-10-01': { ANA: { tipo: 'folga' } } } })), 400, 'dia de outro mês');
  assert.strictEqual(await status('dono2', '/api/escala-ajustes?loja=l1&ym=2026-09', corpo('PUT', { ajustes: aj })), 400, 'outra loja');
  assert.strictEqual(await status('germapa', '/api/escala-ajustes?loja=l1&ym=2026-09', corpo('PUT', { ajustes: aj })), 200);
  const l1 = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')).lojas.find((l) => l.id === 'l1');
  assert.deepStrictEqual(l1.escalaAjustes['2026-09'], { '2026-09-15': { ANA: { tipo: 'trab', ini: '12:00', fim: '18:00', repete: true }, BIA: { tipo: 'folga', banco: true } } }, 'nome em maiúsculas; folga pelo banco não repete');
  assert.ok(aud().some((a) => a.por === 'germapa' && /ajustou escala do mês/.test(a.acao) && a.detalhe.mes === '2026-09'));
});

test('E-26: a vendedora recebe do servidor as listas das regras de comissão do modelo da loja (sem regras salvas), com as colegas anônimas', async () => {
  const txt = await (await pedir('vend1', '/api/dados?loja=l1', { headers: { 'Accept-Encoding': 'identity' } })).text();
  const j = JSON.parse(txt);
  const metas = j.metas || j.metaCfgs;
  assert.ok(Array.isArray(metas) && metas.length, 'as configurações da loja vêm no pacote');
  const regras = metas.find((m) => m.id === 'l1').regras;
  assert.ok(regras && regras.rateio, 'as regras vêm prontas, mesmo sem regras salvas');
  assert.strictEqual(regras.rateio.exclui.length, 1, 'a lista "fora do rateio" do modelo Vila Madalena');
  assert.match(regras.rateio.exclui[0], /^COLEGA( \d+)?$/, 'com o nome trocado');
  assert.ok(!/adriane|puccini/i.test(txt), 'o nome real não vai para a vendedora');
});
