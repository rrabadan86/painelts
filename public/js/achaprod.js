/* Acha os produtos da loja citados num texto (EST-CONV-01: "tem rooibos paradise?" nas Conversas). Conta pura, roda na tela
 * (o texto da conversa nunca vai para o servidor) e em tests/unit/achaprod.test.js; não toca na página.
 * Como acha: compara as palavras da mensagem com as do nome dos produtos, sem acento e sem maiúsculas, aceitando erro de
 * digitação (1 letra em palavras de 5 a 7 letras, 2 a partir de 8: "paradize", "paradice") e plural. Palavras de tamanho,
 * embalagem e "chá" não contam. Uma palavra que está em poucos produtos basta ("paradise"); palavra comum ("verde",
 * "rooibos") só conta junto com outra. Fica o grupo de produtos com mais palavras acertadas, no máximo 6.
 * EST-CONV-02: `assuntos` acha também o que o cliente quer pelo ingrediente ("chás com camomila", nos ingredientes da ficha do
 * site) e pela funcionalidade ("para dormir" → Sono; as marcações do catálogo), cada um com a lista dos chás. */
(function () {
  'use strict';
  const SEM = new Set(('cha chas tea teas de da do das dos com e a o as os para pra por um uma no na nos nas em ao tem temos tenho voce voces vcs ' +
    'quero queria gostaria ainda ai la aqui sim nao oi ola bom boa dia tarde noite obrigado obrigada valeu ok quanto custa preco valor ' +
    'lata latinha minitin mini tin sache saches caixa kit pacote pacotes granel g gr kg grama gramas un unidade unidades ml').split(' '));
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  /** palavras que contam: sem acento, sem números/tamanhos, sem as palavras comuns, 3+ letras */
  const palavras = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/\d/.test(w) && !SEM.has(w));
  const sing = (w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w);
  function dist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let ant = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let menor = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(ant[j] + 1, cur[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < menor) menor = cur[j];
      }
      if (menor > max) return max + 1;
      ant = cur;
    }
    return ant[b.length];
  }
  /** a palavra da mensagem é a do produto? igual, plural, ou com erro de digitação de 1–2 letras (palavras longas) */
  function bate(m, p) {
    if (m === p || sing(m) === sing(p)) return true;
    const n = Math.min(m.length, p.length);
    const max = n >= 8 ? 2 : n >= 5 ? 1 : 0;
    return max > 0 && m[0] === p[0] && dist(m, p, max) <= max;
  }
  /** índice dos produtos: as palavras de cada nome e em quantos produtos cada palavra aparece; e, dos chás, os ingredientes
   *  (palavra → chás) e as funcionalidades (nome sem acento → { nome, chás }) */
  function indice(itens) {
    const lista = (itens || []).map((it) => ({ it, ws: [...new Set(palavras(it.desc))] })).filter((x) => x.ws.length);
    const df = new Map();
    for (const x of lista) for (const w of x.ws) df.set(w, (df.get(w) || 0) + 1);
    const raro = Math.max(3, Math.round(lista.length * 0.02));
    const ing = new Map(), funcs = new Map();
    for (const it of itens || []) {
      for (const w of new Set(palavras(it.ing || ''))) { if (w.length >= 4 && !NAO_ING.has(w)) (ing.get(w) || ing.set(w, []).get(w)).push(it); }
      for (const f of it.funcs || []) { const k = norm(f).trim(); const g = funcs.get(k) || funcs.set(k, { nome: f, itens: [] }).get(k); g.itens.push(it); }
    }
    return { lista, df, raro, ing, funcs };
  }
  // palavras dos ingredientes que não são ingrediente
  const NAO_ING = new Set('texto ficticio pedacos pedaco folhas folha natural naturais aroma aromas identico desidratado desidratada desidratados desidratadas flores casca cascas raiz raizes sementes semente graos grao contem pode tracos ingredientes'.split(' '));
  // o jeito de falar de cada funcionalidade do catálogo (o nome da funcionalidade, sem acento, também vale sempre)
  const FALA = {
    sono: ['dormir', 'durmo', 'sono', 'insonia', 'deitar'], relaxar: ['relaxar', 'relaxante', 'calmante', 'acalmar', 'calma', 'ansiedade', 'ansiosa', 'ansioso', 'estresse', 'stress', 'nervosa', 'nervoso'],
    digestao: ['digestao', 'digestivo', 'digerir', 'estomago', 'azia', 'enjoo', 'gases', 'intestino'], energia: ['energia', 'energizante', 'disposicao', 'cansaco', 'cansada', 'cansado', 'animar'],
    foco: ['foco', 'concentracao', 'concentrar', 'estudar', 'memoria'], imunidade: ['imunidade', 'gripe', 'resfriado', 'garganta', 'tosse', 'defesa', 'defesas', 'imune'],
    detox: ['detox', 'desintoxicar', 'desinchar'], termogenico: ['termogenico', 'emagrecer', 'metabolismo', 'dieta', 'queimar'], antioxidante: ['antioxidante', 'antioxidantes'],
    diuretico: ['diuretico', 'retencao', 'inchaco', 'inchada', 'inchado'], depurativo: ['depurativo', 'depurar', 'limpar'],
  };
  /** "sem cafeína" é frase, não palavra */
  const FRASE = { 'sem cafeina': [/sem\s+cafe(ina)?\b/, /nao\s+(tem|tenha|pode\s+ter)\s+cafeina/, /descafeinad/] };
  /**
   * texto → [{ tipo: 'ing'|'func', rot, palavra, achadas: [palavras do texto], itens: [...] }]: os chás com o ingrediente
   * citado (na ficha do site) e os da funcionalidade citada (marcações do catálogo). No máximo 4 assuntos.
   */
  function assuntos(texto, ix) {
    if (!ix || !ix.ing) return [];
    const t = norm(texto), msg = [...new Set(palavras(texto))].filter((w) => w.length >= 4);
    const out = [];
    for (const [k, g] of ix.funcs) {
      const fala = [k, ...(FALA[k] || [])].filter((f) => !f.includes(' '));
      const achadas = msg.filter((w) => fala.some((f) => bate(w, f)));
      const frase = (FRASE[k] || []).some((re) => re.test(t)) || (k.includes(' ') && t.includes(k));
      if (achadas.length || frase) out.push({ tipo: 'func', rot: g.nome, palavra: k, achadas: achadas.length ? achadas : (t.match(/(sem\s+cafe\S*|descafeinad\S*|cafeina)/) || [''])[0].split(/\s+/).filter(Boolean), itens: g.itens });
    }
    const usadas = new Set(out.flatMap((a) => a.achadas));
    for (const w of msg) {
      if (usadas.has(w)) continue;
      let melhor = null;
      for (const [p, itens] of ix.ing) if (bate(w, p) && (!melhor || (p === w && melhor[0] !== w) || (melhor[0] !== w && itens.length > melhor[1].length))) melhor = [p, itens];
      if (melhor && !out.some((a) => a.tipo === 'ing' && a.palavra === melhor[0])) out.push({ tipo: 'ing', rot: melhor[0], palavra: melhor[0], achadas: [w], itens: melhor[1] });
    }
    // pediu duas coisas ("com camomila" e "pra dormir"): primeiro os chás que atendem as duas
    if (out.length >= 2) {
      const [a, b] = out, cods = new Set(b.itens.map((x) => x.cod));
      const ambos = a.itens.filter((x) => cods.has(x.cod));
      if (ambos.length && ambos.length < Math.max(a.itens.length, b.itens.length)) out.unshift({ tipo: 'mix', rot: `${a.rot} + ${b.rot}`, palavra: `${a.palavra}+${b.palavra}`, partes: [a, b], achadas: [], itens: ambos });
    }
    return out.slice(0, 4);
  }
  /**
   * texto → [{ it, acertos: [palavras do produto], achadas: [palavras do texto] }] (os mais certos primeiro, no máximo `max`).
   * `ix` é o índice de `indice(itens)` (monte uma vez por loja).
   */
  function achar(texto, ix, max = 6) {
    const msg = [...new Set(palavras(texto))];
    if (!msg.length || !ix || !ix.lista.length) return [];
    const res = [];
    for (const x of ix.lista) {
      const acertos = [], achadas = [];
      for (const p of x.ws) {
        const m = msg.find((w) => bate(w, p));
        if (m) { acertos.push(p); achadas.push(m); }
      }
      if (!acertos.length) continue;
      const temRara = acertos.some((p) => (ix.df.get(p) || 0) <= ix.raro);
      if (!temRara && acertos.length < 2) continue;
      // pontos: palavra rara vale mais; o nome inteiro citado ganha um extra
      const pts = acertos.reduce((s, p) => s + 1 / Math.sqrt(ix.df.get(p) || 1), 0) + (acertos.length === x.ws.length ? 0.5 : 0);
      res.push({ it: x.it, acertos, achadas, pts, n: acertos.length, inteiro: acertos.length === x.ws.length });
    }
    if (!res.length) return [];
    const melhorN = Math.max(...res.map((r) => r.n));
    return res.filter((r) => r.n >= melhorN || r.n >= 2).sort((a, b) => b.n - a.n || b.pts - a.pts || a.it.desc.localeCompare(b.it.desc)).slice(0, max);
  }
  /** as palavras do texto que acharam algum produto (para marcar na mensagem) */
  const marcas = (achados) => [...new Set(achados.flatMap((a) => a.achadas))];
  const API = { achar, assuntos, indice, marcas, palavras, norm, bate };
  if (typeof module !== 'undefined' && module.exports) { module.exports = API; return; }
  TS.achaProd = API;
})();
