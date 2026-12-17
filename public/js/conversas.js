/* Clientes → Conversas (decisão do dono): as conversas do WhatsApp da loja, lidas pelo robô do WhatsApp e guardadas no
 * servidor (src/conversas.js, 12 meses). Só admin e franqueado (o servidor confere). Fase 2 (23/11/2026): responder pela
 * conversa, só texto, pelo número da loja (POST /api/conversas/responder). Cada conversa é ligada ao cliente pelo celular do cadastro (com e sem o 9º dígito).
 * Computador (> 860 px): lista à esquerda e conversa à direita, cada coluna rolando sozinha (como o WhatsApp Web).
 * Celular: a lista e, ao tocar, a conversa no lugar dela com "‹ Voltar" (o voltar do celular fecha a conversa). */
(function () {
  'use strict';
  const { h, fmt, state } = TS;
  // EST-CONV-03: consultas de estoque fechadas no ✕ (conversa → última mensagem do cliente), só neste navegador
  const CH_EST = 'ts-cv-est-fechada';
  const marcaCli = (m) => String(m.id || m.em);
  const lerFechadas = () => { try { const j = JSON.parse(localStorage.getItem(CH_EST) || '{}'); return j && typeof j === 'object' ? j : {}; } catch { return {}; } };
  const estFechada = (chave) => lerFechadas()[chave] || null;
  const fecharEstoque = (chave, marca) => {
    const j = lerFechadas(); delete j[chave]; j[chave] = marca;
    const ks = Object.keys(j); for (const k of ks.slice(0, Math.max(0, ks.length - 300))) delete j[k]; // guarda as 300 mais recentes
    try { localStorage.setItem(CH_EST, JSON.stringify(j)); } catch { /* sem armazenamento: fecha só agora */ }
  };
  // rolagem/rolagemLista/ultima: onde a lista estava ao abrir uma conversa (celular); busca e aba ficam entre as visitas
  // EST-CONV-04 (pedido do dono, 14/12/2026): a resposta pronta leva o preço ou não — a escolha fica guardada neste navegador
  const comPreco = () => { try { return localStorage.getItem('ts-cv-est-preco') !== '0'; } catch { return true; } };
  // EST-CONV-06 (pedido do dono, 14/12/2026): com preço, escolher os tamanhos do chá a granel (50 g … 1 kg) que vão na resposta;
  // a escolha também fica no navegador (padrão: 100 g)
  const tamTxt = (g) => (g === 1000 ? '1 kg' : `${g} g`);
  const tamsGuardados = () => { try { const a = JSON.parse(localStorage.getItem('ts-cv-est-tam') || 'null'); if (Array.isArray(a) && a.length) return new Set(a.map(Number)); } catch { /* padrão */ } return new Set([100]); };
  /** o preço que vai na resposta: granel → os tamanhos escolhidos que a tabela tem (nenhum: o de 100 g); envasado → a unidade */
  // EST-CONV-09 (decisão do dono, 14/12/2026): pacote maior que o livre do chá a granel fica apagado e nunca vai na resposta
  const gLivre = (x) => (x && x.un === 'kg' && Number.isFinite(x.qtd) ? Math.round(x.qtd * 1000) : Infinity);
  const tamOk = (x, g) => g <= gLivre(x);
  const precoResp = (x, tams) => {
    const ok = (x.tamanhos || []).filter((p) => tamOk(x, p.g));
    let t = ok.filter((p) => tams.has(p.g));
    if (!t.length && ok.length && (x.tamanhos || []).some((p) => tams.has(p.g))) t = [ok[ok.length - 1]]; // os escolhidos não têm estoque: o maior que tem
    if (t.length) return t.map((p) => `${tamTxt(p.g)} ${fmt.brl(p.valor)}`).join(' · ');
    return !x.preco ? '' : x.preco.por === '100g' ? `${fmt.brl(x.preco.valor)} os 100 g` : fmt.brl(x.preco.valor);
  };
  // EST-CONV-07 (pedido do dono, 14/12/2026): partes da ficha do site que vão na resposta de um chá (padrão: ingredientes)
  /** negrito do WhatsApp: *texto* (EST-CONV-10; sem espaço colado no asterisco, senão o WhatsApp não reconhece) */
  const negrito = (t) => { const x = String(t || '').trim().replace(/\*/g, ''); return x ? `*${x}*` : ''; };
  /** CONV-DIV-01: resposta maior que o limite de uma mensagem do WhatsApp sai em várias, cortadas entre linhas (de preferência
   *  antes de um "• "), nunca no meio da palavra; cada parte até `max` caracteres */
  function dividirResposta(texto, max = 2000) {
    const t = String(texto || '').trim();
    if (t.length <= max) return t ? [t] : [];
    const blocos = [];
    for (const lin of t.split('\n')) {
      if (lin.length <= max) { blocos.push(lin); continue; }
      let resto = lin; // linha sozinha maior que o limite: corta no último espaço
      while (resto.length > max) { let i = resto.lastIndexOf(' ', max); if (i < max / 2) i = max; blocos.push(resto.slice(0, i).trimEnd()); resto = resto.slice(i).trimStart(); }
      if (resto) blocos.push(resto);
    }
    const partes = []; let atual = '';
    blocos.forEach((b, i) => {
      const junto = atual ? `${atual}\n${b}` : b;
      // começo de item ("• ") perto do limite: fecha a parte antes, para o item não ficar partido entre duas mensagens
      const tamItem = b.startsWith('• ') ? blocos.slice(i).findIndex((x, j) => j > 0 && x.startsWith('• ')) : -1;
      const item = b.startsWith('• ') ? (tamItem > 0 ? blocos.slice(i, i + tamItem) : blocos.slice(i)).join('\n') : b;
      if (atual && (junto.length > max || (b.startsWith('• ') && item.length <= max && atual.length + 1 + item.length > max))) { partes.push(atual); atual = b; } else atual = junto;
    });
    if (atual) partes.push(atual);
    return partes;
  }
  TS.dividirResposta = dividirResposta;
  const MAX_RESPOSTA = 8000; // até 4 mensagens de 2.000
  // EST-CONV-11 (pedido do dono, 14/12/2026): a sugestão do estoque chega fechada e em dourado ("NOVO"); aberta, perde o dourado
  // e ganha "Minimizar". Guarda por conversa o que já foi visto e se está aberta (só nesta aba: some ao recarregar a página).
  const EST_VISTO = new Map(); // chave da conversa → { sig, aberta }
  const FICHA = [['sobre', 'Sobre'], ['ing', 'Ingredientes'], ['ben', 'Benefícios'], ['prep', 'Modo de preparo']];
  const fichaGuardada = () => { try { const a = JSON.parse(localStorage.getItem('ts-cv-est-ficha') || 'null'); if (Array.isArray(a)) return new Set(a); } catch { /* padrão */ } return new Set(['ing']); };
  /** as caixinhas da ficha do chá → { el, partes() } (null quando o site não tem ficha do chá) */
  // na lista de chás (EST-CONV-08) as mesmas caixinhas valem para cada chá marcado: `it` pode ser a lista
  const blocoFicha = (it) => {
    const lista = Array.isArray(it) ? it : [it];
    const tem = FICHA.filter(([k]) => lista.some((x) => x[k]));
    if (!tem.length) return null;
    const esc = fichaGuardada();
    return {
      el: h('div', { class: 'cv-est-precos cv-est-ficha' }, h('small', { class: 'muted' }, 'na resposta:'),
        ...tem.map(([k, rot]) => {
          const cb = h('input', { type: 'checkbox', checked: esc.has(k) || null });
          cb.addEventListener('change', () => { if (cb.checked) esc.add(k); else esc.delete(k); try { localStorage.setItem('ts-cv-est-ficha', JSON.stringify([...esc])); } catch { /* vale só agora */ } });
          return h('label', { class: 'cv-est-preco', title: lista.length === 1 ? lista[0][k] : null }, cb, h('span', null, rot.toLowerCase()));
        }),
        TS.dica('Partes da ficha do chá no site da Tea Shop que vão junto na resposta (marque as que o cliente pediu). A escolha fica guardada neste navegador.')),
      partes: (x = lista[0]) => tem.filter(([k]) => esc.has(k) && x[k]).map(([k, rot]) => `${negrito(rot + ':')} ${x[k]}`),
    };
  };
  /** "com preço" + os tamanhos (com o valor de cada um quando é um chá só) → { el, comPreco(), tams() } */
  const blocoPreco = (tamanhos, comValor, maxG = Infinity) => {
    const cb = h('input', { type: 'checkbox', checked: comPreco() || null, class: 'cv-est-preco-cb' });
    const tams = tamsGuardados();
    const linhaTam = tamanhos.length ? h('span', { class: 'cv-est-tams', hidden: !cb.checked || null }, h('small', { class: 'muted' }, 'tamanhos:'),
      ...tamanhos.map((p) => {
        if (p.g > maxG) return h('button', { type: 'button', class: 'cv-est-tam sem', disabled: true, 'aria-disabled': 'true', title: `Sem estoque para este pacote: a loja tem ${maxG} g livres deste chá` }, tamTxt(p.g), h('small', null, 'sem estoque'));
        const b = h('button', { type: 'button', class: 'cv-est-tam' + (tams.has(p.g) ? ' on' : ''), 'aria-pressed': tams.has(p.g) ? 'true' : 'false', title: 'Toque para pôr ou tirar este tamanho da resposta' },
          tamTxt(p.g), comValor && p.valor ? h('small', null, fmt.brl(p.valor)) : null);
        b.addEventListener('click', () => {
          if (tams.has(p.g)) tams.delete(p.g); else tams.add(p.g);
          b.classList.toggle('on', tams.has(p.g)); b.setAttribute('aria-pressed', tams.has(p.g) ? 'true' : 'false');
          try { localStorage.setItem('ts-cv-est-tam', JSON.stringify([...tams])); } catch { /* vale só agora */ }
        });
        return b;
      })) : null;
    cb.addEventListener('change', () => {
      try { localStorage.setItem('ts-cv-est-preco', cb.checked ? '1' : '0'); } catch { /* vale só agora */ }
      if (linhaTam) linhaTam.hidden = !cb.checked;
    });
    const el = h('div', { class: 'cv-est-precos' }, h('label', { class: 'cv-est-preco', title: 'Desmarcado, a resposta sai sem o preço (a escolha fica guardada neste navegador)' }, cb, h('span', null, 'com preço')), linhaTam);
    return { el, comPreco: () => cb.checked, tams: () => tams };
  };
  const st = { aba: 'todas', aberta: null, busca: '', mostrar: 100, rolagem: null, rolagemLista: 0, ultima: null, enviadas: {}, rascunho: {} };

  /** pedido ao servidor. Falha de rede (celular pausou a página, internet caiu) espera a página voltar e tenta de novo uma
   *  vez; se continuar, o erro sai em português e marcado com `rede` (a tela mantém o que já mostrava) */
  async function api(met, url, corpo, tentou) {
    let r;
    try {
      r = await fetch(TS.api(url), { method: met, credentials: 'same-origin', headers: { 'X-Painel': '1', ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
    } catch (e) {
      if (!TS.erroDeRede(e)) throw e;
      if (!tentou) { await TS.esperarVisivel(); return api(met, url, corpo, true); }
      const x = new Error('Sem conexão com o painel agora. As conversas voltam a atualizar sozinhas quando a internet voltar.'); x.rede = true; throw x;
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Não deu certo.');
    return j;
  }
  const soDig = (v) => String(v || '').replace(/\D/g, '');
  /** o mesmo celular com e sem o 9º dígito (contas antigas do WhatsApp ficaram sem o 9) */
  const variantes = (n) => {
    const out = [n], m = /^55(\d{2})(\d+)$/.exec(n);
    if (m) { if (m[2].length === 9 && m[2][0] === '9') out.push(`55${m[1]}${m[2].slice(1)}`); else if (m[2].length === 8) out.push(`55${m[1]}9${m[2]}`); }
    return out;
  };
  /** o celular do cadastro no formato da conversa (55 + DDD + número), o mesmo do link do WhatsApp (msgwpp.js) */
  const foneDe = (c) => soDig(TS.msgWpp.linkDoCelular(c && c.celular));
  TS.foneConversa = foneDe;
  // CONV-PERF-02: gerente sem Clientes e vendedora com as Conversas liberadas não recebem a lista de clientes;
  // a ficha de quem está nas conversas vem pronta do servidor (GET conversas/fichas, a mesma conta da tela)
  const comClientes = () => TS.demo || !TS.eu || !TS.eu.pode || TS.eu.pode.clientes !== false;
  const cuidaRobo = () => !TS.eu || ['admin', 'franqueado'].includes(TS.eu.perfil) || !!(TS.eu.pode && TS.eu.pode.robo);
  const fichasSrv = { loja: null, marca: '', t: 0, m: new Map() };
  async function buscarFichas(loja, conversas) {
    const marca = conversas.map((c) => c.chave).sort().join(',');
    if (fichasSrv.loja === loja && fichasSrv.marca === marca && Date.now() - fichasSrv.t < 5 * 60e3) return false;
    const r = await api('GET', `conversas/fichas?loja=${encodeURIComponent(loja)}`);
    Object.assign(fichasSrv, { loja, marca, t: Date.now(), m: new Map(Object.entries(r.fichas || {})) });
    return true;
  }
  /** telefone → cliente do painel (pelo celular do cadastro) */
  function mapaClientes() {
    if (!comClientes()) return fichasSrv.m;
    const m = new Map();
    const lista = TS.cliApi && TS.cliApi.universo ? TS.cliApi.universo() : (TS.cli && TS.cli.lista) || [];
    for (const c of lista) {
      const d = foneDe(c);
      if (d.length >= 12) for (const v of variantes(d)) if (!m.has(v)) m.set(v, c);
    }
    return m;
  }
  const foneTxt = (chave) => {
    if (!/^\d+$/.test(chave)) return 'número não informado pelo WhatsApp';
    const d = chave.startsWith('55') ? chave.slice(2) : chave;
    return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}‑${d.slice(-4)}` : chave; // hífen que não quebra a linha
  };
  const TIPO = { imagem: '📷 Foto', video: '🎬 Vídeo', audio: '🎤 Áudio', documento: '📄 Documento', figurinha: '🙂 Figurinha', local: '📍 Localização', contato: '👤 Contato' };
  // ---------- mídia (decisão do dono: "baixar no computador e não armazenar na VPS") ----------
  // O servidor busca no WhatsApp na hora (GET conversas/midia) e não guarda nada; aqui fica só na memória da aba
  // (URL.createObjectURL), e sai ao trocar de conversa.
  const MIDIA = { imagem: ['Ver foto', 'foto'], figurinha: ['Ver figurinha', 'figurinha'], audio: ['Ouvir áudio', 'áudio'], video: ['Ver vídeo', 'vídeo'], documento: ['Baixar documento', 'documento'] };
  const midiaMem = { chave: null, itens: new Map() }; // id da mensagem → { url, tipo, nome }
  function soltarMidias(chave) {
    if (midiaMem.chave === chave) return;
    for (const x of midiaMem.itens.values()) URL.revokeObjectURL(x.url);
    midiaMem.itens.clear(); midiaMem.chave = chave;
  }
  /** espera (só para a nova tentativa) */
  const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
  async function buscarMidia(loja, chave, id, nomeTipo) {
    const url = TS.api(`conversas/midia?loja=${encodeURIComponent(loja)}&chave=${encodeURIComponent(chave)}&id=${encodeURIComponent(id)}`);
    let r;
    // a ligação caiu (internet oscilando ou rede que bloqueia áudio/vídeo, como firewall de empresa): tenta de novo
    // sozinho uma vez, 1,5 s depois, antes de mostrar o erro (pedido do dono, 23/11/2026)
    for (let tentativa = 1; ; tentativa++) {
      try { r = await fetch(url, { credentials: 'same-origin' }); break; }
      catch (e) {
        if (!TS.erroDeRede(e)) throw e;
        if (tentativa >= 2) throw new Error(`A conexão caiu ao buscar ${nomeTipo || 'o arquivo'}. Pode ser a internet ou a rede deste local bloqueando áudio e vídeo (firewall). Toque de novo ou tente em outra rede.`);
        await pausa(1500);
      }
    }
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.erro || 'Não consegui buscar no WhatsApp agora.'); }
    let nome = 'arquivo';
    try { nome = decodeURIComponent(r.headers.get('X-Midia-Nome') || '') || nome; } catch { /* fica "arquivo" */ }
    const blob = await r.blob();
    return { url: URL.createObjectURL(blob), tipo: blob.type || r.headers.get('Content-Type') || '', nome };
  }
  /** a área da mídia dentro da bolha: o botão e, depois de buscar, a foto/áudio/vídeo e "Baixar" */
  /** nome de quem fala neste WhatsApp: o "Nome nas mensagens" do vínculo (o marido) ou o do cadastro */
  const nomeConv = (cl) => (TS.nomeMsgDe && TS.nomeMsgDe(cl)) || cl.nome || '';
  const ARTIGO = { imagem: 'a foto', figurinha: 'a figurinha', audio: 'o áudio', video: 'o vídeo', documento: 'o documento' };
  function caixaMidia(loja, chave, m) {
    const [rot, nomeTipo] = MIDIA[m.tipo];
    const caixa = h('div', { class: 'cv-midia' });
    const pintar = (x) => {
      const baixar = h('a', { class: 'btn cv-midia-baixar', href: x.url, download: x.nome }, '⬇ Baixar');
      const ver = /^image\//.test(x.tipo) ? h('a', { href: x.url, target: '_blank', rel: 'noopener', class: 'cv-midia-img', title: 'Abrir grande' }, h('img', { src: x.url, alt: `${nomeTipo} enviada na conversa` }))
        : /^audio\//.test(x.tipo) ? h('audio', { controls: true, src: x.url, preload: 'metadata' })
          : /^video\//.test(x.tipo) ? h('video', { controls: true, src: x.url, preload: 'metadata', class: 'cv-midia-video' })
            : h('small', { class: 'muted' }, 'Este arquivo não abre aqui: use "Baixar".');
      caixa.replaceChildren(ver, baixar);
    };
    const ja = midiaMem.chave === chave && midiaMem.itens.get(m.id);
    if (ja) { pintar(ja); return caixa; }
    const bt = h('button', { type: 'button', class: 'btn cv-midia-bt', title: 'Busca no WhatsApp da loja agora. Não fica guardado no painel: depois de ver, use "Baixar" para salvar no seu computador.' }, rot);
    const erro = h('small', { class: 'neg cv-midia-erro', role: 'alert' });
    bt.addEventListener('click', async () => {
      bt.disabled = true; bt.textContent = 'Buscando no WhatsApp…'; erro.textContent = '';
      try {
        const x = await buscarMidia(loja, chave, m.id, ARTIGO[m.tipo]);
        soltarMidias(chave);
        midiaMem.itens.set(m.id, x);
        pintar(x);
      } catch (e) { erro.textContent = e.message; bt.disabled = false; bt.textContent = rot; }
    });
    caixa.append(bt, erro);
    return caixa;
  }
  const resumoMsg = (m) => [m.deMim ? 'Loja: ' : '', m.tipo !== 'texto' ? TIPO[m.tipo] + (m.texto ? ' · ' : '') : '', m.texto || ''].join('');
  const quando = (iso) => { const d = new Date(iso), hoje = TS.hojeSP(); const dia = d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); const hr = d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }); return dia === hoje ? hr : `${fmt.date(dia).slice(0, 5)} ${hr}`; };
  const LARGO = '(min-width: 861px)'; // computador: lista e conversa lado a lado; celular: uma de cada vez
  const POR_VEZ = 100; // itens da lista desenhados por vez ("Mostrar mais")
  /** iniciais do nome para o círculo da conversa (sem nome: "#") */
  const iniciais = (nome) => { const p = String(nome || '').replace(/[^\p{L}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean); return p.length ? (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() : '#'; };
  /** cor do círculo: uma de 5 classes fixas (cv-av-0…4 em styles.css), sempre a mesma para o mesmo celular */
  const corAv = (chave) => 'cv-av-' + ([...String(chave)].reduce((x, c) => x + c.charCodeAt(0), 0) % 5);

  /** cliente pediu para não receber mensagens (ficha, fila ou "parar" ao robô) — a marca da lista de contatos da loja */
  const naoQuerDe = (cliente) => { if (cliente && typeof cliente.naoQuer === 'boolean') return cliente.naoQuer; const ct = cliente && TS.cliApi && TS.cliApi.contatoDe(cliente); return !!(ct && ct.optout); };
  TS.pages.conversas = function (root) {
    if (TS.subClientes) root.append(TS.subClientes('conversas'));
    root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', { class: 'page-title' }, 'Conversas'),
      h('div', { class: 'page-sub' }, 'As conversas do WhatsApp da loja, ligadas aos clientes. Responda aqui mesmo: a mensagem sai pelo número da loja.'))));
    if (!state.loja || state.loja === 'todas') { root.append(h('div', { class: 'notice' }, 'As conversas são de cada loja: escolha uma loja no seletor do topo.')); return; }
    const corpo = h('div', { class: 'cv-corpo' }, h('div', { class: 'loading' }, h('div', null, h('div', { class: 'spinner' }), h('p', null, 'Carregando as conversas…'))));
    root.append(corpo);
    const loja = state.loja;
    const mq = window.matchMedia(LARGO);
    const largo = () => mq.matches;
    let dados = null, timer = null, linhas = [];
    st.mostrar = POR_VEZ;

    // ---------- peças que ficam vivas enquanto a tela está aberta (a atualização de poucos em poucos segundos não refaz a tela do zero) ----------
    const elAvisos = h('div', { class: 'cv-avisos' });
    const busca = h('input', { type: 'search', class: 'f-input cv-busca', placeholder: 'Buscar nome, telefone ou mensagem', 'aria-label': 'Buscar conversa', value: st.busca });
    let tBusca = null;
    busca.addEventListener('input', () => { clearTimeout(tBusca); tBusca = setTimeout(() => { st.busca = busca.value; st.mostrar = POR_VEZ; elLista.scrollTop = 0; pintarItens(); }, 200); });
    const elAbas = h('div', { class: 'cv-abas' });
    const elLista = h('ul', { class: 'cv-lista', 'aria-label': 'Conversas, a mais recente primeiro' });
    const elRodape = h('div', { class: 'cv-rodape-lista' });
    // conversa de cliente é privada: esta lista não tem "Imprimir" (sem-imprimir)
    const colLista = h('section', { class: 'card cv-col-lista sem-imprimir', 'aria-label': 'Lista de conversas' },
      h('div', { class: 'card-title cv-col-tit' }, 'Conversas do WhatsApp',
        TS.dica('Toque ou clique numa conversa para ler. A mais recente fica em cima. A etiqueta amarela diz quantas mensagens do cliente chegaram depois da última resposta da loja. A última mensagem que o robô mandou aparece com 🤖.')),
      busca, elAbas, elLista, elRodape);
    const colConv = h('section', { class: 'card cv-conversa', 'aria-label': 'Conversa aberta' });
    const split = h('div', { class: 'cv-split' });

    // o "voltar" do celular fecha a conversa (em vez de sair da tela): no celular, abrir uma conversa cria uma entrada no histórico
    const comEntrada = () => !!(history.state && history.state.conversa);
    const abrirPeloToque = (chave) => {
      if (!largo()) {
        st.rolagem = window.scrollY; st.rolagemLista = elLista.scrollTop;
        if (!comEntrada()) history.pushState({ conversa: chave }, '', location.href);
      }
      st.ultima = chave;
      abrir(chave, true);
    };
    const aoVoltarHist = () => {
      if (!corpo.isConnected) { window.removeEventListener('popstate', aoVoltarHist); return; }
      // fechar uma janela por cima (aviso, ficha do cliente) também volta uma entrada do histórico (main.js): isso não é
      // a pessoa apertando "voltar" — a conversa continua aberta (no celular, o aviso da ficha fechava a conversa; NAOQUER-02)
      if (history.state && history.state.camada) return;
      if (st.aberta && !largo() && !comEntrada()) voltar();
    };
    window.addEventListener('popstate', aoVoltarHist);
    // girou o tablet / mudou a largura da janela: monta no outro jeito, com a mesma conversa aberta
    const aoMudarLargura = () => {
      if (!corpo.isConnected) { mq.removeEventListener('change', aoMudarLargura); return; }
      if (!dados) return;
      montar();
      if (st.aberta) abrir(st.aberta, true);
    };
    mq.addEventListener('change', aoMudarLargura);
    // computador: as duas colunas ocupam a altura que sobra da janela
    const aoRedimensionar = () => { if (!corpo.isConnected) { window.removeEventListener('resize', aoRedimensionar); return; } ajustarAltura(); };
    window.addEventListener('resize', aoRedimensionar, { passive: true });

    // "não quer mensagens" marcado (ou desfeito) na ficha aberta por "Ver cliente": a marca aparece na hora na lista e no topo
    const aoMudarContato = () => {
      if (!corpo.isConnected) { window.removeEventListener('ts-contato', aoMudarContato); return; }
      if (!dados) return;
      pintarItens();
      if (st.aberta) abrir(st.aberta, true);
    };
    window.addEventListener('ts-contato', aoMudarContato);
    // a marca "não quer mensagens" vem da lista de contatos da loja: busca uma vez ao abrir a tela (fora de Clientes ela não vem)
    if (TS.cliApi && TS.cliApi.recarregarContatos) TS.cliApi.recarregarContatos().then(aoMudarContato).catch(() => {});

    const carregar = async () => {
      clearTimeout(timer);
      if (!corpo.isConnected || state.loja !== loja) return;
      if (document.hidden && dados) { timer = setTimeout(carregar, 30000); return; } // página escondida: não busca à toa
      try {
        // na apresentação a tela manda os celulares (fictícios) dos primeiros clientes para montar conversas de mentira
        const extra = TS.demo ? '&fones=' + encodeURIComponent((TS.cli ? TS.cli.lista : []).map(foneDe).filter((x) => x.length >= 12).slice(0, 6).join(',')) : '';
        const primeira = !dados;
        dados = await api('GET', `conversas?loja=${encodeURIComponent(loja)}${extra}`);
        if (!corpo.isConnected) return;
        // sem a lista de clientes (CONV-PERF-02): a primeira vez espera as fichas; depois atualiza quando entra conversa nova
        if (!comClientes()) {
          const f = buscarFichas(loja, dados.conversas).catch(() => false);
          if (primeira) await f; else f.then((mudou) => { if (mudou && corpo.isConnected) { pintarItens(); if (st.aberta) abrir(st.aberta); } });
        }
        if (primeira || !elLista.isConnected && !colConv.isConnected) montar(); else { pintarAvisos(); pintarItens(); pintarRodape(); }
        // vinda da ficha do cliente ("Ver conversa"): abre a conversa daquele celular (com e sem o 9º dígito)
        if (TS.abrirConversa) {
          const quer = variantes(TS.abrirConversa); TS.abrirConversa = null;
          const achou = dados.conversas.find((c) => quer.includes(c.chave));
          if (achou) abrirPeloToque(achou.chave); else TS.avisar('Ainda não há conversa guardada com este cliente.');
        } else if (st.aberta) {
          // a conversa aberta só é buscada de novo quando a lista diz que ela mudou (ou a cada 30 s, pela marca do robô adiado)
          const c = dados.conversas.find((x) => x.chave === st.aberta);
          const marca = c && c.ult ? `${c.n}|${c.ult.em}` : '';
          if (marca !== st.marcaAberta || Date.now() - (st.abertaEm || 0) > 30e3) { st.marcaAberta = marca; st.abertaEm = Date.now(); await abrir(st.aberta); }
        }
        else if (largo()) vazio();
      } catch (e) {
        // sem internet por um momento: com a lista já na tela, mantém e tenta de novo na próxima volta; sem nada, explica
        if (corpo.isConnected && !(e.rede && dados)) corpo.replaceChildren(h('div', { class: e.rede ? 'notice warn' : 'notice err' }, e.message));
      }
      // CONV-RAPIDO-01: no tempo escolhido na configuração do robô (padrão 4 s; o servidor busca no WhatsApp no mesmo ritmo)
      if (corpo.isConnected) timer = setTimeout(carregar, Math.max(3, Number(dados && dados.atualizaSeg) || 4) * 1000);
    };

    /** monta a tela: no computador, lista e conversa lado a lado; no celular, só a lista (a conversa entra no lugar dela) */
    function montar() {
      pintarAvisos(); pintarItens(); pintarRodape();
      if (largo()) {
        split.replaceChildren(colLista, colConv);
        corpo.replaceChildren(elAvisos, split);
        if (!st.aberta) vazio();
        ajustarAltura();
        requestAnimationFrame(ajustarAltura); setTimeout(ajustarAltura, 400); // de novo depois que o resto da página assentar
      } else {
        corpo.replaceChildren(elAvisos, colLista);
      }
    }
    /** computador: as duas colunas vão até o pé da janela e rolam sozinhas (a página não rola junto) */
    function ajustarAltura() {
      if (!largo() || !split.isConnected) return;
      split.style.removeProperty('--cv-alto');
      const topo = split.getBoundingClientRect().top + window.scrollY;
      // CONV-ALTO-01 (pedido do dono, 15/12/2026: "a tela de ver as mensagens é pequena a depender do monitor"): com uma
      // conversa aberta, as colunas ocupam a janela inteira abaixo do que fica preso no alto (a página rola até elas, ver
      // `encaixar`); sem conversa, terminam 16 px acima do pé da janela, como antes
      const alto = st.aberta ? window.innerHeight - fixoTopo() - 16 : window.innerHeight - Math.min(topo, window.innerHeight * 0.45) - 16;
      split.style.setProperty('--cv-alto', Math.max(440, Math.round(alto)) + 'px');
    }
    /** a altura do que fica preso no alto da janela ao rolar (linha do caminho, submenu do grupo) */
    function fixoTopo() {
      let f = 0;
      for (const el of document.querySelectorAll('#sidebar, .submenu, .submenu-grupo, header.topbar, .faixa-demo, .demo-faixa')) {
        const cs = getComputedStyle(el), r = el.getBoundingClientRect();
        if ((cs.position === 'sticky' || cs.position === 'fixed') && cs.display !== 'none' && r.width > window.innerWidth / 2 && r.height < window.innerHeight / 3) f = Math.max(f, (parseFloat(cs.top) || 0) + r.height);
      }
      return f;
    }
    /** CONV-ALTO-01: abriu uma conversa no computador → a página rola até as colunas (o título sobe), uma vez; trocar de
     *  conversa depois não mexe na página */
    function encaixar() {
      if (!largo() || !split.isConnected) return;
      ajustarAltura();
      // só rola quando as colunas não cabem inteiras na janela (já cabendo, a página não pula)
      const r0 = split.getBoundingClientRect(), falta = r0.top - fixoTopo() - 8;
      if (falta > 4 && r0.bottom > window.innerHeight - 12) window.scrollTo({ top: window.scrollY + falta, behavior: 'auto' });
      // a página não rolou o bastante (pouco conteúdo abaixo): encurta para o pé continuar à vista
      const passa = split.getBoundingClientRect().bottom - (window.innerHeight - 12);
      if (passa > 0) split.style.setProperty('--cv-alto', Math.max(440, Math.round(split.offsetHeight - passa)) + 'px');
    }

    /** "‹ Voltar" (celular): se a conversa tem entrada no histórico, consome (o popstate chama voltar); senão volta direto */
    const botaoVoltar = () => { if (comEntrada()) history.back(); else voltar(); };
    /** volta para a lista no mesmo lugar em que a pessoa estava (mesma aba, busca e rolagem; a conversa aberta fica marcada) */
    function voltar() {
      st.aberta = null;
      montar();
      const y = st.rolagem, yl = st.rolagemLista;
      requestAnimationFrame(() => {
        if (yl) elLista.scrollTop = yl;
        if (y != null) window.scrollTo(0, y);
      });
    }

    function pintarAvisos() {
      elAvisos.replaceChildren(...[
        !dados.servico ? h('div', { class: 'notice' }, 'O robô do WhatsApp não está instalado neste servidor: as conversas não são lidas.') : null,
        dados.servico && !dados.conectado ? h('div', { class: 'notice warn' }, 'O WhatsApp da loja não está conectado: as conversas novas não chegam. Conecte em Clientes → Campanhas → "Conectar e configurar".') : null,
        dados.travou && TS.zapTravouTxt ? (() => { const t = TS.zapTravouTxt(dados.travou); return h('div', { class: 'notice ' + (dados.travou.estado === 'erro' ? 'erro' : 'warn'), 'data-cv-travou': '' }, h('b', null, t.titulo), ' — ', t.texto); })() : null,
        h('div', { class: 'cv-sit' }, h('small', { class: 'muted' }, dados.buscadoEm ? `Atualizado às ${quando(dados.buscadoEm)}` : 'Ainda não buscou nenhuma conversa',
          TS.dica(`O painel busca as mensagens novas no WhatsApp da loja a cada ${dados.atualizaSeg || 4} segundos (muda na configuração do robô, "Atualizar as Conversas a cada"; enviadas e recebidas, pelo celular, pelo WhatsApp Web ou pelo robô). Fotos e áudios aparecem só como marca.`)),
          h('small', { class: 'muted cv-priv' }, `🔒 Só quem o administrador liberou vê · guardado ${dados.meses} meses · some se o WhatsApp for desconectado`)),
      ].filter(Boolean));
    }

    /** a lista: abas com contagem, busca e os itens (a mais recente em cima). A atualização refaz os itens sem perder a
     *  rolagem da lista, a busca, a aba nem a conversa marcada */
    function pintarItens() {
      const cli = mapaClientes();
      linhas = dados.conversas.map((c) => {
        const cliente = cli.get(c.chave) || null;
        const nome = cliente ? nomeConv(cliente) : c.nome || '';
        return { ...c, cliente, nomeTxt: nome || foneTxt(c.chave), cadTxt: cliente && TS.nomeMsgDe(cliente) ? cliente.nome || '' : '', ultTxt: resumoMsg(c.ult) };
      }).sort((a, b) => b.ult.em.localeCompare(a.ult.em));
      const conta = { todas: linhas.length, semresp: linhas.filter((x) => x.semResposta).length, clientes: linhas.filter((x) => x.cliente).length, sem: linhas.filter((x) => !x.cliente).length };
      if (st.aba === 'naolidas') st.aba = 'semresp';
      elAbas.replaceChildren(TS.seg([
        [`Todas (${conta.todas})`, 'todas', 'Todas as conversas guardadas (últimos ' + dados.meses + ' meses).'],
        [`Sem resposta (${conta.semresp})`, 'semresp', 'A última mensagem é do cliente: a loja ainda não respondeu (pelo celular da loja, pelo WhatsApp Web ou pelo robô).'],
        [`Clientes (${conta.clientes})`, 'clientes', 'O celular é de um cliente do painel (cadastro do FIXE ou das compras com CPF).'],
        [`Sem cadastro (${conta.sem})`, 'sem', 'O celular não bate com nenhum cliente do painel: pode ser alguém que ainda não comprou com CPF.'],
      ], st.aba, (v) => { st.aba = v; st.mostrar = POR_VEZ; elLista.scrollTop = 0; pintarItens(); }));
      const q = TS.norm(st.busca).trim(), qd = soDig(st.busca);
      const sel = linhas.filter((x) => (st.aba === 'semresp' ? x.semResposta : st.aba === 'clientes' ? x.cliente : st.aba === 'sem' ? !x.cliente : true))
        .filter((x) => !q || TS.norm(`${x.nomeTxt} ${x.cadTxt} ${x.ult.texto || ''}`).includes(q) || (qd.length >= 3 && x.chave.includes(qd)));
      const manter = elLista.scrollTop;
      const itens = sel.slice(0, st.mostrar).map(item);
      if (!sel.length) itens.push(h('li', { class: 'cv-vazio muted' }, !dados.conversas.length ? 'Ainda não há conversas guardadas. Elas aparecem conforme chegam; para trazer as antigas, use "Reimportar histórico".' : q ? 'Nenhuma conversa com essa busca.' : 'Nenhuma conversa nesta aba.'));
      if (sel.length > st.mostrar) itens.push(h('li', { class: 'cv-mais-l' }, h('button', { type: 'button', class: 'btn cv-mais', onclick: () => { st.mostrar += POR_VEZ; pintarItens(); } }, `Mostrar mais (${fmt.int(sel.length - st.mostrar)})`)));
      elLista.replaceChildren(...itens);
      elLista.scrollTop = manter;
    }
    /** um item da lista: botão (abre pelo teclado com Enter e Espaço), a conversa aberta marcada com aria-current */
    function item(x) {
      const marcada = x.chave === (st.aberta || st.ultima);
      return h('li', null, h('button', { type: 'button', class: 'cv-item' + (marcada ? ' cv-ultima' : ''), 'aria-current': marcada ? 'true' : null, 'data-chave': x.chave, onclick: () => abrirPeloToque(x.chave) },
        h('span', { class: 'cv-av ' + corAv(x.chave), 'aria-hidden': 'true' }, x.cliente || x.nome ? iniciais(x.nomeTxt) : '#'),
        h('span', { class: 'cv-item-c' },
          h('span', { class: 'cv-item-l1' }, h('b', { class: 'cv-item-nome' }, x.nomeTxt), h('small', { class: 'cv-item-hora' }, quando(x.ult.em))),
          x.cadTxt ? h('small', { class: 'muted cv-item-cad' }, `cadastro: ${x.cadTxt}`) : null,
          h('small', { class: 'cv-item-ult' }, x.ult.robo ? '🤖 ' : '', x.ultTxt),
          x.semResposta || !x.cliente || naoQuerDe(x.cliente) ? h('span', { class: 'cv-item-et' }, ...[
            x.semResposta ? h('span', { class: 'badge warn', title: 'Mensagens do cliente depois da última resposta da loja: a conversa espera resposta. Agradecimento, "ok", emoji, figurinha e pedido para parar não contam.' }, `${fmt.int(x.semResposta)} sem resposta`) : null,
            naoQuerDe(x.cliente) ? h('span', { class: 'badge erro', title: 'Pediu para não receber mensagens: o painel e o robô não enviam.' }, '🚫 não quer') : null,
            x.cliente ? null : h('span', { class: 'badge cinza' }, 'sem cadastro'),
          ].filter(Boolean)) : null)));
    }
    /** marca na lista a conversa aberta, sem redesenhar */
    function marcar(chave) {
      for (const b of elLista.querySelectorAll('.cv-item')) {
        const on = b.dataset.chave === chave;
        b.classList.toggle('cv-ultima', on);
        if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      }
    }

    /** fim da coluna: "Reimportar histórico" (discreto, nunca o primeiro botão da tela) */
    function pintarRodape() {
      const hist = dados.historico;
      const bt = h('button', { type: 'button', class: 'btn cv-reimp', title: 'Traz de novo as conversas dos últimos 30 dias do WhatsApp da loja (o que já está guardado não se repete). Leva alguns minutos.' }, '↻ Reimportar histórico');
      bt.disabled = !dados.conectado || (hist && hist.estado === 'rodando') || null;
      bt.addEventListener('click', async () => {
        if (TS.demo) { TS.avisar(TS.DEMO_AVISO); return; }
        bt.disabled = true;
        try { await api('POST', 'conversas/historico', { loja, dias: 30 }); TS.avisar('Importando as conversas dos últimos 30 dias. Elas aparecem aqui em alguns minutos.'); } catch (e) { TS.avisarErro(e); bt.disabled = false; }
      });
      // ZAP-TRAVA-01: o WhatsApp parou de receber (conectado, mas nada novo chega)? religa com a sessão salva, sem QR
      const rel = h('button', { type: 'button', class: 'btn cv-religar', title: 'Use quando as mensagens de hoje não aparecem aqui, mesmo com o WhatsApp conectado: o robô fecha e abre de novo o WhatsApp da loja com a sessão salva (sem QR e sem apagar nada) e traz as mensagens que faltaram. Leva uns 2 minutos; enquanto isso o robô não envia.' }, '⟳ Religar o WhatsApp');
      rel.disabled = !dados.conectado || null;
      rel.addEventListener('click', async () => {
        if (TS.demo) { TS.avisar(TS.DEMO_AVISO); return; }
        if (!confirm('Religar o WhatsApp da loja?\n\nO robô fecha e abre de novo o WhatsApp com a sessão salva: não pede QR e não apaga nenhuma conversa. Em uns 2 minutos as mensagens que faltaram aparecem aqui.')) return;
        rel.disabled = true;
        try { await api('POST', 'conversas/religar', { loja }); TS.avisar('Religando o WhatsApp da loja. As mensagens que faltaram aparecem aqui em uns 2 minutos.'); } catch (e) { TS.avisarErro(e); rel.disabled = false; }
      });
      const histTxt = !hist ? '' : hist.estado === 'rodando' ? '⏳ importando o histórico…' : hist.estado === 'ok' ? `histórico importado (${fmt.int(hist.mensagens || 0)} mensagens novas)` : `a importação do histórico falhou: ${hist.erro || 'erro'}`;
      if (!cuidaRobo()) { elRodape.replaceChildren(); return; } // importar e religar: quem cuida do robô (CONV-PERF-01)
      elRodape.replaceChildren(bt, rel, h('small', { class: 'muted' }, histTxt || 'Traz as conversas dos últimos 30 dias.'));
    }

    /** computador, sem conversa aberta: a coluna da direita diz o que fazer (não abre nenhuma sozinha) */
    function vazio() {
      const sr = linhas.filter((x) => x.semResposta).length;
      colConv.classList.add('cv-conv-vazia');
      colConv.replaceChildren(h('div', { class: 'cv-escolha' }, h('div', { class: 'cv-escolha-ico', 'aria-hidden': 'true' }, '💬'),
        h('b', null, 'Escolha uma conversa à esquerda'),
        h('small', { class: 'muted' }, sr ? `${fmt.int(sr)} ${sr === 1 ? 'conversa espera' : 'conversas esperam'} resposta da loja (aba "Sem resposta").` : 'Nenhuma conversa esperando resposta da loja.')));
    }

    /** responder pela conversa (fase 2, aprovada pelo dono em 23/11/2026): texto só; sai pelo número da loja */
    function caixaResposta(chave, cliente) {
      if (!/^\d{10,15}$/.test(chave)) return h('p', { class: 'muted cv-resp-nao' }, 'O WhatsApp não informou o número desta conversa: responda pelo WhatsApp da loja.');
      if (!TS.demo && !dados.conectado) return h('p', { class: 'muted cv-resp-nao' }, cuidaRobo() ? 'O WhatsApp da loja não está conectado: para responder, conecte em Clientes → Campanhas → "Conectar e configurar" ou use o WhatsApp da loja.' : 'O WhatsApp da loja não está conectado: para responder, peça ao franqueado para conectar ou use o WhatsApp da loja.');
      const txt = h('textarea', { class: 'f-input cv-resp-txt', rows: 2, maxlength: MAX_RESPOSTA, placeholder: 'Escreva a resposta…', 'aria-label': 'Resposta para o cliente' });
      txt.value = st.rascunho[chave] || '';
      const bt = h('button', { type: 'button', class: 'btn primary cv-resp-bt' }, 'Enviar');
      // CONV-DIV-01 (pedido do dono, 14/12/2026): mais de 2.000 caracteres sai em várias mensagens, uma depois da outra
      const aviso = h('small', { class: 'muted cv-resp-partes', hidden: true });
      const mostrarPartes = () => {
        const n = dividirResposta(txt.value).length;
        aviso.hidden = n < 2;
        aviso.textContent = n < 2 ? '' : `Vai em ${n} mensagens (o WhatsApp aceita até 2.000 caracteres em cada uma).`;
        bt.textContent = n < 2 ? 'Enviar' : `Enviar (${n})`;
      };
      mostrarPartes();
      const enviar = async (confirmado) => {
        const partes = dividirResposta(txt.value);
        if (!partes.length) { txt.focus(); return; }
        bt.disabled = true;
        let saiu = 0;
        try {
          for (const texto of partes) {
            if (partes.length > 1) bt.textContent = `Enviando ${saiu + 1} de ${partes.length}…`;
            await api('POST', 'conversas/responder', { loja, chave, texto, cpf: cliente ? cliente.cpf : undefined, confirmado: confirmado === true || undefined });
            saiu++;
            (st.enviadas[chave] = st.enviadas[chave] || []).push({ deMim: true, pendente: true, tipo: 'texto', texto, em: new Date().toISOString(), por: TS.eu && TS.eu.nome });
          }
        } catch (e) {
          bt.disabled = false;
          mostrarPartes();
          // o que já saiu sai da caixa; fica só o resto, para não mandar de novo
          if (saiu) { txt.value = partes.slice(saiu).join('\n'); st.rascunho[chave] = txt.value; mostrarPartes(); }
          if (/não receber mensagens/.test(e.message) && confirmado !== true) {
            if (await TS.janelaConfirmar('🚫 Este cliente pediu para não receber mensagens', [h('p', null, 'Responder mesmo assim? Use só se ele mesmo escreveu pedindo algo.')], 'Responder mesmo assim', 'Não enviar')) enviar(true);
            return;
          }
          if (saiu) { TS.avisar(`${saiu} de ${partes.length} mensagens saíram; o resto ficou na caixa. ${e.message}`, { erro: true, titulo: 'Não saiu tudo' }); if (st.aberta === chave) abrir(chave); return; }
          TS.naoSalvo ? TS.naoSalvo(e, txt) : TS.avisarErro(e); return;
        }
        st.rascunho[chave] = '';
        abrir(chave, true);
        // o WhatsApp devolve a mensagem em alguns segundos: busca de novo para trocar "enviando…" pela de verdade
        if (!TS.demo) { setTimeout(() => { if (st.aberta === chave) abrir(chave); }, 4000); setTimeout(() => { if (st.aberta === chave) abrir(chave); }, 15000); }
      };
      bt.addEventListener('click', () => enviar());
      txt.addEventListener('input', () => { st.rascunho[chave] = txt.value; mostrarPartes(); });
      txt.addEventListener('focus', mostrarPartes); // texto escrito pelos botões (estoque, prêmios) chega com o foco
      txt.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enviar(); } });
      return h('div', { class: 'cv-resp' }, h('div', { class: 'cv-resp-col' }, txt, aviso), bt);
    }

    async function abrir(chave, topo) {
      st.aberta = chave;
      soltarMidias(chave); // outra conversa: as mídias da anterior saem da memória
      let msgs, adiada = null;
      const pEst = carregarEstoque(); // EST-CONV-01: junto com as mensagens (fica guardado 2 min)
      const pEsp = carregarEspera(chave); // ESP-CONV-01: o que o cliente espera na Lista de espera
      try { const r = await api('GET', `conversas/mensagens?loja=${encodeURIComponent(loja)}&chave=${encodeURIComponent(chave)}`); msgs = r.mensagens; adiada = r.adiada || null; } catch (e) { TS.avisarErro(e); if (st.aberta === chave) st.aberta = null; return; }
      if (!corpo.isConnected || st.aberta !== chave) return;
      // atualização automática com a conversa aberta: sem mensagem nova, não mexe em nada (a leitura continua onde estava);
      // com mensagem nova e a pessoa lendo mais acima, mantém a posição e mostra "↓ N novas"
      const velha = !topo && colConv.isConnected && colConv.querySelector('.cv-msgs');
      const antes = velha && velha.dataset.chave === chave ? { n: Number(velha.dataset.n) || 0, top: velha.scrollTop, noFim: velha.scrollHeight - velha.scrollTop - velha.clientHeight < 40, y: window.scrollY } : null;
      if (antes && antes.n === msgs.length) return;
      const c = (dados.conversas || []).find((x) => x.chave === chave) || { chave };
      const cliente = mapaClientes().get(chave) || null;
      const nome = cliente ? nomeConv(cliente) : c.nome || foneTxt(chave);
      const cadDe = cliente && TS.nomeMsgDe(cliente) ? cliente.nome || '' : ''; // o cadastro (fidelidade) é de outra pessoa
      // ficha resumida do cliente (os mesmos dados da lista de clientes)
      const fx = cliente && cliente.fx;
      // trava "em conversa" do robô (decisão do dono, 23/11/2026): a mensagem de campanha deste número espera a conversa parar
      const chipAdiada = adiada && adiada.aPartir ? h('span', { class: 'badge cinza cv-adiada', title: 'O robô do WhatsApp não manda mensagem de campanha para quem está conversando com a loja (cliente ou loja escreveram há pouco). O cliente continua na fila: a mensagem sai sozinha quando a conversa ficar parada pelos dias escolhidos no cartão do robô ("Em conversa com a loja"). Se a conversa continuar, a data anda junto.' },
        `🤖 mensagem do robô adiada (${adiada.campanha || 'campanha'}) · sai a partir de ${fmt.date(new Date(adiada.aPartir).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })).slice(0, 5)} se a conversa parar`) : null;
      const ficha = cliente ? h('div', { class: 'cv-ficha' }, ...[
        cliente.chaFavorito ? h('span', { class: 'chip' }, '🍵 ', cliente.chaFavorito) : null,
        cliente.ultima != null ? h('span', { class: 'chip' }, 'última compra ', fmt.date(TS.dayToIso(cliente.ultima))) : null,
        cliente.vendedoraPref ? h('span', { class: 'chip' }, 'atende: ', cliente.vendedoraPref) : null,
        chipAdiada,
        naoQuerDe(cliente) ? h('span', { class: 'badge erro cv-naoquer', title: 'Pediu para não receber mensagens: o painel e o robô não enviam para este cliente e ele saiu das listas de campanha. Para desfazer: "Ver cliente" → "Voltou a aceitar".' }, '🚫 não quer mensagens') : null,
        cliente.celVinc && TS.cliApi.mesmoTel(cliente.celular, chave) ? h('small', { class: 'muted cv-vinc-nota' }, `Número ligado a este cliente pelo painel${cliente.celVinc.em ? ' em ' + fmt.date(cliente.celVinc.em.slice(0, 10)) : ''}: é o que vale no Hoje, nas campanhas e no robô.`) : null,
      ].filter(Boolean)) : h('div', { class: 'cv-ficha' }, ...[h('span', { class: 'badge cinza' }, 'sem cadastro'), h('small', { class: 'muted' }, ' Este celular não bate com nenhum cliente do painel.'), chipAdiada].filter(Boolean));
      // EST-CONV-01: os produtos citados nas últimas mensagens do cliente — as que ainda esperam resposta (ou, já respondidas, o
      // último bloco dele), até 6 e dos últimos 2 dias da conversa
      const est = await pEst;
      const esp = await pEsp;
      if (!corpo.isConnected || st.aberta !== chave) return;
      // ESP-CONV-01 (opção B do mockup aprovada pelo dono, 15/12/2026): sempre que a conversa abre, mesmo sem o cliente falar do
      // produto — uma etiqueta que abre a lista do que ele espera
      const chipEsp = chipEspera(chave, esp);
      if (chipEsp) ficha.prepend(chipEsp);
      const fimEm = msgs.length ? Date.parse(msgs[msgs.length - 1].em) : 0;
      let iFim = msgs.length;
      while (iFim > 0 && msgs[iFim - 1].deMim) iFim--; // pula as respostas da loja depois da última dele
      let iIni = iFim;
      while (iIni > 0 && !msgs[iIni - 1].deMim) iIni--;
      // EST-CONV-03 (pedido do dono, 14/12/2026: "fica na tela para sempre?"): some sozinha 2 dias depois da última mensagem do
      // cliente, e o ✕ fecha até ele escrever de novo (guardado só neste navegador)
      const ultCli = iFim > 0 ? msgs[iFim - 1] : null;
      const passou = !ultCli || estFechada(chave) === marcaCli(ultCli) || Date.now() - Date.parse(ultCli.em) > 2 * 864e5;
      const recentes = new Set(passou ? [] : msgs.slice(iIni, iFim).filter((m) => m.texto && Date.parse(m.em) >= fimEm - 2 * 864e5).slice(-6));
      const fecharEst = () => {
        if (ultCli) fecharEstoque(chave, marcaCli(ultCli));
        colConv.querySelectorAll('mark.cv-est-m').forEach((mk) => mk.replaceWith(mk.textContent));
        const v = colConv.querySelector('[data-cv-est]');
        if (v) v.replaceWith(faixaEstoque(chave, cliente, c, [], est, []) || '');
      };
      const textoCli = [...recentes].map((m) => m.texto).join('\n');
      // EST-CONV-14 (pedido do dono, 17/12/2026): todos os parecidos (não só 6) — os com estoque primeiro; o que não cabe nos
      // botões vai para a lista "🔎" com caixinhas
      const achados = est && TS.achaProd ? TS.achaProd.achar(textoCli, est.ix, 80) : [];
      // EST-CONV-02: ingrediente e funcionalidade; EST-CONV-05: citou o nome inteiro ("rooibos paradise") → o ingrediente que faz
      // parte do nome ("com rooibos") não vira chip
      const doNome = new Set(achados.filter((a) => a.inteiro).flatMap((a) => TS.achaProd.palavras(a.it.desc)));
      const assuntos = (est && TS.achaProd ? TS.achaProd.assuntos(textoCli, est.ix) : []).filter((a) => !(a.partes || [a]).some((p) => p.tipo === 'ing' && doNome.has(p.palavra)));
      const respondida = iFim < msgs.length; // EST-CONV-05: a loja já respondeu depois da pergunta → o quadro vem recolhido
      const marcas = new Set([...(achados.length ? TS.achaProd.marcas(achados) : []), ...assuntos.flatMap((a) => a.achadas)]);
      // mensagens, com o dia em separador
      let dia = '';
      const bolhas = [];
      // respostas enviadas agora pelo painel que o WhatsApp ainda não devolveu (na apresentação, ficam só na memória)
      const pend = (st.enviadas[chave] || []).filter((p) => !msgs.some((m) => m.deMim && (m.texto === p.texto || (p.legenda && m.texto === p.legenda)) && Date.parse(m.em) >= Date.parse(p.em) - 120e3));
      st.enviadas[chave] = pend;
      for (const m of [...msgs, ...pend]) {
        const d = new Date(m.em).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
        if (d !== dia) { dia = d; bolhas.push(h('div', { class: 'cv-dia' }, h('span', null, d === TS.hojeSP() ? 'Hoje' : fmt.date(d)))); }
        bolhas.push(h('div', { class: 'cv-msg ' + (m.deMim ? 'eu' : 'ele') + (m.robo ? ' robo' : ''), 'data-id': m.id || null },
          h('small', { class: 'cv-meta' }, m.deMim ? (m.robo ? `🤖 robô · ${m.robo}` : m.pendente ? `Loja · ${m.por || 'você'} · ${TS.demo ? 'apresentação, nada foi enviado' : 'enviando…'}` : m.por ? `Loja · ${m.por}` : 'Loja') : (cliente ? nomeConv(cliente).split(' ')[0] : m.nome || 'Cliente'), ' · ', new Date(m.em).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })),
          m.cit ? citacao(m.cit, msgs, cliente) : null,
          m.tipo !== 'texto' ? h('div', { class: 'cv-tipo' }, TIPO[m.tipo] || m.tipo) : null,
          MIDIA[m.tipo] ? caixaMidia(loja, chave, m) : null,
          m.texto ? h('div', { class: 'cv-txt' }, ...comNegrito(m.texto, (t) => (marcas.size && recentes.has(m) ? marcarProdutos(t, marcas) : [t]))) : null));
      }
      const lista = h('div', { class: 'cv-msgs', 'data-chave': chave, 'data-n': String(msgs.length) }, ...(bolhas.length ? bolhas : [TS.empty('Sem mensagens guardadas nesta conversa.')]));
      const novas = antes && !antes.noFim ? msgs.length - antes.n : 0;
      const btNovas = novas > 0 ? h('button', { type: 'button', class: 'btn cv-novas', onclick: () => { lista.scrollTo({ top: lista.scrollHeight, behavior: 'smooth' }); btNovas.remove(); } }, `↓ ${fmt.int(novas)} ${novas === 1 ? 'nova' : 'novas'}`) : null;
      if (btNovas) lista.addEventListener('scroll', () => { if (lista.scrollHeight - lista.scrollTop - lista.clientHeight < 40) btNovas.remove(); }, { passive: true });
      colConv.classList.remove('cv-conv-vazia');
      // CONV-RAPIDO-01 (pedido do dono, 14/12/2026: "não pode ficar dando refresh enquanto escrevo"): chegou mensagem com a
      // conversa já aberta → troca só as mensagens; a caixa de resposta (texto, cursor, teclado do celular) nunca é refeita e o
      // "📦 No estoque" só muda quando ninguém está escrevendo nem mexendo nele
      const quem = `${cliente ? cliente.cpf : ''}|${nome}|${cadDe}`;
      const velhaW = antes && colConv.dataset.quem === quem && colConv.querySelector('.cv-msgs-w');
      colConv.dataset.quem = quem; // outro cliente (vínculo, nome): refaz tudo; o texto em andamento volta do rascunho
      if (velhaW) {
        velhaW.replaceWith(h('div', { class: 'cv-msgs-w' }, lista, btNovas));
        const vf = colConv.querySelector('.cv-ficha');
        if (vf && vf.textContent !== ficha.textContent) vf.replaceWith(ficha);
        const vEst = colConv.querySelector('[data-cv-est]'), ta = colConv.querySelector('.cv-resp-txt');
        const ativo = document.activeElement;
        const mexendo = (vEst && vEst.contains(ativo)) || (ta && (ta === ativo || ta.value.trim()));
        if (!mexendo) {
          const nova = faixaEstoque(chave, cliente, c, achados, est, assuntos, fecharEst, respondida);
          if (vEst) vEst.replaceWith(nova || ''); else if (nova) { const cx = colConv.querySelector('.cv-resp, .cv-resp-nao'); if (cx) cx.before(nova); }
        }
        if (!largo()) window.scrollTo(0, antes.y);
        lista.scrollTop = antes.noFim ? lista.scrollHeight : antes.top;
        return;
      }
      // CONV-LAYOUT-01 (mockup aprovado pelo dono em 15/12/2026): o topo numa linha (nome cortado com "…", telefone e pontos
      // embaixo) e as ações do cadastro juntas em "👤 Ficha"; sem cadastro, "Vincular a um cliente" continua à vista
      const pts = fx ? ` · ★ ${fmt.int(fx.saldo || 0)} pts` : '';
      const acoesFicha = () => [
        cliente && comClientes() ? h('button', { type: 'button', class: 'btn', onclick: () => TS.cliApi.abrirClientes([cliente.cpf]) }, 'Ver cliente') : null,
        botaoVinculo(chave, cliente),
        botaoNome(chave, cliente),
      ].filter(Boolean);
      const temFicha = cliente && acoesFicha().length;
      colConv.replaceChildren(
        h('div', { class: 'cv-topo' },
          h('span', { class: 'cv-av ' + corAv(chave), 'aria-hidden': 'true' }, cliente || c.nome ? iniciais(nome) : '#'),
          h('div', { class: 'cv-topo-c' }, h('b', { class: 'cv-nome', title: nome }, nome), cadDe ? h('small', { class: 'muted cv-cad', title: 'O cadastro da fidelidade (CPF, pontos e compras) é desta pessoa; quem usa este WhatsApp é quem está no nome acima.' }, `cadastro: ${cadDe}`) : null, h('small', { class: 'muted cv-fone' }, foneTxt(chave) + pts)),
          h('div', { class: 'cv-topo-acoes' }, ...(temFicha
            ? [h('button', { type: 'button', class: 'btn cv-ficha-bt', 'aria-haspopup': 'dialog', title: 'Nome completo, "Ver cliente" e "É outro cliente?"', onclick: () => janelaFicha(chave, cliente, nome, cadDe, pts, acoesFicha()) }, '👤 Ficha')]
            : acoesFicha()))),
        ficha, h('div', { class: 'cv-msgs-w' }, lista, btNovas),
        faixaEstoque(chave, cliente, c, achados, est, assuntos, fecharEst, respondida),
        barraAcoes(chave, cliente, fx),
        caixaResposta(chave, cliente),
        // CONV-ALTO-01: o aviso numa linha curta (o texto inteiro no ⓘ), para sobrar altura para as mensagens
        h('p', { class: 'muted cv-rodape' }, '🔒 Sai pelo WhatsApp da loja · nada fica em log ', TS.dica('Só quem o administrador liberou responde por aqui. A mensagem sai pelo WhatsApp da loja; o texto não fica em log nem auditoria.'
          + (msgs.some((m) => MIDIA[m.tipo]) ? ' Fotos e áudios vêm do WhatsApp na hora e não ficam guardados no painel: ao tocar em "Ver foto" ou "Ouvir áudio", o painel pede ao WhatsApp da loja naquele momento e mostra só para você. Para guardar, use "Baixar": o arquivo vai para o seu computador ou celular. Foto muito antiga pode não estar mais disponível no WhatsApp.' : ''))));
      if (largo()) {
        // computador: a lista continua ao lado; só marca a conversa aberta
        if (!split.isConnected) montar();
        marcar(chave);
        if (topo) { encaixar(); setTimeout(() => { if (st.aberta === chave) encaixar(); }, 450); } // de novo depois que o resto da página assentar
      } else if (topo || !colConv.isConnected) {
        // celular: a conversa entra no lugar da lista, com o "‹ Voltar" abaixo da barra fixa do topo
        corpo.replaceChildren(h('div', { class: 'cp-acoes' }, h('button', { type: 'button', class: 'btn', onclick: botaoVoltar }, '‹ Voltar')), colConv);
        const topoFixo = (document.querySelector('.topbar') || { offsetHeight: 60 }).offsetHeight + 12;
        window.scrollTo(0, Math.max(0, corpo.getBoundingClientRect().top + window.scrollY - topoFixo));
      }
      if (antes) {
        if (!largo()) window.scrollTo(0, antes.y);
        lista.scrollTop = antes.noFim ? lista.scrollHeight : antes.top; // estava no fim: acompanha a nova; lendo acima: fica onde estava
        return;
      }
      lista.scrollTop = lista.scrollHeight; // abre na mensagem mais nova
    }

    /** CONV-LAYOUT-01: "👤 Ficha" — o nome inteiro e as ações do cadastro (Ver cliente, É outro cliente?, Nome nas mensagens) */
    function janelaFicha(chave, cliente, nome, cadDe, pts, acoes) {
      const fundo = h('div', { class: 'cp-modal-bg' });
      const fechar = () => fundo.remove();
      fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
      fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') fechar(); });
      // tocar numa ação fecha a ficha (a ação abre a janela dela ou a tela do cliente)
      const caixa = h('div', { class: 'cv-ficha-acoes' }, ...acoes);
      caixa.addEventListener('click', (e) => { if (e.target.closest('button')) fechar(); });
      fundo.append(h('div', { class: 'card cp-copiar ts-perg cv-ficha-jan', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Ficha do cliente' },
        h('h3', null, nome),
        cadDe ? h('p', { class: 'muted' }, `Cadastro da fidelidade: ${cadDe}`) : null,
        h('p', { class: 'muted' }, foneTxt(chave) + pts),
        caixa,
        h('div', { class: 'ts-perg-acoes' }, h('button', { type: 'button', class: 'btn', onclick: fechar }, 'Fechar'))));
      document.body.append(fundo);
      const f = caixa.querySelector('button'); if (f) f.focus({ preventScroll: true });
    }

    /** CONV-LAYOUT-01/CONV-CAT-01: a barra em cima da resposta, onde o dedo já está — 🎁 Resgatar, 📖 Catálogo e 📦 Estoque */
    function barraAcoes(chave, cliente, fx) {
      const eu = TS.eu || {};
      const podeCat = TS.demo || ['admin', 'franqueado'].includes(eu.perfil) || (eu.perfil === 'gerente' && (eu.telas || []).includes('catalogo'));
      const bts = [
        cliente && TS.premios ? h('button', { type: 'button', class: 'cv-acao cv-premios', title: 'Prêmios da fidelidade: escolha o que oferecer com os pontos do cliente e a lista vai para a caixa de resposta (nada sai sozinho).', onclick: () => resgatar(chave, fx ? fx.saldo || 0 : 0, cliente.cpf) }, '🎁 Resgatar') : null,
        podeCat ? h('button', { type: 'button', class: 'cv-acao cv-catalogo', title: 'Põe o link do catálogo online da loja na resposta (você confere e envia) ou só copia o link.', onclick: () => mandarCatalogo(chave) }, '📖 Catálogo') : null,
        h('button', { type: 'button', class: 'cv-acao cv-estoque', title: 'Consultar o estoque da loja (o que o cliente perguntou ou outro produto)', onclick: () => {
          const q = colConv.querySelector('[data-cv-est]');
          const bt = q && (q.querySelector('.cv-est-abrir') || q.querySelector('.cv-est-chip.mais[aria-expanded="false"]'));
          if (bt) bt.click();
          const v = colConv.querySelector('[data-cv-est]');
          if (v) { v.scrollIntoView({ block: 'nearest' }); const b = v.querySelector('.cv-est-busca:not([hidden])'); if (b) b.focus(); } else TS.avisar('O estoque da loja não está disponível agora.');
        } }, '📦 Estoque'),
      ].filter(Boolean);
      return h('div', { class: 'cv-acoes-resp', role: 'group', 'aria-label': 'Ações da resposta' }, ...bts);
    }
    /** CONV-CAT-01 (pedido do dono, 15/12/2026): o link do catálogo (o mesmo de Estoque → Compartilhar catálogo) entra na caixa
     *  de resposta com uma frase curta — nunca sai sozinho; "Só copiar o link" põe na área de transferência */
    async function mandarCatalogo(chave) {
      let d;
      try {
        const r = await fetch(TS.api(`catalogo?loja=${encodeURIComponent(loja)}`), { credentials: 'same-origin' });
        d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.erro || 'Não deu para buscar o link do catálogo.');
      } catch (e) { TS.avisarErro(e); return; }
      if (st.aberta !== chave) return;
      const base = location.origin + d.link;
      const comEg = (u) => u + (u.includes('?') ? '&' : '?') + 'v=eg';
      const temEg = !!(d.cfg && d.cfg.eg && d.eg && (d.eg.chas || []).length + (d.eg.itens || []).length);
      TS.folha({
        titulo: '📖 Mandar o catálogo',
        sub: 'O link entra na caixa da resposta. Você confere e envia.',
        opcoes: [
          { v: 'loja', nome: 'Catálogo da loja', dica: 'Chás e acessórios em estoque agora' },
          temEg ? { v: 'eg', nome: '☕ Espaço Gourmet', dica: 'Abre direto na aba do Espaço Gourmet, com os preços' } : null,
          { v: 'copiar', nome: '📋 Só copiar o link', dica: 'Para colar em outro lugar' },
        ].filter(Boolean),
        valor: null,
        onEscolher: async (v) => {
          if (v === 'copiar') { await copiar(base) ? TS.avisar('Link do catálogo copiado.', { titulo: '📋 Copiado' }) : TS.avisar(base, { titulo: 'Copie o link' }); return; }
          const ta = colConv.querySelector('.cv-resp-txt');
          const url = v === 'eg' ? comEg(base) : base;
          if (!ta) { await copiar(url); TS.avisar('Responda pelo WhatsApp da loja: o link foi copiado para colar lá.'); return; }
          const frase = v === 'eg' ? `Este é o cardápio do nosso Espaço Gourmet: ${url}` : `Dá uma olhada nos chás que temos hoje: ${url}`;
          ta.value = ta.value.trim() ? `${ta.value.trim()}\n${frase}` : frase;
          st.rascunho[chave] = ta.value;
          ta.focus();
          ta.dispatchEvent(new Event('input'));
        },
      });
    }
    async function copiar(txt) {
      try { await navigator.clipboard.writeText(txt); return true; } catch (e) { /* sem permissão: tenta do jeito antigo */ }
      try { const a = h('textarea', { class: 'cv-copia' }); a.value = txt; document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } catch (e) { return false; }
    }

    // ---------- prêmios da fidelidade (PREMIO-04): escolhe na janela e escreve na caixa de resposta; nada sai sozinho ----------
    async function resgatar(chave, saldo, cpf) {
      const podeFoto = !!colConv.querySelector('.cv-resp-txt');
      const r = await TS.premios.escolherParaResposta(loja, saldo, { comFoto: podeFoto, cpf });
      if (!r || st.aberta !== chave) return;
      const ta = colConv.querySelector('.cv-resp-txt');
      if (!ta) { TS.avisar('Responda pelo WhatsApp da loja: a resposta por aqui não está disponível nesta conversa.'); return; }
      if (r.fotos && r.fotos.length && !(await enviarFotos(chave, cpf, r))) return;
      ta.value = ta.value.trim() ? `${ta.value.trim()}\n${r.texto}` : r.texto;
      st.rascunho[chave] = ta.value;
      ta.rows = Math.min(10, ta.value.split('\n').length + 1);
      ta.focus();
    }
    /** PREMIO-05: uma foto por prêmio, com o nome e os pontos na legenda — só depois da confirmação; o servidor baixa a foto
     *  do site da Tea Shop e manda pelo número da loja (na apresentação nada sai). Devolve se saiu pelo menos uma. */
    async function enviarFotos(chave, cpf, r, o = { coisa: 'prêmio', tipo: 'premio' }) {
      // EST-CONV-12: a mesma janela para os chás do estoque (com a foto ao lado da legenda, e o *negrito* como sai no WhatsApp)
      const lista = h('ul', { class: 'pr-fotos-conf' }, ...r.fotos.map((f) => h('li', null, f.mini ? h('img', { class: 'cv-foto-mini', src: f.mini, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : '📷 ',
        h('span', { class: 'cv-foto-leg' }, ...comNegrito(f.legenda, (t) => [t])))));
      const ok = await TS.janelaConfirmar(`📷 Mandar ${r.fotos.length === 1 ? '1 foto' : r.fotos.length + ' fotos'} para o cliente?`, [
        h('p', null, `Sai agora pelo WhatsApp da loja, uma foto de cada ${o.coisa} com esta legenda:`), lista,
        r.semPreco && r.semPreco.length ? h('p', { class: 'notice warn' }, `⚠️ Sem preço no painel (nem na tabela do AppNext nem em venda dos últimos 90 dias), vai sem o valor: ${r.semPreco.join(', ')}.`) : null,
        r.sem && r.sem.length ? h('p', { class: 'notice warn' }, `⚠️ ${r.sem.length === 1 ? 'Este não tem' : 'Estes não têm'} foto no site da Tea Shop e ${r.sem.length === 1 ? 'vai' : 'vão'} como texto na caixa de resposta (confira e envie): ${r.sem.join(', ')}.`) : h('p', { class: 'muted' }, 'Depois, "Quer que eu separe algum? 😊" fica na caixa de resposta para você enviar.'),
        TS.demo ? h('p', { class: 'muted' }, 'Apresentação: nada é enviado.') : null].filter(Boolean), 'Mandar as fotos', 'Cancelar');
      if (!ok || st.aberta !== chave) return false;
      let confirmado, saiu = 0;
      // aviso enquanto as fotos saem (pedido do dono, 14/12/2026: "como faço para ver se tá processando?"; PREMIO-06)
      const caixa = colConv.querySelector('.cv-resp');
      const aviso = h('div', { class: 'notice cv-envio', role: 'status', 'aria-live': 'polite' });
      if (caixa) caixa.before(aviso);
      const btPremios = colConv.querySelector('.cv-premios');
      if (btPremios) btPremios.disabled = true;
      const fim = () => { aviso.remove(); if (btPremios) btPremios.disabled = false; };
      for (const [i, f] of r.fotos.entries()) {
        aviso.replaceChildren(h('span', { class: 'spinner cv-envio-sp', 'aria-hidden': 'true' }), ' ',
          h('b', null, r.fotos.length > 1 ? `Enviando foto ${i + 1} de ${r.fotos.length}…` : 'Enviando a foto…'), ' ', f.legenda,
          h('small', { class: 'muted' }, ' · o painel pega a foto no site da Tea Shop e manda pelo WhatsApp da loja; leva alguns segundos'));
        const corpoFoto = { loja, chave, cpf: cpf || undefined, url: f.url, legenda: f.legenda, tipo: o.tipo, confirmado };
        try {
          await api('POST', 'conversas/responder-foto', corpoFoto);
        } catch (e) {
          if (/não receber mensagens/.test(e.message) && confirmado !== true) {
            if (!(await TS.janelaConfirmar('🚫 Este cliente pediu para não receber mensagens', [h('p', null, 'Mandar as fotos mesmo assim? Use só se ele mesmo escreveu pedindo algo.')], 'Mandar mesmo assim', 'Não enviar'))) break;
            confirmado = true;
            try { await api('POST', 'conversas/responder-foto', { ...corpoFoto, confirmado }); } catch (e2) { fim(); TS.avisarErro(e2); break; }
          } else { fim(); TS.avisarErro(e); break; }
        }
        saiu++;
        (st.enviadas[chave] = st.enviadas[chave] || []).push({ deMim: true, pendente: true, tipo: 'texto', texto: '📷 ' + f.legenda, legenda: f.legenda, em: new Date().toISOString(), por: TS.eu && TS.eu.nome });
      }
      fim();
      if (!saiu) return false;
      if (st.aberta === chave) {
        abrir(chave, true);
        if (!TS.demo) { setTimeout(() => { if (st.aberta === chave) abrir(chave); }, 4000); setTimeout(() => { if (st.aberta === chave) abrir(chave); }, 15000); }
      }
      return true;
    }

    /** EST-CONV-12: a foto do chá no site da Tea Shop — pelo código do estoque, depois pelos pacotes do chá a granel (código do
     *  chá + 1 ou 2 dígitos, como na tabela de preços) e pelo nome; null sem foto */
    function fotoDoCha(x) {
      if (!TS.foto) return null;
      const cods = [x.cod, ...(x.un === 'kg' ? ['2', '1', '3', '4', '5', '02', '01', '03'].map((d) => x.cod + d) : [])];
      for (const c of cods) { const f = TS.foto.de(c, null); if (f && f.imgs && f.imgs[0]) return f.imgs[0]; }
      const f = TS.foto.de(null, x.nome || x.desc);
      return f && f.imgs && f.imgs[0] ? f.imgs[0] : null;
    }
    /** a legenda de cada chá: o nome em negrito, o preço (com "com preço") e as partes da ficha escolhidas, até 1.000 caracteres
     *  (cortada entre linhas) */
    function legendaCha(x, bp, bf) {
      const p = bp && bp.comPreco() ? precoResp(x, bp.tams()) : '';
      const linhas = [negrito(x.nome || nomeBonito(x.desc)), p, ...(bf ? bf.partes(x) : [])].filter(Boolean);
      let t = '';
      for (const l of linhas) { const n = t ? `${t}\n${l}` : l; if (n.length > 1000) { if (!t) t = l.slice(0, 997).trimEnd() + '…'; break; } t = n; }
      return t;
    }
    /** EST-CONV-12: os chás marcados, um por foto (nada sai sem a confirmação); os sem foto vão na caixa de resposta */
    async function enviarChasComFoto(chave, cliente, esc, bp, bf) {
      const ta = colConv.querySelector('.cv-resp-txt');
      if (!ta) { TS.avisar('Responda pelo WhatsApp da loja: a resposta por aqui não está disponível nesta conversa.'); return false; }
      if (TS.foto) await TS.foto.carregar();
      const fotos = [], sem = [];
      for (const x of esc) { const url = fotoDoCha(x); if (url) fotos.push({ url, legenda: legendaCha(x, bp, bf), mini: url + (/^data:/.test(url) ? '' : (url.includes('?') ? '&' : '?') + 'width=120') }); else sem.push(x); }
      const semTxt = sem.map((x) => legendaCha(x, bp, bf)).join('\n\n');
      const fim = esc.length > 1 ? 'Qual prefere? Posso separar 😊' : 'Quer que eu separe? 😊';
      if (!fotos.length) {
        TS.avisar('Nenhum destes chás tem foto no site da Tea Shop: o texto foi para a caixa de resposta.');
      } else if (!(await enviarFotos(chave, cliente && cliente.cpf, { fotos, sem: sem.map((x) => x.nome || nomeBonito(x.desc)),
        semPreco: bp && bp.comPreco() ? esc.filter((x) => !precoResp(x, bp.tams())).map((x) => x.nome || nomeBonito(x.desc)) : [] }, { coisa: 'chá', tipo: 'cha' }))) return false;
      if (fotos.length && sem.length) TS.avisar(`${fotos.length === 1 ? 'Saiu 1 foto' : `Saíram ${fotos.length} fotos`}. ${sem.map((x) => x.nome || nomeBonito(x.desc)).join(', ')} não ${sem.length === 1 ? 'tem' : 'têm'} foto no site: ${sem.length === 1 ? 'foi' : 'foram'} como texto para a caixa de resposta — confira e toque em Enviar.`);
      const txt = [semTxt, fim].filter(Boolean).join('\n\n');
      const caixa = colConv.querySelector('.cv-resp-txt');
      if (caixa) {
        caixa.value = caixa.value.trim() ? `${caixa.value.trim()}\n${txt}` : txt;
        st.rascunho[chave] = caixa.value;
        caixa.rows = Math.min(10, caixa.value.split('\n').length + 1);
        caixa.focus();
      }
      return true;
    }

    // ---------- Lista de espera do cliente da conversa (ESP-CONV-01, pedido do dono, 15/12/2026) ----------
    // Pelo CPF do cadastro ligado à conversa ou pelo celular do pedido (a conta é do servidor, src/espera.js → daConversa).
    const esperas = new Map(); // chave da conversa → { t, d } (30 s)
    async function carregarEspera(chave, forcar) {
      const v = esperas.get(chave);
      if (!forcar && v && Date.now() - v.t < 30e3) return v.d;
      const cliente = mapaClientes().get(chave);
      try {
        const d = await api('GET', `conversas/espera?loja=${encodeURIComponent(loja)}&chave=${encodeURIComponent(chave)}${cliente && cliente.cpf ? '&cpf=' + encodeURIComponent(cliente.cpf) : ''}`);
        esperas.set(chave, { t: Date.now(), d });
        return d;
      } catch { return v ? v.d : null; } // sem a lista: a conversa abre igual
    }
    const ESP_ST = { chegou: ['ok', 'Chegou'], esperando: ['cinza', 'Esperando'], avisado: ['warn', 'Avisado'] };
    const diaCurto = (iso) => (iso ? fmt.date(new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })).slice(0, 5) : '');
    const itensEsp = (p) => p.itens.map((i) => (i.qtd > 1 ? `${i.qtd}× ` : '') + nomeBonito(i.desc)).join(', ');
    /** "⏳ Esperando 3 · 1 chegou ▾" na ficha da conversa; tocar abre a lista */
    function chipEspera(chave, d) {
      const ps = (d && d.pedidos) || [];
      if (!ps.length) return null;
      const chegou = ps.filter((p) => p.st === 'chegou').length;
      const n = ps.reduce((s, p) => s + p.itens.length, 0);
      const resumo = `⏳ Esperando ${n} ${n === 1 ? 'produto' : 'produtos'}${chegou ? ` · ${chegou} ${chegou === 1 ? 'chegou' : 'chegaram'}` : ''} ▾`;
      return h('button', { type: 'button', class: 'chip cv-esp-chip' + (chegou ? ' chegou' : ''), 'aria-haspopup': 'dialog',
        title: `Este cliente está na Lista de espera: ${ps.map(itensEsp).join('; ')}. Toque para ver a situação de cada um.`, onclick: () => janelaEspera(chave, d) }, resumo);
    }
    function janelaEspera(chave, d) {
      const fundo = h('div', { class: 'cp-modal-bg' });
      const fechar = () => fundo.remove();
      fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
      fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') fechar(); });
      const temTela = TS.paginas && TS.paginas().includes('espera');
      const linhaP = (p) => {
        const [cor, rot] = ESP_ST[p.st];
        const quando = [`pediu em ${diaCurto(p.criadoEm)}`, p.st === 'esperando' ? `há ${Math.max(0, Math.round((Date.now() - Date.parse(p.criadoEm)) / 864e5))} dias` : null,
          p.chegouEm ? `chegou em ${diaCurto(p.chegouEm)}` : null, p.avisadoEm ? `avisado em ${diaCurto(p.avisadoEm)}` : null].filter(Boolean).join(' · ');
        return h('li', { class: 'cv-esp-it', 'data-st': p.st },
          h('span', { class: 'cv-esp-n' }, h('b', null, itensEsp(p)), h('small', { class: 'muted' }, quando)),
          h('span', { class: 'badge ' + cor }, rot),
          p.st === 'chegou' && p.aviso && d.podeAvisar ? h('button', { type: 'button', class: 'btn primary sm', title: 'Manda o aviso da Lista de espera pelo WhatsApp da loja (você confere o texto antes)', onclick: () => avisarEspera(chave, p, fechar) }, 'Avisar que chegou') : null);
      };
      fundo.append(h('div', { class: 'card cp-copiar ts-perg cv-esp-jan', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Lista de espera do cliente' },
        h('h3', null, '⏳ Lista de espera'),
        h('p', { class: 'muted' }, 'O que este cliente pediu e ainda não levou.'),
        h('ul', { class: 'cv-esp-lista' }, ...d.pedidos.map(linhaP)),
        h('div', { class: 'ts-perg-acoes' }, ...[temTela ? h('button', { type: 'button', class: 'btn', onclick: () => { fechar(); location.hash = '#espera'; } }, 'Abrir a Lista de espera ›') : null,
          h('button', { type: 'button', class: 'btn', onclick: fechar }, 'Fechar')].filter(Boolean))));
      document.body.append(fundo);
      const f = fundo.querySelector('button'); if (f) f.focus({ preventScroll: true });
    }
    /** ESP-ZAP-01 pela conversa: o mesmo aviso da Lista de espera (confere o texto, sai pelo WhatsApp da loja, marca "avisado") */
    async function avisarEspera(chave, p, fecharJanela) {
      if (!(await TS.janelaConfirmar('Enviar o aviso de que chegou?', [h('p', { class: 'muted' }, 'Sai agora pelo WhatsApp da loja, nesta conversa, e o pedido fica "avisado" na Lista de espera.'), h('blockquote', { class: 'esp-prev' }, p.aviso),
        TS.demo ? h('p', { class: 'muted' }, 'Apresentação: nada é enviado.') : null].filter(Boolean), 'Enviar', 'Cancelar'))) return;
      fecharJanela();
      if (TS.demo) { TS.avisar('Na apresentação nada é enviado.'); return; }
      try {
        await api('POST', `espera/${encodeURIComponent(p.id)}/enviar-zap`, { loja, texto: p.aviso });
        TS.avisar('Aviso enviado pelo WhatsApp da loja.', { titulo: 'Enviado' });
      } catch (e) { TS.avisarErro(e); return; }
      await carregarEspera(chave, true);
      if (st.aberta === chave) abrir(chave, true);
    }

    // ---------- estoque dos produtos citados na conversa (EST-CONV-01, pedido do dono, 14/12/2026) ----------
    // Só o livre (saldo − reservado), a situação e o preço de venda; a procura do nome é aqui na tela (public/js/achaprod.js):
    // o texto da conversa não vai para o servidor.
    let estoque = null;
    async function carregarEstoque() {
      if (!TS.achaProd) return null;
      if (estoque && estoque.loja === loja && Date.now() - estoque.t < 120e3) return estoque;
      try { const r = await api('GET', `conversas/estoque?loja=${encodeURIComponent(loja)}`); estoque = { loja, t: Date.now(), ix: TS.achaProd.indice(r.itens || []) }; } catch { /* sem estoque: a conversa abre igual */ }
      return estoque && estoque.loja === loja ? estoque : null;
    }
    /** o texto da mensagem com as palavras que acharam produto marcadas */
    /** o *negrito* do WhatsApp na bolha (EST-CONV-10): o trecho entre asteriscos vira <b>; `dentro` trata cada pedaço */
    /** CONV-CIT-01 (pedido do dono, 17/12/2026): a cliente respondeu marcando uma mensagem → a marcada aparece em cima, como no
 *  WhatsApp (de quem é e o começo do texto); tocar leva até ela na conversa, quando ela está entre as guardadas */
function citacao(cit, msgs, cliente) {
  const alvo = cit.sid ? msgs.find((x) => x.id && (x.id === cit.sid || String(x.id).endsWith('_' + cit.sid))) : null;
  const quem = !alvo ? 'Mensagem marcada' : alvo.deMim ? (alvo.robo ? '🤖 robô' : 'Loja') : (cliente ? nomeConv(cliente).split(' ')[0] : alvo.nome || 'Cliente');
  const texto = (alvo && alvo.texto) || cit.texto || '';
  const tipo = (alvo && alvo.tipo) || cit.tipo;
  const resumo = texto ? (texto.length > 160 ? texto.slice(0, 160) + '…' : texto) : (TIPO[tipo] || 'mensagem');
  const ir = () => {
    const lista = caixa.closest('.cv-msgs');
    const b = alvo && lista && [...lista.querySelectorAll('.cv-msg[data-id]')].find((x) => x.dataset.id === String(alvo.id));
    if (!b) return;
    b.scrollIntoView({ block: 'center', behavior: 'smooth' });
    b.classList.add('cv-msg-luz');
    setTimeout(() => b.classList.remove('cv-msg-luz'), 1600);
  };
  const caixa = h(alvo ? 'button' : 'div', { class: 'cv-cit', ...(alvo ? { type: 'button', title: 'Ir até a mensagem marcada', onclick: ir } : { title: 'A cliente respondeu esta mensagem (ela não está entre as guardadas no painel)' }) },
    h('strong', null, '↩ ', quem), h('span', null, resumo));
  return caixa;
}
function comNegrito(texto, dentro) {
      return String(texto).split(/\*([^*\n]+)\*/).flatMap((p, i) => (!p ? [] : i % 2 ? [h('b', null, ...dentro(p))] : dentro(p)));
    }
    function marcarProdutos(texto, marcas) {
      return String(texto).split(/([A-Za-zÀ-ÿ0-9]+)/).map((p) => (p && marcas.has(TS.achaProd.norm(p)) ? h('mark', { class: 'cv-est-m', title: 'Produto da loja: veja o estoque logo abaixo' }, p) : p));
    }
    const EST_TIPO = { granel: 'granel', envasado: 'envasado', alimento: 'alimentação' };
    const EST_COR = { tem: 'ok', pouco: 'warn', acabou: 'erro' };
    const numBR = (v, d) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d });
    const qtdEst = (it, q = it.qtd) => (it.un === 'kg' ? (q < 1 ? `${numBR(q * 1000, 0)} g` : `${numBR(q, 2)} kg`) : `${numBR(q, 0)} un.`);
    const sitEst = (it) => (it.situacao === 'acabou' ? 'acabou' : qtdEst(it));
    const precoEst = (p) => (!p ? '' : p.por === '100g' ? `${fmt.brl(p.valor)} os 100 g` : fmt.brl(p.valor));
    const MIUDAS = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'e', 'em']);
    const nomeBonito = (s) => String(s).toLowerCase().split(/(\s+)/).map((w, i) => (i && MIUDAS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join('');
    const curtoEst = (s) => { const n = nomeBonito(s); return n.length > 28 ? n.slice(0, 26).trim() + '…' : n; };
    /** a linha "📦 No estoque" acima da resposta: um botão por produto citado e, tocado, o saldo, o preço e o que fazer */
    function faixaEstoque(chave, cliente, conv, achados, est, assuntos = [], fechar = null, respondida = false) {
      if (!est) return null;
      // o cliente citou o nome inteiro de um produto ("camomila golden"): abre o produto; senão ("chás com camomila"), o assunto
      const nomeInteiro = achados.some((a) => a.inteiro);
      // EST-CONV-14: o nome inteiro citado continua em primeiro; os outros, os com estoque antes dos que acabaram
      const ORD_SIT = { tem: 0, pouco: 1, acabou: 2 };
      const porSit = (x, y) => (ORD_SIT[x.situacao] ?? 3) - (ORD_SIT[y.situacao] ?? 3);
      const todosAch = [...achados.filter((a) => a.inteiro).map((a) => a.it), ...achados.filter((a) => !a.inteiro).map((a) => a.it).sort(porSit)];
      const cabem = assuntos.length ? 4 : 6;
      let lista = todosAch.slice(0, cabem), buscando = false;
      if (todosAch.length > cabem) {
        // o resto não cabe em botões: uma lista com todos (caixinhas, os com estoque primeiro, "Mostrar todos")
        const comuns = achados.map((a) => new Set(a.achadas)).reduce((acc, st) => new Set([...acc].filter((w) => st.has(w))));
        const rot = [...comuns].join(' ') || 'parecidos';
        assuntos = [{ tipo: 'busca', rot, palavra: 'busca:msg:' + rot, itens: todosAch, achadas: [] }, ...assuntos];
      }
      let sel = nomeInteiro ? lista[0] : assuntos[0] || lista[0] || null;
      const temSug = () => !!(lista.length || assuntos.length);
      // EST-CONV-11: assinatura do que o painel achou; outra pergunta do cliente = sugestão nova (volta o dourado)
      const sig = [...assuntos.map((a) => 'a:' + a.palavra), ...lista.map((it) => 'p:' + it.cod)].join('|');
      const visto = EST_VISTO.get(chave);
      const nova = temSug() && (!visto || visto.sig !== sig);
      if (nova && respondida) EST_VISTO.set(chave, { sig, aberta: false }); // já respondida: nada de novo para ver
      let novo = nova && !respondida;
      let recolhida = temSug() && !(visto && visto.sig === sig && visto.aberta);
      const quadro = h('div', { class: 'cv-est', 'data-cv-est': '' });
      const abrirSug = () => { recolhida = false; novo = false; EST_VISTO.set(chave, { sig, aberta: true }); pintar(); };
      const minimizar = () => { recolhida = true; novo = false; EST_VISTO.set(chave, { sig, aberta: false }); pintar(); };
      // EST-CONV-02/13: os chás marcados para oferecer — um conjunto só para o quadro (código → item), que continua marcado ao
      // trocar de assunto ou buscar outra coisa; cada assunto marca sozinho os 2 primeiros com estoque uma vez
      const escolhidos = new Map(), jaMarcou = new Set();
      const linha = h('div', { class: 'cv-est-l' }), det = h('div', { class: 'cv-est-det' });
      const inBusca = h('input', { class: 'f-input cv-est-busca', type: 'search', placeholder: 'Produto, ingrediente ou efeito (ex.: paradise, hibisco, dormir)…', autocomplete: 'off', 'aria-label': 'Consultar outro produto, ingrediente ou efeito no estoque', hidden: true });
      let tB;
      inBusca.addEventListener('input', () => {
        clearTimeout(tB);
        tB = setTimeout(() => {
          const q = inBusca.value.trim();
          if (q.length < 3) return;
          // EST-CONV-05: também por ingrediente e efeito ("hibisco", "dormir"), como na mensagem do cliente
          const ass = TS.achaProd.assuntos(q, est.ix);
          // EST-CONV-14: todos os produtos com a palavra (não só 6), os com estoque primeiro na lista
          const ach = TS.achaProd.achar(q, est.ix, 200);
          let r = ach.map((a) => a.it);
          if (!r.length && !ass.length) { const qn = TS.achaProd.norm(q); r = est.ix.lista.filter((x) => TS.achaProd.norm(x.it.desc).includes(qn)).slice(0, 200).map((x) => x.it); }
          // EST-CONV-08: duas palavras ou mais que acham um produto ("bancha super") = o produto; o ingrediente que é parte
          // do nome dele não vira chip (como na mensagem do cliente, EST-CONV-05)
          // ... mas só quando é um produto só: "infusor mug" acha vários e vira a lista (EST-CONV-14)
          const porNome = r.length && q.split(/\s+/).filter((w) => w.length >= 3).length > 1 && (r.length === 1 || (ach.length > 1 && ach[0].inteiro && !ach[1].inteiro) || (ach.length > 1 && ach[0].n > ach[1].n));
          const doNomeQ = porNome ? new Set(TS.achaProd.palavras(r[0].desc)) : new Set();
          const assQ = ass.filter((a) => !(a.partes || [a]).some((p) => p.tipo === 'ing' && doNomeQ.has(p.palavra)));
          // EST-CONV-13 (pedido do dono, 15/12/2026): vários produtos achados viram uma lista com caixinhas (como "chás com
          // canela"), para marcar mais de um; o que já foi marcado continua marcado na busca seguinte
          const busca = !porNome && r.length > 1 ? { tipo: 'busca', rot: q, palavra: 'busca:' + TS.achaProd.norm(q), itens: r, achadas: [] } : null;
          lista = busca ? [] : assQ.length ? r.slice(0, 4) : r; assuntos = busca ? [busca, ...assQ] : assQ; sel = porNome ? r[0] : busca || assQ[0] || r[0] || null;
          pintar(!r.length && !ass.length ? `Nenhum produto, ingrediente ou efeito da loja com "${q}".` : '');
        }, 250);
      });
      const responder = (it, bp, bf) => {
        const ta = colConv.querySelector('.cv-resp-txt');
        if (!ta) { TS.avisar('Responda pelo WhatsApp da loja: a resposta por aqui não está disponível nesta conversa.'); return; }
        const p = (bp ? bp.comPreco() : comPreco()) ? precoResp(it, bp ? bp.tams() : tamsGuardados()) : '';
        const fic = bf ? bf.partes() : [];
        const txt = [`Temos sim! ${negrito(nomeBonito(it.desc))}${p ? `: ${p}` : ''}.`, ...fic, 'Quer que eu separe? 😊'].join(fic.length ? '\n' : ' ');
        ta.value = ta.value.trim() ? `${ta.value.trim()}\n${txt}` : txt;
        if (fic.length) ta.rows = Math.min(8, fic.length + 3);
        st.rascunho[chave] = ta.value;
        sel = null; pintar(); // pronto: o quadro fecha e a conversa volta a ter espaço
        ta.focus();
      };
      const anotar = (it) => {
        TS.esperaPre = { loja, cliente: cliente ? { cpf: cliente.cpf, nome: cliente.nome, celular: cliente.celular || chave } : { nome: conv.nome || '', celular: chave }, itens: [{ desc: it.desc, cod: it.cod }] };
        location.hash = '#espera';
      };
      const rotAss = (a) => (a.tipo === 'busca' ? `🔎 "${a.rot}"` : a.tipo === 'mix' ? `🎯 ${a.partes.map((p) => (p.tipo === 'ing' ? `com ${p.rot}` : p.rot)).join(' + ')}` : a.tipo === 'ing' ? `🌿 com ${a.rot}` : `✨ ${a.rot}`);
      const chipsAss = () => [
            ...assuntos.map((a) => h('button', { type: 'button', class: `cv-est-chip assunto${a === sel ? ' on' : ''}`, 'aria-pressed': a === sel ? 'true' : 'false', 'data-assunto': a.palavra,
            title: a.tipo === 'busca' ? `Produtos da loja com "${a.rot}" no nome` : a.tipo === 'mix' ? 'Chás que atendem as duas coisas que o cliente pediu' : a.tipo === 'ing' ? `Chás com ${a.rot} nos ingredientes (ficha do site da Tea Shop)` : `Chás marcados com "${a.rot}" no catálogo`, onclick: () => { sel = a; pintar(); } },
            rotAss(a), h('span', null, `${a.itens.length} ${a.tipo === 'busca' ? (a.itens.length === 1 ? 'produto' : 'produtos') : a.itens.length === 1 ? 'chá' : 'chás'}`))),
      ];
      function pintar(vazio) {
        quadro.classList.toggle('cv-est-novo', !!(recolhida && novo));
        quadro.classList.toggle('cv-est-min', !!recolhida);
        // CONV-LAYOUT-01: sem nada achado e sem busca aberta, o quadro some — o "📦 Estoque" da barra de ações abre a busca
        quadro.classList.toggle('cv-est-vazio', !temSug() && !buscando && !vazio);
        if (recolhida && temSug()) {
          // EST-CONV-05/11: fechada — uma linha só, para a conversa ficar à vista; "Abrir" mostra tudo
          const resumo = [...assuntos.map((a) => `${rotAss(a)} ${a.itens.length} ${a.itens.length === 1 ? 'chá' : 'chás'}`),
            ...lista.map((it) => `${curtoEst(it.desc)}${it.situacao === 'acabou' ? ' (acabou)' : ''}`)].join(' · ');
          linha.replaceChildren(...[
            novo ? h('span', { class: 'cv-est-selo', title: 'O painel achou produtos na mensagem do cliente e você ainda não abriu' }, 'NOVO') : null,
            h('b', null, '📦 No estoque'),
            h('span', { class: 'cv-est-resumo', title: resumo }, resumo + (respondida && !novo ? ' · respondido' : '')),
            h('button', { type: 'button', class: 'cv-est-chip mais cv-est-abrir', 'aria-expanded': 'false', title: 'Mostra o estoque do que o cliente perguntou', onclick: abrirSug }, '▾ Abrir'),
            fechar ? h('button', { type: 'button', class: 'cv-est-fechar', 'aria-label': 'Fechar esta consulta', title: 'Fecha até o cliente escrever de novo', onclick: fechar }, '✕') : null,
          ].filter(Boolean));
          det.hidden = true; inBusca.hidden = true;
          return;
        }
        linha.replaceChildren(...[
          lista.length || assuntos.length ? h('b', null, '📦 No estoque:') : null,
          ...(nomeInteiro ? [] : chipsAss()),
          ...lista.map((it) => h('button', { type: 'button', class: `cv-est-chip ${EST_COR[it.situacao]}${it === sel ? ' on' : ''}`, 'aria-pressed': it === sel ? 'true' : 'false', title: it.desc, onclick: () => { sel = it; pintar(); } },
            curtoEst(it.desc), h('span', null, sitEst(it)))),
          ...(nomeInteiro ? chipsAss() : []),
          h('button', { type: 'button', class: 'cv-est-chip mais', 'aria-expanded': buscando ? 'true' : 'false', onclick: () => { buscando = !buscando; inBusca.hidden = !buscando; pintar(); if (buscando) inBusca.focus(); } }, lista.length ? '🔎 outro' : '📦 Consultar o estoque'),
          // EST-CONV-11 (pedido do dono): minimizar como no Windows, "—" ao lado do ✕
          temSug() ? h('button', { type: 'button', class: 'cv-est-fechar cv-est-minimizar', 'aria-label': 'Minimizar', 'aria-expanded': 'true', title: 'Minimizar: recolhe numa linha só; "Abrir" mostra de novo', onclick: minimizar }, '—') : null,
          fechar && (lista.length || assuntos.length) ? h('button', { type: 'button', class: 'cv-est-fechar', 'aria-label': 'Fechar esta consulta', title: 'A consulta já passou: fecha até o cliente escrever de novo (some sozinha 2 dias depois da última mensagem dele)', onclick: fechar }, '✕') : null,
          TS.dica('O painel procura nas últimas mensagens do cliente o nome dos produtos da loja (aceita só uma parte do nome e erro de digitação: "paradize" acha o Rooibos Paradise) e mostra o que dá para vender: o saldo do AppNext menos o reservado para encomendas, com o chá a granel em kg e o envasado em unidade. Também acha pelo ingrediente ("chás com camomila", pela ficha do site) e pela funcionalidade ("para dormir" → Sono, como no catálogo): abre a lista dos chás para você marcar quais oferecer. O texto da conversa não sai da tela. Já passou? O ✕ fecha até o cliente escrever de novo; sozinha, some 2 dias depois da última mensagem dele.'),
        ].filter(Boolean));
        if (!sel) { det.hidden = !vazio; det.replaceChildren(vazio ? h('small', { class: 'muted' }, vazio) : ''); return; }
        det.hidden = false;
        if (sel.itens) { pintarAssunto(sel); return; }
        const it = sel;
        const bp = it.situacao !== 'acabou' && it.preco ? blocoPreco(it.tamanhos || [], true, gLivre(it)) : null;
        const bf = it.situacao !== 'acabou' ? blocoFicha(it) : null;
        det.replaceChildren(...[
          h('b', null, it.desc),
          h('small', { class: 'muted' }, [TS.grupoProd ? TS.grupoProd.texto(it.cod, it.desc, it.un === 'kg', it.grupo) : it.grupo, EST_TIPO[it.tipo]].filter(Boolean).join(' · ')),
          h('span', { class: 'badge ' + EST_COR[it.situacao] }, it.situacao === 'acabou' ? 'acabou' : `${it.situacao === 'pouco' ? 'pouco: ' : 'tem '}${qtdEst(it)}`),
          it.reservado > 0 ? h('small', { class: 'muted', title: 'Reservado para encomenda (orçamento aprovado): já descontado do que aparece.' }, `+ ${qtdEst(it, it.reservado)} reservado`) : null,
          it.preco ? h('span', null, precoEst(it.preco)) : null,
          bf ? bf.el : null,
          bp ? bp.el : null,
          h('span', { class: 'cv-est-acoes' }, it.situacao === 'acabou'
            ? h('button', { type: 'button', class: 'btn sm', title: 'Abre a Lista de espera com este cliente e este produto já escolhidos.', onclick: () => anotar(it) }, 'Anotar na lista de espera')
            : [h('button', { type: 'button', class: 'btn sm', title: 'Escreve a resposta na caixa abaixo (com o preço se "com preço" estiver marcado e o painel souber). Confira e toque em Enviar: nada sai sozinho.', onclick: () => responder(it, bp, bf) }, 'Responder "temos"'),
              btFoto(() => [it], bp, bf)]),
        ].filter(Boolean));
      }
      /** EST-CONV-02: os chás do ingrediente ou da funcionalidade, com o estoque; a pessoa marca quais oferecer */
      const ORDEM = { tem: 0, pouco: 1, acabou: 2 };
      const PARA = { sono: 'o sono', relaxar: 'relaxar', digestao: 'a digestão', energia: 'dar energia', foco: 'o foco', imunidade: 'a imunidade', 'sem cafeina': 'quem não quer cafeína' };
      function pintarAssunto(a) {
        const ord = (x, y) => ORDEM[x.situacao] - ORDEM[y.situacao] || (y.un === x.un ? y.qtd - x.qtd : 0) || x.desc.localeCompare(y.desc);
        const itens = [...a.itens].sort(ord);
        if (!jaMarcou.has(a.palavra)) {
          jaMarcou.add(a.palavra);
          if (a.tipo !== 'busca') for (const x of itens.filter((y) => y.situacao !== 'acabou').slice(0, 2)) escolhidos.set(x.cod, x); // a busca: a pessoa escolhe
        }
        const nomeIt = (x) => x.nome || nomeBonito(x.desc);
        const total = h('small', { class: 'muted' });
        const conta = () => { total.textContent = `${escolhidos.size} ${escolhidos.size === 1 ? 'escolhido' : 'escolhidos'} · o que acabou não dá para marcar`; };
        const linhaIt = (x) => {
          const cx = h('input', { type: 'checkbox', checked: escolhidos.has(x.cod) || null, disabled: x.situacao === 'acabou' || null, 'aria-label': `Oferecer ${nomeIt(x)}` });
          cx.addEventListener('change', () => { if (cx.checked) escolhidos.set(x.cod, x); else escolhidos.delete(x.cod); conta(); });
          // EST-CONV-15: quem não tem foto no site fica marcado antes de mandar (vai como texto na caixa de resposta)
          const semF = h('span', { class: 'badge cinza cv-est-semfoto', hidden: true, title: 'Sem foto no site da Tea Shop: no "Enviar com foto" vai como texto na caixa de resposta.' }, 'sem foto');
          if (TS.foto) TS.foto.carregar().then(() => { semF.hidden = !!fotoDoCha(x); });
          return h('label', { class: 'cv-est-it', 'data-cod': x.cod }, cx,
            h('span', { class: 'cv-est-it-n' }, h('b', null, nomeIt(x), ' ', semF), h('small', { class: 'muted' }, [TS.grupoProd ? TS.grupoProd.texto(x.cod, x.desc, x.un === 'kg', x.grupo) : x.grupo, EST_TIPO[x.tipo]].filter(Boolean).join(' · '))),
            h('span', { class: 'badge ' + EST_COR[x.situacao] }, x.situacao === 'acabou' ? 'acabou' : `${x.situacao === 'pouco' ? 'pouco: ' : 'tem '}${qtdEst(x)}`),
            h('span', { class: 'cv-est-it-p', title: x.preco && x.preco.daVenda ? 'Sem preço na tabela do AppNext: o da última venda.' : undefined }, x.preco ? precoEst(x.preco) : h('small', { class: 'muted' }, 'sem preço')));
        };
        // EST-CONV-13: os marcados em outra busca ou assunto ficam em cima, ainda marcados
        const deFora = [...escolhidos.values()].filter((x) => !itens.some((y) => y.cod === x.cod));
        const MAX = 40; // EST-CONV-14: a lista rola (não esconde os parecidos)
        const caixa = h('div', { class: 'cv-est-its' }, ...[
          deFora.length ? h('small', { class: 'cv-est-sec' }, `Marcados antes (${deFora.length})`) : null, ...deFora.map(linhaIt),
          deFora.length ? h('small', { class: 'cv-est-sec' }, a.tipo === 'busca' ? `Achados para "${a.rot}" (${itens.length})` : `Desta lista (${itens.length})`) : null,
          ...itens.slice(0, MAX).map(linhaIt)].filter(Boolean));
        const mais = itens.length > MAX ? h('button', { type: 'button', class: 'link-btn', onclick: () => { caixa.append(...itens.slice(MAX).map(linhaIt)); mais.remove(); } }, `Mostrar todos (${itens.length})`) : null;
        const marcadosAgora = () => [...escolhidos.values()].sort(ord);
        const responderVarios = () => {
          const esc = marcadosAgora();
          if (!esc.length) { TS.avisar('Marque pelo menos um chá para oferecer.'); return; }
          const ta = colConv.querySelector('.cv-resp-txt');
          if (!ta) { TS.avisar('Responda pelo WhatsApp da loja: a resposta por aqui não está disponível nesta conversa.'); return; }
          const fala = (p) => (p.tipo === 'ing' ? `com ${p.rot}` : `para ${PARA[p.palavra] || p.rot.toLowerCase()}`);
          // marcou de outra busca ou é a busca: o cabeçalho não fala de um ingrediente só
          const soDaqui = a.tipo !== 'busca' && esc.every((x) => itens.some((y) => y.cod === x.cod));
          const cab = soDaqui ? `Temos sim! ${(a.partes || [a]).map(fala).join(', ').replace(/^./, (c) => c.toUpperCase())}:` : 'Temos sim! Separei estas opções:';
          const preco = bp.comPreco(), tams = bp.tams();
          const txt = [cab, ...esc.flatMap((x) => { const p = preco ? precoResp(x, tams) : ''; return [`• ${negrito(nomeIt(x))}${p ? ` — ${p}` : ''}`, ...(bf ? bf.partes(x).map((l) => `   ${l}`) : [])]; }), 'Qual prefere? Posso separar 😊'].join('\n');
          ta.value = ta.value.trim() ? `${ta.value.trim()}\n${txt}` : txt;
          st.rascunho[chave] = ta.value;
          ta.rows = Math.min(10, ta.value.split('\n').length + 1);
          sel = null; pintar(); // pronto: o quadro fecha e a conversa volta a ter espaço
          ta.focus();
        };
        conta();
        const todosIts = [...itens, ...deFora];
        // os tamanhos que algum chá da lista tem na tabela de preços
        const gs = [...new Set(todosIts.flatMap((x) => (x.tamanhos || []).map((p) => p.g)))].sort((x, y) => x - y);
        const bp = blocoPreco(gs.map((g) => ({ g })), false, Math.max(0, ...todosIts.filter((x) => x.situacao !== 'acabou').map(gLivre)));
        const bf = blocoFicha(todosIts.filter((x) => x.situacao !== 'acabou')); // EST-CONV-08: a ficha também na lista (vale para cada marcado)
        const titulo = a.tipo === 'busca' ? `Produtos com "${a.rot}"` : a.tipo === 'mix' ? `Chás ${a.partes.map((p) => (p.tipo === 'ing' ? `com ${p.rot}` : `para "${p.rot}"`)).join(' e ')}` : a.tipo === 'ing' ? `Chás com ${a.rot}` : `Chás para "${a.rot}"`;
        det.replaceChildren(h('div', { class: 'cv-est-ass' },
          h('div', null, h('b', null, titulo), ' ',
            h('small', { class: 'muted' }, `${a.tipo === 'busca' ? 'pela busca' : a.tipo === 'mix' ? 'atendem as duas coisas' : a.tipo === 'ing' ? 'pelos ingredientes do site' : 'pelas funcionalidades do catálogo'} · marque os que quer oferecer`)),
          caixa, mais, bf ? bf.el : null, bp.el,
          h('div', { class: 'cv-est-pe' }, total,
            h('button', { type: 'button', class: 'btn sm', title: 'Escreve a lista dos marcados na caixa abaixo (com o preço se "com preço" estiver marcado). Confira e toque em Enviar: nada sai sozinho.', onclick: responderVarios }, 'Responder com os escolhidos'),
            btFoto(marcadosAgora, bp, bf))));
      }
      /** EST-CONV-12 (pedido do dono, 15/12/2026): "📷 Enviar com foto" — uma foto por chá, com a descrição na legenda */
      function btFoto(quais, bp, bf) {
        return h('button', { type: 'button', class: 'btn primary sm cv-est-foto', title: 'Manda pelo WhatsApp da loja uma foto de cada chá marcado (a do site da Tea Shop), com o nome, o preço (se "com preço" estiver marcado) e as partes da ficha escolhidas na legenda. Você confere antes; sem foto no site, o chá vai para a caixa de resposta.',
          onclick: async () => {
            const esc = quais().filter((x) => x.situacao !== 'acabou');
            if (!esc.length) { TS.avisar('Marque pelo menos um chá para mandar.'); return; }
            if (await enviarChasComFoto(chave, cliente, esc, bp, bf)) { sel = null; pintar(); }
          } }, '📷 Enviar com foto');
      }
      pintar();
      quadro.append(linha, inBusca, det);
      return quadro;
    }

    // ---------- vínculo da conversa com o cliente (o cliente trocou de número: decisão do dono) ----------
    /** "Vincular a um cliente" (sem cadastro), "Outro cliente?" (bate com alguém) ou "Desfazer vínculo" (trocado pelo painel) */
    function botaoVinculo(chave, cliente) {
      if (!/^\d{12,13}$/.test(chave) || !TS.cliApi || !TS.cliApi.aplicarCelular || !comClientes()) return null; // sem o telefone (lid) ou sem ver Clientes (CONV-PERF-01): não liga
      if (cliente && cliente.celVinc && TS.cliApi.mesmoTel(cliente.celular, chave)) {
        return h('button', { type: 'button', class: 'btn ghost-danger', title: 'Volta a usar o celular do FIXE para este cliente (Hoje, campanhas e robô). Esta conversa fica sem cliente.', onclick: () => desfazerVinculo(chave, cliente) }, 'Desfazer vínculo');
      }
      return h('button', { type: 'button', class: cliente ? 'btn' : 'btn primary', title: 'O cliente trocou de número? Ligue esta conversa ao cadastro dele: este número passa a ser o celular dele no painel (Hoje, campanhas e robô). O FIXE não muda.',
        onclick: () => escolherCliente(chave, cliente) }, cliente ? 'É outro cliente?' : 'Vincular a um cliente');
    }
    /** janela de busca: nome ou CPF entre os clientes que a tela já tem */
    function escolherCliente(chave, atual) {
      const todos = (TS.cliApi.universo ? TS.cliApi.universo() : (TS.cli && TS.cli.lista) || []).filter((c) => c && c.cpf);
      const fundo = h('div', { class: 'cp-modal-bg' });
      const fechar = () => fundo.remove();
      const busca = h('input', { class: 'f-input', type: 'search', placeholder: 'Nome ou CPF do cliente', 'aria-label': 'Buscar cliente', autocomplete: 'off' });
      const res = h('ul', { class: 'cv-vinc-lista', role: 'list' });
      const pintar = () => {
        const q = TS.norm(busca.value.trim()), qd = soDig(busca.value);
        if (q.length < 2 && qd.length < 3) { res.replaceChildren(h('li', { class: 'muted cv-vinc-dica' }, 'Digite pelo menos 2 letras do nome ou 3 números do CPF.')); return; }
        const achou = todos.filter((c) => (q.length >= 2 && TS.norm(c.nome || '').includes(q)) || (qd.length >= 3 && String(c.cpf).includes(qd))).slice(0, 12);
        res.replaceChildren(...(achou.length ? achou.map((c) => h('li', null, h('button', { type: 'button', class: 'cv-vinc-item', onclick: () => { fechar(); confirmarVinculo(chave, c); } },
          h('b', null, c.nome || 'Cliente sem nome'), h('small', { class: 'muted' }, `CPF ${String(c.cpf).slice(0, 3)}.***.***-${String(c.cpf).slice(-2)}`, c.celular ? ` · celular ${foneTxt(foneDe(c) || soDig(c.celular))}` : ' · sem celular')))) : [h('li', { class: 'muted cv-vinc-dica' }, 'Nenhum cliente com esse nome ou CPF.')]));
      };
      busca.addEventListener('input', TS.debounce ? TS.debounce(pintar, 200) : pintar);
      fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
      fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') fechar(); });
      fundo.append(h('div', { class: 'card cp-copiar ts-perg cv-vinc', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Vincular a um cliente' },
        h('h3', null, 'De quem é este número?'),
        h('p', { class: 'muted' }, `${foneTxt(chave)}. Escolha o cliente: este número passa a ser o celular dele no painel.`, atual ? ` Hoje ele bate com ${atual.nome || 'outro cliente'}.` : ''),
        busca, res,
        h('div', { class: 'ts-perg-acoes' }, h('button', { type: 'button', class: 'btn', onclick: fechar }, 'Cancelar'))));
      document.body.append(fundo);
      pintar();
      busca.focus();
    }
    /** depois de vincular/desfazer: a lista e a conversa aberta mostram o cliente certo (sem perder a posição da leitura) */
    function refazerConversa(chave) {
      const v = colConv.querySelector('.cv-msgs');
      if (v) v.dataset.n = '-1'; // força redesenhar a conversa aberta
      pintarItens();
      abrir(chave, false);
    }
    async function confirmarVinculo(chave, c) {
      const fixe = c.celVinc ? c.celFixe : c.celular;
      const ok = await TS.janelaConfirmar('Trocar o celular do cliente?', [
        h('p', null, 'O celular de ', h('b', null, c.nome || 'este cliente'), ' passa a ser ', h('b', null, foneTxt(chave)), ' no painel (Hoje, campanhas e robô).'),
        fixe ? h('p', null, `O número do FIXE, ${foneTxt(foneDe({ celular: fixe }) || soDig(fixe))}, deixa de ser usado. O FIXE não muda.`) : h('p', null, 'No FIXE ele está sem celular. O FIXE não muda.'),
        h('p', { class: 'muted' }, 'Se outro cliente tiver este mesmo número, ele fica sem celular no painel. Dá para desfazer aqui na conversa.'),
      ], 'Trocar o celular');
      if (!ok) return;
      try {
        const r = await api('POST', 'clientes/celular', { loja, cpf: c.cpf, cel: chave });
        TS.cliApi.aplicarCelular(c.cpf, r.vinculo);
        refazerConversa(chave);
      } catch (e) { TS.avisarErro(e); }
    }
    /** nome nas mensagens (decisão do dono, 23/11/2026): o cadastro é de uma pessoa (a esposa) e o WhatsApp de outra (o marido) */
    function botaoNome(chave, cliente) {
      if (!cliente || !cliente.celVinc || !comClientes() || !TS.cliApi.mesmoTel(cliente.celular, chave) || !TS.cliApi.nomearCelular) return null;
      const nm = cliente.celVinc.nome || '';
      return h('button', { type: 'button', class: 'btn cv-nome-msg', title: 'O WhatsApp é de outra pessoa (ex.: o cadastro está no nome da esposa e quem usa o número é o marido)? Escreva como chamar quem usa este número: {nome} das mensagens sai com ele, e o aniversário (que é da pessoa do cadastro) não entra no Hoje, nas campanhas nem no robô. O cadastro do FIXE não muda.',
        onclick: () => nomearVinculo(chave, cliente) }, nm ? `Mensagens para: ${nm}` : 'Nome nas mensagens');
    }
    async function nomearVinculo(chave, c) {
      const v = await TS.perguntar('Como chamar quem usa este WhatsApp?', { valor: (c.celVinc && c.celVinc.nome) || '', max: 40, rotulo: 'Nome nas mensagens', dica: 'Ex.: Paulo (deixe vazio para usar o nome do cadastro)' });
      if (v == null) return;
      try {
        const r = await api('POST', 'clientes/celular/nome', { loja, cpf: c.cpf, nome: v });
        TS.cliApi.nomearCelular(c.cpf, r.nome || '');
        refazerConversa(chave);
      } catch (e) { TS.avisarErro(e); }
    }
    async function desfazerVinculo(chave, c) {
      const ok = await TS.janelaConfirmar('Desfazer o vínculo?', [
        h('p', null, h('b', null, c.nome || 'O cliente'), ' volta a usar o celular do FIXE', c.celFixe ? `, ${foneTxt(foneDe({ celular: c.celFixe }) || soDig(c.celFixe))},` : '', ' no painel. Esta conversa fica sem cliente.'),
      ], 'Desfazer');
      if (!ok) return;
      try {
        await api('POST', 'clientes/celular/desfazer', { loja, cpf: c.cpf });
        TS.cliApi.aplicarCelular(c.cpf, null);
        refazerConversa(chave);
      } catch (e) { TS.avisarErro(e); }
    }

    setTimeout(carregar, 0); // depois que a tela entra na página (o roteador anexa a raiz em seguida)
    // voltou para a página (desbloqueou o celular, trocou de aplicativo e voltou): atualiza na hora
    const aoVoltar = () => { if (!corpo.isConnected) { document.removeEventListener('visibilitychange', aoVoltar); return; } if (!document.hidden) carregar(); };
    document.addEventListener('visibilitychange', aoVoltar);
  };
})();
