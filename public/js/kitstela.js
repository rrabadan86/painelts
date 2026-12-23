/* Produtos → Kits e Sets (KIT-06…, pedido do dono de 16/12/2026): a receita de cada produto montado de outros — os itens e os
   chás de dentro — que entra no custo da Rentabilidade, dos Preços, do Resultado e no ritmo de venda do Estoque e do Pedido (o saldo do estoque é sempre o do AppNext: a receita não mexe nele).
   Do AppNext (a Composição dos Produtos Compostos, lida pelo robô) ou feita aqui (kit de baixa manual, ou "chá à escolha").
   Admin, franqueado e gerente com a tela; a vendedora nunca (mostra custo). A conta é só public/js/kits.js (TS.kits). */
(function () {
  const { h, fmt, state } = TS;
  const K = () => TS.kits;
  const PARECE_KIT = /\b(set|kit|pack|box|caixa|combo|presente|cesta)\b/i;

  async function api(met, url, corpo) {
    const r = await fetch(TS.api(url), { method: met, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Painel': '1' }, body: corpo ? JSON.stringify(corpo) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Não deu certo.');
    return j;
  }

  // apresentação: as mudanças ficam só nesta aba (nada é gravado)
  const demoMud = new Map();
  function aplicarDemo(d, b) {
    const k = d.kits.find((x) => x.cod === b.cod);
    if (b.versao) {
      const v = { ...b.versao, origem: 'painel', desde: b.versao.desde || null };
      if (k) { k.versoes = k.versoes.filter((x) => !(x.origem === 'painel' && (x.desde || null) === v.desde)).concat(v).sort((a, c) => String(a.desde || '').localeCompare(String(c.desde || ''))); k.fora = false; }
      else d.kits.push({ cod: b.cod, nome: b.nome || b.cod, grupo: '', versoes: [v] });
    } else if (k && b.fora !== undefined) k.fora = !!b.fora;
    else if (k && b.removerDesde !== undefined) { k.versoes = k.versoes.filter((x) => !(x.origem === 'painel' && (x.desde || null) === (b.removerDesde || null))); if (!k.versoes.length) d.kits.splice(d.kits.indexOf(k), 1); }
    demoMud.set(state.loja, d);
  }
  /** grava uma mudança e devolve a lista nova; o motor de custos refaz as contas com a receita nova */
  async function alterar(loja, d, b) {
    if (TS.demo) { aplicarDemo(d, b); TS.avisar('Apresentação: a mudança fica só nesta página.'); }
    else Object.assign(d, await api('PUT', `kits?loja=${encodeURIComponent(loja)}`, b));
    // o motor de custos da loja lê os kits de /api/estoque: busca de novo para Rentabilidade, Preços e Resultado verem a receita nova
    try { const x = await TS.estoqueBuscar(loja, true); x.kits = { kits: Object.fromEntries(d.kits.filter((k) => !k.fora && !k.pacote && k.versoes.length).map((k) => [k.cod, k])), outros: d.kits.filter((k) => k.fora || k.pacote).map((k) => k.cod) }; } catch { /* a tela mostra o que tem */ }
    return d;
  }

  TS.pages.kits = function (root) {
    if (TS.subGrupo) root.append(TS.subGrupo('kits'));
    root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', { class: 'page-title' }, 'Kits e Sets'),
      h('div', { class: 'page-sub' }, 'O que vai dentro de cada kit, set ou pack: os itens e os chás entram no custo da Rentabilidade, dos Preços e do Resultado e no ritmo de venda do Pedido. O saldo do estoque não muda: é sempre o do AppNext.'))));
    if (!state.loja || state.loja === 'todas') { root.append(h('div', { class: 'notice' }, 'Cada loja tem os seus kits: escolha uma loja no seletor do topo.')); return; }
    const corpo = h('div', null, h('div', { class: 'card' }, h('div', { class: 'loading' }, h('div', null, h('div', { class: 'spinner' }), h('p', null, 'Buscando os kits…')))));
    root.append(corpo);
    const loja = state.loja;
    Promise.all([TS.demo && demoMud.has(loja) ? demoMud.get(loja) : api('GET', `kits?loja=${encodeURIComponent(loja)}`), TS.estoqueBuscar(loja), TS.custosLoja()])
      .then(([d, x, M]) => { if (corpo.isConnected) pintar(corpo, loja, d, x, M); })
      .catch((e) => corpo.replaceChildren(h('div', { class: 'notice err' }, e.message)));
  };

  /** vendas dos últimos 90 dias por código: { cod, nome, qtd, vt } */
  function vendidos90() {
    const db = TS.db, m = new Map();
    if (!db || !db.n) return m;
    const ini = db.maxDay - 89;
    for (let i = 0; i < db.n; i++) {
      if (db.day[i] < ini || !TS.contaFat(i)) continue;
      const cod = db.D.cod ? String(db.D.cod[db.cod[i]] ?? '') : '';
      const nome = db.D.descricao[db.desc[i]];
      const k = cod || 'n:' + nome;
      const x = m.get(k) || m.set(k, { cod, nome, qtd: 0, vt: 0 }).get(k);
      x.qtd += db.qtd[i] || 0; x.vt += db.vt[i] || 0;
    }
    return m;
  }

  /** vendidos nos últimos 90 dias com nome de kit (set, kit, pack…) e sem receita — a mesma conta da tela e do aviso do Início */
  function semReceitaDe(temKit, porCod, vend = vendidos90()) {
    return [...vend.values()].filter((v) => v.cod && !temKit.has(v.cod) && PARECE_KIT.test(v.nome) && !(porCod.get(v.cod) && porCod.get(v.cod).un === 'Kg'))
      .map((v) => ({ cod: v.cod, nome: v.nome, qtd: v.qtd, vt: v.vt, semReceita: true })).sort((a, b) => b.vt - a.vt);
  }
  /** aviso do Início (KIT-09): kits vendidos sem receita — o custo deles fica só o do próprio produto */
  TS.kitsAvisos = async function (lista) {
    if (!state.loja || state.loja === 'todas' || !(TS.paginas ? TS.paginas() : []).includes('kits')) return;
    const x = await TS.estoqueBuscar(state.loja);
    if (!x || !x.estoque || !x.estoque.itens) return;
    const k = x.kits || {};
    const tem = new Set([...Object.keys(k.kits || {}), ...(k.outros || [])]);
    const s = semReceitaDe(tem, new Map(x.estoque.itens.map((i) => [String(i.cod), i])));
    if (!s.length) return;
    lista.push({ nivel: 'warn', id: 'kits-sem-receita', titulo: `${fmt.int(s.length)} ${s.length === 1 ? 'kit vendido' : 'kits vendidos'} sem montagem`,
      texto: s.slice(0, 4).map((v) => v.nome).join(', ') + (s.length > 4 ? ` e mais ${s.length - 4}` : '') + '. Sem a montagem, o custo dos itens de dentro fica de fora da Rentabilidade e do Resultado.',
      link: '#kits', ir: 'montar o kit ›', antes: () => { state.kitAba = 'sem'; } });
  };
  function custoAgora(v, porCod, M) {
    const de = (cod) => { const it = porCod.get(String(cod)); return it && it.custo > 0 ? { v: it.custo, est: false } : null; };
    const ch = v && v.cha && M && M.pesosCha ? K().chaMedio(M.pesosCha(), de) : null;
    const mi = v && v.mini && M && M.pesosMini ? K().chaMedio(M.pesosMini(), de) : null;
    return K().custo(v, de, ch, mi);
  }
  const resumoItens = (v) => {
    if (!v) return '—';
    const fix = (v.itens || []).filter((x) => !x.escolha).length, esc = (v.itens || []).filter((x) => x.escolha).length;
    return [fix ? `${fix} ${fix === 1 ? 'item' : 'itens'}` : '', esc ? `leva ${K().nEscolhas(v)} de ${esc} opções` : '', v.cha ? `${v.cha.n} chás à escolha de ${v.cha.g} g` : '', v.mini ? `${v.mini.n} ${v.mini.n === 1 ? 'minitin' : 'minitins'} à escolha` : ''].filter(Boolean).join(' · ');
  };
  const nomeFalta = (cod, porCod, v) => (cod === 'minitin' ? 'minitin à escolha (nenhum minitin com custo e saldo no estoque)' : cod === 'chá' ? 'chá à escolha (sem venda de chá a granel em 90 dias)' : ((v.itens || []).find((x) => x.cod === cod) || {}).nome || (porCod.get(cod) || {}).desc || `cód. ${cod}`);

  function pintar(corpo, loja, d, x, M) {
    const repintar = () => pintar(corpo, loja, d, x, M);
    const estoque = (x && x.estoque && x.estoque.itens) || [];
    const porCod = new Map(estoque.map((i) => [String(i.cod), i]));
    const preco = new Map((((x && x.tabela) || {}).itens || []).map((t) => [String(t.cod), t]));
    const hoje = TS.hojeSP();
    const vend = vendidos90();
    const vendDe = (k) => vend.get(k.cod) || [...vend.values()].find((v) => !v.cod && TS.norm(v.nome) === TS.norm(k.nome)) || null;
    const linhas = d.kits.filter((k) => !k.pacote).map((k) => {
      const v = K().versaoNoDia(k, hoje), c = custoAgora(v, porCod, M), t = preco.get(k.cod), vd = vendDe(k);
      const pv = t && t.preco > 0 ? t.preco : vd && vd.qtd > 0 ? vd.vt / vd.qtd : null;
      return { k, v, cod: k.cod, nome: k.nome, grupo: k.grupo || '', origem: v ? v.origem : '', custo: c.v, falta: c.falta, preco: pv, margem: pv > 0 && c.v != null ? (pv - c.v) / pv : null, qtd: vd ? vd.qtd : 0, fora: !!k.fora };
    });
    const semReceita = semReceitaDe(new Set(d.kits.map((k) => k.cod)), porCod, vend);
    const ativos = linhas.filter((r) => !r.fora), semCusto = ativos.filter((r) => r.custo == null);
    const leit = d.leitura;
    const heroi = TS.heroi([
      { rot: 'Kits com montagem', num: fmt.int(ativos.length), dica: 'Kits que entram nas contas com os itens de dentro: os do AppNext (Produtos Compostos, lidos pelo robô) e os feitos aqui.',
        linhas: [`${fmt.int(ativos.filter((r) => r.origem === 'appnext').length)} do AppNext · ${fmt.int(ativos.filter((r) => r.origem === 'painel').length)} feitos no painel`] },
      { rot: 'Sem custo completo', num: fmt.int(semCusto.length), estado: semCusto.length ? 'ruim' : 'bom', dica: 'Kits com algum item sem custo no estoque do AppNext (ou fora da planilha de estoque): o kit fica sem custo e aparece em "Sem custo" da Rentabilidade.',
        linhas: [semCusto.length ? h('button', { type: 'button', class: 'link-btn', onclick: () => { state.kitAba = 'semcusto'; repintar(); } }, 'ver quais ›') : 'todos com custo'] },
      { rot: 'Parecem kit, sem montagem', num: fmt.int(semReceita.length), estado: semReceita.length ? 'ruim' : 'bom', dica: 'Produtos vendidos nos últimos 90 dias com "set", "kit", "pack", "box", "caixa", "combo" ou "presente" no nome e sem montagem: o custo deles é só o do próprio produto no AppNext (ou nenhum).',
        linhas: [semReceita.length ? h('button', { type: 'button', class: 'link-btn', onclick: () => { state.kitAba = 'sem'; repintar(); } }, 'montar o kit ›') : 'nenhum'] },
    ]);
    const info = h('div', { class: 'muted kit-leitura' }, leit && leit.em
      ? `Composição do AppNext lida em ${new Date(leit.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })} (${fmt.int(leit.lidos)} produtos compostos${leit.falhas ? `, ${fmt.int(leit.falhas)} não lidos` : ''}).`
      : 'A composição do AppNext ainda não foi lida nesta loja: os kits do AppNext aparecem depois da primeira leitura do robô (uma vez por semana).', ' ',
    TS.dica('Pacote de chá a granel (50 g, 100 g…) não aparece aqui: o painel já calcula pela matéria-prima e a embalagem. Uma montagem nova vale a partir da data escolhida: as vendas de antes continuam com a montagem de antes.'));
    const aba = state.kitAba || 'todos';
    const abas = [
      ['Com montagem (' + fmt.int(ativos.length) + ')', 'todos', 'Os kits que entram nas contas com os itens de dentro.'],
      ['Sem custo (' + fmt.int(semCusto.length) + ')', 'semcusto', 'Algum item da montagem está sem custo no estoque: corrija o custo no AppNext ou a montagem.'],
      ['Sem montagem (' + fmt.int(semReceita.length) + ')', 'sem', 'Vendidos nos últimos 90 dias, com nome de kit, sem montagem.'],
      ['Tirados das contas (' + fmt.int(linhas.length - ativos.length) + ')', 'fora', 'Produtos compostos que você tirou das contas (o custo volta a ser o do próprio produto).'],
    ];
    const rows = aba === 'sem' ? semReceita : aba === 'fora' ? linhas.filter((r) => r.fora) : aba === 'semcusto' ? semCusto : ativos;
    const cols = aba === 'sem' ? [
      { key: 'nome', label: 'Produto', align: 'l', sticky: true, wrap: true, title: 'O produto vendido, com o código do AppNext.', render: (r) => h('div', null, h('b', null, r.nome), h('small', { class: 'muted' }, ` cód. ${r.cod}`)) },
      { key: 'qtd', label: 'Vendidos (90 dias)', title: 'Quantas unidades saíram nos últimos 90 dias.', render: (r) => fmt.int(r.qtd) },
      { key: 'vt', label: 'Faturamento (90 dias)', title: 'Quanto este produto vendeu nos últimos 90 dias.', render: (r) => fmt.brl(r.vt) },
      { key: 'acao', label: 'Ação', labelMob: '', title: 'Monte o kit: os chás e os acessórios de dentro.', sortVal: () => 0, render: (r) => h('button', { type: 'button', class: 'btn', onclick: () => editor(loja, d, { cod: r.cod, nome: r.nome, versoes: [] }, porCod, preco, M, repintar) }, '+ Montar o kit') },
    ] : [
      { key: 'nome', label: 'Kit', align: 'l', sticky: true, wrap: true, title: 'O produto vendido. Embaixo, o código, o grupo e de onde vem a montagem: AppNext (Produtos Compostos) ou feita no painel.',
        render: (r) => h('div', null, h('b', null, r.nome), ' ', r.origem ? h('span', { class: 'badge ' + (r.origem === 'appnext' ? 'cinza' : 'ok'), title: r.origem === 'appnext' ? 'Montagem lida da Composição do produto no AppNext.' : 'Montagem feita no painel.' }, r.origem === 'appnext' ? 'AppNext' : 'painel') : null,
          h('small', { class: 'muted' }, [`cód. ${r.cod}`, r.grupo].filter(Boolean).join(' · '))) },
      { key: 'itens', label: 'O que vai dentro', align: 'l', wrap: true, title: 'Os itens fixos, as opções (a cliente leva N entre elas) e os chás e minitins à escolha da loja.', sortVal: (r) => resumoItens(r.v), render: (r) => resumoItens(r.v) },
      { key: 'custo', label: 'Custo', title: 'Custo de 1 kit hoje: a soma dos itens pelo custo do estoque; item à escolha pela média das opções; chá à escolha pelo custo médio do quilo dos chás a granel que a loja mais vende (90 dias).',
        render: (r) => (r.custo != null ? fmt.brl(r.custo) : h('span', { class: 'neg', title: 'Sem custo: ' + r.falta.map((c) => nomeFalta(c, porCod, r.v)).join(', ') }, 'falta custo')) },
      { key: 'margem', label: 'Preço e margem', title: 'Preço de venda: o do cadastro do AppNext (Produtos Compostos); sem cadastro, o preço médio das vendas dos últimos 90 dias. Embaixo, a margem bruta: preço menos o custo do kit, sobre o preço (a mesma conta da tela Preços).',
        render: (r) => (r.preco ? h('div', null, fmt.brl(r.preco), h('small', { class: 'muted kit-mg' }, r.margem != null ? h('span', { class: r.margem < 0.4 ? 'neg' : '' }, `margem ${fmt.pct(r.margem)}`) : 'margem —')) : '—') },
      { key: 'qtd', label: 'Vendidos em 90 dias', title: 'Quantos kits saíram nos últimos 90 dias.', render: (r) => fmt.int(r.qtd) },
      { key: 'acao', label: 'Ação', labelMob: '', title: 'Ver a montagem e mudar; "Tirar das contas" faz o custo voltar a ser o do próprio produto (dá para voltar na aba "Tirados das contas").', sortVal: () => 0,
        render: (r) => h('div', { class: 'kit-acoes' }, h('button', { type: 'button', class: 'btn', onclick: () => editor(loja, d, r.k, porCod, preco, M, repintar) }, 'Ver montagem'),
          h('button', { type: 'button', class: 'link-btn', title: r.fora ? 'O kit volta a contar pela montagem.' : 'O custo volta a ser o do próprio produto no AppNext.', onclick: () => foraDasContas(r) }, r.fora ? 'Voltar às contas' : 'Tirar das contas')) },
    ];
    /** "Tirar das contas" / "Voltar às contas" direto da linha (o mesmo da janela da montagem) */
    async function foraDasContas(r) {
      try { await alterar(loja, d, { cod: r.cod, fora: !r.fora }); repintar(); } catch (e) { TS.avisar(e.message); }
    }
    const novo = h('button', { type: 'button', class: 'btn primary', onclick: () => escolherProduto(loja, d, x, porCod, preco, M, repintar) }, '+ Novo kit');
    corpo.replaceChildren(heroi, info,
      TS.card('Kits e Sets', null, h('div', { class: 'kit-topo' }, TS.seg(abas, aba, (v) => { state.kitAba = v; repintar(); }), novo),
        TS.table({ cols, rows, sortKey: aba === 'sem' ? 'vt' : 'qtd', sortDir: 'desc', maxHeight: 'free', cls: 'kit-t est-t-larga', search: 'Procurar kit…', searchKeys: ['nome', 'cod', 'grupo'], pageSize: 50,
          empty: aba === 'sem' ? 'Nenhum produto com nome de kit vendido sem montagem. 👏' : aba === 'semcusto' ? 'Todos os kits com custo. 👏' : aba === 'fora' ? 'Nenhum kit tirado das contas.' : 'Nenhum kit com montagem ainda. Use "+ Novo kit" ou espere a leitura do AppNext.',
          linhaMob: aba === 'sem' ? { nome: 'nome', val: 'vt', l2: ['qtd'], l3: ['acao'] } : { nome: 'nome', val: 'custo', l2: ['itens', 'margem'], l3: ['acao'] } })));
  }

  /** "+ Novo kit": o produto vendido (do cadastro do AppNext ou das vendas) */
  function escolherProduto(loja, d, x, porCod, preco, M, repintar) {
    const opcoes = new Map();
    for (const t of ((x && x.tabela) || {}).itens || []) opcoes.set(String(t.cod), t.desc);
    for (const v of vendidos90().values()) if (v.cod && !opcoes.has(v.cod)) opcoes.set(v.cod, v.nome);
    const fundo = h('div', { class: 'cp-modal-bg ts-aviso-bg' }), sair = () => fundo.remove();
    const dl = h('datalist', { id: 'kit-prods' }, ...[...opcoes].map(([c, n]) => h('option', { value: `${n} · ${c}` })));
    const inp = h('input', { class: 'f-input', list: 'kit-prods', placeholder: 'Procure o kit pelo nome…', 'aria-label': 'Produto do kit' });
    const erro = h('small', { class: 'neg', role: 'alert', hidden: true });
    const ok = () => {
      const m = /· (\S+)$/.exec(inp.value.trim());
      const cod = m ? m[1] : '';
      if (!cod || !opcoes.has(cod)) { erro.textContent = 'Escolha o produto na lista (pelo nome).'; erro.hidden = false; return; }
      sair();
      const k = d.kits.find((y) => y.cod === cod) || { cod, nome: opcoes.get(cod), versoes: [] };
      editor(loja, d, k, porCod, preco, M, repintar);
    };
    fundo.addEventListener('click', (e) => { if (e.target === fundo) sair(); });
    fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') sair(); if (e.key === 'Enter') ok(); });
    fundo.append(h('div', { class: 'card cp-copiar ts-perg', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Novo kit' },
      h('h3', null, '+ Novo kit'), h('div', { class: 'muted' }, 'Escolha o produto que a loja vende (o kit, o set, a caixa montada). Depois diga o que vai dentro.'),
      dl, h('label', { class: 'ts-perg-campo' }, h('span', { class: 'f-label' }, 'Produto'), inp), erro,
      h('div', { class: 'ts-perg-acoes' }, h('button', { type: 'button', class: 'btn', onclick: sair }, 'Cancelar'), h('button', { type: 'button', class: 'btn primary', onclick: ok }, 'Continuar'))));
    document.body.append(fundo);
    inp.focus();
  }

  /** a receita do kit: as versões (com a data), a que vale hoje e o editor da nova */
  function editor(loja, d, k, porCod, preco, M, repintar) {
    const hoje = TS.hojeSP();
    const atual = K().versaoNoDia(k, hoje);
    const base = atual ? JSON.parse(JSON.stringify(atual)) : { itens: [], cha: null, min: 0, max: 0 };
    const fundo = h('div', { class: 'cp-modal-bg ts-aviso-bg' }), sair = () => fundo.remove();
    const estoque = [...porCod.values()];
    const dl = h('datalist', { id: 'kit-itens' }, ...estoque.map((i) => h('option', { value: `${i.desc} · ${i.cod}` })));
    const itens = base.itens.map((i) => ({ ...i }));
    const lista = h('div', { class: 'kit-itens' });
    const inN = h('input', { class: 'f-input kit-num', type: 'number', min: 0, max: 20, value: base.cha ? base.cha.n : '', placeholder: '0', 'aria-label': 'Quantos chás à escolha' });
    const inG = h('input', { class: 'f-input kit-num', type: 'number', min: 0, max: 1000, value: base.cha ? base.cha.g : '', placeholder: '20', 'aria-label': 'Gramas de cada chá' });
    const inMi = h('input', { class: 'f-input kit-num', type: 'number', min: 0, max: 20, value: base.mini ? base.mini.n : '', placeholder: '0', 'aria-label': 'Quantos minitins à escolha' });
    const inMin = h('input', { class: 'f-input kit-num', type: 'number', min: 0, max: 99, value: base.min || '', placeholder: '0', 'aria-label': 'Mínimo de escolhas' });
    const inMax = h('input', { class: 'f-input kit-num', type: 'number', min: 0, max: 99, value: base.max || '', placeholder: '0', 'aria-label': 'Máximo de escolhas' });
    const inDesde = h('input', { class: 'f-input', type: 'date', value: atual && atual.origem === 'painel' ? (atual.desde || '') : k.versoes.length ? hoje : '', max: hoje, 'aria-label': 'A partir de' });
    const custoEl = h('div', { class: 'kit-custo' });
    const erro = h('small', { class: 'neg', role: 'alert', hidden: true });
    const versao = () => ({ itens: itens.filter((i) => i.cod), cha: +inN.value > 0 ? { n: +inN.value, g: +inG.value || 0 } : null, ...(+inMi.value > 0 ? { mini: { n: +inMi.value } } : {}), min: +inMin.value || 0, max: +inMax.value || 0, desde: inDesde.value || null });
    const atualizarCusto = () => {
      const v = versao(), c = custoAgora(v, porCod, M), t = preco.get(String(k.cod));
      custoEl.replaceChildren(h('b', null, 'Custo de 1 kit hoje: '), c.v != null ? fmt.brl(c.v) : h('span', { class: 'neg' }, 'falta custo de ' + c.falta.map((cod) => nomeFalta(cod, porCod, v)).join(', ')),
        t && t.preco > 0 && c.v != null ? h('span', { class: 'muted' }, ` · preço ${fmt.brl(t.preco)} · margem bruta ${fmt.pct((t.preco - c.v) / t.preco)}`) : null);
    };
    /** custo de 1 item na receita: custo do estoque × quantidade (chá a granel: o quilo × os gramas) */
    const custoLinha = (it) => {
      const e = it.cod && porCod.get(String(it.cod));
      if (!it.cod) return null;
      if (!e || !(e.custo > 0)) return h('span', { class: 'neg', title: 'Este item está sem custo no estoque do AppNext.' }, 'sem custo');
      const kg = e.un === 'Kg';
      return h('span', { title: kg ? `${fmt.brl(e.custo)} o quilo` : `${fmt.brl(e.custo)} cada` }, it.qtd > 0 ? fmt.brl(e.custo * it.qtd) : '—',
        h('small', { class: 'muted' }, kg ? `${fmt.brl(e.custo)}/kg` : `${fmt.brl(e.custo)}/un`));
    };
    const linhaItem = (it) => {
      const est = porCod.get(String(it.cod));
      const kg = est ? est.un === 'Kg' : /quilo|kg/i.test(it.un || '');
      const inp = h('input', { class: 'f-input', list: 'kit-itens', value: it.cod ? `${it.nome || (est && est.desc) || ''} · ${it.cod}` : '', placeholder: 'Procure o item pelo nome…', 'aria-label': 'Item' });
      // chá a granel em gramas na tela (no AppNext é kg: 0,020 = 20 g)
      const inQ = h('input', { class: 'f-input kit-num', type: 'number', min: 0, step: kg ? 1 : 0.001, value: it.qtd ? (kg ? Math.round(it.qtd * 1000) : it.qtd) : '', 'aria-label': kg ? 'Gramas' : 'Quantidade' });
      const unEl = h('span', { class: 'muted' }, kg ? 'g' : 'un');
      const cb = h('input', { type: 'checkbox', checked: it.escolha || null });
      const cEl = h('span', { class: 'kit-c' }, custoLinha(it));
      inp.addEventListener('change', () => {
        const m = /· (\S+)$/.exec(inp.value.trim()), e = m && porCod.get(m[1]);
        if (!e) return;
        // trocou de unidade para quilo (ou o contrário): a quantidade de antes não serve — 1 un virava 1.000 g (KIT-TROCA-UN-01)
        if (kg !== (e.un === 'Kg')) it.qtd = 0;
        it.cod = String(e.cod); it.nome = e.desc; it.un = e.un === 'Kg' ? 'Quilograma' : 'Unidade';
        desenharItens();
      });
      inQ.addEventListener('change', () => { const n = Number(inQ.value); it.qtd = n > 0 ? (kg ? n / 1000 : n) : 0; cEl.replaceChildren(custoLinha(it)); atualizarCusto(); });
      cb.addEventListener('change', () => { it.escolha = cb.checked; desenharItens(); });
      return h('div', { class: 'kit-item' }, inp, h('span', { class: 'kit-q' }, inQ, unEl), cEl,
        h('label', { class: 'kit-esc', title: 'Marque quando a cliente escolhe entre algumas opções (ex.: 2 chás entre 5 sabores): marque os 5 e diga embaixo quantos ela leva. Item sem a marca vai sempre no kit.' }, cb, ' é opção'),
        h('button', { type: 'button', class: 'btn ghost-danger', 'aria-label': 'Tirar o item', onclick: () => { itens.splice(itens.indexOf(it), 1); desenharItens(); } }, '✕'));
    };
    /** os itens em dois blocos: chás a granel e o resto (embalagens, latas, acessórios), cada um com o subtotal */
    const bloco = (titulo, arr) => {
      if (!arr.length) return null;
      const c = arr.reduce((s, it) => { const e = porCod.get(String(it.cod)); return s + (e && e.custo > 0 && !it.escolha ? e.custo * (it.qtd || 0) : 0); }, 0);
      const g = arr.every((it) => { const e = porCod.get(String(it.cod)); return e && e.un === 'Kg'; }) ? arr.filter((it) => !it.escolha).reduce((s, it) => s + (it.qtd || 0) * 1000, 0) : null;
      return h('div', { class: 'kit-bloco' },
        h('div', { class: 'kit-bloco-t' }, h('b', null, titulo), h('span', { class: 'muted' }, [`${arr.length} ${arr.length === 1 ? 'item' : 'itens'}`, g ? `${fmt.int(g)} g` : '', c > 0 ? fmt.brl(c) : ''].filter(Boolean).join(' · '))),
        h('div', { class: 'kit-cab muted' }, h('span', null, 'Item'), h('span', null, 'Quantidade'), h('span', null, 'Custo'), h('span', null, ''), h('span', null, '')),
        ...arr.map(linhaItem));
    };
    const desenharItens = () => {
      const ehCha = (it) => { const e = porCod.get(String(it.cod)); return e ? e.un === 'Kg' : /quilo|kg/i.test(it.un || ''); };
      const chas = itens.filter((it) => it.cod && ehCha(it)), outros = itens.filter((it) => !it.cod || !ehCha(it));
      lista.replaceChildren(...[bloco('🍵 Chás a granel', chas), bloco('📦 Acessórios e embalagens', outros)].filter(Boolean));
      if (!itens.length) lista.append(h('div', { class: 'muted' }, 'Nenhum item ainda: use "+ Item".'));
      atualizarCusto();
    };
    for (const el of [inN, inG, inMi, inMin, inMax]) el.addEventListener('change', atualizarCusto);
    desenharItens();
    const salvar = async (b) => {
      try { await alterar(loja, d, b); sair(); repintar(); } catch (e) { erro.textContent = e.message; erro.hidden = false; }
    };
    const ok = () => {
      const v = versao();
      if (v.itens.some((i) => !(i.qtd > 0))) { erro.textContent = 'Diga a quantidade de cada item (no chá a granel, em gramas).'; erro.hidden = false; return; }
      if (!v.itens.length && !v.cha && !v.mini) { erro.textContent = 'Coloque pelo menos um item, os chás ou os minitins à escolha.'; erro.hidden = false; return; }
      if (v.cha && !(v.cha.g > 0)) { erro.textContent = 'Chá à escolha: diga quantos gramas de cada chá.'; erro.hidden = false; return; }
      salvar({ cod: k.cod, nome: k.nome, versao: v });
    };
    const fmtDesde = (s) => (s ? `desde ${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : 'desde sempre');
    const versoes = k.versoes.length ? h('details', { class: 'est-como kit-versoes' }, h('summary', null, `Montagens deste kit (${k.versoes.length}) ▸`),
      h('ul', null, ...k.versoes.slice().reverse().map((v) => h('li', null, h('b', null, fmtDesde(v.desde)), ' · ', v.origem === 'appnext' ? 'AppNext' : 'painel', ' · ', resumoItens(v), v === atual ? h('span', { class: 'badge ok' }, ' vale hoje') : null,
        v.origem === 'painel' ? h('button', { type: 'button', class: 'link-btn', onclick: () => TS.janelaConfirmar('Tirar esta montagem?', [h('p', null, 'As vendas passam a usar a montagem anterior (ou nenhuma).')], 'Tirar').then((s) => s && salvar({ cod: k.cod, removerDesde: v.desde })) }, ' tirar') : null)))) : null;
    const foraBtn = k.versoes.length ? h('button', { type: 'button', class: 'btn', onclick: () => salvar({ cod: k.cod, fora: !k.fora }) }, k.fora ? 'Voltar às contas' : 'Tirar das contas') : null;
    fundo.addEventListener('click', (e) => { if (e.target === fundo) sair(); });
    fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') sair(); });
    fundo.append(h('div', { class: 'card cp-copiar ts-perg kit-ed', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Montagem do kit' },
      h('h3', null, k.nome), h('div', { class: 'muted' }, `cód. ${k.cod}`, atual && atual.origem === 'appnext' ? ' · a montagem de hoje vem do AppNext: mudando aqui, a sua vale a partir da data escolhida (e a do AppNext volta a valer se ela mudar lá).' : ''),
      dl, versoes,
      h('div', { class: 'f-label' }, 'O que vai dentro de 1 kit'), lista,
      h('button', { type: 'button', class: 'btn', onclick: () => { itens.push({ cod: '', nome: '', un: '', qtd: 0, escolha: false }); desenharItens(); } }, '+ Item'),
      h('div', { class: 'kit-linha' }, h('span', { class: 'f-label' }, 'Das opções marcadas, leva ', TS.dica('Só para os itens marcados "é opção": quantos a cliente leva entre eles (as Opções de Escolha do AppNext). O valor usa a média das opções × quantos ela leva. Em branco = todas.')), inMin, h('span', { class: 'muted' }, 'a'), inMax),
      h('div', { class: 'kit-linha' }, h('span', { class: 'f-label' }, 'Chás à escolha da loja ', TS.dica('Para o kit em que a equipe escolhe os chás na hora (ex.: 3 chás de 20 g). Custo: o quilo médio dos chás a granel que a loja mais vende (90 dias); no Pedido, a venda conta para esses chás, na mesma proporção.')), inN, h('span', { class: 'muted' }, 'chás de'), inG, h('span', { class: 'muted' }, 'g')),
      h('div', { class: 'kit-linha' }, h('span', { class: 'f-label' }, 'Minitins à escolha da loja ', TS.dica('Para o kit em que a equipe escolhe os minitins na hora (ex.: 2 minitins). Custo: o custo médio dos minitins que a loja mais vende (90 dias; sem venda, os minitins com saldo, por igual); no Pedido, a venda conta para esses minitins, na mesma proporção.')), inMi, h('span', { class: 'muted' }, 'minitins')),
      h('label', { class: 'ts-perg-campo' }, h('span', { class: 'f-label' }, 'Vale a partir de ', TS.dica('As vendas de antes desta data continuam com a montagem de antes. Em branco = vale para todas as vendas. Salvar com a mesma data troca a montagem dessa data; com outra data, cria uma montagem nova a partir dela.')), inDesde),
      custoEl, h('small', { class: 'muted kit-nota' }, 'O saldo do estoque não muda: é sempre o do AppNext. A montagem serve para o custo do kit e para o Pedido saber quanto de cada item sai com as vendas do kit.'), erro,
      h('div', { class: 'ts-perg-acoes' }, foraBtn, h('button', { type: 'button', class: 'btn', onclick: sair }, 'Cancelar'), h('button', { type: 'button', class: 'btn primary', onclick: ok }, 'Salvar a montagem'))));
    document.body.append(fundo);
  }
})();
