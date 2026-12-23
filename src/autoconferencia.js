'use strict';
/**
 * Auto-conferência diária (AUTOCONF-01…06, pedido do dono de 01/12/2026: "o que mais podemos fazer para proteger de bugs?").
 * Toda madrugada o servidor refaz, com os dados de VERDADE de cada loja, as contas que têm de fechar entre si e guarda o
 * resultado. Se alguma não fecha, o admin e o franqueado da loja veem o aviso no Início e o detalhe em Configurações →
 * Erros e conferência. Só lê: nada é corrigido, gravado nos dados da loja ou enviado para fora (por isso não passa pela
 * C.travaHomolog). O detalhe nunca leva dado de cliente nem custo: só códigos de produto, datas e contagens.
 *
 *   dados/<loja>/autoconferencia.json  { em, hoje, itens: [{ id, nome, ok, detalhe, erro? }] }
 *
 * Conferências (cada uma isolada: se uma quebrar, as outras continuam e ela aparece como "não consegui conferir"):
 *   VENDAS   linhas dos últimos 60 dias com data, valor ou quantidade que não são número
 *   FAT      faturamento do mês pela conta única (CT.contaFat) = soma dos dias, número e não negativo
 *   META     meta de hoje (src/metahoje.js): número ≥ 0 e as partes da equipe somam a meta de hoje
 *   PROJ     projeção do mês (IND.projecaoMes): número e nunca abaixo do que já foi vendido
 *   LOTES    chá a granel: a soma dos lotes de cada chá = o saldo do AppNext (o painel não tem estoque próprio)
 *   ESTOQUE  itens do estoque com quantidade ou custo que não são número, ou custo negativo
 *   RESERVAS reserva para encomenda: livre + reservado (até o saldo) = saldo, nada negativo
 */
const fs = require('fs');
const path = require('path');
const C = require('./config');
const CT = require('../public/js/contas');

const arq = (id) => path.join(C.pastaLoja(id), 'autoconferencia.json');
const num = (x) => typeof x === 'number' && Number.isFinite(x);
/** número de verdade: vazio e null não contam como zero (AUTOCONF-07) */
const valor = (x) => x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x));
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const diaIso = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / 864e5);
const isoDia = (d) => new Date(d * 864e5).toISOString().slice(0, 10);
const pl = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const lista = (xs, n = 5) => xs.slice(0, n).join(', ') + (xs.length > n ? ` e mais ${xs.length - n}` : '');

const NOMES = {
  VENDAS: 'Vendas com número válido',
  FAT: 'Faturamento do mês = soma dos dias',
  META: 'Meta de hoje e a divisão da equipe',
  PROJ: 'Projeção do mês',
  LOTES: 'Lotes do chá a granel = estoque do AppNext',
  ESTOQUE: 'Estoque com quantidade e custo válidos',
  RESERVAS: 'Reservas para encomenda',
};

/** cada conferência devolve { ok, detalhe } ou null (sem dados para conferir: não aparece) */
const CONF = {
  VENDAS({ vendas, hoje }) {
    if (!vendas || !vendas.length) return null;
    const de = isoDia(diaIso(hoje) - 60);
    let n = 0, ruins = 0;
    const dias = new Set(), porDia = new Map(); // dia → { linhas, sem valor ou quantidade }
    for (const v of vendas) {
      if (ISO.test(String(v.data || '')) && v.data < de) continue; // data fora do formato é conferida (e acusada)
      n++;
      if (!ISO.test(String(v.data || '')) || !num(Number(v.vt)) || !num(Number(v.qtd))) { ruins++; if (v.data) dias.add(String(v.data).slice(0, 10)); }
      else {
        const d = porDia.get(v.data) || porDia.set(v.data, { n: 0, sem: 0 }).get(v.data);
        d.n++; if (!valor(v.vt) || !valor(v.qtd)) d.sem++;
      }
    }
    // uma linha solta sem valor acontece; metade do dia vazia é planilha sem a coluna (VENDAS-PARC-01)
    for (const [dia, d] of porDia) if (d.sem >= d.n / 2) { ruins += d.sem; dias.add(dia); }
    return ruins ? { ok: false, detalhe: `${ruins} de ${n} linhas sem data, valor ou quantidade válidos${dias.size ? ` (dias ${lista([...dias].sort())})` : ''}.` }
      : { ok: true, detalhe: `${n} linhas dos últimos 60 dias conferidas.` };
  },
  FAT({ vendas, hoje }) {
    if (!vendas || !vendas.length) return null;
    const ym = hoje.slice(0, 7), porDia = new Map();
    const doMes = vendas.filter((v) => v.data && v.data.slice(0, 7) === ym);
    const total = CT.resumo(doMes).fat; // o número das telas; a soma dos dias é feita à parte, para um conferir o outro
    for (const v of doMes) if (CT.contaFat(v.descricao, v.vu)) porDia.set(v.data, (porDia.get(v.data) || 0) + Number(v.vt));
    const soma = [...porDia.values()].reduce((a, b) => a + b, 0);
    if (!num(total) || total < -0.005) return { ok: false, detalhe: `Faturamento do mês deu ${total}.` };
    if (Math.abs(total - soma) > 0.01) return { ok: false, detalhe: `Total ${total.toFixed(2)} × soma dos dias ${soma.toFixed(2)}.` };
    return { ok: true, detalhe: `${porDia.size} ${porDia.size === 1 ? "dia" : "dias"} com venda no mês.` };
  },
  META({ meta }) {
    if (!meta) return null; // sem meta no mês
    const p = meta.divisao && meta.divisao.partes || [];
    if (!num(meta.metaHoje) || meta.metaHoje < 0) return { ok: false, detalhe: `Meta de hoje deu ${meta.metaHoje}.` };
    if (meta.fechadaHoje) return { ok: true, detalhe: 'A loja não abre hoje (sem meta do dia).' };
    if (p.length) {
      const s = p.reduce((a, x) => a + (Number(x.alvo) || 0), 0);
      if (p.some((x) => !num(x.alvo) || x.alvo < 0)) return { ok: false, detalhe: 'Parte de alguém da equipe não é número.' };
      if (Math.abs(s - meta.metaHoje) > 0.05) return { ok: false, detalhe: `As partes da equipe somam ${s.toFixed(2)}, a meta de hoje é ${meta.metaHoje.toFixed(2)}.` };
    }
    return { ok: true, detalhe: `${p.length} ${p.length === 1 ? 'pessoa' : 'pessoas'} na divisão de hoje.` };
  },
  PROJ({ proj }) {
    if (!proj || proj.proj == null) return null;
    if (!num(proj.proj) || !num(proj.realizado)) return { ok: false, detalhe: `Projeção deu ${proj.proj}.` };
    if (proj.proj + 0.01 < proj.realizado) return { ok: false, detalhe: `Projeção ${proj.proj.toFixed(2)} abaixo do já vendido ${proj.realizado.toFixed(2)}.` };
    return { ok: true, detalhe: proj.fechado ? 'Mês fechado.' : `${proj.restantes || 0} dias de loja aberta pela frente.` };
  },
  LOTES({ lotes, estoque }) {
    if (!lotes || !estoque || !estoque.itens) return null;
    const soma = new Map();
    for (const l of lotes) soma.set(String(l.cod), (soma.get(String(l.cod)) || 0) + (Number(l.saldo) || 0));
    const dif = [];
    let n = 0;
    for (const i of estoque.itens) {
      if (i.tipoProd !== 'granel') continue;
      n++;
      const q = Math.max(0, Number(i.qtd) || 0), s = soma.get(String(i.cod)) || 0;
      if (Math.abs(q - s) > 0.002) dif.push(String(i.cod));
    }
    if (!n) return null;
    return dif.length ? { ok: false, detalhe: `${pl(dif.length, 'chá', 'chás')} com os lotes diferentes do saldo (códigos ${lista(dif)}).` }
      : { ok: true, detalhe: `${n} chás a granel conferidos.` };
  },
  ESTOQUE({ estoque }) {
    if (!estoque || !estoque.itens || !estoque.itens.length) return null;
    const ruins = estoque.itens.filter((i) => !valor(i.qtd) || (i.custo != null && (!valor(i.custo) || Number(i.custo) < 0))).map((i) => String(i.cod));
    return ruins.length ? { ok: false, detalhe: `${pl(ruins.length, 'item', 'itens')} com quantidade ou custo inválido (códigos ${lista(ruins)}).` }
      : { ok: true, detalhe: `${estoque.itens.length} itens conferidos.` };
  },
  RESERVAS({ reservas }) {
    const pc = reservas && reservas.porCod;
    if (!pc || !Object.keys(pc).length) return null;
    const ruins = Object.entries(pc).filter(([, p]) => !num(p.livre) || p.livre < 0 || p.falta < 0
      || Math.abs(p.livre + Math.min(p.qtd, p.saldo) - p.saldo) > 0.002).map(([c]) => c);
    return ruins.length ? { ok: false, detalhe: `${pl(ruins.length, 'produto', 'produtos')} com a conta da reserva errada (códigos ${lista(ruins)}).` }
      : { ok: true, detalhe: `${pl(Object.keys(pc).length, 'produto reservado conferido', 'produtos reservados conferidos')}.` };
  },
};

/**
 * Roda as conferências com o que vier (cada fonte pode faltar). fontes: { vendas, hoje, meta, proj, lotes, estoque, reservas }
 * e, para cada fonte que falhou ao carregar, `falhou: { lotes: 'mensagem' }`. → { hoje, itens }
 */
function conferir(fontes) {
  const hoje = fontes.hoje;
  const itens = [];
  const precisa = { LOTES: ['lotes'], ESTOQUE: ['estoque'], RESERVAS: ['reservas'], META: ['meta'], PROJ: ['proj'], VENDAS: ['vendas'], FAT: ['vendas'] };
  for (const [id, fn] of Object.entries(CONF)) {
    const falha = (precisa[id] || []).map((k) => fontes.falhou && fontes.falhou[k]).find(Boolean);
    if (falha) { itens.push({ id, nome: NOMES[id], ok: false, erro: true, detalhe: 'Não consegui conferir: ' + falha }); continue; }
    try {
      const r = fn({ ...fontes, hoje });
      if (r) itens.push({ id, nome: NOMES[id], ok: !!r.ok, detalhe: r.detalhe });
    } catch (e) {
      itens.push({ id, nome: NOMES[id], ok: false, erro: true, detalhe: 'Não consegui conferir: ' + String((e && e.message) || e).slice(0, 160) });
    }
  }
  return { hoje, itens };
}

/** carrega as fontes da loja (deps do servidor, para o teste trocar) e roda. Nunca lança. */
async function rodarLoja(loja, deps) {
  const falhou = {};
  const tenta = async (k, fn) => { try { return await fn(); } catch (e) { falhou[k] = String((e && e.message) || e).slice(0, 160); return null; } };
  const hoje = deps.hoje();
  const d = await tenta('vendas', () => deps.dados(loja));
  const vendas = (d && d.vendas) || null;
  const meta = vendas ? await tenta('meta', () => require('./metahoje').calcular({ loja, vendas, metaPlanilha: d.metaPlanilha, hoje })) : null;
  const ontem = isoDia(diaIso(hoje) - 1);
  const proj = vendas ? await tenta('proj', () => require('./indicadores').projecaoMes({ loja, vendas, ym: hoje.slice(0, 7), ate: ontem < hoje.slice(0, 7) + '-01' ? hoje : ontem })) : null;
  const ctx = await tenta('lotes', () => deps.lotes(loja.id));
  if (falhou.lotes) falhou.estoque = falhou.lotes;
  const reservas = ctx ? await tenta('reservas', () => deps.reservas(loja.id, ctx.estoque)) : null;
  const r = conferir({ hoje, vendas, meta, proj, lotes: ctx && ctx.lotes, estoque: ctx && ctx.estoque, reservas, falhou });
  return { em: new Date().toISOString(), ...r };
}

function gravar(id, r) {
  try { fs.mkdirSync(path.dirname(arq(id)), { recursive: true }); fs.writeFileSync(arq(id), JSON.stringify(r)); } catch (e) { console.error('[autoconferência] gravar:', e.message); }
}
function ler(id) {
  try { const j = JSON.parse(fs.readFileSync(arq(id), 'utf8')); return j && Array.isArray(j.itens) ? j : null; } catch { return null; }
}
/** o que não fechou na última rodada (para o aviso do Início) */
const problemas = (r) => ((r && r.itens) || []).filter((i) => !i.ok);

let rodando = false;
/** roda todas as lojas, uma de cada vez (depois das 5h de Brasília, uma vez por dia; `forcar` = agora) */
async function rodarTodas(lojas, deps, { forcar = false } = {}) {
  if (rodando) return 0;
  rodando = true;
  let n = 0;
  try {
    const hoje = deps.hoje();
    for (const loja of lojas) {
      const ant = ler(loja.id);
      if (!forcar && ant && ant.hoje === hoje) continue;
      const r = await rodarLoja(loja, deps);
      gravar(loja.id, r); n++;
      const p = problemas(r);
      if (p.length) console.log(`[autoconferência] ${loja.id}: ${p.length} conta(s) não fecharam: ${p.map((x) => x.id).join(', ')}`);
    }
  } finally { rodando = false; }
  return n;
}

/** a cada 30 min: depois das 5h de Brasília, a rodada do dia (as atualizações da madrugada já chegaram) */
function agendar(lojas, deps) {
  const passo = () => {
    if (deps.hora() < 5) return;
    rodarTodas(lojas(), deps).catch((e) => console.error('[autoconferência]', e.message));
  };
  setTimeout(passo, 90e3).unref();
  setInterval(passo, 30 * 60e3).unref();
}

/** rotas: GET /api/autoconferencia (admin e franqueado, só as lojas da pessoa) e POST …/rodar { loja } ("Conferir agora") */
function registrar(app, deps) {
  const express = require('express');
  const gestor = (req) => req.perfil === 'admin' || req.perfil === 'franqueado';
  app.get('/api/autoconferencia', (req, res) => {
    if (!gestor(req)) return res.status(403).json({ erro: 'Só o administrador ou o franqueado vê a auto-conferência.' });
    try {
      res.set('Cache-Control', 'no-store');
      res.json({ lojas: (req.lojas || []).map((l) => ({ id: l.id, nome: l.nome, ...(ler(l.id) || { itens: null }) })) });
    } catch (e) { res.status(500).json({ erro: C.msgErro(e) }); }
  });
  app.post('/api/autoconferencia/rodar', express.json({ limit: '1kb' }), async (req, res) => {
    if (req.get('X-Painel') !== '1') return res.status(403).json({ erro: 'Pedido inválido.' });
    if (!gestor(req)) return res.status(403).json({ erro: 'Só o administrador ou o franqueado confere agora.' });
    const loja = (req.lojas || []).find((l) => l.id === String((req.body && req.body.loja) || ''));
    if (!loja) return res.status(400).json({ erro: 'Escolha uma loja.' });
    try {
      const r = await rodarLoja(loja, deps);
      gravar(loja.id, r);
      C.auditar(req.user, 'rodou a auto-conferência das contas', loja.id, { loja: loja.id, problemas: problemas(r).length });
      res.json({ id: loja.id, nome: loja.nome, ...r });
    } catch (e) { res.status(500).json({ erro: C.msgErro(e) }); }
  });
}
/** apresentação: tudo fechando (a apresentação não mostra o painel com conta errada), sem rodar nada */
function demo(app) {
  const exemplo = (id, nome) => ({
    id, nome, em: new Date(Date.now() - 4 * 3600e3).toISOString(), hoje: new Date().toISOString().slice(0, 10),
    itens: Object.entries(NOMES).map(([k, n]) => ({ id: k, nome: n, ok: true, detalhe: 'Conferido (exemplo da apresentação).' })),
  });
  const LJ = () => require('./demo').LOJAS;
  app.get('/api/demo/autoconferencia', (req, res) => res.json({ demo: true, lojas: LJ().map((l) => exemplo(l.id, l.nome)) }));
  app.post('/api/demo/autoconferencia/rodar', require('express').json({ limit: '1kb' }), (req, res) => {
    const l = LJ().find((x) => x.id === String((req.body && req.body.loja) || '')) || LJ()[0];
    res.json({ demo: true, ...exemplo(l.id, l.nome) }); // na apresentação nada roda nem é gravado
  });
}

module.exports = { conferir, rodarLoja, rodarTodas, agendar, ler, gravar, problemas, registrar, demo, NOMES };
