'use strict';
// ZAP-TRAVA-01: o WhatsApp da loja que para de receber — o que o painel mostra (saneado, só 3 dias) e quem pode religar.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const CONV = require('../../src/conversas');

const AG = Date.parse('2026-12-14T15:00:00Z');

test('ZAP-TRAVA-01: travouDe saneia o que vem do robô e esquece depois de 3 dias', () => {
  assert.strictEqual(CONV.travouDe(null, AG), null);
  assert.strictEqual(CONV.travouDe({ em: 'x' }, AG), null);
  assert.strictEqual(CONV.travouDe({ em: '2026-12-10T10:00:00Z', mensagens: 3 }, AG), null, 'mais de 3 dias');
  const t = CONV.travouDe({ em: '2026-12-14T12:00:00Z', desde: '2026-12-13T23:04:00Z', voltouEm: '2026-12-14T12:01:00Z', motivo: 'aviso', estado: 'ok', mensagens: 42, texto: 'SEGREDO', chat: '5562999990001' }, AG);
  assert.deepStrictEqual(t, { em: '2026-12-14T12:00:00.000Z', desde: '2026-12-13T23:04:00.000Z', voltouEm: '2026-12-14T12:01:00.000Z', motivo: 'aviso', estado: 'ok', mensagens: 42 });
  assert.strictEqual(CONV.travouDe({ em: '2026-12-14T12:00:00Z', motivo: '<b>', estado: '?', mensagens: -1 }, AG).motivo, 'aviso');
  assert.strictEqual(CONV.travouDe({ em: '2026-12-14T12:00:00Z', mensagens: 'x' }, AG).mensagens, null);
});

test('ZAP-TRAVA-01: vira aviso no Início só quando religou sozinho e trouxe mensagens, ou não conseguiu trazer', () => {
  const b = { em: '2026-12-14T12:00:00Z', estado: 'ok' };
  assert.strictEqual(CONV.travouAvisa({ ...b, motivo: 'aviso', mensagens: 3 }), true);
  assert.strictEqual(CONV.travouAvisa({ ...b, motivo: 'silencio', mensagens: 0 }), false, 'loja quieta: nada faltava');
  assert.strictEqual(CONV.travouAvisa({ ...b, motivo: 'aviso', estado: 'erro', mensagens: null }), true);
  assert.strictEqual(CONV.travouAvisa({ ...b, motivo: 'pedido', mensagens: 9 }), false, 'quem pediu já sabe');
  assert.strictEqual(CONV.travouAvisa(null), false);
});

test('ZAP-TRAVA-01: "Religar o WhatsApp" é só de quem vê as Conversas, grava com X-Painel e vai para a auditoria', () => {
  const s = fs.readFileSync(path.join(__dirname, '../../server.js'), 'utf8');
  const i = s.indexOf("app.post('/api/conversas/religar'");
  assert.ok(i > 0);
  const rota = s.slice(i, s.indexOf('\n});', i));
  assert.match(rota, /lojaConv(Gestor)?\(req, res\)/);
  assert.match(rota, /C\.auditar\(/);
  assert.ok(s.indexOf("app.use('/api/conversas', (req, res, next) => (req.method === 'GET' || req.get('X-Painel') === '1'") < i, 'o X-Painel do grupo vem antes');
  // o aviso do Início só leva o travou para quem vê as Conversas
  assert.match(fs.readFileSync(path.join(__dirname, '../../src/zap-api.js'), 'utf8'), /C\.podeConversas\(req\)/);
});
