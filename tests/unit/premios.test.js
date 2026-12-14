// Prêmios da fidelidade (PREMIO-01…03): validação da lista, ligação com o estoque da loja (o prêmio do chá é o pacote de
// 50 g, código do chá + 1) e leitura da planilha exportada do sistema da fidelidade.
const { test, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prem-'));
process.env.DATA_DIR = tmp;
after(() => fs.rmSync(tmp, { recursive: true, force: true })); // dados temporários do teste: apaga
const PREM = require('../../src/premios');

test('PREMIO-01: validar — código, nome, pontos inteiros de 1 a 999, sem repetir', () => {
  assert.deepStrictEqual(PREM.validar([{ cod: ' 59067 ', desc: '  Timmer ', pontos: 10 }]), [{ cod: '59067', desc: 'Timmer', pontos: 10, ativo: true }]);
  assert.strictEqual(PREM.validar([{ cod: '1', desc: 'A', pontos: 5, ativo: false }])[0].ativo, false);
  assert.throws(() => PREM.validar([{ cod: '1', desc: 'A', pontos: 0 }]), /1 a 999/);
  assert.throws(() => PREM.validar([{ cod: '1', desc: 'A', pontos: 2.5 }]), /inteiro/);
  assert.throws(() => PREM.validar([{ cod: '', desc: 'A', pontos: 5 }]), /produto/);
  assert.throws(() => PREM.validar([{ cod: '1', desc: 'A', pontos: 5 }, { cod: '1', desc: 'B', pontos: 6 }]), /duas vezes/);
  assert.throws(() => PREM.validar('x'), /inválida/);
});

test('PREMIO-01: gravar guarda a lista e devolve só contagens para a auditoria', () => {
  PREM.gravar([{ cod: '1', desc: 'A', pontos: 5 }, { cod: '2', desc: 'B', pontos: 6 }], 'chefe');
  const r = PREM.gravar([{ cod: '1', desc: 'A', pontos: 7 }, { cod: '3', desc: 'C', pontos: 8, ativo: false }], 'chefe');
  assert.deepStrictEqual(r.resumo, { total: 2, novos: 1, tirados: 1, pontosMudaram: 1, ligadoDesligado: 0 });
  assert.strictEqual(PREM.ler().itens.length, 2);
});

test('PREMIO-02: naLoja liga o prêmio ao estoque — chá a granel pelo código do chá e o pacote de 50 g', () => {
  const est = [
    { cod: '29103', desc: 'Rooibos Paradise', un: 'kg', qtd: 0.04, situacao: 'pouco', preco: { valor: 1 }, tamanhos: [], funcs: ['Relaxar'], ing: 'rooibos' },
    { cod: '20001', desc: 'Sunset', un: 'kg', qtd: 1.2, situacao: 'tem' },
    { cod: '86002', desc: 'Medida Bambu', un: 'un', qtd: 3, situacao: 'tem' },
  ];
  const p = [
    { cod: '291031', desc: 'Rooibos Paradise 50G - Fidelidade', pontos: 12 },
    { cod: '200011', desc: 'Sunset 50G - Fidelidade', pontos: 8 },
    { cod: '86002', desc: 'Medida Bambu Tea Shop - Fidelidade', pontos: 6 },
    { cod: '65346C', desc: 'Mug Super Jumbo - Fidelidade', pontos: 44 },
    { cod: '1', desc: 'Desligado - Fidelidade', pontos: 1, ativo: false },
  ];
  const r = PREM.naLoja(p, est);
  assert.deepStrictEqual(r.map((x) => x.cod), ['86002', '200011', '291031', '65346C'], 'por pontos; o desligado fica de fora');
  const roo = r.find((x) => x.cod === '291031');
  assert.strictEqual(roo.codEst, '29103');
  assert.strictEqual(roo.pacote, 50);
  assert.strictEqual(roo.situacao, 'acabou', '40 g não dá um pacote de 50 g');
  assert.strictEqual(roo.nomeCurto, 'Rooibos Paradise 50G');
  assert.deepStrictEqual(roo.funcs, ['Relaxar']);
  assert.ok(!('preco' in roo) && !('tamanhos' in roo), 'sem preço');
  assert.strictEqual(r.find((x) => x.cod === '200011').situacao, 'tem');
  assert.strictEqual(r.find((x) => x.cod === '86002').situacao, 'tem');
  assert.strictEqual(r.find((x) => x.cod === '65346C').semEstoque, true);
  assert.strictEqual(PREM.naLoja(p, est, { todos: true }).length, 5);
});

test('PREMIO-03: lerPlanilha acha a linha dos títulos, lê Resgate? e ignora linha ruim e repetida', async () => {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Plan1');
  ws.addRow(['RELAÇÃO FIDELIDADE 2026']);
  ws.addRow(['Nome', 'SKU', 'Pontos', 'Resgate?']);
  ws.addRow(['Rooibos Paradise 50G - Fidelidade', 291031, 12, 'Sim']);
  ws.addRow(['Mug Super Jumbo Green Geo', '65346C', 44, 'Não']);
  ws.addRow(['Sem pontos', '1', '', 'Sim']);
  ws.addRow(['Repetido', 291031, 5, 'Sim']);
  const r = await PREM.lerPlanilha(Buffer.from(await wb.xlsx.writeBuffer()));
  assert.deepStrictEqual(r.itens, [
    { cod: '291031', desc: 'Rooibos Paradise 50G - Fidelidade', pontos: 12, ativo: true },
    { cod: '65346C', desc: 'Mug Super Jumbo Green Geo', pontos: 44, ativo: false },
  ]);
  assert.strictEqual(r.ignoradas, 2);
  await assert.rejects(PREM.lerPlanilha(Buffer.from('não é planilha')), /Não consegui abrir/);
});
