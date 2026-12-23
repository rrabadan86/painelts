'use strict';
// OPE-05…08: fechamento do dia, quem recebe, avisos ao administrador e Telegram (src/notificacoes.js, src/avisos.js).
// Nada sai de verdade: o nodemailer é trocado por um falso (createTransport anota o e-mail) e o fetch global também
// (anota o que iria para o Telegram). Configuração e dados numa pasta temporária, apagada no fim.
const { test, before, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fech-avisos-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const ARQ_NOTIF = path.join(tmp, 'notificacoes.json');
const TOKEN = '123456789:AAFakeTokenDeTeste_naoEhDeVerdade42';
const DIA = '2026-11-20'; // sexta

let N, AV, C, nodemailer, createTransportOrig, fetchOrig;
const emails = []; // { smtp, msg }
const telegram = []; // { url, corpo }
const falharEmail = new Set(); // destinatários cujo envio falha
let respostaTelegram = null; // (url, corpo) => Response falsa; null = ok

before(() => {
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
  process.env.COLETOR_URL = ''; process.env.COLETOR_TOKEN = '';
  delete process.env.PAINEL_AMBIENTE;
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja Um' }, { id: 'l2', nome: 'Loja Dois' }], usuarios: {} }));
  C = require('../../src/config');
  nodemailer = require('nodemailer');
  createTransportOrig = nodemailer.createTransport;
  nodemailer.createTransport = (smtp) => ({
    sendMail: async (msg) => {
      if (falharEmail.has(msg.to)) throw new Error('Invalid login: 535 Username and Password not accepted');
      emails.push({ smtp, msg });
    },
  });
  fetchOrig = global.fetch;
  global.fetch = async (url, opt) => {
    const u = String(url);
    if (!u.startsWith('https://api.telegram.org/')) throw new Error('teste: chamada de rede inesperada para ' + u);
    const corpo = JSON.parse(opt.body);
    if (respostaTelegram) return respostaTelegram(u, corpo);
    telegram.push({ url: u, corpo });
    return { status: 200, json: async () => ({ ok: true, result: u.endsWith('/getUpdates') ? [] : {} }) };
  };
  N = require('../../src/notificacoes');
  AV = require('../../src/avisos');
});
after(() => {
  mock.timers.reset();
  nodemailer.createTransport = createTransportOrig;
  global.fetch = fetchOrig;
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});
beforeEach(() => { emails.length = 0; telegram.length = 0; falharEmail.clear(); respostaTelegram = null; });

const notif = (cfg) => fs.writeFileSync(ARQ_NOTIF, JSON.stringify(cfg));
const lerNotif = () => JSON.parse(fs.readFileSync(ARQ_NOTIF, 'utf8'));
const SMTP_GERAL = { host: 'smtp.geral.teste', port: 587, user: 'geral', pass: 'x', from: 'painel@geral.teste' };
const SMTP_L1 = { host: 'smtp.l1.teste', port: 587, user: 'l1', pass: 'y', from: 'loja1@l1.teste' };
const CAIXA = { formas: [{ rot: 'Dinheiro', valor: 50 }], suprimento: 0, sangria: 0, abertura: 0, fechamento: 50, deveria: 50, diferenca: 0 };
/** dados de uma loja com vendas no dia (o mesmo formato que o servidor entrega ao fechamento) */
const obter = (dia = DIA, comVenda = true) => async (id) => ({
  loja: { id, nome: id === 'l1' ? 'Loja Um' : 'Loja Dois', caixaDemo: CAIXA },
  vendas: comVenda ? [{ data: dia, cupom: '1', loja: id, vt: 100, qtd: 2, vendedor: 'ANA', grupoC: 'CHÁ VERDE' }] : [],
  metaPlanilha: null,
});
const paraOnde = () => emails.map((e) => e.msg.to).sort();
/** espera a rodada assíncrona do agendador terminar (o intervalo é falso; o resto é de verdade) */
async function esperar(cond, ms = 3000) {
  // Date pode estar parado pelo mock: conta voltas em vez de relógio
  for (let k = 0; k < ms / 10; k++) { if (cond()) return; await new Promise((ok) => setImmediate(ok)); await new Promise((ok) => setTimeout(ok, 10)); }
  assert.fail('a rodada do agendador não terminou');
}

// ============================================ OPE-05 ============================================
test('OPE-05: sem coletor, o fechamento sai uma vez por dia a partir do horário configurado', () => {
  const base = { ult: '2026-11-19', iso: DIA, ontem: '2026-11-19', horario: '23:30' };
  assert.deepStrictEqual(N.quandoFechamento(null, { ...base, hhmm: '23:29' }), {}, 'antes do horário: nada');
  assert.deepStrictEqual(N.quandoFechamento(null, { ...base, hhmm: '23:30' }), { dia: DIA, motivo: 'no horário' });
  assert.deepStrictEqual(N.quandoFechamento(null, { ...base, hhmm: '23:59' }), { dia: DIA, motivo: 'no horário' });
  assert.deepStrictEqual(N.quandoFechamento(null, { ...base, ult: DIA, hhmm: '23:45' }), {}, 'já enviado hoje: não repete');
  assert.deepStrictEqual(N.quandoFechamento({ configurada: false }, { ...base, hhmm: '23:31' }), { dia: DIA, motivo: 'no horário' }, 'coletor sem a loja: vale o horário');
});

test('OPE-05: com o coletor, sai depois da última atualização automática do dia; sem ela, às 6h com o dia de ontem', () => {
  const base = { ult: '2026-11-18', iso: DIA, ontem: '2026-11-19', horario: '23:30', hhmm: '22:10' };
  const st = (execucao) => ({ configurada: true, execucao });
  // a última atualização automática do dia terminou: envia aquele dia (não espera o horário)
  assert.deepStrictEqual(N.quandoFechamento(st({ ultimaDoDia: DIA, fim: '2026-11-21T01:05:00Z' }), base), { dia: DIA, motivo: 'depois da última atualização automática' });
  // ainda não terminou (sem fim): espera
  assert.deepStrictEqual(N.quandoFechamento(st({ ultimaDoDia: DIA, estado: 'rodando' }), base), {});
  // já enviado aquele dia: não repete
  assert.deepStrictEqual(N.quandoFechamento(st({ ultimaDoDia: DIA, fim: 'x' }), { ...base, ult: DIA }), {});
  // de manhã, sem a atualização de ontem: envia ontem às 6h (antes das 6h, espera)
  const semOntem = st({ ultimaDoDia: '2026-11-18', fim: 'x', estado: 'ok' });
  assert.deepStrictEqual(N.quandoFechamento(semOntem, { ...base, iso: '2026-11-20', hhmm: '05:59' }), {});
  assert.deepStrictEqual(N.quandoFechamento(semOntem, { ...base, ult: '2026-11-18', hhmm: '06:00' }), { dia: '2026-11-19', motivo: 'sem a última atualização automática de ontem (enviado às 6h)' });
  // coleta na fila ou rodando: espera ela terminar
  for (const estado of ['na_fila', 'rodando']) assert.deepStrictEqual(N.quandoFechamento(st({ ultimaDoDia: '2026-11-18', estado }), { ...base, hhmm: '07:00' }), {}, estado);
  // com o coletor, o horário configurado não manda sozinho
  assert.deepStrictEqual(N.quandoFechamento(st({ ultimaDoDia: '2026-11-19', fim: 'x' }), { ...base, ult: '2026-11-19', hhmm: '23:45' }), {});
});

test('OPE-05: o agendador envia o fechamento da loja ativa uma vez, marca o dia e não envia loja desligada', async (t) => {
  // 20/11/2026 20:00 em São Paulo; horário do fechamento 19:00
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.parse('2026-11-20T23:00:00Z') });
  t.after(() => mock.timers.reset());
  notif({ email: { ...SMTP_GERAL, destinos: [] }, lojas: {
    l1: { email: SMTP_L1, destinos: [{ email: 'gerente@l1.teste', nome: 'Gerente' }], fechamento: { ativo: true, horario: '19:00', ultimoEnvio: '2026-11-19' } },
    l2: { email: SMTP_L1, destinos: [{ email: 'gerente@l2.teste' }], fechamento: { ativo: false, horario: '19:00', ultimoEnvio: null } },
  } });
  const h = N.agendar(obter());
  try {
    mock.timers.tick(30e3);
    await esperar(() => lerNotif().lojas.l1.fechamento.ultimoEnvio === DIA && emails.length === 1);
    assert.deepStrictEqual(paraOnde(), ['gerente@l1.teste'], 'só a loja com o envio automático ligado');
    assert.match(emails[0].msg.subject, /Loja Um · fechamento de 20\/11\/2026/);
    assert.strictEqual(lerNotif().lojas.l2.fechamento.ultimoEnvio, null);
    const aud = fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8');
    assert.match(aud, /enviou fechamento do dia/);
    // próxima volta (30 s depois): já enviado hoje, não repete
    mock.timers.tick(30e3);
    for (let k = 0; k < 30; k++) { await new Promise((ok) => setImmediate(ok)); await new Promise((ok) => setTimeout(ok, 5)); }
    assert.strictEqual(emails.length, 1, 'não envia duas vezes no mesmo dia');
  } finally { clearInterval(h); }
});

test('OPE-05: se todos os envios falham, o dia não fica marcado (tenta de novo na próxima volta)', async (t) => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.parse('2026-11-20T23:00:00Z') });
  t.after(() => mock.timers.reset());
  notif({ email: { ...SMTP_GERAL, destinos: [] }, lojas: {
    l1: { email: SMTP_L1, destinos: [{ email: 'falha@l1.teste' }], fechamento: { ativo: true, horario: '19:00', ultimoEnvio: '2026-11-19' } },
  } });
  falharEmail.add('falha@l1.teste');
  const h = N.agendar(obter());
  try {
    mock.timers.tick(30e3);
    await esperar(() => /enviou fechamento do dia.*falha@l1\.teste/.test(fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8')));
    assert.strictEqual(lerNotif().lojas.l1.fechamento.ultimoEnvio, '2026-11-19', 'voltou para o último envio que deu certo');
    // deu certo na volta seguinte: agora marca
    falharEmail.clear();
    mock.timers.tick(30e3);
    await esperar(() => lerNotif().lojas.l1.fechamento.ultimoEnvio === DIA);
    assert.deepStrictEqual(paraOnde(), ['falha@l1.teste']);
  } finally { clearInterval(h); }
});

// ============================================ FECH-COLETA-OK-01 ============================================
test('FECH-COLETA-OK-01: a coleta da noite que falhou não libera o fechamento: espera outra ou sai às 6h com o aviso', async () => {
  const falhou = { configurada: true, execucao: { estado: 'falhou', ultimaDoDia: DIA, fim: '2026-11-21T02:10:00Z' } };
  const noite = { ult: '2026-11-19', iso: DIA, ontem: '2026-11-19', horario: '23:30', hhmm: '23:40' };
  assert.deepStrictEqual(N.quandoFechamento(falhou, noite), {}, 'antes: saía "sem vendas" e o dia ficava marcado');
  const ok = { configurada: true, execucao: { ...falhou.execucao, estado: 'ok' } };
  assert.strictEqual(N.quandoFechamento(ok, noite).dia, DIA);
  const manha = { ult: '2026-11-19', iso: '2026-11-21', ontem: DIA, horario: '23:30', hhmm: '06:00' };
  assert.deepStrictEqual(N.quandoFechamento(falhou, { ...manha, hhmm: '05:59' }), {});
  const q = N.quandoFechamento(falhou, manha);
  assert.strictEqual(q.dia, DIA); assert.match(q.aviso, /podem estar incompletos/);
  assert.strictEqual(N.quandoFechamento({ configurada: true, execucao: { estado: 'ok', fim: 'x' } }, manha).aviso, undefined, 'outra coleta deu certo depois: sem aviso');
  // o aviso vai no e-mail
  notif({ email: { ...SMTP_GERAL, destinos: [] }, lojas: { l1: { email: SMTP_L1, destinos: [{ email: 'gerente@l1.teste' }] } } });
  await N.enviarFechamentoLoja(obter(), 'l1', { dia: DIA, aviso: q.aviso });
  assert.match(emails[0].msg.text, /⚠ A última atualização das vendas falhou/); assert.match(emails[0].msg.html, /podem estar incompletos/);
});

test('FECH-COLETA-OK-01: coletor que existe e não respondeu uma vez não vale como "sem coletor": espera a coleta da noite', async (t) => {
  const COL = require('../../src/coletor'), orig = { ativo: COL.ativo, status: COL.status };
  t.after(() => { Object.assign(COL, orig); mock.timers.reset(); });
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.parse('2026-11-21T02:30:00Z') }); // 23:30 em São Paulo
  notif({ email: { ...SMTP_GERAL, destinos: [] }, lojas: { l1: { email: SMTP_L1, destinos: [{ email: 'gerente@l1.teste' }], fechamento: { ativo: true, horario: '23:30', ultimoEnvio: '2026-11-19' } } } });
  let voltas = 0, resposta = null;
  COL.ativo = () => true;
  COL.status = async () => { voltas++; if (!resposta) throw new Error('o coletor não respondeu'); return resposta; };
  const h = N.agendar(obter());
  try {
    mock.timers.tick(30e3);
    await esperar(() => voltas >= 1); await new Promise((ok) => setTimeout(ok, 80));
    assert.strictEqual(emails.length, 0, 'não manda com o dia pela metade');
    resposta = { configurada: true, execucao: { estado: 'ok', ultimaDoDia: DIA, fim: '2026-11-21T02:31:00Z' } };
    mock.timers.tick(30e3);
    await esperar(() => emails.length === 1);
  } finally { clearInterval(h); }
});

// ============================================ EMAIL-ESPERA-01 ============================================
test('EMAIL-ESPERA-01: envio que falha espera cada vez mais, para depois de 8 tentativas no dia e só audita a primeira falha e a desistência', async (t) => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.parse('2026-11-20T10:00:00Z') }); // 07:00 em São Paulo
  t.after(() => mock.timers.reset());
  const lojas = { l1: { email: SMTP_L1, destinos: [{ email: 'espera@l1.teste' }], fechamento: { ativo: true, horario: '06:00', ultimoEnvio: '2026-11-19' } } };
  const geral = { ...SMTP_GERAL, destinos: [{ email: 'geral@rede.teste', lojas: ['*'] }] };
  notif({ ativo: true, horario: '06:00', ultimoEnvio: '2026-11-19', email: geral, lojas });
  const nm = require('nodemailer'), antes = nm.createTransport;
  const logins = { fechamento: [], resumo: [] };
  let falhar = true;
  nm.createTransport = () => ({ sendMail: async (m) => { if (!falhar) { emails.push(m); return; } logins[/fechamento/.test(m.subject) ? 'fechamento' : 'resumo'].push(Date.now()); throw new Error('535 senha recusada'); } });
  t.after(() => { nm.createTransport = antes; });
  const aud = () => fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8').split('\n').filter((l) => /espera@l1\.teste|resumo diário/.test(l));
  fs.rmSync(path.join(tmp, 'auditoria.jsonl'), { force: true }); fs.writeFileSync(path.join(tmp, 'auditoria.jsonl'), '');
  let volta = null;
  const real = global.setInterval; global.setInterval = (fn) => { volta = fn; return 0; };
  try { N.agendar(obter()); } finally { global.setInterval = real; }
  for (let k = 0; k < 2 * 60 * 16; k++) { mock.timers.tick(30e3); await volta(); } // 16 horas, a cada 30 s
  for (const q of ['resumo', 'fechamento']) {
    const min = logins[q].slice(1).map((x, i) => Math.round((x - logins[q][i]) / 60e3 * 2) / 2);
    if (q === 'resumo') { assert.strictEqual(logins[q].length, 8); assert.deepStrictEqual(min, [0.5, 5, 15, 30, 60, 120, 120]); }
  }
  // o fechamento tem 2 destinatários (o da loja e o geral): 8 tentativas, 16 envios
  assert.strictEqual(logins.fechamento.length, 16);
  const linhas = aud();
  assert.strictEqual(linhas.length, 4, linhas.join('\n'));
  assert.strictEqual(linhas.filter((l) => /desistiu de enviar/.test(l)).length, 2);
  assert.strictEqual(lerNotif().ultimoEnvio, '2026-11-19'); assert.strictEqual(lerNotif().lojas.l1.fechamento.ultimoEnvio, '2026-11-19');
  // arrumou a senha: não espera o dia seguinte
  falhar = false;
  const c = lerNotif(); c.email.pass = 'nova'; notif(c);
  mock.timers.tick(30e3); await volta();
  assert.strictEqual(emails.length, 3); assert.strictEqual(lerNotif().ultimoEnvio, DIA);
});

// ============================================ OPE-06 ============================================
test('OPE-06: recebem os destinatários da loja e os gerais que acompanham a loja (ou todas); nunca os de outra loja; sem repetir', async () => {
  notif({
    email: { ...SMTP_GERAL, destinos: [
      { email: 'franqueador@rede.teste', nome: 'Rede', lojas: ['*'] },
      { email: 'consultor@rede.teste', lojas: ['l1'] },
      { email: 'outra@rede.teste', lojas: ['l2'] },
      { email: 'GERENTE@l1.teste', lojas: ['l1'] }, // o mesmo da loja, com outra caixa: um e-mail só
    ] },
    lojas: { l1: { email: SMTP_L1, destinos: [{ email: 'gerente@l1.teste', nome: 'Gerente' }], fechamento: { ativo: true } } },
  });
  const r = await N.enviarFechamentoLoja(obter(), 'l1', { dia: DIA });
  assert.deepStrictEqual(paraOnde(), ['consultor@rede.teste', 'franqueador@rede.teste', 'gerente@l1.teste']);
  assert.ok(r.every((x) => x.ok && x.canal === 'email' && x.loja === 'Loja Um'));
  // pelo Gmail da própria loja
  assert.ok(emails.every((e) => e.smtp.host === SMTP_L1.host && e.msg.from === SMTP_L1.from));
});

test('OPE-06: sem Gmail da loja usa o servidor geral; sem nenhum, ninguém recebe e o motivo aparece', async () => {
  notif({ email: { ...SMTP_GERAL, destinos: [] }, lojas: { l1: { destinos: [{ email: 'gerente@l1.teste' }] } } });
  await N.enviarFechamentoLoja(obter(), 'l1', { dia: DIA });
  assert.deepStrictEqual(paraOnde(), ['gerente@l1.teste']);
  assert.strictEqual(emails[0].smtp.host, SMTP_GERAL.host);
  emails.length = 0;
  notif({ email: { host: '', from: '', destinos: [] }, lojas: { l1: { destinos: [{ email: 'gerente@l1.teste' }] } } });
  const r = await N.enviarFechamentoLoja(obter(), 'l1', { dia: DIA });
  assert.strictEqual(emails.length, 0);
  assert.deepStrictEqual(r, [{ canal: 'email', loja: 'Loja Um', para: 'gerente@l1.teste', ok: false, erro: 'a loja ainda não tem o Gmail configurado' }]);
});

test('OPE-06: quem está marcado "sem caixa" recebe o fechamento sem o fechamento de caixa; os outros, completo', async () => {
  notif({ email: { ...SMTP_GERAL, destinos: [] }, lojas: { l1: { email: SMTP_L1, destinos: [{ email: 'gerente@l1.teste' }, { email: 'vend@l1.teste', caixa: false }] } } });
  await N.enviarFechamentoLoja(obter(), 'l1', { dia: DIA });
  const de = (para) => emails.find((e) => e.msg.to === para).msg;
  assert.match(de('gerente@l1.teste').text, /Fechamento de caixa/);
  assert.match(de('gerente@l1.teste').text, /Dinheiro/);
  assert.doesNotMatch(de('vend@l1.teste').text, /Fechamento de caixa|Dinheiro|Deveria ter em caixa/);
  assert.doesNotMatch(de('vend@l1.teste').html, /Fechamento de caixa|Deveria ter em caixa/);
  assert.match(de('vend@l1.teste').text, /Vendas realizadas/, 'o resto do fechamento vai igual');
});

test('OPE-06: no Telegram, só as conversas que acompanham a loja; "só para" (teste) manda para um destinatário só', async () => {
  notif({
    telegram: { token: TOKEN, destinos: [{ chatId: '11', nome: 'Dono', lojas: ['*'] }, { chatId: '22', lojas: ['l2'] }, { chatId: '33', lojas: ['l1'] }] },
    email: { ...SMTP_GERAL, destinos: [{ email: 'franqueador@rede.teste', lojas: ['*'] }] },
    lojas: { l1: { email: SMTP_L1, destinos: [{ email: 'gerente@l1.teste' }] } },
  });
  await N.enviarFechamentoLoja(obter(), 'l1', { dia: DIA });
  assert.deepStrictEqual([...new Set(telegram.map((x) => x.corpo.chat_id))].sort(), ['11', '33']);
  emails.length = 0; telegram.length = 0;
  await N.enviarFechamentoLoja(obter(), 'l1', { dia: DIA, soPara: 'GERENTE@l1.teste' });
  assert.deepStrictEqual(paraOnde(), ['gerente@l1.teste']);
  assert.strictEqual(telegram.length, 0);
});

test('OPE-06: o teste de um destinatário geral manda um e-mail por loja que ele acompanha, só das lojas permitidas', async () => {
  notif({
    email: { ...SMTP_GERAL, destinos: [{ email: 'rede@rede.teste', lojas: ['*'] }, { email: 'so-l2@rede.teste', lojas: ['l2'] }] },
    lojas: { l1: { destinos: [{ email: 'gerente@l1.teste' }] }, l2: { destinos: [{ email: 'gerente@l2.teste' }] } },
  });
  let r = await N.enviarFechamento(obter(), { soDestino: { canal: 'email', id: 'rede@rede.teste' }, dia: DIA });
  assert.deepStrictEqual(r.map((x) => [x.loja, x.para]).sort(), [['Loja Dois', 'rede@rede.teste'], ['Loja Um', 'rede@rede.teste']]);
  assert.deepStrictEqual(paraOnde(), ['rede@rede.teste', 'rede@rede.teste'], 'os gerentes das lojas não recebem o teste');
  emails.length = 0;
  r = await N.enviarFechamento(obter(), { soDestino: { canal: 'email', id: 'rede@rede.teste' }, dia: DIA, lojas: ['l1'] });
  assert.deepStrictEqual(r.map((x) => x.loja), ['Loja Um'], 'franqueado: só as lojas dele');
  emails.length = 0;
  r = await N.enviarFechamento(obter(), { soDestino: { canal: 'email', id: 'so-l2@rede.teste' }, dia: DIA, lojas: ['l1'] });
  assert.deepStrictEqual(r, [], 'quem não acompanha a loja não recebe');
});

test('OPE-06: loja sem vendas no dia avisa no texto ("sem vendas registradas"), sem números', async () => {
  notif({ email: { ...SMTP_GERAL, destinos: [] }, lojas: { l1: { destinos: [{ email: 'gerente@l1.teste' }] } } });
  await N.enviarFechamentoLoja(obter(DIA, false), 'l1', { dia: DIA });
  assert.match(emails[0].msg.text, /Sem vendas registradas em 20\/11\/2026/);
  assert.doesNotMatch(emails[0].msg.text, /Vendas realizadas/);
});

// ============================================ OPE-07 ============================================
test('OPE-07: avisa na 2ª falha seguida, uma vez só, e manda "voltou ao normal" quando dá certo; a mesma execução não conta duas vezes', () => {
  const st = { partes: {}, semVenda: {} };
  assert.strictEqual(AV.registrar(st, 'l1|vendas', 'f1', false, 'erro 1'), null, '1ª falha: ainda não');
  assert.strictEqual(AV.registrar(st, 'l1|vendas', 'f1', false, 'erro 1'), null, 'a mesma execução: não conta de novo');
  assert.strictEqual(st.partes['l1|vendas'].falhas, 1);
  assert.strictEqual(AV.registrar(st, 'l1|vendas', 'f2', false, 'erro 2'), 'falhou');
  assert.strictEqual(AV.registrar(st, 'l1|vendas', 'f3', false, 'erro 3'), null, 'já avisado: não repete');
  assert.strictEqual(AV.registrar(st, 'l1|vendas', 'f4', true), 'voltou');
  assert.strictEqual(AV.registrar(st, 'l1|vendas', 'f5', true), null);
  // falha, certo, falha: não são seguidas
  assert.strictEqual(AV.registrar(st, 'l1|xml', 'a', false), null);
  assert.strictEqual(AV.registrar(st, 'l1|xml', 'b', true), null, 'sem aviso antes, sem "voltou"');
  assert.strictEqual(AV.registrar(st, 'l1|xml', 'c', false), null);
});

/** dependências falsas do verificar: coletor com a execução dada, FIXE sem e-mail, base de vendas */
function deps({ execucao, ultimaVenda, diasVenda = [], email = 'admin@painel.teste', smtp = SMTP_GERAL } = {}) {
  const enviados = [];
  return {
    enviados,
    COL: { ativo: () => !!execucao, status: async (id) => (id === 'l1' ? { configurada: true, execucao } : { configurada: false }) },
    FX: { situacao: () => ({ ultimo: null }) },
    B: { existe: (id) => id === 'l1' && !!ultimaVenda, resumo: () => ({ ultimaVenda }), lerDesde: () => diasVenda.map((data) => ({ data })), ler: () => [] },
    NOTIF: {
      ler: () => ({ avisos: { email }, email: smtp || { host: '', from: '' } }),
      enviarEmail: async (para, assunto, texto, html, s) => { enviados.push({ para, assunto, texto, smtp: s }); },
    },
  };
}
const limparEstado = () => fs.rmSync(path.join(tmp, '_sistema', 'avisos.json'), { force: true });

test('OPE-07: coleta que falhou duas vezes seguidas vira e-mail ao administrador com o final do log; depois "voltou ao normal"', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-20T12:00:00Z') }); // 9h em São Paulo (antes das 10h)
  t.after(() => mock.timers.reset());
  limparEstado();
  const exec = (fim, ok) => ({ fim, estado: ok ? 'ok' : 'falhou', tipo: 'vendas', gatilho: 'agenda', log: ['linha a', 'Erro: login recusado'] });
  let d = deps({ execucao: exec('2026-11-20T03:00:00Z', false) });
  await AV.verificar(d);
  assert.strictEqual(d.enviados.length, 0, '1ª falha: sem aviso');
  d = deps({ execucao: exec('2026-11-20T04:00:00Z', false) });
  await AV.verificar(d);
  assert.strictEqual(d.enviados.length, 1);
  assert.strictEqual(d.enviados[0].para, 'admin@painel.teste');
  assert.match(d.enviados[0].assunto, /Loja Um: vendas falhou duas vezes seguidas/);
  assert.match(d.enviados[0].texto, /Erro: login recusado/);
  assert.strictEqual(d.enviados[0].smtp.host, SMTP_GERAL.host, 'pelo servidor geral do painel');
  d = deps({ execucao: exec('2026-11-20T05:00:00Z', false) });
  await AV.verificar(d);
  assert.strictEqual(d.enviados.length, 0, 'a 3ª falha não repete o aviso');
  d = deps({ execucao: exec('2026-11-20T06:00:00Z', true) });
  await AV.verificar(d);
  assert.deepStrictEqual(d.enviados.map((x) => x.assunto), ['✓ Loja Um: vendas voltou ao normal']);
});

test('OPE-07: importação do histórico não conta; sem e-mail do administrador ou sem o servidor geral, nada é enviado', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-20T12:00:00Z') });
  t.after(() => mock.timers.reset());
  limparEstado();
  for (const fim of ['h1', 'h2', 'h3']) {
    const d = deps({ execucao: { fim, estado: 'falhou', tipo: 'vendas', gatilho: 'historico', log: [] } });
    await AV.verificar(d);
    assert.strictEqual(d.enviados.length, 0, 'histórico');
  }
  limparEstado();
  for (const extra of [{ email: '' }, { smtp: null }]) {
    for (const fim of ['a1', 'a2']) {
      const d = deps({ execucao: { fim, estado: 'falhou', tipo: 'vendas', gatilho: 'agenda', log: [] }, ...extra });
      await AV.verificar(d);
      assert.strictEqual(d.enviados.length, 0, JSON.stringify(extra));
    }
  }
  // o aviso do sistema não usa o Gmail de franqueado: só o servidor geral
  assert.strictEqual(AV.smtpAviso({ ler: () => ({ email: { host: '', from: '' }, lojas: { l1: { email: SMTP_L1 } } }) }), null);
});

test('OPE-07: e-mail do aviso que falhou é tentado de novo na próxima verificação', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-20T12:00:00Z') });
  t.after(() => mock.timers.reset());
  limparEstado();
  const exec = (fim) => ({ fim, estado: 'falhou', tipo: 'vendas', gatilho: 'agenda', log: [] });
  await AV.verificar(deps({ execucao: exec('x1') }));
  const d = deps({ execucao: exec('x2') });
  d.NOTIF.enviarEmail = async () => { throw new Error('SMTP fora do ar'); };
  const erroOrig = console.error; console.error = () => {};
  try { await AV.verificar(d); } finally { console.error = erroOrig; }
  const d2 = deps({ execucao: exec('x2') }); // a mesma execução: agora o e-mail sai
  await AV.verificar(d2);
  assert.strictEqual(d2.enviados.length, 1);
  assert.match(d2.enviados[0].assunto, /falhou duas vezes seguidas/);
});

test('OPE-07: às 10h, loja que costuma vender no dia e está sem as vendas de ontem gera um aviso por dia; loja que não costuma, nenhum', async (t) => {
  limparEstado();
  // ontem = quinta 19/11; nas 8 quintas anteriores a loja vendeu em 6
  const quintas = [1, 2, 3, 4, 5, 6].map((k) => new Date(Date.parse('2026-11-19T12:00:00Z') - 7 * k * 864e5).toISOString().slice(0, 10));
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-20T12:59:00Z') }); // 9h59: ainda não
  t.after(() => mock.timers.reset());
  let d = deps({ ultimaVenda: '2026-11-18', diasVenda: quintas });
  await AV.verificar(d);
  assert.strictEqual(d.enviados.length, 0, 'antes das 10h');
  mock.timers.setTime(Date.parse('2026-11-20T13:05:00Z')); // 10h05
  d = deps({ ultimaVenda: '2026-11-18', diasVenda: quintas });
  await AV.verificar(d);
  assert.deepStrictEqual(d.enviados.map((x) => x.assunto), ['⚠ Loja Um: sem as vendas de ontem']);
  assert.match(d.enviados[0].texto, /última venda: 18\/11\/2026/);
  d = deps({ ultimaVenda: '2026-11-18', diasVenda: quintas });
  await AV.verificar(d);
  assert.strictEqual(d.enviados.length, 0, 'um aviso por dia');
  // loja que não costuma vender na quinta (só 4 de 8): nenhum aviso
  limparEstado();
  d = deps({ ultimaVenda: '2026-11-18', diasVenda: quintas.slice(0, 4) });
  await AV.verificar(d);
  assert.strictEqual(d.enviados.length, 0);
  // com as vendas de ontem: nenhum aviso
  limparEstado();
  d = deps({ ultimaVenda: '2026-11-19', diasVenda: quintas });
  await AV.verificar(d);
  assert.strictEqual(d.enviados.length, 0);
});

// ============================================ OPE-08 ============================================
test('OPE-08: o token do Telegram nunca vai para a tela (visão pública da configuração)', () => {
  notif({ telegram: { token: TOKEN, destinos: [{ chatId: '11', nome: 'Dono', lojas: ['*'] }] }, email: { ...SMTP_GERAL, destinos: [] } });
  const pub = JSON.stringify(N.publico());
  assert.ok(!pub.includes(TOKEN) && !pub.includes(TOKEN.split(':')[1]), 'sem o token');
  assert.strictEqual(N.publico().telegram.configurado, true);
  assert.doesNotMatch(JSON.stringify(N.publicoLoja('l1')), new RegExp(TOKEN.split(':')[1]));
});

test('OPE-08: erro do Telegram nunca mostra o token', async () => {
  notif({ telegram: { token: TOKEN, destinos: [{ chatId: '11', lojas: ['*'] }] } });
  respostaTelegram = async (u) => { throw new Error(`request to ${u} failed, reason: socket hang up`); };
  await assert.rejects(N.avisarLoja('l1', 'oi'), (e) => !e.message.includes(TOKEN) && /\*\*\*/.test(e.message));
  respostaTelegram = async () => ({ status: 401, json: async () => ({ ok: false, description: 'Unauthorized' }) });
  await assert.rejects(N.avisarLoja('l1', 'oi'), (e) => e.message === 'Unauthorized');
  respostaTelegram = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(N.conversasTelegram(), /sem conexão com o Telegram/);
  // e nos resultados do envio do fechamento (o que vai para a tela e para a auditoria)
  respostaTelegram = async (u) => { throw new Error(`falhou ${u}`); };
  const r = await N.enviarFechamentoLoja(obter(), 'l1', { dia: DIA });
  assert.ok(r.length && r.every((x) => !JSON.stringify(x).includes(TOKEN)));
});

test('OPE-08: erro do Telegram com o token duas vezes na mensagem também não mostra o token', async () => {
  notif({ telegram: { token: TOKEN, destinos: [{ chatId: '11', lojas: ['*'] }] } });
  respostaTelegram = async (u) => { throw new Error(`request to ${u} failed (${u})`); };
  await assert.rejects(N.avisarLoja('l1', 'oi'), (e) => !e.message.includes(TOKEN));
});

test('OPE-08: mensagem longa vai em partes de até 4096 caracteres, na ordem, sem perder nada', async () => {
  notif({ telegram: { token: TOKEN, destinos: [{ chatId: '11', lojas: ['*'] }, { chatId: '22', lojas: ['l2'] }] } });
  const texto = Array.from({ length: 300 }, (_, i) => `linha ${i} ${'x'.repeat(20)}`).join('\n'); // ~9 mil caracteres
  const n = await N.avisarLoja('l1', texto);
  assert.strictEqual(n, 1, 'só quem acompanha a loja');
  assert.ok(telegram.length >= 3);
  assert.ok(telegram.every((x) => x.corpo.text.length <= 4096 && x.corpo.chat_id === '11' && x.url.endsWith('/sendMessage')));
  assert.strictEqual(telegram.map((x) => x.corpo.text).join(''), texto);
  // mensagem curta: uma parte só
  telegram.length = 0;
  await N.avisarLoja('l1', 'curta');
  assert.strictEqual(telegram.length, 1);
});

test('OPE-08: a divisão em partes não corta um emoji ao meio', async () => {
  notif({ telegram: { token: TOKEN, destinos: [{ chatId: '11', lojas: ['*'] }] } });
  const texto = 'a'.repeat(3899) + '👏' + 'b'.repeat(100);
  await N.avisarLoja('l1', texto);
  assert.ok(telegram.every((x) => x.corpo.text.isWellFormed()), 'cada parte é um texto válido');
  assert.strictEqual(telegram.map((x) => x.corpo.text).join(''), texto);
});

// ============================================ AVISO-TIPOS-01 ============================================
test('AVISO-TIPOS-01: extrato e composição dos kits não contam como coleta de vendas (nem alarme falso, nem escondem falha de verdade)', async () => {
  const EV = require('../../src/eventos');
  const ex = (hora, estado, tipo) => ({ estado, fim: `2026-11-20T${hora}:00:00-03:00`, tipo, gatilho: 'manual', por: 'x', log: ['erro: tempo esgotado'] });
  const avisar = async (execs) => {
    limparEstado();
    const env = [];
    for (const e of execs) { const d = deps({ execucao: e }); await AV.verificar(d); env.push(...d.enviados); }
    return env.length;
  };
  for (const tipo of ['extrato', 'compostos']) {
    assert.strictEqual(await avisar([ex('10', 'falhou', tipo), ex('11', 'falhou', tipo)]), 0, tipo);
    assert.strictEqual(await avisar([ex('12', 'falhou', 'ambos'), ex('13', 'ok', tipo), ex('14', 'falhou', 'ambos')]), 1, `${tipo} no meio não zera a conta`);
    EV.registrar('l2', { execucao: ex('15', 'falhou', tipo) });
  }
  assert.ok(!EV.lista('l2').some((e) => e.parte === 'vendas'));
  EV.registrar('l2', { execucao: ex('16', 'falhou', 'ambos') });
  assert.ok(EV.lista('l2').some((e) => e.parte === 'vendas' && !e.ok), 'a de vendas continua aparecendo');
});
