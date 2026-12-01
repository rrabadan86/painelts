'use strict';
// Cobertura das regras que estavam parciais na matriz, sem subir o servidor:
//   EST-ABERTO-02 (estimativa da abertura pelo ritmo de compra), CLI-08 (saldo por lotes que vencem e cancelamento via PDV),
//   CLI-09 (ciclo de resgate), CLI-10 (grupos RFM), BANCO-10 (páginas do PDF do fechamento), APP-20 (avisos do robô do
//   WhatsApp de ponta a ponta até o envio, com o envio de mentira) e SEG-19 (nenhum log escreve endereço de e-mail).
// Os arquivos da tela rodam num contexto isolado do Node, como em src/zapauto.js; nada sai daqui.
const { test, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = path.join(__dirname, '../..');
const PUB = path.join(RAIZ, 'public/js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cob-contas-'));
process.env.DATA_DIR = tmp;
process.env.CONFIG_FILE = path.join(tmp, 'lojas.json');
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({
  lojas: [{ id: 'l1', nome: 'Loja Um', wppIntervalo: 21 }],
  usuarios: {
    dono1: { perfil: 'franqueado', lojas: ['l1'], ativo: true },
    ger1: { perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['clientes'], telasV: 8 },
    ger2: { perfil: 'gerente', lojas: ['l1'], ativo: true, telas: ['pedido'], telasV: 8 },
    vend1: { perfil: 'vendedor', lojas: ['l1'], ativo: true, vendedor: 'ANA' },
  },
}));
const C = require('../../src/config');
const L = require('../../src/lotes');
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

/** contexto isolado com os arquivos da tela; relógio parado em `agora`; `TS.h` devolve objetos simples (sem página) */
function telaVm(arquivos, agora, { hFalso = false } = {}) {
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, URLSearchParams, Intl, __agora: agora });
  vm.runInContext(`
    var window = globalThis; var location = { pathname: '/', hash: '' };
    (function () { var D = Date, t = __agora; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(t); } static now() { return t; } }; })();`, ctx);
  for (const f of arquivos) {
    vm.runInContext(fs.readFileSync(path.join(PUB, f), 'utf8'), ctx, { filename: 'public/js/' + f });
    if (f === 'core.js') {
      vm.runInContext('TS.pages = TS.pages || {};', ctx);
      if (hFalso) vm.runInContext('TS.h = function (tag, attrs, ...kids) { return { tag: tag, attrs: attrs || {}, kids: kids.flat(9).filter(function (k) { return k != null && k !== false; }) }; };', ctx);
    }
  }
  return ctx;
}
const j = (x) => JSON.parse(JSON.stringify(x)); // objetos do contexto isolado → objetos daqui (deepStrictEqual compara o protótipo)
const texto = (n) => (n == null ? '' : typeof n !== 'object' ? String(n) : (n.kids || []).map(texto).join(' ')).replace(/\s+/g, ' ');

// ---------------------------------------------------------------- EST-ABERTO-02 ----------------------------------------------------------------
test('EST-ABERTO-02: ritmo de compra = kg comprados nos 12 meses até a planilha ÷ 365 (fora da janela não conta)', () => {
  const ents = [{ entrada: '2026-03-01', qtdEntrada: 2 }, { entrada: '2026-07-10', qtdEntrada: 1 },
    { entrada: '2025-11-20', qtdEntrada: 5 }, // exatamente 12 meses antes: fora (a janela começa depois)
    { entrada: '2026-11-25', qtdEntrada: 4 }]; // depois da planilha: fora
  assert.strictEqual(L.ritmoCompra(ents, '2026-11-20'), 3 / 365);
  assert.strictEqual(L.ritmoCompra(ents, 'data ruim'), 0);
});

test('EST-ABERTO-02: abertura estimada = o que já saiu do pacote ÷ o ritmo, contado para trás da planilha, nunca antes da chegada', () => {
  const lote = { entrada: '2026-06-01' };
  // saíram 600 g de um pacote de 1 kg, num chá que compra 3 kg por ano → 73 dias antes de 20/11
  assert.strictEqual(L.estimarAbertura(lote, { aberto: 0.4 }, 3 / 365, '2026-11-20'), '2026-09-08');
  // pacote quase cheio: aberto há poucos dias
  assert.strictEqual(L.estimarAbertura(lote, { aberto: 0.99 }, 3 / 365, '2026-11-20'), '2026-11-18'); // 10 g ÷ 8,2 g/dia → 2 dias (arredonda para cima)
  // ritmo lento: a conta passaria da chegada → vale a chegada
  assert.strictEqual(L.estimarAbertura(lote, { aberto: 0.1 }, 0.5 / 365, '2026-11-20'), '2026-06-01');
  // sem ritmo (nenhuma compra nos 12 meses) ou planilha sem data: a chegada
  assert.strictEqual(L.estimarAbertura(lote, { aberto: 0.4 }, 0, '2026-11-20'), '2026-06-01');
  assert.strictEqual(L.estimarAbertura(lote, { aberto: 0.4 }, 3 / 365, ''), '2026-06-01');
  // no máximo 2 anos para trás, mesmo com ritmo baixíssimo (lote antigo)
  assert.strictEqual(L.estimarAbertura({ entrada: '2020-01-01' }, { aberto: 0 }, 1e-6, '2026-11-20'), '2024-11-20');
  // lote sem chegada: não inventa data
  assert.strictEqual(L.estimarAbertura({}, { aberto: 0.4 }, 3 / 365, '2026-11-20'), null);
});

// ---------------------------------------------------------------- CLI-08 / CLI-09 ----------------------------------------------------------------
const AGORA = Date.parse('2026-11-20T18:00:00Z'); // 20/11/2026, 15:00 em Brasília
function fidelidadeVm(ev, regras = { validadeMeses: 6, minResgate: 6, prazoResgate: 90 }) {
  const ctx = telaVm(['core.js', 'fidelidade.js'], AGORA);
  const TS = ctx.TS;
  const dia = (n) => TS.dayToIso(TS.todayDay() - n); // n dias atrás
  TS.rules = { ids: { taxas: new Set() } };
  TS.db = { n: 0, cupom: [], loja: [], day: [], min: [], desc: [], vt: [], xml: [], D: { loja: ['L1'], descricao: [] },
    fidelidade: [{ id: 'b1', regras, nomes: ['Ana'], lojas: ['L1'], propria: [true], vendaLoja: 'L1', ev: ev(dia) }] };
  return TS;
}

test('CLI-08: saldo pelos lotes de pontos — resgate tira do lote mais antigo (FIFO), lote vencido sai do saldo e o que vence em 30 dias é avisado', () => {
  const A = '11111111111';
  const TS = fidelidadeVm((d) => [
    [A, 0, 0, d(200), 600, 'pontos', 10, '', ''], // vence 6 meses depois: já venceu (sobra 2 depois do resgate)
    [A, 0, 0, d(170), 600, 'pontos', 5, '', ''], //  vence ~10 dias depois de hoje
    [A, 0, 0, d(150), 610, 'resgate', 8, '', ''], // tira 8 do primeiro lote
    [A, 0, 0, d(20), 600, 'pontos', 7, '', ''], //   vence daqui a ~5 meses
  ]);
  const fx = TS.fx.preparar();
  const s = fx.porCpf.get(A);
  assert.deepStrictEqual([s.ganhos, s.resgatados, s.vencidosSemBaixa, s.saldo, s.em30, s.proxPts], [22, 8, 2, 12, 5, 5]);
  assert.ok(s.prox - TS.todayDay() > 0 && s.prox - TS.todayDay() <= 30, 'o próximo vencimento é o do lote de 170 dias atrás');
  // saldo logo depois de cada movimento (o que aparece no cupom)
  const porDia = new Map(s.movs.map((m) => [TS.todayDay() - m.day, m.saldoApos]));
  assert.deepStrictEqual([porDia.get(200), porDia.get(170), porDia.get(150), porDia.get(20)], [10, 15, 7, 14], 'no dia do último lote o de 200 dias ainda valia (vence 3 dias depois)');
});

test('CLI-08: "Operação cancelada via PDV" desfaz os pontos lançados pouco antes no mesmo dia (até 60 min; com o produto em comum)', () => {
  const A = '22222222222';
  const TS = fidelidadeVm((d) => [
    [A, 0, 0, d(10), 600, 'pontos', 4, 'Earl Grey 100G', ''],
    [A, 0, 0, d(10), 620, 'pontos', 9, 'Medida Inox', ''],
    [A, 0, 0, d(10), 650, 'cancelado', 0, 'Earl Grey 100G', ''], // cancela a do Earl Grey (a outra é mais nova, mas sem o produto)
    [A, 0, 0, d(5), 600, 'pontos', 3, '', ''],
    [A, 0, 0, d(5), 700, 'cancelado', 0, '', ''], //              100 min depois: tarde demais, não desfaz nada
  ]);
  const { movs, porCpf } = TS.fx.preparar();
  const ganhos = movs.filter((m) => m.tipo === 'pontos').map((m) => [m.pontos, m.anulado]);
  assert.deepStrictEqual(j(ganhos), [[4, true], [9, false], [3, false]]);
  assert.strictEqual(porCpf.get(A).saldo, 12);
});

test('CLI-09: ciclo de resgate — abre quando o saldo válido chega ao mínimo, fecha "sim" no resgate e "não" quando passa o prazo; depois de um "não" só reabre após resgatar ou cair abaixo do mínimo', () => {
  const A = '33333333333', B = '44444444444', K = '55555555555';
  const TS = fidelidadeVm((d) => [
    [A, 0, 0, d(300), 600, 'pontos', 10, '', ''], // abre o ciclo (10 ≥ 6)
    [A, 0, 0, d(250), 600, 'resgate', 8, '', ''], // resgatou em 50 dias → "sim"; saldo 2
    [A, 0, 0, d(240), 600, 'pontos', 10, '', ''], // saldo 12 → abre outro
    [A, 0, 0, d(100), 600, 'pontos', 1, '', ''], //  140 dias sem resgatar → "não"; saldo continua ≥ 6: não reabre
    [B, 0, 0, d(30), 600, 'pontos', 7, '', ''], //   ainda no prazo → "aberto"
    [K, 0, 0, d(30), 600, 'pontos', 3, '', ''], //   abaixo do mínimo: nunca abre
  ], { validadeMeses: 24, minResgate: 6, prazoResgate: 90 });
  const { movs } = TS.fx.preparar();
  const ciclos = TS.fx.resgates(movs, { min: 6, prazo: 90, ate: TS.todayDay() });
  const de = (cpf) => j(ciclos).filter((c) => c.cpf === cpf).map((c) => [TS.todayDay() - c.E, c.res, c.dias]);
  assert.deepStrictEqual(de(A), [[300, 'sim', 50], [240, 'nao', null]]);
  assert.deepStrictEqual(de(B), [[30, 'aberto', null]]);
  assert.deepStrictEqual(de(K), []);
  // movimento cancelado não entra no ciclo
  const TS2 = fidelidadeVm((d) => [[A, 0, 0, d(40), 600, 'pontos', 10, 'X', ''], [A, 0, 0, d(40), 630, 'cancelado', 0, 'X', '']]);
  assert.deepStrictEqual(j(TS2.fx.resgates(TS2.fx.preparar().movs, { min: 6, prazo: 90, ate: TS2.todayDay() })), []);
});

// ---------------------------------------------------------------- CLI-10 ----------------------------------------------------------------
test('CLI-10: grupos RFM pelo comportamento de 12 meses (campeão, novo, não pode perder, em risco, perdido) e o grupo de 30 dias atrás', () => {
  const { pack } = require('../../src/sources');
  const ctx = telaVm(['core.js', 'contas.js', 'rules.js', 'fidelidade.js', 'msgwpp.js', 'clientes.js'], AGORA);
  const hoje = vm.runInContext('TS.todayDay()', ctx);
  const iso = (n) => vm.runInContext(`TS.dayToIso(${hoje - n})`, ctx);
  const vendas = [], xml = [];
  let cupom = 1000;
  const compra = (cpf, n, vt) => { const c = cupom++, data = iso(n); vendas.push({ data, cupom: c, loja: 'LOJA UM', vendedor: 'MARIA', descricao: 'CANECA AZUL', produto: 'CANECA AZUL', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: '', subgrupo: '', cod: '9', qtd: 1, soNumeros: null, qtdCha: 0, vu: vt, du: 0, vt, min: null }); xml.push({ cpf, cupom: c, loja: 'LOJA UM', data }); };
  const CAMP = '10000000001', NOVO = '10000000002', NAOP = '10000000003', RISCO = '10000000004', PERD = '10000000005';
  for (let k = 0; k < 18; k++) compra(CAMP, 5 + 20 * k, 100); //        18 visitas no ano, a última há 5 dias
  compra(NOVO, 10, 30); //                                              1ª e única compra há 10 dias
  for (let k = 0; k < 6; k++) compra(NAOP, 300 + 10 * k, 200); //       6 visitas boas, a última há 300 dias
  compra(RISCO, 250, 20); compra(RISCO, 260, 20); //                    2 visitas pequenas, sumiu há 250 dias
  compra(PERD, 400, 25); //                                             uma compra há mais de um ano
  const corpo = JSON.stringify(pack({ vendas, meta: null, avisos: [], fontes: [], fidelidade: [], metaCfgs: [{ id: 'l1', nome: 'Loja Um', nomesVenda: ['LOJA UM'] }], xml,
    clientes: [CAMP, NOVO, NAOP, RISCO, PERD].map((cpf, k) => ({ cpf, nome: 'CLIENTE ' + k, celular: '' })) }, { lojas: [{ id: 'l1', nome: 'Loja Um' }], perfil: 'completo' }));
  const r = vm.runInContext(`(function (corpo) {
    TS.state.loja = 'l1'; TS.lojas = [{ id: 'l1', nome: 'Loja Um' }];
    TS.db = TS.decode(JSON.parse(corpo)); TS.rules.prepare(); TS.prepararClientes();
    return JSON.stringify(TS.cli.lista.map(function (c) { return [c.cpf, c.rfm && c.rfm.g, c.rfm && [c.rfm.r, c.rfm.f, c.rfm.m], c.rfmAntes && c.rfmAntes.g]; }));
  })`, ctx)(corpo);
  const g = Object.fromEntries(JSON.parse(r).map(([cpf, gr, notas, antes]) => [cpf, { gr, notas, antes }]));
  assert.strictEqual(g[CAMP].gr, 'campeao'); assert.deepStrictEqual(g[CAMP].notas, [5, 5, 5]);
  assert.strictEqual(g[NOVO].gr, 'novo'); assert.strictEqual(g[NOVO].antes, null, 'há 30 dias ela ainda não era cliente');
  assert.strictEqual(g[NAOP].gr, 'naoperder');
  assert.strictEqual(g[RISCO].gr, 'risco');
  assert.strictEqual(g[PERD].gr, 'perdido');
  // os 9 grupos têm nome, explicação e ação (a tela e o filtro da lista usam a mesma tabela)
  const grupos = JSON.parse(vm.runInContext('JSON.stringify(TS.RFM.GRUPOS)', ctx));
  assert.deepStrictEqual(grupos.map((x) => x.id), ['campeao', 'leal', 'novo', 'promissor', 'atencao', 'risco', 'naoperder', 'hibernando', 'perdido']);
  assert.ok(grupos.every((x) => x.nome && x.dica && x.acao));
});

test('CLI-10: retenção por safra — pelo mês da 1ª compra, quantos voltaram em até 30/60/90/180/365 dias, contando só quem já teve o prazo inteiro', () => {
  const ctx = telaVm(['core.js', 'contas.js', 'rules.js', 'fidelidade.js', 'msgwpp.js', 'clientes.js'], AGORA);
  const r = JSON.parse(vm.runInContext(`(function () {
    var hoje = TS.isoToDay('2026-11-30');
    var d = function (iso) { return TS.isoToDay(iso); };
    var cli = function (prim, depois) { return { primeira: d(prim), cupons: [d(prim)].concat(depois.map(d)).map(function (x) { return { day: x }; }) }; };
    var lista = [
      cli('2026-05-04', ['2026-05-20']),              // voltou em 16 dias: conta em todas as janelas que já passaram
      cli('2026-05-10', ['2026-07-20']),              // voltou em 71 dias: só a partir de 90 dias
      cli('2026-05-15', []),                          // nunca voltou
      cli('2026-11-20', ['2026-11-25']),              // novo de novembro: só 10 dias, nenhuma janela completa ainda
      cli('2025-08-01', ['2025-08-10']),              // mais de 13 meses: fora
      { primeira: null, cupons: [] },                 // sem 1ª compra: fora
    ];
    return JSON.stringify({ s: TS.retencaoSafras(lista, hoje), jan: TS.JAN_SAFRA });
  })()`, ctx));
  assert.deepStrictEqual(r.jan, [30, 60, 90, 180, 365]);
  assert.deepStrictEqual(r.s.map((x) => x.ym), ['2026-11', '2026-05'], 'do mais novo ao mais velho; mais de 13 meses e sem 1ª compra ficam fora');
  const nov = r.s[0], mai = r.s[1];
  assert.strictEqual(nov.n, 1); assert.deepStrictEqual(nov.el, [0, 0, 0, 0, 0], 'novembro ainda não teve nenhum prazo inteiro');
  assert.strictEqual(mai.n, 3);
  assert.deepStrictEqual(mai.el, [3, 3, 3, 3, 0], 'maio já teve 30/60/90/180 dias, ainda não 1 ano');
  assert.deepStrictEqual(mai.v, [1, 1, 2, 2, 0], 'voltaram: 1 em até 30 e 60 dias, 2 em até 90 e 180');
});

// ---------------------------------------------------------------- BANCO-10 ----------------------------------------------------------------
test('BANCO-10: páginas do fechamento (o PDF) — resumo com horas em feriados, "pagar" e o banco; por pessoa: Acerto, Vale (×2) e o quadro do banco no mês', () => {
  const ctx = telaVm(['core.js', 'feriados.js', 'bancohoras.js', 'extras.js'], AGORA, { hFalso: true });
  const linha = (vendedor, total, aPagar) => ({ vendedor, total, aPagar, premiacao: 0, metaInd: 2500, arom: 0, puro: 0, acess: 0, metaArom: 0, metaPuro: 0, metaAcess: 0, cArom: 0, cPuro: 0, cAcess: 0, base: aPagar, tkm: 0, ipa: 0, pma: 0 });
  const res = { regras: { rateio: { ativo: false } }, total: { total: 5000, aPagar: 250, premiacao: 0 }, qtdVend: 2, piso: { aplicado: 1 }, rows: [linha('ANA', 3000, 150), linha('BIA', 2000, 100)] };
  const feriados = {
    lista: [{ data: '2026-11-15', nome: 'Proclamação da República' }, { data: '2026-11-20', nome: 'Consciência Negra' }],
    horas: { '2026-11-15': { ANA: 360, BIA: 240 }, '2026-11-20': { ANA: 300 } },
    acerto: (d, n) => (d === '2026-11-15' && n === 'ANA' ? 'banco' : 'pagar'),
    comBanco: true,
    bancoMes: (v) => (v === 'ANA' ? { inicio: 60, entrou: 720, saiu: 0, venceu: 0, fim: 780 } : { inicio: 0, entrou: 0, saiu: 0, venceu: 0, fim: 0 }),
  };
  const pg = ctx.TS.paginasFechamento({ res, eg: { rows: [] }, meta: 5000, periodo: 'nov/2026', loja: 'Loja Um', feriados });
  assert.strictEqual(pg.length, 3, 'resumo + uma página por pessoa');
  const [resumo, ana, bia] = pg.map(texto);
  assert.match(resumo, /Horas em feriados Banco de horas/);
  assert.match(resumo, /ANA .* 11h00 \(pagar 10h00\) \+13h00 BIA/, 'ANA: 6h no banco + 5h pagas em dobro; saldo do banco no fim');
  assert.match(resumo, /BIA .* 4h00 \(pagar 8h00\) 0h00 Total/);
  assert.match(ana, /Data Feriado Horas Acerto Vale \(×2\)/);
  assert.match(ana, /15\/11\/2026 \(dom\) Proclamação da República 6h00 Banco \(×2\) \+12h00 no banco/);
  assert.match(ana, /20\/11\/2026 \(sex\) Consciência Negra 5h00 Pagar 10h00 a pagar/);
  assert.match(ana, /Total em feriados 11h00 a pagar: 10h00 \+12h00 no banco/);
  assert.match(ana, /Banco de horas no mês Saldo no início Entrou Saiu Venceu Saldo no fim \+1h00 \+12h00 0h00 0h00 \+13h00/);
  assert.match(bia, /Proclamação da República 4h00 Pagar 8h00 a pagar/);
  // sem banco de horas ligado: sem as colunas Acerto/Vale e sem o quadro do banco
  const sem = ctx.TS.paginasFechamento({ res, eg: { rows: [] }, meta: 5000, periodo: 'nov/2026', loja: 'Loja Um', feriados: { ...feriados, comBanco: false } }).map(texto);
  assert.doesNotMatch(sem.join(' '), /Vale \(×2\)|Banco de horas no mês/);
  assert.match(sem[0], /ANA .* 11h00 R?/);
  // o que o e-mail da contabilidade reaproveita
  assert.strictEqual(pg.dados.minPagar('ANA'), 600);
  assert.strictEqual(pg.dados.minPagar('BIA'), 480);
});

// ---------------------------------------------------------------- APP-20 (robô do WhatsApp) ----------------------------------------------------------------
test('APP-20: o robô do WhatsApp pausar sozinho e a conexão cair chegam ao aparelho de quem cuida do robô (uma vez cada; nunca à vendedora nem a quem não tem Clientes)', async () => {
  const W = require('../../src/webpush');
  const PUSH = require('../../src/push');
  const CAMP = require('../../src/campanhas');
  const ZF = require('../../src/zapfila');
  const ZL = require('../../src/zaplaco');
  const enviados = [];
  const orig = W.enviar;
  W.enviar = async (ap, corpo) => { enviados.push({ ap: ap.id, ...corpo }); return { ok: true, status: 201 }; };
  try {
    // todos ativaram o aviso do robô no aparelho (a permissão é conferida a cada envio)
    const ap = (id) => [{ id, endpoint: 'https://fcm.googleapis.com/fcm/send/' + id, keys: { p256dh: 'x', auth: 'y' }, nome: 'Celular', tipos: ['zap'] }];
    C.gravarAtomico(PUSH.ARQ(), JSON.stringify({ usuarios: { dono1: ap('a-dono'), ger1: ap('a-ger1'), ger2: ap('a-ger2'), vend1: ap('a-vend') }, avisados: {} }));
    const QUARTA_10H = Date.parse('2026-03-04T13:00:00Z');
    const montar = () => {
      fs.rmSync(path.join(tmp, 'l1', 'zap'), { recursive: true, force: true });
      fs.rmSync(path.join(tmp, 'l1', 'campanhas.json'), { force: true });
      const cpfs = ['61111111111', '62222222222', '63333333333'];
      const c = CAMP.criar('l1', { nome: 'Pontos', mensagem: 'Oi, {nome}!', robo: true, limiteDia: 20, lista: cpfs.map((cpf, k) => ({ cpf, nome: 'Cliente ' + k })) }, 'dono1').ok;
      ZF.gravarPreparo('l1', c.id, cpfs.map((cpf, k) => ({ cpf, para: '556291111000' + k, v: { nome: 'Cliente' + k } })), 'dono1', QUARTA_10H - 3600e3);
      ZF.mudarEstado('l1', (s) => { s.ligado = true; s.sessao = true; });
    };
    const robo = (o) => ({ estado: 'conectado', ativo: () => true, status: async function () { return { estado: this.estado, numeroFim: '8888' }; }, enviar: async () => ({ ok: false, motivo: 'falha', erro: 'x' }), optouts: async () => ({ itens: [] }), ...o });
    const esperar = () => new Promise((ok) => setTimeout(ok, 50)); // avisarDepois corre por fora (setImmediate + envio)
    // 3 falhas seguidas: pausa sozinho e avisa
    montar();
    const z = robo();
    let t = QUARTA_10H;
    for (let k = 0; k < 3; k++) { await ZL.passo('l1', t, { zap: z, rnd: () => 0 }); t += 900e3; }
    await esperar();
    const pausa = enviados.filter((e) => e.tag === 'zap' && /pausou sozinho/.test(e.texto));
    assert.deepStrictEqual(pausa.map((e) => e.ap).sort(), ['a-dono', 'a-ger1'], 'franqueado e gerente com Clientes; gerente sem Clientes e vendedora não');
    assert.match(pausa[0].titulo, /Robô do WhatsApp · Loja Um/);
    assert.strictEqual(pausa[0].link, '/#campanhas');
    assert.doesNotMatch(pausa[0].texto, /5562|Cliente/, 'sem número nem nome de cliente no aviso');
    // pausado: as voltas seguintes não repetem o aviso
    await ZL.passo('l1', t + 3600e3, { zap: z }); await esperar();
    assert.strictEqual(enviados.filter((e) => /pausou sozinho/.test(e.texto)).length, 2);
    // a conexão caiu com o robô ligado: avisa uma vez; voltou e caiu de novo: novo aviso
    montar();
    enviados.length = 0;
    const z2 = robo({ estado: 'caiu' });
    await ZL.passo('l1', QUARTA_10H, { zap: z2 }); await esperar();
    await ZL.passo('l1', QUARTA_10H + 60e3, { zap: z2 }); await esperar();
    const queda = enviados.filter((e) => /conexão com o WhatsApp da loja caiu/.test(e.texto));
    assert.deepStrictEqual(queda.map((e) => e.ap).sort(), ['a-dono', 'a-ger1'], 'uma vez só enquanto continua caída');
    z2.estado = 'conectado'; z2.enviar = async () => ({ ok: true, idMsg: 'm1' });
    await ZL.passo('l1', QUARTA_10H + 120e3, { zap: z2 }); await esperar();
    z2.estado = 'caiu';
    await ZL.passo('l1', QUARTA_10H + 3600e3, { zap: z2 }); await esperar();
    assert.strictEqual(enviados.filter((e) => /conexão com o WhatsApp da loja caiu/.test(e.texto)).length, 4, 'caiu de novo: novo aviso');
    // a chave de cada evento fica marcada (nunca repete)
    const avisados = Object.keys(JSON.parse(fs.readFileSync(PUSH.ARQ(), 'utf8')).avisados);
    assert.ok(avisados.some((k) => k.startsWith('zap:l1:pausa:')) && avisados.filter((k) => k.startsWith('zap:l1:queda:')).length === 2);
  } finally { W.enviar = orig; }
});

// ---------------------------------------------------------------- SEG-19 ----------------------------------------------------------------
test('SEG-19: nenhuma linha de log do servidor, do robô do WhatsApp ou do coletor escreve um endereço de e-mail (só domínio, contagem ou os 4 últimos dígitos)', () => {
  const arquivos = ['server.js', ...fs.readdirSync(path.join(RAIZ, 'src')).filter((f) => f.endsWith('.js')).map((f) => 'src/' + f),
    ...fs.readdirSync(path.join(RAIZ, 'zap')).filter((f) => f.endsWith('.js')).map((f) => 'zap/' + f),
    ...fs.readdirSync(path.join(RAIZ, 'coletor')).filter((f) => f.endsWith('.py')).map((f) => 'coletor/' + f)];
  // variáveis que guardam e-mail: destinatário, remetente, usuário do SMTP, e-mail da loja ou do FIXE
  const VAR_EMAIL = /\$\{[^}]*\b(e-?mails?|destin\w*|remetente|from|para|to|smtp\.user|userEmail)\b[^}]*\}/;
  const VAR_EMAIL_PY = /\{[^}]*\b(EMAIL|email|e_mail|remetente|para_email)\b[^}]*\}/; // no coletor, "destino" é caminho de arquivo
  const achados = [];
  for (const f of arquivos) {
    const linhas = fs.readFileSync(path.join(RAIZ, f), 'utf8').split('\n');
    linhas.forEach((l, i) => {
      const ehLog = f.endsWith('.py') ? /\b(log|print)\(f?["']/.test(l) : /console\.(log|warn|error|info)\(/.test(l);
      if (!ehLog) return;
      if (/@[a-z0-9-]+\.[a-z]{2,}/i.test(l.replace(/@(exemplo|example)\./g, ''))) achados.push(`${f}:${i + 1} (endereço escrito)`);
      const m = l.match(f.endsWith('.py') ? VAR_EMAIL_PY : VAR_EMAIL);
      if (m && !/fim4\(/.test(m[0])) achados.push(`${f}:${i + 1} (${m[0].slice(0, 40)})`);
    });
  }
  // conhecido (coletor, fora deste teste de servidor): o robô do FIXE escreve no log o e-mail da loja para onde pediu a exportação
  const CONHECIDOS = ['coletor/fixe_export.py'];
  assert.deepStrictEqual(achados.filter((a) => !CONHECIDOS.some((c) => a.startsWith(c + ':'))), [], 'linha de log com e-mail: escreva só o domínio ou nada');
});
