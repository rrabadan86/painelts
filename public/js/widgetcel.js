/* Widget do celular (menu do nome → "📱 Widget do celular", só admin e franqueado; WIDGET-01…06, src/widget.js):
 * gera a chave própria do widget (aparece uma vez), mostra o fim dela e apaga. O widget usa a chave para ler os números
 * (GET /api/widget) e para o ↻ das vendas (POST /api/widget/atualizar). Na apresentação a chave é de mentira. */
(function () {
  const { h } = TS;
  const W = (TS.widgetCel = {});
  const pode = () => TS.eu && ['admin', 'franqueado'].includes(TS.eu.perfil);
  const api = async (metodo, rota = 'widget-chave', corpo) => {
    const r = await fetch(TS.api(rota), { method: metodo, credentials: 'same-origin', headers: corpo ? { 'X-Painel': '1', 'Content-Type': 'application/json' } : { 'X-Painel': '1' }, body: corpo ? JSON.stringify(corpo) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
    return j;
  };
  const copiar = async (txt) => {
    try { await navigator.clipboard.writeText(txt); return true; } catch { /* sem permissão */ }
    try { const a = h('textarea', { class: 'cv-copia' }); a.value = txt; document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } catch { return false; }
  };
  const quando = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

  W.abrir = async function () {
    document.querySelectorAll('.wcel-bg').forEach((x) => x.remove());
    const fundo = h('div', { class: 'cp-modal-bg wcel-bg' });
    const caixa = h('div', { class: 'card cp-copiar ts-perg wcel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Widget do celular' }, h('p', { class: 'muted' }, 'Carregando…'));
    fundo.append(caixa); document.body.append(fundo);
    const fechar = () => fundo.remove();
    fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
    fundo.addEventListener('keydown', (e) => { if (e.key === 'Escape') fechar(); });
    let est, nova = null;
    try { est = await api('GET'); } catch (e) { caixa.replaceChildren(h('p', null, e.message), h('div', { class: 'ts-perg-acoes' }, h('button', { type: 'button', class: 'btn', onclick: fechar }, 'Fechar'))); return; }
    const campo = (rot, valor, dica) => h('div', { class: 'wcel-campo' }, h('small', { class: 'muted' }, rot),
      h('div', { class: 'wcel-linha' }, h('code', null, valor), h('button', { type: 'button', class: 'btn', onclick: async (ev) => { const ok = await copiar(valor); ev.target.textContent = ok ? '✓ Copiado' : 'Copie à mão'; } }, 'Copiar')),
      dica ? h('small', { class: 'muted' }, dica) : null);
    const pintar = () => {
      const end = location.origin + '/api/widget';
      caixa.replaceChildren(...[
        h('h3', null, '📱 Widget do celular'),
        h('p', { class: 'muted' }, 'Os widgets da tela inicial do Android (Vendas: hoje, semana e mês; Robô do WhatsApp) leem os números com uma chave só sua. A chave só lê esses números e aciona a busca das vendas: não entra no painel, não vê cliente, custo nem margem.'),
        nova ? h('div', { class: 'notice warn' }, h('b', null, 'Guarde agora: '), 'a chave aparece só desta vez. Coloque o endereço e a chave na configuração do widget, nunca em mensagem ou e-mail.') : null,
        nova ? campo('Endereço', end) : null,
        nova ? campo('Chave', nova.chave, TS.demo ? 'Apresentação: esta chave é de mentira e não abre nada.' : 'Vai no cabeçalho "Authorization: Bearer <chave>". Gerar outra faz esta parar na hora.') : null,
        !nova ? h('p', null, est.tem ? ['Chave ativa terminada em ', h('b', null, '…' + est.fim), ` · gerada em ${quando(est.em)}.`] : 'Nenhuma chave ainda.') : null,
        Array.isArray(est.lojas) && est.lojas.length ? h('fieldset', { class: 'wcel-abertas' },
          h('legend', null, 'Sem chave (só o administrador) ', TS.dica ? TS.dica('Para widget que não guarda chave. A loja marcada fica com os números do widget (vendas, meta e robô em uma palavra) abertos para quem souber o endereço com ?loja=; nunca cliente, custo nem margem. O ↻ dela fica limitado a 1 pedido a cada 5 min. As outras lojas continuam pedindo a chave.') : null),
          ...est.lojas.map((l) => h('label', { class: 'wcel-ab' }, h('input', { type: 'checkbox', checked: l.aberto, onchange: async (ev) => {
            const quer = ev.target.checked;
            if (quer && !(await TS.janelaConfirmar(`Abrir o widget de ${l.nome} sem chave?`, [h('p', null, `Quem souber o endereço ${location.origin}/api/widget?loja=${l.id} vê as vendas, a meta e a situação do robô desta loja, sem entrar no painel. Nada de cliente, custo nem margem.`)], 'Abrir sem chave', 'Cancelar'))) { ev.target.checked = false; return; }
            try { const r = await api('POST', 'widget-aberto', { loja: l.id, aberto: quer }); est.lojas = r.lojas; pintar(); } catch (e) { ev.target.checked = !quer; TS.avisarErro(e); }
          } }), ' ', l.nome, l.aberto ? h('small', { class: 'muted' }, ` · ?loja=${l.id}`) : null))) : null,
        h('div', { class: 'ts-perg-acoes wcel-acoes' }, ...[
          est.tem ? h('button', { type: 'button', class: 'btn ghost-danger', onclick: async () => {
            if (!(await TS.janelaConfirmar('Apagar a chave do widget?', [h('p', null, 'Os widgets deste celular param de mostrar os números até você gerar outra chave.')], 'Apagar', 'Cancelar'))) return;
            try { est = { ...(await api('DELETE')), lojas: est.lojas }; nova = null; pintar(); } catch (e) { TS.avisarErro(e); }
          } }, 'Apagar a chave') : null,
          h('button', { type: 'button', class: 'btn primary', onclick: async () => {
            if (est.tem && !(await TS.janelaConfirmar('Gerar outra chave?', [h('p', null, 'A chave de agora para de funcionar na hora: o widget precisa da nova.')], 'Gerar outra', 'Cancelar'))) return;
            try { nova = await api('POST'); est = { ...nova, lojas: est.lojas }; pintar(); } catch (e) { TS.avisarErro(e); }
          } }, est.tem ? 'Gerar outra chave' : 'Gerar a chave'),
          h('button', { type: 'button', class: 'btn', onclick: fechar }, 'Fechar'),
        ].filter(Boolean)),
      ].filter(Boolean));
    };
    pintar();
  };

  W.iniciar = function () {
    const b = document.getElementById('btnWidget');
    if (!b) return;
    b.hidden = !pode();
    if (!b._ligado) { b._ligado = true; b.addEventListener('click', () => { const pop = document.getElementById('userPop'); if (pop) pop.hidden = true; W.abrir(); }); }
  };
})();
