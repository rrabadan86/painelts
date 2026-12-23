/* Pedido sugerido (aba Pedido): quanto pedir à franqueadora e o quê, e o robô que monta o carrinho no Sistema de Pedidos.
 * Reposição: valor = % do faturamento da loja (sem Espaço Gourmet) nos últimos N dias (padrão: o CMV real dos 3 últimos
 * meses fechados). Compra só o que precisa (previsão × (entrega + N dias) − estoque), dividido entre chás a granel,
 * envasados e acessórios na proporção das vendas, priorizando quem deixa mais lucro sem fixos por dia.
 * Data comemorativa: o que vendeu no mesmo período do ano passado × crescimento da loja, + o consumo até lá − estoque.
 * Tela Pedido: admin, franqueado e gerente com a tela; o robô (carrinho e catálogo) e o login do Sistema de Pedidos: admin e franqueado da loja (EST-57). */
(function () {
  const { h, fmt, state } = TS;
  const DIA = 86400e3;
  const toast = (msg, erro) => { document.querySelectorAll('.toast').forEach((x) => x.remove()); const t = h('div', { class: 'toast' + (erro ? ' err' : ''), role: 'status' }, msg); document.body.append(t); setTimeout(() => t.remove(), erro ? 7000 : 4000); };
  const CLASSES = { estrela: 'Estrela', volume: 'Volume', joia: 'Joia', peso: 'Peso morto' };
  // a classe vai como ícone ao lado do nome (pedido do dono: sobra espaço na tabela); o nome e a regra ficam na dica
  const CLASSE_ICO = { estrela: '⭐', joia: '👍', volume: '📦', peso: '💤' };
  const CLASSE_DICA = { estrela: 'Estrela: sai muito e deixa boa margem', joia: 'Joia: sai pouco, mas deixa boa margem', volume: 'Volume: sai muito, com margem menor', peso: 'Peso morto: sai pouco e deixa pouca margem' };
  // miniatura da foto do site antes do nome (acessórios; chá a granel e produto sem foto ficam como eram)
  const fotoCel = (r, el) => (!TS.foto || (r.it && r.it.un === 'Kg') ? el : TS.foto.comMini(el, r.cod, r.produto, { grupo: r.grpTxt }));
  const GRUPOS = { cha: 'Chás a granel', env: 'Envasados', acess: 'Acessórios', insumo: 'Embalagens e insumos', outros: 'Outros (bens de consumo)' };
  const ordemG = ['cha', 'env', 'acess', 'insumo', 'outros'];
  const qtdPorLoja = new Map(); // loja|modo → Map(cod → quantidade editada)
  let poll = null;
  const tituloOriginal = document.title;
  document.addEventListener('visibilitychange', () => { if (!document.hidden && document.title.startsWith('✓')) document.title = tituloOriginal; });

  async function buscar(loja) {
    const r = await fetch(TS.api(`pedido?loja=${encodeURIComponent(loja)}`), { credentials: 'same-origin' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Falha ao ler o pedido.');
    return j;
  }

  /** notas de entrada da loja (as mesmas do Estoque); falhou, segue sem elas */
  const notasEntrada = (loja) => fetch(TS.api(`estoque/notas?loja=${encodeURIComponent(loja)}`), { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.notas) || []).catch(() => []);

  const unid = (it) => (it.un === 'Kg' ? 'kg' : (it.un || 'un').toLowerCase());
  /** passo de compra: chá a granel (kg) só em quilo inteiro; o resto, o múltiplo do site (ou 1 unidade) */
  const passoDe = (c, it) => (it.un === 'Kg' ? Math.max(1, Math.ceil(((c && c.mult) || 1) - 1e-9)) : (c && c.mult) || 1);
  // prioridade dos chás a granel: estoque abaixo de 500 g (sempre) e Estrela abaixo de 700 g
  const PISO = 0.5, PISO_ESTRELA = 0.7;
  const qtdTxt = (v, it) => (v == null ? '—' : it.un === 'Kg' ? `${fmt.kg(v)} kg` : `${fmt.un(v)} ${unid(it)}`);
  const segundoDomingoMaio = (ano) => { const d = new Date(Date.UTC(ano, 4, 1)); const dom = (7 - d.getUTCDay()) % 7; return Math.floor(d.getTime() / DIA) + dom + 7; };
  const diaDe = (ano, mmdd) => TS.isoToDay(`${ano}-${mmdd}`);
  const ddmm = (dia) => fmt.date(TS.dayToIso(dia)).slice(0, 5);

  /** janela de um evento num ano: [d0, d1] em dias */
  function janela(ev, ano) {
    if (ev.regra === 'maes') { const d = segundoDomingoMaio(ano); return [d - ev.diasAntes, d]; }
    const d0 = diaDe(ano, ev.de); let d1 = diaDe(ano, ev.ate);
    if (d1 < d0) d1 = diaDe(ano + 1, ev.ate);
    return [d0, d1];
  }
  /** a próxima ocorrência (a que ainda não terminou) e a do ano anterior */
  function proximo(ev, hoje) {
    const ano = +TS.dayToIso(hoje).slice(0, 4);
    // data que vira o ano (ex.: 20/12 a 10/01): em janeiro, a que está acontecendo começou no ano anterior (EST-54)
    const jAnt = janela(ev, ano - 1);
    let j = janela(ev, ano), a = ano;
    if (jAnt[1] >= hoje) { a = ano - 1; j = jAnt; } else if (j[1] < hoje) { a = ano + 1; j = janela(ev, a); }
    return { atual: j, anterior: janela(ev, a - 1), ano: a };
  }
  /** a data comemorativa que a tela abre quando ninguém escolheu: a PRÓXIMA (a que começa antes, entre as que ainda não
   *  terminaram), nunca a primeira da lista — em novembro abria o Dia das Mães, com o Natal a um mês */
  function eventoPadrao(eventos, hoje) {
    let melhor = null, d0 = Infinity;
    for (const ev of eventos || []) { const a = proximo(ev, hoje).atual[0]; if (a < d0) { d0 = a; melhor = ev; } }
    return melhor;
  }
  // ---------- venda conjunta do site (mug → infusor, EST-PED-CONJ-03) ----------
  // O site só vende algumas mugs junto com o infusor delas: o favorito e o robô aceitam em "Colocar Todos no Carrinho" e o
  // par fica guardado (pedido/conjuntos.json, PED.conjuntos). O que vem junto entra no VALOR e na PROPORÇÃO do pedido, mas
  // não vira linha do carrinho (o site já põe). Sem par guardado, nada muda: o painel nunca chuta infusor.
  /** o que vem junto de q unidades da linha r: [{ cod, nome, porUnidade, preco, grupo, qtd, valor }] (quantidade para cima) */
  function juntoDe(r, q = r && r.pedir) {
    if (!r || !r.conj || !(q > 0)) return [];
    return r.conj.itens.map((j) => { const qtd = Math.ceil(q * j.porUnidade - 1e-9); return { ...j, qtd, valor: qtd * (j.preco || 0) }; });
  }
  const valorJunto = (r, q = r && r.pedir) => juntoDe(r, q).reduce((s, j) => s + j.valor, 0);
  /** valor da linha no pedido: o produto + o que vem junto */
  const valorLinha = (r, q = r && r.pedir) => (q > 0 ? q * (r.preco || 0) + valorJunto(r, q) : 0);
  TS.pedidoCalc = { proximo, eventoPadrao, juntoDe, valorJunto, valorLinha };

  /** o cálculo: tudo que a tela mostra */
  let VAL = new Map(); // cod → { dias, faixa, kg } do lote mais urgente (< 90 dias)
  // nd = TS.notasDepois(notas de entrada, estoque.em): notas lançadas depois da planilha do AppNext (a mesma conta do Estoque,
  // EST-07). O prazo continua o do Pedido (pcfg.dias); o que já chegou e ainda não está na planilha é descontado (EST-51,
  // decisão do dono 29/11/2026).
  // resv = reservas de /api/estoque (orçamentos aprovados, conta do servidor em src/reservas.js): o reservado é demanda que já está
  // comprometida — o Pedido usa o estoque LIVRE (saldo − reservado) no lugar do saldo (RES-ENC-04)
  function calcular(M, estoque, ecfg, catalogo, pcfg, modo, ev, editados, ccfg, obrig, espera = {}, nd = null, conj = null, resv = null) {
    const RSV = (resv && resv.porCod) || {};
    const livreDe = (it) => { const r = RSV[String(it.cod)]; return r ? r.livre : Math.max(0, it.qtd || 0); };
    const db = TS.db, I = TS.rules.ids;
    const fim = db.maxDay, hoje = fim + 1;
    const N = pcfg.dias, ent = ecfg.entregaDias;
    const DD = M.ded;
    const catPorCod = new Map(((catalogo && catalogo.itens) || []).map((c) => [String(c.cod), c]));
    const catTxt = db.D.cat;
    const ehLoja = (i) => !I.eg.has(db.cat[i]) && !M.taxa(i);
    const grupoLinha = (i, c) => (c && c.kg ? 'cha' : /envasad|sach/i.test(catTxt[db.cat[i]] || '') ? 'env' : I.chaTotal.has(db.grupo[i]) ? 'cha' : 'acess');

    // de quem é a venda da linha: do item principal; no kit, dos produtos de dentro, na proporção do custo de cada um — a embalagem
    // só acompanha, como o saco e a etiqueta do chá (PED-KIT-GRUPO-01: o 1º item, em geral a caixa, levava a venda toda)
    const grupoItem = (it) => (it.un === 'Kg' ? 'cha' : it.tipoProd === 'envasado' ? 'env' : it.tipo === 'IN' ? 'insumo' : 'acess');
    const partesVenda = (c, cs) => {
      if (!c || !c.kit) return cs.map((_, k) => (k === 0 ? 1 : 0));
      const soInsumo = cs.every(([it]) => grupoItem(it) === 'insumo');
      const peso = cs.map(([it, q]) => (soInsumo || grupoItem(it) !== 'insumo' ? q * (it.custo || 0) : 0)), tot = peso.reduce((a, b) => a + b, 0);
      return peso.map((p) => (tot > 0 ? p / tot : 0));
    };
    // proporção automática: a venda do kit é dividida entre os grupos dos produtos de dentro (decisão do dono, 23/12/2026;
    // PED-KIT-PROP-01); kit sem custo ou só de embalagem fica no grupo dele, para a soma continuar igual às vendas
    const somarNoGrupo = (fatG, i, c, vt) => {
      if (c && c.kit) {
        const cs = M.consumo(i), partes = partesVenda(c, cs);
        if (cs.some(([it], k) => partes[k] > 0 && grupoItem(it) !== 'insumo')) { cs.forEach(([it], k) => { if (partes[k] > 0) fatG[grupoItem(it)] += vt * partes[k]; }); return; }
      }
      fatG[grupoLinha(i, c)] += vt;
    };

    // CMV real: custo ÷ faturamento (só loja, só o que tem custo) nos 3 últimos meses fechados
    const ymAtual = TS.dayToIso(fim).slice(0, 7);
    const meses = new Set();
    { let d = new Date(ymAtual + '-01T12:00:00Z'); for (let k = 0; k < 3; k++) { d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)); meses.add(d.toISOString().slice(0, 7)); } }
    const ymDe = (i) => db.ym[i];

    // ano passado, para a época do ano (reposição) e para o evento
    let lyB0 = fim - 364 - 29, lyB1 = fim - 364, lyN0 = fim - 363, lyN1 = fim - 364 + ent + N;
    let ev0 = null, ev1 = null, evLy0 = null, evLy1 = null, evInfo = null, evLyIni = null;
    if (modo === 'evento' && ev) {
      evInfo = proximo(ev, hoje);
      [ev0, ev1] = evInfo.atual; [evLy0, evLy1] = evInfo.anterior;
      // data que já começou: do ano passado contam só os dias que ainda faltam, do dia equivalente a hoje até o fim (PED-EVENTO-ANDA-01:
      // na véspera do Natal pedia o Natal inteiro de novo)
      evLyIni = hoje > ev0 ? Math.max(evLy0, evLy1 - (ev1 - hoje)) : evLy0;
    }
    const evAndando = evInfo != null && hoje > ev0;
    const temAnoPassado = db.minDay <= lyB0;
    const d30 = fim - 29, dN = fim - N + 1, d90 = fim - 89, d56 = fim - 55;
    const cons = new Map(), lyB = new Map(), lyN = new Map(), lyDias = new Map(), lyEv = new Map(), noEv = new Set(), jaVendeu = new Set();
    const tot = { kg: { b: 0, n: 0 }, un: { b: 0, n: 0 } };
    const contrib = new Map(), vendaItem = new Map(), grupoVt = new Map(), bruto = new Map();
    const fatG = { cha: 0, env: 0, acess: 0 };
    let vendasN = 0, cmvVt = 0, cmvCusto = 0, cresA = 0, cresB = 0, evLyVt = 0, evLyFalta = 0;
    const lim0 = Math.min(lyB0, evLy0 ?? Infinity, d90 - 365, d56 - 365);
    for (let i = 0; i < db.n; i++) {
      const d = db.day[i];
      // produto que já vendeu alguma vez, em qualquer data (PED-NUNCA-01)
      const c = d >= lim0 || modo !== 'evento' ? M.casar(i) : null;
      if (c && c.kit) jaVendeu.add(String(c.kit.cod)); // a venda do kit também é venda do código dele
      if (d < lim0) { if (modo !== 'evento') for (const [it] of M.consumo(i)) jaVendeu.add(it.cod); continue; }
      const loja = ehLoja(i), vt = db.vt[i] || 0;
      if (loja) {
        if (d >= dN) { vendasN += vt; somarNoGrupo(fatG, i, c, vt); }
        // crescimento: últimas 8 semanas × as mesmas 8 do ano passado (igual ao card "Próximas semanas")
        if (d >= d56) cresA += vt; else if (d >= d56 - 364 && d <= fim - 364) cresB += vt;
        if (evLy0 != null && d >= evLy0 && d <= evLy1) { evLyVt += vt; if (d >= evLyIni) evLyFalta += vt; }
        // limite do pedido = quanto custa REPOR: custo de hoje (decisão do dono); Resultado e Rentabilidade usam o custo da data da venda
        if (meses.has(ymDe(i))) { const cu = (M.custoHoje || M.custo)(i); if (cu != null) { cmvVt += vt; cmvCusto += cu; } }
      }
      const cs = M.consumo(i);
      const partes = partesVenda(c, cs);
      cs.forEach(([it, q], k) => {
        const cod = it.cod;
        jaVendeu.add(cod);
        if (d >= d30) cons.set(cod, (cons.get(cod) || 0) + q);
        const g = it.un === 'Kg' ? tot.kg : tot.un;
        if (d >= lyB0 && d <= lyB1) { lyB.set(cod, (lyB.get(cod) || 0) + q); g.b += q; (lyDias.get(cod) || lyDias.set(cod, new Set()).get(cod)).add(d); }
        else if (d >= lyN0 && d <= lyN1) { lyN.set(cod, (lyN.get(cod) || 0) + q); g.n += q; }
        if (evLy0 != null && d >= evLy0 && d <= evLy1) { noEv.add(cod); if (d >= evLyIni) lyEv.set(cod, (lyEv.get(cod) || 0) + q); }
        // grupo do item: pelo que ele é na venda (o principal); saco e etiqueta dos chás = embalagem
        if (d >= d90 && loja) {
          const gm = grupoVt.get(cod) || grupoVt.set(cod, { cha: 0, env: 0, acess: 0, insumo: 0 }).get(cod);
          if (c && c.kit) gm[grupoItem(it)] += vt * partes[k] || 0.001; // item de kit: pelo que ele é (PED-KIT-GRUPO-01)
          else if (k === 0) gm[grupoLinha(i, c)] += vt || 0.001; else gm.insumo += 0.001;
        }
      });
      // vendas com custo dos últimos 90 dias (para saber se o chá ainda vende)
      if (loja && d >= d90 && cs.length) {
        const cu = M.custo(i);
        if (cu != null) cs.forEach(([it, q], j) => {
          const p = partes[j]; if (!(p > 0)) return;
          const k = it.cod; const b = bruto.get(k) || bruto.set(k, { vt: 0, custo: 0, giro: 0, kg: it.un === 'Kg' }).get(k); b.vt += vt * p; b.custo += cu * p; b.giro += q;
        });
      }
      // lucro sem fixos por item (o principal da linha), últimos 30 dias, só loja
      if (loja && d >= d30 && cs.length) {
        const cu = M.custo(i);
        if (cu != null) {
          const dv = DD ? DD.deducoes(i).var : 0;
          cs.forEach(([{ cod }], j) => {
            const p = partes[j]; if (!(p > 0)) return;
            contrib.set(cod, (contrib.get(cod) || 0) + (vt - cu - dv) * p);
            vendaItem.set(cod, (vendaItem.get(cod) || 0) + vt * p);
          });
        }
      }
    }
    const cmvReal = cmvVt > 0 ? cmvCusto / cmvVt : null;
    const pct = pcfg.cmvPct != null ? pcfg.cmvPct / 100 : cmvReal;
    const orcamento = modo === 'evento' ? null : pct != null ? vendasN * pct : null;
    const crescLoja = cresB > 0 ? Math.min(2, Math.max(0.5, cresA / cresB)) : 1;
    const cresc = pcfg.crescimentoPct != null ? 1 + pcfg.crescimentoPct / 100 : crescLoja;

    const lim = (f) => Math.min(3, Math.max(0.4, f));
    const H = ent + N;
    const fatLoja = (g) => (temAnoPassado && g.b > 0 && g.n > 0 ? lim((g.n / H) / (g.b / 30)) : 1);
    const FL = { kg: fatLoja(tot.kg), un: fatLoja(tot.un) };
    const sazonal = (it) => {
      if (!temAnoPassado) return 1;
      const b = lyB.get(it.cod) || 0, n = lyN.get(it.cod) || 0, dias = (lyDias.get(it.cod) || new Set()).size;
      return dias >= 6 && b > 0 ? lim((n / H) / (b / 30)) : FL[it.un === 'Kg' ? 'kg' : 'un'];
    };
    const grupoDe = (cod) => { const g = grupoVt.get(cod); if (!g) return null; return ordemG.reduce((a, k) => (g[k] > (g[a] || 0) ? k : a), 'insumo'); };
    const arred = (q, c, it) => {
      const mult = passoDe(c, it);
      let x = Math.ceil(q / mult - 1e-9) * mult;
      if (c && c.min && x > 0 && x < c.min) x = Math.ceil(c.min / mult - 1e-9) * mult;
      if (c && c.max && x > c.max) x = Math.floor(c.max / mult + 1e-9) * mult;
      return Math.round(x * 1000) / 1000;
    };

    // classe oficial (a mesma do Estoque e margem): mediana do giro mensal nos últimos 3, 6 ou 12 meses fechados × margem,
    // independente do filtro de período; classes travadas à mão valem acima da conta
    const CO = TS.classeOficial(M, ccfg);
    const classe = { get: (cod) => { const x = CO.get(String(cod)); return x ? x.classe : undefined; }, fixa: (cod) => { const x = CO.get(String(cod)); return !!(x && x.fixa); } };
    // ---------- pedido obrigatório (ativo): vem de qualquer forma — conta como estoque chegando e entra no valor ----------
    const OB = new Map();
    const obAtivos = ((obrig && obrig.lista) || []).filter((o) => o.ativo);
    for (const o of obAtivos) for (const x of o.itens) {
      const k = String(x.cod);
      const a = OB.get(k) || OB.set(k, { cod: k, nome: x.nome, qtd: 0, preco: null, de: new Set() }).get(k);
      a.qtd += x.qtd; if (x.preco != null) a.preco = x.preco; a.de.add(o.nome);
    }
    const linhas = [];
    for (const it of estoque.itens) {
      const vel = (cons.get(it.cod) || 0) / 30;
      const prev = vel * (modo === 'evento' ? 1 : sazonal(it));
      const reserva = RSV[String(it.cod)] || null;
      const qtd = livreDe(it); // livre: o reservado para encomenda já tem dono
      const chega = OB.has(String(it.cod)) ? OB.get(String(it.cod)).qtd : 0; // vem no pedido obrigatório
      // já chegou em nota lançada depois da planilha (ainda fora do saldo do AppNext): conta como estoque
      const notasChegou = nd && nd.depoisDe ? nd.depoisDe(it.cod).filter((e) => e.qtd > 0) : [];
      const chegou = notasChegou.reduce((a, e) => a + e.qtd, 0);
      // com encomenda reservada, o que chega (pedido obrigatório e nota lançada depois da planilha) se junta ao saldo e a
      // encomenda sai do total uma vez só (PED-RES-NOTA-01): antes o que chegava descontava a falta da encomenda E somava
      // no estoque. Sem reserva: estoque + o que chega, como sempre.
      const resQ = reserva ? reserva.qtd : 0;
      const total = (reserva ? reserva.saldo : qtd) + chega + chegou;
      const livreEf = Math.max(0, total - resQ); // o que sobra para vender
      // o que a encomenda reservada pede além do saldo e do que chega: entra como demanda, mesmo sem venda (RES-ENC-04)
      const faltaEf = Math.max(0, resQ - total);
      const esp = espera[String(it.cod)] || null; // lista de espera (Clientes → Lista de espera)
      const sinal = reserva ? ' + ' : ' − '; // com reserva, o que chega soma ao saldo dentro dos parênteses
      const txtChega = (chega ? `${sinal}${qtdTxt(chega, it)} que vêm no pedido obrigatório` : '')
        + (chegou ? `${sinal}${notasChegou.map((e) => `${qtdTxt(e.qtd, it)} que já chegaram na NF ${e.nf} de ${TS.notasDepois.ddmm(e.dia)}${e.motivo ? ` (${e.motivo})` : ''}`).join(sinal)}, ainda fora da planilha` : '');
      // com reserva: "estoque livre L (saldo S + o que chega − 🔒 R reservado…)"; sem: "estoque S − o que chega"
      const txtEst = reserva
        ? `livre ${qtdTxt(livreEf, it)} (saldo ${qtdTxt(reserva.saldo, it)}${txtChega} − 🔒 ${qtdTxt(reserva.qtd, it)} reservado para encomenda${reserva.orcs.length ? ` do orçamento nº ${reserva.orcs.map((o) => o.numero).join(', ')}` : ''})`
        : `${qtdTxt(qtd, it)}${txtChega}`;
      let precisa, conta, prior = 0;
      if (modo === 'evento') {
        if (!noEv.has(it.cod)) continue;
        const ly = lyEv.get(it.cod) || 0;
        // consumo normal até começar: no máximo entrega + intervalo de pedidos (o resto as reposições normais cobrem)
        const ate = Math.min(Math.max(0, ev0 - hoje), ent + N);
        const noEvento = ly * cresc, antes = prev * ate;
        precisa = noEvento + antes - livreEf + faltaEf;
        conta = (evAndando
          ? `O ${ev.nome} já começou: conta só o que falta. No ano passado, de ${ddmm(evLyIni)} a ${ddmm(evLy1)}: ${qtdTxt(ly, it)} × crescimento ${fmt.n2(cresc)} = ${qtdTxt(noEvento, it)}.`
          : `No ${ev.nome} do ano passado: ${qtdTxt(ly, it)} × crescimento ${fmt.n2(cresc)} = ${qtdTxt(noEvento, it)}. Consumo normal até lá (${fmt.int(ate)} dias × ${qtdTxt(prev, it)}/dia) = ${qtdTxt(antes, it)}.`)
          + ` Menos o estoque ${reserva ? txtEst : `de ${txtEst}`}.${faltaEf > 0 ? ` Mais ${qtdTxt(faltaEf, it)} que o estoque não cobre da encomenda reservada.` : ''}`;
      } else {
        // chá a granel que vendeu nos últimos 90 dias e está abaixo do piso: entra sempre, na frente
        const cl = classe.get(it.cod);
        const ehCha = it.un === 'Kg' && (grupoDe(it.cod) || 'cha') === 'cha' && (prev > 0 || bruto.has(it.cod));
        prior = ehCha && livreEf < PISO ? 2 : ehCha && cl === 'estrela' && livreEf < PISO_ESTRELA ? 1 : 0;
        // cliente na lista de espera com o estoque zerado: entra na frente de tudo
        if (esp && livreEf <= 0) prior = 3;
        // produto com saldo que nunca vendeu: o mínimo do AppNext não pede reposição, como no Estoque (EST-04, PED-NUNCA-01);
        // encomenda reservada e lista de espera continuam pedindo
        const min = !jaVendeu.has(it.cod) && it.qtd > 0 ? 0 : it.min || 0;
        if (!(prev > 0) && !(min && livreEf < min) && !prior && !(faltaEf > 0)) continue;
        precisa = Math.max(prev * H - livreEf, min - livreEf, prior ? 1e-6 : 0) + faltaEf;
        conta = `Previsão ${qtdTxt(prev, it)}/dia × (${ent} dias de entrega + ${N} dias até o próximo pedido) = ${qtdTxt(prev * H, it)} − estoque ${txtEst}${min && min - livreEf > prev * H - livreEf ? ` · o mínimo do AppNext pede ${qtdTxt(min - livreEf, it)}` : ''}.`
          + (prior === 3 ? ` Prioridade: ${esp.pedidos} ${esp.pedidos === 1 ? 'cliente esperando' : 'clientes esperando'} na lista de espera.` : prior === 2 ? ' Prioridade: estoque abaixo de 500 g.' : prior === 1 ? ' Prioridade: Estrela com estoque abaixo de 700 g.' : '')
          + (faltaEf > 0 ? ` Mais ${qtdTxt(faltaEf, it)} que o estoque não cobre da encomenda reservada.` : '')
          + (it.un === 'Kg' ? ' Chá a granel só em quilo inteiro.' : '')
          + (VAL.has(String(it.cod)) ? ` Atenção: ${qtdTxt(VAL.get(String(it.cod)).kg, it)} deste chá ${VAL.get(String(it.cod)).dias < 0 ? 'estão em lote já vencido' : `vencem em ${VAL.get(String(it.cod)).dias} dias`}: venda antes de comprar mais.` : '');
      }
      if (!(precisa > 0)) continue;
      const c = catPorCod.get(String(it.cod));
      const g = grupoDe(it.cod) || (it.un === 'Kg' ? 'cha' : 'acess');
      const preco = c && c.disp ? c.preco : (it.custo || null);
      // já na loja (sem o obrigatório, que ainda vai chegar), depois de separar a encomenda (PED-RES-NOTA-01)
      const naLoja = reserva ? Math.max(0, reserva.saldo + chegou - resQ) : qtd + chegou;
      const dias = prev > 0 ? naLoja / prev : null;
      const urgente = naLoja <= 0 || (dias != null && dias < ent);
      const lucroDia = (contrib.get(it.cod) || 0) / 30;
      const sugerido = arred(precisa, c, it);
      const site = !catalogo ? 'sem' : !c ? 'fora' : !c.disp ? 'indisp' : 'ok';
      const unidadeEstranha = c && c.disp && it.custo > 0 && (c.preco / it.custo > 4 || c.preco / it.custo < 0.25);
      linhas.push({ cod: it.cod, produto: it.desc, it, c, grupo: g, grupoTxt: GRUPOS[g], qtd, reserva, chega, chegou, notasChegou, prev, dias, urgente, precisa, sugerido, conta, preco, lucroDia, site, unidadeEstranha,
        classe: classe.get(it.cod) || null, classeFixa: classe.fixa(it.cod), prior, esp,
        margem: vendaItem.get(it.cod) ? (contrib.get(it.cod) || 0) / vendaItem.get(it.cod) : null, pedir: 0, motivo: '' });
    }

    // ---------- o resto do catálogo: produtos que não precisam de reposição pela previsão, ou que nem estão no estoque
    // (bens de consumo da operação: etiquetas, sacolas…). Ficam fora da conta do valor; você pede à mão se quiser.
    if (catalogo && catalogo.itens) {
      const ja = new Set(linhas.map((r) => String(r.cod)));
      for (const c of catalogo.itens) {
        const cod = String(c.cod);
        if (ja.has(cod)) continue;
        ja.add(cod);
        const doEst = M.porCod.get(cod);
        const it = doEst || { cod, desc: c.nome, un: 'Un', custo: null, qtd: 0 };
        const g = grupoDe(cod) || (doEst ? (doEst.un === 'Kg' ? 'cha' : doEst.tipo === 'PN' ? 'acess' : 'insumo') : 'outros');
        linhas.push({ cod, produto: doEst ? doEst.desc : c.nome, it, c, grupo: g, grupoTxt: GRUPOS[g], qtd: livreDe(it), reserva: RSV[cod] || null, prev: 0, dias: null, urgente: false, precisa: 0, sugerido: 0,
          conta: doEst ? 'Pela previsão não precisa de reposição agora. Peça à mão se quiser.' : 'Não está no estoque do AppNext (bem de consumo da operação ou produto novo). Peça à mão se precisar.',
          preco: c.disp ? c.preco : null, lucroDia: (contrib.get(cod) || 0) / 30, site: c.disp ? 'ok' : 'indisp', unidadeEstranha: false, classe: classe.get(cod) || null, classeFixa: classe.fixa(cod), margem: null,
          pedir: 0, motivo: '', extra: true, semEstoque: !doEst });
      }
    }

    // linhas do pedido obrigatório: travadas, entram no total e na proporção do grupo, mas não vão para o carrinho
    const obG = { cha: 0, env: 0, acess: 0, insumo: 0, outros: 0 };
    for (const x of OB.values()) {
      const c = catPorCod.get(x.cod), doEst = M.porCod.get(x.cod);
      const it = doEst || { cod: x.cod, desc: x.nome || (c && c.nome) || x.cod, un: 'Un', custo: null, qtd: 0 };
      const g = grupoDe(x.cod) || (doEst ? (doEst.un === 'Kg' ? 'cha' : doEst.tipo === 'PN' ? 'acess' : 'insumo') : 'outros');
      const preco = x.preco != null ? x.preco : c && c.disp ? c.preco : it.custo || null;
      obG[g] += x.qtd * (preco || 0);
      linhas.push({ cod: x.cod, produto: doEst ? doEst.desc : (c && c.nome) || x.nome || x.cod, it, c, grupo: g, grupoTxt: GRUPOS[g], qtd: livreDe(it), reserva: RSV[String(x.cod)] || null, prev: 0, dias: null, urgente: false, precisa: x.qtd, sugerido: x.qtd,
        conta: `Vem no ${[...x.de].join(', ')}: a franquia manda de qualquer forma. Não vai para o carrinho.`, preco, lucroDia: (contrib.get(x.cod) || 0) / 30, site: 'obrig', obrig: true, unidadeEstranha: false,
        classe: classe.get(x.cod) || null, classeFixa: classe.fixa(x.cod), margem: null, pedir: x.qtd, motivo: 'obrigatório' });
    }
    // venda conjunta (EST-PED-CONJ-03): cada linha com par guardado leva o que vem junto; a parte do item que vem junto é a
    // da linha dele no Pedido (a mesma classificação do código); sem parte de proporção, conta na parte do produto principal
    if (conj) {
      const linhaPorCod = new Map();
      for (const r of linhas) if (!linhaPorCod.has(String(r.cod))) linhaPorCod.set(String(r.cod), r);
      for (const r of linhas) {
        const cj = conj[String(r.cod)];
        const its = cj && Array.isArray(cj.junto) ? cj.junto.filter((j) => j && j.cod != null && j.porUnidade > 0) : [];
        if (!its.length) continue;
        r.conj = { em: cj.em || null, itens: its.map((j) => {
          const k = String(j.cod), c = catPorCod.get(k), lj = linhaPorCod.get(k);
          const gj = lj ? lj.grupo : grupoDe(k);
          return { cod: k, nome: j.nome || (c && c.nome) || (lj && lj.produto) || k, porUnidade: j.porUnidade,
            preco: j.preco > 0 ? j.preco : c && c.disp && c.preco > 0 ? c.preco : (lj && lj.preco) || null,
            grupo: ['cha', 'env', 'acess'].includes(gj) ? gj : ['cha', 'env', 'acess'].includes(r.grupo) ? r.grupo : 'acess' };
        }) };
        if (r.obrig) for (const j of juntoDe(r)) obG[j.grupo] += j.valor; // o obrigatório também chega com o que vem junto
      }
    }
    const obTotal = Object.values(obG).reduce((a, v) => a + v, 0);

    // ---------- distribuição do valor ----------
    const compraveis = linhas.filter((r) => !r.extra && (r.site === 'ok' || r.site === 'sem'));
    const prioridade = (a, b) => ((b.prior || 0) - (a.prior || 0)) || (b.urgente - a.urgente) || (b.lucroDia - a.lucroDia) || (b.prev * (b.preco || 0) - a.prev * (a.preco || 0));
    const fatSoma = fatG.cha + fatG.env + fatG.acess;
    const shareVendas = { cha: fatSoma ? fatG.cha / fatSoma : 0, env: fatSoma ? fatG.env / fatSoma : 0, acess: fatSoma ? fatG.acess / fatSoma : 0 };
    // proporção definida por você (ex.: 100% chás a granel): grupo com 0% não entra no pedido sugerido
    const pm = pcfg.proporcao;
    const manual = !!(pm && pm.cha + pm.env + pm.acess > 0);
    const share = manual ? { cha: pm.cha / 100, env: pm.env / 100, acess: pm.acess / 100 } : shareVendas;
    const custoDe = (r, q) => valorLinha(r, q); // com o que vem junto (mug → infusor)
    if (orcamento == null) {
      for (const r of compraveis) { r.pedir = r.sugerido; r.motivo = 'completo'; }
    } else {
      // embalagens e insumos acompanham os chás: entram primeiro, fora da proporção
      // o pedido obrigatório já ocupa parte do valor: embalagens/outros saem antes; chás, envasados e acessórios contam na parte do grupo
      let gasto = obG.insumo + obG.outros;
      for (const r of compraveis.filter((x) => x.grupo === 'insumo')) { r.pedir = r.sugerido; r.motivo = 'completo'; gasto += custoDe(r, r.pedir); }
      const resto = Math.max(0, orcamento - gasto);
      const alvo = { cha: resto * share.cha, env: resto * share.env, acess: resto * share.acess };
      const folga = 1 + pcfg.folgaPct / 100;
      const usado = { cha: obG.cha, env: obG.env, acess: obG.acess };
      const mult = (r) => passoDe(r.c, r.it);
      const encaixar = (r, cabe) => {
        const falta = r.sugerido - r.pedir;
        if (falta <= 0 || !(r.preco > 0)) return 0;
        const ja = custoDe(r, r.pedir);
        if (custoDe(r, r.sugerido) - ja <= cabe + 0.005) { const v = custoDe(r, r.sugerido) - ja; r.pedir = r.sugerido; return v; }
        const m = mult(r), un = r.preco + (r.conj ? r.conj.itens.reduce((a, j) => a + j.porUnidade * (j.preco || 0), 0) : 0);
        let q = Math.floor(cabe / (m * un) + 1e-9) * m;
        while (q > 0 && custoDe(r, r.pedir + q) - ja > cabe + 0.005) q -= m; // o que vem junto arredonda para cima
        if (q <= 0) return 0;
        if (r.c && r.c.min && r.pedir + q < r.c.min) return 0;
        r.pedir = Math.round((r.pedir + q) * 1000) / 1000;
        return custoDe(r, r.pedir) - ja;
      };
      // 1ª passada: cada grupo até a sua parte (com a folga)
      for (const g of ['cha', 'env', 'acess']) {
        for (const r of compraveis.filter((x) => x.grupo === g).sort(prioridade)) {
          const cabe = Math.min(alvo[g] * folga - usado[g], resto - usado.cha - usado.env - usado.acess);
          if (cabe <= 0) break;
          usado[g] += encaixar(r, cabe);
        }
      }
      // 2ª passada: o que sobrou do valor vai para quem ainda precisa, na mesma prioridade
      for (const r of compraveis.filter((x) => x.grupo !== 'insumo' && (!manual || share[x.grupo] > 0)).sort(prioridade)) {
        const cabe = resto - usado.cha - usado.env - usado.acess;
        if (cabe <= 0.5) break;
        usado[r.grupo] += encaixar(r, cabe);
      }
      for (const r of compraveis) r.motivo = r.pedir >= r.sugerido ? 'completo' : r.pedir > 0 ? 'parcial' : 'fora do valor';
    }
    for (const r of linhas) {
      r.sugeridoPedir = r.pedir;
      if (editados && editados.has(String(r.cod)) && (r.site === 'ok' || r.site === 'sem')) r.pedir = editados.get(String(r.cod));
    }
    return { linhas, vendasN, cmvReal, cmvVt, cmvCusto, cmvMeses: [...meses].sort(), pct, orcamento, share, shareVendas, propManual: manual, classeMeses: CO.meses, obTotal, obG, obAtivos, fatG, crescLoja, cresc, evInfo, ev, evLyVt, evLyFalta, evLyIni, evAndando, temAnoPassado, N, ent, hoje };
  }

  // ---------- tela ----------
  TS.pages.pedido = function (root) {
    if (poll) { clearTimeout(poll); poll = null; }
    root.append(TS.subEstoque('pedido'));
    root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', { class: 'page-title' }, 'Pedido'),
      h('div', { class: 'page-sub' }, 'Pedido sugerido para a franqueadora e o robô que monta o carrinho no Sistema de Pedidos'))));
    if (!state.loja || state.loja === 'todas') { root.append(h('div', { class: 'notice' }, 'O pedido é de cada loja: escolha uma loja no seletor do topo.')); return; }
    const corpo = h('div', null, h('div', { class: 'loading' }, h('div', null, h('div', { class: 'spinner' }), h('p', null, 'Montando o pedido…'))));
    root.append(corpo);
    const loja = state.loja;
    Promise.all([TS.estoqueBuscar(loja), buscar(loja).then(async (p) => {
      // notas de entrada: o que entrou depois da planilha de estoque já chegou e não é pedido de novo (EST-51); sem elas, a conta segue sem desconto
      const [sug, notas] = await Promise.all([TS.sug ? TS.sug.paraPedido(loja, p).catch(() => p.sugestoes || []) : p.sugestoes, notasEntrada(loja)]);
      p.sugestoes = sug; p.notasEntrada = notas; return p;
    }), TS.custosLoja(), TS.validade ? TS.validade.riscoPorCod(loja) : new Map(), TS.foto ? TS.foto.carregar() : null]).then(([e, p, M, vl]) => {
      if (!corpo.isConnected) return;
      VAL = vl; // lotes de chá a granel perto da validade (Estoque → Validade)
      if (!e.estoque || !e.estoque.itens || !e.estoque.itens.length || !M) {
        corpo.replaceChildren(h('div', { class: 'notice' }, 'Ainda não há estoque desta loja no painel. O pedido usa o estoque e o custo do AppNext: veja Estoque e Margem.'));
        return;
      }
      pintar(corpo, loja, M, e, p);
    }).catch((err) => corpo.replaceChildren(h('div', { class: 'notice err' }, err.message)));
  };

  function pintar(corpo, loja, M, e, p, Rpronto) {
    corpo.replaceChildren();
    const modo = state.pedModo || 'repor';
    const eventos = p.cfg.eventos || [];
    const ev = modo === 'evento' ? (eventos.find((x) => x.id === state.pedEvento) || eventoPadrao(eventos, TS.db.maxDay + 1)) : null;
    // parâmetros desta tela (começam pelos salvos; só valem para a loja depois de "Salvar")
    const par = state.pedPar && state.pedPar.loja === loja ? state.pedPar : (state.pedPar = { loja, ...p.cfg });
    const chave = `${loja}|${modo}|${ev ? ev.id : ''}`;
    const editados = qtdPorLoja.get(chave) || qtdPorLoja.set(chave, new Map()).get(chave);
    // Rpronto: redesenho depois de pôr/tirar um produto (não refaz a conta; as quantidades já estão nas linhas)
    const R = Rpronto || calcular(M, e.estoque, e.cfg, p.catalogo, par, modo, ev, editados, e.classe, p.obrigatorio, p.espera || {}, TS.notasDepois ? TS.notasDepois(p.notasEntrada, e.estoque.em) : null, p.conjuntos || null, e.reservas || null);
    // ⭐ sugestões da equipe: só marcam a linha (não mudam a conta); quem faz o pedido decide no quadro
    const SUG = new Map((p.sugestoes || []).map((g) => [String(g.cod), g]));
    for (const r of R.linhas) r.sug = SUG.get(String(r.cod)) || null;

    // ---------- controles ----------
    const num = (v, attrs) => h('input', { class: 'f-input', type: 'number', value: v ?? '', style: { maxWidth: '96px' }, ...attrs });
    // campos automáticos (CMV real, crescimento da loja) já vêm preenchidos; se você digitar, vira manual
    const auto = (el, ativo) => { el.dataset.auto = ativo ? '1' : '0'; if (ativo) el.classList.add('ped-auto'); el.addEventListener('input', () => { el.dataset.auto = '0'; el.classList.remove('ped-auto'); }); return el; };
    const um = (x) => Math.round(x * 10) / 10;
    const iPct = auto(num(par.cmvPct ?? (R.cmvReal != null ? um(R.cmvReal * 100) : null), { min: 1, max: 90, step: '0.5' }), par.cmvPct == null);
    const iDias = num(par.dias, { min: 3, max: 60 });
    const iFolga = num(par.folgaPct, { min: 0, max: 100 });
    const iCresc = auto(num(par.crescimentoPct ?? um((R.crescLoja - 1) * 100), { min: -80, max: 300, step: '0.1' }), par.crescimentoPct == null);
    const ler = () => {
      const v = (i) => (i.dataset.auto === '1' || i.value === '' ? null : +i.value);
      Object.assign(par, { cmvPct: v(iPct), dias: Math.max(3, Math.min(60, Math.round(+iDias.value || p.cfg.dias))), folgaPct: v(iFolga) ?? 10, crescimentoPct: v(iCresc) });
    };
    // recalcula ao sair do campo; espera um instante para não redesenhar a tela no meio do clique em "Salvar"
    let pendente = null;
    const aplicar = () => { ler(); editados.clear(); pintar(corpo, loja, M, e, p); };
    [iPct, iDias, iFolga, iCresc].forEach((i) => i.addEventListener('change', () => { clearTimeout(pendente); pendente = setTimeout(aplicar, 250); }));
    const msg = h('span', { class: state.pedMsg ? state.pedMsg[0] : 'muted' }, state.pedMsg ? state.pedMsg[1] : '');
    state.pedMsg = null;
    const salvar = h('button', { type: 'button', class: 'btn' }, 'Salvar como padrão da loja');
    salvar.addEventListener('pointerdown', () => { clearTimeout(pendente); pendente = null; });
    salvar.addEventListener('click', async () => {
      clearTimeout(pendente); pendente = null;
      ler();
      salvar.disabled = true; msg.className = 'muted'; msg.textContent = 'Salvando…';
      try {
        const r = await fetch(`/api/pedido/cfg?loja=${encodeURIComponent(loja)}`, { method: 'PUT', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ cmvPct: par.cmvPct, dias: par.dias, folgaPct: par.folgaPct, crescimentoPct: par.crescimentoPct, proporcao: par.proporcao || null, eventos }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || 'Falha ao salvar.');
        p.cfg = j.cfg;
        state.pedMsg = ['pos', `Salvo como padrão da loja: ${par.cmvPct != null ? fmt.n1(par.cmvPct) + '% das vendas' : 'CMV real'}, ${par.dias} dias${par.proporcao ? `, proporção ${par.proporcao.cha}/${par.proporcao.env}/${par.proporcao.acess}%` : ''}.`];
        editados.clear();
        pintar(corpo, loja, M, e, p);
        return;
      } catch (err) { msg.className = 'neg'; msg.textContent = err.message; }
      salvar.disabled = false;
    });
    const lbl = (t, el, suf, dica, nota) => h('label', { title: dica || null }, h('span', null, t, dica ? h('span', { class: 'ped-i', 'aria-hidden': 'true' }, 'ⓘ') : null), h('div', null, el, suf ? ' ' + suf : ''), nota || null);
    const mesTxt = (ym) => new Date(ym + '-15T12:00:00Z').toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('. de ', '/').replace('.', '');
    const dicaCmv = R.cmvReal == null ? 'Percentual do faturamento da loja (sem Espaço Gourmet) que vira pedido. Ainda não dá para calcular o CMV real: faltam vendas com custo nos 3 últimos meses fechados.'
      : `Percentual do faturamento da loja (sem Espaço Gourmet) que vira pedido.\n\nAutomático: o CMV real: ${fmt.pct(R.cmvReal)}.\nCMV = custo dos produtos vendidos ÷ faturamento, só loja, nos 3 últimos meses fechados (${R.cmvMeses.map(mesTxt).join(', ')}):\n${fmt.brl0(R.cmvCusto)} de custo ÷ ${fmt.brl0(R.cmvVt)} vendidos = ${fmt.pct(R.cmvReal)}.\nO custo é o de hoje (quanto custa repor agora), não o da data da venda.\n\nOu seja: o pedido repõe o que saiu da loja. Digite outro % para pedir mais ou menos (vira manual; "voltar ao automático" desfaz).`;
    const voltar = (campo) => h('a', { href: '#', onclick: (x) => { x.preventDefault(); par[campo] = null; editados.clear(); pintar(corpo, loja, M, e, p); } }, 'voltar ao automático');
    const notaCmv = h('small', { class: 'ped-nota' }, par.cmvPct == null ? 'automático: CMV real' : h('span', null, `manual · CMV real ${fmt.pct(R.cmvReal)} · `, voltar('cmvPct')));
    const notaCresc = h('small', { class: 'ped-nota' }, par.crescimentoPct == null ? 'automático: últimas 8 semanas' : h('span', null, `manual · da loja ${fmt.pct(R.crescLoja - 1)} · `, voltar('crescimentoPct')));
    const cat = blocoCatalogo(corpo, loja, M, e, p);
    const est = blocoEstoque(loja, e);
    // ajustes numa linha só (modo + campos + salvar à direita); a situação do estoque/catálogo e os botões de atualizar ficam numa linha discreta abaixo
    // no celular os ajustes ficam recolhidos numa linha de resumo (a tela abre pelos números do pedido); toque para mudar
    const MOB_CTL = matchMedia('(max-width: 760px)').matches;
    const linhaCtl = h('div', { class: 'ped-ctl-linha' },
      h('div', { class: 'ped-ctl-l' },
        TS.seg([['Reposição', 'repor'], ['Data comemorativa', 'evento']], modo, (v) => { state.pedModo = v; pintar(corpo, loja, M, e, p); }),
        modo === 'evento' ? h('select', { class: 'f-input', onchange: (x) => { state.pedEvento = x.target.value; pintar(corpo, loja, M, e, p); } },
          eventos.map((x) => h('option', { value: x.id, selected: ev && x.id === ev.id || null }, x.nome))) : null),
      h('div', { class: 'est-cfg-g ped-ctl-g' },
        modo === 'repor' ? lbl('Valor do pedido', iPct, '% das vendas', dicaCmv, notaCmv) : null,
        modo === 'repor' ? lbl('Vendas de', iDias, 'dias', 'Período de vendas usado no valor e intervalo até o próximo pedido (ex.: 7 para pedido semanal, 14 para quinzenal).') : null,
        modo === 'repor' ? lbl('Folga da proporção', iFolga, '%', 'Quanto cada grupo (chás, envasados, acessórios) pode passar da sua parte antes de o valor ir para os outros.') : null,
        modo === 'evento' ? lbl('Crescimento', iCresc, '%', `Quanto a mais (ou a menos) que no ano passado se vende na data.\n\nAutomático: o crescimento da loja nas últimas 8 semanas contra as mesmas 8 semanas do ano passado (${fmt.pct(R.crescLoja - 1)}), o mesmo do card "Próximas semanas" em Estoque e margem.\n\nDigite outro valor se espera mais ou menos movimento.`, notaCresc) : null),
      h('div', { class: 'ped-ctl-salvar' }, msg, salvar));
    const resumoCtl = modo === 'evento' ? `Data comemorativa · ${ev ? ev.nome : 'nenhuma'}` : `Reposição · ${R.pct != null ? fmt.pct(R.pct) + ' das vendas' : 'valor automático'} · ${fmt.int(par.dias)} dias`;
    const controles = h('div', { class: 'card ped-ctl' },
      MOB_CTL ? h('details', { class: 'ped-ctl-rec', open: state.pedCtlAberto || (state.pedMsg && state.pedMsg[0] === 'neg') || null, ontoggle: (x) => { state.pedCtlAberto = x.target.open; } },
        h('summary', { title: 'Toque para mudar o modo, o valor do pedido e os dias' }, h('b', null, resumoCtl), h('span', { class: 'ped-ctl-ed' }, ' ✎ mudar')), linhaCtl) : linhaCtl,
      h('div', { class: 'ped-cat' }, est.info, cat.info, h('span', { class: 'ped-cat-acoes' }, est.acao, cat.acao), est.st, cat.st));
    // pendências no topo (revisão de 22/11/2026): o carrinho anterior que falta confirmar e o carrinho salvo mudam o que fazer
    // antes de tudo. Os detalhes continuam nos lugares de sempre (histórico no cartão do robô, carrinho salvo nos Produtos).
    const pendTopo = h('div', { class: 'ped-pend' });
    corpo.append(pendTopo);
    {
      const c = p.carrinho;
      if (c && !c.confirmado && !carrinhoAtivo(c) && Array.isArray(c.itens) && !(c.modo === 'navegador' && !c.itens.length)) {
        const aoMudar = (novo) => { p.carrinho = novo; state.pedSugMsg = ''; TS.render(); };
        const quando = new Date(c.inicio).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit' });
        const sim = h('button', { type: 'button', class: 'btn primary', title: 'Marca que este pedido foi finalizado no site. Fica registrado quem confirmou e quando.' }, '✓ Sim, foi feito');
        sim.addEventListener('click', () => acaoCarrinho(loja, 'confirmar', sim, aoMudar));
        const nao = h('button', { type: 'button', class: 'btn ghost-danger', title: 'Apaga o registro: use quando o pedido NÃO foi feito no site. As ⭐ sugestões da equipe que foram para "aguardando entrega" por causa dele voltam para o próximo pedido.' }, 'Não fiz');
        nao.addEventListener('click', () => { if (confirm('Excluir o registro deste carrinho? Use quando o pedido NÃO foi feito no site (montou para testar ou desistiu).\n\nO painel não mexe no site: se o carrinho de lá ainda tiver itens, esvazie por lá.')) acaoCarrinho(loja, 'excluir', nao, aoMudar); });
        pendTopo.append(h('div', { class: 'notice warn ped-pend-car' }, h('div', null, TS.etqPrazo('agora'), ' ', h('b', null, `Carrinho de ${quando}${c.por ? ` (${c.por})` : ''} ainda sem confirmar. `), 'Este pedido foi finalizado no site?'),
          h('div', { class: 'ped-rasc-acoes' }, sim, nao)));
      }
    }
    corpo.append(controles);
    if (modo === 'evento') corpo.append(editorEventos(loja, p, par, () => pintar(corpo, loja, M, e, p)));

    if (modo === 'evento' && !ev) { corpo.append(h('div', { class: 'notice' }, 'Nenhuma data comemorativa cadastrada.')); return; }
    if (modo === 'evento' && !R.evLyVt) {
      corpo.append(h('div', { class: 'notice' }, `Não há vendas no painel em ${fmt.date(TS.dayToIso(R.evInfo.anterior[0]))} a ${fmt.date(TS.dayToIso(R.evInfo.anterior[1]))} (o ${ev.nome} do ano passado). Sem essa base não dá para prever.`));
      return;
    }

    // ---------- KPIs ----------
    const noPedido = R.linhas.filter((r) => r.pedir > 0);
    // valor do pedido com o que vem junto no site (mug → infusor, EST-PED-CONJ-03)
    const total = () => R.linhas.reduce((s, r) => s + valorLinha(r), 0);
    const totalJunto = () => R.linhas.reduce((s, r) => s + valorJunto(r), 0);
    const necessidade = R.linhas.filter((r) => r.site === 'ok' || r.site === 'sem').reduce((s, r) => s + valorLinha(r, r.sugerido), 0);
    // herói (redesenho de 22/11): "seu pedido desta semana" — o número que decide, com o limite e a barra; muda a cada ＋/−
    const kTotal = h('span', { class: 'ped-h-total' }, fmt.brl0(total()));
    const kTotalFoot = h('span', { class: 'ped-h-foot' });
    const kJunto = h('span', { class: 'ped-h-junto muted', hidden: true });
    // composição do valor (com pedido obrigatório): obrigatório + carrinho (+ fora do catálogo) e o que sobra do limite
    const compos = [];
    const desenharCompo = (el) => {
      if (!R.obTotal) { el.replaceChildren(); el.hidden = true; return; }
      el.hidden = false;
      const ob = R.obTotal;
      const car = R.linhas.filter((r) => !r.obrig && r.pedir > 0 && r.site === 'ok').reduce((s2, r) => s2 + valorLinha(r), 0);
      const fora = R.linhas.filter((r) => !r.obrig && r.pedir > 0 && r.site !== 'ok').reduce((s2, r) => s2 + valorLinha(r), 0);
      const tot = ob + car + fora, lim = R.orcamento;
      const base = Math.max(tot, lim || 0) || 1;
      const seg = (v, cls, tit) => (v > 0 ? h('span', { class: 'ped-compo-s ' + cls, style: { width: `${(v / base) * 100}%` }, title: `${tit}: ${fmt.brl(v)}` }) : null);
      el.replaceChildren(
        h('div', { class: 'ped-compo-t' },
          h('span', null, '🔒 Obrigatório ', h('b', null, fmt.brl0(ob))), h('span', { class: 'ped-compo-op' }, '+'),
          h('span', null, '🛒 Carrinho ', h('b', { class: 'ped-compo-car' }, fmt.brl0(car))),
          fora ? [h('span', { class: 'ped-compo-op' }, '+'), h('span', { title: 'Produtos no pedido que não estão disponíveis no catálogo do site: não vão para o carrinho' }, 'fora do site ', h('b', null, fmt.brl0(fora)))] : null,
          h('span', { class: 'ped-compo-op' }, '='), h('span', { class: 'ped-compo-tot' }, 'Total ', h('b', null, fmt.brl0(tot))),
          lim != null ? h('span', { class: 'muted' }, ` de ${fmt.brl0(lim)} · ${tot <= lim ? `sobram ${fmt.brl0(lim - tot)}` : `passa ${fmt.brl0(tot - lim)}`}`) : null),
        h('div', { class: 'ped-compo-bar' }, seg(ob, 'ob', 'Obrigatório'), seg(car, 'car', 'Carrinho'), seg(fora, 'fora', 'Fora do site'), lim != null && tot < lim ? seg(lim - tot, 'sobra', 'Sobra') : null));
    };
    R.novoCompo = () => { const el = h('div', { class: 'ped-compo' }); compos.push(el); desenharCompo(el); return el; };
    // celular: barra fixa no rodapé com o valor do carrinho e o atalho para montar
    const barra = matchMedia('(max-width: 760px)').matches ? h('div', { class: 'ped-barra' }) : null;
    const pintarBarra = () => {
      if (!barra) return;
      const car = R.linhas.filter((r) => !r.obrig && r.pedir > 0 && r.site === 'ok');
      const v = car.reduce((s2, r) => s2 + valorLinha(r), 0), t = total();
      barra.replaceChildren(
        h('div', null, h('small', null, `🛒 Carrinho · ${fmt.int(car.length)} itens`), h('b', null, fmt.brl0(v)),
          R.orcamento != null ? h('small', { class: t > R.orcamento * 1.02 ? 'down' : '' }, t <= R.orcamento ? `sobram ${fmt.brl0(R.orcamento - t)}` : `passa ${fmt.brl0(t - R.orcamento)}`) : null),
        h('button', { type: 'button', class: 'btn primary', title: 'Leva até o cartão do robô, onde o carrinho é montado no Sistema de Pedidos.', onclick: () => { const c = corpo.querySelector('.ped-robo'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 'Ir para o carrinho ›'));
    };
    let cvQuadro = null;
    const pintarTotal = () => {
      compos.forEach(desenharCompo);
      pintarBarra();
      if (cvQuadro) cvQuadro.atualizar(total()); // compras do mês × teto, com este pedido somado
      const t = total(), n = R.linhas.filter((r) => r.pedir > 0).length;
      kTotal.textContent = fmt.brl0(t);
      const nOb = R.linhas.filter((r) => r.obrig).length;
      kTotalFoot.replaceChildren(R.obTotal ? h('span', null, h('b', null, `🛒 ${fmt.int(n - nOb)} no carrinho ${fmt.brl0(t - R.obTotal)}`), ` + 🔒 ${fmt.int(nOb)} obrigatório ${fmt.brl0(R.obTotal)}`) : `${fmt.int(n)} ${n === 1 ? 'produto' : 'produtos'}`,
        R.orcamento ? h('span', { class: t > R.orcamento * 1.02 ? 'down' : '' }, ` · ${fmt.pct(t / R.orcamento, 0)} do valor · ${t <= R.orcamento ? `sobram ${fmt.brl0(R.orcamento - t)}` : `passa ${fmt.brl0(t - R.orcamento)}`}`) : '');
      const tj = totalJunto();
      kJunto.hidden = !(tj > 0);
      kJunto.replaceChildren(...(tj > 0 ? [`inclui ${fmt.brl0(tj)} de itens que vêm junto (infusores) `, TS.dica('O site vende algumas mugs só com o infusor: ele vai junto para o carrinho e o painel já soma no valor e na proporção do pedido. O par foi visto pelo favorito ou pelo robô ao montar o carrinho.')] : []));
      if (hBarra) { hBarra.style.width = `${R.orcamento ? Math.max(0, Math.min(100, (t / R.orcamento) * 100)) : 0}%`; hBarra.parentElement.setAttribute('aria-label', R.orcamento ? `${fmt.pct(t / R.orcamento, 0)} do limite do pedido` : 'sem limite de valor'); }
      mix && pintarMix();
    };
    // herói: 1ª coluna = o pedido (total, itens, % do limite e barra); 2ª = o limite (ou a data comemorativa); 3ª = a referência
    const colPedido = { rot: editados.size ? 'Seu pedido (com alterações)' : 'Pedido sugerido', num: kTotal, linhas: [kTotalFoot, kJunto],
      dica: 'Soma do que está no pedido (custo do site × quantidade), com o pedido obrigatório. Muda na hora a cada ＋/− nos produtos.',
      barra: R.orcamento ? { pct: 0, rotulo: 'parte do limite do pedido' } : null };
    let colMeio, colRef;
    if (modo === 'repor') {
      colMeio = { rot: 'Limite do pedido', num: fmt.brl0(R.orcamento),
        linhas: [R.obTotal ? h('span', null, `obrigatório ${fmt.brl0(R.obTotal)} · `, h('b', null, `para pedir ${fmt.brl0(Math.max(0, R.orcamento - R.obTotal))}`)) : `${fmt.pct(R.pct)} das vendas${par.cmvPct == null ? ' (CMV real)' : ` · CMV real ${fmt.pct(R.cmvReal)}`}`,
          `vendas da loja em ${R.N} dias: ${fmt.brl0(R.vendasN)} (até ${fmt.date(TS.dayToIso(R.hoje - 1))}, sem Espaço Gourmet)`],
        dica: `Limite = ${fmt.pct(R.pct, 1)} das vendas da loja dos últimos ${R.N} dias (${fmt.brl0(R.vendasN)}, sem Espaço Gourmet). CMV real = custo dos produtos vendidos ÷ faturamento, só loja, nos 3 últimos meses fechados: ${fmt.pct(R.cmvReal)}.` };
      colRef = { rot: 'Tudo que precisa', num: fmt.brl0(necessidade), linhas: ['sem limite de valor'], dica: 'Custo de comprar toda a necessidade dos produtos disponíveis, sem o limite do valor do pedido.' };
    } else {
      const [a0, a1] = R.evInfo.atual, [l0, l1] = R.evInfo.anterior;
      const ate = a0 - R.hoje;
      const ateRef = Math.min(Math.max(0, R.evInfo.atual[0] - R.hoje), R.ent + R.N);
      // referência: o CMV sobre o que a loja deve vender até o fim da data (ritmo de agora até começar + previsão da data)
      const prevVendas = (R.vendasN / R.N) * ateRef + R.evLyFalta * R.cresc;
      colMeio = { rot: R.ev.nome, num: `${fmt.date(TS.dayToIso(a0)).slice(0, 5)} a ${fmt.date(TS.dayToIso(a1)).slice(0, 5)}`,
        linhas: [ate > 0 ? `começa em ${fmt.int(ate)} dias · peça até ${fmt.date(TS.dayToIso(a0 - R.ent)).slice(0, 5)}` : 'em andamento',
          `ano passado ${fmt.brl0(R.evLyFalta)} (${ddmm(R.evLyIni)} a ${ddmm(l1)}) · previsão ${fmt.brl0(R.evLyFalta * R.cresc)}`],
        dica: `Para chegar a tempo, peça até ${R.ent} dias (a entrega) antes de começar. Vendas no ano passado: só loja (sem Espaço Gourmet). Previsão = ano passado × crescimento ${fmt.n2(R.cresc)}.${R.evAndando ? ` A data já começou: contam só os dias que faltam (a data inteira vendeu ${fmt.brl0(R.evLyVt)} no ano passado, de ${ddmm(l0)} a ${ddmm(l1)}).` : ''}` };
      colRef = { rot: 'Referência pelo CMV', num: R.pct != null ? fmt.brl0(prevVendas * R.pct) : '—', linhas: [`${fmt.pct(R.pct)} de ${fmt.brl0(prevVendas)} previstos até o fim`],
        dica: `Vendas previstas: ritmo dos últimos ${R.N} dias × ${fmt.int(ateRef)} dias até começar + ${R.ev.nome} do ano passado${R.evAndando ? ' (só os dias que faltam)' : ''} × ${fmt.n2(R.cresc)}. Se o pedido sugerido passar muito disso, há estoque sobrando ou produtos de giro alto; confira as quantidades.` };
    }
    // 2ª passada (23/11/2026): a composição (obrigatório + carrinho = total) fica dentro do herói, no rodapé, em vez de um cartão à parte
    const heroi = TS.heroi([colPedido, colMeio, colRef], { titulo: modo === 'repor' ? 'Seu pedido desta semana' : `Pedido para ${R.ev.nome}`,
      extra: R.obTotal ? h('div', { class: 'ped-p2-compo', 'aria-label': 'Composição do pedido' }, h('div', { class: 'heroi-rot' }, h('span', null, 'Composição do pedido')), R.novoCompo()) : null });
    heroi.classList.add('ped-heroi', 'mt');
    const hBarra = heroi.querySelector('.heroi-barra-ok');
    // ordem da tela (decisão do dono): ajustes → Proporção do pedido → quadros → Pedido obrigatório → ⭐ Sugestões → Produtos → Revisão com a IA
    const marcaProp = h('span', { hidden: true }); corpo.append(marcaProp); // a Proporção é montada mais abaixo e entra aqui
    corpo.append(heroi);
    if (TS.comprasVendas) corpo.append((cvQuadro = TS.comprasVendas.quadroPedido(M, e, total(), { janela: R.ent + R.N, eventos: p.cfg.eventos || [], evento: modo === 'evento' ? ev : null })));
    // janela da classe oficial (3, 6 ou 12 meses): o mesmo controle na tabela de Produtos e nas ⭐ Sugestões da equipe
    const ctlClasseMeses = () => (TS.eu && TS.eu.pode && TS.eu.pode.configurar && modo === 'repor'
        ? h('span', { class: 'ped-cl-meses', title: 'Classe oficial: a mediana do que cada produto vendeu por mês nestes meses fechados × a margem. Vale também na Rentabilidade' },
          h('span', { class: 'f-label' }, 'Classe pelos últimos'),
          TS.seg([['3', '3'], ['6', '6'], ['12 meses', '12']], String(R.classeMeses), async (v) => {
            try { await TS.salvarClasse(loja, { meses: +v }); pintar(corpo, loja, M, e, p); } catch (err) { TS.avisarErro(err); }
          }))
        : h('span', { class: 'muted ped-fx-n' }, `classe pelos últimos ${R.classeMeses} meses`));
    corpo.append(h('div', { class: 'mt' }, cartaoObrigatorio(corpo, loja, M, e, p, R)));
    if (SUG.size) corpo.append(cartaoSugestoes());
    const blocoIA = TS.iaPedido && TS.eu && ['admin', 'franqueado'].includes(TS.eu.perfil) ? cartaoIA(corpo, loja, M, e, p, R, editados, chave) : null; // entra depois dos Produtos
    if (modo === 'evento' && R.evInfo.atual[0] - R.hoje > R.ent + R.N) corpo.append(h('div', { class: 'notice mt' }, `Faltam ${fmt.int(R.evInfo.atual[0] - R.hoje)} dias para o ${R.ev.nome}: isto é uma prévia. O consumo normal até lá foi limitado a ${R.ent + R.N} dias (entrega + intervalo de pedidos), porque as reposições normais cobrem o resto. Refaça perto da data, com o estoque de então.`));
    if (modo === 'evento' && R.evInfo.atual[0] - R.hoje < R.ent) corpo.append(h('div', { class: 'notice warn mt' }, `A entrega leva ${R.ent} dias e o ${R.ev.nome} começa antes disso: o pedido pode chegar atrasado.`));

    // ---------- como o pedido é montado (fica abaixo do gráfico) ----------
    function comoFeito() {
      const li = (t, ...x) => h('li', null, h('b', null, t), ' ', ...x);
      return h('details', { class: 'ped-como', open: state.pedComoAberto || null, ontoggle: (ev) => { state.pedComoAberto = ev.target.open; } },
        h('summary', null, 'Como o pedido é montado'),
        h('ol', null,
          li('Valor do pedido:', R.orcamento != null ? `${fmt.pct(R.pct, 1)} do faturamento dos últimos ${R.N} dias (sem Espaço Gourmet) = ${fmt.brl0(R.orcamento)}.` : 'sem limite de valor.'),
          li('Quanto cada produto precisa:', `previsão de venda por dia (últimos 30 dias, ajustada pela época do ano) × (${R.ent} dias de entrega + ${R.N} dias até o próximo pedido) − o estoque. Se o mínimo do AppNext pedir mais, vale o mínimo (menos em produto com saldo que nunca vendeu).`),
          li('Arredondamento:', 'chá a granel só em quilo inteiro (1 kg, 2 kg…); os outros no múltiplo do site, sempre para cima, respeitando mínimo e máximo do site.'),
          li('Embalagens e insumos', '(saco kraft, etiquetas) entram primeiro, fora da proporção.'),
          li('Pedido obrigatório:', 'o que a franquia manda de qualquer forma (cadastrado em "Pedido obrigatório") já ocupa o valor: sai do limite, conta na parte do grupo dele e as quantidades contam como estoque chegando, para não pedir de novo. Não vai para o carrinho.'),
          li('Divisão do valor:', R.propManual ? 'o resto vai para cada grupo pela proporção que você definiu; grupo com 0% fica fora (dá para pôr à mão).' : 'o resto vai para chás a granel, envasados e acessórios na mesma proporção das vendas do período (a venda de um kit é dividida entre os produtos de dentro).', ` Cada grupo pode passar ${fmt.int(par.folgaPct ?? 10)}% da sua parte (folga).`),
          li('Ordem dentro de cada grupo:', 'antes de tudo, produto zerado com cliente na lista de espera (⏳); 1º chás a granel com estoque abaixo de 500 g (entram sempre, mesmo que a previsão não peça, desde que tenham vendido nos últimos 90 dias); 2º chás Estrela abaixo de 700 g; 3º o que acaba antes da entrega; depois quem deixa mais margem de contribuição por dia. Produto que não cabe inteiro entra com parte da necessidade.'),
          li('Classe (Estrela, Volume, Joia, Peso morto):', `é a classe oficial, a mesma da Rentabilidade. Usa a mediana do que o produto vendeu por mês nos últimos ${R.classeMeses} meses fechados, então um mês de promoção pesa pouco, e a margem do período. "Margem boa" = acima da metade dos produtos e da margem mínima da loja; "Peso morto" só quando vende pouco e a margem de contribuição fica abaixo da margem alvo da loja (as duas em Configurações → Lojas → Estoque e margem). Não muda com o filtro de período. A janela (3, 6 ou 12 meses) muda aqui, acima da tabela ("Classe pelos últimos"), ou em Produtos → Rentabilidade → Produtos por lucro; as classes travadas à mão (🔒) ficam na Rentabilidade.`),
          li('Sobra:', 'o que sobrar do valor vai para quem ainda precisa, na mesma ordem. Use "Limpar ▾ → Completar com a sobra" depois de mexer à mão.'),
          li('Fica de fora:', 'indisponível no site, fora do catálogo FRANQUIAS e o resto do catálogo (o que não precisa agora e os bens de consumo): esses você pede à mão.')));
    }

    // ---------- proporção ----------
    let mix = null;
    const pintarMix = () => {
      const gasto = { cha: 0, env: 0, acess: 0 };
      for (const r of R.linhas) {
        if (!(r.pedir > 0)) continue;
        if (gasto[r.grupo] != null) gasto[r.grupo] += r.pedir * (r.preco || 0);
        for (const j of juntoDe(r)) if (gasto[j.grupo] != null) gasto[j.grupo] += j.valor; // o infusor na parte dele (acessórios)
      }
      const soma = gasto.cha + gasto.env + gasto.acess;
      mix.replaceChildren(...['cha', 'env', 'acess'].map((g) => h('div', { class: 'ped-mix-i' },
        h('div', { class: 'ped-mix-t' }, GRUPOS[g]),
        h('div', { class: 'ped-mix-b' }, h('span', { class: 'ped-mix-alvo', style: { width: `${Math.round((R.share[g] || 0) * 100)}%` } }), h('span', { class: 'ped-mix-ped', style: { width: `${soma ? Math.round((gasto[g] / soma) * 100) : 0}%` } })),
        h('div', { class: 'ped-mix-n' }, `${R.propManual ? 'definido' : 'vendas'} ${fmt.pct(R.share[g], 0)} · pedido ${soma ? fmt.pct(gasto[g] / soma, 0) : '—'} (${fmt.brl0(gasto[g])})`))));
    };
    if (modo === 'repor') {
      mix = h('div', { class: 'ped-mix' });
      pintarMix();
      // proporção: pelas vendas (automático) ou definida por você (ex.: 100% chás); vale para o pedido sugerido
      const pm = par.proporcao || { cha: Math.round(R.shareVendas.cha * 100), env: Math.round(R.shareVendas.env * 100), acess: 100 - Math.round(R.shareVendas.cha * 100) - Math.round(R.shareVendas.env * 100) };
      const iP = Object.fromEntries(['cha', 'env', 'acess'].map((g) => [g, num(pm[g], { min: 0, max: 100, step: 1, style: { maxWidth: '76px' } })]));
      const somaP = h('span', { class: 'muted' });
      const verSoma = () => { const t = ['cha', 'env', 'acess'].reduce((a, g) => a + (+iP[g].value || 0), 0); somaP.textContent = `soma ${t}%`; somaP.className = t === 100 ? 'muted' : 'neg'; return t; };
      const aplicarP = (val) => {
        if (val) Object.entries(val).forEach(([g, v]) => { iP[g].value = v; });
        if (verSoma() !== 100) return;
        par.proporcao = { cha: +iP.cha.value || 0, env: +iP.env.value || 0, acess: +iP.acess.value || 0 };
        editados.clear(); pintar(corpo, loja, M, e, p);
      };
      Object.values(iP).forEach((i) => { i.addEventListener('input', verSoma); i.addEventListener('change', () => aplicarP()); });
      verSoma();
      const ctlP = h('div', { class: 'ped-prop' },
        h('span', { class: 'f-label' }, 'Proporção do pedido'),
        TS.seg([['Pelas vendas', 'auto'], ['Definir', 'manual']], R.propManual ? 'manual' : 'auto', (v) => { if (v === 'auto') { par.proporcao = null; editados.clear(); pintar(corpo, loja, M, e, p); } else aplicarP(); }),
        R.propManual || state.pedPropAberta ? h('span', { class: 'ped-prop-ins' },
          ...['cha', 'env', 'acess'].map((g) => h('label', null, h('span', null, GRUPOS[g]), iP[g], '%')), somaP,
          h('button', { type: 'button', class: 'chip', onclick: () => aplicarP({ cha: 100, env: 0, acess: 0 }) }, '100% chás'),
          h('button', { type: 'button', class: 'chip', onclick: () => aplicarP({ cha: 0, env: 0, acess: 100 }) }, '100% acessórios')) : null,
        h('small', { class: 'muted' }, R.propManual ? 'Grupo com 0% fica fora do pedido sugerido (dá para pôr à mão). "Salvar como padrão da loja" guarda esta proporção.' : 'Automático: a parte de cada grupo nas vendas do período.'));
      marcaProp.replaceWith(h('div', { class: 'mt ped-sec-prop' }, TS.card('Proporção do pedido', `Parte de cada grupo ${R.propManual ? 'definida por você' : `nas vendas dos últimos ${R.N} dias`} (cinza) e no pedido (verde). Embalagens e insumos (saco kraft, etiquetas) entram antes, fora da proporção.${R.propManual ? '' : ' A venda de um kit é dividida entre os produtos de dentro (chá, envasado, acessório), pelo custo de cada um.'}`, ctlP, mix, comoFeito())));
    }
    pintarTotal();

    /**
     * Grupo, subgrupo e margem bruta de tabela de cada linha, pelo cadastro de preços do AppNext (e.tabela).
     * Chá a granel (em kg): os pacotes dele no cadastro; margem = média entre o de 50 g e o de 100 g (ou o que existir).
     */
    function cadastroDasLinhas(ls) {
      const itens = (e.tabela && e.tabela.itens) || [];
      if (!itens.length || !M.custoCadastro) return;
      const porEst = new Map(); // código do estoque → [{ g, margem, preco, custo }]
      for (const t of itens) {
        if (!(t.preco > 0.011)) continue; // R$ 0,01 = preço simbólico
        const c = M.custoCadastro(t.cod, t.desc);
        if (!c || !c.it) continue;
        const k = String(c.it.cod);
        (porEst.get(k) || porEst.set(k, []).get(k)).push({ g: c.kg ? c.g : null, margem: (t.preco - c.custo) / t.preco, preco: t.preco, custo: c.custo });
      }
      // subgrupo e grupo do cadastro: a mesma conta do Estoque (TS.grupoProd.cadastroPorEstoque, ESTQ-GRP-01)
      const cadSub = TS.grupoProd.cadastroPorEstoque(itens, M.custoCadastro);
      const media = (xs) => xs.reduce((a, x) => a + x.margem, 0) / xs.length;
      for (const r of ls) {
        const ps = porEst.get(String(r.cod)) || [];
        const cs = cadSub.get(String(r.cod)) || {};
        r.sub = cs.sub || '';
        r.grp = cs.grupo || '';
        const com = ps.filter((x) => x.margem != null && isFinite(x.margem));
        if (!com.length) { r.margemPac = null; r.margemTxt = ''; continue; }
        if (r.it.un === 'Kg') {
          const alvo = com.filter((x) => x.g === 50 || x.g === 100), usa = alvo.length ? alvo : com;
          r.margemPac = media(usa);
          r.margemTxt = `${alvo.length === 2 ? 'Média dos pacotes de 50 g e 100 g' : alvo.length ? `Só tem o pacote de ${alvo[0].g} g no cadastro` : 'Sem pacote de 50 g nem de 100 g: média dos tamanhos que existem'}:\n` + usa.sort((x, y) => (x.g || 0) - (y.g || 0)).map((x) => `${x.g ? x.g + ' g' : 'pacote'}: preço ${fmt.brl(x.preco)} − custo ${fmt.brl(x.custo)} = ${fmt.pct(x.margem)}`).join('\n');
        } else {
          r.margemPac = media(com);
          r.margemTxt = `Preço de tabela ${fmt.brl(com[0].preco)} − custo ${fmt.brl(com[0].custo)} = ${fmt.pct(com[0].margem)}`;
        }
      }
    }
    // ---------- tabela ----------
    // Abas na ordem em que a pessoa pensa o pedido (decisão do dono): o que chega → o que a franquia manda → o que eu ponho →
    // o que falta decidir → tudo o que existe. [rótulo, quais linhas, explicação]
    const daPraPedir = (r) => r.site === 'ok' || r.site === 'sem';
    // precisa repor (ou a equipe pediu) e ainda não está no carrinho
    const aVerificar = (r) => !r.obrig && !(r.pedir > 0) && (!r.extra || !!r.sug);
    const FILTROS = {
      carrinho: ['Carrinho completo', (r) => r.pedir > 0, 'Tudo o que vai chegar: o pedido obrigatório da franquia mais o que você adicionou.'],
      ...(R.obTotal ? { obrig: ['Pedido obrigatório', (r) => r.obrig, 'O que a franquia manda de qualquer forma. Não vai para o carrinho (pedir de novo duplicaria).'] } : {}),
      pedido: ['Complemento', (r) => r.pedir > 0 && !r.obrig, 'O que você adicionou: é isto que vai para o carrinho do Sistema de Pedidos.'],
      ver: ['Verificar', (r) => aVerificar(r) && (daPraPedir(r) || !!state.pedVerTudo), 'O que precisa repor pela conta do painel ou que a equipe pediu (⭐) e ainda não está no carrinho. Só o que dá para pedir agora.'],
      site: ['Site de pedidos completo', (r) => !r.obrig, 'Todos os produtos: o catálogo inteiro da franquia e o que a loja tem. Use o filtro "No site" para ver só os disponíveis, os indisponíveis ou os fora do catálogo.'],
    };
    const filtro = FILTROS[state.pedFiltro] ? state.pedFiltro : 'pedido';
    const SITK = (r) => (r.obrig ? 'obrig' : r.extra ? (r.semEstoque ? 'semest' : 'semnec') : r.qtd <= 0 ? 'acabou' : r.urgente ? 'falta' : r.dias != null && r.dias < R.ent + R.N ? 'pedir' : 'ok');
    const SITS = { acabou: ['Acabou', 'erro'], falta: ['Falta antes da entrega', 'erro'], pedir: ['Pedir', 'warn'], ok: ['OK', 'ok'], semnec: ['Não precisa agora', 'ok'], semest: ['Fora do estoque', 'muted'], obrig: ['🔒 Obrigatório', 'warn'] };
    const SITU = (r) => SITS[SITK(r)];
    // filtros extras (valem em qualquer aba): grupo, situação e classe
    const FX0 = () => ({ g: '', gp: '', s: '', c: '', m: '', sb: '', d: '' });
    const fx = state.pedFx || (state.pedFx = FX0());
    if (fx.sb == null) fx.sb = '';
    if (fx.gp == null) fx.gp = '';
    if (fx.d == null) fx.d = '';
    // subgrupo e margem bruta de cada produto, pelo cadastro de preços (o chá a granel junta os pacotes dele)
    // o grupo mostrado é o do AppNext (CHÁ VERDE AROMATIZADO: definição única em grupoprod.js) e o do filtro é o mesmo do filtro das Vendas (CHÁ AROMATIZADO);
    // produto sem venda usa o grupo do cadastro de preços; sem cadastro fica sem grupo (nunca a parte do pedido: um expositor
    // em kg apareceria como "Chás a granel")
    if (!R._cad) { R._cad = true; cadastroDasLinhas(R.linhas); for (const r of R.linhas) { const g = TS.grupoProd.de(r.cod, r.produto, r.it && r.it.un === 'Kg'); r.grpTxt = (g && g.grupo) || r.grp || ''; r.gpTxt = TS.grupoProd.filtro(r.cod, r.produto, r.it && r.it.un === 'Kg', r.grp); } }
    // página e ordem da tabela sobrevivem quando a tela se redesenha (mudar uma quantidade não volta para a 1ª página);
    // a linha que mudou de aba com a alteração fica onde está até trocar de aba ou de filtro (não some da frente)
    const chaveVista = filtro + '|' + JSON.stringify(fx);
    const estTab = state.pedTab && state.pedTab.k === chaveVista ? state.pedTab : (state.pedTab = { k: chaveVista, page: 0, ficam: new Set() });
    const multDe = (r) => (r.c && r.c.mult > 1 ? r.c.mult : 0);
    const passa = (r, sem) => (sem === 'm' || !fx.m || (fx.m === 'sim') === (multDe(r) > 0)) && (sem === 'sb' || !fx.sb || (r.sub || 'sem') === fx.sb) && (sem === 'd' || !fx.d || r.site === fx.d) && (sem === 'gp' || !fx.gp || r.gpTxt === fx.gp) && (sem === 'g' || !fx.g || r.grupo === fx.g) && (sem === 's' || !fx.s || SITK(r) === fx.s) && (sem === 'c' || !fx.c || (r.classe || 'sem') === fx.c);
    const cont = (k) => R.linhas.filter((r) => FILTROS[k][1](r) && passa(r)).length;
    for (const r of R.linhas) r.ficou = false;
    const linhas = R.linhas.filter((r) => { if (!passa(r)) return false; if (FILTROS[filtro][1](r)) return true; if (estTab.ficam.has(String(r.cod))) { r.ficou = true; return true; } return false; });
    const naAba = R.linhas.filter(FILTROS[filtro][1]);
    // subgrupo só aparece quando diz algo além do nome (no cadastro, o subgrupo de muitos chás é o próprio nome do chá)
    const subDif = (r) => !!r.sub && TS.norm(r.sub) !== TS.norm(r.produto);
    const seletor = (chave, rot, todos, opcoes, valorDe, dica) => {
      const n = (v) => naAba.filter((r) => passa(r, chave) && valorDe(r) === v).length;
      const s = h('select', { class: 'f-input ped-fx' + (fx[chave] ? ' on' : ''), 'aria-label': rot, title: dica || null, onchange: (x) => { fx[chave] = x.target.value; pintar(corpo, loja, M, e, p); } },
        h('option', { value: '' }, `${rot}: ${todos}`),
        opcoes.filter(([v]) => n(v) || fx[chave] === v).map(([v, t]) => h('option', { value: v, selected: fx[chave] === v || null }, `${rot}: ${t} (${n(v)})`)));
      return s;
    };
    const filtrosExtra = h('div', { class: 'ped-fxs' },
      seletor('gp', 'Grupo', 'todos', [...new Set(naAba.map((r) => r.gpTxt))].sort((x, y) => (x === 'sem grupo') - (y === 'sem grupo') || x.localeCompare(y, 'pt-BR')).map((v) => [v, v]), (r) => r.gpTxt, 'Os mesmos grupos do filtro das Vendas (CHÁ AROMATIZADO junta todos os aromatizados; no chá a granel, o dos pacotes dele). Produto que nunca vendeu entra pelo grupo do cadastro, já convertido; sem nenhum dos dois, fica em "sem grupo".'),
      (() => { const subs = [...new Set(naAba.filter((r) => passa(r, 'sb')).map((r) => r.sub || 'sem'))].sort((x, y) => (x === 'sem') - (y === 'sem') || x.localeCompare(y, 'pt-BR')); return subs.length > 1 || fx.sb ? seletor('sb', 'Subgrupo', 'todos', subs.map((v) => [v, v === 'sem' ? 'sem subgrupo' : v]), (r) => r.sub || 'sem') : null; })(),
      seletor('d', 'No site', 'todos', [['ok', 'disponível para pedir'], ['indisp', 'indisponível agora'], ['fora', 'fora do catálogo'], ['sem', 'catálogo não lido']], (r) => r.site, 'Situação do produto no Sistema de Pedidos da franquia. "Disponível para pedir" mostra só o que dá para colocar no carrinho agora.'),
      seletor('s', 'Situação', 'todas', Object.entries(SITS).map(([k, [t]]) => [k, t]), SITK),
      seletor('c', 'Classe', 'todas', [...Object.entries(CLASSES), ['sem', 'sem classe']], (r) => r.classe || 'sem'),
      seletor('m', 'Múltiplo', 'todos', [['sim', 'vende em múltiplos'], ['nao', 'unidade']], (r) => (multDe(r) ? 'sim' : 'nao')),
      seletor('g', 'Parte do pedido', 'todas', ordemG.map((g) => [g, GRUPOS[g]]), (r) => r.grupo, 'As partes da "Proporção do pedido" (chás a granel, envasados, acessórios, embalagens): é por elas que o painel divide o valor do pedido.'),
      fx.g || fx.gp || fx.d || fx.s || fx.c || fx.m || fx.sb ? h('button', { type: 'button', class: 'btn ped-fx-limpa', onclick: () => { state.pedFx = FX0(); pintar(corpo, loja, M, e, p); } }, '✕ Tirar filtros') : null,
      h('span', { class: 'muted ped-fx-n' }, `${fmt.int(linhas.length)} ${linhas.length === 1 ? 'produto' : 'produtos'}`),
      // janela da classe oficial (a mesma do Estoque e margem): muda a classe e a prioridade "Estrela abaixo de 700 g"
      ctlClasseMeses());
    const totalAgora = total();
    const sobra = R.orcamento != null ? R.orcamento - totalAgora : null;
    const MOBILE = matchMedia('(max-width: 760px)').matches;
    // ⭐ ao lado do nome: quem da equipe pediu e o recado (a decisão é no quadro "⭐ Sugestões da equipe")
    const tituloSug = (g) => { const rec = g.notas.map((n) => [n.justificativa, n.recado].filter(Boolean).join(' · ')).filter(Boolean).join(' | '); return `Pedido da equipe: ${g.pessoas.join(', ')}${rec ? ` — ${rec}` : ''}. A estrela não muda a conta do pedido.`; };
    // nome do produto (com as marcas); no computador, o grupo do AppNext e o subgrupo embaixo do nome (sem a coluna Grupo:
    // a tabela não rola para o lado a 1100 px — grupo pela regra de grupoprod.js). O cartão do celular mostra o grupo na linha própria.
    const grpEl = (r) => h('small', { class: 'est-tam ped-grp', title: 'Grupo do produto no AppNext, como sai nas vendas (ex.: CHÁ VERDE AROMATIZADO) e, ao lado, o subgrupo do cadastro. No chá a granel, os dos pacotes dele. Produto que ainda não vendeu mostra o grupo do cadastro de preços; sem cadastro, fica sem grupo.' }, r.grpTxt || '—', subDif(r) ? h('small', { class: 'ped-sub' }, r.sub) : null);
    // 🔒 reservado para encomenda (orçamento aprovado): o estoque da linha já é o livre; a marca diz quanto e de que orçamento
    const resEl = (r) => (r.reserva ? h('small', { class: 'est-reserva ped-res', title: TS.reservaDica(r.reserva, (q) => qtdTxt(q, r.it)) }, `🔒 ${qtdTxt(r.reserva.qtd, r.it)} reservado · orç. nº ${r.reserva.orcs.map((o) => o.numero).join(', ')}`) : null);
    const nomeProd = (r, comGrp) => fotoCel(r, h('span', null, r.classe ? h('span', { class: 'ped-cl-ico', title: `${CLASSE_DICA[r.classe]}${r.classeFixa ? ' (🔒 travada à mão na Rentabilidade)' : ''}`, 'aria-label': 'Classe ' + CLASSES[r.classe] }, CLASSE_ICO[r.classe]) : null, r.produto, r.ficou ? h('span', { class: 'badge cinza ped-ficou', title: 'Esta linha mudou de aba com a sua alteração. Ela continua aqui até você trocar de aba ou de filtro, para não sumir da frente.' }, r.pedir > 0 ? '→ foi para "Complemento"' : '→ saiu do pedido') : null, r.sug ? h('span', { class: 'ped-prio ped-sug', title: tituloSug(r.sug) }, `⭐ ${r.sug.pessoas.length > 1 ? r.sug.pessoas.length + ' pediram' : 'equipe'}`) : null, r.obrig ? h('span', { class: 'ped-tag-obr', title: 'Vem no pedido obrigatório: não vai para o carrinho' }, '🔒 obrigatório') : r.chega ? h('span', { class: 'ped-tag-obr', title: `O pedido obrigatório já traz ${qtdTxt(r.chega, r.it)} deste produto (já descontado do "Precisa"). O que estiver em "Pedir" é a mais e vai para o carrinho.` }, `+ ${qtdTxt(r.chega, r.it)} no obrigatório`) : null, r.chegou ? h('span', { class: 'ped-tag-obr ped-tag-nota', title: `${r.notasChegou.map((e) => `Já chegou ${qtdTxt(e.qtd, r.it)} na NF ${e.nf} de ${TS.notasDepois.ddmm(e.dia)}${e.motivo ? ` (${e.motivo})` : ''}`).join('; ')}, ainda fora da planilha de estoque do AppNext: já descontado do "Precisa" (o Estoque marca o mesmo produto).` }, `📦 + ${qtdTxt(r.chegou, r.it)} na NF ${r.notasChegou.map((e) => e.nf).join(', ')}`) : null, r.esp ? h('a', { class: 'ped-prio ped-esp', href: '#espera', title: `Na lista de espera: ${r.esp.clientes.join(', ')}${r.esp.pedidos > r.esp.clientes.length ? '…' : ''}. Quando a nota chegar, eles aparecem para avisar.`, onclick: (e) => e.stopPropagation() }, `⏳ ${r.esp.pedidos} esperando`) : null, VAL.has(String(r.cod)) ? (() => { const v = VAL.get(String(r.cod)); return h('a', { class: 'pd-vl', href: '#validade', title: `${qtdTxt(v.kg, r.it)} em lote${v.dias < 0 ? ' já vencido' : ` que vence em ${v.dias} dias`}: venda o que tem antes de comprar mais (Estoque → Validade)`, onclick: (e) => e.stopPropagation() }, TS.validade.badge(v.faixa)); })() : null, r.prior && r.prior < 3 ? h('span', { class: 'ped-prio', title: r.prior === 2 ? 'Prioridade: estoque abaixo de 500 g' : 'Prioridade: Estrela com estoque abaixo de 700 g' }, r.prior === 2 ? '< 500 g' : 'Estrela < 700 g') : null, h('small', { class: 'est-tam' }, `cód. ${r.cod}`), comGrp ? grpEl(r) : null));
    const precisaEl = (r) => h('span', { class: 'est-dica', title: r.conta }, qtdTxt(r.sugerido, r.it), (() => { const pv = r.it.un === 'Kg' ? r.precisa : Math.ceil(r.precisa - 1e-9); return (multDe(r) || r.it.un === 'Kg') && pv > 1e-3 && pv < r.sugerido - 1e-9 ? h('small', { class: 'est-tam' }, `pela venda: ${qtdTxt(pv, r.it)}`) : null; })());
    const precoEl = (r) => (r.preco ? h('span', { class: r.unidadeEstranha ? 'neg' : null, title: r.unidadeEstranha ? `Preço do site muito diferente do custo do AppNext (${fmt.brl(r.it.custo)}): confira a unidade.` : null }, fmt.brl(r.preco)) : '—');
    // venda conjunta: "+ 1 Infusor X (R$ Y) vem junto no site" embaixo da quantidade (não vira linha do carrinho)
    const juntoEl = (r) => {
      const js = juntoDe(r);
      if (!js.length) return null;
      const quando = r.conj.em ? new Date(r.conj.em).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }) : null;
      return h('small', { class: 'est-tam ped-junto' }, js.map((j) => `+ ${fmt.int(j.qtd)} ${j.nome} (${fmt.brl(j.valor)})`).join(' · '), ' vem junto no site ',
        TS.dica(`O site vende a mug só com o infusor; o painel já soma no valor e na proporção.${quando ? ` Visto pelo carrinho em ${quando}.` : ''}`));
    };
    const margemEl = (r) => (r.margemPac == null ? h('span', { class: 'muted' }, '—') : h('span', { class: 'est-dica' + (r.margemPac < 0 ? ' neg' : ''), title: r.margemTxt }, fmt.pct(r.margemPac)));
    const cols = [
        { key: 'produto', label: 'Produto', align: 'l', sticky: true, wrap: true, title: 'O ícone antes do nome é a classe do produto: ⭐ Estrela (sai muito, boa margem) · 👍 Joia (sai pouco, boa margem) · 📦 Volume (sai muito, margem menor) · 💤 Peso morto (sai pouco, pouca margem). É a classe oficial, a mesma da Rentabilidade; 🔒 = travada à mão. Passe o mouse no ícone para ver. A etiqueta "⭐ equipe" (com texto) é outra coisa: pedido da equipe.',
          render: (r) => nomeProd(r, true) },
        // 2ª passada (23/11/2026): colunas, sem rolar para o lado a 1100 px — o detalhe vai embaixo do valor na mesma célula
        // PED-EST-COL-01 (pedido do dono, 15/12/2026): Situação e Estoque em colunas separadas
        { key: 'sit', label: 'Situação', align: 'l', cls: () => 'ped-sit-c', title: 'Situação do produto no pedido: precisa repor, urgente, não precisa agora, zerado…', render: (r) => { const [t, c] = SITU(r); return h('span', null, h('span', { class: 'badge ' + c }, t), resEl(r)); }, sortVal: (r) => (r.qtd <= 0 ? 3 : r.urgente ? 2 : 1) },
        { key: 'estq', label: 'Estoque', title: 'O estoque de agora (livre, quando há reserva de encomenda) e, embaixo, quantos dias ele dura no ritmo de venda.', render: (r) => h('span', { class: 'ped-estq' }, h('b', null, `${qtdTxt(r.qtd, r.it)}${r.reserva ? ' livre' : ''}`), h('small', { class: 'est-tam ped-est' }, `dura ${r.dias == null ? '—' : r.dias > 365 ? '+1 ano' : `${fmt.int(r.dias)} dias`}`)), sortVal: (r) => r.qtd },
        { key: 'pedir', label: 'Pedir', title: 'Quantidade do pedido: altere à vontade (0 tira do pedido). O total e a proporção se atualizam. Embaixo, quanto precisa, arredondado ao múltiplo do site (chá a granel em quilo inteiro); passe o mouse para ver a conta.', render: (r) => h('span', null, campoQtd(r), juntoEl(r), h('small', { class: 'est-tam ped-precisa' }, 'precisa ', precisaEl(r))), sortVal: (r) => r.pedir },
        { key: 'preco', label: 'Preço · Margem bruta', title: 'Preço no Sistema de Pedidos (FRANQUIAS); sem catálogo, o custo do AppNext. Embaixo, a margem bruta pelo preço de tabela (sem desconto) com o custo de hoje: (preço − custo) ÷ preço. Chá a granel: a média entre o pacote de 50 g e o de 100 g (custo = chá + saco e etiqueta); passe o mouse para ver cada pacote. — = sem preço de tabela ou sem custo.', render: (r) => h('span', null, precoEl(r), h('small', { class: 'est-tam' }, 'margem ', margemEl(r))), sortVal: (r) => r.preco },
{ key: 'total', label: 'Total', title: 'Quantidade a pedir × preço do Sistema de Pedidos. Muda na hora quando você mexe na quantidade.', render: (r) => { const s = h('span', { class: 'ped-tot' }, r.pedir > 0 ? fmt.brl(r.pedir * (r.preco || 0)) : '—'); r._tot = s; return s; }, sortVal: (r) => r.pedir * (r.preco || 0) },
        { key: 'motivo', label: 'Obs.', align: 'l', wrap: true, title: 'Por que o produto está assim no pedido: sugerido pelo painel, alterado ou adicionado por você, pedido obrigatório (não vai no carrinho), indisponível ou fora do catálogo do site.', render: (r) => obs(r) },
      ];
    const col = (k) => cols.find((c) => c.key === k);
    const tab = TS.table({
      cols,
      rowClass: (r) => (r.obrig ? 'ped-row-obr' : null),
      rows: linhas, total: (() => {
        const ped = linhas.filter((r) => r.pedir > 0);
        if (!ped.length) return null;
        const un = ped.filter((r) => r.it.un !== 'Kg').reduce((s, r) => s + r.pedir, 0), kg = ped.filter((r) => r.it.un === 'Kg').reduce((s, r) => s + r.pedir, 0);
        return { produto: `Total · ${fmt.int(ped.length)} ${ped.length === 1 ? 'produto' : 'produtos'}`, pedir: [kg ? `${fmt.kg(kg)} kg` : '', un ? `${fmt.int(un)} un` : ''].filter(Boolean).join(' + '), total: fmt.brl(ped.reduce((s, r) => s + r.pedir * (r.preco || 0), 0)) };
      })(), sortKey: 'lucroDia', estado: estTab, maxHeight: '620px', pageSize: linhas.length > 300 ? 200 : undefined, search: 'Buscar produto…', searchKeys: ['produto', 'cod', 'sub', 'grpTxt'], produto: 'produto', imprimir: ['produto', 'grpTxt', 'sit', 'estq', 'qtd', 'sugerido', 'pedir', 'preco', 'total'], cls: 'est-t ped-t',
      empty: { pedido: 'Nada no pedido.', fora: 'Nada ficou de fora.', indisp: 'Nenhum produto necessário está indisponível no site.', cat: 'Todos os produtos necessários estão no catálogo.', resto: 'Sem catálogo do Sistema de Pedidos: use "Atualizar catálogo".', todos: 'Nenhum produto.' }[filtro],
    });
    // ---------- celular: um cartão por produto, com o essencial e o − / ＋ ----------
    function listaMobile() {
      const box = h('div', { class: 'ped-cards' });
      const busca = h('input', { class: 'f-input ped-cards-busca', type: 'search', placeholder: 'Buscar produto ou código…', value: state.pedBuscaMob || '' });
      // A ordem é decidida uma vez por aba/filtro e fica: mudar uma quantidade redesenha a lista, e o cartão em que a pessoa está
      // mexendo não pode pular de lugar (ela aperta ＋ três vezes para pedir 3 kg). Só reordena ao trocar de aba ou de filtro
      const chaveL = (r) => `${r.cod}|${r.obrig ? 1 : 0}`;
      const natural = (a, b) => (b.pedir > 0) - (a.pedir > 0) || (b.prior || 0) - (a.prior || 0) || (b.qtd <= 0) - (a.qtd <= 0) || b.urgente - a.urgente || (b.lucroDia || 0) - (a.lucroDia || 0);
      const pos = estTab.ordMob ? new Map(estTab.ordMob.map((k, i) => [k, i])) : null;
      const ord = [...linhas].sort(pos ? (a, b) => (pos.has(chaveL(a)) ? pos.get(chaveL(a)) : 1e9) - (pos.has(chaveL(b)) ? pos.get(chaveL(b)) : 1e9) || natural(a, b) : natural);
      estTab.ordMob = ord.map(chaveL);
      let quantos = estTab.mob || 40; // "mostrar mais" sobrevive ao redesenho
      const cartao = (r) => {
        const [t, c] = SITU(r);
        const tot = h('b', { class: 'ped-tot' }, r.pedir > 0 ? fmt.brl(r.pedir * (r.preco || 0)) : '—');
        r._tot = tot;
        // no celular não há a coluna Grupo: o subgrupo vai ao lado do código
        const nome = nomeProd(r, false);
        const codEl = subDif(r) && nome.querySelector('.est-tam');
        if (codEl) codEl.append(' · ', h('span', { class: 'ped-cod-sub', title: 'Subgrupo do cadastro de preços do AppNext (no chá a granel, o dos pacotes dele).' }, r.sub));
        // a faixa verde "no carrinho" só onde ela diferencia (Site completo, Verificar); no Complemento todos estariam marcados
        return h('div', { class: 'ped-card' + (r.obrig ? ' obr' : r.pedir > 0 && (filtro === 'site' || filtro === 'ver') ? ' on' : '') },
          h('div', { class: 'ped-card-top' }, h('div', { class: 'ped-card-nome' }, nome), h('span', { class: 'badge ' + c }, t)),
          h('div', { class: 'ped-card-meta' }, [r.grpTxt, r.margemPac != null ? `margem bruta ${fmt.pct(r.margemPac)}` : ''].filter(Boolean).join(' · ')),
          h('div', { class: 'ped-card-nums' },
            h('div', null, h('small', null, r.reserva ? 'Estoque livre' : 'Estoque'), h('b', null, qtdTxt(r.qtd, r.it)), resEl(r)),
            h('div', null, h('small', null, 'Dura'), h('b', null, r.dias == null ? '—' : r.dias > 365 ? '+1 ano' : `${fmt.int(r.dias)} d`)),
            h('div', null, h('small', null, 'Precisa'), precisaEl(r))),
          juntoEl(r),
          h('div', { class: 'ped-card-ped' }, campoQtd(r), h('div', { class: 'ped-card-val' }, h('small', null, r.preco ? `${fmt.brl(r.preco)} /${unid(r.it)}` : 'sem preço'), tot)),
          h('div', { class: 'ped-card-obs' }, obs(r)));
      };
      const desenhar = () => {
        const q = TS.norm(busca.value.trim());
        const xs = q ? ord.filter((r) => TS.norm(r.produto + ' ' + r.cod).includes(q)) : ord;
        box.replaceChildren(...[...xs.slice(0, quantos).map(cartao),
          xs.length > quantos ? h('button', { type: 'button', class: 'btn ped-cards-mais', onclick: () => { quantos += 60; estTab.mob = quantos; desenhar(); } }, `Mostrar mais (${fmt.int(xs.length - quantos)})`) : null,
          !xs.length ? h('p', { class: 'muted' }, 'Nenhum produto aqui.') : null].filter(Boolean));
      };
      busca.addEventListener('input', TS.debounce(() => { state.pedBuscaMob = busca.value; quantos = 40; estTab.mob = 40; desenhar(); }, 250));
      desenhar();
      return h('div', null, busca, box);
    }

    // observação de cada linha, conforme o pedido de agora (muda quando você põe, tira ou limpa)
    function obs(r) {
      if (r.obrig) return h('span', { class: 'warn-t', title: r.conta }, 'pedido obrigatório (não vai no carrinho)');
      if (r.chega) {
        const base = obsBase(r);
        return h('span', null, base, h('small', { class: 'est-tam warn-t' }, r.pedir > 0 ? `a mais do que vem no obrigatório (${qtdTxt(r.chega, r.it)})` : `o obrigatório já traz ${qtdTxt(r.chega, r.it)}`));
      }
      return obsBase(r);
    }
    function obsBase(r) {
      if (r.site === 'indisp') return h('span', { class: 'neg' }, 'indisponível no site (R$ 0,01)');
      if (r.site === 'fora') return h('span', { class: 'muted' }, 'não está no catálogo FRANQUIAS');
      if (editados.has(String(r.cod))) {
        if (!(r.pedir > 0)) return h('span', { class: 'muted' }, 'tirado por você');
        return h('span', { class: 'pos' }, r.sugeridoPedir > 0 ? `alterado por você (sugestão ${qtdTxt(r.sugeridoPedir, r.it)})` : 'adicionado por você');
      }
      if (r.extra) return h('span', { class: 'muted', title: r.conta }, r.pedir > 0 ? 'adicionado por você' : r.semEstoque ? 'não está no estoque: peça à mão' : 'não precisa agora: peça à mão se quiser');
      if (r.pedir > 0) return h('span', { class: r.motivo === 'parcial' ? 'warn-t' : 'muted' }, r.motivo === 'parcial' ? `parte da necessidade (precisa ${qtdTxt(r.sugerido, r.it)})` : 'sugerido');
      if (sobra == null) return '';
      const custo = r.sugerido * (r.preco || 0);
      return sobra >= custo
        ? h('span', { class: 'pos' }, `cabe no valor (sobram ${fmt.brl0(sobra)}): use ＋`)
        : h('span', { class: 'warn-t' }, `passa do valor em ${fmt.brl0(custo - Math.max(0, sobra))}`);
    }
    // ---------- ⭐ sugestões da equipe: tabela com abas; por linha, "+ Adicionar ao pedido" ou "Não pedir" com motivo ----------
    function cartaoSugestoes() {
      // o mesmo produto pode ter a linha normal e a do pedido obrigatório: decide pela normal; o obrigatório já conta como no pedido
      const linhaDe = (g) => { const xs = R.linhas.filter((r) => String(r.cod) === String(g.cod)); return xs.find((r) => !r.obrig) || xs[0] || null; };
      const noObrig = (g) => R.linhas.some((r) => r.obrig && String(r.cod) === String(g.cod) && r.pedir > 0);
      const itens = [...SUG.values()].map((g) => {
        const r = linhaDe(g), ob = noObrig(g);
        const semSite = !r || r.site === 'indisp' || r.site === 'fora';
        const noPed = (r && r.pedir > 0 && !semSite) || ob;
        const aba = g.aguardando || noPed ? 'nopedido' : semSite ? 'semsite' : g.decisao ? 'nao' : 'pedir';
        const notas = g.notas.filter((n) => n.justificativa || n.recado).map((n) => `${n.nome}: ${[n.justificativa, n.recado].filter(Boolean).join(' · ')}`);
        return { g, r, semSite, noPed, aba, cod: g.cod, desc: g.desc, quem: g.pessoas.join(', '), recados: notas.join(' | '), notas };
      });
      const DICA_ABA = { pedir: 'Sugestões de produto disponível no Sistema de Pedidos que ainda não estão neste pedido.', nopedido: 'Sugestões que já estão na tabela do pedido (🛒).', semsite: 'O site não tem o produto agora: a sugestão fica guardada para o próximo pedido e a equipe é avisada.', nao: 'Sugestões que você decidiu não pedir desta vez (com o motivo).', todas: 'Todas as sugestões abertas da equipe.' };
      const ABAS = { pedir: 'Dá para pedir', nopedido: 'Já no pedido', semsite: 'Sem estoque no site', nao: 'Não pedir', todas: 'Todas' };
      const cont = (k) => (k === 'todas' ? itens.length : itens.filter((x) => x.aba === k).length);
      // começa recolhido (decisão do dono: as sugestões já aparecem na aba "Verificar" com a ⭐): o cabeçalho diz quantas há para
      // decidir e clicar numa aba abre. Depois vale o que a pessoa escolheu
      if (!state.pedSug || state.pedSug.loja !== loja) state.pedSug = { loja, aba: ['pedir', 'nopedido', 'semsite', 'nao'].find(cont) || 'todas', aberto: false };
      const ver = state.pedSug;
      if (ver.aba === 'nao' && !cont('nao')) ver.aba = 'todas';
      const lista = ver.aba === 'todas' ? itens : itens.filter((x) => x.aba === ver.aba);
      const msg = h('div', { class: state.pedSugMsg ? 'pos sug-ped-msg' : 'muted sug-ped-msg' }, state.pedSugMsg || '');
      state.pedSugMsg = null;

      const decidir = async (g, res, motivo) => {
        try { g.decisao = await TS.sug.decidir(loja, g.cod, res, motivo); repintar(); } catch (err) { TS.avisar(err.message); }
      };
      // quantidade que o botão põe: o que a conta sugere; se ela não pede, a menor quantidade do site (ou 1)
      const qtdAdd = (r) => { const passo = passoDe(r.c, r.it); return Math.round(Math.ceil(Math.max(r.sugerido || 0, passo) / passo - 1e-9) * passo * 1000) / 1000; };
      const definir = (r, v) => { r.pedir = v; if (v === r.sugeridoPedir) editados.delete(String(r.cod)); else editados.set(String(r.cod), v); };
      const adicionar = (x) => { definir(x.r, qtdAdd(x.r)); if (x.g.decisao) decidir(x.g, null); else repintar(); };
      const naoPedir = async (x) => {
        const motivo = await TS.perguntar(`Não pedir ${x.desc} agora?`, { texto: 'A equipe vê o motivo. O produto continua marcado para o próximo pedido.', chips: TS.sug.MOTIVOS, obrigatorio: true, max: 120, ok: 'Não pedir' });
        if (motivo) decidir(x.g, 'nao', motivo);
      };
      const bt = (txt, cls, fn, title) => h('button', { type: 'button', class: `btn sug-ped-btn ${cls || ''}`.trim(), title: title || null, onclick: fn }, txt);
      const acao = (x) => {
        const { g, r } = x;
        if (g.aguardando) return h('span', { class: 'sug-ped-acoes' }, h('span', { class: 'sug-aguarda' }, `🛒 pedido em ${TS.sug.dataTxt(g.aguardando.em)}`, h('small', { class: 'muted sug-motivo' }, g.aguardando.conf === true ? 'pedido confirmado · aguardando entrega' : 'aguardando entrega')),
          bt('Não pedi', 'sug-naopedi', () => devolver([g.cod], `"${g.desc}" não foi pedido?\n\nA sugestão volta para "Dá para pedir" e a equipe vê que o pedido não foi feito.`), 'Este produto não foi pedido (o carrinho foi desfeito ou o pedido não saiu): a sugestão volta para o próximo pedido.'));
        if (x.noPed) {
          const meu = r && !r.obrig && r.pedir > 0;
          return h('span', { class: 'sug-ped-acoes' }, h('span', { class: 'pos sug-ped-no' }, meu ? `🛒 no pedido: ${qtdTxt(r.pedir, r.it)}` : '🔒 vem no pedido obrigatório'),
            meu ? bt('Tirar', '', () => { definir(r, 0); repintar(); }, 'Tirar do pedido') : null);
        }
        if (x.semSite) return h('span', { class: 'muted' }, '—');
        if (g.decisao) return h('span', { class: 'sug-ped-acoes' }, h('span', { class: 'neg' }, `Não pedir: ${g.decisao.motivo}`), bt('Desfazer', '', () => decidir(g, null)));
        return h('span', { class: 'sug-ped-acoes' },
          bt('+ Adicionar ao pedido', 'sug-ped-add', () => adicionar(x), `Põe ${qtdTxt(qtdAdd(r), r.it)} na tabela do pedido${r.sugerido > 0 ? ' (o que a conta sugere)' : ' (a conta não pede agora: vai a menor quantidade do site)'}. Depois dá para mudar a quantidade lá.`),
          bt('Não pedir', '', () => naoPedir(x), 'Não entra neste pedido: escolha o motivo para a equipe ver'));
      };
      const SITE = (x) => (!x.r || x.r.site === 'fora' ? ['Fora do catálogo', 'cinza'] : x.r.site === 'indisp' ? ['Sem estoque no site', 'erro'] : x.r.site === 'sem' ? ['Sem catálogo', 'cinza'] : ['Disponível', 'ok']);
      const cols = [
        { key: 'desc', label: 'Produto', align: 'l', sticky: true, wrap: true, title: 'Produto que a equipe marcou com ⭐, quem pediu, desde quando e o recado. 🛒 = já está na tabela do pedido.',
          render: (x) => fotoCel(x.r || { cod: x.cod, produto: x.desc }, h('div', { class: 'sug-prod-cel' },
            x.noPed ? h('span', { class: 'sug-ped-ico', title: 'Já está no pedido' }, '🛒 ') : null, h('b', null, x.desc), TS.grupoProd.marca(x.r ? x.r.grpTxt : TS.grupoProd.texto(x.cod, x.desc)),
            h('small', { class: 'muted sug-motivo' }, `${x.quem} · desde ${TS.sug.dataTxt(x.g.desde)}${x.g.pedidos ? ` · já passou por ${x.g.pedidos} ${x.g.pedidos === 1 ? 'pedido' : 'pedidos'}` : ''}`),
            x.notas.map((t) => h('small', { class: 'sug-motivo sug-ped-rec' }, t)))) },
        { key: 'qtd', label: 'Estoque agora', title: 'Quanto tem na loja agora (estoque do AppNext).', render: (x) => (x.r ? qtdTxt(x.r.qtd, x.r.it) : h('span', { class: 'muted' }, '—')), sortVal: (x) => (x.r ? x.r.qtd : null) },
        { key: 'precisa', label: 'Precisa', title: 'O que a conta do pedido sugere para este produto (venda prevista − estoque). A estrela não muda essa conta: "—" quer dizer que, pela conta, não precisa agora.',
          render: (x) => (x.r && x.r.sugerido > 0 ? h('span', { class: 'est-dica', title: x.r.conta }, qtdTxt(x.r.sugerido, x.r.it)) : h('span', { class: 'muted' }, '—')), sortVal: (x) => (x.r ? x.r.sugerido : null) },
        { key: 'classe', label: 'Classe', align: 'l', title: `Classe oficial do produto (a mesma da tabela de Produtos e da Rentabilidade): o que sai por mês (mediana dos últimos ${R.classeMeses} meses fechados) × margem (contra a mediana e as margens mínima e alvo da loja). Estrela = vende muito e dá margem; Volume = vende muito, margem menor; Joia = vende pouco, margem boa ou na margem alvo da loja; Peso morto = vende pouco e a margem fica abaixo do alvo da loja. Ajuda a decidir: sugestão de Estrela ou Volume costuma valer o pedido. Mude os meses no seletor "Classe pelos últimos" acima da tabela.`,
          render: (x) => (x.r && x.r.classe ? h('span', { class: 'ped-cl ped-cl-' + x.r.classe, title: x.r.classeFixa ? 'Travada à mão na Rentabilidade' : null }, (x.r.classeFixa ? '🔒 ' : '') + CLASSES[x.r.classe]) : h('span', { class: 'muted' }, '—')),
          sortVal: (x) => ({ estrela: 4, volume: 3, joia: 2, peso: 1 }[x.r && x.r.classe] || 0) },
        { key: 'site', label: 'No site', align: 'l', title: 'Situação no Sistema de Pedidos da franquia. Sem estoque no site ou fora do catálogo: não dá para pedir agora; a equipe é avisada sozinha e o produto continua marcado para o próximo pedido.',
          render: (x) => { const [t, c] = SITE(x); return h('span', { class: 'badge ' + c }, t); }, sortVal: (x) => SITE(x)[0] },
        { key: 'acao', label: 'Pedido', align: 'l', wrap: true, title: '"+ Adicionar ao pedido" põe o produto na tabela do pedido (dá para mudar a quantidade lá). "Não pedir" guarda o motivo para a equipe. 🛒 mostra quanto já está no pedido.',
          render: acao, sortVal: (x) => (x.r ? x.r.pedir : 0) },
      ];
      const tabela = () => TS.table({
        cols, rows: lista, maxHeight: '340px', cls: 'est-t sug-ped-t', rowClass: (x) => (x.noPed ? 'sug-ped-on' : null),
        search: lista.length > 8 ? 'Buscar produto, pessoa ou recado…' : null, searchKeys: ['desc', 'cod', 'quem', 'recados'],
        empty: { pedir: 'Nada para decidir agora. 👏', nopedido: 'Nenhuma sugestão no pedido ainda.', semsite: 'Nenhuma sugestão sem estoque no site.', nao: 'Nenhuma marcada como "Não pedir".', todas: 'Nenhuma sugestão aberta.' }[ver.aba],
      });
      // "Não fiz este pedido": devolve o que está aguardando entrega sem ter o pedido confirmado (um produto, pelo botão da linha, ou todos)
      async function devolver(cods, pergunta) {
        if (!confirm(pergunta)) return;
        try {
          const n = await TS.sug.devolver(loja, cods);
          let abertas = null;
          if (!TS.demo) { try { abertas = (await buscar(loja)).sugestoes || []; } catch { abertas = null; } }
          p.sugestoes = await TS.sug.paraPedido(loja, abertas ? { sugestoes: abertas } : p);
          state.pedSugMsg = n ? `${n} ${n === 1 ? 'sugestão voltou' : 'sugestões voltaram'} para o próximo pedido.` : 'Nenhuma sugestão estava aguardando entrega.';
          if (state.pedSug) state.pedSug.aba = 'todas';
          repintar();
        } catch (err) { TS.avisar(err.message); }
      }
      const semConf = itens.filter((x) => x.g.aguardando && x.g.aguardando.conf !== true).length;
      const naoFiz = semConf ? h('button', { type: 'button', class: 'btn ghost-danger sug-naofiz', title: 'Use quando o pedido não foi feito (o carrinho foi desfeito ou você desistiu): tudo o que está "aguardando entrega" sem pedido confirmado volta para "Dá para pedir". Pedido já confirmado não muda.',
        onclick: () => devolver(null, `O pedido não foi feito?\n\n${semConf} ${semConf === 1 ? 'sugestão que está' : 'sugestões que estão'} "aguardando entrega" ${semConf === 1 ? 'volta' : 'voltam'} para "Dá para pedir". Pedido já confirmado não muda.`) }, `Não fiz este pedido (${semConf})`) : null;
      const registrar = h('button', { type: 'button', class: 'btn' }, 'Registrar o pedido nas sugestões');
      registrar.addEventListener('click', async () => {
        if (!confirm('Registrar este pedido nas sugestões da equipe?\n\nO que está no pedido fica "aguardando entrega" (a estrela sai quando a nota da franquia chegar com o produto); o que não está fica marcado para o próximo, com o motivo; sem estoque no site é automático.')) return;
        registrar.disabled = true;
        let n;
        try { n = await registrarSugestoes(); p.sugestoes = await TS.sug.paraPedido(loja, { sugestoes: n.abertas }); }
        catch (err) { msg.className = 'neg'; msg.textContent = err.message; registrar.disabled = false; return; }
        state.pedSugMsg = resumoSug(n);
        if (state.pedSug) state.pedSug.aba = 'todas'; // as situações mudaram: mostra tudo
        repintar();
        // o resultado aparece ao lado do botão: rola até ele (a tabela aberta empurrava a mensagem para fora da tela)
        const mv = corpo.querySelector('.sug-ped-card .sug-ped-msg'); if (mv && mv.textContent) mv.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        // nada mais aberto: o quadro some; o resumo fica num aviso
        if (!p.sugestoes.length && state.pedSugMsg) { corpo.querySelector('.ped-ctl')?.after(h('div', { class: 'notice ok mt sug-ped-msg' }, state.pedSugMsg)); state.pedSugMsg = null; }
      });
      const abas = Object.keys(ABAS).filter((k) => k !== 'nao' || cont('nao'));
      return h('div', { class: 'card mt sug-ped-card' },
        h('div', { class: 'card-head' },
          h('div', null, h('div', { class: 'card-title' }, `⭐ Sugestões da equipe (${itens.length})`)),
          h('button', { type: 'button', class: 'btn sug-ped-btn sug-ped-abre', 'aria-expanded': String(ver.aberto), onclick: () => { ver.aberto = !ver.aberto; repintar(); } }, ver.aberto ? 'Recolher ▴' : 'Mostrar ▾')),
        h('p', { class: 'muted' }, 'Produtos que a equipe pediu. A estrela não muda a conta do pedido: você decide, linha a linha. ', cont('pedir') ? h('b', null, `${cont('pedir')} para decidir. `) : null,
          h('details', { class: 'est-como' }, h('summary', null, 'Como funciona ▸'),
            h('p', null, 'Ao montar o carrinho (ou em "Registrar o pedido nas sugestões"), a resposta vai para a equipe sozinha. O que foi no pedido fica "aguardando entrega" até a nota da TSB Franquias chegar: com o produto, a estrela sai (não importa quanto demore); se a primeira nota chegar sem ele e nenhuma outra o trouxer em 5 dias, volta para cá. O que não entrou, ou está sem estoque no site, continua marcado para o próximo pedido.'))),
        TS.seg(abas.map((k) => [`${ABAS[k]} (${cont(k)})`, k, DICA_ABA[k]]), ver.aberto ? ver.aba : null, (v) => { ver.aba = v; ver.aberto = true; repintar(); }),
        ver.aberto ? h('div', { class: 'sug-ped-cl' }, ctlClasseMeses()) : null,
        ver.aberto ? tabela() : null,
        h('div', { class: 'cfg-acoes' }, registrar, naoFiz, msg));
    }
    /** registra o pedido de agora nas sugestões abertas (também chamado ao montar o carrinho) */
    async function registrarSugestoes() {
      const itens = R.linhas.filter((r) => SUG.has(String(r.cod))).map((r) => ({ cod: r.cod, pedir: r.pedir, site: r.site }));
      const n = await TS.sug.fechar(loja, itens);
      if (!TS.demo) { try { const j = await buscar(loja); n.abertas = j.sugestoes || []; } catch { n.abertas = []; } }
      return n;
    }
    R.registrarSugestoes = SUG.size ? registrarSugestoes : null;
    // conta SUGESTÕES (uma por pessoa que pediu), não produtos: as abas do quadro contam produtos, por isso a frase diz "sugestões"
    const resumoSug = (n) => { const sg = (k) => `${k} ${k === 1 ? 'sugestão' : 'sugestões'}`; return `Sugestões respondidas: ${sg(n.pedido)} no pedido (aguardando entrega), ${sg(n.nao)} para o próximo${n.semsite ? `, ${sg(n.semsite)} sem estoque no site` : ''}.`; };
    R.resumoSug = resumoSug;
    /** redesenha mantendo a rolagem da tabela e da página */
    function repintar() {
      const tw = corpo.querySelector('.ped-t')?.closest('.table-wrap');
      const st = tw ? tw.scrollTop : 0, y = window.scrollY;
      pintar(corpo, loja, M, e, p, R);
      const tw2 = corpo.querySelector('.ped-t')?.closest('.table-wrap');
      if (tw2) tw2.scrollTop = st;
      window.scrollTo(0, y);
    }
    function campoQtd(r) {
      if (r.obrig) return h('span', { class: 'ped-obr-q', title: 'Vem no pedido obrigatório da franquia: não muda aqui (edite em "Pedido obrigatório")' }, `🔒 ${qtdTxt(r.pedir, r.it)}`);
      if (r.site !== 'ok' && r.site !== 'sem') return '—';
      const passo = passoDe(r.c, r.it);
      const i = h('input', { class: 'f-input ped-q', type: 'number', min: 0, step: String(passo), value: r.pedir || 0 });
      // ＋ põe no pedido (a quantidade que precisa, sem olhar o valor); × tira do pedido
      const b = h('button', { type: 'button', class: 'ped-ab' });
      const pintarB = () => {
        const tem = r.pedir > 0;
        b.className = 'ped-ab ' + (tem ? 'tira' : 'poe');
        b.textContent = tem ? '×' : '＋';
        b.title = tem ? 'Tirar do pedido' : `Adicionar ao pedido (${qtdTxt(r.sugerido, r.it)}), mesmo passando do valor`;
        b.setAttribute('aria-label', b.title);
      };
      // máximo por pedido que o Sistema de Pedidos aceita deste produto (0 = sem limite), no múltiplo do site
      const maxPed = r.c && r.c.max > 0 ? Math.floor(r.c.max / passo + 1e-9) * passo : 0;
      const definir = (v) => {
        if (v > 0) v = Math.round(Math.ceil(v / passo - 1e-9) * passo * 1000) / 1000;
        if (maxPed && v > maxPed) { v = maxPed; toast(`O site só deixa pedir até ${qtdTxt(maxPed, r.it)} deste produto por pedido.`); }
        i.value = v;
        r.pedir = v;
        if (v === r.sugeridoPedir) editados.delete(String(r.cod)); else editados.set(String(r.cod), v);
        if (r._tot) r._tot.textContent = v > 0 ? fmt.brl(v * (r.preco || 0)) : '—';
        pintarB();
        pintarTotal();
        // redesenha: valor do pedido, sobra, abas, proporção e observações. Se saiu da aba, a linha some
        // saiu da aba com a alteração: a linha fica onde está (marcada) até trocar de aba ou de filtro
        if (!FILTROS[filtro][1](r)) estTab.ficam.add(String(r.cod)); else estTab.ficam.delete(String(r.cod));
        clearTimeout(repintar.t);
        repintar.t = setTimeout(repintar, 0);
      };
      i.addEventListener('change', () => definir(Math.max(0, +i.value || 0)));
      // mousedown sem tirar o foco do campo: assim o número digitado não é aplicado antes e o botão faz o que mostra
      b.addEventListener('mousedown', (ev) => ev.preventDefault());
      b.addEventListener('click', () => {
        const digitado = Math.max(0, +i.value || 0);
        if (digitado > 0 && digitado !== r.pedir) definir(digitado); // digitou e clicou: coloca a quantidade digitada
        else definir(r.pedir > 0 ? 0 : (r.sugerido || passo));
      });
      i.addEventListener('input', () => { const d = Math.max(0, +i.value || 0); if (d > 0 && d !== r.pedir) { b.className = 'ped-ab poe'; b.textContent = '＋'; b.title = `Colocar ${i.value} no pedido`; } else pintarB(); });
      pintarB();
      const mult = multDe(r);
      const chip = mult ? h('span', { class: 'ped-mult', title: `No site só dá para pedir de ${fmt.n2(mult).replace(/,00$/, '')} em ${fmt.n2(mult).replace(/,00$/, '')}${r.c.max ? ` (máximo ${fmt.n2(r.c.max).replace(/,00$/, '')})` : ''}. A quantidade é arredondada para cima.` }, `×${fmt.n2(mult).replace(/,00$/, '')}`) : null;
      const chipMax = maxPed ? h('span', { class: 'ped-mult ped-max', title: `O Sistema de Pedidos só aceita até ${qtdTxt(maxPed, r.it)} deste produto por pedido. O painel não deixa passar disso.` }, `máx. ${fmt.n2(maxPed).replace(/,00$/, '')}`) : null;
      if (MOBILE) {
        // celular: − e ＋ grandes (de um passo do site), o número no meio
        const menos = h('button', { type: 'button', class: 'ped-step', 'aria-label': 'Menos', onclick: () => definir(Math.max(0, Math.round((r.pedir - passo) * 1000) / 1000)) }, '−');
        const mais = h('button', { type: 'button', class: 'ped-step', 'aria-label': 'Mais', onclick: () => definir(r.pedir > 0 ? Math.round((r.pedir + passo) * 1000) / 1000 : (r.sugerido || passo)) }, '＋');
        i.setAttribute('inputmode', 'decimal');
        return h('span', { class: 'ped-q-w ped-q-mob' }, menos, i, mais, h('small', null, unid(r.it)), chip, chipMax);
      }
      return h('span', { class: 'ped-q-w' }, i, h('small', null, unid(r.it)), chip, chipMax, b);
    }
    const catInfo = p.catalogo
      ? `Preços e disponibilidade do Sistema de Pedidos de ${new Date(p.catalogo.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.`
      : 'Ainda não há catálogo do Sistema de Pedidos: os preços são o custo do AppNext e não dá para saber o que está indisponível.';
    const sub = modo === 'repor'
      ? `Compra só o que precisa para ${R.ent} dias de entrega + ${R.N} dias até o próximo pedido, com a época do ano. Urgentes primeiro; depois quem deixa mais margem de contribuição por dia. ${catInfo}`
      : `O que vendeu no ${R.ev.nome} do ano passado × crescimento, + o consumo normal até lá − estoque. Sem limite de valor: ajuste as quantidades. ${catInfo}`;
    // ---------- carrinho salvo: guarda as quantidades por 5 dias para terminar depois (um por loja) ----------
    const rascVisto = state.pedRasc || (state.pedRasc = {});
    const carrinhoAgora = () => { const o = {}; for (const r of R.linhas) { if (r.obrig || !(r.site === 'ok' || r.site === 'sem')) continue; if (r.pedir > 0) o[String(r.cod)] = r.pedir; else if (editados.get(String(r.cod)) === 0) o[String(r.cod)] = 0; } return o; };
    const dataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const btnSalvar = h('button', { type: 'button', class: 'btn ped-salvar', title: 'Guarda as quantidades do pedido como estão agora, para você (ou outra pessoa com a tela Pedido) terminar depois. Fica salvo por 5 dias. Não envia nada ao site.' }, '💾 Salvar carrinho');
    btnSalvar.addEventListener('click', async () => {
      const itens = carrinhoAgora();
      if (!Object.values(itens).some((q) => q > 0)) { TS.naoSalvo('O pedido está vazio: não há o que salvar.'); return; }
      if (TS.demo) { toast(TS.DEMO_AVISO); return; }
      btnSalvar.disabled = true;
      try {
        const r = await fetch(`/api/pedido/rascunho?loja=${encodeURIComponent(loja)}`, { method: 'PUT', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ itens }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || 'Não deu para salvar.');
        p.rascunho = j.rascunho; rascVisto[loja] = j.rascunho.em; // é o carrinho desta tela: não pergunta se quer continuar
        toast(`Carrinho salvo. Fica guardado até ${dataHora(j.rascunho.expira)}.`);
        repintar();
      } catch (err) { btnSalvar.disabled = false; TS.naoSalvo(err); }
    });
    const rasc = p.rascunho;
    const aplicarRasc = () => {
      editados.clear();
      let fora = 0;
      const tem = new Set();
      for (const r of R.linhas) {
        if (r.obrig || !(r.site === 'ok' || r.site === 'sem')) continue;
        tem.add(String(r.cod));
        const v = rasc.itens[String(r.cod)] ?? 0;
        if (v !== r.sugeridoPedir) editados.set(String(r.cod), v);
      }
      for (const [cod, q] of Object.entries(rasc.itens)) if (q > 0 && !tem.has(cod)) fora++;
      rascVisto[loja] = rasc.em;
      state.pedFiltro = 'pedido';
      pintar(corpo, loja, M, e, p);
      toast(fora ? `Carrinho salvo carregado. ${fora} ${fora === 1 ? 'produto não está' : 'produtos não estão'} mais disponível no site e ficou de fora.` : 'Carrinho salvo carregado.');
    };
    const descartarRasc = async (b) => {
      if (!confirm('Descartar o carrinho salvo? O pedido da tela continua como está.')) return;
      b.disabled = true;
      try {
        const r = await fetch(`/api/pedido/rascunho?loja=${encodeURIComponent(loja)}`, { method: 'DELETE', credentials: 'same-origin', headers: { 'X-Painel': '1' } });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || 'Não deu para descartar.');
        p.rascunho = null; repintar();
      } catch (err) { toast(err.message, true); b.disabled = false; }
    };
    const nRasc = rasc ? Object.values(rasc.itens).filter((q) => q > 0).length : 0;
    const avisoRasc = !rasc ? null : rascVisto[loja] === rasc.em
      ? h('p', { class: 'muted ped-rasc-ok' }, `💾 Carrinho salvo em ${dataHora(rasc.em)}${rasc.por ? ` por ${rasc.por}` : ''} · fica guardado até ${dataHora(rasc.expira)}. `, h('button', { type: 'button', class: 'link-btn', title: 'Apaga o carrinho salvo. O pedido da tela não muda.', onclick: (ev) => descartarRasc(ev.target) }, 'descartar o salvo'))
      : h('div', { class: 'notice ped-rasc' }, h('div', null, h('b', null, `💾 Tem um carrinho salvo${rasc.por ? ` por ${rasc.por}` : ''} em ${dataHora(rasc.em)}: `), `${fmt.int(nRasc)} ${nRasc === 1 ? 'produto' : 'produtos'}. Fica guardado até ${dataHora(rasc.expira)}.`),
        h('div', { class: 'ped-rasc-acoes' },
          h('button', { type: 'button', class: 'btn', title: 'Troca as quantidades da tela pelas do carrinho salvo. Produto que saiu do catálogo fica de fora.', onclick: aplicarRasc }, 'Continuar de onde parei'),
          h('button', { type: 'button', class: 'btn', title: 'Esconde este aviso e segue com o pedido sugerido. O carrinho salvo continua guardado.', onclick: () => { rascVisto[loja] = rasc.em; repintar(); } }, 'Agora não'),
          h('button', { type: 'button', class: 'btn ghost-danger', onclick: (ev) => descartarRasc(ev.target) }, 'Descartar')));
    if (avisoRasc && !avisoRasc.classList.contains('ped-rasc-ok')) pendTopo.append(avisoRasc); // "tem um carrinho salvo": no topo
    const btnCsv = h('button', { type: 'button', class: 'btn', title: 'O pedido como está na tela (sem o pedido obrigatório, que a franquia já manda)', onclick: () => baixarCsv(R.linhas.filter((r) => r.pedir > 0 && !r.obrig), loja) }, '⬇ CSV');
    // Limpar: zera as quantidades do pedido (tudo ou um grupo); "Voltar à sugestão" desfaz
    const zerar = (g) => {
      for (const r of R.linhas) if ((r.site === 'ok' || r.site === 'sem') && (!g || r.grupo === g) && r.pedir > 0) { r.pedir = 0; if (r.sugeridoPedir === 0) editados.delete(String(r.cod)); else editados.set(String(r.cod), 0); }
      repintar();
    };
    // usa o que sobrou do valor nos produtos que ainda precisam, na mesma prioridade da sugestão
    // (não mexe no que você tirou à mão nem nos grupos que você limpou)
    function completarCandidatos() {
      return R.linhas.filter((r) => (r.site === 'ok' || r.site === 'sem') && r.preco > 0 && r.pedir < r.sugerido && !(editados.has(String(r.cod)) && editados.get(String(r.cod)) === 0));
    }
    function completar() {
      if (sobra == null) return;
      let livre = sobra;
      const prio = (a, b) => ((b.prior || 0) - (a.prior || 0)) || (b.urgente - a.urgente) || (b.lucroDia - a.lucroDia);
      for (const r of completarCandidatos().sort(prio)) {
        if (livre <= 0.5) break;
        const passo = passoDe(r.c, r.it);
        const falta = r.sugerido - r.pedir;
        let q = falta * r.preco <= livre + 0.005 ? falta : Math.floor(livre / (passo * r.preco) + 1e-9) * passo;
        if (q <= 0) continue;
        r.pedir = Math.round((r.pedir + q) * 1000) / 1000;
        livre -= q * r.preco;
        if (r.pedir === r.sugeridoPedir) editados.delete(String(r.cod)); else editados.set(String(r.cod), r.pedir);
      }
      repintar();
    }
    const noGrupo = (g) => R.linhas.filter((r) => r.pedir > 0 && (!g || r.grupo === g));
    const opLimpar = (rot, g) => { const l = noGrupo(g); return h('button', { type: 'button', disabled: !l.length || null, onclick: () => zerar(g) }, rot, h('small', null, l.length ? `${fmt.int(l.length)} · ${fmt.brl0(l.reduce((s, r) => s + r.pedir * (r.preco || 0), 0))}` : 'vazio')); };
    const menuLimpar = h('details', { class: 'ped-menu' }, h('summary', { class: 'btn' }, 'Limpar ▾'),
      h('div', { class: 'ped-menu-l' },
        (() => {
          const cand = completarCandidatos();
          return h('button', { type: 'button', class: 'ped-menu-completa', disabled: !(sobra > 1 && cand.length) || null, onclick: completar },
            'Completar com a sobra', h('small', null, sobra > 1 ? `${fmt.brl0(sobra)} livres` : 'sem sobra'));
        })(),
        opLimpar('Limpar tudo', null),
        ...['cha', 'env', 'acess', 'insumo'].filter((g) => R.linhas.some((r) => r.grupo === g)).map((g) => opLimpar(`Limpar ${GRUPOS[g].toLowerCase()}`, g)),
        h('button', { type: 'button', class: 'ped-menu-volta', disabled: !editados.size || null, onclick: () => { editados.clear(); pintar(corpo, loja, M, e, p); } }, 'Voltar à sugestão', h('small', null, editados.size ? `${editados.size} alterado(s)` : 'nada alterado'))));
    const foraMenu = (x) => { if (!menuLimpar.contains(x.target)) menuLimpar.open = false; };
    menuLimpar.addEventListener('toggle', () => { if (menuLimpar.open) document.addEventListener('mousedown', foraMenu); else document.removeEventListener('mousedown', foraMenu); });
    // "Verificar" mostra só o que dá para pedir; o que precisa repor e o site não tem fica numa linha discreta, com "mostrar"
    const semComoPedir = filtro === 'ver' ? R.linhas.filter((r) => aVerificar(r) && !daPraPedir(r) && passa(r)).length : 0;
    const avisoVer = semComoPedir ? h('p', { class: 'muted ped-ver-nota' },
      `${fmt.int(semComoPedir)} ${semComoPedir === 1 ? 'produto que precisa repor não dá para pedir agora' : 'produtos que precisam repor não dá para pedir agora'} (indisponível no site ou fora do catálogo). `,
      h('button', { type: 'button', class: 'link-btn', onclick: () => { state.pedVerTudo = !state.pedVerTudo; pintar(corpo, loja, M, e, p); } }, state.pedVerTudo ? 'Esconder' : 'Mostrar')) : null;
    const obrN = R.linhas.filter((r) => r.obrig).length;
    const avisoObr = obrN ? h('div', { class: 'ped-obr-aviso' }, h('b', null, `🔒 Pedido obrigatório: ${fmt.int(obrN)} produtos · ${fmt.brl0(R.obTotal)}`),
      ' — a franquia manda de qualquer forma. Eles ', h('b', null, 'não vão para o carrinho'), ' (pedir de novo duplicaria). Ficam em "Pedido obrigatório" e no "Carrinho completo". ',
      filtro !== 'obrig' ? h('button', { type: 'button', class: 'link-btn', onclick: () => { state.pedFiltro = 'obrig'; pintar(corpo, loja, M, e, p); } }, 'Ver o obrigatório') : null) : null;
    // 2ª passada (23/11/2026): Salvar carrinho e CSV no canto do cabeçalho, junto de Imprimir e Expandir; busca, abas e Limpar
    // descem para a linha de cima da tabela
    corpo.append(h('div', { class: 'mt' }, TS.cardWithTools('Produtos', sub,
      h('div', { class: 'est-p2-acoes-dir ped-p2-acoes' }, btnSalvar, btnCsv),
      h('div', { class: 'est-tools ped-tools ped-p2-tools' }, !MOBILE && tab.searchBox && (tab.searchBox.classList.add('est-busca'), tab.searchBox),
        TS.seg(Object.entries(FILTROS).map(([k, [t, , dica]]) => [`${t} (${cont(k)})`, k, dica]), filtro, (v) => { state.pedFiltro = v; pintar(corpo, loja, M, e, p); }), menuLimpar),
      avisoRasc && avisoRasc.classList.contains('ped-rasc-ok') ? avisoRasc : null, avisoObr, avisoVer, MOBILE ? h('details', { class: 'ped-fx-mob', open: (fx.g || fx.gp || fx.d || fx.sb || fx.s || fx.c || fx.m) ? true : null }, h('summary', null, `Filtros${[fx.g, fx.gp, fx.d, fx.sb, fx.s, fx.c, fx.m].filter(Boolean).length ? ` (${[fx.g, fx.gp, fx.d, fx.sb, fx.s, fx.c, fx.m].filter(Boolean).length})` : ''} · ${fmt.int(linhas.length)} produtos`), filtrosExtra) : filtrosExtra, MOBILE ? listaMobile() : tab)));
    if (editados.size) corpo.append(h('p', { class: 'muted' }, `${editados.size} quantidade(s) alterada(s) à mão. `, h('a', { href: '#', onclick: (x) => { x.preventDefault(); editados.clear(); pintar(corpo, loja, M, e, p); } }, 'Voltar à sugestão')));

    if (blocoIA) corpo.append(blocoIA);
    corpo.append(h('div', { class: 'mt ped-robo' }, cartaoRobo(corpo, loja, M, e, p, R)));
    if (barra) { pintarBarra(); corpo.append(barra); corpo.classList.add('com-barra'); }
  }

  /** datas comemorativas da loja: nome e período (Dia das Mães: dias antes do 2º domingo de maio) */
  function editorEventos(loja, p, par, repintar) {
    const linhas = [];
    const box = h('div', { class: 'ped-evs' });
    const ddmm = (mmdd) => (mmdd ? `${mmdd.slice(3, 5)}/${mmdd.slice(0, 2)}` : '');
    const mmdd = (v) => { const m = /^(\d{1,2})\/(\d{1,2})$/.exec(String(v).trim()); return m ? `${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; };
    const linha = (ev = { nome: '', de: '', ate: '' }) => {
      const nome = h('input', { class: 'f-input', value: ev.nome, placeholder: 'Ex.: Dia dos Namorados', maxlength: 40 });
      const o = { ev, nome };
      let campos;
      if (ev.regra === 'maes') {
        o.dias = h('input', { class: 'f-input', type: 'number', min: 1, max: 45, value: ev.diasAntes, style: { maxWidth: '80px' } });
        campos = h('span', { class: 'ped-ev-c' }, o.dias, ' dias antes do 2º domingo de maio, até ele');
      } else {
        o.de = h('input', { class: 'f-input', value: ddmm(ev.de), placeholder: 'dd/mm', style: { maxWidth: '80px' } });
        o.ate = h('input', { class: 'f-input', value: ddmm(ev.ate), placeholder: 'dd/mm', style: { maxWidth: '80px' } });
        campos = h('span', { class: 'ped-ev-c' }, 'de ', o.de, ' a ', o.ate);
      }
      const el = h('div', { class: 'ped-ev' }, nome, campos, h('button', { type: 'button', class: 'est-outro-rem', onclick: () => { linhas.splice(linhas.indexOf(o), 1); el.remove(); } }, '✕ Remover'));
      linhas.push(o); box.append(el);
    };
    (p.cfg.eventos || []).forEach((ev) => linha(ev));
    const msg = h('span', { class: 'muted' });
    const salvar = h('button', { type: 'button', class: 'btn primary' }, 'Salvar datas');
    salvar.addEventListener('click', async () => {
      salvar.disabled = true; msg.className = 'muted'; msg.textContent = 'Salvando…';
      try {
        const eventos = linhas.map((o) => (o.ev.regra === 'maes' ? { id: o.ev.id, nome: o.nome.value, regra: 'maes', diasAntes: +o.dias.value } : { id: o.ev.id, nome: o.nome.value, de: mmdd(o.de.value), ate: mmdd(o.ate.value) }));
        const r = await fetch(`/api/pedido/cfg?loja=${encodeURIComponent(loja)}`, { method: 'PUT', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...p.cfg, eventos }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || 'Falha ao salvar.');
        p.cfg = j.cfg; state.pedAbrirEv = true; repintar();
      } catch (err) { msg.className = 'neg'; msg.textContent = err.message; salvar.disabled = false; }
    });
    const d = h('details', { class: 'card ped-evs-card', open: state.pedAbrirEv || null },
      h('summary', null, 'Datas comemorativas da loja'),
      h('p', { class: 'muted' }, 'O período de cada data, que é comparado com o mesmo período do ano passado. Use dd/mm (ex.: 01/12 a 24/12).'),
      box, h('div', { class: 'cfg-acoes' }, h('button', { type: 'button', class: 'btn', onclick: () => linha() }, '+ Adicionar data'), salvar, msg));
    d.addEventListener('toggle', () => { state.pedAbrirEv = d.open; });
    void par;
    return d;
  }

  /** bloco de Configurações → Lojas (só admin): login da loja no Sistema de Pedidos */
  TS.blocoPedidoAcesso = function (lojaId) {
    const b = h('section', { class: 'cfg-bloco' }, h('h3', null, 'Sistema de Pedidos'),
      h('p', { class: 'muted' }, 'Login desta loja no site de pedidos da franqueadora (grnteashop.nextsoft.com.br/Pedidos). Com ele, o robô lê o catálogo toda noite e monta o carrinho em Estoque → Pedido. Ele nunca finaliza o pedido.'));
    const corpo = h('div', null, h('p', { class: 'muted' }, 'Carregando…'));
    b.append(corpo);
    const api = `/api/pedido/acesso?loja=${encodeURIComponent(lojaId)}`;
    const pintarForm = (a) => {
      const usuario = h('input', { class: 'f-input', value: a.usuario || '', placeholder: 'ex.: flamboyant', autocomplete: 'off', style: { maxWidth: '220px' } });
      const senha = h('input', { class: 'f-input', type: 'password', autocomplete: 'new-password', placeholder: a.temSenha ? '•••••• (salva)' : 'senha do site', style: { maxWidth: '260px' } });
      const msg = h('span', { class: 'muted' });
      const enviar = async (body, btn) => {
        btn.disabled = true; msg.className = 'muted'; msg.textContent = 'Salvando…';
        try {
          const r = await fetch(api, { method: 'PUT', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.erro || 'Falha ao salvar.');
          pintarForm(j);
          corpo.querySelector('.cfg-acoes span').className = 'pos';
          corpo.querySelector('.cfg-acoes span').textContent = body.apagar ? 'Login removido.' : 'Salvo. Em Estoque → Pedido, clique em "Atualizar catálogo" para testar.';
        } catch (err) { msg.className = 'neg'; msg.textContent = err.message; btn.disabled = false; }
      };
      const salvar = h('button', { type: 'button', class: 'btn primary' }, 'Salvar login');
      salvar.addEventListener('click', () => enviar({ usuario: usuario.value, senha: senha.value }, salvar));
      const remover = a.temSenha ? h('button', { type: 'button', class: 'btn' }, 'Remover') : null;
      if (remover) remover.addEventListener('click', () => { if (confirm('Remover o login desta loja no Sistema de Pedidos?')) enviar({ apagar: true }, remover); });
      corpo.replaceChildren(
        h('div', { class: 'est-cfg-g' }, h('label', null, h('span', null, 'Usuário'), h('div', null, usuario)), h('label', null, h('span', null, 'Senha'), h('div', null, senha))),
        h('small', { class: 'muted' }, a.temSenha ? `Senha salva${a.em ? ` em ${new Date(a.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}${a.por ? ' por ' + a.por : ''}` : ''}. Ela fica só no servidor e não aparece mais aqui.` : 'A senha fica só no servidor e não aparece mais depois de salva. O site usa http (sem criptografia): não reaproveite essa senha em outro lugar.'),
        h('div', { class: 'cfg-acoes' }, salvar, remover, msg));
    };
    fetch(api, { credentials: 'same-origin' }).then((r) => r.json()).then(pintarForm).catch((e) => corpo.replaceChildren(h('p', { class: 'neg' }, e.message)));
    return b;
  };

  // ---------- robô do Sistema de Pedidos ----------
  /** o carrinho está sendo montado no navegador? (código válido e ainda não terminou) */
  const carrinhoAtivo = (c) => !!(c && c.modo === 'navegador' && !c.fim && c.expira && Date.parse(c.expira) > Date.now());
  const linkFavorito = () => `javascript:(function(){var s=document.createElement('script');s.src='${location.origin}/js/carrinho-site.js?v='+Date.now();document.body.appendChild(s);})();`;

  /** topo da tela: de quando é o estoque do AppNext + "Atualizar estoque" (só o admin roda o coletor) com o andamento e o log */
  function blocoEstoque(loja, e) {
    const quando = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    const em = e.estoque && e.estoque.em;
    const horas = em ? (Date.now() - Date.parse(em)) / 36e5 : null;
    const ha = horas == null ? '' : horas < 1 ? `há ${Math.max(1, Math.round(horas * 60))} min` : horas < 48 ? `há ${Math.round(horas)} h` : `há ${Math.round(horas / 24)} dias`;
    const info = h('div', { class: 'ped-cat-info' }, em ? h('span', { class: horas > 12 ? 'neg' : null }, 'Estoque do AppNext: ', h('b', null, quando(em)), ` (${ha})`) : h('span', { class: 'neg' }, 'Sem data do estoque'));
    const st = h('div', { class: 'ped-cat-st' });
    if (!['admin', 'franqueado'].includes(TS.eu?.perfil) || TS.demo) return { info, st, acao: null }; // admin ou franqueado da loja
    const btn = h('button', { type: 'button', class: 'btn' }, '↻ Atualizar estoque');
    const desenhar = (x) => {
      const ex = x && x.execucao;
      if (!ex) { st.replaceChildren(); return; }
      if (ex.estado === 'na_fila' || ex.estado === 'rodando') {
        btn.disabled = true;
        st.replaceChildren(h('div', { class: 'ped-est-vivo' }, h('div', null, h('span', { class: 'cfg-pulso' }), ' ', h('b', null, ex.estado === 'rodando' ? 'Buscando o estoque no AppNext…' : 'Na fila do robô…'),
          h('small', { class: 'muted' }, ` ${ex.itens && ex.itens.length ? 'só ' + ex.itens.join(', ') : 'atualização completa'} · leva de 1 a 4 min; a tela recarrega sozinha`)),
          ex.aoVivo && ex.aoVivo.length ? h('pre', { class: 'ped-log' }, ex.aoVivo.slice(-12).join('\n')) : null));
        return;
      }
      btn.disabled = false;
      if (ex.estado === 'falhou') st.replaceChildren(h('div', null, h('span', { class: 'neg' }, `A última atualização (${ex.fim ? quando(ex.fim) : ''}) falhou.`),
        ex.log && ex.log.length ? h('details', { class: 'ped-cat-log' }, h('summary', null, 'ver o log'), h('pre', { class: 'ped-log' }, ex.log.join('\n'))) : null));
      else st.replaceChildren();
    };
    let vigiando = false;
    const vigiar = async (antes) => {
      if (vigiando) return; vigiando = true;
      for (let k = 0; k < 150 && btn.isConnected; k++) {
        let x = null;
        try { x = await (await fetch('/api/script?loja=' + encodeURIComponent(loja), { credentials: 'same-origin' })).json(); } catch { /* tenta de novo */ }
        if (!btn.isConnected) break;
        desenhar(x);
        const ex = x && x.execucao;
        if (ex && ex.estado !== 'na_fila' && ex.estado !== 'rodando' && (k > 0 || antes)) {
          if (ex.estado === 'ok') { try { await TS.estoqueBuscar(loja, true); } catch { /* fica o que tinha */ } if (btn.isConnected) TS.render(); }
          break;
        }
        await new Promise((r) => setTimeout(r, 4000));
      }
      vigiando = false;
    };
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const r = await fetch('/api/script?loja=' + encodeURIComponent(loja), { method: 'POST', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ itens: ['estoque'] }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok && r.status !== 409) throw new Error(j.erro || 'Falha.');
        desenhar({ execucao: { estado: 'na_fila', itens: ['estoque'] } });
        vigiar(true);
      } catch (err) { st.replaceChildren(h('span', { class: 'neg' }, err.message)); btn.disabled = false; }
    });
    // já tem uma atualização rodando? mostra o andamento
    fetch('/api/script?loja=' + encodeURIComponent(loja), { credentials: 'same-origin' }).then((r) => r.json()).then((x) => {
      if (!btn.isConnected) return;
      const ex = x && x.execucao;
      if (ex && (ex.estado === 'na_fila' || ex.estado === 'rodando')) { desenhar(x); vigiar(true); } else if (ex && ex.estado === 'falhou') desenhar(x);
    }).catch(() => null);
    return { info, st, acao: btn };
  }

  /** topo da tela: "Atualizar catálogo" + data da última leitura (preço, disponível e múltiplo do site) */
  function blocoCatalogo(corpo, loja, M, e, p) {
    const robo = p.robo || {};
    const ocupado = robo.estado === 'na_fila' || robo.estado === 'rodando';
    const quando = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    const st = h('div', { class: 'ped-cat-st' }, ocupado ? progressoCat(robo) : null);
    if (ocupado) acompanhar(corpo, loja, M, e);
    const u = robo.ultima;
    const info = h('div', { class: 'ped-cat-info' },
      p.catalogo ? h('span', null, 'Catálogo do site: ', h('b', null, quando(p.catalogo.em))) : h('span', { class: 'neg' }, 'Ainda não há catálogo do site'),
      u && !u.ok ? h('span', { class: 'neg' }, ` · a última leitura (${quando(u.fim)}) falhou`) : null,
      u && !u.ok && u.log ? h('details', { class: 'ped-cat-log' }, h('summary', null, 'ver o log'), h('pre', { class: 'ped-log' }, u.log.join('\n'))) : null);
    let acao = null;
    if (!robo.disponivel) acao = h('small', { class: 'muted' }, robo.erro ? `Coletor indisponível: ${robo.erro}` : 'O catálogo é lido pelo coletor da VPS.');
    else if (!robo.temLogin) acao = h('small', null, 'Falta o login do Sistema de Pedidos: ', p.podeRobo ? h('a', { href: '#config' }, 'Configurações → Lojas') : 'peça ao administrador');
    else if (p.podeRobo) {
      const btn = h('button', { type: 'button', class: 'btn', disabled: ocupado || null, title: 'Lê de novo no site o preço, o que está disponível e o múltiplo de cada produto. Também é lido sozinho toda noite.' }, '↻ Atualizar catálogo');
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const r = await fetch(`/api/pedido/robo?loja=${encodeURIComponent(loja)}`, { method: 'POST', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ acao: 'catalogo' }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.erro || 'Falha.');
          st.replaceChildren(progressoCat({ estado: 'na_fila' }));
          acompanhar(corpo, loja, M, e);
        } catch (err) { st.replaceChildren(h('span', { class: 'neg' }, err.message)); btn.disabled = false; }
      });
      acao = btn;
    }
    return { acao, info, st };
  }

  // ---------- carrinho no Sistema de Pedidos ----------
  function cartaoRobo(corpo, loja, M, e, p, R) {
    const robo = p.robo || {};
    const ativo = carrinhoAtivo(p.carrinho);
    const msg = h('div', { class: 'muted' });
    const statusBox = h('div', { class: 'ped-status' }, ativo ? progresso(p.carrinho) : null);
    if (ativo) acompanhar(corpo, loja, M, e);

    // 1) montar: gera o código e abre o site em outra aba (aberta já no clique, para o navegador não bloquear)
    // a lista é lida NA HORA do clique: vale o que está no pedido agora (com o que você pôs, tirou ou limpou)
    const doPedido = () => R.linhas.filter((r) => r.pedir > 0 && r.site === 'ok');
    const n0 = doPedido().length;
    const btnCarrinho = h('button', { type: 'button', class: 'btn primary', disabled: !n0 || null }, `Montar carrinho no site (${n0} produtos)`);
    btnCarrinho.addEventListener('click', async () => {
      const itens = doPedido();
      if (!itens.length) { msg.className = 'neg'; msg.textContent = 'Nada no pedido.'; return; }
      const semCat = R.linhas.filter((r) => r.pedir > 0 && r.site === 'sem').length;
      const nOb = R.linhas.filter((r) => r.obrig).length;
      const vj = itens.reduce((s, r) => s + valorJunto(r), 0);
      if (!confirm(`Vão para o carrinho ${itens.length} produtos, ${fmt.brl(itens.reduce((s, r) => s + valorLinha(r), 0))} (o pedido como está agora na tela${vj > 0 ? `, com ${fmt.brl(vj)} de itens que o site põe junto` : ''}).${semCat ? `\n${semCat} sem catálogo ficam de fora.` : ''}${nOb ? `\nO pedido obrigatório (${nOb} produtos) não vai: a franquia já manda.` : ''}\n\nContinuar?`)) return;
      const aba = window.open('about:blank', '_blank');
      btnCarrinho.disabled = true; msg.className = 'muted'; msg.textContent = 'Preparando…';
      try {
        const r = await fetch(`/api/pedido/carrinho?loja=${encodeURIComponent(loja)}`, { method: 'POST', credentials: 'same-origin', headers: { 'X-Painel': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ itens: itens.map((x) => ({ cod: x.cod, qtd: x.pedir })) }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || 'Falha.');
        if (aba) aba.location.href = j.url; else window.open(j.url, '_blank');
        msg.className = j.fora && j.fora.length ? 'neg' : 'muted';
        msg.textContent = j.fora && j.fora.length ? `${j.fora.length} produto(s) não estão disponíveis no catálogo e ficaram de fora: atualize o catálogo.` : '';
        statusBox.replaceChildren(progresso({ modo: 'navegador', aguardando: true, total: itens.length, itens: [], site: j.url }));
        // ⭐ responde as sugestões da equipe com o pedido que foi para o carrinho
        if (R.registrarSugestoes) R.registrarSugestoes().then((n) => { msg.className = 'pos'; msg.textContent = [msg.textContent, R.resumoSug(n)].filter(Boolean).join(' '); p.sugestoes = n.abertas || p.sugestoes; }).catch(() => {});
        acompanhar(corpo, loja, M, e);
      } catch (err) { if (aba) aba.close(); msg.className = 'neg'; msg.textContent = err.message; }
      btnCarrinho.disabled = false;
    });
    const fav = h('a', { class: 'ped-fav', href: linkFavorito(), title: 'Arraste para a barra de favoritos', onclick: (ev) => { ev.preventDefault(); TS.avisar('Arraste este botão para a barra de favoritos do navegador (Ctrl+Shift+B mostra a barra). Depois, use-o dentro do Sistema de Pedidos.'); } }, '🛒 Carrinho Tea Shop');
    const passos = h('ol', { class: 'ped-passos' },
      h('li', null, h('b', null, 'Uma vez só: '), 'arraste o botão ', fav, ' para a barra de favoritos do navegador.'),
      h('li', null, 'Clique em ', h('b', null, 'Montar carrinho no site'), '. O Sistema de Pedidos abre em outra aba (entre com o login da loja, se pedir).'),
      h('li', null, 'Lá, clique no favorito ', h('b', null, '🛒 Carrinho Tea Shop'), '. Ele coloca os produtos no carrinho da sua sessão e mostra o andamento, que também aparece aqui.'),
      h('li', null, 'Confira o carrinho e finalize no site. O painel nunca finaliza o pedido.'));
    // no celular não dá para arrastar: copia o código e cria o favorito à mão (uma vez só)
    const msgCel = h('span', { class: 'muted' });
    const celular = h('details', { class: 'ped-cel', open: matchMedia('(max-width: 760px)').matches || null },
      h('summary', null, '📱 No celular (Chrome no Android ou Safari no iPhone)'),
      h('div', { class: 'ped-cel-c' },
        h('p', null, h('b', null, 'Uma vez só, criar o favorito: '),
          h('button', { type: 'button', class: 'btn', onclick: async () => { try { await navigator.clipboard.writeText(linkFavorito()); msgCel.textContent = 'Copiado.'; } catch { msgCel.textContent = 'Não consegui copiar: segure o dedo no texto abaixo e copie.'; } } }, '📋 Copiar o código do favorito'), ' ', msgCel),
        h('ol', null,
          h('li', null, h('b', null, 'Android (Chrome): '), 'abra qualquer página, toque em ⋮ → ☆ (favoritar) → Editar. Troque o nome para ', h('b', null, 'carrinhots'), ' e cole o código no lugar do endereço. Salve.'),
          h('li', null, h('b', null, 'iPhone (Safari): '), 'toque em Compartilhar → Adicionar Favorito → Salvar. Depois abra os Favoritos, toque em Editar, abra esse favorito, troque o nome para ', h('b', null, 'carrinhots'), ' e cole o código no endereço.')),
        h('p', null, h('b', null, 'Para montar: '), 'toque em "Montar carrinho no site". Na aba do Sistema de Pedidos, ', h('b', null, 'Android:'), ' digite ', h('b', null, 'carrinhots'), ' na barra de endereço e toque no favorito que aparece (com a estrela). ', h('b', null, 'iPhone:'), ' abra os Favoritos e toque em carrinhots.'),
        h('p', { class: 'muted' }, 'Funciona igual ao computador: coloca os produtos no carrinho da sua sessão e para na etapa 2. A tela do Sistema de Pedidos é pequena no celular: confira o carrinho com calma antes de finalizar.'),
        h('textarea', { class: 'f-input ped-cel-cod', rows: 3, readonly: true, onclick: (ev) => ev.target.select() }, linkFavorito())));

    const semCatalogo = !p.catalogo;
    return TS.card('Carrinho no Sistema de Pedidos', 'O carrinho do site vale só para a sessão de quem entrou; por isso ele é montado no seu navegador, com o seu login. O favorito procura cada produto pelo nome, confere o nome exato, ajusta ao múltiplo e coloca no carrinho. Ele para na etapa 2.',
      semCatalogo ? h('div', { class: 'notice' }, 'Leia o catálogo primeiro (botão "Atualizar catálogo", no topo): só vão para o carrinho os produtos disponíveis no site.') : null,
      // os passos do favorito: abertos até o primeiro carrinho montado; depois ficam em "Como montar ▸"
      h('details', { class: 'ped-como-montar', open: !p.carrinho || null }, h('summary', null, 'Como montar o carrinho (favorito 🛒 Carrinho Tea Shop) ▸'), passos, celular),
      (() => {
        const ob = R.linhas.filter((r) => r.obrig);
        if (!ob.length) return null;
        const v = ob.reduce((s2, r) => s2 + valorLinha(r), 0);
        return h('div', { class: 'ped-obr-aviso' }, h('b', null, `🛒 Vão para o carrinho só os ${fmt.int(n0)} produtos que você compra.`), ` O pedido obrigatório (${fmt.int(ob.length)} produtos, ${fmt.brl0(v)}) não vai: a franquia já manda e pedir de novo duplicaria. Produto que está no obrigatório e também aparece no seu pedido vai só com a quantidade a mais.`, R.novoCompo ? R.novoCompo() : null);
      })(),
      h('div', { class: 'cfg-acoes' }, btnCarrinho), msg, statusBox,
      h('div', { class: 'ped-andamento' }, ativo ? null : resultadoCarrinho(p.carrinho, loja, (novo) => { p.carrinho = novo; state.pedSugMsg = ''; TS.render(); })));
  }

  const progressoCat = (robo) => h('div', { class: 'notice ped-prog' }, h('span', { class: 'spinner sm' }),
    robo.estado === 'na_fila' ? [h('b', null, 'Catálogo na fila do coletor. '), 'Começa assim que a coleta em andamento terminar.'] : [h('b', null, 'Lendo o catálogo do site… '), 'Leva 1 a 2 minutos.']);

  /** andamento do carrinho: esperando o favorito, "3/25 produtos" com barra */
  function progresso(c) {
    const caixa = (...filhos) => h('div', { class: 'notice ped-prog' }, h('span', { class: 'spinner sm' }), ...filhos);
    if (!c || c.aguardando || !c.itens.length && !c.atual) {
      return caixa(h('b', null, 'Esperando o favorito no site. '), 'Na aba do Sistema de Pedidos, clique em "🛒 Carrinho Tea Shop". ',
        c && c.site ? h('a', { href: /#teashop=/.test(c.site) ? c.site : `${c.site}Abertura.aspx`, target: '_blank', rel: 'noopener' }, 'Abrir o site de novo') : null);
    }
    const feitos = c.itens.length, ok = c.itens.filter((x) => x.status === 'ok').length, prob = feitos - ok;
    return caixa(
      h('b', null, `${fmt.int(feitos)}/${fmt.int(c.total)} produtos processados`),
      ` · ${fmt.int(ok)} ${ok === 1 ? 'adicionado' : 'adicionados'} ao carrinho${prob ? ` · ${fmt.int(prob)} com problema` : ''}`,
      h('div', { class: 'ped-prog-b' }, h('span', { style: { width: `${Math.round((feitos / c.total) * 100)}%` } })),
      c.atual ? h('small', null, `Agora: ${c.atual}`) : null);
  }

  /** confirmar ou excluir o registro do carrinho (o mesmo nos dois lugares: aviso do topo e histórico no cartão do robô) */
  async function acaoCarrinho(loja, rota, b, aoMudar) {
    if (TS.demo) { toast(TS.DEMO_AVISO); return; }
    b.disabled = true;
    try {
      const r = await fetch(`/api/pedido/carrinho/${rota}?loja=${encodeURIComponent(loja)}`, { method: 'POST', credentials: 'same-origin', headers: { 'X-Painel': '1' } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.erro || 'Não deu certo.');
      toast(rota === 'confirmar' ? 'Pedido confirmado.' : `Registro excluído.${j.sugestoesDevolvidas ? ` ${j.sugestoesDevolvidas} ${j.sugestoesDevolvidas === 1 ? 'sugestão da equipe voltou' : 'sugestões da equipe voltaram'} para o próximo pedido.` : ''}`);
      if (aoMudar) aoMudar(rota === 'confirmar' ? j.carrinho : null);
    } catch (err) { toast(err.message, true); b.disabled = false; }
  }

  function resultadoCarrinho(c, loja, aoMudar) {
    if (!c || !Array.isArray(c.itens) || (c.modo === 'navegador' && !c.itens.length)) return null;
    const ST = { ok: ['No carrinho', 'ok'], sem_estoque: ['Fora de estoque', 'erro'], recusado: ['O site recusou', 'erro'], indisponivel: ['Indisponível', 'erro'], nao_encontrado: ['Não achou no site', 'erro'], acima_do_maximo: ['Acima do máximo', 'warn'], sem_confirmacao: ['Sem confirmação', 'warn'], erro: ['Erro', 'erro'] };
    const ok = c.itens.filter((x) => x.status === 'ok').length, prob = c.itens.length - ok;
    const site = c.site ? `${c.site.replace(/Abertura\.aspx.*$/, '')}Abertura.aspx` : null;
    const fimTxt = c.fim
      ? h('div', { class: 'notice ok' }, h('b', null, `Carrinho pronto: ${ok} de ${c.total || c.itens.length} produtos.`), c.carrinhoDepois && c.carrinhoDepois.texto ? ` No site: ${c.carrinhoDepois.texto}.` : '',
        prob ? ` ${prob} com problema: no quadro do favorito, no site, cada um tem "Tentar de novo".` : '', ' Confira e finalize no site. ',
        site ? h('a', { class: 'ped-site-link', href: site, target: '_blank', rel: 'noopener' }, 'Abrir o Sistema de Pedidos ↗') : null)
      : h('div', { class: 'notice warn' }, `O carrinho parou em ${c.itens.length} de ${c.total} produtos (a aba do site foi fechada ou o link venceu). Clique em "Montar carrinho no site" de novo para refazer.`);
    const quando = new Date(c.inicio).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    // o painel não sabe se o pedido foi finalizado no site: a pessoa confirma, ou exclui o registro (montou para testar e não pediu)
    const acaoCarrinhoAqui = (rota, b) => acaoCarrinho(loja, rota, b, aoMudar);
    const btnExcluir = (rot, cls) => { const b = h('button', { type: 'button', class: cls, title: 'Apaga este registro: é como se o carrinho não tivesse sido montado. As ⭐ sugestões da equipe que foram para "aguardando entrega" por causa dele voltam para o próximo pedido. Não mexe no site: se o carrinho de lá ainda tiver itens, esvazie por lá.' }, rot);
      b.addEventListener('click', () => { if (confirm('Excluir o registro deste carrinho? Use quando o pedido NÃO foi feito no site (montou para testar ou desistiu).\n\nO painel não mexe no site: se o carrinho de lá ainda tiver itens, esvazie por lá.')) acaoCarrinhoAqui('excluir', b); }); return b; };
    const btnConfirmar = h('button', { type: 'button', class: 'btn primary', title: 'Marca que este pedido foi finalizado no site. Fica registrado quem confirmou e quando.' }, '✓ Sim, o pedido foi feito');
    btnConfirmar.addEventListener('click', () => acaoCarrinhoAqui('confirmar', btnConfirmar));
    const dataHoraC = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    const situacaoCarrinho = !loja ? null : c.confirmado
      ? h('p', { class: 'pos ped-conf-ok' }, `✅ Pedido feito: confirmado${c.confirmado.por ? ` por ${c.confirmado.por}` : ''} em ${dataHoraC(c.confirmado.em)}. `, btnExcluir('excluir o registro', 'link-btn'))
      : h('div', { class: 'notice ped-conf' }, h('div', null, h('b', null, 'Este pedido foi finalizado no site? '), 'O painel só monta o carrinho; ele não sabe se você concluiu a compra. Confirme, ou exclua o registro se não fez o pedido.'),
        h('div', { class: 'ped-rasc-acoes' }, btnConfirmar, btnExcluir('Não fiz: excluir', 'btn ghost-danger')));
    // registro do carrinho anterior: fechado, para não parecer que vai junto com o pedido de agora
    const recente = Date.now() - Date.parse(c.inicio) < 2 * 3600e3 || (!c.confirmado && !!loja); // falta confirmar: fica aberto até a pessoa responder // acabou de montar: fica aberto para conferir
    return h('details', { class: 'ped-ult mt', open: recente || null },
      h('summary', null, h('b', null, '🕘 Histórico: carrinho montado em ' + quando), c.por ? ` por ${c.por}` : '', ` · ${ok} de ${c.total || c.itens.length} produtos`,
        h('span', { class: 'badge ' + (c.confirmado ? 'ok' : 'warn') + ' ped-conf-sit' }, c.confirmado ? 'pedido feito' : 'falta confirmar'),
        h('small', { class: 'muted' }, ' — registro do que já foi feito: não entra no pedido de agora')),
      situacaoCarrinho,
      h('p', { class: 'muted ped-ult-nota' }, 'É só o registro da última vez que o favorito montou o carrinho no site. O pedido de agora é o da tabela acima: ao clicar em "Montar carrinho no site", o favorito coloca esses produtos (se o carrinho do site ainda tiver itens antigos, confira lá antes de finalizar).'),
      c.erro ? h('div', { class: 'notice err' }, c.erro) : null,
      c.modo === 'navegador' ? fimTxt : null,
      TS.table({
        cols: [
          { key: 'nome', label: 'Produto', align: 'l', wrap: true, title: 'Produto que foi para o carrinho. "+ junto" é o que o site exigiu colocar junto (venda conjunta, ex.: o infusor da mug): o favorito aceitou e ele também está no carrinho.',
            render: (r) => h('span', null, r.nome, (r.junto || []).map((j) => h('small', { class: 'est-tam ped-junto' }, `+ junto: ${j.nome}${j.qtd ? ` (${fmt.n2(j.qtd).replace(/,00$/, '')}${j.preco ? ` × ${fmt.brl(j.preco)}` : ''})` : ''}`))) },
          { key: 'status', label: 'Resultado', align: 'l', title: 'O que o site respondeu ao colocar o produto no carrinho: No carrinho, Fora de estoque, O site recusou, Indisponível ou Não achou. Montar o carrinho não faz o pedido.', render: (r) => { const s = ST[r.status] || [r.status, '']; return h('span', null, h('span', { class: 'badge ' + s[1], title: r.erro || null }, s[0]), r.erro && (r.status === 'sem_estoque' || r.status === 'recusado') ? h('small', { class: 'est-tam' }, r.erro) : null); } },
          { key: 'pedido', label: 'Pedido', fmt: fmt.n2, title: 'Quantidade que o painel mandou colocar no carrinho.' },
          { key: 'qtd', label: 'No carrinho', title: 'Quantidade que o site confirmou no carrinho (— quando o produto não entrou).', fmt: (v, r) => (v && r.status === 'ok' ? fmt.n2(v) : '—') },
          { key: 'preco', label: 'Preço', title: 'Preço unitário que o Sistema de Pedidos mostrou para a loja.', fmt: (v) => (v ? fmt.brl(v) : '—') },
        ],
        rows: c.itens, sortKey: 'status', sortDir: 'asc', maxHeight: '360px', cls: 'est-t',
      }));
  }

  function acompanhar(corpo, loja, M, e) {
    if (poll) return;
    const tic = async () => {
      poll = null;
      if (!corpo.isConnected || state.page !== 'pedido' || state.loja !== loja) return;
      try {
        const p = await buscar(loja);
        const cat = p.robo && (p.robo.estado === 'na_fila' || p.robo.estado === 'rodando');
        const car = carrinhoAtivo(p.carrinho);
        if (!cat && !car) {
          if (p.carrinho && p.carrinho.fim && document.hidden) document.title = '✓ Carrinho pronto · Tea Shop';
          pintar(corpo, loja, M, e, p); return;
        }
        // andamento: "3/25 produtos processados" e a barra
        const box = corpo.querySelector('.ped-status');
        if (box && car) box.replaceChildren(progresso(p.carrinho));
        const bc = corpo.querySelector('.ped-cat-st');
        if (bc && cat) bc.replaceChildren(progressoCat(p.robo));
      } catch { /* tenta de novo */ }
      poll = setTimeout(tic, 3000);
    };
    poll = setTimeout(tic, 3000);
  }

  // ---------- pedido obrigatório da franquia ----------
  async function salvarObrig(loja, corpoReq) {
    const r = await fetch(TS.api(`pedido/obrigatorio?loja=${encodeURIComponent(loja)}`), { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Painel': '1' }, body: JSON.stringify(corpoReq) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Não consegui salvar.');
    return j.obrigatorio;
  }
  const dataBR = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
  // ---------- revisão com IA: o olhar de comprador sobre o pedido calculado (sazonalidade, validade, espera) ----------
  const revisoesIA = new Map(); // chave da tela → { rev, em, aplicados: Set }
  function dadosParaIA(loja, M, R) {
    const db = TS.db, hoje = R.hoje, acc = new Map();
    const rd = (v, n = 3) => Math.round(v * 10 ** n) / 10 ** n;
    for (let i = 0; i < db.n; i++) {
      const d = db.day[i];
      if (d < hoje - 395 || d >= hoje) continue;
      for (const [it, q] of M.consumo(i)) {
        const k = String(it.cod);
        let a = acc.get(k); if (!a) acc.set(k, (a = { v30: 0, v90: 0, lyp: 0, lyu: 0 }));
        if (d >= hoje - 30) a.v30 += q;
        if (d >= hoje - 90) a.v90 += q;
        if (d >= hoje - 365 && d <= hoje - 336) a.lyp += q;
        if (d >= hoje - 395 && d <= hoje - 366) a.lyu += q;
      }
    }
    const z = { v30: 0, v90: 0, lyp: 0, lyu: 0 };
    const linhas = R.linhas.filter((r) => r.pedir > 0 || (!r.extra && (r.sugerido > 0 || r.urgente || r.esp)) || ((acc.get(String(r.cod)) || z).v30 > 0 && r.qtd > 0))
      .sort((a, b) => (b.pedir * (b.preco || 0)) - (a.pedir * (a.preco || 0)) || (acc.get(String(b.cod)) || z).v30 - (acc.get(String(a.cod)) || z).v30).slice(0, 160);
    const nomeLoja = ((TS.lojas || []).find((l) => l.id === loja) || {}).nome || loja;
    return {
      loja: nomeLoja, hoje: TS.dayToIso(hoje), modo: R.ev ? 'data comemorativa' : 'reposição',
      evento: R.ev ? { nome: R.ev.nome, de: TS.dayToIso(R.evInfo.atual[0]), ate: TS.dayToIso(R.evInfo.atual[1]), vendas_ano_passado: Math.round(R.evLyVt || 0), ...(R.evAndando ? { vendas_ano_passado_dias_que_faltam: Math.round(R.evLyFalta || 0) } : {}) } : null,
      limite_valor: R.orcamento != null ? Math.round(R.orcamento) : null, total_atual: Math.round(R.linhas.reduce((s, r) => s + valorLinha(r), 0)),
      dias_entrega: R.ent, dias_ate_proximo_pedido: R.N, crescimento_loja_8_semanas: rd((R.crescLoja || 1) - 1, 3),
      legenda: 'vd30/vd90 = venda média por dia (unidade do item) nos últimos 30/90 dias; sazonal = quanto saiu nos 30 dias seguintes a esta data no ano passado (ly_prox30) e nos 30 dias antes (ly_ult30); vence = lote que vence em X dias; espera = clientes na lista de espera; pedir = quantidade no pedido agora; sugerido = conta do painel.',
      itens: linhas.map((r) => {
        const a = acc.get(String(r.cod)) || z, v = VAL.get(String(r.cod));
        return {
          cod: String(r.cod), produto: r.produto, grupo: r.grupoTxt, un: r.it && r.it.un === 'Kg' ? 'Kg' : 'Un', mult: (r.c && r.c.mult) || 1,
          estoque: rd(r.qtd || 0), chega: r.chega ? rd(r.chega) : 0, vd30: rd(a.v30 / 30), vd90: rd(a.v90 / 90), sazonal: { ly_prox30: rd(a.lyp, 2), ly_ult30: rd(a.lyu, 2) },
          cobertura_dias: r.dias != null ? Math.round(r.dias) : null, sugerido: r.sugeridoPedir ?? r.sugerido, pedir: r.pedir, preco: r.preco != null ? Math.round(r.preco * 100) / 100 : null,
          classe: r.classe || null, margem: r.margem != null ? rd(r.margem, 2) : null, vence: v ? { qtd: rd(v.kg || 0), dias: v.dias } : null, espera: r.esp ? r.esp.pedidos : 0,
          obrigatorio: !!r.obrig, no_site: r.site === 'ok' ? 'disponível' : r.site === 'indisp' ? 'indisponível' : r.site === 'fora' ? 'fora do catálogo' : r.site,
        };
      }),
    };
  }
  function cartaoIA(corpo, loja, M, e, p, R, editados, chave) {
    const box = h('div', { class: 'card mt ped-ia' });
    const st = revisoesIA.get(chave);
    const linhaDe = (cod) => R.linhas.find((r) => String(r.cod) === String(cod));
    const pode = (r) => r && !r.obrig && (r.site === 'ok' || r.site === 'sem');
    const qtdTxtR = (r, v) => (r ? qtdTxt(v, r.it) : fmt.n1(v));
    const aplicar = (aj) => {
      const r = linhaDe(aj.cod);
      if (!pode(r)) return;
      const v = Math.max(0, +aj.qtd || 0);
      if (v === r.sugeridoPedir) editados.delete(String(r.cod)); else editados.set(String(r.cod), v);
      st.aplicados.add(aj.cod);
    };
    const revisar = async () => {
      box.replaceChildren(h('div', { class: 'card-title' }, '🤖 Revisão com IA'), h('div', { class: 'loading' }, h('div', null, h('div', { class: 'spinner' }), h('p', null, 'A IA está revisando o pedido… (uns 20 a 60 segundos)'))));
      try {
        const j = await TS.iaPedido(loja, dadosParaIA(loja, M, R));
        revisoesIA.set(chave, { rev: j.revisao, em: Date.now(), aplicados: new Set(), simulada: !!j.simulada });
        pintar(corpo, loja, M, e, p);
      } catch (err) {
        box.replaceChildren(h('div', { class: 'card-title' }, '🤖 Revisão com IA'), h('div', { class: 'notice err' }, err.message),
          err.status === 409 && TS.eu.pode && TS.eu.pode.configurar ? h('a', { href: '#config', onclick: () => { TS.cfgIrIA && TS.cfgIrIA(loja); } }, 'Cadastrar a chave desta loja em Configurações') : null,
          h('div', { class: 'cfg-acoes' }, h('button', { type: 'button', class: 'btn', onclick: revisar }, 'Tentar de novo')));
      }
    };
    if (!st) {
      box.append(h('div', { class: 'card-title' }, '🤖 Revisão com IA'),
        h('p', { class: 'muted' }, 'A IA confere este pedido com a mesma época do ano passado, a tendência das últimas semanas, a validade dos lotes e a lista de espera, e sugere ajustes com o motivo de cada um. Você escolhe o que aplicar.'),
        h('div', { class: 'cfg-acoes' }, h('button', { type: 'button', class: 'btn', onclick: revisar }, 'Revisar este pedido')));
      return box;
    }
    const rv = st.rev || {};
    const ajustes = (rv.ajustes || []).filter((a) => a && a.cod != null);
    const pendentes = ajustes.filter((a) => !st.aplicados.has(a.cod) && pode(linhaDe(a.cod)));
    const linhasAj = ajustes.map((aj) => {
      const r = linhaDe(aj.cod), ok = pode(r), feito = st.aplicados.has(aj.cod);
      return h('tr', { class: feito ? 'ped-ia-feito' : null },
        h('td', { class: 'l' }, h('b', null, r ? r.produto : `cód. ${aj.cod}`), h('small', { class: 'muted' }, ` ${aj.cod}`)),
        h('td', null, r ? qtdTxtR(r, r.pedir) : '—'), h('td', null, h('b', null, qtdTxtR(r, +aj.qtd || 0))),
        h('td', { class: 'l ped-ia-mot' }, aj.motivo || ''),
        h('td', null, feito ? h('span', { class: 'pos' }, 'aplicado ✓') : ok ? h('button', { type: 'button', class: 'btn', onclick: () => { aplicar(aj); pintar(corpo, loja, M, e, p); } }, 'Aplicar')
          : h('small', { class: 'muted' }, r ? (r.obrig ? 'obrigatório' : 'fora do site') : 'não está na lista')));
    });
    box.append(
      h('div', { class: 'card-title' }, '🤖 Revisão com IA', h('small', { class: 'muted' }, ` · ${new Date(st.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}${st.simulada ? ' · simulada (apresentação)' : ''}`)),
      TS.iaMd ? TS.iaMd(rv.resumo || '') : h('p', null, rv.resumo || ''),
      (rv.alertas || []).length ? h('ul', { class: 'ped-ia-alertas' }, rv.alertas.map((a) => h('li', null, '⚠️ ', a))) : null,
      ajustes.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'ped-ia-t' },
        h('thead', null, h('tr', null, h('th', { class: 'l' }, 'Produto'), h('th', null, 'No pedido'), h('th', null, 'IA sugere'), h('th', { class: 'l' }, 'Por quê'), h('th'))),
        h('tbody', null, linhasAj))) : h('p', { class: 'pos' }, 'Nenhum ajuste: a IA achou o pedido coerente.'),
      h('div', { class: 'cfg-acoes' },
        pendentes.length > 1 ? h('button', { type: 'button', class: 'btn primary', onclick: () => { pendentes.forEach(aplicar); pintar(corpo, loja, M, e, p); } }, `Aplicar os ${pendentes.length} ajustes`) : null,
        h('button', { type: 'button', class: 'btn', onclick: revisar }, 'Revisar de novo'),
        h('small', { class: 'muted' }, 'Os ajustes mudam só as quantidades nesta tela; o carrinho continua sendo montado por você.')));
    return box;
  }

  function cartaoObrigatorio(corpo, loja, M, e, p, R) {
    const lista = (p.obrigatorio && p.obrigatorio.lista) || [];
    const refazer = (ob) => { p.obrigatorio = ob; pintar(corpo, loja, M, e, p); };
    const msg = h('span', { class: 'muted' });
    const acao = (rot, fn, cls) => h('button', { type: 'button', class: cls || 'btn', onclick: async () => { try { msg.className = 'muted'; msg.textContent = ''; const ob = await fn(); if (ob) refazer(ob); } catch (err) { msg.className = 'neg'; msg.textContent = err.message; } } }, rot);
    const valor = (o) => o.itens.reduce((s, x) => s + x.qtd * (x.preco ?? precoDe(p, M, x.cod) ?? 0), 0);
    const linha = (o) => h('div', { class: 'ped-obr ' + (o.ativo ? 'on' : 'off') },
      h('div', null, h('b', null, (o.ativo ? '🔒 ' : '') + o.nome),
        h('div', { class: 'muted' }, `${fmt.int(o.itens.length)} produtos · ${fmt.brl0(valor(o))}${o.ate ? ` · vale até ${dataBR(o.ate)}` : ''}${o.encerrado ? ' · encerrado' : !o.ativo ? ' · venceu' : ''}${o.por ? ` · por ${o.por}` : ''}`)),
      h('div', { class: 'ped-obr-ac' },
        acao('Editar', async () => { editarObrig(loja, p, M, o, refazer); return null; }),
        o.ativo ? acao('Já chegou · encerrar', () => (confirm(`Encerrar "${o.nome}"? Ele para de contar no pedido (o estoque do AppNext já terá a mercadoria).`) ? salvarObrig(loja, { id: o.id, encerrar: true }) : null))
          : acao('Reabrir', () => salvarObrig(loja, { id: o.id, reabrir: true })),
        acao('Apagar', () => (confirm(`Apagar "${o.nome}"?`) ? salvarObrig(loja, { id: o.id, apagar: true }) : null), 'btn ped-obr-del')));
    const ativos = lista.filter((o) => o.ativo), antigos = lista.filter((o) => !o.ativo);
    const sub = R.obTotal
      ? `A franquia manda de qualquer forma: ${fmt.brl0(R.obTotal)} já ocupam o valor do pedido e as quantidades contam como estoque chegando. Esses itens não vão para o carrinho.`
      : 'Quando a franquia avisar do pedido obrigatório, cadastre aqui: o valor sai do limite do pedido e as quantidades contam como estoque chegando, para não pedir duas vezes.';
    return TS.cardWithTools('Pedido obrigatório', sub, h('button', { type: 'button', class: 'btn', onclick: () => editarObrig(loja, p, M, null, refazer) }, '＋ Pedido obrigatório'),
      ...(ativos.length ? ativos.map(linha) : [h('p', { class: 'muted' }, 'Nenhum pedido obrigatório valendo agora.')]),
      antigos.length ? h('details', { class: 'ped-obr-ant' }, h('summary', null, `Anteriores (${antigos.length})`), ...antigos.map(linha)) : null, msg);
  }
  /** preço de um produto: catálogo do Sistema de Pedidos (disponível) ou custo do AppNext */
  function precoDe(p, M, cod) {
    const c = ((p.catalogo && p.catalogo.itens) || []).find((x) => String(x.cod) === String(cod));
    if (c && c.disp) return c.preco;
    const it = M.porCod.get(String(cod));
    return it && it.custo ? it.custo : null;
  }
  /** produtos conhecidos: catálogo + estoque, para a busca e para ler a mensagem colada */
  function conhecidos(p, M) {
    const m = new Map();
    for (const c of (p.catalogo && p.catalogo.itens) || []) m.set(String(c.cod), { cod: String(c.cod), nome: c.nome, un: '' });
    for (const it of M.porCod.values()) { const k = String(it.cod); const x = m.get(k) || { cod: k, nome: it.desc }; x.un = it.un; if (!x.nome) x.nome = it.desc; m.set(k, x); }
    return m;
  }
  const normT = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  /** lê a mensagem da franquia. Aceita a tabela copiada do e-mail ou do Excel (uma célula por linha, ou separada por tab)
   *  e o texto livre (código, nome, quantidade e valor na mesma linha). */
  const RE_COD = /^\d{3,7}(?:\.[A-Za-z0-9]{1,4})?$/;
  const RE_PRECO = /R\$\s*([\d.]+,\d{2})/i;
  const valorDe = (t) => { const m = String(t).match(RE_PRECO) || String(t).match(/^\s*([\d.]+,\d{2})\s*$/); return m ? +m[1].replace(/\./g, '').replace(',', '.') : null; };
  const ehQtd = (t) => /^\d+(?:[.,]\d{1,3})?$/.test(String(t).trim()) && valorDe(t) == null;
  function lerTabela(txt, K) {
    const linhas = String(txt || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    // com tab: cada linha é um produto (colado do Excel); sem tab: uma célula por linha (colado do e-mail)
    const celulas = linhas.some((l) => l.includes('\t')) ? null : linhas;
    const registros = [];
    if (!celulas) {
      for (const l of linhas) {
        const cs = l.split('\t').map((c) => c.trim()).filter(Boolean);
        const cod = cs.find((c) => RE_COD.test(c) && (K.has(c) || /^\d{4,7}$/.test(c)));
        if (!cod) continue;
        registros.push({ cod, partes: cs.filter((c) => c !== cod) });
      }
    } else {
      let atual = null;
      celulas.forEach((c, k) => {
        // começa um produto quando a célula é um código (conhecido, ou 4 a 7 dígitos) e a próxima é o nome
        if (RE_COD.test(c) && (K.has(c) || /^\d{4,7}$/.test(c)) && /[A-Za-zÀ-ú]/.test(celulas[k + 1] || '')) { atual = { cod: c, partes: [] }; registros.push(atual); return; }
        if (atual) atual.partes.push(c);
      });
    }
    const achados = [];
    for (const r of registros) {
      const nome = r.partes.filter((t) => !ehQtd(t) && valorDe(t) == null && /[A-Za-zÀ-ú]/.test(t)).join(' ').trim();
      const qtdT = r.partes.find((t) => ehQtd(t) && valorDe(t) == null);
      const precoT = r.partes.find((t) => valorDe(t) != null);
      const q = qtdT != null ? +String(qtdT).replace(',', '.') : null;
      if (!(q > 0)) continue;
      const k = K.get(r.cod);
      achados.push({ cod: r.cod, nome: k ? k.nome : nome, qtd: q, preco: precoT != null ? valorDe(precoT) : null, novo: !k, nomeMsg: nome });
    }
    return achados;
  }
  function lerMensagem(txt, K) {
    const tab = lerTabela(txt, K);
    if (tab.length) return { achados: tab, nao: [] };
    return lerLinhas(txt, K);
  }
  /** texto livre: em cada linha, o código (ou o nome) de um produto conhecido, a quantidade e, se houver, o valor */
  function lerLinhas(txt, K) {
    const achados = [], nao = [];
    const nomes = [...K.values()].filter((x) => x.nome && x.nome.length >= 5).sort((a, b) => b.nome.length - a.nome.length);
    for (const bruta of String(txt || '').split(/\r?\n/)) {
      const l = bruta.trim();
      if (!l || !/\d/.test(l)) continue;
      // valor: "R$ 12,34" (ou o número com 2 casas depois de "valor"/"unit")
      let preco = null;
      const mp = l.match(/R\$\s*([\d.]+,\d{2})/i) || l.match(/(?:valor|unit[áa]rio|pre[çc]o)\D{0,10}([\d.]+,\d{2})/i);
      if (mp) preco = +mp[1].replace(/\./g, '').replace(',', '.');
      const semPreco = l.replace(/R\$\s*[\d.]+,\d{2}/gi, ' ');
      // código: um número (ou 29114.CX) que exista no catálogo/estoque
      const toks = semPreco.match(/\b\d+(?:\.[A-Za-z0-9]+)?\b/g) || [];
      let item = null, codTok = null;
      for (const t of toks) if (K.has(t)) { item = K.get(t); codTok = t; break; }
      if (!item) { const n = normT(semPreco); item = nomes.find((x) => n.includes(normT(x.nome))) || null; }
      if (!item) { nao.push(l); continue; }
      // quantidade: número com unidade (un, und, kg, x, pç) ou "qtd 6"; senão o último número inteiro que não é o código
      const resto = codTok ? semPreco.replace(codTok, ' ') : semPreco.replace(new RegExp(item.nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
      let q = null;
      const mq = resto.match(/(?:qtd|quant(?:idade)?)\D{0,6}(\d+(?:[.,]\d+)?)/i) || resto.match(/(\d+(?:[.,]\d+)?)\s*(?:un\b|und|unid|kg|pç|pc|pcs|x\b)/i) || resto.match(/\bx\s*(\d+(?:[.,]\d+)?)/i);
      if (mq) q = +mq[1].replace(',', '.');
      else { const ns = (resto.match(/\b\d+(?:,\d+)?\b/g) || []).map((x) => +x.replace(',', '.')).filter((x) => x > 0 && x < 10000); if (ns.length) q = ns[ns.length - 1]; }
      if (!(q > 0)) { nao.push(l); continue; }
      achados.push({ cod: item.cod, nome: item.nome, qtd: q, preco });
    }
    return { achados, nao };
  }
  function editarObrig(loja, p, M, o, refazer) {
    document.querySelector('.camada-obr')?.remove();
    const K = conhecidos(p, M);
    const fechar = () => { camada.remove(); if (!document.querySelector('.camada-cheia')) document.body.classList.remove('com-camada'); document.removeEventListener('keydown', esc); };
    const esc = (ev) => { if (ev.key === 'Escape') fechar(); };
    const proxMes = (() => {
      const h0 = TS.hojeSP ? TS.hojeSP() : new Date().toISOString().slice(0, 10);
      return new Date(Date.UTC(+h0.slice(0, 4), +h0.slice(5, 7) + 1, 0)).toISOString().slice(0, 10);
    })();
    const iNome = h('input', { class: 'f-input', value: o ? o.nome : `Pedido obrigatório de ${new Date().toLocaleDateString('pt-BR', { month: 'long' })}`, maxlength: 60 });
    const iAte = h('input', { class: 'f-input', type: 'date', value: o ? o.ate || '' : proxMes });
    const itens = (o ? o.itens : []).map((x) => ({ ...x }));
    const dl = h('datalist', { id: 'ped-obr-dl' }, [...K.values()].slice(0, 4000).map((x) => h('option', { value: `${x.cod} — ${x.nome}` })));
    const tbody = h('tbody');
    const totalEl = h('b');
    const resolver = (txt) => {
      const t = String(txt || '').trim();
      const cod = t.split(' — ')[0].trim();
      if (K.has(cod)) return K.get(cod);
      if (/^\d{4,7}$/.test(cod) && t.includes(' — ')) return { cod, nome: t.split(' — ').slice(1).join(' — ').trim() };
      const n = normT(t);
      const xs = [...K.values()].filter((x) => normT(x.nome).includes(n));
      return xs.length === 1 ? xs[0] : null;
    };
    const desenhar = () => {
      tbody.replaceChildren(...itens.map((x, k) => {
        const iP = h('input', { class: 'f-input', list: 'ped-obr-dl', value: x.cod ? `${x.cod} — ${x.nome || (K.get(x.cod) || {}).nome || ''}` : '', placeholder: 'Código ou nome', onchange: (ev) => { const a = resolver(ev.target.value); if (a) { x.cod = a.cod; x.nome = a.nome; } else { x.cod = ''; } desenhar(); } });
        const iQ = h('input', { class: 'f-input ped-obr-n', type: 'number', min: 0, step: 'any', value: x.qtd || '', onchange: (ev) => { x.qtd = +ev.target.value || 0; desenhar(); } });
        const auto = x.cod ? precoDe(p, M, x.cod) : null;
        const iV = h('input', { class: 'f-input ped-obr-n', type: 'number', min: 0, step: '0.01', value: x.preco ?? '', placeholder: auto != null ? fmt.n2(auto) : '—', title: 'Em branco = preço do catálogo (ou o custo do AppNext)', onchange: (ev) => { x.preco = ev.target.value === '' ? null : +ev.target.value; desenhar(); } });
        const un = x.cod && K.get(x.cod) ? String(K.get(x.cod).un || '').toLowerCase() : '';
        const v = (x.preco ?? auto ?? 0) * (x.qtd || 0);
        return h('tr', null, h('td', { class: 'l' }, iP, !x.cod ? h('small', { class: 'neg' }, x.nome ? ' não achei este produto' : '') : !K.has(x.cod) ? h('small', { class: 'warn-t' }, ' não está no catálogo nem no estoque') : null),
          h('td', null, iQ, un ? h('small', null, ' ' + un) : null), h('td', null, iV), h('td', null, fmt.brl(v)),
          h('td', null, h('button', { type: 'button', class: 'icon-btn', title: 'Tirar', onclick: () => { itens.splice(k, 1); desenhar(); } }, '×')));
      }));
      totalEl.textContent = `${fmt.int(itens.filter((x) => x.cod && x.qtd > 0).length)} produtos · ${fmt.brl(itens.reduce((s, x) => s + (x.cod ? (x.preco ?? precoDe(p, M, x.cod) ?? 0) * (x.qtd || 0) : 0), 0))}`;
    };
    const cola = h('textarea', { class: 'f-input ped-obr-cola', rows: 5, placeholder: 'Cole aqui a mensagem ou a tabela da franquia (e-mail, WhatsApp ou Excel), do jeito que vier: código, descrição, quantidade e custo. Ex.:\n75148  COLD BREW TEA MELON STRAWBERRY  4  R$ 62,40' });
    const resCola = h('div', { class: 'muted' });
    const ler = h('button', { type: 'button', class: 'btn', onclick: () => {
      const { achados, nao } = lerMensagem(cola.value, K);
      for (const a of achados) { const j = itens.find((x) => x.cod === a.cod); if (j) { j.qtd = a.qtd; if (a.preco != null) j.preco = a.preco; } else itens.push(a); }
      const novos = achados.filter((x) => x.novo).length;
      resCola.replaceChildren(`${fmt.int(achados.length)} produto(s) reconhecido(s)${novos ? ` · ${novos} não estão no catálogo nem no estoque (entram com o nome e o valor da mensagem)` : ''}.`, nao.length ? h('div', { class: 'neg' }, `Não reconheci ${nao.length} linha(s): `, h('small', null, nao.slice(0, 5).join(' · ') + (nao.length > 5 ? ' …' : '')), ' — inclua à mão.') : '');
      desenhar();
    } }, 'Ler a mensagem');
    const erro = h('span', { class: 'neg' });
    const salvar = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
      erro.textContent = '';
      const ok = itens.filter((x) => x.cod && x.qtd > 0);
      if (!ok.length) { erro.textContent = 'Coloque pelo menos um produto com quantidade.'; return; }
      salvar.disabled = true;
      try { const ob = await salvarObrig(loja, { id: o ? o.id : undefined, nome: iNome.value, ate: iAte.value, itens: ok }); fechar(); refazer(ob); }
      catch (err) { salvar.disabled = false; erro.textContent = err.message; }
    } }, 'Salvar');
    desenhar();
    const caixa = h('div', { class: 'card card-cheio fech-modal ped-obr-ed' },
      h('button', { type: 'button', class: 'icon-btn exp-fechar', title: 'Fechar (Esc)', 'aria-label': 'Fechar', onclick: fechar }, '✕'),
      h('div', { class: 'fech-modal-topo' }, h('b', null, o ? 'Editar pedido obrigatório' : 'Novo pedido obrigatório')),
      h('div', { class: 'ped-obr-cab' }, h('label', null, h('span', { class: 'f-label' }, 'Nome'), iNome), h('label', null, h('span', { class: 'f-label' }, 'Vale até'), iAte,
        h('small', { class: 'muted' }, 'Depois desta data (ou de "Já chegou") ele para de contar no pedido.'))),
      h('div', { class: 'f-label mt' }, 'Colar a mensagem da franquia (opcional)'), cola, h('div', { class: 'ped-obr-lin' }, ler, resCola),
      h('div', { class: 'f-label mt' }, 'Produtos'), dl,
      h('div', { class: 'table-wrap' }, h('table', { class: 't ped-obr-t' }, h('thead', null, h('tr', null, h('th', { class: 'l' }, 'Produto'), h('th', null, 'Quantidade'), h('th', { title: 'Em branco = preço do catálogo do Sistema de Pedidos (ou o custo do AppNext)' }, 'Valor unit.'), h('th', null, 'Total'), h('th', null, ''))), tbody)),
      h('div', { class: 'ped-obr-lin' }, h('button', { type: 'button', class: 'btn', onclick: () => { itens.push({ cod: '', nome: '', qtd: 1, preco: null }); desenhar(); const ins = tbody.querySelectorAll('input[list]'); if (ins.length) ins[ins.length - 1].focus(); } }, '＋ Produto'), totalEl),
      h('div', { class: 'ped-obr-lin mt' }, salvar, h('button', { type: 'button', class: 'btn', onclick: fechar }, 'Cancelar'), erro));
    const camada = h('div', { class: 'camada-cheia camada-obr', role: 'dialog', 'aria-modal': 'true', onclick: (ev) => { if (ev.target === camada) fechar(); } }, caixa);
    document.body.append(camada); document.body.classList.add('com-camada'); document.addEventListener('keydown', esc);
  }

  function baixarCsv(lista, loja) {
    if (!lista.length) { TS.avisar('Nada no pedido.'); return; }
    const esc = (v) => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const n = (v, d) => (v == null ? '' : v.toFixed(d).replace('.', ','));
    const linhas = [['Código', 'Produto', 'Grupo', 'Unidade', 'Múltiplo', 'Estoque', 'Pedir', 'Preço', 'Total', 'Site'].join(';'),
      ...lista.map((r) => [r.cod, r.produto, r.grpTxt || r.grupoTxt, r.it.un, r.c && r.c.mult > 1 ? n(r.c.mult, 0) : '', n(r.qtd, 3), n(r.pedir, 3), n(r.preco || 0, 2), n(r.pedir * (r.preco || 0), 2), { ok: 'disponível', sem: 'sem catálogo', indisp: 'indisponível', fora: 'fora do catálogo' }[r.site]].map(esc).join(';'))];
    const blob = new Blob(['﻿' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `pedido-sugerido-${loja}-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
})();
