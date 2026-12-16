'use strict';
/* Regras do ESTOQUE e dos custos do servidor que estavam sem teste ou com teste parcial:
   PRC-19 (histórico de custo só anota mudanças), PRC-20 (compras = notas "Compra" concluídas), PRC-22 (item que some da
   planilha fica com 0 e mantém o custo), PRC-34 (cadastro: composto vale sobre simples), EST-24 (contagem por lote vira ponto
   de partida), EST-07 (nota lançada depois da planilha, na tela Estoque), EST-51 (quantidade a pedir), EST-28 ("Vender
   primeiro" na Promoção) e, pelas rotas de verdade, EST-32 / PRC-02 (contagem cega, vendedora sem custo nem quantidade do
   sistema), EST-38 (etapas do inventário) e EST-ABERTO-02 (permissão da correção da abertura).
   Sem mudar código de produção. Os módulos do servidor gravam numa pasta de rascunho (apagada no fim); as telas rodam no
   Node (vm) com um TS falso (harness COPIADO de estoque-regras.test.js e pedido-regras.test.js, de propósito, para não
   acoplar os arquivos); o servidor de verdade sobe numa porta da faixa 7300–7399. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawn } = require('child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'est-regras2-'));
process.env.DATA_DIR = path.join(TMP, 'mod');
process.env.CONFIG_FILE = path.join(TMP, 'mod', 'lojas.json');
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'e1', nome: 'Loja 1' }], usuarios: {} }));
const C = require('../../src/config');
const ES = require('../../src/estoque');
const TAB = require('../../src/tabela');
const ExcelJS = require('exceljs');

const JS = path.join(__dirname, '../../public/js');
const js = (x) => JSON.parse(JSON.stringify(x));
const perto = (a, b, msg, tol = 1e-6) => assert.ok(a != null && Math.abs(a - b) < tol, `${msg || ''} esperado ${b}, veio ${a}`);
const espera = (ms = 40) => new Promise((ok) => setTimeout(ok, ms));

/** planilha "Estoque Atual" do AppNext: linhas [cod, desc, un, qtd × 1000, custo] */
async function planilhaEstoque(titulo, linhas) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Estoque');
  ws.addRow([`NextSoft - Estoque Atual ( ${titulo} )`]);
  ws.addRow(['Código', 'Descrição', 'Unidade', 'Quantidade', 'Custo Unitário']);
  for (const l of linhas) ws.addRow(l);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const pastaEst = (id) => path.join(C.pastaLoja(id), 'estoque');

// ======================= PRC-19: histórico de custo =======================
test('PRC-19: histórico de custo do estoque só anota mudanças (um ponto por dia, o último do dia vale; sem custo não entra)', async () => {
  const id = 'h19';
  await ES.importar(id, await planilhaEstoque('10/11/2026, 10:00:00', [['A', 'Bule', 'UN', 5000, 10], ['B', 'Caneca', 'UN', 3000, 0], ['K', 'Chá', 'Kg', 500, 200]]));
  assert.deepStrictEqual(ES.historico(id), { A: [['2026-11-10', 10]], K: [['2026-11-10', 200]] }, 'item sem custo (0) não entra');
  // outro dia, mesmo custo (diferença < R$ 0,005): nada novo
  await ES.importar(id, await planilhaEstoque('11/11/2026, 10:00:00', [['A', 'Bule', 'UN', 4000, 10.004], ['B', 'Caneca', 'UN', 3000, 0], ['K', 'Chá', 'Kg', 400, 200]]));
  assert.deepStrictEqual(ES.historico(id), { A: [['2026-11-10', 10]], K: [['2026-11-10', 200]] });
  // custo mudou: ponto novo na data da planilha; no mesmo dia outra mudança troca o ponto do dia
  await ES.importar(id, await planilhaEstoque('12/11/2026, 09:00:00', [['A', 'Bule', 'UN', 4000, 12], ['B', 'Caneca', 'UN', 3000, 0], ['K', 'Chá', 'Kg', 400, 200]]));
  await ES.importar(id, await planilhaEstoque('12/11/2026, 18:00:00', [['A', 'Bule', 'UN', 4000, 12.5], ['B', 'Caneca', 'UN', 3000, 7], ['K', 'Chá', 'Kg', 400, 200]]));
  assert.deepStrictEqual(ES.historico(id), { A: [['2026-11-10', 10], ['2026-11-12', 12.5]], B: [['2026-11-12', 7]], K: [['2026-11-10', 200]] });
  // a data é a de Brasília: 22:30 de 13/11 (01:30 UTC de 14/11) fica em 13/11
  await ES.importar(id, await planilhaEstoque('13/11/2026, 22:30:00', [['A', 'Bule', 'UN', 4000, 13], ['B', 'Caneca', 'UN', 3000, 7], ['K', 'Chá', 'Kg', 400, 200]]));
  assert.deepStrictEqual(ES.historico(id).A.slice(-1), [['2026-11-13', 13]]);
  // no máximo 60 pontos por item: os mais antigos saem
  for (let k = 0; k < 65; k++) {
    const d = new Date(Date.UTC(2026, 11, 1 + k));
    const t = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}, 10:00:00`;
    await ES.importar(id, await planilhaEstoque(t, [['A', 'Bule', 'UN', 4000, 20 + k], ['B', 'Caneca', 'UN', 3000, 7], ['K', 'Chá', 'Kg', 400, 200]]));
  }
  const h = ES.historico(id).A;
  assert.strictEqual(h.length, 60);
  assert.deepStrictEqual(h[h.length - 1], ['2027-02-03', 84]);
});

test('PRC-19: primeira importação com estoque antigo e sem histórico: o estoque que já existia vira o ponto de partida', async () => {
  const id = 'h19b';
  fs.mkdirSync(pastaEst(id), { recursive: true });
  fs.writeFileSync(path.join(pastaEst(id), 'atual.json'), JSON.stringify({ em: '2026-10-01T13:00:00Z', itens: [{ cod: 'A', desc: 'Bule', un: 'UN', qtd: 2, custo: 8 }] }));
  await ES.importar(id, await planilhaEstoque('05/10/2026, 10:00:00', [['A', 'Bule', 'UN', 2000, 9]]));
  assert.deepStrictEqual(ES.historico(id), { A: [['2026-10-01', 8], ['2026-10-05', 9]] });
});

// ======================= PRC-22: item que some da planilha =======================
test('PRC-22: item que some da planilha fica com quantidade 0, marcado, e mantém o custo (e o histórico)', async () => {
  const id = 'z22';
  await ES.importar(id, await planilhaEstoque('10/11/2026, 10:00:00', [['A', 'Bule', 'UN', 5000, 10], ['B', 'Caneca', 'UN', 3000, 15], ['C', 'Pires', 'UN', 1000, 4]]));
  const r = await ES.importar(id, await planilhaEstoque('11/11/2026, 10:00:00', [['A', 'Bule', 'UN', 4000, 10]]));
  assert.deepStrictEqual([r.itens, r.zerados], [1, 2]);
  const it = Object.fromEntries(ES.atual(id).itens.map((i) => [i.cod, i]));
  assert.deepStrictEqual([it.B.qtd, it.B.custo, it.B.zerado], [0, 15, true]);
  assert.deepStrictEqual([it.C.qtd, it.C.custo, it.C.zerado], [0, 4, true]);
  assert.deepStrictEqual([it.A.qtd, it.A.zerado], [4, undefined]);
  assert.deepStrictEqual(ES.historico(id).B, [['2026-11-10', 15]], 'o custo que sumiu não vira ponto novo');
  // volta na planilha seguinte com saldo: deixa de ser zerado
  await ES.importar(id, await planilhaEstoque('12/11/2026, 10:00:00', [['A', 'Bule', 'UN', 4000, 10], ['B', 'Caneca', 'UN', 2000, 15]]));
  const it2 = Object.fromEntries(ES.atual(id).itens.map((i) => [i.cod, i]));
  assert.deepStrictEqual([it2.B.qtd, it2.B.zerado], [2, undefined]);
  assert.deepStrictEqual([it2.C.qtd, it2.C.custo, it2.C.zerado], [0, 4, true], 'continua guardado, ainda com o custo');
});

// ======================= PRC-20: compras =======================
test('PRC-20: compras = só notas de motivo "Compra" e status concluído, por código, em ordem de data, sem item sem custo ou quantidade', () => {
  const id = 'c20';
  fs.mkdirSync(pastaEst(id), { recursive: true });
  fs.writeFileSync(path.join(pastaEst(id), 'compras.json'), JSON.stringify({ atualizado: '2026-11-20T12:00:00Z', desde: '2025-11-01', notas: [
    { nf: 3, entrada: '2026-11-10T09:00:00', status: 'Concluída', motivo: 'Compra', fornecedor: 'TSB FRANQUIAS', itens: [{ cod: 'A', custo: 10.456, qtd: 2 }, { cod: 'B', custo: 0, qtd: 1 }, { cod: 'C', custo: 5, qtd: 0 }] },
    { nf: 1, emissao: '2026-09-01', status: 'Concluido', motivo: 'COMPRA DE MERCADORIA', fornecedor: 'OUTRO', itens: [{ cod: 'A', custo: 9, qtd: 1 }] },  // sem entrada: vale a emissão
    { nf: 4, entrada: '2026-11-11', status: 'Pendente', motivo: 'Compra', itens: [{ cod: 'A', custo: 99, qtd: 1 }] },                                    // não concluída
    { nf: 5, entrada: '2026-11-12', status: 'Concluída', motivo: 'Devolução', itens: [{ cod: 'A', custo: 77, qtd: 1 }] },                              // não é compra
    { nf: 6, entrada: '2026-11-12', status: 'Concluída', motivo: 'Transferência', itens: [{ cod: 'D', custo: 3, qtd: 1 }] },
    { nf: 7, entrada: 'ontem', status: 'Concluída', motivo: 'Compra', itens: [{ cod: 'E', custo: 3, qtd: 1 }] },                                         // data ilegível
  ] }));
  const c = ES.compras(id);
  assert.deepStrictEqual(c.itens, { A: [['2026-09-01', 9, 1, 1, 'OUTRO'], ['2026-11-10', 10.456, 3, 2, 'TSB FRANQUIAS']] }); // custo com 4 casas (COMP-CUSTO-4C-01), não a centavos
  assert.deepStrictEqual([c.atualizado, c.desde, c.notas], ['2026-11-20T12:00:00Z', '2025-11-01', 6]);
  // a lista inteira de notas (tela Notas fiscais) continua com todas
  assert.strictEqual(ES.notas(id).notas.length, 6);
  assert.strictEqual(ES.compras('nao-existe'), null);
});

// ======================= PRC-34: cadastro de preços =======================
async function planilhaCadastro(titulo, linhas) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Produtos');
  ws.addRow([titulo]);
  ws.addRow(['Código', 'Código de Barras', 'Descrição', 'Unidade', 'Grupo', 'Subgrupo', 'Preço']);
  for (const l of linhas) ws.addRow(l);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
test('PRC-34: importação do cadastro — tipo pelo título, Produtos e Compostos juntos, o composto vale quando o código repete', async () => {
  const id = 't34';
  const r1 = await TAB.importar(id, await planilhaCadastro('NextSoft - Produtos ( 10/11/2026, 10:00:00 )', [
    ['500', '7890000000500', 'Infusor', 'UN', 'ACESSÓRIOS', 'Infusores', 'R$ 50,00'],
    ['500', '', 'Infusor repetido', 'UN', 'ACESSÓRIOS', '-', 'R$ 1,00'],                // código repetido na mesma planilha: vale o primeiro
    ['31020', '-', 'Valeriana Garden', 'KG', 'MATÉRIA PRIMA', '-', '0,00'],
    ['X1', '', 'Kit', 'UN', 'KITS', '', '80'],
  ]));
  assert.deepStrictEqual([r1.tipo, r1.itens, r1.comPreco], ['simples', 3, 2]);
  const r2 = await TAB.importar(id, await planilhaCadastro('NextSoft - Produtos Compostos ( 10/11/2026, 11:00:00 )', [
    ['310201', '', 'Valeriana Garden 50G', 'UN', 'INFUSÕES', 'Pacotes', '25,90'],
    ['X1', '', 'Kit (composto)', 'UN', 'KITS', 'Kits', '99,90'],
  ]));
  assert.strictEqual(r2.tipo, 'compostos');
  const res = TAB.resumo(id);
  const it = Object.fromEntries(res.itens.map((i) => [i.cod, i]));
  assert.deepStrictEqual([it['500'].desc, it['500'].preco, it['500'].barras, it['500'].sub, it['500'].composto], ['Infusor', 50, '7890000000500', 'Infusores', false]);
  assert.deepStrictEqual([it['31020'].barras, it['31020'].sub], ['', ''], '"-" vira vazio');
  assert.deepStrictEqual([it['310201'].preco, it['310201'].composto], [25.9, true]);
  assert.deepStrictEqual([it.X1.desc, it.X1.preco, it.X1.composto], ['Kit (composto)', 99.9, true], 'o composto vale sobre o simples');
  assert.strictEqual(res.itens.length, 4);
  assert.deepStrictEqual([res.simples.n, res.compostos.n], [3, 2]);
  // importar de novo uma lista não apaga a outra
  await TAB.importar(id, await planilhaCadastro('NextSoft - Produtos ( 12/11/2026, 10:00:00 )', [['500', '', 'Infusor', 'UN', 'ACESSÓRIOS', '', '55,00']]));
  const it2 = Object.fromEntries(TAB.resumo(id).itens.map((i) => [i.cod, i]));
  assert.deepStrictEqual([it2['500'].preco, it2['310201'].preco, it2.X1.preco], [55, 25.9, 99.9]);
  assert.ok(!it2['31020'], 'o simples novo substitui o simples antigo inteiro');
  // planilha sem as colunas: erro claro
  const wb = new ExcelJS.Workbook(); wb.addWorksheet('x').addRow(['Nome', 'Valor']);
  await assert.rejects(TAB.importar(id, Buffer.from(await wb.xlsx.writeBuffer())), /Código.*Preço/);
});

test('PRC-34: o histórico do preço segue o que vale — código nos dois cadastros com preços diferentes não alterna', async () => {
  const id = 't34b';
  await TAB.importar(id, await planilhaCadastro('NextSoft - Produtos Compostos ( 10/11/2026, 11:00:00 )', [['X1', '', 'Kit (composto)', 'UN', 'KITS', 'Kits', '99,90']]));
  await TAB.importar(id, await planilhaCadastro('NextSoft - Produtos ( 11/11/2026, 10:00:00 )', [['X1', '', 'Kit', 'UN', 'KITS', '', '80,00']]));
  const res = TAB.resumo(id);
  assert.strictEqual(res.itens.find((i) => i.cod === 'X1').preco, 99.9, 'o resumo usa o composto');
  assert.deepStrictEqual(res.historico.X1, [['2026-11-10', 99.9]], 'o histórico também');
});

// ======================= EST-24: contagem por lote vira ponto de partida =======================
test('EST-24: contagem por lote importada no AppNext vira o ponto de partida dos lotes do chá (só depois da planilha seguinte)', () => {
  const INV = require('../../src/inventario');
  const LOT = require('../../src/lotes');
  const id = 'l24';
  const gravarEstoque = (em) => { fs.mkdirSync(pastaEst(id), { recursive: true }); fs.writeFileSync(path.join(pastaEst(id), 'atual.json'), JSON.stringify({ em, itens: [{ cod: '80149', desc: 'VALERIANA', un: 'Kg', qtd: 2.5, custo: 120 }] })); };
  gravarEstoque(new Date(Date.now() - 3600e3).toISOString());
  fs.writeFileSync(path.join(pastaEst(id), 'compras.json'), JSON.stringify({ notas: [
    { nf: 100, entrada: '2025-12-01', status: 'Concluída', motivo: 'Compra', fornecedor: 'TSB', itens: [{ cod: '80149', nome: 'VALERIANA', un: 'Kg', custo: 118, qtd: 1 }] },
    { nf: 200, entrada: '2026-03-10', status: 'Concluída', motivo: 'Compra', fornecedor: 'TSB', itens: [{ cod: '80149', nome: 'VALERIANA', un: 'Kg', custo: 120, qtd: 2 }] },
  ] }));
  const dist = () => Object.fromEntries(LOT.daLoja(id).lotes.filter((l) => l.cod === '80149').map((l) => [l.entrada, l.saldo]));
  // sem contagem: o estoque sai do mais antigo (2 kg de março, 0,5 kg de dezembro)
  assert.deepStrictEqual(dist(), { '2025-12-01': 0.5, '2026-03-10': 2 });
  const chave = (e) => LOT.daLoja(id).lotes.find((l) => l.entrada === e).chave;
  const kDez = chave('2025-12-01'), kMar = chave('2026-03-10');
  // a equipe conta por lote: 1 kg de dezembro e 1,5 kg de março (total 2,5 = o AppNext)
  const cat = INV.catalogo(ES.atual(id), null, []);
  const c = INV.criar(id, { cods: ['80149'] }, 'ger', cat, 'gerente').ok;
  assert.ok(INV.contar(id, c.id, '80149', null, 'ger', { [kDez]: 1, [kMar]: 1.5 }).ok);
  assert.strictEqual(INV.ler(id, c.id).itens[0].cont, 2.5, 'o total é a soma dos lotes');
  // contagem aberta ou só com a planilha gerada: ainda não vale
  INV.marcarGerado(id, c.id, 'ger', INV.linhasPlanilha(INV.ler(id, c.id), ES.atual(id), cat));
  assert.deepStrictEqual(dist(), { '2025-12-01': 0.5, '2026-03-10': 2 });
  // importada no AppNext, mas o estoque do painel ainda é de antes da importação: não vale
  assert.ok(INV.acao(id, c.id, 'importado', 'ger').ok);
  assert.deepStrictEqual(dist(), { '2025-12-01': 0.5, '2026-03-10': 2 });
  // planilha de estoque nova (depois da importação): a contagem por lote é o ponto de partida
  gravarEstoque(new Date(Date.now() + 3600e3).toISOString());
  assert.deepStrictEqual(dist(), { '2025-12-01': 1, '2026-03-10': 1.5 });
  // depois disso a venda sai do mais antigo: o AppNext caiu para 2 kg → 0,5 kg sai de dezembro
  fs.writeFileSync(path.join(pastaEst(id), 'atual.json'), JSON.stringify({ em: new Date(Date.now() + 7200e3).toISOString(), itens: [{ cod: '80149', desc: 'VALERIANA', un: 'Kg', qtd: 2, custo: 120 }] }));
  assert.deepStrictEqual(dist(), { '2025-12-01': 0.5, '2026-03-10': 1.5 });
  // quantidade inválida num lote: recusa (nada muda)
  const c2 = INV.criar(id, { cods: ['80149'] }, 'ger', cat, 'gerente').ok;
  assert.match(INV.contar(id, c2.id, '80149', null, 'ger', { [kDez]: 'abc' }).erro, /inválida no lote/);
});

// ======================= EST-51: quantidade a pedir (Pedido) =======================
/** core.js + pedido.js num contexto novo; `calcular` exposto só aqui (cópia do harness de pedido-regras.test.js) */
function carregarPedido() {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' }; var document = { addEventListener() {}, title: 'Painel', hidden: false };", ctx);
  vm.runInContext(fs.readFileSync(path.join(JS, 'core.js'), 'utf8'), ctx, { filename: 'core.js' });
  vm.runInContext('TS.pages = TS.pages || {};', ctx);
  vm.runInContext(fs.readFileSync(path.join(JS, 'notasdepois.js'), 'utf8'), ctx, { filename: 'notasdepois.js' });
  const src = fs.readFileSync(path.join(JS, 'pedido.js'), 'utf8');
  const marca = '  // ---------- tela ----------';
  assert.ok(src.includes(marca), 'pedido.js mudou: o teste procura a marca "// ---------- tela ----------" depois de calcular()');
  vm.runInContext(src.replace(marca, '  TS.__ped = { calcular, setVal: (v) => { VAL = v; } };\n' + marca), ctx, { filename: 'pedido.js' });
  return vm.runInContext('TS', ctx);
}
const PT = carregarPedido();
const FIMP = '2026-11-20';
const antesP = (n) => PT.dayToIso(PT.isoToDay(FIMP) - n);
/** TS.db e motor M mínimos: vendas { d, cons: [[cod, q]] } (como em pedido-regras.test.js) */
function cenarioPedido(vendas, estoque) {
  const itens = new Map(estoque.map((it) => [String(it.cod), it]));
  const db = { n: vendas.length, day: [], vt: [], cat: [], grupo: [], ym: [], D: { cat: ['LOJA'] } };
  for (const v of vendas) { db.day.push(PT.isoToDay(v.d)); db.vt.push(0); db.ym.push(v.d.slice(0, 7)); db.cat.push(0); db.grupo.push(v.cha ? 0 : 1); }
  db.maxDay = PT.isoToDay(FIMP); db.minDay = db.maxDay - 100;
  PT.db = db;
  PT.rules = { ids: { eg: new Set([9]), chaTotal: new Set([0]) } };
  PT.classeOficial = () => ({ get: () => undefined, meses: 6 });
  return { ded: null, taxa: () => false, casar: () => null, custo: () => null, custoHoje: () => null,
    consumo: (i) => (vendas[i].cons || []).map(([cod, q]) => [itens.get(String(cod)), q]), porCod: itens };
}
/** 30 dias seguidos de consumo de q por dia do produto */
const porDia = (cod, q, cha = false) => Array.from({ length: 30 }, (_, k) => ({ d: antesP(k), cha, cons: [[cod, q]] }));
function pedido(estoque, vendas, { catalogo = null, ecfg = { entregaDias: 7 }, dias = 14, nd = null } = {}) {
  PT.__ped.setVal(new Map());
  return PT.__ped.calcular(cenarioPedido(vendas, estoque), { itens: estoque }, ecfg, catalogo, { dias, folgaPct: 10, cmvPct: null, crescimentoPct: null, proporcao: null }, 'reposicao', null, null, {}, null, {}, nd);
}
const lin = (R, cod) => R.linhas.find((r) => String(r.cod) === String(cod) && !r.obrig);

test('EST-51: quantidade a pedir — chá a granel em quilo inteiro, o resto no múltiplo do site, sempre para cima, dentro do mínimo e do máximo', () => {
  const est = [
    { cod: 'K1', desc: 'Chá A', un: 'Kg', custo: 100, qtd: 0.6 },   // 0,03 kg/dia × 21 − 0,6 = 0,03 → 1 kg
    { cod: 'K2', desc: 'Chá B', un: 'Kg', custo: 100, qtd: 0.6 },   // 0,1 × 21 − 0,6 = 1,5 → 2 kg
    { cod: 'K3', desc: 'Chá C', un: 'Kg', custo: 100, qtd: 0.6 },   // 1,5 kg com múltiplo 0,5 no site: ainda quilo inteiro → 2
    { cod: 'K4', desc: 'Chá D', un: 'Kg', custo: 100, qtd: 0.6 },   // 1,5 kg com múltiplo 2 no site → 2
    { cod: 'U1', desc: 'Bule', un: 'UN', custo: 40, qtd: 5 },       // 1/dia × 21 − 5 = 16
    { cod: 'U2', desc: 'Caneca', un: 'UN', custo: 20, qtd: 5 },     // 16 com múltiplo 6 → 18
    { cod: 'U3', desc: 'Pires', un: 'UN', custo: 10, qtd: 19 },     // 2 com mínimo 4 do site → 4
    { cod: 'U4', desc: 'Prato', un: 'UN', custo: 10, qtd: 5 },      // 16 com máximo 10 e múltiplo 3 → 9
    { cod: 'U5', desc: 'Copo', un: 'UN', custo: 10, qtd: 0 },       // 0,5/dia × 21 = 10,5 → 11
  ];
  const vendas = [...porDia('K1', 0.03, true), ...porDia('K2', 0.1, true), ...porDia('K3', 0.1, true), ...porDia('K4', 0.1, true),
    ...porDia('U1', 1), ...porDia('U2', 1), ...porDia('U3', 1), ...porDia('U4', 1), ...porDia('U5', 0.5)];
  const catalogo = { itens: [
    { cod: 'K3', nome: 'Chá C', disp: true, preco: 100, mult: 0.5 }, { cod: 'K4', nome: 'Chá D', disp: true, preco: 100, mult: 2 },
    { cod: 'U2', nome: 'Caneca', disp: true, preco: 20, mult: 6 }, { cod: 'U3', nome: 'Pires', disp: true, preco: 10, mult: 1, min: 4 },
    { cod: 'U4', nome: 'Prato', disp: true, preco: 10, mult: 3, max: 10 },
  ] };
  const R = pedido(est, vendas, { catalogo });
  const s = (cod) => lin(R, cod).sugerido;
  assert.strictEqual(s('K1'), 1, 'chá a granel: 1 kg inteiro');
  assert.strictEqual(s('K2'), 2);
  assert.strictEqual(s('K3'), 2, 'múltiplo quebrado no site não deixa o granel sair do quilo inteiro');
  assert.strictEqual(s('K4'), 2);
  perto(lin(R, 'K2').precisa, 1.5, 'o "precisa" continua a conta sem arredondar');
  assert.match(lin(R, 'K2').conta, /Chá a granel só em quilo inteiro\./);
  assert.strictEqual(s('U1'), 16);
  assert.strictEqual(s('U2'), 18, 'múltiplo 6, para cima');
  assert.strictEqual(s('U3'), 4, 'mínimo do site');
  assert.strictEqual(s('U4'), 9, 'máximo 10 no múltiplo 3 → 9');
  assert.strictEqual(s('U5'), 11, 'unidade para cima');
  // sem catálogo do site: múltiplo 1
  assert.strictEqual(lin(pedido(est, vendas), 'U2').sugerido, 16);
});

test('EST-51: o prazo da conta do Pedido continua o do Pedido (pcfg.dias), não a cobertura do Estoque (decisão do dono, 29/11/2026)', () => {
  const est = [{ cod: 'U1', desc: 'Bule', un: 'UN', custo: 40, qtd: 5 }];
  const R = pedido(est, porDia('U1', 1), { ecfg: { entregaDias: 7, coberturaDias: 21 }, dias: 14 });
  assert.strictEqual(lin(R, 'U1').sugerido, 16, '1/dia × (7 de entrega + 14 do Pedido) − 5 = 16; a cobertura de 21 do Estoque não entra');
  assert.match(lin(R, 'U1').conta, /7 dias de entrega \+ 14 dias até o próximo pedido/);
});

test('EST-51: o Pedido desconta as notas de entrada lançadas depois da planilha (a mesma conta do Estoque, EST-07) e diz qual nota', () => {
  const est = [{ cod: 'U1', desc: 'Bule', un: 'UN', custo: 40, qtd: 5 }, { cod: 'U2', desc: 'Caneca', un: 'UN', custo: 20, qtd: 5 },
    { cod: 'K1', desc: 'Chá A', un: 'Kg', custo: 100, qtd: 0.6 }, { cod: 'U3', desc: 'Pires', un: 'UN', custo: 10, qtd: 5 }];
  const notas = [
    { nf: 301, entrada: '2026-11-21T09:00:00', status: 'Concluída', motivo: 'Compra', itens: [{ cod: 'U1', qtd: 6 }, { cod: 'K1', qtd: 1 }] },  // depois: desconta
    { nf: 302, entrada: '2026-11-22', status: 'Concluída', motivo: 'Devolução de cliente', itens: [{ cod: 'U1', qtd: 2 }] },                  // depois: soma
    { nf: 303, entrada: '2026-11-20', status: 'Concluída', motivo: 'Compra', itens: [{ cod: 'U2', qtd: 6 }] },                              // mesmo dia: talvez já no saldo, não desconta
    { nf: 304, entrada: '2026-11-23', status: 'Em digitação', motivo: 'Compra', itens: [{ cod: 'U3', qtd: 9 }] },                           // não concluída
    { nf: 305, entrada: '2026-11-19', status: 'Concluída', motivo: 'Compra', itens: [{ cod: 'U3', qtd: 9 }] },                              // antes: já no saldo
  ];
  const nd = PT.notasDepois(notas, '2026-11-20T13:00:00Z');
  const vendas = [...porDia('U1', 1), ...porDia('U2', 1), ...porDia('K1', 0.1, true), ...porDia('U3', 1)];
  const sem = pedido(est, vendas), com = pedido(est, vendas, { nd });
  assert.strictEqual(lin(sem, 'U1').sugerido, 16);
  assert.strictEqual(lin(com, 'U1').sugerido, 8, '16 − 6 da NF 301 − 2 da NF 302');
  assert.strictEqual(lin(com, 'U1').chegou, 8);
  assert.match(lin(com, 'U1').conta, /6 un que já chegaram na NF 301 de 21\/11 \(Compra\) − 2 un que já chegaram na NF 302 de 22\/11 \(Devolução de cliente\), ainda fora da planilha/);
  assert.strictEqual(lin(com, 'U2').sugerido, lin(sem, 'U2').sugerido, 'nota do mesmo dia da planilha pode já estar no saldo: não desconta');
  assert.ok(!lin(com, 'U2').chegou);
  assert.strictEqual(lin(com, 'U3').sugerido, lin(sem, 'U3').sugerido, 'não concluída e de antes da planilha: não descontam');
  // chá a granel: 0,1 × 21 − 0,6 − 1 = 0,5 → 1 kg (sem a nota: 1,5 → 2 kg)
  assert.strictEqual(lin(sem, 'K1').sugerido, 2);
  assert.strictEqual(lin(com, 'K1').sugerido, 1);
  // com tudo o que precisa já chegado, o produto sai da lista de reposição
  const cheio = PT.notasDepois([{ nf: 306, entrada: '2026-11-21', status: 'Concluída', motivo: 'Compra', itens: [{ cod: 'U1', qtd: 30 }] }], '2026-11-20T13:00:00Z');
  assert.strictEqual(lin(pedido(est, vendas, { nd: cheio }), 'U1'), undefined);
});

test('EST-07: notasDepois — uma conta só para Estoque e Pedido: concluída, entrada no dia da planilha ou depois; só a de depois é descontada', () => {
  const { notasDepois, notaTxt } = require('../../public/js/notasdepois.js');
  const notas = [
    { nf: 1, entrada: '2026-11-21', status: 'Concluída', motivo: 'Devolução de cliente', itens: [{ cod: 7, qtd: 2 }] },
    { nf: 2, entrada: '2026-11-20T08:00:00', status: 'concluída', motivo: 'Compra', itens: [{ cod: '7', qtd: 3 }] },
    { nf: 3, entrada: '2026-11-25', status: 'Em digitação', itens: [{ cod: '7', qtd: 50 }] },
    { nf: 4, entrada: '2026-11-19', status: 'Concluída', itens: [{ cod: '7', qtd: 50 }] },
  ];
  // planilha às 23h de São Paulo de 20/11 (02:00Z de 21/11): o dia que vale é o de São Paulo
  const r = notasDepois(notas, '2026-11-21T02:00:00Z');
  assert.strictEqual(r.diaPlanilha, '2026-11-20');
  assert.deepStrictEqual(r.novas.map((n) => n.nf), [1, 2]);
  assert.deepStrictEqual(r.depois.map((n) => n.nf), [1]);
  assert.strictEqual(r.mesmo, 1);
  assert.strictEqual(r.porCod.get('7').length, 2);
  assert.strictEqual(r.chegou(7), 2, 'só a de depois do dia da planilha');
  assert.strictEqual(notaTxt(r.depoisDe('7')[0]), 'NF 1 (Devolução de cliente, entrada em 21/11)');
  assert.strictEqual(notasDepois(notas, null).chegou('7'), 0, 'sem data da planilha: nada');
  assert.strictEqual(notasDepois(null, '2026-11-20T12:00:00Z').novas.length, 0);
});

// ======================= telas no vm (Estoque e Promoção) =======================
const LOJA = 'LOJA TESTE', HOJE = '2026-11-20';
const PECAS = `
class N {
  constructor(tag, attrs, kids) { this.tag = tag; this.attrs = attrs || {}; this.kids = []; this.isConnected = true; this.value = this.attrs.value ?? '';
    this.style = {}; this.dataset = {}; this.classList = { toggle() {}, add() {}, remove() {}, contains() { return false; } }; this.append(...kids); }
  append(...k) { for (const x of k.flat(Infinity)) if (x != null && x !== false) this.kids.push(x); }
  prepend(...k) { this.kids.unshift(...k.filter((x) => x != null && x !== false)); }
  replaceChildren(...k) { this.kids = []; this.append(...k); }
  remove() {} after() {} addEventListener() {} setAttribute() {} replaceWith() {} querySelector() { return null; } querySelectorAll() { return []; } scrollIntoView() {}
  click() {}
  get textContent() { return this.kids.map((k) => (k && typeof k === 'object' && 'kids' in k ? k.textContent : String(k))).join(''); }
}
TS.h = (tag, attrs, ...kids) => new N(tag, attrs, kids);
TS.card = (titulo, sub, ...k) => new N('card', { titulo, sub }, k);
TS.cardWithTools = TS.card;
TS.table = (o) => new N('table', { o }, []);
for (const k of ['heroi', 'seg', 'segFolha', 'dica', 'chart', 'empty', 'linhasNum', 'subEstoque', 'subGrupo', 'botoesExpandir', 'deltaSpan']) TS[k] = (...a) => new N(k, { a }, []);
TS.segMarcar = () => {}; TS.aoConfirmar = () => {};
TS.ehCelular = () => false; TS.teclado = () => {}; TS.render = () => {}; TS.telasEstoque = []; TS.periodoTexto = () => '';
TS.axisNum = () => ({}); TS.axisCat = () => ({}); TS.pages = {};
TS.eu = { pode: { configurar: true, custos: true } };
TS.hojeSP = () => '${HOJE}';
`;
const venda = (data, x) => ({ data, cupom: 1, vendedor: 'ANA', qtd: 1, du: 0, soNumeros: null, qtdCha: 0, min: null, cod: '', grupo: 'ACESSÓRIOS', grupoC: 'ACESSÓRIOS', cat: 'Acessórios, LOJA', ...x, vt: x.vt ?? (x.vu - (x.du || 0)) * (x.qtd ?? 1) });
function painel(linhas, rotas, arquivos = []) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, Intl });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' };", ctx);
  ctx.document = { body: { append() {}, classList: { add() {}, remove() {} } }, documentElement: {}, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  ctx.getComputedStyle = () => ({ getPropertyValue: () => '' });
  const run = (f) => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), ctx, { filename: f });
  for (const f of ['core.js', 'contas.js', 'rules.js', 'classeprod.js', 'custodata.js']) run(f);
  vm.runInContext(PECAS, ctx);
  for (const f of ['grupoprod.js', 'ruptura.js', 'visaodono.js', 'notasdepois.js', 'estoque.js', ...arquivos]) run(f);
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
  return vm.runInContext('TS', ctx);
}
function achar(no, ok, out = []) {
  if (!no || typeof no !== 'object' || !('kids' in no)) return out;
  if (ok(no)) out.push(no);
  for (const k of no.kids) achar(k, ok, out);
  return out;
}
const tabelaDe = (no) => achar(no, (n) => n.tag === 'table').map((n) => n.attrs.o).pop();

test('EST-07: nota de entrada concluída lançada depois da planilha de estoque marca o produto ("ainda não está no saldo"); no mesmo dia, "talvez já no saldo"', async () => {
  const estoque = { em: `${HOJE}T10:00:00Z`, itens: [
    { cod: '500', desc: 'Infusor', un: 'UN', tipo: 'PN', custo: 20, qtd: 5 }, { cod: '502', desc: 'Bule', un: 'UN', tipo: 'PN', custo: 45, qtd: 5 },
    { cod: '503', desc: 'Xícara', un: 'UN', tipo: 'PN', custo: 15, qtd: 5 }, { cod: '504', desc: 'Caneca', un: 'UN', tipo: 'PN', custo: 10, qtd: 5 },
    { cod: '505', desc: 'Prato', un: 'UN', tipo: 'PN', custo: 8, qtd: 5 } ] };
  const notas = { notas: [
    { nf: 201, entrada: '2026-11-21T09:00:00', status: 'Concluída', motivo: 'Compra', itens: [{ cod: '500', qtd: 10 }, { cod: '503', qtd: 2 }] }, // depois
    { nf: 202, entrada: '2026-11-20', status: 'Concluída', motivo: 'Compra', itens: [{ cod: '502', qtd: 3 }] },                           // mesmo dia
    { nf: 203, entrada: '2026-11-19', status: 'Concluída', motivo: 'Compra', itens: [{ cod: '504', qtd: 7 }] },                           // antes: já no saldo
    { nf: 204, entrada: '2026-11-22', status: 'Em digitação', motivo: 'Compra', itens: [{ cod: '505', qtd: 9 }] },                        // não concluída
    { nf: 205, entrada: '2026-11-22', status: 'Concluída', motivo: 'Compra', itens: [{ cod: '503', qtd: 4 }] },                           // soma no mesmo produto
  ] };
  const linhas = [];
  for (let k = 0; k < 30; k++) for (const [cod, nome] of [['500', 'Infusor'], ['502', 'Bule'], ['503', 'Xícara'], ['504', 'Caneca'], ['505', 'Prato']]) linhas.push(venda(new Date(Date.parse(HOJE) - k * 864e5).toISOString().slice(0, 10), { vu: 50, cod, descricao: nome, produto: nome }));
  const TS = painel(linhas, { 'estoque?': { estoque, cfg: { entregaDias: 7, coberturaDias: 14, paradoDias: 60, embalagens: {}, outros: [] }, tabela: null, classe: { meses: 6, fixas: {} } }, 'estoque/notas': notas });
  TS.state.estSit = 'todos';
  const raiz = TS.h('div');
  TS.pages.estoque(raiz);
  await espera(); await espera();
  const card = achar(raiz, (n) => n.tag === 'card' && n.attrs.titulo === 'Produtos')[0];
  assert.ok(card, 'o cartão Produtos aparece');
  const tab = tabelaDe(card);
  const col = tab.cols.find((c) => c.key === 'qtd');
  const cel = (cod) => achar(col.render(tab.rows.find((r) => String(r.cod) === cod)), (n) => /est-entrada/.test(n.attrs.class || ''))[0];
  assert.match(cel('500').textContent, /\+ 10.*da NF 201 ainda não está no saldo/);
  assert.match(cel('503').textContent, /\+ 6.*da NF 201, 205 ainda não está no saldo/, 'duas notas depois: soma');
  assert.match(cel('502').textContent, /\+ 3.*da NF 202 \(talvez já no saldo\)/);
  assert.match(cel('502').attrs.title, /mesmo dia da planilha/);
  // EST-07 (decisão do dono, 29/11/2026): o ⓘ diz qual nota causou a marca — número, data de entrada e o tipo
  assert.match(cel('503').attrs.title, /NF 201 \(Compra, entrada em 21\/11\): \+ 2/);
  assert.match(cel('503').attrs.title, /NF 205 \(Compra, entrada em 22\/11\): \+ 4/);
  assert.match(cel('503').attrs.title, /depois da planilha de estoque do AppNext \(20\/11\/2026\)/);
  assert.ok(achar(cel('500'), (n) => n.tag === 'dica').length, 'o ⓘ tocável vai junto da marca');
  // a cobertura é a meta do Estoque; o tamanho do pedido segue os dias do Pedido
  assert.match(card.attrs.sub, /o tamanho do pedido no Pedido segue os dias do Pedido/);
  assert.strictEqual(cel('504'), undefined, 'nota de antes da planilha: já no saldo');
  assert.strictEqual(cel('505'), undefined, 'nota não concluída: não conta');
  const aviso = achar(raiz, (n) => /est-notas-depois/.test(n.attrs.class || ''))[0];
  assert.match(aviso.textContent, /As NFs 201, 205 foram lançadas depois da planilha de estoque/);
  assert.match(aviso.textContent, /1 nota lançada no mesmo dia da planilha/);
});

test('EST-07: nota de entrada que não é de compra (devolução de cliente, transferência) também marca o produto — a entrada soma no saldo do AppNext', async () => {
  // DIVERGÊNCIA registrada: a matriz diz "conta notas que não são de compra" como lacuna; o código conta toda entrada concluída
  // (estoque.js, filtro só pelo status). Para o saldo isso parece o certo (toda entrada concluída soma no estoque do AppNext).
  const estoque = { em: `${HOJE}T10:00:00Z`, itens: [{ cod: '500', desc: 'Infusor', un: 'UN', tipo: 'PN', custo: 20, qtd: 5 }] };
  const notas = { notas: [{ nf: 301, entrada: '2026-11-21', status: 'Concluída', motivo: 'Devolução de cliente', itens: [{ cod: '500', qtd: 1 }] }] };
  const linhas = Array.from({ length: 10 }, (_, k) => venda(new Date(Date.parse(HOJE) - k * 864e5).toISOString().slice(0, 10), { vu: 50, cod: '500', descricao: 'Infusor', produto: 'Infusor' }));
  const TS = painel(linhas, { 'estoque?': { estoque, cfg: { entregaDias: 7, coberturaDias: 14, paradoDias: 60, embalagens: {}, outros: [] }, tabela: null, classe: { meses: 6, fixas: {} } }, 'estoque/notas': notas });
  TS.state.estSit = 'todos';
  const raiz = TS.h('div');
  TS.pages.estoque(raiz);
  await espera(); await espera();
  const tab = tabelaDe(achar(raiz, (n) => n.tag === 'card' && n.attrs.titulo === 'Produtos')[0]);
  const c = achar(tab.cols.find((x) => x.key === 'qtd').render(tab.rows[0]), (n) => /est-entrada/.test(n.attrs.class || ''))[0];
  assert.match(c.textContent, /da NF 301 ainda não está no saldo/);
});

test('EST-28: "Vender primeiro" na Promoção — lotes que vencem em menos de 60 dias, o mais urgente primeiro, valor a preço de venda; vencidos à parte', async () => {
  const lote = (n, dias, saldo, extra = {}) => ({ chave: 'k' + n, cod: 'C' + n, desc: 'Chá ' + n, lote: '0', saldo, dias, faixa: dias < 0 ? 'vencido' : dias < 30 ? 'critica' : dias < 60 ? 'acao' : 'ok', precoKg: 300, ...extra });
  const lotes = [lote(1, 45, 0.5), lote(2, 10, 1), lote(3, 0, 0.2, { lote: 'L77' }), lote(4, 60, 2), lote(5, -3, 0.4), lote(6, null, 1, { faixa: 'sem' }),
    lote(7, 59, 0.1), lote(8, 20, 0.1), lote(9, 21, 0.1), lote(10, 22, 0.1), lote(11, 23, 0.1), lote(12, 24, 0.1)];
  const TS = painel([], { 'validade?': { lotes, outros: [] } }, ['validade.js']);
  TS.eu = { pode: {} }; // sem custos: só o "Vender primeiro" e os combos sem desconto
  const box = TS.validade.secaoPromocao('l1');
  await espera(); await espera();
  const card = achar(box, (n) => n.tag === 'card' && /Vender primeiro/.test(n.attrs.titulo))[0];
  assert.ok(card, 'o cartão aparece');
  // entram 0 ≤ dias < 60: 1, 2, 3, 7, 8, 9, 10, 11, 12 (9 lotes); 4 (60 dias), 5 (vencido) e 6 (sem data) ficam fora
  const valor = (0.5 + 1 + 0.2 + 0.1 * 6) * 300;
  assert.match(card.attrs.sub, new RegExp(`^9 lotes vencem em menos de 60 dias · R\\$\\s?${Math.round(valor).toLocaleString('pt-BR')} a preço de venda$`));
  const itens = achar(card, (n) => /vl-pp-it/.test(n.attrs.class || ''));
  assert.strictEqual(itens.length, 8, 'no máximo 8 na lista');
  assert.deepStrictEqual(itens.map((n) => achar(n, (x) => x.tag === 'b')[0].textContent), ['Chá 3', 'Chá 2', 'Chá 8', 'Chá 9', 'Chá 10', 'Chá 11', 'Chá 12', 'Chá 1'], 'o mais urgente primeiro');
  assert.match(itens[0].textContent, /vence hoje · lote L77/);
  assert.match(card.textContent, /e mais 1/);
  assert.match(card.textContent, /⚫ 1 lote vencido \(400 g\) não entram aqui: retire da venda\./);
  // nada perto de vencer nem vencido: a seção não aparece
  const TS2 = painel([], { 'validade?': { lotes: [lote(4, 90, 1)], outros: [] } }, ['validade.js']);
  TS2.eu = { pode: {} };
  const box2 = TS2.validade.secaoPromocao('l1');
  await espera(); await espera();
  assert.strictEqual(box2.kids.length, 0);
});

// ======================= rotas de verdade: inventário e abertura =======================
const SRV = path.join(TMP, 'srv');
const CONFIG_SRV = path.join(SRV, 'lojas.json');
const PORTA = require('./_porta')(7300, 100); // faixa só deste arquivo
const BASE = `http://127.0.0.1:${PORTA}`;
let srv;
const cookies = {};
before(async () => {
  fs.mkdirSync(SRV, { recursive: true });
  const senha = await C.hashSenhaAsync('senha-teste-123');
  const u = (perfil, extra) => ({ senha, perfil, lojas: ['l1'], ativo: true, ...extra });
  fs.writeFileSync(CONFIG_SRV, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja 1' }, { id: 'l2', nome: 'Loja 2' }],
    usuarios: { dono: u('franqueado'), ger: u('gerente', { telas: ['resumo', 'inventario', 'estoque'], telasV: 8 }), ger_inv: u('gerente', { telas: ['resumo', 'inventario'], telasV: 8 }), vend: u('vendedor', { vendedor: 'ANA' }) },
  }));
  const p = path.join(SRV, 'l1', 'estoque');
  fs.mkdirSync(p, { recursive: true });
  fs.writeFileSync(path.join(p, 'atual.json'), JSON.stringify({ em: '2026-11-17T11:00:00Z', itens: [
    { cod: '31020', desc: 'Valeriana Garden', un: 'Kg', qtd: 1.25, custo: 180 }, { cod: '71194', desc: 'Lata Ginko 100G', un: 'Un', qtd: 4, custo: 22.5 }] }));
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '../..'), env: { ...process.env, PORT: String(PORTA), DATA_DIR: SRV, CONFIG_FILE: CONFIG_SRV, SESSION_SECRET: 'teste-est2', NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] });
  await require('./_subir')(srv, BASE);
  for (const nome of ['dono', 'ger', 'ger_inv', 'vend']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `usuario=${nome}&senha=senha-teste-123` });
    const c = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(c.startsWith('ts_sess='), `login de ${nome}`);
    cookies[nome] = c;
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});
const api = async (quem, metodo, url, corpo, painelHdr = true) => {
  const r = await fetch(BASE + url, { method: metodo, headers: { Cookie: cookies[quem], ...(corpo ? { 'Content-Type': 'application/json' } : {}), ...(painelHdr ? { 'X-Painel': '1' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  let j = null; try { j = await r.json(); } catch { /* planilha */ }
  return { status: r.status, j };
};

test('EST-32 / PRC-02: contagem da vendedora é sempre cega — sem quantidade do sistema e sem custo em nenhuma rota', async () => {
  // a vendedora pede contagem NÃO cega: o servidor abre cega mesmo assim (e sem "zerar os não listados")
  const r = await api('vend', 'POST', '/api/inventario', { loja: 'l1', cods: ['31020', '71194'], cega: false, zerarResto: true });
  assert.strictEqual(r.status, 200);
  const cid = r.j.id;
  const g = await api('vend', 'GET', `/api/inventario/contagem?loja=l1&id=${cid}`);
  assert.strictEqual(g.status, 200);
  assert.strictEqual(g.j.cega, true);
  assert.ok(!('zerar' in g.j), 'a vendedora não recebe o "zerar"');
  assert.strictEqual((await api('ger', 'GET', `/api/inventario/contagem?loja=l1&id=${cid}`)).j.zerar.ativo, false, 'nem consegue ligar o "zerar os não listados"');
  for (const i of g.j.itens) { assert.strictEqual(i.sis, null, 'sem quantidade do sistema'); assert.strictEqual(i.custo, null, 'sem custo'); }
  assert.ok(!('resto' in g.j) && !('planilha' in g.j) && g.j.podeRevisar === false);
  // contar devolve o item sem quantidade do sistema nem custo
  const c = await api('vend', 'PUT', `/api/inventario/contagem/${cid}/item/31020`, { loja: 'l1', cont: '1,1' });
  assert.strictEqual(c.status, 200);
  assert.deepStrictEqual([c.j.item.cont, c.j.item.sis, c.j.item.custo], [1.1, null, null]);
  // busca de itens e lista: sem quantidade nem ajuste em R$
  const b = await api('vend', 'GET', '/api/inventario/itens?loja=l1&q=valeriana');
  assert.strictEqual(b.j.itens[0].qtd, null);
  const l = await api('vend', 'GET', '/api/inventario?loja=l1');
  assert.ok(l.j.contagens.every((x) => x.ajuste === null));
  // a gerente vê a mesma contagem com a quantidade do sistema e o custo (a cega é só para a vendedora)
  const gg = await api('ger', 'GET', `/api/inventario/contagem?loja=l1&id=${cid}`);
  const it = gg.j.itens.find((i) => i.cod === '31020');
  assert.deepStrictEqual([it.sis, it.custo], [1.25, 180]);
  // a gerente pode abrir cega ou não
  const r2 = await api('ger', 'POST', '/api/inventario', { loja: 'l1', cods: ['71194'], cega: false });
  assert.strictEqual((await api('ger', 'GET', `/api/inventario/contagem?loja=l1&id=${r2.j.id}`)).j.cega, false);
  const r3 = await api('ger', 'POST', '/api/inventario', { loja: 'l1', cods: ['71194'], cega: true });
  const g3 = await api('ger', 'GET', `/api/inventario/contagem?loja=l1&id=${r3.j.id}`);
  assert.deepStrictEqual([g3.j.cega, g3.j.itens[0].sis], [true, 4], 'cega aberta pela gerente: ela mesma ainda vê');
  const v3 = await api('vend', 'GET', `/api/inventario/contagem?loja=l1&id=${r3.j.id}`);
  assert.deepStrictEqual([v3.j.itens[0].sis, v3.j.itens[0].custo], [null, null], 'a vendedora contando a contagem cega da gerente');
  const v2 = await api('vend', 'GET', `/api/inventario/contagem?loja=l1&id=${r2.j.id}`);
  assert.deepStrictEqual([v2.j.itens[0].sis, v2.j.itens[0].custo], [4, null], 'contagem não cega: a vendedora vê a quantidade, nunca o custo');
});

test('EST-32 / PRC-02: gerente só com a tela Inventário não recebe custo (D-07)', async () => {
  const r = await api('ger_inv', 'POST', '/api/inventario', { loja: 'l1', cods: ['31020'] });
  assert.strictEqual(r.status, 200);
  const g = await api('ger_inv', 'GET', `/api/inventario/contagem?loja=l1&id=${r.j.id}`);
  assert.strictEqual(g.j.itens[0].custo, null);
});

test('EST-38: etapas do inventário — contando → revisão → planilha gerada → importado; reabrir no mesmo dia; vendedora só manda revisar', async () => {
  const { j } = await api('ger', 'POST', '/api/inventario', { loja: 'l1', cods: ['31020', '71194'] });
  const cid = j.id;
  const st = async () => (await api('ger', 'GET', `/api/inventario/contagem?loja=l1&id=${cid}`)).j.st;
  assert.strictEqual(await st(), 'contando');
  // gerar a planilha: POST com X-Painel; nunca GET; vendedora não; sem item contado não
  assert.strictEqual((await api('ger', 'POST', `/api/inventario/contagem/${cid}/planilha`, null, false)).status, 403, 'sem X-Painel');
  assert.strictEqual((await api('ger', 'GET', `/api/inventario/contagem/${cid}/planilha?loja=l1`)).status === 200, false, 'GET não gera');
  assert.strictEqual((await api('ger', 'POST', `/api/inventario/contagem/${cid}/planilha?loja=l1`)).status, 400, 'nenhum item contado');
  assert.strictEqual(await st(), 'contando');
  await api('ger', 'PUT', `/api/inventario/contagem/${cid}/item/31020`, { loja: 'l1', cont: 1 });
  // importado antes de gerar: recusa
  assert.strictEqual((await api('ger', 'POST', `/api/inventario/contagem/${cid}/importado`, { loja: 'l1' })).status, 400);
  // vendedora: pode mandar para revisão, não pode gerar nem marcar importado
  assert.strictEqual((await api('vend', 'POST', `/api/inventario/contagem/${cid}/revisar`, { loja: 'l1' })).status, 200);
  assert.strictEqual(await st(), 'revisao');
  assert.strictEqual((await api('vend', 'POST', `/api/inventario/contagem/${cid}/planilha?loja=l1`)).status, 403);
  assert.strictEqual((await api('vend', 'POST', `/api/inventario/contagem/${cid}/reabrir`, { loja: 'l1' })).status, 403);
  // reabrir no mesmo dia volta a contar; revisar de novo
  assert.strictEqual((await api('ger', 'POST', `/api/inventario/contagem/${cid}/reabrir`, { loja: 'l1' })).status, 200);
  assert.strictEqual(await st(), 'contando');
  // gerar fecha a contagem (gerado) e guarda o que foi; a planilha vem como arquivo
  const pl = await fetch(BASE + `/api/inventario/contagem/${cid}/planilha?loja=l1`, { method: 'POST', headers: { Cookie: cookies.ger, 'X-Painel': '1' } });
  assert.strictEqual(pl.status, 200);
  assert.match(pl.headers.get('content-type'), /spreadsheetml/);
  assert.strictEqual(await st(), 'gerado');
  // gerado: contar de novo não pode; reabrir no mesmo dia pode
  assert.strictEqual((await api('ger', 'PUT', `/api/inventario/contagem/${cid}/item/71194`, { loja: 'l1', cont: 2 })).status, 400);
  assert.strictEqual((await api('ger', 'POST', `/api/inventario/contagem/${cid}/importado`, { loja: 'l1' })).status, 200);
  assert.strictEqual(await st(), 'importado');
  // importado: não reabre nem cancela; gerar de novo não pode
  assert.strictEqual((await api('ger', 'POST', `/api/inventario/contagem/${cid}/reabrir`, { loja: 'l1' })).status, 400);
  assert.strictEqual((await api('ger', 'POST', `/api/inventario/contagem/${cid}/cancelar`, { loja: 'l1' })).status, 400);
  assert.strictEqual((await api('ger', 'POST', `/api/inventario/contagem/${cid}/planilha?loja=l1`)).status, 400);
  // ação desconhecida
  const { j: j2 } = await api('ger', 'POST', '/api/inventario', { loja: 'l1', cods: ['71194'] });
  assert.strictEqual((await api('ger', 'POST', `/api/inventario/contagem/${j2.id}/xyz`, { loja: 'l1' })).status, 400);
  // reabrir só no mesmo dia em que a contagem foi aberta (Brasília)
  const INV = require('../../src/inventario');
  assert.strictEqual(INV.podeReabrir({ criadoEm: '2026-11-20T02:30:00Z' }, new Date('2026-11-19T23:00:00-03:00')), true, '23:30 de 19/11 em Brasília ainda é o dia');
  assert.strictEqual(INV.podeReabrir({ criadoEm: '2026-11-20T02:30:00Z' }, new Date('2026-11-20T00:10:00-03:00')), false);
});

test('EST-ABERTO-02: correção da data de abertura — X-Painel, quem usa a Validade (vendedora e gerente com a tela) e só a loja da pessoa', async () => {
  const corpo = { loja: 'l1', chave: 'nao|existe|2026-01-01', dia: '2026-11-01' };
  assert.strictEqual((await api('dono', 'PUT', '/api/validade/abertura', corpo, false)).status, 403, 'sem X-Painel');
  // gerente sem Validade, Notas, Preços nem Estoque: sem permissão
  assert.strictEqual((await api('ger_inv', 'PUT', '/api/validade/abertura', corpo)).status, 403);
  // loja de outro franqueado: recusada antes de mexer em qualquer lote
  assert.strictEqual((await api('dono', 'PUT', '/api/validade/abertura', { ...corpo, loja: 'l2' })).status, 400);
  // com permissão, lote que não existe: erro claro, nada gravado
  for (const quem of ['dono', 'ger', 'vend']) {
    const r = await api(quem, 'PUT', '/api/validade/abertura', corpo);
    assert.strictEqual(r.status, 400, quem);
    assert.match(r.j.erro, /Lote não encontrado/);
  }
  assert.ok(!fs.existsSync(path.join(SRV, 'l1', 'validade', 'lotes.json')) || !JSON.parse(fs.readFileSync(path.join(SRV, 'l1', 'validade', 'lotes.json'), 'utf8')).aberturas, 'nada gravado');
});
