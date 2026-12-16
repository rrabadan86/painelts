'use strict';
/* Custo unitário das notas de compra (src/estoque.js → compras): guardado com 4 casas, não a centavos.
   Embalagem e etiqueta custam menos de um centavo a unidade: arredondar a centavos zerava o custo (0,004 → 0)
   ou mudava muito (0,055 → 0,06), e as compras do mês e o custo na data saíam errados. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'compras-custo-'));
let ES, CV, CD, C;
before(() => {
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = path.join(tmp, 'lojas.json');
  fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'L1' }], usuarios: {} }));
  C = require('../../src/config'); ES = require('../../src/estoque');
  CV = require('../../public/js/comprasvendas'); CD = require('../../public/js/custodata');
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('COMP-CUSTO-4C-01: custo unitário da nota guardado com 4 casas — R$ 0,004 não vira zero e as compras do mês fecham', () => {
  const nota = { nf: '10', entrada: '2026-10-05', status: 'Concluída', motivo: 'Compra', fornecedor: 'Embalagens X',
    itens: [{ cod: '900', qtd: 10000, custo: 0.004 }, { cod: '901', qtd: 5000, custo: 0.055 }, { cod: '902', qtd: 2, custo: 12.345678 }] };
  const dir = path.join(C.pastaLoja('l1'), 'estoque');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'compras.json'), JSON.stringify({ notas: [nota] }));
  const c = ES.compras('l1');
  assert.equal(c.itens['900'][0][1], 0.004);
  assert.equal(c.itens['901'][0][1], 0.055);
  assert.equal(c.itens['902'][0][1], 12.3457, 'até 4 casas');
  // compras do mês = custo × quantidade pelo custo real: 40 + 275 + 24,69 = 339,69
  assert.equal(CV.comprasPorMes(c.itens)['2026-10'].valor, 339.69);
  // o custo na data da venda (custodata) usa o custo da nota
  const motor = CD.montar({}, c.itens);
  const r = motor.custoNaData('900', Math.floor(Date.UTC(2026, 9, 20) / 864e5), 0.004);
  assert.ok(r && Math.abs(r.v - 0.004) < 1e-9, `custo na data: esperado 0,004, veio ${r && r.v}`);
});
