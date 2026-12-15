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
    const p = new URLSearchParams({ loja: DEMO.loja, ordem: d.cfg.ordem, selo: d.cfg.selo ? '1' : '0', semFoto: d.cfg.semFoto ? '1' : '0', acessorios: d.cfg.acessorios ? '1' : '0', eg: d.cfg.eg ? '1' : '0' });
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

  // Espaço Gourmet (CAT-18): uma mudança por vez; na apresentação, só na memória da página
  async function egAlterar(loja, corpo) {
    if (!TS.demo) return enviar('PUT', `/api/catalogo/eg?${q(loja)}`, corpo);
    const d = DEMO.d, e = d.eg;
    if (!e._base) e._base = [...e.itens, ...[e.xicara, e.take, ...(e.precos || []).flatMap((g) => [g.xicara, g.take])].filter(Boolean).map((cod) => { const o = e.opcoes.find((x) => x.cod === cod); return { cod, nome: o.nome, grupo: '', preco: o.preco, secao: 'beb', secaoAuto: 'beb', disp: false }; })];
    const pr = (cod) => (e.opcoes.find((x) => x.cod === cod) || {}).preco || null;
    const refazer = () => {
      e.precoXicara = pr(e.xicara); e.precoTake = pr(e.take);
      for (const g of e.precos) { g.precoXicara = pr(g.xicara); g.precoTake = pr(g.take); }
      const usados = new Set([e.xicara, e.take, ...e.precos.flatMap((g) => [g.xicara, g.take])].filter(Boolean));
      e.itens = e._base.filter((i) => !usados.has(i.cod));
    };
    // CAT-22: as mesmas palavras do nome do grupo (sem acento) no nome do chá ou do item
    const pal = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean).map((w) => w.replace(/OES$/, 'AO').replace(/S$/, ''));
    const casa = (g, n) => { const k = pal(g).filter((w) => w.length > 2), t = new Set(pal(n)); return k.length > 0 && k.every((w) => t.has(w)); };
    if (corpo.xicara !== undefined || corpo.take !== undefined) { Object.assign(e, corpo); refazer(); }
    else if (corpo.preco) {
      const p = corpo.preco, nomeOk = (n) => { const t = String(n || '').replace(/\s+/g, ' ').trim(); if (t.length < 2 || t.length > 30) throw new Error('O nome do preço precisa ter de 2 a 30 letras.'); return t; };
      if (p.novo !== undefined) {
        const nome = nomeOk(p.novo);
        if (e.precos.some((g) => g.nome.toLowerCase() === nome.toLowerCase())) throw new Error('Já existe um preço com esse nome.');
        const id = 'pd' + Date.now().toString(36), doG = e._base.filter((i) => casa(nome, i.nome));
        e.precos = [...e.precos, { id, nome, xicara: (doG.find((i) => /X[IÍ]CARA/i.test(i.nome)) || {}).cod || null, take: (doG.find((i) => /TAKE/i.test(i.nome)) || {}).cod || null }];
        for (const c of e.chas) if (!c.preco && casa(nome, c.nome)) c.preco = id;
      } else {
        const g = e.precos.find((x) => x.id === p.id);
        if (g && p.remover) { e.precos = e.precos.filter((x) => x !== g); for (const c of e.chas) if (c.preco === g.id) c.preco = null; }
        else if (g && p.nome !== undefined) g.nome = nomeOk(p.nome);
        else if (g) for (const k of ['xicara', 'take']) if (p[k] !== undefined) g[k] = p[k] || null;
      }
      refazer();
    } else if (corpo.precoCha) { const c = e.chas.find((x) => x.cod === corpo.precoCha.cod); if (c) c.preco = corpo.precoCha.id || null; } else if (corpo.disp) { const i = e._base.find((x) => x.cod === corpo.disp.cod); if (i) i.disp = corpo.disp.on; }
    else if (corpo.secao) { const i = e._base.find((x) => x.cod === corpo.secao.cod); if (i) i.secao = corpo.secao.v || i.secaoAuto; }
    else if (corpo.tipoBule) { const i = e._base.find((x) => x.cod === corpo.tipoBule.cod); if (i) { i.tipo = corpo.tipoBule.v; i.tipoAuto = false; } }
    else if (corpo.desc) { const i = e._base.find((x) => x.cod === corpo.desc.cod); if (i) i.desc = String(corpo.desc.txt || '').replace(/\s+/g, ' ').trim().slice(0, 160); }
    else if (corpo.foto) { const i = e._base.find((x) => x.cod === corpo.foto.cod); if (i) i.foto = corpo.foto.url; }
    else if (corpo.cha) {
      const { cod, on } = corpo.cha;
      if (on && !e.chas.some((c) => c.cod === cod)) {
        const t = e.todos.find((c) => c.cod === cod), em = d.chas.find((c) => c.cod === cod);
        if (t) e.chas = [...e.chas, { cod, nome: t.nome, tipo: t.tipo, foto: em ? !!em.foto : true, estoque: !!em }];
      } else if (!on) e.chas = e.chas.filter((c) => c.cod !== cod); // o preço especial sai junto
      const c = d.chas.find((x) => x.cod === cod); if (c) c.eg = on;
    }
    return recontar(d);
  }

  // foto da comida ou bebida (CAT-20): a tela diminui a foto (até 900 px, JPG) antes de mandar; o servidor confere de novo
  function diminuir(arquivo) {
    return new Promise((ok, falha) => {
      if (!/^image\/(jpeg|png|webp)$/.test(arquivo.type)) { falha(new Error('Use uma foto JPG, PNG ou WebP.')); return; }
      const img = new Image(), u = URL.createObjectURL(arquivo);
      img.onload = () => {
        const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(u);
        cv.toBlob((b) => (b ? ok(b) : falha(new Error('Não deu para ler a foto.'))), 'image/jpeg', 0.85);
      };
      img.onerror = () => { URL.revokeObjectURL(u); falha(new Error('Não deu para ler a foto.')); };
      img.src = u;
    });
  }
  async function egFoto(loja, cod, blob) {
    if (TS.demo) {
      const url = blob ? await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); }) : null;
      return egAlterar(loja, { foto: { cod, url } });
    }
    const r = await fetch(`/api/catalogo/eg/foto?${q(loja)}&cod=${encodeURIComponent(cod)}`, blob
      ? { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': blob.type || 'image/jpeg', 'X-Painel': '1' }, body: blob }
      : { method: 'DELETE', credentials: 'same-origin', headers: { 'X-Painel': '1' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || (r.status === 413 ? 'A foto pode ter até 2 MB.' : 'Não deu certo.'));
    return j;
  }
  const fotoSrc = (loja, i) => (typeof i.foto === 'number' ? `/api/catalogo/eg/foto?${q(loja)}&cod=${encodeURIComponent(i.cod)}&v=${i.foto}` : i.foto || null);
  /** janela "Foto e descrição" de uma comida ou bebida (CAT-20) */
  function janelaFoto(loja, i, acao) {
    const fundo = h('div', { class: 'cp-modal-bg' });
    const fechar = () => fundo.remove();
    fundo.addEventListener('click', (ev) => { if (ev.target === fundo) fechar(); });
    let nova = null, tirar = false;
    const prev = h('div', { class: 'cat-eg-fprev' });
    const arq = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', class: 'cat-eg-arq', 'aria-label': 'Escolher a foto' });
    const btTrocar = h('button', { type: 'button', class: 'btn', 'data-acao': 'eg-foto-escolher', onclick: () => arq.click() });
    const btTirar = h('button', { type: 'button', class: 'btn ghost-danger', 'data-acao': 'eg-foto-tirar', onclick: () => { nova = null; tirar = true; mostrar(); } }, 'Tirar a foto');
    const mostrar = () => {
      const src = nova ? URL.createObjectURL(nova) : tirar ? null : fotoSrc(loja, i);
      prev.replaceChildren(src ? h('img', { src, alt: '' }) : h('span', { class: 'muted' }, 'Sem foto'));
      btTrocar.textContent = src ? '📷 Trocar a foto' : '📷 Escolher a foto';
      btTirar.hidden = !src;
    };
    arq.addEventListener('change', async () => {
      const f = arq.files && arq.files[0]; arq.value = '';
      if (!f) return;
      try { nova = await diminuir(f); tirar = false; mostrar(); } catch (e) { TS.naoSalvo(e); }
    });
    const txt = h('textarea', { class: 'f-input', maxlength: 160, rows: 3, 'data-eg-desc': i.cod, placeholder: 'ex.: Massa folhada amanteigada, assada na hora.' });
    txt.value = i.desc || '';
    const conta = h('small', { class: 'muted' });
    const contar = () => { conta.textContent = `${txt.value.length} de 160`; };
    txt.addEventListener('input', contar); contar(); mostrar();
    fundo.append(h('div', { class: 'card cat-eg-fjan', role: 'dialog', 'aria-label': `Foto e descrição: ${i.nome}` },
      h('div', { class: 'cfl-cab' }, h('h3', null, i.nome), h('button', { type: 'button', class: 'cf-b', 'aria-label': 'Fechar', onclick: fechar }, '✕')),
      h('p', { class: 'muted' }, 'Foto e descrição que a cliente vê no catálogo. O preço vem do caixa.'),
      h('div', { class: 'cat-eg-fl' }, prev, h('div', { class: 'cat-eg-fbts' }, btTrocar, btTirar)), arq,
      h('p', { class: 'muted cat-eg-fdica' }, 'Foto do celular ou do computador (JPG, PNG ou WebP). O painel diminui a foto antes de guardar.'),
      h('label', { class: 'f-label' }, h('b', null, 'Descrição'), ' (até 160 letras)'), txt, conta,
      h('div', { class: 'cp-acoes' }, h('span', { style: { flex: 1 } }), h('button', { type: 'button', class: 'btn', onclick: fechar }, 'Cancelar'),
        h('button', { type: 'button', class: 'btn primary', 'data-acao': 'eg-foto-salvar', onclick: acao(async () => {
          let r = null;
          if (nova) r = await egFoto(loja, i.cod, nova);
          else if (tirar && i.foto) r = await egFoto(loja, i.cod, null);
          if (txt.value.replace(/\s+/g, ' ').trim() !== (i.desc || '')) r = await egAlterar(loja, { desc: { cod: i.cod, txt: txt.value } });
          fechar();
          return r;
        }) }, 'Salvar'))));
    document.body.append(fundo);
    txt.focus();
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
    const chipEg = (c) => (c.acess || !d.cfg.eg ? null : h('button', { type: 'button', class: 'chip cat-f cat-f-eg' + (c.eg ? ' on' : ''), 'aria-pressed': c.eg ? 'true' : 'false', 'data-eg': c.cod,
      title: c.eg ? 'Servido no Espaço Gourmet: aparece na aba ☕ Espaço Gourmet do catálogo, com o preço da xícara e do take away. Toque para tirar.' : 'Toque para marcar como servido no Espaço Gourmet (aparece na aba ☕ Espaço Gourmet do catálogo, com o preço da xícara e do take away, mesmo sem estoque).',
      onclick: acao(() => egAlterar(loja, { cha: { cod: c.cod, on: !c.eg } })) }, '☕ EG'));
    const chipsDe = (c) => h('div', { class: 'cat-funcs' }, [...d.funcs.map((f) => {
      const on = c.funcs.includes(f.id);
      return h('button', { type: 'button', class: 'chip cat-f' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', title: on ? `Tirar "${f.nome}" deste chá` : `Marcar "${f.nome}" neste chá`,
        onclick: acao(() => marcar(loja, c.cod, on ? c.funcs.filter((x) => x !== f.id) : [...c.funcs, f.id])) }, f.nome);
    }), chipEg(c)].filter(Boolean));
    const cols = [
      { key: 'nome', label: 'Chá', align: 'l', sticky: true, wrap: true, title: 'Nome como aparece no catálogo (o do site, quando o chá está lá). Embaixo, o tipo em que ele entra.',
        render: (c) => h('div', { class: 'cat-cha' }, h('b', null, c.nome), ' ', c.ultimas ? h('span', { class: 'badge warn' }, 'Últimas unidades') : null,
          !c.foto ? h('span', { class: 'badge cinza', title: d.cfg.semFoto ? 'Aparece com um desenho no lugar da foto.' : 'Fica fora do catálogo enquanto "Produtos sem foto" estiver desligado.' }, d.cfg.semFoto ? 'sem foto' : 'sem foto · fora') : null,
          !c.ficha ? h('span', { class: 'badge cinza', title: 'O painel ainda não achou a página deste chá no site: fica sem a descrição.' }, 'sem ficha') : null,
          h('small', { class: 'muted cat-tipo' }, c.tipo)) },
      { key: 'funcs', label: 'Funcionalidades', align: 'l', wrap: true, title: 'Toque para marcar ou tirar. As do site saem sozinhas dos benefícios da página do chá; depois que a equipe mexe, vale a marcação da equipe. "☕ EG" (no fim) marca o chá como servido no Espaço Gourmet.',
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

    // duas partes da tela (pedido do dono, 13/12/2026): a loja (chás e acessórios) e o Espaço Gourmet
    if (!d.eg) vis.aba = 'loja';
    const aba = vis.aba || 'loja';
    const secoes = d.eg ? h('div', { class: 'cat-secoes' }, TS.seg([
      ['🍃 Loja', 'loja', 'Como a cliente vê o catálogo e as funcionalidades dos chás e acessórios em estoque.'],
      ['☕ Espaço Gourmet', 'eg', 'A aba do Espaço Gourmet: chás servidos aqui, preço da xícara e do take away, comidas e bebidas à venda.']], aba, (v) => { vis.aba = v; repintar(); })) : null;
    // as abas em cima, como submenu; o link vale para as duas (é o mesmo link)
    const parte = aba === 'eg' ? [avisos[0], cartaoEspacoGourmet(loja, d, vis, acao, caixa), cartaoLink] : [...avisos, heroi, linhaFichas, cartaoLink, cartaoOpcoes, cartaoChas];
    corpo.replaceChildren(...[secoes, ...parte].filter(Boolean));
  }

  /** ☕ Espaço Gourmet (CAT-18): preço da xícara e do take away, chás servidos aqui e o que está disponível para vender */
  function cartaoEspacoGourmet(loja, d, vis, acao, caixa) {
    const e = d.eg, brl = TS.fmt.brl;
    const liga = h('div', { class: 'cat-ops cat-eg-liga' }, caixa('Mostrar a aba Espaço Gourmet no catálogo', 'eg', 'Desligada, o link fica só com os chás e acessórios da loja. Ligada, a aba aparece assim que houver um chá marcado ou um item disponível.'));
    const cab = h('div', { class: 'card-head' }, h('div', null, h('div', { class: 'card-title' }, '☕ Espaço Gourmet'),
      h('div', { class: 'card-sub' }, 'A aba do catálogo com o que a loja serve aqui, com o preço do caixa. Os chás não dependem do estoque.')));
    if (!d.cfg.eg) return h('div', { class: 'card mt cat-card-eg', 'data-card': 'eg' }, cab, liga);
    const alt = (corpo) => acao(() => egAlterar(loja, corpo));
    if (!vis.egAba) vis.egAba = 'chas';
    vis.egEst = vis.egEst || {}; vis.egEstC = vis.egEstC || {};
    const opcoes = (sel) => [h('option', { value: '' }, '— nenhum —'), ...e.opcoes.map((o) => h('option', { value: o.cod, selected: o.cod === sel }, `${o.nome} · ${brl(o.preco)}`))];
    const precoCampo = (rot, k, dica) => h('label', { class: 'cat-eg-preco' }, h('span', { class: 'f-label' }, rot, ' ', TS.dica(dica)),
      h('select', { class: 'f-input', 'data-eg-preco': k, onchange: (ev) => alt({ [k]: ev.target.value || null })(ev) }, opcoes(e[k])));
    // CAT-22: "Todos os chás" e os preços especiais (Seleção Especial, Matcha…), cada um com a sua xícara e o seu take away
    const grupos = e.precos || [];
    const nDoGrupo = (id) => e.chas.filter((c) => (c.preco || null) === id).length;
    const campoG = (g, rot, k, dica) => h('label', { class: 'cat-eg-preco' }, h('span', { class: 'f-label' }, rot, ' ', TS.dica(dica)),
      h('select', { class: 'f-input', 'data-eg-gpreco': `${g.id}:${k}`, onchange: (ev) => alt({ preco: { id: g.id, [k]: ev.target.value || null } })(ev) },
        [h('option', { value: '' }, '— o de Todos os chás —'), ...opcoes(g[k]).slice(1)]));
    const blocoG = (g) => h('div', { class: 'cat-eg-pbl cat-eg-pesp', 'data-eg-grupo': g.nome },
      h('div', { class: 'cat-eg-ptit' }, h('b', null, g.nome), h('small', { class: 'muted' }, `${nDoGrupo(g.id)} ${nDoGrupo(g.id) === 1 ? 'chá' : 'chás'}`),
        h('span', { class: 'cat-eg-pacoes' },
          h('button', { type: 'button', class: 'link-btn', onclick: async (ev) => {
            const n = await TS.perguntar(`Renomear "${g.nome}"`, { valor: g.nome, rotulo: 'Nome novo', max: 30, ok: 'Salvar', obrigatorio: true, falta: 'Escreva o nome.' });
            if (n && n !== g.nome) alt({ preco: { id: g.id, nome: n } })(ev);
          } }, 'renomear'),
          h('button', { type: 'button', class: 'link-btn', 'data-eg-gremover': g.nome, onclick: alt({ preco: { id: g.id, remover: true } }) }, 'remover'))),
      h('div', { class: 'cat-eg-precos' },
        campoG(g, 'Xícara', 'xicara', `O item do cadastro que a loja lança quando vende na xícara um chá de "${g.nome}". Sem escolha, vale o de Todos os chás.`),
        campoG(g, 'Take away', 'take', `O item do cadastro que a loja lança quando vende para levar um chá de "${g.nome}". Sem escolha, vale o de Todos os chás.`)),
      h('small', { class: 'muted' }, 'Escolha os chás deste preço na coluna "Preço" da lista dos chás servidos aqui, embaixo.'));
    const novoG = h('button', { type: 'button', class: 'btn', 'data-acao': 'eg-novo-preco', title: 'Para os chás que custam diferente na xícara e no take away (ex.: Seleção Especial, Matcha). O painel já escolhe os itens e os chás que têm o nome do preço.', onclick: async (ev) => {
      const n = await TS.perguntar('Outro preço', { rotulo: 'Nome (ex.: Seleção Especial, Matcha)', max: 30, ok: 'Criar', obrigatorio: true, falta: 'Escreva o nome.' });
      if (n) alt({ preco: { novo: n } })(ev);
    } }, '+ Outro preço (ex.: Seleção Especial, Matcha)');
    const precos = e.cadastro ? h('div', { class: 'cat-eg-pwrap' },
      h('div', { class: 'cat-eg-pbl' }, grupos.length ? h('div', { class: 'cat-eg-ptit' }, h('b', null, 'Todos os chás'), h('small', { class: 'muted' }, `${nDoGrupo(null)} ${nDoGrupo(null) === 1 ? 'chá' : 'chás'}`)) : null,
        h('div', { class: 'cat-eg-precos' },
          precoCampo('Chá na xícara', 'xicara', 'O item do cadastro que a loja lança quando vende um chá na xícara. O preço dele aparece ao lado do nome de cada chá servido aqui.'),
          precoCampo('Chá take away', 'take', 'O item do cadastro que a loja lança quando vende um chá para levar. O preço dele aparece ao lado do nome de cada chá servido aqui.'))),
      ...grupos.map(blocoG), h('div', { class: 'cat-eg-pnovo' }, novoG)) : null;
    const precoSel = (c) => h('select', { class: 'f-input cat-eg-psel', 'data-eg-pcha': c.cod, 'aria-label': `Preço de ${c.nome}`, onchange: (ev) => alt({ precoCha: { cod: c.cod, id: ev.target.value || null } })(ev) },
      [['', 'Todos os chás'], ...grupos.map((g) => [g.id, g.nome])].map(([v, n]) => h('option', { value: v, selected: (c.preco || '') === v }, n)));

    // a aba só aparece na página com algo para mostrar (CAT-18): um chá marcado (com foto, ou com "Produtos sem foto") ou um item disponível
    const chasVisiveis = e.chas.filter((c) => c.foto || d.cfg.semFoto).length, itensDisp = e.itens.filter((i) => i.disp && i.secao !== 'comp' && i.secao !== 'bule').length; // complemento e bule só aparecem dentro dos chás
    const aviso = !e.cadastro ? h('div', { class: 'notice warn', 'data-aviso': 'eg-cadastro' }, 'O cadastro de produtos do AppNext ainda não chegou ao painel: sem ele não há itens nem preços do Espaço Gourmet. Ele vem com a próxima atualização dos dados.')
      : !e.opcoes.length ? h('div', { class: 'notice warn', 'data-aviso': 'eg-sem-itens' }, 'Nenhum item do Espaço Gourmet no cadastro do AppNext: o painel procura os grupos com "ESPAÇO GOURMET" ou "TEA ROOM" no nome. Se os itens da loja estão em outro grupo, avise o desenvolvedor.')
      : !chasVisiveis && !itensDisp ? h('div', { class: 'notice warn', 'data-aviso': 'eg-vazio' }, 'A aba ☕ Espaço Gourmet ainda não aparece no catálogo: ela só aparece quando há algo marcado. Adicione os chás servidos aqui (ou toque em "☕ EG" nos chás da aba 🍃 Loja) e marque "Disponível" nas comidas e bebidas que estão à venda.',
        e.chas.length ? ' Os chás marcados estão sem foto no site: ligue "Produtos sem foto" para mostrá-los.' : '')
      : null;

    const nItens = e.itens.filter((i) => i.disp).length;
    const abas = TS.seg([[`Chás servidos aqui (${e.chas.length})`, 'chas', 'Os chás que a loja serve na xícara ou para levar. Não dependem do estoque.'],
      [`Comidas e bebidas (${nItens} de ${e.itens.length})`, 'itens', 'Os itens do Espaço Gourmet no cadastro do AppNext. Só os marcados como disponíveis aparecem no catálogo.']], vis.egAba, (v) => { vis.egAba = v; acao(async () => d)(); });

    let corpoAba;
    if (vis.egAba === 'chas') {
      const ja = new Set(e.chas.map((c) => c.cod));
      const livres = e.todos.filter((c) => !ja.has(c.cod));
      const lista = h('datalist', { id: 'cat-eg-dl' }, livres.map((c) => h('option', { value: c.nome })));
      const campo = h('input', { class: 'f-input', list: 'cat-eg-dl', placeholder: 'Nome do chá', 'aria-label': 'Chá para adicionar ao Espaço Gourmet' });
      const add = h('div', { class: 'cat-nova cat-eg-add' }, campo, lista,
        h('button', { type: 'button', class: 'btn primary', 'data-acao': 'eg-add', onclick: (ev) => {
          const v = campo.value.trim().toLowerCase();
          const c = livres.find((x) => x.nome.toLowerCase() === v) || (v.length >= 3 ? livres.filter((x) => x.nome.toLowerCase().includes(v)) : []).find((_, i, a) => a.length === 1);
          if (!c) { TS.naoSalvo(new Error(v ? 'Não achei esse chá na lista da loja. Escolha um nome da lista que aparece ao digitar.' : 'Escreva o nome do chá.')); return; }
          alt({ cha: { cod: c.cod, on: true } })(ev);
        } }, '+ Adicionar chá'));
      const cols = [
        { key: 'nome', label: 'Chá', align: 'l', sticky: true, wrap: true, title: 'Como aparece na aba Espaço Gourmet, com o preço da xícara e do take away ao lado. Embaixo, o tipo.',
          render: (c) => h('div', null, h('b', null, c.nome), !c.foto && !d.cfg.semFoto ? h('span', { class: 'badge cinza', title: 'Sem foto no site: fica fora do catálogo enquanto "Produtos sem foto" estiver desligado.' }, 'sem foto · fora') : null, h('small', { class: 'muted cat-tipo' }, c.tipo)) },
        { key: 'estoque', label: 'Na loja', align: 'l', title: 'Se o chá também está à venda a granel ou envasado agora. No Espaço Gourmet ele aparece de qualquer jeito.',
          render: (c) => (c.estoque ? h('span', null, 'em estoque') : h('span', { class: 'muted' }, 'sem estoque')), sortVal: (c) => (c.estoque ? 1 : 0) },
        grupos.length ? { key: 'preco', label: 'Preço', align: 'l', title: 'Qual xícara e take away valem para este chá: os de Todos os chás ou os de um preço especial (Seleção Especial, Matcha…), criados acima.',
          render: precoSel, sortVal: (c) => (grupos.find((g) => g.id === c.preco) || { nome: '' }).nome } : null,
        { key: 'acao', label: '', align: 'r', render: (c) => h('button', { type: 'button', class: 'btn ghost-danger', 'data-eg-tirar': c.cod, onclick: alt({ cha: { cod: c.cod, on: false } }) }, 'Tirar') },
      ].filter(Boolean);
      corpoAba = h('div', null, add, TS.table({ cols, rows: e.chas, estado: vis.egEstC, sortKey: 'nome', sortDir: 'asc', search: e.chas.length > 8 ? 'Buscar chá…' : null, searchKeys: ['nome', 'tipo'], cls: 'cat-eg-t',
        linhaMob: (c) => h('div', { class: 'lmob-it' }, h('div', { class: 'lmob-l1' }, h('b', null, c.nome)), h('div', { class: 'lmob-l2' }, c.tipo, c.estoque ? ' · em estoque' : ' · sem estoque'),
          grupos.length ? h('label', { class: 'cat-eg-mob' }, h('span', { class: 'muted' }, 'Preço:'), precoSel(c)) : null,
          h('div', { class: 'lmob-acoes' }, h('button', { type: 'button', class: 'link-btn', 'data-eg-tirar': c.cod, onclick: alt({ cha: { cod: c.cod, on: false } }) }, 'Tirar do Espaço Gourmet'))),
        empty: 'Nenhum chá marcado. Adicione acima ou toque em "☕ EG" nos chás da aba 🍃 Loja.' }));
    } else {
      const secaoSel = (i) => h('select', { class: 'f-input cat-eg-sec', 'data-eg-sec': i.cod, 'aria-label': `Onde ${i.nome} aparece`, onchange: (ev) => alt({ secao: { cod: i.cod, v: ev.target.value === i.secaoAuto ? null : ev.target.value } })(ev) },
        [['beb', 'Bebidas'], ['com', 'Para comer'], ['bule', 'Bule'], ['comp', 'Complemento']].map(([v, n]) => h('option', { value: v, selected: i.secao === v }, n)));
      // complemento (Adicional de Leite, mel…): não fica solto na lista, aparece dentro de cada chá servido
      const notaComp = (i) => (i.secao === 'comp' ? h('small', { class: 'cat-eg-comp', 'data-eg-comp': i.cod }, `Aparece dentro de cada chá: "+ ${i.nome} ${brl(i.preco)}"`) : null);
      // bule (CAT-20): uma forma de servir, como a xícara e o take away, só nos chás do tipo escolhido
      const notaBule = (i) => (i.secao !== 'bule' ? null : h('label', { class: 'cat-eg-comp cat-eg-bule', 'data-eg-bule': i.cod }, 'Aparece como forma de servir nos chás do tipo: ',
        h('select', { class: 'f-input cat-eg-tipo', 'data-eg-tipo': i.cod, 'aria-label': `Tipo de chá do ${i.nome}`, onchange: (ev) => alt({ tipoBule: { cod: i.cod, v: ev.target.value } })(ev) },
          [['*', 'Todos os chás'], ...[...new Set([...(e.tipos || []), ...(i.tipo && i.tipo !== '*' ? [i.tipo] : [])])].map((t) => [t, t])].map(([v, n]) => h('option', { value: v, selected: i.tipo === v }, n)))));
      // foto e descrição (CAT-20): o AppNext não tem, a equipe põe aqui
      const fotoDesc = (i) => (i.secao !== 'com' && i.secao !== 'beb' ? null : h('div', { class: 'cat-eg-fd' },
        i.foto ? h('img', { class: 'cat-eg-mini', src: fotoSrc(loja, i), alt: '', loading: 'lazy' }) : null,
        h('div', { class: 'cat-eg-fd-t' }, i.desc ? h('small', { class: 'muted' }, i.desc) : null,
          h('button', { type: 'button', class: 'link-btn', 'data-eg-foto': i.cod, onclick: () => janelaFoto(loja, i, acao) }, i.foto || i.desc ? '📷 Foto e descrição ✎' : '📷 + Foto e descrição'))));
      const secaoCel = (i) => h('div', { class: 'cat-eg-sec-w' }, secaoSel(i), notaComp(i), notaBule(i));
      const dispCx = (i) => h('label', { class: 'cat-op cat-eg-disp' }, h('input', { type: 'checkbox', checked: !!i.disp, 'data-eg-disp': i.cod, onchange: alt({ disp: { cod: i.cod, on: !i.disp } }) }), h('span', null, i.disp ? 'Disponível' : 'Fora'));
      const cols = [
        { key: 'nome', label: 'Item', align: 'l', sticky: true, wrap: true, title: 'O nome do cadastro do AppNext. Embaixo, o grupo em que ele está.',
          render: (i) => h('div', null, h('b', null, i.nome), h('small', { class: 'muted cat-tipo' }, i.grupo), fotoDesc(i)) },
        { key: 'secao', label: 'Aparece em', align: 'l', title: 'Em que parte da aba ele aparece. O painel adivinha pelo nome (latte, suco, água… vão para Bebidas; "Bule…" é Bule; "Adicional…" é Complemento); se errar, troque aqui. Bule e complemento não aparecem soltos: o bule é uma forma de servir nos chás do tipo escolhido, e o complemento (leite, mel…) vai dentro de cada chá servido.',
          render: secaoCel, sortVal: (i) => i.secao },
        { key: 'preco', label: 'Preço', align: 'r', fmt: brl, title: 'O preço de venda do cadastro do AppNext, o mesmo do caixa. A cliente vê este valor.' },
        { key: 'disp', label: 'Disponível', align: 'l', title: 'Marcado: aparece no catálogo. Item novo do cadastro começa fora; marque o que a loja está vendendo.', render: dispCx, sortVal: (i) => (i.disp ? 1 : 0) },
      ];
      corpoAba = TS.table({ cols, rows: e.itens, estado: vis.egEst, sortKey: 'nome', sortDir: 'asc', search: 'Buscar item…', searchKeys: ['nome', 'grupo'], cls: 'cat-eg-t',
        linhaMob: (i) => h('div', { class: 'lmob-it' }, h('div', { class: 'lmob-l1' }, h('b', null, i.nome), h('span', null, brl(i.preco))), h('div', { class: 'lmob-l2' }, i.grupo),
          h('div', { class: 'cat-eg-mob' }, secaoSel(i), dispCx(i)), notaComp(i), notaBule(i), fotoDesc(i)),
        empty: e.cadastro ? 'Nenhum item do Espaço Gourmet no cadastro além dos chás.' : 'O cadastro ainda não chegou.' });
    }

    return h('div', { class: 'card mt cat-card-eg', 'data-card': 'eg' }, cab, liga, aviso, precos, abas, corpoAba);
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
