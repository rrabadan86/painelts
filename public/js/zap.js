/* Robô do WhatsApp das campanhas: cartão em Configurações → loja → Mensagens (conectar, ligar/pausar, ritmo, horário,
 * máximo por dia), faixa de situação na tela Campanhas, a opção "Enviar pelo robô" de cada campanha e o aviso do Início.
 * Quem decide o que envia é o servidor (src/zapfila.js): aqui é só mostrar e pedir. Na apresentação tudo é simulado. */
(function () {
  const { h, fmt, state } = TS;
  const DIAS = [[1, 'seg'], [2, 'ter'], [3, 'qua'], [4, 'qui'], [5, 'sex'], [6, 'sáb'], [0, 'dom']];
  const RISCO = 'O WhatsApp pode bloquear o número da loja quando percebe envio automático. Intervalo maior entre as mensagens e máximo por dia menor são mais seguros.';

  async function api(met, caminho, corpo) {
    let r;
    try {
      r = await fetch(TS.api('zap/' + caminho), { method: met, credentials: 'same-origin', headers: { 'X-Painel': '1', ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
    } catch (e) { throw new Error(TS.erroDeRede && TS.erroDeRede(e) ? 'Sem conexão com o painel agora. Tente de novo em instantes.' : 'Não deu certo. Tente de novo.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Não deu certo. Tente de novo.');
    return j;
  }
  const qs = (loja) => 'loja=' + encodeURIComponent(loja);
  const hhmm = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }); // horário de Brasília, como o robô
  // quem cuida do robô: admin, e franqueado e gerente com Clientes liberados pelo admin (ZAP-PERM-01; o servidor confere)
  const gestor = () => !!(TS.eu && TS.eu.perfil !== 'vendedor' && !(TS.eu.pode && TS.eu.pode.robo === false));

  /** etiqueta da conexão com o WhatsApp: [classe, texto] */
  function sitConexao(s) {
    const c = s.conexao || {};
    return ({
      conectado: ['ok', `WhatsApp conectado${c.numeroFim ? ' · número final ' + c.numeroFim : ''}`],
      qr: ['warn', 'Esperando ler o QR'], codigo: ['warn', 'Esperando digitar o código'], iniciando: ['cinza', 'Iniciando…'],
      caiu: ['erro', 'A conexão com o WhatsApp caiu'], desligado: ['cinza', 'WhatsApp não conectado'],
      indisponivel: ['erro', 'Robô fora do ar'], sem_servico: ['cinza', 'Robô não instalado'],
    })[c.estado] || ['cinza', 'WhatsApp não conectado'];
  }
  /** etiqueta do robô: [classe, texto] */
  function sitRobo(s) {
    if (s.pausa && s.pausa.auto) return ['erro', 'Pausou sozinho'];
    if (s.pausa) return ['warn', 'Pausado'];
    return s.ligado ? ['ok', 'Ligado'] : ['cinza', 'Desligado'];
  }
  /** "amanhã", "segunda (24/11)"… para a volta do robô */
  function dataCurta(d) {
    const iso = (x) => x.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const amanha = iso(new Date(Date.now() + 864e5));
    if (iso(d) === amanha) return 'amanhã';
    return `${d.toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'America/Sao_Paulo' }).replace('-feira', '')} (${fmt.date(iso(d)).slice(0, 5)})`;
  }
  /** "Hoje: 12 de 30 · próxima mensagem por volta de 10:42" e, quando está parado, o motivo */
  function linhaHoje(s) {
    return [`Hoje: ${fmt.int(s.hoje.n)} de ${fmt.int(s.hoje.teto)} ${s.hoje.teto === 1 ? 'mensagem' : 'mensagens'}`, proximaTxt(s)].filter(Boolean).join(' · ');
  }
  /** quando sai a próxima (ou quando o robô volta), sem o "Hoje: N de M" */
  function proximaTxt(s) {
    const partes = [];
    const andando = s.ligado && !s.pausa && s.conexao.estado === 'conectado';
    if (andando && s.proximoEm && (!s.motivo || s.motivo.cod === 'ritmo')) {
      // a próxima "por volta de" pode cair depois do fim do horário (ou num dia sem envio): aí diz quando volta de verdade
      const est = s.cfg ? estimar({ pend: 1, limite: 0, cfg: s.cfg, agora: Date.parse(s.proximoEm), agenda: s.agenda }) : null;
      const temAgenda = !!(s.agenda && s.agenda.length), hoje = temAgenda ? s.agenda[0] : null;
      const porque = temAgenda && !hoje ? ' (hoje não é dia de envio)' : ` (o horário acaba às ${hoje ? hoje.as : s.cfg.as})`;
      if (est && !est.agoraNoHorario && est.primeira) partes.push(`hoje não sai mais nenhuma${porque} · volta ${dataCurta(est.primeira)} às ${hhmm(est.primeira.toISOString())}`);
      else partes.push(`próxima mensagem por volta de ${hhmm(s.proximoEm)}`);
    }
    else if (andando && !s.motivo) partes.push('próxima mensagem em instantes');
    return partes.join(' · ');
  }
  function motivoParado(s) {
    if (s.pausa && s.pausa.auto) return `Pausou sozinho${s.pausa.em ? ' às ' + hhmm(s.pausa.em) : ''}: ${s.pausa.motivo || 'falhas seguidas ao enviar'}. Confira o WhatsApp da loja antes de ligar de novo.`;
    if (s.pausa) return `Pausado${s.pausa.por ? ' por ' + s.pausa.por : ''}${s.pausa.em ? ' às ' + hhmm(s.pausa.em) : ''}. Nada é enviado até alguém ligar de novo.`;
    if (!s.motivo || s.motivo.cod === 'ritmo') return null;
    return s.motivo.texto;
  }
  const etiqueta = ([cls, txt]) => h('span', { class: 'badge ' + cls }, txt);

  // ---------- Configurações → loja → Mensagens: cartão "Robô do WhatsApp" ----------
  TS.blocoZap = function (lojaId) {
    const sec = h('section', { class: 'cfg-bloco cfg-form zap-cfg' });
    const tit = () => h('h3', null, '🤖 Robô do WhatsApp');
    let s = null, msg = null, timer = null, editando = false;
    const carregar = async () => {
      try { s = await api('GET', 'situacao?' + qs(lojaId)); } catch (e) { if (!s) { sec.replaceChildren(tit(), h('div', { class: 'notice err' }, e.message)); return; } }
      if (sec.isConnected || !sec.parentNode) pintar();
    };
    // enquanto espera o QR/código (ou a conexão subir), confere de novo sozinho
    const agendar = () => {
      clearTimeout(timer);
      if (!s || TS.demo || !['qr', 'codigo', 'iniciando'].includes(s.conexao.estado)) return;
      timer = setTimeout(() => { if (sec.isConnected && !editando) carregar(); else if (sec.isConnected) agendar(); }, 5000);
    };
    const fazer = (bt, fn, okMsg) => async () => {
      bt.disabled = true; msg = null;
      try { s = await fn(); msg = okMsg ? ['ok', TS.demo ? TS.DEMO_AVISO : okMsg] : null; } catch (e) { msg = ['err', e.message]; }
      pintar();
    };
    function pintar() {
      const m = msg; msg = null; editando = false;
      const intro = h('p', { class: 'muted' }, 'Envia sozinho, pelo WhatsApp da loja, as mensagens das campanhas marcadas com "Enviar pelo robô" (Clientes → Campanhas). Uma mensagem por vez, só no horário e no ritmo escolhidos aqui; quem pediu para não receber ou já recebeu mensagem há pouco tempo fica de fora.');
      const risco = h('div', { class: 'notice warn zap-risco' }, h('b', null, '⚠️ Risco: '), RISCO);
      const partes = [tit(), intro, risco, m ? h('div', { class: 'notice ' + m[0] }, m[1]) : null];
      if (!s.servico) {
        partes.push(h('div', { class: 'notice' }, 'O robô do WhatsApp ainda não está instalado neste servidor: nada é enviado sozinho. As campanhas continuam com o envio manual (um clique por mensagem). O ritmo e o horário abaixo já podem ficar salvos.'));
      } else {
        // --- conexão
        const c = s.conexao;
        const btQr = h('button', { type: 'button', class: 'btn' }, 'Conectar com QR');
        btQr.addEventListener('click', fazer(btQr, () => api('POST', 'conectar', { loja: lojaId })));
        const btCod = h('button', { type: 'button', class: 'btn' }, 'Conectar com código');
        btCod.addEventListener('click', async () => {
          const n = await TS.perguntar('Conectar com código', { texto: 'Digite o número do WhatsApp da loja, com DDD. O painel mostra um código para digitar no celular da loja (WhatsApp → Aparelhos conectados → Conectar com número).', rotulo: 'Número do WhatsApp da loja', dica: '62 99999-8888', obrigatorio: true, falta: 'Digite o número com DDD.', ok: 'Pedir o código', max: 20 });
          if (n == null) return;
          fazer(btCod, () => api('POST', 'conectar', { loja: lojaId, numero: n }))();
        });
        const btSair = h('button', { type: 'button', class: 'btn ghost-danger' }, 'Desconectar');
        btSair.addEventListener('click', () => { if (!confirm('Desconectar o WhatsApp da loja do robô?\n\nO robô para de enviar e sai do WhatsApp. Para voltar é preciso conectar de novo.')) return; fazer(btSair, () => api('POST', 'desconectar', { loja: lojaId }), 'WhatsApp desconectado.')(); });
        const conectado = c.estado === 'conectado';
        partes.push(h('div', { class: 'zap-linha' }, h('b', null, 'Conexão'), TS.dica('O robô usa o WhatsApp que a loja já tem, como um "aparelho conectado" (igual ao WhatsApp Web). O painel mostra só os 4 últimos dígitos do número.'), etiqueta(sitConexao(s)),
          h('span', { class: 'zap-bts' }, ...(conectado || ['qr', 'codigo', 'iniciando'].includes(c.estado) ? [btSair] : [btQr, btCod]))));
        if (c.erro && !conectado) partes.push(h('small', { class: 'neg' }, c.erro));
        if (c.estado === 'qr') partes.push(h('div', { class: 'zap-qr' }, c.qr ? h('img', { src: c.qr, alt: 'QR para conectar o WhatsApp da loja', width: 220, height: 220 }) : h('div', { class: 'muted' }, 'Gerando o QR…'),
          h('div', null, h('b', null, 'No celular da loja:'), h('ol', { class: 'cfg-passos' }, h('li', null, 'Abra o WhatsApp.'), h('li', null, 'Toque em Aparelhos conectados → Conectar um aparelho.'), h('li', null, 'Aponte a câmera para este QR.')), h('small', { class: 'muted' }, 'O QR muda a cada minuto: esta tela atualiza sozinha.'))));
        if (c.estado === 'codigo') partes.push(h('div', { class: 'zap-qr' }, h('div', { class: 'zap-codigo' }, c.codigo || '…'),
          h('div', null, h('b', null, 'No celular da loja:'), h('ol', { class: 'cfg-passos' }, h('li', null, 'Abra o WhatsApp.'), h('li', null, 'Toque em Aparelhos conectados → Conectar um aparelho → Conectar com número de telefone.'), h('li', null, 'Digite este código.')))));
        // --- ligar / pausar
        const btLigar = h('button', { type: 'button', class: 'btn primary' }, s.pausa ? 'Ligar de novo' : 'Ligar o robô');
        btLigar.addEventListener('click', fazer(btLigar, () => api('POST', 'ligar', { loja: lojaId }), 'Robô ligado.'));
        const btPausar = h('button', { type: 'button', class: 'btn' }, 'Pausar');
        btPausar.addEventListener('click', fazer(btPausar, () => api('POST', 'pausar', { loja: lojaId }), 'Robô pausado: nada é enviado até ligar de novo.'));
        const mot = motivoParado(s);
        partes.push(h('div', { class: 'zap-linha' }, h('b', null, 'Robô'), TS.dica('Ligado: envia as mensagens das campanhas marcadas, uma por vez. Pausado: não envia nada até alguém ligar de novo. Ele pausa sozinho depois de algumas falhas seguidas (abaixo).'), etiqueta(sitRobo(s)),
          h('span', { class: 'zap-bts' }, s.ligado && !s.pausa ? btPausar : btLigar)),
          h('div', { class: 'zap-hoje' }, linhaHoje(s), s.fila ? h('small', { class: 'muted' }, ` · ${fmt.int(s.fila.pendentes)} ${s.fila.pendentes === 1 ? 'pendente' : 'pendentes'} em ${fmt.int(s.fila.campanhas)} ${s.fila.campanhas === 1 ? 'campanha' : 'campanhas'} do robô`) : null),
          mot ? h('small', { class: s.pausa && s.pausa.auto ? 'neg' : 'muted' }, mot) : null);
      }
      // --- configuração
      const g = s.cfg;
      const sujar = (el) => { el.addEventListener('focus', () => { editando = true; }); return el; };
      const num = (v, min, max, larg) => sujar(h('input', { class: 'f-input zap-num', type: 'number', min, max, step: 1, value: v, inputmode: 'numeric', style: { width: larg || '84px' } }));
      const min = num(g.min, 60, 7200), max = num(g.max, 60, 7200);
      const das = sujar(h('input', { class: 'f-input zap-hora', type: 'time', value: g.das })), as = sujar(h('input', { class: 'f-input zap-hora', type: 'time', value: g.as }));
      const teto = num(g.teto, 1, 200, '72px'), falhas = num(g.falhas, 1, 10, '64px');
      const espera = num(g.esperaConversa != null ? g.esperaConversa : 3, 0, 30, '64px');
      espera.classList.add('zap-espera');
      const atualiza = num(g.atualizaSeg != null ? g.atualizaSeg : 4, 3, 60, '64px');
      atualiza.classList.add('zap-atualiza');
      const bloco = num(g.bloco != null ? g.bloco : 5, 1, 50, '64px');
      bloco.classList.add('zap-bloco');
      const dias = new Set(g.dias);
      const cxDias = h('fieldset', { class: 'zap-dias' }, h('legend', null, 'Dias de envio ', TS.dica('O robô só envia nos dias marcados. Padrão: de segunda a sábado.')),
        ...DIAS.map(([d, t]) => { const cb = sujar(h('input', { type: 'checkbox', checked: dias.has(d) || null })); cb.addEventListener('change', () => { cb.checked ? dias.add(d) : dias.delete(d); }); return h('label', { class: 'zap-dia' }, cb, h('span', null, t)); }));
      // horário de envio (decisão do dono): igual ao funcionamento da loja (padrão) ou um horário próprio
      const hl = s.horarioLoja; // { seg: { abre, fecha } | null, … } ou null (a loja não tem o horário cadastrado)
      const rLoja = sujar(h('input', { type: 'radio', name: 'zap-horario-' + lojaId, value: 'loja', checked: g.horario !== 'proprio' || null }));
      const rProprio = sujar(h('input', { type: 'radio', name: 'zap-horario-' + lojaId, value: 'proprio', checked: g.horario === 'proprio' || null }));
      const ehAdm = TS.eu && ['admin', 'franqueado'].includes(TS.eu.perfil);
      const NOMES_D = [['seg', 'seg'], ['ter', 'ter'], ['qua', 'qua'], ['qui', 'qui'], ['sex', 'sex'], ['sab', 'sáb'], ['dom', 'dom']];
      const tabelaLoja = hl ? h('table', { class: 'zap-tab-hora' }, h('tbody', null, ...NOMES_D.map(([k, t]) => h('tr', null, h('th', { scope: 'row' }, t), h('td', null, !hl[k] ? 'fechada' : hl[k].envia ? `${hl[k].envia.das} às ${hl[k].envia.as}` : 'sem envio'), h('td', { class: 'muted' }, hl[k] ? `loja ${hl[k].abre}–${hl[k].fecha}` : '')))))
        : h('p', { class: 'warn-t' }, '⚠ A loja ainda não tem o horário de funcionamento cadastrado: enquanto isso, o robô usa o horário próprio abaixo. Cadastre em Configurações → Loja e equipe.');
      const ondeMuda = hl ? h('small', { class: 'muted' }, 'Envia de 30 min antes de abrir até 30 min antes de fechar ', TS.dica('Pelo horário da loja (decisão do dono), o robô começa 30 minutos antes de a loja abrir e para 30 minutos antes do fechamento: a resposta do cliente chega com a loja aberta ou abrindo. Dia em que a loja abre por menos de 30 minutos fica sem envio.'), ' · feriado com horário especial ou loja fechada também vale. ', ehAdm ? h('a', { href: '#config' }, 'Mudar em Configurações → Loja e equipe ›') : 'O horário da loja é mudado em Configurações → Loja e equipe (administrador ou franqueado).') : null;
      const blocoLoja = h('div', { class: 'zap-hora-loja' }, tabelaLoja, ondeMuda);
      const blocoProprio = h('div', { class: 'zap-hora-proprio' });
      const usarLoja = () => rLoja.checked && !!hl;
      const mostrar = () => { blocoLoja.hidden = !rLoja.checked; blocoProprio.hidden = usarLoja(); };
      rLoja.addEventListener('change', mostrar); rProprio.addEventListener('change', mostrar);
      const escolhaHora = h('fieldset', { class: 'zap-horario' },
        h('legend', null, 'Horário de envio ', TS.dica('Igual ao funcionamento da loja (padrão): o robô envia de cada dia o horário em que a loja está aberta — cada dia da semana com o seu horário, e nada nos dias em que a loja fecha (inclusive feriado marcado como fechado e o padrão de feriados da loja). Horário próprio: um horário só e os dias escolhidos aqui. Nos dois, em 25/12, 01/01 e 01/05 o robô não envia, a não ser que a data tenha um horário na tela Feriados.')),
        h('label', { class: 'cfg-check-l' }, rLoja, h('span', null, 'Igual ao funcionamento da loja')),
        h('label', { class: 'cfg-check-l' }, rProprio, h('span', null, 'Horário próprio')));
      const avisoRitmo = h('small', { class: 'warn-t zap-aviso', role: 'status', hidden: true });
      const conferirRitmo = () => {
        const v = +min.value;
        avisoRitmo.hidden = !(v >= 60 && v < 300);
        avisoRitmo.textContent = '⚠ Menos de 300 segundos (5 minutos) entre as mensagens aumenta muito o risco de bloqueio do número.';
      };
      TS.aoConfirmar(min, conferirRitmo); conferirRitmo();
      const btSalvar = h('button', { type: 'button', class: 'btn primary' }, 'Salvar');
      btSalvar.addEventListener('click', fazer(btSalvar, () => api('PUT', 'config', { loja: lojaId, horario: rProprio.checked ? 'proprio' : 'loja', min: min.value, max: max.value, das: das.value, as: as.value, dias: [...dias], teto: teto.value, falhas: falhas.value, esperaConversa: espera.value, bloco: bloco.value, atualizaSeg: atualiza.value }), 'Configuração do robô salva.'));
      const trava = !s.pode.configurar;
      const campos = h('div', { class: 'zap-campos' },
        h('div', { class: 'zap-linha' }, h('b', null, 'Ritmo'), TS.dica('Tempo entre uma mensagem e a próxima. O robô sorteia um valor diferente a cada envio, entre os dois números, para não parecer máquina. Padrão: de 900 a 1200 segundos (15 a 20 minutos). Mínimo aceito: 60.'), h('span', null, 'de'), min, h('span', null, 'a'), max, h('span', null, 'segundos entre as mensagens')),
        avisoRitmo,
        escolhaHora, blocoLoja, blocoProprio,
        h('div', { class: 'zap-linha' }, h('b', null, 'Máximo por dia'), TS.dica('Quantas mensagens o robô manda por dia pelo número da loja, somando todas as campanhas. Chegou no máximo, continua no próximo dia de envio. Cada campanha ainda tem o próprio limite por dia. Padrão: 30.'), teto, h('span', null, 'mensagens por dia (todas as campanhas)')),
        h('div', { class: 'zap-linha' }, h('b', null, 'Rodízio entre campanhas'), TS.dica('Com mais de uma campanha ligada no robô, ele envia este número de mensagens seguidas de uma campanha e passa para a próxima, em ciclo: todas andam um pouco por vez, sem esperar a outra terminar. A ordem do ciclo é da campanha mais antiga para a mais nova. Campanha sem ninguém para enviar agora (lista acabou, limite do dia, esperando estoque ou em conversa) passa a vez. 1 = alterna mensagem a mensagem. Padrão: 5.'), bloco, h('span', null, 'mensagens seguidas de cada campanha')),
        h('div', { class: 'zap-linha' }, h('b', null, 'Em conversa com a loja'), TS.dica('Quando o cliente está conversando com a loja no WhatsApp (ele escreveu ou alguém da loja respondeu), o robô não manda mensagem de campanha para ele: ela fica adiada até a conversa ficar parada esse número de dias. O cliente continua na fila e o robô passa para o próximo. As mensagens do próprio robô não contam. A conversa também não conta como "já recebeu mensagem" no intervalo das campanhas. 0 desliga. Padrão: 3.'), h('span', null, 'esperar'), espera, h('span', null, 'dias sem conversa para mandar mensagem do robô')),
        h('div', { class: 'zap-linha' }, h('b', null, 'Atualizar as Conversas a cada'), TS.dica('De quantos em quantos segundos a aba Clientes → Conversas busca as mensagens novas no WhatsApp e se atualiza sozinha (a lista e as bolhas). Menor = mais "ao vivo", pesando um pouco mais no servidor. Quem está escrevendo uma resposta não é atrapalhado: só as mensagens mudam. De 3 a 60. Padrão: 4.'), atualiza, h('span', null, 'segundos')),
        h('div', { class: 'zap-linha' }, h('b', null, 'Parar sozinho'), TS.dica('Se o envio falhar esse número de vezes seguidas, o robô pausa, avisa aqui e no Início e só volta quando alguém ligar de novo. Protege o número quando algo está errado. Padrão: 3.'), h('span', null, 'depois de'), falhas, h('span', null, 'falhas seguidas')));
      blocoProprio.append(h('div', { class: 'zap-linha' }, h('b', null, 'Horário'), TS.dica('O robô só envia dentro deste horário (de Brasília). Fora dele, espera o próximo dia de envio.'), h('span', null, 'das'), das, h('span', null, 'às'), as), cxDias);
      mostrar();
      if (trava) for (const el of campos.querySelectorAll('input')) el.disabled = true;
      partes.push(campos, trava ? h('small', { class: 'muted' }, '🔒 Só o administrador, o franqueado da loja ou a gerente com a tela Clientes muda a configuração do robô.') : h('div', { class: 'cfg-acoes' }, btSalvar));
      sec.replaceChildren(...partes.filter(Boolean));
      agendar();
    }
    sec.append(tit(), h('p', { class: 'muted' }, 'Carregando…'));
    carregar();
    return sec;
  };

  // ---------- Clientes → Campanhas: faixa de situação do robô ----------
  /** some sozinha quando o robô não está instalado e nenhuma campanha usa o robô */
  /** o cartão do robô numa janela, por cima da tela Campanhas (a gerente não tem a tela Configurações) */
  function abrirJanela(lojaId) {
    const fundo = h('div', { class: 'cp-modal-bg' });
    const fechar = () => { fundo.remove(); document.removeEventListener('keydown', esc, true); if (TS.state.page === 'campanhas') TS.render(); };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); fechar(); } };
    fundo.addEventListener('mousedown', (e) => { if (e.target === fundo) fechar(); });
    fundo.append(h('div', { class: 'card cp-copiar zap-janela', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Robô do WhatsApp' },
      h('button', { type: 'button', class: 'icon-btn exp-fechar', title: 'Fechar (Esc)', 'aria-label': 'Fechar', onclick: fechar }, '✕'),
      TS.blocoZap(lojaId)));
    document.body.append(fundo);
    document.addEventListener('keydown', esc, true);
  }
  TS.zapAbrirJanela = abrirJanela;
  // 2ª passada (23/11/2026): a situação do robô é o "como está" de Campanhas, num cartão-herói — robô (ligado/pausado, conexão,
  // horário), hoje (enviadas de quantas, quando sai a próxima ou quando volta) e, com `naoEnviadas` (() => { n, abrir }), quantos ficaram sem
  // "Ontem" na faixa (pedido do dono, 10/12/2026; ZAP-ONTEM-01): quantas saíram, quantas foram puladas e por quê, e quando/por que o robô parou
  const PULO_TXT = { semwpp: 'sem WhatsApp', recebeu: 'já tinham recebido', naoquer: 'não querem mensagens', semcel: 'sem celular válido', outros: 'outros motivos' };
  const SEM_CURTO = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  function ontemLinha(o) {
    if (!o || !o.dia) return null;
    const ontem = new Date(Date.parse(TS.hojeSP() + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
    const dd = `${SEM_CURTO[new Date(o.dia + 'T12:00:00Z').getUTCDay()]} ${o.dia.slice(8, 10)}/${o.dia.slice(5, 7)}`;
    const rot = o.dia === ontem ? `Ontem (${dd})` : `Último dia com o robô (${dd})`;
    const par = (p) => `${p.ate ? `das ${p.de} às ${p.ate}` : `desde ${p.de}`}: ${p.texto}`;
    const partes = [`${fmt.int(o.env)} ${o.env === 1 ? 'enviada' : 'enviadas'}`];
    if (o.puladas) partes.push(`${fmt.int(o.puladas)} ${o.puladas === 1 ? 'pulada' : 'puladas'}`);
    const ult = o.paradas && o.paradas.length ? o.paradas[o.paradas.length - 1] : null;
    if (ult) partes.push(`parou ${par(ult)}`);
    const pul = Object.entries(o.pul || {}).filter(([, n]) => n).map(([k, n]) => `${fmt.int(n)} ${PULO_TXT[k] || k}`);
    const dica = [`${rot}: o robô enviou ${fmt.int(o.env)} ${o.env === 1 ? 'mensagem' : 'mensagens'}.`,
      pul.length ? `Puladas (saíram da fila sem receber): ${pul.join(', ')}. Elas não gastam o máximo do dia; o número sem WhatsApp faz o robô tentar o próximo cliente em 1 a 2 minutos.` : 'Ninguém foi pulado.',
      o.paradas && o.paradas.length ? 'Paradas no horário de envio: ' + o.paradas.map((p) => par(p) + (p.det ? ` (${p.det})` : '')).join('; ') + '.' : 'Não parou dentro do horário de envio.'].join('\n\n');
    return h('small', { class: 'muted zap-ontem', 'data-env': String(o.env), 'data-puladas': String(o.puladas || 0) }, h('b', null, rot + ': '), partes.join(' · ') + ' ', TS.dica(dica));
  }

  // "Não enviadas" do herói (pedido do dono, 10/12/2026; CAMP-NAOENV-HEROI-01): em destaque só as que pedem ação (sem WhatsApp,
  // sem celular, outros); em cinza as que ficaram de fora de propósito (já recebeu, esperando estoque, não quer). Total = a aba "Todas".
  const juntar = (pares) => pares.filter(([n]) => n).map(([n, t]) => `${fmt.int(n)} ${t}`).join(', ');
  function colNaoEnviadas(ne) {
    const temDet = ne.acao != null;
    const acao = temDet ? ne.acao : ne.n;
    const det = temDet ? juntar([[ne.semwpp, 'sem WhatsApp'], [ne.semcel, 'sem celular'], [ne.outros, 'outros']]) : '';
    const seg = temDet ? juntar([[ne.recebeu, ne.recebeu === 1 ? 'já tinha recebido' : 'já tinham recebido'], [ne.estoque, 'esperando estoque'], [ne.naoquer, ne.naoquer === 1 ? 'não quer' : 'não querem']]) : '';
    return {
      rot: 'Não enviadas', num: fmt.int(acao), sub: temDet ? (acao === 1 ? 'precisa de atenção' : 'precisam de atenção') : null, estado: acao ? 'ruim' : null,
      dica: 'Conta da lista ATUAL de cada campanha (não só de hoje): quem saiu da fila sem receber desde que a lista foi feita. ' +
        'O número grande são as que pedem ação (sem WhatsApp, sem celular válido e outros motivos): corrija o celular e use "Voltar para a fila". ' +
        'Em cinza, as que ficaram de fora de propósito e não pedem nada: já tinham recebido mensagem dentro do intervalo da loja, esperam o produto chegar ou não querem mensagens. ' +
        'Nenhuma delas gasta o máximo do dia. O total é o mesmo da aba "Não enviadas".',
      linhas: [
        det ? { el: det, cls: 'zap-ne-acao' } : null,
        seg ? h('small', { class: 'muted zap-ne-segura', 'data-n': String(ne.segura) }, `${fmt.int(ne.segura)} ${ne.segura === 1 ? 'ficou de fora de propósito' : 'ficaram de fora de propósito'}: ${seg}`) : null,
        ne.n ? h('button', { type: 'button', class: 'link-btn zh-ver', onclick: ne.abrir }, `Ver as ${fmt.int(ne.n)} e o porquê ›`) : 'Ninguém ficou sem a mensagem.',
      ],
    };
  }

  TS.zapFaixa = function (lojaId, temCampanhaRobo, naoEnviadas) {
    const box = h('div', { class: 'zap-faixa', hidden: true });
    let s = null, timer = null;
    const carregar = async () => {
      try { s = await api('GET', 'situacao?' + qs(lojaId)); } catch { s = null; }
      if (!box.isConnected && box.parentNode) return;
      pintar();
      clearTimeout(timer);
      if (!TS.demo) timer = setTimeout(() => { if (box.isConnected) carregar(); }, 30000);
    };
    function pintar() {
      if (!s || (!s.servico && !temCampanhaRobo())) { box.hidden = true; return; }
      box.hidden = false;
      const erro = h('small', { class: 'neg', role: 'alert' });
      const btPausar = h('button', { type: 'button', class: 'btn' }, 'Pausar o robô');
      btPausar.title = s.pode.configurar ? 'Para os envios do robô agora. Para voltar, use "Ligar de novo".' : 'Para os envios do robô agora. Só o administrador, o franqueado ou a gerente com a tela Clientes liga de novo.';
      btPausar.addEventListener('click', async () => { btPausar.disabled = true; try { s = await api('POST', 'pausar', { loja: lojaId }); pintar(); } catch (e) { erro.textContent = e.message; btPausar.disabled = false; } });
      const btLigar = h('button', { type: 'button', class: 'btn primary' }, s.pausa ? 'Ligar de novo' : 'Ligar o robô');
      btLigar.addEventListener('click', async () => { btLigar.disabled = true; try { s = await api('POST', 'ligar', { loja: lojaId }); pintar(); } catch (e) { erro.textContent = e.message; btLigar.disabled = false; } });
      const mot = !s.servico ? 'O robô do WhatsApp ainda não está instalado neste servidor: as campanhas marcadas para o robô não são enviadas sozinhas (o envio manual continua).' : motivoParado(s);
      const andando = s.ligado && !s.pausa;
      box.className = 'zap-faixa zh-box' + (s.pausa && s.pausa.auto ? ' zap-erro' : '');
      const sit = s.servico ? sitRobo(s) : sitConexao(s);
      const prox = s.servico ? proximaTxt(s) : '';
      const ne = typeof naoEnviadas === 'function' ? naoEnviadas() : null;
      const botoes = h('div', { class: 'zap-faixa-b' },
        s.servico && andando ? btPausar : null,
        s.servico && !andando && s.pode.configurar && s.conexao.estado === 'conectado' ? btLigar : null,
        s.pode.configurar ? h('button', { type: 'button', class: 'btn', title: 'Conectar o WhatsApp da loja (QR ou código) e ajustar ritmo, horário e máximo por dia', onclick: () => abrirJanela(lojaId) }, s.conexao.estado === 'conectado' ? 'Configurar ›' : 'Conectar e configurar ›') : null);
      const heroi = TS.heroi([
        { rot: '🤖 Robô do WhatsApp', num: etiqueta(sit), estado: sit[0] === 'erro' ? 'ruim' : null,
          dica: `Envia sozinho, pelo WhatsApp da loja, as campanhas com o robô ligado: uma mensagem por vez, no ritmo, horário e máximo por dia definidos ${s.pode.configurar ? 'no botão Configurar' : 'por quem cuida do robô (administrador, franqueado ou gerente)'}. Quem pediu para não receber ou recebeu mensagem há pouco tempo fica de fora. ` + RISCO,
          linhas: [s.servico ? etiqueta(sitConexao(s)) : null,
            s.servico && s.cfg ? h('small', { class: 'muted zap-faixa-hora' }, `Envia ${horarioTxt(s)}${s.cfg.horario !== 'proprio' && s.horarioLoja ? ' (horário da loja: de 30 min antes de abrir até 30 min antes de fechar)' : ''}${excecoesTxt(s) ? ' · ' + excecoesTxt(s) : ''}`) : null,
            mot && !(s.pausa && s.pausa.semWpp) ? { el: mot, cls: s.pausa && s.pausa.auto ? 'neg' : '' } : null] },
        s.servico ? { rot: 'Enviadas hoje', num: `${fmt.int(s.hoje.n)} de ${fmt.int(s.hoje.teto)}`, sub: s.hoje.teto === 1 ? 'mensagem' : 'mensagens',
          dica: 'Mensagens que o robô já mandou hoje, de todas as campanhas, e o máximo por dia do número da loja. Chegou no máximo, continua no próximo dia de envio.',
          barra: s.hoje.teto ? { pct: (s.hoje.n / s.hoje.teto) * 100, rotulo: `${fmt.int(s.hoje.n)} de ${fmt.int(s.hoje.teto)} mensagens hoje` } : null,
          linhas: [prox ? h('span', { class: 'zap-prox' }, prox[0].toUpperCase() + prox.slice(1)) : null,
            s.fila ? `${fmt.int(s.fila.pendentes)} ${s.fila.pendentes === 1 ? 'pendente' : 'pendentes'} em ${fmt.int(s.fila.campanhas)} ${s.fila.campanhas === 1 ? 'campanha' : 'campanhas'} do robô` : null,
            // trava "em conversa" (decisão do dono, 23/11/2026): quem está conversando com a loja fica para depois, sem sair da fila
            s.rodizio && s.rodizio.campanhas > 1 ? h('small', { class: 'muted zap-rodizio' }, `Rodízio: ${fmt.int(s.rodizio.bloco)} de cada campanha${s.rodizio.vez ? ` · agora: ${s.rodizio.vez}` : ''} `,
              TS.dica(`O robô envia ${s.rodizio.bloco === 1 ? 'uma mensagem' : fmt.int(s.rodizio.bloco) + ' mensagens seguidas'} de uma campanha e passa para a próxima, em ciclo, da mais antiga para a mais nova. Campanha sem ninguém para enviar agora passa a vez. Muda em Configurar → "Rodízio entre campanhas".`)) : null,
            s.fila && s.fila.emConversa ? h('small', { class: 'muted zap-emconversa' }, `${fmt.int(s.fila.emConversa)} ${s.fila.emConversa === 1 ? 'adiado porque está conversando' : 'adiados porque estão conversando'} com a loja `,
              TS.dica(`O robô não manda mensagem de campanha para quem teve mensagem na conversa do WhatsApp (do cliente ou da loja) nos últimos ${s.cfg && s.cfg.esperaConversa != null ? s.cfg.esperaConversa : 3} dias. Eles continuam na fila e recebem quando a conversa ficar parada esse tempo; o robô segue para os próximos. Muda em Configurar → "Em conversa com a loja".`)) : null,
            ontemLinha(s.ontem)] } : null,
        ne ? colNaoEnviadas(ne) : null,
      ], { extra: h('div', { class: 'zh-pe' }, botoes, erro) });
      heroi.classList.add('zh-heroi');
      box.replaceChildren(...[
        // trava "sem WhatsApp seguidos" (decisão do dono): o alerta fica bem à vista, com o caminho para conferir os pulados
        s.pausa && s.pausa.semWpp ? h('div', { class: 'notice err zap-alerta', role: 'alert' }, h('b', null, '⚠ Robô pausado: '), s.pausa.motivo, '. ',
          h('a', { href: '#campanhas', onclick: (e) => { e.preventDefault(); if (ne && ne.abrir) { ne.abrir(); return; } const c = document.querySelector('.cp-card'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 'Ver os pulados ›'),
          h('small', { class: 'muted' }, ne ? ' Na aba "Não enviadas" eles estão como "Sem WhatsApp" e voltam para a fila pelo botão da linha.' : ' Abra a campanha: eles estão como "Pulada · sem WhatsApp" e voltam para a fila pelo botão da linha.')) : null,
        heroi,
      ].filter(Boolean));
    }
    box.atualizar = carregar;
    box.repintar = () => { if (s) pintar(); };
    carregar();
    return box;
  };

  /**
   * Janela de confirmação do painel (no lugar do confirm() do navegador): título, conteúdo (elementos) e dois botões.
   * → Promise<boolean>. Esc, clique fora e o "voltar" do celular contam como cancelar.
   */
  TS.janelaConfirmar = function (titulo, conteudo, ok = 'Confirmar', cancelar = 'Cancelar') {
    return new Promise((resolver) => {
      const fundo = h('div', { class: 'cp-modal-bg ts-aviso-bg' });
      let feito = false;
      const sair = (v) => { if (feito) return; feito = true; fundo.remove(); resolver(v); };
      const btOk = h('button', { type: 'button', class: 'btn primary', onclick: () => sair(true) }, ok);
      fundo.addEventListener('click', (e) => { if (e.target === fundo) sair(false); });
      fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') sair(false); });
      fundo.append(h('div', { class: 'card cp-copiar ts-perg ts-conf', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
        h('h3', null, titulo), h('div', { class: 'ts-conf-corpo' }, ...[].concat(conteudo).filter(Boolean)),
        h('div', { class: 'ts-perg-acoes' }, h('button', { type: 'button', class: 'btn', onclick: () => sair(false) }, cancelar), btOk)));
      new MutationObserver((_, ob) => { if (!fundo.isConnected) { ob.disconnect(); if (!feito) { feito = true; resolver(false); } } }).observe(document.body, { childList: true });
      document.body.append(fundo);
      btOk.focus();
    });
  };

  /**
   * Quanto tempo a campanha leva no robô (só estimativa para a pessoa decidir; quem manda de verdade é src/zapfila.js):
   * por dia = o menor entre o limite da campanha, o máximo do número e o que cabe no horário no ritmo médio.
   * Conta só os dias de envio (cfg.dias), no horário de Brasília. → { porDia, dias, fim (Date), primeira (Date|null), agoraNoHorario }
   */
  function estimar({ pend, limite, cfg, agora = Date.now(), agenda = null, dividir = 1 }) {
    const sp = (t) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
      return { dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), min: (+p.hour % 24) * 60 + +p.minute, iso: new Date(t).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }) };
    };
    const hm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
    // a janela de cada dia: a agenda do servidor (horário de funcionamento da loja, dia a dia, com feriados) e, além dela,
    // o mesmo dia da semana da agenda; sem agenda, das/as/dias da configuração
    const porIso = new Map((agenda || []).filter(Boolean).map((a) => [a.dia, a]));
    const diasAgenda = new Map(); // dia da semana → janela (do último dia da agenda com esse dia da semana)
    (agenda || []).forEach((a) => { if (a) diasAgenda.set(a.sem, a); });
    const janela = (t) => {
      const d = sp(t);
      if (agenda && agenda.length) {
        if (porIso.has(d.iso)) { const a = porIso.get(d.iso); return { ini: hm(a.das), fim: hm(a.as) }; }
        // dentro do período da agenda e sem entrada: dia fechado
        const ultimo = agenda.length - 1, hojeAg = sp(Date.now()).iso;
        const k = Math.round((Date.parse(d.iso + 'T12:00:00Z') - Date.parse(hojeAg + 'T12:00:00Z')) / 864e5);
        if (k >= 0 && k <= ultimo) return null;
        const a = diasAgenda.get(d.dow);
        return a ? { ini: hm(a.das), fim: hm(a.as) } : null;
      }
      return cfg.dias.includes(d.dow) ? { ini: hm(cfg.das), fim: hm(cfg.as) } : null;
    };
    const medio = (cfg.min + cfg.max) / 2;
    // rodízio (ZAP-RODIZIO): o número da loja é dividido entre as campanhas ligadas no robô
    const nDiv = Math.max(1, dividir || 1);
    const porDiaDe = (j) => Math.max(1, Math.min(limite > 0 ? limite : Infinity, Math.floor(cfg.teto / nDiv), Math.floor((Math.floor(((j.fim - j.ini) * 60) / medio) + 1) / nDiv)));
    const agoraSP = sp(agora), jHoje = janela(agora);
    const agoraNoHorario = !!(jHoje && agoraSP.min >= jHoje.ini && agoraSP.min < jHoje.fim);
    // dias de envio a partir de hoje (hoje só conta se ainda dá tempo)
    const diasEnvio = [];
    for (let k = 0; diasEnvio.length < 400 && k < 800; k++) {
      const j = janela(agora + k * 864e5);
      if (!j) continue;
      if (k === 0 && agoraSP.min >= j.fim) continue;
      diasEnvio.push({ k, j });
    }
    let falta = pend, n = 0, kFim = diasEnvio.length ? diasEnvio[0].k : 0;
    for (const x of diasEnvio) { if (falta <= 0) break; falta -= porDiaDe(x.j); n++; kFim = x.k; }
    const porDia = diasEnvio.length ? porDiaDe(diasEnvio[0].j) : 1;
    const d0 = diasEnvio[0];
    // primeira fora do horário: no começo do próximo horário de envio
    const primeira = agoraNoHorario || !d0 ? null : new Date(agora + d0.k * 864e5 + ((d0.k === 0 ? Math.max(0, d0.j.ini - agoraSP.min) : d0.j.ini - agoraSP.min) * 60e3));
    return { porDia, dias: Math.max(1, n), fim: new Date(agora + kFim * 864e5), primeira, agoraNoHorario, inicio: d0 ? d0.j.ini : null };
  }
  /** horário normal de um dia da semana: o que mais se repete na agenda (feriado fechado não vira "sex fechado"; ZAP-FERIADO-01) */
  function janelaTipica(s, dow) {
    const vezes = new Map();
    for (const a of s.agenda) if (a && a.sem === dow) { const t = `${a.das}–${a.as}`; vezes.set(t, (vezes.get(t) || 0) + 1); }
    let melhor = null;
    for (const [t, n] of vezes) if (!melhor || n >= vezes.get(melhor)) melhor = t;
    return melhor;
  }
  /** os dias da agenda (3 semanas) fora do normal: "não envia em 25/12 e 01/01 · 24/12 08:30–13:30" ('' se não houver) */
  function excecoesTxt(s) {
    if (!s.agenda || !s.agenda.length) return '';
    const k0 = s.agenda.findIndex(Boolean);
    if (k0 < 0) return '';
    const hoje = Date.parse(s.agenda[k0].dia + 'T12:00:00Z') - k0 * 864e5; // o primeiro dia da agenda do servidor
    const fora = [], outro = [];
    s.agenda.forEach((a, k) => {
      const d = new Date(hoje + k * 864e5), dow = d.getUTCDay(), tip = janelaTipica(s, dow);
      if (!tip) return;
      const dm = d.toISOString().slice(5, 10).split('-').reverse().join('/');
      if (!a) fora.push(dm); else if (`${a.das}–${a.as}` !== tip) outro.push(`${dm} ${a.das}–${a.as}`);
    });
    const e = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}` : l[0]);
    return [fora.length ? `não envia em ${e(fora)}` : '', outro.length ? e(outro) : ''].filter(Boolean).join(' · ');
  }
  /** "seg a sex 09:00–19:00, sáb 09:00–17:00, dom fechado" pela agenda (ou pela configuração) */
  function horarioTxt(s) {
    const NOMES = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'], ORD = [1, 2, 3, 4, 5, 6, 0];
    const porDow = new Map();
    for (let dow = 0; dow < 7; dow++) {
      if (s.agenda && s.agenda.length) porDow.set(dow, janelaTipica(s, dow) || 'fechado');
      else porDow.set(dow, s.cfg && s.cfg.dias.includes(dow) ? `${s.cfg.das}–${s.cfg.as}` : 'sem envio');
    }
    // junta dias seguidos com o mesmo horário: "seg a sex 09:00–19:00"
    const partes = [];
    for (let i = 0; i < ORD.length;) {
      const t = porDow.get(ORD[i]);
      let j2 = i;
      while (j2 + 1 < ORD.length && porDow.get(ORD[j2 + 1]) === t) j2++;
      partes.push(`${NOMES[ORD[i]]}${j2 > i ? (j2 === i + 1 ? ' e ' : ' a ') + NOMES[ORD[j2]] : ''} ${t}`);
      i = j2 + 1;
    }
    return partes.join(', ');
  }
  TS.zapHorarioTxt = horarioTxt; TS.zapExcecoesTxt = excecoesTxt;
  TS.zapEstimar = estimar;

  /**
   * Robô de uma campanha (decisão do dono, revisão de 22/11): ligar mostra antes o que vai acontecer — quantos recebem, quantos
   * ficam para comparar, limites, dias e horário, término estimado, primeira mensagem e um exemplo. Desligar é um toque.
   * Quem liga: administrador, e franqueado e gerente com Clientes liberados pelo admin para o robô (o servidor confere).
   * info: { pendentes(), comparacao(), exemplo() } da tela Campanhas.
   */
  TS.zapOpcao = function (camp, aoMudar, info = {}) {
    const pode = gestor();
    if (!pode && !camp.robo) return null;
    const erro = h('small', { class: 'neg', role: 'alert' });
    const dica = TS.dica('Robô ligado: o robô do WhatsApp envia os pendentes desta lista sozinho, um por vez, respeitando o limite por dia da campanha e o ritmo, horário e máximo por dia da loja. A lista é conferida de novo pelo próprio servidor todo dia (pontos, chá, estoque), sem ninguém abrir a tela. Mesmo ligado, dá para enviar à mão. ' + RISCO);
    const dataTxt = (d) => fmt.date(d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }));
    const ligar = async (bt) => {
      bt.disabled = true; erro.textContent = '';
      let s = null;
      try { s = await api('GET', 'situacao?' + qs(state.loja)); } catch { /* sem situação: confirma sem os números do robô */ }
      const pend = info.pendentes ? info.pendentes() : 0, comp = info.comparacao ? info.comparacao() : 0;
      const limite = camp.limiteDia != null ? camp.limiteDia : 20;
      const cfg = s && s.cfg;
      const outras = s && s.rodizio ? s.rodizio.campanhas : 0; // campanhas já ligadas no robô: dividem o número com esta
      const est = cfg ? estimar({ pend, limite, cfg, agenda: s.agenda, dividir: outras + 1 }) : null;
      const ex = info.exemplo ? info.exemplo() : null;
      const andando = s && s.ligado && !s.pausa && s.conexao && s.conexao.estado === 'conectado';
      const primeira = !est || !pend ? null
        : !andando ? (s.pausa ? 'quando alguém ligar o robô de novo (está pausado)' : s.conexao && s.conexao.estado !== 'conectado' ? 'quando o WhatsApp da loja estiver conectado' : 'quando o robô da loja for ligado (faixa do robô, acima)')
          : est.agoraNoHorario ? (s.proximoEm ? `por volta de ${hhmm(s.proximoEm)}` : 'em instantes') : `${dataTxt(est.primeira)} por volta de ${hhmm(est.primeira.toISOString())}`;
      const linha = (rot, val) => h('li', null, h('b', null, rot + ': '), val);
      const sim = await TS.janelaConfirmar(`Ligar o robô para "${camp.nome}"?`, [
        h('ul', { class: 'zap-resumo' }, ...[
          linha('Vai enviar para', `${fmt.int(pend)} ${pend === 1 ? 'cliente' : 'clientes'}${comp ? ` (${fmt.int(comp)} ${comp === 1 ? 'fica' : 'ficam'} sem mensagem, para comparar)` : ''}`),
          linha('Por dia', `até ${limite > 0 ? fmt.int(limite) : 'sem limite'} desta campanha${cfg ? ` · ${fmt.int(cfg.teto)} no número da loja (somando todas as campanhas)` : ''}`),
          cfg ? linha('Quando', `${horarioTxt(s)} (horário de Brasília${cfg.horario !== 'proprio' && s.horarioLoja ? ', o mesmo do funcionamento da loja' : ''})${excecoesTxt(s) ? ', ' + excecoesTxt(s) : ''}, uma mensagem a cada ${Math.round(cfg.min / 60)} a ${Math.round(cfg.max / 60)} minutos`) : null,
          est && pend ? linha('Termina', `por volta de ${dataTxt(est.fim)} (${fmt.int(est.dias)} ${est.dias === 1 ? 'dia' : 'dias'} de envio, cerca de ${fmt.int(est.porDia)} por dia${outras ? `; o número da loja fica dividido em rodízio com ${outras === 1 ? 'a outra campanha' : `as outras ${fmt.int(outras)} campanhas`} do robô` : ''})`) : null,
          primeira ? linha('A primeira sai', primeira) : null,
        ].filter(Boolean)),
        ex ? h('div', null, h('small', { class: 'muted' }, 'Exemplo da mensagem:'), h('div', { class: 'cli-msg' }, ex)) : null,
        h('p', { class: 'muted' }, 'Quem pediu para não receber, recebeu mensagem dentro do intervalo da loja ou receberia oferta de produto sem estoque fica de fora. ' + RISCO),
      ], 'Ligar o robô', 'Cancelar');
      if (!sim) { bt.disabled = false; return; }
      try { await aoMudar(true); } catch (e) { erro.textContent = e.message; bt.disabled = false; }
    };
    if (!camp.robo) {
      const bt = h('button', { type: 'button', class: 'btn zap-ligar' }, '🤖 Ligar o robô para esta campanha');
      bt.addEventListener('click', () => ligar(bt));
      return h('div', { class: 'card zap-opcao' }, h('div', { class: 'zap-opcao-t' }, h('b', null, 'Robô do WhatsApp'), dica),
        h('small', { class: 'muted' }, 'Desligado: só o envio manual, um toque por mensagem.'), bt, erro);
    }
    const bt = h('button', { type: 'button', class: 'btn' }, 'Desligar o robô');
    bt.addEventListener('click', async () => { bt.disabled = true; erro.textContent = ''; try { await aoMudar(false); } catch (e) { erro.textContent = e.message; bt.disabled = false; } });
    const pend = info.pendentes ? info.pendentes() : null;
    return h('div', { class: 'card zap-opcao zap-opcao-on' }, h('div', { class: 'zap-opcao-t' }, h('b', null, '🤖 Robô ligado nesta campanha'), dica),
      h('small', { class: 'muted' }, `O robô envia os pendentes desta lista sozinho${pend != null ? ` (${fmt.int(pend)} na fila)` : ''}, no ritmo e horário da loja. A situação dele está na faixa do robô, acima.`),
      pode ? bt : h('span', { class: 'muted', title: 'Só o administrador, o franqueado ou a gerente com a tela Clientes desligam' }, '🔒'), erro);
  };
  /** manda ao servidor os valores dos campos e o número de cada pendente (o servidor monta o mesmo texto do envio manual) */
  TS.zapPreparar = (lojaId, campanha, itens) => (TS.demo ? Promise.resolve({ ok: true }) : api('PUT', 'preparo', { loja: lojaId, campanha, itens }));

  // ---------- Início: aviso quando o robô pausou sozinho ou a conexão caiu ----------
  TS.zapAvisos = async function (lista) {
    if (!state.loja || state.loja === 'todas' || !(TS.eu && TS.eu.pode && TS.eu.pode.clientes)) return;
    let s;
    try { s = await api('GET', `situacao?leve=1&${qs(state.loja)}`); } catch { return; }
    if (!s || !s.servico) return;
    const ir = { link: '#campanhas', ir: 'ver o robô ›' };
    if (s.pausa && s.pausa.auto) lista.push({ nivel: 'erro', titulo: 'Robô do WhatsApp pausou sozinho', texto: `${s.pausa.motivo ? s.pausa.motivo[0].toUpperCase() + s.pausa.motivo.slice(1) : 'Falhas seguidas ao enviar'}. Nada mais é enviado até alguém conferir o WhatsApp da loja e ligar de novo.`, ...ir });
    else if (s.caiu) lista.push({ nivel: 'erro', titulo: 'Robô do WhatsApp: a conexão com o WhatsApp da loja caiu', texto: 'As campanhas do robô estão paradas. Conecte de novo em Configurações → loja → Mensagens.', ...ir });
    // ZAP-TRAVA-01: o WhatsApp parou de receber mensagens e o robô religou sozinho
    if (s.travou) lista.push({ nivel: s.travou.estado === 'erro' ? 'erro' : 'warn', id: 'zap-travou', ...TS.zapTravouTxt(s.travou), link: '#conversas', ir: 'ver as conversas ›' });
  };
  /** o texto do "parou de receber" (Início e Conversas), com o buraco em data e hora de Brasília */
  TS.zapTravouTxt = function (t) {
    const q = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '') : '?');
    const buraco = t.desde ? `entre ${q(t.desde)} e ${q(t.voltouEm || t.em)}` : `até ${q(t.voltouEm || t.em)}`;
    if (t.estado === 'erro') return { titulo: 'WhatsApp da loja: parou de receber mensagens', texto: `O robô religou o WhatsApp, mas não conseguiu trazer as mensagens de ${buraco.replace(/^entre /, '')}. Em Clientes → Conversas, use "Reimportar histórico".` };
    const n = t.mensagens || 0;
    return { titulo: 'WhatsApp da loja: parou de receber mensagens e foi religado', texto: `${t.motivo === 'pedido' ? 'Religado a pedido' : 'O robô religou sozinho'}: ${n ? `${n === 1 ? 'a mensagem' : `as ${n} mensagens`} ${buraco} ${n === 1 ? 'foi trazida' : 'foram trazidas'} para as Conversas` : `nenhuma mensagem faltava ${buraco}`}.` };
  };
})();
