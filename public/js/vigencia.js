/* Regras de horário e equipe com data de início (ESC-VIG-01, pedido do dono de 30/11/2026: "a partir de janeiro o horário
 * muda; como fazer sem perder a escala passada e já montar a de janeiro?").
 *
 * operacao = { funcionamento, equipe, vigencias?: [{ desde: 'AAAA-MM', funcionamento, equipe }] }
 * As regras "de base" (funcionamento/equipe do próprio objeto) valem até o mês antes da primeira vigência; cada vigência vale
 * do mês `desde` até o mês antes da próxima. UMA definição, usada pela tela (TS.opDoMes, TS.cfgDoDia) e pelo servidor (require):
 * escala do mês, feriados, dia de loja aberta (meta), banco de horas e horário do robô do WhatsApp. Arquivo de conta pura:
 * não toca na página. */
(function () {
  const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
  /** vigências válidas, em ordem */
  function vigencias(op) {
    return (((op && op.vigencias) || []).filter((v) => v && YM.test(String(v.desde || '')) && v.funcionamento && v.equipe))
      .sort((a, b) => (a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : 0));
  }
  /** as regras que valem no mês (AAAA-MM): { ...op, funcionamento, equipe, vigente: 'AAAA-MM' | null } — sem vigência, o próprio op */
  function opDoMes(op, ym) {
    if (!op) return op;
    const vs = vigencias(op);
    if (!vs.length) return op;
    let v = null;
    for (const x of vs) if (x.desde <= String(ym || '').slice(0, 7)) v = x;
    return v ? { ...op, funcionamento: v.funcionamento, equipe: v.equipe, vigente: v.desde } : op;
  }
  /** a configuração da loja com as regras do dia (AAAA-MM-DD): para as contas que leem cfg.operacao */
  function cfgDoDia(cfg, iso) {
    if (!cfg || !cfg.operacao || !vigencias(cfg.operacao).length) return cfg;
    return { ...cfg, operacao: opDoMes(cfg.operacao, String(iso || '').slice(0, 7)) };
  }
  /** todas as pessoas das regras (base e vigências), sem repetir o nome: para achar o vendedor de um nome da escala */
  function equipeTodas(op) {
    if (!op) return op && op.equipe;
    const vs = vigencias(op);
    if (!vs.length) return op.equipe;
    const vistos = new Set(), pessoas = [];
    for (const e of [...vs.map((v) => v.equipe).reverse(), op.equipe]) { // as regras mais novas primeiro
      for (const p of (e && e.pessoas) || []) {
        const k = String((p && p.nome) || '').trim().toUpperCase();
        if (k && !vistos.has(k)) { vistos.add(k); pessoas.push(p); }
      }
    }
    return { ...(op.equipe || {}), pessoas, nomes: undefined };
  }
  const API = { opDoMes, cfgDoDia, equipeTodas, vigencias };
  if (typeof module !== 'undefined' && module.exports) { module.exports = API; return; }
  TS.opDoMes = opDoMes; TS.cfgDoDia = cfgDoDia; TS.equipeTodas = equipeTodas; TS.vigencias = vigencias;
})();
