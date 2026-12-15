/* Lotes sem preencher (LOTE-PEND-01, mockup aprovado pelo dono em 15/12/2026): notas de entrada com chá a granel, envasado
 * ou alimentação sem o nº do lote. Aviso no Início ("Também pede atenção") e uma janela ao entrar no painel, uma vez por
 * login, para todos os perfis — só fecha, não bloqueia nada. Quem tem a tela Notas fiscais vai direto para as notas com
 * "Lote pendente"; quem não tem (vendedora) vê "Avise quem lança as notas na loja". A conta é a do servidor
 * (`GET /api/lotes/pendentes`, a mesma da marca "🍃 lote pendente" de Notas fiscais): só número, entrada e quantos produtos. */
'use strict';
(function () {
  const { h, fmt, state } = TS;
  const LP = (TS.lotesPend = {});
  const CHAVE = 'ts-lotes-jan'; // na aba: a janela já abriu neste login (o login e o Sair apagam)
  const DIAS_AGORA = 30; // nota com mais de 30 dias sem lote: "Agora"

  const dataBr = (d) => String(d || '').split('-').reverse().join('/');
  const diasDesde = (iso) => Math.round((Date.parse(TS.hojeSP() + 'T12:00:00Z') - Date.parse(iso + 'T12:00:00Z')) / 864e5);
  const plural = (n, um, varios) => `${fmt.int(n)} ${n === 1 ? um : varios}`;

  /** as notas pendentes de uma loja: { notas: [{ id, nf, entrada, n }], total, podePreencher } (null sem resposta) */
  LP.carregar = async function (loja) {
    try {
      const r = await fetch(TS.api(`lotes/pendentes?loja=${encodeURIComponent(loja)}`), { credentials: 'same-origin' });
      if (!r.ok) return null;
      return await r.json();
    } catch { return null; }
  };
  const antigo = (notas) => notas.some((x) => x.entrada && diasDesde(x.entrada) > DIAS_AGORA);
  const titulo = (j) => `🍃 ${plural(j.total, 'produto', 'produtos')} sem o nº do lote em ${plural(j.notas.length, 'nota', 'notas')} de entrada`;
  const irNotas = () => { state.prcNotasFil = 'lote'; location.hash = '#notas'; };

  /** Início: uma linha em "Também pede atenção" (Esta semana; Agora com nota de mais de 30 dias) */
  LP.avisos = async function (lista) {
    if (!state.loja || state.loja === 'todas') return;
    const j = await LP.carregar(state.loja);
    if (!j || !j.notas || !j.notas.length) return;
    lista.push({ nivel: antigo(j.notas) ? 'erro' : 'warn', id: 'lotes-pend', titulo: titulo(j),
      texto: j.notas.slice(0, 4).map((x) => `NF ${x.nf} (${dataBr(x.entrada).slice(0, 5)}): ${x.n}`).join(' · ') + (j.notas.length > 4 ? ` e mais ${plural(j.notas.length - 4, 'nota', 'notas')}` : '') + (j.podePreencher ? '' : '. Avise quem lança as notas na loja.'),
      ...(j.podePreencher ? { link: '#notas', ir: 'Preencher ›', antes: () => { state.prcNotasFil = 'lote'; } } : {}) });
  };

  /** a janela "Tem lote sem preencher" (lojas = [{ nome, j }]) */
  LP.janela = function (lojas) {
    document.querySelectorAll('.lp-bg').forEach((x) => x.remove());
    const pode = lojas.some((x) => x.j.podePreencher);
    const fechar = () => { bg.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') fechar(); };
    const varias = lojas.length > 1;
    const total = lojas.reduce((t, x) => t + x.j.total, 0), nNotas = lojas.reduce((t, x) => t + x.j.notas.length, 0);
    const lista = h('ul', { class: 'lp-lista' }, ...lojas.flatMap(({ nome, j }) => j.notas.map((x) => h('li', { class: 'lp-it' },
      h('span', { class: 'lp-nf' }, h('b', null, `NF ${x.nf}`), h('small', { class: 'muted' }, `${varias ? nome + ' · ' : ''}entrada ${dataBr(x.entrada)}`)),
      h('span', { class: 'lp-n' }, `${fmt.int(x.n)} sem lote`)))));
    const fechaBt = h('button', { type: 'button', class: 'btn', onclick: fechar }, 'Fechar');
    const caixa = h('div', { class: 'lp-caixa', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lp-titulo' },
      h('h2', { id: 'lp-titulo' }, '🍃 Tem lote sem preencher'),
      h('p', { class: 'muted' }, `${plural(total, 'produto', 'produtos')} de ${plural(nNotas, 'nota', 'notas')} de entrada ${total === 1 ? 'está' : 'estão'} sem o nº do lote. Sem ele o painel não acompanha a validade do que chegou.`),
      lista,
      pode ? null : h('p', { class: 'lp-avise' }, 'Avise quem lança as notas na loja.'),
      h('div', { class: 'lp-acoes' }, fechaBt, pode ? h('button', { type: 'button', class: 'btn primary', onclick: () => { fechar(); irNotas(); } }, 'Preencher agora ›') : null));
    const bg = h('div', { class: 'cp-modal-bg ts-aviso-bg lp-bg' }, caixa);
    bg.addEventListener('click', (e) => { if (e.target === bg) fechar(); });
    document.addEventListener('keydown', esc);
    document.body.append(bg);
    fechaBt.focus();
  };

  const visto = () => { try { return sessionStorage.getItem(CHAVE) === '1'; } catch { return false; } };
  const marcar = () => { try { sessionStorage.setItem(CHAVE, '1'); } catch { /* sem armazenamento: pode abrir de novo */ } };
  /** "Sair" e a tela de entrar apagam a marca: o próximo login mostra de novo */
  LP.esquecer = () => { try { sessionStorage.removeItem(CHAVE); } catch { /* ok */ } };

  /** ao entrar: abre a janela uma vez por login, depois das outras janelas (guia, novidades). Na apresentação não abre sozinha. */
  LP.iniciar = async function () {
    if (TS.demo || visto()) return;
    for (let i = 0; i < 40 && (!state.loja || document.querySelector('.cp-modal-bg')); i++) await new Promise((r) => setTimeout(r, 1500));
    if (visto() || !state.loja || document.querySelector('.cp-modal-bg')) return;
    const lojas = state.loja === 'todas' ? TS.lojas || [] : (TS.lojas || []).filter((l) => l.id === state.loja);
    const res = (await Promise.all(lojas.map(async (l) => ({ nome: l.nome, j: await LP.carregar(l.id) })))).filter((x) => x.j && x.j.notas && x.j.notas.length);
    marcar();
    if (res.length) LP.janela(res);
  };
})();
