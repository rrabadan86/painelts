'use strict';
// SCRIPT-REDE-01 (print do dono, 11/12/2026: "Não consegui consultar o GitHub · Failed to fetch" na janela
// "Atualizar dados do sistema"): sem conexão a janela mantém a última situação e fala em português; nunca o texto do navegador.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('SCRIPT-REDE-01: a janela da atualização não mostra o erro cru do navegador e mantém a última situação sem conexão', () => {
  const t = fs.readFileSync(path.join(__dirname, '../../public/js/script.js'), 'utf8');
  assert.ok(!/erro: e\.message/.test(t), 'não guarda o texto do navegador para mostrar');
  assert.ok(!/'Falha de conexão: ' \+ e\.message/.test(t), 'o aviso de "Rodar agora" não mostra o texto do navegador');
  assert.match(t, /info = Object\.assign\(\{ disponivel: true \}, info \|\| \{\}, \{ semRede: true \}\)/, 'mantém a situação anterior (falhou, log…)');
  assert.match(t, /Sem conexão com o painel agora\./);
  assert.match(t, /TS\.esperarVisivel\(\)\.then/, 'tenta de novo quando a página volta');
  assert.match(t, /info\.origem === 'vps' \? 'Não consegui consultar a atualização dos dados\.'/, 'não fala em GitHub quando a atualização é no servidor');
});
