/* Notas de entrada lançadas depois da planilha de estoque do AppNext (EST-07, decisão do dono 29/11/2026): o saldo delas
 * ainda não está na planilha. Uma conta só, usada pelo Estoque (marca o produto e explica qual nota causou a marca) e pelo
 * Pedido (desconta o que já chegou e ainda não está na planilha, EST-51). Toda nota de entrada concluída conta (Compra,
 * Devolução de cliente, transferência…), com a data de entrada no mesmo dia da planilha ou depois; a do mesmo dia pode já
 * estar no saldo (`mesmoDia`), por isso só as de DEPOIS do dia da planilha são descontadas no Pedido.
 * Função pura: não toca na página ao carregar (testada em tests/unit/estoque-regras2.test.js). */
(function () {
  const raiz = typeof globalThis !== 'undefined' ? globalThis : this;
  const TS = raiz.TS || (raiz.TS = {});

  /** dia (AAAA-MM-DD, horário de São Paulo) da planilha de estoque */
  const diaDaPlanilha = (em) => {
    if (!em) return null;
    const d = new Date(em);
    return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  };
  const VAZIO = (dia) => ({ diaPlanilha: dia, porCod: new Map(), novas: [], depois: [], mesmo: 0, chegou: () => 0, depoisDe: () => [] });

  /**
   * @param notas  lista de notas de entrada (`/api/estoque/notas` → notas)
   * @param em     data da planilha de estoque (`estoque.em`)
   * @returns { diaPlanilha, porCod: Map(cod → [{ nf, dia, qtd, mesmoDia, motivo }]), novas, depois, mesmo,
   *            chegou(cod) = soma do que entrou DEPOIS do dia da planilha, depoisDe(cod) = essas entradas }
   */
  function notasDepois(notas, em) {
    const dia = diaDaPlanilha(em);
    if (!dia) return VAZIO(null);
    const novas = (notas || []).filter((n) => /^conclu/i.test(n.status || '') && String(n.entrada || '').slice(0, 10) >= dia);
    if (!novas.length) return VAZIO(dia);
    const porCod = new Map();
    for (const n of novas) {
      const d = String(n.entrada).slice(0, 10);
      for (const i of n.itens || []) {
        const k = String(i.cod);
        (porCod.get(k) || porCod.set(k, []).get(k)).push({ nf: n.nf, dia: d, qtd: +i.qtd || 0, mesmoDia: d === dia, motivo: n.motivo || '' });
      }
    }
    const depoisDe = (cod) => (porCod.get(String(cod)) || []).filter((e) => !e.mesmoDia);
    const chegou = (cod) => depoisDe(cod).reduce((a, e) => a + (e.qtd > 0 ? e.qtd : 0), 0);
    const depois = novas.filter((n) => String(n.entrada).slice(0, 10) > dia);
    return { diaPlanilha: dia, porCod, novas, depois, mesmo: novas.length - depois.length, chegou, depoisDe };
  }
  /** "NF 201 (Compra, entrada em 21/11)" — o que a tela mostra de cada nota */
  const ddmm = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso || '') ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');
  const notaTxt = (e) => `NF ${e.nf} (${e.motivo || 'entrada'}, entrada em ${ddmm(e.dia)})`;

  TS.notasDepois = notasDepois;
  TS.notasDepois.notaTxt = notaTxt;
  TS.notasDepois.ddmm = ddmm;
  if (typeof module !== 'undefined' && module.exports) module.exports = { notasDepois, notaTxt, diaDaPlanilha };
})();
