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
 *    não ficam soltos na lista, aparecem dentro de cada chá servido ("+ Adicional de Leite R$ 3,90");
 *  - os bules ("Aparece em" = Bule, mockup aprovado pelo dono em 13/12/2026): uma forma de servir, como a xícara e o take
 *    away, só nos chás do tipo escolhido na tela (Bule Infusão → as infusões; "Todos os chás" → todos);
 *  - foto e descrição das comidas e bebidas (CAT-20): o AppNext não tem, então a equipe põe na tela (a foto fica no painel
 *    da loja, em dados/<loja>/catalogo-eg-fotos/, e a página pública mostra pelo próprio endereço do catálogo).
 * Guardado por loja em dados/<loja>/catalogo-eg.json: { xicara, take, disp: { cod: true }, secao: { cod: 'beb'|'com'|'bule'|'comp' },
 *   tipoBule: { cod: '<tipo>'|'*' }, desc: { cod: texto }, fotos: { cod: { ext, v } }, chas: [cod],
 *   precos: [{ id, nome, xicara, take }], precoCha: { cod: id } }.
 *  - preços especiais (CAT-22, mockup aprovado pelo dono em 15/12/2026): a Seleção Especial e o Matcha têm xícara e take
 *    away próprios no AppNext. "+ Outro preço" cria um grupo com nome e os dois itens (sugeridos pelo nome do grupo); cada
 *    chá servido fica no preço de "Todos os chás" ou de um grupo (os chás com o nome do grupo entram sozinhos ao criar).
 *    Item do grupo sem escolha usa o de "Todos os chás".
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
const APARECE = { ...SECOES, bule: 'Bule', comp: 'Complemento' };
const COMPLEMENTO = /^(ADICIONAL|EXTRA|ACR[EÉ]SCIMO)(?![A-Za-zÀ-ÿ])/i;
const BULE = /^BULE(?![A-Za-zÀ-ÿ])/i;
const MAX_PRECOS = 10; // grupos de preço especial (CAT-22)
const MAX_CHAS = 200, MAX_DESC = 160, MAX_QTD = 10, FOTO_MAX = 2 * 1024 * 1024;
const TODOS = '*'; // bule que aparece em todos os chás
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
/** tipo de chá sugerido para o bule pelo nome ("BULE INFUSÃO" → Infusão; "BULE PARA 2 PESSOAS" → todos os chás) */
// raiz da palavra sem plural ("INFUSÕES" e "INFUSÃO" → "INFUSAO")
const raizes = (s) => semAcento(s).split(/[^A-Z0-9]+/).filter(Boolean).map((w) => w.replace(/OES$/, 'AO').replace(/S$/, ''));
function tipoSugerido(nome, tipos) {
  const n = new Set(raizes(nome));
  const t = (tipos || []).find((x) => { const k = raizes(x).filter((w) => w !== 'CHA'); return k.length > 0 && k.every((w) => w.length > 2 && n.has(w)); });
  return t || TODOS;
}
const tipoCasa = (tipoBule, tipoCha) => tipoBule === TODOS || raizes(tipoBule).join(' ') === raizes(tipoCha).join(' ');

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
const secaoSugerida = (i) => (COMPLEMENTO.test(i.nome) ? 'comp' : BULE.test(i.nome) ? 'bule' : !COMIDA.test(i.nome) && BEBIDA.test(i.nome) ? 'beb' : 'com');

const arq = (id) => path.join(C.pastaLoja(id), 'catalogo-eg.json');
function ler(id) {
  let j = null;
  try { j = JSON.parse(fs.readFileSync(arq(id), 'utf8')); } catch { /* ainda não existe */ }
  const o = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  return { xicara: j && typeof j.xicara === 'string' ? j.xicara : null, take: j && typeof j.take === 'string' ? j.take : null,
    escolheu: !!(j && j.escolheu), disp: o(j && j.disp), secao: o(j && j.secao),
    tipoBule: o(j && j.tipoBule), desc: o(j && j.desc), fotos: o(j && j.fotos), chas: Array.isArray(j && j.chas) ? j.chas.filter((x) => typeof x === 'string') : [],
    precos: Array.isArray(j && j.precos) ? j.precos.filter((g) => g && typeof g.id === 'string' && typeof g.nome === 'string') : [], precoCha: o(j && j.precoCha) };
}
function gravar(id, d) {
  fs.mkdirSync(path.dirname(arq(id)), { recursive: true });
  C.gravarAtomico(arq(id), JSON.stringify(d), 0o640);
}

/** a configuração com a sugestão aplicada: xícara e take away (o escolhido ou o sugerido), seção de cada item */
function resolver(cfg, itens, tipos = []) {
  const tem = new Set(itens.map((i) => i.cod));
  const xicara = cfg.escolheu ? (tem.has(cfg.xicara) ? cfg.xicara : null) : sugerir(itens, XICARA);
  const take = cfg.escolheu ? (tem.has(cfg.take) ? cfg.take : null) : sugerir(itens, TAKE);
  const preco = (cod) => (itens.find((i) => i.cod === cod) || {}).preco || null;
  const tb = cfg.tipoBule || {}, ds = cfg.desc || {}, fts = cfg.fotos || {};
  // CAT-22: os grupos de preço especial; os itens deles (e os de "Todos os chás") não aparecem soltos na lista
  const grupos = (cfg.precos || []).map((g) => {
    const x = tem.has(g.xicara) ? g.xicara : null, t = tem.has(g.take) ? g.take : null;
    return { id: g.id, nome: g.nome, xicara: x, take: t, precoXicara: preco(x), precoTake: preco(t) };
  });
  const usados = new Set([xicara, take, ...grupos.flatMap((g) => [g.xicara, g.take])].filter(Boolean));
  const ids = new Set(grupos.map((g) => g.id));
  const precoCha = Object.fromEntries(Object.entries(cfg.precoCha || {}).filter(([, id]) => ids.has(id)));
  const lista = itens.filter((i) => !usados.has(i.cod)).map((i) => ({
    ...i, secao: Object.hasOwn(APARECE, String(cfg.secao[i.cod])) ? cfg.secao[i.cod] : secaoSugerida(i), secaoAuto: !cfg.secao[i.cod], disp: cfg.disp[i.cod] === true,
    tipo: typeof tb[i.cod] === 'string' ? tb[i.cod] : tipoSugerido(i.nome, tipos), tipoAuto: typeof tb[i.cod] !== 'string',
    desc: typeof ds[i.cod] === 'string' ? ds[i.cod] : '', foto: fotoOk(fts[i.cod]) ? fts[i.cod] : null,
  }));
  return { xicara, take, precoXicara: preco(xicara), precoTake: preco(take), itens: lista, chas: new Set(cfg.chas), grupos, precoCha };
}
/** CAT-22: o preço da xícara e do take away de um chá servido (o do grupo dele; item do grupo sem escolha usa o de "Todos os chás") */
function precoDoCha(r, cod) {
  const g = (r.grupos || []).find((x) => x.id === (r.precoCha || {})[cod]);
  return { xicara: (g && g.precoXicara) || r.precoXicara || null, take: (g && g.precoTake) || r.precoTake || null };
}
/** CAT-22: o nome do chá na aba do Espaço Gourmet sem o peso do pacote ("Matcha Original - 30 gr" → "Matcha Original") */
const semPeso = (nome) => String(nome || '').replace(/\s*[-–]?\s*\d+(?:[.,]\d+)?\s*(?:g|gr|grs|gramas|kg)\.?\s*$/i, '').trim() || String(nome || '');
/** CAT-22: o grupo sugerido pelo nome: os chás e os itens que têm todas as palavras do nome do grupo (sem acento) */
const casaNome = (grupo, nome) => { const k = raizes(grupo).filter((w) => w.length > 2); const n = new Set(raizes(nome)); return k.length > 0 && k.every((w) => n.has(w)); };
function sugerirGrupo(nome, itens) {
  const doGrupo = itens.filter((i) => casaNome(nome, i.nome));
  return { xicara: (doGrupo.find((i) => XICARA.test(i.nome)) || {}).cod || null, take: (doGrupo.find((i) => TAKE.test(i.nome)) || {}).cod || null };
}

/**
 * o que a página pública recebe da aba (CAT-18): só nome, preço e o que o catálogo já mostra dos chás
 * chasEg: os chás marcados (montados como no catálogo, com ou sem estoque); r: resolver(...)
 */
function paraPublico(r, chasEg, cfgCat, lista, fotoDe = () => null) {
  const nomes = new Map((lista || []).map((f) => [f.id, f.nome]));
  const disp = (s) => r.itens.filter((i) => i.disp && i.secao === s);
  const bules = disp('bule');
  const chas = chasEg.filter((c) => c.foto || cfgCat.semFoto).map((c) => ({
    nome: semPeso(c.nome), ...precoDoCha(r, c.cod), tipo: c.tipo, eg: true, funcs: c.funcs.map((f) => nomes.get(f)).filter(Boolean), foto: c.foto || null, fotos: c.foto ? (c.fotos && c.fotos.length ? c.fotos : [c.foto]).slice(0, 4) : [], ultimas: false,
    ficha: c.ficha ? Object.fromEntries(['descricao', 'beneficios', 'ingredientes', 'preparo'].filter((k) => c.ficha[k]).map((k) => [k, String(c.ficha[k])])) : null,
    bules: bules.filter((b) => tipoCasa(b.tipo, c.tipo)).map((b) => ({ nome: b.nome, preco: b.preco })),
  }));
  const it = (s) => disp(s).map((i) => ({ nome: i.nome, preco: i.preco, desc: i.desc || '', foto: i.foto ? fotoDe(i.cod, i.foto) : null }));
  return { chas, xicara: r.precoXicara, take: r.precoTake, comps: it('comp').map(({ nome, preco }) => ({ nome, preco })), secoes: Object.entries(SECOES).map(([k, nome]) => ({ nome, itens: it(k) })).filter((s) => s.itens.length) };
}
const fotoOk = (f) => !!(f && typeof f === 'object' && /^(jpg|png|webp)$/.test(f.ext) && Number.isFinite(f.v));
const vazio = (eg) => !eg || (!eg.chas.length && !eg.secoes.length);
/** busca na aba: os chás pela busca do catálogo, os itens pelo nome */
function buscarEg(eg, q, buscar) {
  if (!eg || !String(q || '').trim()) return eg;
  return { ...eg, chas: buscar(eg.chas, q), secoes: eg.secoes.map((s) => ({ ...s, itens: buscar(s.itens.map((i) => ({ ...i, funcs: [], tipo: s.nome, ficha: i.desc ? { ingredientes: i.desc } : null })), q).map(({ nome, preco, desc, foto }) => ({ nome, preco, desc, foto })) })).filter((s) => s.itens.length) };
}
/** nome que vai na lista da cliente (e na mensagem do WhatsApp) para um chá servido no EG */
const nomePedidoCha = (nome) => `${nome} (Espaço Gourmet)`;
/**
 * CAT-19/20 (mockups aprovados pelo dono em 13/12/2026): quantos de cada opção a cliente escolheu na janela de cada chá
 * do Espaço Gourmet (na xícara, take away, cada bule do tipo do chá, cada complemento) e de cada comida ou bebida,
 * conferido contra a aba de agora. ops: ["<nome na lista>|<opção>|<quantidade>"], opção = x | t | b:<bule> | +<complemento>
 * (chá) ou q (comida e bebida). Devolve Map(nome na lista → texto da mensagem: "2 na xícara, 1 Bule Infusão, 1 Adicional
 * de Leite" / "3"). Nunca preço.
 */
function detalhePedido(eg, ops) {
  const out = new Map();
  if (vazio(eg) || !Array.isArray(ops)) return out;
  const chas = new Map(eg.chas.map((c) => [nomePedidoCha(c.nome), c])), comps = (eg.comps || []).map((i) => i.nome);
  const itens = new Set(eg.secoes.flatMap((s) => s.itens.map((i) => i.nome)));
  const por = new Map();
  for (const o of ops) {
    const j = o.lastIndexOf('|'), i = o.lastIndexOf('|', j - 1);
    if (i < 1) continue;
    const nome = o.slice(0, i), v = o.slice(i + 1, j), n = Number(o.slice(j + 1));
    if (!Number.isInteger(n) || n < 1 || n > MAX_QTD) continue;
    const c = chas.get(nome);
    const px = c && c.xicara !== undefined ? c.xicara : eg.xicara, pt = c && c.take !== undefined ? c.take : eg.take;
    const ok = c ? (v === 'x' && px) || (v === 't' && pt) || (v.startsWith('b:') && (c.bules || []).some((b) => b.nome === v.slice(2))) || (v[0] === '+' && comps.includes(v.slice(1)))
        || (v === 'q' && !px && !pt && !(c.bules || []).length)
      : v === 'q' && itens.has(nome);
    if (!ok) continue;
    if (!por.has(nome)) por.set(nome, new Map());
    por.get(nome).set(v, n);
  }
  const ordem = (v) => (v === 'x' ? 0 : v === 't' ? 1 : v.startsWith('b:') ? 2 : v === 'q' ? 0 : 3);
  const rot = (v) => (v === 'x' ? 'na xícara' : v === 't' ? 'take away' : v.slice(v.startsWith('b:') ? 2 : 1));
  for (const [nome, m] of por) {
    const l = [...m].sort((a, b) => ordem(a[0]) - ordem(b[0]));
    out.set(nome, l.length === 1 && l[0][0] === 'q' ? String(l[0][1]) : l.map(([v, n]) => `${n} ${rot(v)}`).join(', '));
  }
  return out;
}
/** todos os nomes que a cliente pode escolher na aba */
const nomesPedido = (eg) => (vazio(eg) ? [] : [...eg.chas.map((c) => nomePedidoCha(c.nome)), ...eg.secoes.flatMap((s) => s.itens.map((i) => i.nome))]);

/**
 * mudança vinda da tela (uma de cada vez): { xicara | take: cod|'' } · { disp: { cod, on } } · { secao: { cod, v: 'beb'|'com'|'comp'|null } } · { cha: { cod, on } }
 * itens: itensEg(...); chasLoja: códigos dos chás da loja (com ou sem estoque)
 */
function alterar(id, b, itens, chasLoja, tipos = new Set(), nomesChas = new Map()) {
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
    else throw new Error('Escolha Bebidas, Para comer, Bule ou Complemento.');
    o = { cod: b.secao.cod, secao: b.secao.v || null };
  } else if (b.tipoBule) {
    if (!codOk(b.tipoBule.cod) || !tem.has(b.tipoBule.cod)) throw new Error('Item do Espaço Gourmet não encontrado no cadastro.');
    const v = b.tipoBule.v;
    if (v == null) delete d.tipoBule[b.tipoBule.cod];
    else if (typeof v === 'string' && (v === TODOS || tipos.has(v))) d.tipoBule[b.tipoBule.cod] = v;
    else throw new Error('Escolha um tipo de chá da loja ou "Todos os chás".');
    o = { cod: b.tipoBule.cod, tipoBule: v == null ? null : v };
  } else if (b.desc) {
    if (!codOk(b.desc.cod) || !tem.has(b.desc.cod)) throw new Error('Item do Espaço Gourmet não encontrado no cadastro.');
    if (typeof b.desc.txt !== 'string') throw new Error('Descrição inválida.');
    const t = b.desc.txt.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.length > MAX_DESC) throw new Error(`A descrição pode ter até ${MAX_DESC} letras.`);
    if (t) d.desc[b.desc.cod] = t; else delete d.desc[b.desc.cod];
    o = { cod: b.desc.cod, desc: t.length }; // na auditoria vai só o tamanho
  } else if (b.preco) {
    // CAT-22: grupo de preço especial — criar (com a sugestão pelo nome), renomear, escolher a xícara ou o take away, remover
    const p = b.preco, nomeOk = (n) => { const t = String(n || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim(); if (t.length < 2 || t.length > 30) throw new Error('O nome do preço precisa ter de 2 a 30 letras.'); return t; };
    if (p.novo !== undefined) {
      const nome = nomeOk(p.novo);
      if (d.precos.length >= MAX_PRECOS) throw new Error(`Dá para ter até ${MAX_PRECOS} preços especiais.`);
      if (d.precos.some((g) => g.nome.toLowerCase() === nome.toLowerCase())) throw new Error('Já existe um preço com esse nome.');
      if (!d.escolheu) { const r = resolver(d, itens); d.xicara = r.xicara; d.take = r.take; d.escolheu = true; } // "Todos os chás" não muda sozinho depois
      const gid = 'p' + Date.now().toString(36);
      d.precos.push({ id: gid, nome, ...sugerirGrupo(nome, itens) });
      let n = 0;
      for (const cod of d.chas) if (!d.precoCha[cod] && casaNome(nome, nomesChas.get(cod) || '')) { d.precoCha[cod] = gid; n++; }
      o = { preco: gid, novo: true, chas: n };
    } else {
      const g = d.precos.find((x) => x.id === p.id);
      if (!g) throw new Error('Preço não encontrado.');
      if (p.remover === true) {
        d.precos = d.precos.filter((x) => x !== g);
        for (const [cod, gid] of Object.entries(d.precoCha)) if (gid === g.id) delete d.precoCha[cod];
        o = { preco: g.id, removido: true };
      } else if (p.nome !== undefined) {
        const nome = nomeOk(p.nome);
        if (d.precos.some((x) => x !== g && x.nome.toLowerCase() === nome.toLowerCase())) throw new Error('Já existe um preço com esse nome.');
        g.nome = nome; o = { preco: g.id, nome: true };
      } else {
        for (const k of ['xicara', 'take']) {
          if (p[k] === undefined) continue;
          if (p[k] !== '' && p[k] !== null && !tem.has(String(p[k]))) throw new Error('Item do Espaço Gourmet não encontrado no cadastro.');
          g[k] = p[k] ? String(p[k]) : null;
        }
        o = { preco: g.id, xicara: g.xicara, take: g.take };
      }
    }
  } else if (b.precoCha) {
    if (!codOk(b.precoCha.cod) || !d.chas.includes(b.precoCha.cod)) throw new Error('Chá não está no Espaço Gourmet.');
    const gid = b.precoCha.id;
    if (gid == null || gid === '') delete d.precoCha[b.precoCha.cod];
    else if (d.precos.some((g) => g.id === gid)) d.precoCha[b.precoCha.cod] = gid;
    else throw new Error('Preço não encontrado.');
    o = { cod: b.precoCha.cod, preco: gid || null };
  } else if (b.cha) {
    if (!codOk(b.cha.cod)) throw new Error('Chá inválido.');
    const s = new Set(d.chas);
    if (b.cha.on === true) {
      if (!chasLoja.has(b.cha.cod)) throw new Error('Chá não encontrado no estoque da loja.');
      if (s.size >= MAX_CHAS) throw new Error(`O Espaço Gourmet já tem ${MAX_CHAS} chás.`);
      s.add(b.cha.cod);
    } else { s.delete(b.cha.cod); delete d.precoCha[b.cha.cod]; }
    d.chas = [...s]; o = { cod: b.cha.cod, eg: b.cha.on === true };
  } else throw new Error('Nada para mudar.');
  gravar(id, d);
  return o;
}

// ---------- foto das comidas e bebidas (CAT-20) ----------
const pastaFotos = (id) => path.join(C.pastaLoja(id), 'catalogo-eg-fotos');
const TIPO_FOTO = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
/** o formato pela assinatura do arquivo (nunca pelo nome ou pelo cabeçalho que veio) */
function extDaFoto(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}
/** grava a foto de um item (buf: o arquivo; só JPG, PNG ou WebP até 2 MB); null tira a foto */
function gravarFoto(id, cod, buf, itens) {
  if (typeof cod !== 'string' || !/^[\w.-]{1,30}$/.test(cod) || !itens.some((i) => i.cod === cod)) throw new Error('Item do Espaço Gourmet não encontrado no cadastro.');
  const d = ler(id);
  const apagar = () => { for (const e of Object.keys(TIPO_FOTO)) { try { fs.unlinkSync(path.join(pastaFotos(id), `${cod}.${e}`)); } catch { /* não tinha */ } } };
  if (buf == null) {
    apagar(); delete d.fotos[cod]; gravar(id, d);
    return { cod, foto: false };
  }
  if (!Buffer.isBuffer(buf) || !buf.length) throw new Error('Escolha uma foto.');
  if (buf.length > FOTO_MAX) throw new Error('A foto pode ter até 2 MB.');
  const ext = extDaFoto(buf);
  if (!ext) throw new Error('Use uma foto JPG, PNG ou WebP.');
  apagar();
  fs.mkdirSync(pastaFotos(id), { recursive: true });
  C.gravarAtomico(path.join(pastaFotos(id), `${cod}.${ext}`), buf, 0o640);
  d.fotos[cod] = { ext, v: Date.now() };
  gravar(id, d);
  return { cod, foto: true, bytes: buf.length };
}
/** o arquivo da foto de um item (para a página pública e a tela): { f, tipo } ou null */
function arquivoFoto(id, cod) {
  if (typeof cod !== 'string' || !/^[\w.-]{1,30}$/.test(cod)) return null;
  const f = ler(id).fotos[cod];
  if (!fotoOk(f)) return null;
  const arqF = path.join(pastaFotos(id), `${cod}.${f.ext}`);
  return fs.existsSync(arqF) ? { f: arqF, tipo: TIPO_FOTO[f.ext] } : null;
}

module.exports = { GRUPO_EG, SECOES, APARECE, itensEg, sugerir, secaoSugerida, ler, resolver, paraPublico, vazio, buscarEg, nomePedidoCha, nomesPedido, detalhePedido, alterar, XICARA, TAKE,
  TODOS, MAX_DESC, MAX_QTD, FOTO_MAX, MAX_PRECOS, precoDoCha, semPeso, sugerirGrupo, tipoSugerido, tipoCasa, extDaFoto, gravarFoto, arquivoFoto };
