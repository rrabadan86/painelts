/* Devolução ao fornecedor a partir de uma nota de entrada: escolhe os itens (danificado, não chegou ou validade curta),
   quantidades, até 3 fotos de cada danificado; o painel monta a planilha e manda por e-mail para os destinatários da loja.
   TS.devolucao.incluir(nota, { cod, qtd, obs }): o aviso de validade curta da nota (validade.js) abre este mesmo formulário
   já com o item, a quantidade e o motivo "validade curta (vence dd/mm/aaaa)" — só preenche; enviar e emitir seguem iguais. */
'use strict';
(function () {
  const { h, fmt, state } = TS;
  const api = async (metodo, rota, corpo) => {
    const r = await fetch(TS.api(rota), { method: metodo, credentials: 'same-origin', headers: metodo === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Painel': '1' }, body: corpo ? JSON.stringify(corpo) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Falha.');
    return j;
  };
  const quando = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
  const NFE_TXT = {
    na_fila: 'NF-e: o robô está gravando no AppNext…',
    ok: 'NF-e de devolução gravada no AppNext (não concluída): confira, conclua e transmita lá',
    cancelada: 'NF-e de devolução cancelada no AppNext',
    teste: 'NF-e: teste ok, tudo conferiu (nada foi salvo)',
    erro: 'NF-e de devolução não foi gravada',
    pendente: 'NF-e: ainda não pedida',
    concluida: 'NF-e de devolução CONCLUÍDA no AppNext, mas NÃO transmitida: homologue lá',
  };
  const EMAIL_TXT = { aguardando_nf: 'e-mail aguardando a NF-e de devolução ser autorizada (vai com o PDF e o XML)', enviado: 'e-mail enviado', erro: 'e-mail não foi enviado', sem_destinatarios: 'sem destinatários: e-mail não enviado', pendente: 'enviando e-mail…' };

  /** reduz a foto do celular para JPEG de até 1600 px (cabe no e-mail e na planilha) */
  function reduzir(arquivo) {
    return new Promise((ok, falha) => {
      const img = new Image();
      const leitor = new FileReader(); // data: (a política de segurança do painel não deixa abrir blob:)
      leitor.onload = () => { img.src = leitor.result; };
      leitor.onerror = () => falha(new Error('Não consegui ler a foto.'));
      img.onload = () => {
        const max = 1600, esc = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas'); cv.width = Math.round(img.width * esc); cv.height = Math.round(img.height * esc);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        let q = 0.82, d = cv.toDataURL('image/jpeg', q);
        while (d.length > 1150000 && q > 0.4) { q -= 0.1; d = cv.toDataURL('image/jpeg', q); }
        ok(d);
      };
      img.onerror = () => falha(new Error('Não consegui abrir a foto (use JPG ou PNG).'));
      leitor.readAsDataURL(arquivo);
    });
  }

  const barras = new Map(); // id da nota → { n, box, aoMudar, form } (a barra que está na tela)
  function barra(n, card, aoMudar) {
    const loja = state.loja;
    const box = h('div', { class: 'dev-barra' });
    const reg = { n, box, aoMudar, form: null };
    barras.set(String(n.id), reg);
    const bt = h('button', { type: 'button', class: 'btn' }, '↩ Devolver itens ao fornecedor');
    bt.addEventListener('click', async () => { reg.form = await formulario(n, box, loja, aoMudar); });
    box.append(bt, h('small', { class: 'muted' }, ' Itens quebrados, que não chegaram ou com validade curta: planilha com fotos por e-mail.'));
    // devoluções já feitas desta nota
    api('GET', `devolucoes?loja=${encodeURIComponent(loja)}`).then((j) => {
      const desta = j.devolucoes.filter((d) => String(d.nota.nf) === String(n.nf) && String(d.nota.id) === String(n.id));
      if (desta.length && box.isConnected) box.append(h('div', { class: 'dev-feitas' }, ...desta.map((d) => itemFeito(d, loja, aoMudar))));
    }).catch(() => null);
    return box;
  }
  function itemFeito(d, loja, aoMudar) {
    const e = d.email || {}, nf = d.nfe || { estado: 'pendente' };
    const ehCanc = nf.estado === 'cancelada' || nf.situacao === 'cancelada';
    const reenviar = h('button', { type: 'button', class: 'link-btn', title: e.estado === 'aguardando_nf' ? 'Manda já, só com a planilha e as fotos (sem a NF-e)' : 'Manda de novo (com a NF-e, se ela já estiver autorizada)' }, e.estado === 'aguardando_nf' ? 'enviar agora sem a nota' : 'reenviar e-mail');
    const pedirNfe = (simular) => async () => {
      try { const r = await api('POST', `devolucoes/${d.id}/nfe`, { loja, simular }); el.replaceWith(itemFeito(r.devolucao, loja, aoMudar)); if (aoMudar) aoMudar(); } catch (er) { alert(er.message); }
    };
    const excluir = h('button', { type: 'button', class: 'link-btn neg', disabled: nf.estado === 'na_fila' || null, title: 'Remove este registro do painel (para devoluções de teste ou já canceladas no AppNext)' }, 'excluir devolução');
    excluir.addEventListener('click', async () => {
      if (!confirm(`Excluir este registro de devolução de ${quando(d.em)} do painel?\n\nA etiqueta "↩ devolução" sai da nota e os itens ficam livres novamente. (Se houver rascunho aberto no AppNext, cancele lá também.)`)) return;
      excluir.disabled = true;
      try {
        await api('DELETE', `devolucoes/${d.id}?loja=${encodeURIComponent(loja)}`);
        const pai = el.parentElement;
        el.remove();
        if (pai && !pai.children.length) pai.remove();
        if (aoMudar) aoMudar();
      } catch (er) { alert(er.message); excluir.disabled = false; }
    });
    // rascunho gravado sem concluir (versões antigas): o AppNext não deixa concluir, só cancelar (dono, 29/11/2026)
    const rascunho = nf.estado === 'ok' && !nf.emitida && !nf.chave && !ehCanc;
    const podePedir = nf.estado === 'erro' || nf.estado === 'teste' || nf.estado === 'pendente' || ehCanc || rascunho;
    const nfeTxt = ehCanc ? NFE_TXT.cancelada : rascunho ? 'Rascunho no AppNext (Nº 0): o AppNext não deixa concluir. Cancele lá (Estoque → Saída de Produtos) e clique em “Emitir NF-e” aqui' : nf.chave ? `NF-e de devolução nº ${nf.numero ?? '—'} autorizada`
      : nf.emitida ? `NF-e de devolução nº ${nf.emitida.numero ?? '—'} autorizada pela SEFAZ (o e-mail sai quando o XML chegar ao painel)`
      : nf.estado === 'na_fila' && nf.emitir ? 'NF-e: o robô está emitindo (concluir e transmitir)…'
      : nf.estado === 'teste' && nf.total != null ? `NF-e: teste ok, total no AppNext ${fmt.brl(nf.total)} (nada foi salvo)` : (NFE_TXT[nf.estado] || nf.estado);
    // emitir direto: depois de um teste que deu certo há menos de 2 horas
    // emitir direto (decisão do dono, 30/11/2026; NFE-DEV-02): sem teste obrigatório — a pessoa confirma os itens e o valor dos
    // produtos pela nota de entrada, e o robô só conclui se o AppNext der o mesmo valor
    const testeVale = nf.estado === 'teste' && nf.total != null && Date.now() - Date.parse(nf.fim || nf.em) < 2 * 3600e3;
    const vuOk = d.itens.every((i) => i.vu != null);
    const esperado = vuOk ? Math.round(d.itens.reduce((t, i) => t + (+i.qtd || 0) * +i.vu, 0) * 100) / 100 : null;
    const podeEmitir = podePedir && (testeVale || esperado != null);
    const emitirNfe = async () => {
      const linhas = d.itens.map((i) => `• ${i.cod} · ${i.nome} · ${i.qtd} ${i.un || 'un'}${i.vu != null ? ' × ' + fmt.brl(i.vu) : ''}`).join('\n');
      const valor = testeVale ? `Total calculado pelo AppNext no teste: ${fmt.brl(nf.total)}` : `Valor dos produtos pela nota de entrada: ${fmt.brl(esperado)}`;
      if (!confirm(`EMITIR a NF-e de devolução no AppNext?\n\nNF de entrada ${d.nota.nf} · ${d.nota.fornecedor || ''}\n${linhas}\n\n${valor}\n\nO robô monta a devolução, confere item a item e o valor${testeVale ? ' (o total tem de ser o mesmo do teste)' : ' (o AppNext tem de dar o mesmo valor dos produtos)'}, e só então CONCLUI e HOMOLOGA (transmite à SEFAZ): a nota sai com número. Se algo não bater, para sem salvar nada. Depois de autorizada, a nota só pode ser cancelada em até 24 horas. O e-mail à franquia sai sozinho com a planilha, as fotos e a NF-e (PDF e XML).`)) return;
      try { const r = await api('POST', `devolucoes/${d.id}/nfe`, { loja, emitir: true }); el.replaceWith(itemFeito(r.devolucao, loja, aoMudar)); if (aoMudar) aoMudar(); } catch (er) { alert(er.message); }
    };
    const el = h('div', { class: 'dev-feita' },
      h('div', { class: 'dev-feita-cab' },
        h('span', null, h('b', null, `Devolução de ${quando(d.em)}`), h('small', { class: 'muted' }, ` por ${d.por} · ${d.itens.length} ${d.itens.length === 1 ? 'item' : 'itens'} · `),
          h('a', { href: TS.api(`devolucoes/${d.id}/planilha?loja=${encodeURIComponent(loja)}`) }, 'planilha')),
        excluir),
      h('div', null, h('span', { class: 'dev-st ' + (e.estado === 'enviado' ? 'ok' : e.estado === 'aguardando_nf' ? 'fila' : 'erro') }, (e.estado === 'enviado' && e.comNota ? 'e-mail enviado com a NF-e' : EMAIL_TXT[e.estado] || e.estado) + (e.estado === 'enviado' && e.em ? ` em ${quando(e.em)}` : ''),
        // para quem foi (DEV-EMAIL-LOG-01): o ⓘ mostra os destinatários e se foi com a NF-e
        e.estado === 'enviado' && Array.isArray(e.para) && e.para.length ? TS.dica(`Enviado em ${quando(e.em)} para: ${e.para.join(', ')}. ${e.comNota ? 'Com a planilha, as fotos e o PDF e o XML da NF-e.' : 'Com a planilha e as fotos (sem a NF-e).'} O envio também fica no Histórico de alterações.`) : null), e.erro ? h('small', { class: 'neg' }, ' ' + e.erro) : null, ' ', reenviar),
      h('div', { class: 'dev-nfe-linha' },
        h('span', { class: 'dev-st ' + (ehCanc ? 'canc' : nf.estado === 'ok' || nf.estado === 'teste' ? 'ok' : nf.estado === 'erro' || nf.estado === 'concluida' ? 'erro' : 'fila') }, (nf.estado === 'na_fila' ? '⏳ ' : '') + nfeTxt),
        podeEmitir ? h('button', { type: 'button', class: 'btn primary dev-emitir', onclick: emitirNfe, title: 'O robô monta, confere item a item e o valor, conclui e transmite à SEFAZ: a nota sai com número e o e-mail à franquia vai sozinho' }, 'Emitir NF-e') : null,
        nf.chave ? h('button', { type: 'button', class: 'btn prc-ver dev-ver-nfe', onclick: () => TS.abrirNFe && TS.abrirNFe(nf.chave, loja, { sobrepor: true }) }, `↪ NF-e de saída nº ${nf.numero ?? '—'}${ehCanc ? ' (cancelada)' : ''} · ver detalhes`) : null,
        nf.cfop ? h('small', { class: 'muted' }, ` · CFOP ${nf.cfop}`) : null, nf.erro ? h('small', { class: 'neg' }, ' ' + nf.erro) : null,
        podePedir ? h('span', null, ' ', h('button', { type: 'button', class: 'link-btn', onclick: pedirNfe(true), title: 'Opcional: o robô preenche e confere sem salvar nada e mostra o total do AppNext (com impostos) antes de emitir.' }, nf.estado === 'teste' ? 'testar de novo' : 'só testar (opcional)')) : null),
      nf.estado === 'na_fila' && nf.robo && nf.robo.aoVivo ? h('pre', { class: 'inv-log' }, nf.robo.aoVivo.slice(-8).join('\n')) : null,
      (nf.estado === 'erro' || nf.estado === 'concluida') && nf.log && nf.log.length ? h('details', null, h('summary', null, 'log do robô'), h('pre', { class: 'inv-log' }, nf.log.join('\n'))) : null);
    reenviar.addEventListener('click', async () => { if (e.estado === 'aguardando_nf' && !confirm('Mandar o e-mail agora, SEM a NF-e de devolução (só a planilha e as fotos)?')) return; reenviar.disabled = true; try { const r = await api('POST', `devolucoes/${d.id}/reenviar`, { loja }); el.replaceWith(itemFeito(r.devolucao, loja, aoMudar)); if (aoMudar) aoMudar(); } catch (er) { alert(er.message); reenviar.disabled = false; } });
    if (nf.estado === 'na_fila') setTimeout(async () => {
      if (!el.isConnected) return;
      try { const j = await api('GET', `devolucoes?loja=${encodeURIComponent(loja)}`); const n = j.devolucoes.find((x) => x.id === d.id); if (n && el.isConnected) { el.replaceWith(itemFeito(n, loja, aoMudar)); if (n.nfe && n.nfe.estado !== 'na_fila' && aoMudar) aoMudar(); } } catch { /* tenta de novo */ }
    }, 4000);
    return el;
  }

  async function formulario(n, box, loja, aoMudar) {
    let dest = [];
    try { dest = (await api('GET', `devolucoes?loja=${encodeURIComponent(loja)}`)).destinatarios; } catch { /* segue */ }
    const sel = new Map(); // cod → { dan, fal, val, obs, obsVal, fotos: [dataUrl] }
    const marcar = new Map(); // cod → função que marca o item com a validade curta (TS.devolucao.incluir)
    const lista = h('div', { class: 'dev-itens' });
    const resumo = h('div', { class: 'muted' });
    const pintarResumo = () => { const v = [...sel.values()]; const d = v.filter((x) => x.dan > 0).length, f = v.filter((x) => x.fal > 0).length, c = v.filter((x) => x.val > 0).length; resumo.textContent = sel.size ? `${sel.size} ${sel.size === 1 ? 'produto escolhido' : 'produtos escolhidos'} · ${d} com danificados · ${f} com faltas${c ? ` · ${c} com validade curta` : ''}` : 'Marque os itens a devolver.'; };
    const busca = h('input', { class: 'f-input', placeholder: 'Filtrar produto da nota…' });
    const linhas = n.itens.map((i) => {
      const cb = h('input', { type: 'checkbox' });
      const det = h('div', { class: 'dev-det', hidden: true });
      const el = h('div', { class: 'dev-item' }, h('label', { class: 'dev-item-top' }, cb, h('span', null, h('b', null, i.nome), h('small', { class: 'muted' }, ` cód. ${i.cod} · na nota: ${fmt.n2(i.qtd).replace(/,00$/, '')} ${String(i.un || 'un').toLowerCase()}`))), det);
      el.dataset.busca = (i.nome + ' ' + i.cod).toLowerCase();
      const pintarDet = () => {
        const x = sel.get(i.cod);
        if (!x) { det.hidden = true; det.replaceChildren(); return; }
        det.hidden = false;
        // o mesmo produto pode ter parte danificada e parte que não chegou (ex.: pediu 6: 2 quebrados e 4 faltaram)
        const num = (k) => { const el = h('input', { class: 'f-input dev-num dev-' + k, type: 'number', min: 0, max: i.qtd, step: 'any', value: x[k] || '', placeholder: '0' }); el.addEventListener('input', () => { x[k] = Number(el.value) || 0; danBox.hidden = !(x.dan > 0); valBox.hidden = !(x.val > 0); pintarResumo(); }); return el; };
        // validade curta (vem do aviso da nota): o motivo vai na planilha e no e-mail, sem foto
        const obsVal = h('input', { class: 'f-input dev-obs-val', placeholder: 'Motivo (ex.: validade curta, vence 10/03/2027)', value: x.obsVal, maxlength: 200, 'aria-label': `Motivo da validade curta de ${i.nome}` });
        obsVal.addEventListener('input', () => { x.obsVal = obsVal.value; });
        const valBox = h('div', { class: 'dev-det', style: { margin: 0 }, hidden: !(x.val > 0) }, obsVal);
        const obs = h('input', { class: 'f-input', placeholder: 'O que aconteceu com os danificados? (ex.: caixa amassada, vencido)', value: x.obs, maxlength: 200 });
        obs.addEventListener('input', () => { x.obs = obs.value; });
        // DEV-FOTO-01 (S25 do dono, 30/11/2026): o seletor de várias fotos do Android novo só mostra a galeria; a câmera abre
        // por um campo próprio com `capture` (uma foto por vez). No computador os dois abrem o seletor de arquivos.
        const cheio = x.fotos.length >= 3;
        const arq = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
        const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
        const btCam = h('button', { type: 'button', class: 'btn dev-bt-cam', disabled: cheio || null }, `📷 Tirar foto (${x.fotos.length}/3)`);
        const btFoto = h('button', { type: 'button', class: 'btn dev-bt-gal', disabled: cheio || null }, '🖼 Da galeria');
        btCam.addEventListener('click', () => cam.click());
        btFoto.addEventListener('click', () => arq.click());
        const juntar = async (campo) => {
          for (const f of [...campo.files].slice(0, 3 - x.fotos.length)) { try { x.fotos.push(await reduzir(f)); } catch (e) { alert(e.message); } }
          campo.value = '';
          pintarDet();
        };
        arq.addEventListener('change', () => juntar(arq));
        cam.addEventListener('change', () => juntar(cam));
        const fotos = h('div', { class: 'dev-fotos' }, ...x.fotos.map((f, k) => h('div', { class: 'dev-foto' }, h('img', { src: f, alt: `Foto ${k + 1}` }),
          h('button', { type: 'button', class: 'dev-foto-x', title: 'Tirar a foto', onclick: () => { x.fotos.splice(k, 1); pintarDet(); } }, '✕'))));
        const danBox = h('div', { class: 'dev-det', style: { margin: 0 }, hidden: !(x.dan > 0) }, obs, h('div', { class: 'dev-linha' }, btCam, btFoto, cam, arq, h('small', { class: 'muted' }, 'fotos dos danificados: até 3 · pelo menos 1')), fotos);
        det.replaceChildren(h('div', { class: 'dev-linha' }, h('label', null, 'Danificados ', num('dan')), h('label', null, 'Não chegaram ', num('fal')),
          h('label', { title: 'Chegou com validade menor que o prazo mínimo (chá a granel: 6 meses; envasados e alimentação: 30 dias da chegada).' }, 'Validade curta ', num('val')),
          h('small', { class: 'muted' }, `de ${fmt.n2(i.qtd).replace(/,00$/, '')} na nota`)), danBox, valBox);
      };
      cb.addEventListener('change', () => { if (cb.checked) sel.set(i.cod, { dan: 0, fal: 0, val: 0, obs: '', obsVal: '', fotos: [] }); else sel.delete(i.cod); pintarDet(); pintarResumo(); });
      // validade curta de uma parte da linha: soma a quantidade e junta o motivo (cada parte uma vez)
      marcar.set(String(i.cod), (pre) => {
        if (!sel.has(i.cod)) { cb.checked = true; sel.set(i.cod, { dan: 0, fal: 0, val: 0, obs: '', obsVal: '', fotos: [], partes: new Set() }); }
        const x = sel.get(i.cod);
        x.partes = x.partes || new Set();
        const k = `${pre.qtd}|${pre.obs}`;
        if (!x.partes.has(k)) { x.partes.add(k); x.val = Math.min(i.qtd, (x.val || 0) + (Number(pre.qtd) || 0)); x.obsVal = [x.obsVal, pre.obs].filter(Boolean).join('; ').slice(0, 200); }
        pintarDet(); pintarResumo();
        el.scrollIntoView({ block: 'nearest' });
        return true;
      });
      return el;
    });
    busca.addEventListener('input', () => { const q = busca.value.toLowerCase().trim(); linhas.forEach((el) => { el.hidden = !!q && !el.dataset.busca.includes(q); }); });
    lista.append(...linhas);
    pintarResumo();
    // destinatários e assunto: Configurações → Integrações
    const obsGeral = h('textarea', { class: 'f-input', rows: 2, maxlength: 400, placeholder: 'Observação geral (opcional)' });
    const msg = h('div', { class: 'muted' });
    const enviar = h('button', { type: 'button', class: 'btn primary' }, 'Enviar devolução');
    enviar.addEventListener('click', async () => {
      msg.className = 'neg';
      if (!sel.size) { msg.textContent = 'Marque pelo menos um item.'; return; }
      for (const [cod, x] of sel) {
        const it = n.itens.find((i) => i.cod === cod);
        if (!(x.dan + x.fal + x.val > 0)) { msg.textContent = `Informe quantos de ${it.nome} vieram danificados, não chegaram ou com validade curta.`; return; }
        if (x.dan + x.fal + x.val > it.qtd) { msg.textContent = `${it.nome}: ${x.dan + x.fal + x.val} passa da quantidade da nota (${it.qtd}).`; return; }
        if (x.dan > 0 && !x.fotos.length) { msg.textContent = `Anexe pelo menos 1 foto dos danificados de ${it.nome}.`; return; }
      }
      if (!dest.length && !confirm('Não há destinatários salvos: a devolução fica registrada, mas o e-mail não vai. Continuar?')) return;
      if (dest.length && !confirm(`Enviar a devolução de ${sel.size} ${sel.size === 1 ? 'item' : 'itens'} da NF ${n.nf} por e-mail para:\n${dest.join('\n')}`)) return;
      enviar.disabled = true; msg.className = 'muted'; msg.textContent = 'Montando a planilha e enviando…';
      try {
        const r = await api('POST', 'devolucoes', { loja, notaId: n.id, nf: n.nf, obs: obsGeral.value, itens: [...sel].map(([cod, x]) => ({ cod, qtdDanificado: x.dan, qtdFaltou: x.fal, qtdValidade: x.val, obs: x.obs, obsValidade: x.obsVal, fotos: x.dan > 0 ? x.fotos : [] })) });
        box.replaceChildren(h('div', { class: 'notice' }, h('b', null, 'Devolução registrada.')), h('div', { class: 'dev-feitas' }, itemFeito(r.devolucao, loja, aoMudar)));
        if (aoMudar) aoMudar();
      } catch (e) { msg.className = 'neg'; msg.textContent = e.message; enviar.disabled = false; }
    });
    box.replaceChildren(h('div', { class: 'card dev-form' },
      h('div', { class: 'card-title' }, `Devolver itens da NF ${n.nf}`),
      h('div', { class: 'card-sub' }, 'Marque os itens e diga quantos vieram danificados, quantos não chegaram e quantos chegaram com validade curta (pode ser mais de um no mesmo item). Danificados precisam de foto (até 3).'),
      busca, lista, resumo, obsGeral,
      h('div', { class: 'dev-dest' }, h('small', null, h('b', null, 'O e-mail vai para: '), dest.length ? dest.join(', ') : h('span', { class: 'neg' }, 'ninguém ainda'), ' · ', h('a', { href: '#config' }, 'editar em Configurações → Integrações'))),
      h('div', { class: 'cfg-acoes' }, enviar, h('button', { type: 'button', class: 'btn', onclick: () => box.replaceWith(barra(n, null, aoMudar)) }, 'Cancelar'), msg)));
    return { incluir: (pre) => { const f = marcar.get(String(pre.cod)); return f ? f(pre) : false; }, box };
  }
  /**
   * Aviso de validade curta → "Incluir na devolução": abre (ou completa) o formulário da devolução desta nota com o item,
   * a quantidade da parte e o motivo. Só preenche o rascunho; quem envia e emite a NF-e segue o fluxo de sempre.
   * → true quando achou o formulário da nota na tela.
   */
  async function incluir(n, pre) {
    const reg = barras.get(String(n.id));
    if (!reg || !reg.box.isConnected) return false;
    if (!reg.form || !reg.form.box.isConnected || !reg.box.querySelector('.dev-form')) reg.form = await formulario(reg.n, reg.box, state.loja, reg.aoMudar);
    const ok = reg.form.incluir(pre);
    const f = reg.box.querySelector('.dev-form');
    if (f) { f.scrollIntoView({ block: 'start', behavior: 'smooth' }); const v = f.querySelector('.dev-val'); if (v) v.focus({ preventScroll: true }); }
    return ok;
  }
  TS.devolucao = { barra, incluir };
})();
