'use strict';
/**
 * Página pública do catálogo (CAT-03…06): HTML pronto, montado no servidor, SEM JavaScript (a troca "Por tipo / Por
 * funcionalidade" é só CSS, com dois botões de rádio; a ficha do chá abre num <details>). Pensada para o celular: cartões
 * em 2 colunas, nada rola para o lado, fotos pequenas (o site entrega no tamanho pedido) e carregadas só quando aparecem.
 * Recebe só o que `paraPublico` (src/catalogo.js) deixa passar: nome, tipo, funcionalidades, foto, selo e a ficha do site.
 */
const { fotoOk } = require('./site');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fotoUrl = (u, w) => (/^data:image\/svg\+xml,/.test(u) ? u : u + (u.includes('?') ? '&' : '?') + 'width=' + w);
const fotoValida = (u, demo) => typeof u === 'string' && (fotoOk(u) || (demo && /^data:image\/svg\+xml,/.test(u)));
const wa = (num, txt) => `https://wa.me/${num}?text=${encodeURIComponent(txt)}`;
const FOLHA = '<svg aria-hidden="true" viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="M5 19l7-7"/></svg>';
const BALAO = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg>';
const ROT = { descricao: 'Sobre', beneficios: 'Benefícios', ingredientes: 'Ingredientes', preparo: 'Modo de preparo' };

const brl = (v) => 'R$ ' + (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
/** preço do chá servido no Espaço Gourmet: "Xícara R$ 14,00 · Take away R$ 12,00 · Bule Infusão R$ 29,90" (CAT-18/20) */
// CAT-22: cada chá com o preço do grupo dele (c.xicara/c.take); sem isso, o de "Todos os chás"
const pxDe = (eg, c, k) => (c && c[k] !== undefined ? c[k] : eg[k]);
const precoEg = (eg, c) => [pxDe(eg, c, 'xicara') ? `Xícara ${brl(pxDe(eg, c, 'xicara'))}` : '', pxDe(eg, c, 'take') ? `Take away ${brl(pxDe(eg, c, 'take'))}` : '', ...((c && c.bules) || []).map((b) => `${esc(b.nome)} ${brl(b.preco)}`)].filter(Boolean).join(' · ');
/** foto de comida ou bebida do EG (CAT-20): só a do próprio catálogo (guardada no painel) ou o desenho da apresentação */
const fotoItemOk = (u, demo) => typeof u === 'string' && (/^\/catalogo\/[\w-]+\/eg-foto\?i=[\w.%-]+&v=\d+$/.test(u) || (demo && /^data:image\/svg\+xml,/.test(u)));
/** o "＋ Quero" de quem abre a janela (CAT-19/20): escolhido, vira "✓ Escolhido · mudar" e reabre a janela */
const selJanela = (id) => `<label class="sel sel-q" for="${id}"><span class="s1">＋ Quero</span></label><label class="sel sel-m" for="ok${id}">✓ Escolhido · mudar</label>`;
function cartao(c, ctx) {
  const { whats, demo, loja } = ctx;
  const chave = c.eg ? `${c.nome} (Espaço Gourmet)` : c.nome; // o mesmo nome de EG.nomePedidoCha
  const foto = fotoValida(c.foto, demo)
    ? `<img src="${esc(fotoUrl(c.foto, 360))}" alt="" width="180" height="180" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : `<span class="sem-foto">${FOLHA}<small>${esc(c.tipo)}</small></span>`;
  const zid = ctx.zooms && ctx.zooms.get(c.nome); // CAT-21: tocar na foto abre a foto grande
  const etqs = c.funcs.length ? `<span class="etqs">${c.funcs.map((f) => `<span class="etq">${esc(f)}</span>`).join('')}</span>` : '';
  const ficha = c.ficha ? Object.keys(ROT).filter((k) => c.ficha[k]).map((k) => `<h4>${ROT[k]}</h4><p>${esc(c.ficha[k])}</p>`).join('') : '';
  const quero = whats ? `<a class="bt bt-cha" href="${esc(wa(whats, `Olá! Vi no catálogo da ${loja} e quero o chá ${c.nome}${c.eg ? ' no Espaço Gourmet' : ''}.`))}" rel="noopener" target="_blank">${BALAO}Quero este: falar no WhatsApp</a>` : '';
  const id = ctx.ids && ctx.ids.get(chave);
  const pr = (c.eg && ctx.eg && precoEg(ctx.eg, c) ? `<span class="pr-eg">${precoEg(ctx.eg, c)}</span>` : '')
    + (c.eg && ctx.eg && ctx.eg.comps && ctx.eg.comps.length ? `<span class="pr-comp">${ctx.eg.comps.map((i) => `+ ${esc(i.nome)} ${brl(i.preco)}`).join(' · ')}</span>` : '');
  // "＋ Quero" é um rótulo da caixinha única do chá, que fica no começo do formulário (assim o chá que aparece nas
  // duas vistas e em várias funcionalidades é uma escolha só, e continua escolhido durante a busca)
  // CAT-19: o chá do Espaço Gourmet com opções abre a janela "Como você quer?"; escolhido, o botão reabre a janela
  const sel = !id ? '' : c.eg && ctx.pops && ctx.pops.has(chave)
    ? selJanela(id)
    : `<label class="sel" for="${id}"><span class="s1">＋ Quero</span><span class="s2">✓ Escolhido</span></label>`;
  // CAT-17: uma linha por produto (foto pequena, nome, selo e funcionalidades; tocar abre a ficha) e o "＋ Quero" ao lado
  return `<div class="cha-w"><details class="cha"><summary>${zid ? `<label class="foto zoomavel" for="${zid}" title="Ver a foto grande">${foto}</label>` : `<span class="foto">${foto}</span>`}`
    + `<span class="info"><b class="nome">${esc(c.nome)}</b>${c.ultimas ? '<span class="selo">Últimas unidades</span>' : ''}${etqs}${pr}</span></summary>`
    + `<div class="ficha">${ficha || (whats ? '<p class="nada">A loja conta tudo sobre este chá pelo WhatsApp.</p>' : '<p class="nada">Pergunte na loja sobre este chá.</p>')}${quero}</div></details>${sel}</div>`;
}
function vista(grupos, pre, ctx) {
  return grupos.map((g, i) => `<section id="${pre}${i}" class="grupo"><h2>${esc(g.nome)} <span>· ${g.chas.length} ${g.chas.length === 1 ? 'disponível' : 'disponíveis'}</span></h2>`
    + `<div class="grade">${g.chas.map((c) => cartao(c, ctx)).join('')}</div></section>`).join('');
}
/** a aba "☕ Espaço Gourmet" (CAT-18): os chás servidos com o preço da xícara e do take away e os itens disponíveis com preço */
function vistaEg(eg, ctx) {
  const item = (i) => {
    const id = ctx.ids && ctx.ids.get(i.nome);
    const sel = !id ? '' : ctx.pops && ctx.pops.has(i.nome) ? selJanela(id) : `<label class="sel" for="${id}"><span class="s1">＋ Quero</span><span class="s2">✓ Escolhido</span></label>`;
    // CAT-20: foto e descrição que a equipe pôs na tela
    const foto = fotoItemOk(i.foto, ctx.demo) ? `<span class="foto"><img src="${esc(i.foto)}" alt="" width="64" height="64" loading="lazy" decoding="async"></span>` : '';
    return `<div class="cha-w"><div class="item-eg${foto ? ' com-foto' : ''}">${foto}<span class="info"><b class="nome">${esc(i.nome)}</b>${i.desc ? `<span class="desc">${esc(i.desc)}</span>` : ''}<span class="pr">${brl(i.preco)}</span></span></div>${sel}</div>`;
  };
  const vazio = !eg.chas.length && !eg.secoes.length ? '<p class="vazio">Nada do Espaço Gourmet com essa busca.</p>' : '';
  return `<div class="vista vista-eg" id="todos-eg"><p class="eg-intro">Para tomar aqui ou levar. Os valores são os da loja hoje.</p>${vazio}`
    + (eg.chas.length ? `<section id="e-chas" class="grupo"><h2>Chás servidos aqui <span>· ${eg.chas.length} ${eg.chas.length === 1 ? 'opção' : 'opções'}</span></h2><div class="grade">${eg.chas.map((c) => cartao(c, ctx)).join('')}</div></section>` : '')
    + eg.secoes.map((g, i) => `<section id="e${i}" class="grupo"><h2>${esc(g.nome)} <span>· ${g.itens.length}</span></h2><div class="grade">${g.itens.map(item).join('')}</div></section>`).join('')
    + '</div>';
}
const qtos = (n) => `<span class="c">${n} ${n === 1 ? 'produto' : 'produtos'}</span>`;
const DIF = /^(Acessórios|Chás envasados|Outros)$/; // o que não é chá a granel fica com a borda tracejada
const atalhos = (grupos, pre, total, topo) => `<a class="at on" href="#${topo}"><span>Todos</span>${qtos(total)}</a>`
  + grupos.map((g, i) => `<a class="at${DIF.test(g.nome) ? ' dif' : ''}" href="#${pre}${i}"><span>${esc(g.nome)}</span>${qtos(g.chas.length)}</a>`).join('');
/** CAT-17: os atalhos ficam recolhidos numa linha ("Escolher o tipo ▾") e abrem em grade, sem JavaScript */
const filtro = (cls, rot, grupos, pre, total, topo) => `<details class="fil ${cls}"><summary><span>${rot}<span class="q">${grupos.length} ${grupos.length === 1 ? 'opção' : 'opções'}</span></span></summary>`
  + `<div class="ats">${atalhos(grupos, pre, total, topo)}</div></details>`;

/** horário do estoque em Brasília: "12/12, às 10:40" */
function quando(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}, às ${p.hour}:${p.minute}`;
}

const CSS = `
:root{--fundo:#f6f5f1;--cab:#2f4a3a;--cab-t:#cfdcd3;--tinta:#1f2a24;--apoio:#55635b;--linha:#e3e2db;--etq:#f6eadb;--etq-t:#74450f;--seg:#e7e6e0;--branco:#fff}
*{box-sizing:border-box}
html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--fundo);color:var(--tinta);font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;overflow-wrap:anywhere}
.v-in{position:fixed;top:0;left:0;opacity:0;pointer-events:none}
.cab{background:var(--cab);color:#f6f5f1;padding:14px 16px 12px}
.marca{display:flex;align-items:center;gap:8px;font-weight:700;font-size:15px}
.marca img{width:32px;height:32px;border-radius:8px;object-fit:contain;background:#fff}
h1{margin:4px 0 2px;font-size:20px;line-height:1.2;font-weight:650}
.cab p{margin:0 auto;font-size:12px;color:var(--cab-t)}
.topo{position:sticky;top:0;z-index:5;background:var(--fundo);padding:10px 16px;box-shadow:0 1px 0 var(--linha);display:flex;flex-direction:column;gap:6px}
.topo>*{width:100%;max-width:940px;margin:0 auto}
.cab>*{max-width:940px;margin-left:auto;margin-right:auto}
.org{padding:6px 16px 0;display:flex;flex-direction:column;gap:8px;max-width:972px;margin:0 auto}
.seg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));background:var(--seg);border-radius:12px;padding:4px}
.seg label{min-height:36px;display:flex;align-items:center;justify-content:center;border-radius:9px;font-weight:500;font-size:14px;color:#3f4c45;cursor:pointer;text-align:center;padding:0 6px}
#v-tipo:checked~.org label[for=v-tipo],#v-func:checked~.org label[for=v-func]{background:var(--branco);color:var(--tinta);font-weight:650;box-shadow:0 1px 2px rgba(0,0,0,.08)}
#v-tipo:focus-visible~.org label[for=v-tipo],#v-func:focus-visible~.org label[for=v-func]{outline:2px solid var(--cab);outline-offset:2px}
.fil{background:var(--branco);border:1px solid #d6d5cd;border-radius:12px}
.fil summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:0 14px;font-size:14px;font-weight:600;cursor:pointer}
.fil summary::-webkit-details-marker{display:none}
.fil summary::after{content:"▾";color:var(--apoio)}
.fil[open] summary::after{content:"▴"}
.fil[open] summary{border-bottom:1px solid var(--linha)}
.fil summary:focus-visible{outline:2px solid var(--cab);outline-offset:2px}
.fil .q{font-weight:400;color:var(--apoio);font-size:13px;margin-left:6px}
.ats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;padding:10px}
@media (min-width:700px){.ats{grid-template-columns:repeat(5,minmax(0,1fr))}}
.at{font-size:13px;font-weight:600;line-height:1.2;padding:6px 10px;border-radius:10px;background:var(--branco);border:1px solid #d6d5cd;color:#2f3a33;text-decoration:none;min-height:44px;display:flex;flex-direction:column;justify-content:center;gap:1px}
.at .c{font-size:11px;font-weight:400;color:var(--apoio)}
.at.dif{border-style:dashed}
.at.on{background:var(--cab);border-color:var(--cab);color:#fff}
.at.on .c{color:var(--cab-t)}
.at-func,.vista-func,.vista-eg{display:none}
#v-eg:checked~main .vista-eg{display:flex}
#v-eg:checked~main .vista-tipo,#v-eg:checked~.org .fil{display:none!important}
.seg.seg3{grid-template-columns:repeat(3,minmax(0,1fr))}
.seg3 label{font-size:13px;line-height:1.2;padding:2px 4px}
#v-eg:checked~.org label[for=v-eg]{background:var(--branco);color:var(--tinta);font-weight:650;box-shadow:0 1px 2px rgba(0,0,0,.08)}
#v-eg:focus-visible~.org label[for=v-eg]{outline:2px solid var(--cab);outline-offset:2px}
.eg-intro{margin:0;font-size:13px;color:var(--apoio)}
.item-eg{flex:1;min-width:0;display:flex;align-items:center;gap:10px;padding:10px 0 10px 14px}
.item-eg.com-foto{padding-left:8px}
.item-eg .pr{font-size:13px;color:var(--apoio)}
.item-eg .desc{font-size:13px;color:var(--apoio);line-height:1.35}
.pr-eg{font-size:12.5px;font-weight:600;color:var(--cab)}
.pr-comp{font-size:12.5px;color:var(--apoio)}
.egnav{display:none;gap:8px}
#v-eg:checked~.topo .egnav{display:flex}
.egnav a{flex:1 1 0;min-width:0;min-height:38px;display:flex;align-items:center;justify-content:center;gap:6px;padding:0 8px;border-radius:999px;background:var(--branco);border:1px solid var(--linha);color:var(--tinta);text-decoration:none;font-size:13.5px;font-weight:600;white-space:nowrap}
.egnav a span{font-weight:500;color:var(--apoio);font-size:12.5px}
.egnav a:active{background:var(--seg)}
.vista-eg .grupo{scroll-margin-top:150px}
.ok-in{position:fixed;top:0;left:0;opacity:0;width:1px;height:1px;pointer-events:none}
.sel.sel-m{display:none;background:var(--cab);border-color:var(--cab);color:#fff}
.pop-bg{display:none;position:fixed;inset:0;z-index:30;align-items:flex-end;justify-content:center}
.pop-fora{position:absolute;inset:0;background:rgba(20,30,25,.45);cursor:pointer}
.pop{position:relative;width:100%;max-width:520px;max-height:88vh;overflow-y:auto;background:var(--branco);border-radius:18px 18px 0 0;padding:18px 18px 16px;display:flex;flex-direction:column;gap:10px;box-shadow:0 -6px 24px rgba(0,0,0,.15)}
.pop h3{margin:0;font-size:18px;line-height:1.25}
.pop .sub{margin:-4px 0 0;font-size:13px;color:var(--apoio)}
.pop .rot{font-size:13px;font-weight:650;color:var(--cab);margin-top:4px}
.pop .ln{display:flex;align-items:center;gap:12px;min-height:56px;padding:6px 8px 6px 14px;border:1px solid var(--linha);border-radius:12px}
.pop .ln:has(option:checked:not([value=""])){border-color:var(--cab);background:#eef4f0}
.pop .ln .t{flex:1;min-width:0;display:flex;flex-direction:column}
.pop .ln b{font-size:15px;font-weight:600}
.pop .ln .t span{font-size:13px;color:var(--apoio)}
.pop .ln select{flex:none;width:76px;min-height:44px;border-radius:10px;border:1px solid #cfd6d1;background:var(--branco);font:inherit;font-size:17px;font-weight:600;padding:0 8px;color:var(--tinta)}
.pop .ln:has(option:checked:not([value=""])) select{border-color:var(--cab)}
.pop .pronto{margin-top:4px;min-height:48px;border-radius:12px;background:var(--cab);color:#fff;font-size:16px;font-weight:600;display:flex;align-items:center;justify-content:center;cursor:pointer}
.pop .tirar{align-self:center;padding:6px;font-size:14px;color:var(--apoio);text-decoration:underline;cursor:pointer}
#v-func:checked~.org .at-func{display:block}
#v-func:checked~main .vista-func{display:flex}
#v-func:checked~.org .at-tipo,#v-func:checked~main .vista-tipo{display:none}
main{padding:14px 16px;max-width:972px;margin:0 auto}
.vista{flex-direction:column;gap:20px}
.vista-tipo{display:flex}
.grupo{scroll-margin-top:76px}
h2{margin:0 0 8px;font-size:17px;font-weight:650}
h2 span{font-size:14px;font-weight:500;color:var(--apoio)}
.grade{display:grid;grid-template-columns:minmax(0,1fr);background:var(--branco);border:1px solid var(--linha);border-radius:12px;overflow:hidden}
@media (min-width:700px){.grade{grid-template-columns:repeat(2,minmax(0,1fr))}}
.cha-w{min-width:0;display:flex;align-items:center;border-bottom:1px solid var(--linha);margin-bottom:-1px}
.cha-w:has(.cha[open]){grid-column:1/-1;flex-direction:column;align-items:stretch}
.cha{flex:1;min-width:0}
.sel{flex:none;min-height:40px;display:flex;align-items:center;justify-content:center;margin:0 10px 0 6px;padding:0 14px;border:1px solid #cfe0d5;border-radius:999px;background:#e6efe9;font-size:14px;font-weight:600;color:var(--cab);cursor:pointer;text-align:center;white-space:nowrap}
.cha-w:has(.cha[open]) .sel{margin:0 12px 12px;min-height:44px}
.sel .s2{display:none}
.sel-in{position:fixed;top:0;left:0;opacity:0;width:1px;height:1px;pointer-events:none}
form{counter-reset:sel}
.sel-in:checked{counter-increment:sel}
.busca{display:flex;gap:8px}
.busca input{flex:1;min-width:0;min-height:44px;border:1px solid #cfcdc4;border-radius:12px;padding:0 14px;font:inherit;background:var(--branco);color:var(--tinta)}
.busca input:focus{outline:2px solid var(--cab);outline-offset:1px}
.bt-b{min-height:44px;border:0;border-radius:12px;background:var(--cab);color:#fff;font:inherit;font-weight:600;padding:0 16px;cursor:pointer}
.res{margin:0;font-size:14px;color:var(--apoio)}
.lk{border:0;background:none;padding:4px 2px;font:inherit;color:var(--cab);text-decoration:underline;cursor:pointer}
.rod .esc,.rod .env{display:none}
.esc{flex-wrap:wrap;gap:6px;align-items:center;max-height:28vh;overflow:auto;font-size:13px}
.esc-t{font-weight:600;width:100%}
.esc-t .n::after{content:counter(sel)}
.chip{display:none;align-items:center;gap:4px;font-size:13px;padding:5px 10px;border-radius:999px;background:#e6efe9;color:var(--cab);font-weight:600;cursor:pointer;min-height:32px}
button.bt{border:0;width:100%;font:inherit;font-weight:600;cursor:pointer}
.cha summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:10px;padding:8px 0 8px 8px}
.cha summary::-webkit-details-marker{display:none}
.cha summary:focus-visible{outline:2px solid var(--cab);outline-offset:-2px;border-radius:10px}
.foto{position:relative;display:block;flex:none;width:64px;aspect-ratio:1/1;background:#ece7df;border-radius:8px;overflow:hidden}
.cha[open] .foto{width:120px}
.foto img{width:100%;height:100%;object-fit:cover;display:block}
.sem-foto{width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:#6d6252}
.sem-foto small{font-size:9px;text-align:center;line-height:1.1}
.sem-foto svg{width:22px;height:22px}
.selo{font-size:11px;font-weight:700;color:var(--etq-t)}
.info{display:flex;flex-direction:column;gap:3px;min-width:0}
.nome{font-size:14px;line-height:1.25}
.etqs{display:flex;gap:4px;flex-wrap:wrap}
.etq{font-size:11px;font-weight:600;padding:1px 7px;border-radius:999px;background:var(--etq);color:var(--etq-t)}
.cha:not([open]) .etq:nth-child(n+4){display:none}
.ficha{padding:0 16px 14px;font-size:14px}
.ficha h4{margin:14px 0 4px;font-size:14px}
.ficha p{margin:0;white-space:pre-line;color:#33403a}
.ficha .nada{margin-top:6px;color:var(--apoio)}
.bt{min-height:48px;border-radius:12px;background:var(--cab);color:#fff;font-weight:600;font-size:15px;text-decoration:none;display:flex;align-items:center;justify-content:center;gap:8px;padding:0 14px;text-align:center}
.bt-cha{margin-top:16px}
.vazio{background:var(--branco);border:1px solid var(--linha);border-radius:14px;padding:22px;text-align:center;color:var(--apoio)}
.rod{position:sticky;bottom:0;padding:8px 16px 10px;background:var(--branco);border-top:1px solid var(--linha);display:flex;flex-direction:column;gap:6px}
.rod p{margin:0 auto;font-size:11px;color:var(--apoio);text-align:center}
.rod>*{width:100%;max-width:520px;margin-left:auto;margin-right:auto}
.zoomavel{cursor:zoom-in}
.zoomavel::after{content:"🔍";position:absolute;right:2px;bottom:2px;font-size:10px;line-height:1;padding:3px;border-radius:999px;background:rgba(255,255,255,.92)}
.zoom-in{position:fixed;top:0;left:0;opacity:0;width:1px;height:1px;pointer-events:none}
.zoom{display:none;position:fixed;inset:0;z-index:40;align-items:center;justify-content:center;padding:14px}
.zoom-in:checked+.zoom{display:flex}
.zoom-fora{position:absolute;inset:0;background:rgba(20,30,25,.85);cursor:zoom-out}
.zbox{position:relative;width:100%;max-width:520px;max-height:100%;overflow-y:auto;background:var(--branco);border-radius:16px;display:flex;flex-direction:column}
.zr{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}
.zbig{position:relative;background:#fff;aspect-ratio:1/1;max-height:62vh;display:flex;align-items:center;justify-content:center}
.zim{display:none;width:100%;height:100%;object-fit:contain}
.zbig .zim:first-child{display:block}
.zr:checked~.zbig .zim{display:none}
.zr:nth-of-type(1):checked~.zbig .zim:nth-child(1),.zr:nth-of-type(2):checked~.zbig .zim:nth-child(2),.zr:nth-of-type(3):checked~.zbig .zim:nth-child(3),.zr:nth-of-type(4):checked~.zbig .zim:nth-child(4){display:block}
.zx{position:absolute;top:10px;right:10px;width:40px;height:40px;border-radius:999px;background:var(--branco);box-shadow:0 1px 4px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;font-size:18px;cursor:pointer}
.zths{display:flex;gap:8px;padding:10px 14px 0}
.zth{width:56px;height:56px;border-radius:8px;border:2px solid var(--linha);overflow:hidden;cursor:pointer;flex:none}
.zth img{width:100%;height:100%;object-fit:cover;display:block}
.zr:nth-of-type(1):checked~.zths .zth:nth-child(1),.zr:nth-of-type(2):checked~.zths .zth:nth-child(2),.zr:nth-of-type(3):checked~.zths .zth:nth-child(3),.zr:nth-of-type(4):checked~.zths .zth:nth-child(4){border-color:var(--cab)}
.zinfo{padding:12px 14px 14px;display:flex;flex-direction:column;gap:2px}
.zinfo b{font-size:16px;line-height:1.25}
.zinfo small{font-size:12.5px;color:var(--apoio)}
.zac{display:flex;gap:8px;margin-top:10px}
.zac>*{flex:1 1 0;min-width:0;margin:0}
.zfe{min-height:44px;border:1px solid var(--cab);border-radius:12px;color:var(--cab);font-weight:600;display:flex;align-items:center;justify-content:center;cursor:pointer}
.zac .sel{min-height:44px;border-radius:12px}
.demo{background:#fff4cc;color:#5c4400;font-size:13px;text-align:center;padding:8px 16px}
`;

/**
 * CAT-19/20 (mockups aprovados pelo dono em 13/12/2026): a janela "Como você quer?" de cada chá e de cada comida ou bebida
 * do Espaço Gourmet, sem JavaScript. Ao marcar "＋ Quero" (#sN) ela aparece enquanto a caixa "Pronto" (#okN) está
 * desmarcada; "Pronto" marca a caixa e fecha; "Tirar … da lista" desmarca. Cada linha tem a quantidade (0 a 10): no chá,
 * na xícara, take away, cada bule do tipo do chá e cada complemento (pode misturar: 2 na xícara e 1 bule); na comida e na
 * bebida, só a quantidade. Vai no formulário como "o" = "<nome>|<opção>|<quantidade>" (EG.detalhePedido).
 */
function janelas(pops, eg, ops, prontos) {
  const chas = new Map(eg.chas.map((c) => [`${c.nome} (Espaço Gourmet)`, c]));
  const itens = new Map(eg.secoes.flatMap((g) => g.itens.map((i) => [i.nome, i])));
  return [...pops].map(([nome, id]) => {
    const c = chas.get(nome), it = itens.get(nome);
    if (!c && !it) return '';
    const titulo = c ? c.nome : it.nome;
    const ja = new Map([...ops].filter((o) => o.startsWith(nome + '|')).map((o) => { const j = o.lastIndexOf('|'); return [o.slice(nome.length + 1, j), Number(o.slice(j + 1))]; }));
    const px = c ? pxDe(eg, c, 'xicara') : null, pt = c ? pxDe(eg, c, 'take') : null;
    const servir = c ? [px ? ['x', 'Na xícara', brl(px) + ' cada'] : null, pt ? ['t', 'Take away', brl(pt) + ' cada'] : null,
      ...(c.bules || []).map((b) => ['b:' + b.nome, b.nome, brl(b.preco) + ' cada'])].filter(Boolean) : [];
    const linhas = c ? (servir.length ? servir : [['q', 'Quantidade', '']]) : [['q', 'Quantidade', brl(it.preco) + ' cada']];
    const padrao = ja.size ? null : linhas[0][0];
    const ln = (v, rot, pr) => {
      const q = ja.has(v) ? ja.get(v) : v === padrao ? 1 : 0;
      return `<label class="ln"><span class="t"><b>${esc(rot)}</b>${pr ? `<span>${esc(pr)}</span>` : ''}</span><select name="o" aria-label="Quantidade: ${esc(rot)}">`
        + `<option value=""${q ? '' : ' selected'}>0</option>${Array.from({ length: 10 }, (_, k) => k + 1).map((n) => `<option value="${esc(`${nome}|${v}|${n}`)}"${n === q ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
    };
    const comps = c ? (eg.comps || []) : [];
    const sub = !c ? 'Quantos você quer? Escolha e toque em Pronto.'
      : `Escolha quantos de cada. Pode misturar: ${linhas.length > 1 ? `2 ${linhas[0][0] === 'x' ? 'na xícara' : linhas[0][1]} e 1 ${linhas[1][0] === 't' ? 'take away' : linhas[1][1]}` : '2 de um e 1 de outro'}, por exemplo.`;
    return `<input class="ok-in" type="checkbox" name="p" id="ok${id}" value="${esc(nome)}" aria-label="Pronto: ${esc(titulo)}"${prontos.has(nome) ? ' checked' : ''}>`
      + `<div class="pop-bg" id="p${id}" role="dialog" aria-label="${esc(titulo)}: como você quer?"><label class="pop-fora" for="ok${id}" aria-hidden="true"></label><div class="pop">`
      + `<h3>${esc(titulo)}</h3><p class="sub">${sub}</p>`
      + (c && servir.length ? '<div class="rot">Servir</div>' : '') + linhas.map(([v, rot, pr]) => ln(v, rot, pr)).join('')
      + (comps.length ? `<div class="rot">Complementos</div>${comps.map((i) => ln('+' + i.nome, i.nome, '+ ' + brl(i.preco) + ' cada')).join('')}` : '')
      + `<label class="pronto" for="ok${id}">Pronto</label><label class="tirar" for="${id}">Tirar ${c ? 'este chá' : 'este item'} da lista</label></div></div>`;
  }).join('');
}
/**
 * CAT-21 (mockup aprovado pelo dono, 15/12/2026): tocar na foto do produto abre a foto grande, sem JavaScript. Cada produto com
 * foto tem uma caixinha (#zN, sem nome: não vai no formulário) e logo depois a janela (`.zoom-in:checked+.zoom`). As fotos
 * do site (até 4) trocam pelas miniaturas (rádios fora do formulário, form="sem-envio"); a grande só carrega quando a janela abre.
 * "＋ Quero" na janela marca a mesma caixinha do produto (o chá do Espaço Gourmet, que tem a janela "Como você quer?", não leva).
 */
function zooms(zs, ctx) {
  return [...zs].map(([nome, { id, c }]) => {
    const fotos = (c.fotos && c.fotos.length ? c.fotos : [c.foto]).filter((u) => fotoValida(u, ctx.demo)).slice(0, 4);
    if (!fotos.length) return '';
    const sid = ctx.ids && ctx.ids.get(nome), pop = ctx.pops && ctx.pops.has(nome);
    const radios = fotos.length > 1 ? fotos.map((u, k) => `<input class="zr" type="radio" form="sem-envio" name="${id}r" id="${id}r${k}" aria-label="Foto ${k + 1} de ${fotos.length}"${k ? '' : ' checked'}>`).join('') : '';
    const grandes = fotos.map((u) => `<img class="zim" src="${esc(fotoUrl(u, 900))}" alt="${esc(nome)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`).join('');
    const minis = fotos.length > 1 ? `<div class="zths">${fotos.map((u, k) => `<label class="zth" for="${id}r${k}" title="Foto ${k + 1}"><img src="${esc(fotoUrl(u, 160))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></label>`).join('')}</div>` : '';
    const quero = sid && !pop ? `<label class="sel zq" for="${sid}"><span class="s1">＋ Quero</span><span class="s2">✓ Escolhido</span></label>` : '';
    return `<input class="zoom-in" type="checkbox" id="${id}" aria-label="Ver a foto grande: ${esc(nome)}">`
      + `<div class="zoom" role="dialog" aria-label="${esc(nome)}: foto"><label class="zoom-fora" for="${id}" aria-hidden="true"></label><div class="zbox">${radios}`
      + `<div class="zbig">${grandes}<label class="zx" for="${id}" title="Fechar">✕</label></div>${minis}`
      + `<div class="zinfo"><b>${esc(nome)}</b><small>${esc(c.tipo || '')}${fotos.length > 1 ? ` · ${fotos.length} fotos` : ''} · foto do site da Tea Shop</small>`
      + `<div class="zac"><label class="zfe" for="${id}">Fechar</label>${quero}</div></div></div></div>`;
  }).join('');
}
/** CAT-19: submenu fixo da aba do Espaço Gourmet (Chás servidos · Bebidas · Para comer), só com as partes que existem */
function navEg(eg) {
  if (!eg) return '';
  const partes = [eg.chas.length ? ['e-chas', 'Chás servidos', eg.chas.length] : null, ...eg.secoes.map((g, i) => [`e${i}`, g.nome, g.itens.length])].filter(Boolean);
  return partes.length > 1 ? `<nav class="egnav" aria-label="Partes do Espaço Gourmet">${partes.map(([h, n, q]) => `<a href="#${h}">${esc(n)}<span>${q}</span></a>`).join('')}</nav>` : '';
}

/**
 * a página inteira. d: { loja, logo (url ou null), em (ISO do estoque), pub (os chás que aparecem, já com a busca), todos (todos
 * os chás do catálogo: a caixinha de cada um), grupos (agrupar de pub), ordem, whats, demo, q (busca), sel ([nomes escolhidos]),
 * ocultos ({ nome: valor } que a busca precisa manter, ex.: os da apresentação) }
 * Tudo dentro de um formulário GET sem JavaScript: "Buscar" recarrega com ?q= e os escolhidos; "Enviar" vai ao servidor,
 * que abre o WhatsApp da loja com a lista (CAT-12/13).
 */
function pagina(d) {
  const todos = d.todos || d.pub, sel = new Set(d.sel || []), q = d.q || '';
  const nomes = [...new Set([...todos.map((c) => c.nome), ...(d.egNomes || [])])];
  const ids = d.whats ? new Map(nomes.map((n, i) => [n, 's' + i])) : null;
  const egT = d.egTodo || d.eg;
  // CAT-19/20: todo chá, comida e bebida do Espaço Gourmet abre a janela da quantidade (com WhatsApp da loja)
  const pops = ids && egT ? new Map([...egT.chas.map((c) => `${c.nome} (Espaço Gourmet)`), ...egT.secoes.flatMap((g) => g.itens.map((i) => i.nome))].filter((n) => ids.has(n)).map((n) => [n, ids.get(n)])) : null;
  // CAT-21: uma janela da foto grande por produto com foto (por nome: o mesmo chá nas duas vistas e no Espaço Gourmet)
  const zs = new Map();
  for (const c of [...d.pub, ...((d.eg && d.eg.chas) || [])]) if (!zs.has(c.nome) && fotoValida(c.foto, !!d.demo)) zs.set(c.nome, { id: 'z' + zs.size, c });
  const ctx = { whats: d.whats, demo: !!d.demo, loja: d.loja, ids, eg: d.eg, pops, zooms: new Map([...zs].map(([n, z]) => [n, z.id])) };
  const total = d.pub.length, func = d.ordem === 'func', eg = d.eg || null, naEg = !!eg && d.ordem === 'eg';
  const atual = quando(d.em);
  const titulo = todos.some((c) => c.acess) ? 'Nossos chás e acessórios de hoje' : 'Nossos chás de hoje';
  const caixas = ids ? [...ids].map(([nome, id]) => `<input class="sel-in" type="checkbox" name="c" id="${id}" value="${esc(nome)}" aria-label="Quero ${esc(nome)}"${sel.has(nome) ? ' checked' : ''}>`).join('') : '';
  // estado de cada escolha (o cartão marcado e o nome na lista do rodapé), sem JavaScript: uma regra por chá
  const css = ids && ids.size ? [...ids.values()].map((id) => `#${id}:checked~main [for=${id}],#${id}:checked~.zoom [for=${id}]`).join(',') + '{background:var(--cab);border-color:var(--cab);color:#fff}'
    + [...ids.values()].map((id) => `#${id}:checked~main [for=${id}] .s1,#${id}:checked~.zoom [for=${id}] .s1`).join(',') + '{display:none}'
    + [...ids.values()].map((id) => `#${id}:checked~main [for=${id}] .s2,#${id}:checked~.zoom [for=${id}] .s2`).join(',') + '{display:inline}'
    + [...ids.values()].map((id) => `#${id}:checked~.rod [for=${id}]`).join(',') + '{display:inline-flex}'
    + '.sel-in:checked~.rod .esc,.sel-in:checked~.rod .env{display:flex}.sel-in:checked~.rod .geral,.sel-in:checked~.rod p{display:none}'
    + (pops && pops.size ? [...pops.values()].map((id) => `#${id}:checked~#ok${id}:not(:checked)~#p${id}`).join(',') + '{display:flex}'
      + [...pops.values()].map((id) => `#${id}:checked~main .sel-q[for=${id}]`).join(',') + '{display:none}'
      + [...pops.values()].map((id) => `#${id}:checked~main .sel-m[for=ok${id}]`).join(',') + '{display:flex}' : '') : '';
  const nada = q ? `<p class="vazio">Nenhum chá com "${esc(q)}" agora. <button class="lk" type="submit" name="limpar" value="1">Ver todos os chás</button></p>`
    : '<p class="vazio">Estamos repondo os chás. Fale com a loja pelo WhatsApp para saber o que chega.</p>';
  const corpo = (total
    ? `<div class="vista vista-tipo" id="todos-tipo">${vista(d.grupos.tipos, 't', ctx)}</div><div class="vista vista-func" id="todos-func">${vista(d.grupos.funcs, 'f', ctx)}</div>`
    : eg ? `<div class="vista vista-tipo">${nada}</div><div class="vista vista-func">${nada}</div>` : nada)
    + (eg ? vistaEg(eg, ctx) : '');
  const ocultos = Object.entries(d.ocultos || {}).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
  const chips = ids ? [...ids].map(([nome, id]) => `<label class="chip" for="${id}">${esc(nome)} <span aria-hidden="true">✕</span></label>`).join('') : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#2f4a3a">`
    + `<title>${titulo} · ${esc(d.loja)}</title><style>${CSS}${css}</style></head><body>`
    + (d.demo ? '<p class="demo">Apresentação: chás e loja fictícios.</p>' : '')
    + `<form method="get" action="${esc(d.acao || '')}">${ocultos}`
    + `<input class="v-in" type="radio" name="v" value="tipo" id="v-tipo" aria-label="Por tipo"${func || naEg ? '' : ' checked'}><input class="v-in" type="radio" name="v" value="func" id="v-func" aria-label="Por funcionalidade"${func ? ' checked' : ''}>`
    + (eg ? `<input class="v-in" type="radio" name="v" value="eg" id="v-eg" aria-label="Espaço Gourmet"${naEg ? ' checked' : ''}>` : '')
    + caixas + (pops && pops.size ? janelas(pops, egT, new Set(d.ops || []), new Set(d.prontos || [])) : '') + zooms(zs, ctx)
    + `<header class="cab"><div class="marca">${d.logo ? `<img src="${esc(d.logo)}" alt="">` : ''}<span>${esc(d.loja)}</span></div>`
    + `<h1>${titulo}</h1><p>Só o que temos em estoque agora.${atual ? ` Atualizado em ${atual}.` : ''}</p></header>`
    + `<div class="topo"><div class="busca"><input type="search" name="q" value="${esc(q)}" maxlength="60" placeholder="Buscar por nome ou ingrediente (ex.: camomila)" aria-label="Buscar por nome ou ingrediente"><button class="bt-b" type="submit">Buscar</button></div>${navEg(eg)}`
    + (q ? `<p class="res">${total} ${total === 1 ? 'chá' : 'chás'} com "${esc(q)}" · <button class="lk" type="submit" name="limpar" value="1">limpar a busca</button></p>` : '')
    + `</div><nav class="org" aria-label="Organizar os produtos">`
    + (total || eg ? `<div class="seg${eg ? ' seg3' : ''}"><label for="v-tipo">Por tipo</label><label for="v-func">Por funcionalidade</label>${eg ? '<label for="v-eg">☕ Espaço Gourmet</label>' : ''}</div>` : '')
    + (total ? filtro('at-tipo', 'Escolher o tipo', d.grupos.tipos, 't', total, 'todos-tipo') + filtro('at-func', 'Escolher a funcionalidade', d.grupos.funcs, 'f', total, 'todos-func') : '')
    + `</nav><main>${corpo}</main>`
    + `<footer class="rod">`
    + (ids ? `<div class="esc"><span class="esc-t">Seus chás (<span class="n"></span>) · toque para tirar</span>${chips}</div>`
      + `<button class="bt env" type="submit" name="acao" value="enviar">${BALAO}Enviar meus chás para a loja</button>` : '')
    + (d.whats ? `<a class="bt geral" href="${esc(wa(d.whats, `Olá! Vi o catálogo da ${d.loja} e quero saber mais.`))}" rel="noopener" target="_blank">${BALAO}Quero um destes: falar no WhatsApp</a>` : '')
    + `<p>${d.whats ? 'Toque em "Quero" nos produtos que quiser e envie a lista para a loja. Os valores a loja informa pelo WhatsApp.' : 'Os valores a loja informa no atendimento.'}</p></footer></form></body></html>`;
}

/**
 * CAT-13: lista pronta. O WhatsApp abre pelo toque da cliente (num redirecionamento automático o Android mostra a
 * página "Abrir app" do site do WhatsApp em vez de abrir o aplicativo). whatsapp:// abre o aplicativo; wa.me fica de reserva.
 */
function paginaPronta({ loja, msg, whats, voltar, demo }) {
  const txt = encodeURIComponent(msg);
  const app = `whatsapp://send?phone=${whats}&text=${txt}`, web = `https://wa.me/${whats}?text=${txt}`;
  const botoes = demo
    ? `<p class="aviso">Apresentação: na loja de verdade, o botão abaixo abre o WhatsApp da loja com esta mensagem (a cliente só aperta enviar).</p><span class="bt">${BALAO}Abrir no WhatsApp</span>`
    : `<a class="bt" href="${esc(app)}">${BALAO}Abrir no WhatsApp</a><p class="alt">Não abriu? <a href="${esc(web)}">Toque aqui</a>.</p>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>Sua lista · ${esc(loja)}</title><style>
:root{--fundo:#f6f5f1;--cab:#2f4a3a;--tinta:#1f2a24;--apoio:#55635b;--linha:#e3e2db}
*{box-sizing:border-box}body{margin:0;background:var(--fundo);color:var(--tinta);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:520px;margin:0 auto;padding:28px 16px 40px}h1{font-size:26px;line-height:1.2;margin:0 0 6px}p{margin:0 0 14px;color:var(--apoio)}
pre{white-space:pre-wrap;background:#fff;border:1px solid var(--linha);border-radius:12px;padding:16px;font:inherit;color:var(--tinta);margin:0 0 18px}
.bt{min-height:52px;border-radius:12px;background:var(--cab);color:#fff;font-weight:600;font-size:16px;text-decoration:none;display:flex;align-items:center;justify-content:center;gap:8px;padding:0 14px}
.alt{text-align:center;margin-top:12px}.alt a,.volta{color:var(--tinta)}.volta{display:inline-block;margin-top:22px}.aviso{background:#fff4cc;color:#5c4400;border-radius:10px;padding:10px 12px}
</style></head><body><main><h1>Sua lista está pronta</h1><p>Toque no botão para mandar para a ${esc(loja)}.</p><pre>${esc(msg)}</pre>${botoes}<a class="volta" href="${esc(voltar)}">← Voltar ao catálogo</a></main></body></html>`;
}

module.exports = { pagina, paginaPronta, quando, esc };
