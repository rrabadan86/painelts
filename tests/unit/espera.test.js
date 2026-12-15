// Lista de espera: produto → item do estoque, chegada pela nota de entrada, compra e "não comprou"
const { test } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'espera-'));
process.env.DATA_DIR = tmp;
process.env.CONFIG_FILE = path.join(tmp, 'lojas.json');
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja 1' }], usuarios: {} }));
const E = require('../../src/espera');

const estoque = { em: '2026-11-01T10:00:00Z', itens: [{ cod: '27010', desc: 'African Sunset', un: 'Kg', qtd: 0 }, { cod: '5001', desc: 'Caneca Uki', un: 'Un', qtd: 0 },
  { cod: '31020', desc: 'Valeriana Garden', un: 'Kg', qtd: 0 }, { cod: '31029', desc: 'Valeriana Garden - Sache Piramidal', un: 'Un', qtd: 4 }] };

test('pacote de chá liga ao chá do estoque em kg (código + tamanho, ou pelo nome)', () => {
  assert.deepStrictEqual(E.codsEstoque({ cod: '270102', desc: 'African Sunset 100G' }, estoque), ['27010']);
  assert.deepStrictEqual(E.codsEstoque({ cod: null, desc: 'African Sunset 250G' }, estoque), ['27010']);
  assert.deepStrictEqual(E.codsEstoque({ cod: '5001', desc: 'Caneca Uki' }, estoque), ['5001']);
});

test('cliente sem o pacote ("valeriana") ou com o tamanho e sem código ("Valeriana 500g"): liga ao chá em kg', () => {
  assert.deepStrictEqual(E.codsEstoque({ desc: 'valeriana' }, estoque), ['31020']);
  assert.deepStrictEqual(E.codsEstoque({ desc: 'Valeriana 500g' }, estoque), ['31020']);
  assert.deepStrictEqual(E.codsEstoque({ desc: 'Valeriana Garden 500G' }, estoque), ['31020']);
});

test('pediu "valeriana" e comprou Valeriana Garden 100G: conta como levou o produto', () => {
  const a = E.criar('l1', { cliente: { nome: 'Cris', celular: '62977776666', cpf: '11122233344' }, itens: [{ desc: 'valeriana', generico: true }] }, 'gabi', estoque);
  assert.deepStrictEqual(a.ok.estoqueNomes, ['Valeriana Garden (kg)']);
  const hoje = new Date().toISOString().slice(0, 10);
  const notas = { notas: [{ nf: 99, entrada: hoje, status: 'Concluída', motivo: 'Compra', itens: [{ cod: '31020', nome: 'Valeriana Garden', un: 'Kg', qtd: 2 }] }] };
  E.avaliar('l1', { notas, estoque, xml: [], fixe: [], vendas: [] });
  const p1 = E.ler('l1').pedidos.find((p) => p.id === a.ok.id);
  assert.strictEqual(p1.st, 'chegou');
  assert.match(p1.chegou.veio, /2 kg de Valeriana Garden/);
  E.avaliar('l1', { notas, estoque, xml: [{ cpf: '11122233344', cupom: 9001, data: hoje }], fixe: [], vendas: [{ cupom: 9001, data: hoje, descricao: 'Valeriana Garden 100G' }] });
  const p2 = E.ler('l1').pedidos.find((p) => p.id === a.ok.id);
  assert.deepStrictEqual([p2.st, p2.compra.levou], ['comprou', true]);
});

test('ciclo: esperando → chegou (NF) → avisado → comprou; e "não comprou" depois de 7 dias', () => {
  const a = E.criar('l1', { cliente: { nome: 'Ana Teste', celular: '62999998888', cpf: '12345678909' }, itens: [{ desc: 'African Sunset 100G', cod: '270102', qtd: 1 }] }, 'gabi', estoque);
  const b = E.criar('l1', { cliente: { nome: 'Bia Teste', celular: '62988887777', cpf: '98765432100' }, itens: [{ desc: 'African Sunset 50G', qtd: 2 }] }, 'gabi', estoque);
  assert.ok(a.ok && b.ok);
  assert.strictEqual(a.ok.zerado, true);
  const hoje = new Date().toISOString().slice(0, 10);
  const notas = { notas: [{ nf: 4512, serie: '1', entrada: hoje, status: 'Concluída', motivo: 'Compra', fornecedor: 'Franquia', itens: [{ cod: '27010', nome: 'African Sunset' }] }] };
  const novos = E.avaliar('l1', { notas, estoque, xml: [], fixe: [], vendas: [] });
  assert.strictEqual(novos.length, 2);
  assert.strictEqual(E.ler('l1').pedidos.find((p) => p.id === a.ok.id).chegou.nf, '4512/1');
  E.acao('l1', a.ok.id, 'avisado', 'lya');
  E.acao('l1', b.ok.id, 'avisado', 'lya');
  // Ana comprou o produto; o aviso da Bia foi há 8 dias
  const d = E.ler('l1');
  d.pedidos.find((p) => p.id === b.ok.id).avisado.em = new Date(Date.now() - 8 * 864e5).toISOString();
  fs.writeFileSync(path.join(tmp, 'l1', 'espera.json'), JSON.stringify(d));
  E.avaliar('l1', { notas, estoque, xml: [{ cpf: '12345678909', cupom: 8770, data: hoje }], fixe: [], vendas: [{ cupom: 8770, data: hoje, descricao: 'African Sunset 100G' }] });
  const fim = E.ler('l1').pedidos;
  const pa = fim.find((p) => p.id === a.ok.id), pb = fim.find((p) => p.id === b.ok.id);
  assert.strictEqual(pa.st, 'comprou');
  assert.deepStrictEqual([pa.compra.cupom, pa.compra.levou], [8770, true]);
  assert.strictEqual(pb.st, 'naocomprou');
});

test('sem celular ou sem produto não salva', () => {
  assert.match(E.criar('l1', { cliente: { nome: 'X', celular: '123' }, itens: [{ desc: 'A' }] }, 'u', estoque).erro, /celular/);
  assert.match(E.criar('l1', { cliente: { nome: 'X', celular: '62999998888' }, itens: [] }, 'u', estoque).erro, /produto/);
});

test('trocar vendedora do pedido e registrar vendedora ao avisar', () => {
  const c = E.criar('l1', { cliente: { nome: 'Dani', celular: '62991112222' }, itens: [{ desc: 'Caneca Uki', cod: '5001' }] }, 'vendedora', estoque);
  assert.strictEqual(c.ok.vendedora, null);
  const r1 = E.acao('l1', c.ok.id, 'vendedora', 'vendedora', { vendedora: 'Lyandra' });
  assert.strictEqual(r1.ok.vendedora, 'Lyandra');
  const r2 = E.acao('l1', c.ok.id, 'avisado', 'vendedora', { vendedora: 'Gabrielly' });
  assert.strictEqual(r2.ok.avisado.vendedora, 'Gabrielly');
  assert.strictEqual(r2.ok.vendedora, 'Lyandra');
});


test('ESP-EST-01: "estoque voltou" no chá a granel só com o granel e pelo menos 100 g; marcado sem isso volta a esperar', () => {
  const est = (kg, un) => ({ em: new Date(Date.now() + 60000).toISOString(), itens: [{ cod: '44010', desc: 'Formosa Tarry Lapsang Souchong', un: 'Kg', qtd: kg }, { cod: '440102', desc: 'Formosa Tarry Lapsang Souchong 100G', un: 'Un', qtd: un }] });
  assert.strictEqual(E.temNoEstoque(['440102', '44010'], est(0, 3)), false, 'pacote com saldo não é o granel que chegou');
  assert.strictEqual(E.temNoEstoque(['44010'], est(0.05, 0)), false, 'menos de 100 g');
  assert.strictEqual(E.temNoEstoque(['44010'], est(0.1, 0)), true);
  assert.strictEqual(E.temNoEstoque(['5001'], { itens: [{ cod: '5001', un: 'Un', qtd: 1 }] }), true, 'item que não é granel: qualquer saldo');
  const a = E.criar('l1', { cliente: { nome: 'Clay', celular: '62981112222' }, itens: [{ desc: 'Formosa Tarry Lapsang Souchong 100G', cod: '440102' }] }, 'gabi', est(0, 0));
  assert.deepStrictEqual(a.ok.estoqueCods.sort(), ['44010', '440102']);
  assert.strictEqual(a.ok.zerado, true);
  const ctx = (e) => ({ notas: { notas: [] }, estoque: e, xml: [], fixe: [], vendas: [] });
  E.avaliar('l1', ctx(est(0, 3)));
  assert.strictEqual(E.ler('l1').pedidos.find((p) => p.id === a.ok.id).st, 'esperando');
  E.avaliar('l1', ctx(est(0.3, 0)));
  assert.strictEqual(E.ler('l1').pedidos.find((p) => p.id === a.ok.id).chegou.origem, 'estoque');
  // marcado "chegou" pelo estoque (como na regra antiga) e o granel está zerado: volta a esperar
  E.avaliar('l1', ctx(est(0, 3)));
  const p = E.ler('l1').pedidos.find((x) => x.id === a.ok.id);
  assert.deepStrictEqual([p.st, p.chegou], ['esperando', undefined]);
});

test('ESP-CONV-01: daConversa — pelo CPF ou pelo celular (com e sem o 9), só o que ainda vale, chegou primeiro, sem dado de quem anotou', () => {
  const chaveDe = (n) => { let d = String(n).replace(/\D/g, ''); if (d.length <= 11) d = '55' + d; if (d.length === 12 && /[6-9]/.test(d[4])) d = d.slice(0, 4) + '9' + d.slice(4); return d; };
  const p = (id, st, cli, em) => ({ id, st, criadoEm: em, por: 'gabi', vendedora: 'ANA', cliente: cli, itens: [{ desc: 'Formosa 100G', qtd: 2 }], chegou: st !== 'esperando' ? { em: '2026-12-10T12:00:00Z' } : null });
  const ana = { cpf: '111', nome: 'Ana', celular: '6281112222' };
  const ped = [p('a', 'esperando', ana, '2026-12-05'), p('b', 'chegou', ana, '2026-12-09'), p('c', 'cancelado', ana, '2026-12-01'), p('d', 'comprou', ana, '2026-12-01'),
    p('e', 'avisado', { cpf: '111', nome: 'Ana', celular: '' }, '2026-12-01'), p('f', 'esperando', { cpf: '222', nome: 'Bia', celular: '62999990000' }, '2026-12-01')];
  const r = E.daConversa(ped, { cpf: null, chave: '5562981112222' }, chaveDe);
  assert.deepStrictEqual(r.map((x) => x.id), ['b', 'a']);
  assert.deepStrictEqual(E.daConversa(ped, { cpf: '111', chave: '5500000000000' }, chaveDe).map((x) => x.id), ['b', 'a', 'e']);
  assert.deepStrictEqual(Object.keys(r[0]).sort(), ['avisadoEm', 'chegouEm', 'criadoEm', 'id', 'itens', 'st']);
  assert.deepStrictEqual(r[0].itens, [{ desc: 'Formosa 100G', qtd: 2 }]);
  assert.deepStrictEqual(E.daConversa(ped, { cpf: null, chave: '' }, chaveDe), []);
});
