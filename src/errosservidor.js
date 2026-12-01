'use strict';
/**
 * Erros do servidor (ERRSRV-01…05, pedido do dono de 01/12/2026: "o que mais podemos fazer para proteger de bugs?").
 * O irmão de src/errostela.js para o lado do servidor: rota que quebrou (o tratador de erros do Express e os `catch` que
 * respondem com C.msgErro), promessa sem tratamento e exceção que derruba o processo viram um registro saneado em
 * dados/erros-servidor.jsonl (30 dias, 2 MB), visto só pelo admin em Configurações → Erros e conferência e no aviso do Início.
 *
 * O que é gravado: o tipo e a mensagem do erro saneados (sem e-mail, CPF, telefone, número longo, texto longo entre aspas,
 * parâmetros de endereço nem caminho de pasta do servidor), o arquivo:linha do código do painel onde ele aconteceu, a rota
 * (o MOLDE da rota, ex. /api/campanhas/:id/marcar — nunca o endereço com ids ou parâmetros) e quando. Nunca o usuário, o corpo
 * do pedido, a loja, o texto de mensagens nem dado de cliente. Erro "escrito à mão" (validação: "Escolha uma loja.") não é
 * gravado: só bug de código (TypeError, ReferenceError, RangeError, SyntaxError) e erro de sistema (arquivo, disco).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./config');
const { sanear } = require('./errostela');

const ARQ = () => path.join(C.DATA_DIR, 'erros-servidor.jsonl');
const DIAS = 30;
const MAX_BYTES = 2 * 1024 * 1024;
const REPETIDO_S = 60; // o mesmo erro só é gravado de novo depois de 1 minuto (uma rota em laço não enche o arquivo)
const RAIZ = path.join(__dirname, '..');

/** é bug de código ou erro de sistema? (validação escrita à mão fica de fora) */
function ehBug(e) {
  if (!e || typeof e !== 'object') return false;
  if (e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || e instanceof SyntaxError || e instanceof EvalError || e instanceof URIError) return !e.expose; // body-parser: JSON inválido do cliente não é bug
  return C.erroDeSistema(e);
}

/** arquivo:linha do primeiro trecho da pilha que é código do painel (server.js, src/, public/js/) — relativo, sem pasta */
function ondeNaPilha(stack) {
  for (const l of String(stack || '').split('\n').slice(1, 25)) {
    const m = l.match(/\(?((?:[A-Za-z]:)?[^():]+\.js):(\d+):\d+\)?\s*$/);
    if (!m) continue;
    const rel = path.relative(RAIZ, m[1]).replace(/\\/g, '/');
    if (rel.startsWith('..') || rel.startsWith('node_modules/') || path.isAbsolute(rel)) continue;
    if (!/^(server\.js|src\/[\w.-]+\.js|public\/js\/[\w.-]+\.js|scripts\/[\w.-]+\.js)$/.test(rel)) continue;
    return { arq: rel, ln: +m[2] };
  }
  return { arq: '', ln: null };
}

/** tira o que é da máquina e da pessoa: pastas do servidor, e o resto pelo `sanear` das telas */
function mensagem(e) {
  let t = e && typeof e === 'object' ? `${e.name || 'Erro'}: ${e.message || ''}` : String(e);
  for (const d of [C.DATA_DIR, C.CONFIG_DIR, RAIZ, process.cwd(), require('os').homedir()]) if (d && d.length > 3) t = t.split(d).join('…');
  t = t.replace(/(^|[\s('"])((?:[A-Za-z]:)?(?:[\\/][\w.@-]+){2,})/g, (x, a, p) => a + '…/' + path.basename(p)); // outro caminho absoluto: só o nome do arquivo (endereço https fica para o sanear)
  return sanear(t, 240);
}

/** molde da rota (req.route.path) ou o endereço com números trocados; nunca parâmetros */
function rotaDe(req) {
  if (!req) return '';
  const base = (req.baseUrl || '') + (req.route && typeof req.route.path === 'string' ? req.route.path : '');
  const r = base || String(req.path || '').replace(/\/[^/]*\d[^/]*/g, '/:id');
  return `${String(req.method || '').toUpperCase()} ${r}`.trim().slice(0, 120);
}

const assinatura = (r) => crypto.createHash('sha1').update([r.msg, r.arq, r.ln].join('|')).digest('hex').slice(0, 12);

/** monta o registro (null = não é para gravar) */
function registro(e, { origem = 'rota', req = null, agora = Date.now() } = {}) {
  if (origem === 'rota' && !ehBug(e)) return null;
  const onde = ondeNaPilha(e && e.stack);
  const r = { em: new Date(agora).toISOString(), origem, msg: mensagem(e), arq: onde.arq, ln: onde.ln, rota: rotaDe(req) };
  r.ass = assinatura(r);
  return r;
}

const vistos = new Map(); // assinatura -> quando gravou
function ler() {
  let txt = '';
  try { txt = fs.readFileSync(ARQ(), 'utf8'); } catch { return []; }
  const out = [];
  for (const l of txt.split('\n')) { if (!l) continue; try { out.push(JSON.parse(l)); } catch { /* linha quebrada */ } }
  return out;
}
function gravar(r, agora = Date.now()) {
  fs.mkdirSync(C.DATA_DIR, { recursive: true });
  fs.appendFileSync(ARQ(), JSON.stringify(r) + '\n', { mode: 0o640 });
  let tam = 0;
  try { tam = fs.statSync(ARQ()).size; } catch { return; }
  const limite = new Date(agora - DIAS * 864e5).toISOString();
  const todos = ler();
  if (tam <= MAX_BYTES && !(todos[0] && todos[0].em < limite)) return;
  let ficam = todos.filter((x) => x.em >= limite);
  while (ficam.length && Buffer.byteLength(ficam.map((x) => JSON.stringify(x)).join('\n')) > MAX_BYTES / 2) ficam = ficam.slice(Math.ceil(ficam.length / 4));
  C.gravarAtomico(ARQ(), ficam.map((x) => JSON.stringify(x) + '\n').join(''), 0o640);
}

/** guarda o erro (nunca lança: o registro de erro não pode virar outro erro). → true se gravou */
function anotar(e, opts = {}) {
  try {
    const r = registro(e, opts);
    if (!r) return false;
    const agora = opts.agora || Date.now();
    if (agora - (vistos.get(r.ass) || 0) < REPETIDO_S * 1000) return false;
    vistos.set(r.ass, agora);
    if (vistos.size > 2000) vistos.clear();
    gravar(r, agora);
    return true;
  } catch (x) { console.error('[erros do servidor] não gravou:', x && x.message); return false; }
}

/** um item por erro (assinatura) nos últimos N dias: vezes, rotas, origem, primeira e última vez */
function resumo(regs, { dias = 7, agora = Date.now() } = {}) {
  const desde = new Date(agora - dias * 864e5).toISOString();
  const primeira = new Map();
  for (const r of regs) if (!primeira.has(r.ass) || r.em < primeira.get(r.ass)) primeira.set(r.ass, r.em);
  const m = new Map();
  for (const r of regs) {
    if (r.em < desde) continue;
    let g = m.get(r.ass);
    if (!g) m.set(r.ass, (g = { ass: r.ass, msg: r.msg, arq: r.arq, ln: r.ln, origem: r.origem, vezes: 0, rotas: new Set(), primeira: primeira.get(r.ass), ultima: r.em }));
    g.vezes++;
    if (r.rota) g.rotas.add(r.rota);
    if (r.em > g.ultima) g.ultima = r.em;
  }
  return [...m.values()].map((g) => ({ ...g, rotas: [...g.rotas].sort() })).sort((a, b) => (a.ultima < b.ultima ? 1 : -1));
}
const novos = (itens, agora = Date.now()) => itens.filter((g) => g.primeira >= new Date(agora - 2 * 864e5).toISOString());

/** liga a captura: C.msgErro (os `catch` das rotas), promessa sem tratamento e exceção que derruba o processo */
function instalar() {
  C.aoErroInterno = (e, onde) => anotar(e, { origem: 'rota', req: onde && typeof onde === 'object' ? onde : null });
  process.on('unhandledRejection', (e) => anotar(e instanceof Error ? e : new Error(String(e)), { origem: 'promessa' }));
  process.on('uncaughtExceptionMonitor', (e) => anotar(e, { origem: 'excecao' }));
}
/** o tratador final do Express: rota que lançou sem `catch` (síncrona) responde em português e o erro é guardado */
function tratador() {
  return (err, req, res, next) => { // eslint-disable-line no-unused-vars
    anotar(err, { origem: 'rota', req });
    if (res.headersSent) return;
    const st = Number(err && (err.status || err.statusCode));
    if (st >= 400 && st < 500) return res.status(st).json({ erro: st === 413 ? 'Pedido grande demais.' : 'Pedido inválido.' });
    res.status(500).json({ erro: C.MSG_ERRO_INTERNO });
  };
}

function registrar(app) {
  app.get('/api/erros-servidor', (req, res) => {
    if (req.perfil !== 'admin') return res.status(403).json({ erro: 'Só o administrador vê os erros do servidor.' });
    try {
      const dias = Math.min(30, Math.max(1, +req.query.dias || 7));
      const itens = resumo(ler(), { dias });
      res.set('Cache-Control', 'no-store');
      res.json({ dias, itens, novos: novos(itens).length });
    } catch (e) { res.status(500).json({ erro: C.msgErro(e) }); }
  });
}
function demo(app) {
  app.get('/api/demo/erros-servidor', (req, res) => res.json({ dias: 7, itens: [], novos: 0, demo: true })); // a apresentação não tem servidor de verdade para quebrar
}

module.exports = { instalar, tratador, registrar, demo, anotar, registro, ehBug, ondeNaPilha, mensagem, rotaDe, resumo, novos, ler, gravar, ARQ, DIAS, MAX_BYTES };
