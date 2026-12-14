'use strict';
/**
 * Estoque nas Conversas (EST-CONV-01, pedido do dono, 14/12/2026): o cliente pergunta "tem rooibos paradise?" e a conversa
 * mostra o saldo dos produtos citados. Aqui só a lista dos produtos da loja com o saldo que dá para vender — o livre
 * (saldo do AppNext − reservado para encomenda, RES-ENC) na unidade do painel (envasado em unidade, src/tipoprod.js), a
 * situação (tem / pouco / acabou, a mesma das ⭐ Sugestões) e o preço de venda do cadastro (nunca custo). A procura do nome na
 * mensagem é feita na tela (public/js/achaprod.js): o texto da conversa não vem para o servidor.
 * Produto zerado só entra se teve compra no último ano (o que sumiu da loja não vira "acabou").
 */
const TP = require('./tipoprod');
const RSV = require('./reservas');
const SUG = require('./sugestoes');

const ANO_MS = 365 * 864e5;

/** preço de venda: unidade → o do próprio código; granel → o do pacote de 100 g (código da matéria-prima + dígito do tamanho) */
function precoDe(it, porCod, tabItens) {
  const t = porCod.get(String(it.cod));
  if (!TP.ehKg(it.un)) return t && t.preco > 0 ? { valor: t.preco, por: 'un' } : null;
  const cem = tabItens.find((x) => String(x.cod).startsWith(String(it.cod)) && String(x.cod).length <= String(it.cod).length + 2 && /\b100\s*G\b/i.test(x.desc || '') && x.preco > 0);
  return cem ? { valor: cem.preco, por: '100g' } : null;
}

/** → { em, itens: [{ cod, desc, grupo, tipo, un: 'kg'|'un', qtd, situacao, reservado, preco: { valor, por } | null }] } */
function montar({ estoque, tabela, reservas, grupos, compras, agora = Date.now() }) {
  const tabItens = (tabela && tabela.itens) || [];
  const porCod = new Map(tabItens.map((x) => [String(x.cod), x]));
  const ent = (compras && compras.itens) || {};
  const corte = new Date(agora - ANO_MS).toISOString().slice(0, 10);
  const itens = [];
  for (const it of (estoque && estoque.itens) || []) {
    if (!it || !it.desc) continue;
    const cod = String(it.cod);
    const livre = RSV.livre(it.qtd, reservas, cod);
    const comprou = (ent[cod] || []).some((c) => String(c[0] || '') >= corte);
    if (!(livre > 0) && !comprou) continue;
    const kg = TP.ehKg(it.un);
    const r = reservas && reservas.porCod && reservas.porCod[cod];
    itens.push({ cod, desc: String(it.desc).trim(), grupo: (grupos && grupos.get(cod)) || '', tipo: TP.de(it), un: kg ? 'kg' : 'un',
      qtd: kg ? Math.round(livre * 1000) / 1000 : Math.round(livre), situacao: SUG.situacao({ qtd: livre, un: it.un }),
      reservado: r ? Number(r.qtd) || 0 : 0, preco: precoDe(it, porCod, tabItens) });
  }
  return { em: (estoque && estoque.em) || null, itens };
}

module.exports = { montar, precoDe };
