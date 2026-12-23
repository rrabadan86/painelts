'use strict';
/**
 * Kits e Sets (KIT-01…, pedido do dono de 16/12/2026): a receita de cada produto montado de outros (Set Vitamins = caixa +
 * etiquetas + 5 minitins + 5 chás de 20 g; Set Noite Feliz = caixa + acessórios + 3 chás à escolha de 20 g).
 * - Do AppNext: a "Composição" dos Produtos Compostos, lida pelo robô (coletor/nextsoft_compostos.py) em
 *   dados/<loja>/cadastro/compostos.json. Os pacotes de chá a granel (50G…1Kg) ficam de fora: o motor de custos já os conhece
 *   (matéria-prima + embalagem). Quando a composição muda, entra uma versão nova "desde o dia da leitura" (o passado fica).
 * - Do painel: receita feita por quem tem a tela (admin, franqueado, gerente com a tela Kits e Sets), para o kit que não é
 *   composto no AppNext (baixa manual) ou para corrigir um, com "desde" (a partir de quando vale) e o "chá à escolha da loja".
 * Fica em dados/<loja>/kits.json. A conta do custo e do consumo é só public/js/kits.js (o motor de custos da tela).
 */
const fs = require('fs');
const path = require('path');
const C = require('./config');

const MAX_ITENS = 40;
const MAX_VERSOES = 24;
const arq = (id) => path.join(C.pastaLoja(id), 'kits.json');
const arqCompostos = (id) => path.join(C.pastaLoja(id), 'cadastro', 'compostos.json');
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const diaSP = (ms) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 10);

function lerJson(f, padrao) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return padrao; } }
/** → { kits: { cod: { cod, nome, grupo, fora, versoes: [...] } }, appnextEm } */
function ler(id) {
  const j = lerJson(arq(id), null) || {};
  return { kits: j.kits && typeof j.kits === 'object' ? j.kits : {}, appnextEm: j.appnextEm || null };
}
function gravar(id, d) {
  fs.mkdirSync(path.dirname(arq(id)), { recursive: true });
  C.gravarAtomico(arq(id), JSON.stringify(d), 0o640);
}

/** composto do AppNext que é só um pacote de chá a granel (o motor já calcula pela matéria-prima + embalagem) */
function ehPacoteCha(k) {
  const nome = String((k && k.nome) || '');
  if (/minitin|kit|set\b|pack|mug|caneca|caixa|box|lata|infusor|presente/i.test(nome)) return false;
  return /\b(50|100|250|500)\s*g(r|ramas)?\b|\b1\s*kg\b/i.test(nome);
}

const txt = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const numOk = (v, min, max) => Number.isFinite(+v) && +v >= min && +v <= max;

/** confere e limpa uma versão da receita; erro em português quando não serve */
function validarVersao(v) {
  if (!v || typeof v !== 'object') throw new Error('Montagem inválida.');
  const itensIn = Array.isArray(v.itens) ? v.itens : [];
  if (itensIn.length > MAX_ITENS) throw new Error(`No máximo ${MAX_ITENS} itens por kit.`);
  const itens = itensIn.map((x, i) => {
    const cod = txt(x && x.cod, 30), nome = txt(x && x.nome, 120);
    if (!cod) throw new Error(`Item ${i + 1}: escolha o produto.`);
    if (!numOk(x.qtd, 0.0001, 1000)) throw new Error(`${nome || cod}: a quantidade tem de ser maior que zero (no chá a granel, em kg: 20 g = 0,020).`);
    return { cod, nome, un: txt(x.un, 20), qtd: Math.round(+x.qtd * 10000) / 10000, escolha: !!x.escolha };
  });
  let cha = null;
  if (v.cha && (+v.cha.n || +v.cha.g)) {
    if (!Number.isInteger(+v.cha.n) || !numOk(v.cha.n, 1, 20)) throw new Error('Chá à escolha: diga quantos chás (de 1 a 20).');
    if (!numOk(v.cha.g, 1, 1000)) throw new Error('Chá à escolha: diga quantos gramas de cada chá (de 1 a 1000).');
    cha = { n: +v.cha.n, g: Math.round(+v.cha.g) };
  }
  let mini = null;
  if (v.mini && +v.mini.n) {
    if (!Number.isInteger(+v.mini.n) || !numOk(v.mini.n, 1, 20)) throw new Error('Minitins à escolha: diga quantos (de 1 a 20).');
    mini = { n: +v.mini.n };
  }
  if (!itens.length && !cha && !mini) throw new Error('Coloque pelo menos um item, os chás ou os minitins à escolha.');
  const desde = v.desde ? String(v.desde) : null;
  if (desde && !ISO.test(desde)) throw new Error('Data "a partir de" inválida.');
  const min = numOk(v.min, 0, 99) ? Math.round(+v.min) : 0, max = numOk(v.max, 0, 99) ? Math.round(+v.max) : 0;
  return { desde, itens, cha, ...(mini ? { mini } : {}), min, max };
}

// mesma composição = os mesmos códigos × quantidade × escolha, em qualquer ordem: nome ou ordem diferente no AppNext não é
// montagem nova (KIT-SINC-01: virava versão "desde hoje" e passava por cima da corrigida no painel)
const chaveReceita = (v) => JSON.stringify([(v.itens || []).map((x) => `${x.cod}×${+x.qtd}×${x.escolha ? 1 : 0}`).sort(), v.cha || null, v.mini || null, v.min || 0, v.max || 0]);
const mesmaReceita = (a, b) => chaveReceita(a) === chaveReceita(b);
const ordenar = (vs) => vs.sort((a, b) => String(a.desde || '').localeCompare(String(b.desde || '')));

/** traz a leitura do robô (compostos.json) para kits.json: versão nova só quando a composição mudou. → { novos, mudaram } */
function sincronizar(id) {
  const comp = lerJson(arqCompostos(id), null);
  if (!comp || !Array.isArray(comp.kits)) return { novos: 0, mudaram: 0 };
  const d = ler(id);
  if (d.appnextEm && comp.em && d.appnextEm >= comp.em) return { novos: 0, mudaram: 0 };
  const dia = comp.em ? diaSP(Date.parse(comp.em)) : null;
  let novos = 0, mudaram = 0;
  for (const k of comp.kits) {
    if (!k || !k.cod || !Array.isArray(k.itens) || !k.itens.length) continue;
    let v;
    try { v = validarVersao({ itens: k.itens, min: k.min, max: k.max }); } catch { continue; }
    const cod = String(k.cod);
    const kit = d.kits[cod] || (d.kits[cod] = { cod, nome: txt(k.nome, 120), versoes: [] });
    kit.nome = txt(k.nome, 120) || kit.nome; kit.grupo = txt(k.grupo, 60); kit.sub = txt(k.sub, 60);
    if (ehPacoteCha(k)) kit.pacote = true; else delete kit.pacote;
    const ap = ordenar(kit.versoes.filter((x) => x.origem === 'appnext'));
    const ult = ap[ap.length - 1];
    if (ult && mesmaReceita(ult, v)) continue;
    // a primeira leitura vale desde sempre (é a melhor informação que existe); as seguintes, desde o dia da leitura.
    // Se a loja já tinha montado o kit no painel, a 1ª leitura entra ANTES (a do painel com a mesma data vale mais; KIT-SINC-01)
    const nova = { ...v, desde: ult ? dia : null, origem: 'appnext', em: comp.em || null };
    if (ult) kit.versoes.push(nova); else kit.versoes.unshift(nova);
    if (kit.versoes.length > MAX_VERSOES) kit.versoes = ordenar(kit.versoes).slice(-MAX_VERSOES);
    if (ult) mudaram++; else novos++;
  }
  d.appnextEm = comp.em || new Date().toISOString();
  gravar(id, d);
  return { novos, mudaram };
}

/** o que vai para o motor de custos da tela (em /api/estoque): só os kits que valem (sem pacotes de chá nem os tirados) */
function paraMotor(id) {
  try { sincronizar(id); } catch (e) { console.error(`[kits] ${id}: não consegui ler a composição do AppNext:`, e.message); }
  const d = ler(id), kits = {}, outros = [];
  for (const [cod, k] of Object.entries(d.kits)) {
    if (k.fora || k.pacote || !(k.versoes || []).length) { outros.push(cod); continue; }
    kits[cod] = { cod, nome: k.nome, versoes: k.versoes.map(({ desde, itens, cha, mini, min, max, origem }) => ({ desde, itens, cha: cha || null, mini: mini || null, min, max, origem })) }; // mini: minitins à escolha (KIT-MINI-MOTOR-01)
  }
  // outros: compostos que não entram nas contas (pacote de chá ou tirado pela loja) — não são "kit sem receita"
  return { kits, outros };
}

/** gramas do pacote pelo nome ("… 250G" → 250, "… 1Kg" → 1000) */
function gramasPacote(nome) {
  const m = /\b(50|100|250|500)\s*g(r|ramas)?\b|\b(1)\s*kg\b/i.exec(String(nome || ''));
  return m ? (m[3] ? 1000 : +m[1]) : null;
}
const assinatura = (l) => l.map((x) => `${x.cod}×${+x.qtd}`).sort().join(', ');
/**
 * EMB-CONF-01 (pedido do dono, 17/12/2026): confere a embalagem de cada tamanho de pacote de chá a granel com a Composição
 * do AppNext (amostra lida pelo robô). Em cada pacote, o chá é o item em quilo; o resto é a embalagem.
 * → { em, tams: [{ g, lidos, appnext: [{ cod, nome, qtd }], igual, diferentes, chaErrado: [{ cod, nome, g }] }] } ou null
 */
function conferirEmbalagens(id, embalagens) {
  const d = ler(id);
  const porTam = new Map();
  for (const k of Object.values(d.kits)) {
    if (!k.pacote) continue;
    const g = gramasPacote(k.nome);
    const v = ordenar((k.versoes || []).filter((x) => x.origem === 'appnext')).pop();
    if (!g || !v) continue;
    const cha = v.itens.filter((x) => /quilo|^kg$/i.test(String(x.un || '')));
    const emb = v.itens.filter((x) => !cha.includes(x)).map((x) => ({ cod: String(x.cod), nome: x.nome || '', qtd: +x.qtd }));
    const t = porTam.get(g) || { g, lidos: 0, sig: new Map(), chaErrado: [] };
    t.lidos++;
    const a = assinatura(emb);
    const s = t.sig.get(a) || { n: 0, emb };
    s.n++; t.sig.set(a, s);
    const gCha = Math.round(cha.reduce((x, c) => x + (+c.qtd || 0), 0) * 1000);
    if (gCha !== g) t.chaErrado.push({ cod: k.cod, nome: k.nome, g: gCha });
    porTam.set(g, t);
  }
  if (!porTam.size) return null;
  const tams = [...porTam.values()].sort((a, b) => a.g - b.g).map((t) => {
    const [aSig, mais] = [...t.sig.entries()].sort((a, b) => b[1].n - a[1].n)[0];
    const painel = assinatura(((embalagens || {})[t.g] || []).map((x) => ({ cod: String(x.cod), qtd: +x.qtd })));
    return { g: t.g, lidos: t.lidos, appnext: mais.emb, igual: aSig === painel, diferentes: t.lidos - mais.n, chaErrado: t.chaErrado.slice(0, 5) };
  });
  return { em: d.appnextEm || null, tams };
}

/** a lista da tela Kits e Sets (todos, com a marca de pacote/tirado) */
function paraTela(id) {
  try { sincronizar(id); } catch { /* a tela mostra o que tem */ }
  const d = ler(id), comp = lerJson(arqCompostos(id), null);
  return {
    kits: Object.values(d.kits).map((k) => ({ cod: k.cod, nome: k.nome, grupo: k.grupo || '', sub: k.sub || '', pacote: !!k.pacote, fora: !!k.fora, versoes: ordenar((k.versoes || []).slice()) })),
    appnextEm: d.appnextEm,
    leitura: comp ? { em: comp.em || null, lidos: comp.lidos || 0, falhas: Array.isArray(comp.falhas) ? comp.falhas.length : 0 } : null,
  };
}

/**
 * uma mudança por vez (PUT /api/kits): { cod, nome, versao } grava a receita (mesmo "desde" substitui);
 * { cod, removerDesde } tira a versão; { cod, fora: true|false } tira o kit das contas ou devolve. → { acao, cod }
 */
function alterar(id, b) {
  const cod = txt(b && b.cod, 30);
  if (!cod) throw new Error('Escolha o produto do kit.');
  const d = ler(id);
  let kit = d.kits[cod];
  if (b.versao) {
    const v = validarVersao(b.versao);
    if (!kit) kit = d.kits[cod] = { cod, nome: txt(b.nome, 120) || cod, versoes: [] };
    if (b.nome) kit.nome = txt(b.nome, 120);
    kit.versoes = kit.versoes.filter((x) => !((x.desde || null) === v.desde && x.origem === 'painel'));
    if (kit.versoes.length >= MAX_VERSOES) throw new Error(`No máximo ${MAX_VERSOES} montagens por kit: tire uma antiga antes.`);
    kit.versoes.push({ ...v, origem: 'painel', em: new Date().toISOString() });
    ordenar(kit.versoes);
    delete kit.fora;
    gravar(id, d);
    return { acao: 'receita', cod };
  }
  if (!kit) throw new Error('Kit não encontrado.');
  if (b.removerDesde !== undefined) {
    const desde = b.removerDesde || null;
    const antes = kit.versoes.length;
    kit.versoes = kit.versoes.filter((x) => !((x.desde || null) === desde && x.origem === 'painel'));
    if (kit.versoes.length === antes) throw new Error('Só dá para tirar uma montagem feita no painel (a do AppNext muda no AppNext).');
    if (!kit.versoes.length) delete d.kits[cod];
    gravar(id, d);
    return { acao: 'tirou a receita', cod };
  }
  if (b.fora !== undefined) {
    if (b.fora) kit.fora = true; else delete kit.fora;
    gravar(id, d);
    return { acao: b.fora ? 'tirou das contas' : 'voltou às contas', cod };
  }
  throw new Error('Nada para mudar.');
}

module.exports = { conferirEmbalagens, gramasPacote, ler, sincronizar, paraMotor, paraTela, alterar, validarVersao, ehPacoteCha, arqCompostos };
