'use strict';
/**
 * Logs do FIXE (programa de fidelidade): exportação "Logs" — uma linha por movimento do cliente.
 *   Nome | Data Cadastro | Email | CPF | Loja | RESGATE | DATA TRANSAÇÃO | Histórico
 * O "Histórico" tem o tipo, a data e hora e os produtos:
 *   "15/09/2025 15:19:58 - Adicionado 6 pontos\nProduto: X 250G\nProduto: Y 50G\n"
 *   "02/07/2025 00:00:00 - Compra feita em 09/09/2023Produto: ...\n"   (compras antigas, sem hora)
 *   "13/07/2025 20:15:02 - Resgate de 10 pontos\nProduto: Medida Inox\n"
 *   "15/09/2026 20:20:20 - 6 pontos removidos(expirados).\n"
 *   "19/08/2025 12:18:32 Operação cancelada via PDV.Produto: ..."
 *   "22/09/2025 21:59:49 - Bem vindo(a), você ganhou 1 ponto.\n"
 * A coluna "DATA TRANSAÇÃO" vem com erro em parte das linhas: a data usada é a do Histórico.
 * Guardado em dados/<loja>/fixe/eventos.json.gz (a exportação é sempre o histórico inteiro: substitui).
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const C = require('./config');

const arq = (id) => path.join(C.pastaLoja(id), 'fixe', 'eventos.json.gz');
const ESQ = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const iso = (d, m, a) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** é a planilha de logs? (tem a coluna Histórico) */
function ehLogs(rows) {
  return rows.slice(0, 5).some((r) => (r || []).some((c) => ESQ(c) === 'historico'));
}

function evento(h) {
  const t = String(h || '').replace(/\r/g, '');
  const m = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?\s*-?\s*/.exec(t);
  if (!m) return null;
  let data = iso(m[1], m[2], m[3]);
  let min = +m[4] * 60 + +m[5];
  const resto = t.slice(m[0].length);
  const produtos = [...resto.matchAll(/Produto:\s*([^\n]+)/g)].map((x) => x[1].trim()).filter(Boolean);
  let tipo = 'outro', pontos = 0;
  let k;
  if ((k = /^Compra feita em (\d{2})\/(\d{2})\/(\d{4})/i.exec(resto))) { tipo = 'compra'; data = iso(k[1], k[2], k[3]); min = null; } // compra antiga: só a data
  else if ((k = /^Adicionado (\d+) pontos?/i.exec(resto))) { tipo = 'pontos'; pontos = +k[1]; }
  else if ((k = /^Resgate de (\d+) pontos?/i.exec(resto))) { tipo = 'resgate'; pontos = +k[1]; }
  else if ((k = /^(\d+) pontos? removidos?\s*\(expirados?\)/i.exec(resto))) { tipo = 'expirou'; pontos = +k[1]; }
  else if (/^Opera[cç][aã]o cancelada/i.test(resto)) tipo = 'cancelado';
  else if ((k = /^Bem vindo\(a\), voc[eê] ganhou (\d+) ponto/i.exec(resto))) { tipo = 'boasvindas'; pontos = +k[1]; }
  else if (/^Bem vindo/i.test(resto)) tipo = 'boasvindas';
  // outros textos com pontos (ajuste, bônus, estorno…): entrada ou saída pela palavra ou sinal negativo
  else if ((k = /([+-]?\d+)\s*pontos?/i.exec(resto))) {
    const n = +k[1];
    pontos = Math.abs(n);
    tipo = n < 0 || /remov|debit|estorn|retirad|subtra|descont|cancel/i.test(resto) ? 'saida' : /adicion|credit|ganh|bonus|bônus|acresc|ajuste|transfer/i.test(resto) ? 'ajuste' : 'outro';
  }
  const txt = tipo === 'outro' || tipo === 'saida' || tipo === 'ajuste' ? resto.split('\n')[0].trim().slice(0, 80) : undefined;
  return { data, min, tipo, pontos, produtos, ...(txt ? { txt } : {}) };
}

/** linhas da planilha → eventos */
function ler(rows) {
  const iCab = rows.findIndex((r) => (r || []).some((c) => ESQ(c) === 'historico'));
  if (iCab < 0) throw new Error('Não é a planilha de Logs do FIXE (falta a coluna Histórico).');
  const cab = rows[iCab].map(ESQ);
  const col = (n) => cab.indexOf(n);
  const k = { nome: col('nome'), cpf: col('cpf'), loja: col('loja'), hist: col('historico'), email: col('email'), cad: col('data cadastro') };
  const { dataDMY } = require('./cadastro');
  const cadastros = {};
  if (k.cpf < 0) throw new Error('A planilha de Logs precisa da coluna CPF.');
  const out = [];
  const segs = [];
  for (const r of rows.slice(iCab + 1)) {
    if (!r) continue;
    const cpf = String(r[k.cpf] ?? '').replace(/\D/g, '').padStart(11, '0');
    if (!/^\d{11}$/.test(cpf) || /^0+$/.test(cpf)) continue;
    if (k.cad >= 0 && r[k.cad] != null && String(r[k.cad]).trim() !== '') { let d = null; try { d = dataDMY(r[k.cad]); } catch { /* data ruim */ } if (d && (!cadastros[cpf] || d < cadastros[cpf])) cadastros[cpf] = d; }
    else if (!(cpf in cadastros)) cadastros[cpf] = null;
    // um campo Histórico pode ter vários movimentos (um por linha com data no começo)
    const blocos = String(r[k.hist] ?? '').split(/\n(?=\d{2}\/\d{2}\/\d{4}\s)/);
    for (const b of blocos) {
      const e = evento(b);
      if (!e) continue;
      const ms = /^\d{2}\/\d{2}\/\d{4}\s+\d{1,2}:\d{1,2}:(\d{1,2})/.exec(b.replace(/\r/g, ''));
      segs.push(ms ? +ms[1] : '');
      out.push({ cpf, nome: k.nome >= 0 ? String(r[k.nome] ?? '').trim().slice(0, 80) : '', loja: k.loja >= 0 ? String(r[k.loja] ?? '').trim().replace(/\.$/, '') : '', ...e });
    }
  }
  if (!out.length) throw new Error('Nenhum movimento na planilha de Logs.');
  // sem repetidos (o mesmo movimento pode vir em duas linhas; segundos diferenciam movimentos no mesmo minuto)
  const vistos = new Set();
  const ev = out.filter((e, idx) => { const c = [e.cpf, e.data, e.min, segs[idx], e.tipo, e.pontos, e.produtos.join('|')].join('#'); if (vistos.has(c)) return false; vistos.add(c); return true; });
  ev.cadastros = cadastros;
  return ev;
}

const gzCache = new Map();
function lerGzCache(f) {
  let st;
  try { st = fs.statSync(f); } catch { gzCache.delete(f); return null; }
  const hit = gzCache.get(f);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.val;
  try {
    const val = JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8'));
    gzCache.set(f, { mtimeMs: st.mtimeMs, size: st.size, val });
    return val;
  } catch { return null; }
}

/** a exportação do FIXE é sempre a base inteira: com menos da metade do que já existe, veio cortada (FIXE-PARC-01) */
function travaMetade(antes, agora, oque) {
  if (antes < 50 || agora >= antes * 0.5) return;
  const e = new Error(`A planilha do FIXE tem ${agora} ${oque} e o painel já tem ${antes}: parece incompleta. O programa de fidelidade continuou como estava.`); e.parcial = true; throw e;
}
async function importar(id, buf, { forcar = false } = {}) {
  const { linhasDeBuffer } = require('./sources');
  const ev = ler(await linhasDeBuffer(buf));
  const fx = eventos(id);
  if (!forcar) travaMetade(((fx && fx.eventos) || []).length, ev.length, 'movimentos');
  fs.mkdirSync(path.dirname(arq(id)), { recursive: true });
  C.gravarAtomico(arq(id), zlib.gzipSync(JSON.stringify({ em: new Date().toISOString(), eventos: ev, cadastros: ev.cadastros || {} })), 0o640);
  gzCache.delete(arq(id));
  const cont = (t) => ev.filter((e) => e.tipo === t).length;
  const r = { tipo: 'logs', movimentos: ev.length, clientes: new Set(ev.map((e) => e.cpf)).size, compras: cont('pontos') + cont('compra'), resgates: cont('resgate'), expirados: cont('expirou') };
  C.gravarAtomico(path.join(path.dirname(arq(id)), 'logs.json'), JSON.stringify({ em: new Date().toISOString(), ...r }), 0o640);
  return r;
}
/** resumo da última importação dos Logs (por e-mail ou envio manual) */
function resumo(id) {
  try { return JSON.parse(fs.readFileSync(path.join(path.dirname(arq(id)), 'logs.json'), 'utf8')); } catch { return null; }
}

function eventos(id) {
  return lerGzCache(arq(id));
}

const arqMembros = (id) => path.join(C.pastaLoja(id), 'fixe', 'membros.json.gz');
const arqSaldos = (id) => path.join(C.pastaLoja(id), 'fixe', 'saldos.json');
function assinatura(id) {
  const m = (f) => { try { return String(fs.statSync(f).mtimeMs); } catch { return ''; } };
  return m(arq(id)) + '/' + m(arqMembros(id)) + '/' + m(arqSaldos(id));
}
/** saldo oficial de pontos lido no FIXE pelo robô ("Sincronizar saldos com o FIXE"): { em, total, saldos: [[cpf, pontos]] } */
function saldosFixe(id) {
  try { const j = JSON.parse(fs.readFileSync(arqSaldos(id), 'utf8')); return j && Array.isArray(j.saldos) ? j : null; } catch { return null; }
}
/** para Configurações: quando foi a última sincronização e quantos clientes */
function resumoSaldos(id) {
  const j = saldosFixe(id);
  return j ? { em: j.em, clientes: j.saldos.length, comPontos: j.saldos.filter((x) => x[1] > 0).length } : null;
}
/** quem está no programa (base de leads do FIXE): [[cpf, data de cadastro], …] — a exportação é a base inteira, substitui */
function conferirMembros(id, quantos) { const m = membros(id); travaMetade(((m && m.membros) || []).length, quantos, 'clientes no programa'); }
function gravarMembros(id, lista) {
  fs.mkdirSync(path.dirname(arqMembros(id)), { recursive: true });
  C.gravarAtomico(arqMembros(id), zlib.gzipSync(JSON.stringify({ em: new Date().toISOString(), membros: lista })), 0o640);
  gzCache.delete(arqMembros(id));
}
function membros(id) {
  return lerGzCache(arqMembros(id));
}

// minResgate: pontos para poder resgatar; prazoResgate: dias que o cliente tem para resgatar (indicador da tela Clientes)
const REGRAS_PADRAO = { reaisPorPonto: 50, validadeMeses: 12, minResgate: 6, prazoResgate: 90 };
function regrasDe(loja) {
  const r = (loja && loja.fidelidade) || {};
  return {
    reaisPorPonto: r.reaisPorPonto > 0 ? +r.reaisPorPonto : REGRAS_PADRAO.reaisPorPonto,
    validadeMeses: r.validadeMeses > 0 ? Math.round(+r.validadeMeses) : REGRAS_PADRAO.validadeMeses,
    minResgate: r.minResgate > 0 ? Math.round(+r.minResgate) : REGRAS_PADRAO.minResgate,
    prazoResgate: r.prazoResgate > 0 ? Math.round(+r.prazoResgate) : REGRAS_PADRAO.prazoResgate,
  };
}

/**
 * Quais nomes de loja do FIXE são esta loja do painel. Os nomes são os do cadastro no FIXE, sem padrão:
 * a base é da loja, então o nome mais frequente é ela; os nomes que são começo dele (ou o contrário) também
 * ("GOIANIA - TEA SHOP" e "GOIANIA - TEA SHOP FLAMBOYANT"). As outras lojas são da rede.
 */
function nomesProprios(eventos) {
  const cont = new Map();
  for (const e of eventos) if (e.loja) cont.set(e.loja, (cont.get(e.loja) || 0) + 1);
  let dom = null;
  for (const [n, c] of cont) if (!dom || c > cont.get(dom)) dom = n;
  if (!dom) return new Set();
  const d = ESQ(dom);
  return new Set([...cont.keys()].filter((n) => { const x = ESQ(n); return x === d || d.startsWith(x + ' ') || x.startsWith(d + ' '); }));
}

/**
 * Formato enxuto para o painel: dicionários de nomes e lojas e uma linha por movimento
 *   [cpf, iNome, iLoja, data, min, tipo, pontos, "produto|produto"]
 * propria[i] diz se a loja i do FIXE é esta loja do painel; vendaLoja é o nome dessa loja nas vendas.
 */
function paraPainel(fx, loja, nomesVenda, mb, sf) {
  const ev = (fx && fx.eventos) || [];
  // membros: base de leads + quem aparece nos Logs; a data de cadastro mais antiga que houver
  const cad = new Map();
  const poe = (cpf, d) => { if (!cad.has(cpf)) cad.set(cpf, d || null); else if (d && (!cad.get(cpf) || d < cad.get(cpf))) cad.set(cpf, d); };
  const saldoOficial = new Map();
  for (const [cpf, d, sd] of (mb && mb.membros) || []) { poe(cpf, d); if (sd != null) saldoOficial.set(cpf, sd); }
  for (const [cpf, d] of Object.entries((fx && fx.cadastros) || {})) poe(cpf, d);
  for (const e of ev) poe(e.cpf, null);
  const proprios = nomesProprios(ev);
  const nomes = [], iNome = new Map(), lojas = [], iLoja = new Map();
  const idx = (m, l, v) => { let i = m.get(v); if (i === undefined) { i = l.length; l.push(v); m.set(v, i); } return i; };
  const linhas = ev.map((e) => [e.cpf, idx(iNome, nomes, e.nome || ''), idx(iLoja, lojas, e.loja || ''), e.data, e.min, e.tipo, e.pontos || 0, (e.produtos || []).join('|'), ...(e.txt ? [e.txt] : [])]);
  return { id: loja.id, nome: loja.nome, em: fx && fx.em, membrosEm: mb && mb.em, saldosFixe: sf ? { em: sf.em, s: sf.saldos } : null, membros: [...cad].map(([cpf, d]) => (saldoOficial.has(cpf) ? [cpf, d, saldoOficial.get(cpf)] : [cpf, d])), vendaLoja: (nomesVenda || [])[0] || null, regras: regrasDe(loja), nomes, lojas, propria: lojas.map((n) => proprios.has(n)), ev: linhas };
}

module.exports = { saldosFixe, resumoSaldos, ehLogs, ler, importar, eventos, evento, assinatura, resumo, gravarMembros, membros, conferirMembros, regrasDe, nomesProprios, paraPainel, REGRAS_PADRAO };
