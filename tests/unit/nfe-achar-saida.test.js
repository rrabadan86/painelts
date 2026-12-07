'use strict';
// NFE-ACHAR-01 (NF-e nº 74, loja real 07/12/2026): a saída foi concluída e o robô "não achou ela para homologar".
// Roda o MESMO JS do robô (entre os marcadores JS-ACHAR-SAIDA de coletor/nextsoft_nfe.py) contra listas de mentira do AppNext.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PY = fs.readFileSync(path.join(__dirname, '../../coletor/nextsoft_nfe.py'), 'utf8');
const JS = /# --- JS-ACHAR-SAIDA \(início\) ---\nACHAR_SAIDA_JS = r"""([\s\S]*?)"""\n# --- JS-ACHAR-SAIDA \(fim\) ---/.exec(PY)[1];
const AGORA = Date.parse('2026-12-07T20:55:00Z'); // 17:55 em Brasília

function achar(saidas, a) {
  const comp = { $options: { methods: { initDatatable() {} } }, saidas, $children: [] };
  const raiz = { $options: {}, $children: [comp] };
  const DateFixo = class extends Date { static now() { return AGORA; } };
  return vm.runInNewContext(`(${JS})(a)`, { a, Date: DateFixo, document: { querySelectorAll: () => [{ __vue__: { $root: raiz } }] } });
}
const PID = '3f2a9c1e-1111-4222-8333-444455556666';
const nossa = { id: 'saida-74', numeroNota: 74, status: 'Concluído', valorTotal: 356.7, dataSaida: '07/12/2026 17:54:39', parceiro: { razaoSocial: 'PROVINCIA AGOSTINIANA DO BRASIL', id: PID } };

test('NFE-ACHAR-01: lista ainda vazia não decide (espera carregar)', () => {
  const r = achar([], { nome: 'PROVINCIA AGOSTINIANA DO BRASIL', pid: PID, total: 356.7, min: 30 });
  assert.equal(r.carregada, false);
  assert.equal(r.id, undefined);
});

test('NFE-ACHAR-01: acha pelo parceiro em qualquer campo, com o total e a data no formato da tela', () => {
  const outras = [{ id: 's73', status: 'Homologada', valorTotal: 356.7, dataSaida: '02/12/2026 10:00:00', parceiro: { razaoSocial: 'RESTAURANTE IZ' } }];
  const r = achar([nossa, ...outras], { nome: 'PROVINCIA AGOSTINIANA DO BRASIL', pid: PID, total: 356.7, min: 30 });
  assert.deepEqual([r.id, r.n, r.base, r.lidas], ['saida-74', 1, 1, 2]);
  // só o nome, em campo de texto solto
  const r2 = achar([{ id: 'x', statusDescricao: 'Concluído', valorTotalNota: '356.70', nomeParceiro: 'Provincia Agostiniana do Brasil' }], { nome: 'PROVINCIA AGOSTINIANA DO BRASIL', total: 356.7 });
  assert.equal(r2.id, 'x');
});

test('NFE-ACHAR-01: na dúvida não devolve nada (duas iguais, outro valor, antiga ou outro parceiro)', () => {
  const a = { nome: 'PROVINCIA AGOSTINIANA DO BRASIL', pid: PID, total: 356.7, min: 30 };
  assert.equal(achar([nossa, { ...nossa, id: 'outra' }], a).id, null);
  assert.equal(achar([{ ...nossa, valorTotal: 356.8 }], a).id, null);
  assert.equal(achar([{ ...nossa, dataSaida: '07/12/2026 15:00:00' }], a).id, null); // concluída há 3 h
  assert.equal(achar([{ ...nossa, parceiro: { razaoSocial: 'OUTRO CLIENTE', id: 'zzz' } }], a).id, null);
  assert.equal(achar([{ ...nossa, status: 'Em andamento' }], a).id, null);
});

test('NFE-ACHAR-01: o diagnóstico leva só os nomes dos campos, nunca os valores', () => {
  const r = achar([{ ...nossa, parceiro: { razaoSocial: 'OUTRO' } }], { nome: 'PROVINCIA AGOSTINIANA DO BRASIL', total: 356.7 });
  assert.deepEqual(r.chaves, ['id', 'numeroNota', 'status', 'valorTotal', 'dataSaida', 'parceiro']);
  assert.ok(!JSON.stringify(r).includes('OUTRO'));
});

test('NFE-DEV-04 / NFE-ACHAR-01: devolução pelo id do fornecedor e só concluída nos últimos 30 min (data sem fuso = Brasília)', () => {
  const a = { pid: PID, total: 80, min: 30 };
  const dev = (d) => [{ id: 'd153', status: 'Concluído', valorTotalNota: 80, dataConclusao: d, parceiroId: PID }];
  assert.equal(achar(dev('2026-12-07T17:51:00'), a).id, 'd153', '4 min atrás');
  assert.equal(achar(dev('2026-12-07T16:00:00'), a).id, null, 'mais de 30 min');
  assert.equal(achar(dev(''), a).id, null, 'sem data: não arrisca');
});
