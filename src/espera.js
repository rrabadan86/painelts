'use strict';
/**
 * Lista de espera: cliente pede um produto que acabou; quando chega (nota de entrada ou estoque voltando),
 * o pedido vira "chegou", alguém avisa pelo WhatsApp e o painel confere se o cliente comprou em até 7 dias.
 *   dados/<loja>/espera.json = { pedidos: [...], modelo }
 * Pedido: { id, criadoEm, por, cliente: { cpf, nome, celular }, itens: [{ desc, cod, qtd }], obs, estoqueCods, zerado,
 *           st: esperando | chegou | avisado | comprou | naocomprou | cancelado,
 *           chegou: { em, nf, origem }, avisado: { em, por }, compra: { data, cupom, levou }, fim, cancelado: { em, por } }
 * Nada é descontado do estoque (o cliente nem sempre compra).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./config');

const DIAS_COMPRA = 7;
const MODELO_PADRAO = 'Oi, {nome}! Tudo bem? Aqui é da {loja} 😊 O {produto} que você pediu chegou! Quando quiser, é só passar aqui que separamos para você.';
const arq = (id) => path.join(C.pastaLoja(id), 'espera.json');
const ESQ = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const soDig = (v) => String(v ?? '').replace(/\D/g, '');

function ler(id) {
  try { const j = JSON.parse(fs.readFileSync(arq(id), 'utf8')); return { pedidos: Array.isArray(j.pedidos) ? j.pedidos : [], modelo: j.modelo || MODELO_PADRAO }; } catch { return { pedidos: [], modelo: MODELO_PADRAO }; }
}
function gravar(id, d) { fs.mkdirSync(path.dirname(arq(id)), { recursive: true }); C.gravarAtomico(arq(id), JSON.stringify(d), 0o640); }

// ---------- produto pedido → item do estoque (mesmas regras do custo: código, código do chá + tamanho, nome) ----------
const TAM = /\s*[-–]?\s*\d+\s*(g|gr|grs|gramas)\s*$/i;
const base = (desc) => String(desc || '').replace(TAM, '').trim();
const idxCache = new WeakMap();
function idxEstoque(estoque) {
  const itens = (estoque && estoque.itens) || [];
  let x = idxCache.get(itens);
  if (!x) {
    const porCod = new Map();
    const norm = itens.map((i) => { const c = String(i.cod); porCod.set(c, i); const n = ESQ(i.desc); return { i, cod: c, n, pad: ' ' + n + ' ' }; });
    x = { porCod, norm };
    if (Array.isArray(estoque && estoque.itens)) idxCache.set(itens, x);
  }
  return x;
}
function codsEstoque(item, estoque) {
  const { porCod, norm } = idxEstoque(estoque);
  const cod = String(item.cod || '');
  const out = new Set();
  if (cod && porCod.has(cod)) out.add(cod);
  if (cod.includes('.') && porCod.has(cod.split('.')[0])) out.add(cod.split('.')[0]);
  if (/^\d{6,}$/.test(cod) && porCod.has(cod.slice(0, -1)) && porCod.get(cod.slice(0, -1)).un === 'Kg') out.add(cod.slice(0, -1));
  if (!out.size) {
    const nD = ESQ(item.desc), nB = ESQ(base(item.desc));
    for (const { i, cod: ic, n } of norm) if ((i.un === 'Kg' && n === nB) || n === nD) out.add(ic);
  }
  // pelo nome solto ("valeriana", "valeriana 500g"): todas as palavras no nome do item; chá a granel (kg) primeiro
  if (!out.size) {
    const pal = ESQ(base(item.desc)).split(' ').filter((w) => w.length >= 3 && !/^(cha|chas|de|da|do|com)$/.test(w));
    if (pal.length) {
      const cand = norm.filter(({ pad }) => pal.every((w) => pad.includes(' ' + w + ' ') || pad.includes(' ' + w)));
      const kg = cand.filter(({ i }) => i.un === 'Kg');
      for (const { cod: ic } of (kg.length ? kg : cand).slice(0, 3)) out.add(ic);
    }
  }
  return [...out];
}
const qtdEstoque = (cods, estoque) => { const { porCod } = idxEstoque(estoque); return cods.reduce((s, c) => { const i = porCod.get(c); return s + (i ? Math.max(0, i.qtd || 0) : 0); }, 0); };
// ESP-EST-01: "o estoque voltou" — com chá a granel entre os códigos, só o granel conta e precisa de pelo menos 100 g
// (a mesma trava das mensagens, MINIMO_GRANEL_KG); pacote, sachê ou outro item parecido com saldo não é o chá que chegou
function temNoEstoque(cods, estoque) {
  const { porCod } = idxEstoque(estoque);
  const kg = (cods || []).filter((c) => porCod.has(c) && porCod.get(c).un === 'Kg');
  if (!kg.length) return qtdEstoque(cods || [], estoque) > 0;
  const min = require('./lotes').MINIMO_GRANEL_KG; // dentro da função: lotes.js também usa este arquivo
  return qtdEstoque(kg, estoque) >= min - 0.0005;
}

// ---------- validação ----------
function validarNovo(b, estoque) {
  const cli = b && b.cliente;
  if (!cli || typeof cli !== 'object') return { erro: 'Escolha o cliente.' };
  const nome = txt(cli.nome, 80), cel = soDig(cli.celular).slice(0, 13), cpf = soDig(cli.cpf);
  if (!nome) return { erro: 'Informe o nome do cliente.' };
  if (cel.length < 10) return { erro: 'Informe o celular com DDD (para avisar pelo WhatsApp).' };
  if (cpf && cpf.length !== 11 && cpf.length !== 14) return { erro: 'CPF inválido.' };
  const itens = (Array.isArray(b.itens) ? b.itens : []).slice(0, 10).map((i) => ({ desc: txt(i && i.desc, 120), cod: txt(i && i.cod, 30) || null, qtd: Math.max(1, Math.min(99, Math.round(+(i && i.qtd) || 1))), generico: !!(i && i.generico) })).filter((i) => i.desc);
  if (!itens.length) return { erro: 'Escolha pelo menos um produto.' };
  const cods = [...new Set(itens.flatMap((i) => codsEstoque(i, estoque)))];
  const nomes = cods.map((c) => { const i = ((estoque && estoque.itens) || []).find((x) => String(x.cod) === c); return i ? `${i.desc}${i.un === 'Kg' ? ' (kg)' : ''}` : c; });
  // ESP-SUG-01: "Pedir no próximo pedido" (o cliente quer comprar) vem marcado; desmarcado = só avisar quando chegar
  return { ok: { cliente: { cpf: cpf || null, nome, celular: cel }, itens, obs: txt(b.obs, 300), vendedora: txt(b.vendedora, 60) || null, pedir: b.pedir !== false, estoqueCods: cods, estoqueNomes: nomes, zerado: cods.length ? !temNoEstoque(cods, estoque) : null } };
}

function criar(id, b, por, estoque) {
  const v = validarNovo(b, estoque);
  if (v.erro) return v;
  const d = ler(id);
  const p = { id: crypto.randomBytes(6).toString('hex'), criadoEm: new Date().toISOString(), por, ...v.ok, st: 'esperando' };
  d.pedidos.unshift(p);
  d.pedidos = d.pedidos.slice(0, 3000);
  gravar(id, d);
  return { ok: p };
}

/** ações: avisado, chegou (à mão), cancelar, reabrir, vendedora */
function acao(id, pid, a, por, extra) {
  const d = ler(id);
  const p = d.pedidos.find((x) => x.id === pid);
  if (!p) return { erro: 'Pedido não encontrado.' };
  const agora = new Date().toISOString();
  const vend = txt(extra && extra.vendedora, 60) || null;
  if (a === 'avisado') {
    if (['comprou', 'naocomprou', 'cancelado'].includes(p.st)) return { erro: 'Este pedido já foi encerrado.' };
    if (!p.chegou) p.chegou = { em: agora, origem: 'manual', por };
    const vFinal = vend || p.vendedora || null;
    p.avisado = { em: agora, por, ...(vFinal ? { vendedora: vFinal } : {}) };
    if (!p.vendedora && vFinal) p.vendedora = vFinal;
    p.st = 'avisado';
  }
  else if (a === 'chegou') { if (p.st !== 'esperando') return { erro: 'Só pedidos esperando.' }; p.chegou = { em: agora, origem: 'manual', por }; p.st = 'chegou'; }
  else if (a === 'cancelar') { if (['comprou', 'cancelado'].includes(p.st)) return { erro: 'Este pedido já foi encerrado.' }; p.cancelado = { em: agora, por }; p.antes = p.st; p.st = 'cancelado'; }
  else if (a === 'reabrir') { if (p.st !== 'cancelado' && p.st !== 'naocomprou') return { erro: 'Só pedidos cancelados ou sem compra.' }; p.st = p.avisado && p.st === 'naocomprou' ? 'avisado' : p.antes || (p.chegou ? 'chegou' : 'esperando'); if (p.st === 'avisado') p.avisado.em = agora; delete p.cancelado; delete p.fim; }
  else if (a === 'vendedora') { p.vendedora = vend; }
  else return { erro: 'Ação inválida.' };
  gravar(id, d);
  return { ok: p };
}

function salvarModelo(id, modelo) {
  const m = txt(modelo, 600);
  if (!m) return { erro: 'A mensagem está vazia.' };
  const d = ler(id); d.modelo = m; gravar(id, d);
  return { ok: m };
}

/**
 * Atualiza o andamento: chegada (nota de entrada com o produto, ou estoque que voltou), compra (cupom com CPF ou
 * pontos no FIXE desde a chegada) e "não comprou" (7 dias depois do aviso). Devolve os pedidos que acabaram de chegar.
 *   ctx: { notas (ES.notas), estoque (ES.atual), xml: [{ cpf, cupom, data }], fixe: [{ cpf, data, tipo }], vendas: [{ cupom, data, descricao }] }
 */
function avaliar(id, ctx) {
  const d = ler(id);
  if (!d.pedidos.length) return [];
  const novos = [];
  let mudou = false;
  // só nota de entrada concluída e que não seja devolução/troca (igual às sugestões do pedido): nota em digitação
  // ou devolvida não quer dizer que o produto chegou
  const notas = ((ctx.notas && ctx.notas.notas) || [])
    .filter((n) => /^conclu/i.test(n.status || '') && !/devolu|troca/i.test(n.motivo || ''))
    .map((n) => ({ ...n, dia: String(n.entrada || n.emissao || '').slice(0, 10) }));
  const estEm = ctx.estoque && ctx.estoque.em ? Date.parse(ctx.estoque.em) : 0;
  // compras por CPF: cupons com CPF na nota e compras no FIXE
  const compras = new Map();
  const add = (cpf, c) => { if (!cpf) return; (compras.get(cpf) || compras.set(cpf, []).get(cpf)).push(c); };
  for (const x of ctx.xml || []) add(x.cpf, { data: x.data, cupom: x.cupom });
  for (const e of ctx.fixe || []) if (e.tipo === 'pontos' || e.tipo === 'compra') add(e.cpf, { data: e.data, cupom: null, fixe: true });
  const itensCupom = new Map();
  if (ctx.vendas) for (const v of ctx.vendas) { const k = v.cupom + '|' + v.data; (itensCupom.get(k) || itensCupom.set(k, []).get(k)).push(ESQ(v.descricao)); }
  const diaLocal = (iso) => {
    const s = String(iso || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? C.diaSP(ms) : s.slice(0, 10);
  };
  const agora = Date.now();
  const temEstoque = !!(ctx.estoque && Array.isArray(ctx.estoque.itens) && ctx.estoque.itens.length);
  for (const p of d.pedidos) {
    // ESP-EST-01: marcado "chegou" só pelo estoque e o produto não está mais lá (ou nunca esteve de verdade): volta a esperar
    if (p.st === 'chegou' && p.chegou && p.chegou.origem === 'estoque' && temEstoque && !temNoEstoque(p.estoqueCods, ctx.estoque)) {
      delete p.chegou; p.st = 'esperando'; mudou = true;
    }
    if (p.st === 'esperando') {
      const desde = diaLocal(p.criadoEm);
      const nf = notas.filter((n) => n.dia >= desde && n.itens.some((i) => (p.estoqueCods || []).includes(String(i.cod)))).sort((a, b) => (a.dia < b.dia ? -1 : 1))[0];
      if (nf) {
        const vi = nf.itens.filter((i) => (p.estoqueCods || []).includes(String(i.cod)));
        const veio = vi.map((i) => `${String(i.un || '').toLowerCase() === 'kg' ? String(i.qtd).replace('.', ',') + ' kg' : (i.qtd ?? '') + ' ' + String(i.un || 'un').toLowerCase()} de ${i.nome}`).join(', ');
        p.chegou = { em: new Date(nf.dia + 'T12:00:00-03:00').toISOString(), nf: `${nf.nf ?? ''}${nf.serie ? '/' + nf.serie : ''}`, fornecedor: nf.fornecedor || '', origem: 'nota', veio };
      }
      else if (p.zerado && estEm > Date.parse(p.criadoEm) && (p.estoqueCods || []).length && temNoEstoque(p.estoqueCods, ctx.estoque)) p.chegou = { em: new Date(estEm).toISOString(), origem: 'estoque' };
      if (p.chegou) { p.st = 'chegou'; mudou = true; novos.push(p); }
    }
    if ((p.st === 'chegou' || p.st === 'avisado') && p.cliente.cpf) {
      const desde = diaLocal((p.chegou && p.chegou.em) || p.criadoEm);
      const cs = (compras.get(p.cliente.cpf) || []).filter((c) => c.data >= desde).sort((a, b) => (a.data < b.data ? -1 : 1));
      if (cs.length) {
        const nomes = p.itens.map((i) => ESQ(i.desc)), bases = p.itens.map((i) => ESQ(base(i.desc)));
        const casa = (n) => nomes.includes(n) || bases.some((b) => b && (ESQ(base(n)) === b || (' ' + n + ' ').includes(' ' + b + ' ')));
        const levouEm = cs.find((c) => c.cupom != null && (itensCupom.get(c.cupom + '|' + c.data) || []).some(casa));
        const c = levouEm || cs[0];
        p.compra = { data: c.data, cupom: c.cupom, levou: !!levouEm, fixe: !!c.fixe };
        p.st = 'comprou'; p.fim = new Date().toISOString(); mudou = true;
        continue;
      }
    }
    if (p.st === 'avisado' && agora - Date.parse(p.avisado.em) > DIAS_COMPRA * 864e5) { p.st = 'naocomprou'; p.fim = new Date().toISOString(); mudou = true; }
  }
  if (mudou) gravar(id, d);
  return novos;
}

/** para o Pedido: por item do estoque, quantos pedidos esperando (e a soma pedida) */
function resumoPorCod(id) {
  const out = {};
  for (const p of ler(id).pedidos) {
    if (p.st !== 'esperando') continue;
    for (const c of p.estoqueCods || []) { const a = out[c] || (out[c] = { pedidos: 0, clientes: [] }); a.pedidos++; if (a.clientes.length < 5) a.clientes.push(p.cliente.nome.split(' ')[0]); }
  }
  return out;
}

/**
 * ESP-CONV-01 (pedido do dono, 15/12/2026): os pedidos da Lista de espera do cliente da conversa — pelo CPF do cadastro ligado
 * à conversa ou pelo celular do pedido (`chaveDe` = a forma única do número, com e sem o 9º dígito). Só o que ainda vale:
 * esperando, chegou e avisado (cancelado e os que terminaram ficam de fora). Sai só produto, situação e datas — nunca a
 * vendedora, quem anotou ou o celular. Ordem: chegou (dá para avisar), esperando, avisado; o mais antigo primeiro.
 */
const ST_CONV = { chegou: 0, esperando: 1, avisado: 2 };
function daConversa(pedidos, { cpf, chave }, chaveDe) {
  const k = chave ? chaveDe(chave) : '';
  return (pedidos || []).filter((p) => p && p.st in ST_CONV && p.cliente
    && ((cpf && p.cliente.cpf && String(p.cliente.cpf) === String(cpf)) || (k && p.cliente.celular && chaveDe(p.cliente.celular) === k)))
    .sort((a, b) => ST_CONV[a.st] - ST_CONV[b.st] || String(a.criadoEm).localeCompare(String(b.criadoEm)))
    .map((p) => ({ id: p.id, st: p.st, criadoEm: p.criadoEm, itens: (p.itens || []).map((i) => ({ desc: i.desc, qtd: i.qtd || 1 })),
      chegouEm: (p.chegou && p.chegou.em) || null, avisadoEm: (p.avisado && p.avisado.em) || null }));
}

module.exports = { daConversa, ler, criar, acao, salvarModelo, avaliar, resumoPorCod, codsEstoque, temNoEstoque, MODELO_PADRAO, DIAS_COMPRA, ESQ };
