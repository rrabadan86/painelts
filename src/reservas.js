'use strict';
/**
 * Reserva de estoque para encomenda (RES-ENC-01…): conta única do que está separado para orçamentos aprovados.
 *
 * Orçamento aprovado (Vendas → Orçamento) cujos itens existem no estoque do AppNext com o MESMO código fica com esses itens
 * reservados na loja até alguém marcar "Entregue" (`entregueEm`) ou "Liberar a reserva" (`reservaLiberadaEm`). Produto do
 * orçamento sem código, ou com código que não está na planilha de estoque (ex.: o pacote de 50 g de um chá a granel), não reserva.
 *
 *   reservasDaLoja(id, estoque?) → { porCod: { [cod]: { qtd, saldo, livre, falta, orcs: [{ id, numero, qtd, ate }] } },
 *                                    orcs: [{ id, numero, ate, itens }] }
 *     qtd   = quanto está reservado (soma dos orçamentos)
 *     saldo = saldo da planilha do AppNext
 *     livre = saldo − reservado (nunca negativo): é o que Estoque, Pedido e a trava de estoque das mensagens usam
 *     falta = reservado − saldo (quanto o estoque não cobre: entra no Pedido como demanda)
 *
 * Nada de cliente nem de preço sai daqui: a mesma resposta vai para o gerente com a tela Estoque (RES-ENC-06).
 * Nunca refaça esta conta em outro lugar: a tela lê `livre`/`falta` prontos de /api/estoque.
 */
const ORC = require('./orcamentos');

const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;

/** a reserva do orçamento está valendo? (aprovado, sem entrega e sem reserva liberada) */
const ativa = (o) => !!(o && o.situacao === 'aprovado' && !o.entregueEm && !o.reservaLiberadaEm);
/** 'reservado' | 'entregue' | 'liberada' | null (orçamento que não foi aprovado) */
function estadoReserva(o) {
  if (!o || o.situacao !== 'aprovado') return null;
  if (o.entregueEm) return 'entregue';
  if (o.reservaLiberadaEm) return 'liberada';
  return 'reservado';
}

/** pura: orçamentos + estoque do AppNext → reservas (ver o topo) */
function calcular(lista, estoque) {
  const est = new Map(((estoque && estoque.itens) || []).map((i) => [String(i.cod), i]));
  const porCod = {}, orcs = [];
  for (const o of lista || []) {
    if (!ativa(o)) continue;
    let n = 0;
    for (const i of o.itens || []) {
      const cod = String((i && i.cod) || '').trim();
      if (!cod || !est.has(cod)) continue;
      const q = Number(i.qtd) || 0;
      if (!(q > 0)) continue;
      const p = porCod[cod] || (porCod[cod] = { qtd: 0, orcs: [] });
      p.qtd = r3(p.qtd + q);
      const ja = p.orcs.find((x) => x.id === o.id);
      if (ja) ja.qtd = r3(ja.qtd + q);
      else p.orcs.push({ id: o.id, numero: o.numero, qtd: r3(q), ate: o.entregarAte || null });
      n++;
    }
    orcs.push({ id: o.id, numero: o.numero, ate: o.entregarAte || null, itens: n });
  }
  for (const [cod, p] of Object.entries(porCod)) {
    const saldo = Math.max(0, Number(est.get(cod).qtd) || 0);
    p.saldo = r3(saldo);
    p.livre = r3(Math.max(0, saldo - p.qtd));
    p.falta = r3(Math.max(0, p.qtd - saldo));
    p.orcs.sort((a, b) => (a.numero || 0) - (b.numero || 0));
  }
  orcs.sort((a, b) => (a.numero || 0) - (b.numero || 0));
  return { porCod, orcs };
}

/** reservas da loja pelos orçamentos gravados (estoque: o de ES.atual, se não vier) */
function reservasDaLoja(id, estoque) {
  if (estoque === undefined) estoque = require('./estoque').atual(id);
  return calcular(ORC.lista(id), estoque);
}

/** saldo que sobra para vender: o livre do produto reservado; sem reserva, o próprio saldo */
function livre(saldo, reservas, cod) {
  const p = reservas && reservas.porCod && reservas.porCod[String(cod)];
  return p ? p.livre : Math.max(0, Number(saldo) || 0);
}

module.exports = { calcular, reservasDaLoja, livre, ativa, estadoReserva };
