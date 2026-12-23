'use strict';
/**
 * Resumo diário por Telegram e/ou e-mail (config/notificacoes.json, editado em Configurações).
 * {
 *   ativo, horario: "08:00", ultimoEnvio: "2026-11-11",
 *   telegram: { token, destinos: [{ chatId, nome, lojas: ["*"] | [ids] }] },
 *   email:    { host, port, secure, user, pass, from, destinos: [{ email, nome, lojas }] },
 *   lojas: { <id>: { email: { host, port, secure, user, pass, from }, destinos: [{ email, nome }],
 *                    fechamento: { ativo, horario, ultimoEnvio } } }   ← fechamento do dia de cada franquia
 * }
 * Fechamento do dia: cada loja envia pelo PRÓPRIO Gmail (SMTP da loja) para os destinatários dela
 * e também para os destinatários gerais (franqueador) que acompanham aquela loja — um e-mail por loja.
 * Sem SMTP próprio, a loja usa o servidor geral.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./config');
const I = require('./indicadores');
const F = require('./fechamento');

const ARQ = path.join(C.CONFIG_DIR, 'notificacoes.json');
const PADRAO_LOJA = { email: { host: '', port: 587, secure: false, user: '', pass: '', from: '' }, destinos: [], fechamento: { ativo: false, horario: '23:30', ultimoEnvio: null } };
const PADRAO = { lojas: {}, avisos: { email: '' }, ativo: false, horario: '08:00', ultimoEnvio: null, alertas: true, fechamento: { ativo: false, horario: '23:30', ultimoEnvio: null }, telegram: { token: '', destinos: [] }, email: { host: '', port: 587, secure: false, user: '', pass: '', from: '', destinos: [] } };

function ler() {
  try { const j = JSON.parse(fs.readFileSync(ARQ, 'utf8')); return { ...PADRAO, ...j, avisos: { ...PADRAO.avisos, ...(j.avisos || {}) }, fechamento: { ...PADRAO.fechamento, ...(j.fechamento || {}) }, telegram: { ...PADRAO.telegram, ...(j.telegram || {}) }, email: { ...PADRAO.email, ...(j.email || {}) } }; } catch { return JSON.parse(JSON.stringify(PADRAO)); }
}
/** configuração do fechamento de uma loja (com padrões) — altera o objeto c quando criar */
function cfgLoja(c, id) {
  const x = (c.lojas ||= {})[id] ||= {};
  x.email = { ...PADRAO_LOJA.email, ...(x.email || {}) };
  x.destinos = Array.isArray(x.destinos) ? x.destinos : [];
  x.fechamento = { ...PADRAO_LOJA.fechamento, ...(x.fechamento || {}) };
  return x;
}
const smtpOk = (e) => !!(e && e.host && e.from);
/** visão da loja para a tela (sem a senha) */
function publicoLoja(id) {
  const c = ler();
  const x = cfgLoja(c, id);
  const gerais = c.email.destinos.filter((d) => d.lojas.includes('*') || d.lojas.includes(id)).map((d) => ({ email: d.email, nome: d.nome }));
  return {
    email: { host: x.email.host, port: x.email.port, secure: x.email.secure, user: x.email.user, from: x.email.from, temSenha: !!x.email.pass, configurado: smtpOk(x.email) },
    destinos: x.destinos, fechamento: x.fechamento, gerais, servidorGeral: smtpOk(c.email),
  };
}
function gravar(cfg) { C.gravarAtomico(ARQ, JSON.stringify(cfg, null, 2), 0o600); }

/** visão para a tela (sem segredos) */
function publico() {
  const c = ler();
  return {
    ativo: c.ativo, horario: c.horario, ultimoEnvio: c.ultimoEnvio, alertas: c.alertas, fechamento: c.fechamento, avisos: c.avisos,
    telegram: { configurado: !!c.telegram.token, destinos: c.telegram.destinos },
    email: { host: c.email.host, port: c.email.port, secure: c.email.secure, user: c.email.user, from: c.email.from, temSenha: !!c.email.pass, configurado: !!(c.email.host && c.email.from), destinos: c.email.destinos },
  };
}

// ---------- Telegram ----------
async function tg(token, metodo, corpo) {
  require('./config').travaHomolog('Telegram');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${metodo}`, { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo || {}) });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(j.description || `Telegram HTTP ${r.status}`);
    return j.result;
  } catch (e) {
    const msg = e.name === 'AbortError' ? 'o Telegram não respondeu' : e.message === 'fetch failed' ? 'sem conexão com o Telegram (a VPS consegue acessar api.telegram.org?)' : (token ? String(e.message).split(token).join('***') : String(e.message));
    throw new Error(msg);
  } finally { clearTimeout(t); }
}
/** pessoas que mandaram mensagem para o robô (para vincular) */
async function conversasTelegram() {
  const c = ler();
  if (!c.telegram.token) throw new Error('Cadastre o token do robô primeiro.');
  const ups = await tg(c.telegram.token, 'getUpdates', { limit: 100, allowed_updates: ['message'] });
  const m = new Map();
  for (const u of ups) {
    const ch = u.message && u.message.chat;
    if (!ch) continue;
    m.set(String(ch.id), { chatId: String(ch.id), nome: [ch.first_name, ch.last_name].filter(Boolean).join(' ') || ch.title || '', usuario: ch.username || '', texto: (u.message.text || '').slice(0, 40), em: new Date(u.message.date * 1000).toISOString() });
  }
  const ja = new Set(c.telegram.destinos.map((d) => String(d.chatId)));
  return [...m.values()].filter((x) => !ja.has(x.chatId));
}
/** mensagem longa em partes de até `max` (o Telegram aceita 4096): corta na última quebra de linha da parte quando dá,
 *  e nunca no meio de um emoji (par de "surrogates" do UTF-16) — OPE-08 */
function partesTelegram(texto, max = 3900) {
  const out = [];
  let i = 0;
  while (i < texto.length) {
    let fim = Math.min(texto.length, i + max);
    if (fim < texto.length) {
      const nl = texto.lastIndexOf('\n', fim - 1);
      if (nl > i + max / 2) fim = nl + 1;
      else { const c = texto.charCodeAt(fim - 1); if (c >= 0xd800 && c <= 0xdbff) fim--; }
    }
    out.push(texto.slice(i, fim));
    i = fim;
  }
  return out;
}
async function enviarTelegram(chatId, texto) {
  const c = ler();
  // Telegram limita 4096 caracteres por mensagem
  for (const parte of partesTelegram(texto)) await tg(c.telegram.token, 'sendMessage', { chat_id: chatId, text: parte, disable_web_page_preview: true });
}

// ---------- e-mail ----------
/** SMTP-01: a "conexão segura direta" segue a porta — 465 é sempre direta (SSL), 587 é sempre STARTTLS. A caixa marcada
 *  com a porta 587 (ou desmarcada com a 465) fazia o envio falhar com "wrong version number" antes mesmo da senha. */
function transporteSmtp(c) {
  const port = +c.port || 587;
  const secure = port === 465 ? true : port === 587 ? false : !!c.secure;
  return { host: c.host, port, secure, auth: c.user ? { user: c.user, pass: c.pass } : undefined, connectionTimeout: 15000 };
}
/** SMTP-02: erro do servidor de e-mail em português, dizendo o que fazer (sem caminho de arquivo nem dado da conta) */
function msgSmtp(e) {
  const m = String((e && e.message) || e || '');
  if (/wrong version number|ssl3_get_record|tls_validate_record_header|EPROTO/i.test(m)) return 'A porta não combina com a "Conexão segura direta": no Gmail use a porta 587 (sem marcar) ou a 465 (marcada) e clique em Salvar.';
  if (/Username and Password not accepted|535|Invalid login|BadCredentials/i.test(m)) return 'O Gmail recusou o usuário ou a senha: use a senha de app de 16 letras (passo 5 do passo a passo), não a senha normal da conta, e confira se a verificação em duas etapas está ativa.';
  if (/ETIMEDOUT|ECONNREFUSED|ENOTFOUND|Greeting never received|timeout/i.test(m)) return 'Não deu para falar com o servidor de e-mail: confira o Servidor (smtp.gmail.com) e a porta (587).';
  return m.replace(/\([^)]*\.c:\d+:[^)]*\)/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);
}
async function enviarEmail(para, assunto, texto, htmlPronto, smtp, anexos) {
  require('./config').travaHomolog('e-mail');
  const c = smtp || ler().email;
  if (!c.host || !c.from) throw new Error('Configure o servidor de e-mail.');
  const nodemailer = require('nodemailer');
  const t = nodemailer.createTransport(transporteSmtp(c));
  const esc = (s) => String(s).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#1d2b22">${texto.split('\n').map((l) => (l.startsWith('━') ? '<hr style="border:0;border-top:2px solid #2C5234">' : l ? `<div>${esc(l)}</div>` : '<br>')).join('')}</div>`;
  try {
    await t.sendMail({ from: c.from, to: para, subject: assunto, text: texto, html: htmlPronto || html, ...(anexos ? { attachments: anexos } : {}) });
  } catch (e) { throw new Error(msgSmtp(e)); }
}

// ---------- montagem ----------
/** obter(lojaId) → { loja, vendas, metaPlanilha } */
async function montarTexto(lojasIds, obter, comAlertas = true) {
  const cfg = C.get();
  const ids = lojasIds.includes('*') ? cfg.lojas.map((l) => l.id) : lojasIds;
  const blocos = [];
  for (const id of ids) {
    try {
      const d = await obter(id);
      if (!d) continue;
      const r = I.resumoDiario(d);
      const al = comAlertas ? r.alertas.filter((a) => a.tipo !== 'alta').slice(0, 4) : [];
      const bons = comAlertas ? r.alertas.filter((a) => a.tipo === 'alta').slice(0, 2) : [];
      let validade = [];
      try { validade = require('./lotes').linhasResumo(id); } catch { /* sem estoque: sem o bloco */ }
      blocos.push([`━━ ${r.titulo} ━━`, ...r.linhas, ...validade,
        ...(al.length ? ['', '⚠️ Atenção:', ...al.map((a) => '• ' + a.texto)] : []),
        ...(bons.length ? ['', '👏 Destaques:', ...bons.map((a) => '• ' + a.texto)] : [])].join('\n'));
    } catch (e) { blocos.push(`━━ ${id} ━━\nNão foi possível montar o resumo: ${e.message}`); }
  }
  if (!blocos.length) return null;
  return `☕ Tea Shop · resumo diário\n\n${blocos.join('\n\n')}\n\n— Desenvolvido por Rodrigo Rabadan`;
}

/** envia para todos (ou só para um destino, no teste) */
async function enviarTodos(obter, { soDestino } = {}) {
  const c = ler();
  const res = [];
  const assunto = `Tea Shop · resumo de ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`;
  if (c.telegram.token) {
    for (const d of c.telegram.destinos) {
      if (soDestino && !(soDestino.canal === 'telegram' && String(soDestino.id) === String(d.chatId))) continue;
      try { const txt = await montarTexto(d.lojas, obter, c.alertas); if (txt) { await enviarTelegram(d.chatId, txt); res.push({ canal: 'telegram', para: d.nome || d.chatId, ok: true }); } } catch (e) { res.push({ canal: 'telegram', para: d.nome || d.chatId, ok: false, erro: e.message }); }
    }
  }
  if (c.email.host) {
    for (const d of c.email.destinos) {
      if (soDestino && !(soDestino.canal === 'email' && soDestino.id === d.email)) continue;
      try { const txt = await montarTexto(d.lojas, obter, c.alertas); if (txt) { await enviarEmail(d.email, assunto, txt); res.push({ canal: 'email', para: d.email, ok: true }); } } catch (e) { res.push({ canal: 'email', para: d.email, ok: false, erro: e.message }); }
    }
  }
  return res;
}

// ---------- fechamento do dia (substitui a planilha preenchida à mão) ----------
/** fechamento de hoje de cada loja do destino → { texto, html } (null se nenhuma loja vendeu) */
async function montarFechamento(lojasIds, obter, dia, { semCaixa, aviso } = {}) {
  const cfg = C.get();
  const ids = lojasIds.includes('*') ? cfg.lojas.map((l) => l.id) : lojasIds;
  const textos = [], htmls = [];
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  for (const id of ids) {
    try {
      const d = await obter(id);
      if (!d) continue;
      const f = F.calcular(d, dia);
      if (semCaixa) f.caixa = null;
      if (!f.temVendas) { textos.push(`━━ ${f.loja.nome} ━━\nSem vendas registradas em ${dia.split('-').reverse().join('/')} (a coleta da noite já rodou?).`); htmls.push(`<p><b>${esc(f.loja.nome)}</b>: sem vendas registradas no dia.</p>`); continue; }
      // checklist de abertura e fechamento do dia (quem fez, a hora e o que faltou)
      let ck = null; try { ck = require('./checklist').textoFechamento(id, dia); } catch { /* sem checklist */ }
      textos.push(F.texto(f) + (ck ? `\n\n${ck}` : ''));
      htmls.push(F.html(f) + (ck ? `<div style="margin-top:10px;padding:8px 10px;background:#f4f1ea;border-radius:8px;font-size:13px">${ck.split('\n').map((l, k) => (k ? esc(l) : `<b>${esc(l)}</b>`)).join('<br>')}</div>` : ''));
    } catch (e) { textos.push(`━━ ${id} ━━\nNão foi possível montar o fechamento: ${e.message}`); }
  }
  if (!textos.length) return null;
  if (aviso) { textos.unshift(`⚠ ${aviso}`); htmls.unshift(`<p style="color:#a15c00"><b>⚠ ${esc(aviso)}</b></p>`); }
  return {
    texto: `☕ Tea Shop · fechamento do dia\nGerado automaticamente pelo Painel Tea Shop com as vendas do AppNext · desenvolvido por Rodrigo Rabadan\n\n${textos.join('\n\n')}`,
    html: `<div style="font-family:Arial,sans-serif">${htmls.join('<div style="height:18px"></div>')}<p style="color:#7a857d;font-size:12px">Não precisa responder: este e-mail é enviado todo dia pelo painel, no horário configurado.</p></div>`,
  };
}
/**
 * envia o fechamento de UMA loja: pelo Gmail da loja (ou o servidor geral), para os destinatários
 * da loja + os gerais (franqueador) que acompanham a loja; Telegram geral também, se houver.
 * soPara: só este e-mail/chatId (teste).
 */
/** FECH-REENV-01: dia que pode ter o fechamento reenviado — AAAA-MM-DD válido, até hoje e dos últimos 60 dias */
function diaReenvioOk(dia, hoje) {
  const d = String(dia || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d + 'T12:00:00Z')) || new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) !== d) return false;
  return d <= hoje && (Date.parse(hoje + 'T12:00:00Z') - Date.parse(d + 'T12:00:00Z')) / 864e5 <= 60;
}
async function enviarFechamentoLoja(obter, lojaId, { dia, soPara, aviso } = {}) {
  const c = ler();
  const x = cfgLoja(c, lojaId);
  const d = dia || I.hojeSP().iso;
  const loja = C.get().lojas.find((l) => l.id === lojaId);
  const nomeLoja = loja ? loja.nome : lojaId;
  const res = [];
  const m = await montarFechamento([lojaId], obter, d, { aviso });
  if (!m) return res;
  let mSem = null; // versão sem o fechamento de caixa (para quem não recebe o caixa)
  const semCx = new Set(x.destinos.filter((y) => y.caixa === false).map((y) => y.email.toLowerCase()));
  if (semCx.size) mSem = await montarFechamento([lojaId], obter, d, { semCaixa: true, aviso });
  const smtp = smtpOk(x.email) ? x.email : smtpOk(c.email) ? c.email : null;
  const assunto = assuntoFechamento(x.fechamento.assunto, nomeLoja, d);
  const cobre = (ls) => ls.includes('*') || ls.includes(lojaId);
  const emails = new Map();
  for (const y of x.destinos) emails.set(y.email.toLowerCase(), y.nome || y.email);
  for (const y of c.email.destinos) if (cobre(y.lojas)) emails.set(y.email.toLowerCase(), y.nome || y.email);
  for (const [email, nome] of emails) {
    if (soPara && soPara.toLowerCase() !== email) continue;
    if (!smtp) { res.push({ canal: 'email', loja: nomeLoja, para: email, ok: false, erro: 'a loja ainda não tem o Gmail configurado' }); continue; }
    const mm = semCx.has(email) && mSem ? mSem : m;
    try { await enviarEmail(email, assunto, mm.texto, mm.html, smtp); res.push({ canal: 'email', loja: nomeLoja, para: email, nome, ok: true }); } catch (e) { res.push({ canal: 'email', loja: nomeLoja, para: email, ok: false, erro: e.message }); }
  }
  if (c.telegram.token) {
    for (const y of c.telegram.destinos) {
      if (!cobre(y.lojas) || (soPara && String(soPara) !== String(y.chatId))) continue;
      try { await enviarTelegram(y.chatId, m.texto); res.push({ canal: 'telegram', loja: nomeLoja, para: y.nome || y.chatId, ok: true }); } catch (e) { res.push({ canal: 'telegram', loja: nomeLoja, para: y.nome || y.chatId, ok: false, erro: e.message }); }
    }
  }
  return res;
}
/** teste de um destinatário geral: um envio por loja que ele acompanha; lojas: limita às lojas dadas */
async function enviarFechamento(obter, { soDestino, dia, lojas } = {}) {
  const c = ler();
  const ids = C.get().lojas.map((l) => l.id).filter((id) => !lojas || lojas.includes(id)); // lojas: só estas (franqueado)
  const res = [];
  for (const id of ids) {
    const lista = soDestino && soDestino.canal === 'telegram' ? c.telegram.destinos : c.email.destinos;
    const alvo = soDestino && lista.find((y) => String(y.chatId || y.email) === String(soDestino.id));
    if (soDestino && !(alvo && (alvo.lojas.includes('*') || alvo.lojas.includes(id)))) continue;
    res.push(...await enviarFechamentoLoja(obter, id, { dia, soPara: soDestino && soDestino.id }));
  }
  return res;
}

/** assunto do e-mail do fechamento: modelo da loja com as tags {data} {dia} {mes} {ano} {loja} */
const ASSUNTO_PADRAO = '{loja} · fechamento de {data}';
function assuntoFechamento(modelo, nomeLoja, iso) {
  const [a, m, d] = iso.split('-');
  const t = String(modelo || '').trim() || ASSUNTO_PADRAO;
  return t.replace(/\{(data|dia|mes|mês|ano|loja)\}/gi, (_, k) => ({ data: `${d}/${m}/${a}`, dia: d, mes: m, 'mês': m, ano: a, loja: nomeLoja })[k.toLowerCase()]).slice(0, 200);
}
/** o modelo precisa levar a data do fechamento ({data}, ou {dia}, {mes} e {ano}) */
const assuntoValido = (t) => /\{data\}/i.test(t) || (/\{dia\}/i.test(t) && /\{m[eê]s\}/i.test(t) && /\{ano\}/i.test(t));

/** qual dia de fechamento enviar agora (ou nenhum). FECH-COLETA-OK-01: a última coleta do dia que falhou não libera o envio (saía
 *  "sem vendas" ou pela metade e o dia ficava marcado): espera outra ou as 6h, com o aviso; coletor sem resposta também espera */
function quandoFechamento(st, { ult, iso, ontem, hhmm, horario }) {
  if (st && (st.configurada || st.semResposta)) {
    const e = st.execucao;
    if (e && e.ultimaDoDia && e.fim && e.estado !== 'falhou' && e.ultimaDoDia > ult && e.ultimaDoDia >= ontem) return { dia: e.ultimaDoDia, motivo: 'depois da última atualização automática' };
    if (hhmm >= '06:00' && ult < ontem && !(e && ['na_fila', 'rodando'].includes(e.estado))) return { dia: ontem, motivo: 'sem a última atualização automática de ontem (enviado às 6h)', ...(e && e.estado === 'falhou' ? { aviso: 'A última atualização das vendas falhou: os números deste dia podem estar incompletos.' } : {}) };
    return {};
  }
  if (ult !== iso && hhmm >= horario) return { dia: iso, motivo: 'no horário' };
  return {};
}

/** situação do coletor da loja (null se não há coletor; semResposta se ele existe e não respondeu: não é o mesmo que não ter) */
async function statusColetor(id) {
  const COL = require('./coletor');
  if (!COL.ativo()) return null;
  try { return await COL.status(id); } catch { return { semResposta: true }; }
}

/** EMAIL-ESPERA-01: envio que falha é tentado de novo com espera crescente (na volta seguinte, 5 min, 15 min, 30 min, 1 h, 2 h…), no
 *  máximo 8 vezes por dia; a auditoria guarda a primeira falha e a desistência (antes: um login a cada 30 s e a auditoria cheia).
 *  Mudou a configuração do e-mail ou virou o dia: começa de novo. chave = 'geral' ou a loja */
const ESPERAS_MIN = [0, 5, 15, 30, 60, 120, 120];
const tentativas = new Map(); // chave -> { sinal, n, proxima }
function podeTentar(chave, sinal, agora = Date.now()) {
  const t = tentativas.get(chave);
  if (!t || t.sinal !== sinal) return true;
  return t.n <= ESPERAS_MIN.length && agora >= t.proxima;
}
/** anota a falha e diz o que auditar: 'primeira', 'desistiu' ou null */
function anotarFalha(chave, sinal, agora = Date.now()) {
  const a = tentativas.get(chave);
  const n = (a && a.sinal === sinal ? a.n : 0) + 1;
  tentativas.set(chave, { sinal, n, proxima: agora + (ESPERAS_MIN[n - 1] || 0) * 60e3 });
  return n === 1 ? 'primeira' : n > ESPERAS_MIN.length ? 'desistiu' : null;
}
const sinalDe = (dia, ...cfg) => crypto.createHash('sha256').update(JSON.stringify([dia, cfg])).digest('hex');

/** altera apenas campos pontuais relendo o arquivo atual (não sobrescreve edições feitas em paralelo) */
function alterarPontual(fn) {
  const atual = ler();
  fn(atual);
  gravar(atual);
}

/** agenda: confere a cada 30 s se chegou o horário (Brasília) */
let agendaRodando = false;
function agendar(obter) {
  return setInterval(async () => {
    if (agendaRodando) return;
    agendaRodando = true;
    try {
      const { iso, hhmm } = I.hojeSP();
      const ontem = new Date(Date.parse(iso + 'T12:00:00Z') - 86400e3).toISOString().slice(0, 10);
      for (const l of C.get().lojas) {
        const cLoja = ler();
        const x = cLoja.lojas && cLoja.lojas[l.id] && cfgLoja(cLoja, l.id);
        if (!x || !x.fechamento.ativo) continue;
        const ult = x.fechamento.ultimoEnvio || '';
        const { dia, motivo, aviso } = quandoFechamento(await statusColetor(l.id), { ult, iso, ontem, hhmm, horario: x.fechamento.horario });
        if (!dia) continue;
        const sinal = sinalDe(iso, dia, cLoja.email, cLoja.telegram, x.email, x.destinos);
        if (!podeTentar(l.id, sinal)) continue;
        const falhou = (falhas, envios) => {
          const q = anotarFalha(l.id, sinal);
          if (q) C.auditar('sistema', q === 'primeira' ? 'enviou fechamento do dia' : 'desistiu de enviar o fechamento do dia por hoje (muitas falhas)', l.id, { loja: l.id, dia, motivo, envios, falhas });
        };
        alterarPontual((atu) => { cfgLoja(atu, l.id).fechamento.ultimoEnvio = dia; });
        try {
          const r = await enviarFechamentoLoja(obter, l.id, { dia, aviso });
          const falhas = r.filter((y) => !y.ok).map((y) => `${y.para}: ${y.erro}`);
          if (r.length && falhas.length === r.length) {
            alterarPontual((atu) => { cfgLoja(atu, l.id).fechamento.ultimoEnvio = ult || null; });
            falhou(falhas, r.length);
            continue;
          }
          tentativas.delete(l.id);
          C.auditar('sistema', 'enviou fechamento do dia', l.id, { loja: l.id, dia, motivo, envios: r.length, falhas });
        } catch (e) {
          alterarPontual((atu) => { cfgLoja(atu, l.id).fechamento.ultimoEnvio = ult || null; });
          falhou([C.msgErro(e)], 0);
          console.error(`[fechamento] ${l.id}:`, e.message);
        }
      }
      const cGeral = ler();
      if (!cGeral.ativo || cGeral.ultimoEnvio === iso || hhmm < cGeral.horario) return;
      const ultGeral = cGeral.ultimoEnvio || null;
      const sinalG = sinalDe(iso, cGeral.email, cGeral.telegram);
      if (!podeTentar('geral', sinalG)) return;
      const falhouG = (falhas, envios) => {
        const q = anotarFalha('geral', sinalG);
        if (q) C.auditar('sistema', q === 'primeira' ? 'enviou resumo diário' : 'desistiu de enviar o resumo diário por hoje (muitas falhas)', 'notificações', { envios, falhas });
      };
      alterarPontual((atu) => { atu.ultimoEnvio = iso; });
      try {
        const r = await enviarTodos(obter);
        const falhas = r.filter((x) => !x.ok).map((x) => `${x.para}: ${x.erro}`);
        if (r.length && falhas.length === r.length) { alterarPontual((atu) => { atu.ultimoEnvio = ultGeral; }); falhouG(falhas, r.length); } else {
          tentativas.delete('geral');
          C.auditar('sistema', 'enviou resumo diário', 'notificações', { envios: r.length, falhas });
        }
        console.log(`[resumo] enviado: ${r.filter((x) => x.ok).length} ok, ${r.filter((x) => !x.ok).length} falha(s)`);
      } catch (e) {
        alterarPontual((atu) => { atu.ultimoEnvio = ultGeral; });
        falhouG([C.msgErro(e)], 0);
        console.error('[resumo] erro:', e.message);
      }
    } finally { agendaRodando = false; }
  }, 30e3);
}

/** aviso curto no Telegram para quem recebe os alertas desta loja (lista de espera etc.) */
async function avisarLoja(id, texto) {
  const c = ler();
  if (!c.telegram.token) return 0;
  let n = 0;
  for (const d of c.telegram.destinos) if ((d.lojas || []).includes('*') || (d.lojas || []).includes(id)) { await enviarTelegram(d.chatId, texto); n++; }
  return n;
}

module.exports = { diaReenvioOk, transporteSmtp, msgSmtp, avisarLoja, quandoFechamento, assuntoFechamento, assuntoValido, ASSUNTO_PADRAO, enviarEmail, ler, gravar, publico, publicoLoja, cfgLoja, conversasTelegram, enviarTodos, montarTexto, agendar, montarFechamento, enviarFechamento, enviarFechamentoLoja };
