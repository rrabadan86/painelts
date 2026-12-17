'use strict';
// Clientes → Conversas (decisão do dono): o que o painel guarda das conversas do WhatsApp da loja (src/conversas.js).
const { test, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'conversas-'));
process.env.DATA_DIR = tmp;
process.env.CONFIG_FILE = path.join(tmp, 'lojas.json');
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja Um' }], usuarios: {} }));
const CONV = require('../../src/conversas');
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const AGORA = Date.parse('2026-11-22T15:00:00Z');
const m = (id, o = {}) => ({ seq: 0, id, chat: '5562999990001', deMim: false, em: '2026-11-22T14:00:00Z', tipo: 'texto', texto: 'oi ' + id, nome: 'Ana', ...o });

test('CONV-03: guarda por conversa, sem repetir; índice com a última mensagem, o nome e as não lidas', () => {
  assert.strictEqual(CONV.aplicar('l1', [m('a1'), m('a2', { em: '2026-11-22T14:05:00Z' }), m('a1'), m('b1', { chat: 'lid:777777', em: '2026-11-22T13:00:00Z', tipo: 'audio', texto: '' }), m('x', { chat: '120@g.us' }), m('y', { tipo: 'chamada' })], AGORA), 3);
  assert.strictEqual(CONV.aplicar('l1', [m('a1')], AGORA), 0, 'o mesmo id de novo não entra');
  // a loja respondeu (pelo celular ou pelo robô): conta na conversa, não nas não lidas
  CONV.aplicar('l1', [m('a3', { deMim: true, em: '2026-11-22T14:10:00Z', texto: 'Temos sim!', nome: 'ignora' })], AGORA);
  const l = CONV.lista('l1');
  assert.deepStrictEqual(l.map((x) => x.chave), ['5562999990001', 'lid:777777'], 'mais recente primeiro');
  assert.deepStrictEqual({ n: l[0].n, nome: l[0].nome, naoLidas: l[0].naoLidas, semResposta: l[0].semResposta, ult: l[0].ult }, { n: 3, nome: 'Ana', naoLidas: 2, semResposta: 0, ult: { id: 'a3', em: '2026-11-22T14:10:00.000Z', texto: 'Temos sim!', deMim: true, tipo: 'texto' } });
  assert.deepStrictEqual(CONV.mensagens('l1', '5562999990001').map((x) => x.id), ['a1', 'a2', 'a3'], 'em ordem de data');
  assert.strictEqual(CONV.mensagens('l1', '../../etc'), null, 'chave inválida não lê arquivo nenhum');
});

test('CONV-04: abrir marca como lida; mensagem nova do cliente volta a contar; o robô aparece com o nome da campanha', () => {
  assert.strictEqual(CONV.marcarLida('l1', '5562999990001', AGORA), true);
  assert.strictEqual(CONV.lista('l1')[0].naoLidas, 0);
  CONV.marcarRobo('l1', 'r1', 'Campanha Resumo diário', AGORA);
  CONV.aplicar('l1', [m('r1', { deMim: true, em: '2026-11-22T15:01:00Z', texto: 'Oi! Aqui é a Gabrielly' }), m('a4', { em: '2026-11-22T15:02:00Z' })], AGORA + 3 * 60e3);
  assert.strictEqual(CONV.lista('l1')[0].naoLidas, 1);
  const r = CONV.mensagens('l1', '5562999990001').find((x) => x.id === 'r1');
  assert.strictEqual(r.robo, 'Campanha Resumo diário');
});

test('CONV-10: "sem resposta" conta as mensagens do cliente depois da última resposta da loja; a lista marca a última do robô', () => {
  assert.strictEqual(CONV.semRespostaDe([]), 0);
  assert.strictEqual(CONV.semRespostaDe([{ deMim: false }, { deMim: true }, { deMim: false }, { deMim: false }]), 2);
  assert.strictEqual(CONV.semRespostaDe([{ deMim: false }, { deMim: true }]), 0, 'a loja respondeu: zera (sem precisar abrir no painel)');
  // depois do CONV-04 a última é do cliente (a4), depois do robô (r1)
  assert.strictEqual(CONV.lista('l1')[0].semResposta, 1);
  CONV.marcarRobo('l1', 'r2', 'Campanha Teste', AGORA);
  CONV.aplicar('l1', [m('r2', { deMim: true, em: '2026-11-22T15:10:00Z', texto: 'Oi do robô' })], AGORA + 11 * 60e3);
  const c = CONV.lista('l1')[0];
  assert.strictEqual(c.semResposta, 0, 'o robô respondeu por último');
  assert.strictEqual(c.ult.robo, 'Campanha Teste', 'a lista sabe que a última foi do robô (🤖)');
  // índice antigo, gravado sem a marca: calcula pelas mensagens na primeira leitura
  const arq = path.join(tmp, 'l1', 'conversas', 'indice.json');
  assert.ok(fs.existsSync(arq), 'índice em ' + arq);
  {
    const ind = JSON.parse(fs.readFileSync(arq, 'utf8'));
    for (const e of Object.values(ind)) delete e.semResposta;
    fs.writeFileSync(arq, JSON.stringify(ind));
    assert.strictEqual(CONV.lista('l1')[0].semResposta, 0);
    assert.ok(Object.values(JSON.parse(fs.readFileSync(arq, 'utf8'))).every((e) => e.semResposta != null), 'guardou a marca calculada');
  }
});

test('CONV-05: busca no serviço de 500 em 500, recomeça se o serviço zerou a contagem, e guarda 12 meses', async () => {
  const lotes = { 0: { ultimo: 3, itens: [{ ...m('s1', { chat: '5562988887777' }), seq: 1 }, { ...m('s2', { chat: '5562988887777' }), seq: 2 }], mais: true }, 2: { ultimo: 3, itens: [{ ...m('s3', { chat: '5562988887777' }), seq: 3 }], mais: false } };
  const pedidos = [];
  const zap = { conversas: async (id, desde) => { pedidos.push(desde); return lotes[desde] || { ultimo: 3, itens: [], mais: false }; } };
  assert.strictEqual(await CONV.buscar('l1', zap, AGORA), 3);
  assert.deepStrictEqual(pedidos, [0, 2]);
  assert.strictEqual(CONV.lerEstado('l1').desde, 3);
  // o serviço perdeu a contagem (ultimo < desde): pede tudo de novo; os ids não deixam repetir
  pedidos.length = 0;
  const zap2 = { conversas: async (id, desde) => { pedidos.push(desde); return { ultimo: 1, itens: desde === 0 ? [{ ...m('s1', { chat: '5562988887777' }), seq: 1 }] : [], mais: false }; } };
  assert.strictEqual(await CONV.buscar('l1', zap2, AGORA + 1), 0);
  assert.deepStrictEqual(pedidos, [3, 0]);
  // passou de 12 meses: sai (a limpeza roda uma vez por dia)
  const daquiUmAno = AGORA + 380 * 864e5;
  await CONV.buscar('l1', { conversas: async () => ({ ultimo: 1, itens: [], mais: false }) }, daquiUmAno);
  assert.deepStrictEqual(CONV.lista('l1'), []);
});

test('CONV-06: desconectar apaga tudo da loja', () => {
  CONV.aplicar('l1', [m('z1')], AGORA);
  assert.ok(CONV.lista('l1').length);
  CONV.apagar('l1');
  assert.deepStrictEqual(CONV.lista('l1'), []);
  assert.strictEqual(fs.existsSync(path.join(tmp, 'l1', 'conversas')), false);
});

test('CONV-SEMRESP-02: agradecimento, confirmação curta, emoji, figurinha e "parar" não pedem resposta; pergunta e assunto pedem', () => {
  const c = (texto, tipo = 'texto') => ({ deMim: false, tipo, texto });
  for (const t of ['Obrigada!', 'ta bem', 'Ta bom', 'Thanks', 'Obrigado', 'ok, valeu', 'Muito obrigada 🙏', '👍', '❤️❤️', 'kkkk', 'Sair', 'Igualmente, obrigada!', 'Combinado'])
    assert.ok(CONV.naoPedeResposta(c(t)), `"${t}" não pede resposta`);
  assert.ok(CONV.naoPedeResposta(c('', 'figurinha')), 'figurinha');
  for (const t of ['Obrigada, tem o chá de hibisco?', 'ok?', 'sim', 'Bom dia', 'Quero reservar 100g', 'Boa tarde! Tudo bem? Informamos que, nesta terça-feira, o shopping abre mais tarde'])
    assert.ok(!CONV.naoPedeResposta(c(t)), `"${t}" pede resposta`);
  assert.ok(!CONV.naoPedeResposta(c('', 'audio')), 'áudio pede resposta');
  assert.strictEqual(CONV.semRespostaDe([{ deMim: true }, c('Obrigada!')]), 0, 'terminou com agradecimento: sem a marca');
  assert.strictEqual(CONV.semRespostaDe([{ deMim: true }, c('Tem chá verde?'), c('obrigada')]), 1, 'a pergunta continua contando');
  assert.strictEqual(CONV.semRespostaDe([{ deMim: true }, c('Sair')]), 0, '"parar" já vira não quer mensagens');
});

test('CONV-RAPIDO-01: busca a cada poucos segundos sem gravar à toa — o arquivo só anda com mensagem nova (ou de minuto em minuto); o "Atualizado às" acompanha', async () => {
  const arq = path.join(tmp, 'l2', 'conversas', 'estado.json');
  const T = Date.parse('2026-12-14T15:00:00Z');
  const vazio = { conversas: async () => ({ ultimo: 0, itens: [], mais: false }) };
  await CONV.buscar('l2', vazio, T);
  const em1 = CONV.lerEstado('l2').em;
  await CONV.buscar('l2', vazio, T + 4000);
  assert.strictEqual(CONV.lerEstado('l2').em, em1, 'sem novidade em 4 s: não grava');
  assert.strictEqual(CONV.buscadoEm('l2'), new Date(T + 4000).toISOString(), 'a tela vê a hora da última busca');
  await CONV.buscar('l2', { conversas: async () => ({ ultimo: 1, itens: [{ ...m('r1', { chat: '5562977776666' }), seq: 1 }], mais: false }) }, T + 8000);
  assert.strictEqual(CONV.lerEstado('l2').desde, 1, 'mensagem nova: grava na hora');
  await CONV.buscar('l2', vazio, T + 70000);
  assert.strictEqual(CONV.lerEstado('l2').em, new Date(T + 70000).toISOString(), 'passou um minuto: grava');
  assert.ok(fs.existsSync(arq));
});

test('CONV-CIT-01: guarda a mensagem marcada na resposta (id, tipo e até 300 letras), limpa; sem citação nada muda', () => {
  CONV.aplicar('l1', [m('c1', { chat: '5562999990009', cit: { sid: '3EB0ABC123', tipo: 'texto', texto: 'Seus pontos vencem', outro: 'x' } }),
    m('c2', { chat: '5562999990009', em: '2026-11-22T14:01:00Z', cit: { sid: 'a/b', tipo: 'chamada', texto: 'y'.repeat(400) } }),
    m('c3', { chat: '5562999990009', em: '2026-11-22T14:02:00Z', cit: { sid: '', texto: '' } })], AGORA);
  const ms = CONV.mensagens('l1', '5562999990009');
  assert.deepStrictEqual(ms[0].cit, { sid: '3EB0ABC123', tipo: 'texto', texto: 'Seus pontos vencem' });
  assert.deepStrictEqual([ms[1].cit.sid, ms[1].cit.tipo, ms[1].cit.texto.length], ['', 'texto', 300]);
  assert.strictEqual(ms[2].cit, undefined);
});
