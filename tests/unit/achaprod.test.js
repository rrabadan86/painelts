'use strict';
// EST-CONV-01: achar o produto citado na conversa, com erro de digitação e uma palavra só
const test = require('node:test');
const assert = require('node:assert');
const A = require('../../public/js/achaprod');

const ITENS = ['ROOIBOS PARADISE', 'ROOIBOS PARADISE LATA 50G', 'ROOIBOS CHOCOLATE', 'ROOIBOS CARAMELO', 'CHÁ VERDE MANGA', 'CHÁ VERDE LIMÃO',
  'CHÁ VERDE SENCHA', 'HIBISCO COM FRUTAS VERMELHAS', 'MUG UKI 350ML', 'INFUSOR DE AÇO', 'CHÁ PRETO ENGLISH BREAKFAST', 'EARL GREY', 'CAMOMILA MEL',
  'MATCHA CERIMONIAL 30G PACOTE'].map((desc, i) => ({ cod: String(1000 + i), desc }));
const ix = A.indice(ITENS);
const nomes = (t) => A.achar(t, ix).map((r) => r.it.desc);

test('EST-CONV-01: nome inteiro, uma palavra só e erro de digitação', () => {
  assert.deepStrictEqual(nomes('tem rooibos paradise ?'), ['ROOIBOS PARADISE', 'ROOIBOS PARADISE LATA 50G']);
  assert.deepStrictEqual(nomes('Oi! Vocês têm o paradise?'), ['ROOIBOS PARADISE', 'ROOIBOS PARADISE LATA 50G']);
  assert.deepStrictEqual(nomes('tem paradize'), ['ROOIBOS PARADISE', 'ROOIBOS PARADISE LATA 50G']);
  assert.deepStrictEqual(nomes('quero o ROIBOS PARADICE'), ['ROOIBOS PARADISE', 'ROOIBOS PARADISE LATA 50G']);
  assert.deepStrictEqual(nomes('chá de hibisco'), ['HIBISCO COM FRUTAS VERMELHAS']);
  assert.deepStrictEqual(nomes('tem earl grey?'), ['EARL GREY']);
  assert.deepStrictEqual(nomes('matcha'), ['MATCHA CERIMONIAL 30G PACOTE']);
});

test('EST-CONV-01: palavra comum sozinha não acha nada; duas comuns acham o produto certo', () => {
  assert.deepStrictEqual(nomes('bom dia, tudo bem? tem chá?'), []);
  assert.deepStrictEqual(nomes('quero um rooibos'), [], '"rooibos" está em vários produtos (4)');
  assert.deepStrictEqual(nomes('tem chá verde?'), ['CHÁ VERDE LIMÃO', 'CHÁ VERDE MANGA', 'CHÁ VERDE SENCHA'], 'em poucos produtos: mostra todos');
  assert.deepStrictEqual(nomes('chá verde com manga'), ['CHÁ VERDE MANGA']);
  assert.deepStrictEqual(nomes('rooibos de chocolate'), ['ROOIBOS CHOCOLATE']);
});

test('EST-CONV-01: palavra curta exige igual; marca as palavras achadas', () => {
  assert.deepStrictEqual(nomes('mug'), ['MUG UKI 350ML']);
  assert.deepStrictEqual(nomes('mig'), []);
  assert.deepStrictEqual(A.marcas(A.achar('tem paradize e hibisco', ix)).sort(), ['hibisco', 'paradize']);
  assert.ok(A.bate('vermelha', 'vermelhas'));
  assert.ok(!A.bate('manga', 'menta'), 'duas letras diferentes em palavra de 5');
});

const EC = require('../../src/estconversa');
test('EST-CONV-01: o estoque da conversa — livre (− reservado), situação, preço de venda (granel pelo pacote de 100 g) e nunca custo', () => {
  const estoque = { em: '2026-12-14T09:00:00Z', itens: [
    { cod: '27010', desc: 'ROOIBOS PARADISE', un: 'Kg', qtd: 1.35, custo: 120, tipoProd: 'granel' },
    { cod: '27011', desc: 'ROOIBOS PARADISE LATA 50G', un: 'Un', qtd: 3, custo: 20, tipoProd: 'envasado' },
    { cod: '27012', desc: 'HIBISCO COM FRUTAS VERMELHAS', un: 'Kg', qtd: 0, custo: 90, tipoProd: 'granel' },
    { cod: '27013', desc: 'CHÁ QUE SAIU DE LINHA', un: 'Kg', qtd: 0, custo: 90, tipoProd: 'granel' },
  ] };
  const tabela = { itens: [{ cod: '270102', desc: 'ROOIBOS PARADISE 100G', preco: 38.9 }, { cod: '270101', desc: 'ROOIBOS PARADISE 50G', preco: 21 }, { cod: '27011', desc: 'ROOIBOS PARADISE LATA 50G', preco: 32.9 }] };
  const reservas = { porCod: { 27011: { qtd: 2, saldo: 3, livre: 1, falta: 0 } } };
  const compras = { itens: { 27012: [['2026-11-20', 90, 1, 1, 'X']], 27013: [['2024-01-10', 90, 1, 1, 'X']] } };
  const r = EC.montar({ estoque, tabela, reservas, grupos: new Map([['27010', 'ROOIBOS AROMATIZADO']]), compras, agora: Date.parse('2026-12-14T12:00:00Z') });
  assert.deepStrictEqual(r.itens.map((i) => i.desc), ['ROOIBOS PARADISE', 'ROOIBOS PARADISE LATA 50G', 'HIBISCO COM FRUTAS VERMELHAS'], 'zerado sem compra no último ano fica de fora');
  const [gr, lata, hib] = r.itens;
  assert.deepStrictEqual([gr.qtd, gr.un, gr.situacao, gr.grupo, gr.preco], [1.35, 'kg', 'tem', 'ROOIBOS AROMATIZADO', { valor: 38.9, por: '100g' }]);
  assert.deepStrictEqual([lata.qtd, lata.reservado, lata.situacao, lata.preco], [1, 2, 'tem', { valor: 32.9, por: 'un' }]);
  assert.strictEqual(hib.situacao, 'acabou');
  assert.ok(r.itens.every((i) => !('custo' in i)), 'nunca custo');
});

// EST-CONV-02: perguntou pelo ingrediente ou pelo efeito ("com camomila", "pra dormir")
const CHAS = [
  { cod: '2001', desc: 'CAMOMILA MEL', ing: 'Camomila, mel e baunilha.', funcs: ['Relaxante', 'Sono'] },
  { cod: '2002', desc: 'NOITE TRANQUILA', ing: 'Camomila, erva-cidreira e lavanda.', funcs: ['Sono'] },
  { cod: '2003', desc: 'FRUTAS DO BOSQUE', ing: 'Hibisco, maçã, morango e camomila.', funcs: ['Antioxidante'] },
  { cod: '2004', desc: 'CHÁ VERDE GENGIBRE', ing: 'Chá verde, gengibre e canela.', funcs: ['Termogênico', 'Energia'] },
  { cod: '2005', desc: 'ROOIBOS NATURAL', ing: 'Rooibos.', funcs: ['Sem cafeína'] },
];
const ix2 = A.indice(CHAS);
const ass = (t) => A.assuntos(t, ix2).map((a) => `${a.tipo}:${a.rot}:${a.itens.map((i) => i.cod).sort().join(',')}`);

test('EST-CONV-02: ingrediente da ficha (com erro de digitação) e funcionalidade pelo jeito que o cliente fala', () => {
  assert.deepStrictEqual(ass('vocês têm chás com camomila?'), ['ing:camomila:2001,2002,2003']);
  assert.deepStrictEqual(ass('algum com camumila'), ['ing:camomila:2001,2002,2003']);
  assert.deepStrictEqual(ass('tem algo pra dormir?'), ['func:Sono:2001,2002']);
  assert.deepStrictEqual(ass('quero emagrecer'), ['func:Termogênico:2004']);
  assert.deepStrictEqual(ass('tem chá sem cafeína?'), ['func:Sem cafeína:2005']);
  assert.deepStrictEqual(ass('oi bom dia, tudo bem?'), []);
});

test('EST-CONV-02: pediu as duas coisas → primeiro os chás que atendem as duas', () => {
  const r = A.assuntos('chás com camomila pra dormir', ix2);
  assert.strictEqual(r[0].tipo, 'mix');
  assert.deepStrictEqual(r[0].itens.map((i) => i.cod).sort(), ['2001', '2002'], 'camomila (3) ∩ sono (2)');
  assert.deepStrictEqual(r.slice(1).map((a) => a.tipo).sort(), ['func', 'ing']);
});

test('EST-CONV-02: o estoque da conversa leva os ingredientes e as funcionalidades do catálogo (nunca custo)', () => {
  const estoque = { em: '2026-12-14T09:00:00Z', itens: [{ cod: '27010', desc: 'ROOIBOS PARADISE', un: 'Kg', qtd: 1.2, custo: 120, tipoProd: 'granel' }] };
  const r = EC.montar({ estoque, tabela: { itens: [] }, reservas: { porCod: {} }, grupos: new Map(), compras: { itens: {} },
    chas: [{ cod: '27010', ficha: { ingredientes: '  Rooibos,\n  coco   e baunilha.' }, funcs: ['f1'] }], funcs: [{ id: 'f1', nome: 'Sem cafeína' }], agora: Date.parse('2026-12-14T12:00:00Z') });
  assert.strictEqual(r.itens[0].ing, 'Rooibos, coco e baunilha.');
  assert.deepStrictEqual(r.itens[0].funcs, ['Sem cafeína']);
  assert.ok(!('custo' in r.itens[0]));
});

test('EST-CONV-06: os tamanhos do chá a granel na tabela de preços (50 g … 1 kg), um por tamanho; envasado não tem', () => {
  const tab = [{ cod: '270101', desc: 'ROOIBOS PARADISE 50G', preco: 70.9 }, { cod: '270102', desc: 'ROOIBOS PARADISE 100G', preco: 133.7 }, { cod: '270103', desc: 'ROOIBOS PARADISE 250G', preco: 0 },
    { cod: '270105', desc: 'ROOIBOS PARADISE 1KG', preco: 1150 }, { cod: '270104', desc: 'ROOIBOS PARADISE 500 G', preco: 610 }, { cod: '2701099', desc: 'OUTRO 50G', preco: 1 }];
  assert.deepStrictEqual(EC.tamanhosDe({ cod: '27010', un: 'Kg' }, tab), [{ g: 50, valor: 70.9 }, { g: 100, valor: 133.7 }, { g: 500, valor: 610 }, { g: 1000, valor: 1150 }]);
  assert.deepStrictEqual(EC.tamanhosDe({ cod: '27011', un: 'Un' }, tab), []);
});

test('EST-CONV-16: produto sem preço na tabela do AppNext usa o preço cheio da última venda (prêmio a R$ 0,01 fora)', () => {
  const pv = EC.precoDasVendas([
    { cod: '71474', data: '2026-12-01', vu: 189.9, qtd: 1 },
    { cod: '71474', data: '2026-12-10', vu: 199.9, qtd: 1 },
    { cod: '71474', data: '2026-12-12', vu: 0.01, qtd: 1 }, // prêmio
    { cod: '71472', data: '2026-12-05', vu: 0, qtd: 1 },
  ]);
  assert.strictEqual(pv.get('71474'), 199.9);
  assert.ok(!pv.has('71472'));
  const r = EC.montar({ estoque: { itens: [{ cod: '71474', desc: 'MUG HARMONY AMBER BLOOM.', un: 'Un', qtd: 9, custo: 80, tipoProd: 'acessorio' },
    { cod: '71475', desc: 'MUG COM TABELA', un: 'Un', qtd: 2, custo: 80, tipoProd: 'acessorio' }] },
  tabela: { itens: [{ cod: '71475', desc: 'MUG COM TABELA', preco: 150 }] }, precoVenda: new Map([['71474', 199.9], ['71475', 120]]) });
  assert.deepStrictEqual(r.itens.find((i) => i.cod === '71474').preco, { valor: 199.9, por: 'un', daVenda: true });
  assert.deepStrictEqual(r.itens.find((i) => i.cod === '71475').preco, { valor: 150, por: 'un' }, 'a tabela vem antes da venda');
});

test('EST-CONV-17: código com letra no fim ("65372C" na tabela, "65372" no estoque) e nome com ponto acham o preço da tabela; dois preços diferentes não chutam', () => {
  const est = (cod, desc) => ({ cod, desc, un: 'Un', qtd: 3, custo: 80, tipoProd: 'acessorio' });
  const r = EC.montar({ estoque: { itens: [est('65372', 'MUG HARMONY TAHITI'), est('65381C', 'MUG HARMONY ROMANTIC GARDEN'), est('99001', 'Mug Harmony Botanic'), est('99002', 'MUG DUPLA')] },
    tabela: { itens: [{ cod: '65372C', desc: 'Mug Harmony Tahiti', preco: 199.9 }, { cod: '65381', desc: 'Mug Harmony Romantic Garden.', preco: 189.9 },
      { cod: '65427C', desc: 'Mug Harmony Botanic.', preco: 179.9 }, { cod: 'A1', desc: 'Mug Dupla', preco: 10 }, { cod: 'A2', desc: 'MUG DUPLA', preco: 20 }] } });
  const p = (cod) => r.itens.find((i) => i.cod === cod).preco;
  assert.deepStrictEqual(p('65372'), { valor: 199.9, por: 'un' });
  assert.deepStrictEqual(p('65381C'), { valor: 189.9, por: 'un' });
  assert.deepStrictEqual(p('99001'), { valor: 179.9, por: 'un' }, 'pelo nome, sem acento, caixa nem ponto');
  assert.strictEqual(p('99002'), null, 'dois preços diferentes para o mesmo nome: fica sem preço');
});
