'use strict';
const test = require('node:test');
const assert = require('node:assert');
const K = require('../../public/js/kits.js');

const custos = { A: 10, B: 2, C: 100, D: 200, X: 5, Y: 7 };
const de = (cod) => (custos[cod] ? { v: custos[cod], est: false } : null);

test('KIT-01: custo de 1 kit pelos itens fixos (unidade e chá em kg)', () => {
  const v = { itens: [{ cod: 'A', qtd: 1 }, { cod: 'B', qtd: 5 }, { cod: 'C', qtd: 0.02 }] };
  const c = K.custo(v, de, null);
  assert.strictEqual(c.v, 10 + 10 + 2);
  assert.deepStrictEqual(c.falta, []);
});

test('KIT-02: item sem custo deixa o kit sem custo e diz qual falta', () => {
  const c = K.custo({ itens: [{ cod: 'A', qtd: 1 }, { cod: 'Z', qtd: 1 }] }, de, null);
  assert.strictEqual(c.v, null);
  assert.deepStrictEqual(c.falta, ['Z']);
});

test('KIT-03: itens com escolha — n = MAX (senão MIN, senão todos), custo pela média e consumo dividido', () => {
  const v = { max: 1, itens: [{ cod: 'A', qtd: 1 }, { cod: 'X', qtd: 1, escolha: true }, { cod: 'Y', qtd: 1, escolha: true }] };
  assert.strictEqual(K.nEscolhas(v), 1);
  assert.strictEqual(K.custo(v, de, null).v, 10 + 6);
  const cs = new Map(K.consumo(v, 2, null));
  assert.strictEqual(cs.get('A'), 2);
  assert.strictEqual(cs.get('X'), 1);
  assert.strictEqual(cs.get('Y'), 1);
  assert.strictEqual(K.nEscolhas({ min: 2, itens: v.itens }), 2);
  assert.strictEqual(K.nEscolhas({ itens: v.itens }), 2);
});

test('KIT-04: chá à escolha da loja pelo custo médio pesado e consumo pelos pesos', () => {
  const pesos = [['C', 3], ['D', 1]];
  const kg = K.chaMedio(pesos, de);
  assert.strictEqual(kg.v, (100 * 3 + 200 * 1) / 4);
  const v = { itens: [{ cod: 'A', qtd: 1 }], cha: { n: 3, g: 20 } };
  assert.strictEqual(K.custo(v, de, kg).v, 10 + 3 * 0.02 * 125);
  const cs = new Map(K.consumo(v, 1, pesos));
  assert.ok(Math.abs(cs.get('C') - 0.045) < 1e-9);
  assert.ok(Math.abs(cs.get('D') - 0.015) < 1e-9);
  assert.deepStrictEqual(K.custo(v, de, null).falta, ['chá']);
});

test('KIT-05: a versão que vale é a de "desde" mais recente até o dia; antes da primeira, a primeira', () => {
  const kit = { cod: '1', versoes: [{ desde: '2026-11-01', itens: [{ cod: 'B', qtd: 1 }] }, { desde: '2026-06-01', itens: [{ cod: 'A', qtd: 1 }] }] };
  assert.strictEqual(K.versaoNoDia(kit, '2026-12-10').desde, '2026-11-01');
  assert.strictEqual(K.versaoNoDia(kit, '2026-07-10').desde, '2026-06-01');
  assert.strictEqual(K.versaoNoDia(kit, '2025-01-01').desde, '2026-06-01');
  assert.strictEqual(K.indice({ kits: { 1: kit, 2: { cod: '2', versoes: [{ itens: [] }] } } }).size, 1);
});

// ---------- servidor: dados/<loja>/kits.json (src/kits.js) ----------
const os = require('os');
const fs = require('fs');
const path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kits-'));
process.env.DATA_DIR = tmp;
test.after(() => fs.rmSync(tmp, { recursive: true, force: true })); // dados temporários do teste: apaga
const KS = require('../../src/kits');

const gravarComp = (em, kits) => {
  fs.mkdirSync(path.dirname(KS.arqCompostos('lj')), { recursive: true });
  fs.writeFileSync(KS.arqCompostos('lj'), JSON.stringify({ em, ok: true, lidos: kits.length, falhas: [], kits }));
};
const vit = (qtdCaixa) => ({ cod: '75070', nome: 'Set Vitamins', grupo: 'CHÁS ENVASADOS', min: 0, max: 0,
  itens: [{ cod: '82444', nome: 'Caixa Set Vitamins', un: 'Unidade', qtd: qtdCaixa }, { cod: '28002', nome: 'Cocktail De Frutas', un: 'Quilograma', qtd: 0.02 }] });

test('KIT-06: a leitura do AppNext vira receita; pacote de chá fica fora das contas; composição nova = versão nova', () => {
  gravarComp('2026-12-01T12:00:00Z', [vit(1), { cod: '270101', nome: 'Valeriana Garden 50G', itens: [{ cod: '27010', qtd: 0.05 }] }]);
  const m = KS.paraMotor('lj');
  assert.ok(m.kits['75070']);
  assert.ok(!m.kits['270101']);
  assert.strictEqual(m.kits['75070'].versoes[0].desde, null);
  gravarComp('2026-12-10T12:00:00Z', [vit(2)]);
  const v = KS.paraMotor('lj').kits['75070'].versoes;
  assert.strictEqual(v.length, 2);
  assert.strictEqual(v[1].desde, '2026-12-10');
  gravarComp('2026-12-12T12:00:00Z', [vit(2)]);
  assert.strictEqual(KS.paraMotor('lj').kits['75070'].versoes.length, 2);
});

test('KIT-07: receita do painel (com chá à escolha), validação, tirar das contas e tirar a receita', () => {
  assert.throws(() => KS.alterar('lj', { cod: '1', versao: { itens: [] } }), /pelo menos um item/);
  assert.throws(() => KS.alterar('lj', { cod: '1', versao: { itens: [{ cod: 'A', qtd: 0 }] } }), /maior que zero/);
  assert.throws(() => KS.alterar('lj', { cod: '1', versao: { cha: { n: 3, g: 0 } } }), /gramas/);
  KS.alterar('lj', { cod: '84010', nome: 'Set Noite Feliz', versao: { itens: [{ cod: '84010', nome: 'Caixa', qtd: 1 }], cha: { n: 3, g: 20 } } });
  assert.deepStrictEqual(KS.paraMotor('lj').kits['84010'].versoes[0].cha, { n: 3, g: 20 });
  KS.alterar('lj', { cod: '84010', fora: true });
  assert.ok(!KS.paraMotor('lj').kits['84010']);
  assert.ok(KS.paraTela('lj').kits.find((k) => k.cod === '84010').fora);
  assert.throws(() => KS.alterar('lj', { cod: '75070', removerDesde: null }), /feita no painel/);
  KS.alterar('lj', { cod: '84010', removerDesde: null });
  assert.ok(!KS.paraTela('lj').kits.find((k) => k.cod === '84010'));
});

test('KIT-10: minitins à escolha da loja — custo pelo minitin médio, consumo pelos pesos, validação no servidor', () => {
  const v = { itens: [{ cod: 'A', qtd: 1 }], cha: null, mini: { n: 2 } };
  const mi = K.chaMedio([['X', 3], ['Y', 1]], de); // (5×3 + 7×1) / 4 = 5,5
  assert.strictEqual(mi.v, 5.5);
  assert.strictEqual(K.custo(v, de, null, mi).v, 10 + 2 * 5.5);
  assert.deepStrictEqual(K.custo(v, de, null, null).falta, ['minitin']);
  const c = new Map(K.consumo(v, 2, null, [['X', 3], ['Y', 1]]));
  assert.strictEqual(c.get('A'), 2);
  assert.strictEqual(c.get('X'), 3); // 2 minitins × 2 kits × 3/4
  assert.strictEqual(c.get('Y'), 1);
  assert.ok(K.ehMinitin({ desc: 'Minitin Floral Whisper Green', un: 'Un' }));
  assert.ok(!K.ehMinitin({ desc: 'Chá Verde', un: 'Kg' }));
  assert.ok(K.indice({ k: { cod: 'K', versoes: [{ itens: [], mini: { n: 1 } }] } }).has('K'));
  assert.deepStrictEqual(KS.validarVersao({ itens: [], mini: { n: 3 } }).mini, { n: 3 });
  assert.throws(() => KS.validarVersao({ itens: [], mini: { n: 50 } }), /Minitins à escolha/);
  assert.strictEqual(KS.validarVersao({ itens: [{ cod: 'A', qtd: 1 }] }).mini, undefined);
  // o mesmo item pode entrar mais de uma vez (decisão do dono): as quantidades se somam no valor e no consumo
  const rep = KS.validarVersao({ itens: [{ cod: 'A', qtd: 1 }, { cod: 'A', qtd: 2 }] });
  assert.strictEqual(rep.itens.length, 2);
  assert.strictEqual(K.custo(rep, de).v, 30);
  assert.deepStrictEqual(K.consumo(rep, 1), [['A', 3]]);
});

test('EMB-CONF-01: a embalagem dos pacotes de chá no AppNext × a das Configurações, por tamanho (a mais comum vale; chá fora do peso avisa)', () => {
  const arq = KS.arqCompostos('emb');
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  const pac = (cod, nome, cha, emb) => ({ cod, nome, itens: [{ cod: cod.slice(0, -1), nome: 'Chá', un: 'Quilograma', qtd: cha }, ...emb.map(([c, q]) => ({ cod: c, nome: 'Emb ' + c, un: 'Unidade', qtd: q }))] });
  fs.writeFileSync(arq, JSON.stringify({ em: '2026-12-15T12:00:00Z', ok: true, kits: [
    pac('290011', 'Chá Verde 50G', 0.05, [['80149', 1], ['81010', 2]]),
    pac('290021', 'Chá Preto 50G', 0.05, [['81010', 2], ['80149', 1]]), // outra ordem: a mesma embalagem
    pac('290031', 'Chá Branco 50G', 0.05, [['80149', 1], ['81010', 1]]), // diferente, mas é minoria
    pac('290013', 'Chá Verde 250G', 0.25, [['80149', 1], ['81010', 2]]), // o AppNext usa o saco do 50 g
    pac('290014', 'Chá Verde 500G', 0.45, [['80151', 1], ['81010', 2]]), // 450 g de chá num pacote de 500 g
    vit(1),
  ] }));
  const cfg = { 50: [{ cod: '80149', qtd: 1 }, { cod: '81010', qtd: 2 }], 250: [{ cod: '80150', qtd: 1 }, { cod: '81010', qtd: 2 }], 500: [{ cod: '80151', qtd: 1 }, { cod: '81010', qtd: 2 }] };
  assert.strictEqual(KS.conferirEmbalagens('emb', cfg), null, 'antes de sincronizar não há leitura');
  KS.sincronizar('emb');
  const r = KS.conferirEmbalagens('emb', cfg);
  assert.deepStrictEqual(r.tams.map((t) => [t.g, t.lidos, t.igual, t.diferentes]), [[50, 3, true, 1], [250, 1, false, 0], [500, 1, true, 0]]);
  assert.deepStrictEqual(r.tams[1].appnext.map((x) => [x.cod, x.qtd]), [['80149', 1], ['81010', 2]]);
  assert.deepStrictEqual(r.tams[2].chaErrado, [{ cod: '290014', nome: 'Chá Verde 500G', g: 450 }]);
  assert.ok(!KS.paraMotor('emb').kits['290011'], 'os pacotes lidos continuam fora das contas dos kits');
  assert.deepStrictEqual([KS.gramasPacote('Chá X 1Kg'), KS.gramasPacote('Chá X 100G'), KS.gramasPacote('Set Vitamins')], [1000, 100, null]);
});
