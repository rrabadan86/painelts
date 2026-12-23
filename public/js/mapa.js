/* Mapa de Calor: movimento por dia da semana × hora, pessoas necessárias e escala sugerida */
'use strict';
(function () {
  const { h, fmt, state } = TS;
  // regras do mês (ESC-VIG-01, public/js/vigencia.js); sem ele carregado (teste antigo), as regras de sempre
  const opDoMes = (o, ym) => (TS.opDoMes ? TS.opDoMes(o, ym) : o);
  const vigs = (o) => (TS.vigencias ? TS.vigencias(o) : []);
  const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
  const DIAS_NOME = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
  const DIAS_CURTO = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
  const hm = (s) => +s.slice(0, 2) * 60 + +s.slice(3, 5);
  // escala em blocos de 10 min (entrada, saída e intervalo em qualquer horário de 10 em 10 min)
  const B = 10, NB = 1440 / B, PH = 60 / B, K = 30 / B; // K: quantos blocos cabem em meia hora (as regras foram pensadas em meias horas)
  const ordemSem = (e) => (e && e.inicioSemana === 'seg' ? [0, 1, 2, 3, 4, 5, 6] : [6, 0, 1, 2, 3, 4, 5]); // ordem dos dias na semana da escala
  const hLiq = (m) => `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`; // 8h20, 8h
  const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  /**
   * Faixa do dia em blocos de B (10) min: inclui o bloco da abertura e o do fechamento mesmo quando o horário não é
   * redondo (09:40 → o bloco das 09:30 conta), e guarda os minutos exatos: [bloco inicial, bloco final, abre, fecha].
   */
  const faixaDia = (f) => (f && !f.fechado ? [Math.floor(hm(f.abre) / B), Math.ceil(hm(f.fecha) / B), hm(f.abre), hm(f.fecha)] : null);
  /** cobertura da hora na grade: o menor número de pessoas nos blocos da hora que estão dentro do horário da loja */
  const cobHora = (linha, fx, hr) => { const xs = []; for (let s0 = hr * PH; s0 < hr * PH + PH; s0++) if (!fx || (s0 >= fx[0] && s0 < fx[1])) xs.push(linha[s0]); return xs.length ? Math.min(...xs) : 0; };
  /** turno em minutos: quem abre começa na hora exata da abertura e quem fecha sai na hora exata do fechamento (mesma jornada) */
  /**
   * Intervalo (min) de uma jornada: acima de 7h → "intervalo" da equipe; de 4h a 7h → "intervaloAte8" (o nome ficou o
   * antigo; o limite era 8h até 30/11/2026 — decisão do dono, ESC-INT-7H-01: jornada acima de 7h tem 1h de intervalo)
   * (sem ele, o de antes: acima de 6h o "intervalo", até 6h 30 min); até 4h, sem intervalo.
   */
  const LIMITE_INTERVALO = 420;
  function intervaloMin(e, jorn) {
    if (jorn > LIMITE_INTERVALO) return Math.max(0, +e.intervalo || 0);
    if (jorn > 240) return e.intervaloAte8 != null ? Math.max(0, +e.intervaloAte8 || 0) : jorn > 360 ? Math.max(0, +e.intervalo || 0) : 30;
    return 0;
  }
  /**
   * Blocos de intervalo num turno de len blocos: o intervalo inteiro sempre que sobram mais de 4h de trabalho
   * (dia curto, ex.: domingo 12h–21h, encurta o trabalho, não o intervalo — a CLT pede 1h acima de 6h).
   */
  let IV_CURTO = 30; // intervalo de um turno de 4h a 6h na loja em cálculo (definido por equipeAtual)
  const equipeAtual = (e) => { IV_CURTO = intervaloBloco(e, 300); };
  function intervaloNoTurno(len, intervalo) {
    if (!intervalo) return 0;
    if (len * B - intervalo > 360) return intervalo / B; // ainda mais de 6h de trabalho: intervalo inteiro
    const iv = Math.min(intervalo, IV_CURTO);            // turno de até 6h (dia curto): o intervalo dessa faixa
    if (len * B - iv > 360) return intervalo / B;         // com o intervalo curto passaria de 6h de trabalho: precisa do inteiro (CLT)
    return len * B > 240 ? iv / B : 0;                    // mais de 4h seguidas pede intervalo (CLT); até 4h, sem
  }
  /** intervalo de um turno já em minutos (feriado cortado, ajuste manual): o que a jornada real pede, no meio do turno */
  function pausaDoTurno(ini, fim, e, antes) {
    const dur = fim - ini;
    const ivA = +e.intervalo || 0;
    if (dur <= 240) return null; // até 4h: sem intervalo
    // o menor intervalo que cobre o trabalho que sobra (sempre crescente com o turno): tenta o das faixas de 4h–6h, 6h–7h e acima de 7h
    const cands = [...new Set([intervaloMin(e, 300), intervaloMin(e, 400), intervaloMin(e, LIMITE_INTERVALO + 1), ivA])].filter((x) => x > 0).sort((a, b) => a - b);
    let iv = cands.find((c) => c >= intervaloMin(e, dur - c)) ?? cands[cands.length - 1] ?? 0;
    iv = Math.round(iv / B) * B;
    if (!iv) iv = Math.round(intervaloMin(e, 300) / B) * B; // mais de 4h seguidas: no mínimo o intervalo curto (CLT)
    if (!iv) return null;
    if (antes && antes[1] - antes[0] === iv && antes[0] >= ini + 120 && antes[1] <= fim - 120) return antes; // o de antes ainda serve
    const m = Math.round((ini + (dur - iv) / 2) / B) * B;
    return [m, m + iv];
  }

  /** na escala automática (blocos de 10 min) */
  const intervaloBloco = (e, trabMin) => Math.round(intervaloMin(e, trabMin) / B) * B;
  /** abaixo do mínimo da CLT? (acima de 6h: 1h; de 4h a 6h: 15 min) */
  const abaixoClt = (jorn, int) => (jorn > 360 ? int < 60 : jorn > 240 ? int < 15 : false);
  /** dias de trabalho por semana de cada escala (ESC-4X3-01: 4x3 = 4 dias, 3 folgas) — a conta única da jornada (carga ÷ dias) */
  // modelos de escala: livre (uma semana que se repete), rodízio de domingo com a segunda junto (rodizio) e rodízio só do
  // domingo, sem amarrar a segunda (rodizio-dom, pedido do dono 26/11/2026; ESC-ROD-DOM-01)
  // e "duas folgas seguidas" (rodizio-2, pedido do dono 15/12/2026; ESC-ROD2-01): quem folga no domingo folga também na
  // segunda; quem trabalha no domingo folga segunda e terça. Na segunda ninguém da escala trabalha (quem atende é a proprietária)
  const ehRodizio = (e) => !!e && (e.modelo === 'rodizio' || e.modelo === 'rodizio-dom' || e.modelo === 'rodizio-2');
  const puxaSegunda = (e) => !!e && (e.modelo === 'rodizio' || e.modelo === 'rodizio-2');
  const duasSeguidas = (e) => !!e && e.modelo === 'rodizio-2';
  TS.duasSeguidas = duasSeguidas;
  TS.ehRodizio = ehRodizio;
  const DIAS_ESCALA = { '6x1': 6, '5x2': 5, '4x3': 4 };
  const diasDaEscala = (esc) => DIAS_ESCALA[esc] || 5;
  TS.diasDaEscala = diasDaEscala;
  /** jornada diária acima do que a CLT permite: 8h normais + 2h extras = 10h (art. 59) */
  const JORNADA_MAX = 600;
  TS._intervalo = { intervaloMin, abaixoClt, pausaDoTurno: (...a) => pausaDoTurno(...a), separarPausas: (...a) => separarPausas(...a), LIMITE_INTERVALO };
  /**
   * Replicar/Trazer mês: só vão os ajustes marcados para repetir ("neste e nos próximos <dia da semana>") — em todos os
   * mesmos dias da semana do outro mês. Ajuste pontual fica só no dia dele (decisão do dono). Feriados do destino ficam de fora.
   * Se a mesma pessoa tem ajustes que repetem diferentes no mesmo dia da semana, vale o mais recente.
   * Devolve { 'AAAA-MM-DD': { NOME: ajuste } } (sem filtrar equipe/férias).
   */
  function ajustesQueRepetem(srcYm, dstYm, src, ferDst = new Set()) {
    const wdIso = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay();
    const porWd = new Map(); // dia da semana → { NOME: ajuste }
    for (const d of Object.keys(src || {}).sort()) {
      if (!d.startsWith(srcYm)) continue;
      for (const [nome, a] of Object.entries(src[d] || {})) if (a && a.repete) (porWd.get(wdIso(d)) || porWd.set(wdIso(d), {}).get(wdIso(d)))[nome] = a;
    }
    const nD = new Date(Date.UTC(+dstYm.slice(0, 4), +dstYm.slice(5, 7), 0)).getUTCDate();
    const out = {};
    for (let k = 1; k <= nD; k++) {
      const d = `${dstYm}-${String(k).padStart(2, '0')}`;
      const a = !ferDst.has(d) && porWd.get(wdIso(d));
      if (a && Object.keys(a).length) out[d] = a;
    }
    return out;
  }
  function paraTurno(o, ab) {
    let ini = o.s * B, fim = (o.s + o.len) * B;
    let pausa = o.pausa != null && o.intSlots ? [o.pausa * B, (o.pausa + o.intSlots) * B] : null;
    if (ab && ab.length > 2) {
      let d = 0;
      if (o.s <= ab[0] && ab[2] > ini) d = ab[2] - ini;            // abre: empurra para a hora exata (ex.: 09:30 → 09:40)
      else if (o.s + o.len >= ab[1] && ab[3] < fim) d = ab[3] - fim; // fecha: puxa para a hora exata (ex.: 22:00 → 21:50)
      ini += d; fim += d; if (pausa) pausa = [pausa[0] + d, pausa[1] + d];
      ini = Math.max(ini, ab[2]); fim = Math.min(fim, ab[3]); // turno do dia inteiro: fica dentro do horário
    }
    return { ini, fim, pausa };
  }

  const PADRAO = () => ({
    funcionamento: Object.fromEntries(DIAS.map((d) => [d, { abre: '10:00', fecha: d === 'dom' ? '18:00' : '22:00', fechado: false }])),
    equipe: { funcionarios: 3, cargaSemanal: 44, escala: '5x2', intervalo: 60, capacidade: 4, nomes: [] },
  });
  TS.operacaoPadrao = PADRAO;

  /** configuração de horário/equipe da loja (cópia para simular sem salvar) */
  function operacaoDaLoja() {
    const db = TS.db;
    if (!state.loja || state.loja === 'todas') return null;
    const m = (db.metas || []).find((x) => x.id === state.loja) || (db.metas || [])[0];
    return m ? { op: JSON.parse(JSON.stringify(m.operacao || PADRAO())), salva: !!m.operacao, id: m.id, nome: m.nome } : null;
  }

  // ---------- agregação ----------
  /** cupons do filtro com hora: [{ day, wd, min, vt, qtd }] */
  function cupons(base) {
    const db = TS.db, m = new Map();
    let semHora = 0;
    for (const i of base) {
      const k = TS.chaveCupom(i);
      let c = m.get(k);
      if (!c) { c = { day: db.day[i], wd: db.wd[i], min: db.min[i] ?? null, vt: 0, qtd: 0 }; m.set(k, c); }
      c.vt += db.vt[i] || 0; c.qtd += TS.qtdItem(i);
      if (c.min == null && db.min[i] != null) c.min = db.min[i];
    }
    const lista = [...m.values()];
    for (const c of lista) if (c.min == null) semHora++;
    return { lista: lista.filter((c) => c.min != null), total: lista.length, semHora };
  }

  /** grade [dia 0-6][hora 0-23] com média por dia, total e percentil 80 (para dimensionar a equipe) */
  function grade(cs, de, ate, metrica, ehFeriado) {
    const val = (c) => (metrica === 'vt' ? c.vt : metrica === 'qtd' ? c.qtd : 1);
    // quantos dias de cada dia da semana existem no período
    const nDias = Array(7).fill(0), datas = Array.from({ length: 7 }, () => []);
    for (let d = de; d <= ate; d++) { if (ehFeriado && ehFeriado(d)) continue; const wd = (new Date(d * 86400000).getUTCDay() + 6) % 7; nDias[wd]++; datas[wd].push(d); }
    const tot = Array.from({ length: 7 }, () => Array(24).fill(0));
    const porData = new Map(); // "day|hora" -> cupons (sempre contagem, para a equipe)
    for (const c of cs) {
      const hr = Math.floor(c.min / 60);
      tot[c.wd][hr] += val(c);
      const k = c.day + '|' + hr;
      porData.set(k, (porData.get(k) || 0) + 1);
    }
    const media = tot.map((row, wd) => row.map((v) => (nDias[wd] ? v / nDias[wd] : 0)));
    const p80 = Array.from({ length: 7 }, (_, wd) => Array.from({ length: 24 }, (_, hr) => {
      const xs = datas[wd].map((d) => porData.get(d + '|' + hr) || 0).sort((a, b) => a - b);
      if (!xs.length) return 0;
      const pos = (xs.length - 1) * 0.8, b = Math.floor(pos);
      return xs[b] + (xs[Math.min(b + 1, xs.length - 1)] - xs[b]) * (pos - b);
    }));
    return { tot, media, p80, nDias };
  }

  /** pessoas necessárias em cada hora aberta: pelo menos 1; mais quando o movimento de pico passa da capacidade */
  function necessidade(p80, op) {
    const cap = op.equipe.capacidade || 4;
    return DIAS.map((d, wd) => {
      const f = op.funcionamento[d];
      return Array.from({ length: 24 }, (_, hr) => {
        if (!f || f.fechado) return 0;
        const ini = hr * 60, fim = ini + 60;
        if (fim <= hm(f.abre) || ini >= hm(f.fecha)) return 0;
        const minimo = Math.max(1, (op.equipe.minimoDia && op.equipe.minimoDia[d]) || 1);
        return Math.max(minimo, Math.ceil(p80[wd][hr] / cap - 0.15));
      });
    });
  }

  // ---------- escala sugerida (gulosa, em blocos de 30 min) ----------
  /** soma (+1) ou tira (−1) o turno `o` da cobertura do dia, sem contar o intervalo */
  function marcar(cobDia, o, d) {
    for (let x = o.s; x < o.s + o.len; x++) if (!(o.pausa != null && x >= o.pausa && x < o.pausa + o.intSlots)) cobDia[x] += d;
  }
  /** onde o intervalo pode ficar num turno que começa em `s` (perto do meio, longe das pontas) */
  function pausasPossiveis(s, len, intSlots) {
    if (!intSlots) return [null];
    const out = [];
    for (let x = s + Math.floor(len / 2) - 2 * K; x <= s + Math.floor(len / 2) + K; x++) {
      if (x < s + 4 * K || x + intSlots > s + len - 4 * K) continue;
      out.push(x);
    }
    return out.length ? out : [s + Math.floor((len - intSlots) / 2)];
  }
  /** o que falta no dia com o turno `c` somado: horário vazio pesa muito mais que horário abaixo da necessidade */
  function custoDia(needDia, cobDia, c) {
    let t = 0;
    for (let x = 0; x < needDia.length; x++) {
      if (!needDia[x]) continue;
      const tem = cobDia[x] + (x >= c.s && x < c.s + c.len && !(c.pausa != null && x >= c.pausa && x < c.pausa + c.intSlots) ? 1 : 0);
      if (tem === 0) t += 100; else if (tem < needDia[x]) t += needDia[x] - tem;
    }
    return t;
  }
  function montarEscala(need, op, nFunc) {
    const e = op.equipe;
    equipeAtual(e);
    const diasTrab = diasDaEscala(e.escala);
    const jornada = (e.cargaSemanal * 60) / diasTrab; // jornada diária exata (ex.: 44h na 5x2 = 8h48; 40h na 4x3 = 10h)
    const trabMin = Math.round(jornada / B) * B; // na escala, arredondada para blocos de 10 min
    const intervalo = intervaloBloco(e, trabMin);
    const abertura = DIAS.map((d) => faixaDia(op.funcionamento[d]));
    // precisa de gente só dentro do horário da loja: com abertura 09:40, os blocos das 09:00–09:40 não contam
    const slotsNeed = need.map((row, wd) => Array.from({ length: NB }, (_, s) => (abertura[wd] && s >= abertura[wd][0] && s < abertura[wd][1] ? row[Math.floor(s / PH)] : 0)));
    const cob = Array.from({ length: 7 }, () => Array(NB).fill(0));
    const pessoas = [];
    const maxF = Math.max(1, Math.min(10, Math.round(+e.maxFolgaDia || 1)));
    const folgasDia = Array(7).fill(0);
    const prefs = Array.from({ length: nFunc }, (_, i) => ((e.pessoas && e.pessoas[i]) || {}).turno);
    for (let p = 0; p < nFunc; p++) {
      const opcoes = [];
      for (let wd = 0; wd < 7; wd++) {
        const ab = abertura[wd];
        if (!ab) { opcoes.push(null); continue; }
        const [a, b] = ab;
        const len = Math.min(b - a, (trabMin + intervalo) / B);
        const intSlots = intervaloNoTurno(len, intervalo); // dia curto: encurta o trabalho, não o intervalo
        let melhor = null;
        for (let s = a; s + len <= b; s++) {
          // intervalo: no meio do turno, onde a necessidade é menor
          let pausa = null;
          if (intSlots) {
            let menor = Infinity;
            for (let x = s + Math.floor(len / 2) - 2 * K; x <= s + Math.floor(len / 2) + K; x++) {
              if (x < s + 4 * K || x + intSlots > s + len - 4 * K) continue;
              const v = slotsNeed[wd][x] - cob[wd][x];
              if (v < menor) { menor = v; pausa = x; }
            }
            if (pausa == null) pausa = s + Math.floor((len - intSlots) / 2);
          }
          let ganho = 0;
          for (let x = s; x < s + len; x++) {
            if (pausa != null && x >= pausa && x < pausa + intSlots) continue;
            const falta = slotsNeed[wd][x] - cob[wd][x];
            ganho += falta > 0 ? (cob[wd][x] === 0 ? 3 : 1) : 0; // cobrir horário vazio vale mais
          }
          ganho += 2 * K * encaixe(prefs[p], s, len, ab); // preferência de turno (menos que cobrir horário vazio)
          if (!melhor || ganho > melhor.ganho) melhor = { ganho, s, len, pausa, intSlots };
        }
        opcoes.push(melhor);
      }
      // trabalha nos dias de maior ganho; folga nos demais
      const ordem = opcoes.map((o, wd) => [o ? o.ganho : -1, wd]).filter(([g]) => g >= 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
      // folga nos dias de menor ganho, sem passar do limite de folgas no mesmo dia
      const nOff = Math.max(0, ordem.length - diasTrab);
      const porFolga = ordem.slice().sort((x, y) => ((folgasDia[x[1]] >= maxF) - (folgasDia[y[1]] >= maxF)) || x[0] - y[0] || folgasDia[x[1]] - folgasDia[y[1]]);
      const off = new Set(porFolga.slice(0, nOff).map(([, wd]) => wd));
      off.forEach((wd) => { folgasDia[wd]++; });
      const trab = new Set(ordem.filter(([, wd]) => !off.has(wd)).map(([, wd]) => wd));
      const escolhidas = opcoes.map((o, wd) => {
        if (!o || !trab.has(wd)) return null;
        marcar(cob[wd], o, 1);
        return o;
      });
      pessoas.push(escolhidas);
    }
    // acerto da gulosa (ESC-14): quem veio antes escolheu sem saber dos outros; no dia com horário vazio, move o turno
    // e o intervalo de cada pessoa enquanto isso diminuir o que falta, sem piorar a preferência de turno dela
    // (às vezes é preciso mexer em duas de uma vez: uma vai para o fechamento e a outra troca o intervalo de lugar)
    for (let wd = 0; wd < 7; wd++) {
      const ab = abertura[wd];
      if (!ab) continue;
      const nd = slotsNeed[wd], cd = cob[wd];
      const vazio = () => nd.some((v, x) => v > 0 && cd[x] === 0);
      for (let r = 0; r < 4 && vazio(); r++) {
        let mudou = false;
        for (let p = 0; p < nFunc && vazio(); p++) {
          const o = pessoas[p][wd];
          if (!o) continue;
          const prefAgora = encaixe(prefs[p], o.s, o.len, ab);
          marcar(cd, o, -1);
          let melhor = null, mNota = custoDia(nd, cd, o);
          for (let s = ab[0]; s + o.len <= ab[1]; s++) {
            if (encaixe(prefs[p], s, o.len, ab) < prefAgora - 1e-9) continue; // não piora a preferência de turno
            for (const pausa of pausasPossiveis(s, o.len, o.intSlots)) {
              const c = { ...o, s, pausa };
              const n = custoDia(nd, cd, c);
              if (n < mNota) { melhor = { c }; mNota = n; }
              // junto: o intervalo de outra pessoa do dia muda de lugar
              for (let q = 0; q < nFunc; q++) {
                const oq = pessoas[q][wd];
                if (q === p || !oq || oq.pausa == null) continue;
                for (const pq of pausasPossiveis(oq.s, oq.len, oq.intSlots)) {
                  if (pq === oq.pausa) continue;
                  const nq = { ...oq, pausa: pq };
                  marcar(cd, oq, -1); marcar(cd, nq, 1);
                  const n2 = custoDia(nd, cd, c);
                  marcar(cd, nq, -1); marcar(cd, oq, 1);
                  if (n2 < mNota) { melhor = { c, q, nq }; mNota = n2; }
                }
              }
            }
          }
          if (melhor) {
            mudou = true;
            pessoas[p][wd] = melhor.c;
            if (melhor.nq) { marcar(cd, pessoas[melhor.q][wd], -1); pessoas[melhor.q][wd] = melhor.nq; marcar(cd, melhor.nq, 1); }
          }
          marcar(cd, pessoas[p][wd], 1);
        }
        if (!mudou) break;
      }
    }
    for (let p = 0; p < nFunc; p++) pessoas[p] = pessoas[p].map((o, wd) => (o ? paraTurno(o, abertura[wd]) : null));
    // troca turnos do mesmo dia entre pessoas quando respeita melhor as preferências
    for (let wd = 0; wd < 7; wd++) {
      const ab = abertura[wd];
      if (!ab) continue;
      const lista = pessoas.map((t, i) => (t[wd] ? { i, pref: prefs[i], o: { s: t[wd].ini / B, len: (t[wd].fim - t[wd].ini) / B, t: t[wd] } } : null)).filter(Boolean);
      trocarPorPreferencia(lista, ab);
      lista.forEach((x) => { pessoas[x.i][wd] = x.o.t; });
    }
    // faltas
    let descoberto = 0, abaixo = 0;
    const faltas = Array.from({ length: 7 }, () => Array(NB).fill(0));
    for (let wd = 0; wd < 7; wd++) for (let s = 0; s < NB; s++) {
      const f = slotsNeed[wd][s] - cob[wd][s];
      if (slotsNeed[wd][s] > 0 && f > 0) { faltas[wd][s] = f; if (cob[wd][s] === 0) descoberto += B / 60; else abaixo += B / 60; } // horas (cada bloco = B min)
    }
    return { pessoas, cob, faltas, descoberto, abaixo, trabMin, jornada, intervalo, diasTrab };
  }

  /** menor equipe que cobre todos os horários (e a que cobre também os picos) */
  function equipeIdeal(need, op) {
    let soAberto = null, tudo = null;
    const rod = ehRodizio(op.equipe);
    for (let n = 1; n <= 15; n++) {
      const r = rod ? resumoRodizio(montarRodizio(need, op, Array.from({ length: n }, (_, i) => ({ nome: `P${i + 1}`, folga: 'auto', folga2: 'auto' })))) : montarEscala(need, op, n);
      if (soAberto == null && r.descoberto === 0) soAberto = n;
      if (r.descoberto === 0 && r.abaixo === 0) { tudo = n; break; }
    }
    return { soAberto, tudo };
  }

  /** equipe com nome e folgas fixas (completa até o número de funcionários) */
  function pessoasDe(e) {
    return Array.from({ length: e.funcionarios || 1 }, (_, i) => {
      const p = (e.pessoas && e.pessoas[i]) || {};
      const vend = typeof p.vendedor === 'string' ? p.vendedor.trim().toUpperCase() : ''; // ESC-19: vendedor no AppNext ('' = mesmo nome)
      const ini = typeof p.inicio === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.inicio) ? p.inicio : ''; // ESC-INI-01: na escala desde ('' = sempre)
      return { nome: p.nome || (e.nomes && e.nomes[i]) || `Pessoa ${i + 1}`, folga: p.folga || 'auto', folga2: p.folga2 || 'auto', turno: p.turno === 'manha' || p.turno === 'noite' ? p.turno : 'tanto', ...(vend ? { vendedor: vend } : {}), ...(ini ? { inicio: ini } : {}) };
    });
  }
  /** quanto um turno combina com a preferência (0 a 1): manhã = começar cedo, noite = terminar no fechamento */
  function encaixe(pref, s0, len, ab) {
    if (!ab || (pref !== 'manha' && pref !== 'noite')) return 0;
    const vao = ab[1] - len - ab[0];
    if (vao <= 0) return 0;
    const t = Math.min(1, Math.max(0, (s0 - ab[0]) / vao));
    return pref === 'manha' ? 1 - t : t;
  }
  const PESO_PREF = 6; // vale menos que deixar a loja sozinha, mais que reforço de pico
  /** troca turnos entre duas pessoas do mesmo dia quando a troca respeita melhor as preferências (a cobertura não muda) */
  function trocarPorPreferencia(lista, ab) {
    // lista: [{ pref, o: {s,len,...} }]
    for (let r = 0; r < 3; r++) {
      let mudou = false;
      for (let a = 0; a < lista.length; a++) for (let b = a + 1; b < lista.length; b++) {
        const A = lista[a], B = lista[b];
        if (!A.o || !B.o) continue;
        const agora = encaixe(A.pref, A.o.s, A.o.len, ab) + encaixe(B.pref, B.o.s, B.o.len, ab);
        const trocado = encaixe(A.pref, B.o.s, B.o.len, ab) + encaixe(B.pref, A.o.s, A.o.len, ab);
        if (trocado > agora + 1e-9) { const t = A.o; A.o = B.o; B.o = t; mudou = true; }
      }
      if (!mudou) break;
    }
  }
  TS.pessoasEquipe = pessoasDe;
  const mdc = (a, b) => (b ? mdc(b, a % b) : a);

  /** melhor turno de uma pessoa num dia, dada a cobertura atual (blocos de B min) */
  function melhorTurno(wd, cob, slotsNeed, abertura, trabMin, intervalo, pref) {
    const ab = abertura[wd];
    if (!ab) return null;
    const [a, b] = ab;
    const len = Math.min(b - a, (trabMin + intervalo) / B);
    const intSlots = intervaloNoTurno(len, intervalo); // dia curto: encurta o trabalho, não o intervalo
    // horários das pontas (abertura/fechamento) só são cobertos por poucos turnos: valem mais
    const nIni = Math.max(1, b - len - a + 1);
    const raro = (x) => { const lo = Math.max(a, x - len + 1), hi = Math.min(b - len, x); return 1 + 4 / Math.max(1, Math.ceil(Math.min(nIni, hi - lo + 1) / K)); };
    let melhor = null;
    for (let s0 = a; s0 + len <= b; s0++) {
      let pausa = null;
      if (intSlots) {
        let menor = Infinity;
        for (let x = s0 + Math.floor(len / 2) - 2 * K; x <= s0 + Math.floor(len / 2) + K; x++) {
          if (x < s0 + 4 * K || x + intSlots > s0 + len - 4 * K) continue;
          const v = slotsNeed[wd][x] - cob[wd][x];
          if (v < menor) { menor = v; pausa = x; }
        }
        if (pausa == null) pausa = s0 + Math.floor((len - intSlots) / 2);
      }
      let ganho = 0;
      for (let x = s0; x < s0 + len; x++) {
        if (pausa != null && x >= pausa && x < pausa + intSlots) continue;
        const falta = slotsNeed[wd][x] - cob[wd][x];
        ganho += falta > 0 ? (cob[wd][x] === 0 ? 10 * raro(x) : 1) : 0;
      }
      ganho += PESO_PREF * K * encaixe(pref, s0, len, ab);
      if (!melhor || ganho > melhor.ganho) melhor = { ganho, s: s0, len, pausa, intSlots };
    }
    return melhor;
  }

  /**
   * Rodízio de domingo (semana de domingo a sábado):
   *  - no domingo trabalham pelo menos o mínimo do dia (e o que o movimento pedir); as folgas de domingo giram igualmente;
   *  - quem folga no domingo folga também na segunda;
   *  - quem trabalha no domingo folga no seu dia fixo (na 5x2, também no 2º dia fixo; na 4x3, mais um dia automático).
   * Devolve um ciclo de semanas que se repete.
   */
  function montarRodizio(need, op, pessoas) {
    const e = op.equipe, N = pessoas.length;
    equipeAtual(e);
    const diasBase = diasDaEscala(e.escala);
    const nFolgas = 7 - diasBase; // folgas por semana: 6x1 = 1, 5x2 = 2, 4x3 = 3
    const jornada = (e.cargaSemanal * 60) / diasBase;
    const trabMin = Math.round(jornada / B) * B;
    const intervalo = intervaloBloco(e, trabMin);
    const abertura = DIAS.map((d) => faixaDia(op.funcionamento[d]));
    // ESC-ROD2-01: no modelo de duas folgas seguidas a segunda fica sem ninguém da escala (não falta gente)
    if (duasSeguidas(e)) need = need.map((row, wd) => (wd === 0 ? row.map(() => 0) : row));
    const slotsNeed = need.map((row, wd) => Array.from({ length: NB }, (_, x) => (abertura[wd] && x >= abertura[wd][0] && x < abertura[wd][1] ? row[Math.floor(x / PH)] : 0)));
    const DOM = 6, SEG = 0;
    const fechadosSem = [0, 1, 2, 3, 4, 5, 6].filter((wd) => !abertura[wd]);
    const domAberto = !!abertura[DOM];
    // quantas pessoas no domingo
    // no máximo maxF pessoas de folga no mesmo dia (domingo incluído)
    const maxF = Math.max(1, Math.min(10, Math.round(+e.maxFolgaDia || 1)));
    const kDom = domAberto ? Math.min(N, Math.max(Math.max(...need[DOM]), N - maxF)) : 0;
    const folgamDom = N - kDom;
    // ciclo inteiro até 16 semanas: com 8 de teto, a 9ª pessoa nunca folgava no domingo (B-05)
    const L = folgamDom > 0 && kDom > 0 ? Math.min(16, N / mdc(N, folgamDom)) : 1;
    // dias fixos automáticos: espalha nos dias de menor movimento (ter a sáb; segunda já recebe quem folga no domingo)
    const somaDia = need.map((r) => r.reduce((a, b) => a + b, 0));
    const usados = Array(7).fill(0);
    pessoas.forEach((p) => { [p.folga, p.folga2].forEach((f) => { const i = DIAS.indexOf(f); if (i >= 0) usados[i]++; }); });
    const escolher = (evitar) => {
      let best = null;
      for (let wd = 1; wd <= 5; wd++) {
        if (evitar.includes(wd) || !abertura[wd]) continue;
        const custo = somaDia[wd] + usados[wd] * 8;
        if (best == null || custo < best[0]) best = [custo, wd];
      }
      if (best == null) for (let wd = 0; wd <= 5; wd++) if (!evitar.includes(wd)) { best = [0, wd]; break; }
      usados[best[1]]++;
      return best[1];
    };
    const fixos = pessoas.map((p) => {
      const f1 = p.folga !== 'auto' ? DIAS.indexOf(p.folga) : escolher([]);
      const f2 = nFolgas < 2 ? null : p.folga2 !== 'auto' ? DIAS.indexOf(p.folga2) : escolher([f1]);
      const f3 = nFolgas < 3 ? null : escolher([f1, f2]); // 4x3: a 3ª folga é sempre automática
      return [f1, f2, f3];
    });
    const semanas = [];
    const seg = semanaSeg(e);
    // quem folga no domingo de cada semana do ciclo (gira igualmente)
    const domDe = (w) => { const f = new Set(); if (domAberto) for (let j = 0; j < folgamDom; j++) f.add((((w % L) + L) % L * folgamDom + j) % N); return f; };
    // no máximo 6 dias de trabalho seguidos (ESC-7DIAS-01, pedido do dono 26/11/2026; DSR da CLT): cada semana olha quantos
    // dias a pessoa já vem trabalhando no fim da semana anterior (`cauda`) e põe a primeira folga cedo o bastante. O ciclo
    // do rodízio se repete, então a 1ª semana depende da última: duas passadas (a 2ª começa com a cauda da última semana).
    const MAX_SEGUIDOS = 6;
    const ORD_SEM = seg ? [0, 1, 2, 3, 4, 5, 6] : [DOM, 0, 1, 2, 3, 4, 5];
    const posSem = (wd) => ORD_SEM.indexOf(wd);
    let cauda0 = pessoas.map(() => 0);
    for (let passada = 0; passada < 2; passada++) {
    semanas.length = 0;
    const cauda = cauda0.slice();
    for (let w = 0; w < L; w++) {
      const folgaDom = domAberto ? domDe(w) : new Set(pessoas.map((_, i) => i));
      // semana de segunda a domingo: a segunda desta semana é a folga de quem folgou no domingo da semana anterior
      const segDoAnterior = seg && domAberto ? domDe(w - 1) : null;
      const cob = Array.from({ length: 7 }, () => Array(NB).fill(0));
      const turnosP = pessoas.map(() => Array(7).fill(null));
      const motivos = pessoas.map(() => Array(7).fill(''));
      // folgas da semana: quem folga no domingo folga também na segunda; os demais folgam no(s) dia(s) fixo(s).
      // Dia "automático" é escolhido semana a semana, sem passar do limite de folgas no mesmo dia.
      const cont = Array(7).fill(0);
      const offs = pessoas.map(() => new Set());
      const folgasSem = pessoas.map(() => []);
      pessoas.forEach((_, i) => {
        if (!domAberto) { offs[i].add(DOM); motivos[i][DOM] = 'Fechado'; return; }
        if (duasSeguidas(e)) {
          // ESC-ROD2-01: sempre 2 dias seguidos — folgou no domingo: domingo e segunda; trabalhou: segunda e terça
          const folgouDom = seg ? segDoAnterior.has(i) : folgaDom.has(i);
          if (folgaDom.has(i)) { offs[i].add(DOM); cont[DOM]++; motivos[i][DOM] = 'Folga (rodízio)'; }
          offs[i].add(SEG); cont[SEG]++; motivos[i][SEG] = folgouDom ? 'Folga (após domingo)' : 'Folga (segunda e terça)';
          if (!folgouDom) { offs[i].add(1); cont[1]++; motivos[i][1] = 'Folga (segunda e terça)'; }
          return;
        }
        if (!puxaSegunda(e)) { if (folgaDom.has(i)) { offs[i].add(DOM); cont[DOM]++; motivos[i][DOM] = 'Folga (rodízio)'; } } // só o domingo
        else if (seg) {
          if (folgaDom.has(i)) { offs[i].add(DOM); cont[DOM]++; motivos[i][DOM] = 'Folga (rodízio)'; }
          if (segDoAnterior.has(i)) { offs[i].add(SEG); cont[SEG]++; motivos[i][SEG] = 'Folga (após domingo)'; }
        } else if (folgaDom.has(i)) { offs[i].add(DOM); offs[i].add(SEG); cont[DOM]++; cont[SEG]++; motivos[i][DOM] = 'Folga (rodízio)'; motivos[i][SEG] = 'Folga (após domingo)'; }
      });
      // folgas que ainda faltam na semana (6x1: 1; 5x2: 2; 4x3: 3), descontando as que o domingo já deu
      // dia em que a loja fecha conta como folga para todos (5x2 com segunda fechada: 5 dias, não 4)
      // 6x1 (ESC-7DIAS-01): com uma folga por semana e no máximo 6 dias seguidos, a folga teria de cair sempre no mesmo dia;
      // por isso o domingo/segunda do rodízio é folga a mais e a folga da semana continua (senão alguém passaria de 6 dias)
      const precisa = (i) => (duasSeguidas(e) ? 0 : nFolgas === 1 ? (fechadosSem.length ? 0 : 1) : Math.max(0, nFolgas - new Set([...offs[i], ...fechadosSem]).size));
      const manuais = (i) => [pessoas[i].folga, pessoas[i].folga2].filter((f) => f && f !== 'auto').length;
      const ordemP = pessoas.map((_, i) => i).sort((x, y) => manuais(y) - manuais(x) || ((x - w + N * 9) % N) - ((y - w + N * 9) % N));
      // limite de folgas no dia (ESC-10, pedido do dono 26/11/2026): o máximo de folgas E o mínimo de pessoas na loja
      // (o mínimo já está em need). A folga fixa respeita os dois: dia cheio → a folga vai para outro dia.
      const capFolga = (wd) => Math.max(0, Math.min(maxF, N - Math.max(1, ...need[wd])));
      // posição (na ordem da semana) até a qual a pessoa precisa de um descanso para não passar de 6 dias seguidos
      const limCedo = (i) => MAX_SEGUIDOS - cauda[i];
      const descansaAte = (i, lim) => ORD_SEM.some((wd, p) => p <= lim && (offs[i].has(wd) || !abertura[wd]));
      for (const i of ordemP) {
        // a folga fixa é "quando trabalha no domingo": quem folga no domingo do rodízio usa só a 2ª folga (ou a automática)
        const cfgDias = offs[i].has(DOM) && folgaDom.has(i) ? [pessoas[i].folga2] : [pessoas[i].folga, pessoas[i].folga2];
        // contado antes: cada folga marcada aumenta offs[i]. Sem descanso a tempo (o rodízio deu a folga no fim da semana),
        // ganha uma folga a mais cedo: a lei dos 6 dias vale mais que o número de folgas da escala
        const precisa0 = precisa(i);
        const nPrecisa = Math.max(precisa0, descansaAte(i, limCedo(i)) ? 0 : 1);
        for (let j = 0; j < nPrecisa; j++) {
          let d = cfgDias[j] && cfgDias[j] !== 'auto' ? DIAS.indexOf(cfgDias[j]) : -1;
          const cedo = !descansaAte(i, limCedo(i)); // ainda falta uma folga cedo nesta semana
          const tarde = cedo && d >= 0 && posSem(d) > limCedo(i);
          const cheia = d >= 0 && !offs[i].has(d) && (cont[d] >= capFolga(d) || tarde);
          const manual = d >= 0 && !offs[i].has(d) && !cheia;
          if (!manual) {
            let best = null;
            for (let wd = 0; wd <= 6; wd++) {
              if (offs[i].has(wd) || !abertura[wd] || (wd === DOM && !(cedo && posSem(DOM) <= limCedo(i)))) continue; // domingo só para não passar de 6 dias
              const custo = (cont[wd] >= N - Math.max(1, ...need[wd]) ? 1e8 : 0) + (cedo ? (posSem(wd) > limCedo(i) ? 1e7 * (posSem(wd) - limCedo(i)) : (limCedo(i) - posSem(wd)) * 30) : 0) + (cont[wd] >= capFolga(wd) ? 1e6 : 0) + (wd === fixos[i][j] && !cheia ? 0 : 100) + somaDia[wd] + cont[wd] * 20
                // a última folga da semana não muito cedo: dias seguidos no fim da semana apertam o começo da próxima (domingo e segunda do rodízio)
                + (j === nPrecisa - 1 ? Math.max(0, 6 - posSem(wd) - 2) * 40 : 0);
              if (!best || custo < best[0]) best = [custo, wd];
            }
            if (!best) continue;
            d = best[1];
          }
          offs[i].add(d); cont[d]++; folgasSem[i].push(d);
          motivos[i][d] = manual ? 'Folga fixa' : tarde && !(cont[DIAS.indexOf(cfgDias[j])] >= capFolga(DIAS.indexOf(cfgDias[j]))) ? 'Folga (para não passar de 6 dias seguidos)' : cheia ? `Folga (a fixa de ${DIAS_NOME[DIAS.indexOf(cfgDias[j])].toLowerCase()} já tinha o máximo de folgas)` : cedo && (j >= precisa0 || (d !== fixos[i][j] && fixos[i][j] != null && posSem(fixos[i][j]) > limCedo(i))) ? 'Folga (para não passar de 6 dias seguidos)' : 'Folga';
        }
      }
      // ESC-ROD2-01: segunda e terça são as folgas do modelo (o máximo por dia vale para o domingo)
      const excesso = [0, 1, 2, 3, 4, 5, 6].filter((wd) => abertura[wd] && cont[wd] > maxF && !(duasSeguidas(e) && wd !== DOM));
      const trabalha = pessoas.map((_, i) => [0, 1, 2, 3, 4, 5, 6].filter((wd) => !offs[i].has(wd) && abertura[wd]));
      // primeiro o domingo (garante o mínimo), depois os outros dias; cada dia, pessoa por pessoa,
      // e depois algumas rodadas de ajuste (cada pessoa refaz o turno vendo os colegas) para fechar buracos
      const aplica = (wd, o, sinal) => { for (let x = o.s; x < o.s + o.len; x++) if (!(o.pausa != null && x >= o.pausa && x < o.pausa + o.intSlots)) cob[wd][x] += sinal; };
      for (const wd of [DOM, 0, 1, 2, 3, 4, 5]) {
        const doDia = [];
        pessoas.forEach((_, i) => {
          if (!trabalha[i].includes(wd)) return;
          const o = melhorTurno(wd, cob, slotsNeed, abertura, trabMin, intervalo, pessoas[i].turno);
          if (!o) return;
          aplica(wd, o, 1); doDia.push([i, o]);
        });
        for (let rodada = 0; rodada < 3; rodada++) {
          for (const par of doDia) { aplica(wd, par[1], -1); par[1] = melhorTurno(wd, cob, slotsNeed, abertura, trabMin, intervalo, pessoas[par[0]].turno); aplica(wd, par[1], 1); }
        }
        { const lista = doDia.map(([i, o]) => ({ pref: pessoas[i].turno, o })); trocarPorPreferencia(lista, abertura[wd]); lista.forEach((x, k) => { doDia[k][1] = x.o; }); }
        for (const [i, o] of doDia) turnosP[i][wd] = paraTurno(o, abertura[wd]);
      }
      let descoberto = 0, abaixo = 0;
      const problemas = [];
      for (let wd = 0; wd < 7; wd++) {
        let ini = null, pior = null;
        for (let x = 0; x <= NB; x++) {
          const n = x < NB ? slotsNeed[wd][x] : 0, c = x < NB ? cob[wd][x] : 0;
          const falta = n > 0 && c < n;
          if (falta) { if (c === 0) descoberto += B / 60; else abaixo += B / 60; if (ini == null) { ini = x; pior = { c, n }; } else if (c < pior.c) pior = { c, n }; }
          if (!falta && ini != null) { problemas.push({ wd, ini: ini * B, fim: x * B, c: pior.c, n: pior.n }); ini = null; }
        }
      }
      // dias seguidos de trabalho no fim desta semana (descanso = folga ou loja fechada), para a próxima
      pessoas.forEach((_, i) => {
        let n = 0;
        for (let p = 6; p >= 0; p--) { const wd = ORD_SEM[p]; if (offs[i].has(wd) || !abertura[wd]) break; n++; }
        cauda[i] = n === 7 ? cauda[i] + 7 : n;
      });
      semanas.push({ turnosP, motivos, cob, descoberto, abaixo, problemas, folgaDom, folgasSem, excesso });
    }
    if (passada === 0) cauda0 = cauda.slice();
    }
    // quem ainda passa de 6 dias seguidos (regras que não cabem juntas): conta duas voltas do ciclo
    const seguidos = [];
    pessoas.forEach((p, i) => {
      let n = 0, max = 0;
      for (let volta = 0; volta < 2; volta++) for (const sem of semanas) for (const wd of ORD_SEM) { if (sem.turnosP[i][wd]) { n++; max = Math.max(max, n); } else n = 0; }
      if (max > MAX_SEGUIDOS) seguidos.push(`${p.nome} (${Math.min(max, 99)} dias)`);
    });
    return { semanas, L, kDom, folgamDom, trabMin, jornada, intervalo, diasBase, fixos, maxF, seguidos };
  }
  TS._escala = { montarRodizio: (...a) => montarRodizio(...a), montarEscala: (...a) => montarEscala(...a), ajustesQueRepetem, B, PH };
  const resumoRodizio = (r) => ({ descoberto: r.semanas.reduce((s, w) => s + w.descoberto, 0), abaixo: r.semanas.reduce((s, w) => s + w.abaixo, 0) });

  // ---------- editor de horário e equipe (usado aqui e em Configurações) ----------
  /** vendedores da loja escolhida, pelas vendas já carregadas: [{ nome, ultima (AAAA-MM-DD) }] (sem "SEM VENDEDOR") */
  function vendedoresDasVendas() {
    const db = TS.db;
    if (!db || !db.n || !state.loja || state.loja === 'todas') return [];
    const ult = new Map();
    for (const i of TS.filtrar({ ignorar: ['datas', 'vendedores', 'grupos', 'cats', 'produto'] })) {
      const v = String(db.D.vendedor[db.vend[i]] || '').trim();
      if (v && !/^SEM VENDEDOR$/i.test(v) && !(ult.get(v) >= db.day[i])) ult.set(v, db.day[i]);
    }
    return [...ult].map(([nome, d]) => ({ nome, ultima: TS.dayToIso(d) }));
  }
  const DIAS_ATIVO_VEND = 90; // o mesmo "ativo" das regras de comissão (venda nos últimos 90 dias)
  const DICA_VEND_APPNEXT = 'O vendedor desta pessoa no AppNext (como aparece nas vendas). Use quando o nome na escala é diferente (ex.: "Gabi" na escala e GABRIELLY no AppNext): as férias, a meta de hoje pelas horas, o rendimento da equipe e o banco de horas passam a achar a pessoa por ele. "— mesmo nome —" = o nome da escala já é o do AppNext. A lista traz quem vendeu nos últimos 90 dias.';

  const DICA_INICIO = 'Dia em que a pessoa começou na loja. Antes dele ela não aparece na escala (dias com "—"), não conta em "Deveria trabalhar", na diferença do mês, no banco de horas nem na meta de hoje. Vazio = está desde sempre (todos os meses).';
  /** editor de horário e equipe. opts.vendedores = [{ nome, ultima }] da loja (Configurações manda a lista do servidor; sem ela, as vendas carregadas) */
  /** necessidade e escala-modelo de um conjunto de regras (ESC-VIG-01: um por regras que valem em algum mês) */
  function planoDe(o, p80) {
    const need = necessidade(p80, o);
    if (ehRodizio(o.equipe)) { const rr = montarRodizio(need, o, pessoasDe(o.equipe)); return { op: o, need, semanas: rr.semanas, L: rr.L }; }
    return { op: o, need, semanas: [{ turnosP: montarEscala(need, o, o.equipe.funcionarios).pessoas, motivos: null }], L: 1 };
  }
  const ymTxt = (ym) => `${TS.MESES_LONGOS[+ym.slice(5, 7) - 1].slice(0, 3).toLowerCase()}/${ym.slice(0, 4)}`;
  const ymMenos1 = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
  /** as regras em edição (ESC-VIG-01): as de base (o próprio op) ou uma vigência "a partir de…" (o objeto dela, para editar no lugar) */
  function regrasSel(opRaiz, chave) {
    const d = (state.opVig || {})[chave || ''] || '';
    return (d && (opRaiz.vigencias || []).find((v) => v && v.desde === d)) || opRaiz;
  }
  /** editor com as regras por data de início (ESC-VIG-01, pedido do dono de 30/11/2026): escolhe as regras atuais ou as
   *  "a partir de…", cria novas (cópia das que valem naquele mês) e exclui; o editor de horário e equipe mexe nas escolhidas */
  TS.editorVigencias = function (opRaiz, aoMudar, opts) {
    const chave = (opts && opts.chave) || '';
    const box = h('div', { class: 'op-vig-box' });
    const pintar = () => {
      opRaiz.vigencias = (opRaiz.vigencias || []).filter(Boolean).sort((a, b) => (a.desde < b.desde ? -1 : 1));
      if (!opRaiz.vigencias.length) delete opRaiz.vigencias;
      const vs = opRaiz.vigencias || [];
      const sel = regrasSel(opRaiz, chave);
      const selD = sel === opRaiz ? '' : sel.desde;
      const escolher = (d) => { (state.opVig ||= {})[chave] = d; if (d && opts && opts.aoEscolher) opts.aoEscolher(d); pintar(); aoMudar && aoMudar(); };
      const itens = [[vs.length ? `Até ${ymTxt(ymMenos1(vs[0].desde))}` : 'Regras atuais', '', vs.length ? 'As regras que valem hoje e nos meses que já passaram.' : 'As regras de todos os meses.'],
        ...vs.map((v, k) => [`A partir de ${ymTxt(v.desde)}`, v.desde, `Valem de ${ymTxt(v.desde)}${vs[k + 1] ? ` até ${ymTxt(ymMenos1(vs[k + 1].desde))}` : ' em diante'}. Os meses de antes não mudam.`])];
      const hoje = TS.hojeSP ? TS.hojeSP().slice(0, 7) : '';
      const mes = h('input', { class: 'f-input', type: 'month', min: hoje || null, 'aria-label': 'Mês em que as novas regras começam', 'data-vig-mes': '' });
      const criar = h('button', { type: 'button', class: 'btn', 'data-vig-criar': '' }, '+ Novas regras a partir deste mês');
      const msg = h('small', { class: 'warn-t', hidden: true });
      criar.addEventListener('click', () => {
        const d = mes.value;
        if (!/^\d{4}-\d{2}$/.test(d)) { msg.hidden = false; msg.textContent = 'Escolha o mês em que as novas regras começam.'; return; }
        if (hoje && d < hoje) { msg.hidden = false; msg.textContent = 'As novas regras começam no mês atual ou depois: os meses que já passaram não mudam.'; return; }
        if (vs.some((v) => v.desde === d)) { msg.hidden = false; msg.textContent = `Já existem regras a partir de ${ymTxt(d)}: escolha-as acima.`; return; }
        const base = opDoMes(opRaiz, d);
        (opRaiz.vigencias ||= []).push({ desde: d, funcionamento: JSON.parse(JSON.stringify(base.funcionamento)), equipe: JSON.parse(JSON.stringify(base.equipe)) });
        escolher(d);
      });
      const excluir = selD ? h('button', { type: 'button', class: 'btn ghost-danger', 'data-vig-excluir': '', onclick: async () => {
        const ok = TS.perguntar ? await TS.perguntar(`Excluir as regras a partir de ${ymTxt(selD)}?`, { texto: 'Esses meses voltam a usar as regras de antes. Só vale depois de salvar.', ok: 'Excluir' }) : true;
        if (ok == null || ok === false) return;
        opRaiz.vigencias = (opRaiz.vigencias || []).filter((v) => v.desde !== selD);
        escolher('');
      } }, 'Excluir estas regras') : null;
      box.replaceChildren(...[
        h('div', { class: 'op-vig' },
          h('div', { class: 'f-label' }, 'Regras ', TS.dica('Mudou o horário ou a equipe a partir de um mês? Crie "novas regras a partir de…": elas valem daquele mês em diante e os meses de antes continuam com as regras antigas (a escala passada não muda). A Escala do mês usa as regras de cada mês; o robô do WhatsApp, a meta de hoje e os feriados também.')),
          h('div', { class: 'op-vig-l' }, TS.seg(itens, selD, (v) => escolher(v)), excluir),
          h('div', { class: 'op-vig-novo' }, mes, criar, msg),
          selD ? h('p', { class: 'muted op-vig-txt' }, `Você está mexendo nas regras a partir de ${ymTxt(selD)}. As de antes não mudam.`) : vs.length ? h('p', { class: 'muted op-vig-txt' }, `Você está mexendo nas regras até ${ymTxt(ymMenos1(vs[0].desde))}, que valem hoje e nos meses que já passaram.`) : null),
        TS.editorOperacao(sel, aoMudar, opts)].filter(Boolean));
    };
    pintar();
    return box;
  };

  TS.editorOperacao = function (op, aoMudar, opts) {
    const box = h('div', { class: 'op-editor' });
    const linhas = DIAS.map((d, i) => {
      const f = op.funcionamento[d];
      const fech = h('input', { type: 'checkbox', checked: f.fechado || null });
      const ab = h('input', { class: 'f-input', type: 'time', value: f.abre, disabled: f.fechado || null });
      const fe = h('input', { class: 'f-input', type: 'time', value: f.fecha, disabled: f.fechado || null });
      const upd = () => { f.fechado = fech.checked; f.abre = ab.value || f.abre; f.fecha = fe.value || f.fecha; ab.disabled = fe.disabled = f.fechado; aoMudar && aoMudar(); };
      fech.addEventListener('change', upd); [ab, fe].forEach((x) => TS.aoConfirmar(x, upd));
      return h('tr', null, h('td', { class: 'l' }, DIAS_NOME[i]), h('td', null, ab), h('td', null, fe), h('td', null, h('label', { class: 'cfg-check-l' }, fech, ' fechado')));
    });
    // feriados: horário próprio (padrão) ou igual ao dia da semana
    const fer = (op.funcionamento.feriado ||= { mesmoDoDia: true, abre: '14:00', fecha: '20:00', fechado: false });
    const fMesmo = h('input', { type: 'checkbox', checked: fer.mesmoDoDia || null });
    const fFech = h('input', { type: 'checkbox', checked: fer.fechado || null, disabled: fer.mesmoDoDia || null });
    const fAb = h('input', { class: 'f-input', type: 'time', value: fer.abre, disabled: fer.mesmoDoDia || fer.fechado || null });
    const fFe = h('input', { class: 'f-input', type: 'time', value: fer.fecha, disabled: fer.mesmoDoDia || fer.fechado || null });
    const fUpd = () => { fer.mesmoDoDia = fMesmo.checked; fer.fechado = fFech.checked; fer.abre = fAb.value || fer.abre; fer.fecha = fFe.value || fer.fecha; fFech.disabled = fer.mesmoDoDia; fAb.disabled = fFe.disabled = fer.mesmoDoDia || fer.fechado; aoMudar && aoMudar(); };
    [fMesmo, fFech].forEach((x) => x.addEventListener('change', fUpd)); [fAb, fFe].forEach((x) => TS.aoConfirmar(x, fUpd));
    linhas.push(h('tr', { class: 'linha-feriado' }, h('td', { class: 'l' }, 'Feriados'), h('td', null, fAb), h('td', null, fFe),
      h('td', null, h('label', { class: 'cfg-check-l' }, fFech, ' fechado'), h('label', { class: 'cfg-check-l' }, fMesmo, ' igual ao dia da semana'))));
    const e = op.equipe;
    const num = (k, attrs) => { const x = h('input', { class: 'f-input', type: 'number', value: e[k], ...attrs }); TS.aoConfirmar(x, () => { e[k] = x.value === '' && attrs.placeholder ? null : +x.value; aoMudar && aoMudar(); }); return x; }; // com placeholder, vazio = sem valor (usa o padrão)
    const esc = h('select', { class: 'f-input' }, h('option', { value: '5x2', selected: e.escala === '5x2' || null }, '5x2 (5 dias, 2 folgas)'), h('option', { value: '6x1', selected: e.escala === '6x1' || null }, '6x1 (6 dias, 1 folga)'), h('option', { value: '4x3', selected: e.escala === '4x3' || null }, '4x3 (4 dias, 3 folgas)'));
    esc.addEventListener('change', () => { e.escala = esc.value; aoMudar && aoMudar(); });
    const modelo = h('select', { class: 'f-input' },
      h('option', { value: 'livre', selected: !ehRodizio(e) || null }, 'Livre: o painel escolhe as folgas'),
      h('option', { value: 'rodizio', selected: e.modelo === 'rodizio' || null }, 'Rodízio de domingo (folga no domingo puxa a segunda)'),
      h('option', { value: 'rodizio-dom', selected: e.modelo === 'rodizio-dom' || null }, 'Rodízio de domingo (só o domingo, sem a segunda)'),
      h('option', { value: 'rodizio-2', selected: e.modelo === 'rodizio-2' || null }, 'Duas folgas seguidas (domingo e segunda, ou segunda e terça)'));
    // ESC-ROD2-01: duas folgas por semana = 5x2
    modelo.addEventListener('change', () => { e.modelo = modelo.value; if (e.modelo === 'rodizio-2') e.escala = '5x2'; aoMudar && aoMudar(); });
    const inicio = h('input', { class: 'f-input', type: 'date', value: e.inicioRodizio || '2026-01-04' });
    const iniSem = h('select', { class: 'f-input' }, h('option', { value: 'dom', selected: e.inicioSemana !== 'seg' || null }, 'Domingo (domingo a sábado)'), h('option', { value: 'seg', selected: e.inicioSemana === 'seg' || null }, 'Segunda (segunda a domingo)'));
    iniSem.addEventListener('change', () => { e.inicioSemana = iniSem.value; aoMudar && aoMudar(); });
    TS.aoConfirmar(inicio, () => { if (inicio.value) { e.inicioRodizio = inicio.value; aoMudar && aoMudar(); } });
    const ordemSemana = ordemSem(e); // na ordem da semana da escala
    e.minimoDia = e.minimoDia || {};
    if (e.maxFolgaDia == null) e.maxFolgaDia = 1;
    const minimos = h('div', { class: 'op-minimos' }, ordemSemana.map((i) => {
      const d = DIAS[i];
      const x = h('input', { class: 'f-input', type: 'number', min: 1, max: 20, value: e.minimoDia[d] || 1 });
      TS.aoConfirmar(x, () => { e.minimoDia[d] = Math.max(1, +x.value || 1); aoMudar && aoMudar(); });
      return h('label', null, h('span', null, DIAS_CURTO[i]), x);
    }));
    const pessoas = pessoasDe(e);
    // ESC-19: "Vendedor no AppNext" — escolha entre os vendedores ativos da loja (nunca texto livre)
    const vendTodos = ((opts && opts.vendedores) || vendedoresDasVendas()).filter((v) => v && v.nome && !/^SEM VENDEDOR$/i.test(String(v.nome).trim()));
    const ultimaV = vendTodos.reduce((m, v) => (v.ultima && v.ultima > m ? v.ultima : m), '');
    const corteV = ultimaV ? new Date(Date.parse(ultimaV.slice(0, 10) + 'T12:00:00Z') - DIAS_ATIVO_VEND * 864e5).toISOString().slice(0, 10) : '';
    const conhecidos = new Set(vendTodos.map((v) => String(v.nome).trim().toUpperCase()));
    const ativosV = [...new Set(vendTodos.filter((v) => !v.ultima || String(v.ultima).slice(0, 10) >= corteV).map((v) => String(v.nome).trim().toUpperCase()))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const bonitoV = (n) => (TS.msgWpp && TS.msgWpp.nomeProprio ? TS.msgWpp.nomeProprio(n) : n);
    const optsDia = (atual, comAuto) => [comAuto ? h('option', { value: 'auto', selected: atual === 'auto' || null }, 'Automático') : null,
      ...[0, 1, 2, 3, 4, 5].map((i) => h('option', { value: DIAS[i], selected: atual === DIAS[i] || null }, DIAS_NOME[i]))].filter(Boolean);
    const salvarPessoas = () => { e.pessoas = pessoas.map((p) => { const q = { ...p }; if (!q.vendedor) delete q.vendedor; return q; }); e.nomes = pessoas.map((p) => p.nome); };
    const linhasP = pessoas.map((p) => {
      const nome = h('input', { class: 'f-input', value: p.nome, maxlength: 40, 'aria-label': 'Nome na escala' });
      // embaixo do nome: o vendedor no AppNext quando é outro, ou o aviso de que o nome não casa com nenhum vendedor
      const nota = h('small', { class: 'op-vend-nota', 'data-vend-nota': '' });
      const pintarNota = () => {
        const v = TS.vendedorDaPessoa(p).toUpperCase();
        const outro = p.vendedor && p.vendedor !== String(p.nome).trim().toUpperCase();
        const naoCasa = conhecidos.size && !conhecidos.has(v);
        nota.className = 'op-vend-nota ' + (naoCasa ? 'warn-t' : 'muted');
        nota.replaceChildren(...[outro ? `AppNext: ${v}` : null,
          naoCasa ? `${outro ? ' · ' : ''}Nenhum vendedor com esse nome nas vendas: as férias e a meta por horas não vão achar esta pessoa. Escolha o vendedor no AppNext.` : null].filter(Boolean));
        nota.hidden = !outro && !naoCasa;
      };
      pintarNota();
      TS.aoConfirmar(nome, () => { p.nome = nome.value.trim() || p.nome; salvarPessoas(); pintarNota(); aoMudar && aoMudar(); });
      const listaV = p.vendedor && !ativosV.includes(p.vendedor) ? [...ativosV, p.vendedor] : ativosV;
      const vd = h('select', { class: 'f-input', 'data-vend': '', 'aria-label': `Vendedor no AppNext de ${p.nome}` },
        h('option', { value: '', selected: !p.vendedor || null }, '— mesmo nome —'),
        ...listaV.map((n) => h('option', { value: n, selected: p.vendedor === n || null }, bonitoV(n) + (ativosV.includes(n) ? '' : ' (inativo)'))));
      vd.addEventListener('change', () => { if (vd.value) p.vendedor = vd.value; else delete p.vendedor; salvarPessoas(); pintarNota(); aoMudar && aoMudar(); });
      const f1 = h('select', { class: 'f-input' }, optsDia(p.folga, true));
      f1.addEventListener('change', () => { p.folga = f1.value; salvarPessoas(); aoMudar && aoMudar(); });
      const f2 = h('select', { class: 'f-input' }, optsDia(p.folga2, true));
      f2.addEventListener('change', () => { p.folga2 = f2.value; salvarPessoas(); aoMudar && aoMudar(); });
      const tu = h('select', { class: 'f-input' }, [['tanto', 'Tanto faz'], ['manha', 'Manhã'], ['noite', 'Noite']].map(([v, t]) => h('option', { value: v, selected: p.turno === v || null }, t)));
      tu.addEventListener('change', () => { p.turno = tu.value; salvarPessoas(); aoMudar && aoMudar(); });
      const ini = h('input', { class: 'f-input op-ini', type: 'date', value: p.inicio || '', 'data-inicio': '', 'aria-label': `Na escala desde (${p.nome})` });
      TS.aoConfirmar(ini, () => { if (ini.value) p.inicio = ini.value; else delete p.inicio; salvarPessoas(); aoMudar && aoMudar(); });
      return h('tr', null, h('td', { 'data-l': 'Nome' }, nome, nota), h('td', { 'data-l': 'Vendedor no AppNext', class: 'op-vend' }, vd, h('span', { class: 'so-mob' }, TS.dica(DICA_VEND_APPNEXT))), h('td', { 'data-l': 'Prefere trabalhar' }, tu), h('td', { 'data-l': 'Na escala desde' }, ini), h('td', { class: 'so-rodizio', 'data-l': 'Folga fixa' }, f1), h('td', { class: 'so-rodizio so-5x2', 'data-l': '2ª folga' }, f2));
    });
    const tabP = h('table', { class: 'op-pessoas' + (ehRodizio(e) && !duasSeguidas(e) ? ' rodizio' : '') + (diasDaEscala(e.escala) <= 5 ? ' e5x2' : '') },
      h('thead', null, h('tr', null, h('th', null, 'Nome'), h('th', null, 'Vendedor no AppNext ', TS.dica(DICA_VEND_APPNEXT)), h('th', { title: 'Manhã = abre a loja · Noite = fecha a loja. A escala respeita ao máximo, sem deixar a loja descoberta.' }, 'Prefere trabalhar'), h('th', null, 'Na escala desde ', TS.dica(DICA_INICIO)), h('th', { class: 'so-rodizio' }, 'Folga fixa (quando trabalha no domingo)'), h('th', { class: 'so-rodizio so-5x2', title: 'Na 5x2 e na 4x3. Na 4x3 a 3ª folga é escolhida pelo painel (o dia de menor movimento).' }, '2ª folga (5x2 e 4x3)'))), h('tbody', null, linhasP));
    const campo = (rot, el, dica) => h('label', { class: 'cfg-campo' }, h('span', null, rot), el, dica ? h('small', null, dica) : null);
    box.append(
      h('div', { class: 'f-label' }, 'Horário de funcionamento'),
      h('div', { class: 'table-wrap free' }, h('table', { class: 'op-horas' }, h('thead', null, h('tr', null, h('th', { class: 'l' }, 'Dia'), h('th', null, 'Abre'), h('th', null, 'Fecha'), h('th'))), h('tbody', null, linhas))),
      h('div', { class: 'f-label', style: { marginTop: '14px' } }, 'Jornada'),
      h('div', { class: 'cfg-grid c3' },
        campo('Funcionários', num('funcionarios', { min: 1, max: 40, step: 1 })),
        campo('Carga horária semanal (h)', num('cargaSemanal', { min: 4, max: 60, step: 1 }), (() => { const c = +e.cargaSemanal || 44, f = (m) => `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}`; return `${c}h = ${f((c * 60) / 5)} por dia na 5x2 · ${f((c * 60) / 6)} na 6x1 · ${f((c * 60) / 4)} na 4x3`; })()),
        campo('Escala', esc),
        campo('Intervalo — jornada acima de 7h (min)', num('intervalo', { min: 0, max: 180, step: 5 }), 'CLT: no mínimo 1h (até 2h).'),
        campo('Intervalo — jornada de até 7h (min)', num('intervaloAte8', { min: 0, max: 180, step: 5, value: e.intervaloAte8 ?? '', placeholder: 'padrão' }), 'De 4h a 7h. Vazio = padrão: de 6h a 7h, o intervalo de cima; de 4h a 6h, 30 min. A CLT pede no mínimo 1h acima de 6h e 15 min de 4h a 6h; menos que 1h acima de 6h só com acordo ou convenção coletiva.'),
        campo('Atendimentos por pessoa por hora', num('capacidade', { min: 1, max: 100, step: 1 }), 'Acima disso, precisa de mais uma pessoa.')),
      (() => {
        const dias = diasDaEscala(e.escala), jorn = (e.cargaSemanal * 60) / dias, iv = intervaloMin(e, jorn);
        const hhm = (m) => `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}`;
        const txt = `Jornada desta loja: ${e.cargaSemanal}h ÷ ${dias} dias = ${hhm(jorn)} por dia → intervalo de ${iv} min${iv % B ? ' (na escala automática, arredondado para ' + intervaloBloco(e, jorn) + ' min)' : ''}; na loja, ${hhm(jorn + iv)} por dia com o intervalo.`;
        const ruim = abaixoClt(jorn, iv) || jorn > JORNADA_MAX;
        return h('p', { class: 'op-int-info ' + (ruim ? 'neg' : 'muted') }, txt,
          abaixoClt(jorn, iv) ? ' Abaixo do mínimo da CLT para essa jornada: confira com a convenção coletiva.' : '',
          jorn > JORNADA_MAX ? ` Passa de 10h por dia, o máximo da CLT (8h + 2h extras): na ${e.escala}, a carga semanal vai até ${Math.floor((JORNADA_MAX * dias) / 60)}h.` : jorn > 480 ? ' Acima de 8h por dia: precisa de acordo de compensação de horas (CLT, art. 59).' : '');
      })(),
      h('div', { class: 'f-label', style: { marginTop: '14px' } }, 'Regras da escala'),
      h('div', { class: 'cfg-grid' }, campo('Modelo', modelo, duasSeguidas(e) ? 'Escala 5x2 com as duas folgas sempre seguidas: quem folga no domingo folga também na segunda; quem trabalha no domingo folga na segunda e na terça. As folgas de domingo giram igualmente. Na segunda ninguém da escala trabalha (quem atende é quem não está na escala, como a proprietária).' : ehRodizio(e) ? `Semana de ${semanaSeg(e) ? 'segunda a domingo' : 'domingo a sábado'}. As folgas de domingo giram igualmente entre a equipe${!puxaSegunda(e) ? '; a segunda não vem junto: a outra folga da semana é escolhida como as demais (folga fixa, máximo por dia, mínimo na loja e 6 dias seguidos)' : semanaSeg(e) ? '; a folga da segunda cai na semana seguinte e entra na conta dela' : ''}.` : null),
        campo('A semana começa no', iniSem, 'Vale para a escala do mês, os totais por semana e o rodízio.'),
        ehRodizio(e) ? campo(`A "Semana 1" do rodízio começa ${semanaSeg(e) ? 'na semana de' : 'no domingo'}`, inicio, semanaSeg(e) ? 'Escolha uma data da semana (segunda a domingo) em que a Pessoa 1 folgou no domingo. A escala do mês segue a partir dela.' : 'Use um domingo em que a Pessoa 1 folgou. A escala do mês segue a partir dele.') : null),
      h('div', { class: 'cfg-grid', style: { marginTop: '10px' } }, campo('Máximo de pessoas de folga no mesmo dia', num('maxFolgaDia', { min: 1, max: 10, step: 1 }), 'Vale para todos os dias, inclusive domingo, e vale mais que a folga fixa (dia cheio: a folga vai para outro dia). Padrão: 1.')),
      h('div', { class: 'f-label', style: { marginTop: '10px' } }, 'Mínimo de pessoas na loja, por dia'),
      minimos,
      h('small', { class: 'muted' }, 'Ex.: domingo 2 = nunca fica uma pessoa sozinha no domingo.'),
      h('div', { class: 'f-label', style: { marginTop: '12px' } }, 'Equipe'),
      h('div', { class: 'table-wrap free' }, tabP));
    return box;
  };

  // ---------- página ----------
  TS.pages.mapa = function (root) {
    const db = TS.db;
    const base = TS.filtrar();
    root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', { class: 'page-title' }, 'Movimento e escala'), h('div', { class: 'page-sub' }, 'A escala do mês da equipe, o movimento da loja por hora e as regras que montam a escala.')),
      h('div', { class: 'active-filters' }, h('span', { class: 'af' }, TS.periodoTexto()))));
    // três abas: Escala do mês (o dia a dia) · Movimento (por que a escala é assim) · Equipe e regras (o que monta a escala)
    const ABAS = [['escala', 'Escala do mês'], ['movimento', 'Movimento da loja'], ['equipe', 'Equipe e regras'], ...(TS.equipe && TS.eu && TS.eu.perfil !== 'vendedor' ? [['rendimento', 'Rendimento da equipe']] : []), ...(TS.bancoHoras && TS.eu && TS.eu.perfil !== 'vendedor' ? [['banco', 'Banco de horas']] : [])];
    const temLoja = state.loja && state.loja !== 'todas';
    const aba = ABAS.some(([k]) => k === state.mapaAba) ? state.mapaAba : temLoja ? 'escala' : 'movimento';
    const cx = { escala: h('div', { class: 'mapa-aba' }), movimento: h('div', { class: 'mapa-aba' }), equipe: h('div', { class: 'mapa-aba' }), rendimento: h('div', { class: 'mapa-aba' }), banco: h('div', { class: 'mapa-aba' }) };
    root.append(TS.ativoVisivel(h('div', { class: 'mapa-abas', role: 'tablist' }, ...ABAS.map(([k, t]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === aba), class: 'mapa-aba-btn' + (k === aba ? ' on' : ''), onclick: () => { state.mapaAba = k; TS.render(); } }, t)))), cx[aba]); // celular: uma linha que rola, com a aba marcada à vista (LMOB-06)
    const M = cx.movimento, Q = cx.equipe, ES = cx.escala;
    const cfgMapa = state.loja && state.loja !== 'todas' ? (db.metas || []).find((m) => m.id === state.loja) : null;
    // banco de horas (BANCO-01…): não depende do horário das vendas — desenha e sai
    if (aba === 'banco') {
      if (!cfgMapa) { cx.banco.append(h('div', { class: 'notice mt' }, 'Escolha uma loja no seletor do topo para ver o banco de horas.')); return; }
      const eqB = cfgMapa.operacao && cfgMapa.operacao.equipe;
      TS.bancoHoras.tela(cx.banco, cfgMapa, eqB ? pessoasDe(eqB).map(TS.vendedorDaPessoa) : []); // o banco é pelo nome nas vendas (ESC-19)
      return;
    }
    const anoI = +TS.dayToIso(db.minDay).slice(0, 4), anoF = +TS.dayToIso(db.maxDay).slice(0, 4);
    const feriadosSet = TS.datasFeriado ? TS.datasFeriado(cfgMapa, anoI, anoF) : new Set();
    const ehFeriado = (day) => feriadosSet.has(TS.dayToIso(day));
    const { lista: lista0, total, semHora } = cupons(base);
    const lista = lista0.filter((c) => !ehFeriado(c.day));
    if (!total) { cx[aba].append(TS.card(null, null, TS.empty())); return; }
    if (!lista.length) {
      cx[aba].append(h('div', { class: 'card vazio-loja' }, h('h2', null, 'Ainda sem o horário das vendas'),
        h('p', null, 'As planilhas desta loja têm só a data de cada cupom. A partir desta versão o coletor também guarda a hora (quando o AppNext informa). Depois da próxima atualização, o mapa aparece aqui; para ter o passado, use "Importar histórico" em Configurações.')));
      return;
    }
    // a média considera só os dias que já têm hora registrada (vendas antigas vieram sem hora)
    let primHora = Infinity, ultHora = -Infinity;
    for (const c of lista) { if (c.day < primHora) primHora = c.day; if (c.day > ultHora) ultHora = c.day; }
    const de = Math.max(state.f.de ?? db.minDay, db.minDay, primHora), ate = Math.min(state.f.ate ?? db.maxDay, db.maxDay, ultHora);
    const met = state.mapaMetrica || 'cupons';
    const g = grade(lista, de, ate, met, ehFeriado);
    const opInfo = operacaoDaLoja();
    if (opInfo && (!state.mapaOp || state.mapaOp.id !== opInfo.id)) state.mapaOp = opInfo;
    const opRaiz = state.mapaOp && opInfo ? state.mapaOp.op : null;
    // ESC-VIG-01: Movimento, Equipe e regras mostram as regras escolhidas no editor (as atuais ou as "a partir de…");
    // a Escala do mês usa as regras que valem em cada mês (porMes)
    const op = opRaiz ? regrasSel(opRaiz, opInfo.id) : null;

    if (semHora / total > 0.05) M.append(h('div', { class: 'notice' }, `O mapa usa só as vendas que já têm hora: de ${fmt.date(TS.dayToIso(de))} a ${fmt.date(TS.dayToIso(ate))} (${fmt.int(lista.length)} cupons). As vendas mais antigas vieram sem hora`,
      TS.eu?.pode?.configurar ? h('span', null, ' — para incluí-las, use "Importar histórico" em ', h('a', { href: '#config' }, 'Configurações'), '.') : '.'));

    // horas exibidas: abertura..fechamento (ou onde houve venda)
    let hMin = 23, hMax = 0;
    for (let wd = 0; wd < 7; wd++) for (let hr = 0; hr < 24; hr++) if (g.tot[wd][hr] > 0) { hMin = Math.min(hMin, hr); hMax = Math.max(hMax, hr); }
    if (op) DIAS.forEach((d) => { const f = op.funcionamento[d]; if (!f.fechado) { hMin = Math.min(hMin, Math.floor(hm(f.abre) / 60)); hMax = Math.max(hMax, Math.ceil(hm(f.fecha) / 60) - 1); } });
    const aberto = (wd, hr) => { if (!op) return true; const f = op.funcionamento[DIAS[wd]]; return !f.fechado && hr * 60 + 60 > hm(f.abre) && hr * 60 < hm(f.fecha); };
    // só as horas em que a loja abre em algum dia: venda sem hora (cai em 0h) não puxa o mapa para a madrugada
    const horas = []; for (let hr = hMin; hr <= hMax; hr++) if (!op || [0, 1, 2, 3, 4, 5, 6].some((wd) => aberto(wd, hr))) horas.push(hr);

    // ---- mapa
    const fv = met === 'vt' ? fmt.brl0 : (v) => (v >= 10 ? fmt.int(v) : fmt.n1(v));
    let vmax = 0; g.media.forEach((r) => horas.forEach((hr) => { vmax = Math.max(vmax, r[hr]); }));
    const cor = (v) => { const t = vmax ? v / vmax : 0; return t <= 0 ? 'transparent' : `rgba(44, 82, 52, ${0.08 + t * 0.85})`; };
    const tab = h('table', { class: 'mapa-t' },
      h('thead', null, h('tr', null, h('th'), horas.map((hr) => h('th', null, `${hr}h`)), h('th', { class: 'tot' }, 'Dia'))),
      h('tbody', null, DIAS_CURTO.map((dn, wd) => {
        const somaDia = horas.reduce((s, hr) => s + g.media[wd][hr], 0);
        return h('tr', null, h('th', { class: 'l' }, dn), horas.map((hr) => {
          const v = g.media[wd][hr];
          const td = h('td', { class: (aberto(wd, hr) ? '' : 'fechado') + (v / vmax > 0.6 ? ' forte' : ''), style: { background: cor(v) }, title: `${DIAS_NOME[wd]}, ${hr}h–${hr + 1}h: ${fv(v)} ${met === 'cupons' ? 'atendimentos' : met === 'qtd' ? 'itens' : ''} em média · pico (80%): ${fmt.n1(g.p80[wd][hr])} atendimentos` }, v ? fv(v) : '');
          return td;
        }), h('td', { class: 'tot' }, fv(somaDia)));
      })));
    const seg = TS.seg([['Atendimentos', 'cupons'], ['Faturamento', 'vt'], ['Itens', 'qtd']], met, (v) => { state.mapaMetrica = v; TS.render(); });
    M.append(TS.cardWithTools('Movimento médio por hora', `Média por dia no período (${g.nDias.reduce((s, x) => s + x, 0)} dias, sem os feriados, que têm movimento e horário diferentes). Passe o mouse para ver o pico de cada horário.${op ? ' Hachurado = loja fechada.' : ''}`, seg,
      h('div', { class: 'table-wrap free mapa-wrap' }, tab)));

    // ---- equipe e escala
    if (!opInfo) {
      const aviso = () => h('div', { class: 'notice mt' }, 'Escolha uma loja no seletor do topo para ver a escala, as pessoas necessárias por hora e as regras da equipe.');
      M.append(aviso()); ES.append(aviso()); Q.append(aviso()); cx.rendimento.append(aviso());
      return;
    }
    const need = necessidade(g.p80, op);
    const planos = new Map();
    const porMes = (ym) => { const o = opDoMes(opRaiz, ym); const k = o.vigente || ''; if (!planos.has(k)) planos.set(k, planoDe(o, g.p80)); return planos.get(k); };
    const ideal = equipeIdeal(need, op);
    const rodizio = ehRodizio(op.equipe);
    const esc = rodizio ? null : montarEscala(need, op, op.equipe.funcionarios);
    const nomesEq = (i) => pessoasDe(op.equipe)[i].nome;

    // necessidade
    const corNeed = (n) => (n <= 0 ? '' : n === 1 ? 'n1' : n === 2 ? 'n2' : 'n3');
    const tabNeed = h('table', { class: 'mapa-t need' },
      h('thead', null, h('tr', null, h('th'), horas.map((hr) => h('th', null, `${hr}h`)))),
      h('tbody', null, DIAS_CURTO.map((dn, wd) => h('tr', null, h('th', { class: 'l' }, dn), horas.map((hr) => {
        const n = need[wd][hr];
        return h('td', { class: n ? corNeed(n) : 'fechado', title: n ? `${DIAS_NOME[wd]} ${hr}h: ${n} pessoa(s) · pico ${fmt.n1(g.p80[wd][hr])} atendimentos/h` : 'fechado' }, n || '');
      })))));
    // trechos que pedem 2+ pessoas
    const trechos = [];
    need.forEach((row, wd) => {
      let ini = null;
      for (let hr = 0; hr <= 24; hr++) {
        const dois = hr < 24 && row[hr] >= 2;
        if (dois && ini == null) ini = hr;
        if (!dois && ini != null) { trechos.push(`${DIAS_CURTO[wd]} ${ini}h–${hr}h`); ini = null; }
      }
    });
    const horasNec = need.reduce((s, r) => s + r.reduce((a, b) => a + b, 0), 0);
    const horasDisp = op.equipe.funcionarios * op.equipe.cargaSemanal;
    // redesenho: o "como está" da equipe num cartão-herói (horas que a loja pede × horas da equipe × tamanho da equipe)
    const sobra = horasDisp >= horasNec;
    const kpis = () => h('div', { class: 'mt' }, TS.heroi([
      { rot: 'Horas necessárias', num: `${fmt.int(horasNec)} h`, sub: 'por semana', linhas: ['para cobrir todos os horários e picos'],
        dica: 'Soma das pessoas necessárias em cada hora aberta da semana (pelo movimento de pico e pela capacidade por pessoa). A conta passo a passo está em "Como esses números são calculados", abaixo.' },
      { rot: 'Horas da equipe atual', num: `${fmt.int(horasDisp)} h`, sub: 'por semana', estado: sobra ? 'bom' : 'ruim',
        linhas: [h('span', { class: sobra ? 'up' : 'down' }, `${sobra ? 'sobra' : 'faltam'} ${fmt.int(Math.abs(horasDisp - horasNec))} h`), `${op.equipe.funcionarios} × ${op.equipe.cargaSemanal}h`],
        dica: 'Funcionários × carga semanal de cada um (Configurações → Loja e equipe).' },
      { rot: 'Equipe', num: ideal.tudo ? `${ideal.tudo} pessoas` : 'mais de 15', linhas: ['ideal: cobrindo também os picos', `mínima: ${ideal.soAberto ? `${ideal.soAberto} pessoas` : '15+'} (nunca deixar a loja sozinha)`],
        dica: 'Equipe ideal: o menor número de pessoas em que todos os picos e o mínimo de cada dia ficam cobertos. Equipe mínima: o menor número em que nenhum horário fica com a loja sozinha.' },
    ], { titulo: 'Equipe × movimento da loja' }));
    M.append(kpis(),
      h('details', { class: 'mapa-como' }, h('summary', null, 'Como esses números são calculados'),
        h('ol', null,
          h('li', null, `Para cada dia da semana e hora aberta, pega o movimento de pico (o número de atendimentos que 80% dos dias não passam) e divide por ${op.equipe.capacidade} atendimentos por pessoa por hora. Nunca fica abaixo do mínimo de pessoas do dia. Isso dá as "pessoas necessárias por hora".`),
          h('li', null, `Horas necessárias = soma dessas pessoas em todas as horas da semana. Horas da equipe = funcionários × ${op.equipe.cargaSemanal} h.`),
          h('li', null, `O painel monta a escala de verdade com 1, 2, 3… pessoas, usando as regras configuradas (${op.equipe.escala}, jornada, intervalo de ${intervaloMin(op.equipe, (op.equipe.cargaSemanal * 60) / diasDaEscala(op.equipe.escala))} min, ${ehRodizio(op.equipe) ? (duasSeguidas(op.equipe) ? 'duas folgas seguidas, ' : puxaSegunda(op.equipe) ? 'rodízio de domingo com a segunda, ' : 'rodízio só do domingo, ') : ''}no máximo ${op.equipe.maxFolgaDia || 1} de folga por dia).`),
          h('li', null, h('b', null, 'Equipe mínima'), ': o menor número de pessoas em que nenhum horário fica com a loja sozinha (zero pessoas).'),
          h('li', null, h('b', null, 'Equipe ideal'), ': o menor número em que, além disso, todos os picos e o mínimo de cada dia ficam cobertos.')),
        h('p', { class: 'muted' }, 'A equipe pode ser maior que horas ÷ carga porque folgas, jornada máxima e intervalo não deixam encaixar as horas perfeitamente.')));
    M.append(h('div', { class: 'mt' },
      TS.card('Pessoas necessárias por hora', `Com base no pico do horário (80% dos dias ficam abaixo) e em ${op.equipe.capacidade} atendimentos por pessoa por hora.`,
        h('div', { class: 'table-wrap free mapa-wrap' }, tabNeed),
        h('div', { class: 'mapa-leg' }, h('span', { class: 'n1' }, '1 pessoa'), h('span', { class: 'n2' }, '2 pessoas'), h('span', { class: 'n3' }, '3 ou mais')),
        trechos.length ? h('p', { class: 'mapa-trechos' }, h('b', null, 'Precisa de 2+ pessoas: '), trechos.join(' · ')) : h('p', { class: 'muted' }, 'Uma pessoa dá conta em todos os horários com essa capacidade.'))));
    // resumo da equipe no topo da escala do mês: dá para ver na hora se a equipe dá conta
    const nEq = op.equipe.funcionarios;
    const okEq = ideal.tudo && nEq >= ideal.tudo, minEq = ideal.soAberto && nEq >= ideal.soAberto;
    ES.append(h('div', { class: 'mapa-resumo ' + (okEq ? 'ok' : minEq ? 'warn' : 'err') },
      h('span', null, h('b', null, `${nEq} ${nEq === 1 ? 'pessoa' : 'pessoas'}`), ` · escala ${op.equipe.escala}${rodizio ? ' · rodízio de domingo' : ''} · ${op.equipe.cargaSemanal} h/semana`),
      TS.etqPrazo(okEq ? 'ok' : minEq ? 'semana' : 'agora', okEq ? 'Equipe ok' : minEq ? 'Faltam nos picos' : 'Loja sozinha'),
      h('span', null, okEq ? '✓ cobre todos os horários e picos' : minEq ? `cobre a loja, mas a ideal é ${ideal.tudo || '15+'} pessoas para os picos` : `a loja fica sozinha em algum horário: mínimo ${ideal.soAberto || '15+'} pessoas`),
      h('button', { type: 'button', class: 'link-btn', onclick: () => { state.mapaAba = 'equipe'; TS.render(); } }, 'mudar equipe e regras ›')));
    Q.append(cartaoAjustes(opInfo));
    if (TS.bancoHoras && TS.eu && TS.eu.perfil !== 'vendedor' && cfgMapa) Q.append(TS.bancoHoras.cartaoRegras(cfgMapa));

    const cfgLoja = (db.metas || []).find((m) => m.id === opInfo.id) || null;
    // venda por hora trabalhada e ficha da equipe (public/js/equipe.js): usa as horas desta mesma escala
    const rendimento = (semanas, L) => { if (aba === 'rendimento' && TS.equipe) TS.equipe.render(cx.rendimento, { salva: opInfo.salva, pessoas: () => pessoasDe(op.equipe).map(TS.vendedorDaPessoa), turnos: (deIso, ateIso) => turnosDoPeriodo({ op, cfg: cfgLoja, semanas, L, need, deIso, ateIso, porMes }) }); };
    if (rodizio) {
      Q.append(h('div', { class: 'mt' }, cartaoRodizio(need, op, horas, ideal)));
      const rr = montarRodizio(need, op, pessoasDe(op.equipe));
      ES.append(h('div', { class: 'mt' }, cartaoMes({ op, cfg: cfgLoja, semanas: rr.semanas, L: rr.L, need, lojaNome: opInfo.nome, porMes })));
      rendimento(rr.semanas, rr.L);
      return;
    }
    // escala
    const linhasEsc = esc.pessoas.map((turnos, i) => h('tr', null, h('th', { class: 'l' }, nomesEq(i)), turnos.map((t, wd) => h('td', { class: t ? 'trab' : 'folga', 'data-l': DIAS_NOME[wd] },
      t ? [h('b', null, `${hhmm(t.ini)}–${hhmm(t.fim)}`), t.pausa ? h('small', null, `intervalo ${hhmm(t.pausa[0])}–${hhmm(t.pausa[1])}`) : null] : 'Folga'))));
    // cobertura: só as horas em que a loja abre em algum dia (antes começava em 0h e cortava o resto no celular)
    const horasCob = horas.filter((hr) => [0, 1, 2, 3, 4, 5, 6].some((wd) => need[wd][hr] > 0));
    const cobertura = h('table', { class: 'mapa-t cob' },
      h('thead', null, h('tr', null, h('th'), horasCob.map((hr) => h('th', null, `${hr}h`)))),
      h('tbody', null, DIAS_CURTO.map((dn, wd) => h('tr', null, h('th', { class: 'l' }, dn), horasCob.map((hr) => {
        const n = need[wd][hr];
        if (!n) return h('td', { class: 'fechado' });
        const c = cobHora(esc.cob[wd], faixaDia(op.funcionamento[DIAS[wd]]), hr); // a hora (blocos dentro do horário da loja)
        const cls = c === 0 ? 'vazio' : c < n ? 'falta' : c > n ? 'sobra' : 'ok';
        return h('td', { class: cls, title: `${DIAS_NOME[wd]} ${hr}h: ${c} na loja, precisa de ${n}` }, c);
      })))));
    const avisoEsc = esc.descoberto > 0
      ? h('div', { class: 'notice err' }, `Com ${op.equipe.funcionarios} pessoa(s) ficam ${fmt.n1(esc.descoberto)} h por semana com a loja sozinha. A equipe mínima para isso não acontecer é de ${ideal.soAberto || '15+'} pessoas.`)
      : esc.abaixo > 0 ? h('div', { class: 'notice' }, `Loja sempre coberta, mas faltam pessoas nos picos durante ${fmt.n1(esc.abaixo)} h por semana. ${ideal.tudo ? `Com ${ideal.tudo} pessoas os picos ficam cobertos.` : ''}`)
        : h('div', { class: 'notice ok' }, 'Essa equipe cobre todos os horários e picos.');
    Q.append(h('div', { class: 'mt' }, TS.card(`Semana-modelo sugerida (${op.equipe.escala})`,
      `Jornada de ${Math.floor(esc.jornada / 60)}h${String(Math.round(esc.jornada % 60)).padStart(2, '0')} por dia (horários de 10 em 10 min)${esc.intervalo ? ` + ${esc.intervalo} min de intervalo` : ''}, ${esc.diasTrab} dias por semana. Sugestão automática: ajuste ao que combinou com a equipe e confira as regras da CLT e da convenção coletiva (ex.: folga aos domingos periodicamente).`,
      avisoEsc,
      h('div', { class: 'table-wrap free' }, h('table', { class: 'escala-t' }, h('thead', null, h('tr', null, h('th', { class: 'l' }, ''), DIAS_NOME.map((d) => h('th', null, d)))), h('tbody', null, linhasEsc))),
      h('div', { class: 'f-label', style: { marginTop: '16px' } }, 'Cobertura da escala'),
      h('div', { class: 'table-wrap free mapa-wrap' }, cobertura),
      h('div', { class: 'mapa-leg' }, h('span', { class: 'ok' }, 'na medida'), h('span', { class: 'sobra' }, 'sobra gente'), h('span', { class: 'falta' }, 'falta gente no pico'), h('span', { class: 'vazio' }, 'loja sozinha')))));
    ES.append(h('div', { class: 'mt' }, cartaoMes({ op, cfg: cfgLoja, semanas: [{ turnosP: esc.pessoas, motivos: null }], L: 1, need, lojaNome: opInfo.nome, porMes })));
    rendimento([{ turnosP: esc.pessoas, motivos: null }], 1);
  };

  // ---------- escala do mês (datas reais, feriados e férias) ----------
  const ORD = [6, 0, 1, 2, 3, 4, 5]; // índice interno (seg=0..dom=6) a partir do getUTCDay()
  const wdDe = (iso) => (new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7;
  const diaMs = (iso) => Date.parse(iso + 'T12:00:00Z');
  /** domingo da semana (semana de domingo a sábado) */
  const domingoDe = (iso) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); };
  /** semana da escala: de domingo a sábado (padrão) ou de segunda a domingo (equipe.inicioSemana = 'seg') */
  const semanaSeg = (e) => !!e && e.inicioSemana === 'seg';
  const segundaDe = (iso) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  const inicioDe = (e, iso) => (semanaSeg(e) ? segundaDe(iso) : domingoDe(iso));
  const INICIO_PADRAO = '2026-01-04';

  /** monta a escala de cada dia do mês: { dias:[iso], pessoas:[nome], cel[i][k] = {tipo, ini, fim, pausa, motivo} } */
  function escalaDoMes({ op, cfg, semanas, L, ym, need, ajustes }) {
    equipeAtual(op.equipe);
    const pessoas = pessoasDe(op.equipe);
    const nD = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
    const dias = Array.from({ length: nD }, (_, k) => `${ym}-${String(k + 1).padStart(2, '0')}`);
    const ancora = inicioDe(op.equipe, op.equipe.inicioRodizio || INICIO_PADRAO);
    const feriados = new Map(TS.feriadosDoMes ? TS.feriadosDoMes(cfg, ym).map((f) => [f.data, f]) : []);
    const ferias = (cfg && cfg.ferias) || [];
    const cel = pessoas.map((p) => dias.map((iso) => {
      const wd = wdDe(iso);
      const w = L > 1 ? (((Math.round((diaMs(inicioDe(op.equipe, iso)) - diaMs(ancora)) / (7 * 86400000)) % L) + L) % L) : 0;
      const sem = semanas[w];
      const i = pessoas.indexOf(p);
      const fer = feriados.get(iso);
      // ESC-INI-01 (pedido do dono, 30/11/2026): antes da data em que entrou na escala, a pessoa não aparece trabalhando nem conta
      if (p.inicio && iso < p.inicio) return { tipo: 'antes', motivo: `Entra na escala em ${iso.slice(0, 7) === p.inicio.slice(0, 7) ? p.inicio.slice(8) + '/' + p.inicio.slice(5, 7) : p.inicio.slice(8) + '/' + p.inicio.slice(5, 7) + '/' + p.inicio.slice(0, 4)}`, semana: w };
      const emFerias = ferias.some((f) => String(f.vendedor).trim().toUpperCase() === TS.vendedorDaPessoa(p).toUpperCase() && f.de <= iso && f.ate >= iso); // ESC-19
      if (emFerias) return { tipo: 'ferias', motivo: 'Férias', semana: w };
      if (fer) {
        const hf = TS.horarioFeriado ? TS.horarioFeriado({ ...(cfg || {}), operacao: op }, iso) : null;
        if (hf && hf.fechado) return { tipo: 'fechado', motivo: `Fechado (${fer.nome})`, semana: w };
        const t = sem.turnosP[i][wd];
        if (!t) return { tipo: 'folga', motivo: (sem.motivos && sem.motivos[i][wd]) || 'Folga', feriado: fer.nome, semana: w };
        if (hf && !hf.fechado) {
          const ini = Math.max(t.ini, hm(hf.abre)), fim = Math.min(t.fim, hm(hf.fecha));
          if (fim - ini < 60) return { tipo: 'folga', motivo: 'Folga (feriado)', feriado: fer.nome, semana: w };
          return { tipo: 'trab', ini, fim, pausa: pausaDoTurno(ini, fim, op.equipe, t.pausa), feriado: fer.nome, semana: w };
        }
        return { tipo: 'trab', ...t, feriado: fer.nome, semana: w };
      }
      if (op.funcionamento[DIAS[wd]].fechado) return { tipo: 'fechado', motivo: 'Fechado', semana: w };
      const t = sem.turnosP[i][wd];
      return t ? { tipo: 'trab', ...t, semana: w } : { tipo: 'folga', motivo: (sem.motivos && sem.motivos[i][wd]) || 'Folga', semana: w };
    }));
    // ajustes manuais: travam a escolha e recalculam os turnos das outras pessoas naquele dia
    if (ajustes && need) {
      const e = op.equipe;
      const diasBase = diasDaEscala(e.escala);
      const trabMin = Math.round(((e.cargaSemanal * 60) / diasBase) / B) * B;
      const intervalo = intervaloBloco(e, trabMin);
      dias.forEach((iso, k) => {
        const aj = ajustes[iso];
        if (!aj || !Object.keys(aj).length) return;
        const wd = wdDe(iso);
        const fer = feriados.get(iso);
        const hf = fer && TS.horarioFeriado ? TS.horarioFeriado({ ...(cfg || {}), operacao: op }, iso) : null;
        const f = op.funcionamento[DIAS[wd]];
        const ab = hf && !hf.fechado ? faixaDia(hf) : faixaDia(f);
        const sNeed = [Array.from({ length: NB }, (_, x) => (ab && x >= ab[0] && x < ab[1] ? need[wd][Math.floor(x / PH)] || 1 : 0))];
        const cob = [Array(NB).fill(0)];
        const aplica = (c, sinal) => { if (c && c.tipo === 'trab') for (let x = Math.floor(c.ini / B); x < Math.ceil(c.fim / B); x++) if (!(c.pausa && x * B >= c.pausa[0] && x * B < c.pausa[1])) cob[0][x] += sinal; };
        // travados
        pessoas.forEach((p, i) => {
          const a = aj[p.nome.trim().toUpperCase()];
          if (!a) return;
          // férias e loja fechada valem mais que o ajuste salvo (B-03): o ajuste fica guardado, mas não vira turno
          if (cel[i][k].tipo === 'ferias' || cel[i][k].tipo === 'fechado' || cel[i][k].tipo === 'antes') return;
          if (a.tipo === 'folga') cel[i][k] = { tipo: 'folga', motivo: a.banco ? 'Folga (banco)' : 'Folga (ajuste)', aj: true, banco: !!a.banco, feriado: fer && fer.nome };
          else {
            const ini = hm(a.ini), fim = hm(a.fim);
            cel[i][k] = { tipo: 'trab', ini, fim, pausa: pausaDoTurno(ini, fim, e), aj: true, feriado: fer && fer.nome }; // horário digitado já inclui o intervalo
          }
          aplica(cel[i][k], 1);
        });
        // os demais que trabalham no dia: refazem o turno vendo os travados
        const livres = pessoas.map((p, i) => i).filter((i) => !aj[pessoas[i].nome.trim().toUpperCase()] && cel[i][k].tipo === 'trab');
        if (!ab) return;
        const turno = (o) => ({ tipo: 'trab', ...paraTurno(o, ab), feriado: fer && fer.nome, recalc: true });
        for (const i of livres) { const o = melhorTurno(0, cob, sNeed, [ab], trabMin, intervalo, pessoas[i].turno); if (o) { cel[i][k] = turno(o); aplica(cel[i][k], 1); } }
        for (let r = 0; r < 2; r++) for (const i of livres) { aplica(cel[i][k], -1); const o = melhorTurno(0, cob, sNeed, [ab], trabMin, intervalo, pessoas[i].turno); if (o) cel[i][k] = turno(o); aplica(cel[i][k], 1); }
        { // troca entre os recalculados quando respeita melhor a preferência (mesma duração)
          const lista = livres.filter((i) => cel[i][k].tipo === 'trab').map((i) => ({ i, pref: pessoas[i].turno, o: { s: cel[i][k].ini / B, len: (cel[i][k].fim - cel[i][k].ini) / B, c: cel[i][k] } }));
          trocarPorPreferencia(lista, ab);
          lista.forEach((x) => { cel[x.i][k] = x.o.c; });
        }
      });
    }
    // intervalos sempre em horários diferentes (decisão do dono, 30/11/2026; ESC-INT-SEP-01): no mesmo dia ninguém sai para o
    // intervalo junto com outra pessoa — o que cruza com um já posto anda de 10 em 10 min (primeiro para depois, depois para
    // antes), sempre com pelo menos 2h de trabalho antes e depois; sem lugar, fica onde estava
    dias.forEach((iso, k) => separarPausas(cel.map((row) => row[k])));
    return { dias, pessoas, cel, feriados };
  }
  function separarPausas(cels) {
    const postas = [];
    const cruza = (p) => postas.some((q) => p[0] < q[1] && q[0] < p[1]);
    const lista = cels.filter((c) => c && c.tipo === 'trab' && c.pausa).sort((a, b) => (a.aj ? 0 : 1) - (b.aj ? 0 : 1) || a.pausa[0] - b.pausa[0]);
    for (const c of lista) {
      const iv = c.pausa[1] - c.pausa[0];
      if (!cruza(c.pausa)) { postas.push(c.pausa); continue; }
      const min = c.ini + 120, max = c.fim - 120 - iv;
      let achou = null;
      for (let d = B; !achou && (c.pausa[0] + d <= max || c.pausa[0] - d >= min); d += B) {
        for (const x of [c.pausa[0] + d, c.pausa[0] - d]) if (!achou && x >= min && x <= max && !cruza([x, x + iv])) achou = [x, x + iv];
      }
      if (achou) c.pausa = achou;
      postas.push(c.pausa);
    }
  }

  /** turnos de trabalho da escala entre duas datas (regras atuais + ajustes salvos de cada mês): [{ nome (nas vendas), escala (nome na escala), iso, ini, fim, pausa }] */
  function turnosDoPeriodo({ op, cfg, semanas, L, need, deIso, ateIso, porMes }) {
    const out = [];
    for (let ym = deIso.slice(0, 7); ym <= ateIso.slice(0, 7); ym = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 1)).toISOString().slice(0, 7)) {
      const P = porMes ? porMes(ym) : { op, semanas, L, need }; // as regras que valem no mês (ESC-VIG-01)
      const E = escalaDoMes({ op: P.op, cfg, semanas: P.semanas, L: P.L, ym, need: P.need, ajustes: ((cfg && cfg.escalaAjustes) || {})[ym] || {} });
      E.dias.forEach((iso, k) => {
        if (iso < deIso || iso > ateIso) return;
        E.pessoas.forEach((p, i) => { const c = E.cel[i][k]; if (c.tipo === 'trab') out.push({ nome: TS.vendedorDaPessoa(p), escala: p.nome, iso, ini: c.ini, fim: c.fim, pausa: c.pausa || null }); }); // nome = como nas vendas (ESC-19)
      });
    }
    return out;
  }

  /** Turnos da escala SALVA da loja escolhida entre duas datas, para outras telas (cartão "Meta de hoje"): a mesma conta da
   *  aba Escala do mês (movimento do período da tela → pessoas necessárias → escala + ajustes do mês).
   *  → { pessoas: [nome nas vendas], turnos: [{ nome (nas vendas, TS.vendedorDaPessoa), escala, iso, ini, fim, pausa }] } ou null (sem loja, escala não lançada, sem os nomes da
   *  equipe — a vendedora não recebe — ou sem hora nas vendas). */
  TS.escalaTurnos = function (deIso, ateIso) {
    try {
      const db = TS.db, opInfo = operacaoDaLoja();
      if (!db || !db.n || !opInfo || !opInfo.salva) return null;
      const op = opInfo.op, e = op.equipe || {};
      if (!((e.pessoas || []).some((p) => p && p.nome) || (e.nomes || []).some(Boolean))) return null;
      const cfg = (db.metas || []).find((m) => m.id === opInfo.id) || null;
      const feriados = TS.datasFeriado ? TS.datasFeriado(cfg, +TS.dayToIso(db.minDay).slice(0, 4), +TS.dayToIso(db.maxDay).slice(0, 4)) : new Set();
      const ehFeriado = (day) => feriados.has(TS.dayToIso(day));
      const comHora = (base) => cupons(base).lista.filter((c) => !ehFeriado(c.day));
      let lista = comHora(TS.filtrar()), noPeriodo = true;
      if (!lista.length) { lista = comHora(TS.filtrar({ ignorar: ['datas', 'vendedores', 'grupos', 'cats', 'produto'] })); noPeriodo = false; }
      if (!lista.length) return null;
      let prim = Infinity, ult = -Infinity;
      for (const c of lista) { if (c.day < prim) prim = c.day; if (c.day > ult) ult = c.day; }
      const de = noPeriodo ? Math.max(state.f.de ?? db.minDay, db.minDay, prim) : prim, ate = noPeriodo ? Math.min(state.f.ate ?? db.maxDay, db.maxDay, ult) : ult;
      const p80 = grade(lista, de, ate, state.mapaMetrica || 'cupons', ehFeriado).p80;
      const planos = new Map();
      const porMes = (ym) => { const o = opDoMes(op, ym); const k = o.vigente || ''; if (!planos.has(k)) planos.set(k, planoDe(o, p80)); return planos.get(k); }; // ESC-VIG-01
      const vistos = new Set(); // as pessoas de todas as regras (as de cada mês podem mudar), sem repetir
      const pessoas = [op, ...vigs(op)].flatMap((o) => pessoasDe(o.equipe)).filter((p) => { const k = p.nome.trim().toUpperCase(); if (vistos.has(k)) return false; vistos.add(k); return true; });
      return { pessoas: pessoas.map(TS.vendedorDaPessoa), turnos: turnosDoPeriodo({ op, cfg, deIso, ateIso, porMes }) };
    } catch (err) { console.error('[escala]', err); return null; }
  };

  function cartaoMes({ op, cfg, semanas, L, need, lojaNome, porMes }) {
    // o mês de hoje pelo dia de Brasília (DATA-03: com new Date() local, das 21h às 24h num aparelho em UTC já abria o mês seguinte)
    const [hjA, hjM] = TS.hojeSP().split('-').map(Number);
    const meses = [];
    for (let k = -1; k <= 3; k++) { const d = new Date(Date.UTC(hjA, hjM - 1 + k, 1)); meses.push(d.toISOString().slice(0, 7)); }
    const ym = meses.includes(state.escMesYm) ? state.escMesYm : meses[1];
    if (porMes) ({ op, semanas, L, need } = porMes(ym)); // as regras que valem neste mês (ESC-VIG-01)
    const P = (m) => (porMes ? porMes(m) : { op, semanas, L, need });
    const sel = h('select', { class: 'f-input mes-sel' }, meses.map((m) => h('option', { value: m, selected: m === ym || null }, `${TS.MESES_LONGOS[+m.slice(5, 7) - 1]} de ${m.slice(0, 4)}`)));
    sel.addEventListener('change', () => { state.escMesYm = sel.value; TS.render(); });
    // ajustes manuais do mês (cópia de trabalho até salvar)
    const chaveAj = `${(cfg && cfg.id) || 'loja'}|${ym}`;
    // semana inteira na virada do mês (ESC-VIZ-01, mockup aprovado pelo dono em 30/11/2026): os dias do mês vizinho que
    // caem nas semanas deste mês aparecem mais claros, com a escala daquele mês (mesma sequência do rodízio, pela data) e
    // os ajustes salvos dele; dá para ajustar ali mesmo — o "Salvar ajustes" grava também no mês vizinho
    const ymMais = (m, d) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + d, 1)).toISOString().slice(0, 7);
    const ymAnt = ymMais(ym, -1), ymProx = ymMais(ym, 1);
    const copiaAj = (m) => JSON.parse(JSON.stringify(((cfg && cfg.escalaAjustes) || {})[m] || {}));
    // versão de cada mês que esta cópia leu: se outra pessoa salvou depois, o servidor recusa em vez de gravar por cima; sem
    // nada por salvar, a cópia acompanha os dados novos que chegam (a tela abre com os guardados e atualiza) — ESC-CONF-01
    const verAj = cfg && cfg.versoes ? Object.fromEntries([ym, ymAnt, ymProx].map((m) => [m, (cfg.versoes.escala || {})[m] || 'vazio'])) : {};
    const velha = (x) => !x.sujo && x.ver && Object.keys(verAj).some((m) => x.ver[m] !== verAj[m]);
    if (!state.escAj || state.escAj.chave !== chaveAj || velha(state.escAj)) state.escAj = { ver: verAj, chave: chaveAj, dados: copiaAj(ym), viz: { [ymAnt]: copiaAj(ymAnt), [ymProx]: copiaAj(ymProx) }, vizSujo: {}, sujo: false, sel: null };
    const AJ = state.escAj;
    AJ.viz ||= {}; AJ.vizSujo ||= {};
    for (const m of [ymAnt, ymProx]) if (!AJ.viz[m]) AJ.viz[m] = copiaAj(m);
    AJ.ver ||= verAj; // "Replicar" monta a cópia do outro mês sem a versão
    /** onde fica o ajuste de um dia: o mês da tela ou o mês vizinho */
    const ajDoDia = (iso) => (iso.slice(0, 7) === ym ? AJ.dados : AJ.viz[iso.slice(0, 7)]);
    const pode = TS.demo || TS.eu?.pode?.configurar || (TS.eu?.perfil === 'gerente' && (TS.eu.telas || []).includes('mapa')); // apresentação: ajusta na tela, não salva
    const E = escalaDoMes({ op, cfg, semanas, L, ym, need, ajustes: AJ.dados });
    const VIZ = { [ymAnt]: escalaDoMes({ ...P(ymAnt), cfg, ym: ymAnt, ajustes: AJ.viz[ymAnt] }), [ymProx]: escalaDoMes({ ...P(ymProx), cfg, ym: ymProx, ajustes: AJ.viz[ymProx] }) };
    /** a escala do mês do dia (a da tela ou a do vizinho) */
    const eDe = (iso) => (iso.slice(0, 7) === ym ? E : VIZ[iso.slice(0, 7)] || null);
    const celDe = (i, iso) => { const X = eDe(iso); const k = X ? X.dias.indexOf(iso) : -1; return k >= 0 ? X.cel[i][k] : null; };
    const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const nAj = Object.values(AJ.dados).reduce((s, o) => s + Object.keys(o).length, 0);
    const DS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
    const curto = (m) => (m % 60 ? hhmm(m) : `${Math.floor(m / 60)}h`);
    const minimoDia = (iso) => { const wd = wdDe(iso); return Math.max(0, ...need[wd]); };
    // loja fechada no dia pelo horário (feriado fechado, ou dia da semana fechado sem feriado aberto) — não pelas células:
    // férias num dia fechado davam alerta falso (B-04) e feriado aberto num dia fechado ficava sem alerta (E-22)
    const lojaFechada = (iso) => {
      const fer = E.feriados.get(iso);
      const hf = fer && TS.horarioFeriado ? TS.horarioFeriado({ ...(cfg || {}), operacao: op }, iso) : null;
      if (hf) return !!hf.fechado;
      return !!op.funcionamento[DIAS[wdDe(iso)]].fechado;
    };
    const minimoAberto = (iso) => (lojaFechada(iso) ? 0 : Math.max(1, minimoDia(iso)));
    // alertas por dia: menos gente que o mínimo/necessário
    const alertas = [];
    E.dias.forEach((iso, k) => {
      const n = E.cel.filter((row) => row[k].tipo === 'trab').length;
      const fechado = lojaFechada(iso);
      const min = minimoAberto(iso);
      if (!fechado && min && n < min) alertas.push(`${iso.slice(8)}/${iso.slice(5, 7)}: ${n} pessoa(s) na loja, mínimo ${min}${E.cel.some((row) => row[k].tipo === 'ferias') ? ' (férias)' : ''}`);
    });
    const bruto = (c) => (c.tipo === 'trab' ? c.fim - c.ini : 0);
    const liquido = (c) => (c.tipo === 'trab' ? c.fim - c.ini - (c.pausa ? c.pausa[1] - c.pausa[0] : 0) : 0);
    const hTxt = (m) => `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
    // semanas que cobrem o mês (de domingo a sábado, ou de segunda a domingo)
    const semanasMes = [];
    for (let k = 0; k < E.dias.length;) {
      const dom = inicioDe(op.equipe, E.dias[k]);
      const datas = Array.from({ length: 7 }, (_, j) => { const d = new Date(dom + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + j); return d.toISOString().slice(0, 10); });
      semanasMes.push(datas);
      k = E.dias.indexOf(datas[6]) + 1 || E.dias.length;
    }
    // a semana conta no mês em que termina (ESC-SEM-01); as horas dela são da semana inteira, com os dias do mês vizinho
    const semDoMes = (datas) => datas[6].slice(0, 7) === ym;
    const MES_LONGO = (d) => TS.MESES_LONGOS[+d.slice(5, 7) - 1].toLowerCase();
    const liqSem = (i, datas) => datas.reduce((s, d) => { const c = celDe(i, d); return s + (c ? liquido(c) : 0); }, 0);
    const brutoSem = (i, datas) => datas.reduce((s, d) => { const c = celDe(i, d); return s + (c ? bruto(c) : 0); }, 0);
    const DSN = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']; // por getUTCDay
    const dowDe = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
    // banco de horas (BANCO-08): no feriado trabalhado, B = vai para o banco, P = pago; no fim, o saldo de cada pessoa
    const BHx = TS.bancoHoras;
    const bhAtivo = (iso) => !!(BHx && cfg && iso.slice(0, 7) >= BHx.regras(cfg).desde);
    const bhAcerto = (iso, i) => BHx.acertoDe(cfg, iso, E.pessoas[i].nome);
    const celula = (i, iso, paraPdf) => {
      const c = celDe(i, iso);
      if (!c) return h('td', { class: 'fora' });
      const viz = iso.slice(0, 7) !== ym; // dia do mês vizinho: mais claro, não entra nos totais (ESC-VIZ-01)
      const sel = !paraPdf && AJ.sel && AJ.sel.iso === iso && AJ.sel.i === i;
      const extra = (c.aj ? ' aj' : '') + (c.recalc ? ' recalc' : '') + (sel ? ' sel' : '') + (paraPdf ? '' : ' clicavel') + (viz ? ' viz' : '');
      const clique = paraPdf || c.tipo === 'ferias' || c.tipo === 'fechado' || c.tipo === 'antes' ? null : () => { AJ.sel = { iso, i }; TS.render(); };
      const marca = c.aj ? (paraPdf ? '*' : ' •') : '';
      if (c.tipo === 'trab') {
        return h('td', { class: 'trab' + (c.feriado ? ' fer' : '') + extra, onclick: clique, title: `${c.feriado ? c.feriado + ' · ' : ''}${c.aj ? 'ajuste manual' : c.recalc ? 'recalculado por causa de um ajuste' : ''}` },
          h('b', null, `${hhmm(c.ini)}–${hhmm(c.fim)}${marca}`), c.feriado && bhAtivo(iso) ? h('small', { class: 'bh-fer' }, bhAcerto(iso, i) === 'banco' ? 'feriado → banco (B)' : 'feriado → pagar (P)') : null, c.pausa ? h('small', null, `int. ${hhmm(c.pausa[0])}–${hhmm(c.pausa[1])}`) : null,
          h('small', { class: 'liq-dia' }, `${hLiq((c.fim - c.ini) - (c.pausa ? c.pausa[1] - c.pausa[0] : 0))} líquidas`)); // horas trabalhadas no dia, sem o intervalo
      }
      const txt = c.tipo === 'antes' ? '—' : c.tipo === 'ferias' ? 'Férias' : c.tipo === 'fechado' ? 'Fechado' : c.banco ? 'Folga (banco)' : /rodízio|após/.test(c.motivo || '') ? 'Folga (rodízio)' : 'Folga';
      return h('td', { class: c.tipo + (c.banco ? ' bh-folga' : '') + (/rodízio|após/.test(c.motivo || '') ? ' rod' : '') + extra, onclick: clique, title: (c.motivo || '') + (c.feriado ? ` · ${c.feriado}` : '') }, txt + marca);
    };
    const blocoSemana = (datas, n, paraPdf) => {
      const dentro = datas.filter((d) => E.dias.includes(d));
      return h('table', { class: 'sem-t' + (paraPdf ? ' pdf' : '') },
        h('thead', null,
          h('tr', null, h('th', { class: 'l sem-nome' }, `Semana ${n}`, h('small', null, ` ${dentro[0].slice(8)}/${dentro[0].slice(5, 7)} a ${dentro[dentro.length - 1].slice(8)}/${dentro[dentro.length - 1].slice(5, 7)}`),
            semDoMes(datas) ? null : h('small', { class: 'sem-outro', title: `A semana termina em ${MES_LONGO(datas[6])}: as horas dela entram no resumo e no banco de horas de ${MES_LONGO(datas[6])}, não deste mês.` }, ` · conta em ${MES_LONGO(datas[6])}`)),
            datas.map((d, j) => {
              const fer = (eDe(d) || E).feriados.get(d);
              // feriado: mostra o horário que a escala usou e de onde veio (o horário próprio da data, na tela Feriados, vale mais que o padrão)
              const hfx = fer && TS.horarioFeriado ? TS.horarioFeriado({ ...(cfg || {}), operacao: op }, d) : null;
              const hTxtF = hfx ? (hfx.fechado ? 'fechada' : `${hfx.abre}–${hfx.fecha}`) : '';
              const origF = hfx ? { data: 'horário próprio desta data (tela Feriados)', feriados: 'padrão de feriados (Horário e equipe)', semana: 'horário normal do dia', fixo: 'a loja não abre neste dia (Natal, 1º de janeiro e 1º de maio)' }[hfx.origem] : '';
              const vizD = !E.dias.includes(d);
              return h('th', { class: (dowDe(d) === 0 ? 'dom' : '') + (fer ? ' fer' : '') + (vizD ? ' viz' : ''), title: (vizD ? `Dia de ${TS.MESES_LONGOS[+d.slice(5, 7) - 1].toLowerCase()}: entra no total da semana (a semana conta no mês em que termina). ` : '') + (fer ? `${fer.nome}${hfx ? ` · loja ${hTxtF} (${origF})` : ''}` : '') }, vizD ? h('small', { class: 'viz-mes' }, MES_CURTO[+d.slice(5, 7) - 1]) : null, h('span', null, DSN[dowDe(d)]), h('b', null, `${d.slice(8)}/${d.slice(5, 7)}`),
                fer ? h('small', null, fer.nome) : null, hfx ? h('small', { class: 'fer-hor' + (hfx.origem === 'data' ? ' proprio' : '') }, hfx.origem === 'data' ? `${hTxtF} ✎` : hTxtF) : null);
            }),
            h('th', { class: 'tot' }, 'Total', paraPdf ? null : TS.dica('Horas da pessoa na semana inteira, da entrada à saída (com o intervalo), também nos dias do mês vizinho.')), h('th', { class: 'tot' }, 'Líquida', paraPdf ? null : TS.dica('Horas da pessoa na semana inteira sem o intervalo de almoço, também nos dias do mês vizinho.')))),
        h('tbody', null, E.pessoas.map((p, i) => {
          const tb = brutoSem(i, datas), tl = liqSem(i, datas); // a semana inteira, com os dias do mês vizinho (ESC-SEM-01)
          return h('tr', null, h('th', { class: 'l' }, p.nome), datas.map((d) => celula(i, d, paraPdf)), h('td', { class: 'tot' }, hTxt(tb)), h('td', { class: 'tot liq' }, hTxt(tl)));
        })),
        h('tfoot', null, h('tr', null, h('th', { class: 'l' }, 'Na loja'), datas.map((d) => {
          const X = eDe(d), k = X ? X.dias.indexOf(d) : -1;
          if (k < 0) return h('td', { class: 'fora' });
          const nP = X.cel.filter((row) => row[k].tipo === 'trab').length;
          if (X !== E) return h('td', { class: 'viz' }, X.cel.every((row) => row[k].tipo === 'fechado') ? '—' : `${nP} pessoa${nP === 1 ? '' : 's'}`);
          const fechado = lojaFechada(d);
          const min = minimoAberto(d);
          return h('td', { class: !fechado && min && nP < min ? 'neg' : '' }, fechado ? '—' : `${nP} pessoa${nP === 1 ? '' : 's'}`);
        }), h('td'), h('td'))));
    };
    // horas do mês por SEMANA INTEIRA (ESC-SEM-01, decisão do dono 01/12/2026; substitui a conta por dia do mês da ESC-DEVE-01):
    // cada semana compara as horas líquidas dela toda (com os dias do mês vizinho) com a carga semanal, sem os dias de férias,
    // antes de entrar e feriado com a loja fechada (descanso pago); a semana conta no mês em que termina — nenhuma conta duas
    // vezes e a semana partida não "ganha" horas (a Renata, com as folgas nos dias de novembro, ficava +8h na 1ª semana)
    const sinalH = (m) => (m > 0 ? '+' : m < 0 ? '−' : '') + hTxt(Math.abs(m));
    const devSem = (i, datas) => {
      const n = datas.filter((d) => { const c = celDe(i, d); if (!c) return true; return c.tipo !== 'ferias' && c.tipo !== 'antes' && !(c.tipo === 'fechado' && (eDe(d) || E).feriados.has(d)); }).length;
      return (op.equipe.cargaSemanal * 60 * n) / 7;
    };
    const semanasConta = semanasMes.filter(semDoMes);
    const deveria = (i) => Math.round(semanasConta.reduce((s, ds) => s + devSem(i, ds), 0) / 10) * 10;
    const liqDe = (i) => semanasConta.reduce((s, ds) => s + liqSem(i, ds), 0);
    const brutoDe = (i) => semanasConta.reduce((s, ds) => s + brutoSem(i, ds), 0);
    const bancoR = BHx && cfg ? BHx.daLoja(cfg) : null;
    const saldoDe = (p) => { const x = bancoR && bancoR.pessoas.get(TS.vendedorDaPessoa(p).toUpperCase()); return x ? x.saldo : 0; };
    // o que entrou e saiu do banco NESTE mês (feriados, folgas pelo banco, lançamentos e a diferença lançada; até hoje) — BANCO-MES-01
    const saldoMesDe = (p) => { const x = bancoR && bancoR.pessoas.get(TS.vendedorDaPessoa(p).toUpperCase()); if (!x) return 0; const r = BHx.resumoMes(x, ym); return r.fim - r.inicio; };
    const bancoTxt = (p) => `${sinalH(saldoMesDe(p)) || '0h00'} / ${sinalH(saldoDe(p)) || '0h00'}`;
    const resumoMes = (paraPdf, D = (t) => (paraPdf ? null : TS.dica(t))) => h('table', { class: 'sem-t resumo' + (paraPdf ? ' pdf' : '') },
      h('thead', null, h('tr', null, h('th', { class: 'l' }, 'Resumo do mês', D('O total do mês de cada pessoa da escala.')), h('th', null, 'Dias trabalhados', D('Dias do mês em que a pessoa está escalada para trabalhar.')), h('th', null, 'Folgas', D('Dias de folga no mês (inclui a folga pelo banco de horas); não conta férias nem dia com a loja fechada.')), h('th', null, 'Férias', D('Dias de férias da pessoa dentro do mês.')), h('th', { class: 'tot' }, 'Deveria trabalhar', D(`Por semana inteira: carga semanal (${op.equipe.cargaSemanal}h) em cada semana que termina neste mês, tirando 1/7 por dia de férias ou feriado com a loja fechada. A semana que começa num mês e termina no outro conta no mês em que termina.`)), h('th', { class: 'tot' }, 'Horas totais', D('Horas escaladas nas semanas que terminam neste mês (a semana inteira, com os dias do mês vizinho), da entrada à saída (com o intervalo).')), h('th', { class: 'tot' }, 'Horas líquidas', D('Horas trabalhadas sem o intervalo nas semanas que terminam neste mês (a semana inteira); embaixo, a diferença para o que deveria trabalhar — é a que vai para o banco de horas.')), bancoR ? h('th', { class: 'tot' }, 'Saldo do banco', D('Dois números: o primeiro é o do mês — o que entrou e saiu do banco neste mês (feriados, folgas pelo banco, lançamentos e a diferença do mês, se já lançada); o segundo é o total — o saldo de hoje no banco de horas, somando todos os meses (aba Banco de horas). + a loja deve à pessoa; − a pessoa deve horas. A diferença da escala só entra no banco pelo botão "Lançar a diferença final do mês no banco".')) : null)),
      h('tbody', null, E.pessoas.map((p, i) => {
        const row = E.cel[i];
        return h('tr', null, h('th', { class: 'l' }, p.nome), h('td', null, String(row.filter((c) => c.tipo === 'trab').length)), h('td', null, String(row.filter((c) => c.tipo === 'folga').length)),
          h('td', null, String(row.filter((c) => c.tipo === 'ferias').length)), h('td', { class: 'tot' }, hTxt(deveria(i))), h('td', { class: 'tot' }, hTxt(brutoDe(i))),
          h('td', { class: 'tot liq' }, hTxt(liqDe(i)), h('small', { class: 'esc-dif ' + (liqDe(i) - deveria(i) < -5 ? 'neg' : liqDe(i) - deveria(i) > 5 ? 'pos' : 'muted') }, ` ${sinalH(liqDe(i) - deveria(i))}`)),
          bancoR ? h('td', { class: 'tot bh-saldo ' + (saldoDe(p) > 0 ? 'pos' : saldoDe(p) < 0 ? 'neg' : ''), title: `No mês ${sinalH(saldoMesDe(p)) || '0h00'} · total ${sinalH(saldoDe(p)) || '0h00'}` }, bancoTxt(p)) : null);
      })));
    const tabela = (paraPdf) => h('div', { class: 'semanas' }, semanasMes.map((datas, n) => blocoSemana(datas, n + 1, paraPdf)), resumoMes(paraPdf)); // o saldo do banco está na coluna do resumo (ESC-DEVE-01)
    // celular (ESC-MOB-01, mockup aprovado pelo dono em 25/11/2026): no lugar das semanas que rolavam de lado, a semana em
    // 7 botões (‹ › troca de semana), o dia escolhido com cada pessoa numa linha (tocar ajusta, como na tabela) e o resumo
    // do mês uma linha por pessoa. O PDF e o computador continuam com a tabela.
    const tabelaMob = (ed) => {
      const hojeIso = TS.dayToIso ? TS.dayToIso(TS.todayDay()) : '';
      const naTela = (d) => !!d && (E.dias.includes(d) || (!!eDe(d) && semanasMes.some((ds) => ds.includes(d)))); // dia do mês ou do vizinho na mesma semana (ESC-VIZ-01)
      let dia = naTela(state.escDia) ? state.escDia : AJ.sel && naTela(AJ.sel.iso) ? AJ.sel.iso : E.dias.includes(hojeIso) ? hojeIso : E.dias[0];
      const ns = Math.max(0, semanasMes.findIndex((ds) => ds.includes(dia)));
      const datas = semanasMes[ns] || [];
      const ir = (d) => { state.escDia = d; AJ.sel = null; TS.render(); };
      const X0 = eDe(dia) || E, k0 = X0.dias.indexOf(dia), viz0 = X0 !== E;
      const naLoja = (d) => { const X = eDe(d), k = X ? X.dias.indexOf(d) : -1; return k < 0 ? null : X.cel.every((row) => row[k].tipo === 'fechado') ? -1 : X.cel.filter((row) => row[k].tipo === 'trab').length; };
      const dentro = datas.filter((d) => E.dias.includes(d));
      const nav = h('div', { class: 'escm-sem' },
        h('button', { type: 'button', class: 'escm-seta', 'aria-label': 'Semana anterior', disabled: ns === 0 || null, onclick: () => { const ds = semanasMes[ns - 1]; ir(ds.filter((d) => E.dias.includes(d)).pop()); } }, '‹'),
        h('b', null, `Semana ${ns + 1} · ${dentro[0].slice(8)} a ${dentro[dentro.length - 1].slice(8)}/${dentro[dentro.length - 1].slice(5, 7)}`),
        h('button', { type: 'button', class: 'escm-seta', 'aria-label': 'Próxima semana', disabled: ns === semanasMes.length - 1 || null, onclick: () => { const ds = semanasMes[ns + 1]; ir(ds.find((d) => E.dias.includes(d))); } }, '›'));
      const dias = h('div', { class: 'escm-dias', role: 'group', 'aria-label': 'Dia' }, datas.map((d) => {
        const n = naLoja(d), fer = (eDe(d) || E).feriados.get(d), min = minimoDia(d);
        return h('button', { type: 'button', class: 'escm-dia' + (d === dia ? ' on' : '') + (fer ? ' fer' : '') + (E.dias.includes(d) ? '' : ' viz') + (n != null && n >= 0 && min && n < min ? ' falta' : ''), disabled: n == null || null, 'aria-pressed': String(d === dia), title: fer ? fer.nome : '', onclick: () => ir(d) },
          h('span', null, DSN[dowDe(d)]), h('b', null, d.slice(8)), h('small', null, n == null ? '' : n < 0 ? 'fech.' : `${n} pess.`));
      }));
      const n0 = naLoja(dia), fer0 = X0.feriados.get(dia), min0 = minimoDia(dia);
      const NOMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
      const hfx0 = fer0 && TS.horarioFeriado ? TS.horarioFeriado({ ...(cfg || {}), operacao: op }, dia) : null;
      const tit = h('div', { class: 'escm-tit' + (viz0 ? ' viz' : '') }, h('b', null, `${NOMES[dowDe(dia)]}, ${dia.slice(8)}/${dia.slice(5, 7)}`, viz0 ? h('small', { class: 'viz-mes' }, ` · escala de ${TS.MESES_LONGOS[+dia.slice(5, 7) - 1].toLowerCase()} (não entra nas horas deste mês)`) : null, fer0 ? h('small', { class: 'escm-fer' }, ` · ${fer0.nome}${hfx0 ? ` · loja ${hfx0.fechado ? 'fechada' : `${hfx0.abre}–${hfx0.fecha}`}` : ''}`) : null),
        h('span', { class: n0 >= 0 && min0 && n0 < min0 ? 'neg' : 'muted' }, n0 < 0 ? 'loja fechada' : `${n0} ${n0 === 1 ? 'pessoa' : 'pessoas'} na loja${min0 && n0 < min0 ? ` · mínimo ${min0}` : ''}`));
      const linhas = E.pessoas.map((p, i) => {
        const c = X0.cel[i][k0];
        const abre = c.tipo === 'ferias' || c.tipo === 'fechado' || c.tipo === 'antes' ? null : () => { state.escDia = dia; AJ.sel = AJ.sel && AJ.sel.iso === dia && AJ.sel.i === i ? null : { iso: dia, i }; TS.render(); };
        const marca = c.aj ? ' •' : '';
        const dir = c.tipo === 'trab' ? h('span', { class: 'escm-h' }, `${hhmm(c.ini)}–${hhmm(c.fim)}${marca}`)
          : h('span', { class: 'escm-h ' + c.tipo }, (c.tipo === 'antes' ? 'Ainda não entrou' : c.tipo === 'ferias' ? 'Férias' : c.tipo === 'fechado' ? 'Fechado' : c.banco ? 'Folga (banco)' : 'Folga') + marca);
        const sub = c.tipo === 'trab' ? [c.pausa ? `intervalo ${hhmm(c.pausa[0])}–${hhmm(c.pausa[1])}` : 'sem intervalo', `${hLiq(liquido(c))} líquidas`] : [/rodízio|após/.test(c.motivo || '') ? 'folga do rodízio' : /^(folga|férias|fechado)$/i.test(String(c.motivo || '').trim()) ? '' : c.motivo || ''];
        const selec = AJ.sel && AJ.sel.iso === dia && AJ.sel.i === i;
        return h('div', { class: 'lmob-it escm-p' + (selec ? ' sel' : '') + (abre ? ' clicavel' : '') + (viz0 ? ' viz' : ''), role: abre ? 'button' : null, tabindex: abre ? 0 : null, onclick: abre, onkeydown: abre ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abre(); } } : null },
          h('div', { class: 'lmob-l1' }, h('span', { class: 'lmob-nome' }, TS.msgWpp ? TS.msgWpp.nomeProprio(p.nome) : p.nome), dir),
          sub.filter(Boolean).length ? h('div', { class: 'lmob-l2' }, sub.filter(Boolean).map((t) => h('span', null, t))) : null,
          selec && ed ? h('div', { class: 'escm-ed', onclick: (e) => e.stopPropagation() }, ed) : null);
      });
      const resumo = h('div', { class: 'lmob escm-res' }, E.pessoas.map((p, i) => {
        const row = E.cel[i];
        const fer = row.filter((c) => c.tipo === 'ferias').length;
        return h('div', { class: 'lmob-it' }, h('div', { class: 'lmob-l1' }, h('span', { class: 'lmob-nome' }, TS.msgWpp ? TS.msgWpp.nomeProprio(p.nome) : p.nome), h('span', { class: 'lmob-val' }, hTxt(liqDe(i)), h('small', null, ` líquidas de ${hTxt(deveria(i))}`))),
          h('div', { class: 'lmob-l2' }, h('span', null, `${row.filter((c) => c.tipo === 'trab').length} dias`), h('span', null, `${row.filter((c) => c.tipo === 'folga').length} folgas`), fer ? h('span', null, `${fer} férias`) : null, h('span', { class: liqDe(i) - deveria(i) < -5 ? 'neg' : '' }, `diferença ${sinalH(liqDe(i) - deveria(i)) || '0h00'}`), bancoR ? h('span', { title: 'Banco de horas: do mês / total' }, `banco ${bancoTxt(p)}`) : null, h('span', null, `${hTxt(brutoDe(i))} com intervalo`)));
      }));
      return h('div', { class: 'escm' }, nav, dias, tit, h('div', { class: 'lmob escm-lista' }, linhas), h('div', { class: 'escm-tit' }, h('b', null, 'Resumo do mês')), resumo);
    };
    // na tela: só as cores numa linha e o resto em "Como ler ▸"; no PDF/impressão a legenda sai inteira
    const legenda = (paraPdf) => (!paraPdf ? h('div', { class: 'mes-leg' }, h('span', { class: 'l-trab' }, 'trabalho'), h('span', { class: 'l-folga' }, 'folga'), h('span', { class: 'l-rod' }, 'folga do rodízio'), h('span', { class: 'l-ferias' }, 'férias'), h('span', { class: 'l-fer' }, 'feriado'), E.cel.some((r) => r.some((c) => c.tipo === 'antes')) ? h('span', null, '— = antes de entrar na escala') : null,
      h('details', { class: 'est-como' }, h('summary', null, 'Como ler ▸'),
        h('p', null, 'Cada dia mostra entrada–saída (int. = intervalo). Folga do rodízio = domingo e segunda. • ou * = ajuste manual. Total = horas com o intervalo; Líquida (e "líquidas" em cada dia) = sem o intervalo. ✎ = horário próprio do feriado (tela Feriados).')))
      : h('div', { class: 'mes-leg' }, h('span', { class: 'l-trab' }, 'entrada–saída (int. = intervalo)'), h('span', { class: 'l-folga' }, 'folga'), h('span', { class: 'l-rod' }, 'folga do rodízio (domingo e segunda)'),
      h('span', { class: 'l-ferias' }, 'férias'), h('span', { class: 'l-fer' }, 'feriado'), E.cel.some((r) => r.some((c) => c.tipo === 'antes')) ? h('span', null, '— = antes de entrar na escala') : null, h('span', null, '• ou * = ajuste manual'), h('span', null, 'Total = com intervalo · Líquida (e "líquidas" em cada dia) = sem intervalo'), h('span', { class: 'fer-hor proprio' }, '✎ = horário próprio do feriado (tela Feriados)')));
    const ferMes = [...E.feriados.values()];
    const imprimir = (ev) => {
      document.getElementById('impressao')?.remove();
      const el = h('div', { id: 'impressao' }, h('section', { class: 'imp-pag imp-escala' },
        h('div', { class: 'imp-cab' }, h('div', null, h('div', { class: 'imp-marca' }, 'Tea Shop'), h('div', null, lojaNome || '')),
          h('div', { class: 'imp-dir' }, h('div', { class: 'imp-tit' }, 'Escala de trabalho'), h('div', null, `${TS.MESES_LONGOS[+ym.slice(5, 7) - 1]} de ${ym.slice(0, 4)}`), h('div', null, `Escala ${op.equipe.escala}${op.equipe.modelo === 'rodizio' ? ' · rodízio de domingo' : op.equipe.modelo === 'rodizio-2' ? ' · duas folgas seguidas' : ''}`))),
        tabela(true), legenda(true),
        ferMes.length ? h('p', { class: 'imp-obs' }, 'Feriados: ' + ferMes.map((f) => `${f.data.slice(8)}/${f.data.slice(5, 7)} ${f.nome}`).join(' · ')) : null,
        alertas.length ? h('p', { class: 'imp-obs' }, 'Atenção: ' + alertas.join(' · ')) : null,
        h('p', { class: 'imp-obs' }, `Intervalo: ${op.equipe.intervalo || 0} min nas jornadas acima de 7h${op.equipe.intervaloAte8 != null ? `, ${op.equipe.intervaloAte8} min nas de 4h a 7h` : ''}; cada pessoa num horário diferente. Emitido em ${new Date().toLocaleString('pt-BR')}.`),
        h('div', { class: 'imp-ass' }, h('div', null, h('span'), 'Responsável pela loja'), h('div', null, h('span'), 'Ciente da equipe'))));
      // PDF-ARQ-01: no celular (iPhone) gera o arquivo PDF; no computador abre a impressão ("Salvar como PDF")
      if (TS.pdfComoArquivo && TS.pdfComoArquivo() && TS.gerarPdfFechamento) {
        const bt = ev && ev.currentTarget, txt = bt && bt.textContent;
        if (bt) { bt.disabled = true; bt.textContent = 'Gerando o PDF…'; }
        const pag = el.firstChild; el.remove();
        TS.gerarPdfFechamento([pag], { janela: 1200 })
          .then((blob) => TS.entregarPdf(blob, `escala-${ym}${lojaNome ? '-' + String(lojaNome).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() : ''}.pdf`))
          .catch((e) => TS.avisar(TS.erroDeRede && TS.erroDeRede(e) ? 'Sem conexão com o painel agora. Tente de novo em instantes.' : 'Não consegui gerar o PDF agora. Tente de novo.', { titulo: 'Não deu certo' }))
          .finally(() => { if (bt) { bt.disabled = false; bt.textContent = txt; } });
        return;
      }
      document.body.append(el);
      document.body.classList.add('imprimindo-doc');
      const limpar = () => { document.body.classList.remove('imprimindo-doc'); el.remove(); window.removeEventListener('afterprint', limpar); };
      window.addEventListener('afterprint', limpar);
      setTimeout(() => { window.print(); setTimeout(() => { if (document.body.classList.contains('imprimindo-doc') && !window.matchMedia('print').matches) limpar(); }, 1000); }, 100);
    };
    // editor do dia selecionado
    const editor = (() => {
      const EX = AJ.sel ? eDe(AJ.sel.iso) : null; // o dia pode ser do mês vizinho (ESC-VIZ-01): a escala e os ajustes são os de lá
      if (!AJ.sel || !EX || !EX.dias.includes(AJ.sel.iso) || !EX.pessoas[AJ.sel.i]) return null;
      const { iso, i } = AJ.sel;
      const k = EX.dias.indexOf(iso);
      const vizM = iso.slice(0, 7) !== ym;
      const AJD = ajDoDia(iso);
      const p = EX.pessoas[i], N = p.nome.trim().toUpperCase();
      const atual = EX.cel[i][k];
      const ajAtual = (AJD[iso] || {})[N];
      const modo = h('select', { class: 'f-input' }, h('option', { value: 'auto', selected: !ajAtual || null }, 'Automático (sem ajuste)'), h('option', { value: 'folga', selected: (ajAtual?.tipo === 'folga' && !ajAtual.banco) || null }, 'Folga'),
        TS.bancoHoras ? h('option', { value: 'banco', selected: (ajAtual?.tipo === 'folga' && ajAtual.banco) || null }, 'Folga pelo banco de horas') : null,
        h('option', { value: 'trab', selected: ajAtual?.tipo === 'trab' || null }, 'Trabalha'), h('option', { value: 'troca' }, 'Trocar o dia com…'));
      const ini = h('input', { class: 'f-input', type: 'time', value: ajAtual?.ini || (atual.tipo === 'trab' ? hhmm(atual.ini) : '10:00') });
      const fim = h('input', { class: 'f-input', type: 'time', value: ajAtual?.fim || (atual.tipo === 'trab' ? hhmm(atual.fim) : '18:00') });
      const com = h('select', { class: 'f-input' }, EX.pessoas.map((q, j) => (j === i ? null : h('option', { value: j }, `${q.nome} (${EX.cel[j][k].tipo === 'trab' ? `${hhmm(EX.cel[j][k].ini)}–${hhmm(EX.cel[j][k].fim)}` : EX.cel[j][k].motivo || 'folga'})`))).filter(Boolean));
      // horário da loja nesse dia (feriado tem o seu) e jornada padrão: atalhos e conferência na hora
      const hfSel = EX.feriados.has(iso) && TS.horarioFeriado ? TS.horarioFeriado({ ...(cfg || {}), operacao: op }, iso) : null;
      const fSel = hfSel && !hfSel.fechado ? hfSel : op.funcionamento[DIAS[wdDe(iso)]];
      const abreM = fSel && !fSel.fechado ? hm(fSel.abre) : null, fechaM = fSel && !fSel.fechado ? hm(fSel.fecha) : null;
      const eq = op.equipe, trabPad = Math.round(((eq.cargaSemanal * 60) / diasDaEscala(eq.escala)) / B) * B;
      const totalPad = trabPad + intervaloMin(eq, trabPad);
      for (const x of [ini, fim]) { x.step = 600; if (abreM != null) { x.min = hhmm(abreM); x.max = hhmm(fechaM); } } // relógio de 10 em 10 min
      const resumo = h('small', { class: 'aj-resumo muted' });
      const hTxt2 = (m) => `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
      const conferir = () => {
        if (!ini.value || !fim.value || ini.value >= fim.value) { resumo.className = 'aj-resumo neg'; resumo.textContent = 'A entrada precisa ser antes da saída.'; return; }
        const dur = hm(fim.value) - hm(ini.value);
        const ivA = +eq.intervalo || 0; const iv = dur - ivA > LIMITE_INTERVALO ? ivA : intervaloMin(eq, dur - intervaloMin(eq, Math.min(dur, LIMITE_INTERVALO)));
        const trab = iv && dur - iv > 240 ? dur - iv : dur;
        const avisos = [];
        if (abreM != null && (hm(ini.value) < abreM || hm(fim.value) > fechaM)) avisos.push(`fora do horário da loja (${hhmm(abreM)}–${hhmm(fechaM)})`);
        if (trab > trabPad + 5) avisos.push(`${hTxt2(trab - trabPad)} a mais que a jornada padrão (${hTxt2(trabPad)})`);
        else if (trab < trabPad - 5) avisos.push(`${hTxt2(trabPad - trab)} a menos que a jornada padrão (${hTxt2(trabPad)})`);
        resumo.className = 'aj-resumo ' + (avisos.length ? 'neg' : 'muted');
        resumo.textContent = `${hTxt2(dur)} no total = ${hTxt2(trab)} de trabalho${trab < dur ? ` + ${dur - trab} min de intervalo` : ''}${avisos.length ? ' · ⚠ ' + avisos.join(' · ') : ''}`;
      };
      ini.addEventListener('input', conferir); fim.addEventListener('input', conferir);
      const atalho = (rot, a, b) => (a == null ? null : h('button', { type: 'button', class: 'btn aj-atalho', onclick: () => { modo.value = 'trab'; mostrar(); ini.value = hhmm(a); fim.value = hhmm(b); conferir(); } }, h('b', null, rot), h('small', null, `${hhmm(a)}–${hhmm(b)}`)));
      const cabe = abreM != null && fechaM - abreM >= totalPad;
      const meio = cabe ? Math.round((abreM + (fechaM - abreM - totalPad) / 2) / B) * B : null;
      const atalhos = abreM != null ? h('div', { class: 'aj-atalhos' },
        cabe ? atalho('Abre', abreM, abreM + totalPad) : atalho('Dia todo', abreM, fechaM),
        cabe && fechaM - abreM - totalPad >= 60 ? atalho('Meio', meio, meio + totalPad) : null, // só quando sobra pelo menos 1h no dia
        cabe ? atalho('Fecha', fechaM - totalPad, fechaM) : null) : null;
      const blocoHora = h('div', null, atalhos, h('div', { class: 'aj-linha aj-horas' }, h('label', null, h('span', null, 'Entrada'), ini), h('label', null, h('span', null, 'Saída'), fim)), resumo);
      conferir();
      const blocoTroca = h('div', { class: 'aj-linha' }, h('span', null, 'Com'), com);
      const mostrar = () => { blocoHora.hidden = modo.value !== 'trab'; blocoTroca.hidden = modo.value !== 'troca'; };
      const DSP0 = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados'];
      const wdSel0 = new Date(iso + 'T12:00:00Z').getUTCDay();
      // pontual (só este dia) ou repete (este e os próximos do mesmo dia da semana, e nos próximos meses ao replicar)
      const vale = h('select', { class: 'f-input aj-vale', 'aria-label': 'Vale para' },
        h('option', { value: 'dia', selected: !ajAtual?.repete || null }, 'Só neste dia (pontual)'),
        h('option', { value: 'repete', selected: ajAtual?.repete || null }, `Neste e nos próximos ${DSP0[wdSel0]} (também nos próximos meses)`));
      const blocoVale = h('div', { class: 'aj-linha' }, h('span', null, 'Vale para'), vale);
      const mostrarVale = () => { blocoVale.hidden = modo.value === 'auto' || modo.value === 'banco'; }; // folga pelo banco: só este dia
      modo.addEventListener('change', mostrarVale); mostrarVale();
      modo.addEventListener('change', mostrar); mostrar();
      const comoAjuste = (c) => (c.tipo === 'trab' ? { tipo: 'trab', ini: hhmm(c.ini), fim: hhmm(c.fim) } : { tipo: 'folga' });
      const erro = h('span', { class: 'neg' });
      const aplicar = () => {
        const novos = {}; // NOME → ajuste (ou null = tirar)
        if (modo.value === 'auto') novos[N] = null;
        else if (modo.value === 'folga') novos[N] = { tipo: 'folga' };
        else if (modo.value === 'banco') novos[N] = { tipo: 'folga', banco: true }; // desconta a jornada no banco de horas (BANCO-03)
        else if (modo.value === 'trab') { if (!ini.value || !fim.value || ini.value >= fim.value) { erro.textContent = 'A entrada precisa ser antes da saída.'; return; } novos[N] = { tipo: 'trab', ini: ini.value, fim: fim.value }; }
        else { const j = +com.value; const outra = EX.pessoas[j].nome.trim().toUpperCase(); novos[N] = comoAjuste(EX.cel[j][k]); novos[outra] = comoAjuste(atual); }
        const repete = modo.value !== 'auto' && modo.value !== 'banco' && vale.value === 'repete';
        // repete: este dia e os próximos do mesmo dia da semana no mês (feriados e férias ficam de fora); pontual: só este dia
        // no mês vizinho, só o dia que aparece aqui (o "repete" fica marcado e vale ao replicar a partir de lá)
        const dias = repete && !vizM ? [iso, ...EX.dias.filter((x) => x > iso && new Date(x + 'T12:00:00Z').getUTCDay() === wdSel0 && !EX.feriados.has(x))] : [iso];
        let n = 0;
        for (const dd of dias) {
          const k2 = EX.dias.indexOf(dd);
          const alvo = (AJD[dd] ||= {});
          for (const [nome, aj] of Object.entries(novos)) {
            if (aj == null) { delete alvo[nome]; continue; }
            const j = EX.pessoas.findIndex((q) => q.nome.trim().toUpperCase() === nome);
            if (dd !== iso && j >= 0 && (EX.cel[j][k2].tipo === 'ferias' || EX.cel[j][k2].tipo === 'antes')) continue; // férias e antes de entrar prevalecem
            alvo[nome] = repete ? { ...aj, repete: true } : { ...aj }; n++;
          }
          if (!Object.keys(alvo).length) delete AJD[dd];
        }
        if (vizM) AJ.vizSujo[iso.slice(0, 7)] = true;
        AJ.sujo = true; AJ.sel = null; AJ.msg = vizM ? `Ajuste de ${iso.slice(8)}/${iso.slice(5, 7)} feito aqui e guardado na escala de ${TS.MESES_LONGOS[+iso.slice(5, 7) - 1].toLowerCase()} ao salvar.` : repete ? `Ajuste aplicado em ${dias.length} ${DSP0[wdSel0]} deste mês; ao replicar, vai também para os próximos meses.` : ''; TS.render();
      };
      const DSN = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
      return h('div', { class: 'aj-editor' },
        h('div', { class: 'aj-tit' }, `${p.nome} · ${iso.slice(8)}/${iso.slice(5, 7)} (${DSN[new Date(iso + 'T12:00:00Z').getUTCDay()]})`, vizM ? h('small', { class: 'viz-mes' }, ` · escala de ${TS.MESES_LONGOS[+iso.slice(5, 7) - 1].toLowerCase()}`) : null, h('small', null, ` — hoje: ${atual.tipo === 'trab' ? `${hhmm(atual.ini)}–${hhmm(atual.fim)}` : atual.motivo || 'folga'}`)),
        h('div', { class: 'aj-linha' }, modo), blocoHora, blocoTroca, blocoVale,
        h('div', { class: 'aj-linha' }, h('button', { type: 'button', class: 'btn primary', onclick: aplicar }, 'Aplicar'), h('button', { type: 'button', class: 'btn', onclick: () => { AJ.sel = null; TS.render(); } }, 'Cancelar'), erro),
        h('small', { class: 'muted' }, 'O painel trava a sua escolha e refaz os turnos das outras pessoas nesse dia para manter a loja coberta.'));
    })();
    const salvarAj = async (btn) => {
      if (TS.demo) { AJ.msg = 'Na apresentação nada é salvo: os ajustes ficam só nesta tela.'; TS.render(); return; }
      btn.disabled = true;
      try {
        // o mês da tela e os meses vizinhos que tiveram dia ajustado aqui (ESC-VIZ-01), cada um na sua rota
        const meses = [[ym, AJ.dados], ...Object.keys(AJ.vizSujo).filter((m) => AJ.vizSujo[m]).map((m) => [m, AJ.viz[m]])];
        for (const [m, dados] of meses) {
          const r = await fetch(`/api/escala-ajustes?loja=${encodeURIComponent(cfg.id)}&ym=${m}`, { method: 'PUT', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ ajustes: dados, versao: AJ.ver[m] }) });
          const j = await r.json().catch(() => ({}));
          if (r.status === 409 && j.erro) { btn.disabled = false; TS.naoSalvo(j.erro); return; }
          if (!r.ok) throw new Error(j.erro || 'Falha ao salvar.');
          if (j.versao) { AJ.ver[m] = j.versao; cfg.versoes = { ...(cfg.versoes || {}), escala: { ...((cfg.versoes || {}).escala || {}), [m]: j.versao } }; }
          cfg.escalaAjustes = { ...(cfg.escalaAjustes || {}), [m]: JSON.parse(JSON.stringify(dados)) };
          if (m !== ym) AJ.vizSujo[m] = false;
        }
        AJ.sujo = false; AJ.msg = ''; TS.render();
      } catch (e) { btn.textContent = e.message; btn.disabled = false; }
    };
    // replicar os ajustes para outro mês: só os marcados para repetir ("neste e nos próximos…"), em todos os mesmos dias da
    // semana do mês de destino (`ajustesQueRepetem`). Ajuste pontual fica só no dia dele (decisão do dono).
    // Feriados do destino ficam de fora; férias e quem saiu da equipe são tirados aqui.
    const nomesEq = new Set(pessoasDe(op.equipe).map((q) => q.nome.trim().toUpperCase()));
    const deFerias = (nome, iso) => { const v = TS.nomeNasVendas(op.equipe, nome); return ((cfg && cfg.ferias) || []).some((f) => String(f.vendedor).trim().toUpperCase() === v && f.de <= iso && f.ate >= iso); }; // nome da escala → vendedor (ESC-19)
    function replicar(srcYm, dstYm, src) {
      const ferSrc = new Set(TS.feriadosDoMes ? TS.feriadosDoMes(cfg, srcYm).map((f) => f.data) : []);
      const ferDst = new Set(TS.feriadosDoMes ? TS.feriadosDoMes(cfg, dstYm).map((f) => f.data) : []);
      const out = {}; let n = 0;
      for (const [d, a] of Object.entries(ajustesQueRepetem(srcYm, dstYm, src, ferDst))) {
        for (const [nome, x] of Object.entries(a)) if (nomesEq.has(nome) && !deFerias(nome, d)) { (out[d] ||= {})[nome] = { ...x }; n++; }
      }
      return { out, n };
    }
    const iM = meses.indexOf(ym), prox = meses[iM + 1], ant = meses[iM - 1];
    const salvos = (m) => ((cfg && cfg.escalaAjustes) || {})[m] || {};
    const nomeMes = (m) => TS.MESES_LONGOS[+m.slice(5, 7) - 1].toLowerCase();
    // junta: o que já existe no destino continua (pontuais); os que repetem chegam por cima, só onde não houver ajuste da pessoa
    const juntar = (base, vindo) => { const out = JSON.parse(JSON.stringify(base || {})); for (const [d, a] of Object.entries(vindo)) for (const [nome, x] of Object.entries(a)) if (!(out[d] && out[d][nome])) (out[d] ||= {})[nome] = x; return out; };
    const nRepete = (dados) => Object.values(dados || {}).reduce((t, a) => t + Object.values(a).filter((x) => x && x.repete).length, 0);
    const btnReplicar = pode && prox && nAj ? h('button', { type: 'button', class: 'btn', title: `Leva para ${nomeMes(prox)} só os ajustes marcados para repetir ("neste e nos próximos…"), em todos os mesmos dias da semana. Ajuste pontual fica só no dia dele. Você confere lá antes de salvar.`, onclick: () => {
      if (AJ.sujo) { alert('Salve os ajustes deste mês antes de replicar.'); return; }
      if (!nRepete(AJ.dados)) { alert('Nenhum ajuste deste mês está marcado para repetir: os pontuais ficam só no dia deles. Para levar um ajuste aos próximos meses, abra o dia e escolha "Neste e nos próximos…".'); return; }
      const r = replicar(ym, prox, AJ.dados);
      state.escMesYm = prox;
      state.escAj = { chave: `${(cfg && cfg.id) || 'loja'}|${prox}`, dados: juntar(salvos(prox), r.out), sujo: true, sel: null, msg: `${r.n} ajuste(s) que repetem trazidos de ${nomeMes(ym)} (os pontuais ficaram lá). Confira e salve.` };
      TS.render();
    } }, `Replicar para ${nomeMes(prox)} ›`) : null;
    const btnTrazer = pode && ant && nRepete(salvos(ant)) ? h('button', { type: 'button', class: 'btn', title: `Traz de ${nomeMes(ant)} só os ajustes marcados para repetir, em todos os mesmos dias da semana deste mês (os pontuais ficam lá). Você confere antes de salvar.`, onclick: () => {
      const r = replicar(ant, ym, salvos(ant));
      AJ.dados = juntar(AJ.dados, r.out); AJ.sujo = true; AJ.sel = null; AJ.msg = `${r.n} ajuste(s) que repetem trazidos de ${nomeMes(ant)} (os pontuais ficaram lá). Confira e salve.`;
      TS.render();
    } }, `‹ Trazer de ${nomeMes(ant)}`) : null;
    const barraAj = h('div', { class: 'aj-barra' },
      h('span', { class: 'muted' }, nAj || AJ.msg ? `${nAj ? `${nAj} ajuste(s) manual(is) neste mês${AJ.sujo ? ' — não salvos' : ''}.` : AJ.sujo ? 'Ajustes não salvos.' : ''}${AJ.msg ? ' ' + AJ.msg : ''}`.trim() : 'Toque num dia de uma pessoa para ajustar (folga, horário ou troca). Os dias mais claros são do mês vizinho e também podem ser ajustados.'),
      pode && AJ.sujo ? (() => { const b = h('button', { type: 'button', class: 'btn primary' }, 'Salvar ajustes'); b.addEventListener('click', () => salvarAj(b)); return b; })() : null,
      nAj ? h('button', { type: 'button', class: 'btn ghost-danger', onclick: () => { AJ.dados = {}; AJ.sujo = true; AJ.sel = null; TS.render(); } }, 'Desfazer ajustes do mês') : null,
      TS.demo && AJ.sujo ? h('span', { class: 'muted' }, '(na apresentação os ajustes não são salvos)') : null);

    // BANCO-DIF-01 (pedido do dono, 30/11/2026): a diferença final do mês (horas líquidas − deveria trabalhar) vai para o banco
    // de horas só por este botão, uma vez por mês e depois que o mês acabou; cada pessoa vira um lançamento no último dia do mês
    const difBanco = (() => {
      // BANCO-DIF-01/02 (decisões do dono, 30/11/2026): a diferença do mês (horas líquidas − deveria trabalhar) só entra no banco
      // por este botão; pode lançar a qualquer momento, lançar de novo substitui o do mês (nunca duplica) e o aviso diz quando a
      // escala mudou depois do lançamento
      if (!cfg || !TS.bancoHoras) return null;
      const ultimo = E.dias[E.dias.length - 1];
      const hojeD = TS.hojeSP ? TS.hojeSP() : '';
      const acabou = hojeD > ultimo;
      if (hojeD && ym > hojeD.slice(0, 7)) return null; // mês que não começou
      const dataLanc = acabou || !hojeD ? ultimo : hojeD;
      const rotMes = `${TS.MESES_LONGOS[+ym.slice(5, 7) - 1].slice(0, 3).toLowerCase()}/${ym.slice(0, 4)}`;
      const nomeB = (n) => (TS.msgWpp ? TS.msgWpp.nomeProprio(n) : n);
      const ja = (((cfg.bancoHoras && cfg.bancoHoras.lanc) || []).filter((l) => l && l.dif === ym));
      const difs = E.pessoas.map((p, i) => ({ nome: p.nome.trim().toUpperCase(), rot: nomeB(p.nome), min: Math.round(liqDe(i) - deveria(i)) })).filter((x) => x.min);
      const chaveDe = (lst) => lst.map((x) => `${x.nome}:${x.min}`).sort().join('|');
      const mudou = ja.length && chaveDe(ja) !== chaveDe(difs);
      const listaTxt = (lst) => lst.map((x) => `${x.rot || nomeB(x.nome)} ${sinalH(x.min)}`).join(' · ');
      const enviar = async (corpo) => {
        const r = await fetch(TS.api(`banco-horas/diferenca?loja=${encodeURIComponent(cfg.id)}`), { method: 'POST', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || 'Não foi salvo.');
        return j;
      };
      const lancar = async (bt) => {
        if (!difs.length) return;
        const ok = await TS.perguntar(`${ja.length ? 'Atualizar' : 'Lançar'} a diferença de ${rotMes} no banco de horas?`, {
          texto: `${difs.map((x) => `${x.rot}: ${sinalH(x.min)}`).join(' · ')}. Positivo = a loja deve à pessoa; negativo = a pessoa deve horas.${ja.length ? ' Substitui o que foi lançado antes para este mês.' : ''}${acabou ? '' : ` O mês ainda não acabou: a conta é pela escala de hoje; se a escala mudar, lance de novo (substitui).`} Entra no banco em ${TS.fmt.date(dataLanc)} (dá para desfazer).`,
          ok: ja.length ? 'Atualizar' : 'Lançar' });
        if (ok == null) return;
        bt.disabled = true;
        try {
          const j = await enviar({ ym, saldos: difs.map((x) => ({ nome: x.nome, min: x.min })) });
          const por = (TS.eu && TS.eu.nome) || '';
          const resto = ((cfg.bancoHoras && cfg.bancoHoras.lanc) || []).filter((l) => !l || l.dif !== ym);
          cfg.bancoHoras = { ...(cfg.bancoHoras || {}), lanc: [...resto, ...difs.map((x, k) => ({ id: (j.ids && j.ids[k]) || 'dif' + k, nome: x.nome, data: dataLanc, min: x.min, motivo: `Diferença da escala de ${rotMes}`, dif: ym, por }))] };
          TS.render();
        } catch (e) { bt.disabled = false; TS.naoSalvo(e); }
      };
      const desfazer = pode ? h('button', { type: 'button', class: 'link-btn', 'data-dif': 'desfazer', onclick: async () => {
        const ok = await TS.perguntar(`Desfazer a diferença de ${rotMes} no banco de horas?`, { texto: 'Os lançamentos deste mês saem do banco de cada pessoa.', ok: 'Desfazer' });
        if (ok == null) return;
        try { await enviar({ ym, desfazer: true }); cfg.bancoHoras = { ...(cfg.bancoHoras || {}), lanc: ((cfg.bancoHoras && cfg.bancoHoras.lanc) || []).filter((l) => l.dif !== ym) }; TS.render(); } catch (e) { TS.naoSalvo(e); }
      } }, 'desfazer') : null;
      if (ja.length) {
        const q = ja[0];
        const linha = h('div', { class: 'esc-dif-banco muted', 'data-dif': 'lancada' }, `Diferença de ${rotMes} lançada no banco de horas${q.por ? ` por ${q.por}` : ''}: ${listaTxt(ja)}. `, desfazer);
        if (!mudou) return linha;
        const bt = h('button', { type: 'button', class: 'btn', 'data-dif': 'atualizar', disabled: !difs.length || null }, '⇄ Atualizar no banco');
        bt.addEventListener('click', () => lancar(bt));
        return h('div', null, linha, h('div', { class: 'esc-dif-banco warn-t', 'data-dif': 'mudou' }, `A escala mudou desde então: agora ${difs.length ? listaTxt(difs) : 'ninguém tem diferença'}. `, pode && difs.length ? bt : null));
      }
      if (!pode) return null;
      const bt = h('button', { type: 'button', class: 'btn', 'data-dif': 'lancar', disabled: !difs.length || null,
        title: !difs.length ? 'Ninguém tem diferença neste mês.' : 'Lança no banco de horas a diferença de cada pessoa (horas líquidas − deveria trabalhar). Lançar de novo substitui.' }, '⇄ Lançar a diferença final do mês no banco');
      bt.addEventListener('click', () => lancar(bt));
      return h('div', { class: 'esc-dif-banco' }, bt, h('small', { class: 'muted' }, acabou ? ' A diferença de cada pessoa (coluna Horas líquidas) entra no banco de horas.' : ` ${rotMes} ainda não acabou: dá para lançar pela escala de hoje e lançar de novo se ela mudar.`));
    })();
    return TS.cardWithTools('Escala do mês', `Dia a dia, com feriados e férias.${op.vigente ? ` Usa as regras a partir de ${ymTxt(op.vigente)}.` : ''} ${L > 1 ? `Rodízio de ${L} semanas contado a partir ${semanaSeg(op.equipe) ? 'da segunda' : 'do domingo'} ${TS.fmt.date(inicioDe(op.equipe, op.equipe.inicioRodizio || INICIO_PADRAO))}.` : 'A semana-modelo se repete todas as semanas.'}`,
      h('div', { class: 'table-tools mes-tools' }, h('div', { class: 'mes-tools-esq' }, sel, btnTrazer, btnReplicar), h('button', { type: 'button', class: 'btn primary', 'data-esc': 'pdf', onclick: imprimir }, 'Exportar PDF')),
      alertas.length ? h('div', { class: 'notice' }, h('b', null, 'Atenção: '), alertas.slice(0, 6).join(' · '), alertas.length > 6 ? ` e mais ${alertas.length - 6}` : '') : null,
      barraAj, TS.ehCelular() ? null : editor,
      legenda(), TS.ehCelular() ? tabelaMob(editor) : tabela(false), difBanco);
  }

  /** escala em rodízio de domingo: ciclo de semanas (domingo a sábado) */
  function cartaoRodizio(need, op, horas, ideal) {
    const pessoas = pessoasDe(op.equipe);
    const r = montarRodizio(need, op, pessoas);
    const ORDEM = ordemSem(op.equipe); // dom..sáb ou seg..dom
    const tot = resumoRodizio(r);
    const sem = Math.min(state.escSemana || 0, r.L - 1);
    const fixosTxt = pessoas.map((p, i) => {
      const porSem = r.semanas.map((w, k) => [k, w.folgasSem[i].slice().sort((a, b) => a - b)]).filter(([, d]) => d.length);
      if (!porSem.length) return null;
      const chave = (d) => d.join(',');
      const iguais = porSem.every(([, d]) => chave(d) === chave(porSem[0][1]));
      const nomes = (d) => d.map((x) => DIAS_NOME[x]).join(' e ');
      return `${p.nome}: ${iguais ? nomes(porSem[0][1]) : porSem.map(([k, d]) => `sem. ${k + 1} ${d.map((x) => DIAS_CURTO[x]).join('/')}`).join(', ')}${p.folga === 'auto' ? ' (automático)' : ''}`;
    }).filter(Boolean).join(' · ');
    const excessos = r.semanas.map((w, k) => [k, w.excesso]).filter(([, x]) => x.length);
    const tabelaSemana = (w, idx) => h('div', { class: 'rod-semana' },
      h('div', { class: 'rod-tit' }, `Semana ${idx + 1}`, w.problemas.length ? h('span', { class: 'badge erro' }, `${w.problemas.length} alerta(s)`) : h('span', { class: 'badge ok' }, 'ok')),
      h('div', { class: 'table-wrap free' }, h('table', { class: 'escala-t' },
        h('thead', null, h('tr', null, h('th', { class: 'l' }, ''), ORDEM.map((wd) => h('th', null, DIAS_NOME[wd])))),
        h('tbody', null, pessoas.map((p, i) => h('tr', null, h('th', { class: 'l' }, p.nome), ORDEM.map((wd) => {
          const t = w.turnosP[i][wd];
          if (t) return h('td', { class: 'trab' + (wd === 6 ? ' dom' : '') }, h('b', null, `${hhmm(t.ini)}–${hhmm(t.fim)}`), t.pausa ? h('small', null, `intervalo ${hhmm(t.pausa[0])}–${hhmm(t.pausa[1])}`) : null);
          const m = w.motivos[i][wd] || (op.funcionamento[DIAS[wd]].fechado ? 'Fechado' : 'Folga');
          return h('td', { class: 'folga' + (m.includes('rodízio') || m.includes('após') ? ' rod' : '') }, m);
        })))),
        h('tfoot', null, h('tr', null, h('th', { class: 'l' }, 'Na loja'), ORDEM.map((wd) => {
          const n = pessoas.filter((_, i) => w.turnosP[i][wd]).length;
          const min = Math.max(...need[wd]);
          return h('td', { class: n < min && min > 0 ? 'neg' : 'muted' }, min ? `${n} pessoa(s)` : '—');
        }))))),
      w.problemas.length ? h('ul', { class: 'rod-prob' }, w.problemas.slice(0, 8).map((pb) => h('li', null, `${DIAS_NOME[pb.wd]} ${hhmm(pb.ini)}–${hhmm(pb.fim)}: ${pb.c === 0 ? 'loja sozinha (ninguém)' : `${pb.c} pessoa(s)`}, precisa de ${pb.n}`))) : null);
    const seg = r.L > 1 ? TS.seg(r.semanas.map((_, i) => [`Semana ${i + 1}`, String(i)]), String(sem), (v) => { state.escSemana = +v; TS.render(); }) : null;
    const w = r.semanas[sem];
    const cobertura = h('table', { class: 'mapa-t cob' },
      h('thead', null, h('tr', null, h('th'), horas.map((hr) => h('th', null, `${hr}h`)))),
      h('tbody', null, ORDEM.map((wd) => h('tr', null, h('th', { class: 'l' }, DIAS_CURTO[wd]), horas.map((hr) => {
        const n = need[wd][hr];
        if (!n) return h('td', { class: 'fechado' });
        const c = cobHora(w.cob[wd], faixaDia(op.funcionamento[DIAS[wd]]), hr);
        const cls = c === 0 ? 'vazio' : c < n ? 'falta' : c > n ? 'sobra' : 'ok';
        return h('td', { class: cls, title: `${DIAS_NOME[wd]} ${hr}h: ${c} na loja, precisa de ${n}` }, c);
      })))));
    const aviso = tot.descoberto > 0
      ? h('div', { class: 'notice err' }, `Com ${pessoas.length} pessoa(s) e essas regras, a loja fica sem ninguém ${fmt.n1(tot.descoberto / r.L)} h por semana em média.${ideal.soAberto ? ` Equipe mínima: ${ideal.soAberto} pessoas.` : ''}`)
      : tot.abaixo > 0 ? h('div', { class: 'notice' }, `A loja nunca fica sozinha, mas faltam pessoas nos picos ou no mínimo do dia em ${fmt.n1(tot.abaixo / r.L)} h por semana, em média. Veja os alertas de cada semana.${ideal.tudo ? ` Com ${ideal.tudo} pessoas fica tudo coberto.` : ''}`)
        : h('div', { class: 'notice ok' }, 'Essa equipe cumpre o rodízio, os mínimos de cada dia e os picos.');
    return TS.cardWithTools(`Semana-modelo do rodízio de domingo (${op.equipe.escala})`,
      `Semana de ${semanaSeg(op.equipe) ? 'segunda a domingo' : 'domingo a sábado'}. ${r.kDom ? `${r.kDom} pessoa(s) trabalham em cada domingo; ${r.folgamDom} folga(m)${duasSeguidas(op.equipe) ? ' — e folga(m) também na segunda; quem trabalha no domingo folga segunda e terça' : puxaSegunda(op.equipe) ? ` — e folga(m) também na segunda${semanaSeg(op.equipe) ? ' seguinte' : ''}` : ' (a segunda não vem junto)'}.` : 'Loja fechada no domingo.'} O ciclo se repete a cada ${r.L} semana(s). Jornada de ${Math.floor(r.jornada / 60)}h${String(Math.round(r.jornada % 60)).padStart(2, '0')} por dia${r.intervalo ? ` + ${r.intervalo} min de intervalo` : ''}. Confira a CLT e a convenção coletiva.`,
      seg, aviso,
      excessos.length ? h('div', { class: 'notice err' }, `Não deu para manter no máximo ${r.maxF} pessoa(s) de folga por dia em: ${excessos.map(([k, x]) => `semana ${k + 1} (${x.map((wd) => DIAS_NOME[wd]).join(', ')})`).join('; ')}. A regra de no máximo 6 dias seguidos de trabalho vale mais (quem folgou no rodízio trabalha de terça a sábado e precisa folgar logo no começo da semana seguinte). Para ter só ${r.maxF} de folga por dia: ${semanaSeg(op.equipe) ? '' : 'experimente "A semana começa na segunda" (a folga do domingo e a da segunda ficam em semanas diferentes e as folgas cabem), '}mais uma pessoa na equipe, um mínimo menor no sábado ou no domingo, ou mais folgas permitidas por dia.`) : null,
      r.seguidos && r.seguidos.length ? h('div', { class: 'notice err', 'data-aviso': 'seguidos' }, `Com essas regras alguém ainda passa de 6 dias seguidos de trabalho: ${r.seguidos.join('; ')}. Aumente o máximo de folgas por dia, diminua o mínimo de algum dia ou ajuste a escala à mão.`) : null,
      h('p', { class: 'muted rod-fixos' }, h('b', null, `Folgas nas semanas em que trabalha no domingo (no máximo ${r.maxF} de folga por dia): `), fixosTxt),
      tabelaSemana(w, sem),
      h('div', { class: 'f-label', style: { marginTop: '16px' } }, `Cobertura da semana ${sem + 1}`),
      h('div', { class: 'table-wrap free mapa-wrap' }, cobertura),
      h('div', { class: 'mapa-leg' }, h('span', { class: 'ok' }, 'na medida'), h('span', { class: 'sobra' }, 'sobra gente'), h('span', { class: 'falta' }, 'abaixo do necessário'), h('span', { class: 'vazio' }, 'ninguém')));
  }

  /** ajustes da simulação (horário e equipe); quem pode configurar também salva na loja */
  function cartaoAjustes(opInfo) {
    const op = state.mapaOp.op;
    const pode = TS.eu?.pode?.configurar && !TS.demo;
    const ed = TS.editorVigencias(op, () => TS.render(), { chave: opInfo.id, aoEscolher: (d) => { state.escMesYm = d; } }); // ESC-VIG-01
    const acoes = h('div', { class: 'cfg-acoes' });
    if (pode) {
      const b = h('button', { type: 'button', class: 'btn primary' }, 'Salvar na loja');
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          const r = await fetch(`/api/admin/lojas/${encodeURIComponent(opInfo.id)}/operacao`, { method: 'PUT', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ operacao: op }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.erro || 'Falha ao salvar.');
          b.textContent = 'Salvo ✓';
          TS.recarregar && TS.recarregar(true);
        } catch (e) { b.textContent = e.message; } finally { b.disabled = false; }
      });
      acoes.append(b);
    }
    acoes.append(h('button', { type: 'button', class: 'btn', onclick: () => { state.mapaOp = null; TS.render(); } }, 'Desfazer mudanças'));
    return TS.card('Horário e equipe', opInfo.salva ? 'Mude os valores para simular; a escala se recalcula na hora.' : 'Ainda não cadastrado para esta loja: os valores abaixo são um exemplo. Ajuste e salve.', ed, acoes);
  }
})();
