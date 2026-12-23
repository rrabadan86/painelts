'use strict';
/**
 * Widget do celular (Android, pedido do dono de 15/12/2026; WIDGET-01…06): dois widgets na tela inicial —
 * Vendas (Hoje · Semana · Mês, com ↻ que aciona a busca das vendas) e Robô do WhatsApp (enviando / pausado com o motivo).
 *
 * O widget não tem o login do painel: cada pessoa (só admin e franqueado) gera uma CHAVE própria no menu do nome
 * ("📱 Widget do celular"). O painel guarda só o SHA-256 e os 4 últimos caracteres; a chave aparece uma vez, ao gerar.
 * A chave vale para:
 *  - GET  /api/widget            → os números das lojas da pessoa (sem custo, margem nem cliente; as contas oficiais)
 *  - POST /api/widget/atualizar  → o mesmo "Atualizar agora" do coletor (auditado, 1 a cada 5 min por loja; a homologação
 *                                   nunca roda: COL.ativo() é falso lá)
 * Mais nada: não abre o painel, não grava outra coisa. A permissão é conferida a cada pedido (usuário ativo, perfil admin
 * ou franqueado, prazo de acesso, lojas do cadastro) — tirar a loja, desativar ou apagar a chave corta na hora.
 * A chave vai no cabeçalho `Authorization: Bearer <chave>` (ou `?k=` para o widget que só sabe fazer um GET simples).
 */
const crypto = require('crypto');
const express = require('express');
const C = require('./config');
const CT = require('../public/js/contas');
const IND = require('./indicadores');
const MH = require('./metahoje');

const PERFIS = new Set(['admin', 'franqueado']);
const PREFIXO = 'tsw_';
const DIA = 86400000;
const diaIso = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / DIA);
const isoDia = (d) => new Date(d * DIA).toISOString().slice(0, 10);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000);

// ---------- chave ----------
const hashDe = (chave) => crypto.createHash('sha256').update(String(chave)).digest('hex');
function novaChave() { return PREFIXO + crypto.randomBytes(24).toString('base64url'); }
/** quem é o dono da chave (usuário ativo, admin ou franqueado, no prazo) → nome do usuário ou null */
function donoDa(chave) {
  if (typeof chave !== 'string' || !chave.startsWith(PREFIXO) || chave.length > 80) return null;
  const h = Buffer.from(hashDe(chave), 'hex');
  for (const [nome, u] of Object.entries(C.get().usuarios || {})) {
    const w = u && u.widget;
    if (!w || typeof w.h !== 'string' || w.h.length !== 64) continue;
    if (!crypto.timingSafeEqual(h, Buffer.from(w.h, 'hex'))) continue;
    if (!u.ativo || C.expirado(u) || !PERFIS.has(u.perfil)) return null;
    return nome;
  }
  return null;
}
const chaveDoPedido = (req) => {
  const a = String(req.get('Authorization') || '');
  if (/^Bearer\s+/i.test(a)) return a.replace(/^Bearer\s+/i, '').trim();
  return typeof req.query.k === 'string' ? req.query.k : '';
};

// ---------- números (contas oficiais: TS.contas.resumo, IND.metaMes, metahoje, IND.projecaoMes) ----------
function abertosEntre(loja, de, ate) {
  let n = 0;
  for (let d = diaIso(de); d <= diaIso(ate); d++) if (IND.lojaAberta(loja, isoDia(d))) n++;
  return n;
}
const varPct = (a, b) => (b > 0 ? r3(a / b - 1) : null);
function bloco(linhas) {
  const r = CT.resumo(linhas);
  return { fat: r2(r.fat), vendasMeta: r2(r.vendasMeta), cupons: r.cupons, tkm: r2(r.tkm), kg: r3(r.kg), eg: r2(r.eg) };
}
/**
 * { loja, vendas, metaPlanilha, hoje (AAAA-MM-DD) } → { hoje, semana, mes } com faturamento, atendimentos, TKM, chá (kg), EG,
 * a comparação e a meta. Hoje: contra o mesmo dia da semana passada; a meta é a "Meta de hoje" do Início (metahoje.js).
 * Semana (segunda até hoje): contra os mesmos dias da semana passada; meta = meta do mês × dias abertos da semana no mês ÷ dias
 * abertos do mês. Mês (dia 1 até hoje): contra as mesmas datas do mês anterior; % da meta pelas vendas da meta, o esperado
 * (dias abertos completos ÷ dias abertos do mês) e a projeção do faturamento (IND.projecaoMes, base loja).
 */
/**
 * Mesmo período do ano anterior (WIDGET-07, pedido do dono 15/12/2026): faturamento, atendimentos e TKM pela conta
 * oficial e a variação de cada um (fração). `ate` = minuto do dia (Brasília) até onde valem as vendas do último dia
 * (o horário de dadosEm); null = o dia inteiro. null quando a loja não vendeu nada naquele período.
 */
function anoAnterior(por, de, ate, corte, atual, txt) {
  const linhas = [];
  for (let d = diaIso(de); d <= diaIso(ate); d++) {
    const l = por.get(isoDia(d)); if (!l) continue;
    if (d === diaIso(ate) && corte != null) { for (const v of l) if (v.min != null && v.min <= corte) linhas.push(v); } else linhas.push(...l);
  }
  const r = CT.resumo(linhas);
  if (!r.cupons && !r.fat) return null;
  const fr = (a, b) => (a != null && b > 0 ? r3(a / b - 1) : null);
  return { fat: r2(r.fat), cupons: r.cupons, tkm: r2(r.tkm), vs: { fat: fr(atual.fat, r.fat), cupons: fr(atual.cupons, r.cupons), tkm: fr(atual.tkm, r.tkm) }, txt };
}
const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function numeros({ loja, vendas, metaPlanilha, hoje, corte = null }) {
  const H = diaIso(hoje), ym = hoje.slice(0, 7), ini = ym + '-01';
  const fimMes = isoDia(diaIso(ini) + CT.diasNoMes(ym) - 1);
  const por = new Map();
  for (const v of vendas || []) if (v.data) (por.get(v.data) || por.set(v.data, []).get(v.data)).push(v);
  const entre = (a, b) => { const out = []; for (let d = diaIso(a); d <= diaIso(b); d++) { const l = por.get(isoDia(d)); if (l) out.push(...l); } return out; };
  const temHoje = por.has(hoje);
  // hoje
  // semana passada até a mesma hora da última atualização, como as telas (WIDGET-HORA-01; decisão do dono, 23/12/2026): sem isso
  // o widget mostrava queda a manhã inteira
  const ateHora = (iso) => (por.get(iso) || []).filter((v) => corte == null || (v.min != null && v.min <= corte));
  const dHoje = bloco(por.get(hoje) || []), dAnt = bloco(ateHora(isoDia(H - 7)));
  const mh = MH.calcular({ loja, vendas, metaPlanilha, hoje });
  const metaHoje = mh && !mh.fechadaHoje ? { valor: r2(mh.metaHoje), pct: mh.metaHoje > 0 ? r3(mh.vendHoje / mh.metaHoje) : null, falta: r2(Math.max(0, mh.metaHoje - mh.vendHoje)) } : null;
  // semana (segunda a hoje)
  const seg = H - ((new Date(H * DIA).getUTCDay() + 6) % 7);
  const sem = bloco(entre(isoDia(seg), hoje)), semAnt = bloco([...(H > seg ? entre(isoDia(seg - 7), isoDia(H - 8)) : []), ...ateHora(isoDia(H - 7))]);
  // mês
  const mes = bloco(entre(ini, hoje));
  const H1 = diaIso(ini) - 1, ymA = isoDia(H1).slice(0, 7); // mês anterior: as mesmas datas, até o último dia dele
  const mesAnt = bloco(entre(ymA + '-01', isoDia(Math.min(diaIso(ymA + '-01') + (H - diaIso(ini)), H1))));
  const meta = IND.metaMes(loja, ym, metaPlanilha, vendas);
  const ontem = isoDia(H - 1);
  // marca do esperado do mês: a definição única (TS.contas.marcaEsperado, META-ESP-01)
  const espMes = CT.marcaEsperado({ ym, ate: ontem >= ini ? ontem : null, aberto: (iso) => IND.lojaAberta(loja, iso) });
  const abMes = espMes.abertos;
  const domingo = isoDia(seg + 6);
  const sIni = isoDia(Math.max(seg, diaIso(ini))), sFim = domingo > fimMes ? fimMes : domingo;
  const abSem = abertosEntre(loja, sIni, sFim), feitosSem = ontem >= sIni ? abertosEntre(loja, sIni, ontem) : 0;
  const metaSem = meta && abMes ? meta * abSem / abMes : null;
  const vendSem = bloco(entre(sIni, hoje)).vendasMeta; // só os dias da semana que são deste mês contam na meta do mês
  let proj = null;
  // como a tela (TS.projecaoMes): com a atualização atrasada, até o último dia com vendas (dia sem dados não é dia zerado), e
  // nunca abaixo do que já foi vendido (WIDGET-PROJ-01)
  const ultVenda = (vendas || []).reduce((a, v) => (v.data && v.data <= hoje && v.data > a ? v.data : a), '');
  const ateProj = ultVenda < ontem ? ultVenda : ontem;
  try { const p = ateProj >= ini ? IND.projecaoMes({ loja, vendas: vendas || [], ym, ate: ateProj, base: 'loja' }) : null; proj = p && p.proj != null ? r2(Math.max(p.proj, mes.fat)) : null; } catch { proj = null; }
  const tira = (b) => { const { vendasMeta, ...x } = b; return x; };
  // ano anterior: hoje e semana 364 dias antes (mesmo dia da semana); mês nas mesmas datas do mesmo mês
  const A = H - 364, segA = seg - 364;
  const ymAA = `${+ym.slice(0, 4) - 1}${ym.slice(4)}`, diaA = Math.min(+hoje.slice(8, 10), CT.diasNoMes(ymAA));
  const fimMesA = `${ymAA}-${String(diaA).padStart(2, '0')}`, anoA = isoDia(A).slice(0, 4);
  const semDe = isoDia(segA), semAte = isoDia(A);
  const aaHoje = anoAnterior(por, isoDia(A), isoDia(A), corte, dHoje, `vs. ${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(A * DIA).getUTCDay()]}. ${ddmm(isoDia(A))}/${anoA}`);
  const aaSem = anoAnterior(por, semDe, semAte, corte, sem, semDe === semAte ? `vs. ${ddmm(semDe)}/${anoA}` : `vs. ${ddmm(semDe)} a ${ddmm(semAte)}/${anoA}`);
  const aaMes = anoAnterior(por, ymAA + '-01', fimMesA, corte, mes, `vs. 01/${ymAA.slice(5)} a ${ddmm(fimMesA)}/${ymAA.slice(0, 4)}`);
  return {
    temHoje,
    hoje: { ...tira(dHoje), vs: varPct(dHoje.fat, dAnt.fat), vsTxt: 'vs. ' + ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(H * DIA).getUTCDay()] + '. passada', meta: metaHoje, fechada: !!(mh && mh.fechadaHoje), anoAnt: aaHoje },
    semana: { ...tira(sem), vs: varPct(sem.fat, semAnt.fat), vsTxt: 'vs. sem. passada', meta: metaSem ? { valor: r2(metaSem), pct: r3(vendSem / metaSem), esperado: abSem ? r3(feitosSem / abSem) : null, falta: r2(Math.max(0, metaSem - vendSem)) } : null, anoAnt: aaSem },
    mes: { ...tira(mes), vs: varPct(mes.fat, mesAnt.fat), vsTxt: 'vs. mesmas datas do mês passado', proj, meta: meta ? { valor: r2(meta), pct: r3(mes.vendasMeta / meta), esperado: espMes.esperado != null ? r3(espMes.esperado) : null, falta: r2(Math.max(0, meta - mes.vendasMeta)) } : null, anoAnt: aaMes },
  };
}

/** minuto do dia (Brasília) de dadosEm, se for de hoje; dados de um dia anterior = hoje ainda não tem venda (corte -1) */
function corteDe(at, hoje) {
  if (!at) return null;
  const sp = new Date(+at - 3 * 3600e3); // Brasília, sem horário de verão
  const iso = sp.toISOString().slice(0, 10);
  if (iso > hoje) return null;
  return iso === hoje ? sp.getUTCHours() * 60 + sp.getUTCMinutes() : -1;
}

// ---------- robô do WhatsApp (resumo da situação da faixa do robô; nunca QR, número nem cliente) ----------
const FORA = new Set(['fora_janela', 'fora_dia', 'loja_fechada']);
function resumoRobo(s) {
  if (!s || !s.servico) return null;
  const base = { hoje: s.hoje ? s.hoje.n : 0, teto: s.hoje ? s.hoje.teto : null, proximaEm: s.proximoEm || null };
  if (!s.ligado) return { ...base, estado: 'desligado', texto: 'Robô desligado' };
  if (s.pausa) return { ...base, estado: 'pausado', texto: String(s.pausa.motivo || (s.pausa.auto ? 'Pausado sozinho' : 'Pausado no painel')).slice(0, 160), desde: s.pausa.em || null };
  if (s.motivo && s.motivo.cod === 'desconectado') return { ...base, estado: 'desconectado', texto: 'WhatsApp da loja desconectado' };
  if (!s.motivo || s.motivo.cod === 'ritmo') return { ...base, estado: 'enviando', texto: 'Enviando' };
  if (FORA.has(s.motivo.cod)) return { ...base, estado: 'fora', texto: 'Fora do horário de envio' };
  return { ...base, estado: 'parado', texto: String(s.motivo.texto || '').slice(0, 160) };
}

// ---------- rotas ----------
function registrarPublico(app, { dadosLoja, situacaoRobo, COL }) {
  const falhas = new Map(); // ip → { n, ate }: chave errada demais → espera
  const bloqueado = (ip) => { const f = falhas.get(ip); return f && f.n >= 20 && f.ate > Date.now(); };
  const errou = (ip) => { const f = falhas.get(ip); const ate = Date.now() + 15 * 60e3; falhas.set(ip, f && f.ate > Date.now() ? { n: f.n + 1, ate } : { n: 1, ate }); if (falhas.size > 5000) falhas.clear(); };
  // sem chave (WIDGET-06): só a loja que o admin liberou, com limite por IP (leitura 30/min; ↻ 6 a cada 15 min)
  const usos = new Map();
  const passou = (tipo, ip, max, janela) => {
    const k = tipo + '|' + ip, agora = Date.now(), f = usos.get(k);
    if (usos.size > 5000) usos.clear();
    if (!f || f.ate <= agora) { usos.set(k, { n: 1, ate: agora + janela }); return false; }
    f.n++; return f.n > max;
  };
  const lojaAberta = (req) => { const id = String(req.query.loja || ''); return id ? (C.get().lojas || []).find((l) => l.id === id && l.widgetAberto === true) || null : null; };
  const cors = (res) => res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Allow-Methods': 'GET, POST', 'Cache-Control': 'no-store' });
  const quem = (req, res) => {
    cors(res);
    if (bloqueado(req.ip)) { res.status(429).json({ erro: 'Muitas tentativas. Espere 15 minutos.' }); return null; }
    const chave = chaveDoPedido(req);
    const ab = !chave ? lojaAberta(req) : null;
    if (ab) {
      const post = req.method === 'POST';
      if (passou(post ? 'p' : 'g', req.ip, post ? 6 : 30, post ? 15 * 60e3 : 60e3)) { res.status(429).json({ erro: post ? 'Muitos pedidos. Aguarde 15 min.' : 'Muitas leituras. Aguarde 1 min.' }); return null; }
      return { u: null, lojas: [ab], aberto: true };
    }
    const u = donoDa(chave);
    if (!u) { errou(req.ip); res.status(401).json({ erro: 'Chave do widget inválida ou apagada. Gere outra no painel: menu do nome → 📱 Widget do celular.' }); return null; }
    const lojas = C.lojasDoUsuario(u);
    if (!lojas.length) { res.status(403).json({ erro: 'Sem lojas.' }); return null; }
    return { u, lojas };
  };
  app.options(['/api/widget', '/api/widget/atualizar'], (req, res) => { cors(res); res.status(204).end(); });
  const cache = new Map();
  const ultimoPedido = new Map(); // loja → quando o widget pediu a última atualização
  const ESPERA = 5 * 60e3;
  const espera = (id) => Math.max(0, (ultimoPedido.get(id) || 0) + ESPERA - Date.now()); // ms até poder pedir de novo
  app.get('/api/widget', async (req, res) => {
    const q = quem(req, res); if (!q) return;
    const so = String(req.query.loja || '');
    const lojas = so ? q.lojas.filter((l) => l.id === so) : q.lojas;
    if (!lojas.length) return res.status(403).json({ erro: 'Sem permissão para esta loja.' });
    try {
      const hoje = IND.hojeSP().iso;
      const out = [];
      for (const loja of lojas.slice(0, 10)) {
        const e = await dadosLoja(loja);
        // meta, horário ou nome mudado nas Configurações vale na hora (WIDGET-CACHE-01)
        const ch = `${loja.id}|${e.sig}|${e.at}|${hoje}|${JSON.stringify(loja)}`;
        let n = cache.get(loja.id);
        if (!n || n.ch !== ch) { n = { ch, v: numeros({ loja, vendas: e.raw.vendas, metaPlanilha: e.raw.metaPlanilha, hoje, corte: corteDe(e.at, hoje) }) }; cache.set(loja.id, n); }
        let robo = null;
        try { robo = resumoRobo(await situacaoRobo(loja.id)); } catch { robo = null; }
        out.push({ id: loja.id, nome: loja.nome, dadosEm: e.at ? new Date(e.at).toISOString() : null, vendas: n.v, robo });
      }
      res.json({ agora: new Date().toISOString(), lojas: out, podeAtualizar: COL.ativo() && lojas.slice(0, 10).some((l) => espera(l.id) === 0) });
    } catch (e) { res.status(500).json({ erro: C.msgErro(e) }); }
  });
  app.post('/api/widget/atualizar', async (req, res) => {
    const q = quem(req, res); if (!q) return;
    const loja = q.lojas.find((l) => l.id === String(req.query.loja || '')) || (q.lojas.length === 1 ? q.lojas[0] : null);
    if (!loja) return res.status(400).json({ erro: 'Escolha a loja.' });
    if (!COL.ativo()) return res.status(400).json({ erro: 'A busca das vendas não está ligada neste painel.' });
    const falta = espera(loja.id);
    if (falta) return res.status(429).json({ erro: `Aguarde ${Math.ceil(falta / 60e3)} min para atualizar de novo` });
    const por = q.u || 'widget sem chave';
    try {
      const x = await COL.rodar(loja.id, por);
      if (x.status !== 200) return res.status(x.status).json({ erro: (x.json && x.json.erro) || 'Falha ao pedir.' });
      ultimoPedido.set(loja.id, Date.now());
      C.auditar(por, 'pediu a atualização das vendas pelo widget do celular', loja.id, { loja: loja.id, semChave: q.aberto || undefined });
      res.json({ ok: true, msg: 'Buscando as vendas no AppNext. Chegam em alguns minutos.' });
    } catch (e) { res.status(502).json({ erro: C.msgErro(e) }); }
  });
}

/** menu do nome → "📱 Widget do celular": ver, gerar e apagar a chave (com login; só admin e franqueado) */
function registrarConta(app) {
  const json = express.json({ limit: '1kb' });
  const pode = (req, res, grava) => {
    if (grava && req.get('X-Painel') !== '1') { res.status(403).json({ erro: 'Pedido inválido.' }); return null; }
    const u = req.user && req.user !== '*' ? C.usuario(req.user) : null;
    if (!u || !PERFIS.has(u.perfil)) { res.status(403).json({ erro: 'O widget é do administrador e do franqueado.' }); return null; }
    return u;
  };
  const info = (u) => (u.widget && u.widget.h ? { tem: true, fim: u.widget.fim, em: u.widget.em } : { tem: false });
  // admin: quais lojas o widget lê sem chave (WIDGET-06)
  const abertas = (u) => (u.perfil === 'admin' ? { lojas: (C.get().lojas || []).map((l) => ({ id: l.id, nome: l.nome, aberto: l.widgetAberto === true })) } : {});
  app.get('/api/widget-chave', (req, res) => { const u = pode(req, res); if (u) res.json({ ...info(u), ...abertas(u) }); });
  app.post('/api/widget-aberto', json, (req, res) => {
    const u = pode(req, res, true); if (!u) return;
    if (u.perfil !== 'admin') return res.status(403).json({ erro: 'Só o administrador libera o widget sem chave.' });
    const id = String((req.body || {}).loja || ''), aberto = (req.body || {}).aberto === true;
    if (!(C.get().lojas || []).some((l) => l.id === id)) return res.status(400).json({ erro: 'Loja não encontrada.' });
    C.alterar((cfg) => { const l = cfg.lojas.find((x) => x.id === id); if (aberto) l.widgetAberto = true; else delete l.widgetAberto; });
    C.auditar(req.user, aberto ? 'liberou o widget do celular sem chave' : 'voltou a exigir a chave no widget do celular', id, { loja: id });
    res.json(abertas(u));
  });
  app.post('/api/widget-chave', json, (req, res) => {
    if (!pode(req, res, true)) return;
    const chave = novaChave();
    const w = { h: hashDe(chave), fim: chave.slice(-4), em: new Date().toISOString() };
    C.alterar((cfg) => { cfg.usuarios[req.user].widget = w; });
    C.auditar(req.user, 'gerou a chave do widget do celular (a anterior parou de funcionar)', null, { fim: w.fim });
    res.set('Cache-Control', 'no-store').json({ tem: true, fim: w.fim, em: w.em, chave, endereco: '/api/widget' });
  });
  app.delete('/api/widget-chave', (req, res) => {
    if (!pode(req, res, true)) return;
    C.alterar((cfg) => { delete cfg.usuarios[req.user].widget; });
    C.auditar(req.user, 'apagou a chave do widget do celular', null, {});
    res.json({ tem: false });
  });
}

/** apresentação: nada é gravado; a chave mostrada é de mentira e não abre nada (antes do "não disponível" das rotas demo) */
function registrarDemo(app) {
  app.get('/api/demo/widget-chave', (req, res) => res.json({ tem: false, lojas: require('./demo').LOJAS.map((l) => ({ id: l.id, nome: l.nome, aberto: false })) }));
  app.post('/api/demo/widget-chave', (req, res) => res.json({ tem: true, fim: 'demo', em: new Date().toISOString(), chave: 'tsw_apresentacao_nada_funciona_demo', endereco: '/api/widget', demo: true }));
  app.delete('/api/demo/widget-chave', (req, res) => res.json({ tem: false }));
  const lojasDemo = () => require('./demo').LOJAS.map((l) => ({ id: l.id, nome: l.nome, aberto: false }));
  app.post('/api/demo/widget-aberto', express.json({ limit: '1kb' }), (req, res) => res.json({ lojas: lojasDemo().map((l) => ({ ...l, aberto: l.id === String((req.body || {}).loja) && (req.body || {}).aberto === true })) }));
}

module.exports = { corteDe, registrarDemo, registrarPublico, registrarConta, numeros, resumoRobo, donoDa, novaChave, hashDe, PREFIXO };
