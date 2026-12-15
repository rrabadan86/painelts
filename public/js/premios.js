/* Clientes → Prêmios da fidelidade (PREMIO-01…, decisão do dono, 14/12/2026): o que dá para resgatar com os pontos e quantos
   pontos custa cada prêmio. Uma lista da REDE (só o administrador muda, quando o sistema da franquia muda); todos os perfis
   consultam, sem custo nem margem, com a situação do estoque da loja (tem / pouco / acabou).
   TS.premios também serve a conversa do WhatsApp: "🎁 O que dá para resgatar" na ficha escreve a resposta na caixa. */
(function () {
  const { h, fmt, state } = TS;

  async function api(met, url, corpo, bruto) {
    let r;
    for (let t = 0; ; t++) {
      try {
        r = await fetch(TS.api(url), { method: met, credentials: 'same-origin',
          headers: { 'Content-Type': bruto ? 'application/octet-stream' : 'application/json', 'X-Painel': '1' },
          body: bruto || (corpo ? JSON.stringify(corpo) : undefined) });
        break;
      } catch (e) {
        if (!(TS.erroDeRede && TS.erroDeRede(e))) throw e;
        if (t || met !== 'GET') throw new Error('Sem conexão com o painel agora. Tente de novo em instantes.');
        await TS.esperarVisivel();
      }
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Não deu certo.');
    return j;
  }

  // ---------- a conta (uma só, para a tela e para a conversa) ----------
  const cache = { loja: null, t: 0, d: null };
  async function carregar(loja, forcar) {
    if (!forcar && cache.loja === loja && cache.d && Date.now() - cache.t < 120e3) return cache.d;
    const d = await api('GET', `premios?loja=${encodeURIComponent(loja)}`);
    // na apresentação a lista mudada fica só nesta aba (nada é gravado)
    if (TS.demo && demoLista) d.itens = demoMesclar(d.itens);
    Object.assign(cache, { loja, t: Date.now(), d });
    return d;
  }
  const esquecer = () => { cache.d = null; };
  /** 'cha' (chá a granel, sachê, envasado de chá) ou 'acessorio' (o resto: mugs, bules, alimentação…) */
  const CHA_GRUPO = /CH[AÁ]|ROOIBOS|INFUS|SACH|MATE|TISANA|BLEND|OOLONG|PU-?ERH/i;
  const tipoDe = (it) => (it.pacote || it.un === 'kg' || it.nome || CHA_GRUPO.test(it.grupo || '') ? 'cha' : 'acessorio');
  const TIPOS = [['Todos', ''], ['Chás', 'cha', 'Chás a granel (o pacote do prêmio), sachês e envasados'], ['Acessórios e outros', 'acessorio', 'Mugs, bules, infusores, medidas, alimentação…']];
  const funcsDe = (itens) => [...new Set(itens.flatMap((x) => x.funcs || []))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  /** filtro: { pontos (saldo do cliente), tipo, func, ing, comEstoque, busca } */
  function filtrar(itens, f = {}) {
    const ing = f.ing ? TS.norm(f.ing) : '', busca = f.busca ? TS.norm(f.busca) : '';
    const pts = Number(f.pontos);
    return itens.filter((x) => (!(pts > 0) || x.pontos <= pts)
      && (!f.tipo || tipoDe(x) === f.tipo)
      && (!f.func || (x.funcs || []).includes(f.func))
      && (!ing || TS.norm(x.ing || '').includes(ing))
      && (!f.comEstoque || x.situacao !== 'acabou')
      && (!busca || TS.norm(`${x.nomeCurto} ${x.grupo || ''} ${x.cod}`).includes(busca)));
  }
  const SIT = { tem: ['tem', 'ok'], pouco: ['pouco', 'warn'], acabou: ['acabou', 'erro'] };
  const badgeSit = (it) => (it.semEstoque
    ? h('span', { class: 'badge cinza', title: 'Este código não está no estoque da loja (o painel não achou o produto no AppNext).' }, 'fora do estoque')
    : h('span', { class: 'badge ' + SIT[it.situacao][1], title: it.pacote ? `Chá a granel: tem quando o saldo livre dá pelo menos um pacote de ${it.pacote} g.` : 'Saldo livre do AppNext (menos o reservado para encomendas).' }, SIT[it.situacao][0]));
  const pts = (n) => `${fmt.int(n)} ${n === 1 ? 'ponto' : 'pontos'}`;
  /** a resposta da conversa: "Com os seus N pontos você pode resgatar: • Nome — X pontos" */
  // PREMIO-09 (pedido do dono, 14/12/2026): os ingredientes do chá (ficha do site) podem ir junto, na lista e na legenda da foto
  const ingDe = (x) => String(x.ing || '').replace(/\*/g, '').trim();
  function textoResposta(escolhidos, saldo, comIng = false) {
    const cab = saldo > 0 ? `Com os seus ${pts(saldo)} você pode resgatar:` : 'Estes são alguns prêmios do nosso programa de fidelidade:';
    return [cab, ...escolhidos.map((x) => `• *${String(x.nomeCurto).replace(/\*/g, '')}* — ${pts(x.pontos)}${comIng && ingDe(x) ? `\n   _Ingredientes:_ ${ingDe(x)}` : ''}`), 'Quer que eu separe algum? 😊'].join('\n');
  }
  const ING_KEY = 'ts-pr-ing';
  const ingGuardado = () => { try { return localStorage.getItem(ING_KEY) !== '0'; } catch { return true; } };

  /**
   * PREMIO-10 (pedido do dono, 15/12/2026): o que o cliente já comprou de cada prêmio, no histórico inteiro das vendas.
   * O pacote do chá conta o chá a granel de onde sai em qualquer tamanho (código do chá, do pacote ou o nome), em gramas;
   * o acessório conta o próprio item, em unidades. Resgate da fidelidade (o código do prêmio ou linha sem valor) não conta.
   * → Map(prêmio → { q, vezes, ultima }) — só quantidade e data, nunca valor.
   */
  function comprasPorPremio(itens, cupons, db = TS.db) {
    const r = new Map();
    if (!db || !db.D || !Array.isArray(cupons) || !cupons.length) return r;
    const premCods = new Set(itens.map((x) => String(x.cod)));
    const porCod = new Map(), porGranel = new Map(), porNome = new Map();
    const pos = (m, k, x) => { if (k) (m.get(k) || m.set(k, []).get(k)).push(x); };
    // nome sem o tamanho do pacote ("Apple Temptation 50G" = "Apple Temptation"), para vendas sem código
    const semTam = (t) => TS.norm(String(t || '')).replace(/\s*\b\d+([.,]\d+)?\s*(g|gr|kg)\b.*$/, '').trim();
    const porNomeAc = new Map();
    for (const x of itens) {
      if (x.pacote) { pos(porGranel, String(x.codEst || ''), x); pos(porNome, semTam(x.descEst), x); }
      else { pos(porCod, String(x.codEst || x.cod), x); pos(porNomeAc, TS.norm(x.descEst || ''), x); }
    }
    const codDe = (i) => (db.D.cod && db.cod ? String(db.D.cod[db.cod[i]] ?? '').trim() : '');
    const descDe = (i) => String((db.D.descricao && db.D.descricao[db.desc[i]]) || (db.D.produto && db.D.produto[db.prod[i]]) || '');
    const dias = new Map();
    for (const k of cupons) {
      for (const i of k.itens || []) {
        if (!((db.vt[i] || 0) > 0)) continue;                 // resgate sai sem valor
        const c = codDe(i);
        if (c && premCods.has(c)) continue;                  // o código do prêmio é o do resgate
        const granel = (db.cha && db.cha[i] > 0) ? (porGranel.get(c) || porGranel.get(c.slice(0, -1)) || porGranel.get(c.slice(0, -2)) || porNome.get(semTam(descDe(i)))) : null;
        const xs = granel || (c ? porCod.get(c) : porNomeAc.get(TS.norm(descDe(i))));
        if (!xs) continue;
        for (const x of xs) {
          const q = x.pacote ? db.cha[i] * 1000 : (db.qtd[i] || 0);
          if (!(q > 0)) continue;
          const e = r.get(x) || { q: 0, vezes: 0, ultima: 0 };
          e.q += q; if (k.day > e.ultima) e.ultima = k.day;
          const d = dias.get(x) || dias.set(x, new Set()).get(x); d.add(k.day); e.vezes = d.size;
          r.set(x, e);
        }
      }
    }
    return r;
  }
  /** ordem da parte ⭐: mais comprado primeiro (g ou un.); empate → comprado mais recentemente */
  const ordemFav = (fav) => (a, b) => fav.get(b).q - fav.get(a).q || fav.get(b).ultima - fav.get(a).ultima || String(a.nomeCurto).localeCompare(String(b.nomeCurto), 'pt-BR');
  const qtdFav = (x, e) => (x.pacote ? (e.q >= 1000 ? `${(e.q / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kg` : `${fmt.int(Math.round(e.q))} g`) : `${fmt.int(e.q)} un.`);
  const linhaFav = (x, e) => {
    const nome = x.pacote ? ` de ${String(x.nomeCurto).replace(/\s*\d+\s*g$/i, '')}` : '';
    return `comprou ${qtdFav(x, e)}${nome} em ${e.vezes} ${e.vezes === 1 ? 'vez' : 'vezes'} · última ${fmt.date(TS.dayToIso(e.ultima))}`;
  };

  /** filtros + lista para marcar (a conversa usa); devolve { el, escolhidos(), saldo() } */
  function seletor(itens, { saldo = 0, fav = new Map() } = {}) {
    const f = { pontos: saldo || '', tipo: '', func: '', ing: '', comEstoque: true };
    const marc = new Set();
    // PREMIO-10: o mais comprado vem marcado (se o cliente pode levar hoje)
    const prim = filtrar(itens, f).filter((x) => fav.has(x) && x.situacao !== 'acabou').sort(ordemFav(fav))[0];
    if (prim) marc.add(prim);
    const inPts = h('input', { class: 'f-input pr-pts', type: 'number', min: 0, max: 99999, value: f.pontos, inputmode: 'numeric', 'aria-label': 'Pontos do cliente' });
    const funcs = funcsDe(itens);
    const selFunc = funcs.length ? h('select', { class: 'f-input', 'aria-label': 'Funcionalidade' }, h('option', { value: '' }, 'Qualquer funcionalidade'), ...funcs.map((x) => h('option', { value: x }, x))) : null;
    const inIng = h('input', { class: 'f-input', type: 'search', placeholder: 'Ingrediente (ex.: hibisco)', 'aria-label': 'Ingrediente' });
    const cbEst = h('input', { type: 'checkbox', checked: true });
    const lista = h('div', { class: 'pr-lista' }), conta = h('small', { class: 'muted' });
    const pintar = () => {
      const r = filtrar(itens, f);
      for (const x of [...marc]) if (!r.includes(x)) marc.delete(x);
      conta.textContent = `${fmt.int(r.length)} ${r.length === 1 ? 'prêmio' : 'prêmios'}${Number(f.pontos) > 0 ? ` até ${pts(Number(f.pontos))}` : ''} · ${fmt.int(marc.size)} ${marc.size === 1 ? 'marcado' : 'marcados'}`;
      const linha = (x) => {
        const cb = h('input', { type: 'checkbox', checked: marc.has(x) || null, disabled: x.situacao === 'acabou' || null });
        cb.addEventListener('change', () => { if (cb.checked) marc.add(x); else marc.delete(x); pintar(); });
        const e = fav.get(x);
        return h('label', { class: 'pr-it' + (x.situacao === 'acabou' ? ' pr-acabou' : '') + (e ? ' pr-fav' : '') }, cb,
          h('span', { class: 'pr-it-n' }, h('b', null, x.nomeCurto),
            e ? h('small', { class: 'pr-fav-l', title: 'Somado de todas as compras do cliente (o chá em qualquer tamanho; os resgates da fidelidade não contam).' }, linhaFav(x, e))
              : (x.funcs || []).length ? h('small', { class: 'muted' }, x.funcs.join(' · ')) : null),
          h('span', { class: 'pr-it-p' }, pts(x.pontos)), badgeSit(x));
      };
      const favs = r.filter((x) => fav.has(x)).sort(ordemFav(fav));
      const outros = r.filter((x) => !fav.has(x));
      lista.replaceChildren(...(!r.length ? [TS.empty('Nenhum prêmio com estes filtros.')]
        : favs.length ? [h('div', { class: 'pr-sec pr-sec-fav' }, '⭐ Os que o cliente mais compra', TS.dica('Prêmios que o cliente já comprou (histórico inteiro), do mais comprado para o menos; no empate, o comprado mais recentemente. O chá conta em qualquer tamanho; os resgates da fidelidade não contam.')),
          ...favs.map(linha), outros.length ? h('div', { class: 'pr-sec' }, 'Os outros prêmios') : null, ...outros.map(linha)].filter(Boolean)
          : r.map(linha)));
    };
    inPts.addEventListener('input', TS.debounce(() => { f.pontos = inPts.value; pintar(); }, 200));
    if (selFunc) selFunc.addEventListener('change', () => { f.func = selFunc.value; pintar(); });
    inIng.addEventListener('input', TS.debounce(() => { f.ing = inIng.value; pintar(); }, 200));
    cbEst.addEventListener('change', () => { f.comEstoque = cbEst.checked; pintar(); });
    const tipo = TS.seg(TIPOS, '', (v) => { f.tipo = v; pintar(); });
    pintar();
    const el = h('div', { class: 'pr-sel' },
      h('div', { class: 'pr-filtros' },
        h('label', { class: 'pr-f-pts' }, h('span', { class: 'f-label' }, 'Pontos do cliente', TS.dica('Mostra só os prêmios que custam até estes pontos. Vem com o saldo da fidelidade do cliente; dá para mudar.')), inPts),
        tipo, selFunc, inIng, h('label', { class: 'pr-f-est', title: 'Esconde o que acabou na loja (o cliente não leva hoje).' }, cbEst, ' só com estoque')),
      conta, lista);
    return { el, escolhidos: () => { f.pontos = inPts.value; return filtrar(itens, f).filter((x) => marc.has(x)); }, saldo: () => Number(inPts.value) || 0 };
  }

  /** janela da conversa: escolhe os prêmios e devolve o texto (ou null se cancelou). Nada é enviado. */
  /** PREMIO-05/08: a foto do prêmio no site da Tea Shop (acessório e pacote do chá) → endereço ou null */
  function fotoDe(x) {
    if (!TS.foto) return null;
    // PREMIO-08: o pacote do chá procura a foto pelo código do pacote (o SKU do site), depois pelo chá a granel de onde
    // sai (codEst, a mesma do Pedido) e pelos nomes; o acessório, pelo código do estoque
    const tent = x.pacote ? [[x.cod, x.nomeCurto], [x.codEst, x.descEst], [null, x.desc]] : [[x.codEst || x.cod, x.descEst || x.nomeCurto]];
    let f = null;
    for (const [c, n] of tent) { f = TS.foto.de(c, n); if (f && f.imgs && f.imgs[0]) break; }
    return f && f.imgs && f.imgs[0] ? f.imgs[0] : null;
  }
  /** legenda de cada foto (decisão do dono, 14/12/2026: "só nome e pontos") */
  const legendaDe = (x, comIng = false) => `${x.nomeCurto} — ${pts(x.pontos)}${comIng && ingDe(x) ? `\n*Ingredientes:* ${ingDe(x)}` : ''}`.slice(0, 1000);

  /**
   * Janela da conversa: marca os prêmios e devolve { texto } (escrever na resposta) ou, com `comFoto`, também
   * { fotos: [{ url, legenda, nome }], texto } (PREMIO-05: uma foto por prêmio com foto; os sem foto vão no texto).
   * Nada sai daqui: quem envia é a conversa, depois da confirmação.
   */
  async function escolherParaResposta(loja, saldo, { comFoto = false, cpf = null } = {}) {
    let d;
    if (comFoto && TS.foto) await TS.foto.carregar();
    try { d = await carregar(loja); } catch (e) { TS.avisar(e.message, { erro: true, titulo: 'Prêmios da fidelidade' }); return null; }
    const itens = d.itens.filter((x) => x.ativo !== false);
    if (!itens.length) { TS.avisar('A lista de prêmios ainda não foi cadastrada. Quem cadastra é o administrador, em Clientes → Prêmios.'); return null; }
    return new Promise((resolver) => {
      const fundo = h('div', { class: 'cp-modal-bg ts-aviso-bg' });
      let feito = false;
      const sair = (v) => { if (feito) return; feito = true; fundo.remove(); resolver(v); };
      // PREMIO-10: só quem recebe o histórico de compras do cliente (TS.cli) vê a parte ⭐; a vendedora não recebe
      const cli = cpf && TS.cli && TS.cli.porCPF ? TS.cli.porCPF.get(cpf) : null;
      const fav = cli ? comprasPorPremio(itens, cli.cupons) : new Map();
      const s = seletor(itens, { saldo, fav });
      const erro = h('small', { class: 'neg', role: 'alert', hidden: true });
      const cbIng = h('input', { type: 'checkbox', checked: ingGuardado() || null, class: 'pr-ing-cb' });
      cbIng.addEventListener('change', () => { try { localStorage.setItem(ING_KEY, cbIng.checked ? '1' : '0'); } catch { /* vale só agora */ } });
      const ok = () => {
        const esc = s.escolhidos();
        if (!esc.length) { erro.textContent = 'Marque pelo menos um prêmio.'; erro.hidden = false; return; }
        sair({ texto: textoResposta(esc, s.saldo(), cbIng.checked) });
      };
      const comFotos = () => {
        const esc = s.escolhidos();
        if (!esc.length) { erro.textContent = 'Marque pelo menos um prêmio.'; erro.hidden = false; return; }
        const fotos = [], sem = [];
        for (const x of esc) { const url = fotoDe(x); if (url) fotos.push({ url, legenda: legendaDe(x, cbIng.checked), nome: x.nomeCurto }); else sem.push(x); }
        if (!fotos.length) { erro.textContent = 'Nenhum dos marcados tem foto no site da Tea Shop: use "Escrever na resposta".'; erro.hidden = false; return; }
        sair({ fotos, texto: sem.length ? textoResposta(sem, s.saldo(), cbIng.checked) : 'Quer que eu separe algum? 😊', sem: sem.map((x) => x.nomeCurto) });
      };
      fundo.addEventListener('click', (e) => { if (e.target === fundo) sair(null); });
      fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') sair(null); });
      fundo.append(h('div', { class: 'card cp-copiar ts-perg pr-janela', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'O que dá para resgatar' },
        h('h3', null, '🎁 O que dá para resgatar'),
        h('div', { class: 'muted' }, comFoto ? 'Marque os prêmios que quer oferecer. "Escrever na resposta" põe a lista na caixa; "📷 Enviar com foto" manda uma foto de cada prêmio com o nome e os pontos (pede confirmação antes).' : 'Marque os prêmios que quer oferecer: a lista vai para a caixa de resposta com o nome e os pontos. Confira e toque em Enviar (nada sai sozinho).'),
        s.el,
        h('label', { class: 'pr-com-ing', title: 'Põe os ingredientes de cada chá (da ficha do site da Tea Shop) na lista e na legenda da foto. A escolha fica guardada neste navegador.' }, cbIng, h('span', null, 'com os ingredientes dos chás')),
        erro,
        h('div', { class: 'ts-perg-acoes' },
          h('button', { type: 'button', class: 'btn', onclick: () => sair(null) }, 'Cancelar'),
          comFoto ? h('button', { type: 'button', class: 'btn pr-com-foto', title: 'Uma foto de cada prêmio marcado, com o nome e os pontos na legenda. O chá usa a foto do chá a granel; o que não tem foto no site vai na caixa de resposta.', onclick: comFotos }, '📷 Enviar com foto') : null,
          h('button', { type: 'button', class: 'btn primary', onclick: ok }, 'Escrever na resposta'))));
      new MutationObserver((_, ob) => { if (!fundo.isConnected) { ob.disconnect(); if (!feito) { feito = true; resolver(null); } } }).observe(document.body, { childList: true });
      document.body.append(fundo);
    });
  }

  // ---------- apresentação: a lista mudada fica só na memória desta aba ----------
  let demoLista = null; // [{ cod, desc, pontos, ativo }] depois de salvar na apresentação
  function demoMesclar(itens) {
    const por = new Map(itens.map((x) => [x.cod, x]));
    return demoLista.map((p) => ({ ...(por.get(p.cod) || { situacao: 'acabou', qtd: 0, un: 'un', grupo: '', semEstoque: true }), cod: p.cod, desc: p.desc, nomeCurto: String(p.desc).replace(/\s*-\s*Fidelidade\s*$/i, '').trim(), pontos: p.pontos, ativo: p.ativo !== false }))
      .sort((a, b) => a.pontos - b.pontos || a.nomeCurto.localeCompare(b.nomeCurto, 'pt-BR'));
  }

  // ---------- a tela ----------
  TS.pages.premios = function (root) {
    if (TS.subGrupo) root.append(TS.subGrupo('premios'));
    root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', { class: 'page-title' }, 'Prêmios da fidelidade'),
      h('div', { class: 'page-sub' }, 'O que o cliente pode resgatar com os pontos e quantos pontos custa cada prêmio. Digite os pontos do cliente para ver o que dá.'))));
    if (!state.loja || state.loja === 'todas') { root.append(h('div', { class: 'notice' }, 'A lista é a mesma para todas as lojas, mas o estoque é de cada uma: escolha uma loja no seletor do topo.')); return; }
    const corpo = h('div', null, h('div', { class: 'card' }, h('div', { class: 'loading' }, h('div', null, h('div', { class: 'spinner' }), h('p', null, 'Buscando os prêmios…')))));
    root.append(corpo);
    const loja = state.loja;
    carregar(loja, true).then((d) => { if (corpo.isConnected) pintar(corpo, loja, d); }).catch((e) => corpo.replaceChildren(h('div', { class: 'notice err' }, e.message)));
  };

  function pintar(corpo, loja, d) {
    const admin = !!(d.pode && d.pode.editar);
    const itens = d.itens;
    const f = state.prFiltro || (state.prFiltro = { pontos: '', tipo: '', func: '', ing: '', comEstoque: false });
    const repintar = () => pintar(corpo, loja, d);
    const quando = d.em ? new Date(d.em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '';
    const aviso = h('div', { class: 'notice pr-aviso' }, '🔒 Lista da rede: ', admin ? 'você muda aqui quando o sistema da franquia mudar; vale para todas as lojas.' : 'só o administrador muda, quando o sistema da franquia muda.',
      quando ? h('span', { class: 'muted' }, ` Atualizada em ${quando}.`) : null);
    const acoes = admin ? h('div', { class: 'cp-acoes pr-acoes' },
      botaoPlanilha(loja, d, repintar),
      h('button', { type: 'button', class: 'btn', onclick: () => novoPremio(loja, d, repintar) }, '+ Prêmio')) : null;
    if (!itens.length) {
      corpo.replaceChildren(...[aviso, acoes, h('div', { class: 'card' }, TS.empty(admin ? 'Nenhum prêmio cadastrado. Use "Importar planilha do sistema" (o relatório de prêmios exportado do sistema da fidelidade) ou "+ Prêmio".' : 'A lista de prêmios ainda não foi cadastrada pelo administrador.'))].filter(Boolean));
      return;
    }
    // filtros (a tabela é refeita sem refazer os campos: o foco e o texto ficam)
    const inPts = h('input', { class: 'f-input pr-pts', type: 'number', min: 0, max: 99999, inputmode: 'numeric', value: f.pontos, placeholder: 'ex.: 30', 'aria-label': 'Pontos do cliente' });
    const funcs = funcsDe(itens);
    const selFunc = funcs.length ? h('select', { class: 'f-input', 'aria-label': 'Funcionalidade' }, h('option', { value: '' }, 'Qualquer funcionalidade'), ...funcs.map((x) => h('option', { value: x, selected: x === f.func || null }, x))) : null;
    const inIng = h('input', { class: 'f-input', type: 'search', value: f.ing, placeholder: 'Ingrediente (ex.: hibisco)', 'aria-label': 'Ingrediente' });
    const cbEst = h('input', { type: 'checkbox', checked: f.comEstoque || null });
    const quadro = h('div');
    const desenhar = () => {
      const r = filtrar(admin ? itens : itens.filter((x) => x.ativo !== false), f);
      const cols = [
        { key: 'nomeCurto', label: 'Prêmio', align: 'l', sticky: true, wrap: true, title: 'O produto que o cliente leva. Embaixo, o grupo do produto e, no chá a granel, o tamanho do pacote do prêmio.', sortVal: (x) => x.nomeCurto,
          render: (x) => h('div', { class: 'pr-nome' + (x.ativo === false ? ' muted' : '') }, h('b', null, x.nomeCurto), h('small', { class: 'muted' }, [grupoDe(x), x.pacote ? `pacote de ${x.pacote} g` : '', x.ativo === false ? 'desligado' : ''].filter(Boolean).join(' · ') || `código ${x.cod}`)) },
        { key: 'pontos', label: 'Pontos', title: 'Quantos pontos da fidelidade o cliente gasta para levar este prêmio.',
          render: (x) => (admin ? campoPontos(x, loja, d, repintar) : h('b', null, fmt.int(x.pontos))) },
        { key: 'situacao', label: 'Na loja', align: 'l', title: 'Se a loja tem o prêmio para entregar agora: tem, pouco ou acabou (saldo livre do AppNext, menos o reservado). No chá a granel, tem quando dá pelo menos um pacote do prêmio.', sortVal: (x) => ({ tem: 0, pouco: 1, acabou: 2 })[x.situacao] + (x.semEstoque ? 1 : 0), render: badgeSit },
        { key: 'funcs', label: 'Funcionalidades e ingredientes', labelMob: '', align: 'l', wrap: true, title: 'Do catálogo da Tea Shop (funcionalidades) e da ficha do site (ingredientes). Só os chás têm.', sortVal: (x) => (x.funcs || []).join(' '),
          render: (x) => h('div', { class: 'pr-func' }, (x.funcs || []).length ? h('span', null, x.funcs.join(' · ')) : null, x.ing ? h('small', { class: 'muted' }, x.ing) : null) },
        admin ? { key: 'ativo', label: 'Ações', labelMob: '', cls: () => 'pr-acoes-c', title: 'Ligar/desligar: desligado, o prêmio some para a equipe sem sair da lista. ✕ tira da lista.', sortVal: (x) => (x.ativo === false ? 1 : 0), render: (x) => acoesLinha(x, d, repintar) } : null,
      ].filter(Boolean);
      quadro.replaceChildren(TS.card(Number(f.pontos) > 0 ? `Com ${pts(Number(f.pontos))}: ${fmt.int(r.length)} ${r.length === 1 ? 'prêmio' : 'prêmios'}` : `${fmt.int(r.length)} ${r.length === 1 ? 'prêmio' : 'prêmios'}`, null,
        TS.table({ cols, rows: r, sortKey: 'pontos', sortDir: 'asc', maxHeight: 'free', cls: 'pr-t', search: 'Procurar prêmio…', searchKeys: ['nomeCurto', 'grupo', 'cod'], pageSize: 50, empty: 'Nenhum prêmio com estes filtros.',
          linhaMob: { nome: 'nomeCurto', val: 'pontos', valRot: 'pontos', l2: ['situacao', 'funcs'], l3: admin ? ['ativo'] : [] } })));
    };
    inPts.addEventListener('input', TS.debounce(() => { f.pontos = inPts.value; desenhar(); }, 250));
    if (selFunc) selFunc.addEventListener('change', () => { f.func = selFunc.value; desenhar(); });
    inIng.addEventListener('input', TS.debounce(() => { f.ing = inIng.value; desenhar(); }, 250));
    cbEst.addEventListener('change', () => { f.comEstoque = cbEst.checked; desenhar(); });
    const tipo = TS.seg(TIPOS, f.tipo, (v) => { f.tipo = v; desenhar(); });
    const comEst = itens.filter((x) => x.ativo !== false && x.situacao !== 'acabou').length, ativos = itens.filter((x) => x.ativo !== false).length;
    const atv = itens.filter((x) => x.ativo !== false);
    const menor = atv.length ? Math.min(...atv.map((x) => x.pontos)) : 0;
    const kpis = TS.heroi([
      { rot: 'Prêmios na lista', num: fmt.int(ativos), dica: 'Quantos produtos o cliente pode escolher no resgate (os desligados não contam).', linhas: [admin && ativos < itens.length ? `${fmt.int(itens.length - ativos)} desligados` : 'a mesma lista em todas as lojas'] },
      { rot: 'Com estoque nesta loja', num: fmt.int(comEst), dica: 'Dos prêmios da lista, quantos a loja tem para entregar agora (no chá a granel, pelo menos um pacote do prêmio).', linhas: [`${fmt.int(ativos - comEst)} acabaram`] },
      { rot: 'Menor resgate', num: atv.length ? pts(menor) : '—', dica: 'O prêmio que custa menos pontos: com menos que isso o cliente ainda não resgata nada.', linhas: [atv.length ? atv.filter((x) => x.pontos === menor).map((x) => x.nomeCurto).slice(0, 2).join(' · ') : ''] },
    ]);
    corpo.replaceChildren(...[aviso, kpis, acoes,
      h('div', { class: 'card pr-filtros-card' }, h('div', { class: 'pr-filtros' },
        h('label', { class: 'pr-f-pts' }, h('span', { class: 'f-label' }, 'Pontos do cliente', TS.dica('Mostra só os prêmios que o cliente consegue levar com estes pontos (custam até este número). Vazio: todos.')), inPts),
        tipo, selFunc, inIng,
        h('label', { class: 'pr-f-est', title: 'Esconde o que acabou na loja.' }, cbEst, ' só com estoque'))),
      quadro].filter(Boolean));
    desenhar();
  }

  // ---------- admin: mudar a lista ----------
  const listaBase = (d) => d.itens.map((x) => ({ cod: x.cod, desc: x.desc, pontos: x.pontos, ativo: x.ativo !== false }));
  async function salvar(itens, d, repintar) {
    try {
      await api('PUT', 'premios', { itens });
      if (TS.demo) demoLista = itens;
      esquecer();
      const nd = await carregar(TS.state.loja, true);
      Object.assign(d, nd);
      repintar();
      return true;
    } catch (e) { TS.avisar(e.message, { erro: true, titulo: 'Não salvou' }); return false; }
  }
  function campoPontos(x, loja, d, repintar) {
    const inp = h('input', { 'data-mob-mostra': '1', class: 'f-input pr-pts-ed', type: 'number', min: 1, max: 999, value: x.pontos, 'aria-label': `Pontos de ${x.nomeCurto}`, title: 'Mude e saia do campo para salvar' });
    TS.aoConfirmar(inp, () => {
      const v = Number(inp.value);
      if (!Number.isInteger(v) || v < 1 || v > 999) { TS.avisar('Os pontos têm de ser um número inteiro de 1 a 999.'); inp.value = x.pontos; return; }
      if (v === x.pontos) return;
      salvar(listaBase(d).map((p) => (p.cod === x.cod ? { ...p, pontos: v } : p)), d, repintar);
    });
    return inp;
  }
  /** grupo do produto como sai nas vendas (definição única, TS.grupoProd); no chá a granel, o do chá */
  function grupoDe(x) {
    const cod = x.pacote ? x.codEst || x.cod : x.cod;
    try { return (TS.grupoProd && TS.grupoProd.texto(cod, x.descEst || x.nomeCurto, !!x.pacote, x.grupo)) || x.grupo || ''; } catch { return x.grupo || ''; }
  }
  function acoesLinha(x, d, repintar) {
    const lig = x.ativo !== false;
    return h('div', { class: 'pr-lin-acoes' },
      h('button', { type: 'button', class: 'btn sm', title: lig ? 'Some para a equipe (fica guardado na lista)' : 'Volta a aparecer para a equipe', onclick: () => salvar(listaBase(d).map((p) => (p.cod === x.cod ? { ...p, ativo: !lig } : p)), d, repintar) }, lig ? 'Desligar' : 'Ligar'),
      h('button', { type: 'button', class: 'btn sm ghost-danger', 'aria-label': `Tirar ${x.nomeCurto} da lista`, title: 'Tira da lista', onclick: async () => {
        if (!(await TS.janelaConfirmar('Tirar da lista?', h('p', null, `${x.nomeCurto} (${pts(x.pontos)}) sai da lista de prêmios de todas as lojas.`), 'Tirar'))) return;
        salvar(listaBase(d).filter((p) => p.cod !== x.cod), d, repintar);
      } }, '✕'));
  }
  async function novoPremio(loja, d, repintar) {
    let prods = [];
    try { prods = (await api('GET', `premios/produtos?loja=${encodeURIComponent(loja)}`)).produtos || []; } catch (e) { TS.avisar(e.message, { erro: true }); return; }
    const fundo = h('div', { class: 'cp-modal-bg ts-aviso-bg' });
    const sair = () => fundo.remove();
    const dl = h('datalist', { id: 'pr-prods' }, ...prods.map((p) => h('option', { value: `${p.desc} · ${p.cod}` })));
    const inProd = h('input', { class: 'f-input', list: 'pr-prods', placeholder: 'Procure o produto pelo nome…', 'aria-label': 'Produto' });
    const inCod = h('input', { class: 'f-input', maxlength: 30, 'aria-label': 'Código (SKU)' });
    const inNome = h('input', { class: 'f-input', maxlength: 120, 'aria-label': 'Nome do prêmio' });
    const inPts = h('input', { class: 'f-input', type: 'number', min: 1, max: 999, 'aria-label': 'Pontos' });
    const erro = h('small', { class: 'neg', role: 'alert', hidden: true });
    inProd.addEventListener('change', () => {
      const p = prods.find((x) => `${x.desc} · ${x.cod}` === inProd.value);
      if (!p) return;
      // chá a granel: o prêmio é o pacote de 50 g (código do chá + 1, como no sistema da franquia)
      if (p.tipo === 'granel') { inCod.value = p.cod + '1'; inNome.value = `${p.desc} 50G - Fidelidade`; } else { inCod.value = p.cod; inNome.value = `${p.desc} - Fidelidade`; }
      inPts.focus();
    });
    const ok = () => {
      const it = { cod: inCod.value.trim(), desc: inNome.value.trim(), pontos: Number(inPts.value), ativo: true };
      if (!it.cod || !it.desc) { erro.textContent = 'Escolha o produto (ou preencha o código e o nome).'; erro.hidden = false; return; }
      if (!Number.isInteger(it.pontos) || it.pontos < 1 || it.pontos > 999) { erro.textContent = 'Os pontos têm de ser um número inteiro de 1 a 999.'; erro.hidden = false; return; }
      if (d.itens.some((x) => x.cod === it.cod)) { erro.textContent = 'Este código já está na lista: mude os pontos na linha dele.'; erro.hidden = false; return; }
      sair();
      salvar([...listaBase(d), it], d, repintar);
    };
    fundo.addEventListener('click', (e) => { if (e.target === fundo) sair(); });
    fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') sair(); });
    fundo.append(h('div', { class: 'card cp-copiar ts-perg', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Novo prêmio' },
      h('h3', null, '+ Prêmio'),
      h('div', { class: 'muted' }, 'Escolha o produto da loja: o código e o nome vêm sozinhos (chá a granel vira o pacote de 50 g, como no sistema da franquia). Dá para corrigir antes de salvar.'),
      dl,
      h('label', { class: 'ts-perg-campo' }, h('span', { class: 'f-label' }, 'Produto'), inProd),
      h('label', { class: 'ts-perg-campo' }, h('span', { class: 'f-label' }, 'Código (SKU do prêmio)'), inCod),
      h('label', { class: 'ts-perg-campo' }, h('span', { class: 'f-label' }, 'Nome'), inNome),
      h('label', { class: 'ts-perg-campo' }, h('span', { class: 'f-label' }, 'Pontos'), inPts),
      erro,
      h('div', { class: 'ts-perg-acoes' }, h('button', { type: 'button', class: 'btn', onclick: sair }, 'Cancelar'), h('button', { type: 'button', class: 'btn primary', onclick: ok }, 'Adicionar'))));
    document.body.append(fundo);
    inProd.focus();
  }
  function botaoPlanilha(loja, d, repintar) {
    const arq = h('input', { type: 'file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', hidden: true, 'aria-label': 'Planilha de prêmios' });
    arq.addEventListener('change', async () => {
      const file = arq.files && arq.files[0];
      arq.value = '';
      if (!file) return;
      if (file.size > 3e6) { TS.avisar('A planilha passou de 3 MB.'); return; }
      let r;
      try { r = await api('POST', 'premios/planilha', null, await file.arrayBuffer()); } catch (e) { TS.avisar(e.message, { erro: true, titulo: 'Planilha' }); return; }
      // o que muda em relação à lista de agora
      const antes = new Map(d.itens.map((x) => [x.cod, x]));
      const novo = new Set(r.itens.map((x) => x.cod));
      const novos = r.itens.filter((x) => !antes.has(x.cod));
      const mudou = r.itens.filter((x) => antes.has(x.cod) && antes.get(x.cod).pontos !== x.pontos);
      const saem = d.itens.filter((x) => !novo.has(x.cod));
      const lin = (t, xs, fn) => (xs.length ? h('div', null, h('b', null, `${t} (${fmt.int(xs.length)})`), h('ul', { class: 'pr-prev' }, ...xs.slice(0, 8).map((x) => h('li', null, fn(x))), xs.length > 8 ? h('li', { class: 'muted' }, `e mais ${fmt.int(xs.length - 8)}`) : null)) : null);
      const ok = await TS.janelaConfirmar('Importar a planilha?', h('div', null, ...[
        h('p', null, `A planilha tem ${fmt.int(r.itens.length)} prêmios${r.ignoradas ? ` (${fmt.int(r.ignoradas)} linhas sem nome, código ou pontos válidos ficaram de fora)` : ''}. Ela substitui a lista de todas as lojas.`),
        lin('Entram', novos, (x) => `${x.desc} — ${pts(x.pontos)}`),
        lin('Mudam de pontos', mudou, (x) => `${x.desc}: ${pts(antes.get(x.cod).pontos)} → ${pts(x.pontos)}`),
        lin('Saem', saem, (x) => `${x.nomeCurto} — ${pts(x.pontos)}`),
        !novos.length && !mudou.length && !saem.length ? h('p', { class: 'muted' }, 'Nada muda nos pontos: só confirma a lista.') : null,
      ].filter(Boolean)), 'Salvar a lista');
      if (ok) salvar(r.itens, d, repintar);
    });
    return h('span', null, arq, h('button', { type: 'button', class: 'btn primary', title: 'O relatório de prêmios exportado do sistema da fidelidade (.xlsx com as colunas Nome, SKU, Pontos e Resgate?). Antes de salvar, o painel mostra o que entra, sai e muda.', onclick: () => arq.click() }, 'Importar planilha do sistema'));
  }

  TS.premios = { comprasPorPremio, ingDe, carregar, esquecer, filtrar, tipoDe, funcsDe, textoResposta, seletor, escolherParaResposta, fotoDe, legendaDe };
})();
