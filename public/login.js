(function () {
  // tela de entrar: nenhum dado do painel fica guardado neste aparelho (vale também para sessão expirada)
  try { if (window.indexedDB) indexedDB.deleteDatabase('teashop-painel'); } catch (x) { /* ok */ }
  // a janela "Tem lote sem preencher" abre de novo no próximo login (LOTE-PEND-01)
  try { sessionStorage.removeItem('ts-lotes-jan'); } catch (x) { /* ok */ }
  var q = new URLSearchParams(location.search);
  var e = q.get('e');
  if (e) {
    var p = document.getElementById('err');
    var ate = (q.get('ate') || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    p.textContent = e === 'limite' ? 'Muitas tentativas. Aguarde 15 minutos e tente de novo.'
      : e === 'expirou' ? 'Seu acesso terminou' + (ate ? ' em ' + ate[3] + '/' + ate[2] + '/' + ate[1] : '') + '. Fale com o responsável pela loja para renovar.'
      : e === 'plano' ? 'Seu plano do painel foi encerrado' + (ate ? ' em ' + ate[3] + '/' + ate[2] + '/' + ate[1] : '') + '. Entre em contato com o desenvolvedor para renovar.'
      : e === 'google-sem' ? 'Esta conta Google não está cadastrada no painel. Peça ao responsável pela loja para colocar o seu e-mail no seu usuário, ou entre com usuário e senha.'
      : e === 'google-erro' ? 'Não deu para entrar com o Google agora. Tente de novo ou entre com usuário e senha.'
      : e === 'google-off' ? 'O login com o Google não está ligado neste painel. Entre com usuário e senha.'
      : 'Usuário ou senha incorretos.';
    p.hidden = false;
    // PLANO-FIM-01: franqueado com o plano encerrado ganha o botão do contato do desenvolvedor (quando configurado)
    if (e === 'plano') fetch('/login/contato.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.contato || !/^(https:\/\/|mailto:)/.test(j.contato)) return;
      var a = document.createElement('a');
      a.className = 'btn-contato'; a.href = j.contato; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Falar com o desenvolvedor';
      p.insertAdjacentElement('afterend', a);
    }).catch(function () { /* sem o botão */ });
  }
  // GOOGLE-03: "Entrar com o Google" só quando o painel tem o Google configurado (a senha continua valendo)
  fetch('/login/contato.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    if (!j || !j.google || document.querySelector('.btn-google')) return;
    var form = document.querySelector('form');
    var sep = document.createElement('p'); sep.className = 'ou'; sep.textContent = 'ou';
    var a = document.createElement('a'); a.className = 'btn-google'; a.href = '/login/google';
    var g = document.createElement('span'); g.className = 'g'; g.setAttribute('aria-hidden', 'true'); g.textContent = 'G';
    a.appendChild(g); a.appendChild(document.createTextNode(' Entrar com o Google'));
    form.insertAdjacentElement('afterend', sep); sep.insertAdjacentElement('afterend', a);
  }).catch(function () { /* sem o botão: entra com a senha */ });
  // link próprio da loja: /login?loja=<id> mostra o logo e o nome dela
  var loja = (q.get('loja') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!loja) return;
  var form = document.querySelector('form');
  var hid = document.createElement('input');
  hid.type = 'hidden'; hid.name = 'loja'; hid.value = loja;
  form.appendChild(hid);
  form.addEventListener('submit', function () { try { localStorage.setItem('teashop.loja', loja); } catch (x) { /* ok */ } });
  fetch('/marca/' + loja + '.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (m) {
    if (!m) return;
    document.querySelector('.sub').textContent = m.nome;
    document.title = m.nome + ' · Painel';
    if (m.logo) {
      var img = document.createElement('img');
      img.src = '/marca/' + loja + '/logo'; img.alt = m.nome; img.className = 'logo-loja';
      var svg = document.querySelector('.box > svg');
      svg.parentNode.replaceChild(img, svg);
    }
  }).catch(function () {});
})();
