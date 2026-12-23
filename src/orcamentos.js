'use strict';
/**
 * Orçamentos para empresas (só admin e franqueado): cliente, itens com preço e desconto, situação.
 *   dados/<loja>/orcamentos/<id>.json   um por orçamento
 *   dados/<loja>/orcamentos/seq.json    { n } numeração da loja (Orçamento nº 1, 2, …)
 * O custo de cada item é guardado no momento em que o orçamento é salvo (para a margem não mudar depois que a
 * franquia reajustar o custo); a margem é recalculada na tela com as deduções da loja.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./config');

const pasta = (id) => path.join(C.pastaLoja(id), 'orcamentos');
const ID = /^[a-f0-9]{12}$/;
const SIT = ['rascunho', 'enviado', 'aprovado', 'perdido'];
const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const num = (v, min, max) => { const x = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(x) && x >= min && x <= max ? Math.round(x * 10000) / 10000 : null; };
const lerJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

function ler(id, oid) { return ID.test(String(oid)) ? lerJ(path.join(pasta(id), oid + '.json'), null) : null; }
function lista(id) {
  let fs0 = [];
  try { fs0 = fs.readdirSync(pasta(id)).filter((f) => /^[a-f0-9]{12}\.json$/.test(f)); } catch { return []; }
  return fs0.map((f) => lerJ(path.join(pasta(id), f), null)).filter(Boolean).sort((a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || ''));
}
function proximoNumero(id) {
  const f = path.join(pasta(id), 'seq.json');
  const n = (lerJ(f, { n: 0 }).n || 0) + 1;
  C.gravarAtomico(f, JSON.stringify({ n }), 0o640);
  return n;
}

const MAX_ITENS = 200;
/** campo com faixa: vazio = padrão; fora da faixa = undefined (quem chama explica o erro; antes virava 0 ou 7 calado, ORC-FAIXA-01) */
const faixa = (v, padrao, min, max) => (v == null || String(v).trim() === '' ? padrao : num(v, min, max) ?? undefined);
/** limpa o que veio da tela; devolve { erro } ou o orçamento */
function normalizar(b) {
  const cli = b.cliente || {};
  const cliente = { empresa: txt(cli.empresa, 120), contato: txt(cli.contato, 80), doc: txt(cli.doc, 20).replace(/[^\d./-]/g, ''), telefone: txt(cli.telefone, 30), email: txt(cli.email, 120), cpf: txt(cli.cpf, 14).replace(/\D/g, '') };
  if (!cliente.empresa && !cliente.contato) return { erro: 'Informe a empresa ou o contato.' };
  const itens = [], lidos = Array.isArray(b.itens) ? b.itens : [];
  if (lidos.length > MAX_ITENS) return { erro: `O orçamento aceita até ${MAX_ITENS} produtos (este tem ${lidos.length}): divida em dois.` };
  for (const i of lidos) {
    const qtd = num(i.qtd, 0.001, 100000), preco = num(i.preco, 0, 1e6), desc = num(i.desc ?? 0, 0, 100);
    if (qtd == null || preco == null || desc == null) return { erro: `Confira quantidade, preço e desconto de ${txt(i.desc_ || i.nome, 60) || 'um item'}.` };
    itens.push({ cod: txt(i.cod, 30), nome: txt(i.nome, 120), qtd, preco, desc, custo: num(i.custo, 0, 1e6), grupo: txt(i.grupo, 60) });
  }
  if (!itens.length) return { erro: 'Inclua pelo menos um produto.' };
  const descGeral = faixa(b.descGeral, 0, 0, 100), frete = faixa(b.frete, 0, 0, 1e6), custoExtra = faixa(b.custoExtra, 0, 0, 1e6), validadeDias = faixa(b.validadeDias, 7, 1, 90);
  if (descGeral === undefined) return { erro: 'O desconto geral vai de 0 a 100%.' };
  if (frete === undefined) return { erro: 'Confira o frete: o valor não pode ser negativo.' };
  if (custoExtra === undefined) return { erro: 'Confira o custo extra: o valor não pode ser negativo.' };
  if (validadeDias === undefined) return { erro: 'A validade vai de 1 a 90 dias.' };
  return {
    cliente, itens,
    descGeral, frete, custoExtra,
    pagamento: ['pix', 'boleto', 'cartao', 'dinheiro'].includes(b.pagamento) ? b.pagamento : 'pix',
    comissao: !!b.comissao, validadeDias: Math.round(validadeDias),
    entrega: txt(b.entrega, 120), obs: txt(b.obs, 1000), titulo: txt(b.titulo, 120), vendedora: txt(b.vendedora, 60),
  };
}

function salvar(id, b, por) {
  const n = normalizar(b);
  if (n.erro) return n;
  fs.mkdirSync(pasta(id), { recursive: true });
  const agora = new Date().toISOString();
  let o = b.id ? ler(id, b.id) : null;
  if (b.id && !o) return { erro: 'Orçamento não encontrado.' };
  if (o) { if (o.situacao === 'aprovado') return { erro: 'Orçamento aprovado não muda. Duplique para fazer outro.' }; Object.assign(o, n, { alteradoEm: agora, alteradoPor: por }); }
  else o = { id: crypto.randomBytes(6).toString('hex'), numero: proximoNumero(id), ...n, situacao: 'rascunho', historico: [], criadoEm: agora, criadoPor: por };
  C.gravarAtomico(path.join(pasta(id), o.id + '.json'), JSON.stringify(o), 0o640);
  return { ok: o };
}

/** situação: enviado | aprovado | perdido (com motivo) | rascunho (reabrir) */
function situacao(id, oid, sit, motivo, por) {
  const o = ler(id, oid);
  if (!o) return { erro: 'Orçamento não encontrado.' };
  if (!SIT.includes(sit)) return { erro: 'Situação inválida.' };
  // aprovado não volta: o cliente já aceitou e a venda/NF-e seguem dele (ORC-03, A-07)
  if (o.situacao === 'aprovado' && sit !== 'aprovado') return { erro: 'Orçamento aprovado não muda de situação. Para outra proposta, crie um orçamento novo.' };
  if (sit === 'perdido' && !txt(motivo, 200)) return { erro: 'Diga o motivo da perda (preço, prazo, desistência…).' };
  o.situacao = sit;
  o.historico = [...(o.historico || []), { sit, motivo: txt(motivo, 200), por, em: new Date().toISOString() }].slice(-30);
  if (sit === 'perdido') o.motivoPerda = txt(motivo, 200); else delete o.motivoPerda;
  C.gravarAtomico(path.join(pasta(id), o.id + '.json'), JSON.stringify(o), 0o640);
  return { ok: o };
}

/**
 * Encomenda do orçamento aprovado (reserva de estoque, RES-ENC-02/03): não muda a situação "aprovado" (ORC-03).
 *   acao 'ate'      → entregarAte = data AAAA-MM-DD (vazio apaga): só lembra; passou sem "Entregue", aviso no Início
 *   acao 'entregue' → entregueEm/entreguePor: a reserva acaba (o produto saiu da loja)
 *   acao 'liberar'  → reservaLiberadaEm/reservaLiberadaPor: o cliente desistiu da entrega, o produto volta a ser livre
 */
const DIA = /^\d{4}-\d{2}-\d{2}$/;
function entrega(id, oid, acao, ate, por) {
  const o = ler(id, oid);
  if (!o) return { erro: 'Orçamento não encontrado.' };
  if (o.situacao !== 'aprovado') return { erro: 'Só orçamento aprovado tem reserva e entrega.' };
  if (o.entregueEm) return { erro: 'Este orçamento já foi marcado como entregue.' };
  if (o.reservaLiberadaEm) return { erro: 'A reserva deste orçamento já foi liberada.' };
  const agora = new Date().toISOString();
  if (acao === 'ate') {
    const d = String(ate ?? '').trim();
    if (d && (!DIA.test(d) || Number.isNaN(Date.parse(d + 'T12:00:00Z')))) return { erro: 'Data de entrega inválida.' };
    if (d) o.entregarAte = d; else delete o.entregarAte;
  } else if (acao === 'entregue') { o.entregueEm = agora; o.entreguePor = por; }
  else if (acao === 'liberar') { o.reservaLiberadaEm = agora; o.reservaLiberadaPor = por; }
  else return { erro: 'Ação inválida.' };
  o.historico = [...(o.historico || []), { acao, ate: acao === 'ate' ? o.entregarAte || '' : undefined, por, em: agora }].slice(-30);
  C.gravarAtomico(path.join(pasta(id), o.id + '.json'), JSON.stringify(o), 0o640);
  return { ok: o };
}

function excluir(id, oid) {
  const o = ler(id, oid);
  if (!o) return { erro: 'Orçamento não encontrado.' };
  if (o.situacao !== 'rascunho') return { erro: 'Só dá para excluir rascunho.' };
  fs.unlinkSync(path.join(pasta(id), o.id + '.json'));
  return { ok: true };
}

/** totais (sem deduções): bruto, desconto, frete, total, custo, lucro bruto */
function totais(o) {
  let bruto = 0, liquidoItens = 0, custo = 0, semCusto = 0;
  for (const i of o.itens) {
    const v = i.qtd * i.preco, l = v * (1 - i.desc / 100);
    bruto += v; liquidoItens += l;
    if (i.custo == null) semCusto++; else custo += i.qtd * i.custo;
  }
  const descGeral = liquidoItens * (o.descGeral || 0) / 100;
  const produtos = liquidoItens - descGeral;
  const total = produtos + (o.frete || 0);
  const r2 = (v) => Math.round(v * 100) / 100;
  return { bruto: r2(bruto), desconto: r2(bruto - produtos), produtos: r2(produtos), frete: r2(o.frete || 0), total: r2(total), custo: r2(custo + (o.custoExtra || 0)), lucroBruto: r2(produtos - custo - (o.custoExtra || 0)), semCusto };
}

module.exports = { ler, lista, salvar, situacao, entrega, excluir, totais, normalizar, SIT };
