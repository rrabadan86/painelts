'use strict';
// EST-PED-NOME-01 (loja real 21/12/2026): o Sistema de Pedidos corta o nome comprido ("… Piramidais 10 Sac") e o favorito e o
// robô diziam "não achou". Vale o nome igual; senão, o único cartão cujo nome é o começo do procurado. A busca usa até 40 letras.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const fonte = fs.readFileSync(path.join(__dirname, '../../public/js/carrinho-site.js'), 'utf8');
const linha = (ini) => fonte.slice(fonte.indexOf(ini), fonte.indexOf('\n', fonte.indexOf(ini)));
const corpo = fonte.slice(fonte.indexOf('  const termoBusca ='), fonte.indexOf('\n  }\n', fonte.indexOf('  function acharCartao(')) + 4);
// eslint-disable-next-line no-new-func
const F = new Function(`${linha('  const esq =')}\n${corpo}\nreturn { termoBusca, acharCartao };`)();

const NOME = 'African Sunset - Caixa Saches Piramidais 10 Saches';
const CS = [{ nome: 'Azahar Oolong - Caixa Sachês Piramidais (10 Sac' }, { nome: 'African Sunset - Caixa Saches Piramidais 10 Sac' }];

test('EST-PED-NOME-01: o favorito acha o produto de nome cortado e busca por até 40 letras', () => {
  assert.strictEqual(F.acharCartao(CS, NOME), CS[1]);
  assert.strictEqual(F.acharCartao(CS, 'Azahar Oolong - Caixa Sachês Piramidais (10 Saches)'), CS[0]);
  // nome igual ganha do começo
  const ig = [{ nome: 'Chá Verde' }, { nome: 'Chá Verde Limão' }];
  assert.strictEqual(F.acharCartao(ig, 'Chá Verde'), ig[0]);
  // dois cartões servem: não escolhe (nunca o produto errado no carrinho); começo curto demais também não
  assert.strictEqual(F.acharCartao([{ nome: 'Caixa Sachês Piramidais' }, { nome: 'Caixa Sachês Piramidais (10' }], 'Caixa Sachês Piramidais (10 Saches)'), null);
  assert.strictEqual(F.acharCartao([{ nome: 'Chá' }], 'Chá Verde'), null);
  assert.strictEqual(F.termoBusca(NOME), 'African Sunset - Caixa Saches Piramidais');
});

test('EST-PED-NOME-01: o robô do Sistema de Pedidos usa a mesma regra', () => {
  const py = `
import sys, json, types
sys.modules.setdefault("playwright", types.ModuleType("playwright"))
src = open(${JSON.stringify(path.join(__dirname, '../../coletor/nextsoft_pedido.py'))}, encoding="utf-8").read()
ns = {"re": None}
import re, unicodedata
ns.update(re=re, unicodedata=unicodedata)
exec(src[src.index("def esq("):src.index("def num(")], ns)
cs = json.loads(sys.argv[1])
print(json.dumps([ns["achar_card"](cs, ${JSON.stringify(NOME)}), ns["achar_card"]([{"nome": "Chá"}], "Chá Verde"), ns["termo_busca"](${JSON.stringify(NOME)})]))
`;
  const r = JSON.parse(execFileSync('python3', ['-c', py, JSON.stringify(CS)], { encoding: 'utf8' }));
  assert.deepStrictEqual(r, [CS[1], null, 'African Sunset - Caixa Saches Piramidais']);
});
