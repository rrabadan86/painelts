'use strict';
/* Correções da rodada de testes de 23/12/2026 (kits, Pedido, sugestões, lotes): cada teste repete o caso que mostrava o erro.
   KIT-MINI-MOTOR-01  minitins à escolha chegam ao motor de custos (/api/estoque → kits)
   KIT-SINC-01        leitura do AppNext sem composição nova não passa por cima da montagem do painel
   KIT-PARCIAL-01     Preços: kit com item sem custo fica sem custo (nunca custo parcial), como na Rentabilidade
   PED-EVENTO-ANDA-01 Pedido: data comemorativa em andamento conta só os dias que faltam
   PED-KIT-GRUPO-01   Pedido: item vendido só dentro de kit entra no grupo do que ele é, com a parte dele da venda e do lucro
   PED-NUNCA-01       Pedido: produto com saldo que nunca vendeu não é pedido pelo mínimo do AppNext (EST-04)
   SUG-TENTAR-01      "Tentar de novo" que deu certo devolve a sugestão para "aguardando entrega"
   LOTE-RESUMO-01     resumo diário: cada parte do lote aberto pela data dela
   LOTE-SEM-LEITURA-01  estoque ou notas ilegíveis não mandam as aberturas para o histórico
   Os arquivos do navegador rodam no Node (vm), com o motor de custos de verdade (estoque.js). "Hoje" = 20/11/2026. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'corr-kits-'));
process.env.DATA_DIR = TMP;
process.env.CONFIG_FILE = path.join(TMP, 'lojas.json');
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: ['l1', 'l2', 'l3', 'l4', 'l5'].map((id) => ({ id, nome: id })), usuarios: {} }));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* nada */ } });

const KS = require('../../src/kits');
const SUG = require('../../src/sugestoes');
const LOT = require('../../src/lotes');
const C = require('../../src/config');
const K = require('../../public/js/kits.js');

const JS = path.join(__dirname, '../../public/js');
const HOJE = '2026-11-20';
const js = (x) => JSON.parse(JSON.stringify(x));

// ---------- painel no Node: vendas de mentira + motor de custos, Preços e Pedido de verdade ----------
const PECAS = `
TS.h = () => ({ append() {} }); TS.pages = {}; TS.telasEstoque = []; TS.render = () => {}; TS.hojeSP = () => '${HOJE}';
TS.eu = { pode: { configurar: true, custos: true } };`;
/** vendas: [{ d, cod, nome, vt, qtd }]; devolve { TS, M } com o motor da loja e `calcular` do Pedido (TS.__ped) e dos Preços (TS.__prc) */
async function painel(vendas, itens, { kits = null, historico = null } = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, Intl });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' }; var matchMedia = () => ({ matches: false }); var document = { addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; }, documentElement: {}, title: 'Painel', hidden: false };", ctx);
  const run = (f, muda = (s) => s) => vm.runInContext(muda(fs.readFileSync(path.join(JS, f), 'utf8')), ctx, { filename: f });
  const expor = (marca, linha) => (s) => { assert.ok(s.includes(marca), `o teste procura a marca "${marca}"`); return s.replace(marca, linha + '\n' + marca); };
  for (const f of ['core.js', 'contas.js', 'rules.js', 'classeprod.js', 'custodata.js', 'kits.js', 'notasdepois.js']) run(f);
  vm.runInContext(PECAS, ctx);
  for (const f of ['grupoprod.js', 'ruptura.js', 'visaodono.js', 'estoque.js']) run(f);
  run('precos.js', expor('  TS.pages.precos = function', '  TS.__prc = calcular;'));
  run('pedido.js', expor('  // ---------- tela ----------', '  TS.__ped = { calcular, setVal: (v) => { VAL = v; } };'));
  const dict = { loja: ['LOJA'], vendedor: ['ANA'], descricao: [], produto: [], grupo: ['ACESSÓRIOS'], grupoC: ['ACESSÓRIOS'], cat: ['Acessórios, LOJA'], cod: [] };
  const id = (c, t) => { let i = dict[c].indexOf(t); if (i < 0) { dict[c].push(t); i = dict[c].length - 1; } return i; };
  const v = { data: [], cupom: [], min: [], qtd: [], soNumeros: [], qtdCha: [], vu: [], du: [], vt: [], loja: [], vendedor: [], cod: [], descricao: [], produto: [], grupo: [], grupoC: [], cat: [] };
  vendas.forEach((x, k) => {
    const q = x.qtd || 1;
    v.data.push(x.d); v.cupom.push(k + 1); v.min.push(null); v.qtd.push(q); v.soNumeros.push(null); v.qtdCha.push(0); v.vu.push(x.vt / q); v.du.push(0); v.vt.push(x.vt);
    for (const c of ['loja', 'vendedor', 'grupo', 'grupoC', 'cat']) v[c].push(0);
    v.cod.push(id('cod', x.cod)); v.descricao.push(id('descricao', x.nome)); v.produto.push(id('produto', x.nome));
  });
  ctx.__raw = JSON.stringify({ vendas: v, dict, metas: [{ id: 'l1', nomesVenda: ['LOJA'], padrao: 0 }] });
  ctx.__est = js({ estoque: { em: `${HOJE}T10:00:00Z`, itens }, cfg: { entregaDias: 7, embalagens: {}, outros: [] }, historico, compras: null, classe: { meses: 6, fixas: {} }, kits });
  vm.runInContext(`TS.db = TS.decode(JSON.parse(__raw)); TS.rules.prepare(); TS.state.loja = 'l1';
    globalThis.fetch = async () => ({ ok: true, json: async () => __est });`, ctx);
  const TS = vm.runInContext('TS', ctx);
  TS.__ped.setVal(new Map());
  return { TS, M: await TS.custosLoja() };
}
function pedido({ TS, M }, itens, { modo = 'repor', ev = null, proporcao = null, cmvPct = null, resv = null, espera = {} } = {}) {
  return TS.__ped.calcular(M, { itens }, { entregaDias: 7 }, null, { dias: 14, folgaPct: 0, cmvPct, crescimentoPct: 0, proporcao }, modo, ev, null, { meses: 6, fixas: {} }, null, espera, null, null, resv);
}
const linha = (R, cod) => R.linhas.find((r) => String(r.cod) === cod);
const DIA = 86400e3, soma = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * DIA).toISOString().slice(0, 10);
/** uma venda por dia, de `de` até `ate` */
const todoDia = (de, ate, x) => { const out = []; for (let d = de; d <= ate; d = soma(d, 1)) out.push({ d, ...x }); return out; };
const kit = (itens, extra = {}) => ({ kits: { 9000: { cod: '9000', nome: 'Set Presente', versoes: [{ desde: null, itens, cha: null, min: 0, max: 0, ...extra }] } }, outros: [] });

// ======================================= Kits =======================================
test('KIT-MINI-MOTOR-01: os minitins à escolha gravados no kit chegam ao motor — custo e consumo da venda contam com eles', async () => {
  KS.alterar('l1', { cod: '9000', nome: 'Set Presente', versao: { itens: [{ cod: '100', nome: 'Caixa', qtd: 1 }], mini: { n: 2 } } });
  KS.alterar('l1', { cod: '9001', nome: 'Set só de minitins', versao: { itens: [], mini: { n: 3 } } });
  const kits = KS.paraMotor('l1');
  assert.deepStrictEqual(kits.kits['9000'].versoes[0].mini, { n: 2 });
  const itens = [{ cod: '100', desc: 'Caixa', un: 'UN', tipo: 'IN', custo: 10, qtd: 5 }, { cod: '200', desc: 'Minitin Floral', un: 'UN', tipo: 'PN', custo: 30, qtd: 5 }];
  const { M } = await painel([{ d: HOJE, cod: '9000', nome: 'Set Presente', vt: 150 }, { d: HOJE, cod: '200', nome: 'Minitin Floral', vt: 50 }], itens, { kits });
  assert.strictEqual(M.custo(0), 70, 'caixa 10 + 2 minitins × 30 (antes 10)');
  assert.deepStrictEqual(js(M.consumo(0).map(([it, q]) => [it.cod, q])), [['100', 1], ['200', 2]]);
  assert.strictEqual(M.kitHoje('9001').v, 90, 'kit só com minitins continua sendo kit');
});

const lerAppNext = (loja, em, kits) => {
  fs.mkdirSync(path.dirname(KS.arqCompostos(loja)), { recursive: true });
  fs.writeFileSync(KS.arqCompostos(loja), JSON.stringify({ em, ok: true, kits }));
  return KS.sincronizar(loja);
};
const vale = (loja, cod, dia) => K.versaoNoDia(KS.paraMotor(loja).kits[cod], dia);

test('KIT-SINC-01: nome ou ordem dos itens diferente no AppNext não é composição nova; quantidade diferente é', () => {
  const itens = [{ cod: 'CX', nome: 'Caixa', un: 'Unidade', qtd: 1 }, { cod: 'CH', nome: 'Cocktail', un: 'Quilograma', qtd: 0.02 }];
  lerAppNext('l2', '2026-12-01T12:00:00Z', [{ cod: '75070', nome: 'Set', itens }]);
  KS.alterar('l2', { cod: '75070', versao: { desde: '2026-12-05', itens: [{ cod: 'CX', qtd: 1 }, { cod: 'CH', qtd: 0.1 }] } });
  const outroNome = [{ ...itens[1], un: 'KG' }, { ...itens[0], nome: 'CAIXA 2026' }];
  assert.deepStrictEqual(lerAppNext('l2', '2026-12-15T12:00:00Z', [{ cod: '75070', nome: 'Set', itens: outroNome }]), { novos: 0, mudaram: 0 });
  assert.deepStrictEqual([vale('l2', '75070', '2026-12-20').origem, vale('l2', '75070', '2026-12-20').itens[1].qtd], ['painel', 0.1]);
  // mudou lá de verdade: a do AppNext volta a valer desde a leitura (como a tela promete)
  assert.strictEqual(lerAppNext('l2', '2026-12-16T12:00:00Z', [{ cod: '75070', nome: 'Set', itens: [itens[0], { ...itens[1], qtd: 0.03 }] }]).mudaram, 1);
  assert.deepStrictEqual([vale('l2', '75070', '2026-12-20').origem, vale('l2', '75070', '2026-12-20').desde], ['appnext', '2026-12-16']);
});

test('KIT-SINC-01: a 1ª leitura do AppNext não passa por cima da montagem já feita no painel', () => {
  KS.alterar('l3', { cod: '84010', nome: 'Set Noite', versao: { itens: [{ cod: 'CX', qtd: 1 }], cha: { n: 3, g: 20 } } });
  KS.alterar('l3', { cod: '84011', nome: 'Set Dia', versao: { desde: '2026-12-10', itens: [{ cod: 'CX', qtd: 2 }] } });
  lerAppNext('l3', '2026-12-20T12:00:00Z', ['84010', '84011'].map((cod) => ({ cod, nome: 'Set', itens: [{ cod: 'CX', nome: 'Caixa', qtd: 1 }] })));
  const v = vale('l3', '84010', '2026-12-23');
  assert.deepStrictEqual([v.origem, v.cha], ['painel', { n: 3, g: 20 }]);
  assert.strictEqual(vale('l3', '84011', '2026-12-23').origem, 'painel');
  assert.strictEqual(vale('l3', '84011', '2026-12-01').origem, 'appnext', 'antes da data da loja vale a do AppNext, "desde sempre"');
  // a mesma leitura de novo não cria versão
  assert.deepStrictEqual(lerAppNext('l3', '2026-12-21T12:00:00Z', [{ cod: '84010', nome: 'Set', itens: [{ cod: 'CX', nome: 'Caixa', qtd: 1 }] }]), { novos: 0, mudaram: 0 });
});

test('KIT-PARCIAL-01: Preços — kit com item fora do estoque fica sem custo, como na Rentabilidade (nunca a soma do resto)', async () => {
  const itens = [{ cod: '100', desc: 'Caixa', un: 'UN', tipo: 'IN', custo: 4, qtd: 3 }, { cod: '888', desc: 'Bule', un: 'UN', tipo: 'PN', custo: 40, qtd: 3 }];
  const kits = kit([{ cod: '100', nome: 'Caixa', qtd: 1 }, { cod: '888', nome: 'Bule', qtd: 1 }]);
  const vendas = todoDia('2026-11-01', HOJE, { cod: '9000', nome: 'Set Presente', vt: 100 }), dia = Math.floor(Date.parse(HOJE) / DIA);
  const precos = async (its) => { const { TS, M } = await painel(vendas, its, { kits }); return { custo: M.custo(0), p: TS.__prc(M, null, null).lista.find((x) => x.nome === 'Set Presente') }; };
  const falta = await precos([itens[0]]);
  assert.strictEqual(falta.custo, null);
  assert.strictEqual(falta.p.custoNoDia(dia).v, null, 'antes: R$ 4, só a caixa');
  assert.deepStrictEqual(js(falta.p.custoEv), []);
  const tudo = await precos(itens);
  assert.deepStrictEqual([tudo.custo, tudo.p.custoNoDia(dia).v], [44, 44], 'com tudo no estoque as duas telas dão o mesmo custo');
});

// ======================================= Pedido =======================================
test('PED-EVENTO-ANDA-01: data em andamento conta só os dias que faltam do ano passado (quantidade, R$ e o texto da conta)', async () => {
  // último dia com venda 20/11 → hoje = 21/11; a data vai de 10 a 24/11: faltam 4 dias (21 a 24)
  const bule = { cod: '555', nome: 'Bule', qtd: 10, vt: 100 };
  const vendas = [...todoDia('2025-11-10', '2025-11-24', bule), ...todoDia('2026-11-10', HOJE, bule)];
  const itens = [{ cod: '555', desc: 'Bule', un: 'UN', tipo: 'PN', custo: 20, qtd: 15 }];
  const p = await painel(vendas, itens);
  const R = pedido(p, itens, { modo: 'evento', ev: { id: 'x', nome: 'Festival', de: '11-10', ate: '11-24' } });
  const r = linha(R, '555');
  assert.strictEqual(r.precisa, 40 - 15, '4 dias × 10 un − 15 em estoque (antes: 150 − 15 = 135)');
  assert.match(r.conta, /O Festival já começou: conta só o que falta/);
  assert.match(r.conta, /de 21\/11 a 24\/11: 40 un × crescimento 1,00 = 40 un\. Menos o estoque de 15 un/);
  assert.deepStrictEqual([R.evLyVt, R.evLyFalta, R.evAndando], [1500, 400, true], 'a data inteira e o que falta, em R$');
  // data que começa amanhã: a data inteira, como sempre
  const F = pedido(p, itens, { modo: 'evento', ev: { id: 'y', nome: 'Festival', de: '11-21', ate: '11-24' } });
  assert.deepStrictEqual([linha(F, '555').precisa, F.evLyVt, F.evLyFalta, F.evAndando], [25, 400, 400, false]);
  // com estoque para os dias que faltam, não pede
  const cheio = [{ ...itens[0], qtd: 45 }];
  assert.strictEqual(linha(pedido(await painel(vendas, cheio), cheio, { modo: 'evento', ev: { id: 'x', nome: 'Festival', de: '11-10', ate: '11-24' } }), '555'), undefined);
});

test('PED-KIT-GRUPO-01: item vendido só dentro de kit fica no grupo do que ele é e leva a parte dele da venda e do lucro', async () => {
  const itens = [
    { cod: '100', desc: 'Caixa', un: 'UN', tipo: 'IN', custo: 6, qtd: 0 },
    { cod: '777', desc: 'Mug do kit', un: 'UN', tipo: 'PN', custo: 60, qtd: 0 },
    { cod: '28002', desc: 'Cocktail', un: 'Kg', tipo: 'IN', custo: 1000, qtd: 0 }];
  const kits = kit([{ cod: '100', nome: 'Caixa', qtd: 1 }, { cod: '777', nome: 'Mug', qtd: 1 }, { cod: '28002', nome: 'Cocktail', qtd: 0.02 }]);
  const p = await painel(todoDia('2026-10-22', HOJE, { cod: '9000', nome: 'Set Presente', vt: 200 }), itens, { kits });
  const R = pedido(p, itens, { cmvPct: 60, proporcao: { cha: 100, env: 0, acess: 0 } });
  assert.deepStrictEqual(['100', '777', '28002'].map((c) => linha(R, c).grupo), ['insumo', 'acess', 'cha'], 'antes: acess, insumo, insumo');
  // lucro do kit = 200 − custo (6 + 60 + 20) − deduções da venda, repartido pelo custo dos produtos (60 e 20); a caixa só acompanha
  const lucro = 200 - 86 - p.M.ded.deducoes(0).var, c2 = (v) => Math.round(v * 100) / 100;
  assert.deepStrictEqual(['100', '777', '28002'].map((c) => c2(linha(R, c).lucroDia)), [0, c2(lucro * 0.75), c2(lucro * 0.25)]);
  assert.strictEqual(linha(R, '777').pedir, 0, 'proporção 100% chás: a mug fica fora do valor (antes entrava primeiro, como embalagem)');
  assert.ok(linha(R, '28002').pedir > 0);
  assert.strictEqual(linha(R, '100').motivo, 'completo', 'a caixa acompanha, como o saco do chá');
});

test('PED-NUNCA-01: produto com saldo que nunca vendeu não entra pelo mínimo do AppNext; encomenda, lista de espera e quem já vendeu continuam', async () => {
  const un = (cod, desc, qtd) => ({ cod, desc, un: 'UN', tipo: 'PN', custo: 20, qtd, min: 10 });
  const itens = [un('600', 'Xícara', 3), un('601', 'Prato', 3), un('602', 'Bule', 0), un('603', 'Jarra', 3)];
  // o Prato vendeu uma vez, há mais de dois anos: já vendeu
  const p = await painel([{ d: '2024-03-10', cod: '601', nome: 'Prato', vt: 50 }, { d: HOJE, cod: '1', nome: 'Outro', vt: 10 }], itens);
  const R = pedido(p, itens);
  assert.strictEqual(linha(R, '600'), undefined, 'antes pedia 7, e o Estoque dizia "parado"');
  assert.strictEqual(linha(R, '601').sugerido, 7);
  assert.strictEqual(linha(R, '602').sugerido, 10, 'zerado: o mínimo continua pedindo (a mesma regra do Estoque)');
  const resv = { porCod: { 603: { qtd: 5, saldo: 3, livre: 0, falta: 2, orcs: [{ numero: 7, qtd: 5 }] }, 600: { qtd: 3, saldo: 3, livre: 0, falta: 0, orcs: [] } } };
  const RR = pedido(p, itens, { resv, espera: { 600: { pedidos: 1 } } });
  assert.strictEqual(linha(RR, '603').sugerido, 2, 'só o que falta para a encomenda, sem o mínimo');
  assert.match(linha(RR, '600').conta, /cliente esperando/);
});

// ======================================= Sugestões =======================================
test('SUG-TENTAR-01: "Tentar de novo" que entrou no carrinho devolve a sugestão para "aguardando entrega", e o pedido pode ser confirmado', () => {
  const est = { itens: [{ cod: 'A1', desc: 'Infusor', un: 'UN', qtd: 0 }, { cod: 'A2', desc: 'Bule', un: 'UN', qtd: 0 }] };
  const inicio = new Date().toISOString();
  for (const cod of ['A1', 'A2']) SUG.criar('l4', { cod }, 'ana', 'Ana', est);
  SUG.fechar('l4', [{ cod: 'A1', pedir: 12, site: 'ok' }, { cod: 'A2', pedir: 6, site: 'ok' }], 'dono');
  const antes = js(SUG.ler('l4').itens);
  assert.strictEqual(SUG.resultadoCarrinho('l4', [{ cod: 'A1', status: 'erro' }, { cod: 'A2', status: 'sem_estoque' }]).ok, 2);
  const vend = SUG.lista('l4', 'ana', false).find((s) => s.cod === 'A1').hist.at(-1);
  assert.match(vend.motivo, /erro ao pôr no carrinho/);
  assert.ok(!('qtd' in js(vend)) && !js(vend).espera && !js(vend).por, 'quem só sugere não recebe a quantidade nem quem pediu');
  SUG.resultadoCarrinho('l4', [{ cod: 'A1', status: 'ok' }, { cod: 'A2', status: 'sem_estoque' }]);
  const d = SUG.ler('l4').itens;
  assert.deepStrictEqual(d.find((s) => s.cod === 'A1'), antes.find((s) => s.cod === 'A1'), 'volta como estava antes do erro');
  assert.ok(!d.find((s) => s.cod === 'A2').aguardando, 'o que o site não tem continua para o próximo pedido');
  assert.strictEqual(SUG.confirmarPedido('l4', inicio).ok, 1);
  assert.strictEqual(SUG.ler('l4').itens.find((s) => s.cod === 'A1').aguardando.conf, true);
});

// ======================================= Lotes =======================================
const hoje = C.diaSP();
function lojaComLote(id, item, chegada, qtd, edits) {
  const dir = C.pastaLoja(id), g = (f, x) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), JSON.stringify(x)); };
  g('estoque/atual.json', { em: new Date().toISOString(), itens: [{ un: 'Kg', custo: 100, ...item }] });
  g('estoque/compras.json', { notas: [{ nf: '55', entrada: chegada, emissao: chegada, motivo: 'Compra', status: 'Concluída', fornecedor: 'F', itens: [{ cod: item.cod, qtd, custo: 100 }] }] });
  g('validade/lotes.json', edits);
  return dir;
}
test('LOTE-RESUMO-01: no resumo diário cada parte do lote aberto sai com a quantidade e a data dela', () => {
  // lata com 0,4 kg perto de vencer + 3 kg fechados que valem por muito tempo
  const c1 = soma(hoje, -172), ch1 = `55|27001|${c1}`;
  lojaComLote('l1', { cod: '27001', desc: 'CHA VERDE X', qtd: 3.4 }, c1, 10, { lotes: { [ch1]: { validade: soma(hoje, 300) } }, aberturas: { [ch1 + '#7']: { dia: c1, por: 'x' } } });
  const a = LOT.linhasResumo('l1');
  assert.ok(a.some((x) => x.includes('🔴 Menos de 30 dias: 1 lote(s), 0,4 kg')), a.join('\n'));
  assert.match(a.find((x) => x.startsWith('•')), /CHA VERDE X: 0,4 kg · vence em \d+ d/);
  assert.strictEqual(a.filter((x) => x.startsWith('•')).length, 1);
  // lata recém-aberta e 2 kg fechados com o pacote vencendo em poucos dias: antes o resumo não dizia nada
  const c2 = soma(hoje, -347), ch2 = `55|27002|${c2}`;
  lojaComLote('l2', { cod: '27002', desc: 'CHA PRETO Y', qtd: 2.3 }, c2, 5, { lotes: {}, aberturas: { [ch2 + '#3']: { dia: soma(hoje, -30), por: 'x' } } });
  const b = LOT.linhasResumo('l2');
  assert.ok(b.some((x) => x.includes('🔴 Menos de 30 dias: 1 lote(s), 2 kg')), b.join('\n'));
  assert.match(b.find((x) => x.startsWith('•')), /CHA PRETO Y: 2 kg · vence em \d+ d/);
});

test('LOTE-SEM-LEITURA-01: estoque ou notas que não deram para ler não mandam as aberturas dos chás para o histórico', () => {
  const c = soma(hoje, -100), ch = `55|27001|${c}`, aberturas = { [ch + '#7']: { dia: soma(hoje, -20), por: 'ana' } };
  for (const f of ['estoque/atual.json', 'estoque/compras.json']) {
    const dir = lojaComLote('l5', { cod: '27001', desc: 'CHA VERDE X', qtd: 3.4 }, c, 10, { lotes: {}, aberturas });
    fs.writeFileSync(path.join(dir, f), '{ "em": "2026-');
    assert.deepStrictEqual(LOT.observarAberturas('l5'), []);
    const d = JSON.parse(fs.readFileSync(path.join(dir, 'validade/lotes.json'), 'utf8'));
    assert.deepStrictEqual([d.aberturas, d.historico || []], [aberturas, []], f);
  }
});

test('PED-KIT-PROP-01: na proporção automática a venda do kit é dividida entre os grupos dos produtos de dentro, e a soma continua igual às vendas', async () => {
  const itens = [
    { cod: '100', desc: 'Caixa', un: 'UN', tipo: 'IN', custo: 6, qtd: 0 },
    { cod: '777', desc: 'Mug do kit', un: 'UN', tipo: 'PN', custo: 60, qtd: 0 },
    { cod: '28002', desc: 'Cocktail', un: 'Kg', tipo: 'IN', custo: 1000, qtd: 0 }];
  const vendas = todoDia('2026-10-22', HOJE, { cod: '9000', nome: 'Set Presente', vt: 200 });
  const c2 = (v) => Math.round(v * 100) / 100;
  const R = pedido(await painel(vendas, itens, { kits: kit([{ cod: '100', nome: 'Caixa', qtd: 1 }, { cod: '777', nome: 'Mug', qtd: 1 }, { cod: '28002', nome: 'Cocktail', qtd: 0.02 }]) }), itens, { cmvPct: 60 });
  // custo dos produtos: mug 60 e chá 20 (a caixa só acompanha) → 75% acessório e 25% chá; antes 100% no grupo do kit
  assert.deepStrictEqual(['cha', 'env', 'acess'].map((g) => c2(R.shareVendas[g])), [0.25, 0, 0.75]);
  assert.strictEqual(c2(R.fatG.cha + R.fatG.env + R.fatG.acess), c2(R.vendasN));
  // kit só com embalagem (ou sem custo): fica no grupo dele, nada se perde
  const S = pedido(await painel(vendas, itens, { kits: kit([{ cod: '100', nome: 'Caixa', qtd: 1 }]) }), itens, { cmvPct: 60 });
  assert.deepStrictEqual([c2(S.shareVendas.acess), c2(S.fatG.acess)], [1, c2(S.vendasN)]);
});
