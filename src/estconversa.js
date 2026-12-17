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

/** nome sem acento, caixa e pontuação ("Mug Harmony Tahiti." = "MUG HARMONY TAHITI") */
const ESQ = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** código sem a letra do fim e sem caixa ("65372C" = "65372" = "65372c") */
const codBase = (c) => String(c ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/(\d)[A-Z]+$/, '$1');
/**
 * EST-CONV-17 (17/12/2026: as mugs saíam sem preço): no AppNext o mesmo produto aparece com o código "65372C" na tabela de preços
 * e "65372" no estoque (ou o contrário). O preço da tabela é procurado pelo código exato; se não acha, pelo código sem a letra
 * do fim e, por último, pelo nome — só quando dá um preço só (nunca chuta entre dois preços diferentes)
 */
function indiceTabela(tabItens) {
  const add = (m, k, x) => { if (!k) return; const l = m.get(k) || m.set(k, []).get(k); l.push(x); };
  const porBase = new Map(), porNome = new Map();
  for (const x of tabItens) { if (!(x.preco > 0)) continue; add(porBase, codBase(x.cod), x); add(porNome, ESQ(x.desc), x); }
  const unico = (l) => (l && l.length && l.every((x) => x.preco === l[0].preco) ? l[0] : null);
  return (it) => unico(porBase.get(codBase(it.cod))) || unico(porNome.get(ESQ(it.desc)));
}
/** preço de venda: unidade → o do próprio código; granel → o do pacote de 100 g (código da matéria-prima + dígito do tamanho) */
function precoDe(it, porCod, tabItens, precoVenda, parecido) {
  const t = porCod.get(String(it.cod));
  if (!TP.ehKg(it.un)) {
    const tp = t && t.preco > 0 ? t : parecido ? parecido(it) : null;
    if (tp) return { valor: tp.preco, por: 'un' };
    // EST-CONV-16: sem preço na tabela do AppNext, o da última venda (preço cheio da unidade, últimos 90 dias)
    const v = precoVenda && precoVenda.get(String(it.cod));
    return v > 0 ? { valor: v, por: 'un', daVenda: true } : null;
  }
  const cem = tabItens.find((x) => String(x.cod).startsWith(String(it.cod)) && String(x.cod).length <= String(it.cod).length + 2 && /\b100\s*G\b/i.test(x.desc || '') && x.preco > 0);
  return cem ? { valor: cem.preco, por: '100g' } : null;
}

/**
 * EST-CONV-06 (pedido do dono, 14/12/2026): os pacotes do chá a granel na tabela de preços (o código do chá + 1 ou 2 dígitos,
 * "… 50G", "… 1KG") → [{ g, valor }] em ordem de tamanho, um por tamanho; envasado → []
 */
function tamanhosDe(it, tabItens) {
  if (!TP.ehKg(it.un)) return [];
  const cod = String(it.cod), por = new Map();
  for (const x of tabItens) {
    const c = String(x.cod);
    if (!c.startsWith(cod) || c.length > cod.length + 2 || !(x.preco > 0)) continue;
    const m = String(x.desc || '').match(/\b(\d{2,4})\s*G\b|\b(1)\s*KG\b/i);
    if (!m) continue;
    const g = m[2] ? 1000 : Number(m[1]);
    if (g >= 20 && g <= 1000 && !por.has(g)) por.set(g, x.preco);
  }
  return [...por].sort((a, b) => a[0] - b[0]).map(([g, valor]) => ({ g, valor }));
}

/**
 * → { em, itens: [{ cod, desc, grupo, tipo, un: 'kg'|'un', qtd, situacao, reservado, preco: { valor, por } | null,
 *     nome?, ing?, funcs? }] } — nome, ingredientes e funcionalidades (nomes) dos chás vêm da ficha do site e das marcações do
 * catálogo (`chas` = todosChas do catálogo, `funcs` = a lista da loja), para achar "chás com camomila" e "para dormir"
 */
function montar({ estoque, tabela, reservas, grupos, compras, chas = [], funcs = [], precoVenda = null, agora = Date.now() }) {
  const nomeFunc = new Map((funcs || []).map((f) => [f.id, f.nome]));
  const chaDe = new Map((chas || []).map((c) => [String(c.cod), c]));
  const tabItens = (tabela && tabela.itens) || [];
  const porCod = new Map(tabItens.map((x) => [String(x.cod), x]));
  const parecido = indiceTabela(tabItens);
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
      reservado: r ? Number(r.qtd) || 0 : 0, preco: precoDe(it, porCod, tabItens, precoVenda, parecido), tamanhos: tamanhosDe(it, tabItens), ...doCatalogo(chaDe.get(cod), nomeFunc) });
  }
  return { em: (estoque && estoque.em) || null, itens };
}

/** o que o catálogo sabe do chá: o nome bonito, a ficha do site (sobre, ingredientes, benefícios, preparo; curtos) e as funcionalidades (nomes) */
function doCatalogo(c, nomeFunc) {
  if (!c) return {};
  const f = c.ficha || {};
  const curto = (v) => (v ? String(v).replace(/\s+/g, ' ').trim().slice(0, 400) : '');
  const ing = curto(f.ingredientes);
  const fs = (c.funcs || []).map((x) => nomeFunc.get(x)).filter(Boolean);
  // EST-CONV-07: o resto da ficha do site, para o vendedor mandar a descrição na resposta
  const sobre = curto(f.descricao), ben = curto(f.beneficios), prep = curto(f.preparo);
  return { ...(c.nome ? { nome: String(c.nome) } : {}), ...(ing ? { ing } : {}), ...(fs.length ? { funcs: fs } : {}), ...(sobre ? { sobre } : {}), ...(ben ? { ben } : {}), ...(prep ? { prep } : {}) };
}

/** EST-CONV-16: o preço cheio da unidade na venda mais recente de cada código (vendas dos últimos 90 dias; prêmio a R$ 0,01 fora) */
function precoDasVendas(vendas) {
  const m = new Map(), quando = new Map();
  for (const v of vendas || []) {
    const cod = v && v.cod != null ? String(v.cod) : '';
    const vu = Number(v && v.vu);
    if (!cod || !(vu >= 1) || !(Number(v.qtd) > 0)) continue;
    const d = String(v.data || '');
    if (!quando.has(cod) || d >= quando.get(cod)) { quando.set(cod, d); m.set(cod, Math.round(vu * 100) / 100); }
  }
  return m;
}

module.exports = { montar, precoDe, tamanhosDe, precoDasVendas };
