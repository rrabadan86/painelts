/* Custo das vendas por período (HIST-CUSTO-01, mockup aprovado pelo dono em 10/12/2026): a conta do "Histórico de custo"
 * e do "Faturamento e custo" dos Comparativos. A mesma regra do Resultado (dre.js → somarLinha / dreContribDias):
 * - custo de cada linha de venda = M.custo(i) (o custo do dia da venda nos meses passados; o de hoje no mês em andamento);
 * - venda sem custo cadastrado (custo R$ 0,00 no AppNext): entra pelo mesmo % de custo das outras vendas do período
 *   (do balde; sem venda com custo no balde, o % do período inteiro) — marcada como estimada;
 * - prêmio e brinde a R$ 0,01 (fora do faturamento): o custo entra (saiu do estoque), como no CMV do Resultado;
 * - linha que não conta no faturamento (taxa de serviço etc.) fica fora.
 * Pura: recebe funções, não toca na página (roda no node --test). */
(function () {
  'use strict';
  /**
   * idx: linhas de venda; chave(i) → balde; vt(i) → valor; custo(i) → R$ ou null; conta(i) → entra no faturamento;
   * centavo(i) → prêmio/brinde a R$ 0,01 (custo entra, venda não); nome(i) → produto (para a lista dos sem custo)
   * → { baldes: Map(chave → { fat, fatC, custo, premios, semV, est, total }), tot: { … mesmos campos, pct }, semCusto: [{ nome, venda, qtd, ultimo, idx }] }
   */
  function calcular({ idx, chave, vt, custo, conta, centavo, nome, qtd, dia }) {
    const baldes = new Map(), sem = new Map();
    const novo = () => ({ fat: 0, fatC: 0, custo: 0, premios: 0, semV: 0, est: 0, total: 0 });
    const tot = novo();
    for (const i of idx) {
      const k = chave(i);
      let b = baldes.get(k);
      if (!b) baldes.set(k, (b = novo()));
      if (!conta(i)) {
        if (centavo(i)) { const c = custo(i); if (c > 0) { b.premios += c; tot.premios += c; } }
        continue;
      }
      const v = vt(i) || 0;
      b.fat += v; tot.fat += v;
      const c = custo(i);
      if (c != null) { b.fatC += v; b.custo += c; tot.fatC += v; tot.custo += c; continue; }
      b.semV += v; tot.semV += v;
      if (nome) {
        const n = nome(i);
        const s = sem.get(n) || { nome: n, venda: 0, qtd: 0, ultimo: -Infinity, idx: i };
        s.venda += v; s.qtd += qtd ? qtd(i) || 0 : 0;
        if (dia) { const d = dia(i); if (d > s.ultimo) { s.ultimo = d; s.idx = i; } }
        sem.set(n, s);
      }
    }
    const pctGeral = tot.fatC ? tot.custo / tot.fatC : 0;
    tot.est = 0;
    for (const b of baldes.values()) {
      b.est = b.semV * (b.fatC ? b.custo / b.fatC : pctGeral);
      b.total = b.custo + b.est + b.premios;
      b.pct = b.fat ? b.total / b.fat : null;
      tot.est += b.est;
    }
    tot.total = tot.custo + tot.est + tot.premios;
    tot.pct = tot.fat ? tot.total / tot.fat : null;
    tot.temCusto = tot.fatC > 0;
    return { baldes, tot, semCusto: [...sem.values()].sort((a, b) => b.venda - a.venda) };
  }
  const API = { calcular };
  if (typeof module !== 'undefined' && module.exports) { module.exports = API; return; }
  TS.custoVendas = API;
})();
