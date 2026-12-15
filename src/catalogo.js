'use strict';
/**
 * Catálogo online de chás (CAT-01…12, pedido do dono de 12/12/2026; mockup aprovado "Catálogo de chás").
 * A loja manda um link às clientes pelo WhatsApp; a página (sem login) mostra os chás com estoque NAQUELE momento (o último
 * estoque que o coletor trouxe do AppNext), por tipo ou por funcionalidade, com foto, nome, funcionalidades, o selo
 * "Últimas unidades" e a ficha do site. NUNCA preço, quantidade, código, custo, fornecedor: a página pública só recebe o
 * que `paraPublico` devolve (CAT-02).
 *
 *  - Chá = chá a granel e chá envasado (src/tipoprod.js); entra com estoque livre > 0 (saldo − reservado para encomenda,
 *    src/reservas.js, RES-ENC).
 *  - Tipo = o grupo do AppNext (src/estoque.js → grupos), sem "puro"/"aromatizado" (CHÁ VERDE PURO e CHÁ VERDE AROMATIZADO
 *    viram "Chá verde").
 *  - Foto e ficha = as do site da Tea Shop (src/site.js e src/fichas.js), pelo código: no envasado o SKU é o código; no chá a
 *    granel, os pacotes do site têm o código dele + o dígito do tamanho (11124 → 111241…111244) ou "cod.50g".
 *  - Funcionalidade: lista por loja (começa com as 9 de FUNCS_PADRAO, criar e renomear no painel); cada chá fica com a
 *    marcação feita no painel ou, sem ela, com a que os Benefícios do site indicam (`autoFuncs`). Sem nenhuma: "Outros".
 *  - Selo "Últimas unidades" (decisão do dono): chá a granel abaixo de 700 g; envasado com 2 ou menos.
 *  - Link: /catalogo/<código>; o código é uma assinatura da loja com a chave config/catalogo.key (nunca o id da loja);
 *    "Gerar link novo" troca a versão e o link antigo para de funcionar.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./config');

const POUCO_GRANEL_KG = 0.7, POUCO_ENVASADO_UN = 2;
// margem de segurança para entrar no catálogo (CAT-16, decisão do dono de 12/12/2026): chá a granel só acima de 130 g livres e
// envasado e acessório só com 2 unidades ou mais (o estoque do AppNext pode estar um pouco à frente do que tem na loja)
const MIN_GRANEL_KG = 0.13, MIN_ACESS_UN = 2, MIN_ENVASADO_UN = 2;
const FUNCS_PADRAO = [
  { id: 'relaxar', nome: 'Relaxar' }, { id: 'sono', nome: 'Sono' }, { id: 'digestao', nome: 'Digestão' }, { id: 'energia', nome: 'Energia' },
  { id: 'foco', nome: 'Foco' }, { id: 'imunidade', nome: 'Imunidade' }, { id: 'detox', nome: 'Detox' }, { id: 'termogenico', nome: 'Termogênico' },
  { id: 'semcafeina', nome: 'Sem cafeína' },
  // pedidas pelo dono em 12/12/2026: entram também na lista de quem já tinha a sua (lerFuncs)
  { id: 'antioxidante', nome: 'Antioxidante' }, { id: 'diuretico', nome: 'Diurético' }, { id: 'depurativo', nome: 'Depurativo' },
];
// palavras dos Benefícios do site que marcam cada funcionalidade da lista inicial (sem acento, minúsculas)
const PALAVRAS = {
  relaxar: /calmant|relax|tranquil|ansiedad|estresse|stress/,
  sono: /\bsono\b|dormir|insonia/,
  digestao: /digest/,
  energia: /energ|disposicao|estimulant/,
  foco: /\bfoco\b|concentra|memoria|cognit/,
  imunidade: /imun|defesas/,
  detox: /detox|desintox|toxina/,
  termogenico: /termog|metabolismo/,
  antioxidante: /antioxid/,
  diuretico: /diuret/,
  depurativo: /depurat/,
};
// ingrediente com cafeína: a infusão que tem um destes não é "Sem cafeína"
const CAFEINA = /\bcha (verde|preto|branco|oolong|vermelho|amarelo)|camellia|matcha|pu ?erh|sencha|\bmate\b|guarana|\bcafe\b|cacau|chocolate|yerba/;
const sem = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** funcionalidades que os Benefícios (e, para "Sem cafeína", o grupo e os ingredientes) do site indicam */
function autoFuncs(ficha, grupo) {
  const out = [];
  const b = sem(ficha && ficha.beneficios);
  if (b) for (const [id, re] of Object.entries(PALAVRAS)) if (re.test(b)) out.push(id);
  const ingr = sem(ficha && ficha.ingredientes);
  if (/INFUS/i.test(String(grupo || '')) && ingr && !CAFEINA.test(ingr)) out.push('semcafeina');
  return out;
}

// ---------- tipo e nome para a cliente ----------
const ORDEM_TIPOS = ['Infusões', 'Chá verde', 'Chá preto', 'Chá branco', 'Chá oolong', 'Chá vermelho', 'Chá amarelo', 'Chás envasados'];
const OUTROS_TIPO = 'Outros chás', OUTROS_FUNC = 'Outros', ACESS_TIPO = 'Acessórios';
// acessórios (CAT-14, pedido do dono de 12/12/2026): o grupo ACESSÓRIOS do AppNext (o mesmo da parte "Acessórios" do Resultado);
// saco, sacola, embalagem e insumo nunca entram
const GRUPO_ACESS = /^ACESS[OÓ]RIOS?$/i;
const NAO_ACESS = /EMBALAG|INSUMO|\bSACO(LA)?S?\b/i;
// o que não é chá mesmo vindo em kg (saco, embalagem, acessório): fica fora do catálogo
const NAO_CHA = /ACESS[OÓ]RI|EMBALAG|INSUMO|UTENS[IÍ]LI|\bSACO(LA)?S?\b/i;
/** grupo do AppNext → tipo do catálogo ("CHÁ VERDE AROMATIZADO" → "Chá verde") */
const SEM_TIPO = /MAT[EÉ]RIA[\s-]*PRIMA|INSUMO/i; // grupo do cadastro do chá a granel no AppNext: não diz o tipo
const NAO_PACOTE = /SACH|TEA\s*MOMENTS|CAIXA|MAT[EÉ]RIA[\s-]*PRIMA/i; // sachê, caixa e lata têm o código do chá mas não são o pacote dele (GRP-06)
function tipoNome(grupo) {
  const g = String(grupo || '').trim().replace(/\s+/g, ' ').replace(/\s+(PUROS?|AROMATIZADOS?)$/i, '');
  if (!g || SEM_TIPO.test(g)) return OUTROS_TIPO;
  if (require('./tipoprod').GRUPO_ENVASADO.test(g)) return 'Chás envasados'; // TEA MOMENTS e FOREST FRIENDLY saem como envasados nas vendas
  const t = g.toLocaleLowerCase('pt-BR');
  return t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1);
}
/** tipo pelo nome do chá ("Chá Branco Fresh Melon" → Chá branco), quando o grupo não diz */
function tipoPeloNome(nome) {
  const t = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const m = /^cha\s+(verde|branco|preto|oolong|vermelho|amarelo)\b/.exec(t);
  if (m) return 'Chá ' + m[1];
  if (/^(infusao|rooibos|tisana)\b/.test(t)) return 'Infusões';
  return null;
}
const ordemTipo = (t) => { const i = ORDEM_TIPOS.indexOf(t); return t === ACESS_TIPO ? 1000 : t === OUTROS_TIPO ? 999 : i < 0 ? 500 : i; };
const PEQ = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'com', 'em', 'a', 'o', 'para']);
/** nome do produto para a cliente: o do site (sem o " - Tea Shop" do fim) ou o do AppNext com só a 1ª letra das palavras maiúscula */
function nomeBonito(desc, nomeSite) {
  const s = String(nomeSite || '').replace(/\s*[-–|]\s*tea\s*shop\s*$/i, '').trim();
  if (s) return s;
  return String(desc || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')
    .split(' ').map((w, i) => (i && PEQ.has(w) ? w : w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1))).join(' ');
}

// ---------- ligação com o site (foto e ficha) ----------
const semZeros = (c) => String(c ?? '').trim().replace(/^0+/, '').toUpperCase();
/** itens da consulta do site (src/site.js: { sku, produto, url, imgs }) → { porCod, porBase } com { handle, nome, imgs } */
function indiceSite(itens) {
  const porCod = new Map(), porBase = new Map();
  for (const x of itens || []) {
    const m = /\/products\/([^/?#]+)/.exec(String(x && x.url || ''));
    const s = semZeros(x && x.sku);
    if (!m || !s) continue;
    const v = { handle: decodeURIComponent(m[1]).toLowerCase(), nome: x.produto || '', imgs: Array.isArray(x.imgs) ? x.imgs : [] };
    const put = (mapa, k) => { const a = mapa.get(k); if (k && (!a || (!a.imgs.length && v.imgs.length))) mapa.set(k, v); };
    put(porCod, s);
    const semLetra = /^(\d{4,})[A-Z]{1,2}$/.exec(s);
    if (semLetra) put(porCod, semLetra[1]);
    // pacote do chá a granel: código + dígito do tamanho (111241) ou "cod.50g"
    if (/\.\d+\s*G$/.test(s)) put(porBase, s.split('.')[0]);
    else if (/^\d{6,}$/.test(s)) put(porBase, s.slice(0, -1));
  }
  return { porCod, porBase };
}
/**
 * grupoDe(cod, granel) a partir do mapa código → grupo do AppNext (ES.grupos). O chá a granel é cadastrado como
 * MATÉRIA PRIMA: o tipo dele vem dos pacotes (código + dígito do tamanho, ou "cod.50g"), o grupo que mais aparece —
 * a mesma ligação de TS.grupoProd (GRP-06); sachê, caixa e Tea Moments não contam (CAT-04).
 */
function grupoDoMapa(grupos) {
  const m = grupos instanceof Map ? grupos : new Map(Object.entries(grupos || {}));
  const porBase = new Map();
  for (const [k, g] of m) {
    const c = semZeros(k);
    const b = /\.\d+\s*G$/.test(c) ? c.split('.')[0] : /^\d{6,}$/.test(c) ? c.slice(0, -1) : null;
    if (!b || !g || NAO_PACOTE.test(g) || NAO_CHA.test(g)) continue;
    const x = porBase.get(b) || porBase.set(b, new Map()).get(b);
    x.set(g, (x.get(g) || 0) + 1);
  }
  return (cod, granel) => {
    const g = m.get(String(cod)) || '';
    if (!granel) return g;
    const x = porBase.get(semZeros(cod));
    if (x && x.size) return [...x].sort((a, b) => b[1] - a[1])[0][0];
    return SEM_TIPO.test(g) ? '' : g;
  };
}
const doSite = (idx, cod, granel) => {
  if (!idx) return null;
  const c = semZeros(cod);
  return granel ? idx.porBase.get(c) || idx.porCod.get(c) || null : idx.porCod.get(c) || null;
};

/**
 * A lista do catálogo (conta pura, CAT-01).
 * estoque: ES.atual (itens com tipoProd); grupoDe(cod) → grupo do AppNext; livreDe(item) → saldo livre;
 * idx: indiceSite(...); fichas: { handle: ficha }; funcs: { lista, marc }.
 * → [{ cod, nome, tipo, funcs: [ids], auto, foto, imgs, ficha, ultimas, granel, acess }] em ordem de nome (acessórios com acess: true;
 *   quem decide se aparecem é a opção da loja, em paraPublico)
 */
function montar({ estoque, grupoDe = () => '', livreDe = (i) => Number(i.qtd) || 0, idx = null, fichas = {}, funcs = null } = {}) {
  const lista = (funcs && funcs.lista) || FUNCS_PADRAO, marc = (funcs && funcs.marc) || {};
  const ids = new Set(lista.map((f) => f.id));
  const out = [];
  for (const it of (estoque && estoque.itens) || []) {
    const cha = it.tipoProd === 'granel' || it.tipoProd === 'envasado';
    const acess = !cha && it.tipoProd == null && GRUPO_ACESS.test(String(grupoDe(String(it.cod), false) || '').trim()) && !NAO_ACESS.test(String(it.desc || ''));
    if (!cha && !acess) continue;
    const livre = Number(livreDe(it)) || 0;
    if (!(livre > 1e-9)) continue;
    if (it.tipoProd === 'granel' && !(livre > MIN_GRANEL_KG + 1e-9)) continue;
    if (acess && livre < MIN_ACESS_UN - 1e-9) continue;
    if (it.tipoProd === 'envasado' && livre < MIN_ENVASADO_UN - 1e-9) continue;
    const cod = String(it.cod), granel = it.tipoProd === 'granel';
    if (acess) {
      const s = doSite(idx, cod, false), manual = Array.isArray(marc[cod]) ? marc[cod] : null;
      out.push({ cod, nome: nomeBonito(it.desc, s && s.nome), tipo: ACESS_TIPO, granel: false, acess: true,
        funcs: (manual || []).filter((f) => ids.has(f)), auto: !manual, foto: (s && s.imgs[0]) || null, fotos: (s && s.imgs.slice(0, MAX_FOTOS)) || [], ficha: (s && fichas[s.handle]) || null, ultimas: livre <= POUCO_ENVASADO_UN });
      continue;
    }
    const c = chaDe(it, { grupoDe, idx, fichas, marc, ids });
    if (!c) continue;
    out.push({ ...c, ultimas: granel ? livre < POUCO_GRANEL_KG : livre <= POUCO_ENVASADO_UN });
  }
  return out.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
/** um chá (granel ou envasado) como o catálogo mostra, sem olhar o estoque; null se não é chá (saco, embalagem…) */
function chaDe(it, { grupoDe, idx, fichas, marc, ids }) {
  if (it.tipoProd !== 'granel' && it.tipoProd !== 'envasado') return null;
  const cod = String(it.cod), granel = it.tipoProd === 'granel', grupo = grupoDe(cod, granel) || '';
  if (NAO_CHA.test(grupo) || NAO_CHA.test(String(it.desc || ''))) return null;
  const s = doSite(idx, cod, granel);
  const ficha = (s && fichas[s.handle]) || null;
  const nome = nomeBonito(it.desc, s && s.nome);
  let tipo = tipoNome(grupo);
  if (tipo === OUTROS_TIPO) tipo = tipoPeloNome(nome) || OUTROS_TIPO;
  const manual = Array.isArray(marc[cod]) ? marc[cod] : null;
  return { cod, nome, tipo, granel, funcs: (manual || autoFuncs(ficha, grupo)).filter((f) => ids.has(f)), auto: !manual, foto: (s && s.imgs[0]) || null, fotos: (s && s.imgs.slice(0, MAX_FOTOS)) || [], ficha, ultimas: false };
}
/**
 * todos os chás da loja (com ou sem estoque), para o Espaço Gourmet (CAT-18): o chá servido no EG não depende do estoque.
 * Um por nome (o granel antes do envasado). → [{ cod, nome, tipo, granel, funcs, auto, foto, ficha, ultimas: false }]
 */
function todosChas({ estoque, grupoDe = () => '', idx = null, fichas = {}, funcs = null, so = null } = {}) {
  const lista = (funcs && funcs.lista) || FUNCS_PADRAO, marc = (funcs && funcs.marc) || {};
  const ids = new Set(lista.map((f) => f.id));
  const porNome = new Map();
  for (const it of (estoque && estoque.itens) || []) {
    if (so && !so.has(String(it.cod))) continue;
    const c = chaDe(it, { grupoDe, idx, fichas, marc, ids });
    if (!c) continue;
    const a = porNome.get(c.nome);
    if (!a || (!a.granel && c.granel)) porNome.set(c.nome, c);
  }
  return [...porNome.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** CAT-21: até 4 fotos do site por produto na janela da foto grande (o mesmo limite da consulta do site) */
const MAX_FOTOS = 4;
/** entra no catálogo da cliente? (foto ou "Produtos sem foto"; acessório só com "Acessórios" ligado) */
const entra = (c, cfg) => (c.foto || cfg.semFoto) && (!c.acess || cfg.acessorios);
/** só o que a cliente pode ver (CAT-02): nome, tipo, funcionalidades (nomes), foto, selo e a ficha; nunca código nem quantidade */
function paraPublico(chas, cfg, lista) {
  const nomes = new Map((lista || FUNCS_PADRAO).map((f) => [f.id, f.nome]));
  return chas.filter((c) => entra(c, cfg)).map((c) => ({
    nome: c.nome, tipo: c.tipo, acess: !!c.acess, funcs: c.funcs.map((f) => nomes.get(f)).filter(Boolean), foto: c.foto || null,
    fotos: c.foto ? (c.fotos && c.fotos.length ? c.fotos : [c.foto]).slice(0, MAX_FOTOS) : [], // CAT-21: as fotos do site para a janela da foto grande
    ultimas: !!(cfg.selo && c.ultimas),
    ficha: c.ficha ? Object.fromEntries(['descricao', 'beneficios', 'ingredientes', 'preparo'].filter((k) => c.ficha[k]).map((k) => [k, String(c.ficha[k])])) : null,
  }));
}
// ---------- busca e chás escolhidos pela cliente (CAT-12/13, pedido do dono de 12/12/2026) ----------
const MAX_BUSCA = 60, MAX_ESCOLHIDOS = 40;
/** busca de um campo só: cada palavra (sem acento, 2+ letras) aparece no nome, no tipo, nas funcionalidades ou nos ingredientes */
function buscar(pub, q) {
  const pals = sem(q).split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
  if (!pals.length) return pub;
  return pub.filter((c) => {
    const t = sem([c.nome, c.tipo, ...(c.funcs || []), c.ficha && c.ficha.ingredientes].filter(Boolean).join(' '));
    return pals.every((w) => t.includes(w));
  });
}
/** o que vem na URL da página pública: busca, chás escolhidos (pelo nome, como a cliente vê), vista e "enviar" */
function lerPedido(query) {
  const qy = query || {};
  const um = (v) => (typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] : '');
  const lista = [].concat(qy.c || []).filter((x) => typeof x === 'string').map((x) => x.trim().slice(0, 120)).filter(Boolean);
  return {
    q: qy.limpar ? '' : um(qy.q).replace(/\s+/g, ' ').trim().slice(0, MAX_BUSCA),
    sel: [...new Set(lista)].slice(0, MAX_ESCOLHIDOS),
    // CAT-19/20: quantos de cada opção a cliente escolheu na janela do Espaço Gourmet ("<nome>|<opção>|<quantidade>",
    // conferido em EG.detalhePedido) e os itens em que ela já tocou "Pronto" (a janela não abre de novo depois da busca)
    ops: [...new Set(Object.keys(qy).filter((k) => /^o\d{0,3}$/.test(k)).flatMap((k) => [].concat(qy[k])).filter((x) => typeof x === 'string' && x.length <= 200))].slice(0, 200),
    prontos: [...new Set([].concat(qy.p || []).filter((x) => typeof x === 'string' && x.length <= 120))].slice(0, MAX_ESCOLHIDOS),
    v: ['func', 'tipo', 'eg'].includes(um(qy.v)) ? um(qy.v) : null,
    enviar: um(qy.acao) === 'enviar',
  };
}
/** mensagem do WhatsApp com os chás escolhidos — só nomes que estão no catálogo agora */
function mensagemPedido(loja, sel, pub, doEg = [], detalhe = null) {
  const ok = new Set([...pub.map((c) => c.nome), ...doEg]);
  const nomes = sel.filter((n) => ok.has(n));
  if (!nomes.length) return null;
  const soCha = nomes.every((n) => { const c = pub.find((x) => x.nome === n); return c ? !c.acess : false; });
  const o = nomes.length === 1 ? (soCha ? 'este chá' : 'este produto') : soCha ? 'estes chás' : 'estes produtos';
  return `Olá! Vi o catálogo da ${loja} e quero ${o}:\n${nomes.map((n) => '• ' + n + (detalhe && detalhe.get(n) ? ': ' + detalhe.get(n) : '')).join('\n')}`;
}
/** grupos da página: por tipo (ordem fixa) e por funcionalidade (ordem da lista, "Outros" no fim) */
function agrupar(pub, lista) {
  const porTipo = new Map();
  for (const c of pub) { if (!porTipo.has(c.tipo)) porTipo.set(c.tipo, []); porTipo.get(c.tipo).push(c); }
  const tipos = [...porTipo].sort((a, b) => ordemTipo(a[0]) - ordemTipo(b[0]) || a[0].localeCompare(b[0], 'pt-BR')).map(([nome, chas]) => ({ nome, chas }));
  const funcs = (lista || FUNCS_PADRAO).map((f) => ({ nome: f.nome, chas: pub.filter((c) => c.funcs.includes(f.nome)) })).filter((g) => g.chas.length);
  const outros = pub.filter((c) => !c.funcs.length && !c.acess), acess = pub.filter((c) => !c.funcs.length && c.acess);
  if (outros.length) funcs.push({ nome: OUTROS_FUNC, chas: outros });
  if (acess.length) funcs.push({ nome: ACESS_TIPO, chas: acess });
  return { tipos, funcs };
}

// ---------- configuração da loja (cfg.lojas[].catalogo) ----------
const cfgDe = (l) => { const c = (l && l.catalogo) || {}; return { ordem: c.ordem === 'func' ? 'func' : 'tipo', selo: c.selo !== false, semFoto: c.semFoto === true, acessorios: c.acessorios !== false, eg: c.eg !== false, versao: Number.isInteger(c.versao) && c.versao >= 0 ? c.versao : 0 }; };
function validarCfg(b, antes) {
  const o = { ...antes };
  if (b.ordem !== undefined) { if (!['tipo', 'func'].includes(b.ordem)) return { erro: 'Escolha tipo ou funcionalidade.' }; o.ordem = b.ordem; }
  if (b.selo !== undefined) o.selo = b.selo === true;
  if (b.semFoto !== undefined) o.semFoto = b.semFoto === true;
  if (b.acessorios !== undefined) o.acessorios = b.acessorios === true;
  if (b.eg !== undefined) o.eg = b.eg === true;
  return { ok: o };
}
/** WhatsApp da loja para o botão "Quero um destes" (Configurações → Dados da loja): só dígitos, com o 55 do Brasil */
function validarWhats(v) {
  const d = String(v ?? '').replace(/\D/g, '');
  if (!d) return { ok: '' };
  const n = /^\d{10,11}$/.test(d) ? '55' + d : d;
  if (!/^55\d{10,11}$/.test(n)) return { erro: 'WhatsApp inválido: use o DDD e o número (ex.: 62 99999-0000).' };
  return { ok: n };
}

// ---------- link ----------
const ARQ_CHAVE = () => path.join(C.CONFIG_DIR, 'catalogo.key');
let chaveMemo = null;
function chave() {
  if (chaveMemo) return chaveMemo;
  try { chaveMemo = fs.readFileSync(ARQ_CHAVE(), 'utf8').trim(); } catch { /* ainda não existe */ }
  if (!chaveMemo || chaveMemo.length < 32) {
    chaveMemo = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(ARQ_CHAVE()), { recursive: true });
    fs.writeFileSync(ARQ_CHAVE(), chaveMemo + '\n', { mode: 0o600 });
  }
  return chaveMemo;
}
const codigoDe = (lojaId, versao = 0) => crypto.createHmac('sha256', chave()).update(`catalogo|${lojaId}|${versao}`).digest('base64url').slice(0, 24);
const CODIGO_OK = /^[A-Za-z0-9_-]{24}$/;
/** loja do link (ou null): compara com o código de cada loja, na versão atual dela */
function lojaDoCodigo(codigo) {
  if (!CODIGO_OK.test(String(codigo || ''))) return null;
  const b = Buffer.from(codigo);
  for (const l of C.get().lojas || []) {
    const c = Buffer.from(codigoDe(l.id, cfgDe(l).versao));
    if (c.length === b.length && crypto.timingSafeEqual(c, b)) return l;
  }
  return null;
}

// ---------- funcionalidades da loja (dados/<loja>/catalogo-funcs.json) ----------
const arqFuncs = (id) => path.join(C.pastaLoja(id), 'catalogo-funcs.json');
function lerFuncs(id) {
  let j = null;
  try { j = JSON.parse(fs.readFileSync(arqFuncs(id), 'utf8')); } catch { /* ainda não existe: a lista inicial */ }
  const lista = j && Array.isArray(j.lista) && j.lista.length ? j.lista.filter((f) => f && typeof f.id === 'string' && typeof f.nome === 'string') : FUNCS_PADRAO.map((f) => ({ ...f }));
  // funcionalidade nova da lista inicial entra também na lista já salva (sem repetir uma que a loja criou com o mesmo nome)
  for (const f of FUNCS_PADRAO) if (!lista.some((x) => x.id === f.id || sem(x.nome) === sem(f.nome))) lista.push({ ...f });
  const marc = j && j.marc && typeof j.marc === 'object' ? j.marc : {};
  return { lista, marc };
}
function gravarFuncs(id, d) {
  fs.mkdirSync(path.dirname(arqFuncs(id)), { recursive: true });
  C.gravarAtomico(arqFuncs(id), JSON.stringify(d), 0o640);
}
const nomeFunc = (n) => String(n ?? '').replace(/\s+/g, ' ').trim();
function criarFunc(id, nome) {
  const n = nomeFunc(nome);
  if (n.length < 2 || n.length > 30) throw new Error('Use um nome de 2 a 30 letras.');
  const d = lerFuncs(id);
  if (d.lista.length >= 30) throw new Error('A lista já tem 30 funcionalidades.');
  if (d.lista.some((f) => sem(f.nome) === sem(n))) throw new Error('Já existe uma funcionalidade com esse nome.');
  const f = { id: 'f' + crypto.randomBytes(4).toString('hex'), nome: n };
  d.lista.push(f); gravarFuncs(id, d);
  return f;
}
function renomearFunc(id, fid, nome) {
  const n = nomeFunc(nome);
  if (n.length < 2 || n.length > 30) throw new Error('Use um nome de 2 a 30 letras.');
  const d = lerFuncs(id);
  const f = d.lista.find((x) => x.id === fid);
  if (!f) throw new Error('Funcionalidade não encontrada.');
  if (d.lista.some((x) => x.id !== fid && sem(x.nome) === sem(n))) throw new Error('Já existe uma funcionalidade com esse nome.');
  const antes = f.nome; f.nome = n; gravarFuncs(id, d);
  return { antes, depois: n };
}
/** marcação de um chá: lista de ids (a do painel, que vale mais que o site) ou null (volta ao que o site indica) */
function marcar(id, cod, fids) {
  const c = String(cod ?? '').trim();
  if (!/^[\w.-]{1,30}$/.test(c)) throw new Error('Produto inválido.');
  const d = lerFuncs(id);
  if (fids == null) delete d.marc[c];
  else {
    if (!Array.isArray(fids) || fids.length > 30) throw new Error('Marcação inválida.');
    const ids = new Set(d.lista.map((f) => f.id));
    if (fids.some((f) => !ids.has(f))) throw new Error('Funcionalidade não encontrada.');
    d.marc[c] = [...new Set(fids)];
  }
  gravarFuncs(id, d);
  return d.marc[c] || null;
}

module.exports = { NAO_CHA,
  montar, todosChas, entra, paraPublico, agrupar, ACESS_TIPO, buscar, lerPedido, mensagemPedido, MAX_ESCOLHIDOS, autoFuncs, tipoNome, nomeBonito, indiceSite, doSite, grupoDoMapa, tipoPeloNome, cfgDe, validarCfg, validarWhats,
  codigoDe, lojaDoCodigo, lerFuncs, criarFunc, renomearFunc, marcar, FUNCS_PADRAO, POUCO_GRANEL_KG, POUCO_ENVASADO_UN, MIN_GRANEL_KG, MIN_ACESS_UN, MIN_ENVASADO_UN, OUTROS_FUNC, OUTROS_TIPO,
};
