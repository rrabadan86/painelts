/* Inicialização, navegação e atualização dos dados */
'use strict';
(function () {
  const { h, fmt, state } = TS;
  const content = document.getElementById('content');
  let PAGES = ['inicio', 'resumo', 'comparativos', 'comissionamento', 'promocao', 'cupons', 'conferencia', 'mapa', 'clientes', 'minha'];
  TS.paginas = () => PAGES;

  // ---- manter o campo em que a pessoa está digitando quando a tela é redesenhada ----
  const ehCampo = (el) => el && el !== document.body && /^(INPUT|TEXTAREA)$/.test(el.tagName) && !/^(checkbox|radio|button|submit|file)$/.test(el.type);
  function caminho(el) {
    const p = [];
    for (let n = el; n && n !== document.body; n = n.parentElement) { const pai = n.parentElement; if (!pai) return null; p.unshift(Array.prototype.indexOf.call(pai.children, n)); }
    return p;
  }
  function seguir(p) { let n = document.body; for (const k of p) { n = n && n.children[k]; } return n; }
  function capturar(el) {
    let ini = null, fim = null;
    try { ini = el.selectionStart; fim = el.selectionEnd; } catch { /* number/time não têm seleção */ }
    return { el, p: caminho(el), tag: el.tagName, type: el.type, ph: el.placeholder || '', valor: el.value, ini, fim, scroll: window.scrollY };
  }
  function restaurar(g) {
    if (!g.p || g.el.isConnected) return; // o mesmo campo continua na tela
    const n = seguir(g.p);
    if (!n || n.tagName !== g.tag || n.type !== g.type || (n.placeholder || '') !== g.ph) return;
    if (n.value !== g.valor && n.value === g.valor.trim()) n.value = g.valor; // mantém o espaço que a pessoa acabou de digitar
    try { n.focus({ preventScroll: true }); } catch { n.focus(); }
    if (g.ini != null) { try { n.setSelectionRange(g.ini, g.fim); } catch { /* ok */ } }
    if (Math.abs(window.scrollY - g.scroll) > 2) window.scrollTo(0, g.scroll);
  }
  /** Para campos que redesenham a tela ao mudar (hora, número, data): aplica quando a pessoa sai do campo,
      não a cada dígito — senão o campo some no meio da digitação. */
  TS.aoConfirmar = function (x, fn) {
    let pendente = false;
    // foco acompanhado pelos próprios eventos: no campo de hora o Chrome dispara "change" a cada parte digitada
    // (hora, minuto) e document.activeElement nem sempre aponta para o campo nesse momento
    let focado = false;
    x.addEventListener('focus', () => { focado = true; });
    x.addEventListener('blur', () => { focado = false; });
    x.addEventListener('change', () => {
      // no celular, data e hora vêm de um seletor (não se digita): aplica na hora
      const seletor = /^(date|time|month|datetime-local)$/.test(x.type) && matchMedia('(pointer: coarse)').matches;
      if (!seletor && (focado || document.activeElement === x) && x.type !== 'checkbox' && x.tagName !== 'SELECT') {
        if (pendente) return;
        pendente = true;
        x.addEventListener('blur', () => { pendente = false; setTimeout(fn, 0); }, { once: true }); // depois que o foco já foi para o próximo campo
      } else fn();
    });
    x.addEventListener('keydown', (e) => { if (e.key === 'Enter' && pendente) x.blur(); });
  };

  /** crédito no rodapé de todas as telas */
  TS.credito = () => h('footer', { class: 'credito' }, 'Desenvolvido por ', h('b', null, 'Rodrigo Rabadan'));
  // histórico parcial: o painel carrega os últimos 24 meses (+ o mês atual) e busca o resto só quando precisa
  // (Clientes, "Tudo", "só o mês" em todos os anos, ou um período cujo ano anterior fica antes do que veio)
  TS.historicoCompleto = false;
  let buscandoCompleto = false, cliIdle = null;
  const TELAS_CLI = new Set(['hoje', 'clientes', 'clilista', 'campanhas', 'conversas', 'cupons', 'espera', 'nfsaida']);
  const desdeParcial = () => {
    const h0 = TS.hojeSP ? TS.hojeSP() : new Date().toISOString().slice(0, 10);
    return new Date(Date.UTC(+h0.slice(0, 4), +h0.slice(5, 7) - 1 - 24, 1)).toISOString().slice(0, 10);
  };
  TS.garantirClientes = function () {
    if (TS.db && (!TS.cli || TS.cli._db !== TS.db)) {
      TS.prepararClientes();
      if (TS.cli) TS.cli._db = TS.db;
    }
    return TS.cli;
  };
  function precisaCompleto() {
    const db = TS.db, f = state.f;
    if (!db || !db.desde || TS.historicoCompleto) return false;
    const d0 = TS.isoToDay(db.desde);
    return state.page === 'clientes' || state.page === 'clilista' || state.page === 'campanhas' || f.de == null || f.de - 366 < d0 || (f.mes && !f.ano) || (f.ano && f.ano - 1 < +db.desde.slice(0, 4));
  }
  TS.carregarTudo = function () {
    if (TS.historicoCompleto || buscandoCompleto) return;
    TS.historicoCompleto = true; buscandoCompleto = true;
    carregar(false).finally(() => { buscandoCompleto = false; });
  };
  // redesenhar a MESMA tela (abrir ▸/fechar ▾ uma linha, mudar um filtro) não pode mandar a página para o topo (pedido do dono,
  // 25/11/2026; RENDER-ROLA-01): segura a altura enquanto a tela recalcula (o Resultado mostra "Calculando…" um instante) e volta à rolagem
  let ultimaTela = null, soltaAltura = null;
  TS.render = function () {
    if (precisaCompleto()) TS.carregarTudo();
    const ae = document.activeElement;
    const g = ehCampo(ae) ? capturar(ae) : null;
    const mesma = ultimaTela === state.page, y = window.scrollY;
    if (mesma) { clearTimeout(soltaAltura); content.style.minHeight = content.offsetHeight + 'px'; }
    renderTela();
    ultimaTela = state.page;
    // submenu do grupo (Vendas, Clientes, Equipe, Estoque e Margem): as telas que já desenham o seu não ganham outro
    if (state.page !== 'config' && !content.querySelector('.submenu')) { const sm = TS.subGrupo && TS.subGrupo(state.page); if (sm) content.prepend(sm); }
    TS.botoesExpandir && TS.botoesExpandir(content);
    TS.ajuda && TS.ajuda.marcarTitulo && TS.ajuda.marcarTitulo(content, state.page); // ⓘ da Ajuda ao lado do título (AJUDA-02)
    TS.medirFixos && TS.medirFixos();
    if (g) restaurar(g);
    if (mesma) {
      window.scrollTo(0, y);
      soltaAltura = setTimeout(() => { content.style.minHeight = ''; }, 2000);
    } else content.style.minHeight = '';
  };
  function renderTela() {
    document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('active', a.dataset.page === state.page || (a.dataset.grupo || '').split(',').includes(state.page === 'nfsaida' || state.page === 'creditos' ? 'notas' : state.page)));
    ajustarTopo();
    marcarMenu();
    const ativa = document.querySelector('#tabs a.active');
    if (ativa && ativa.scrollIntoView) { const t = document.getElementById('tabs'); if (t.scrollWidth > t.clientWidth) t.scrollTo({ left: ativa.offsetLeft - 12, behavior: 'smooth' }); }
    document.body.classList.toggle('pg-config', state.page === 'config');
    document.getElementById('btnUsuario')?.classList.toggle('on', state.page === 'config');
    document.body.classList.toggle('pg-minha', state.page === 'minha');
    document.body.classList.toggle('pg-semfiltros', state.page === 'inicio' || state.page === 'dre' || state.page === 'conferencia' || state.page === 'conversas' || state.page === 'sugestoes' || state.page === 'catalogo' || state.page === 'kits'); // não usam os filtros
    if (state.page === 'config') {
      TS.destroyCharts();
      const root = h('div');
      content.replaceChildren(root, TS.credito());
      TS.pages.config(root);
      return;
    }
    if (!TS.db) return;
    TS.destroyCharts();
    if (TS.db.n && TELAS_CLI.has(state.page)) TS.garantirClientes();
    TS.renderFiltros();
    montarFaixa();
    const root = h('div');
    if (!TS.db.n) {
      root.append(h('div', { class: 'card vazio-loja' }, h('h2', null, 'Aguardando os primeiros dados desta loja'),
        h('p', null, 'Assim que a primeira coleta do AppNext terminar (ou uma planilha de vendas for enviada), os indicadores aparecem aqui.'),
        TS.eu?.pode?.configurar ? h('a', { class: 'btn primary', href: '#config' }, 'Abrir Configurações') : null));
      content.replaceChildren(root);
      return;
    }
    const atraso = TS.avisoAtraso && TS.avisoAtraso();
    if (atraso) root.append(atraso);
    if (TS.db.avisos.length) root.append(h('div', { class: 'notice' }, 'Algumas planilhas não foram lidas: ', TS.db.avisos.join(' · ')));
    if (TS.aviso) root.append(h('div', { class: 'notice err' }, TS.aviso));
    try {
      TS.pages[state.page](root);
    } catch (e) {
      console.error(e);
      root.append(h('div', { class: 'notice err' }, 'Erro ao montar a página: ' + e.message));
    }
    content.replaceChildren(root, TS.credito());
    salvarEstado();
  }

  // ---------- filtros em faixa no topo (computador); no celular continuam na gaveta ----------
  // TS.renderFiltros monta os campos que a tela usa; aqui eles só mudam de lugar: o período fica na faixa e o resto vai
  // para o painel "Mais filtros". O estado (TS.state) e o que cada tela usa não mudam.
  const mqGaveta = matchMedia('(max-width: 860px)');
  let maisAberto = false, maisPagina = null;
  const anoMesTxt = (p) => (p.ano && p.mes ? `${TS.MESES_LONGOS[p.mes - 1]} de ${p.ano}` : p.ano ? `Ano de ${p.ano}` : `${TS.MESES_LONGOS[p.mes - 1]} (todos os anos)`);
  const faixaTxt = (a, b) => (a !== '' && b !== '' ? (String(a) === String(b) ? String(a) : `${a} a ${b}`) : a !== '' ? `${a} ou mais` : b !== '' ? `até ${b}` : '');
  const nomesSet = (set, campo) => { const n = [...set].map((i) => (campo ? TS.db.D[campo][i] : i)).filter((x) => x != null); return n.length > 2 ? `${n.length} selecionados` : n.join(', '); };
  /** filtros do painel "Mais filtros" que estão valendo agora: rótulo do campo, nome na etiqueta, texto e como tirar */
  function filtrosAtivos() {
    const f = state.f, s = state.cli, c = state.com, p = state.promo, L = [];
    const add = (rotulo, nome, texto, limpar) => { if (texto) L.push({ rotulo, nome, texto: String(texto), limpar }); };
    if (state.page === 'clientes' || state.page === 'clilista') {
      add('Ano e mês', 'Ano e mês', s.per.preset === 'anomes' ? anoMesTxt(s.per) : '', () => TS.aplicarAnoMes(null, null, s.per, 'tudo'));
      add('Busca', 'Busca', s.busca, () => { s.busca = ''; });
      for (const [rot, k] of [['Nome', 'nome'], ['CPF', 'cpf'], ['Telefone', 'tel'], ['Cupom', 'cupom'], ['Produto comprado', 'produto']]) add(rot, rot, s[k], () => { s[k] = ''; });
      add('Visitas (cupons)', 'Visitas', faixaTxt(s.visMin, s.visMax), () => { s.visMin = ''; s.visMax = ''; });
      add('Dias sem comprar', 'Dias sem comprar', faixaTxt(s.ausMin, s.ausMax), () => { s.ausMin = ''; s.ausMax = ''; });
      add('Aniversário', 'Aniversário', s.aniv ? TS.MESES_LONGOS[+s.aniv - 1] : '', () => { s.aniv = ''; });
      add('Loja', 'Loja', nomesSet(s.lojas, 'loja'), () => s.lojas.clear());
      add('Grupo comprado', 'Grupo comprado', nomesSet(s.grupos, 'grupoC'), () => s.grupos.clear());
      const cidTxt = [...s.cidade].map((k) => (k === TS.SEM_CIDADE ? 'sem cidade' : (TS.cli && TS.cli.cidadeNome && TS.cli.cidadeNome.get(k)) || k));
      add('Cidade (cadastro)', 'Cidade', cidTxt.length > 2 ? `${cidTxt.length} selecionadas` : cidTxt.join(', '), () => s.cidade.clear());
      const compTxt = [...(s.compraEm || [])].map((k) => (k === '__nossa' ? 'esta loja' : k === '__so' ? 'só nesta loja' : k));
      add('Compra mais em', 'Compra mais em', compTxt.length > 2 ? `${compTxt.length} selecionadas` : compTxt.join(', '), () => s.compraEm.clear());
      return L;
    }
    add('Ano e mês', 'Ano e mês', f.preset === 'anomes' ? anoMesTxt(f) : '', () => TS.aplicarAnoMes(null, null, f));
    add('Loja', 'Loja', nomesSet(f.lojas, 'loja'), () => f.lojas.clear());
    add('Vendedor', 'Vendedor', nomesSet(f.vendedores, 'vendedor'), () => f.vendedores.clear());
    add('Grupo', 'Grupo', nomesSet(f.grupos, 'grupoC'), () => f.grupos.clear());
    add('Categoria', 'Categoria', nomesSet(f.cats, 'cat'), () => f.cats.clear());
    add('Produto contém', 'Produto', f.produto, () => { f.produto = ''; });
    add('Tamanho do pacote', 'Pacote', [...f.tamanhos].sort((a, b) => a - b).map((t) => (t >= 1000 ? '1 kg' : `${t}g`)).join(', '), () => f.tamanhos.clear());
    add('Meta da loja (R$)', 'Meta simulada', c.meta != null ? fmt.brl(c.meta) : '', () => { c.meta = null; c.metaYm = null; });
    add('Bônus sobre outros vendedores', 'Bônus', c.vendBonus, () => { c.vendBonus = ''; });
    add('Buscar cupom', 'Cupom', c.cupom, () => { c.cupom = ''; });
    add('Comparar com os dias anteriores', 'Comparar com', p.dias !== 30 ? `${p.dias} dias anteriores` : '', () => { p.dias = 30; });
    return L;
  }
  function abrirMais(abrir, foco) {
    maisAberto = !!abrir;
    const bt = document.getElementById('btnMaisFiltros'), pop = document.getElementById('maisFiltros');
    if (!bt || !pop) return;
    if (!maisAberto) pop.querySelectorAll('.ms.open .ms-btn').forEach((b) => b.click()); // fecha junto a lista (Vendedor, Grupo…) que ficou aberta
    pop.hidden = !maisAberto; bt.setAttribute('aria-expanded', String(maisAberto));
    if (!foco) return;
    if (maisAberto) { const alvo = pop.querySelector('select, input, button'); if (alvo) alvo.focus(); } else bt.focus();
  }
  // NAV-LAT-01: o período fica num botão ("📅 Mês atual · 01/12 a 10/12 ▾") que abre os atalhos e as datas por cima
  let perAberto = false;
  function abrirPeriodo(abrir, foco) {
    perAberto = !!abrir;
    const bt = document.getElementById('btnPeriodo'), pop = document.getElementById('popPeriodo');
    if (!bt || !pop) return;
    pop.hidden = !perAberto; bt.setAttribute('aria-expanded', String(perAberto));
    if (!foco) return;
    if (perAberto) { const alvo = pop.querySelector('.chip.on, .chip, input'); if (alvo) alvo.focus(); } else bt.focus();
  }
  function montarFaixa() {
    const box = document.getElementById('filtros');
    if (state.page !== maisPagina) { maisAberto = false; perAberto = false; maisPagina = state.page; }
    let itens = [...box.children];
    if (itens.length === 1 && itens[0].tagName === 'DIV' && !itens[0].className) itens = [...itens[0].children]; // Clientes entrega tudo numa caixa só
    const grupos = itens.filter((e) => e.classList.contains('f-group'));
    const periodo = grupos.find((g) => g.querySelector('input[type=date]') && g.querySelector('.chips'));
    const simples = !periodo && grupos.length <= 2; // tela de um filtro só (Estoque, Pedido, Site): o campo vai sozinho na faixa
    document.body.classList.toggle('fx-vazia', !grupos.length); // tela sem filtro: sem faixa no computador
    document.body.classList.toggle('fx-simples', simples);
    if (mqGaveta.matches || !grupos.length) return; // celular: a gaveta de sempre
    const uso = itens.find((e) => e.classList.contains('f-uso'));
    const resto = simples ? [] : itens.filter((e) => e !== uso && e !== periodo);
    const ativos = filtrosAtivos().filter((a) => resto.some((g) => g.classList.contains('f-group') && g.querySelector('.f-label')?.textContent === a.rotulo));
    // a frase de contexto ("Estoque de agora…") e a dica do período viram um ⓘ ao lado do rótulo
    const rot = (periodo || grupos[0]).querySelector('.f-label');
    if (uso && rot) rot.append(TS.dica(uso.textContent));
    if (periodo && rot) for (const d of [...periodo.children].filter((e) => e.tagName === 'SMALL' || e.classList.contains('f-hint'))) { rot.append(TS.dica(d.textContent)); d.remove(); }
    if (simples) { box.replaceChildren(...grupos); return; }
    const pop = h('div', { class: 'fx-pop' + (resto.filter((e) => e.classList.contains('f-group')).length > 6 ? ' larga' : ''), id: 'maisFiltros', role: 'dialog', 'aria-label': 'Mais filtros', hidden: !maisAberto }, resto);
    const bt = h('button', { type: 'button', class: 'fx-btn' + (ativos.length ? ' on' : ''), id: 'btnMaisFiltros', 'aria-haspopup': 'dialog', 'aria-controls': 'maisFiltros', 'aria-expanded': String(maisAberto),
      title: ativos.length ? `${ativos.length} filtro${ativos.length > 1 ? 's' : ''} valendo além do período` : null, onclick: () => abrirMais(!maisAberto, true) },
    'Mais filtros', ativos.length ? h('small', { class: 'fx-n' }, String(ativos.length)) : null);
    const tags = ativos.map((a) => h('span', { class: 'fx-tag' }, h('span', null, `${a.nome}: ${a.texto}`),
      h('button', { type: 'button', 'aria-label': `Tirar o filtro ${a.nome}`, title: 'Tirar este filtro', onclick: () => { a.limpar(); TS.render(); document.getElementById('btnMaisFiltros')?.focus(); } }, '✕')));
    // ordem fixa (período, botão + painel, etiquetas): o campo em que a pessoa digita continua no mesmo lugar quando a tela é redesenhada
    let per = null;
    if (periodo) {
      // o texto sai do próprio bloco (vale também para o período próprio dos Clientes): atalho marcado + as duas datas
      const br = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
      const [d1, d2] = [...periodo.querySelectorAll('input[type=date]')].map((i) => br(i.value));
      const atalho = (periodo.querySelector('.chip.on .per-nome') || periodo.querySelector('.chip.on'))?.textContent.trim();
      const datas = d1 && d2 ? (d1 === d2 ? d1 : `${d1} a ${d2}`) : d1 ? `desde ${d1}` : d2 ? `até ${d2}` : '';
      const txt = [atalho, datas].filter(Boolean).join(' · ') || 'Todo o histórico';
      const popP = h('div', { class: 'fx-pop fx-pop-per', id: 'popPeriodo', role: 'dialog', 'aria-label': 'Período', hidden: !perAberto }, periodo);
      // escolher um atalho já aplica e fecha; nas datas o painel fica aberto até a pessoa sair (Esc ou clique fora)
      popP.addEventListener('click', (e) => { if (e.target.closest('.chip')) perAberto = false; }, true);
      per = h('div', { class: 'fx-per' },
        h('button', { type: 'button', class: 'fx-btn fx-per-btn', id: 'btnPeriodo', 'aria-haspopup': 'dialog', 'aria-controls': 'popPeriodo', 'aria-expanded': String(perAberto), title: 'Período: ' + txt + '. Toque para trocar.', onclick: () => abrirPeriodo(!perAberto, true) },
          h('span', { 'aria-hidden': 'true' }, '📅'), h('span', { class: 'fx-per-txt' }, txt), h('span', { 'aria-hidden': 'true', class: 'fx-seta' }, '▾')),
        popP);
    }
    box.replaceChildren(...[per, resto.length ? h('div', { class: 'fx-mais' }, bt, pop) : null, h('div', { class: 'fx-tags' }, tags)].filter(Boolean));
  }
  document.addEventListener('click', (e) => {
    if (maisAberto && !e.target.closest('.fx-mais')) abrirMais(false);
    if (perAberto && !e.target.closest('.fx-per') && e.target.isConnected) abrirPeriodo(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && maisAberto) abrirMais(false, true);
    if (e.key === 'Escape' && perAberto) abrirPeriodo(false, true);
  });
  mqGaveta.addEventListener('change', () => { maisAberto = false; document.body.classList.remove('filters-open'); if (TS.db) TS.render(); });

  // ---------- estado na URL/localStorage (filtros lembrados) ----------
  // um só para todas as lojas (pedido do dono, 23/11/2026: os filtros acompanham a pessoa ao trocar de loja); a chave antiga era por loja
  const keyFiltros = () => 'teashop.filtros.v3.' + (TS.demo ? 'demo' : 'painel');
  const keyAntiga = () => 'teashop.filtros.v2.' + (TS.demo ? 'demo.' : '') + (state.loja || 'padrao');
  function salvarEstado() {
    try {
      const f = state.f;
      localStorage.setItem(keyFiltros(), JSON.stringify({
        preset: f.preset, de: f.de, ate: f.ate, ano: f.ano, mes: f.mes,
        lojas: [...f.lojas].map((i) => TS.db.D.loja[i]), vendedores: [...f.vendedores].map((i) => TS.db.D.vendedor[i]),
        grupos: [...f.grupos].map((i) => TS.db.D.grupoC[i]), cats: [...f.cats].map((i) => TS.db.D.cat[i]),
        vendBonus: state.com.vendBonus, dias: state.promo.dias,
      }));
    } catch { /* navegação privada */ }
  }
  function lerEstado() {
    try {
      const s = JSON.parse(localStorage.getItem(keyFiltros()) || localStorage.getItem(keyAntiga()) || 'null');
      if (!s) return false;
      const f = state.f, D = TS.db.D;
      const back = (arr, field, set) => (arr || []).forEach((t) => { const i = D[field].indexOf(t); if (i >= 0) set.add(i); });
      back(s.lojas, 'loja', f.lojas); back(s.vendedores, 'vendedor', f.vendedores); back(s.grupos, 'grupoC', f.grupos); back(s.cats, 'cat', f.cats);
      if (s.preset === 'anomes') TS.aplicarAnoMes(s.ano, s.mes); else if (s.preset && s.preset !== 'custom') TS.aplicarPreset(s.preset); else { f.preset = 'custom'; f.de = s.de; f.ate = s.ate; }
      state.com.vendBonus = s.vendBonus || ''; state.promo.dias = s.dias || 30;
      return true;
    } catch { return false; }
  }

  // ---------- navegação ----------
  function rota() {
    const p = location.hash.replace('#', '');
    state.page = PAGES.includes(p) ? p : PAGES[0];
    document.body.classList.remove('filters-open');
    TS.render();
    window.scrollTo({ top: 0 });
  }
  window.addEventListener('hashchange', rota);

  // ---------- botão "voltar" do celular fecha a janela por cima (nota, ficha, drawer…) em vez de trocar de tela ----------
  // Cada janela aberta ganha uma entrada no histórico (mesmo endereço). O "voltar" consome essa entrada e fecha a de cima.
  // Se a janela fecha pelo X/fundo, o painel tira a entrada sobrando (sem o usuário perceber).
  (function () {
    const SEL = '.camada-cheia, .prc-drawer-camada, .prc-popup-camada, .cp-modal-bg';
    let empurrados = 0, ignorar = 0, fechandoPeloVoltar = 0, agendado = false;
    const pilha = [];
    const abertas = () => [...document.querySelectorAll(SEL)].filter((el) => el.isConnected);
    const sync = () => {
      agendado = false;
      const n = abertas().length;
      while (empurrados < n) { history.pushState({ camada: true }, '', location.href); pilha.push(location.href); empurrados++; }
      while (empurrados > n) {
        empurrados--;
        const url = pilha.pop();
        if (fechandoPeloVoltar > 0) fechandoPeloVoltar--; // o "voltar" já consumiu a entrada
        else if (url === location.href && history.state && history.state.camada) { ignorar++; history.back(); }
        // fechou porque foi para outra tela (link dentro da janela): não volta, senão desfaria a navegação
      }
    };
    // setTimeout (não microtarefa): um link dentro da janela que fecha a janela no clique já trocou o endereço quando o sync roda,
    // então o "voltar" automático não desfaz a navegação
    new MutationObserver(() => { if (!agendado) { agendado = true; setTimeout(sync, 0); } }).observe(document.body, { childList: true, subtree: true });
    const fecharTopo = (el) => {
      // as janelas fecham com um clique no fundo (o próprio elemento da camada)
      for (const tipo of ['mousedown', 'click']) el.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true }));
      if (el.isConnected) { const x = el.querySelector('[aria-label="Fechar"], .fechar, .prc-drawer-fechar'); if (x) x.click(); }
      if (el.isConnected) { el.remove(); if (!document.querySelector(SEL)) document.body.classList.remove('com-camada'); }
    };
    window.addEventListener('popstate', () => {
      if (ignorar > 0) { ignorar--; return; }
      const lista = abertas();
      if (!lista.length) return;
      fechandoPeloVoltar++;
      fecharTopo(lista[lista.length - 1]);
    });
  })();

  // ---------- dados guardados no aparelho ----------
  // Abrir o painel mostra na hora a última versão guardada neste navegador; o servidor confere logo em seguida
  // (responde "não mudou" ou manda a nova). Guarda só o que o servidor já entrega a esta pessoa, uma versão por
  // pessoa e loja; some ao sair, quando a sessão expira, quando outra pessoa entra neste aparelho e depois de 7 dias.
  const Guardados = (() => {
    const BANCO = 'teashop-painel', TAB = 'dados', VALIDADE = 7 * 864e5;
    let pBanco = null;
    const banco = () => pBanco || (pBanco = new Promise((ok, erro) => {
      if (!window.indexedDB) { erro(new Error('sem IndexedDB')); return; }
      const r = indexedDB.open(BANCO, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(TAB);
      r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); pBanco = null; }; ok(r.result); };
      r.onerror = () => erro(r.error);
      r.onblocked = () => erro(new Error('bloqueado'));
    }).catch((e) => { pBanco = null; throw e; }));
    const pedir = async (modo, fn) => {
      const db = await banco();
      return new Promise((ok, erro) => {
        const t = db.transaction(TAB, modo);
        const r = fn(t.objectStore(TAB));
        t.oncomplete = () => ok(r && r.result);
        t.onerror = t.onabort = () => erro(t.error);
      });
    };
    const dono = () => (TS.demo ? 'demo' : TS.eu ? (TS.eu.usuario || '_') : '');
    return {
      async ler(loja, chave) {
        try {
          const u = dono();
          if (!u) return null;
          const g = await pedir('readonly', (s) => s.get(u + '|' + loja));
          return g && g.chave === chave && Date.now() - g.salvoEm < VALIDADE ? g : null;
        } catch { return null; }
      },
      salvar(loja, chave, texto, etag, em) {
        const u = dono();
        if (!u || !etag) return;
        pedir('readwrite', (s) => s.put({ chave, texto, etag, em, salvoEm: Date.now() }, u + '|' + loja)).catch(() => { /* sem espaço: segue sem guardar */ });
      },
      /** apaga o que é de outra pessoa ou já venceu */
      async limpar() {
        const u = dono();
        if (!u) return;
        try {
          await pedir('readwrite', (s) => {
            const r = s.openCursor();
            r.onsuccess = () => {
              const c = r.result;
              if (!c) return;
              if (!String(c.key).startsWith(u + '|') || !(Date.now() - (c.value && c.value.salvoEm) < VALIDADE)) c.delete();
              c.continue();
            };
          });
        } catch { /* ok */ }
      },
      /** apaga tudo (sair / sessão expirada); espera no máximo 1,5 s */
      apagarTudo() {
        return new Promise((ok) => {
          const fim = setTimeout(ok, 1500);
          const pronto = () => { clearTimeout(fim); ok(); };
          Promise.resolve(pBanco).then((db) => db && db.close(), () => {}).then(() => {
            pBanco = null;
            try { const r = indexedDB.deleteDatabase(BANCO); r.onsuccess = r.onerror = r.onblocked = pronto; } catch { pronto(); }
          });
        });
      },
    };
  })();
  TS.guardados = Guardados;
  const irParaLogin = async () => { await Guardados.apagarTudo(); location.href = '/login'; };
  // Sair: apaga os dados guardados antes de encerrar a sessão
  document.querySelectorAll('form.logout-form').forEach((f) => f.addEventListener('submit', (e) => {
    if (f.dataset.limpo) return;
    e.preventDefault();
    if (TS.lotesPend) TS.lotesPend.esquecer(); // o próximo login mostra de novo a janela dos lotes (LOTE-PEND-01)
    Guardados.apagarTudo().then(() => { f.dataset.limpo = '1'; f.submit(); });
  }));

  // ---------- dados ----------
  /** desenha os dados recebidos (do servidor ou guardados no aparelho) */
  function aplicar(body, { pagAlvo, em, aviso }) {
    const primeira = !TS.db || TS.lojaCarregada !== state.loja;
    const trocouLoja = primeira && !!TS.db;
    // os filtros guardam o número de cada texto no dicionário; numa recarga (atualização automática, "carregar todo o
    // histórico", produto reclassificado) ou na troca de loja a ordem do dicionário muda: guarda os textos e remonta depois.
    // Trocar de loja mantém os filtros (pedido do dono): o que não existe na loja nova (ex.: uma vendedora de outra loja) sai sozinho
    const textos = TS.db ? TS.filtrosEmTexto() : null;
    const outros = trocouLoja ? { produto: state.f.produto, tamanhos: [...state.f.tamanhos] } : null;
    if (trocouLoja) { TS.resetFiltros(); TS.limparCaches && TS.limparCaches(); }
    TS.lojaCarregada = state.loja;
    TS.db = TS.decode(body);
    if (textos) TS.filtrosDeTexto(textos);
    if (outros) { state.f.produto = outros.produto || ''; for (const t of outros.tamanhos) state.f.tamanhos.add(t); }
    // período relativo ("28 dias", "mês atual"…) conta a partir do último dia com venda da loja nova
    if (trocouLoja && state.f.preset && !['custom', 'anomes'].includes(state.f.preset)) TS.aplicarPreset(state.f.preset);
    TS.aplicarMarca && TS.aplicarMarca();
    TS.rules.prepare();
    TS.cli = null;
    if (cliIdle) { (window.cancelIdleCallback || clearTimeout)(cliIdle); cliIdle = null; }
    if (TELAS_CLI.has(pagAlvo)) TS.garantirClientes();
    else cliIdle = (window.requestIdleCallback || ((fn) => setTimeout(fn, 200)))(() => { cliIdle = null; TS.garantirClientes(); });
    TS.aviso = aviso ? 'Não consegui atualizar agora; mostrando os dados anteriores. Motivo: ' + aviso : null;
    const quando = new Date(em || body.geradoEm);
    TS.atualizadoEm = quando; // a pílula "Vendas atualizadas hoje às HH:MM" do Início
    const upd = document.getElementById('updated');
    upd.replaceChildren('Atualizado', h('b', null, quando.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })));
    const podeHist = TS.eu && TS.eu.pode && TS.eu.pode.configurar && TS.abrirHistAtualizacoes && !TS.demo;
    upd.title = `Dados processados em ${quando.toLocaleString('pt-BR')}. Vendas até ${fmt.date(TS.dayToIso(TS.db.maxDay))}.${podeHist ? '\n\nClique para ver o histórico das atualizações.' : ''}`;
    upd.classList.toggle('clicavel', !!podeHist);
    if (podeHist && !upd.dataset.ligado) { upd.dataset.ligado = '1'; upd.setAttribute('role', 'button'); upd.tabIndex = 0; upd.addEventListener('click', () => TS.abrirHistAtualizacoes()); upd.addEventListener('keydown', (e) => { if (e.key === 'Enter') TS.abrirHistAtualizacoes(); }); }
    if (primeira) { if (!trocouLoja && !lerEstado()) TS.aplicarPreset('30d'); rota(); } else if (state.page !== 'config') TS.render();
  }

  async function carregar(forcar, repetindo) {
    const btn = document.getElementById('updated');
    btn.classList.add('carregando');
    const loja = state.loja;
    try {
      const hashPag = location.hash.replace('#', '');
      const pagAlvo = PAGES.includes(hashPag) ? hashPag : state.page;
      const qs = new URLSearchParams({ loja: loja || '' });
      if (TS.lojaCarregada !== loja) TS.historicoCompleto = false; // loja nova: começa pelo parcial
      if (['clientes', 'clilista', 'campanhas'].includes(pagAlvo)) TS.historicoCompleto = true;
      if (!TS.historicoCompleto) qs.set('desde', desdeParcial());
      const chave = qs.toString();
      if (forcar) { qs.set('atualizar', '1'); TS.limparCaches && TS.limparCaches(); }
      // abrindo o painel (ou trocando de loja): mostra na hora o que ficou guardado neste aparelho
      if (!forcar && (!TS.db || TS.lojaCarregada !== loja)) {
        const g = await Guardados.ler(loja, chave);
        if (g && state.loja === loja && (!TS.db || TS.lojaCarregada !== loja)) {
          try {
            aplicar(JSON.parse(g.texto), { pagAlvo, em: g.em, aviso: null });
            TS.etag = g.etag; TS.etagChave = chave; TS.dadosGuardados = true;
          } catch (e) { console.error(e); }
        }
      }
      // mesmo pedido de antes: o servidor responde 304 se nada mudou (não baixa tudo de novo)
      const headers = !forcar && TS.etag && TS.etagChave === chave && TS.db && TS.lojaCarregada === loja ? { 'If-None-Match': TS.etag } : {};
      const res = await fetch(TS.api('dados?' + qs), { credentials: 'same-origin', headers });
      if (state.loja !== loja) return; // trocaram de loja enquanto baixava: o pedido da loja nova cuida da tela
      // outra pessoa entrou neste navegador (outra aba): nada desta resposta fica aqui; recarrega como a pessoa nova
      const dono = res.headers.get('X-Painel-Usuario');
      if (!TS.demo && dono != null && TS.eu && dono !== (TS.eu.usuario || '')) { Guardados.limpar && Guardados.limpar(); location.reload(); return; }
      if (res.status === 304) { TS.dadosGuardados = false; return; }
      if (res.status === 401 && !TS.demo) { irParaLogin(); return; }
      const texto = await res.text();
      const body = JSON.parse(texto);
      if (res.status === 403 && body.erro === 'trocar-senha') { location.href = '/trocar-senha?primeiro=1'; return; }
      if (body.semLojas) { TS.db = null; if (TS.eu?.pode?.configurar) { location.hash = '#config'; rota(); } else content.replaceChildren(h('div', { class: 'notice' }, body.erro)); return; }
      if (!res.ok) throw new Error(body.erro || res.statusText);
      TS.dadosGuardados = false;
      const etag = res.headers.get('ETag');
      const em = res.headers.get('X-Dados-Em') || body.geradoEm;
      const avisoSrv = res.headers.get('X-Dados-Aviso');
      if (!avisoSrv) Guardados.salvar(loja, chave, texto, etag, em);
      const primeira = !TS.db || TS.lojaCarregada !== loja;
      TS.etag = etag; TS.etagChave = chave;
      if (!primeira && !forcar && body.geradoEm === TS.db.geradoEm && (body.desde || null) === (TS.db.desde || null)) return; // nada mudou
      aplicar(body, { pagAlvo, em, aviso: avisoSrv ? decodeURIComponent(avisoSrv) : null });
    } catch (e) {
      console.error(e);
      // a página foi pausada (outra aba/app) ou a internet caiu no meio: espera voltar e tenta de novo uma vez, sem assustar
      if (TS.erroDeRede(e) && !repetindo) { TS.esperarVisivel().then(() => { if (state.loja === loja) carregar(forcar, true); }); return; }
      if (TS.erroDeRede(e)) e = new Error('sem conexão com o painel agora.');
      if (!TS.db) content.replaceChildren(h('div', { class: 'notice err' }, 'Não foi possível carregar os dados: ' + e.message, h('div', { style: { marginTop: '8px' } }, h('button', { class: 'btn', onclick: () => carregar(true) }, 'Tentar de novo'))));
      else { TS.aviso = (TS.dadosGuardados ? 'Sem conexão com o painel: mostrando os dados guardados neste aparelho. ' : 'Falha ao atualizar: ') + e.message; TS.render(); }
    } finally {
      if (state.loja === loja) btn.classList.remove('carregando');
    }
  }

  TS.recarregar = carregar;
  // menu da conta (trocar senha, sair)
  {
    const b = document.getElementById('btnUsuario'), pop = document.getElementById('userPop');
    const fechar = () => { pop.hidden = true; b.setAttribute('aria-expanded', 'false'); };
    b.addEventListener('click', (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; b.setAttribute('aria-expanded', String(!pop.hidden)); });
    document.addEventListener('click', (e) => { if (!pop.hidden && !e.target.closest('.user-wrap')) fechar(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fechar(); });
  }
  document.getElementById('btnLimpar').addEventListener('click', () => { TS.limparFiltros(); TS.render(); });
  document.getElementById('btnFiltros').addEventListener('click', () => document.body.classList.add('filters-open'));
  document.getElementById('btnFecharFiltros').addEventListener('click', () => document.body.classList.remove('filters-open'));
  document.getElementById('scrim').addEventListener('click', () => document.body.classList.remove('filters-open'));
  // recarrega sozinho a cada 15 min se a aba estiver aberta
  setInterval(() => { if (document.visibilityState === 'visible') carregar(false); }, 15 * 60e3);

  // ---------- apresentação: faixa de aviso e sem botões de conta/script ----------
  if (!TS.demo && new URLSearchParams(location.search).get('senha') === 'ok') {
    history.replaceState(null, '', location.pathname + location.hash);
    setTimeout(() => { const t = h('div', { class: 'toast', role: 'status' }, 'Senha alterada. Use a nova senha nos próximos acessos.'); document.body.append(t); setTimeout(() => t.remove(), 6000); }, 600);
  }
  if (TS.demo) {
    document.body.classList.add('demo');
    document.title = 'Tea Shop · Apresentação do painel';
    // menu da conta só com Configurações (não há senha nem sair na apresentação)
    document.getElementById('btnSenha')?.remove();
    document.querySelector('.user-wrap .logout-form')?.remove();
    document.getElementById('btnScript')?.remove();
    document.querySelector('.layout').before(h('div', { class: 'demo-bar', role: 'note' },
      h('b', null, 'Apresentação'), ' · Você está vendo o painel como administrador, com todas as telas. Todos os dados são fictícios (lojas, vendedores, clientes, estoque e valores) e nada do que você mudar é salvo.'));
  }

  /** as abas não cabem ao lado da marca e dos botões? descem para a segunda linha (nada fica escondido) */
  function ajustarTopo() {
    const t = document.getElementById('tabs');
    if (!t) return;
    document.body.classList.remove('tabs-2l'); // NAV-LAT-01: no computador o menu é a coluna da esquerda; no celular as pílulas já ficam na 2ª linha
  }
  TS.ajustarTopo = ajustarTopo;
  // FIXO-01 (pedido do dono, 02/12/2026): no computador a faixa de filtros e o submenu ficam presos ao rolar. Mede as alturas
  // de verdade (a barra do topo pode ter 2 linhas; a faixa cresce com as etiquetas) e põe nas variáveis que o CSS usa.
  function medirFixos() {
    const raiz = document.documentElement.style;
    if (mqGaveta.matches) { for (const v of ['--barra', '--sub-top', '--fixo', '--topo']) raiz.removeProperty(v); return; }
    const barra = 0; // NAV-LAT-01: no computador a barra é a coluna da esquerda; a linha do caminho (faixa) fica no alto
    const sb = document.getElementById('sidebar');
    const faixa = sb && getComputedStyle(sb).display !== 'none' ? sb.offsetHeight : 0;
    const sub = content.querySelector('.submenu');
    raiz.setProperty('--barra', barra + 'px');
    raiz.setProperty('--sub-top', (barra + faixa) + 'px');
    raiz.setProperty('--fixo', (barra + faixa + (sub ? sub.offsetHeight : 0)) + 'px');
    raiz.setProperty('--topo', (barra + faixa) + 'px'); // cabeçalhos presos (top: var(--topo)) ficam logo abaixo da linha do caminho
  }
  TS.medirFixos = medirFixos;
  window.addEventListener('resize', TS.debounce ? TS.debounce(medirFixos, 120) : medirFixos);
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => medirFixos()); for (const el of [document.querySelector('.topbar'), document.getElementById('sidebar')]) if (el) ro.observe(el); }
  if (document.getElementById('tabs') && TS.sinalRolagem) TS.sinalRolagem(document.getElementById('tabs')); // borda esmaecida quando há abas escondidas
  window.addEventListener('resize', TS.debounce ? TS.debounce(ajustarTopo, 120) : ajustarTopo);

  /**
   * Menu por assunto: Vendas · Clientes · Equipe · Estoque e Margem · ⚙. Cada grupo mostra só as telas que a pessoa pode ver;
   * grupo com uma tela só vira uma aba com o nome da tela; com mais de uma, a tela tem um submenu no topo.
   */
  const ROTULO = { inicio: 'Início', resumo: 'Resumo', comparativos: 'Comparativos', promocao: 'Promoção', cupons: 'Cupons', conferencia: 'Conferência', nfsaida: 'Notas fiscais', creditos: 'Notas fiscais', orcamento: 'Orçamento', checklist: 'Checklist', hoje: 'Hoje', clilista: 'Lista de clientes', clientes: 'Indicadores', campanhas: 'Campanhas', conversas: 'Conversas', espera: 'Lista de espera', premios: 'Prêmios',
    comissionamento: 'Comissionamento', minha: 'Minha comissão', mapa: 'Movimento e escala', rentab: 'Rentabilidade', precos: 'Preços', kits: 'Kits e Sets', site: 'Site', estoque: 'Estoque', pedido: 'Pedido', notas: 'Notas fiscais', inventario: 'Inventário', sugestoes: '⭐ Sugestões', catalogo: 'Compartilhar catálogo', validade: 'Validade', dre: 'Resultado' };
  TS.GRUPOS = [];
  function montarMenu(grupoEst, temConfig) {
    const tabs = document.getElementById('tabs');
    const G = [
      ['Início', ['inicio']],
      ['Vendas', ['resumo', 'comparativos', 'promocao', 'cupons', 'conferencia', 'orcamento']],
      ['Clientes', ['hoje', 'clilista', 'clientes', 'campanhas', 'conversas', 'espera', 'premios']],
      ['Equipe', ['comissionamento', 'minha', 'mapa', 'checklist']],
      ['Produtos', grupoEst.filter((p) => ['rentab', 'precos', 'kits', 'site'].includes(p))],
      ['Estoque', grupoEst.filter((p) => ['estoque', 'validade', 'pedido', 'notas', 'inventario', 'sugestoes', 'catalogo'].includes(p))],
      ['Resultado', grupoEst.filter((p) => p === 'dre')],
    ].map(([nome, ps]) => [nome, ps.filter((p) => PAGES.includes(p))]).filter(([, ps]) => ps.length);
    TS.GRUPOS = G;
    // NAV-LAT-01: no computador o menu é a coluna da esquerda (ícone + nome; as telas do grupo aberto embaixo dele);
    // no celular continuam as pílulas do topo (o ícone some pelo CSS)
    tabs.replaceChildren(...G.map(([nome, ps]) => { const rot = ps.length === 1 ? ROTULO[ps[0]] : nome;
      return h('a', { href: '#' + ps[0], 'data-page': ps[0], 'data-grupo': ps.join(','), title: rot }, icone(nome), h('span', { class: 'nav-txt' }, rot)); }));
    // Configurações fica no menu da conta (nome no canto direito)
    if (temConfig && !document.getElementById('menuConfig')) {
      document.getElementById('userPop').prepend(h('a', { class: 'user-item', id: 'menuConfig', href: '#config', role: 'menuitem', onclick: () => { document.getElementById('userPop').hidden = true; } }, '⚙ Configurações'));
    }
    // ordem das telas = ordem do menu
    const ordem = G.flatMap(([, ps]) => ps);
    PAGES = [...ordem, ...PAGES.filter((p) => !ordem.includes(p))];
  }
  const ICO = {
    'Início': 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
    Vendas: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
    Clientes: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3',
    Equipe: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21v-1a7 7 0 0 1 14 0v1M12 15v3',
    Produtos: 'M20 13l-7 7-9-9V4h7zM7.5 7.5h.01',
    Estoque: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
    Resultado: 'M4 4h16v16H4zM8 15l3-3 2 2 4-5',
    Mais: 'M3.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M10.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M17.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0',
    'Configurações': 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  };
  function icone(nome) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '20'); svg.setAttribute('height', '20'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'nav-ico');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', ICO[nome] || ICO['Início']); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.8'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
    svg.append(p);
    return svg;
  }
  /** NAV-LAT-01: as telas do grupo aberto embaixo dele no menu da esquerda e o caminho ("Estoque › Pedido") na linha de cima */
  function marcarMenu() {
    const tabs = document.getElementById('tabs');
    if (!tabs) return;
    tabs.querySelectorAll('.nav-sub').forEach((e) => e.remove());
    const pg = state.page === 'nfsaida' || state.page === 'creditos' ? 'notas' : state.page;
    const g = TS.GRUPOS.find(([, ps]) => ps.includes(pg));
    const ativa = tabs.querySelector('a.active');
    if (g && g[1].length > 1 && ativa) ativa.after(h('div', { class: 'nav-sub', role: 'group', 'aria-label': g[0] }, g[1].map((p) => h('a', { href: '#' + p, class: p === pg ? 'on' : null, 'aria-current': p === pg ? 'page' : null }, ROTULO[p]))));
    const cam = document.getElementById('caminho');
    if (cam) {
      const tela = state.page === 'config' ? 'Configurações' : ROTULO[pg] || '';
      cam.replaceChildren(...(g && g[1].length > 1 ? [h('span', { class: 'cam-g' }, g[0]), h('span', { class: 'cam-sep', 'aria-hidden': 'true' }, '›')] : []), h('b', { 'aria-current': 'page' }, tela));
    }
    barraMob(g);
  }
  /** NAV-MOB-01 (opção B aprovada pelo dono, 10/12/2026): no celular o menu é a barra fixa embaixo, como nos aplicativos — até 4 grupos
   *  (Início, Vendas, Clientes e Estoque primeiro, os que a pessoa tem) e "Mais", que abre a folha com os outros grupos, as telas deles,
   *  Configurações e Ajuda. Com até 5 grupos, todos na barra e sem "Mais". As telas do grupo continuam no submenu do alto da tela. */
  const BARRA_PREF = ['Início', 'Vendas', 'Clientes', 'Estoque'];
  // com o teclado aberto (campo de texto em foco) a barra sai, para não ficar por cima do que se digita
  const ehCampoTexto = (el) => el && (el.tagName === 'TEXTAREA' || el.isContentEditable || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file'].includes(el.type)));
  document.addEventListener('focusin', (e) => { if (ehCampoTexto(e.target)) document.body.classList.add('bmob-teclado'); });
  // volta um instante depois: o toque que tirou o foco do campo não pode cair na barra que reaparece por baixo do dedo
  document.addEventListener('focusout', (e) => { if (ehCampoTexto(e.target)) setTimeout(() => { if (!ehCampoTexto(document.activeElement)) document.body.classList.remove('bmob-teclado'); }, 400); });
  function gruposDaBarra() {
    const G = TS.GRUPOS || [];
    if (G.length <= 5) return { barra: G, mais: [] };
    const barra = BARRA_PREF.map((n) => G.find(([nome]) => nome === n)).filter(Boolean);
    for (const g of G) if (barra.length < 4 && !barra.includes(g)) barra.push(g);
    barra.sort((a, b) => G.indexOf(a) - G.indexOf(b));
    return { barra, mais: G.filter((g) => !barra.includes(g)) };
  }
  function abrirMaisTelas() {
    const { mais } = gruposDaBarra();
    const fundo = h('div', { class: 'cp-modal-bg folha-bg bmob-folha-bg' });
    const fechar = () => fundo.remove();
    fundo.addEventListener('click', (e) => { if (e.target === fundo || e.target.closest('a')) fechar(); });
    fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') { fechar(); document.getElementById('bmobMais')?.focus(); } });
    const grupo = (nome, links, rot = nome) => h('div', { class: 'bmob-g' }, h('div', { class: 'bmob-gt' }, icone(nome), rot), h('div', { class: 'bmob-lk' }, links));
    const corpo = mais.map(([nome, ps]) => grupo(nome, ps.map((p) => h('a', { href: '#' + p, class: p === state.page ? 'on' : null, 'aria-current': p === state.page ? 'page' : null }, ROTULO[p]))));
    const extra = [];
    if (document.getElementById('menuConfig')) extra.push(h('a', { href: '#config', class: state.page === 'config' ? 'on' : null }, 'Configurações'));
    if (TS.ajuda && TS.ajuda.abrir) extra.push(h('button', { type: 'button', onclick: () => { fechar(); TS.ajuda.abrir(); } }, '❓ Ajuda'));
    if (extra.length) corpo.push(grupo('Configurações', extra, 'Painel'));
    fundo.append(h('div', { class: 'folha bmob-folha', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Mais telas' },
      h('div', { class: 'folha-puxa', 'aria-hidden': 'true' }),
      h('div', { class: 'folha-cab' }, h('h3', null, 'Mais telas'), h('button', { type: 'button', class: 'folha-x', 'aria-label': 'Fechar', onclick: fechar }, '✕')),
      h('div', { class: 'bmob-corpo' }, corpo)));
    document.body.append(fundo);
    (fundo.querySelector('.bmob-lk a, .bmob-lk button'))?.focus({ preventScroll: true });
  }
  function barraMob(gAtual) {
    let bar = document.getElementById('barraMob');
    const { barra, mais } = gruposDaBarra();
    if (!barra.length) { if (bar) bar.remove(); document.body.classList.remove('com-bmob'); return; }
    if (!bar) { bar = h('nav', { class: 'bmob', id: 'barraMob', 'aria-label': 'Menu' }); document.body.append(bar); }
    document.body.classList.add('com-bmob');
    const naBarra = gAtual && barra.includes(gAtual);
    const itens = barra.map(([nome, ps]) => {
      const on = gAtual && gAtual[0] === nome;
      return h('a', { href: '#' + ps[0], class: 'bmob-it' + (on ? ' on' : ''), 'aria-current': on ? 'page' : null, 'data-grupo': nome }, icone(nome), h('span', null, nome));
    });
    if (mais.length) {
      const on = !naBarra;
      itens.push(h('button', { type: 'button', id: 'bmobMais', class: 'bmob-it' + (on ? ' on' : ''), 'aria-haspopup': 'dialog', onclick: abrirMaisTelas },
        icone('Mais'), h('span', null, 'Mais')));
    }
    bar.replaceChildren(...itens);
  }
  TS.marcarMenu = marcarMenu;
  // menu recolhido (só os ícones): sozinho abaixo de 1440 px (as telas de duas colunas precisam da largura); a pessoa pode abrir ou recolher pelo botão e o painel lembra neste aparelho
  const mqEstreito = matchMedia('(max-width: 1439px)');
  const chaveRec = 'teashop.menuRecolhido';
  // janela estreita (861 a 1199 px): o menu sai da tela e abre por cima pelo ☰ da linha do caminho; as tabelas precisam da largura
  // toda (a regra de não rolar de lado vale a partir de 1100 px, com a fonte mais larga do servidor de testes)
  const mqMenuGaveta = matchMedia('(min-width: 861px) and (max-width: 1199px)');
  function aplicarRecolhido() {
    let pref = null;
    try { pref = localStorage.getItem(chaveRec); } catch { /* navegação privada */ }
    const gaveta = mqMenuGaveta.matches;
    const rec = !gaveta && (pref === null ? mqEstreito.matches : pref === '1');
    document.body.classList.toggle('nav-rec', rec);
    document.body.classList.toggle('nav-gaveta', gaveta);
    if (!gaveta) document.body.classList.remove('menu-aberto');
    // recolhido ou na gaveta, o seletor de loja não fica à vista na coluna: vai para a linha do caminho (o mesmo elemento, com os mesmos eventos)
    const sel = document.getElementById('lojaSel'), cam = document.getElementById('caminho'), pe = document.querySelector('.topbar-right');
    // NAV-PE-01 (opção B aprovada pelo dono, 11/12/2026): com o menu aberto o seletor fica logo abaixo da marca, acima do Início;
    // no celular volta para a barra do topo
    const tabs = document.getElementById('tabs');
    if (sel && cam && pe && tabs) {
      const noAlto = (rec || gaveta) && !mqGaveta.matches;
      if (noAlto) { if (sel.parentNode !== cam.parentNode) cam.before(sel); }
      else if (mqGaveta.matches) { if (sel.parentNode !== pe) pe.prepend(sel); }
      else if (sel.nextElementSibling !== tabs) tabs.before(sel);
    }
    const b = document.getElementById('btnRecolher');
    if (b) { const t = gaveta ? 'Fechar o menu' : rec ? 'Abrir o menu' : 'Recolher o menu'; b.setAttribute('aria-label', t); b.title = t; b.setAttribute('aria-expanded', String(gaveta ? document.body.classList.contains('menu-aberto') : !rec)); }
    TS.medirFixos && TS.medirFixos();
  }
  function abrirMenuGaveta(abrir) {
    document.body.classList.toggle('menu-aberto', !!abrir);
    document.getElementById('btnMenu')?.setAttribute('aria-expanded', String(!!abrir));
    if (abrir) document.querySelector('#tabs a.active, #tabs a')?.focus();
  }
  document.getElementById('btnMenu')?.addEventListener('click', () => abrirMenuGaveta(!document.body.classList.contains('menu-aberto')));
  document.getElementById('scrim')?.addEventListener('click', () => abrirMenuGaveta(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('menu-aberto')) { abrirMenuGaveta(false); document.getElementById('btnMenu')?.focus(); } });
  window.addEventListener('hashchange', () => abrirMenuGaveta(false));
  document.getElementById('btnRecolher')?.addEventListener('click', () => {
    if (document.body.classList.contains('nav-gaveta')) { abrirMenuGaveta(false); return; }
    const rec = !document.body.classList.contains('nav-rec');
    try { localStorage.setItem(chaveRec, rec ? '1' : '0'); } catch { /* navegação privada */ }
    aplicarRecolhido();
  });
  mqEstreito.addEventListener('change', aplicarRecolhido);
  mqMenuGaveta.addEventListener('change', aplicarRecolhido);
  mqGaveta.addEventListener('change', aplicarRecolhido);
  aplicarRecolhido();
  /** submenu do grupo da tela (quando o grupo tem mais de uma tela) */
  TS.subGrupo = (atual) => {
    if (atual === 'nfsaida' || atual === 'creditos') atual = 'notas'; // Notas fiscais → Saída fica dentro de Notas fiscais
    const g = TS.GRUPOS.find(([, ps]) => ps.includes(atual));
    if (!g || g[1].length < 2) return document.createDocumentFragment();
    return TS.ativoVisivel(h('nav', { class: 'submenu submenu-grupo', 'aria-label': g[0] }, g[1].map((p) => h('a', { href: '#' + p, class: p === atual ? 'on' : null, 'aria-current': p === atual ? 'page' : null }, ROTULO[p]))));
  };

  /** abas conforme o perfil */
  function configurarAbas(eu) {
    if (!eu.perfil) {
      if (!PAGES.includes('campanhas')) PAGES.splice(PAGES.indexOf('clientes'), 1, 'hoje', 'clilista', 'clientes', 'campanhas', 'conversas', 'espera', 'premios');
      PAGES = PAGES.filter((p) => p !== 'minha');
      if (!PAGES.includes('checklist')) PAGES.push('checklist');
      montarMenu([], false);
      return;
    }
    if (eu.perfil === 'vendedor') PAGES = [...TS.PAGINAS_VENDEDOR];
    else if (Array.isArray(eu.telas)) PAGES = PAGES.filter((p) => p === 'inicio' || (eu.telas.includes(p) && (p !== 'clientes' || eu.pode?.clientes))); // Início: todos (só mostra o que a pessoa pode ver)
    else if (!eu.pode?.clientes) PAGES = PAGES.filter((p) => p !== 'clientes');
    if (!PAGES.length) PAGES = ['resumo'];
    // "minha" (comissão do próprio vendedor / por vendedor para o gerente sem o Comissionamento completo)
    const comMinha = eu.perfil === 'vendedor' || (eu.perfil === 'gerente' && PAGES.includes('minha') && !PAGES.includes('comissionamento'));
    if (!comMinha) PAGES = PAGES.filter((p) => p !== 'minha');
    else if (!PAGES.includes('minha')) PAGES.push('minha');
    ROTULO.minha = eu.perfil === 'vendedor' ? 'Minha comissão' : 'Comissão por vendedor';
    if (eu.perfil === 'vendedor') document.body.classList.add('perfil-vendedor');
    // lista de espera: vendedoras sempre; gerente só com a tela liberada
    const veEspera = eu.perfil !== 'gerente' || !Array.isArray(eu.telas) || eu.telas.includes('espera');
    PAGES = PAGES.filter((p) => p !== 'espera');
    if (PAGES.includes('clientes')) PAGES.splice(PAGES.indexOf('clientes'), 1, 'hoje', 'clilista', 'clientes', 'campanhas', ...(veEspera ? ['espera'] : []));
    else if (veEspera) PAGES.push('espera');
    // Conversas do WhatsApp: admin e franqueado (o admin pode tirar); gerente e vendedora quando o admin libera
    // (ZAP-PERM-02, CONV-PERF-01; o servidor também confere). Vem depois de Campanhas, ou antes da Lista de espera
    const veConv = eu.pode?.conversas ?? ['admin', 'franqueado'].includes(eu.perfil); // a apresentação não manda `pode.conversas`
    if (veConv && !PAGES.includes('conversas')) {
      if (PAGES.includes('campanhas')) PAGES.splice(PAGES.indexOf('campanhas') + 1, 0, 'conversas');
      else if (PAGES.includes('espera')) PAGES.splice(PAGES.indexOf('espera'), 0, 'conversas');
      else PAGES.push('conversas');
    }
    // Prêmios da fidelidade (PREMIO-01): todos os perfis, no fim do grupo Clientes (só o admin muda a lista)
    PAGES = PAGES.filter((p) => p !== 'premios');
    const iPr = Math.max(PAGES.indexOf('espera'), PAGES.indexOf('conversas'), PAGES.indexOf('campanhas'));
    if (iPr >= 0) PAGES.splice(iPr + 1, 0, 'premios'); else PAGES.push('premios');
    // Estoque e Margem: admin e franqueado veem tudo; gerente só as telas liberadas em Configurações → Usuários
    // Produtos (Rentabilidade, Preços, Site), Estoque (Estoque, Pedido, Notas fiscais) e Resultado
    const EST = ['rentab', 'precos', 'kits', 'site', 'estoque', 'validade', 'pedido', 'notas', 'inventario', 'catalogo', 'dre'];
    const grupoEst = eu.pode?.configurar ? EST : EST.filter((p) => (eu.telas || []).includes(p));
    if (eu.perfil === 'vendedor' && !grupoEst.includes('inventario')) grupoEst.push('inventario'); // a vendedora conta o estoque
    if (eu.perfil === 'vendedor' && !grupoEst.includes('validade')) grupoEst.unshift('validade'); // e acompanha a validade dos lotes
    // ⭐ sugestões para o pedido: vendedora sempre; gerente só com a tela marcada (sem escolha = padrão, que inclui)
    const veSug = eu.perfil !== 'gerente' || !Array.isArray(eu.telas) || eu.telas.includes('sugestoes');
    if (veSug && !grupoEst.includes('sugestoes')) grupoEst.push('sugestoes');
    TS.telasEstoque = grupoEst;
    PAGES = [...PAGES.filter((p) => !grupoEst.includes(p)), ...grupoEst, ...(grupoEst.includes('notas') ? ['nfsaida', 'creditos'] : [])];
    // checklist de abertura e fechamento: todo mundo da loja
    PAGES = [...PAGES.filter((p) => p !== 'checklist'), 'checklist'];
    // orçamento para empresas: só admin e franqueado (mostra custo e margem)
    if (eu.perfil === 'admin' || eu.perfil === 'franqueado' || eu.pode?.configurar) PAGES = [...PAGES.filter((p) => p !== 'orcamento'), 'orcamento'];
    if (eu.pode?.configurar) PAGES = [...PAGES, 'config'];
    montarMenu(grupoEst, !!eu.pode?.configurar);
    // nome no menu da conta
    const nome = String(eu.nome || eu.usuario || '').trim();
    document.getElementById('userNome').textContent = nome.split(/\s+/)[0] || 'Conta';
    document.getElementById('userIni').textContent = (nome[0] || '?').toUpperCase();
  }

  // ---------- lojas do usuário ----------
  async function iniciar() {
    try {
      const r = await fetch(TS.api('eu'), { credentials: 'same-origin' });
      if (r.status === 401 && !TS.demo) { irParaLogin(); return; }
      const eu = await r.json();
      TS.eu = eu;
      // HOMOLOG-01: painel de teste da VPS — faixa amarela fixa e o título da aba marcado (nada sai daqui)
      if (eu.ambiente === 'homologacao' && !document.querySelector('.faixa-homolog')) {
        document.body.classList.add('em-homolog');
        document.body.append(h('div', { class: 'faixa-homolog', role: 'status' }, 'HOMOLOGAÇÃO · dados de cópia · nada é enviado (sem AppNext, FIXE, WhatsApp, e-mail nem IA)'));
        if (!/^\[HOMOLOG\]/.test(document.title)) document.title = '[HOMOLOG] ' + document.title;
      }
      Guardados.limpar(); // outra pessoa entrou neste aparelho: o que era dela sai daqui
      TS.lojas = eu.lojas || [];
      configurarAbas(eu);
      TS.sistemaInit && TS.sistemaInit(eu);
      TS.iaInit && TS.iaInit(eu);
      TS.notif && TS.notif.iniciar(); // service worker das notificações + item "Notificações e aplicativo" do menu
      TS.guia && TS.guia.conferir(); // primeiro acesso do franqueado: abre a configuração guiada da loja (uma vez)
      TS.ajuda && TS.ajuda.iniciar && TS.ajuda.iniciar(); // menu do nome → ❓ Ajuda (AJUDA-01)
      TS.widgetCel && TS.widgetCel.iniciar(); // menu do nome → 📱 Widget do celular (admin e franqueado; WIDGET-04)
      TS.novidades && TS.novidades.iniciar(); // "O que mudou no painel": uma vez por novidade, só as da pessoa (NOV-01)
      TS.lotesPend && TS.lotesPend.iniciar(); // "Tem lote sem preencher": uma vez por login, todos os perfis (LOTE-PEND-01)
      const salvo = localStorage.getItem(TS.demo ? 'teashop.demo.loja' : 'teashop.loja');
      const ids = TS.lojas.map((l) => l.id);
      if (TS.lojas.length > 1) ids.push('todas');
      state.loja = ids.includes(salvo) ? salvo : ids[0];
      const sel = document.getElementById('lojaSel');
      if (TS.lojas.length > 1) {
        sel.replaceChildren(...TS.lojas.map((l) => h('option', { value: l.id }, l.nome)), h('option', { value: 'todas' }, 'Todas as lojas'));
        sel.value = state.loja;
        sel.hidden = false;
        sel.addEventListener('change', () => {
          state.loja = sel.value;
          state.invId = null;
          TS.limparCaches && TS.limparCaches();
          try { localStorage.setItem(TS.demo ? 'teashop.demo.loja' : 'teashop.loja', state.loja); } catch { /* ok */ }
          // nas Configurações (todas as lojas) a tela fica; a loja escolhida vale para as outras telas
          if (state.page !== 'config') content.replaceChildren(h('div', { class: 'loading' }, h('div', null, h('div', { class: 'spinner' }), h('p', null, 'Carregando a loja…'))));
          carregar(false);
          TS.scriptLoja();
        });
      } else if (TS.lojas.length === 1) {
        document.querySelector('.brand-sub').textContent = TS.lojas[0].nome;
      }
    } catch (e) { console.error(e); }
    carregar(false);
    TS.scriptLoja();
  }
  iniciar();

  // "Todas as lojas" já guardado neste aparelho (pedido do dono: demorava ao escolher): uns segundos depois de abrir uma loja,
  // com a página à vista e sem economia de dados, busca o pacote de todas as lojas em segundo plano e guarda (as mesmas regras dos
  // Guardados). Ao escolher "Todas as lojas", a tela abre na hora com ele e o servidor só confere (304).
  async function adiantarTodas() {
    try {
      if (TS.demo || state.loja === 'todas' || !(TS.lojas && TS.lojas.length > 1) || (TS.eu && TS.eu.perfil === 'vendedor')) return;
      if (document.hidden || (navigator.connection && navigator.connection.saveData)) return;
      const qs = new URLSearchParams({ loja: 'todas' });
      qs.set('desde', desdeParcial());
      const chave = qs.toString();
      const g = await Guardados.ler('todas', chave);
      const res = await fetch(TS.api('dados?' + qs), { credentials: 'same-origin', headers: g && g.etag ? { 'If-None-Match': g.etag } : {} });
      if (!res.ok) return; // 304: o que está guardado já é o atual
      const dono = res.headers.get('X-Painel-Usuario');
      if (dono != null && TS.eu && dono !== (TS.eu.usuario || '')) return;
      if (res.headers.get('X-Dados-Aviso')) return;
      const texto = await res.text();
      Guardados.salvar('todas', chave, texto, res.headers.get('ETag'), res.headers.get('X-Dados-Em') || null);
    } catch { /* só um adiantamento: sem rede, fica para a próxima */ }
  }
  setTimeout(() => { (window.requestIdleCallback || ((f) => setTimeout(f, 0)))(() => adiantarTodas()); }, 20e3);
  setInterval(() => adiantarTodas(), 15 * 60e3);

  // painel atualizado com a aba aberta: avisa e oferece recarregar (senão a tela continua com a versão antiga)
  const minhaVersao = (() => { const sc = [...document.scripts].find((x) => /\?v=/.test(x.src)); return sc ? new URL(sc.src).searchParams.get('v') : null; })();
  let avisado = false;
  async function conferirVersao() {
    if (avisado || !minhaVersao || TS.demo) return;
    try {
      const j = await (await fetch('/api/versao', { credentials: 'same-origin', cache: 'no-store' })).json();
      if (!j.v || j.v === minhaVersao) return;
      avisado = true;
      const b = TS.h('div', { class: 'aviso-versao', role: 'status' }, TS.h('span', null, 'O painel foi atualizado.'),
        TS.h('button', { type: 'button', class: 'btn primary', onclick: () => location.reload() }, 'Recarregar agora'));
      document.body.append(b);
    } catch { /* sem conexão: tenta depois */ }
  }
  setInterval(conferirVersao, 3 * 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) conferirVersao(); });
})();
