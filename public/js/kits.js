/* Kits e Sets montados de outros produtos (KIT-01…, pedido do dono de 16/12/2026): a receita de cada kit e a conta do custo e
 * do consumo de estoque de 1 kit vendido. Conta pura (sem página), usada pelo motor de custos (estoque.js → Rentabilidade,
 * Preços, Resultado, classe, Pedido, Estoque) e pelo node --test.
 *
 * Receita (dados/<loja>/kits.json, src/kits.js): { cod, nome, versoes: [{ desde: 'AAAA-MM-DD' | null, origem: 'appnext' | 'painel',
 *   min, max, itens: [{ cod, nome, un, qtd, escolha }], cha: { n, g } | null }] }
 * - item fixo (escolha: false): sai sempre, `qtd` na unidade do item do estoque (Unidade ou kg — "0,020" = 20 g de chá a granel);
 * - item com escolha (Permite Escolha = Sim no AppNext): a cliente escolhe `n` entre eles (n = MAX, senão MIN, senão todos);
 *   o custo de cada escolha é a média das opções, e o consumo se divide igualmente entre elas;
 * - chá à escolha da loja (`cha`, receita feita no painel, ex.: Set Noite Feliz com 3 chás de 20 g): `n` chás de `g` gramas pelo
 *   custo médio do kg dos chás a granel da loja, pesado pelo que mais vende (o motor passa os pesos), e o consumo dividido pelos pesos.
 * Versão: vale a de `desde` mais recente até o dia da venda; antes da primeira, a primeira (a melhor informação que existe). */
(function () {
  'use strict';
  const num = (v) => (Number.isFinite(+v) ? +v : 0);

  /** a versão da receita que vale no dia `iso` ('AAAA-MM-DD') */
  function versaoNoDia(kit, iso) {
    const vs = (kit && kit.versoes) || [];
    if (!vs.length) return null;
    const ord = vs.slice().sort((a, b) => String(a.desde || '').localeCompare(String(b.desde || '')));
    let v = ord[0];
    for (const x of ord) if (!x.desde || !iso || x.desde <= iso) v = x;
    return v;
  }

  /** quantas opções a cliente escolhe entre os itens com escolha */
  function nEscolhas(versao) {
    const ops = ((versao && versao.itens) || []).filter((x) => x.escolha);
    if (!ops.length) return 0;
    const max = num(versao.max), min = num(versao.min);
    return max > 0 ? max : min > 0 ? min : ops.length;
  }

  /**
   * custo de 1 kit pela versão: custoDe(cod) → { v, est } | null (custo de 1 unidade do item na unidade dele); chaKg → { v, est } | null
   * (custo médio de 1 kg de chá a granel). → { v, est, falta: [cod|'chá'] } — `v` null quando falta o custo de algum item.
   */
  function custo(versao, custoDe, chaKg, miniUn) {
    if (!versao) return { v: null, est: false, falta: [] };
    let v = 0, est = false;
    const falta = [];
    const itens = versao.itens || [];
    for (const it of itens.filter((x) => !x.escolha)) {
      const c = custoDe(String(it.cod));
      if (!c || !(c.v > 0)) { falta.push(String(it.cod)); continue; }
      v += num(it.qtd) * c.v; est = est || !!c.est;
    }
    const ops = itens.filter((x) => x.escolha), n = nEscolhas(versao);
    if (ops.length && n > 0) {
      let s = 0, k = 0;
      for (const it of ops) { const c = custoDe(String(it.cod)); if (c && c.v > 0) { s += num(it.qtd) * c.v; k++; est = est || !!c.est; } }
      if (!k) falta.push(...ops.map((x) => String(x.cod))); else v += (s / k) * n;
    }
    const ch = versao.cha;
    if (ch && num(ch.n) > 0 && num(ch.g) > 0) {
      if (!chaKg || !(chaKg.v > 0)) falta.push('chá');
      else { v += num(ch.n) * (num(ch.g) / 1000) * chaKg.v; est = est || !!chaKg.est; }
    }
    // minitins à escolha da loja (`mini: { n }`): n × o custo médio de 1 minitin (pesado pelos minitins que a loja mais vende)
    const mi = versao.mini;
    if (mi && num(mi.n) > 0) {
      if (!miniUn || !(miniUn.v > 0)) falta.push('minitin');
      else { v += num(mi.n) * miniUn.v; est = est || !!miniUn.est; }
    }
    return { v: falta.length ? null : Math.round(v * 10000) / 10000, est, falta };
  }

  /**
   * consumo de estoque de `q` kits: [[cod, quantidade na unidade do item]]. pesosCha: [[cod, peso]] dos chás a granel (para o chá
   * à escolha da loja); sem pesos, o chá à escolha não vira consumo (não dá para saber de qual chá saiu).
   */
  function consumo(versao, q, pesosCha, pesosMini) {
    if (!versao || !(q > 0)) return [];
    const out = new Map();
    const add = (cod, x) => { if (x > 0) out.set(String(cod), (out.get(String(cod)) || 0) + x); };
    const itens = versao.itens || [];
    for (const it of itens.filter((x) => !x.escolha)) add(it.cod, num(it.qtd) * q);
    const ops = itens.filter((x) => x.escolha), n = nEscolhas(versao);
    if (ops.length && n > 0) for (const it of ops) add(it.cod, (num(it.qtd) * n * q) / ops.length);
    const ch = versao.cha;
    if (ch && num(ch.n) > 0 && num(ch.g) > 0 && pesosCha && pesosCha.length) {
      const tot = pesosCha.reduce((s, [, p]) => s + p, 0), kg = num(ch.n) * (num(ch.g) / 1000) * q;
      if (tot > 0) for (const [cod, p] of pesosCha) add(cod, (kg * p) / tot);
    }
    const mi = versao.mini;
    if (mi && num(mi.n) > 0 && pesosMini && pesosMini.length) {
      const tot = pesosMini.reduce((s, [, p]) => s + p, 0), un = num(mi.n) * q;
      if (tot > 0) for (const [cod, p] of pesosMini) add(cod, (un * p) / tot);
    }
    return [...out];
  }

  /** custo médio de 1 kg de chá a granel pelos pesos: custoDe(cod) → { v, est } | null */
  function chaMedio(pesosCha, custoDe) {
    let s = 0, w = 0, est = false;
    for (const [cod, p] of pesosCha || []) { const c = custoDe(String(cod)); if (c && c.v > 0 && p > 0) { s += c.v * p; w += p; est = est || !!c.est; } }
    return w > 0 ? { v: s / w, est } : null;
  }

  /** mapa cod → kit (só os que têm alguma versão com item ou chá) */
  function indice(kits) {
    const m = new Map();
    for (const k of Object.values((kits && kits.kits) || kits || {})) {
      if (k && k.cod && (k.versoes || []).some((v) => (v.itens || []).length || (v.cha && v.cha.n > 0) || (v.mini && v.mini.n > 0))) m.set(String(k.cod), k);
    }
    return m;
  }

  /** é minitin (para os "minitins à escolha da loja"): unidade, com "minitin" no nome */
  const ehMinitin = (it) => !!it && it.un !== 'Kg' && /\bmini\s*-?\s*tins?\b/i.test(String(it.desc || it.nome || ''));
  const API = { versaoNoDia, nEscolhas, custo, consumo, chaMedio, indice, ehMinitin };
  if (typeof module !== 'undefined' && module.exports) { module.exports = API; return; }
  TS.kits = API;
})();
