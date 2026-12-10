// HIST-CUSTO-01: custo das vendas por período (Comparativos → Histórico "Custo" e "Os dois") — public/js/custovendas.js
const test = require('node:test');
const assert = require('node:assert');
const CV = require('../../public/js/custovendas.js');

// linhas: [balde, valor, custo|null, conta, centavo, nome]
const L = [
  ['d1', 100, 40, true, false, 'A'],
  ['d1', 50, null, true, false, 'Sem custo'], // estimado pelo % do balde: 50 × 40% = 20
  ['d1', 0.01, 8, false, true, 'Prêmio'], // prêmio a R$ 0,01: custo entra, venda não
  ['d1', 10, null, false, false, 'Taxa de serviço'], // fora do faturamento: fica fora
  ['d2', 200, 60, true, false, 'B'],
  ['d3', 30, null, true, false, 'Sem custo'], // balde sem venda com custo: % do período (100/300)
];
const r = CV.calcular({
  idx: L.map((_, i) => i), chave: (i) => L[i][0], vt: (i) => L[i][1], custo: (i) => L[i][2], conta: (i) => L[i][3], centavo: (i) => L[i][4],
  nome: (i) => L[i][5], qtd: () => 1, dia: (i) => +L[i][0].slice(1),
});

test('HIST-CUSTO-01: venda sem custo entra pelo mesmo % das outras vendas do período (balde), prêmio a R$ 0,01 entra e taxa fica fora', () => {
  const d1 = r.baldes.get('d1');
  assert.strictEqual(d1.fat, 150);
  assert.strictEqual(d1.custo, 40);
  assert.ok(Math.abs(d1.est - 20) < 1e-9);
  assert.strictEqual(d1.premios, 8);
  assert.ok(Math.abs(d1.total - 68) < 1e-9);
  assert.ok(Math.abs(d1.pct - 68 / 150) < 1e-9);
});

test('HIST-CUSTO-01: balde só com venda sem custo usa o % do período inteiro; o total é a soma dos baldes', () => {
  const d3 = r.baldes.get('d3');
  assert.ok(Math.abs(d3.est - 30 * (100 / 300)) < 1e-9);
  const soma = [...r.baldes.values()].reduce((s, b) => s + b.total, 0);
  assert.ok(Math.abs(r.tot.total - soma) < 1e-9);
  assert.strictEqual(r.tot.fat, 380);
  assert.strictEqual(r.tot.semV, 80);
});

test('HIST-CUSTO-01: a lista dos produtos sem custo junta por produto, com a venda e o último dia', () => {
  assert.strictEqual(r.semCusto.length, 1);
  assert.deepStrictEqual({ nome: r.semCusto[0].nome, venda: r.semCusto[0].venda, qtd: r.semCusto[0].qtd, ultimo: r.semCusto[0].ultimo }, { nome: 'Sem custo', venda: 80, qtd: 2, ultimo: 3 });
});
