'use strict';
/**
 * Ficha de cada chá no site da Tea Shop (CAT-FICHA-01, pedido do dono de 12/12/2026): descrição, benefícios, ingredientes e
 * método de preparo, os blocos que a página do produto mostra (a consulta diária de preços, products.json, não traz esses blocos).
 * Para o catálogo online da loja (src/catalogo.js): a cliente toca no chá e lê a ficha; os Benefícios também marcam sozinhos
 * as funcionalidades (Relaxar, Digestão…), e a marcação feita no painel vale mais.
 *
 * Só lê a página pública de cada produto, uma por vez e devagar, e só dos chás que alguma loja tem em estoque; cada ficha vale
 * 7 dias (a que falhou, 1 dia). Guarda só o texto desses quatro blocos em dados/site/fichas.json (nada de foto, preço ou HTML).
 * A homologação não consulta o site (HOMOLOG-01), como a consulta de preços.
 */
const fs = require('fs');
const path = require('path');
const C = require('./config');

const SITE = 'https://www.teashop.com.br';
const VALE_MS = 7 * 864e5, ERRO_MS = 864e5, PAUSA_MS = 2500, MAX_POR_VEZ = 120, MAX_TXT = 1200;
const arq = () => path.join(C.DATA_DIR, 'site', 'fichas.json');
const HANDLE_OK = /^[a-z0-9][a-z0-9-]{0,150}$/;

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ordm: 'º', deg: '°', ndash: '–', mdash: '—', hellip: '…' };
/** HTML de um bloco → texto simples (quebras de linha mantidas, sem nenhuma marcação) */
function texto(html) {
  const t = String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 31 && n < 0x10ffff ? String.fromCodePoint(n) : ''; }
      return ENT[e.toLowerCase()] ?? m;
    });
  const linhas = t.split('\n').map((l) => l.replace(/[\s ]+/g, ' ').trim());
  const out = linhas.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return out.length > MAX_TXT ? out.slice(0, MAX_TXT - 1).replace(/\s+\S*$/, '') + '…' : out;
}
const sem = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const CAMPOS = { descricao: 'descricao', beneficios: 'beneficios', ingredientes: 'ingredientes', 'metodo de preparo': 'preparo', 'modo de preparo': 'preparo' };

/** página do produto → { descricao, beneficios, ingredientes, preparo } (só os blocos que existem) ou null */
function extrair(html) {
  const f = {};
  const re = /<details\b[^>]*class="[^"]*accordion[^"]*"[^>]*>([\s\S]*?)<\/details>/gi;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const tit = /<h[23][^>]*>([\s\S]*?)<\/h[23]>/i.exec(m[1]);
    const campo = tit && CAMPOS[sem(texto(tit[1]))];
    if (!campo || f[campo]) continue;
    const corpo = /class="[^"]*accordion-content[^"]*"[^>]*>([\s\S]*)$/i.exec(m[1]);
    const t = corpo ? texto(corpo[1]) : '';
    if (t) f[campo] = t;
  }
  return Object.keys(f).length ? f : null;
}

function ler() {
  try { const j = JSON.parse(fs.readFileSync(arq(), 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; }
}
let memo = null; // { chave, val }
/** fichas guardadas: { handle: { descricao, … } } (só as lidas com sucesso); relê só quando o arquivo muda */
function todas() {
  let chave = '';
  try { const st = fs.statSync(arq()); chave = `${st.mtimeMs}|${st.size}`; } catch { return {}; }
  if (memo && memo.chave === chave) return memo.val;
  const val = {};
  for (const [h, x] of Object.entries(ler())) if (x && x.f) val[h] = x.f;
  memo = { chave, val };
  return val;
}
function gravar(j) {
  fs.mkdirSync(path.dirname(arq()), { recursive: true });
  C.gravarAtomico(arq(), JSON.stringify(j), 0o640);
}
/** handles que precisam ser lidos (nunca lidos, vencidos ou com erro há mais de 1 dia) */
function pendentes(handles, agora = Date.now()) {
  const j = ler();
  return [...new Set(handles)].filter((h) => HANDLE_OK.test(h)).filter((h) => {
    const x = j[h];
    if (!x || !x.em) return true;
    return agora - Date.parse(x.em) > (x.erro ? ERRO_MS : VALE_MS);
  });
}

let rodando = null, prog = null;
/** lê as páginas pendentes (com `forcar`, todas as de `handles`: "Ler as fichas agora", CAT-11), uma por vez, com pausa entre elas */
function atualizar(handles, { baixar = baixarPagina, pausa = PAUSA_MS, forcar = false } = {}) {
  if (C.homolog()) return Promise.resolve({ lidas: 0, erros: 0, n: 0, homolog: true }); // a homologação não consulta o site (HOMOLOG-01)
  if (rodando) return rodando;
  const fila = (forcar ? [...new Set(handles)].filter((h) => HANDLE_OK.test(h)) : pendentes(handles)).slice(0, MAX_POR_VEZ);
  prog = { feitas: 0, total: fila.length };
  rodando = (async () => {
    let ok = 0, erro = 0;
    for (let i = 0; i < fila.length; i++) {
      const h = fila[i];
      let reg;
      try { const f = extrair(await baixar(h)); reg = f ? { em: new Date().toISOString(), f } : { em: new Date().toISOString(), erro: 'sem ficha' }; ok += f ? 1 : 0; erro += f ? 0 : 1; } catch (e) { reg = { em: new Date().toISOString(), erro: String(e.message || e).slice(0, 120) }; erro++; }
      const j = ler(); j[h] = reg; gravar(j); prog.feitas = i + 1;
      if (pausa && i < fila.length - 1) await new Promise((r) => setTimeout(r, pausa));
    }
    if (fila.length) console.log(`[fichas] ${ok} lidas, ${erro} sem ficha ou com erro`);
    return { lidas: ok, erros: erro, n: fila.length };
  })().finally(() => { rodando = null; prog = null; });
  return rodando;
}
async function baixarPagina(handle) {
  if (!HANDLE_OK.test(handle)) throw new Error('endereço inválido');
  const r = await fetch(`${SITE}/products/${handle}`, { headers: { Accept: 'text/html', 'User-Agent': 'PainelTeaShop/1.0 (ficha do cha 1x por semana)' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`o site respondeu ${r.status}`);
  return r.text();
}

/** a cada 30 min (depois das 11h de Brasília, quando a consulta de preços do dia já rodou): lê as fichas que faltam
 *  dos chás em estoque de todas as lojas. handlesDe() → lista de handles. */
function agendar(handlesDe) {
  const tick = () => {
    const hora = +new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false }).format(new Date()) % 24;
    if (hora < 6 || hora > 22 || rodando) return; // de 6h às 23h de Brasília (CAT-07)
    let hs = [];
    try { hs = handlesDe(); } catch (e) { console.error('[fichas]', e.message); return; }
    if (pendentes(hs).length) atualizar(hs).catch((e) => console.error('[fichas] falhou:', e.message));
  };
  setTimeout(tick, 60e3).unref();
  setInterval(tick, 30 * 60e3).unref();
}

module.exports = { extrair, texto, todas, pendentes, atualizar, agendar, HANDLE_OK, rodando: () => !!rodando, progresso: () => (prog ? { ...prog } : null), MAX_POR_VEZ, PAUSA_MS };
