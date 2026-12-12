/* Estoque → Compartilhar catálogo (CAT-06…11): o link fixo da página pública com os chás em estoque (sem preço nem
   quantidade), as opções de como a cliente vê e as funcionalidades de cada chá (marcadas sozinhas pelos benefícios do
   site; a equipe ajusta e a marcação dela vale). Quem tem a tela Estoque; o servidor confere (src/catalogo-api.js).
   Na apresentação as mudanças ficam só no navegador. */
(function () {
  const { h, state } = TS;
  const DEMO = { loja: null, d: null };

  async function getJson(url) {
    const r = await fetch(url, { credentials: 'same-origin' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Não deu certo.');
    return j;
  }
  async function enviar(metodo, url, corpo) {
    const r = await fetch(url, { method: metodo, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Painel': '1' }, body: JSON.stringify(corpo || {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Não deu certo.');
    return j;
  }
  const q = (loja) => `loja=${encodeURIComponent(loja)}`;

  // ---------- apresentação: tudo na memória da página ----------
  function recontar(d) {
    const entra = (c) => (c.foto || d.cfg.semFoto) && (!c.acess || d.cfg.acessorios);
    const entram = d.chas.filter(entra);
    d.total = entram.length;
    const p = new URLSearchParams({ loja: DEMO.loja, ordem: d.cfg.ordem, selo: d.cfg.selo ? '1' : '0', semFoto: d.cfg.semFoto ? '1' : '0', acessorios: d.cfg.acessorios ? '1' : '0' });
    d.link = '/catalogo/demo?' + p.toString();
    return d;
  }
  async function carregar(loja) {
    if (!TS.demo) return getJson(`/api/catalogo?${q(loja)}`);
    if (DEMO.loja !== loja) { DEMO.d = await getJson(TS.api(`catalogo?${q(loja)}`)); DEMO.loja = loja; }
    return recontar(DEMO.d);
  }
  async function salvarCfg(loja, cfg) {
    if (!TS.demo) return enviar('PUT', `/api/catalogo/cfg?${q(loja)}`, cfg);
    Object.assign(DEMO.d.cfg, cfg); return recontar(DEMO.d);
  }
  async function linkNovo(loja) {
    if (!TS.demo) return enviar('POST', `/api/catalogo/link-novo?${q(loja)}`);
    await TS.avisar('Na apresentação o link não muda. Na loja de verdade, o link antigo para de funcionar e a loja passa a usar o novo.', { titulo: 'Apresentação' });
    return DEMO.d;
  }
  async function marcar(loja, cod, funcs) {
    if (!TS.demo) return enviar('PUT', `/api/catalogo/marcar?${q(loja)}`, { cod, funcs });
    const c = DEMO.d.chas.find((x) => x.cod === cod);
    if (funcs === null) { c.funcs = c.funcsSite || c.funcs; c.auto = true; } else { if (c.auto) c.funcsSite = c.funcs; c.funcs = funcs; c.auto = false; }
    return recontar(DEMO.d);
  }
  async function lerFichas(loja) {
    if (!TS.demo) return enviar('POST', `/api/catalogo/fichas-agora?${q(loja)}`);
    await TS.avisar('Na apresentação as fichas são fictícias. Na loja de verdade, o painel lê de novo no site a ficha de cada chá em estoque, uma página por vez (uns 2 a 3 segundos cada), e o número "Com ficha do site" sobe enquanto lê.', { titulo: 'Apresentação' });
    return DEMO.d;
  }
  async function criarFunc(loja, nome) {
    if (!TS.demo) return enviar('POST', `/api/catalogo/funcs?${q(loja)}`, { nome });
    const n = String(nome || '').trim().replace(/\s+/g, ' ');
    if (n.length < 2 || n.length > 30) throw new Error('O nome precisa ter de 2 a 30 letras.');
    if (DEMO.d.funcs.some((f) => f.nome.toLowerCase() === n.toLowerCase())) throw new Error('Já existe uma funcionalidade com esse nome.');
    DEMO.d.funcs = [...DEMO.d.funcs, { id: 'fd' + Date.now().toString(36), nome: n }];
    return recontar(DEMO.d);
  }
  async function renomear(loja, fid, nome) {
    if (!TS.demo) return enviar('PUT', `/api/catalogo/funcs/${encodeURIComponent(fid)}?${q(loja)}`, { nome });
    const n = String(nome || '').trim().replace(/\s+/g, ' ');
    if (n.length < 2 || n.length > 30) throw new Error('O nome precisa ter de 2 a 30 letras.');
    DEMO.d.funcs = DEMO.d.funcs.map((f) => (f.id === fid ? { ...f, nome: n } : f));
    return recontar(DEMO.d);
  }

  TS.pages.catalogo = function (root) {
    if (TS.subEstoque) root.append(TS.subEstoque('catalogo'));
    root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', { class: 'page-title' }, 'Compartilhar catálogo'),
      h('div', { class: 'page-sub' }, 'Um link para mandar às clientes com os chás que a loja tem agora, com foto e para que serve. Sem preço e sem quantidade; o link é sempre o mesmo e se atualiza sozinho com o estoque.'))));
    if (!state.loja || state.loja === 'todas') { root.append(h('div', { class: 'notice' }, 'O catálogo é de cada loja: escolha uma loja no seletor do topo.')); return; }
    const corpo = h('div', null, h('div', { class: 'card' }, h('div', { class: 'loading' }, h('div', null, h('div', { class: 'spinner' }), h('p', null, 'Carregando…')))));
    root.append(corpo);
    const loja = state.loja;
    const vis = { estado: {}, editar: false };
    carregar(loja).then((d) => { if (corpo.isConnected) pintar(corpo, loja, d, vis); })
      .catch((e) => corpo.replaceChildren(h('div', { class: 'notice err' }, e.message)));
  };

  const quando = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })}, às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}`;
  };

  function pintar(corpo, loja, d, vis) {
    const repintar = (nd) => { if (nd) d = nd; pintar(corpo, loja, d, vis); };
    const acao = (fn) => async (ev) => {
      const b = ev && ev.currentTarget; if (b) b.disabled = true;
      try { repintar(await fn()); } catch (e) { if (!e.cancelou) TS.naoSalvo(e); if (b && b.isConnected) b.disabled = false; }
    };
    const url = location.origin + d.link;
    const ultimas = d.chas.filter((c) => c.ultimas && (c.foto || d.cfg.semFoto) && (!c.acess || d.cfg.acessorios)).length;

    // ---------- avisos ----------
    const avisos = [
      !d.whats ? h('div', { class: 'notice warn', 'data-aviso': 'sem-whats' }, 'A loja não tem WhatsApp cadastrado: o catálogo fica sem o botão "falar no WhatsApp". ',
        d.podeLink ? h('span', null, 'Cadastre em ', h('a', { href: '#config' }, 'Configurações → loja → Dados da loja'), '.') : 'Peça ao franqueado para cadastrar em Configurações.') : null,
      d.semFoto.length && !d.cfg.semFoto ? h('div', { class: 'notice', 'data-aviso': 'sem-foto' },
        `${d.semFoto.length === 1 ? '1 chá em estoque está' : `${d.semFoto.length} chás em estoque estão`} sem foto no site e ${d.semFoto.length === 1 ? 'fica' : 'ficam'} fora do catálogo: `,
        h('b', null, d.semFoto.slice(0, 6).join(', ') + (d.semFoto.length > 6 ? ` e mais ${d.semFoto.length - 6}` : '')), '. Para mostrar, marque "Produtos sem foto".') : null,
    ];

    // ---------- como está ----------
    const heroi = TS.heroi([
      { rot: 'No catálogo agora', num: TS.fmt.int(d.total), sub: d.total === 1 ? 'chá' : 'chás', dica: 'Chás a granel e envasados com estoque livre (sem o que está reservado para encomenda) e, se a opção estiver desligada, com foto no site.',
        linhas: [`de ${TS.fmt.int(d.emEstoque)} em estoque`, d.em ? `estoque de ${quando(d.em)}` : null] },
      { rot: 'Últimas unidades', num: d.cfg.selo ? TS.fmt.int(ultimas) : '—', dica: 'Selo que aparece na foto: chá a granel com menos de 700 g, envasado com 2 unidades ou menos. A cliente vê só o selo, nunca a quantidade.',
        linhas: [d.cfg.selo ? 'com o selo na foto' : 'selo desligado'] },
      { rot: 'Com ficha do site', num: TS.fmt.int(d.comFicha), dica: 'Descrição, benefícios, ingredientes e modo de preparo lidos da página do chá no site (uma vez por semana). As funcionalidades saem dos benefícios.',
        linhas: [d.lendoFichas ? `lendo as fichas do site: ${TS.fmt.int(d.lendoFichas.feitas)} de ${TS.fmt.int(d.lendoFichas.total)}…` : `de ${TS.fmt.int(d.emEstoque)} chás`] },
    ]);
    // "Ler as fichas agora" (CAT-11, pedido do dono 12/12/2026): só admin e franqueado; o servidor confere e a homologação recusa
    const linhaFichas = d.podeLink ? h('p', { class: 'muted cat-fichas' },
      d.lendoFichas ? 'Lendo as fichas no site agora; esta tela se atualiza sozinha.' : 'As fichas do site são lidas sozinhas uma vez por semana. Chegou chá novo ou o site mudou? ',
      d.lendoFichas ? null : h('button', { type: 'button', class: 'link-btn', 'data-acao': 'fichas', title: 'Lê de novo no site a descrição, os benefícios, os ingredientes e o modo de preparo de cada chá em estoque desta loja, uma página por vez. Leva alguns minutos; as funcionalidades marcadas pela equipe não mudam.',
        onclick: async (ev) => {
          const b = ev.currentTarget; b.disabled = true;
          try { repintar(await lerFichas(loja)); } catch (e) { TS.avisarErro(e); if (b.isConnected) b.disabled = false; }
        } }, 'Ler as fichas agora')) : null;
    clearTimeout(vis.timer);
    if (d.lendoFichas && !TS.demo) vis.timer = setTimeout(() => {
      if (!corpo.isConnected) return;
      if (document.visibilityState !== 'visible' || vis.editar) { repintar(); return; } // tenta de novo daqui a pouco
      carregar(loja).then((nd) => { if (corpo.isConnected) repintar(nd); }).catch(() => repintar());
    }, 15000);

    // ---------- o link ----------
    const campoLink = h('input', { class: 'f-input cat-link', value: url, readonly: true, 'aria-label': 'Link do catálogo', onfocus: (e) => e.target.select() });
    const msgWpp = `Olá! Veja os chás que temos na loja hoje: ${url}`;
    const cartaoLink = h('div', { class: 'card mt cat-card-link' },
      h('div', { class: 'card-head' }, h('div', null, h('div', { class: 'card-title' }, 'Link do catálogo'),
        h('div', { class: 'card-sub' }, 'Sempre o mesmo link: pode fixar no Instagram ou salvar nas respostas rápidas do WhatsApp.'))),
      campoLink,
      h('div', { class: 'cat-acoes' },
        h('a', { class: 'btn primary', href: 'https://wa.me/?text=' + encodeURIComponent(msgWpp), target: '_blank', rel: 'noopener', 'data-acao': 'enviar' }, 'Enviar no WhatsApp'),
        h('button', { type: 'button', class: 'btn', 'data-acao': 'copiar', onclick: (e) => {
          const b = e.currentTarget;
          const ok = () => { b.textContent = 'Link copiado ✓'; setTimeout(() => { if (b.isConnected) b.textContent = 'Copiar link'; }, 2500); };
          if (navigator.clipboard) navigator.clipboard.writeText(url).then(ok, () => { campoLink.select(); ok(); }); else { campoLink.select(); ok(); }
        } }, 'Copiar link'),
        h('a', { class: 'btn', href: d.link, target: '_blank', rel: 'noopener', 'data-acao': 'ver' }, 'Ver como a cliente'),
        d.podeLink ? h('button', { type: 'button', class: 'link-btn cat-novo', title: 'O link de agora para de funcionar (por exemplo, se foi parar onde não devia). Quem tem o antigo vê "Este link não existe mais".', onclick: acao(async () => {
          if (!confirm('Gerar um link novo? O link de agora para de funcionar e você precisa mandar o novo às clientes.')) throw Object.assign(new Error(''), { cancelou: true });
          return linkNovo(loja);
        }) }, 'Gerar link novo') : null));

    // ---------- opções ----------
    const caixa = (rot, k, dica) => h('label', { class: 'cat-op' }, h('input', { type: 'checkbox', checked: !!d.cfg[k], 'data-op': k, onchange: acao(() => salvarCfg(loja, { [k]: !d.cfg[k] })) }), h('span', null, rot), TS.dica(dica));
    const cartaoOpcoes = h('div', { class: 'card mt' },
      h('div', { class: 'card-head' }, h('div', null, h('div', { class: 'card-title' }, 'Como a cliente vê'), h('div', { class: 'card-sub' }, 'Vale na hora para quem abrir o link.'))),
      h('div', { class: 'cat-ops' },
        h('div', { class: 'cat-op-ordem' }, h('span', { class: 'f-label' }, 'Abrir separado por'),
          TS.seg([['Tipo', 'tipo', 'Chá verde, chá preto, infusões… (o grupo do AppNext, sem puro/aromatizado)'], ['Funcionalidade', 'func', 'Relaxar, sono, digestão… (a cliente pode trocar na página)']], d.cfg.ordem, (v) => acao(() => salvarCfg(loja, { ordem: v }))())),
        caixa('Selo "Últimas unidades"', 'selo', 'Na foto do chá a granel com menos de 700 g e do envasado com 2 unidades ou menos. Nunca mostra a quantidade.'),
        caixa('Produtos sem foto', 'semFoto', 'Mostra também os chás que não têm foto no site, com um desenho no lugar. Desligado, eles ficam fora do catálogo.'),
        caixa('Acessórios', 'acessorios', 'Mostra também os acessórios em estoque (bules, mugs, infusores…: o grupo ACESSÓRIOS do AppNext), num grupo próprio no fim. O selo "Últimas unidades" vale com 2 unidades ou menos.')));

    // ---------- chás e funcionalidades ----------
    const chipsDe = (c) => h('div', { class: 'cat-funcs' }, d.funcs.map((f) => {
      const on = c.funcs.includes(f.id);
      return h('button', { type: 'button', class: 'chip cat-f' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', title: on ? `Tirar "${f.nome}" deste chá` : `Marcar "${f.nome}" neste chá`,
        onclick: acao(() => marcar(loja, c.cod, on ? c.funcs.filter((x) => x !== f.id) : [...c.funcs, f.id])) }, f.nome);
    }));
    const cols = [
      { key: 'nome', label: 'Chá', align: 'l', sticky: true, wrap: true, title: 'Nome como aparece no catálogo (o do site, quando o chá está lá). Embaixo, o tipo em que ele entra.',
        render: (c) => h('div', { class: 'cat-cha' }, h('b', null, c.nome), ' ', c.ultimas ? h('span', { class: 'badge warn' }, 'Últimas unidades') : null,
          !c.foto ? h('span', { class: 'badge cinza', title: d.cfg.semFoto ? 'Aparece com um desenho no lugar da foto.' : 'Fica fora do catálogo enquanto "Produtos sem foto" estiver desligado.' }, d.cfg.semFoto ? 'sem foto' : 'sem foto · fora') : null,
          !c.ficha ? h('span', { class: 'badge cinza', title: 'O painel ainda não achou a página deste chá no site: fica sem a descrição.' }, 'sem ficha') : null,
          h('small', { class: 'muted cat-tipo' }, c.tipo)) },
      { key: 'funcs', label: 'Funcionalidades', align: 'l', wrap: true, title: 'Toque para marcar ou tirar. As do site saem sozinhas dos benefícios da página do chá; depois que a equipe mexe, vale a marcação da equipe.',
        render: chipsDe, sortVal: (c) => c.funcs.length },
      { key: 'origem', label: 'De onde vem', align: 'l', title: '"Do site": marcadas sozinhas pelos benefícios da página do chá. "Da equipe": alguém da loja ajustou ("voltar ao site" desfaz).',
        render: (c) => (c.auto ? h('span', { class: 'muted' }, 'do site') : h('span', null, 'da equipe ', h('button', { type: 'button', class: 'link-btn', onclick: acao(() => marcar(loja, c.cod, null)) }, 'voltar ao site'))),
        sortVal: (c) => (c.auto ? 0 : 1) },
    ];
    const tabela = TS.table({ cols, rows: d.chas, estado: vis.estado, sortKey: 'nome', sortDir: 'asc', search: 'Buscar chá ou tipo…', searchKeys: ['nome', 'tipo'], cls: 'cat-t',
      linhaMob: (c) => h('div', { class: 'lmob-it' }, h('div', { class: 'lmob-l1' }, h('b', null, c.nome), c.ultimas ? h('span', { class: 'badge warn' }, 'Últimas') : null),
        h('div', { class: 'lmob-l2' }, c.tipo, !c.foto ? ' · sem foto' : '', c.auto ? ' · funcionalidades do site' : ' · ajustadas pela equipe'),
        chipsDe(c), !c.auto ? h('div', { class: 'lmob-acoes' }, h('button', { type: 'button', class: 'link-btn', onclick: acao(() => marcar(loja, c.cod, null)) }, 'voltar ao site')) : null),
      empty: 'Nenhum chá com estoque agora.' });
    const lista = vis.editar ? editorLista(loja, d, acao, () => { vis.editar = false; repintar(); }) : null;
    const cartaoChas = h('div', { class: 'card mt' },
      h('div', { class: 'card-head' }, h('div', null, h('div', { class: 'card-title' }, `Chás em estoque (${d.chas.length})`),
        h('div', { class: 'card-sub' }, 'As funcionalidades separam o catálogo "por funcionalidade". Chá sem nenhuma aparece em "Outros".')),
        h('button', { type: 'button', class: 'btn', 'data-acao': 'editar-lista', onclick: () => { vis.editar = !vis.editar; repintar(); } }, vis.editar ? 'Fechar a lista' : 'Editar a lista')),
      lista, tabela);

    corpo.replaceChildren(...[...avisos, heroi, linhaFichas, cartaoLink, cartaoOpcoes, cartaoChas].filter(Boolean));
  }

  /** criar e renomear as funcionalidades da loja */
  function editorLista(loja, d, acao, fechar) {
    const novo = h('input', { class: 'f-input', maxlength: 30, placeholder: 'ex.: Gestantes', 'aria-label': 'Nome da funcionalidade nova' });
    return h('div', { class: 'cat-editor' },
      h('p', { class: 'muted' }, 'Renomear muda o nome em todos os chás. Para tirar uma funcionalidade de um chá, toque nela na tabela.'),
      h('ul', { class: 'cat-lista' }, d.funcs.map((f) => h('li', null, h('span', null, f.nome),
        h('button', { type: 'button', class: 'link-btn', onclick: async (ev) => {
          const n = await TS.perguntar(`Renomear "${f.nome}"`, { valor: f.nome, rotulo: 'Nome novo', max: 30, ok: 'Salvar', obrigatorio: true, falta: 'Escreva o nome.' });
          if (n && n !== f.nome) acao(() => renomear(loja, f.id, n))(ev);
        } }, 'renomear')))),
      h('div', { class: 'cat-nova' }, novo,
        h('button', { type: 'button', class: 'btn primary', onclick: (ev) => acao(() => criarFunc(loja, novo.value))(ev) }, '+ Criar'),
        h('button', { type: 'button', class: 'btn', onclick: fechar }, 'Pronto')));
  }
})();
