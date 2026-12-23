/* Páginas: Resumo, Comparativos, Comissionamento, Promoção + painel de filtros */
'use strict';
(function () {
  const { h, fmt, state } = TS;
  const R = () => TS.rules;

  // ======================= PERÍODO =======================
  const PRESETS = [
    ['Hoje', 'hoje'], ['Ontem', 'ontem'], ['Semana atual', 'semana'], ['Semana anterior', 'semanaAnt'], ['Mês atual', 'mes'], ['Mês anterior', 'mesAnt'], ['28 dias', '30d'], ['Ano atual', 'ano'], ['12 meses', '12m'], ['Tudo', 'tudo'],
  ];
  TS.PRESETS = PRESETS;
  /** "Mês atual", "Mês anterior" e "Ano atual" pelo calendário de Brasília (PER-CAL-01, decisão do dono 01/12/2026: no dia 1º,
   *  antes da primeira venda, "Mês atual" ainda mostrava novembro); "28 dias" e "12 meses" contam até o último dia com venda
   *  (não perdem dias quando a atualização atrasa). O fim do mês atual/ano é o último dia com venda; sem venda ainda, hoje. */
  TS.aplicarPreset = function (p, f = state.f) {
    const db = TS.db;
    const ref = new Date(db.maxDay * 86400000);
    const y = ref.getUTCFullYear(), m = ref.getUTCMonth();
    const hoje = TS.todayDay(), refH = new Date(hoje * 86400000);
    const yH = refH.getUTCFullYear(), mH = refH.getUTCMonth();
    const d = (yy, mm, dd) => Math.floor(Date.UTC(yy, mm, dd) / 86400000);
    const ateDe = (de) => (db.maxDay >= de ? db.maxDay : hoje);
    f.preset = p; f.ano = null; f.mes = null;
    if (p === 'hoje') { f.de = TS.todayDay(); f.ate = f.de; }
    else if (p === 'ontem') { f.de = TS.todayDay() - 1; f.ate = f.de; } // o dia anterior ao de hoje (Brasília)
    else if (p === 'semana') { const hj = TS.todayDay(); const wd = (new Date(hj * 86400000).getUTCDay() + 6) % 7; f.de = hj - wd; f.ate = f.de + 6; } // segunda a domingo
    // a semana passada inteira, de segunda a domingo (SEM-ANT-01, pedido do dono 07/12/2026)
    else if (p === 'semanaAnt') { const hj = TS.todayDay(); const wd = (new Date(hj * 86400000).getUTCDay() + 6) % 7; f.de = hj - wd - 7; f.ate = f.de + 6; }
    else if (p === 'mes') { f.de = d(yH, mH, 1); f.ate = ateDe(f.de); }
    else if (p === 'mesAnt') { f.de = d(yH, mH - 1, 1); f.ate = d(yH, mH, 0); }
    // "28 dias" (4 semanas inteiras: mesma quantidade de cada dia da semana; a chave continua '30d' por causa do estado salvo)
    else if (p === '30d') { f.de = db.maxDay - 27; f.ate = db.maxDay; }
    else if (p === 'ano') { f.de = d(yH, 0, 1); f.ate = ateDe(f.de); }
    else if (p === '12m') { f.de = d(y, m - 11, 1); f.ate = db.maxDay; }
    else if (p === 'tudo') { f.de = null; f.ate = null; }
  };
  /** "Mês atual" sem venda ainda (dia 1º, antes da primeira venda ou da atualização): a frase da tela vazia diz isso e leva ao
   *  mês anterior (PER-CAL-01). Fora desse caso, null (vale a frase de sempre de TS.empty). */
  TS.vazioMes = function () {
    const f = state.f, db = TS.db;
    if (!f || f.preset !== 'mes' || !db || f.de == null || db.maxDay >= f.de) return null;
    const mes = (day) => TS.MESES_LONGOS[new Date(day * 86400000).getUTCMonth()].toLowerCase();
    return TS.h('div', { class: 'empty', 'data-mes-vazio': '' }, `Ainda não há vendas de ${mes(f.de)}. `,
      TS.h('button', { type: 'button', class: 'link-btn', onclick: () => { TS.aplicarPreset('mesAnt'); TS.render(); } }, `Ver ${mes(f.de - 1)} ›`));
  };
  /** combos Ano / Mês: ano+mês = aquele mês; só ano = o ano todo; só mês = aquele mês em todos os anos */
  TS.aplicarAnoMes = function (ano, mes, f = state.f, padrao = '30d') {
    const d = (yy, mm, dd) => Math.floor(Date.UTC(yy, mm, dd) / 86400000);
    f.ano = ano || null; f.mes = mes || null;
    if (!f.ano && !f.mes) { TS.aplicarPreset(padrao, f); return; }
    f.preset = 'anomes';
    if (f.ano && f.mes) { f.de = d(f.ano, f.mes - 1, 1); f.ate = d(f.ano, f.mes, 0); }
    else if (f.ano) { f.de = d(f.ano, 0, 1); f.ate = d(f.ano, 11, 31); }
    else { f.de = null; f.ate = null; }
  };
  TS.MESES_LONGOS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  TS.periodoTexto = function () {
    const f = state.f;
    if (f.preset === 'anomes') {
      if (f.ano && f.mes) return `${TS.MESES_LONGOS[f.mes - 1]} de ${f.ano}`;
      if (f.ano) return `Ano de ${f.ano}`;
      return `${TS.MESES_LONGOS[f.mes - 1]} (todos os anos)`;
    }
    if (f.preset === 'hoje') return `Hoje · ${fmt.date(TS.dayToIso(f.de))}`;
    if (f.preset === 'ontem') return `Ontem · ${fmt.date(TS.dayToIso(f.de))}`;
    if (f.preset === 'semana') return `Semana atual · ${fmt.date(TS.dayToIso(f.de))} a ${fmt.date(TS.dayToIso(f.ate))}`;
    if (f.preset === 'semanaAnt') return `Semana anterior · ${fmt.date(TS.dayToIso(f.de))} a ${fmt.date(TS.dayToIso(f.ate))}`;
    if (f.de == null && f.ate == null) return 'Todo o histórico';
    return `${fmt.date(TS.dayToIso(f.de ?? TS.db.minDay))} a ${fmt.date(TS.dayToIso(f.ate ?? TS.db.maxDay))}`;
  };

  /** Período (datas + atalhos) e Ano e mês: o mesmo bloco em todas as telas; f = onde guarda (state.f ou o período dos Clientes) */
  // PER-SEL-01 (opção A do mockup, aprovada pelo dono em 11/12/2026): atalhos numa lista por tipo, cada um com as datas que dá;
  // à direita o período escolhido (datas e quantos dias), "De → Até" com nome e um mini calendário (tocar no 1º e no último dia).
  // No celular (gaveta) a lista vira atalhos em linhas por tipo e o calendário some (o campo de data já abre o do aparelho).
  const GRUPOS_PER = [['Dias', ['hoje', 'ontem', '30d']], ['Semanas', ['semana', 'semanaAnt']], ['Meses', ['mes', 'mesAnt', '12m']], ['Mais', ['ano', 'tudo']]];
  const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const dm = (day) => { const d = new Date(day * 864e5); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
  const ma = (day) => { const d = new Date(day * 864e5); return `${MES_CURTO[d.getUTCMonth()]}/${String(d.getUTCFullYear()).slice(2)}`; };
  /** as datas de um atalho, curtas: "11/12", "14/11–11/12", "dez/25–nov/26" */
  TS.periodoCurto = function (de, ate, minDay) {
    if (de == null && ate == null) return minDay != null ? `desde ${new Date(minDay * 864e5).getUTCFullYear()}` : 'todo o histórico';
    if (de === ate) return dm(de);
    return ate - de <= 62 ? `${dm(de)}–${dm(ate)}` : `${ma(de)}–${ma(ate)}`;
  };
  let calVer = null; // mês que o mini calendário mostra (fica enquanto o período não muda)
  /** Período (datas + atalhos) e Ano e mês: o mesmo bloco em todas as telas; f = onde guarda (state.f ou o período dos Clientes) */
  TS.blocoPeriodo = function (f, rerender, { padrao = '30d', rotulo = 'Período', dica = null } = {}) {
    const db = TS.db;
    const de = h('input', { class: 'f-input', type: 'date', 'aria-label': 'De', min: TS.dayToIso(db.minDay), max: TS.dayToIso(db.maxDay), value: f.de != null ? TS.dayToIso(f.de) : '' });
    const ate = h('input', { class: 'f-input', type: 'date', 'aria-label': 'Até', min: TS.dayToIso(db.minDay), max: TS.dayToIso(db.maxDay), value: f.ate != null ? TS.dayToIso(f.ate) : '' });
    const aplicar = (d1, d2) => { f.de = d1; f.ate = d2; f.preset = 'custom'; f.ano = null; f.mes = null; rerender(); };
    const onDate = () => aplicar(de.value ? TS.isoToDay(de.value) : null, ate.value ? TS.isoToDay(ate.value) : null);
    TS.aoConfirmar(de, onDate); TS.aoConfirmar(ate, onDate);
    const nome = new Map(PRESETS.map(([lab, p]) => [p, lab]));
    const chips = h('div', { class: 'chips per-lista' }, GRUPOS_PER.map(([g, ps]) => h('div', { class: 'per-gr' }, h('span', { class: 'per-gr-t' }, g),
      ps.filter((p) => nome.has(p)).map((p) => { const t = {}; TS.aplicarPreset(p, t);
        return h('button', { type: 'button', class: 'chip per-it' + (f.preset === p ? ' on' : ''), 'aria-label': nome.get(p), 'aria-pressed': String(f.preset === p), onclick: () => { TS.aplicarPreset(p, f); rerender(); } },
          h('span', { class: 'per-nome' }, nome.get(p)), h('small', { class: 'per-dt' }, TS.periodoCurto(t.de, t.ate, db.minDay))); }))));
    // período escolhido
    const d0 = f.de ?? (f.ate != null ? db.minDay : null), d1 = f.ate ?? (f.de != null ? db.maxDay : null);
    const dias = d0 != null && d1 != null ? d1 - d0 + 1 : null;
    const resumo = h('div', { class: 'per-resumo' }, h('span', { class: 'f-label' }, rotulo === 'Período' ? 'Período escolhido' : rotulo),
      h('b', null, d0 == null ? 'Todo o histórico' : d0 === d1 ? fmt.date(TS.dayToIso(d0)) : `${fmt.date(TS.dayToIso(d0)).slice(0, 5)} a ${fmt.date(TS.dayToIso(d1))}`),
      h('span', { class: 'per-dias' }, dias ? `${fmt.int(dias)} ${dias === 1 ? 'dia' : 'dias'}` : `desde ${fmt.date(TS.dayToIso(db.minDay))}`));
    const campos = h('div', { class: 'f-row per-campos' }, h('label', null, h('span', null, 'De'), de), h('span', { class: 'per-seta', 'aria-hidden': 'true' }, '→'), h('label', null, h('span', null, 'Até'), ate));
    // mini calendário: o mês do fim do período; ‹ › trocam o mês; toque no primeiro dia e depois no último
    const chave = `${f.de}|${f.ate}`;
    if (!calVer || calVer.chave !== chave) { const r = new Date((d1 ?? db.maxDay) * 864e5); calVer = { chave, y: r.getUTCFullYear(), m: r.getUTCMonth() }; }
    let ini = null;
    const cal = h('div', { class: 'per-cal' });
    const dica2 = h('div', { class: 'per-cal-dica' }, 'Toque no primeiro dia e depois no último.');
    const desenhar = () => {
      const { y, m } = calVer, p1 = Math.floor(Date.UTC(y, m, 1) / 864e5), ult = Math.floor(Date.UTC(y, m + 1, 0) / 864e5);
      const wd = (new Date(p1 * 864e5).getUTCDay() + 6) % 7, primeiro = p1 - wd, fim = ult + (6 - (new Date(ult * 864e5).getUTCDay() + 6) % 7);
      const nav = (k) => () => { const n = new Date(Date.UTC(calVer.y, calVer.m + k, 1)); calVer.y = n.getUTCFullYear(); calVer.m = n.getUTCMonth(); desenhar(); };
      const cel = [];
      for (let d = primeiro; d <= fim; d++) {
        const fora = d < p1 || d > ult, sem = d < db.minDay || d > db.maxDay;
        const cls = ['per-dia', fora ? 'fora' : '', d0 != null && d >= d0 && d <= d1 ? 'in' : '', d === d0 || d === d1 ? 'ext' : '', ini === d ? 'ini' : ''].filter(Boolean).join(' ');
        cel.push(h('button', { type: 'button', class: cls, disabled: sem || null, 'data-dia': TS.dayToIso(d), 'aria-label': fmt.date(TS.dayToIso(d)),
          onclick: () => { if (ini == null) { ini = d; dica2.textContent = `Começa em ${dm(d)}: agora toque no último dia.`; desenhar(); } else aplicar(Math.min(ini, d), Math.max(ini, d)); } }, String(new Date(d * 864e5).getUTCDate())));
      }
      cal.replaceChildren(h('div', { class: 'per-cal-cab' }, h('button', { type: 'button', class: 'per-cal-nav', 'aria-label': 'Mês anterior do calendário', onclick: nav(-1) }, '‹'),
        h('b', null, `${TS.MESES_LONGOS[m].toLowerCase()} ${y}`), h('button', { type: 'button', class: 'per-cal-nav', 'aria-label': 'Próximo mês do calendário', onclick: nav(1) }, '›')),
      h('div', { class: 'per-cal-g' }, ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((x) => h('span', { class: 'per-cal-h' }, x)), cel));
    };
    desenhar();
    const dir = h('div', { class: 'per-dir' }, resumo, campos, cal, dica2);
    const anos = [];
    const anoIni = db.inicio ? +db.inicio.slice(0, 4) : new Date(db.minDay * 86400000).getUTCFullYear();
    for (let y = new Date(db.maxDay * 86400000).getUTCFullYear(); y >= anoIni; y--) anos.push(y);
    const selAno = h('select', { class: 'f-input', 'aria-label': 'Ano' }, h('option', { value: '' }, 'Todos'),
      anos.map((y) => h('option', { value: y, selected: f.ano === y || null }, String(y))));
    const selMes = h('select', { class: 'f-input', 'aria-label': 'Mês' }, h('option', { value: '' }, 'Todos'),
      TS.MESES_LONGOS.map((m, k) => h('option', { value: k + 1, selected: f.mes === k + 1 || null }, m)));
    const onAnoMes = () => { TS.aplicarAnoMes(+selAno.value || null, +selMes.value || null, f, padrao); rerender(); };
    selAno.addEventListener('change', onAnoMes); selMes.addEventListener('change', onAnoMes);
    return [h('div', { class: 'f-group f-per' }, chips, dir, dica || null),
      h('div', { class: 'f-group' }, h('span', { class: 'f-label' }, 'Ano e mês'),
      h('div', { class: 'f-row anomes' }, h('label', null, h('span', null, 'Ano'), selAno), h('label', null, h('span', null, 'Mês'), selMes)),
      h('div', { class: 'f-hint' }, 'Só o mês = aquele mês em todos os anos.'),
      db.desde && !TS.historicoCompleto ? h('div', { class: 'f-hint' }, `Carregado desde ${fmt.date(db.desde)} (mais leve). `, h('button', { type: 'button', class: 'link-btn', onclick: () => TS.carregarTudo() }, `Carregar desde ${fmt.date(db.inicio)}`)) : null)];
  };

  // ======================= PAINEL DE FILTROS =======================
  TS.renderFiltros = function () {
    const box = document.getElementById('filtros');
    box.textContent = '';
    if (state.page === 'clientes' || state.page === 'clilista') { box.append(TS.filtrosClientes()); return; }
    if (state.page === 'campanhas') { box.append(h('div', { class: 'f-hint' }, 'Nas campanhas os critérios ficam na própria campanha (Criar campanha). Os clientes considerados são de todo o histórico.')); return; }
    const db = TS.db, f = state.f, rerender = () => TS.render();
    // só os filtros que a tela usa (os outros somem e uma frase diz por quê)
    const USO = {
      precos: [['periodo', 'produto'], 'Preços: o período marca o "antes" e o "agora" dos reajustes.'],
      site: [['produto'], 'Site: mostra os preços da última consulta ao site (não usa o período).'],
      estoque: [['produto'], 'Estoque de agora; a reposição usa o ritmo das últimas semanas (não usa o período).'],
      pedido: [['produto'], 'Pedido: estoque de agora e a previsão de venda (não usa o período). O produto só filtra a tabela.'],
      notas: [['periodo'], 'Notas fiscais: o período vale na aba "No período".'],
      nfsaida: [['periodo'], 'Notas fiscais: o período vale na aba "No período".'],
      creditos: [[], 'Créditos com a franquia: mostra tudo, sem período.'],
      orcamento: [[], 'O orçamento não usa estes filtros.'],
      checklist: [[], 'O checklist não usa estes filtros.'],
      conferencia: [[], 'A conferência mostra sempre os últimos 60 dias e não usa estes filtros.'],
      dre: [[], 'O Resultado mostra mês a mês e não usa estes filtros.'],
      inicio: [[], 'O Início mostra o que pede atenção hoje e não usa estes filtros.'],
      espera: [[], 'A lista de espera não usa estes filtros.'],
      premios: [[], 'Os prêmios da fidelidade não usam estes filtros.'],
      kits: [[], 'Os kits mostram a receita de hoje e as vendas dos últimos 90 dias: não usam estes filtros.'],
      inventario: [[], 'O inventário não usa estes filtros.'],
      sugestoes: [[], 'As sugestões não usam estes filtros.'],
      catalogo: [[], 'O catálogo mostra o estoque de agora: não usa estes filtros.'],
      conversas: [[], 'As conversas não usam estes filtros.'],
    }[state.page];
    const usa = (k) => !USO || USO[0].includes(k);
    if (USO) box.append(h('div', { class: 'f-hint f-uso' }, USO[1]));

    // período
    if (usa('periodo')) box.append(...TS.blocoPeriodo(f, rerender));

    const opts = (list) => list.map(([s, i]) => [s, i]);
    if (usa('lojas') && db.opts.lojas.length > 1) box.append(TS.multiSelect({ label: 'Loja', options: opts(db.opts.lojas), selected: f.lojas, onChange: rerender, placeholder: 'Todas as lojas' }));
    if (usa('vendedor')) box.append(TS.multiSelect({ label: 'Vendedor', options: opts(db.opts.vendedores), selected: f.vendedores, onChange: rerender }));
    if (usa('grupo')) box.append(TS.multiSelect({ label: 'Grupo', options: opts(db.opts.grupos), selected: f.grupos, onChange: rerender }));
    if (usa('categoria')) box.append(TS.multiSelect({ label: 'Categoria', options: opts(db.opts.cats), selected: f.cats, onChange: rerender, placeholder: 'Todas' }));
    if (usa('produto')) {
      const prod = h('input', { class: 'f-input', type: 'search', placeholder: 'Ex.: earl grey', value: f.produto });
      prod.addEventListener('input', TS.debounce(() => { f.produto = prod.value.trim(); rerender(); }, 500));
      box.append(h('div', { class: 'f-group' }, h('span', { class: 'f-label' }, 'Produto contém'), prod));
    }

    // filtros específicos de cada página
    if (state.page === 'comparativos') {
      const tamanhos = [50, 100, 250, 500, 1000];
      box.append(h('div', { class: 'f-sep' }), h('div', { class: 'f-section' }, 'Comparativos'),
        h('div', { class: 'f-group' }, h('span', { class: 'f-label' }, 'Tamanho do pacote'),
          h('div', { class: 'chips' }, tamanhos.map((t) => h('button', { type: 'button', class: 'chip' + (f.tamanhos.has(t) ? ' on' : ''), onclick: () => { f.tamanhos.has(t) ? f.tamanhos.delete(t) : f.tamanhos.add(t); rerender(); } }, t >= 1000 ? '1 kg' : `${t}g`)))),
        h('div', { class: 'f-hint' }, 'Sem seleção = todos os produtos.'));
    }
    if (state.page === 'comissionamento') {
      const c = state.com;
      const mp = TS.metaPeriodo();
      // a meta simulada vale só para o mês em que foi digitada: mudou o mês do período, volta a meta cadastrada
      if (c.meta != null && c.metaYm && c.metaYm !== mp.ym) { c.meta = null; c.metaYm = null; }
      const meta = h('input', { class: 'f-input', type: 'number', min: 0, step: 500, value: c.meta ?? mp.valor ?? '' });
      meta.addEventListener('change', () => { c.meta = meta.value === '' ? null : +meta.value; c.metaYm = c.meta == null ? null : TS.metaPeriodo().ym; rerender(); });
      const sel = h('select', { class: 'f-input' }, h('option', { value: '' }, '— nenhum —'),
        db.opts.vendedores.filter(([s]) => s.toUpperCase() !== 'SEM VENDEDOR').map(([s]) => h('option', { value: s, selected: c.vendBonus === s || null }, s)));
      sel.addEventListener('change', () => { c.vendBonus = sel.value; rerender(); });
      const cup = h('input', { class: 'f-input', type: 'search', inputmode: 'numeric', placeholder: 'Nº do cupom', value: c.cupom });
      cup.addEventListener('input', TS.debounce(() => { c.cupom = cup.value.trim(); rerender(); }, 500));
      box.append(h('div', { class: 'f-sep' }), h('div', { class: 'f-section' }, 'Comissionamento'),
        h('div', { class: 'f-group' }, h('span', { class: 'f-label' }, 'Meta da loja (R$)'), meta,
          h('div', { class: 'f-hint' }, mp.valor != null ? `Meta de ${TS.ymLabel(mp.ym)}${{ mes: '', auto: ' (automática: ano anterior + %)', padrao: ' (padrão da loja)', misto: '' }[mp.origem] || ''}: ${fmt.brl(mp.valor)}${c.meta != null ? ' · você está simulando outro valor' : ''}` : 'Meta não cadastrada (Configurações → Lojas).')),
        h('div', { class: 'f-group' }, h('span', { class: 'f-label' }, 'Bônus sobre outros vendedores'), sel,
          h('div', { class: 'f-hint' }, 'Vendedor que recebe % sobre as vendas dos demais.')),
        h('div', { class: 'f-group' }, h('span', { class: 'f-label' }, 'Buscar cupom'), cup));
    }
    if (state.page === 'promocao') {
      const p = state.promo;
      const dias = h('input', { class: 'f-input', type: 'number', min: 1, max: 365, value: p.dias });
      dias.addEventListener('change', () => { p.dias = Math.max(1, Math.min(365, +dias.value || 30)); rerender(); });
      box.append(h('div', { class: 'f-sep' }), h('div', { class: 'f-section' }, 'Promoção'),
        h('div', { class: 'f-group' }, h('span', { class: 'f-label' }, 'Comparar com os dias anteriores'), dias,
          h('div', { class: 'chips' }, [7, 15, 30, 60, 90].map((n) => h('button', { type: 'button', class: 'chip' + (p.dias === n ? ' on' : ''), onclick: () => { p.dias = n; rerender(); } }, `${n} dias`))),
          h('div', { class: 'f-hint' }, 'O período anterior termina no dia antes do início do período escolhido.')));
    }
  };

  /** ao trocar de loja os ids dos textos mudam: zera o que depende deles */
  TS.resetFiltros = function () {
    const f = state.f;
    f.lojas.clear(); f.vendedores.clear(); f.grupos.clear(); f.cats.clear(); f.tamanhos.clear(); f.produto = '';
    state.cli.cidade.clear(); state.cli.compraEm.clear(); state.cli.grupos.clear(); state.cli.lojas.clear();
    state.com.vendBonus = ''; state.com.meta = null; state.com.cupom = '';
    nfsCache = null;
  };
  /** filtros que guardam números do dicionário → textos (e de volta), para sobreviver a uma recarga dos dados */
  const SETS_DIC = () => [[state.f.lojas, 'loja'], [state.f.vendedores, 'vendedor'], [state.f.grupos, 'grupoC'], [state.f.cats, 'cat'], [state.cli.grupos, 'grupoC'], [state.cli.lojas, 'loja']];
  TS.filtrosEmTexto = function () {
    const D = TS.db.D;
    return SETS_DIC().map(([set, campo]) => [...set].map((i) => D[campo][i]).filter((t) => t != null));
  };
  TS.filtrosDeTexto = function (textos) {
    const D = TS.db.D;
    SETS_DIC().forEach(([set, campo], k) => { set.clear(); for (const t of textos[k] || []) { const i = D[campo].indexOf(t); if (i >= 0) set.add(i); } });
  };
  TS.limparFiltros = function () {
    const f = state.f;
    f.lojas.clear(); f.vendedores.clear(); f.grupos.clear(); f.cats.clear(); f.tamanhos.clear(); f.produto = '';
    TS.aplicarPreset('30d');
    Object.assign(state.com, { cupom: '', meta: null, vendBonus: '' });
    state.promo.dias = 30;
    Object.assign(state.cli, { busca: '', nome: '', cpf: '', tel: '', cupom: '', produto: '', aniv: '', visMin: '', visMax: '', ausMin: '', ausMax: '', seg: '' });
    Object.assign(state.cli.per, { preset: 'tudo', de: null, ate: null, ano: null, mes: null });
    state.cli.cidade.clear(); state.cli.compraEm.clear(); state.cli.grupos.clear(); state.cli.lojas.clear();
    TS._buscas = null; // buscas digitadas nas tabelas também
  };

  function cabecalho(titulo, sub) {
    const f = state.f, db = TS.db;
    const tags = [h('span', { class: 'af' }, TS.periodoTexto())];
    const nomes = (set, field) => [...set].map((i) => db.D[field][i]).join(', ');
    if (f.lojas.size) tags.push(h('span', { class: 'af' }, nomes(f.lojas, 'loja')));
    if (f.vendedores.size) tags.push(h('span', { class: 'af' }, f.vendedores.size > 2 ? `${f.vendedores.size} vendedores` : nomes(f.vendedores, 'vendedor')));
    if (f.grupos.size) tags.push(h('span', { class: 'af' }, f.grupos.size > 2 ? `${f.grupos.size} grupos` : nomes(f.grupos, 'grupoC')));
    if (f.cats.size) tags.push(h('span', { class: 'af' }, `${f.cats.size} categoria(s)`));
    if (f.produto) tags.push(h('span', { class: 'af' }, `produto: "${f.produto}"`));
    return h('div', { class: 'page-head' }, h('div', null, h('h1', { class: 'page-title' }, titulo), h('div', { class: 'page-sub' }, sub)), h('div', { class: 'active-filters' }, tags));
  }

  /** período anterior de mesmo tamanho (para as variações dos cartões) */
  function periodoAnterior() {
    const f = state.f;
    if (f.de == null) return null;
    // período que ainda não acabou (ex.: mês atual até o dia 30): compara só até o último dia com vendas
    const fim = Math.max(f.de, Math.min(f.ate ?? TS.db.maxDay, TS.db.maxDay));
    const shift = (day, meses) => {
      const d = new Date(day * 86400000), y = d.getUTCFullYear(), m = d.getUTCMonth() + meses;
      const ult = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      return Math.floor(Date.UTC(y, m, Math.min(d.getUTCDate(), ult)) / 86400000);
    };
    // mês atual: o mesmo número de dias, terminando no mesmo dia do mês anterior (CMP-DIAS-01, TS.mesAnteriorMesmosDias)
    if (f.preset === 'mes') return { ...TS.mesAnteriorMesmosDias(f.de, fim), txt: 'vs. mesmo período do mês anterior' };
    if (f.preset === 'mesAnt') return { de: shift(f.de, -1), ate: f.de - 1, txt: 'vs. mesmo período do mês anterior' };
    if (f.preset === 'hoje' || f.preset === 'ontem') return { de: f.de - 7, ate: f.de - 7, txt: 'vs. mesmo dia da semana passada' };
    if (f.preset === 'semana') { const ateReal = Math.min(f.ate, Math.max(TS.db.maxDay, f.de)); return { de: f.de - 7, ate: ateReal - 7, txt: 'vs. mesmos dias da semana passada' }; }
    if (f.preset === 'semanaAnt') return { de: f.de - 7, ate: f.ate - 7, txt: 'vs. a semana anterior a ela' };
    if (f.preset === 'anomes' && f.ano && f.mes) return { de: shift(f.de, -12), ate: shift(fim, -12), txt: 'vs. mesmo mês do ano anterior' };
    if (f.preset === 'anomes' && f.ano) return { de: shift(f.de, -12), ate: shift(fim, -12), txt: 'vs. ano anterior' };
    if (f.preset === 'ano') return { de: shift(f.de, -12), ate: shift(fim, -12), txt: 'vs. mesmo período do ano anterior' };
    const len = fim - f.de + 1;
    return { de: f.de - len, ate: f.de - 1, txt: `vs. ${len} dias anteriores` };
  }

  /**
   * Agrupamento dos gráficos no tempo pelo período escolhido: até 45 dias = por dia; até ~6 meses = por semana
   * (segunda a domingo); mais que isso (ano, 12 meses, tudo) = por mês.
   */
  TS.baldes = function (de, ate) {
    const db = TS.db;
    const a = de ?? db.minDay, b = Math.min(ate ?? db.maxDay, db.maxDay);
    const n = b - a + 1;
    const tipo = n <= 45 ? 'dia' : n <= 200 ? 'semana' : 'mes';
    const seg = (day) => day - ((new Date(day * 864e5).getUTCDay() + 6) % 7);
    const chave = tipo === 'dia' ? (day) => day : tipo === 'semana' ? seg : (day) => TS.dayToIso(day).slice(0, 7);
    const chaves = [];
    if (tipo === 'mes') { const vist = new Set(); for (let d = a; d <= b; d++) { const k = chave(d); if (!vist.has(k)) { vist.add(k); chaves.push(k); } } }
    else for (let d = tipo === 'semana' ? seg(a) : a; d <= b; d += tipo === 'semana' ? 7 : 1) chaves.push(d);
    const dm = (day) => { const x = TS.dayToIso(day); return `${x.slice(8, 10)}/${x.slice(5, 7)}`; };
    const rotulo = tipo === 'mes' ? TS.ymLabel : tipo === 'semana' ? (k) => `sem. ${dm(k)}` : (k) => `${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(k * 864e5).getUTCDay()]} ${dm(k)}`;
    const nome = { dia: 'Dia a dia', semana: 'Semana a semana', mes: 'Mês a mês' }[tipo];
    const porX = { dia: 'por dia', semana: 'por semana', mes: 'por mês' }[tipo];
    return { tipo, chave, chaves, rotulo, nome, porX };
  };

  /** os mesmos dias da semana um ano antes (364 dias) e o mesmo número de dias no mês anterior (até o último dia com vendas): Resumo e Comparativos */
  TS.DICA_ANO = 'vs. ano anterior: o mesmo período 364 dias antes (52 semanas), para comparar os mesmos dias da semana — segunda com segunda, sábado com sábado';
  /** mês inteiro no filtro (do dia 1 ao último dia, já todo nas vendas)? → 'AAAA-MM' ou null */
  const ymTxt = (ym) => `${TS.MESES_CURTOS ? TS.MESES_CURTOS[+ym.slice(5) - 1] : ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][+ym.slice(5) - 1]}/${ym.slice(2, 4)}`;
  const ultimoDia = (day) => { const d = new Date(day * 864e5); return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0) / 864e5); };
  TS.mesInteiroDoFiltro = function (de, ate) {
    if (de == null || ate == null || TS.dayToIso(de).slice(8) !== '01') return null;
    const ult = ultimoDia(de);
    return ate === ult && TS.db.maxDay >= ult ? TS.dayToIso(de).slice(0, 7) : null;
  };
  /**
   * Com quem o período é comparado (Resumo e Comparativos; CMP-MES-01, pedido do dono de 25/11/2026):
   * - mês inteiro no filtro: o mês anterior inteiro e o mesmo mês do ano anterior inteiro ("vs. set/26", "vs. out/25") —
   *   a mesma base do Resultado;
   * - outros períodos: os mesmos dias da semana 364 dias antes e o mesmo número de dias no mês anterior, terminando no mesmo
   *   dia (até o último dia com vendas; CMP-DIAS-01, TS.mesAnteriorMesmosDias).
   * Cada um leva `txt` (o rótulo) e `dica` (as datas exatas da comparação).
   */
  /** as datas da comparação no texto curto da linha (CMP-DATA-01, pedido do dono de 02/12/2026: "+158% · ano" não dizia
   *  com qual dia; no celular não dá para passar o mouse): um dia → "ter 02/12/25"; vários → "02/11 a 08/11". O ano só
   *  aparece quando é outro que o do período escolhido (`anoRef`). */
  const DSEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  TS.datasCurtas = function (de, ate, anoRef) {
    const iso = (d) => TS.dayToIso(d), dm = (d) => `${iso(d).slice(8, 10)}/${iso(d).slice(5, 7)}`, aa = (d) => '/' + iso(d).slice(2, 4);
    const outroAno = (d) => iso(d).slice(0, 4) !== String(anoRef);
    if (de === ate) return `${DSEM[new Date(de * 864e5).getUTCDay()]} ${dm(de)}${outroAno(de) ? aa(de) : ''}`;
    if (iso(de).slice(0, 4) !== iso(ate).slice(0, 4)) return `${dm(de)}${aa(de)} a ${dm(ate)}${aa(ate)}`;
    return `${dm(de)} a ${dm(ate)}${outroAno(ate) ? aa(ate) : ''}`;
  };
  TS.periodosIguais = function (de, ate) {
    const db = TS.db;
    if (de == null) return null;
    const fim = Math.max(de, Math.min(ate ?? db.maxDay, db.maxDay));
    const dt = (d) => fmt.date(TS.dayToIso(d));
    const anoRef = TS.dayToIso(fim).slice(0, 4);
    const com = (x, txt, curto) => ({ ...x, txt, dica: `comparado com ${dt(x.de)} a ${dt(x.ate)}`, curto: curto ? 'vs. ' + TS.datasCurtas(x.de, x.ate, anoRef) : null });
    const ym = TS.mesInteiroDoFiltro(de, ate);
    if (ym) {
      const d0 = new Date(de * 864e5), y = d0.getUTCFullYear(), m = d0.getUTCMonth();
      const ini = (yy, mm) => Math.floor(Date.UTC(yy, mm, 1) / 864e5);
      const mes = { de: ini(y, m - 1), ate: de - 1 }, ano = { de: ini(y - 1, m), ate: ultimoDia(ini(y - 1, m)) };
      return { mesInteiro: ym, ano: com(ano, `vs. ${ymTxt(TS.dayToIso(ano.de).slice(0, 7))}`), mes: com(mes, `vs. ${ymTxt(TS.dayToIso(mes.de).slice(0, 7))}`) };
    }
    // ano anterior = 364 dias antes (52 semanas): segunda compara com segunda, sábado com sábado
    const anoAntes = (d) => d - 364;
    return { mesInteiro: null, ano: com({ de: anoAntes(de), ate: anoAntes(fim) }, 'vs. ano anterior', true), mes: com(TS.mesAnteriorMesmosDias(de, fim), 'vs. mês anterior', true) };
  };
  /**
   * "vs. mês anterior" fora do mês inteiro (CMP-DIAS-01, decisão do dono B3 de 16/12/2026): o MESMO NÚMERO DE DIAS do período
   * escolhido, terminando no mesmo dia do mês anterior (ou no último dia dele, se o mês anterior for menor). Antes eram as
   * mesmas datas, e 29 a 31/03 virava só 28/02 (3 dias contra 1). Ex.: 29 a 31/03/2027 → 26 a 28/02/2027; 29/03 a 04/04 →
   * 26/02 a 04/03; "28 dias" → 28 dias. de/fim = dias (fim já cortado no último dia com venda).
   */
  TS.mesAnteriorMesmosDias = function (de, fim) {
    const d = new Date(fim * 864e5), y = d.getUTCFullYear(), m = d.getUTCMonth() - 1;
    const ult = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const ate = Math.floor(Date.UTC(y, m, Math.min(d.getUTCDate(), ult)) / 864e5);
    return { de: ate - (fim - de), ate };
  };
  /**
   * O dia de hoje em andamento nas comparações (CMP-HORA-01, decisão do dono B4 de 16/12/2026): quando o período tem vendas
   * de hoje (TS.todayDay), o dia que corresponde a hoje nos períodos comparados (semana passada, ano anterior, mês anterior,
   * o mesmo dia do ano anterior no "Dia a dia") só conta as vendas até o minuto da última venda de hoje (db.min, minutos do
   * dia em Brasília). Dias já fechados não mudam.
   * TS.corteHoje(idx) → { dia, min, hhmm } ou null (sem venda de hoje com hora em idx);
   * TS.ateCorte(idx, diaComparado, corte) → os índices sem as vendas do dia comparado depois do minuto do corte (linha sem
   * hora fica: não dá para saber); TS.dicaCorte(corte) → a frase do balão ("… até 12:00").
   */
  TS.corteHoje = function (idx, hoje = TS.todayDay()) {
    const db = TS.db;
    let min = null;
    for (const i of idx || []) {
      if (db.day[i] !== hoje) continue;
      const x = db.min && db.min[i];
      if (x != null && Number.isFinite(x) && (min == null || x > min)) min = x;
    }
    if (min == null) return null;
    const p2 = (n) => String(n).padStart(2, '0');
    return { dia: hoje, min, hhmm: `${p2(Math.floor(min / 60) % 24)}:${p2(min % 60)}` };
  };
  TS.ateCorte = function (idx, diaComparado, corte) {
    if (!corte || !idx) return idx;
    const db = TS.db;
    return idx.filter((i) => db.day[i] !== diaComparado || db.min[i] == null || !(db.min[i] > corte.min));
  };
  TS.dicaCorte = (corte) => (corte ? `hoje ainda está em andamento: o dia comparado com hoje conta só as vendas até ${corte.hhmm} (a hora da última venda de hoje)` : null);
  /** a conta do faturamento embaixo do número (FAT-DESC-01, pedido do dono de 25/11/2026): preço cheio − descontos = faturamento.
   *  idx = as linhas do período; a mesma conta do Resultado (receita bruta − descontos concedidos). */
  TS.contaDescontos = function (idx) {
    const db = TS.db, linhas = idx.filter((i) => TS.contaFat(i));
    const vt = linhas.reduce((a, i) => a + (db.vt[i] || 0), 0), desc = TS.descontos(linhas) || 0;
    if (!(desc > 0.004)) return null;
    const cupons = new Set(linhas.filter((i) => (db.du[i] || 0) > 0).map((i) => db.loja[i] + '|' + db.day[i] + '|' + db.cupom[i])).size;
    const l = (rot, v, cls) => h('div', { class: 'fat-conta-l' + (cls ? ' ' + cls : '') }, h('span', null, rot), h('b', null, v));
    return h('div', { class: 'fat-conta', title: 'Preço cheio dos produtos vendidos − descontos dados no caixa = faturamento (o que os clientes pagaram). No Resultado, o preço cheio é a "Receita bruta" e os descontos ficam em "Deduções da receita".' },
      l('Vendas pelo preço cheio', fmt.brl0(vt + desc)),
      l(`− Descontos dados (${fmt.int(cupons)} ${cupons === 1 ? 'cupom' : 'cupons'} · ${fmt.pct(desc / (vt + desc), 1)})`, '− ' + fmt.brl0(desc), 'fat-conta-desc'),
      l('= Faturamento', fmt.brl0(vt), 'fat-conta-tot'));
  };
  /** linhas de variação de um cartão: [[valor atual, valor anterior, 'vs. …'], …] (sem dado anterior a linha some).
   *  No quadro o texto sai curto ("· 30 dias", "· ano"); a frase completa fica no title. */
  const varCurta = (txt) => {
    const m = /^vs\. (\d+) dias anteriores$/.exec(txt);
    return m ? `· ${m[1]} dias` : txt === 'vs. ano anterior' ? '· ano' : txt;
  };
  TS.linhasVar = (...ls) => {
    // a posição de cada comparação (kv-n0, kv-n1) fica no elemento: nos cards (CARDS-NUM-01) a legenda do cabeçalho diz qual é qual
    const v = ls.map((l, n) => (l && l[1] != null && l[1] !== 0 && l[0] != null ? Object.assign([...l], { n }) : null)).filter(Boolean);
    // CMP-VAL-01 (pedido do dono, 11/12/2026): na tela só o %; o balão (mouse ou toque) mostra o valor de antes, o de agora e a
    // diferença em R$/unidade — fv = o formato do número (6º item); a frase completa com as datas continua embaixo
    return v.length ? h('span', { class: 'kpi-vars' }, ...v.map((l) => {
      const [a, b, txt, dica, curto, fv] = l;
      const c = curto || varCurta(txt); const t = txt === 'vs. ano anterior' ? TS.DICA_ANO : c !== txt ? txt : null;
      const frase = [t, dica].filter(Boolean).join(' · ');
      const quando = (curto || '').replace(/^vs\. /, '') || 'Antes';
      const valores = fv ? `${quando[0].toUpperCase() + quando.slice(1)}: ${fv(b)} → agora ${fv(a)} (${a - b > 0 ? '+' : a - b < 0 ? '−' : ''}${fv(Math.abs(a - b))}, ${fmt.delta(a / b - 1)})` : '';
      const el = h('span', { class: 'kv-n' + l.n, 'data-dica': frase || null, 'data-valores': valores || null }, TS.deltaSpan(a / b - 1), h('span', { class: 'kv-txt' }, ' ' + c));
      return TS.balaoEm ? TS.balaoEm(el, [valores, frase].filter(Boolean).join('\n\n')) : el;
    })) : null;
  };

  /**
   * 2ª passada (23/11/2026): números de apoio dentro do herói, como linhas "rótulo …… número" (`TS.linhasNum`), com a
   * variação curta embaixo do rótulo. item = { rot, num, vars?, dica?, onclick?, estado? }. Grade de 3 no computador, 1 no celular.
   */
  const apoioHeroi = (itens) => h('div', { class: 'vp2-apoio' }, TS.linhasNum((itens || []).filter(Boolean).map((x) => ({
    rot: h('span', { class: 'vp2-rot' }, h('span', { class: 'vp2-rot-t' }, x.rot, TS.dica(x.dica)), x.vars ? h('small', { class: 'vp2-var' }, x.vars) : null),
    num: x.num, estado: x.estado, onclick: x.onclick,
  }))));

  /** o período da tela fica dentro de UM mês? → 'AAAA-MM' (senão null). Meta, comissão e projeção são do mês. */
  TS.periodoUmMes = function () {
    const f = state.f, db = TS.db;
    if (f.de == null || (f.preset === 'anomes' && !(f.ano && f.mes))) return null;
    const ymDe = TS.dayToIso(f.de).slice(0, 7);
    const fim = Math.max(f.de, Math.min(f.ate ?? db.maxDay, db.maxDay));
    return TS.dayToIso(fim).slice(0, 7) === ymDe && (f.ate == null || TS.dayToIso(f.ate).slice(0, 7) === ymDe) ? ymDe : null;
  };

  /** tabela em árvore Mês (todos os anos) → Ano → Vendedor */
  // ---------- % da meta na Evolução mensal (META-EVO-01, opção B aprovada pelo dono em 26/11/2026) ----------
  /** situação: 'ok' bateu · 'nao' não bateu (mês fechado) · 'and' mês em andamento */
  const sitMeta = (mt) => (mt.pct >= 1 ? 'ok' : mt.fechado ? 'nao' : 'and');
  /** etiqueta "🎯 80,9% da meta" que abre a janela; ano = mostra o ano no title (linha do mês com vários anos) */
  function seloMeta(mt, ano) {
    if (!mt) return null;
    const s = sitMeta(mt);
    const txt = `🎯 ${fmt.pct(mt.pct)} ${mt.fechado ? 'da meta' : 'até hoje'}`;
    return h('button', { type: 'button', class: `meta-selo ${s}`, 'data-meta': mt.ym,
      title: `${TS.ymLabel(mt.ym)}: vendas da meta ${fmt.brl0(mt.vendas)} de ${fmt.brl0(mt.meta)}${ano ? ` (o % é de ${ano})` : ''}. Clique para ver o detalhe.`,
      onclick: (e) => { e.stopPropagation(); janelaMeta(mt); } }, txt);
  }
  function seloVend(mt, v) {
    const x = mt && mt.vend.get(v);
    if (!x) return null;
    const s = x.pct >= 1 ? 'ok' : mt.fechado ? 'nao' : 'and';
    const nome = TS.msgWpp.nomeProprio(TS.db.D.vendedor[v]) || TS.db.D.vendedor[v];
    return h('button', { type: 'button', class: `meta-selo ${s}`, 'data-meta-vend': String(v), title: `Meta individual de ${nome} em ${TS.ymLabel(mt.ym)}: ${fmt.brl0(x.vendas)} de ${fmt.brl0(x.meta)}. Clique para ver o detalhe.`,
      onclick: (e) => { e.stopPropagation(); janelaMeta(mt, { nome, ...x }); } }, `🎯 ${fmt.pct(x.pct)} da meta`);
  }
  /** janela com a conta da meta do mês (ou da meta individual, com `vend`) */
  function janelaMeta(mt, vend) {
    const alvo = vend || mt, s = vend ? (vend.pct >= 1 ? 'ok' : mt.fechado ? 'nao' : 'and') : sitMeta(mt);
    const linhas = [];
    const L = (rot, val, cls) => linhas.push(h('div', { class: 'meta-j-l' }, h('span', { class: 'muted' }, rot), h('b', { class: cls || null }, val)));
    const dif = alvo.vendas - alvo.meta;
    if (vend) {
      L('Meta individual', fmt.brl(alvo.meta));
      L(mt.fechado ? 'Vendas da meta' : 'Vendas da meta até hoje', fmt.brl(alvo.vendas));
      L(dif >= 0 ? 'Sobrou' : mt.fechado ? 'Faltaram' : 'Faltam', fmt.brl(Math.abs(dif)), dif >= 0 ? 'pos' : mt.fechado ? 'neg' : null);
    } else {
      L(mt.lojas.length > 1 ? `Meta das ${mt.lojas.length} lojas` : 'Meta da loja', fmt.brl(mt.meta));
      L(mt.fechado ? 'Vendas da meta' : 'Vendas da meta até hoje', fmt.brl(mt.vendas));
      L(dif >= 0 ? 'Sobrou' : mt.fechado ? 'Faltaram' : 'Faltam', fmt.brl(Math.abs(dif)), dif >= 0 ? 'pos' : mt.fechado ? 'neg' : null);
      if (!mt.fechado) {
        if (mt.esperado != null) L('Deveria estar em', `${fmt.pct(mt.esperado, 0)} (dias completos)`);
        if (mt.pctProj != null) L('No ritmo de agora, fecha em', fmt.pct(mt.pctProj, 0), mt.pctProj >= 1 ? 'pos' : 'neg');
        if (mt.porDia > 0 && mt.restantes) L('Para bater', `${fmt.brl0(mt.porDia)} por dia nos ${mt.restantes} dias de loja aberta`);
      }
      L('Faturamento (com Espaço Gourmet)', fmt.brl(mt.fat));
      const ymAnt = `${+mt.ym.slice(0, 4) - 1}${mt.ym.slice(4)}`, ant = TS.metaMes(ymAnt);
      if (ant) L(TS.ymLabel(ymAnt), `${fmt.pct(ant.pct)} de ${fmt.brl0(ant.meta)}`, ant.pct >= 1 ? 'pos' : 'neg');
      if (mt.comMeta) L('Vendedores na meta individual', `${mt.naMeta} de ${mt.comMeta}`);
      if (mt.lojas.length > 1) for (const l of mt.lojas) L(l.nome, `${fmt.pct(l.pct)} de ${fmt.brl0(l.meta)}`, l.pct >= 1 ? 'pos' : mt.fechado ? 'neg' : null);
    }
    const barra = h('div', { class: 'meta-j-barra' }, h('i', { class: s, style: { width: Math.min(100, alvo.pct * 100) + '%' } }),
      !mt.fechado && !vend && mt.esperado != null ? h('u', { style: { left: Math.min(100, mt.esperado * 100) + '%' }, title: 'Onde a loja deveria estar hoje' }) : null);
    const fundo = h('div', { class: 'cp-modal-bg ts-aviso-bg' });
    const sair = () => fundo.remove();
    const ok = h('button', { type: 'button', class: 'btn', onclick: sair }, 'Fechar');
    fundo.addEventListener('click', (e) => { if (e.target === fundo) sair(); });
    fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') sair(); });
    fundo.append(h('div', { class: 'card cp-copiar ts-perg meta-j', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Meta do mês' },
      h('h3', null, vend ? `${vend.nome} · ${TS.ymLabel(mt.ym)}` : `Meta de ${TS.ymLabel(mt.ym)}`),
      h('small', { class: 'muted' }, mt.fechado ? 'Mês fechado' : 'Mês em andamento'),
      h('div', { class: `meta-j-pct ${s}` }, fmt.pct(alvo.pct), h('small', { class: 'muted' }, vend ? ' da meta individual' : ' da meta')),
      barra,
      h('div', { class: 'meta-j-linhas' }, linhas),
      h('small', { class: 'muted' }, 'Vendas da meta = chá aromatizado, chá puro e acessórios, sem o Espaço Gourmet (a mesma conta do Início e do Comissionamento). Mês inteiro, com as lojas do filtro e sem os filtros de vendedor, grupo e produto.'),
      h('div', { class: 'ts-perg-acoes' }, ok)));
    document.body.append(fundo);
    ok.focus();
  }
  TS._metaEvo = { seloMeta, janelaMeta };

  function arvoreMensal(base, porMesAll, periodo) {
    const db = TS.db;
    const aberto = (state.compAberto ||= new Set());
    const porMes = TS.agrupar(base, (i) => +db.ym[i].slice(5, 7));
    const meses = [...porMes.keys()].sort((x, y) => x - y);
    const ind = (idx) => TS.indicadores(idx);
    /** dias do mês que entram na conta: o período escolhido, sem passar de hoje/da última venda.
     *  Mês pela metade (ex.: 1 a 12/11) compara com os mesmos dias do ano anterior, não com o mês inteiro. */
    const diasDoMes = (ym) => {
      const ini = TS.isoToDay(ym + '-01');
      const fim = TS.isoToDay(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10));
      const lo = Math.max(ini, periodo.de) - ini + 1, hi = Math.min(fim, periodo.ate) - ini + 1;
      return { lo, hi, parcial: lo > 1 || hi < fim - ini + 1 };
    };
    const prevIdx = (ym, filtro) => {
      const k = `${+ym.slice(0, 4) - 1}${ym.slice(4)}`;
      let idx = porMesAll.get(k);
      const d = diasDoMes(ym);
      if (idx && d.parcial) idx = idx.filter((i) => { const dia = +db.iso[i].slice(8, 10); return dia >= d.lo && dia <= d.hi; });
      if (idx && filtro) idx = idx.filter(filtro);
      return idx && idx.length ? idx : null;
    };
    const prevDe = (ym, filtro) => { const idx = prevIdx(ym, filtro); return idx ? ind(idx) : null; };
    const rotAno = (y, ym) => { const d = diasDoMes(ym); return d.parcial ? `${y} (dias ${d.lo} a ${d.hi})` : String(y); };
    // várias lojas: Mês → Ano → Loja → Vendedor
    const multiLoja = new Set(base.map((i) => db.loja[i])).size > 1;
    // EVM-FECHAR-01 (print do dono, 03/12/2026): antes de sair para o celular — declarada depois do return, ela ficava fora
    // de alcance e o toque para recolher o mês dava erro (abria e não fechava mais)
    const fechar = (chave) => { for (const k of [...aberto]) if (k === chave || k.startsWith(chave + '|')) aberto.delete(k); };
    /** total contra o mesmo período do ano anterior (só quando o período não inclui o próprio ano anterior) — a mesma conta nos
     *  dois modos (Acumulado e Dia a dia) */
    function cmpTotal(t) {
      const yms = new Set(base.map((i) => db.ym[i]));
      const antYms = [...yms].map((ym) => `${+ym.slice(0, 4) - 1}${ym.slice(4)}`);
      if (antYms.some((x) => yms.has(x))) return null;
      const idxAnt = [...yms].flatMap((ym) => prevIdx(ym) || []);
      return idxAnt.length ? { a: t, p: ind(idxAnt), dica: 'Período escolhido contra o mesmo período do ano anterior' } : null;
    }
    if (state.evoModo === 'dia') return arvoreDiaria();
    /**
     * "Dia a dia" (EVO-DIA-01, mockup aprovado pelo dono em 10/12/2026): um dia do período por linha, o mais recente em cima,
     * com faturamento, cupons, TKM, PMA e IPA (TS.indicadores, a mesma conta do Acumulado); o faturamento compara com o mesmo
     * dia da semana do ano anterior (364 dias antes, com a data escrita); o selo é o % da meta do dia (TS.metaDoDia, a conta do
     * cartão do Início) e, na vendedora, o % da parte dela; dia sem venda com a loja fechada vira a linha "loja fechada";
     * Total = o do Acumulado; período com mais de 62 dias mostra 31 dias por página.
     */
    function arvoreDiaria() {
      const abertoD = (state.evoDiaAberto ||= new Set());
      const porDia = TS.agrupar(base, (i) => db.day[i]);
      const DS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
      const dow = (d) => new Date(d * 864e5).getUTCDay();
      const dm = (d) => { const x = TS.dayToIso(d); return `${x.slice(8, 10)}/${x.slice(5, 7)}`; };
      const rotDia = (d) => `${DS[dow(d)]} ${dm(d)}`;
      const rotAnt = (d) => `${DS[dow(d)]} ${dm(d)}/${TS.dayToIso(d).slice(2, 4)}`;
      const cfgLoja = state.loja && state.loja !== 'todas' ? (db.metas || []).find((m) => m.id === state.loja) || null : null;
      // dias da lista: com o mês escolhido sem ano, só os dias com venda; senão todos do primeiro dia com venda até o fim do período
      const soMes = state.f.mes && !state.f.ano;
      let dias = [];
      if (porDia.size) {
        if (soMes) dias = [...porDia.keys()];
        else { const ini = Math.max(periodo.de ?? -Infinity, Math.min(...porDia.keys())), fim = Math.max(...porDia.keys(), Math.min(periodo.ate, db.maxDay)); for (let d = ini; d <= fim; d++) dias.push(d); }
        dias.sort((x, z) => z - x);
      }
      // páginas de 31 dias quando o período passa de 62 (a página 0 é a mais recente)
      const POR = 31, paginar = dias.length > 62, nPag = paginar ? Math.ceil(dias.length / POR) : 1;
      const chavePer = `${periodo.de}|${periodo.ate}|${dias.length}`;
      if (state.evoDiaPagK !== chavePer) { state.evoDiaPagK = chavePer; state.evoDiaPag = 0; }
      const pag = Math.min(state.evoDiaPag || 0, nPag - 1);
      const visiveis = paginar ? dias.slice(pag * POR, pag * POR + POR) : dias;
      // o mesmo dia da semana do ano anterior (364 dias antes), com os mesmos filtros (menos as datas)
      const antPorMes = new Map();
      const idxAntDe = (d) => {
        const ant = d - 364, ym = TS.dayToIso(ant).slice(0, 7);
        if (!antPorMes.has(ym)) antPorMes.set(ym, TS.agrupar(porMesAll.get(ym) || [], (i) => db.day[i]));
        return antPorMes.get(ym).get(ant) || null;
      };
      const metaCache = new Map(), partesCache = new Map();
      const metaDe = (d) => { if (!metaCache.has(d)) metaCache.set(d, TS.metaDoDia ? TS.metaDoDia(d) : null); return metaCache.get(d); };
      const partesDe = (d, r) => { if (!partesCache.has(d)) partesCache.set(d, TS.metaDoDia.partes(r, d)); return partesCache.get(d); };
      const hojeD = TS.todayDay();
      const N = (x) => String(x || '').trim().toUpperCase();
      /** selo "🎯 61% da meta do dia" (📍 hoje no dia de hoje) que abre a conta */
      function seloDia(d) {
        const r = metaDe(d);
        if (!r || !r.meta) return null;
        const pct = r.metaHoje > 0 ? r.vendHoje / r.metaHoje : null;
        const s = pct == null || pct >= 1 ? 'ok' : 'and';
        const txt = pct == null ? '🎯 meta do mês já batida' : `🎯 ${d === hojeD ? '📍 hoje · ' : ''}${pct >= 1 ? '✓ ' : ''}${fmt.pct(pct, 0)} da meta do dia`;
        return h('button', { type: 'button', class: `meta-selo evd-selo ${s}`, 'data-meta-dia': TS.dayToIso(d),
          title: `${rotAnt(d)}: vendas da meta ${fmt.brl0(r.vendHoje)} de ${fmt.brl0(r.metaHoje)} (meta do dia). Clique para ver a conta.`,
          onclick: (e) => { e.stopPropagation(); janelaDia(d, r, pct, s); } }, txt);
      }
      function seloParte(d, v) {
        const r = metaDe(d);
        if (!r || !(r.metaHoje > 0)) return null;
        const { DV } = partesDe(d, r);
        const p = DV.partes.find((x) => N(x.nome) === N(db.D.vendedor[v]));
        if (!p || !(p.alvo > 0)) return null;
        const feito = r.idxDia.filter((i) => db.vend[i] === v).reduce((s, i) => s + (db.vt[i] || 0), 0);
        const pct = feito / p.alvo;
        return h('span', { class: `meta-selo evd-selo ${pct >= 1 ? 'ok' : 'and'}`, 'data-meta-parte': String(v),
          title: `Parte dela na meta do dia: ${fmt.brl0(p.alvo)} (${DV.modo === 'escala' ? 'pelas horas na escala do dia' : 'partes iguais entre quem vende'}). Vendas da meta dela no dia: ${fmt.brl0(feito)}.` },
        `🎯 ${pct >= 1 ? '✓ ' : ''}${fmt.pct(pct, 0)} da parte dela`);
      }
      function janelaDia(d, r, pct, s) {
        const linhas = [];
        const L = (rot, val, cls) => linhas.push(h('div', { class: 'meta-j-l' }, h('span', { class: 'muted' }, rot), h('b', { class: cls || null }, val)));
        L('Meta do mês', fmt.brl(r.meta));
        L('Vendas da meta até a véspera', fmt.brl(r.ateOntem));
        L('Faltava para a meta do mês', fmt.brl(r.falta));
        L('Dias de loja aberta (com este dia)', String(r.restam));
        L('Meta do dia', fmt.brl(r.metaHoje));
        L('Vendas da meta no dia', fmt.brl(r.vendHoje), pct == null || pct >= 1 ? 'pos' : null);
        const fundo = h('div', { class: 'cp-modal-bg ts-aviso-bg' });
        const sair = () => fundo.remove();
        const ok = h('button', { type: 'button', class: 'btn', onclick: sair }, 'Fechar');
        fundo.addEventListener('click', (e) => { if (e.target === fundo) sair(); });
        fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') sair(); });
        fundo.append(h('div', { class: 'card cp-copiar ts-perg meta-j', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Meta do dia' },
          h('h3', null, `Meta do dia · ${rotAnt(d)}`),
          h('div', { class: `meta-j-pct ${s}` }, pct == null ? 'meta do mês já batida' : fmt.pct(pct), pct == null ? null : h('small', { class: 'muted' }, ' da meta do dia')),
          pct == null ? null : h('div', { class: 'meta-j-barra' }, h('i', { class: s, style: { width: Math.min(100, pct * 100) + '%' } })),
          h('div', { class: 'meta-j-linhas' }, linhas),
          h('small', { class: 'muted' }, 'Meta do dia = (meta do mês − vendas da meta do dia 1 até a véspera) ÷ dias de loja aberta do dia até o fim do mês: a mesma conta do cartão "Meta de hoje" do Início. Vendas da meta = chá aromatizado, chá puro e acessórios, sem o Espaço Gourmet.'),
          h('div', { class: 'ts-perg-acoes' }, ok)));
        document.body.append(fundo);
        ok.focus();
      }
      /** variação do faturamento contra o mesmo dia da semana do ano anterior: { d, pv, txt } */
      // hoje em andamento: o mesmo dia do ano anterior só até a hora da última venda de hoje (CMP-HORA-01)
      const corteD = porDia.has(hojeD) ? TS.corteHoje(porDia.get(hojeD), hojeD) : null;
      const varFat = (d, a) => {
        const cd = corteD && d === corteD.dia ? corteD : null;
        const ia0 = idxAntDe(d), ia = cd ? TS.ateCorte(ia0, d - 364, cd) : ia0, p = ia && ia.length ? ind(ia) : null;
        return p && p.vt ? { dv: a.vt / p.vt - 1, pv: p.vt, quando: rotAnt(d - 364) + (cd ? ` até ${cd.hhmm}` : '') } : null;
      };
      const grupo1 = multiLoja ? (i) => db.loja[i] : (i) => db.vend[i];
      const nome1 = multiLoja ? (g) => db.D.loja[g] : (g) => TS.msgWpp.nomeProprio(db.D.vendedor[g]) || db.D.vendedor[g];
      const fechada = (d) => !!cfgLoja && !TS.lojaAberta(cfgLoja, TS.dayToIso(d));
      const fds = (d) => dow(d) === 0 || dow(d) === 6;
      const t = ind(base), cmpT = cmpTotal(t);
      const rotTotal = dias.length ? `Total · ${TS.datasCurtas(dias[dias.length - 1], dias[0], TS.dayToIso(dias[0]).slice(0, 4))}` : 'Total';
      const pagina = () => (paginar ? h('div', { class: 'evd-pag' },
        h('button', { type: 'button', class: 'btn', disabled: pag === 0, onclick: () => { state.evoDiaPag = pag - 1; TS.render(); } }, '‹ Mais recentes'),
        h('span', { class: 'muted' }, `${dm(visiveis[visiveis.length - 1])} a ${dm(visiveis[0])} · página ${pag + 1} de ${nPag}`),
        h('button', { type: 'button', class: 'btn', disabled: pag >= nPag - 1, onclick: () => { state.evoDiaPag = pag + 1; TS.render(); } }, 'Mais antigos ›')) : null);

      if (TS.ehCelular()) {
        const lista = h('div', { class: 'lmob evm evd' });
        const wrapM = h('div', { class: 'table-wrap lmob-w evm-w' }, lista);
        const varEl = (dv) => h('span', { class: dv > 0 ? 'up' : dv < 0 ? 'down' : 'muted' }, `${dv > 0 ? '+' : ''}${fmt.pct(dv)}`);
        const paintD = () => {
          lista.textContent = '';
          for (const d of visiveis) {
            const idx = porDia.get(d), k = 'd' + d;
            if (!idx) { lista.append(h('div', { class: 'lmob-it evd-vazio' + (fds(d) ? ' evd-fds' : ''), 'data-dia': TS.dayToIso(d) }, h('div', { class: 'lmob-l1' }, h('span', { class: 'lmob-nome' }, rotDia(d)), h('span', { class: 'muted' }, fechada(d) ? 'loja fechada' : 'sem vendas')))); continue; }
            const a = ind(idx), vf = varFat(d, a), open = abertoD.has(k);
            const cab = h('div', { class: 'lmob-it evm-mes' + (open ? ' aberta' : '') + (fds(d) ? ' evd-fds' : ''), role: 'button', tabindex: '0', 'aria-expanded': String(open), 'data-dia': TS.dayToIso(d) },
              h('div', { class: 'lmob-l1' }, h('span', { class: 'lmob-nome' }, rotDia(d), open ? h('span', { class: 'evm-chev' }, ' ▴') : null), h('span', { class: 'lmob-val' }, fmt.brl(a.vt))),
              h('div', { class: 'lmob-l2' }, vf ? [varEl(vf.dv), ` vs ${fmt.brl(vf.pv)} (${vf.quando}) · `] : 'sem o ano anterior · ', `${fmt.int(a.cupons)} ${a.cupons === 1 ? 'cupom' : 'cupons'} · TKM ${fmt.brl(a.tkm)}`),
              seloDia(d));
            const alternar = () => { if (open) abertoD.delete(k); else abertoD.add(k); paintD(); };
            cab.addEventListener('click', alternar);
            if (TS.teclado) TS.teclado(cab, alternar);
            if (open) {
              const ind4 = [['cupons', 'Cupons', fmt.int], ['tkm', 'TKM', fmt.brl], ['pma', 'PMA', fmt.brl], ['ipa', 'IPA', fmt.n2]];
              cab.append(h('div', { class: 'evm-mini' }, ...ind4.map(([kk, lab, f]) => h('div', null, h('small', null, lab), h('b', null, f(a[kk]))))));
              const filhos = [...TS.agrupar(idx, grupo1)].map(([g, gi]) => ({ g, a: ind(gi) })).sort((x, z) => z.a.vt - x.a.vt);
              if (filhos.length) cab.append(h('div', { class: 'evm-sec' }, multiLoja ? 'Lojas' : 'Vendedoras'));
              for (const x of filhos) cab.append(h('div', { class: 'evm-sub' },
                h('div', { class: 'lmob-l1' }, h('span', { class: 'evm-sub-n' }, nome1(x.g), h('small', null, ` · ${fmt.int(x.a.cupons)} ${x.a.cupons === 1 ? 'cupom' : 'cup.'}`)), h('b', null, fmt.brl(x.a.vt))),
                multiLoja ? null : seloParte(d, x.g)));
              cab.append(h('button', { type: 'button', class: 'evm-rec', onclick: (e) => { e.stopPropagation(); abertoD.delete(k); paintD(); } }, 'Recolher ▴'));
            }
            lista.append(cab);
          }
          if (!dias.length) lista.append(h('div', { class: 'muted lmob-vazio' }, 'Sem dados.'));
          else lista.append(h('div', { class: 'lmob-total evm-total evd-total' },
            h('div', null, h('small', null, rotTotal), h('b', null, fmt.brl(t.vt))),
            h('div', { class: 'evm-total-d' }, cmpT && cmpT.p.vt ? h('span', { class: t.vt >= cmpT.p.vt ? 'up' : 'down' }, `${t.vt >= cmpT.p.vt ? '+' : ''}${fmt.pct(t.vt / cmpT.p.vt - 1)}`) : null, h('small', null, `${fmt.int(t.cupons)} cupons · TKM ${fmt.brl(t.tkm)}`))));
          const pg = pagina(); if (pg) lista.append(pg);
        };
        paintD();
        wrapM.tools = null;
        return wrapM;
      }

      const COLS = [['cupons', 'Cupons', fmt.int, 'Atendimentos (cupons únicos) do dia.'], ['tkm', 'TKM', fmt.brl, 'Ticket médio do dia: faturamento ÷ cupons.'], ['pma', 'PMA', fmt.brl, 'Preço médio por item do dia: faturamento ÷ itens.'], ['ipa', 'IPA', fmt.n2, 'Itens por atendimento do dia: itens ÷ cupons.']];
      const tbl = h('table', { class: 't tree vp2-tree evd' + (multiLoja ? ' multi' : '') });
      const wrap = h('div', { class: 'table-wrap' }, tbl);
      wrap.style.maxHeight = '520px';
      const celFat = (a, vf, selo, forte) => h('td', { class: 'tree-v evd-fat', 'data-l': 'Faturamento', title: vf ? `${fmt.brl(a.vt)} contra ${fmt.brl(vf.pv)} em ${vf.quando} (o mesmo dia da semana, 364 dias antes)` : null },
        forte ? h('b', null, fmt.brl(a.vt)) : fmt.brl(a.vt),
        vf ? h('small', { class: 'tree-var' }, h('span', { class: vf.dv > 0 ? 'pos' : vf.dv < 0 ? 'neg' : 'muted' }, fmt.delta(vf.dv)), h('span', { class: 'tree-ant' }, ` · ${fmt.brl(vf.pv)} · ${vf.quando}`)) : null,
        selo);
      const linhaD = (nivel, chave, rotulo, a, vf, temFilhos, selo, cls) => {
        const open = abertoD.has(chave);
        const btn = temFilhos ? h('button', { type: 'button', class: 'tree-btn', 'aria-expanded': String(open), 'aria-label': (open ? 'Recolher ' : 'Expandir ') + rotulo,
          onclick: () => { open ? fecharD(chave) : abertoD.add(chave); paintT(); } }, open ? '−' : '+') : h('span', { class: 'tree-sp' });
        return h('tr', { class: `lv${nivel}${cls ? ' ' + cls : ''}`, 'data-dia': nivel === 0 ? chave.slice(1) : null },
          h('td', { class: `l sticky-col tree-l n${nivel}` }, h('span', { class: 'tree-cell' }, btn, h('span', null, rotulo))),
          celFat(a, vf, selo, nivel === 0),
          ...COLS.map(([k, lab, f]) => h('td', { class: 'tree-v', 'data-l': lab }, f(a[k]))));
      };
      const fecharD = (chave) => { for (const k of [...abertoD]) if (k === chave || k.startsWith(chave + '|')) abertoD.delete(k); };
      function paintT() {
        tbl.textContent = '';
        tbl.append(h('thead', null, h('tr', null,
          h('th', { class: 'l sticky-col' }, multiLoja ? 'Dia / Loja / Vendedor' : 'Dia / Vendedor', TS.dica(`Um dia do período por linha, o mais recente em cima; abra (+) para ver ${multiLoja ? 'as lojas e os vendedores' : 'os vendedores'} do dia. A etiqueta embaixo do faturamento é o % da meta do dia (na vendedora, da parte dela).`)),
          h('th', null, 'Faturamento', TS.dica('Faturamento do dia e, embaixo, a variação contra o mesmo dia da semana do ano anterior (364 dias antes: sábado com sábado), com o valor e a data comparada. A etiqueta 🎯 é o % da meta do dia: (meta do mês − vendas da meta até a véspera) ÷ dias de loja aberta que faltavam, a mesma conta do cartão "Meta de hoje" do Início.')),
          ...COLS.map(([, lab, , dica]) => h('th', null, lab, TS.dica(dica))))));
        const tb = h('tbody');
        for (const d of visiveis) {
          const idx = porDia.get(d), k = 'd' + d;
          if (!idx) { tb.append(h('tr', { class: `lv0 evd-vazio${fds(d) ? ' evd-fds' : ''}`, 'data-dia': String(d) }, h('td', { class: 'l sticky-col tree-l n0' }, h('span', { class: 'tree-cell' }, h('span', { class: 'tree-sp' }), h('span', null, rotDia(d)))), h('td', { colspan: 5, class: 'evd-fech' }, fechada(d) ? 'loja fechada' : 'sem vendas'))); continue; }
          const a = ind(idx);
          tb.append(linhaD(0, k, rotDia(d), a, varFat(d, a), true, seloDia(d), fds(d) ? 'evd-fds' : null));
          if (!abertoD.has(k)) continue;
          const vendedores = (ii, nivel, pai) => {
            for (const [v, vi] of [...TS.agrupar(ii, (i) => db.vend[i])].sort((x, z) => ind(z[1]).vt - ind(x[1]).vt))
              tb.append(linhaD(nivel, `${pai}|${v}`, TS.msgWpp.nomeProprio(db.D.vendedor[v]) || db.D.vendedor[v], ind(vi), null, false, multiLoja ? null : seloParte(d, v)));
          };
          if (!multiLoja) { vendedores(idx, 1, k); continue; }
          for (const [l, li] of [...TS.agrupar(idx, (i) => db.loja[i])].sort((x, z) => ind(z[1]).vt - ind(x[1]).vt)) {
            const kL = `${k}|L${l}`;
            tb.append(linhaD(1, kL, db.D.loja[l], ind(li), null, true, null));
            if (abertoD.has(kL)) vendedores(li, 2, kL);
          }
        }
        if (!dias.length) tb.append(h('tr', null, h('td', { colspan: 6, class: 'l muted' }, 'Sem dados.')));
        tbl.append(tb);
        const vfT = cmpT && cmpT.p.vt ? { dv: t.vt / cmpT.p.vt - 1, pv: cmpT.p.vt, quando: 'mesmo período do ano anterior' } : null;
        const tf = h('tr', null, h('td', { class: 'l sticky-col' }, rotTotal), celFat(t, vfT, null, false), ...COLS.map(([k, lab, f]) => h('td', { class: 'tree-v', 'data-l': lab }, f(t[k]))));
        if (vfT) tf.children[1].querySelector('.tree-ant').textContent = ` · ${fmt.brl(vfT.pv)}`;
        tbl.append(h('tfoot', null, tf));
      }
      paintT();
      const pg = pagina();
      const caixa = h('div', null, wrap, pg, h('small', { class: 'muted evd-nota' }, `Mais recente em cima · fim de semana em tom mais claro${cfgLoja ? ' · dia sem venda com a loja fechada (25/12, 01/01, 01/05 e os dias em que a loja não abre) aparece como "loja fechada"' : ''} · Total = a mesma conta do Acumulado${paginar ? ' · 31 dias por página' : ''}`));
      caixa.tools = h('div', { class: 'table-tools' },
        h('button', { type: 'button', class: 'btn', onclick: () => { for (const d of visiveis) if (porDia.has(d)) { abertoD.add('d' + d); if (multiLoja) for (const i of porDia.get(d)) abertoD.add(`d${d}|L${db.loja[i]}`); } paintT(); } }, 'Expandir tudo'),
        h('button', { type: 'button', class: 'btn', onclick: () => { abertoD.clear(); paintT(); } }, 'Recolher'));
      return caixa;
    }
    if (TS.ehCelular()) return arvoreMensalMob();
    /**
     * Celular (padrão de listas aprovado pelo dono em 24/11/2026, LMOB-02): uma linha por mês com o faturamento, a variação e o
     * "antes"; tocar abre cupons, TKM, PMA e IPA numa grade e as vendedoras (ou as lojas) em linhas. Sem o nível do ano quando o
     * mês tem um ano só; quem não vendeu vira uma linha "N sem vendas". No computador a árvore continua igual.
     */
    function arvoreMensalMob() {
      // EVM-MOB-02 (mockup aprovado pelo dono em 03/12/2026): total no topo, meta como barrinha fina (o texto abre a janela),
      // mês aberto marcado pela faixa verde à esquerda (sem caixa dentro de caixa), 4 indicadores em quadradinhos, vendedoras
      // com a barrinha da meta individual, "Recolher" no fim do mês aberto, um mês aberto por vez e o seletor
      // Faturamento / Cupons / TKM para o número principal de cada linha
      const lista = h('div', { class: 'lmob evm' });
      const wrapM = h('div', { class: 'table-wrap lmob-w evm-w' }, lista);
      const MET = { vt: fmt.brl0, cupons: fmt.int, tkm: fmt.brl };
      const met = () => (MET[state.evmMet] ? state.evmMet : 'vt');
      const varEl = (a, p, k) => { const pv = p ? p[k] : null; if (!pv) return null; const d = a[k] / pv - 1; return h('span', { class: d > 0 ? 'up' : d < 0 ? 'down' : 'muted' }, (d > 0 ? '▲ ' : d < 0 ? '▼ ' : '') + fmt.pct(Math.abs(d))); };
      /** texto do % da meta (botão que abre a janela) + barrinha; x = meta individual de um vendedor */
      const metaMob = (mt, v) => {
        if (!mt) return { txt: null, barra: null };
        const x = v != null ? mt.vend.get(v) : mt;
        if (!x) return { txt: null, barra: null };
        const s = x.pct >= 1 ? 'ok' : mt.fechado ? 'nao' : 'and';
        const base = v != null ? seloVend(mt, v) : seloMeta(mt);
        base.classList.add('evm-meta');
        base.textContent = x.pct >= 1 ? `${fmt.pct(x.pct)} ✓` : `${fmt.pct(x.pct)} ${mt.fechado || v != null ? 'da meta' : 'até hoje'}`;
        const barra = h('div', { class: `evm-barra ${s}`, 'aria-hidden': 'true' }, h('i', { style: { width: Math.min(100, x.pct * 100) + '%' } }),
          v == null && !mt.fechado && mt.esperado != null ? h('u', { style: { left: Math.min(100, mt.esperado * 100) + '%' }, title: 'Onde a loja deveria estar hoje' }) : null);
        return { txt: base, barra };
      };
      const anosTodos = new Set(base.map((i) => db.year[i]));
      const ordem = [...meses].sort((x, z) => { const ux = Math.max(...porMes.get(x).map((i) => db.year[i])), uz = Math.max(...porMes.get(z).map((i) => db.year[i])); return uz - ux || z - x; });
      function paintM() {
        lista.textContent = '';
        const k = met(), fm = MET[k];
        if (meses.length) {
          const t = ind(base), yms = new Set(base.map((i) => db.ym[i]));
          const antYms = [...yms].map((x) => `${+x.slice(0, 4) - 1}${x.slice(4)}`);
          const idxAnt = antYms.some((x) => yms.has(x)) ? [] : [...yms].flatMap((x) => prevIdx(x) || []);
          const pt = idxAnt.length ? ind(idxAnt) : null;
          lista.append(h('div', { class: 'lmob-total evm-total' },
            h('div', null, h('small', null, 'Total do período'), h('b', null, fm(t[k]))),
            h('div', { class: 'evm-total-d' }, varEl(t, pt, k), h('small', null, pt ? `antes ${fm(pt[k])}` : null), h('small', null, `${fmt.int(t.cupons)} cupons · TKM ${fmt.brl(t.tkm)}`))));
        }
        for (const m of ordem) {
          const idxM = porMes.get(m), kM = 'm' + m;
          const anos = TS.agrupar(idxM, (i) => db.year[i]);
          const yMax = Math.max(...anos.keys()), ym = `${yMax}-${String(m).padStart(2, '0')}`, d = diasDoMes(ym);
          const a = ind(anos.get(yMax)), p = prevDe(ym), open = aberto.has(kM);
          const parcial = d.parcial ? ` · ${d.lo === d.hi ? 'dia ' + d.lo : `${d.lo} a ${d.hi}`}` : '';
          const mm = metaMob(TS.metaMes(ym));
          const cab = h('div', { class: 'lmob-it evm-mes' + (open ? ' aberta' : ''), role: 'button', tabindex: '0', 'aria-expanded': String(open) },
            h('div', { class: 'lmob-l1' }, h('span', { class: 'lmob-nome' }, `${TS.MESES_LONGOS[m - 1]}${anosTodos.size > 1 ? ' ' + yMax : ''}`, parcial ? h('small', { class: 'evm-parc' }, parcial) : null, open ? h('span', { class: 'evm-chev' }, ' ▴') : null), h('span', { class: 'lmob-val' }, fm(a[k]))),
            h('div', { class: 'evm-l2' }, h('span', null, varEl(a, p, k), p ? h('span', { class: 'muted' }, ` · antes ${fm(p[k])}`) : h('span', { class: 'muted' }, 'sem o ano anterior')), mm.txt),
            mm.barra);
          const alternar = () => { if (open) fechar(kM); else { aberto.clear(); aberto.add(kM); } paintM(); };
          cab.addEventListener('click', alternar);
          TS.teclado ? TS.teclado(cab, alternar) : null;
          if (open) {
            const ind4 = [['cupons', 'Cupons', fmt.int], ['tkm', 'TKM', fmt.brl], ['pma', 'PMA', fmt.brl], ['ipa', 'IPA', fmt.n2]];
            cab.append(h('div', { class: 'evm-mini' }, ...ind4.map(([kk, lab, f]) => h('div', null, h('small', null, lab), h('b', null, f(a[kk])), varEl(a, p, kk)))));
            const grupo = multiLoja ? (i) => db.loja[i] : (i) => db.vend[i];
            const nomeDe = multiLoja ? (g) => db.D.loja[g] : (g) => TS.msgWpp.nomeProprio(db.D.vendedor[g]) || db.D.vendedor[g];
            const filhos = [...TS.agrupar(anos.get(yMax), grupo)].map(([g, gi]) => ({ g, a: ind(gi) })).sort((x, z) => z.a[k] - x.a[k]);
            const comVenda = filhos.filter((x) => x.a.vt > 0 || x.a.cupons > 0), semVenda = filhos.length - comVenda.length;
            if (comVenda.length) cab.append(h('div', { class: 'evm-sec' }, multiLoja ? 'Lojas' : 'Vendedoras'));
            for (const x of comVenda) {
              const px = prevDe(ym, (i) => grupo(i) === x.g);
              const mtX = TS.metaMes(ym, multiLoja ? { loja: x.g } : undefined);
              const mv = multiLoja ? metaMob(mtX) : metaMob(mtX, x.g);
              cab.append(h('div', { class: 'evm-sub' },
                h('div', { class: 'lmob-l1' }, h('span', { class: 'evm-sub-n' }, nomeDe(x.g), h('small', null, ` · ${fmt.int(x.a.cupons)} ${x.a.cupons === 1 ? 'cupom' : 'cup.'}`)), h('b', null, fm(x.a[k]))),
                h('div', { class: 'evm-l2' }, h('span', null, varEl(x.a, px, k)), mv.txt), mv.barra));
            }
            if (semVenda) cab.append(h('div', { class: 'evm-sub muted' }, `${semVenda} sem vendas`));
            for (const y of [...anos.keys()].filter((y) => y !== yMax).sort((x, z) => z - x)) cab.append(h('div', { class: 'evm-sub evm-ano' }, h('span', null, String(y)), h('b', null, fm(ind(anos.get(y))[k]))));
            cab.append(h('button', { type: 'button', class: 'evm-rec', onclick: (e) => { e.stopPropagation(); fechar(kM); paintM(); cab.scrollIntoView({ block: 'nearest' }); } }, 'Recolher ▴'));
          }
          lista.append(cab);
        }
        if (!meses.length) lista.append(h('div', { class: 'muted lmob-vazio' }, 'Sem dados.'));
      }
      paintM();
      wrapM.tools = h('div', { class: 'table-tools evm-tools' },
        TS.seg([['Faturamento', 'vt', 'O número principal de cada mês: faturamento'], ['Cupons', 'cupons', 'O número principal de cada mês: cupons (atendimentos)'], ['TKM', 'tkm', 'O número principal de cada mês: ticket médio']],
          met(), (v) => { state.evmMet = v; paintM(); }),
        h('button', { type: 'button', class: 'btn evm-todos', onclick: (e) => { const todos = meses.every((m) => aberto.has('m' + m)); aberto.clear(); if (!todos) for (const m of meses) aberto.add('m' + m); e.currentTarget.textContent = todos ? 'Abrir todos' : 'Recolher'; paintM(); } }, meses.length && meses.every((m) => aberto.has('m' + m)) ? 'Recolher' : 'Abrir todos'));
      return wrapM;
    }
    const cols = [['vt', 'Faturamento', fmt.brl], ['cupons', 'Cupons', fmt.int], ['tkm', 'TKM', fmt.brl], ['pma', 'PMA', fmt.brl], ['ipa', 'IPA', fmt.n2]];
    const tbl = h('table', { class: 't tree vp2-tree' + (multiLoja ? ' multi' : '') });
    const wrap = h('div', { class: 'table-wrap' }, tbl);
    wrap.style.maxHeight = '420px';

    /** cmp (só no mês e no total): { a, p, dica } — variação do ano mais recente contra o anterior */
    function linha(nivel, chave, rotulo, a, p, temFilhos, cmp, selo) {
      const open = aberto.has(chave);
      const btn = temFilhos ? h('button', { type: 'button', class: 'tree-btn', 'aria-expanded': String(open), 'aria-label': (open ? 'Recolher ' : 'Expandir ') + rotulo,
        onclick: () => { open ? fechar(chave) : aberto.add(chave); paint(); } }, open ? '−' : '+') : h('span', { class: 'tree-sp' });
      const tds = [h('td', { class: `l sticky-col tree-l n${nivel}` }, h('span', { class: 'tree-cell' }, btn, h('span', null, rotulo)))];
      // 2ª passada (23/11/2026): valor e, embaixo, a variação contra o ano anterior na MESMA célula (5 colunas em vez de 10:
      // a tabela não rola para o lado). No mês, a variação é a do ano mais recente contra o anterior (cmp); nas linhas de
      // ano/loja/vendedor, contra o mesmo mês do ano anterior (p).
      for (const col of cols) tds.push(celula(col, a, nivel === 0 ? cmp : (p ? { a, p, dica: 'Ano anterior' } : null)));
      if (selo) tds[1].append(selo); // % da meta embaixo do faturamento (META-EVO-01)
      return h('tr', { class: `lv${nivel}` }, tds);
    }
    /** valor + linha pequena "+5,1% · R$ 22.955" (variação e o valor de comparação) com a frase completa no title */
    function celula([k, lab, fm], a, cmp) {
      const pv = cmp && cmp.p ? cmp.p[k] : null, av = cmp ? cmp.a[k] : null;
      const d = pv ? av / pv - 1 : null;
      return h('td', { class: 'tree-v', 'data-l': lab, title: pv != null ? `${cmp.dica}: ${fm(av)} contra ${fm(pv)}` : null }, fm(a[k]),
        pv != null ? h('small', { class: 'tree-var' }, h('span', { class: d == null ? 'muted' : d > 0 ? 'pos' : d < 0 ? 'neg' : 'muted' }, d == null ? '—' : fmt.delta(d)), h('span', { class: 'tree-ant' }, ' · ' + fm(pv))) : null);
    }

    function paint() {
      tbl.textContent = '';
      const trh = h('tr', null, h('th', { class: 'l sticky-col' }, multiLoja ? 'Mês / Ano / Loja / Vendedor' : 'Mês / Ano / Vendedor', TS.dica(`Cada mês do período; abra (+) para ver os anos${multiLoja ? ', as lojas' : ''} e os vendedores. A etiqueta embaixo do mês é o % da meta atingido.`)));
      for (const [, lab] of cols) trh.append(h('th', null, lab, TS.dica(`${lab} e, embaixo, a variação contra o mesmo mês do ano anterior e o valor dele. Mês incompleto (o atual, ou um período que corta o mês) compara só os mesmos dias.`)));
      tbl.append(h('thead', null, trh));
      const tb = h('tbody');
      for (const m of meses) {
        const idxM = porMes.get(m), kM = 'm' + m;
        const anos = TS.agrupar(idxM, (i) => db.year[i]);
        const yMax = Math.max(...anos.keys()), ymMax = `${yMax}-${String(m).padStart(2, '0')}`;
        const pM = prevDe(ymMax);
        const cmpM = pM ? { a: ind(anos.get(yMax)), p: pM, dica: `${rotAno(yMax, ymMax)} contra ${yMax - 1}${diasDoMes(ymMax).parcial ? ' (mesmos dias)' : ''}` } : null;
        tb.append(linha(0, kM, `${TS.MESES_LONGOS[m - 1]}`, ind(idxM), null, true, cmpM, seloMeta(TS.metaMes(ymMax), anos.size > 1 ? yMax : null)));
        if (!aberto.has(kM)) continue;
        for (const y of [...anos.keys()].sort((x, z) => z - x)) {
          const idxY = anos.get(y), ym = `${y}-${String(m).padStart(2, '0')}`, kY = `${kM}|${y}`;
          const mtY = TS.metaMes(ym);
          tb.append(linha(1, kY, rotAno(y, ym), ind(idxY), prevDe(ym), true, null, seloMeta(mtY)));
          if (!aberto.has(kY)) continue;
          const vendedores = (idx, nivel, chavePai, filtroPai, mt) => {
            const vends = [...TS.agrupar(idx, (i) => db.vend[i])].map(([v, vi]) => ({ v, a: ind(vi) })).sort((x, z) => z.a.vt - x.a.vt);
            for (const { v, a } of vends) tb.append(linha(nivel, `${chavePai}|${v}`, db.D.vendedor[v], a, prevDe(ym, (i) => db.vend[i] === v && (!filtroPai || filtroPai(i))), false, null, seloVend(mt, v)));
          };
          if (!multiLoja) { vendedores(idxY, 2, kY, null, mtY); continue; }
          const lojas = [...TS.agrupar(idxY, (i) => db.loja[i])].map(([l, li]) => ({ l, li, a: ind(li) })).sort((x, z) => z.a.vt - x.a.vt);
          for (const { l, li, a } of lojas) {
            const kL = `${kY}|L${l}`;
            const mtL = TS.metaMes(ym, { loja: l });
            tb.append(linha(2, kL, db.D.loja[l], a, prevDe(ym, (i) => db.loja[i] === l), true, null, seloMeta(mtL)));
            if (aberto.has(kL)) vendedores(li, 3, kL, (i) => db.loja[i] === l, mtL);
          }
        }
      }
      if (!meses.length) tb.append(h('tr', null, h('td', { colspan: 6, class: 'l muted' }, 'Sem dados.')));
      tbl.append(tb);
      const t = ind(base), tf = h('tr', null, h('td', { class: 'l sticky-col' }, 'Total'));
      const cmpT = cmpTotal(t);
      for (const col of cols) tf.append(celula(col, t, cmpT));
      tbl.append(h('tfoot', null, tf));
    }
    paint();
    const expandir = () => {
      for (const m of meses) {
        aberto.add('m' + m);
        for (const y of new Set(porMes.get(m).map((i) => db.year[i]))) {
          aberto.add(`m${m}|${y}`);
          if (multiLoja) for (const i of porMes.get(m)) if (db.year[i] === y) aberto.add(`m${m}|${y}|L${db.loja[i]}`);
        }
      }
      paint();
    };
    const soAnos = () => { aberto.clear(); for (const m of meses) aberto.add('m' + m); paint(); };
    wrap.tools = h('div', { class: 'table-tools' },
      h('button', { type: 'button', class: 'btn', onclick: soAnos }, 'Abrir anos'),
      h('button', { type: 'button', class: 'btn', onclick: expandir }, 'Expandir tudo'),
      h('button', { type: 'button', class: 'btn', onclick: () => { aberto.clear(); paint(); } }, 'Recolher'));
    return wrap;
  }

  // ======================= RESUMO =======================
  TS.pages = {};
  TS.pages.resumo = function (root) {
    const db = TS.db, I = R().ids;
    const base = TS.filtrar();
    root.append(cabecalho('Resumo de Vendas', 'Desempenho por vendedor, produto e tipo de chá'));
    if (!base.length) { root.append(TS.card(null, null, TS.empty())); return; }

    const ind = TS.indicadores(base);
    // Chá vendido (kg): a mesma conta de contas.js (resumo do servidor) — só grupos de chá e só linha que é venda
    // (item a R$ 0,01, brinde ou resgate de pontos, não conta; antes o herói somava e ficava 0,05 kg acima da conta oficial)
    const kgCha = (i) => (TS.contaFat(i) && I.chaTotal.has(db.grupo[i]) ? db.cha[i] || 0 : 0);
    const kgTotal = base.reduce((s, i) => s + kgCha(i), 0);
    const pi = TS.periodosIguais(state.f.de, state.f.ate);
    // mês inteiro: compara com o mês anterior inteiro e o mesmo mês do ano anterior inteiro (CMP-MES-01)
    const pa = pi && pi.mesInteiro ? pi.mes : periodoAnterior();
    if (pa && !pa.dica) pa.dica = `comparado com ${fmt.date(TS.dayToIso(pa.de))} a ${fmt.date(TS.dayToIso(pa.ate))}`;
    // as datas no texto da linha (CMP-DATA-01); mês inteiro continua "vs. out/26"
    if (pa && !pa.curto && !(pi && pi.mesInteiro)) pa.curto = 'vs. ' + TS.datasCurtas(pa.de, pa.ate, TS.dayToIso(Math.max(state.f.de, Math.min(state.f.ate ?? TS.db.maxDay, TS.db.maxDay))).slice(0, 4));
    // hoje em andamento: o dia comparado com hoje só até a hora da última venda de hoje (CMP-HORA-01)
    const corte = TS.corteHoje(base), dCorte = TS.dicaCorte(corte);
    let prev = null;
    if (pa) {
      const pidx = TS.ateCorte(TS.filtrar({ de: pa.de, ate: pa.ate }), pa.ate, corte);
      if (pidx.length) prev = { ...TS.indicadores(pidx), kg: pidx.reduce((s, i) => s + kgCha(i), 0) };
      if (dCorte) pa.dica = [pa.dica, dCorte].filter(Boolean).join(' · ');
    }
    // segunda linha: mesmo período do ano anterior (quando a primeira já não é ela)
    let prevAno = null;
    if (pi && !/ano anterior/.test(pa?.txt || '')) {
      const ia = TS.ateCorte(TS.filtrar({ de: pi.ano.de, ate: pi.ano.ate }), pi.ano.ate, corte);
      if (ia.length) prevAno = { ...TS.indicadores(ia), kg: ia.reduce((s, i) => s + kgCha(i), 0) };
      if (dCorte) pi.ano.dica = [pi.ano.dica, dCorte].filter(Boolean).join(' · ');
    }
    const FV = { vt: fmt.brl0, cupons: fmt.int, tkm: fmt.brl, pma: fmt.brl, ipa: fmt.n2, kg: (v) => fmt.kg(v) + ' kg' }; // CMP-VAL-01
    const d = (a, b, k) => TS.linhasVar(prev && b ? [a, b, pa.txt.replace('mesmo período do ', ''), pa.dica, pa.curto, FV[k]] : null, prevAno && k ? [a, prevAno[k], pi.ano.txt, pi.ano.dica, pi.ano.curto, FV[k]] : null);
    // redesenho: o "como está" num cartão-herói (faturamento, atendimentos e a projeção do mês) e os indicadores de venda
    // numa grade de apoio logo abaixo — os mesmos números de antes, cada um uma vez
    const proj = TS.periodoUmMes() && TS.dayToIso(state.f.de).slice(8) === '01'
      ? TS.heroiProjecao(ind.vt, null, TS.dayToIso(state.f.de).slice(0, 7), 'Projeção do faturamento', { base: 'loja', ate: state.f.ate, comparar: true }) : null;
    // 2ª passada (23/11/2026): os indicadores de apoio viram linhas dentro do herói (sem quadros soltos); cada linha leva
    // à parte da tela que detalha o número (TKM, PMA e IPA → por vendedor; chá → por tipo de chá)
    const irPara = (id) => () => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    root.append(TS.heroi([
      { rot: 'Faturamento', num: fmt.brl0(ind.vt), linhas: [d(ind.vt, prev?.vt, 'vt'), TS.contaDescontos(base)], dica: 'Faturamento da loja no período: o que os clientes pagaram (preço cheio − descontos), com o Espaço Gourmet e as vendas sem vendedor, sem taxas e sem itens a R$ 0,01 (a mesma conta do Início e do Resultado). Com um mês inteiro no filtro, compara com o mês anterior inteiro e o mesmo mês do ano anterior inteiro (a base do Resultado); nos outros períodos, com os mesmos dias da semana do ano anterior. Com o dia de hoje no período, o dia comparado conta só as vendas até a hora da última venda de hoje. Passe o mouse ou toque na comparação para ver o valor de antes, a diferença e as datas.' },
      { rot: 'Atendimentos (cupons)', num: fmt.int(ind.cupons), linhas: [d(ind.cupons, prev?.cupons, 'cupons')], dica: 'Cupons únicos no período: cada venda conta uma vez, mesmo com vários itens.' },
      // projeção: só quando o período começa no dia 1 e fica dentro de UM mês (o mês em andamento); período
      // personalizado que termina antes de hoje projeta a partir do fim do período, não do dia de hoje
      proj,
    ], { titulo: 'Como estão as vendas', cards: true, extra: apoioHeroi([
      { rot: 'Ticket médio (TKM)', num: fmt.brl(ind.tkm), vars: d(ind.tkm, prev?.tkm, 'tkm'), dica: TS.dicaDe?.('Ticket médio (TKM)') || 'Faturamento ÷ cupons', onclick: irPara('rs-vend') },
      { rot: 'Preço médio (PMA)', num: fmt.brl(ind.pma), vars: d(ind.pma, prev?.pma, 'pma'), dica: TS.dicaDe?.('Preço médio (PMA)') || 'Faturamento ÷ itens', onclick: irPara('rs-vend') },
      { rot: 'Itens por atendimento (IPA)', num: fmt.n2(ind.ipa), vars: d(ind.ipa, prev?.ipa, 'ipa'), dica: TS.dicaDe?.('Itens por atendimento (IPA)') || 'Itens ÷ cupons', onclick: irPara('rs-vend') },
      { rot: 'Chá vendido', num: fmt.kg(kgTotal) + ' kg', vars: d(kgTotal, prev?.kg, 'kg'), dica: TS.dicaDe?.('Chá vendido'), onclick: irPara('rs-tipos') },
      { rot: 'Espaço Gourmet', num: fmt.pct(R().pctEG(base)), vars: h('span', { class: 'muted' }, 'do faturamento'), dica: TS.dicaDe?.('Espaço Gourmet') },
    ]) }));

    const al = TS.cartaoAlertas && TS.cartaoAlertas();
    if (al) root.append(al);

    // ---- tabela por vendedor
    const porVend = TS.agrupar(base, (i) => db.vend[i]);
    const tipoCols = I.tipos.map(([n]) => n);
    const linhaVend = (idx, nome) => {
      const ii = TS.indicadores(idx);
      const r = { vendedor: nome, cupons: ii.cupons, tkm: ii.tkm, pma: ii.pma, ipa: ii.ipa, vt: ii.vt, kg: 0 };
      I.tipos.forEach(([n]) => (r['kg_' + n] = 0));
      for (const i of idx) {
        const c = db.cha[i] || 0;
        if (!c || !TS.contaFat(i)) continue;
        if (I.chaTotal.has(db.grupo[i])) r.kg += c;
        for (const [n, set] of I.tipos) if (set.has(db.grupo[i])) r['kg_' + n] += c;
      }
      return r;
    };
    const rowsV = [...porVend].map(([v, idx]) => linhaVend(idx, db.D.vendedor[v]));
    const totV = linhaVend(base, 'Total');
    const kgFmt = (v) => (v ? fmt.kg(v) : '—');
    // 2ª passada (23/11/2026): sem rolagem para o lado — os kg de cada tipo de chá ficam embaixo do total de chá, na mesma
    // célula (só os tipos que a pessoa vendeu, do maior para o menor), e a parte do faturamento embaixo do valor
    const fatCel = (v) => h('span', { class: 'vp2-cel' }, fmt.brl(v), totV.vt ? h('small', { class: 'muted' }, fmt.pct(v / totV.vt) + ' do total') : null);
    const chaCel = (v, r) => {
      const tipos = tipoCols.map((n) => [n, r['kg_' + n] || 0]).filter(([, k]) => k > 0).sort((a, b) => b[1] - a[1]);
      return h('span', { class: 'vp2-cel vp2-cha' }, kgFmt(v), tipos.length ? h('small', { class: 'muted' }, tipos.map(([n, k]) => `${n} ${fmt.kg(k)}`).join(' · ')) : null);
    };
    const tabVend = TS.table({
      cols: [
        { key: 'vendedor', label: 'Vendedor', align: 'l', sticky: true, wrap: true, title: 'Quem está como vendedor dos cupons na planilha de vendas do AppNext. Venda sem vendedor aparece numa linha própria.' },
        { key: 'vt', label: 'Faturamento', fmt: fatCel, title: 'Faturamento da pessoa no período e, embaixo, a parte dela no total da loja.' },
        { key: 'cupons', label: 'Cupons', fmt: fmt.int, title: 'Atendimentos: cupons únicos da pessoa no período.' },
        { key: 'tkm', label: 'TKM', fmt: fmt.brl, title: 'Ticket médio: faturamento ÷ cupons' },
        { key: 'pma', label: 'PMA', fmt: fmt.brl, title: 'Preço médio por item: faturamento ÷ itens' },
        { key: 'ipa', label: 'IPA', fmt: fmt.n2, title: 'Itens por atendimento: itens ÷ cupons' },
        { key: 'kg', label: 'Chá (kg) por tipo', align: 'l', wrap: true, fmt: chaCel, title: `Chá vendido em kg e, embaixo, quanto foi de cada tipo (${tipoCols.join(', ')}), do maior para o menor. Tipo sem venda não aparece.` },
      ],
      rows: rowsV, total: totV, sortKey: 'vt',
      // celular (LMOB-01): uma linha por pessoa — faturamento e a parte dela (barra); os indicadores e o chá embaixo; quem
      // não vendeu no período vira uma linha só no fim ("1 sem vendas no período")
      linhaMob: (r) => {
        if (!(r.vt > 0) && !(r.cupons > 0)) return null;
        const parte = totV.vt ? r.vt / totV.vt : 0;
        const tipos = tipoCols.map((n) => [n, r['kg_' + n] || 0]).filter(([, k]) => k > 0).sort((x, y) => y[1] - x[1]);
        return h('div', null,
          h('div', { class: 'lmob-l1' }, h('span', { class: 'lmob-nome' }, TS.msgWpp.nomeProprio(r.vendedor) || r.vendedor), h('span', { class: 'lmob-val' }, fmt.brl(r.vt), ' ', h('small', null, fmt.pct(parte, 0)))),
          h('div', { class: 'lmob-barra' }, h('i', { style: { width: Math.round(parte * 100) + '%' } })),
          h('div', { class: 'lmob-l2' }, h('span', null, `${fmt.int(r.cupons)} ${r.cupons === 1 ? 'cupom' : 'cupons'}`), h('span', null, `TKM ${fmt.brl(r.tkm)}`), h('span', null, `PMA ${fmt.brl(r.pma)}`), h('span', null, `IPA ${fmt.n2(r.ipa)}`)),
          r.kg ? h('div', { class: 'lmob-l2' }, h('span', null, `🍵 ${fmt.kg(r.kg)}${tipos.length ? ' · ' + tipos.map(([n, k]) => `${n} ${fmt.kg(k)}`).join(' · ') : ''}`)) : null);
      },
      totalMob: () => {
        const zeros = rowsV.filter((r) => !(r.vt > 0) && !(r.cupons > 0));
        return zeros.length ? h('div', { class: 'lmob-zero' }, `${zeros.length} sem vendas no período (${zeros.map((r) => TS.msgWpp.nomeProprio(r.vendedor) || r.vendedor).join(', ')})`) : null;
      },
    });
    const cardVend = TS.card('Desempenho por vendedor', 'Clique no título de uma coluna para ordenar', tabVend);
    cardVend.id = 'rs-vend';
    root.append(TS.section('Visão geral'), cardVend);

    // ---- dia da semana + produtos
    // total do período ou média por dia (total ÷ quantos daquele dia da semana tiveram venda no período)
    const modoSem = state.semModo === 'media' ? 'media' : 'total';
    const lojasIdx = TS.agrupar(base.filter((i) => db.D.grupoC[db.grupoC[i]] !== ''), (i) => db.loja[i]);
    const dsSemana = [...lojasIdx].map(([l, idx], k) => {
      const arr = new Array(7).fill(0);
      const dias = Array.from({ length: 7 }, () => new Set());
      for (const i of idx) { arr[db.wd[i]] += db.vt[i] || 0; dias[db.wd[i]].add(db.day[i]); }
      if (modoSem === 'media') for (let w = 0; w < 7; w++) arr[w] = dias[w].size ? arr[w] / dias[w].size : 0;
      return { label: db.D.loja[l], data: arr, borderColor: TS.color(k), backgroundColor: TS.alpha(TS.color(k), .12), fill: lojasIdx.size === 1, tension: .35, pointRadius: 4 };
    });
    if (dsSemana.length > 1) dsSemana.push(TS.dsMedia('Média das lojas', TS.mediaSeries(dsSemana.map((d) => d.data))));
    else if (dsSemana.length === 1) { const m = TS.mediaPontos(dsSemana[0].data); dsSemana.push(TS.dsMedia('Média dos dias', dsSemana[0].data.map(() => m), { tension: 0 })); }
    const chSemana = TS.chart({
      type: 'line', data: { labels: TS.DIAS_SEMANA, datasets: dsSemana },
      options: { plugins: { legend: { display: true }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmt.brl(c.raw)}` } } }, scales: { y: TS.axisBRL, x: TS.axisCat } },
    });

    // um número por fato (contas.js): sem taxa e sem item a R$ 0,01 (brinde/resgate), como o faturamento; Qtd como os itens do
    // PMA/IPA (consumível sem controle de estoque não conta); Kg só dos grupos de chá, como o "Chá vendido" do herói.
    // Antes o total dava 516 itens e 7,610 kg contra 513 e 7,360 do herói (NUM-02, contas.spec).
    const prodIdx = base.filter((i) => TS.contaFat(i));
    const porProd = TS.agrupar(prodIdx, (i) => db.prod[i]);
    const rowsP = [...porProd].map(([p, idx]) => {
      let q = 0, kg = 0, v = 0;
      for (const i of idx) { q += TS.qtdItem(i); kg += I.chaTotal.has(db.grupo[i]) ? db.cha[i] || 0 : 0; v += db.vt[i] || 0; }
      return { produto: db.D.produto[p], grp: (db.D.grupo && db.D.grupo[db.grupo[idx[0]]]) || '', qtd: q, kg, vt: v };
    });
    const tabProd = TS.table({
      cols: [
        TS.grupoProd.coluna({ key: 'produto', label: 'Produto', align: 'l', wrap: true, title: 'Produto vendido no período e, embaixo, o grupo dele no AppNext.' }, (r) => r.grp),
        { key: 'qtd', label: 'Qtd', fmt: fmt.int, title: 'Itens vendidos no período (a mesma conta dos itens do Resumo).' },
        { key: 'kg', label: 'Kg', fmt: kgFmt, title: 'Quilos de chá vendidos (só os grupos de chá; nos outros produtos fica em branco).' },
        { key: 'vt', label: 'Faturamento', fmt: fmt.brl, title: 'Valor vendido do produto no período, já com os descontos.' },
      ],
      rows: rowsP, sortKey: 'vt', maxHeight: '300px', search: 'Buscar produto ou grupo…', searchKeys: ['produto', 'grp'], cls: 't-compacta',
      total: { produto: 'Total', qtd: rowsP.reduce((s, r) => s + r.qtd, 0), kg: rowsP.reduce((s, r) => s + r.kg, 0), vt: rowsP.reduce((s, r) => s + r.vt, 0) },
    });
    root.append(h('div', { class: 'grid g-3-2 mt' },
      TS.cardWithTools('Faturamento por dia da semana', modoSem === 'media' ? 'Média por dia com venda no período (ex.: total das sextas ÷ número de sextas), por loja' : 'Soma do período, por loja',
        TS.seg([['Total', 'total'], ['Média por dia', 'media']], modoSem, (v) => { state.semModo = v; TS.render(); }), chSemana),
      TS.cardWithTools('Vendas por produto', 'Sem taxa de serviço/entrega nem itens a R$ 0,01 (brinde e resgate de pontos): os mesmos totais do topo', tabProd.searchBox, tabProd)));

    // ---- volume por produto
    const topBar = (rows, fmtVal, color, labelFmt) => { if (TS.ehCelular()) return TS.barrasMob(rows.map((r) => ({ nome: r.nome, v: r.v, rot: labelFmt(r.v) })), color === '#C9A227' ? 'gold' : null); const el = TS.chart({
      type: 'bar',
      data: { labels: rows.map((r) => r.nome), datasets: [{ data: rows.map((r) => r.v), backgroundColor: color, borderRadius: 4, maxBarThickness: 18 }] },
      options: {
        indexAxis: 'y', layout: { padding: { right: 90 } },
        plugins: { legend: { display: false }, valueLabels: { display: true, format: labelFmt }, tooltip: { callbacks: { label: (c) => fmtVal(c.raw) } } },
        scales: { x: { display: false, grid: { display: false } }, y: { grid: { display: false }, border: { display: false }, ticks: { autoSkip: false, font: { size: 12 } } } },
      },
    }); el.style.height = Math.max(120, rows.length * 28 + 30) + 'px'; return el; };
    const somaPor = (idx, valFn) => {
      const m = new Map();
      for (const i of idx) { const v = valFn(i); if (!v) continue; m.set(db.prod[i], (m.get(db.prod[i]) || 0) + v); }
      return [...m].map(([p, v]) => ({ nome: db.D.produto[p], v })).sort((a, b) => b.v - a.v);
    };
    const kgRows = somaPor(base.filter((i) => TS.contaFat(i) && I.catChaKg.has(db.cat[i])), (i) => db.cha[i] || 0);
    const kgTot = kgRows.reduce((s, r) => s + r.v, 0);
    const acRows = somaPor(base.filter((i) => I.grupoAcessQtd.has(db.grupo[i])), (i) => db.qtd[i] || 0);
    const acTot = acRows.reduce((s, r) => s + r.v, 0);
    const TOP = 12;
    root.append(TS.section('Volume por produto'), h('div', { class: 'grid g-2' },
      TS.card('Chá em kg', `Top ${TOP} de ${kgRows.length} chás · total ${fmt.kg(kgTot)} kg`,
        kgRows.length ? topBar(kgRows.slice(0, TOP), (v) => fmt.kg(v) + ' kg', '#2C5234', (v) => `${fmt.kg(v)} (${fmt.pct(v / kgTot)})`) : TS.empty()),
      TS.card('Acessórios e alimentação', `Top ${TOP} de ${acRows.length} itens · ${fmt.int(acTot)} unidades`,
        acRows.length ? topBar(acRows.slice(0, TOP), (v) => fmt.int(v) + ' un.', '#C9A227', (v) => `${fmt.int(v)} (${fmt.pct(v / acTot)})`) : TS.empty())));

    // ---- por tipo de chá
    // nenhum tipo marcado = todos os tipos; clicar no tipo já marcado desmarca
    const tipoAtual = I.tipos.some(([n]) => n === state.tipoCha) ? state.tipoCha : null;
    const alternar = (v) => { state.tipoCha = state.tipoCha === v ? null : v; TS.render(); };
    const resumoTipos = I.tipos.map(([n, set]) => [n, base.reduce((s, i) => s + (set.has(db.grupo[i]) && TS.contaFat(i) ? db.cha[i] || 0 : 0), 0)]);
    const set = tipoAtual ? I.tipos.find(([n]) => n === tipoAtual)[1] : new Set(I.tipos.flatMap(([, st]) => [...st]));
    const rowsT = somaPor(base.filter((i) => set.has(db.grupo[i]) && TS.contaFat(i)), (i) => db.cha[i] || 0);
    const totT = rowsT.reduce((s, r) => s + r.v, 0);
    const totTipos = resumoTipos.reduce((s, [, v]) => s + v, 0);
    const tiposChart = TS.chart({
      type: 'bar',
      data: { labels: resumoTipos.map(([n]) => n), datasets: [{ data: resumoTipos.map(([, v]) => v), backgroundColor: resumoTipos.map(([n]) => (n === tipoAtual ? '#C9A227' : '#7FA37A')), borderRadius: 6 }] },
      options: {
        plugins: { legend: { display: false }, valueLabels: { display: true, format: (v) => (v ? fmt.pct(totTipos ? v / totTipos : null, 0) : "") },
          tooltip: { callbacks: { label: (c) => `${fmt.kg(c.raw)} kg · ${fmt.pct(totTipos ? c.raw / totTipos : null)} do total de chá (${fmt.kg(totTipos)} kg)` } } },
        scales: { y: { ...TS.axisNum((v) => fmt.kg(v).replace(/0+$/, '').replace(/,$/, '')), title: { display: true, text: 'kg' } }, x: TS.axisCat },
        onClick: (_e, els) => { if (els.length) alternar(resumoTipos[els[0].index][0]); },
      },
    }, 'short');
    const secTipos = TS.section('Vendas por tipo de chá');
    secTipos.id = 'rs-tipos';
    root.append(secTipos,
      h('div', { class: 'grid g-2-1' },
        TS.cardWithTools(tipoAtual ? `Chá ${tipoAtual}` : 'Chás de todos os tipos', `${rowsT.length ? `${rowsT.length} produtos · ${fmt.kg(totT)} kg · ` : ''}${tipoAtual ? 'clique de novo no tipo para ver todos' : 'clique num tipo para filtrar'}`,
          TS.seg(I.tipos.map(([n]) => [n, n]), tipoAtual, alternar),
          rowsT.length ? topBar(rowsT.slice(0, 15), (v) => fmt.kg(v) + ' kg', '#2C5234', (v) => `${fmt.kg(v)} (${fmt.pct(v / totT)})`) : TS.empty()),
        TS.card('Kg por tipo', 'Kg e % do total de chá · clique numa barra para ver os produtos (de novo para desmarcar)', tiposChart)));
  };

  // ======================= COMPARATIVOS =======================
  TS.pages.comparativos = function (root) {
    const db = TS.db, I = R().ids;
    const base = TS.filtrar({ usarTamanho: true });
    root.append(cabecalho('Comparativos', 'Evolução mês a mês, ano contra ano e por vendedor'));
    if (!base.length) { root.append(TS.card(null, null, TS.empty())); return; }

    // ---- dados do ano anterior para o YoY
    const f = state.f;
    const de = f.de ?? db.minDay, ate = f.ate ?? db.maxDay;
    // "vs. ano anterior" dos quadros = os mesmos dias da semana, 364 dias antes (a mesma conta do Resumo);
    // a tabela "Evolução mensal" continua comparando mês com o mesmo mês do calendário
    // sem data de início ("Tudo" ou só o mês) não existe "mesmo período do ano anterior": não compara
    // mês inteiro no filtro: o mesmo mês do ano anterior inteiro e o mês anterior inteiro (CMP-MES-01, TS.periodosIguais)
    const pi = f.de != null ? TS.periodosIguais(de, f.ate) : null;
    const prevIdx = pi ? TS.filtrar({ usarTamanho: true, de: pi.ano.de, ate: pi.ano.ate }) : [];
    const pctEG = R().pctEG(base);
    const indAll = TS.indicadores(base);
    // hoje em andamento: o dia comparado com hoje só até a hora da última venda de hoje (CMP-HORA-01); o Histórico
    // (média do ano anterior) continua com prevIdx inteiro
    const corte = pi ? TS.corteHoje(base) : null, dCorte = TS.dicaCorte(corte);
    if (dCorte) for (const x of [pi.ano, pi.mes]) x.dica = [x.dica, dCorte].filter(Boolean).join(' · ');
    const prevCmp = pi ? TS.ateCorte(prevIdx, pi.ano.ate, corte) : prevIdx;
    const indPrev = prevCmp.length ? TS.indicadores(prevCmp) : null;
    // mês anterior: o mesmo número de dias, terminando no mesmo dia do mês anterior (CMP-DIAS-01; a mesma conta do Resumo com "Mês atual")
    const mesIdx = pi ? TS.ateCorte(TS.filtrar({ usarTamanho: true, de: pi.mes.de, ate: pi.mes.ate }), pi.mes.ate, corte) : [];
    const indMes = mesIdx.length ? TS.indicadores(mesIdx) : null;
    const FVc = { vt: fmt.brl0, cupons: fmt.int, tkm: fmt.brl, pma: fmt.brl, ipa: fmt.n2 }; // CMP-VAL-01
    const vars = (k) => TS.linhasVar(indPrev ? [indAll[k], indPrev[k], pi.ano.txt, pi.ano.dica, pi.ano.curto, FVc[k]] : null, indMes ? [indAll[k], indMes[k], pi.mes.txt, pi.mes.dica, pi.mes.curto, FVc[k]] : null) || 'sem dados para comparar';
    // redesenho: herói com faturamento, atendimentos e a divisão Espaço Gourmet × loja; os indicadores de venda abaixo
    root.append(TS.heroi([
      { rot: 'Faturamento', num: fmt.brl0(indAll.vt), linhas: [vars('vt')], dica: 'Faturamento do período. Com um mês inteiro no filtro, comparado com o mesmo mês do ano anterior inteiro e com o mês anterior inteiro (a base do Resultado); nos outros períodos, com os mesmos dias da semana do ano anterior (364 dias antes) e com o mesmo número de dias do mês anterior, terminando no mesmo dia (ou no último dia do mês anterior, se ele for menor). Com o dia de hoje no período, o dia comparado conta só as vendas até a hora da última venda de hoje. Passe o mouse ou toque na comparação para ver o valor de antes, a diferença e as datas.' },
      { rot: 'Cupons', num: fmt.int(indAll.cupons), linhas: [vars('cupons')], dica: 'Atendimentos (cupons únicos) no período, com as mesmas comparações do faturamento.' },
      { rot: 'Espaço Gourmet', num: fmt.pct(pctEG), linhas: ['do faturamento', `Loja (sem EG): ${fmt.pct(pctEG == null ? null : 1 - pctEG)}`], dica: 'Quanto do faturamento veio do Espaço Gourmet e quanto da loja (chás, acessórios e o resto).' },
    ], { titulo: 'Período escolhido', cards: true, extra: apoioHeroi([ // 2ª passada: TKM, PMA e IPA como linhas do herói (levam à evolução mensal)
      { rot: 'TKM', num: fmt.brl(indAll.tkm), vars: vars('tkm'), dica: 'Ticket médio: faturamento ÷ cupons', onclick: () => document.getElementById('cp-evol')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
      { rot: 'PMA', num: fmt.brl(indAll.pma), vars: vars('pma'), dica: 'Preço médio por item: faturamento ÷ itens', onclick: () => document.getElementById('cp-evol')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
      { rot: 'IPA', num: fmt.n2(indAll.ipa), vars: vars('ipa'), dica: 'Itens por atendimento: itens ÷ cupons', onclick: () => document.getElementById('cp-evol')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
    ]) }));

    // ---- evolução mensal em árvore: Mês → Ano → Vendedor (variação contra o mesmo mês do ano anterior)
    // média da franquia (anônima, todas as lojas): só para quem não é vendedora, com uma loja escolhida
    const B0 = TS.baldes(f.de, f.ate);
    const fr = (() => {
      if (TS.eu?.perfil === 'vendedor' || !state.loja || state.loja === 'todas' || TS.demo) return null;
      const a = de, b = Math.min(ate, db.maxDay), chave = `${state.loja}|${a}|${b}|${B0.tipo}`;
      if (TS._redeComp && TS._redeComp.chave === chave) return TS._redeComp.r;
      if (TS._redeCompPedido !== chave) {
        TS._redeCompPedido = chave;
        fetch(TS.api(`rede/comparativos?loja=${encodeURIComponent(state.loja)}&de=${a}&ate=${b}&tipo=${B0.tipo}`), { credentials: 'same-origin' }).then((r) => r.json()).then((r) => {
          TS._redeComp = { chave, r: r.erro ? null : r };
          if (state.page === 'comparativos' && TS._redeCompPedido === chave) TS.render();
        }).catch(() => { TS._redeComp = { chave, r: null }; });
      }
      return null;
    })();
    const temFr = !!(fr && !fr.minimo);
    const FR = 'Média da franquia';
    const dsFr = (data) => TS.dsMedia(FR, data, { borderColor: '#6B3FA0', backgroundColor: '#6B3FA0', borderDash: [2, 3], borderWidth: 2.5 });
    const prevAll = TS.filtrar({ usarTamanho: true, ignorar: ['datas'] });
    const porMesAll = TS.agrupar(prevAll, (i) => db.ym[i]);
    const tabM = arvoreMensal(base, porMesAll, { de, ate: Math.min(ate, db.maxDay) });
    // ---- mix por vendedor
    const porVend = [...TS.agrupar(base.filter((i) => !I.excluiComparativos.has(db.vend[i])), (i) => db.vend[i])].map(([v, idx]) => ({ nome: db.D.vendedor[v], ...R().mixPct(idx), vt: TS.soma(idx, 'vt') })).filter((r) => r.arom != null).sort((a, b) => b.vt - a.vt);
    const mixLoja = R().mixPct(base);
    if (porVend.length > 1 && mixLoja.arom != null) porVend.push({ nome: 'Média da loja', ...mixLoja, media: true });
    if (temFr && fr.mix) porVend.push({ nome: FR, ...fr.mix, media: true, franquia: true });
    const corMix = (cor) => porVend.map((r) => (r.franquia ? TS.alpha(cor, .28) : r.media ? TS.alpha(cor, .5) : cor));
    const mixChart = TS.chart({
      type: 'bar',
      data: {
        labels: porVend.map((r) => r.nome),
        datasets: [
          { label: 'Chá aromatizado', data: porVend.map((r) => r.arom), backgroundColor: corMix('#2C5234') },
          { label: 'Chá puro', data: porVend.map((r) => r.puro), backgroundColor: corMix('#7FA37A') },
          { label: 'Acessórios', data: porVend.map((r) => r.acess), backgroundColor: corMix('#C9A227') },
        ],
      },
      options: {
        indexAxis: 'y',
        plugins: { legend: { position: 'top', labels: { generateLabels: (ch) => ch.data.datasets.map((d, i) => ({ text: d.label, fillStyle: d.backgroundColor[0], strokeStyle: d.backgroundColor[0], lineWidth: 0, datasetIndex: i, hidden: !ch.isDatasetVisible(i) })) } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmt.pct(c.raw)}` } } },
        scales: { x: { stacked: true, max: 1, ticks: { callback: (v) => fmt.pct(v, 0) }, grid: { color: '#EEE9DF' } }, y: { stacked: true, grid: { display: false } } },
      },
    });
    // EVO-DIA-01 (mockup aprovado pelo dono em 10/12/2026): "Acumulado | Dia a dia" no cabeçalho do cartão
    const modoEvo = state.evoModo === 'dia' ? 'dia' : 'acum';
    const segEvo = TS.seg([['Acumulado', 'acum', 'Um mês por linha, com os anos e os vendedores ao abrir (a soma do período)'], ['Dia a dia', 'dia', 'Um dia do período por linha, o mais recente em cima, com o % da meta do dia e a comparação com o mesmo dia da semana do ano anterior']],
      modoEvo, (v) => { state.evoModo = v; TS.render(); });
    segEvo.classList.add('evo-modo');
    const subEvo = modoEvo === 'dia'
      ? `Um dia por linha (dias do período dos filtros) · ${TS.ehCelular() ? 'toque no dia para ver os indicadores e as vendedoras' : 'clique em + para ver os vendedores'} · variação contra o mesmo dia da semana do ano anterior`
      : TS.ehCelular() ? 'Toque no mês para ver os indicadores e as vendedoras · variação contra o mesmo mês do ano anterior (mês incompleto: mesmos dias) · a barrinha é o % da meta' : `Clique em + no mês para ver os anos e no ano para ver ${new Set(base.map((i) => db.loja[i])).size > 1 ? 'as lojas e, na loja, os vendedores' : 'os vendedores'} · variação contra o mesmo mês do ano anterior (mês incompleto: mesmos dias)`;
    root.append(h('div', { class: 'mt', id: 'cp-evol' },
      TS.cardWithTools('Evolução mensal', subEvo,
        h('div', { class: 'table-tools evo-tools' }, segEvo, tabM.tools), tabM)));
    root.append(h('div', { class: 'mt' }, TS.card('Mix de vendas por vendedor', `% do faturamento de chás e acessórios · no fim: média da loja${temFr && fr.mix ? ' e da franquia' : ''}`, mixChart)));

    // ---- histórico de faturamento por loja
    // agrupado pelo período do filtro: semana/mês atual = por dia; até ~6 meses = por semana; ano ou mais = por mês
    const B = TS.baldes(f.de, f.ate);
    const meses = B.chaves;
    const porLoja = TS.agrupar(base.filter((i) => db.D.grupoC[db.grupoC[i]] !== ''), (i) => db.loja[i]);
    // a linha de cada loja é o faturamento oficial (só linhas TS.contaFat: sem taxas e sem itens a R$ 0,01), o mesmo do herói
    // e da "Média da franquia" (HIST-FAT-01)
    const dsLoja = [...porLoja].map(([l, idx], k) => {
      const m = new Map(); for (const i of idx) { if (!TS.contaFat(i)) continue; const kk = B.chave(db.day[i]); m.set(kk, (m.get(kk) || 0) + (db.vt[i] || 0)); }
      return { label: db.D.loja[l], data: meses.map((x) => m.get(x) ?? null), borderColor: TS.color(k), backgroundColor: TS.alpha(TS.color(k), .12), fill: porLoja.size === 1, tension: .3, pointRadius: 3 };
    });
    if (dsLoja.length > 1) dsLoja.push(TS.dsMedia('Média das lojas', TS.mediaSeries(dsLoja.map((d) => d.data))));
    else if (dsLoja.length === 1) { const m = TS.mediaPontos(dsLoja[0].data); dsLoja.push(TS.dsMedia({ dia: 'Média diária', semana: 'Média semanal', mes: 'Média mensal' }[B.tipo], dsLoja[0].data.map(() => m), { tension: 0 })); }
    if (temFr && dsLoja.length) dsLoja.push(dsFr(meses.map((k) => fr.hist[String(k)] ?? null)));
    // CMP-ANOANT-01 (pedido do dono, 02/12/2026): a média do mesmo período do ano anterior (TS.periodosIguais: 364 dias antes,
    // ou o mesmo mês inteiro), uma linha reta por loja; sem venda lá, a linha não aparece e o subtítulo avisa
    const datasAnt = pi ? `${fmt.date(TS.dayToIso(pi.ano.de))} a ${fmt.date(TS.dayToIso(pi.ano.ate))}` : '';
    const prevFat = prevIdx.filter((i) => db.D.grupoC[db.grupoC[i]] !== '');
    const porLojaAnt = TS.agrupar(prevFat, (i) => db.loja[i]);
    let antLoja = 0;
    [...porLoja.keys()].forEach((l, k) => {
      const idx = porLojaAnt.get(l);
      if (!idx) return;
      const m = new Map(); for (const i of idx) { if (!TS.contaFat(i)) continue; const kk = B.chave(db.day[i]); m.set(kk, (m.get(kk) || 0) + (db.vt[i] || 0)); }
      const med = TS.mediaPontos([...m.values()]);
      if (med == null) return;
      antLoja++;
      dsLoja.push(TS.dsAnoAnterior(porLoja.size > 1 ? `${db.D.loja[l]} · ano anterior` : `${{ dia: 'Média diária', semana: 'Média semanal', mes: 'Média mensal' }[B.tipo]} do ano anterior`, meses.map(() => med), porLoja.size > 1 ? TS.color(k) : null));
    });
    const subAnt = pi ? (antLoja ? ` · ${TS.DS_ANO_ANT} = média do ano anterior (${datasAnt})` : ' · sem dados do ano anterior para comparar') : '';
    // HIST-CUSTO-01 (mockups aprovados pelo dono em 10/12/2026): "Faturamento | Custo | Os dois" — custo e os dois só para quem
    // vê custo, com uma loja escolhida (o custo vem do estoque da loja, TS.custosLoja); a conta é TS.custoVendas (custovendas.js)
    const podeCustoH = !!(TS.eu && TS.eu.pode && (TS.eu.pode.configurar || TS.eu.pode.custos)) && TS.eu.perfil !== 'vendedor' && !!state.loja && state.loja !== 'todas';
    const modoH = podeCustoH && ['custo', 'dois'].includes(state.histModo) ? state.histModo : 'fat';
    const segH = podeCustoH ? TS.seg([
      ['Faturamento', 'fat', 'O faturamento por período e loja, com as médias'],
      ['CMV', 'custo', 'CMV (custo das mercadorias vendidas): o custo dos produtos que saíram nas vendas, pelo custo do dia da venda, com a média, o ano anterior e o markup'],
      ['Os dois', 'dois', 'Faturamento e CMV na mesma barra: o que sobra entre os dois é o lucro bruto antes das despesas'],
    ], modoH, (v) => { state.histModo = v; TS.render(); }) : null;
    if (segH) segH.classList.add('hist-modo');
    const porX = B.porX[0].toUpperCase() + B.porX.slice(1);
    let cardH;
    if (modoH === 'fat') {
      cardH = TS.cardWithTools('Histórico de faturamento', `${porX} e loja · tracejado = média${temFr ? ' · pontilhado = média da franquia (por loja)' : ''}${subAnt} · acompanha o período do filtro`, segH, TS.chart({
        type: 'line', data: { labels: meses.map(B.rotulo), datasets: dsLoja },
        options: { plugins: { legend: { display: true }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmt.brl(c.raw)}` } } }, scales: { y: TS.axisBRL, x: TS.axisCat } },
      }));
    } else {
      const titH = modoH === 'dois' ? 'Faturamento e CMV' : 'Histórico do CMV';
      const mot = TS._histMotor && TS._histMotor.loja === state.loja && TS._histMotor.db === TS.db ? TS._histMotor : null;
      if (!mot) {
        const loja = state.loja, dbRef = TS.db;
        const pronto = (M) => { TS._histMotor = { loja, db: dbRef, M }; if (state.page === 'comparativos' && state.loja === loja) TS.render(); };
        TS.custosLoja().then(pronto).catch(() => pronto(null));
        cardH = TS.cardWithTools(titH, 'CMV: custo dos produtos que saíram nas vendas', segH, h('div', { class: 'muted hist-carregando' }, 'Calculando o CMV…'));
      } else if (!mot.M) {
        cardH = TS.cardWithTools(titH, 'CMV: custo dos produtos que saíram nas vendas', segH, h('div', { class: 'notice' }, 'Ainda não há o estoque desta loja no painel: sem ele não dá para achar o CMV.'));
      } else cardH = cartaoCustoH(mot.M, modoH, titH);
    }
    root.append(h('div', { class: 'mt', id: 'cp-hist' }, cardH));

    function cartaoCustoH(M, modo, tit) {
      const CV = (idxs) => TS.custoVendas.calcular({
        idx: idxs, chave: (i) => B.chave(db.day[i]), vt: (i) => db.vt[i] || 0, custo: (i) => M.custo(i), conta: (i) => TS.contaFat(i),
        centavo: (i) => TS.contas.ehCentavo(db.vu[i]) && !I.taxaServico.has(db.desc[i]),
        nome: (i) => db.D.descricao[db.desc[i]], qtd: (i) => TS.qtdItem(i), dia: (i) => db.day[i],
      });
      const r = CV(base), rp = prevIdx.length ? CV(prevIdx) : null;
      const bal = (k) => r.baldes.get(k) || null;
      const tot = meses.map((k) => (bal(k) && bal(k).fat ? bal(k).total : null));
      const fatS = meses.map((k) => (bal(k) ? bal(k).fat : null));
      const temEst = r.tot.est > 0.005;
      const VERDE = '#2C5234', CLARO = '#CFE0CB', VERM = '#B5452B';
      const pctTxt = (x) => (x == null ? '—' : fmt.pct(x));
      const difPP = rp && rp.tot.pct != null && r.tot.pct != null ? (r.tot.pct - rp.tot.pct) * 100 : null;
      const mkNum = (t) => (t && t.total > 0.005 ? t.fat / t.total : null);
      const mkTxt = (t) => { const m = mkNum(t); return m == null ? '—' : `${m.toFixed(2).replace('.', ',')}×`; };
      const difMk = rp && mkNum(rp.tot) != null && mkNum(r.tot) != null ? mkNum(r.tot) - mkNum(rp.tot) : null;
      const datasAntTxt = pi ? `${fmt.date(TS.dayToIso(pi.ano.de))} a ${fmt.date(TS.dayToIso(pi.ano.ate))}` : '';
      const item = (rot, val, extra, attrs) => h('span', { class: 'hist-r', ...(attrs || {}) }, h('span', null, rot), h('b', null, val, extra || null));
      const dicaH = TS.dica(`CMV (custo das mercadorias vendidas) = o que saiu do estoque nas vendas, a preço de custo: nos meses passados, o custo de cada produto no dia da venda (notas de compra e histórico de custos); no mês em andamento, o custo de hoje do AppNext — a mesma conta do Resultado e da Rentabilidade.\n\nPrêmios e brindes que saíram a R$ 0,01 entram no custo (saíram do estoque), como no Resultado.\n\nVenda de produto com custo R$ 0,00 no AppNext entra pelo mesmo % de custo das outras vendas do ${B.tipo === 'mes' ? 'mês' : B.tipo === 'semana' ? 'semana' : 'dia'} (estimado).\n\nMarkup = faturamento ÷ CMV: quantas vezes o custo a loja vendeu (2,50× = cada R$ 1,00 de custo virou R$ 2,50 de venda). É o mesmo número que o % ao contrário: CMV de 40% = markup 2,50×.\n\nEste CMV é o das vendas. No Resultado, o mês fechado com as fotos do estoque usa o CMV pelo estoque, que inclui também as perdas e acertos — por isso os dois podem diferir.${rp ? `\n\nAno anterior (${datasAntTxt}): CMV ${fmt.brl(rp.tot.total)}, ${pctTxt(rp.tot.pct)} do faturamento, markup ${mkTxt(rp.tot)}.` : ''}`);
      const resumo = h('div', { class: 'hist-resumo' },
        modo === 'dois' ? item('Faturamento', fmt.brl(r.tot.fat)) : null,
        item(modo === 'dois' ? 'CMV' : 'CMV no período', fmt.brl(r.tot.total), null, { 'data-custo-total': String(Math.round(r.tot.total * 100) / 100) }),
        item(modo === 'dois' ? 'CMV / faturamento' : '% do faturamento', pctTxt(r.tot.pct),
          difPP != null ? h('span', { class: `hist-pp ${difPP > 0 ? 'neg' : difPP < 0 ? 'pos' : 'muted'}`, title: `No ano anterior (${datasAntTxt}): ${pctTxt(rp.tot.pct)}` }, ` ${difPP > 0 ? '▲' : difPP < 0 ? '▼' : ''} ${fmt.n1(Math.abs(difPP))} p.p.${TS.ehCelular() ? '' : ' vs. ano anterior'}`) : null),
        item('Markup', mkTxt(r.tot), difMk != null && Math.abs(difMk) >= 0.005 ? h('span', { class: `hist-pp ${difMk > 0 ? 'pos' : 'neg'}`, title: `No ano anterior (${datasAntTxt}): ${mkTxt(rp.tot)}` }, ` ${difMk > 0 ? '▲' : '▼'} ${fmt.n2(Math.abs(difMk))}${TS.ehCelular() ? '' : ' vs. ano anterior'}`) : null, { 'data-markup': mkNum(r.tot) == null ? '' : String(Math.round(mkNum(r.tot) * 100) / 100), title: 'Faturamento ÷ CMV' }),
        modo === 'custo' && r.tot.semV > 0 ? item('Sem custo cadastrado', fmt.brl(r.tot.semV), h('span', { class: 'hist-pp muted' }, `${TS.ehCelular() ? '' : ' de venda'} (${pctTxt(r.tot.fat ? r.tot.semV / r.tot.fat : null)})`)) : null);
      resumo.firstChild.firstChild.append(dicaH); // o ⓘ com a conta fica no primeiro rótulo
      // a dica de cada ponto: custo, %, a parte estimada e o faturamento
      const linhasDica = (k) => {
        const b = bal(k); if (!b) return [];
        const l = [];
        if (modo === 'custo') l.push(`Faturamento: ${fmt.brl(b.fat)}`);
        l.push(`Markup: ${mkTxt(b)}`);
        if (modo === 'dois') l.push(`Sobra: ${fmt.brl(b.fat - b.total)}`);
        if (b.est > 0.005) l.push(`Custo estimado (vendas sem custo): ${fmt.brl(b.est)} de ${fmt.brl(b.semV)} de venda`);
        if (b.premios > 0.005) l.push(`Prêmios e brindes a R$ 0,01: ${fmt.brl(b.premios)}`);
        return l;
      };
      // no celular, as datas na horizontal e menos rótulos (como no mockup)
      const eixoX = TS.ehCelular() ? { ...TS.axisCat, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 5 } } : TS.axisCat;
      let grafico;
      if (modo === 'custo') {
        const ds = [{ label: 'CMV', data: tot, borderColor: VERDE, backgroundColor: TS.alpha(VERDE, .12), fill: false, tension: .2, pointRadius: 3, spanGaps: false }];
        if (temEst) ds.push({ label: 'Parte estimada (vendas sem custo)', _est: true, data: meses.map((k) => (bal(k) && bal(k).fat ? bal(k).total - bal(k).est : null)), borderWidth: 0, pointRadius: 0, pointHoverRadius: 0, fill: '-1', backgroundColor: TS.alpha(VERM, .25), tension: .2 });
        const med = TS.mediaPontos(tot);
        if (med != null) ds.push(TS.dsMedia({ dia: 'Média diária', semana: 'Média semanal', mes: 'Média mensal' }[B.tipo], tot.map(() => med), { tension: 0 }));
        if (rp) {
          const medAnt = TS.mediaPontos([...rp.baldes.values()].filter((b) => b.fat).map((b) => b.total));
          if (medAnt != null) ds.push(TS.dsAnoAnterior(`${{ dia: 'Média diária', semana: 'Média semanal', mes: 'Média mensal' }[B.tipo]} do ano anterior`, tot.map(() => medAnt)));
        }
        grafico = TS.chart({
          type: 'line', data: { labels: meses.map(B.rotulo), datasets: ds }, ariaLabel: 'Gráfico do CMV por período',
          options: { interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: true }, tooltip: { filter: (it) => !it.dataset._est, callbacks: {
            label: (c) => (c.datasetIndex === 0 ? `CMV: ${fmt.brl(c.raw)} (${pctTxt(bal(meses[c.dataIndex]) && bal(meses[c.dataIndex]).pct)} do faturamento)` : `${c.dataset.label}: ${fmt.brl(c.raw)}`),
            afterBody: (its) => linhasDica(meses[its[0].dataIndex]),
          } } }, scales: { y: { ...TS.axisBRL, beginAtZero: true }, x: eixoX } },
        });
      } else {
        const celular = TS.ehCelular();
        const pctTopo = { id: 'pctTopo', afterDatasetsDraw(ch) {
          if (celular) return;
          const meta = ch.getDatasetMeta(1); if (!meta || meta.hidden) return;
          const ctx = ch.ctx; ctx.save(); ctx.font = '600 11px system-ui, sans-serif'; ctx.fillStyle = '#24302A'; ctx.textAlign = 'center';
          meta.data.forEach((el, k) => { const b = bal(meses[k]); if (b && b.fat > 0 && b.pct != null) ctx.fillText(fmt.pct(b.pct, 0), el.x, el.y - 5); });
          ctx.restore();
        } };
        grafico = TS.chart({
          type: 'bar', ariaLabel: 'Gráfico de faturamento e CMV por período',
          data: { labels: meses.map(B.rotulo), datasets: [
            { label: 'CMV', data: tot, backgroundColor: VERDE, grouped: false, barPercentage: .42, categoryPercentage: .85, order: 1, borderRadius: 3 },
            { label: 'Faturamento', data: fatS, backgroundColor: CLARO, grouped: false, barPercentage: .7, categoryPercentage: .85, order: 2, borderRadius: 4 },
          ] },
          plugins: [pctTopo],
          options: { layout: { padding: { top: 16 } }, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: true }, tooltip: { callbacks: {
            label: (c) => (c.datasetIndex === 0 ? `CMV: ${fmt.brl(c.raw)} · ${pctTxt(bal(meses[c.dataIndex]) && bal(meses[c.dataIndex]).pct)}` : `Faturamento: ${fmt.brl(c.raw)}`),
            afterBody: (its) => linhasDica(meses[its[0].dataIndex]),
          } } }, scales: { y: { ...TS.axisBRL, beginAtZero: true }, x: eixoX } },
        });
      }
      // produtos com custo R$ 0,00: o aviso com a lista (para corrigir o custo no AppNext)
      let aviso = null;
      if (r.semCusto.length) {
        const n = r.semCusto.length;
        const linhas = r.semCusto.slice(0, 30).map((x) => {
          const cod = db.D.cod ? String(db.D.cod[db.cod[x.idx]] ?? '') : '';
          const grp = TS.grupoProd && TS.grupoProd.texto ? TS.grupoProd.texto(cod, x.nome, false) : '';
          return h('div', { class: 'hist-sc-l' },
            h('span', null, h('b', null, x.nome), h('small', null, [grp, `${fmt.int(x.qtd)} ${x.qtd === 1 ? 'vendido' : 'vendidos'}`, `última venda ${fmt.date(TS.dayToIso(x.ultimo)).slice(0, 5)}`].filter(Boolean).join(' · '))),
            h('span', { class: 'hist-sc-v' }, fmt.brl(x.venda), h('small', null, 'de venda · custo R$ 0,00')));
        });
        aviso = h('details', { class: 'notice warn hist-semcusto' },
          h('summary', null, h('b', null, `${n} ${n === 1 ? 'produto vendeu' : 'produtos venderam'} sem custo cadastrado no AppNext`),
            ` (${fmt.brl(r.tot.semV)} de venda, ${pctTxt(r.tot.fat ? r.tot.semV / r.tot.fat : null)} do faturamento). Entram no CMV pelo mesmo % das outras vendas: ${fmt.brl(r.tot.est)} estimados, a mesma regra do Resultado. `,
            h('span', { class: 'link-btn' }, `Ver ${n === 1 ? 'o produto' : `os ${n} produtos`} ›`)),
          h('div', { class: 'hist-sc' }, ...linhas, n > 30 ? h('small', { class: 'muted' }, `… e mais ${n - 30}`) : null));
      }
      const sub = modo === 'dois'
        ? `${porX} · barra clara = faturamento, barra escura = CMV (custo dos produtos vendidos) · % em cima = CMV ÷ faturamento · o que sobra entre as duas é o lucro bruto antes das despesas`
        : `${porX} · CMV = custo dos produtos que saíram nas vendas, pelo custo do dia da venda · tracejado = média${rp ? ` · dourado = média do ano anterior (${datasAntTxt})` : ''}`;
      return TS.cardWithTools(tit, sub, segH, h('div', { class: 'hist-custo', 'data-modo': modo }, resumo, grafico, aviso));
    }


    // ---- indicadores mensais por vendedor
    const met = state.compMetrica || 'tkm';
    const TAMS = [50, 100, 250, 500, 1000];
    const rotTam = (t) => (t >= 1000 ? `${t / 1000} kg` : `${t}g`);
    const METRICAS = [['TKM', 'tkm'], ['Atendimentos', 'cupons'], ['PMA', 'pma'], ['IPA', 'ipa'], ...TAMS.map((t) => [`Pacotes ${rotTam(t)}`, 'p' + t])];
    const baseV = base.filter((i) => !I.excluiComparativos.has(db.vend[i]));
    const porV = TS.agrupar(baseV, (i) => db.vend[i]);
    const valMes = (idx) => {
      if (/^p\d+$/.test(met)) {
        const alvo = +met.slice(1);
        return idx.reduce((s, i) => s + (db.so[i] === alvo && I.catChaKg.has(db.cat[i]) ? db.qtd[i] || 0 : 0), 0) || null;
      }
      return TS.indicadores(idx)[met];
    };
    const fmtMet = met === 'tkm' || met === 'pma' ? fmt.brl : met === 'ipa' ? fmt.n2 : fmt.int;
    const dsV = [...porV].sort((a, b) => b[1].length - a[1].length).map(([v, idx], k) => {
      const pm = TS.agrupar(idx, (i) => B.chave(db.day[i]));
      return { label: db.D.vendedor[v], data: meses.map((m) => (pm.get(m) ? valMes(pm.get(m)) : null)), borderColor: TS.color(k), backgroundColor: TS.color(k), tension: .3, cubicInterpolationMode: 'monotone', pointRadius: 3, spanGaps: true };
    });
    // média da loja: TKM/PMA/IPA da loja inteira no mês; contagens = média por vendedor que vendeu no mês
    const porMesV = TS.agrupar(baseV, (i) => B.chave(db.day[i]));
    const contagem = met === 'cupons' || /^p\d+$/.test(met);
    const mediaLoja = contagem ? TS.mediaSeries(dsV.map((d) => d.data)) : meses.map((m) => (porMesV.get(m) ? TS.indicadores(porMesV.get(m))[met] : null));
    if (dsV.length) dsV.push(TS.dsMedia('Média da loja', mediaLoja));
    if (temFr && dsV.length) dsV.push(dsFr(meses.map((k) => (fr.met[String(k)] || {})[met] ?? null)));
    // CMP-ANOANT-01: a média da loja no mesmo período do ano anterior (a equipe muda de um ano para o outro: da loja, não de cada um)
    const prevV = prevIdx.filter((i) => !I.excluiComparativos.has(db.vend[i]));
    let medAntV = null;
    if (prevV.length) {
      const porB = TS.agrupar(prevV, (i) => B.chave(db.day[i]));
      medAntV = contagem
        ? TS.mediaPontos([...porB.values()].map((idx) => TS.mediaPontos([...TS.agrupar(idx, (i) => db.vend[i]).values()].map(valMes))))
        : TS.indicadores(prevV)[met];
    }
    if (dsV.length && medAntV != null && Number.isFinite(medAntV)) dsV.push(TS.dsAnoAnterior('Média da loja no ano anterior', meses.map(() => medAntV)));
    const subAntV = pi ? (medAntV != null ? ` ${TS.DS_ANO_ANT[0].toUpperCase() + TS.DS_ANO_ANT.slice(1)} = média da loja no ano anterior${contagem ? ' (por vendedor)' : ''} (${datasAnt}).` : ' Sem dados do ano anterior para comparar.') : '';
    root.append(TS.section('Indicadores por vendedor'), TS.cardWithTools(`${B.nome} por vendedor`, `${/^p\d+$/.test(met) ? 'Pacotes de chá vendidos (unidades). ' : ''}Tracejado = média da loja${contagem ? ' (por vendedor)' : ''}.${temFr ? ` Pontilhado = média da franquia${contagem ? ' (por vendedor)' : ''}.` : ''}${subAntV}`,
      TS.segFolha(METRICAS, met, (v) => { state.compMetrica = v; TS.render(); }, 'Indicador'),
      TS.chart({
        type: 'line', data: { labels: meses.map(B.rotulo), datasets: dsV },
        options: { interaction: { mode: 'index', intersect: false }, plugins: { tooltip: { itemSort: (a, b) => (b.raw ?? 0) - (a.raw ?? 0), callbacks: { label: (c) => `${c.dataset.label}: ${fmtMet(c.raw)}` } } }, scales: { y: TS.axisNum(fmtMet), x: TS.axisCat } },
      }, 'tall')));

    // ---- pacotes por tamanho
    const tams = TAMS;
    const baseP = baseV.filter((i) => I.catChaKg.has(db.cat[i]) && tams.includes(db.so[i]));
    const vendP = [...TS.agrupar(baseP, (i) => db.vend[i])].sort((a, b) => b[1].length - a[1].length);
    const dsP = tams.map((t, k) => {
      const d = vendP.map(([, idx]) => idx.reduce((s, i) => s + (db.so[i] === t ? db.qtd[i] || 0 : 0), 0));
      const cor = ['#A9C5A0', '#2C5234', '#C9A227', '#8B5E3C', '#2F6F6A'][k];
      const nv = d.length;
      d.push(nv ? d.reduce((a, b) => a + b, 0) / nv : 0); // média da loja (por vendedor)
      if (temFr && fr.pacotes) d.push(fr.pacotes[t] || 0); // média da franquia (por vendedor)
      return { label: rotTam(t), data: d, backgroundColor: d.map((_, j) => (j === nv + 1 ? TS.alpha(cor, .22) : j === nv ? TS.alpha(cor, .45) : cor)), borderColor: cor, borderWidth: d.map((_, j) => (j >= nv ? 1.5 : 0)), borderRadius: 4 };
    });
    const comFrP = temFr && fr.pacotes;
    root.append(h('div', { class: 'mt' }, TS.card('Pacotes por tamanho', `Unidades vendidas por vendedor no período · no fim: média da loja${comFrP ? ' e da franquia' : ''} por vendedor`, vendP.length ? TS.chart({
      type: 'bar', data: { labels: [...vendP.map(([v]) => db.D.vendedor[v]), 'Média da loja', ...(comFrP ? [FR] : [])], datasets: dsP },
      options: { plugins: { legend: { labels: { generateLabels: (ch) => ch.data.datasets.map((d, i) => ({ text: d.label, fillStyle: d.borderColor, strokeStyle: d.borderColor, lineWidth: 0, datasetIndex: i, hidden: !ch.isDatasetVisible(i) })) } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.dataIndex >= vendP.length ? fmt.n1(c.raw) : fmt.int(c.raw)} un.` } } }, scales: { y: TS.axisNum(fmt.int), x: TS.axisCat } },
    }) : TS.empty())));
    // ---- sua loja × rede (anônimo): último cartão da tela
    if (TS.eu?.perfil !== 'vendedor') root.append(h('div', { class: 'mt' }, TS.cartaoRede()));
    if (fr && fr.minimo) root.append(h('p', { class: 'muted', style: { fontSize: '12px' } }, `A média da franquia aparece nos gráficos quando pelo menos ${fr.minimo} lojas têm vendas no período (hoje: ${fr.lojas}).`));
  };

  // ======================= COMISSIONAMENTO =======================
  TS.pages.comissionamento = function (root) {
    const db = TS.db, c = state.com;
    if (c.meta != null && c.metaYm && c.metaYm !== TS.metaPeriodo().ym) { c.meta = null; c.metaYm = null; }
    const meta = c.meta ?? TS.metaPeriodo().valor ?? 0;
    const base = TS.filtrar();
    const baseSemVend = TS.filtrar({ ignorar: ['vendedores'] });
    root.append(cabecalho('Comissionamento', 'Metas, comissões, premiações, gorjetas e royalties'));
    // a meta é do mês: período que passa de um mês somaria dois meses contra UMA meta — não calcula, pede o mês
    const umMes = TS.periodoUmMes();
    if (!umMes) {
      const ir = (p) => h('button', { type: 'button', class: 'btn', onclick: () => { TS.aplicarPreset(p); TS.render(); } }, p === 'mes' ? 'Ver o mês atual' : 'Ver o mês anterior');
      root.append(h('div', { class: 'notice', 'data-aviso': 'escolha-um-mes' }, h('b', null, 'Escolha um mês. '),
        'A meta e a comissão são do mês: com um período que passa de um mês, as vendas de dois meses seriam comparadas com a meta de um só. Use "Mês atual", "Mês anterior", Ano + Mês ou datas dentro do mesmo mês. ',
        h('span', { class: 'cfg-inline' }, ir('mes'), ir('mesAnt'))));
      return;
    }
    if (!base.length) { root.append(TS.card(null, null, TS.empty())); return; }

    const ateDia = Math.min(state.f.ate ?? db.maxDay, db.maxDay);
    // Período menor que o mês (Hoje, Ontem, Semana atual, datas — bug visto pelo dono em 24/11/2026; COM-PER-01): a comissão
    // é sempre do mês (do dia 1 até o fim do período, contra a meta do mês); o topo compara as vendas DO PERÍODO com a meta
    // DO PERÍODO = (meta do mês − vendas da meta antes do período) × dias de loja aberta do período ÷ dias de loja aberta
    // do início do período até o fim do mês. Para "Hoje" é a mesma Meta de hoje do Início.
    const iniMes = TS.isoToDay(umMes + '-01');
    // hoje/ontem/semana são sempre um período menor que o mês, mesmo começando no dia 1º (no dia 1º, "Hoje" mostrava a meta do mês)
    const perParcial = state.f.de > iniMes || ['hoje', 'ontem', 'semana', 'semanaAnt'].includes(state.f.preset);
    const baseMes = perParcial ? TS.filtrar({ de: iniMes }) : base;
    const baseSemVendMes = perParcial ? TS.filtrar({ de: iniMes, ignorar: ['vendedores'] }) : baseSemVend;
    const res = R().comissionamento({ base: baseMes, baseSemVend: baseSemVendMes, metaLoja: meta, vendBonus: c.vendBonus, ym: TS.metaPeriodo().ym, ate: ateDia });
    let per = null;
    if (perParcial) {
      const vendasMeta = (b, bsv) => R().comissionamento({ base: b, baseSemVend: bsv, metaLoja: meta, vendBonus: c.vendBonus, ym: TS.metaPeriodo().ym, ate: ateDia }).total.total;
      const antes = vendasMeta(TS.filtrar({ de: iniMes, ate: state.f.de - 1 }), TS.filtrar({ de: iniMes, ate: state.f.de - 1, ignorar: ['vendedores'] }));
      const cfgL = (db.metas || []).find((m) => m.id === state.loja) || null;
      const fimMesD = TS.isoToDay(`${umMes}-${String(TS.contas.diasNoMes(umMes)).padStart(2, '0')}`);
      const fimPer = Math.min(state.f.ate ?? db.maxDay, fimMesD);
      let restam = 0, diasPer = 0;
      for (let d = state.f.de; d <= fimMesD; d++) if (TS.lojaAberta(cfgL, TS.dayToIso(d))) { restam++; if (d <= fimPer) diasPer++; }
      const falta = Math.max(0, meta - antes);
      per = { vendido: vendasMeta(base, baseSemVend), meta: restam ? (falta * diasPer) / restam : falta, antes, falta, restam, diasPer, texto: TS.periodoTexto ? TS.periodoTexto() : '' };
    }
    if (!(meta > 0)) root.append(h('div', { class: 'notice warn', 'data-aviso': 'sem-meta' }, h('b', null, 'Meta não cadastrada: '),
      `sem a meta de ${TS.ymLabel(TS.metaPeriodo().ym)} a comissão sai pela taxa mínima (abaixo da meta) e o bônus pela menor faixa. Cadastre a meta em Configurações → Lojas.`));
    if (res.feriasMes.length) root.append(h('div', { class: 'notice' }, h('b', null, 'Férias no mês: '),
      res.feriasMes.map((f) => `${f.vendedor} (${fmt.date(f.de)} a ${fmt.date(f.ate)})`).join(' · '),
      '. Nesses dias a meta diária é dividida só entre quem está trabalhando.'));
    // vendas de grupos que não entram em meta, comissão e royalties: o administrador classifica cada produto aqui mesmo
    {
      const I = R().ids, fora = new Map(), prods = new Map();
      const conf = TS.classificacao || {};
      for (const i of base) {
        if (I.eg.has(db.cat[i]) || I.taxas.has(db.desc[i]) || db.D.cat[db.cat[i]] === 'FIDELIDADE' || !(db.vt[i] > 0)) continue;
        const g = db.grupoC[i];
        if (I.arom.has(g) || I.puro.has(g) || I.acess.has(g)) continue;
        const desc = db.D.descricao[db.desc[i]] || '';
        const k = desc.trim().replace(/\s+/g, ' ').toUpperCase();
        const n = db.D.grupoC[g] || '(sem grupo)';
        let p = prods.get(k);
        if (!p) prods.set(k, (p = { desc, grupo: n, vt: 0, qtd: 0, classe: (conf[k] || {}).classe || '' }));
        p.vt += db.vt[i]; p.qtd += db.qtd[i] || 0;
        if (p.classe !== 'fora') fora.set(n, (fora.get(n) || 0) + db.vt[i]);
      }
      const tot = [...fora.values()].reduce((a, b) => a + b, 0);
      const ehAdm = !!(TS.eu && TS.eu.perfil === 'admin');
      const nRecl = Object.values(conf).filter((x) => ['arom', 'puro', 'acess'].includes(x.classe)).length;
      if (prods.size || (ehAdm && nRecl)) {
        const OPC = [['', 'A classificar'], ['fora', 'Fica fora (confirmado)'], ['arom', 'Chá aromatizado'], ['puro', 'Chá puro'], ['acess', 'Acessório']];
        // as escolhas só valem depois de "Salvar classificação" (dá para conferir antes de recalcular)
        const pend = new Map(); // produto -> { de, para }
        const ROTC = Object.fromEntries(OPC);
        const barra = h('div', { class: 'cls-barra', hidden: true });
        const pintarBarra = () => {
          barra.hidden = !pend.size;
          if (!pend.size) return;
          barra.replaceChildren(h('div', null, h('b', null, `${pend.size} alteração${pend.size === 1 ? '' : 'ões'} para salvar: `),
            [...pend].map(([k, x]) => `${k} → ${x.para === '' ? 'volta ao grupo do AppNext' : ROTC[x.para]}`).join(' · ')),
          h('div', { class: 'cfg-inline', style: { marginTop: '6px', gap: '8px' } },
            h('button', { type: 'button', class: 'btn primary', onclick: salvarPend }, 'Salvar classificação'),
            h('button', { type: 'button', class: 'btn', onclick: () => { state.foraAberto = true; TS.render(); } }, 'Cancelar'),
            h('span', { class: 'muted', style: { fontSize: '12px' } }, 'Ao salvar, meta, comissão e royalties são recalculados (em todas as lojas e meses).')));
        };
        const marcar = (prod, de, para, st) => {
          if ((para || '') === (de || '')) { pend.delete(prod); st.textContent = ''; } else { pend.set(prod, { de, para }); st.textContent = 'não salvo'; }
          pintarBarra();
        };
        async function salvarPend(ev) {
          const b = ev.currentTarget; b.disabled = true; b.textContent = 'Salvando…';
          try {
            for (const [prod, x] of pend) {
              const r = await fetch('/api/classificacao', { method: 'PUT', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ produto: prod, classe: x.para || null }) });
              const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.erro || 'Falha ao salvar.');
            }
            const recalc = [...pend.values()].some((x) => ['arom', 'puro', 'acess'].includes(x.para) || ['arom', 'puro', 'acess'].includes(x.de));
            await TS.carregarClassificacao();
            if (recalc) TS.recarregar && TS.recarregar(true); else TS.render();
          } catch (e) { b.disabled = false; b.textContent = 'Salvar classificação'; alert(e.message); }
        }
        const lista = [...prods.values()].sort((a, b) => (a.classe === 'fora') - (b.classe === 'fora') || b.vt - a.vt);
        const linhas = lista.map((p) => {
          const sel = h('select', { class: 'f-input', disabled: !ehAdm || null, style: { width: 'auto', minWidth: '180px' } }, OPC.map(([v, t]) => h('option', { value: v, selected: p.classe === v || null }, t)));
          const st = h('span', { class: 'muted', style: { marginLeft: '8px', fontSize: '12px' } });
          sel.addEventListener('change', () => marcar(p.desc, p.classe, sel.value, st));
          return h('tr', { class: p.classe === 'fora' ? 'muted' : null }, h('td', { class: 'l' }, p.desc), h('td', { class: 'l muted', 'data-l': 'Grupo no AppNext' }, p.grupo), h('td', { 'data-l': 'Qtd' }, fmt.int(p.qtd)), h('td', { 'data-l': 'Vendido' }, fmt.brl(p.vt)), h('td', { class: 'l', 'data-l': 'Classificação' }, sel, st));
        });
        // os que já foram reclassificados (contam na meta): dá para desfazer
        const ROT = { arom: 'Chá aromatizado', puro: 'Chá puro', acess: 'Acessório' };
        const recl = Object.entries(conf).filter(([, x]) => ROT[x.classe]);
        const linhasRecl = recl.map(([k, x]) => {
          const p = { desc: k, classe: x.classe };
          const sel = h('select', { class: 'f-input', disabled: !ehAdm || null, style: { width: 'auto', minWidth: '180px' } }, OPC.map(([v, t]) => h('option', { value: v, selected: x.classe === v || null }, v === '' ? 'Voltar ao grupo do AppNext' : t)));
          const st = h('span', { class: 'muted', style: { marginLeft: '8px', fontSize: '12px' } });
          sel.addEventListener('change', () => marcar(p.desc, p.classe, sel.value, st));
          return h('tr', null, h('td', { class: 'l' }, k), h('td', { class: 'l muted' }, `${x.por || ''}${x.em ? ' · ' + fmt.date(x.em.slice(0, 10)) : ''}`), h('td', { class: 'l' }, sel, st));
        });
        const det = h('details', { class: 'fora-det' }, h('summary', null, prods.size ? `Ver os ${prods.size} produto${prods.size === 1 ? '' : 's'}${ehAdm ? ' e classificar' : ''}` : `Ver os produtos reclassificados no painel (${recl.length})`),
          h('p', { class: 'muted', style: { margin: '6px 0' } }, ehAdm
            ? 'Escolha a classificação de cada produto e clique em "Salvar classificação": chá aromatizado, chá puro ou acessório passam a contar na meta, na comissão e nos royalties (em todas as lojas e em todos os meses, inclusive os já vendidos); "Fica fora" confirma que não conta e o aviso não aparece mais para ele. Vale até alguém mudar aqui.'
            : 'Só o administrador do painel muda a classificação dos produtos.'),
          prods.size ? h('div', { class: 'table-wrap free' }, h('table', { class: 't fora-t' }, h('thead', null, h('tr', null, h('th', { class: 'l' }, 'Produto', TS.dica('Produto vendido no mês que não está em chá aromatizado, chá puro nem acessório: por isso não conta na meta, na comissão nem nos royalties.')), h('th', { class: 'l' }, 'Grupo no AppNext', TS.dica('O grupo em que o produto está cadastrado no AppNext.')), h('th', null, 'Qtd', TS.dica('Quantidade vendida no período.')), h('th', null, 'Vendido', TS.dica('Valor vendido do produto no período, já com os descontos.')), h('th', { class: 'l' }, 'Classificação', TS.dica('Onde o produto passa a contar: chá aromatizado, chá puro, acessório ou "Fica fora". Vale para todas as lojas e todos os meses. Só o administrador muda.')))), h('tbody', null, linhas))) : null,
          barra,
          recl.length ? h('div', { style: { marginTop: '10px' } }, h('b', null, `Já reclassificados no painel (${recl.length})`), h('div', { class: 'table-wrap free' }, h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', { class: 'l' }, 'Produto'), h('th', { class: 'l' }, 'Por'), h('th', { class: 'l' }, 'Conta como'))), h('tbody', null, linhasRecl)))) : null);
        if (state.foraAberto) det.open = true;
        det.addEventListener('toggle', () => { state.foraAberto = det.open; });
        if (tot >= 1) root.append(h('div', { class: 'notice' }, h('b', null, `${fmt.brl(tot)} em vendas ficaram fora da meta, da comissão e dos royalties`),
          ` porque o grupo do produto não é chá aromatizado, chá puro nem acessório: ${[...fora].sort((a, b) => b[1] - a[1]).map(([n, v]) => `${n} (${fmt.brl(v)})`).join(', ')}.${ehAdm ? '' : ' Se algum deveria contar, peça ao administrador do painel para classificar o produto.'}`, det));
        else if (ehAdm) root.append(h('div', { class: 'fora-ok muted' }, prods.size ? 'Os produtos fora da meta deste período já foram confirmados. ' : '', det));
      }
      if (!TS.classificacao && !TS._clsCarregando) TS.carregarClassificacao().then(() => { if (state.page === 'comissionamento') TS.render(); });
    }
    if (res.lojasNoPeriodo > 1) root.append(h('div', { class: 'notice' }, 'Há mais de uma loja no filtro. As regras de comissão mudam por loja, então selecione uma loja para ver os valores corretos.'));
    const mensal = true; // só chega aqui com o período dentro de um mês (TS.periodoUmMes)

    const vendido = res.total.total;
    const naMeta = res.rows.filter((r) => r.metaInd > 0 && r.total >= r.metaInd).length;
    const comMeta = res.rows.filter((r) => r.metaInd > 0).length;
    const rg = res.regras, pr = rg.premiacao;
    const ymMeta = TS.metaPeriodo().ym;
    // mês em andamento: a faixa de cada pessoa ainda pode mudar até o fim do mês
    const fimMes = TS.isoToDay(`${ymMeta}-${String(TS.contas.diasNoMes(ymMeta)).padStart(2, '0')}`);
    const parcial = ymMeta === TS.dayToIso(db.maxDay).slice(0, 7) && TS.todayDay() <= fimMes;
    const minAt = R().minAtendPremiacao(rg);
    const P = res.piso;
    const dicaPiso = `A meta da loja é dividida entre quem tem pelo menos ${P.dias} ${P.dias === 1 ? 'dia' : 'dias'} com venda no mês (regras da loja em Configurações → Lojas → Regras de comissão).`
      + (P.fechado ? '' : `\n\nMês em andamento (dia ${P.dia}): o piso acompanha os dias corridos — até o dia 7 todos com venda dividem; depois vale ${P.dias} × dia do mês ÷ dias do mês, arredondado para baixo. Hoje: ${P.aplicado} ${P.aplicado === 1 ? 'dia' : 'dias'}.`)
      + (P.todosAbaixo ? '\n\nNinguém alcançou o piso: todos com venda dividem.' : '')
      + '\n\nQuem fica abaixo do piso não aumenta o número de pessoas que dividem a meta, mas continua recebendo a comissão pela faixa: a venda dela é comparada com a mesma meta individual dos demais.'
      + (res.foraDaMeta.length ? `\n\nFora da divisão agora: ${res.foraDaMeta.map((x) => `${x.vendedor} (${x.dias} ${x.dias === 1 ? 'dia' : 'dias'} com venda; precisa de ${P.aplicado})`).join(', ')}.` : '');
    // redesenho: herói com as vendas da meta (barra até a meta), a projeção do mês e o total a pagar; meta da loja e a divisão
    // ficam na linha da 1ª coluna (o ⓘ tem a regra do piso); premiações e quem bateu a meta individual numa grade de apoio
    const pctMeta = meta ? vendido / meta : null;
    // marca do esperado na barra (META-ESP-01, a do Início): dias de loja aberta completos ÷ dias de loja aberta do mês
    const pEsp = mensal && meta ? TS.projecao(vendido, meta, ymMeta, { base: 'meta', ate: state.f.ate }) : null;
    const esperado = pEsp && pEsp.esperado != null ? pEsp.esperado * 100 : null;
    const projCom = mensal ? TS.heroiProjecao(vendido, meta || null, ymMeta, 'Projeção do mês', { base: 'meta', ate: state.f.ate }) : null;
    // o nome segue o filtro (pedido do dono, 24/11/2026: "com Hoje, seria a meta do dia"): Hoje → meta de hoje; Ontem; semana
    const NOME_PER = { hoje: ['hoje', 'Meta de hoje'], ontem: ['ontem', 'Meta de ontem'], semana: ['na semana', 'Meta da semana'], semanaAnt: ['na semana anterior', 'Meta da semana anterior'] }[state.f.preset] || ['no período', 'Meta do período'];
    const colPer = per ? {
      rot: `Vendas da meta ${NOME_PER[0]}`, num: fmt.brl0(per.vendido), estado: per.meta ? (per.vendido >= per.meta ? 'bom' : null) : null,
      barra: per.meta ? { pct: (per.vendido / per.meta) * 100, rotulo: `${fmt.pct(per.vendido / per.meta, 0)} da ${NOME_PER[1].toLowerCase()}` } : null,
      linhas: [per.meta ? h('span', { class: per.vendido >= per.meta ? 'up' : 'down' }, `${fmt.pct(per.vendido / per.meta)} da ${NOME_PER[1].toLowerCase()}`) : null,
        h('span', { class: 'com-meta-per', 'data-meta-per': String(Math.round(per.meta)) }, `${NOME_PER[1]} ${fmt.brl0(per.meta)} · meta do mês ${fmt.brl0(meta)}`)].filter(Boolean),
      dica: `Vendas da meta (chá aromatizado, chá puro e acessórios, sem Espaço Gourmet) só do período escolhido, contra a meta do período.\n\nMeta do período = (meta do mês ${fmt.brl0(meta)} − vendas da meta antes do período ${fmt.brl0(per.antes)}) × ${per.diasPer} ${per.diasPer === 1 ? 'dia' : 'dias'} de loja aberta do período ÷ ${per.restam} ${per.restam === 1 ? 'dia' : 'dias'} de loja aberta do começo do período até o fim do mês. Para "Hoje" é a mesma Meta de hoje do Início.\n\nA comissão e o total a pagar continuam sendo do mês (do dia 1 até o fim do período, contra a meta do mês).`,
    } : null;
    root.append(TS.heroi([
      colPer || { rot: 'Vendas da meta', num: fmt.brl0(vendido), estado: meta ? (vendido >= meta ? 'bom' : null) : null,
        barra: meta ? { pct: pctMeta * 100, esperado, rotulo: `${fmt.pct(pctMeta, 0)} da meta da loja${esperado != null ? `; o esperado até agora era ${Math.round(esperado)}%` : ''}` } : null,
        linhas: [h('span', { class: vendido >= meta ? 'up' : 'down' }, `${fmt.pct(pctMeta)} da meta`),
          esperado != null ? `A marca preta é onde a loja deveria estar hoje (${Math.round(esperado)}%).` : null,
          h('span', { class: 'com-meta-loja' }, `Meta da loja ${fmt.brl0(meta)} · `, h('span', { 'data-meta-div': String(res.qtdVend) }, `Meta dividida entre ${res.qtdVend} ${res.qtdVend === 1 ? 'pessoa' : 'pessoas'}${res.foraDaMeta.length ? ` · ${res.foraDaMeta.length} fora` : ''}`), TS.dica(dicaPiso))],
        dica: 'Vendas que contam para a meta e a comissão: chá aromatizado, chá puro e acessórios, sem Espaço Gourmet. É a base do "% da meta" em todas as telas (Início, Meta de hoje, resumo diário). O faturamento da loja (Resumo, Resultado) é maior: inclui o Espaço Gourmet e os outros grupos.' },
      projCom,
      // 2ª passada: premiações e "na meta individual" saíram da grade de quadros e viraram linhas do total a pagar
      { rot: 'Total a pagar', num: fmt.brl(res.total.aPagar), dica: 'Soma do que a loja paga à equipe neste mês pelas regras de comissão (a tabela abaixo mostra cada pessoa).',
        linhas: [rg.rateio && rg.rateio.ativo ? 'rateio igual entre a equipe' : 'comissões + bônus',
          pr.ativa ? h('span', { class: 'eq-h-linha', 'data-eq': 'premiacoes' }, `Premiações ${fmt.brl0(res.total.premiacao)} · TKM ≥ ${fmt.n2(pr.tkm)}, IPA ≥ ${fmt.n2(pr.ipa)}, PMA ≥ ${fmt.n2(pr.pma)}`,
            TS.dica(`${fmt.brl0(pr.valor)} por indicador quando ${pr.minimo} ou mais estão no mínimo. TKM = vendas ÷ atendimentos; PMA = vendas ÷ itens; IPA = itens ÷ atendimentos (vendas da meta de cada pessoa; o cupom atendido por duas pessoas conta para as duas).${minAt ? ` Só concorre quem tem pelo menos ${fmt.int(minAt)} atendimentos no mês: com poucos cupons o indicador é sorte, não desempenho.` : ''}`)) : null,
          h('span', { class: 'eq-h-linha', 'data-eq': 'na-meta' }, `Na meta individual: ${naMeta} de ${comMeta} ${comMeta === 1 ? 'vendedor' : 'vendedores'}`,
            TS.dica('Quantas pessoas com meta individual já venderam a meta delas no mês.'))].filter(Boolean) },
    ].filter(Boolean), { titulo: per ? `${NOME_PER[1]} e comissão do mês` : 'Meta e comissão do mês' }));
    if (per) root.append(h('p', { class: 'muted com-per-nota', 'data-aviso': 'periodo-parcial' }, `Período menor que o mês: o topo mostra as vendas e a ${NOME_PER[1].toLowerCase()}. A comissão, o total a pagar e a tabela abaixo são do mês (de ${fmt.date(TS.dayToIso(iniMes))} até ${fmt.date(TS.dayToIso(Math.min(state.f.ate ?? db.maxDay, db.maxDay)))}), contra a meta do mês de ${fmt.brl0(meta)}.`));
    if (res.foraDaMeta.length) root.append(h('p', { class: 'muted com-fora', 'data-fora-meta': String(res.foraDaMeta.length) },
      `Meta dividida entre ${res.qtdVend} ${res.qtdVend === 1 ? 'pessoa' : 'pessoas'}. Fora da divisão (menos de ${P.aplicado} ${P.aplicado === 1 ? 'dia' : 'dias'} com venda${P.fechado ? '' : ' até agora'}): ${res.foraDaMeta.map((x) => `${x.vendedor} (${x.dias} ${x.dias === 1 ? 'dia' : 'dias'})`).join(', ')}.`, TS.dica(dicaPiso)));
    const eg = R().espacoGourmet({ base, baseSemVend });
    const cfgLoja = res.loja ? (db.metas || []).find((m) => (m.nomesVenda || []).includes(res.loja)) : null;
    const lojaTxt = res.loja ? (TS.lojas || []).find((l) => (db.metas.find((m) => m.id === l.id)?.nomesVenda || []).includes(res.loja))?.nome || res.loja : 'Várias lojas';
    const argsPdf = { res, eg, meta, periodo: TS.periodoTexto(), loja: lojaTxt, feriados: cfgLoja && mensal ? TS.feriadosParaPdf(cfgLoja, ymMeta) : null };
    const umaLoja = res.lojasNoPeriodo <= 1 && !!cfgLoja;
    const travado = !umaLoja || !mensal;
    const dicaTrava = !umaLoja ? 'Escolha uma loja' : 'Escolha um mês no período';
    // envios para a contabilidade: só admin e franqueado (na apresentação aparecem, sem enviar)
    const contab = TS.podeContabilidade() || TS.demo;
    root.append(h('div', { class: 'acoes-pagina' },
      contab ? h('button', { type: 'button', class: 'btn primary', disabled: travado || null, title: travado ? dicaTrava : 'Mostra o e-mail com o PDF anexado antes de enviar',
        onclick: () => TS.abrirContabilidade({ cfg: cfgLoja, ym: ymMeta, args: argsPdf }) }, '✉ Enviar fechamento do mês para a contabilidade') : null,
      contab ? h('button', { type: 'button', class: 'btn', disabled: travado || null, title: travado ? dicaTrava : 'Faturamento bruto, taxa de serviço e os XMLs das notas do mês',
        onclick: () => TS.abrirFaturamento({ cfg: cfgLoja, ym: ymMeta, loja: lojaTxt }) }, '🧾 Enviar faturamento e XMLs para a contabilidade') : null,
      contab ? null : h('button', { type: 'button', class: 'btn primary', disabled: res.lojasNoPeriodo > 1 || null, title: res.lojasNoPeriodo > 1 ? 'Escolha uma loja' : 'Abre a impressão: escolha "Salvar como PDF"',
        onclick: () => TS.imprimirFechamento(argsPdf) }, '⎙ Fechamento em PDF'),
      h('a', { class: 'btn', href: '#minha' }, 'Ver como o vendedor vê')));

    // 2ª passada (sem rolagem para o lado): eram 18 colunas; cada categoria virou uma coluna com o vendido em cima
    // e, embaixo, a meta e a comissão dela; os indicadores da premiação numa coluna só. A impressão sai com as mesmas colunas.
    const hitCls = (vk, mk) => (r) => (r[mk] > 0 ? (r[vk] >= r[mk] ? 'hit' : 'miss') : '');
    const sob = (...linhas) => linhas.filter(Boolean).map((t) => h('small', { class: 'eq-sob' }, t));
    // r é a linha ou, na linha Total, o total (TS.table chama fmt(valor, total))
    const colCat = (k, rot, mk, ck) => ({ key: k, label: rot, cls: hitCls(k, mk),
      title: `Em cima, o que a pessoa vendeu de ${rot.toLowerCase()} no mês. Embaixo, a meta dessa categoria e a comissão que ela gera. Azul = meta batida; vermelho = abaixo da meta`,
      fmt: (v, r) => h('span', null, fmt.brl(v), ...sob(r && r[mk] != null ? `meta ${fmt.brl0(r[mk])}` : null, r && r[ck] != null ? `com. ${fmt.brl(r[ck])}` : null)) });
    const tab = TS.table({
      cols: [
        { key: 'vendedor', label: 'Vendedor', title: 'Quem está como vendedor das vendas na planilha do AppNext no mês. Venda sem vendedor aparece numa linha própria e não gera comissão nem premiação.', align: 'l', sticky: true, fmt: (v, r) => (r && r.semVendedor ? h('span', { 'data-sem-vend': '1' }, v, TS.dica('Venda sem vendedor não gera comissão nem premiação, com ou sem rateio (decisão do dono). O valor aparece só para conferir.')) : v) },
        { key: 'aPagar', label: 'A pagar', cls: () => 'hit',
          title: 'Comissão das três categorias + bônus sobre outros vendedores. Embaixo, o bônus quando a regra da loja tem (o % sobre as vendas da meta dos demais; a faixa usa as vendas da meta da loja contra a meta da loja)',
          fmt: (v, r) => h('span', null, fmt.brl(v), ...sob(r && r.bonus ? `bônus ${fmt.brl(r.bonus)}` : null)) },
        { key: 'premiacao', label: 'Premiação', title: `${fmt.brl0(pr.valor)} por indicador (TKM, IPA, PMA) no mínimo${minAt ? `; só concorre quem tem pelo menos ${fmt.int(minAt)} atendimentos no mês` : ''}`,
          fmt: (v, r) => (r && r.poucosAtend ? h('small', { class: 'muted' }, `poucos atendimentos (${fmt.int(r.atend)} de ${fmt.int(minAt)})`) : v ? fmt.brl0(v) : '—') },
        { key: 'total', label: 'Vendas da meta', title: 'Em cima, chá aromatizado + chá puro + acessórios, sem Espaço Gourmet. Embaixo, a meta individual: meta da loja ÷ pessoas que dividem a meta (quem tem o mínimo de dias com venda no mês; férias descontadas). Quem está fora da divisão é comparado com a mesma meta dos demais',
          cls: hitCls('total', 'metaInd'), fmt: (v, r) => h('span', null, fmt.brl(v), ...sob(r && r.metaInd != null ? `meta ${fmt.brl0(r.metaInd)}` : null)) },
        colCat('arom', 'Aromatizado', 'metaArom', 'cArom'),
        colCat('puro', 'Puro', 'metaPuro', 'cPuro'),
        colCat('acess', 'Acessórios', 'metaAcess', 'cAcess'),
        { key: 'tkm', label: 'TKM · PMA · IPA', title: `Indicadores da premiação: TKM = vendas ÷ atendimentos; PMA = vendas ÷ itens; IPA = itens ÷ atendimentos. Contam só as vendas da equipe sem o Espaço Gourmet (ele tem tabela própria abaixo): por isso são diferentes do TKM, PMA e IPA do Resumo, que contam a loja inteira.${pr.ativa ? ` Mínimos: TKM ${fmt.brl(pr.tkm)}, PMA ${fmt.brl(pr.pma)}, IPA ${fmt.n2(pr.ipa)}; em azul, o que já está no mínimo` : ''}`,
          fmt: (v, r) => {
            if (!r || r.pma == null) return '';
            const ok = (x, m) => (pr.ativa && x >= m ? 'hit' : null);
            return h('span', { class: 'eq-ind' }, h('span', { class: ok(r.tkm, pr.tkm) }, fmt.brl(r.tkm)), h('small', { class: 'eq-sob' }, 'PMA ', h('span', { class: ok(r.pma, pr.pma) }, fmt.brl(r.pma)), ' · IPA ', h('span', { class: ok(r.ipa, pr.ipa) }, fmt.n2(r.ipa))));
          } },
      ],
      rows: res.rows, total: res.total, sortKey: 'aPagar', cls: 'eq-com-t',
      // celular (LMOB-03): uma linha por pessoa — o que recebe à direita; vendas da meta × meta individual com a barra;
      // as três categorias (azul = meta batida) e a premiação/indicadores embaixo; o total da loja no fim
      linhaMob: (r) => {
        const hit = (v, m) => (m > 0 ? (v >= m ? 'hit' : 'neg') : null);
        const parte = r.metaInd > 0 ? Math.min(1, (r.total || 0) / r.metaInd) : 0;
        const cat = (rot, k, mk) => h('span', null, `${rot} `, h('b', { class: hit(r[k], r[mk]) }, fmt.brl0(r[k] || 0)));
        return h('div', null,
          h('div', { class: 'lmob-l1' }, h('span', { class: 'lmob-nome' }, TS.msgWpp.nomeProprio(r.vendedor) || r.vendedor),
            h('span', { class: 'lmob-val hit' }, fmt.brl(r.aPagar || 0))),
          h('div', { class: 'lmob-l2' }, h('span', null, 'Vendas da meta ', h('b', { class: hit(r.total, r.metaInd) }, fmt.brl0(r.total || 0)), r.metaInd != null ? ` de ${fmt.brl0(r.metaInd)}` : ''),
            r.bonus ? h('span', null, `bônus ${fmt.brl(r.bonus)}`) : null),
          r.metaInd > 0 ? h('div', { class: 'lmob-barra' }, h('i', { style: { width: Math.round(parte * 100) + '%' } })) : null,
          h('div', { class: 'lmob-l2' }, cat('Arom.', 'arom', 'metaArom'), cat('Puro', 'puro', 'metaPuro'), cat('Acess.', 'acess', 'metaAcess')),
          h('div', { class: 'lmob-l2' }, r.poucosAtend ? h('span', null, `poucos atendimentos (${fmt.int(r.atend)} de ${fmt.int(minAt)})`) : r.premiacao ? h('span', null, `Premiação ${fmt.brl0(r.premiacao)}`) : null,
            r.pma != null ? h('span', null, `TKM ${fmt.brl(r.tkm)} · PMA ${fmt.brl(r.pma)} · IPA ${fmt.n2(r.ipa)}`) : null));
      },
      totalMob: (t) => (t ? h('div', { class: 'lmob-total lmob-l1' }, h('span', null, 'Total a pagar'), h('span', { class: 'lmob-val' }, fmt.brl(t.aPagar || 0))) : null),
    });
    const cardCom = TS.card(h('span', null, 'Comissão por vendedor', parcial ? h('span', { class: 'badge warn com-parcial', title: 'Mês em andamento: os valores usam as vendas até agora contra a meta do mês inteiro. Quem ainda está "abaixo da meta" pode mudar de faixa (e de % de comissão) até o fim do mês.' }, 'parcial: a faixa pode mudar até o fim do mês') : null),
      h('span', null, 'Sem Espaço Gourmet. ', h('b', { class: 'hit eq-azul' }, 'Azul'), ' = meta batida, ', h('b', { class: 'neg' }, 'vermelho'), ' = abaixo da meta. A linha Total soma os vendedores.'), tab);
    cardCom.classList.add('mt');
    root.append(cardCom);

    // feriados do mês (horas trabalhadas por pessoa → PDF do fechamento)
    if (cfgLoja && mensal && res.lojasNoPeriodo === 1) {
      // com quem só tem gorjeta: também sai no fechamento, com as horas dos feriados (EG-FECH-01)
      const pessoas = [...new Set([...res.rows, ...eg.rows.filter((r) => r.gorjeta > 0 && r.noFiltro)].map((r) => r.vendedor))].filter((n) => n && !/^SEM VENDEDOR$/i.test(n));
      root.append(h('div', { class: 'mt' }, TS.cartaoFeriados({ cfg: cfgLoja, pessoas, ym: ymMeta })));
    }

    // EG + royalties
    const tabEG = TS.table({
      cols: [
        { key: 'vendedor', label: 'Vendedor', title: 'Quem vendeu no Espaço Gourmet ou recebe parte da gorjeta. Quem está em "Não entram no rateio" não recebe gorjeta.', align: 'l' },
        { key: 'gorjeta', label: 'Gorjeta a pagar', title: 'A parte da taxa de serviço (10% do Espaço Gourmet) da pessoa, pela regra da loja: proporcional ao que ela vendeu no EG ou igual entre quem vendeu no período, vezes o % repassado à equipe.', fmt: fmt.brl },
        { key: 'fatEG', label: 'Faturamento EG', title: 'O que a pessoa vendeu no Espaço Gourmet no período, sem a taxa de serviço.', fmt: fmt.brl },
        { key: 'tkmEG', label: 'TKM EG', title: 'Ticket médio no Espaço Gourmet: faturamento EG ÷ cupons com item do EG.', fmt: fmt.brl },
        { key: 'pmaEG', label: 'PMA', title: 'Preço médio por item no Espaço Gourmet: faturamento EG ÷ itens do EG.', fmt: fmt.brl },
        { key: 'ipaEG', label: 'IPA', title: 'Itens por atendimento no Espaço Gourmet: itens do EG ÷ cupons com item do EG.', fmt: fmt.n2 },
      ],
      rows: eg.rows, total: eg.total, sortKey: 'fatEG', maxHeight: '320px', cls: 'eq-eg-t',
    });
    const roy = R().royalties(base);
    const tabRoy = TS.table({
      cols: [
        { key: 'loja', label: 'Loja', title: 'Loja das vendas. Com várias lojas no filtro, uma linha por loja (cada uma com o % de royalties das regras dela).', align: 'l' },
        { key: 'total', label: 'Vendas loja', title: 'Base dos royalties da loja: chás (aromatizado e puro) + acessórios no período, sem o Espaço Gourmet.', fmt: fmt.brl },
        // 2ª passada: o marketing vai embaixo do royalty (cabia só rolando para o lado no cartão de meia largura)
        { key: 'royLoja', label: 'Royalties', title: 'Em cima, o royalty da loja (percentual definido nas regras da loja). Embaixo, o fundo de marketing',
          fmt: (v, r) => h('span', null, fmt.brl(v), h('small', { class: 'eq-sob' }, `MKT\u00a0${fmt.brl(r && r.royMkt)}`)) },
        { key: 'fatEG', label: 'Espaço Gourmet', title: 'Em cima, o faturamento do Espaço Gourmet. Embaixo, o royalty e o marketing dele',
          fmt: (v, r) => h('span', null, fmt.brl(v), h('small', { class: 'eq-sob' }, `roy.\u00a0${fmt.brl(r && r.royEG)} · MKT\u00a0${fmt.brl(r && r.royEGMkt)}`)) },
        { key: 'royTotal', label: 'Total', title: 'Royalty da loja + marketing da loja + royalty e marketing do Espaço Gourmet: o total que vai para a franquia.', fmt: fmt.brl },
      ],
      rows: roy, sortKey: 'total', maxHeight: 'free', cls: 'eq-roy-t',
    });
    root.append(h('div', { class: 'grid g-2 mt eq-eg-roy' },
      TS.card('Espaço Gourmet: gorjetas', 'Taxa de serviço dividida conforme a regra de cada loja', tabEG),
      TS.card('Royalties', 'Vendas da loja = chás + acessórios', tabRoy)));

  };

  // ======================= CUPONS (Vendas → Cupons) =======================
  /** cupom (chave da venda) → cliente: CPF/CNPJ da nota ou, sem CPF na nota, o CPF que ganhou os pontos no FIXE */
  function clientesDosCupons() {
    const m = new Map();
    if (!TS.cli || !TS.cli.porCPF || !(TS.eu && (TS.eu.pode?.clientes || TS.demo))) return m;
    for (const c of TS.cli.porCPF.values()) for (const k of c.cupons || []) {
      if (!k.itens || !k.itens.length) continue;
      const ch = TS.chaveCupom(k.itens[0]);
      if (!m.has(ch) || (m.get(ch).fixe && k.origem !== 'fixe')) m.set(ch, { cpf: c.cpf, nome: c.nome || '', fixe: k.origem === 'fixe', fixeOk: !!k.fixeOk, semFixe: !!k.semFixe, cpfFixe: k.cpfFixe || null, pts: k.fxMov && k.fxMov.cpf === c.cpf && !k.fxMov.anulado && k.fxMov.tipo === 'pontos' ? k.fxMov.pontos : null });
    }
    return m;
  }
  const docTxt = (d) => { const s = String(d || ''); return s.length === 14 ? s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : s.length === 11 ? s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : s; };
  /** CPF/CNPJ do cupom: clicar abre a ficha do cliente */
  function docCupom(cl) {
    if (!cl) return '';
    return h('button', { type: 'button', class: 'cpf-link', title: (cl.nome ? cl.nome + ' · ' : '') + (cl.fixe ? 'sem CPF na nota; o CPF veio dos pontos lançados no FIXE' : 'CPF/CNPJ na nota') + ' · clique para abrir a ficha',
      onclick: (e) => { e.stopPropagation(); if (TS.cliApi) TS.cliApi.abrirClientes([cl.cpf]); } }, docTxt(cl.cpf), marcaFixe(cl));
  }
  /** CUP-FIXE-01: as mesmas marcas da ficha do cliente (uma palavra, um sentido): FIXE ✓ = pontos lançados para o CPF da nota;
   *  CPF pelo FIXE = a nota saiu sem CPF e a compra foi ligada pelos pontos; CPF diferente no FIXE; Sem FIXE = cliente do
   *  programa que comprou sem lançamento no dia */
  function marcaFixe(cl) {
    const t = (cls, txt, dica) => h('span', { class: 'cli-tag ' + cls, title: dica }, txt);
    if (cl.fixe) return t('t-fixe', 'CPF pelo FIXE', 'A nota saiu sem CPF; a compra foi ligada a este cliente pelos pontos lançados no FIXE.');
    if (cl.cpfFixe) return t('t-semfixe', 'CPF diferente no FIXE', 'Os pontos desta compra foram para outro CPF no FIXE.');
    if (cl.fixeOk || cl.pts) return t('t-fixe-ok', 'FIXE ✓', `Pontos lançados no FIXE para o CPF da nota${cl.pts ? ` (+${cl.pts} pts)` : ''}.`);
    if (cl.semFixe) return t('t-semfixe', 'Sem FIXE', 'Cliente do FIXE com o CPF na nota, mas sem lançamento no FIXE neste dia (não informou ou não foi lançado).');
    return null;
  }
  // NF-e emitidas (Estoque → Notas fiscais → Saída): o cupom com o mesmo número e data é uma nota "grande"
  let nfsCache = null;
  TS.aoLimparCache && TS.aoLimparCache(() => { nfsCache = null; });
  function nfsDaLoja() {
    const loja = state.loja;
    if (!loja || loja === 'todas' || !PAGES_TEM('notas')) return Promise.resolve(null);
    if (nfsCache && nfsCache.loja === loja) return nfsCache.p;
    const p = fetch(TS.api(`nfsaida?loja=${encodeURIComponent(loja)}`), { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    nfsCache = { loja, p };
    return p;
  }
  const PAGES_TEM = (p) => (TS.GRUPOS || []).some(([, ps]) => ps.includes(p));

  TS.pages.cupons = function (root) {
    const db = TS.db;
    if (TS.subGrupo) root.append(TS.subGrupo('cupons'));
    root.append(cabecalho('Cupons', 'Cada venda do período, por dia e cupom, com os itens, o vendedor e o cliente (CPF/CNPJ)'));
    const base = TS.filtrar();
    if (!base.length) { root.append(TS.card(null, null, TS.empty())); return; }
    const clientes = clientesDosCupons();
    const cliDe = (i) => clientes.get(TS.chaveCupom(i)) || null;
    const temCli = clientes.size > 0;
    const modoCup = state.cupModo || 'dia';
    const segCup = TS.seg([['Por dia e cupom', 'dia'], ['Lista de itens', 'lista']], modoCup, (v) => { state.cupModo = v; TS.render(); });
    // cupons e itens pela definição oficial (TS.metricas, a mesma do Resumo, do TKM, do PMA e do IPA): linha de taxa
    // e item a R$ 0,01 não são venda; consumível sem controle de estoque entra no valor, mas não como item
    const M = TS.metricas(base);
    const cpfSet = new Set();
    if (temCli) for (const i of base) { const ch = TS.chaveCupom(i); if (TS.contaFat(i) && clientes.has(ch)) cpfSet.add(ch); }
    const nCup = M.cupons, nCpf = cpfSet.size, nItens = M.qtd;
    const subCli = temCli ? ` · ${fmt.int(nCpf)} de ${fmt.int(nCup)} cupons com cliente identificado (clique no CPF/CNPJ para abrir a ficha)` : '';
    // redesenho: o tamanho do período em números, antes da lista. O valor pago é a conta oficial (TS.metricas, sem taxas
    // nem itens de R$ 0,01 — o mesmo faturamento do Resumo), com preço cheio − descontos embaixo (CUP-DESC-01)
    const contaD = TS.contaDescontos(base);
    root.append(h('div', { class: 'cup-topo' }, TS.heroi([
      { rot: 'Cupons no período', num: fmt.int(nCup), linhas: [`${fmt.int(nItens)} ${nItens === 1 ? 'item vendido' : 'itens vendidos'}`], dica: 'Cada venda (cupom) do período escolhido nos filtros, a mesma conta dos Atendimentos do Resumo. Itens = quantidade vendida, a mesma base do PMA e do IPA. Não contam: linhas de taxa (serviço, entrega) e itens a R$ 0,01 (resgate de pontos, brinde); consumível sem controle de estoque (ex.: saco de amostra) entra no valor, mas não como item. Essas linhas aparecem na lista marcadas "não conta".' },
      { rot: 'Valor pago', num: fmt.brl0(M.vt), linhas: [contaD || 'sem descontos no período'], dica: 'O que os clientes pagaram no período, já com os descontos: o mesmo faturamento do Resumo (sem taxas e sem itens a R$ 0,01). Embaixo, a conta: preço cheio − descontos dados no caixa = pago.' },
      temCli ? { rot: 'Com cliente identificado', num: fmt.pct(nCup ? nCpf / nCup : null, 0), linhas: [`${fmt.int(nCpf)} de ${fmt.int(nCup)} cupons com CPF/CNPJ`], dica: 'Cupons em que a venda teve o CPF ou CNPJ do cliente (vêm dos XMLs das notas). Clique no CPF/CNPJ na lista para abrir a ficha do cliente.' } : null,
    ], { titulo: 'Vendas do período', cards: true })));
    if (modoCup === 'lista') {
      // cupons com desconto (CUP-DESC-02): o filtro mostra todos os itens desses cupons
      const cupDesc = new Set();
      for (const i of base) if (TS.contaFat(i) && temDesc(descLinha(i))) cupDesc.add(TS.chaveCupom(i));
      const det = base.filter((i) => !state.cupSoDesc || cupDesc.has(TS.chaveCupom(i))).map((i) => {
        const cl = cliDe(i);
        const conta = TS.contaFat(i);
        return { i, cupom: db.cupom[i], data: db.iso[i], produto: db.D.descricao[db.desc[i]] + naoConta(i), qtd: db.qtd[i], grupo: db.D.grupoC[db.grupoC[i]], cat: db.D.cat[db.cat[i]], vendedor: db.D.vendedor[db.vend[i]], vt: db.vt[i], desc: conta ? descLinha(i) : 0, un: conta ? unidadeTxt(i) : '', cl, doc: cl ? cl.cpf + ' ' + docTxt(cl.cpf) + ' ' + cl.nome : '' };
      });
      const valorL = (r) => { const v = valorDesc(r.vt || 0, r.desc, { cheioTxt: r.un, semDesc: r.un || null }); v.classList.add('empilha'); return v; }; // lista com 8 colunas: preço cheio e desconto em linhas (LARG-01)
      const tabDet = TS.table({
        cols: [
          // data e cupom na mesma célula: com as 9 colunas a lista rolava de lado no computador (PASSADA-2/LARG-01)
          { key: 'data', label: 'Data · cupom', align: 'l', title: 'Dia da venda e, embaixo, o número do cupom fiscal (NFC-e) emitido no caixa.', render: (r) => h('span', null, fmt.date(r.data), h('small', { class: 'est-tam' }, `cupom ${r.cupom}`)), sortVal: (r) => `${r.data} ${String(r.cupom).padStart(12, '0')}` },
          temCli ? { key: 'doc', label: 'CPF/CNPJ', align: 'l', title: 'CPF ou CNPJ informado na nota e o cliente do cadastro com esse documento. Vazio = venda sem CPF.', render: (r) => docCupom(r.cl), sortVal: (r) => r.doc } : null,
          { key: 'produto', label: 'Produto', align: 'l', wrap: true, title: 'Item vendido, como está no AppNext. "não conta" = taxa, item a R$ 0,01 ou consumível sem controle: aparece, mas fica fora dos totais.' },
          { key: 'qtd', label: 'Qtd', fmt: fmt.int, title: 'Quantidade do item no cupom (no chá a granel, os pacotes vendidos).' },
          // grupo e categoria na mesma célula: com o valor pago + desconto (CUP-DESC-01) a lista rolava de lado (LARG-01)
          { key: 'grupo', label: 'Grupo · categoria', align: 'l', wrap: true, title: 'Grupo do produto no AppNext, como sai nas vendas (o mesmo do filtro Grupo) e, embaixo, a categoria (o mesmo do filtro Categoria).', render: (r) => h('span', null, r.grupo || '—', r.cat ? h('small', { class: 'est-tam' }, r.cat) : null) },
          { key: 'vendedor', label: 'Vendedor', align: 'l', title: 'Quem está como vendedor do cupom na planilha de vendas do AppNext.' },
          { key: 'vt', label: 'Valor pago', render: valorL, fmt: fmt.brl, title: 'Valor do item já com o desconto, como entra no faturamento. Embaixo, o preço de cada unidade e, quando houve desconto, ele riscado e o desconto (R$ e %).' },
        ].filter(Boolean),
        rows: det, sortKey: 'data', pageSize: 50, maxHeight: 'free', search: 'Buscar produto, vendedor, CPF…', searchKeys: ['produto', 'vendedor', 'grupo', 'cat', 'doc', 'cupom'],
        // o total é das linhas mostradas (busca e "só com desconto"), pela conta oficial; sem filtro, os mesmos números de cima (CUP-TOT-01)
        total: (l) => { const m = l.length === base.length ? M : TS.metricas(l.map((r) => r.i)); return { data: `${fmt.int(m.cupons)} ${m.cupons === 1 ? 'cupom' : 'cupons'}`, vt: m.vt, qtd: m.qtd }; },
        // celular (LMOB-03): produto e valor em cima; quantidade, grupo, cupom, data, vendedora e cliente embaixo
        linhaMob: (r) => h('div', null,
          h('div', { class: 'lmob-l1' }, h('span', { class: 'lmob-nome' }, r.produto), h('span', { class: 'lmob-val' }, valorL(r))),
          h('div', { class: 'lmob-l2' }, h('span', null, `${fmt.int(r.qtd)} × ${r.grupo || r.cat || ''}`), h('span', null, `cupom ${r.cupom} · ${fmt.date(r.data)}`), h('span', null, TS.msgWpp.nomeProprio(r.vendedor) || r.vendedor),
            temCli && r.cl ? docCupom(r.cl) : null)),
        totalMob: (t) => h('div', { class: 'lmob-total lmob-l1' }, h('span', null, `${t.data} · ${fmt.int(t.qtd)} itens`), h('span', { class: 'lmob-val' }, fmt.brl(t.vt || 0))),
      });
      root.append(TS.cardWithTools('Cupons do período', 'Todos os itens vendidos' + subCli, h('div', { class: 'table-tools' }, tabDet.searchBox, segCup, chipSoDesc(cupDesc.size, () => TS.render())), tabDet));
    } else {
      const arv = arvoreCupons(base, temCli ? cliDe : null);
      root.append(TS.cardWithTools('Cupons do período', 'Clique em + no dia para ver os cupons e no cupom para ver os itens. Valor pago = o que o cliente pagou; embaixo, o preço cheio riscado e o desconto' + subCli, h('div', { class: 'table-tools' }, arv.busca, segCup), arv.tools, arv));
      nfsDaLoja().then((j) => { if (j && j.notas && j.notas.length) arv.marcarNFe(j.notas); });
    }
  };

  // CUP-DESC-01 (mockup aprovado pelo dono em 01/12/2026): valor pago em destaque e, embaixo, o preço cheio riscado e o
  // desconto (R$ e %); no item, o preço de cada unidade. Desconto da linha pela mesma regra de TS.descontos (core.js).
  const descLinha = (i) => { const db = TS.db; return Math.max(0, (db.du[i] || 0) * (TS.descontoPorUnidade() ? db.qtd[i] || 0 : 1)); };
  const temDesc = (d) => d > 0.004;
  /** valor pago + (embaixo) preço cheio riscado e "− R$ x (y%)"; sem desconto, `semDesc` (ex.: "2 × R$ 5,90") ou nada */
  function valorDesc(pago, desc, { cheioTxt, semDesc } = {}) {
    const det = temDesc(desc)
      ? h('span', { class: 'cup-det' }, h('s', { class: 'cup-cheio' }, cheioTxt || fmt.brl(pago + desc)), h('span', { class: 'cup-sep' }, ' · '), h('span', { class: 'cup-desc' }, `− ${fmt.brl(desc)} (${fmt.pct(desc / (pago + desc), 1)})`))
      : semDesc ? h('span', { class: 'cup-det' }, semDesc) : null;
    return h('span', { class: 'cup-val', title: temDesc(desc) ? `Preço cheio ${fmt.brl(pago + desc)} − desconto ${fmt.brl(desc)} = pago ${fmt.brl(pago)}` : null }, h('b', null, fmt.brl(pago)), det);
  }
  /** "2 × R$ 5,90" — o preço de cada unidade (antes o total da linha aparecia como se fosse o de cada um). É (pago + desconto) ÷ qtd,
   *  a mesma base do preço cheio do cupom: em ~2% das linhas do AppNext o valor da linha difere de qtd × valor unitário sem desconto
   *  na linha (ajuste no total do cupom) e a tela mostrava "1 × R$ 115" com pago R$ 100,04 sem explicar (CUP-DESC-03) */
  const unidadeTxt = (i) => { const db = TS.db, q = db.qtd[i] || 0, vu = q ? ((db.vt[i] || 0) + descLinha(i)) / q : 0; return `${fmt.int(q)} × ${fmt.brl(vu)}`; };

  /** botão "Só cupons com desconto (N)" (CUP-DESC-02): liga/desliga state.cupSoDesc e redesenha a lista */
  function chipSoDesc(n, depois) {
    const b = h('button', { type: 'button', class: 'chip' + (state.cupSoDesc ? ' on' : ''), 'aria-pressed': String(!!state.cupSoDesc), 'data-so-desc': '',
      title: 'Mostra só os cupons em que houve desconto no caixa (o valor pago ficou abaixo do preço cheio).' }, `Só cupons com desconto (${fmt.int(n)})`);
    b.addEventListener('click', () => { state.cupSoDesc = !state.cupSoDesc; b.classList.toggle('on', !!state.cupSoDesc); b.setAttribute('aria-pressed', String(!!state.cupSoDesc)); depois(); });
    return b;
  }

  /** Dia → Cupom fiscal → itens */
  /** linha que não entra na conta oficial (contas.js): mostrada na lista, marcada, fora dos totais */
  function naoContaTxt(i) {
    if (!TS.contaFat(i)) return TS.contas.ehCentavo(TS.db.vu[i]) ? 'item a R$ 0,01 (resgate de pontos ou brinde): não é venda' : 'linha de taxa (serviço ou entrega): não é venda';
    if (!TS.qtdItem(i) && TS.db.qtd[i]) return 'consumível sem controle de estoque: entra no valor, mas não conta como item';
    return '';
  }
  const naoConta = (i) => (naoContaTxt(i) ? ' · não conta' : '');
  const naoContaEl = (i) => { const t = naoContaTxt(i); return t ? h('small', { class: 'muted', title: t }, ' · não conta') : null; };
  /** HORA-ORDEM-01: cupons do dia pela hora; o que veio sem hora fica na ordem do número, junto do vizinho que tem hora
   *  (antes ia para o fim da lista: o cupom 9030, o primeiro do dia, aparecia depois do 9046) */
  function ordemDoDia(cups) {
    const porNum = [...cups].sort((a, b) => a.num - b.num);
    const chave = new Map();
    let ant = null;
    porNum.forEach((c, k) => {
      if (c.min != null) { chave.set(c, c.min); ant = c.min; return; }
      const prox = porNum.slice(k + 1).find((x) => x.min != null);
      chave.set(c, ant != null ? ant + 0.5 : prox ? prox.min - 0.5 : 9999);
    });
    return [...cups].sort((a, b) => chave.get(a) - chave.get(b) || a.num - b.num);
  }
  TS.cupomOrdemDoDia = ordemDoDia;
  function arvoreCupons(idx, cliDe) {
    const db = TS.db;
    const aberto = (state.cupAberto ||= new Set());
    let q = '', limite = 31, nfe = new Map();
    const hhmm = (m) => (m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
    const SEM_HORA = 'O AppNext não mandou a hora desta venda (nem o XML da nota, que o painel usa quando o relatório vem sem ela). O cupom fica na ordem do número.';
    const horaCel = (m) => (m == null ? h('span', { class: 'muted', title: SEM_HORA }, 'sem hora') : hhmm(m));
    // monta dias e cupons uma vez
    const dias = new Map();
    for (const i of idx) {
      const d = db.iso[i];
      let dia = dias.get(d);
      if (!dia) dias.set(d, (dia = { d, cupons: new Map(), vt: 0, qtd: 0, desc: 0 }));
      const k = TS.chaveCupom(i);
      let c = dia.cupons.get(k);
      if (!c) dia.cupons.set(k, (c = { k, num: db.cupom[i], loja: db.D.loja[db.loja[i]], min: db.min[i] ?? null, itens: [], vt: 0, qtd: 0, desc: 0, vend: new Set() }));
      const conta = TS.contaFat(i), vi = conta ? db.vt[i] || 0 : 0, qi = conta ? TS.qtdItem(i) : 0, di = conta ? descLinha(i) : 0;
      c.itens.push(i); c.vt += vi; c.qtd += qi; c.desc += di; dia.desc += di; if (conta) c.conta = true;
      if (c.min == null && db.min[i] != null) c.min = db.min[i];
      const v = db.D.vendedor[db.vend[i]];
      if (v && !/^SEM VENDEDOR$/i.test(v)) c.vend.add(v);
      dia.vt += vi; dia.qtd += qi;
    }
    // cupom só com linhas que não contam (só taxa ou só brinde a R$ 0,01) não é atendimento: fica na lista, fora da contagem
    for (const dia of dias.values()) dia.nCup = [...dia.cupons.values()].filter((c) => c.conta).length;
    const ordem = [...dias.values()].sort((a, b) => (a.d < b.d ? 1 : -1));
    const varias = new Set(idx.map((i) => db.loja[i])).size > 1;
    const tbl = h('table', { class: 't tree cupons-t' });
    const wrap = h('div', { class: 'table-wrap free' }, tbl);
    const mais = h('div', { class: 'pager' });
    const box = h('div', null, wrap, mais);
    const casa = (i) => {
      if (!q) return true;
      const cl = cliDe && cliDe(i);
      return TS.norm(db.D.descricao[db.desc[i]]).includes(q) || TS.norm(db.D.vendedor[db.vend[i]]).includes(q) || String(db.cupom[i]).includes(q) || TS.norm(db.D.grupoC[db.grupoC[i]]).includes(q)
        || (cl && (cl.cpf.includes(q.replace(/\D/g, '') || '#') || TS.norm(cl.nome).includes(q)));
    };
    const btn = (chave, rot) => {
      const open = aberto.has(chave);
      return h('button', { type: 'button', class: 'tree-btn', 'aria-expanded': String(open), 'aria-label': (open ? 'Recolher ' : 'Expandir ') + rot,
        onclick: () => { if (open) { for (const k of [...aberto]) if (k === chave || k.startsWith(chave + '|')) aberto.delete(k); } else aberto.add(chave); paint(); } }, open ? '−' : '+');
    };
    // celular (CUP-MOB-01, pedido do dono 24/11/2026): só a 1ª coluna aparece; cada linha leva embaixo do nome o que
    // estava nas outras colunas (hora, vendedora, CPF, itens) e o valor à direita, sem cortar o nome do item
    const mob = (esq, dir) => h('span', { class: 'cup-mob' }, h('span', { class: 'cup-mob-l' }, ...esq.filter(Boolean).flatMap((x, k) => (k ? [' · ', x] : [x]))), dir != null ? (typeof dir === 'string' ? h('b', { class: 'cup-mob-v' }, dir) : h('span', { class: 'cup-mob-v' }, dir)) : null);
    // "Só cupons com desconto" (CUP-DESC-02, pedido do dono de 01/12/2026)
    const nComDesc = ordem.reduce((s, dia) => s + [...dia.cupons.values()].filter((c) => c.conta && temDesc(c.desc)).length, 0);
    const cupOk = (c) => (!q || c.itens.some(casa)) && (!state.cupSoDesc || temDesc(c.desc));
    /** item: o pago; embaixo o preço de cada unidade (riscado, com o desconto, quando houve); taxa e brinde só o valor */
    const valorItem = (i) => (TS.contaFat(i) ? valorDesc(db.vt[i] || 0, descLinha(i), { cheioTxt: unidadeTxt(i), semDesc: unidadeTxt(i) }) : h('span', { class: 'cup-val' }, h('b', null, fmt.brl(db.vt[i] || 0))));
    function paint() {
      tbl.textContent = '';
      const d = TS.dica;
      tbl.append(h('thead', null, h('tr', null, h('th', { class: 'l sticky-col' }, 'Dia / Cupom / Produto', d('Abra o dia (+) para ver os cupons dele e o cupom para ver os itens vendidos.')), h('th', { class: 'l' }, 'Hora', d('Hora em que o cupom foi emitido no caixa.')), cliDe ? h('th', { class: 'l' }, 'CPF/CNPJ', d('CPF ou CNPJ informado na nota e o cliente do cadastro com esse documento. Vazio = venda sem CPF.')) : null, h('th', { class: 'l' }, 'Vendedor', d('Quem está como vendedor do cupom na planilha de vendas do AppNext.')), h('th', { class: 'l' }, 'Grupo', d('Grupo do produto no AppNext, como sai nas vendas.')), h('th', null, 'Cupons', d('Cupons do dia (atendimentos). Cupom só com itens que não contam fica fora.')), h('th', null, 'Itens', d('Itens vendidos, pela mesma conta do Resumo (sem as linhas marcadas "não conta").')), h('th', null, 'Valor pago', d('O que o cliente pagou, já com os descontos: a mesma conta do faturamento do Resumo. Embaixo, quando houve desconto, o preço cheio riscado e o desconto (R$ e % do preço cheio); no item, o preço de cada unidade.')))));
      const tb = h('tbody');
      let mostrados = 0, totC = 0, totI = 0, totV = 0, totD = 0;
      const filtra = q || state.cupSoDesc;
      const lista = filtra ? ordem.filter((dia) => [...dia.cupons.values()].some(cupOk)) : ordem;
      for (const dia of lista) {
        const cups = ordemDoDia([...dia.cupons.values()].filter(cupOk));
        const vt = filtra ? cups.reduce((s, c) => s + c.vt, 0) : dia.vt, qtd = filtra ? cups.reduce((s, c) => s + c.qtd, 0) : dia.qtd;
        const dd = filtra ? cups.reduce((s, c) => s + c.desc, 0) : dia.desc;
        const nC = filtra ? cups.filter((c) => c.conta).length : dia.nCup;
        totC += nC; totI += qtd; totV += vt; totD += dd;
        if (mostrados >= limite) continue;
        mostrados++;
        const kD = 'd' + dia.d;
        const wd = new Date(dia.d + 'T12:00:00Z').toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
        tb.append(h('tr', { class: 'lv0' }, h('td', { class: 'l sticky-col tree-l' }, h('span', { class: 'tree-cell' }, btn(kD, dia.d), h('span', null, `${fmt.date(dia.d)} · ${wd}`, mob([`${fmt.int(nC)} ${nC === 1 ? 'cupom' : 'cupons'}`, `${fmt.int(qtd)} ${qtd === 1 ? 'item' : 'itens'}`], valorDesc(vt, dd))))),
          h('td'), cliDe ? h('td') : null, h('td'), h('td'), h('td', null, fmt.int(nC)), h('td', null, fmt.int(qtd)), h('td', null, valorDesc(vt, dd))));
        if (!aberto.has(kD) && !q) continue;
        for (const c of cups) {
          const kC = `${kD}|${c.k}`;
          const nf = nfe.get(c.num + '|' + dia.d);
          tb.append(h('tr', { class: 'lv1' }, h('td', { class: 'l sticky-col tree-l n1' }, h('span', { class: 'tree-cell' }, btn(kC, 'cupom ' + c.num), h('span', null, nf ? h('span', null, 'Nota fiscal ', h('button', { type: 'button', class: 'cpf-link', title: `NF-e ${nf.numero}${nf.natOp ? ' · ' + nf.natOp : ''}${nf.dest && nf.dest.nome ? ' · ' + nf.dest.nome : ''}. Clique para ver a nota, o XML e o DANFE.`, onclick: (e) => { e.stopPropagation(); if (TS.abrirNFe) TS.abrirNFe(nf.chave); } }, String(c.num)), varias ? h('small', { class: 'muted' }, ` · ${c.loja}`) : null)
              : h('span', null, `Cupom ${c.num}`, varias ? h('small', { class: 'muted' }, ` · ${c.loja}`) : null),
              mob([c.min == null ? 'sem hora' : hhmm(c.min), [...c.vend].join(', ') || null, cliDe && cliDe(c.itens[0]) ? docCupom(cliDe(c.itens[0])) : null, `${fmt.int(c.qtd)} ${c.qtd === 1 ? 'item' : 'itens'}`], valorDesc(c.vt, c.desc))))),
            h('td', { class: 'l' }, horaCel(c.min)), cliDe ? h('td', { class: 'l' }, docCupom(cliDe(c.itens[0]))) : null, h('td', { class: 'l' }, [...c.vend].join(', ') || '—'), h('td'), h('td'), h('td', null, fmt.int(c.qtd)), h('td', null, valorDesc(c.vt, c.desc))));
          if (!aberto.has(kC)) continue;
          for (const i of c.itens) {
            tb.append(h('tr', { class: 'lv2' + (casa(i) ? '' : ' fora') }, h('td', { class: 'l sticky-col tree-l n2 wrap' }, h('span', { class: 'tree-cell' }, h('span', { class: 'tree-sp' }), h('span', null, db.D.descricao[db.desc[i]], naoContaEl(i),
                mob([db.D.vendedor[db.vend[i]], db.D.grupoC[db.grupoC[i]]], valorItem(i))))),
              h('td'), cliDe ? h('td') : null, h('td', { class: 'l' }, db.D.vendedor[db.vend[i]]), h('td', { class: 'l' }, db.D.grupoC[db.grupoC[i]]), h('td'), h('td', null, fmt.int(db.qtd[i])), h('td', null, valorItem(i))));
          }
        }
      }
      if (!lista.length) tb.append(h('tr', null, h('td', { colspan: cliDe ? 8 : 7, class: 'l muted' }, 'Nada encontrado.')));
      tbl.append(tb, h('tfoot', null, h('tr', null, h('td', { class: 'l sticky-col' }, `Total · ${fmt.int(lista.length)} dias`, mob([`${fmt.int(totC)} cupons`, `${fmt.int(totI)} itens`], valorDesc(totV, totD))), h('td'), cliDe ? h('td') : null, h('td'), h('td'), h('td', null, fmt.int(totC)), h('td', null, fmt.int(totI)), h('td', null, valorDesc(totV, totD)))));
      mais.textContent = '';
      if (lista.length > limite) mais.append(`Mostrando ${limite} de ${lista.length} dias `, h('button', { type: 'button', class: 'btn', onclick: () => { limite += 31; paint(); } }, 'Mostrar mais dias'));
    }
    const busca = h('input', { class: 'f-input', type: 'search', placeholder: cliDe ? 'Buscar produto, vendedor, cupom, CPF…' : 'Buscar produto, vendedor, cupom…' });
    busca.addEventListener('input', TS.debounce(() => { q = TS.norm(busca.value.trim()); paint(); }, 250));
    paint();
    box.busca = busca;
    // NF-e (modelo 55) com o mesmo número e data de um cupom: a linha vira "NF-e nº" com o link para a nota
    box.marcarNFe = (notas) => {
      nfe = new Map();
      const porNum = new Map();
      for (const n of notas) if (n.situacao !== 'cancelada') (porNum.get(n.numero) || porNum.set(n.numero, []).get(n.numero)).push(n);
      for (const dia of ordem) for (const c of dia.cupons.values()) {
        const cand = porNum.get(c.num);
        if (!cand) continue;
        const d0 = TS.isoToDay(dia.d);
        const n = cand.map((x) => ({ x, dd: Math.abs(TS.isoToDay(x.data) - d0) })).filter((y) => y.dd <= 3).sort((a, b) => a.dd - b.dd)[0];
        if (n) nfe.set(c.num + '|' + dia.d, n.x);
      }
      if (tbl.isConnected) paint();
    };
    box.tools = h('div', { class: 'table-tools', style: { marginBottom: '8px' } },
      h('button', { type: 'button', class: 'btn', onclick: () => { ordem.slice(0, limite).forEach((d) => aberto.add('d' + d.d)); paint(); } }, 'Abrir dias'),
      h('button', { type: 'button', class: 'btn', onclick: () => { ordem.slice(0, limite).forEach((d) => { aberto.add('d' + d.d); d.cupons.forEach((c) => aberto.add(`d${d.d}|${c.k}`)); }); paint(); } }, 'Expandir tudo'),
      h('button', { type: 'button', class: 'btn', onclick: () => { aberto.clear(); paint(); } }, 'Recolher'),
      chipSoDesc(nComDesc, () => paint()));
    return box;
  }

  // ======================= PROMOÇÃO =======================
  TS.pages.promocao = function (root) {
    const db = TS.db, f = state.f, N = state.promo.dias;
    root.append(cabecalho('Promoção', 'Compara o período escolhido com os dias imediatamente anteriores'));
    // sugestões para a próxima promoção (validade dos lotes): logo abaixo dos números do período
    const sugestoes = TS.validade ? TS.validade.secaoPromocao(state.loja) : null;
    if (f.de == null) { root.append(h('div', { class: 'notice' }, 'Escolha um período (por exemplo, as datas da promoção) para comparar com os dias anteriores.'), sugestoes || ''); return; }
    // faturamento da loja: com as vendas sem vendedor (definição única)
    const excl = (idx) => idx;
    const atual = excl(TS.filtrar());
    const ant = excl(TS.filtrar({ de: f.de - N, ate: f.de - 1 }));
    const a = TS.indicadores(atual), p = TS.indicadores(ant);
    const desc = (idx) => TS.descontos(idx);
    const rel = (x, y) => (y ? x / y - 1 : null);
    // totais (faturamento, atendimentos) com períodos de tamanhos diferentes: a variação é pela média por dia
    const diasAtual = Math.max(1, Math.min(f.ate ?? db.maxDay, db.maxDay) - f.de + 1);
    const colDia = (lab, va, vp, fm) => ({ rot: lab, num: fm(va), linhas: [h('span', null, TS.deltaSpan(rel(va / diasAtual, vp / N)), ` por dia · antes ${fm(vp)} em ${N} dias`)],
      dica: `Variação da média por dia: ${fm(va / diasAtual)}/dia em ${diasAtual} dia(s) contra ${fm(vp / N)}/dia nos ${N} dias anteriores` });
    // redesenho: herói com faturamento, atendimentos e ticket médio do período × antes; PMA e IPA numa grade de apoio
    root.append(TS.heroi([
      colDia('Faturamento', a.vt, p.vt, fmt.brl0),
      colDia('Atendimentos', a.cupons, p.cupons, fmt.int),
      { rot: 'TKM', num: fmt.brl(a.tkm), linhas: [h('span', null, TS.deltaSpan(rel(a.tkm, p.tkm)), ` · antes ${fmt.brl(p.tkm)}`)], dica: 'Ticket médio: faturamento ÷ cupons, no período e nos dias anteriores.' },
    ], { titulo: 'Período × dias anteriores', cards: true,
      legenda: `Comparado com ${fmt.date(TS.dayToIso(f.de - N))} a ${fmt.date(TS.dayToIso(f.de - 1))} (os ${N} dias antes de ${fmt.date(TS.dayToIso(f.de))})`,
      extra: [ // 2ª passada: PMA e IPA como linhas do herói (levam à tabela por vendedor)
        apoioHeroi([
          { rot: 'PMA', num: fmt.brl(a.pma), vars: h('span', null, TS.deltaSpan(rel(a.pma, p.pma)), ` · antes ${fmt.brl(p.pma)}`), dica: 'Preço médio por item: faturamento ÷ itens', onclick: () => document.getElementById('pr-vend')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
          { rot: 'IPA', num: fmt.n2(a.ipa), vars: h('span', null, TS.deltaSpan(rel(a.ipa, p.ipa)), ` · antes ${fmt.n2(p.ipa)}`), dica: 'Itens por atendimento: itens ÷ cupons', onclick: () => document.getElementById('pr-vend')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
        ])] }));
    if (sugestoes) root.append(sugestoes);

    // lucro antes × durante × depois (custo do estoque; só admin e franqueado com uma loja escolhida)
    if (TS.cartaoLucroPromo && TS.podeContabilidade && TS.podeContabilidade() && state.loja && state.loja !== 'todas') {
      const fimP = f.ate ?? db.maxDay;
      const diasDur = fimP - f.de + 1;
      const fimDepois = Math.min(db.maxDay, fimP + N);
      const depois = fimDepois > fimP ? excl(TS.filtrar({ de: fimP + 1, ate: fimDepois })) : [];
      root.append(h('div', { class: 'mt' }, TS.cartaoLucroPromo({ antes: ant, durante: atual, depois, diasAntes: N, diasDurante: diasDur, diasDepois: fimDepois - fimP })));
    }
    const vendA = TS.agrupar(atual, (i) => db.vend[i]), vendP = TS.agrupar(ant, (i) => db.vend[i]);
    const ids = new Set([...vendA.keys(), ...vendP.keys()]);
    const rows = [...ids].map((v) => {
      const x = TS.indicadores(vendA.get(v) || []), y = TS.indicadores(vendP.get(v) || []);
      return {
        vendedor: db.D.vendedor[v], cup: x.cupons, cupP: y.cupons, tkm: x.tkm, tkmP: y.tkm, dTkm: rel(x.tkm, y.tkm), pma: x.pma, pmaP: y.pma, dPma: rel(x.pma, y.pma),
        ipa: x.ipa, ipaP: y.ipa, dIpa: rel(x.ipa, y.ipa), desc: desc(vendA.get(v) || []), descP: desc(vendP.get(v) || []), vt: x.vt, vtP: y.vt, dVt: rel(x.vt / diasAtual, y.vt / N),
      };
    });
    // 2ª passada (23/11/2026): uma coluna por indicador, sem rolar para o lado — o valor de agora e, embaixo, a variação e o "antes"
    const comAntes = (fm, kAntes, kVar, porDia) => (v, r) => h('span', { class: 'vp2-cel' }, fm(v),
      h('small', { class: 'muted' }, kVar && r[kVar] != null ? h('span', { class: r[kVar] > 0 ? 'pos' : r[kVar] < 0 ? 'neg' : '' }, fmt.delta(r[kVar]) + (porDia ? '/dia' : '')) : null,
        kVar && r[kVar] != null ? ' · ' : null, `antes ${fm(r[kAntes])}`));
    const tab = TS.table({
      cols: [
        { key: 'vendedor', label: 'Vendedor', align: 'l', sticky: true, wrap: true, title: 'Quem está como vendedor dos cupons na planilha de vendas do AppNext. Venda sem vendedor aparece numa linha própria.' },
        { key: 'vt', label: 'Faturamento', fmt: comAntes(fmt.brl, 'vtP', 'dVt', true), title: `Faturamento no período e, embaixo, a variação da média por dia contra os ${N} dias anteriores e o faturamento "antes".` },
        { key: 'cup', label: 'Cupons', fmt: comAntes(fmt.int, 'cupP'), title: `Cupons no período e, embaixo, os dos ${N} dias anteriores.` },
        { key: 'tkm', label: 'TKM', fmt: comAntes(fmt.brl, 'tkmP', 'dTkm'), title: 'Ticket médio (faturamento ÷ cupons) e, embaixo, a variação e o de antes.' },
        { key: 'pma', label: 'PMA', fmt: comAntes(fmt.brl, 'pmaP', 'dPma'), title: 'Preço médio por item (faturamento ÷ itens) e, embaixo, a variação e o de antes.' },
        { key: 'ipa', label: 'IPA', fmt: comAntes(fmt.n2, 'ipaP', 'dIpa'), title: 'Itens por atendimento (itens ÷ cupons) e, embaixo, a variação e o de antes.' },
        { key: 'desc', label: 'Descontos', fmt: comAntes(fmt.brl, 'descP'), title: `Descontos dados no período e, embaixo, nos ${N} dias anteriores.` },
      ],
      rows, sortKey: 'vt',
      // celular (LMOB-03): faturamento e a variação por dia em cima; cupons e indicadores com a variação embaixo
      linhaMob: (r) => {
        const d = (x) => (x == null ? null : h('span', { class: x > 0 ? 'pos' : x < 0 ? 'neg' : '' }, ' ' + fmt.delta(x)));
        return h('div', null,
          h('div', { class: 'lmob-l1' }, h('span', { class: 'lmob-nome' }, TS.msgWpp.nomeProprio(r.vendedor) || r.vendedor), h('span', { class: 'lmob-val' }, fmt.brl(r.vt || 0), r.dVt != null ? h('small', null, d(r.dVt), '/dia') : null)),
          h('div', { class: 'lmob-l2' }, h('span', null, `antes ${fmt.brl(r.vtP || 0)}`), h('span', null, `${fmt.int(r.cup || 0)} cupons (antes ${fmt.int(r.cupP || 0)})`)),
          h('div', { class: 'lmob-l2' }, h('span', null, `TKM ${r.tkm != null ? fmt.brl(r.tkm) : '—'}`, d(r.dTkm)), h('span', null, `PMA ${r.pma != null ? fmt.brl(r.pma) : '—'}`, d(r.dPma)), h('span', null, `IPA ${r.ipa != null ? fmt.n2(r.ipa) : '—'}`, d(r.dIpa))));
      },
      totalMob: (t) => h('div', { class: 'lmob-total lmob-l1' }, h('span', null, 'Total'), h('span', { class: 'lmob-val' }, fmt.brl(t.vt || 0))),
      total: { vendedor: 'Total', cup: a.cupons, cupP: p.cupons, tkm: a.tkm, tkmP: p.tkm, dTkm: rel(a.tkm, p.tkm), pma: a.pma, pmaP: p.pma, dPma: rel(a.pma, p.pma), ipa: a.ipa, ipaP: p.ipa, dIpa: rel(a.ipa, p.ipa), desc: desc(atual), descP: desc(ant), vt: a.vt, vtP: p.vt, dVt: rel(a.vt / diasAtual, p.vt / N) },
    });
    const cardVend = TS.card('Período atual × anterior', `"Antes" = os ${N} dias imediatamente anteriores ao período · a variação do faturamento é pela média por dia (${diasAtual} dia(s) agora × ${N} antes)`, tab);
    cardVend.id = 'pr-vend';
    root.append(TS.section('Por vendedor'), cardVend);

    const rowsS = rows.filter((r) => r.tkm != null || r.tkmP != null).sort((x, y) => (y.vt || 0) - (x.vt || 0));
    if (rowsS.length > 1) rowsS.push({ vendedor: 'Média da loja', tkm: a.tkm, tkmP: p.tkm, media: true });
    const corS = (cor) => rowsS.map((r) => (r.media ? TS.alpha(cor, .5) : cor));
    root.append(h('div', { class: 'mt' }, TS.card('TKM antes e durante', 'Por vendedor · última coluna = TKM da loja', TS.chart({
      type: 'bar',
      data: { labels: rowsS.map((r) => r.vendedor), datasets: [
        { label: 'Antes', data: rowsS.map((r) => r.tkmP), backgroundColor: corS('#A9C5A0'), borderColor: '#A9C5A0', borderWidth: rowsS.map((r) => (r.media ? 1.5 : 0)), borderRadius: 4 },
        { label: 'Período', data: rowsS.map((r) => r.tkm), backgroundColor: corS('#2C5234'), borderColor: '#2C5234', borderWidth: rowsS.map((r) => (r.media ? 1.5 : 0)), borderRadius: 4 },
      ] },
      options: { plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmt.brl(c.raw)}` } } }, scales: { y: TS.axisNum(fmt.brl0), x: TS.axisCat } },
    }))));
  };
})();
