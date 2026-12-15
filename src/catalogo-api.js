'use strict';
/**
 * Rotas do catálogo online de chás (CAT-01…12): a página pública (/catalogo/<código>, sem login), a tela Estoque →
 * Compartilhar catálogo (/api/catalogo, quem tem a tela Estoque, conferido aqui) e a apresentação (/catalogo/demo e
 * /api/demo/catalogo: chás e fotos fictícios, nada gravado). A conta é só src/catalogo.js.
 */
const C = require('./config');
const CAT = require('./catalogo');
const PAG = require('./catalogo-pagina');
const EG = require('./catalogo-eg');

let idxMemo = null; // índice do site, refeito quando a consulta do site muda
function indice() {
  const SITE = require('./site');
  const d = SITE.ler();
  const chave = (d && d.em) || '';
  if (!idxMemo || idxMemo.chave !== chave) idxMemo = { chave, val: CAT.indiceSite((d && d.itens) || []) };
  return idxMemo.val;
}
/** os chás da loja agora (conta única para a página e para a tela) */
function chasDaLoja(lojaId) {
  const ES = require('./estoque'), RSV = require('./reservas');
  const est = ES.atual(lojaId);
  const grupos = ES.grupos(lojaId);
  let reservas = null;
  try { reservas = RSV.reservasDaLoja(lojaId, est); } catch (e) { console.error('[catálogo] reservas:', e.message); }
  const funcs = CAT.lerFuncs(lojaId);
  const base = { estoque: est, grupoDe: CAT.grupoDoMapa(grupos), idx: indice(), fichas: require('./fichas').todas(), funcs };
  const chas = CAT.montar({ ...base, livreDe: (i) => RSV.livre(i.qtd, reservas, i.cod) });
  // Espaço Gourmet (CAT-18): itens e preços do cadastro do AppNext; os chás marcados não dependem do estoque
  const itens = EG.itensEg(require('./tabela').resumo(lojaId));
  const todosMemo = (() => { let t = null; return () => (t = t || CAT.todosChas(base)); })();
  const tipos = () => [...new Set(todosMemo().filter((c) => c.granel).map((c) => c.tipo))]; // os bules servem chá a granel
  const eg = EG.resolver(EG.ler(lojaId), itens, itens.some((i) => /^BULE/i.test(i.nome)) ? tipos() : []);
  return { em: est ? est.em : null, chas, funcs, eg, todosChas: todosMemo, tipos, chasEg: () => CAT.todosChas({ ...base, so: eg.chas }), itensEg: itens };
}
/** a aba do Espaço Gourmet para a página (null: desligada ou sem nada para mostrar) */
function egPublico(l, dados, fotoDe) {
  const cfg = CAT.cfgDe(l);
  if (!cfg.eg || !dados.eg) return null;
  const pub = EG.paraPublico(dados.eg, dados.chasEg(), cfg, dados.funcs.lista, dados.fotoDemo || fotoDe);
  return EG.vazio(pub) ? null : pub;
}
/** handles do site dos chás em estoque de todas as lojas (ou só das `ids`) — o que src/fichas.js precisa ler */
function handlesEmEstoque(ids) {
  const idx = indice(), out = new Set();
  const ES = require('./estoque');
  for (const l of (C.get().lojas || []).filter((x) => !ids || ids.includes(x.id))) {
    const est = ES.atual(l.id), grupos = ES.grupos(l.id) || {};
    for (const it of (est && est.itens) || []) {
      const acess = it.tipoProd == null && /^ACESS[OÓ]RIOS?$/i.test(String(grupos.get ? grupos.get(String(it.cod)) || '' : grupos[it.cod] || '').trim());
      if ((it.tipoProd !== 'granel' && it.tipoProd !== 'envasado' && !acess) || !(Number(it.qtd) > 0)) continue;
      const s = CAT.doSite(idx, it.cod, it.tipoProd === 'granel');
      if (s) out.add(s.handle);
    }
  }
  return [...out];
}

// ---------- página ----------
const nomeLoja = (l) => (l.marca && l.marca.nome) || l.nome;
function html(l, dados, logo, demo, pedido = CAT.lerPedido({}), ocultos = null, fotoDe = undefined) {
  const { em, chas, funcs } = dados;
  const cfg = CAT.cfgDe(l);
  const todos = CAT.paraPublico(chas, cfg, funcs.lista);
  const pub = CAT.buscar(todos, pedido.q);
  const egTodo = egPublico(l, dados, fotoDe);
  const eg = EG.buscarEg(egTodo, pedido.q, CAT.buscar);
  const ordem = pedido.v === 'eg' && !egTodo ? cfg.ordem : pedido.v || cfg.ordem;
  return PAG.pagina({ loja: nomeLoja(l), logo, em, pub, todos, grupos: CAT.agrupar(pub, funcs.lista), ordem, whats: demo ? '5500000000000' : l.whatsapp || '', demo, q: pedido.q, sel: pedido.sel, ocultos,
    eg, egTodo, egNomes: EG.nomesPedido(egTodo), ops: pedido.ops, prontos: pedido.prontos });
}
/** "Enviar meus chás para a loja" (CAT-13): o WhatsApp da loja com a lista dos escolhidos que estão no catálogo agora.
 *  Na apresentação nada sai: mostra a mensagem que iria. Sem nome válido (ou sem WhatsApp), volta a mostrar a página. */
function pedidoDaCliente(req, res, l, dados, demo, pedido) {
  const whats = demo ? '5500000000000' : l.whatsapp || '';
  if (!pedido.enviar || !whats) return false;
  const todos = CAT.paraPublico(dados.chas, CAT.cfgDe(l), dados.funcs.lista);
  const egTodo = egPublico(l, dados);
  const msg = CAT.mensagemPedido(nomeLoja(l), pedido.sel, todos, EG.nomesPedido(egTodo), EG.detalhePedido(egTodo, pedido.ops));
  if (!msg) return false;
  // "Voltar ao catálogo": o mesmo endereço sem o "enviar" (a escolha e a busca continuam)
  const q = new URLSearchParams(req.originalUrl.split('?')[1] || '');
  q.delete('acao');
  const voltar = req.path + (q.toString() ? '?' + q : '');
  res.set({ 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
    .type('html').send(PAG.paginaPronta({ loja: nomeLoja(l), msg, whats, voltar, demo }));
  return true;
}
// form-action: a busca e o "Enviar" ficam na própria página (o WhatsApp abre pelo toque na lista pronta)
const CSP = (demo) => `default-src 'none'; img-src 'self' ${demo ? 'data: ' : ''}${require('./site').HOSTS_FOTO.map((x) => 'https://' + x).join(' ')}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
function enviar(res, corpo, demo) {
  res.set({ 'Content-Security-Policy': CSP(demo), 'Cache-Control': 'private, max-age=60', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' }).type('html').send(corpo);
}
const NAO = 'Este link de catálogo não existe mais. Peça o link novo à loja.';
const naoExiste = (res) => res.status(404).set({ 'Content-Security-Policy': "default-src 'none'", 'X-Robots-Tag': 'noindex' }).type('text/plain; charset=utf-8').send(NAO);

// limite por endereço: 120 aberturas por minuto (a página é pública)
const acessos = new Map();
function limite(req, res, next) {
  const agora = Date.now(), k = req.ip || '?';
  let a = acessos.get(k);
  if (!a || agora - a.t > 60e3) { a = { t: agora, n: 0 }; acessos.set(k, a); }
  if (++a.n > 120) return res.status(429).type('text/plain; charset=utf-8').send('Muitos acessos seguidos. Tente de novo em um minuto.');
  if (acessos.size > 5000) for (const [kk, v] of acessos) if (agora - v.t > 60e3) acessos.delete(kk);
  next();
}

// ---------- apresentação ----------
const hashTxt = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
const CORES = [['#F3E3D8', '#D9716A', '#6E9A6B'], ['#DCE9F2', '#3F6FA3', '#9DB9D4'], ['#F7EFD2', '#C9A227', '#2C5234'], ['#EDE3F2', '#8A5FA8', '#D9A7C7'], ['#E2F0E4', '#2C7A4B', '#F6C94B']];
const desenho = ([f, a, b]) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#FAF8F3"/><path d="M70 40h8a12 12 0 010 24h-8" fill="none" stroke="#b9b2a2" stroke-width="5"/><rect x="24" y="26" width="48" height="52" rx="8" fill="${f}"/>${[0, 1, 2, 3].map((n) => `<circle cx="${36 + (n % 2) * 24}" cy="${42 + Math.floor(n / 2) * 22}" r="6" fill="${n % 2 ? a : b}"/>`).join('')}</svg>`);
const FICHAS_DEMO = [
  { beneficios: 'Calmante e relaxante: ajuda a desacelerar no fim do dia e favorece o sono.', ingredientes: 'Camomila, lavanda, erva-cidreira (texto fictício).' },
  { beneficios: 'Digestivo e depurativo, ótimo depois das refeições.', ingredientes: 'Erva-doce, maçã desidratada, hortelã (texto fictício).' },
  { beneficios: 'Energético, ajuda no foco e na concentração.', ingredientes: 'Chá verde, gengibre, limão (texto fictício).' },
  { beneficios: 'Termogênico e rico em antioxidantes; contribui para o metabolismo.', ingredientes: 'Chá preto, canela, cravo (texto fictício).' },
  { beneficios: 'Fonte de vitamina C, ajuda nas defesas do organismo (imunidade).', ingredientes: 'Hibisco, frutas vermelhas, rosa mosqueta (texto fictício).' },
];
/** os chás da loja fictícia: o estoque da apresentação, com desenhos no lugar das fotos (1 em cada 8 sem foto) e fichas fictícias */
function chasDemo(lojaId) {
  const DEMO = require('./demo');
  const d = DEMO.estoqueDemo(lojaId);
  if (!d) return null;
  const grupos = d.grupos || {};
  const porCod = new Map(), porBase = new Map(), fichas = {};
  for (const it of d.estoque.itens) {
    const h = hashTxt(lojaId + it.cod);
    if (h % 8 === 0) continue; // sem foto no site
    const v = { handle: 'demo-' + it.cod, nome: '', imgs: [desenho(CORES[h % CORES.length])] };
    if (h % 3 === 0) v.imgs.push(desenho(CORES[(h + 1) % CORES.length]), desenho(CORES[(h + 2) % CORES.length])); // CAT-21: alguns com mais fotos
    porCod.set(String(it.cod), v); porBase.set(String(it.cod), v);
    fichas[v.handle] = { descricao: `${CAT.nomeBonito(it.desc)}: texto fictício da apresentação. Na loja de verdade, aqui aparece a descrição que o site mostra.`, ...FICHAS_DEMO[h % FICHAS_DEMO.length], preparo: 'Temperatura da água: 85°C\nTempo de infusão: 4 min' };
  }
  const funcs = { lista: CAT.FUNCS_PADRAO, marc: {} };
  // quantidade fictícia de vitrine (a do estoque da apresentação é pequena): 1 em cada 6 com o selo "Últimas unidades"
  const livreDe = (i) => { const h = hashTxt('q' + lojaId + i.cod); return h % 6 === 0 ? (i.tipoProd === 'granel' ? 0.4 : 1) : i.tipoProd === 'granel' ? 1.5 : 8; };
  const base = { estoque: d.estoque, grupoDe: CAT.grupoDoMapa(grupos), idx: { porCod, porBase }, fichas, funcs };
  const chas = CAT.montar({ ...base, livreDe: (i) => (Number(i.qtd) > 0 ? livreDe(i) : 0) });
  // Espaço Gourmet fictício (CAT-18): cardápio de exemplo; 6 chás servidos (um deles sem estoque), a maioria disponível
  const itensEg = EG.itensEg({ itens: EG_DEMO.map(([desc, preco, grupo], i) => ({ cod: 'eg' + (i + 1), desc, preco, grupo })) });
  const todos = CAT.todosChas(base);
  const semEst = todos.find((c) => !chas.some((x) => x.cod === c.cod));
  const marcados = [...chas.filter((c) => !c.acess && c.foto).filter((c, i) => i % 9 === 0).slice(0, 5).map((c) => c.cod), ...(semEst ? [semEst.cod] : [])];
  const tipos = [...new Set(todos.filter((c) => c.granel).map((c) => c.tipo))];
  // foto e descrição fictícias das comidas (CAT-20): desenhos no lugar das fotos
  const desc = {}, fotos = {}, fotoDemo = (cod) => DESENHO_EG[cod] || null;
  for (const i of itensEg) { const k = EG_DESC_DEMO[i.nome]; if (k) { desc[i.cod] = k[0]; fotos[i.cod] = { ext: 'png', v: 1 }; DESENHO_EG[i.cod] = desenhoEg(k[1]); } }
    // CAT-22: um preço especial fictício (Seleção Especial) com o 1º chá marcado
  const xEsp = itensEg.find((i) => /Xícara Seleção/i.test(i.nome)), tEsp = itensEg.find((i) => /Take Away Seleção/i.test(i.nome));
  const cfgEg = { precos: [{ id: 'pd-esp', nome: 'Seleção Especial', xicara: xEsp && xEsp.cod, take: tEsp && tEsp.cod }], precoCha: marcados.length ? { [marcados[0]]: 'pd-esp' } : {}, escolheu: false, xicara: null, take: null, disp: Object.fromEntries(itensEg.filter((x, i) => i % 5 !== 3 || /^(ADICIONAL|BULE)/.test(x.nome)).map((x) => [x.cod, true])), secao: {}, tipoBule: {}, desc, fotos, chas: marcados };
  const eg = EG.resolver(cfgEg, itensEg, tipos);
  return { em: d.estoque.em, chas, funcs, eg, itensEg, todosChas: () => todos, tipos: () => tipos, chasEg: () => CAT.todosChas({ ...base, so: eg.chas }), fotoDemo };
}
const EG_DEMO = [['CHÁ NA XÍCARA', 14, 'ESPAÇO GOURMET (Xícara EG)'], ['CHÁ TAKE AWAY 400ML', 12, 'ESPAÇO GOURMET (Take Aways)'], ['CHAI LATTE', 18, 'ESPAÇO GOURMET (Take Aways)'],
  ['MATCHA LATTE', 19, 'ESPAÇO GOURMET (Take Aways)'], ['CHÁ GELADO DA CASA', 15, 'ESPAÇO GOURMET (Take Aways)'], ['ÁGUA COM GÁS', 6, 'ESPAÇO GOURMET'], ['BULE PARA 2 PESSOAS', 32, 'TEA ROOM (BULE PARA 2 PESSOAS)'],
  ['PÃO DE QUEIJO (PORÇÃO)', 9, 'ESPAÇO GOURMET'], ['BOLO DE LARANJA (FATIA)', 12, 'ESPAÇO GOURMET'], ['SCONE COM GELEIA', 13, 'TEA ROOM'], ['CROISSANT', 11, 'ESPAÇO GOURMET'], ['TAXA DE SERVIÇO', 5, 'ESPAÇO GOURMET'],
  ['XÍCARA SELEÇÃO ESPECIAL', 19.9, 'ESPAÇO GOURMET (Xícara EG)'], ['TAKE AWAY SELEÇÃO ESPECIAL', 17.9, 'ESPAÇO GOURMET (Take Aways)'], ['ADICIONAL DE LEITE', 3.9, 'TEA ROOM'], ['ADICIONAL DE MEL', 2, 'ESPAÇO GOURMET'], ['BULE INFUSÃO', 29.9, 'TEA ROOM (BULE PARA 2 PESSOAS)']];
const EG_DESC_DEMO = { Croissant: ['Massa folhada amanteigada, assada na hora (texto fictício).', '#D9A05B'], 'Pão de Queijo (porção)': ['Porção com 6 unidades, quentinhos (texto fictício).', '#E9C46A'],
  'Scone com Geleia': ['Scone inglês com geleia da casa (texto fictício).', '#C98B5E'] };
const DESENHO_EG = {};
const desenhoEg = (cor) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#F3E6D3"/><ellipse cx="50" cy="66" rx="34" ry="10" fill="#E3D3BC"/><path d="M22 62c4-22 52-22 56 0z" fill="${cor}"/><path d="M28 56c8-14 36-14 44 0" fill="none" stroke="#9a6a35" stroke-width="3"/></svg>`);

/** o que a tela recebe (sem quantidade: só o selo) */
function paraTela(l, dados, extra) {
  const cfg = CAT.cfgDe(l);
  const entram = dados.chas.filter((c) => CAT.entra(c, cfg));
  return {
    cfg: { ordem: cfg.ordem, selo: cfg.selo, semFoto: cfg.semFoto, acessorios: cfg.acessorios, eg: cfg.eg }, link: '/catalogo/' + (extra.codigo || ''), whats: l.whatsapp || '', em: dados.em,
    total: entram.length, emEstoque: dados.chas.length, semFoto: dados.chas.filter((c) => !c.foto).map((c) => c.nome),
    comFicha: dados.chas.filter((c) => c.ficha).length,
    chas: dados.chas.map((c) => ({ cod: c.cod, nome: c.nome, tipo: c.tipo, acess: !!c.acess, funcs: c.funcs, auto: c.auto, foto: c.foto, ultimas: c.ultimas, ficha: !!c.ficha, eg: !c.acess && dados.eg.chas.has(c.cod) })),
    funcs: dados.funcs.lista, eg: egTela(dados), ...extra,
  };
}
/** o quadro "☕ Espaço Gourmet" da tela (CAT-18): itens do cadastro com preço de venda (nunca custo), os chás marcados e todos os chás */
function egTela(dados) {
  const e = dados.eg, emEstoque = new Set(dados.chas.map((c) => c.cod));
  return {
    cadastro: dados.itensEg.length > 0, xicara: e.xicara, take: e.take, precoXicara: e.precoXicara, precoTake: e.precoTake,
    precos: e.grupos.map((g) => ({ id: g.id, nome: g.nome, xicara: g.xicara, take: g.take, precoXicara: g.precoXicara, precoTake: g.precoTake })), // CAT-22
    opcoes: dados.itensEg.map((i) => ({ cod: i.cod, nome: i.nome, preco: i.preco })),
    itens: e.itens.map((i) => ({ cod: i.cod, nome: i.nome, grupo: i.grupo, preco: i.preco, secao: i.secao, secaoAuto: i.secaoAuto, disp: i.disp, tipo: i.tipo, tipoAuto: i.tipoAuto,
      desc: i.desc, foto: i.foto ? (dados.fotoDemo ? dados.fotoDemo(i.cod) : i.foto.v) : null })),
    tipos: (dados.tipos ? dados.tipos() : []).filter((t) => t && t !== CAT.ACESS_TIPO).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    chas: dados.chasEg().map((c) => ({ cod: c.cod, nome: c.nome, tipo: c.tipo, foto: !!c.foto, estoque: emEstoque.has(c.cod), preco: e.precoCha[c.cod] || null })),
    todos: dados.todosChas().map((c) => ({ cod: c.cod, nome: c.nome, tipo: c.tipo })),
  };
}

/** sem login: a página da loja (antes do login do painel) e a da apresentação */
function publico(app) {
  app.get('/catalogo/demo', limite, (req, res) => {
    const DEMO = require('./demo');
    const L = DEMO.LOJAS.find((x) => x.id === String(req.query.loja || '')) || DEMO.LOJAS[0];
    const cfgLoja = { id: L.id, nome: L.nome, catalogo: { ordem: req.query.ordem === 'func' ? 'func' : 'tipo', selo: req.query.selo !== '0', semFoto: req.query.semFoto === '1', acessorios: req.query.acessorios !== '0', eg: req.query.eg !== '0' } };
    try {
      const dados = chasDemo(L.id), pedido = CAT.lerPedido(req.query);
      if (pedidoDaCliente(req, res, cfgLoja, dados, true, pedido)) return;
      const ocultos = { loja: L.id, ordem: cfgLoja.catalogo.ordem, selo: cfgLoja.catalogo.selo ? '1' : '0', semFoto: cfgLoja.catalogo.semFoto ? '1' : '0', acessorios: cfgLoja.catalogo.acessorios ? '1' : '0', eg: cfgLoja.catalogo.eg ? '1' : '0' };
      enviar(res, html(cfgLoja, dados, null, true, pedido, ocultos), true);
    } catch (e) { res.status(500).type('text/plain; charset=utf-8').send('O catálogo não abriu agora. Tente de novo.'); console.error('[catálogo demo]', C.msgErro(e)); }
  });
  app.get('/catalogo/:codigo/logo', limite, (req, res) => {
    const l = CAT.lojaDoCodigo(req.params.codigo);
    const a = l && app.locals.arquivoLogo && app.locals.arquivoLogo(l.id);
    if (!a) return res.status(404).end();
    res.set({ 'Content-Type': a.tipo, 'Cache-Control': 'public, max-age=300', 'Content-Security-Policy': "default-src 'none'" });
    require('fs').createReadStream(a.f).pipe(res);
  });
  // foto de comida ou bebida do Espaço Gourmet (CAT-20): guardada no painel da loja, mostrada pelo endereço do catálogo
  app.get('/catalogo/:codigo/eg-foto', limite, (req, res) => {
    const l = CAT.lojaDoCodigo(req.params.codigo);
    const a = l && EG.arquivoFoto(l.id, String(req.query.i || ''));
    if (!a) return res.status(404).end();
    res.set({ 'Content-Type': a.tipo, 'Cache-Control': 'public, max-age=86400', 'Content-Security-Policy': "default-src 'none'", 'X-Content-Type-Options': 'nosniff' });
    require('fs').createReadStream(a.f).pipe(res);
  });
  app.get('/catalogo/:codigo', limite, (req, res) => {
    const l = CAT.lojaDoCodigo(req.params.codigo);
    if (!l) return naoExiste(res);
    try {
      const temLogo = !!(app.locals.arquivoLogo && app.locals.arquivoLogo(l.id));
      const dados = chasDaLoja(l.id), pedido = CAT.lerPedido(req.query);
      if (pedidoDaCliente(req, res, l, dados, false, pedido)) return;
      const fotoDe = (cod, f) => `/catalogo/${encodeURIComponent(req.params.codigo)}/eg-foto?i=${encodeURIComponent(cod)}&v=${f.v}`;
      enviar(res, html(l, dados, temLogo ? `/catalogo/${req.params.codigo}/logo` : null, false, pedido, null, fotoDe), false);
    } catch (e) { console.error('[catálogo]', C.msgErro(e)); res.status(500).type('text/plain; charset=utf-8').send('O catálogo não abriu agora. Tente de novo em instantes.'); }
  });
}

/** apresentação: a tela Compartilhar com os chás fictícios (mudanças só no navegador) */
function demo(app) {
  app.get('/api/demo/catalogo', (req, res) => {
    const DEMO = require('./demo');
    const L = DEMO.LOJAS.find((x) => x.id === String(req.query.loja || ''));
    if (!L) return res.status(400).json({ erro: 'Escolha uma loja.' });
    try { res.json(paraTela({ id: L.id, nome: L.nome, whatsapp: '5500000000000' }, chasDemo(L.id), { link: `/catalogo/demo?loja=${encodeURIComponent(L.id)}`, podeLink: true, demo: true })); } catch (e) { res.status(500).json({ erro: C.msgErro(e) }); }
  });
}

/** tela Estoque → Compartilhar catálogo: admin, franqueado e o gerente com a tela Compartilhar catálogo marcada (CAT-15) */
function registrar(app, { podeTela, podeContabilidade }) {
  const json = require('express').json({ limit: '4kb' });
  const daLoja = (req, res, grava) => {
    if (grava && req.get('X-Painel') !== '1') { res.status(403).json({ erro: 'Pedido inválido.' }); return null; }
    if (!podeTela(req, 'catalogo')) { res.status(403).json({ erro: 'Sem permissão.' }); return null; }
    const loja = req.lojas.find((l) => l.id === String(req.query.loja || ''));
    if (!loja) { res.status(400).json({ erro: 'Escolha uma loja.' }); return null; }
    return C.get().lojas.find((l) => l.id === loja.id);
  };
  const resposta = (req, l) => paraTela(l, chasDaLoja(l.id), { codigo: CAT.codigoDe(l.id, CAT.cfgDe(l).versao), podeLink: podeContabilidade(req), lendoFichas: require('./fichas').progresso() });
  app.get('/api/catalogo', (req, res) => {
    const l = daLoja(req, res); if (!l) return;
    try { res.json(resposta(req, l)); } catch (e) { res.status(500).json({ erro: C.msgErro(e) }); }
  });
  app.put('/api/catalogo/cfg', json, (req, res) => {
    const l = daLoja(req, res, true); if (!l) return;
    const antes = CAT.cfgDe(l);
    const v = CAT.validarCfg(req.body || {}, antes);
    if (v.erro) return res.status(400).json({ erro: v.erro });
    C.alterar((cfg) => { cfg.lojas.find((x) => x.id === l.id).catalogo = v.ok; });
    C.auditar(req.user, 'alterou as opções do catálogo online', l.id, { loja: l.id, antes: { ordem: antes.ordem, selo: antes.selo, semFoto: antes.semFoto, acessorios: antes.acessorios, eg: antes.eg }, depois: { ordem: v.ok.ordem, selo: v.ok.selo, semFoto: v.ok.semFoto, acessorios: v.ok.acessorios, eg: v.ok.eg } });
    res.json(resposta(req, C.get().lojas.find((x) => x.id === l.id)));
  });
  // link novo: o antigo para de funcionar (só admin e franqueado da loja)
  app.post('/api/catalogo/link-novo', (req, res) => {
    const l = daLoja(req, res, true); if (!l) return;
    if (!podeContabilidade(req)) return res.status(403).json({ erro: 'Só o administrador e o franqueado trocam o link.' });
    const c = CAT.cfgDe(l);
    C.alterar((cfg) => { cfg.lojas.find((x) => x.id === l.id).catalogo = { ...c, versao: c.versao + 1 }; });
    C.auditar(req.user, 'gerou um link novo do catálogo online (o antigo parou de funcionar)', l.id, { loja: l.id });
    res.json(resposta(req, C.get().lojas.find((x) => x.id === l.id)));
  });
  // "Ler as fichas agora" (CAT-11): relê a ficha do site de todos os chás em estoque da loja, uma página por vez (só admin e franqueado)
  app.post('/api/catalogo/fichas-agora', (req, res) => {
    const l = daLoja(req, res, true); if (!l) return;
    if (!podeContabilidade(req)) return res.status(403).json({ erro: 'Só o administrador e o franqueado pedem a leitura das fichas.' });
    if (C.homolog()) return res.status(409).json({ erro: 'A homologação não consulta o site da Tea Shop. As fichas chegam da produção na próxima cópia.' });
    const F = require('./fichas');
    if (!F.rodando()) {
      const hs = handlesEmEstoque([l.id]);
      if (!hs.length) return res.status(400).json({ erro: 'Nenhum chá em estoque com página no site para ler agora.' });
      F.atualizar(hs, { forcar: true }).catch((e) => console.error('[fichas] falhou:', C.msgErro(e)));
      C.auditar(req.user, 'pediu a leitura das fichas do site para o catálogo', l.id, { loja: l.id, chas: Math.min(hs.length, F.MAX_POR_VEZ) });
    }
    res.json(resposta(req, l));
  });
  app.post('/api/catalogo/funcs', json, (req, res) => {
    const l = daLoja(req, res, true); if (!l) return;
    try {
      const f = CAT.criarFunc(l.id, (req.body || {}).nome);
      C.auditar(req.user, `criou a funcionalidade "${f.nome}" do catálogo`, l.id, { loja: l.id, id: f.id });
      res.json(resposta(req, l));
    } catch (e) { res.status(400).json({ erro: C.msgErro(e) }); }
  });
  app.put('/api/catalogo/funcs/:fid', json, (req, res) => {
    const l = daLoja(req, res, true); if (!l) return;
    try {
      const r = CAT.renomearFunc(l.id, String(req.params.fid), (req.body || {}).nome);
      C.auditar(req.user, `renomeou a funcionalidade "${r.antes}" para "${r.depois}" no catálogo`, l.id, { loja: l.id, id: req.params.fid });
      res.json(resposta(req, l));
    } catch (e) { res.status(400).json({ erro: C.msgErro(e) }); }
  });
  // Espaço Gourmet (CAT-18): xícara e take away, item disponível, "Aparece em" e chás servidos no EG
  app.put('/api/catalogo/eg', json, (req, res) => {
    const l = daLoja(req, res, true); if (!l) return;
    try {
      const dados = chasDaLoja(l.id);
      const o = EG.alterar(l.id, req.body || {}, dados.itensEg, new Set(dados.todosChas().map((c) => c.cod).concat(dados.chas.filter((c) => !c.acess).map((c) => c.cod))), new Set(dados.tipos()), new Map(dados.todosChas().map((c) => [c.cod, c.nome])));
      C.auditar(req.user, 'alterou o Espaço Gourmet do catálogo online', l.id, { loja: l.id, ...o });
      res.json(resposta(req, l));
    } catch (e) { res.status(400).json({ erro: C.msgErro(e) }); }
  });
  // foto da comida ou bebida do Espaço Gourmet (CAT-20): o arquivo vem cru (a tela já diminuiu), até 2 MB; DELETE tira
  const cru = require('express').raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: EG.FOTO_MAX });
  app.put('/api/catalogo/eg/foto', cru, (req, res) => {
    const l = daLoja(req, res, true); if (!l) return;
    try {
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Error('Use uma foto JPG, PNG ou WebP.');
      const o = EG.gravarFoto(l.id, String(req.query.cod || ''), req.body, EG.itensEg(require('./tabela').resumo(l.id)));
      C.auditar(req.user, 'pôs a foto de um item do Espaço Gourmet no catálogo online', l.id, { loja: l.id, cod: o.cod, bytes: o.bytes });
      res.json(resposta(req, l));
    } catch (e) { res.status(400).json({ erro: C.msgErro(e) }); }
  });
  app.delete('/api/catalogo/eg/foto', (req, res) => {
    const l = daLoja(req, res, true); if (!l) return;
    try {
      const o = EG.gravarFoto(l.id, String(req.query.cod || ''), null, EG.itensEg(require('./tabela').resumo(l.id)));
      C.auditar(req.user, 'tirou a foto de um item do Espaço Gourmet no catálogo online', l.id, { loja: l.id, cod: o.cod });
      res.json(resposta(req, l));
    } catch (e) { res.status(400).json({ erro: C.msgErro(e) }); }
  });
  app.get('/api/catalogo/eg/foto', (req, res) => {
    const l = daLoja(req, res); if (!l) return;
    const a = EG.arquivoFoto(l.id, String(req.query.cod || ''));
    if (!a) return res.status(404).end();
    res.set({ 'Content-Type': a.tipo, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    require('fs').createReadStream(a.f).pipe(res);
  });
  app.put('/api/catalogo/marcar', json, (req, res) => {
    const l = daLoja(req, res, true); if (!l) return;
    const b = req.body || {};
    try {
      const m = CAT.marcar(l.id, b.cod, b.funcs === null ? null : b.funcs);
      C.auditar(req.user, m ? 'marcou as funcionalidades de um chá no catálogo' : 'voltou um chá às funcionalidades do site no catálogo', l.id, { loja: l.id, cod: String(b.cod), funcs: m });
      res.json(resposta(req, l));
    } catch (e) { res.status(400).json({ erro: C.msgErro(e) }); }
  });
}

module.exports = { publico, demo, registrar, chasDaLoja, chasDemo, handlesEmEstoque, paraTela };
