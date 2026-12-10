'use strict';
// FECH-LEIAUTE-01: e-mail do fechamento no desenho aprovado pelo dono (10/12/2026) — a meta é só da loja (o Espaço Gourmet
// não entra nela), comparação com o ano passado é loja + EG, sem o azul que o modo escuro do Gmail deixava ilegível.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');

test('FECH-LEIAUTE-01: e-mail do fechamento — meta só da loja, loja + EG no topo, ▲▼ e nada de "undefined"', () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fechl-'));
  const FE = require('../../src/fechamento');
  const v = (data, cupom, vt, x = {}) => ({ data, cupom, loja: 'L', vendedor: 'ANA', descricao: 'Infusor', grupoC: 'ACESSÓRIOS', qtd: 1, vt, ...x });
  const vendas = [
    v('2026-11-20', 10, 600), v('2026-11-20', 11, 300, { descricao: 'Chá da casa', grupoC: 'ESPAÇO GOURMET' }),
    v('2025-11-21', 50, 400),
  ];
  const f = FE.calcular({ loja: { id: 'x', nome: 'Loja X', meta: 30000 }, vendas, metaPlanilha: null }, '2026-11-20');
  f.caixa = null;
  const h = FE.html(f);
  const txt = h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  // dia: loja 600 + EG 300 = 900; meta do dia 1.000 → 60% (com o EG daria 90%)
  assert.match(txt, /Vendas do dia · loja \+ EG R\$ 900,00 loja R\$ 600,00 · Espaço Gourmet R\$ 300,00/);
  assert.match(txt, /Loja: 60% da meta do dia/, 'a meta é só da loja');
  assert.doesNotMatch(txt, /90% da meta/);
  // ano passado: loja + EG 900 contra 400 → ▲ 125%
  assert.match(txt, /Loja \+ EG ▲ 125% vs\. sex 21\/11\/25/);
  assert.match(txt, /A meta do mês é só da loja/);
  assert.match(txt, /Para a loja bater a meta do mês/);
  assert.doesNotMatch(txt, /undefined|NaN|null/);
  assert.doesNotMatch(h, /#1F5FBF/i, 'sem o azul que some no modo escuro');
});
