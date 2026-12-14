/* Acha os produtos da loja citados num texto (EST-CONV-01: "tem rooibos paradise?" nas Conversas). Conta pura, roda na tela
 * (o texto da conversa nunca vai para o servidor) e em tests/unit/achaprod.test.js; não toca na página.
 * Como acha: compara as palavras da mensagem com as do nome dos produtos, sem acento e sem maiúsculas, aceitando erro de
 * digitação (1 letra em palavras de 5 a 7 letras, 2 a partir de 8: "paradize", "paradice") e plural. Palavras de tamanho,
 * embalagem e "chá" não contam. Uma palavra que está em poucos produtos basta ("paradise"); palavra comum ("verde",
 * "rooibos") só conta junto com outra. Fica o grupo de produtos com mais palavras acertadas, no máximo 6. */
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
  /** índice dos produtos: as palavras de cada nome e em quantos produtos cada palavra aparece */
  function indice(itens) {
    const lista = (itens || []).map((it) => ({ it, ws: [...new Set(palavras(it.desc))] })).filter((x) => x.ws.length);
    const df = new Map();
    for (const x of lista) for (const w of x.ws) df.set(w, (df.get(w) || 0) + 1);
    const raro = Math.max(3, Math.round(lista.length * 0.02));
    return { lista, df, raro };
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
      res.push({ it: x.it, acertos, achadas, pts, n: acertos.length });
    }
    if (!res.length) return [];
    const melhorN = Math.max(...res.map((r) => r.n));
    return res.filter((r) => r.n >= melhorN || r.n >= 2).sort((a, b) => b.n - a.n || b.pts - a.pts || a.it.desc.localeCompare(b.it.desc)).slice(0, max);
  }
  /** as palavras do texto que acharam algum produto (para marcar na mensagem) */
  const marcas = (achados) => [...new Set(achados.flatMap((a) => a.achadas))];
  const API = { achar, indice, marcas, palavras, norm, bate };
  if (typeof module !== 'undefined' && module.exports) { module.exports = API; return; }
  TS.achaProd = API;
})();
