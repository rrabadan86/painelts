/* Núcleo: dados, filtros, agregação e formatação */
'use strict';

const TS = (window.TS = {
  db: null,          // dados decodificados
  state: {
    page: 'resumo',
    f: {             // filtros gerais
      lojas: new Set(), vendedores: new Set(), grupos: new Set(), cats: new Set(),
      de: null, ate: null, preset: '30d', ano: null, mes: null, produto: '', tamanhos: new Set(),
    },
    com: { meta: null, vendBonus: '', cupom: '' },
    promo: { dias: 30 },
    cli: { busca: '', nome: '', cpf: '', tel: '', cupom: '', produto: '', aniv: '', cidade: new Set(), compraEm: new Set(), grupos: new Set(), lojas: new Set(), visMin: '', visMax: '', ausMin: '', ausMax: '', per: { preset: 'tudo', de: null, ate: null, ano: null, mes: null }, seg: '', rfm: '', ordem: 'recente' },
  },
});

// ---------- modo apresentação (/apresentacao: dados fictícios, sem login) ----------
TS.demo = /^\/apresentacao\/?$/.test(location.pathname);
TS.api = (p) => (TS.demo ? '/api/demo/' : '/api/') + p;
/** classificação de produtos feita no painel (Comissionamento → produtos fora da meta) */
TS.classificacao = null;
TS.carregarClassificacao = async () => {
  TS._clsCarregando = true;
  try { const r = await fetch(TS.api('classificacao'), { credentials: 'same-origin' }); TS.classificacao = r.ok ? ((await r.json()).produtos || {}) : {}; }
  catch { TS.classificacao = {}; } finally { TS._clsCarregando = false; }
  return TS.classificacao;
};
// na apresentação o visitante vê tudo como administrador: leituras vão para os dados fictícios e nenhuma alteração sai do navegador
if (TS.demo && !window.__demoFetch) {
  window.__demoFetch = true;
  const orig = window.fetch.bind(window);
  TS.DEMO_AVISO = 'Na apresentação nada é salvo nem enviado: é só para conhecer o painel.';
  window.fetch = (url, opt = {}) => {
    const u = typeof url === 'string' ? url : url && url.url;
    if (typeof u === 'string' && /^\/api\//.test(u) && !/^\/api\/demo\//.test(u)) {
      const m = String(opt.method || 'GET').toUpperCase();
      if (m !== 'GET') return Promise.resolve(new Response(JSON.stringify({ erro: TS.DEMO_AVISO }), { status: 403, headers: { 'Content-Type': 'application/json' } }));
      return orig('/api/demo/' + u.slice(5), opt);
    }
    return orig(url, opt);
  };
}

// ---------- formatação ----------
const nf = (d) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const NF0 = nf(0), NF1 = nf(1), NF2 = nf(2), NF3 = nf(3);
const NFU = new Intl.NumberFormat('pt-BR', { maximumSignificantDigits: 2 });
// um formatador por número de casas, criado uma vez (criar a cada número pesava em todas as telas)
const NFS = new Map();
const nfCache = (d) => { let f = NFS.get(d); if (!f) NFS.set(d, (f = nf(d))); return f; };
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const BRL0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
TS.fmt = {
  int: (v) => (v == null || !isFinite(v) ? '—' : NF0.format(v)),
  n1: (v) => (v == null || !isFinite(v) ? '—' : NF1.format(v)),
  n2: (v) => (v == null || !isFinite(v) ? '—' : NF2.format(v)),
  kg: (v) => (v == null || !isFinite(v) ? '—' : NF3.format(v)),
  // quantidade em unidade: inteiro; abaixo de 1 e quebrado, com até 2 algarismos ("0,19 un/dia", nunca "0 un/dia"; PED-TXT-UN-01)
  un: (v) => (v == null || !isFinite(v) ? '—' : v !== 0 && Math.abs(v) < 1 && !Number.isInteger(v) ? NFU.format(v) : NF0.format(v)),
  brl: (v) => (v == null || !isFinite(v) ? '—' : BRL.format(v)),
  brl0: (v) => (v == null || !isFinite(v) ? '—' : BRL0.format(v)),
  pct: (v, d = 1) => (v == null || !isFinite(v) ? '—' : nfCache(d).format(v * 100) + '%'),
  delta: (v) => (v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : '') + NF1.format(v * 100) + '%'),
  date: (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—'),
  compact: (v) => {
    if (v == null || !isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e6) return NF1.format(v / 1e6) + ' mi';
    if (a >= 1e3) return NF1.format(v / 1e3) + ' mil';
    return NF0.format(v);
  },
};
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DIAS_SEMANA = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
TS.MESES = MESES;
TS.DIAS_SEMANA = DIAS_SEMANA;
TS.ymLabel = (ym) => `${MESES[+ym.slice(5, 7) - 1]}/${ym.slice(2, 4)}`;

// ---------- pessoa da escala × vendedor do AppNext (ESC-19, decisão do dono de 29/11/2026) ----------
/** nome da pessoa da escala nas vendas: o "Vendedor no AppNext" escolhido em Equipe e regras (pessoas[i].vendedor) ou,
 *  sem escolha, o próprio nome da escala. Única definição: férias, meta de hoje por horas, rendimento e banco de horas usam esta. */
TS.vendedorDaPessoa = (p) => String((p && (p.vendedor || p.nome)) || '').trim();
/** um nome da escala (ou já das vendas) → o nome nas vendas, em MAIÚSCULAS, pela equipe salva (`operacao.equipe`) */
TS.nomeNasVendas = (equipe, nome) => {
  const n = String(nome == null ? '' : nome).trim().toUpperCase();
  const p = ((equipe && equipe.pessoas) || []).find((q) => q && String(q.nome || '').trim().toUpperCase() === n);
  return p ? TS.vendedorDaPessoa(p).toUpperCase() : n;
};

// ---------- datas (dias desde 1970, no fuso de Brasília) ----------
const DAY = 86400000;
const FMT_HOJE_SP = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
TS.hojeSP = () => FMT_HOJE_SP.format(new Date());
/** o dia (AAAA-MM-DD) em Brasília de uma data e hora guardada: depois das 21h o ISO (UTC) já é o dia seguinte (MSG-DIA-01) */
TS.diaSP = (iso) => (/^\d{4}-\d\d-\d\d$/.test(iso) || isNaN(Date.parse(iso)) ? String(iso || '').slice(0, 10) : FMT_HOJE_SP.format(new Date(iso)));
/** erro de rede do fetch ("Failed to fetch", "Load failed", "NetworkError…"): o navegador pausou a página ou a internet caiu */
TS.erroDeRede = (e) => e instanceof TypeError && /fetch|network|load failed/i.test(e.message || '');
/** espera a página voltar a aparecer e a internet voltar (no máximo 60 s) */
TS.esperarVisivel = () => new Promise((ok) => {
  const pronto = () => !document.hidden && navigator.onLine !== false;
  if (pronto()) { setTimeout(ok, 800); return; }
  let fim = null;
  const f = () => { if (!pronto()) return; sair(); setTimeout(ok, 300); };
  const sair = () => { document.removeEventListener('visibilitychange', f); window.removeEventListener('online', f); clearTimeout(fim); };
  document.addEventListener('visibilitychange', f); window.addEventListener('online', f);
  fim = setTimeout(() => { sair(); ok(); }, 60e3);
});
TS.isoToDay = (iso) => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY);
TS.dayToIso = (d) => new Date(d * DAY).toISOString().slice(0, 10);
/** célula de CSV: aspas quando precisa e texto que começa com = + - @ vira texto mesmo (o Excel executaria como fórmula; CSV-FORM-01) */
TS.csvCel = (v) => {
  let t = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(t) && !/^[+-]?[\d.,]+$/.test(t)) t = "'" + t;
  return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
TS.todayDay = () => TS.isoToDay(TS.hojeSP());
TS._limpadores = [];
TS.aoLimparCache = (fn) => { if (typeof fn === 'function') TS._limpadores.push(fn); };
TS.limparCaches = () => { for (const fn of TS._limpadores) { try { fn(); } catch { /* ok */ } } };

// ---------- decodificação ----------
TS.decode = function (raw) {
  const v = raw.vendas, dict = raw.dict;
  const n = v.data.length;
  const day = new Int32Array(n), ym = new Array(n), year = new Int16Array(n), wd = new Int8Array(n);
  const ymIndex = new Map();
  for (let i = 0; i < n; i++) {
    const iso = v.data[i];
    const d = TS.isoToDay(iso);
    day[i] = d;
    year[i] = +iso.slice(0, 4);
    ym[i] = iso.slice(0, 7);
    wd[i] = (new Date(d * DAY).getUTCDay() + 6) % 7; // 0 = segunda
  }
  const db = {
    n, iso: v.data, day, ym, year, wd,
    cupom: v.cupom, min: v.min || [], qtd: v.qtd, so: v.soNumeros, cha: v.qtdCha, vu: v.vu, du: v.du, vt: v.vt,
    loja: v.loja, vend: v.vendedor, cod: v.cod || [], desc: v.descricao, prod: v.produto, grupo: v.grupo, grupoC: v.grupoC, cat: v.cat,
    D: dict,
    meta: raw.meta,
    metas: raw.metas || [],
    perfil: raw.perfil || 'completo',
    avisos: raw.avisos || [],
    geradoEm: raw.geradoEm,
    xml: raw.xml,
    clientes: raw.clientes,
    fidelidade: raw.fidelidade || [],
    desde: raw.desde || null,   // histórico parcial: vendas só a partir desta data
    inicio: raw.inicio || null, // primeira venda que existe (histórico completo)
  };
  // laço em vez de Math.min(...day): com muitas vendas (todas as lojas) o "..." estoura a pilha
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < n; i++) { const d = day[i]; if (d < mn) mn = d; if (d > mx) mx = d; }
  db.minDay = n ? mn : TS.todayDay();
  db.maxDay = n ? mx : TS.todayDay();
  // índices de texto -> listas ordenadas para os filtros
  const sortedIdx = (name, skipEmpty = true) => dict[name].map((s, i) => [s, i]).filter(([s]) => !skipEmpty || s !== '').sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  db.opts = {
    lojas: sortedIdx('loja'),
    vendedores: sortedIdx('vendedor'),
    grupos: sortedIdx('grupoC'),
    cats: sortedIdx('cat').filter(([s]) => s !== '-'),
  };
  // id do texto "SEM VENDEDOR" etc.
  db.idOf = (name, text) => dict[name].indexOf(text);
  return db;
};

// ---------- meta do mês ----------
/** meta das lojas do filtro no mês do fim do período (meta do mês cadastrada, senão a padrão) */
TS.metaPeriodo = function () {
  const db = TS.db, f = TS.state.f;
  const fim = Math.min(f.ate ?? db.maxDay, db.maxDay);
  const ym = TS.dayToIso(fim).slice(0, 7);
  const nomesSel = f.lojas.size ? new Set([...f.lojas].map((i) => db.D.loja[i])) : null;
  const r = TS.metaCalc(ym, nomesSel);
  return { valor: r.valor, ym, doMes: r.origem === 'mes', origem: r.origem };
};

/** base da meta automática (META-AUTO-01, decisão do dono B2, 16/12/2026): as vendas da meta por loja (nome nas vendas) e mês —
 *  a mesma definição que é comparada com a meta (TS.rules.naMeta: contaFat + classe da meta; sem Espaço Gourmet, taxa,
 *  item a R$ 0,01 nem grupo fora da meta). Assim vender igual ao ano passado dá 100% com crescimento 0%. */
TS.baseMetaAuto = function () {
  const db = TS.db;
  if (db._baseMetaAuto) return db._baseMetaAuto;
  const m = new Map();
  for (let i = 0; i < db.n; i++) {
    if (!TS.rules.naMeta(i)) continue;
    const l = db.D.loja[db.loja[i]];
    let t = m.get(l); if (!t) m.set(l, (t = {}));
    t[db.ym[i]] = (t[db.ym[i]] || 0) + (db.vt[i] || 0);
  }
  return (db._baseMetaAuto = m);
};
/**
 * meta de um mês somando as lojas: 1º) digitada no mês; 2º) automática (vendas da meta do mesmo mês do ano
 * anterior + %, META-AUTO-01); 3º) padrão. origem = 'mes' | 'auto' | 'padrao' | 'misto'
 */
TS.metaCalc = function (ym, nomes) {
  const db = TS.db;
  const ymAnt = `${+ym.slice(0, 4) - 1}${ym.slice(4)}`;
  let valor = null; const origens = new Set();
  for (const m of db.metas) {
    if (nomes && !m.nomesVenda.some((n) => nomes.has(n))) continue;
    let v = null, o = 'padrao';
    if (m.meses && m.meses[ym] != null) { v = m.meses[ym]; o = 'mes'; }
    else if (m.metaAuto && m.metaAuto.ativo) {
      const tot = TS.baseMetaAuto();
      const base = m.nomesVenda.reduce((s, n) => s + ((tot.get(n) || {})[ymAnt] || 0), 0);
      if (base > 0) { v = Math.round(base * (1 + (m.metaAuto.pct || 0) / 100)); o = 'auto'; }
    }
    if (v == null) v = m.padrao;
    if (v != null) { valor = (valor || 0) + v; origens.add(o); }
  }
  if (!db.metas.length && db.meta != null) { valor = db.meta; origens.add('padrao'); }
  return { valor, origem: origens.size === 1 ? [...origens][0] : origens.size ? 'misto' : null };
};

// ---------- filtros ----------
/**
 * Devolve os índices das vendas que passam nos filtros gerais.
 * opts: { ignorar: ['vendedores', 'datas', ...], de, ate (dias), extra: (i) => bool }
 */
TS.filtrar = function (opts = {}) {
  const db = TS.db, f = TS.state.f, ign = new Set(opts.ignorar || []);
  const de = opts.de ?? f.de, ate = opts.ate ?? f.ate;
  const useDates = !ign.has('datas');
  // só o mês escolhido (sem ano) = aquele mês em todos os anos (também nas comparações deslocadas em 1 ano)
  const soMes = useDates && !opts.mesLivre && f.mes && !f.ano ? String(f.mes).padStart(2, '0') : null;
  const sets = {
    loja: !ign.has('lojas') && f.lojas.size ? f.lojas : null,
    vend: !ign.has('vendedores') && f.vendedores.size ? f.vendedores : null,
    grupoC: !ign.has('grupos') && f.grupos.size ? f.grupos : null,
    cat: !ign.has('cats') && f.cats.size ? f.cats : null,
  };
  const tamanhos = opts.usarTamanho && f.tamanhos.size ? f.tamanhos : null;
  const prod = !ign.has('produto') && f.produto ? TS.norm(f.produto) : null;
  let prodOk = null;
  if (prod) {
    prodOk = new Uint8Array(db.D.descricao.length);
    db.D.descricao.forEach((s, i) => { if (TS.norm(s).includes(prod)) prodOk[i] = 1; });
  }
  const extra = opts.extra;
  const out = [];
  for (let i = 0; i < db.n; i++) {
    if (useDates && ((de != null && db.day[i] < de) || (ate != null && db.day[i] > ate))) continue;
    if (soMes && db.iso[i].slice(5, 7) !== soMes) continue;
    if (sets.loja && !sets.loja.has(db.loja[i])) continue;
    if (sets.vend && !sets.vend.has(db.vend[i])) continue;
    if (sets.grupoC && !sets.grupoC.has(db.grupoC[i])) continue;
    if (sets.cat && !sets.cat.has(db.cat[i])) continue;
    if (prodOk && !prodOk[db.desc[i]]) continue;
    if (tamanhos && !tamanhos.has(db.so[i])) continue;
    if (extra && !extra(i)) continue;
    out.push(i);
  }
  return out;
};

/**
 * A linha entra no faturamento da loja? Definição única (public/js/contas.js): linha de taxa (serviço, entrega) e item a
 * R$ 0,01 (resgate de pontos, brinde) não são venda. Todas as telas e o servidor usam esta mesma conta.
 */
TS.contaFat = function (i) {
  const db = TS.db;
  if (!db._taxaDesc || db._taxaDescN !== db.D.descricao.length) {
    db._taxaDesc = new Uint8Array(db.D.descricao.length);
    db.D.descricao.forEach((t, k) => { if (TS.contas.ehTaxa(t)) db._taxaDesc[k] = 1; });
    db._taxaDescN = db.D.descricao.length;
  }
  return !db._taxaDesc[db.desc[i]] && !TS.contas.ehCentavo(db.vu[i]);
};

/** métricas básicas de um conjunto de linhas: faturamento, itens e cupons pela definição única (TS.contaFat) */
TS.metricas = function (idx) {
  const db = TS.db;
  let vt = 0, qtd = 0, cha = 0, du = 0;
  const cupons = new Set();
  for (const i of idx) {
    cha += db.cha[i] || 0;
    du += (db.du[i] || 0) * (TS.descontoPorUnidade() ? db.qtd[i] || 0 : 1);
    if (!TS.contaFat(i)) continue;
    vt += db.vt[i] || 0;
    qtd += TS.qtdItem(i);
    cupons.add(TS.chaveCupom(i));
  }
  return { vt, qtd, cha, du, cupons: cupons.size, linhas: idx.length };
};

TS.agrupar = function (idx, keyFn) {
  const m = new Map();
  for (const i of idx) {
    const k = keyFn(i);
    if (k === undefined) continue;
    let a = m.get(k);
    if (!a) m.set(k, (a = []));
    a.push(i);
  }
  return m;
};

/**
 * Atendimentos = cupons únicos (cupom + loja + dia). O total nunca soma duas vezes o cupom de dois vendedores;
 * no recorte por vendedor (quem chama passa só as linhas dele) o cupom conta para cada vendedor que participou.
 */
TS.cuponsUnicos = function (idx) {
  const s = new Set();
  for (const i of idx) if (TS.contaFat(i)) s.add(TS.chaveCupom(i));
  return s.size;
};

/** quantidade que conta como item no PMA e no IPA: "CONSUMÍVEIS - SEM CONTROLE DE ESTOQUE" (ex.: 200 sacos de amostra
 *  num cupom) entra no faturamento, mas não como item — senão um cupom desses derruba o PMA e infla o IPA */
TS.qtdItem = function (i) {
  const db = TS.db;
  if (!db._semItem || db._semItemN !== db.D.grupoC.length) {
    const sem = (n) => /^CONSUM[IÍ]VEIS\b.*SEM CONTROLE/i.test(String(n || '').trim());
    db._semItem = { grupoC: new Set(db.D.grupoC.map((n, k) => (sem(n) ? k : -1)).filter((k) => k >= 0)) };
    db._semItemN = db.D.grupoC.length;
  }
  return db._semItem.grupoC.has(db.grupoC[i]) ? 0 : db.qtd[i] || 0;
};

/** item a R$ 0,01 que é prêmio do programa de fidelidade: quando existe venda normal (preço de verdade) de um produto
 *  com o mesmo nome, ou quando o nome tem "Fidelidade". A R$ 0,01 com outro nome (ex.: "Promo Chaveiro") não é resgate. */
// alguns prêmios saem com "Fidelidade" no nome (ex.: "Sunny Peach 50G Fidelidade"): a palavra é ignorada na comparação
TS.nomeChave = (t) => TS.norm(t).replace(/\bfidelidade\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
TS.ehResgate = function (i) {
  const db = TS.db;
  if (!(db.vu[i] != null && Math.abs(db.vu[i] - 0.01) < 1e-7)) return false;
  if (!db._nomesVendidos) {
    const comVenda = new Uint8Array(db.D.descricao.length);
    for (let j = 0; j < db.n; j++) if (db.vu[j] >= 0.05 && db.qtd[j] > 0) comVenda[db.desc[j]] = 1;
    const chaves = new Set();
    db.D.descricao.forEach((t, k) => { if (comVenda[k]) chaves.add(TS.nomeChave(t)); });
    db._nomesVendidos = db.D.descricao.map((t) => chaves.has(TS.nomeChave(t)));
  }
  return !!db._nomesVendidos[db.desc[i]] || /\bfidelidade\b/.test(TS.norm(db.D.descricao[db.desc[i]]));
};

/** Faturamento, atendimentos, TKM (faturamento ÷ atendimentos), PMA (÷ itens) e IPA (itens ÷ atendimentos), todos na
 *  mesma base: só as linhas que contam no faturamento (TS.contaFat) — linha de taxa não é item nem atendimento */
TS.indicadores = function (idx) {
  const db = TS.db;
  let vt = 0, qtd = 0;
  for (const i of idx) { if (!TS.contaFat(i)) continue; vt += db.vt[i] || 0; qtd += TS.qtdItem(i); }
  const cup = TS.cuponsUnicos(idx);
  return { vt, qtd, cupons: cup, tkm: cup ? vt / cup : null, pma: qtd ? vt / qtd : null, ipa: cup ? qtd / cup : null };
};

/** cupom + loja + dia: o número do cupom pode se repetir entre lojas e, em períodos longos,
 *  entre caixas/séries diferentes; um cupom nunca passa de um dia para o outro */
TS.chaveCupom = (i) => {
  const c = TS.db.cupom[i];
  return typeof c === 'number' && Number.isInteger(c) && c >= 0 && c < 1e9
    ? (c * 64 + TS.db.loja[i]) * 65536 + (TS.db.day[i] || 0)
    : `${c}|${TS.db.loja[i]}|${TS.db.day[i] || 0}`;
};

TS.soma = (idx, col) => { let s = 0; const a = TS.db[col]; for (const i of idx) s += a[i] || 0; return s; };

/** "Desconto Unitário" do AppNext: por unidade (total = desconto × quantidade) ou já o total da linha?
 *  Decide pelos próprios dados: qual das duas contas fecha com o Valor Total. */
TS.descontoPorUnidade = function () {
  const db = TS.db;
  if (db._descUn != null) return db._descUn;
  let erroUn = 0, erroLinha = 0, n = 0;
  for (let i = 0; i < db.n && n < 20000; i++) {
    const q = db.qtd[i], du = db.du[i], vu = db.vu[i], vt = db.vt[i];
    if (!(du > 0) || !(q > 1) || vu == null || vt == null) continue; // só linhas que diferenciam as duas contas
    erroUn += Math.abs(vt - (vu - du) * q); erroLinha += Math.abs(vt - (vu * q - du)); n++;
  }
  return (db._descUn = n ? erroUn <= erroLinha : true);
};
/** desconto total das linhas */
TS.descontos = function (idx) {
  const db = TS.db, un = TS.descontoPorUnidade();
  let s = 0;
  for (const i of idx) s += (db.du[i] || 0) * (un ? db.qtd[i] || 0 : 1);
  return s;
};

// ---------- utilidades de DOM ----------
TS.h = function (tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') { for (const [p, x] of Object.entries(v)) { if (p.startsWith('--')) el.style.setProperty(p, x); else el.style[p] = x; } }
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const k of kids.flat()) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
};
TS.debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
TS.norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
