'use strict';
/**
 * Fechamento do dia — substitui a planilha "Acompanhamento de vendas" que as lojas
 * preenchiam à mão e mandavam por e-mail no fim do expediente.
 *
 * Mesmas contas da planilha:
 *  - Meta do dia = meta do mês ÷ dias do mês; meta acumulada = meta do dia × dia do mês
 *  - Vendas histórico = o mesmo dia do ano anterior (mesma data)
 *  - Vendas realizadas = caixa da loja (sem Espaço Gourmet, sem corporativo/omnichannel)
 *  - % = realizado acumulado no mês ÷ histórico acumulado até o mesmo dia
 *  - Recálculo da meta = meta acumulada até hoje − realizado acumulado (super meta = meta × 1,2)
 *  - TKM = vendas ÷ clientes; IPA = itens ÷ clientes; PMA = vendas ÷ itens (loja + corporativo + omnichannel)
 *  - Clientes: só o total do dia e o total do histórico (mesmo dia da semana do ano anterior).
 */
const I = require('./indicadores');
const CX = require('./caixa');

const EG = 'ESPAÇO GOURMET';
const DIA = 86400000;
const isoDia = (d) => new Date(d * DIA).toISOString().slice(0, 10);
const diaIso = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / DIA);
const diasNoMes = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
const anoAntes = (iso) => {
  const y = +iso.slice(0, 4) - 1, m = iso.slice(5, 7);
  const d = Math.min(+iso.slice(8, 10), diasNoMes(`${y}-${m}`)); // 29/02 → 28/02
  return `${y}-${m}-${String(d).padStart(2, '0')}`;
};
const isoMenos = (iso, dias) => new Date(Date.parse(iso + 'T00:00:00Z') - dias * DIA).toISOString().slice(0, 10);
/** dia do histórico: o mesmo dia da semana 52 semanas antes (sexta com sexta);
 *  em 24, 25 e 31/12 vale a mesma data do ano anterior (a data importa mais que o dia da semana) */
const DATAS_FIXAS = ['12-24', '12-25', '12-31'];
function historicoDe(dia) {
  if (DATAS_FIXAS.includes(dia.slice(5))) return { dia: anoAntes(dia), ini: anoAntes(dia).slice(0, 7) + '-01', modo: 'data' };
  const h = isoMenos(dia, 364);
  // acumulado: o mesmo número de dias, alinhado pela semana (1º do mês − 364 dias até o dia do histórico)
  return { dia: h, ini: isoMenos(dia.slice(0, 7) + '-01', 364), modo: 'semana' };
}
const DIA_SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaSemCurto = (iso) => DIA_SEM[new Date(iso + 'T12:00:00Z').getUTCDay()];
const semVendedor = (v) => !v || /^sem vendedor$/i.test(String(v).trim());
// pela palavra inteira no nome do vendedor (uma vendedora "Rosite" não é "site")
const ehCorp = (v) => /(^|[^a-zà-ú])corporativ[oa]s?([^a-zà-ú]|$)/i.test(v || '');
const ehOmni = (v) => /(^|[^a-zà-ú])(omni\w*|e-?commerce|loja virtual|online|site|ifood|rappi)([^a-zà-ú]|$)/i.test(v || '');
const ehTaxa = (v) => /^taxa /i.test(String(v.descricao || '').trim());
const ehDelivery = (v) => /delivery|entrega/i.test(String(v.descricao || '')) || /delivery|entrega/i.test(String(v.vendedor || ''));

/** números de um conjunto de linhas de venda de um dia (ou período) */
function numeros(linhas) {
  let loja = 0, corpOmni = 0, eg = 0, total = 0, itens = 0, itensCorp = 0;
  const cupons = { loja: new Set(), omni: new Set(), delivery: new Set(), eg: new Set() };
  const porVend = new Map();
  for (const v of linhas) {
    const x = v.vt || 0;
    const ch = (v.data || '') + '|' + v.cupom + '|' + v.loja;
    // taxa de serviço (gorjeta) e taxa de entrega não são venda: não entram em nenhum valor
    if (ehTaxa(v)) { if (ehDelivery(v)) cupons.delivery.add(ch); continue; }
    total += x;
    if (v.grupoC === EG || v.cat === EG) { eg += x; cupons.eg.add(ch); continue; }
    const item = /^CONSUM[IÍ]VEIS\b.*SEM CONTROLE/i.test(String(v.grupoC || v.grupo || '').trim()) ? 0 : v.qtd || 0; // consumíveis não contam como item
    if (ehCorp(v.vendedor) || ehOmni(v.vendedor)) { corpOmni += x; itensCorp += item; cupons.omni.add(ch); continue; }
    loja += x;
    itens += item;
    if (ehDelivery(v)) cupons.delivery.add(ch);
    else cupons.loja.add(ch);
    if (!semVendedor(v.vendedor) && !/delivery|entrega/i.test(v.vendedor)) porVend.set(v.vendedor, (porVend.get(v.vendedor) || 0) + x);
  }
  for (const c of cupons.omni) { cupons.delivery.delete(c); cupons.loja.delete(c); }
  for (const c of cupons.delivery) cupons.loja.delete(c);
  const cliLoja = cupons.loja.size, cliOmni = cupons.omni.size, cliDel = cupons.delivery.size;
  const cliTotal = cliLoja + cliOmni + cliDel;
  return {
    loja, corpOmni, eg, total, itens: itens + itensCorp,
    clientes: { total: cliTotal, omni: cliOmni, delivery: cliDel, loja: cliLoja, eg: cupons.eg.size },
    // TKM, IPA e PMA com loja + corporativo + omnichannel (os clientes também contam os três)
    tkm: cliTotal ? (loja + corpOmni) / cliTotal : null, ipa: cliTotal ? (itens + itensCorp) / cliTotal : null, pma: itens + itensCorp ? (loja + corpOmni) / (itens + itensCorp) : null,
    egTkm: cupons.eg.size ? eg / cupons.eg.size : null,
    vendedoras: [...porVend.entries()].sort((a, b) => b[1] - a[1]).map(([nome, vt]) => ({ nome, vt })),
  };
}

/** fechamento de uma loja num dia (AAAA-MM-DD) */
function calcular({ loja, vendas, metaPlanilha }, dia) {
  const ym = dia.slice(0, 7), n = diasNoMes(ym), dm = +dia.slice(8, 10);
  const H = historicoDe(dia);
  const hist = H.dia;
  const doDia = (d) => vendas.filter((v) => v.data === d);
  const doPeriodo = (de, ate) => vendas.filter((v) => v.data >= de && v.data <= ate);
  const hoje = numeros(doDia(dia));
  const ant = numeros(doDia(hist));
  const acum = numeros(doPeriodo(ym + '-01', dia));
  const acumHist = numeros(doPeriodo(H.ini, hist));
  const metaMes = I.metaMes(loja, ym, metaPlanilha, vendas);
  const metaDia = metaMes ? metaMes / n : null;
  const metaAcum = metaDia != null ? metaDia * dm : null;
  // Espaço Gourmet: meta = EG do mesmo mês do ano anterior (+ % da meta automática) ÷ dias
  const egMesAnt = numeros(doPeriodo(`${+ym.slice(0, 4) - 1}${ym.slice(4)}-01`, `${+ym.slice(0, 4) - 1}${ym.slice(4)}-${diasNoMes(`${+ym.slice(0, 4) - 1}${ym.slice(4)}`)}`)).eg;
  const pctAuto = loja.metaAuto && loja.metaAuto.ativo ? (loja.metaAuto.pct || 0) / 100 : 0;
  const egMetaDia = egMesAnt > 0 ? (egMesAnt * (1 + pctAuto)) / n : null;
  const restantes = n - dm;
  return {
    loja: { id: loja.id, nome: loja.nome }, dia, diaHistorico: hist, historicoModo: H.modo, historicoIni: H.ini, temVendas: hoje.total > 0,
    vendedoras: hoje.vendedoras,
    meta: { mes: metaMes, dia: metaDia, acumulada: metaAcum },
    vendas: { historico: ant.loja, realizadas: hoje.loja, pctDia: ant.loja ? hoje.loja / ant.loja : null, pctMeta: metaDia ? hoje.loja / metaDia : null },
    acumulado: { realizado: acum.loja, historico: acumHist.loja, pct: acumHist.loja ? acum.loja / acumHist.loja : null, pctMeta: metaAcum ? acum.loja / metaAcum : null },
    clientes: { ...hoje.clientes, historico: ant.clientes.total, entraram: null },
    itens: hoje.itens, itensHist: ant.itens,
    tkm: hoje.tkm, ipa: hoje.ipa, pma: hoje.pma, tkmHist: ant.tkm, ipaHist: ant.ipa, pmaHist: ant.pma,
    recalculo: metaAcum != null ? { meta: metaAcum - acum.loja, superMeta: metaAcum * 1.2 - acum.loja } : null,
    porDia: metaMes != null && restantes > 0 ? { valor: Math.max(0, (metaMes - acum.loja) / restantes), dias: restantes } : null,
    corpOmni: hoje.corpOmni,
    eg: { metaDia: egMetaDia, historico: ant.eg, realizadas: hoje.eg, clientes: hoje.clientes.eg, tkm: hoje.egTkm, pct: egMetaDia ? hoje.eg / egMetaDia : null },
    total: { hoje: hoje.total, historico: ant.total },
    // destaque do topo: loja + Espaço Gourmet (sem corporativo/omni e sem taxas)
    destaque: {
      dia: hoje.loja + hoje.eg, diaLoja: hoje.loja, diaEg: hoje.eg, diaHist: ant.loja + ant.eg,
      acum: acum.loja + acum.eg, acumLoja: acum.loja, acumEg: acum.eg, acumHist: acumHist.loja + acumHist.eg,
    },
    caixa: caixaDe(loja, dia),
  };
}

/** fechamento de caixa do dia (AppNext → Fechamentos de PDV); null se a loja nunca teve o caixa coletado */
function caixaDe(loja, dia) {
  if (loja.caixaDemo) return loja.caixaDemo;
  try { const c = CX.doDia(loja.id, dia); return c.vazio && !c.atualizado ? { dia, vazio: true, nunca: true } : c; } catch { return null; }
}

/** último dia com vendas até "ate" */
function ultimoDia(vendas, ate) {
  let u = '';
  for (const v of vendas) if (v.data <= ate && v.data > u) u = v.data;
  return u || null;
}

// ---------- formatos para e-mail e Telegram ----------
const brl = (x) => (x == null || !isFinite(x) ? '—' : 'R$\u00a0' + x.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const num = (x, c = 2) => (x == null || !isFinite(x) ? '—' : x.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }));
const pct = (x) => (x == null || !isFinite(x) ? '—' : (x * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%');
const dataBr = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const nomeDia = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' });

function texto(f) {
  const l = [
    `━━ ${f.loja.nome} ━━`,
    `📊 Fechamento automático do Painel Tea Shop (vendas do AppNext)`,
    `🧾 Fechamento de ${nomeDia(f.dia)}, ${dataBr(f.dia)}`,
    f.vendedoras.length ? `👥 ${f.vendedoras.map((v) => v.nome).join(', ')}` : null,
    '',
    f.destaque ? `🏷️ Vendas do dia (loja + EG): ${brl(f.destaque.dia)} · loja ${brl(f.destaque.diaLoja)} + EG ${brl(f.destaque.diaEg)}` : null,
    f.destaque ? `📆 Acumulado no mês (loja + EG): ${brl(f.destaque.acum)}${f.destaque.acumHist ? ` · histórico ${brl(f.destaque.acumHist)} (${pct(f.destaque.acum / f.destaque.acumHist)})` : ''}` : null,
    '',
    `🎯 Meta do dia: ${brl(f.meta.dia)}`,
    `📜 Vendas histórico (${diaSemCurto(f.diaHistorico)} ${dataBr(f.diaHistorico)}): ${brl(f.vendas.historico)}`,
    `💰 Vendas realizadas: ${brl(f.vendas.realizadas)}${f.vendas.pctMeta != null ? ` (${pct(f.vendas.pctMeta)} da meta do dia)` : ''}`,
    `📈 Acumulado no mês (loja): ${brl(f.acumulado.realizado)} · histórico ${brl(f.acumulado.historico)} (${pct(f.acumulado.pct)})`,
    '',
    `👤 Clientes: ${f.clientes.total} · histórico ${f.clientes.historico || '—'}`,
    `🛍️ Itens: ${f.itens} · TKM ${brl(f.tkm)} · IPA ${num(f.ipa)} · PMA ${brl(f.pma)}`,
    f.recalculo ? `🔁 Recálculo da meta: ${f.recalculo.meta > 0 ? '🔴 -' + brl(f.recalculo.meta) : '🔵 ' + brl(-f.recalculo.meta)} · super meta: ${f.recalculo.superMeta > 0 ? '🔴 -' + brl(f.recalculo.superMeta) : '🔵 ' + brl(-f.recalculo.superMeta)}` : null,
    f.porDia ? `➡️ Para bater a meta do mês: ${brl(f.porDia.valor)} por dia nos ${f.porDia.dias} dias que faltam` : null,
    '',
    `☕ Espaço Gourmet: ${brl(f.eg.realizadas)} (meta ${brl(f.eg.metaDia)} · histórico ${brl(f.eg.historico)}) · ${f.eg.clientes} clientes · TKM ${brl(f.eg.tkm)}`,
    `🏪 Venda total do dia (loja + corp. + EG): ${brl(f.total.hoje)} · histórico ${brl(f.total.historico)}`,
    ...textoCaixa(f.caixa),
  ];
  return l.filter((x) => x != null).join('\n');
}

function textoCaixa(c) {
  if (!c) return [];
  if (c.vazio) return ['', c.nunca ? '🧾 Fechamento de caixa: o robô ainda não leu os Fechamentos de PDV desta loja (aparece depois da próxima coleta das vendas).' : '🧾 Fechamento de caixa: o caixa do dia ainda não estava fechado no AppNext na última leitura.'];
  const dif = c.diferenca;
  return ['', '🧾 Fechamento de caixa',
    ...c.formas.map((x) => `• ${x.rot}: ${brl(x.valor)}${x.dif ? ` (dif. informada ${brl(x.dif)})` : ''}`),
    `• Suprimento: ${brl(c.suprimento)} · Sangria: ${brl(c.sangria)}`,
    `• Abertura do caixa: ${brl(c.abertura)} · Fechamento do caixa: ${brl(c.fechamento)}`,
    `• Deveria ter em caixa: ${brl(c.deveria)}`,
    `${dif === 0 ? '✅' : dif > 0 ? '🔵' : '🔴'} Diferença: ${dif < 0 ? '-' + brl(-dif) : brl(dif)}${dif > 0 ? ' (sobrou)' : dif < 0 ? ' (faltou)' : ''}`];
}

/** e-mail do fechamento (FECH-LEIAUTE-01, mockup aprovado pelo dono em 10/12/2026): cabeçalho escuro; o dia e o mês com o
 *  número sozinho na linha, a barra e as etiquetas da meta (SÓ DA LOJA: o Espaço Gourmet tem a meta própria) e do ano passado
 *  (loja + EG); vendas da loja em 3 colunas; atendimento em grade 2×3 com ▲▼; o caixa com o veredito primeiro.
 *  Cores fortes e seta + texto (no modo escuro do Gmail o azul virava azul-claro e o creme, cinza). */
function html(f) {
  const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const VERDE = '#2C5234', ESCURO = '#1F3D2B', OURO = '#C9A227', LINHA = '#ECE7DB', CINZA = '#5F6B63', CLARO = '#7A857D';
  const BOM = '#1E6B3E', RUIM = '#9E3A22', BOM_L = '#DDEFE2', RUIM_L = '#F7E0DA', NEUTRO_L = '#F2EEE4';
  const corDe = (bom) => (bom == null ? ESCURO : bom ? BOM : RUIM);
  const sinal = (v) => (v == null || !isFinite(v) ? '—' : v < 0 ? `R$ -${brl(-v).replace('R$ ', '')}` : brl(v));
  const pct0 = (x) => (x == null || !isFinite(x) ? '—' : Math.round(x * 100).toLocaleString('pt-BR') + '%');
  const pct1 = (x) => (x == null || !isFinite(x) ? '—' : (Math.round(Math.abs(x) * 1000) / 10).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%');
  // variação contra o ano passado: ▲ 12,3% (verde) / ▼ 4% (vermelho)
  const varia = (a, b) => (a == null || !b || !isFinite(a) || !isFinite(b) ? null : a / b - 1);
  const seta = (v) => (v == null ? '' : `<span style="color:${v >= 0 ? BOM : RUIM};font-weight:700">${v >= 0 ? '▲' : '▼'} ${pct1(v)}</span>`);
  const rot = (t, extra = '') => `<div style="font-size:11px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;color:${CINZA};${extra}">${esc(t)}</div>`;
  const chip = (txt, tipo) => `<span style="display:inline-block;font-size:13px;font-weight:700;border-radius:999px;padding:4px 10px;margin:0 6px 6px 0;background:${tipo === 'bom' ? BOM_L : tipo === 'ruim' ? RUIM_L : NEUTRO_L};color:${tipo === 'bom' ? BOM : tipo === 'ruim' ? RUIM : '#3D4A42'}">${txt}</span>`;
  const barra = (p, cor) => (p == null || !isFinite(p) ? '' : `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:12px;border-collapse:separate"><tr>
      <td style="height:10px;line-height:10px;font-size:0;background:${LINHA};border-radius:6px"><div style="width:${Math.max(2, Math.min(100, p * 100)).toFixed(1)}%;height:10px;background:${cor};border-radius:6px"></div></td></tr></table>`);
  const td = `padding:9px 0;border-bottom:1px solid ${LINHA};font-size:14px;vertical-align:top;`;
  const num = 'text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;padding-left:10px;';
  const sub = (t) => (t ? `<div style="font-size:12px;color:${CLARO};font-weight:400">${esc(t)}</div>` : '');
  /** tabela: cabeçalho [título, col1, col2?] e linhas [rótulo, a, b?, { forte, sub, corA, corB, subA }] */
  const tabela = (cab, linhas) => `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">
    <tr>${cab.map((c, i) => `<td style="font-size:11px;font-weight:700;color:${CINZA};padding:0 0 6px ${i ? '10px' : '0'};border-bottom:2px solid ${OURO};${i ? 'text-align:right;white-space:nowrap;' : ''}">${esc(c)}</td>`).join('')}</tr>
    ${linhas.filter(Boolean).map(([r, a, b, o = {}]) => `<tr>
      <td style="${td}color:${o.forte ? ESCURO : '#3D4A42'};${o.forte ? 'font-weight:700;' : ''}">${esc(r)}${sub(o.sub)}</td>
      <td style="${td}${num}color:${o.corA || ESCURO};${o.normalA ? '' : 'font-weight:700;'}">${esc(a ?? '')}${sub(o.subA)}</td>
      ${cab.length > 2 ? `<td style="${td}${num}color:${o.corB || ESCURO};${o.forteB ? 'font-weight:700;' : ''}">${esc(b ?? '')}${sub(o.subB)}</td>` : ''}</tr>`).join('')}
  </table>`;
  const bloco = (conteudo, pad = '18px 18px 0') => `<tr><td style="padding:${pad}">${conteudo}</td></tr>`;
  const hora = (iso) => (iso || '').slice(11, 16);
  const htmlCaixa = (c) => {
    if (!c) return '';
    if (c.vazio) {
      const lido = c.atualizado ? new Date(c.atualizado).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null;
      return bloco(rot('Fechamento de caixa', 'margin-bottom:8px') + `<div style="background:${NEUTRO_L};border-radius:12px;padding:12px 14px;font-size:14px;color:#3D4A42">${c.nunca
        ? 'O robô ainda não leu os Fechamentos de PDV do AppNext desta loja; aparece depois da próxima coleta das vendas.'
        : `O caixa deste dia não estava fechado no AppNext na última leitura${lido ? ` (${esc(lido)})` : ''}.`}</div>`);
    }
    const caixas = c.caixas.map((x) => `PDV ${x.pdv ?? '—'}${x.turno ? ' · ' + x.turno : ''} · ${hora(x.abertura)} às ${hora(x.fechamento)}${x.operador ? ' · ' + x.operador : ''}`).join(' | ');
    const d = c.diferenca;
    const veredito = d === 0 ? ['✅ Caixa batido · diferença R$ 0,00', 'bom'] : d > 0 ? [`🔵 Sobrou ${brl(d)} no caixa`, 'neutro'] : [`🔴 Faltou ${brl(-d)} no caixa`, 'ruim'];
    return bloco(rot('Fechamento de caixa', 'margin-bottom:8px')
      + `<div style="border-radius:12px;padding:12px 14px;font-size:14px;font-weight:700;background:${veredito[1] === 'bom' ? BOM_L : veredito[1] === 'ruim' ? RUIM_L : NEUTRO_L};color:${veredito[1] === 'bom' ? BOM : veredito[1] === 'ruim' ? RUIM : ESCURO}">${esc(veredito[0])}</div>`
      + `<div style="height:6px"></div>` + tabela(['Formas de pagamento', 'Valor'], [
        ...c.formas.filter((x) => x.valor || x.dif).map((x) => [x.rot, brl(x.valor), '', { normalA: true, subA: x.dif ? `dif. informada ${sinal(x.dif)}` : '' }]),
        ['Total vendido', brl(c.totalVendas), '', { forte: true, sub: caixas }],
      ]) + `<div style="height:14px"></div>` + tabela(['Conferência do caixa', 'Valor'], [
        ['Abertura do caixa', brl(c.abertura), '', { normalA: true }],
        ['Suprimento', brl(c.suprimento), '', { normalA: true }],
        ['Sangria', brl(c.sangria), '', { normalA: true, corA: c.sangria ? RUIM : ESCURO }],
        ['Deveria ter em caixa', brl(c.deveria), '', { sub: 'abertura + vendas em dinheiro + suprimento − sangria' }],
        ['Fechamento do caixa', brl(c.fechamento), ''],
        ['Diferença', sinal(d), '', { forte: true, corA: d === 0 ? ESCURO : d > 0 ? BOM : RUIM, sub: d > 0 ? 'sobrou' : d < 0 ? 'faltou' : 'caixa batido' }],
      ]));
  };
  const r = f.recalculo;
  // fechamentos antigos (sem "destaque"): monta com loja + EG
  const D = f.destaque || { dia: f.vendas.realizadas + (f.eg.realizadas || 0), diaLoja: f.vendas.realizadas, diaEg: f.eg.realizadas || 0, diaHist: null, acum: f.acumulado.realizado, acumLoja: f.acumulado.realizado, acumEg: 0, acumHist: null };
  const pMetaDia = f.vendas.pctMeta, pMetaAcum = f.acumulado.pctMeta; // só a loja
  const vDia = varia(D.dia, D.diaHist), vAcum = varia(D.acum, D.acumHist);
  const histTxt = `${diaSemCurto(f.diaHistorico)} ${f.diaHistorico.slice(8, 10)}/${f.diaHistorico.slice(5, 7)}/${f.diaHistorico.slice(2, 4)}`;
  const chipsDia = [
    pMetaDia != null ? chip(`🎯 Loja: ${pct0(pMetaDia)} da meta do dia (${esc(brl(f.meta.dia))})`, pMetaDia >= 1 ? 'bom' : 'ruim') : '',
    vDia != null ? chip(`Loja + EG ${vDia >= 0 ? '▲' : '▼'} ${pct1(vDia)} vs. ${esc(histTxt)}`, 'neutro') : '',
  ].join('');
  const chipsMes = [
    pMetaAcum != null ? chip(`🎯 Loja: ${pct0(pMetaAcum)} da meta até hoje (${esc(brl(f.meta.acumulada))})`, pMetaAcum >= 1 ? 'bom' : 'ruim') : '',
    vAcum != null ? chip(`Loja + EG ${vAcum >= 0 ? '▲' : '▼'} ${pct1(vAcum)} vs. ano passado`, 'neutro') : '',
  ].join('');
  const grande = (v) => `<div style="font-size:32px;font-weight:700;color:${ESCURO};margin-top:4px;letter-spacing:-.5px;white-space:nowrap">${esc(brl(v))}</div>`;
  const partes = (l, e) => `<div style="font-size:13px;color:${CINZA};margin-top:2px">loja ${esc(brl(l))} · Espaço Gourmet ${esc(brl(e))}</div>`;
  const falta = (v) => (v == null || !isFinite(v) ? '—' : v > 0 ? brl(v) : 'batida');
  const tile = (t, v, a, b, nota) => `<td width="50%" style="width:50%;padding:12px;border:1px solid ${LINHA};vertical-align:top">${rot(t)}
      <div style="font-size:20px;font-weight:700;color:${ESCURO};margin-top:3px;white-space:nowrap">${esc(v)}</div>
      <div style="font-size:12px;color:${CLARO};margin-top:2px">${nota ? esc(nota) : `${seta(varia(a, b))}${varia(a, b) != null ? ' · ' : ''}ano passado ${esc(b == null ? '—' : t === 'IPA' ? num2(b) : /TKM|PMA/.test(t) ? brl(b) : fmtNum(b, 0))}`}</div></td>`;
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;border-collapse:separate;background:#ffffff;border:1px solid ${LINHA};border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:${ESCURO}">
<tr><td style="background:${ESCURO};padding:18px 18px 16px;border-radius:16px 16px 0 0">
  <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;color:#E2C35A;text-transform:uppercase">Fechamento do dia</div>
  <div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px">${esc(f.loja.nome)}</div>
  <div style="font-size:14px;color:#CFE0D3;margin-top:3px">${esc(nomeDia(f.dia))}, ${dataBr(f.dia)}</div>
  ${f.vendedoras.length ? `<div style="font-size:13px;color:#CFE0D3;margin-top:8px">👥 ${esc(f.vendedoras.map((v) => v.nome).join(', '))}</div>` : ''}
</td></tr>
${bloco(rot('Vendas do dia · loja + EG') + grande(D.dia) + partes(D.diaLoja, D.diaEg) + barra(pMetaDia, pMetaDia != null && pMetaDia >= 1 ? '#2C7A4B' : OURO) + (chipsDia ? `<div style="margin-top:10px">${chipsDia}</div>` : ''))}
${bloco(`<div style="border:1px solid ${LINHA};border-radius:14px;padding:16px">${rot('Acumulado no mês · loja + EG')}${grande(D.acum)}${partes(D.acumLoja, D.acumEg)}${barra(pMetaAcum, pMetaAcum != null && pMetaAcum >= 1 ? '#2C7A4B' : OURO)}${chipsMes ? `<div style="margin-top:10px">${chipsMes}</div>` : ''}${f.porDia ? `<div style="font-size:14px;margin-top:6px;color:${ESCURO}">Para a loja bater a meta do mês: <b>${esc(brl(f.porDia.valor))} por dia</b> <span style="color:${CLARO}">nos ${f.porDia.dias} dias que faltam</span></div>` : ''}</div>`)}
${bloco(tabela(['Vendas da loja', 'Dia', 'No mês'], [
    ['Meta', brl(f.meta.dia), brl(f.meta.acumulada), { normalA: true }],
    ['Ano passado', brl(f.vendas.historico), brl(f.acumulado.historico), { normalA: true, sub: `${histTxt}${f.historicoIni ? ` · mês desde ${dataBr(f.historicoIni).slice(0, 5)}` : ''}` }],
    ['Realizado', brl(f.vendas.realizadas), brl(f.acumulado.realizado), { forte: true, forteB: true, corA: corDe(pMetaDia == null ? null : pMetaDia >= 1), corB: corDe(pMetaAcum == null ? null : pMetaAcum >= 1) }],
    r ? ['Falta para a meta', '—', falta(r.meta), { normalA: true, corA: CLARO, forteB: true, corB: r.meta > 0 ? RUIM : BOM }] : null,
    r ? ['Falta para a super meta', '—', falta(r.superMeta), { normalA: true, corA: CLARO, forteB: true, corB: r.superMeta > 0 ? RUIM : BOM, sub: 'meta × 1,2' }] : null,
  ]))}
${bloco(rot('Atendimento · hoje × ano passado', 'margin-bottom:8px') + `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">
    <tr>${tile('Clientes', fmtNum(f.clientes.total, 0), f.clientes.total, f.clientes.historico || null)}${tile('Itens', fmtNum(f.itens, 0), f.itens, f.itensHist || null)}</tr>
    <tr>${tile('TKM', brl(f.tkm), f.tkm, f.tkmHist)}${tile('PMA', brl(f.pma), f.pma, f.pmaHist)}</tr>
    <tr>${tile('IPA', num2(f.ipa), f.ipa, f.ipaHist)}${tile('Total do dia', brl(f.total.hoje), null, null, `loja + corp. + EG · ano passado ${brl(f.total.historico)}`)}</tr>
  </table>`)}
${bloco(tabela(['Espaço Gourmet', 'Hoje', 'Meta'], [
    ['Vendas', brl(f.eg.realizadas), brl(f.eg.metaDia), { forte: true, sub: `${fmtNum(f.eg.clientes || 0, 0)} ${f.eg.clientes === 1 ? 'cliente' : 'clientes'}${f.eg.tkm != null ? ` · TKM ${brl(f.eg.tkm)}` : ''} · ano passado ${brl(f.eg.historico)}`, corA: corDe(f.eg.pct == null ? null : f.eg.pct >= 1), subB: f.eg.pct != null ? pct0(f.eg.pct) : '' }],
  ]))}
${htmlCaixa(f.caixa)}
<tr><td style="padding:18px 18px 22px;font-size:12px;line-height:1.5;color:${CLARO}">
  A meta do mês é só da loja: o Espaço Gourmet tem a meta própria e não entra nela. Verde = acima da meta ou do ano passado · vermelho = abaixo. Ano passado = mesmo dia da semana do ano anterior (${esc(DIA_SEM_LONGO[new Date(f.dia + 'T12:00:00Z').getUTCDay()])}); em 24, 25 e 31/12, a mesma data.<br><br>
  Gerado automaticamente pelo <b style="color:${VERDE}">Painel Tea Shop</b> com as vendas do AppNext · desenvolvido por <b style="color:${VERDE}">Rodrigo Rabadan</b>.
</td></tr>
</table>`;
}
const DIA_SEM_LONGO = ['domingo com domingo', 'segunda com segunda', 'terça com terça', 'quarta com quarta', 'quinta com quinta', 'sexta com sexta', 'sábado com sábado'];
const fmtNum = (x, c) => num(x, c);
const num2 = (x) => num(x, 2);

module.exports = { calcular, ultimoDia, texto, html, anoAntes };
