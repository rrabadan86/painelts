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

function cartao(c, { whats, demo, loja }) {
  const foto = fotoValida(c.foto, demo)
    ? `<img src="${esc(fotoUrl(c.foto, 360))}" alt="" width="180" height="180" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : `<span class="sem-foto">${FOLHA}<small>${esc(c.tipo)}</small></span>`;
  const etqs = c.funcs.length ? `<span class="etqs">${c.funcs.map((f) => `<span class="etq">${esc(f)}</span>`).join('')}</span>` : '';
  const ficha = c.ficha ? Object.keys(ROT).filter((k) => c.ficha[k]).map((k) => `<h4>${ROT[k]}</h4><p>${esc(c.ficha[k])}</p>`).join('') : '';
  const quero = whats ? `<a class="bt bt-cha" href="${esc(wa(whats, `Olá! Vi no catálogo da ${loja} e quero o chá ${c.nome}.`))}" rel="noopener" target="_blank">${BALAO}Quero este: falar no WhatsApp</a>` : '';
  return `<details class="cha"><summary><span class="foto">${foto}${c.ultimas ? '<span class="selo">Últimas unidades</span>' : ''}</span>`
    + `<span class="info"><b class="nome">${esc(c.nome)}</b>${etqs}<span class="mais">Ver detalhes</span></span></summary>`
    + `<div class="ficha">${ficha || (whats ? '<p class="nada">A loja conta tudo sobre este chá pelo WhatsApp.</p>' : '<p class="nada">Pergunte na loja sobre este chá.</p>')}${quero}</div></details>`;
}
function vista(grupos, pre, ctx) {
  return grupos.map((g, i) => `<section id="${pre}${i}" class="grupo"><h2>${esc(g.nome)} <span>· ${g.chas.length} ${g.chas.length === 1 ? 'disponível' : 'disponíveis'}</span></h2>`
    + `<div class="grade">${g.chas.map((c) => cartao(c, ctx)).join('')}</div></section>`).join('');
}
const atalhos = (grupos, pre, total, topo) => `<a class="at on" href="#${topo}">Todos · ${total}</a>`
  + grupos.map((g, i) => `<a class="at" href="#${pre}${i}">${esc(g.nome)} · ${g.chas.length}</a>`).join('');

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
.v-in{position:absolute;opacity:0;pointer-events:none}
.cab{background:var(--cab);color:#f6f5f1;padding:26px 20px 22px}
.marca{display:flex;align-items:center;gap:10px;font-weight:700;font-size:18px}
.marca img{width:40px;height:40px;border-radius:10px;object-fit:contain;background:#fff}
h1{margin:12px 0 4px;font-size:28px;line-height:1.15;font-weight:650}
.cab p{margin:0 auto;font-size:14px;color:var(--cab-t)}
.cab>*{max-width:940px;margin-left:auto;margin-right:auto}
.org{padding:16px 20px 0;display:flex;flex-direction:column;gap:12px;max-width:980px;margin:0 auto}
.seg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));background:var(--seg);border-radius:12px;padding:4px}
.seg label{min-height:42px;display:flex;align-items:center;justify-content:center;border-radius:9px;font-weight:500;font-size:14px;color:#3f4c45;cursor:pointer;text-align:center;padding:0 6px}
#v-tipo:checked~.org label[for=v-tipo],#v-func:checked~.org label[for=v-func]{background:var(--branco);color:var(--tinta);font-weight:650;box-shadow:0 1px 2px rgba(0,0,0,.08)}
#v-tipo:focus-visible~.org label[for=v-tipo],#v-func:focus-visible~.org label[for=v-func]{outline:2px solid var(--cab);outline-offset:2px}
.ats{display:flex;gap:8px;flex-wrap:wrap}
.at{font-size:13px;padding:8px 12px;border-radius:999px;background:var(--branco);border:1px solid #d6d5cd;color:#2f3a33;text-decoration:none;min-height:36px;display:inline-flex;align-items:center}
.at.on{background:var(--cab);border-color:var(--cab);color:#fff;font-weight:600}
.at-func,.vista-func{display:none}
#v-func:checked~.org .at-func,#v-func:checked~main .vista-func{display:flex}
#v-func:checked~.org .at-tipo,#v-func:checked~main .vista-tipo{display:none}
main{padding:20px;max-width:980px;margin:0 auto}
.vista{flex-direction:column;gap:28px}
.vista-tipo{display:flex}
.grupo{scroll-margin-top:12px}
h2{margin:0 0 12px;font-size:20px;font-weight:650}
h2 span{font-size:14px;font-weight:500;color:var(--apoio)}
.grade{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
@media (min-width:700px){.grade{grid-template-columns:repeat(4,minmax(0,1fr))}}
.cha{background:var(--branco);border:1px solid var(--linha);border-radius:14px;overflow:hidden;min-width:0}
.cha[open]{grid-column:1/-1}
.cha summary{list-style:none;cursor:pointer;display:block}
.cha summary::-webkit-details-marker{display:none}
.cha summary:focus-visible{outline:2px solid var(--cab);outline-offset:-2px;border-radius:14px}
.foto{position:relative;display:block;aspect-ratio:1/1;background:#ece7df}
.cha[open] .foto{max-width:260px;margin:0 auto}
.foto img{width:100%;height:100%;object-fit:cover;display:block}
.sem-foto{width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:#6d6252}
.sem-foto small{font-size:12px}
.selo{position:absolute;left:8px;top:8px;font-size:12px;font-weight:700;padding:3px 8px;border-radius:999px;background:var(--branco);color:var(--etq-t);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.info{display:flex;flex-direction:column;gap:6px;padding:10px 12px 12px}
.nome{font-size:14px;line-height:1.3}
.etqs{display:flex;gap:4px;flex-wrap:wrap}
.etq{font-size:12px;font-weight:600;padding:3px 8px;border-radius:999px;background:var(--etq);color:var(--etq-t)}
.mais{font-size:12px;color:var(--apoio);text-decoration:underline}
.cha[open] .mais{display:none}
.ficha{padding:0 16px 16px;font-size:14px}
.ficha h4{margin:14px 0 4px;font-size:14px}
.ficha p{margin:0;white-space:pre-line;color:#33403a}
.ficha .nada{margin-top:6px;color:var(--apoio)}
.bt{min-height:48px;border-radius:12px;background:var(--cab);color:#fff;font-weight:600;font-size:15px;text-decoration:none;display:flex;align-items:center;justify-content:center;gap:8px;padding:0 14px;text-align:center}
.bt-cha{margin-top:16px}
.vazio{background:var(--branco);border:1px solid var(--linha);border-radius:14px;padding:22px;text-align:center;color:var(--apoio)}
.rod{position:sticky;bottom:0;padding:12px 20px 18px;background:var(--branco);border-top:1px solid var(--linha);display:flex;flex-direction:column;gap:6px}
.rod p{margin:0 auto;font-size:12px;color:var(--apoio);text-align:center}
.rod>*{width:100%;max-width:520px;margin-left:auto;margin-right:auto}
.demo{background:#fff4cc;color:#5c4400;font-size:13px;text-align:center;padding:8px 16px}
`;

/** a página inteira. d: { loja, logo (url ou null), em (ISO do estoque), pub ([…] de paraPublico), grupos (agrupar), ordem, whats, demo } */
function pagina(d) {
  const ctx = { whats: d.whats, demo: !!d.demo, loja: d.loja };
  const total = d.pub.length, func = d.ordem === 'func';
  const atual = quando(d.em);
  const corpo = total
    ? `<div class="vista vista-tipo" id="todos-tipo">${vista(d.grupos.tipos, 't', ctx)}</div><div class="vista vista-func" id="todos-func">${vista(d.grupos.funcs, 'f', ctx)}</div>`
    : '<p class="vazio">Estamos repondo os chás. Fale com a loja pelo WhatsApp para saber o que chega.</p>';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#2f4a3a">`
    + `<title>Nossos chás de hoje · ${esc(d.loja)}</title><style>${CSS}</style></head><body>`
    + (d.demo ? '<p class="demo">Apresentação: chás e loja fictícios.</p>' : '')
    + `<input class="v-in" type="radio" name="v" id="v-tipo" aria-label="Por tipo"${func ? '' : ' checked'}><input class="v-in" type="radio" name="v" id="v-func" aria-label="Por funcionalidade"${func ? ' checked' : ''}>`
    + `<header class="cab"><div class="marca">${d.logo ? `<img src="${esc(d.logo)}" alt="">` : ''}<span>${esc(d.loja)}</span></div>`
    + `<h1>Nossos chás de hoje</h1><p>Só o que temos em estoque agora.${atual ? ` Atualizado em ${atual}.` : ''}</p></header>`
    + (total ? `<nav class="org" aria-label="Organizar os chás"><div class="seg"><label for="v-tipo">Por tipo</label><label for="v-func">Por funcionalidade</label></div>`
      + `<div class="ats at-tipo">${atalhos(d.grupos.tipos, 't', total, 'todos-tipo')}</div><div class="ats at-func">${atalhos(d.grupos.funcs, 'f', total, 'todos-func')}</div></nav>` : '')
    + `<main>${corpo}</main>`
    + `<footer class="rod">${d.whats ? `<a class="bt" href="${esc(wa(d.whats, `Olá! Vi o catálogo da ${d.loja} e quero saber mais.`))}" rel="noopener" target="_blank">${BALAO}Quero um destes: falar no WhatsApp</a>` : ''}`
    + `<p>${d.whats ? 'Os valores a loja informa pelo WhatsApp.' : 'Os valores a loja informa no atendimento.'}</p></footer></body></html>`;
}

module.exports = { pagina, quando, esc };
