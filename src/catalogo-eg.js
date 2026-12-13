'use strict';
/**
 * Espaço Gourmet no catálogo online (CAT-18, pedido do dono de 13/12/2026; mockup aprovado).
 * A aba "☕ Espaço Gourmet" da página pública mostra, COM PREÇO (só aqui: é o preço de venda do cadastro, nunca custo):
 *  - os chás que a equipe marcou "☕ EG" — não dependem do estoque (o chá do EG sai da lata da loja, a venda é genérica);
 *    cada um com o preço da xícara e do take away, que são dois itens genéricos do AppNext escolhidos na tela;
 *  - os outros itens do EG (grupos ESPAÇO GOURMET / TEA ROOM do cadastro de produtos do AppNext, src/tabela.js), só os
 *    marcados "Disponível" (item novo começa desligado: decisão do dono), separados em Bebidas e Para comer pela coluna
 *    "Aparece em" (o painel sugere pelo nome e a equipe corrige);
 *  - os complementos ("Aparece em" = Complemento, mockup aprovado pelo dono em 13/12/2026: Adicional de Leite, mel…):
 *    não ficam soltos na lista, aparecem dentro de cada chá servido ("+ Adicional de Leite R$ 3,90").
 * Guardado por loja em dados/<loja>/catalogo-eg.json: { xicara, take, disp: { cod: true }, secao: { cod: 'beb'|'com'|'comp' }, chas: [cod] }.
 */
const fs = require('fs');
const path = require('path');
const C = require('./config');

const GRUPO_EG = /GOURMET|TEA\s*ROOM/i;
const TAXA = /\bTAXA\b/i;
// \b não serve depois de letra acentuada (Á não é "letra" para a expressão): fim de palavra = sem letra depois
const FIM = '(?![A-Za-zÀ-ÿ])';
const BEBIDA = new RegExp('LATTE|\\bCH[AÁ]' + FIM + '|SUCO|[AÁ]GUA|CAF[EÉ]|BULE|REFRI|SODA|CAPPU|CAPUC|CHOCOLATE QUENTE|\\bICE\\b|GELAD|LIMONADA|KOMBUCHA|LEITE|BEBIDA|ESPRESSO|EXPRESSO|MOCHA|FRAPP|SHAKE|SMOOTH|T[OÔ]NICA|DRINK|XAROPE|INFUS', 'i');
const XICARA = /X[IÍ]CARA/i, TAKE = /TAKE/i;
const SECOES = { beb: 'Bebidas', com: 'Para comer' };
/** "Aparece em" da tela: as seções da lista e o complemento (que vai dentro de cada chá) */
const APARECE = { ...SECOES, comp: 'Complemento' };
const COMPLEMENTO = /^(ADICIONAL|EXTRA|ACR[EÉ]SCIMO)(?![A-Za-zÀ-ÿ])/i;
const MAX_CHAS = 200;

const nomeItem = (desc) => require('./catalogo').nomeBonito(desc);
/** itens do EG no cadastro do AppNext (com preço), sem taxa: [{ cod, nome, grupo, preco }] em ordem de nome */
function itensEg(tabela) {
  const out = [];
  for (const i of (tabela && tabela.itens) || []) {
    if (!GRUPO_EG.test(String(i.grupo || '')) || TAXA.test(String(i.desc || '')) || !(i.preco > 0.011)) continue;
    out.push({ cod: String(i.cod), nome: nomeItem(i.desc), grupo: String(i.grupo || ''), preco: Math.round(i.preco * 100) / 100 });
  }
  return out.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
/** sugestão do item da xícara e do take away: pelo nome (XÍCARA / TAKE) e, sem isso, um chá do grupo "Xícara EG" / "Take Aways" */
function sugerir(itens, re) {
  return (itens.find((i) => re.test(i.nome)) || itens.find((i) => re.test(i.grupo) && new RegExp('\\bch[aá]' + FIM, 'i').test(i.nome)) || {}).cod || null;
}
// comida primeiro ("Bolo de chá verde" é de comer)
const COMIDA = /BOLO|P[AÃ]O|TORTA|COOKIE|BISCOIT|SCONE|CROISSANT|SALGAD|SANDU|QUICHE|BRIGADEIRO|MUFFIN|TORRADA|TOAST|WAFFLE|PANQUECA|MACARON|BROWNIE|CUPCAKE|FATIA|POR[CÇ][AÃ]O/i;
const secaoSugerida = (i) => (COMPLEMENTO.test(i.nome) ? 'comp' : !COMIDA.test(i.nome) && BEBIDA.test(i.nome) ? 'beb' : 'com');

const arq = (id) => path.join(C.pastaLoja(id), 'catalogo-eg.json');
function ler(id) {
  let j = null;
  try { j = JSON.parse(fs.readFileSync(arq(id), 'utf8')); } catch { /* ainda não existe */ }
  const o = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  return { xicara: j && typeof j.xicara === 'string' ? j.xicara : null, take: j && typeof j.take === 'string' ? j.take : null,
    escolheu: !!(j && j.escolheu), disp: o(j && j.disp), secao: o(j && j.secao), chas: Array.isArray(j && j.chas) ? j.chas.filter((x) => typeof x === 'string') : [] };
}
function gravar(id, d) {
  fs.mkdirSync(path.dirname(arq(id)), { recursive: true });
  C.gravarAtomico(arq(id), JSON.stringify(d), 0o640);
}

/** a configuração com a sugestão aplicada: xícara e take away (o escolhido ou o sugerido), seção de cada item */
function resolver(cfg, itens) {
  const tem = new Set(itens.map((i) => i.cod));
  const xicara = cfg.escolheu ? (tem.has(cfg.xicara) ? cfg.xicara : null) : sugerir(itens, XICARA);
  const take = cfg.escolheu ? (tem.has(cfg.take) ? cfg.take : null) : sugerir(itens, TAKE);
  const preco = (cod) => (itens.find((i) => i.cod === cod) || {}).preco || null;
  const lista = itens.filter((i) => i.cod !== xicara && i.cod !== take).map((i) => ({
    ...i, secao: Object.hasOwn(APARECE, String(cfg.secao[i.cod])) ? cfg.secao[i.cod] : secaoSugerida(i), secaoAuto: !cfg.secao[i.cod], disp: cfg.disp[i.cod] === true,
  }));
  return { xicara, take, precoXicara: preco(xicara), precoTake: preco(take), itens: lista, chas: new Set(cfg.chas) };
}

/**
 * o que a página pública recebe da aba (CAT-18): só nome, preço e o que o catálogo já mostra dos chás
 * chasEg: os chás marcados (montados como no catálogo, com ou sem estoque); r: resolver(...)
 */
function paraPublico(r, chasEg, cfgCat, lista) {
  const nomes = new Map((lista || []).map((f) => [f.id, f.nome]));
  const chas = chasEg.filter((c) => c.foto || cfgCat.semFoto).map((c) => ({
    nome: c.nome, tipo: c.tipo, eg: true, funcs: c.funcs.map((f) => nomes.get(f)).filter(Boolean), foto: c.foto || null, ultimas: false,
    ficha: c.ficha ? Object.fromEntries(['descricao', 'beneficios', 'ingredientes', 'preparo'].filter((k) => c.ficha[k]).map((k) => [k, String(c.ficha[k])])) : null,
  }));
  const it = (s) => r.itens.filter((i) => i.disp && i.secao === s).map((i) => ({ nome: i.nome, preco: i.preco }));
  return { chas, xicara: r.precoXicara, take: r.precoTake, comps: it('comp'), secoes: Object.entries(SECOES).map(([k, nome]) => ({ nome, itens: it(k) })).filter((s) => s.itens.length) };
}
const vazio = (eg) => !eg || (!eg.chas.length && !eg.secoes.length);
/** busca na aba: os chás pela busca do catálogo, os itens pelo nome */
function buscarEg(eg, q, buscar) {
  if (!eg || !String(q || '').trim()) return eg;
  return { ...eg, chas: buscar(eg.chas, q), secoes: eg.secoes.map((s) => ({ ...s, itens: buscar(s.itens.map((i) => ({ ...i, funcs: [], tipo: s.nome })), q).map(({ nome, preco }) => ({ nome, preco })) })).filter((s) => s.itens.length) };
}
/** nome que vai na lista da cliente (e na mensagem do WhatsApp) para um chá servido no EG */
const nomePedidoCha = (nome) => `${nome} (Espaço Gourmet)`;
/**
 * CAT-19 (mockup aprovado pelo dono em 13/12/2026): o que a cliente marcou na janela de cada chá do Espaço Gourmet
 * (servir na xícara ou take away e os complementos), conferido contra a aba de agora. Devolve Map(nome na lista → texto
 * que vai depois do nome na mensagem: "na xícara, com Adicional de Leite"). Nunca preço.
 */
function detalhePedido(eg, ops) {
  const out = new Map();
  if (vazio(eg) || !Array.isArray(ops)) return out;
  const chas = new Set(eg.chas.map((c) => nomePedidoCha(c.nome))), comps = (eg.comps || []).map((i) => i.nome);
  const por = new Map();
  for (const o of ops) {
    const k = o.indexOf(')|') + 1; // o nome do chá termina em "(Espaço Gourmet)"
    if (k < 1) continue;
    const cha = o.slice(0, k), v = o.slice(k + 1);
    if (!chas.has(cha)) continue;
    if (!por.has(cha)) por.set(cha, { serv: null, comps: [] });
    const d = por.get(cha);
    if (v === 'x' && eg.xicara) d.serv = 'na xícara';
    else if (v === 't' && eg.take) d.serv = 'take away';
    else if (v[0] === '+' && comps.includes(v.slice(1)) && !d.comps.includes(v.slice(1))) d.comps.push(v.slice(1));
  }
  const juntar = (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1]);
  for (const [cha, d] of por) {
    const txt = [d.serv, d.comps.length ? 'com ' + juntar(d.comps) : ''].filter(Boolean).join(', ');
    if (txt) out.set(cha, txt);
  }
  return out;
}
/** todos os nomes que a cliente pode escolher na aba */
const nomesPedido = (eg) => (vazio(eg) ? [] : [...eg.chas.map((c) => nomePedidoCha(c.nome)), ...eg.secoes.flatMap((s) => s.itens.map((i) => i.nome))]);

/**
 * mudança vinda da tela (uma de cada vez): { xicara | take: cod|'' } · { disp: { cod, on } } · { secao: { cod, v: 'beb'|'com'|'comp'|null } } · { cha: { cod, on } }
 * itens: itensEg(...); chasLoja: códigos dos chás da loja (com ou sem estoque)
 */
function alterar(id, b, itens, chasLoja) {
  const d = ler(id);
  const tem = new Set(itens.map((i) => i.cod));
  const codOk = (c) => typeof c === 'string' && /^[\w.-]{1,30}$/.test(c);
  let o = null;
  if (b.xicara !== undefined || b.take !== undefined) {
    // a primeira escolha grava também a outra (a sugestão de agora), para a tela não mudar sozinha depois
    const r = resolver(d, itens);
    for (const k of ['xicara', 'take']) {
      if (b[k] === undefined) { d[k] = r[k]; continue; }
      if (b[k] !== '' && b[k] !== null && !tem.has(String(b[k]))) throw new Error('Item do Espaço Gourmet não encontrado no cadastro.');
      d[k] = b[k] ? String(b[k]) : null;
    }
    d.escolheu = true; o = { xicara: d.xicara, take: d.take };
  } else if (b.disp) {
    if (!codOk(b.disp.cod) || !tem.has(b.disp.cod)) throw new Error('Item do Espaço Gourmet não encontrado no cadastro.');
    if (b.disp.on === true) d.disp[b.disp.cod] = true; else delete d.disp[b.disp.cod];
    o = { cod: b.disp.cod, disp: b.disp.on === true };
  } else if (b.secao) {
    if (!codOk(b.secao.cod) || !tem.has(b.secao.cod)) throw new Error('Item do Espaço Gourmet não encontrado no cadastro.');
    if (b.secao.v == null) delete d.secao[b.secao.cod];
    else if (typeof b.secao.v === 'string' && Object.hasOwn(APARECE, b.secao.v)) d.secao[b.secao.cod] = b.secao.v;
    else throw new Error('Escolha Bebidas, Para comer ou Complemento.');
    o = { cod: b.secao.cod, secao: b.secao.v || null };
  } else if (b.cha) {
    if (!codOk(b.cha.cod)) throw new Error('Chá inválido.');
    const s = new Set(d.chas);
    if (b.cha.on === true) {
      if (!chasLoja.has(b.cha.cod)) throw new Error('Chá não encontrado no estoque da loja.');
      if (s.size >= MAX_CHAS) throw new Error(`O Espaço Gourmet já tem ${MAX_CHAS} chás.`);
      s.add(b.cha.cod);
    } else s.delete(b.cha.cod);
    d.chas = [...s]; o = { cod: b.cha.cod, eg: b.cha.on === true };
  } else throw new Error('Nada para mudar.');
  gravar(id, d);
  return o;
}

module.exports = { GRUPO_EG, SECOES, APARECE, itensEg, sugerir, secaoSugerida, ler, resolver, paraPublico, vazio, buscarEg, nomePedidoCha, nomesPedido, detalhePedido, alterar, XICARA, TAKE };
