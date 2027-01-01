// Clientes → Conversas na apresentação: lista ligada aos clientes, abas com contagem, conversa com a marca do robô e
// só leitura. Computador: lista à esquerda e conversa à direita; celular: a conversa no lugar da lista com "‹ Voltar".
// Nada é lido do WhatsApp nem gravado (rotas /api/demo/conversas).
const { test, expect } = require('./_base');

async function abrirTela(page) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.cli && TS.cli.lista);
  await page.evaluate(() => { location.hash = '#conversas'; });
  const lista = page.locator('.cv-col-lista');
  await expect(lista).toContainText('Contato sem cadastro');
  return lista;
}

/** EST-CONV-11: a sugestão do estoque chega fechada ("▾ Abrir"); abre para o teste mexer nela */
async function abrirEst(page) {
  const est = page.locator('[data-cv-est]');
  // espera o quadro com o que o painel achou (fechado: "▾ Abrir"; aberto: "—" Minimizar)
  await expect(est.locator('.cv-est-abrir, .cv-est-minimizar').first()).toBeVisible();
  const bt = est.locator('.cv-est-abrir');
  if (await bt.count()) await bt.click();
  await expect(est.locator('.cv-est-minimizar')).toBeVisible();
  return est;
}

test('CONV-08: Conversas — lista ligada aos clientes, abre a conversa (🤖 do robô, ficha do cliente) e volta para o mesmo lugar', async ({ page }, info) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const lista = await abrirTela(page);
  await expect(page.locator('.page-title')).toHaveText('Conversas');
  await expect(page.locator('.submenu a.on')).toHaveText('Conversas');
  await expect(lista.locator('.seg button, .seg a').first()).toContainText('Todas (7)');
  await expect(lista).toContainText('sem cadastro');
  // cliente do painel: o nome do cadastro no lugar do número
  const nomes = await page.evaluate(() => TS.cli.lista.filter((c) => TS.foneConversa(c).length >= 12).slice(0, 6).map((c) => c.nome));
  await expect(lista).toContainText(nomes[0]);
  // a mais recente em cima
  await expect(lista.locator('.cv-item')).toHaveCount(7);
  // abre a conversa: ficha do cliente, marca do robô e a caixa de resposta
  await lista.locator('.cv-item', { hasText: nomes[0] }).first().click();
  const conv = page.locator('.cv-conversa');
  await expect(conv.locator('.cv-nome')).toHaveText(nomes[0]);
  await expect(conv.getByRole('button', { name: '👤 Ficha' })).toBeVisible(); // CONV-LAYOUT-01: Ver cliente fica na Ficha
  await expect(conv.locator('.cv-resp textarea')).toBeVisible(); // responder pela conversa (fase 2)
  // a prévia da lista é a última mensagem da conversa (a apresentação monta as duas da mesma conta)
  const ultMsg = (await conv.locator('.cv-msg .cv-txt').last().textContent()).trim();
  expect(ultMsg.length).toBeGreaterThan(5);
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(sw - cw, 'sem rolagem para o lado').toBeLessThanOrEqual(2);
  if (info.project.name.endsWith('celular')) {
    await page.getByRole('button', { name: '‹ Voltar' }).click();
    await expect(lista.locator('.cv-item').first()).toBeVisible();
  } else {
    // computador: a lista continua ao lado da conversa (lado a lado, sem "‹ Voltar")
    await expect(lista).toBeVisible();
    await expect(page.getByRole('button', { name: '‹ Voltar' })).toHaveCount(0);
    const [bl, bc] = [await lista.boundingBox(), await conv.boundingBox()];
    expect(bc.x).toBeGreaterThan(bl.x + bl.width - 2);
    expect(Math.abs(bc.y - bl.y)).toBeLessThan(4);
  }
  // a conversa aberta fica marcada na lista
  await expect(page.locator('.cv-ultima')).toHaveCount(1);
  await expect(page.locator('.cv-ultima')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.cv-ultima')).toContainText(nomes[0]);
  await expect(page.locator('.cv-ultima')).toContainText(ultMsg.slice(0, 30));
  // conversa cuja última mensagem foi do robô: 🤖 na lista e na conversa, com o nome da campanha
  const comRobo = lista.locator('.cv-item', { hasText: '🤖' }).first();
  await expect(comRobo).toBeVisible();
  await comRobo.click();
  await expect(page.locator('.cv-conversa .cv-msg.robo .cv-meta').first()).toContainText('🤖 robô · Campanha Resumo diário');
  if (info.project.name.endsWith('celular')) {
    await page.getByRole('button', { name: '‹ Voltar' }).click();
    await expect(lista.locator('.cv-item').first()).toBeVisible();
    // rolou até a última conversa, abriu e voltou: a lista continua onde estava
    const ultima = lista.locator('.cv-item', { hasText: 'Contato sem cadastro' });
    await ultima.scrollIntoViewIfNeeded();
    const antes = await page.evaluate(() => window.scrollY);
    await ultima.click();
    await expect(page.locator('.cv-conversa')).toBeVisible();
    await page.getByRole('button', { name: '‹ Voltar' }).click();
    await expect(page.locator('.cv-ultima')).toContainText('Contato sem cadastro');
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - antes), { message: 'volta perto de onde estava (não para o começo)' }).toBeLessThanOrEqual(100);
  }
  expect(erros).toEqual([]);
});

test('CONV-12: computador — lista e conversa lado a lado; trocar de conversa não mexe na lista; cada coluna rola sozinha', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('computador'));
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const lista = await abrirTela(page);
  // sem conversa aberta: a direita diz o que fazer (nenhuma abre sozinha)
  await expect(page.locator('.cv-conversa')).toContainText('Escolha uma conversa à esquerda');
  await expect(page.locator('.cv-conversa')).toContainText(/esperam? resposta/); // "1 conversa espera" ou "N conversas esperam"
  // as duas colunas vão até o pé da janela e cabem nela (cada uma rola sozinha; a página não precisa rolar para ler)
  await expect.poll(() => page.evaluate(() => window.innerHeight - document.querySelector('.cv-split').getBoundingClientRect().bottom), { message: 'as colunas terminam no pé da janela' }).toBeGreaterThanOrEqual(0);
  expect(await page.evaluate(() => window.innerHeight - document.querySelector('.cv-split').getBoundingClientRect().bottom)).toBeLessThanOrEqual(40);
  // lista baixa: ela rola dentro da própria coluna
  await page.addStyleTag({ content: '.cv-split { height: 460px !important; min-height: 0 !important; }' });
  const ul = lista.locator('.cv-lista');
  await expect.poll(() => ul.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
  await ul.evaluate((e) => { e.scrollTop = e.scrollHeight; });
  const dentro = await ul.evaluate((e) => e.scrollTop);
  expect(dentro).toBeGreaterThan(30);
  const y0 = await page.evaluate(() => window.scrollY);
  await lista.locator('.cv-item', { hasText: 'Contato sem cadastro' }).click();
  await expect(page.locator('.cv-conversa')).toContainText('vi o anúncio');
  // trocar de conversa: a lista não volta para o topo nem a página pula
  expect(await ul.evaluate((e) => e.scrollTop)).toBeGreaterThan(dentro - 30);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - y0)).toBeLessThanOrEqual(4);
  await expect(page.locator('.cv-ultima')).toContainText('Contato sem cadastro');
  // pelo teclado: Espaço num item abre a conversa dele
  const marcada = await lista.locator('.cv-item').nth(1).getAttribute('data-chave');
  await lista.locator('.cv-item').nth(1).focus();
  await page.keyboard.press(' ');
  await expect(page.locator('.cv-ultima')).toHaveCount(1);
  await expect(page.locator('.cv-ultima')).toHaveAttribute('data-chave', marcada);
  await expect(page.locator(`.cv-conversa .cv-msgs[data-chave="${marcada}"]`)).toBeVisible();
  // a atualização automática não mexe na rolagem da lista nem na conversa marcada
  await ul.evaluate((e) => { e.scrollTop = e.scrollHeight; });
  const agora = await ul.evaluate((e) => e.scrollTop);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(1200);
  expect(await ul.evaluate((e) => e.scrollTop)).toBeGreaterThan(agora - 30);
  await expect(page.locator('.cv-ultima')).toHaveAttribute('data-chave', marcada);
  // busca: filtra a lista sem fechar a conversa aberta
  await lista.locator('.cv-busca').fill('anúncio');
  await expect(lista.locator('.cv-item')).toHaveCount(1);
  await expect(page.locator('.cv-conversa .cv-nome')).toBeVisible();
  expect(erros).toEqual([]);
});

test('CONV-09: sem internet por um momento — a lista continua na tela, sem "Failed to fetch", e atualiza quando a conexão volta', async ({ page, context }) => {
  const lista = await abrirTela(page);
  let pedidos = 0;
  page.on('request', (r) => { if (/\/api\/demo\/conversas\?/.test(r.url())) pedidos++; });
  await context.setOffline(true);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // a página "voltou": tenta atualizar
  await page.waitForTimeout(1500);
  await expect(lista).toContainText('Contato sem cadastro');
  await expect(page.locator('#content')).not.toContainText(/failed to fetch/i);
  await context.setOffline(false); // a internet voltou: tenta de novo sozinha
  await expect.poll(() => pedidos).toBeGreaterThan(0);
  await expect(lista).toContainText('Contato sem cadastro');
  await expect(page.locator('#content')).not.toContainText(/failed to fetch/i);
});

test('CONV-11: "sem resposta" na lista, abre pelo teclado, a atualização não tira a leitura do lugar, sem Imprimir; no celular o voltar fecha a conversa', async ({ page }, info) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const lista = await abrirTela(page);
  // a marca é "sem resposta da loja" (não "não lida"), a aba também; sem quadros de número antes da lista; sem 🖨
  await expect(lista.locator('.seg button', { hasText: 'Sem resposta' })).toBeVisible();
  await expect(lista).toContainText('sem resposta');
  await expect(page.locator('#content .g-kpi')).toHaveCount(0);
  await expect(page.locator('#content .prt-btn')).toHaveCount(0);
  await expect(page.locator('.cv-priv')).toContainText('Só quem o administrador liberou vê');
  await expect(lista.getByRole('button', { name: /Reimportar histórico/ })).toBeVisible();
  // o item abre pelo teclado
  await lista.locator('.cv-item', { hasText: 'Contato sem cadastro' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cv-conversa')).toContainText('vi o anúncio');
  await expect(page.locator('.cv-conversa .cv-msg.robo')).toHaveCount(0); // o robô nunca escreve para quem não tem cadastro
  if (info.project.name.endsWith('celular')) {
    // "voltar" do navegador/celular fecha a conversa e continua na tela
    await expect.poll(() => page.evaluate(() => !!(history.state && history.state.conversa))).toBe(true);
    await page.goBack();
    await expect(page.locator('.cv-conversa')).toHaveCount(0);
    await expect(lista.locator('.cv-item').first()).toBeVisible();
    expect(await page.evaluate(() => location.hash)).toBe('#conversas');
  } else {
    // computador: abrir não cria entrada no histórico (a lista está sempre ao lado)
    expect(await page.evaluate(() => !!(history.state && history.state.conversa))).toBe(false);
  }
  // a chave antes do toque: no celular a conversa entra no lugar da lista
  const primeira = await lista.locator('.cv-item').first().getAttribute('data-chave');
  await lista.locator('.cv-item').first().click();
  // sobe a leitura e a atualização automática não a leva para o fim
  await expect(page.locator(`.cv-msgs[data-chave="${primeira}"]`)).toBeVisible();
  await page.addStyleTag({ content: '.cv-msgs { max-height: 120px !important; } .cv-split .cv-msgs-w { flex: 0 0 auto !important; }' });
  await page.evaluate(() => { document.querySelector('.cv-msgs').scrollTop = 0; });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => document.querySelector('.cv-msgs').scrollTop)).toBeLessThan(10);
  if (info.project.name.endsWith('celular')) {
    // "‹ Voltar" consome a entrada do histórico: o voltar seguinte sai da tela (não reabre a conversa)
    await page.getByRole('button', { name: '‹ Voltar' }).click();
    await expect(page.locator('.cv-conversa')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => !(history.state && history.state.conversa))).toBe(true);
  }
  expect(erros).toEqual([]);
});

test('CONV-13: vincular a conversa a um cliente (trocou de número) — a conversa passa a mostrar o cliente e o número novo vale no painel; desfazer volta o do FIXE', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const lista = await abrirTela(page);
  await lista.locator('.cv-item', { hasText: 'sem cadastro' }).first().click();
  const conv = page.locator('.cv-conversa');
  await expect(conv.getByRole('button', { name: 'Vincular a um cliente' })).toBeVisible();
  const fone = (await conv.locator('.cv-fone').textContent()).trim();
  // escolhe um cliente da apresentação pela busca (nome) e confirma
  const alvo = await page.evaluate(() => { const c = TS.cli.lista.find((x) => x.nome && x.celular && x.nome.split(' ').length > 1); return { cpf: c.cpf, nome: c.nome, antes: c.celular }; });
  await conv.getByRole('button', { name: 'Vincular a um cliente' }).click();
  const janela = page.getByRole('dialog', { name: 'Vincular a um cliente' });
  await janela.getByRole('searchbox', { name: 'Buscar cliente' }).fill(alvo.nome);
  await janela.locator('.cv-vinc-item', { hasText: alvo.nome }).first().click();
  const conf = page.getByRole('dialog', { name: 'Trocar o celular do cliente?' });
  await expect(conf).toContainText(alvo.nome);
  await expect(conf).toContainText(fone);
  await expect(conf).toContainText('O FIXE não muda');
  await conf.getByRole('button', { name: 'Trocar o celular' }).click();
  // a conversa agora é do cliente; o número dele no painel é o da conversa
  await expect(conv.locator('.cv-nome')).toHaveText(alvo.nome);
  await conv.getByRole('button', { name: '👤 Ficha' }).click();
  const fichaJ = page.getByRole('dialog', { name: 'Ficha do cliente' });
  await expect(fichaJ.getByRole('button', { name: 'Ver cliente' })).toBeVisible();
  await expect(fichaJ.getByRole('button', { name: 'Desfazer vínculo' })).toBeVisible();
  const depois = await page.evaluate((cpf) => { const c = TS.cli.porCPF.get(cpf); return { cel: c.celular, fixe: c.celFixe, vinc: !!c.celVinc, fone: TS.foneConversa(c) }; }, alvo.cpf);
  expect(depois.vinc).toBe(true);
  expect(depois.fixe).toBe(alvo.antes);
  expect(depois.fone.slice(-4)).toBe(fone.replace(/\D/g, '').slice(-4));
  // desfazer: volta o número do FIXE e a conversa fica sem cliente
  await fichaJ.getByRole('button', { name: 'Desfazer vínculo' }).click();
  await page.getByRole('dialog', { name: 'Desfazer o vínculo?' }).getByRole('button', { name: 'Desfazer' }).click();
  await expect(conv.getByRole('button', { name: 'Vincular a um cliente' })).toBeVisible();
  expect(await page.evaluate((cpf) => TS.cli.porCPF.get(cpf).celular, alvo.cpf)).toBe(alvo.antes);
  expect(erros).toEqual([]);
});

test('CONV-14: foto e áudio da conversa vêm do WhatsApp só quando a pessoa toca ("Ver foto", "Ouvir áudio"), com "Baixar"; nada guardado no painel', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const pedidos = [];
  page.on('request', (r) => { if (r.url().includes('/conversas/midia')) pedidos.push(r.url()); });
  const lista = await abrirTela(page);
  const nomes = await page.evaluate(() => TS.cli.lista.filter((c) => TS.foneConversa(c).length >= 12).slice(0, 6).map((c) => c.nome));
  await lista.locator('.cv-item', { hasText: nomes[0] }).first().click();
  const conv = page.locator('.cv-conversa');
  const bt = conv.getByRole('button', { name: 'Ver foto', exact: true });
  await expect(bt).toBeVisible();
  expect(pedidos, 'nada é buscado antes de tocar').toEqual([]);
  // CONV-ALTO-01: o aviso das fotos fica no ⓘ do rodapé
  await expect(conv.locator('.cv-rodape .dica-i')).toHaveAttribute('aria-label', /não ficam guardados no painel/);
  await bt.click();
  const img = conv.locator('.cv-midia img');
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
  expect(await img.getAttribute('src')).toMatch(/^blob:/);
  const baixar = conv.locator('.cv-midia a.cv-midia-baixar');
  await expect(baixar).toHaveAttribute('download', /^foto-\d\d-\d\d-\d{4}\.png$/);
  expect(pedidos.length).toBe(1);
  // áudio do contato sem cadastro
  if (!(await page.locator('.cv-split').count())) await page.getByRole('button', { name: '‹ Voltar' }).click();
  await lista.locator('.cv-item', { hasText: 'Contato sem cadastro' }).click();
  await conv.getByRole('button', { name: 'Ouvir áudio', exact: true }).click();
  await expect(conv.locator('.cv-midia audio')).toHaveCount(1);
  await expect(conv.locator('.cv-midia a.cv-midia-baixar')).toHaveAttribute('download', /^audio-.*\.wav$/);
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(sw - cw).toBeLessThanOrEqual(2);
  expect(erros).toEqual([]);
});

test('CONV-15: a ligação cai ao buscar o áudio (internet ou firewall que bloqueia áudio) → tenta de novo sozinho; caindo de novo, a mensagem explica', async ({ page }) => {
  let n = 0, quebrar = 1;
  await page.route('**/conversas/midia**', (rota) => { n++; return n <= quebrar ? rota.abort('connectionreset') : rota.continue(); });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item', { hasText: 'Contato sem cadastro' }).click();
  const conv = page.locator('.cv-conversa');
  // 1) cai uma vez: a segunda tentativa traz o áudio, sem erro na tela
  await conv.getByRole('button', { name: 'Ouvir áudio', exact: true }).click();
  await expect(conv.locator('.cv-midia audio')).toHaveCount(1, { timeout: 10000 });
  expect(n).toBe(2);
  await expect(conv.locator('.cv-midia-erro')).toHaveCount(0);
  // 2) cai sempre: depois de 2 tentativas, a mensagem diz o que pode ser e o botão volta
  await page.reload();
  n = 0; quebrar = 99;
  const lista2 = await abrirTela(page);
  await lista2.locator('.cv-item', { hasText: 'Contato sem cadastro' }).click();
  await conv.getByRole('button', { name: 'Ouvir áudio', exact: true }).click();
  await expect(conv.locator('.cv-midia-erro')).toContainText('A conexão caiu ao buscar o áudio', { timeout: 10000 });
  await expect(conv.locator('.cv-midia-erro')).toContainText('firewall');
  expect(n).toBe(2);
  await expect(conv.getByRole('button', { name: 'Ouvir áudio', exact: true })).toBeEnabled();
});

test('CEL-NOME-03: com "Nome nas mensagens", a conversa mostra Paulo no topo, na lista e nas mensagens dele, com "cadastro: <nome da fidelidade>" embaixo; Ver cliente abre o cadastro da fidelidade com "WhatsApp do Paulo"', async ({ page }) => {
  const lista = await abrirTela(page);
  const alvo = await page.evaluate(() => {
    const c = TS.cli.lista.find((x) => TS.foneConversa(x).length >= 12);
    const fone = TS.foneConversa(c);
    TS.cliApi.aplicarCelular(c.cpf, { cel: fone, em: new Date().toISOString(), por: 'teste', antigo: '' });
    TS.cliApi.nomearCelular(c.cpf, 'Paulo');
    return { nome: c.nome, cpf: c.cpf };
  });
  // a lista se refaz ao trocar de aba
  await page.locator('.cv-col-lista .seg button').nth(1).click();
  await page.locator('.cv-col-lista .seg button').first().click();
  const it = lista.locator('.cv-item', { hasText: 'cadastro: ' + alvo.nome }).first();
  await expect(it.locator('.cv-item-nome')).toHaveText('Paulo');
  await it.click();
  const conv = page.locator('.cv-conversa');
  await expect(conv.locator('.cv-nome')).toHaveText('Paulo');
  await expect(conv.locator('.cv-cad')).toHaveText('cadastro: ' + alvo.nome);
  await conv.getByRole('button', { name: '👤 Ficha' }).click();
  const fichaJ = page.getByRole('dialog', { name: 'Ficha do cliente' });
  await expect(fichaJ.getByRole('button', { name: 'Mensagens para: Paulo' })).toBeVisible();
  // Ver cliente: o cadastro da fidelidade, com o WhatsApp do Paulo
  await fichaJ.getByRole('button', { name: 'Ver cliente' }).click();
  await expect(page.locator('.cel-de').first()).toContainText('WhatsApp do Paulo');
});

test('CONV-RESP-05: responder pela conversa — escreve, envia e a resposta aparece na conversa (na apresentação, sem enviar nada)', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const lista = await abrirTela(page);
  const nome = await page.evaluate(() => TS.cli.lista.filter((c) => TS.foneConversa(c).length >= 12)[0].nome);
  await lista.locator('.cv-item', { hasText: nome }).first().click();
  const conv = page.locator('.cv-conversa');
  const caixa = conv.locator('.cv-resp textarea');
  await caixa.fill('Temos sim! Separo um pacote para você?');
  await conv.locator('.cv-resp').getByRole('button', { name: 'Enviar' }).click();
  const bolha = conv.locator('.cv-msg.eu', { hasText: 'Temos sim! Separo um pacote para você?' });
  await expect(bolha).toBeVisible();
  await expect(bolha).toContainText('apresentação, nada foi enviado');
  await expect(conv.locator('.cv-resp textarea')).toHaveValue('');
  expect(erros).toEqual([]);
});

test('CONV-DIV-01: resposta maior que 2.000 caracteres sai em várias mensagens, cortadas entre os itens', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const pedidos = [];
  await page.route('**/api/demo/conversas/responder', async (route) => { pedidos.push(route.request().postDataJSON().texto); await route.continue(); });
  const lista = await abrirTela(page);
  const nome = await page.evaluate(() => TS.cli.lista.filter((c) => TS.foneConversa(c).length >= 12)[0].nome);
  await lista.locator('.cv-item', { hasText: nome }).first().click();
  const conv = page.locator('.cv-conversa');
  const itens = Array.from({ length: 9 }, (_, i) => `• *Chá ${i + 1}* — 100 g R$ 50,00\n   *Ingredientes:* ${'canela, cravo, gengibre e laranja. '.repeat(6).trim()}`);
  const texto = ['Temos sim! Com canela:', ...itens, 'Qual prefere? Posso separar 😊'].join('\n');
  expect(texto.length).toBeGreaterThan(2000);
  const caixa = conv.locator('.cv-resp textarea');
  await caixa.fill(texto);
  const n = await page.evaluate((t) => TS.dividirResposta(t).length, texto);
  expect(n).toBeGreaterThan(1);
  await expect(conv.locator('.cv-resp-partes')).toContainText(`Vai em ${n} mensagens`);
  await conv.locator('.cv-resp').getByRole('button', { name: `Enviar (${n})` }).click();
  await expect.poll(() => pedidos.length).toBe(n);
  for (const p of pedidos) {
    expect(p.length).toBeLessThanOrEqual(2000);
    expect(p.split('\n')[0].startsWith('   ')).toBe(false); // nenhum item partido: a parte não começa no meio dele
  }
  expect(pedidos.join('\n')).toBe(texto); // nada some nem se repete
  await expect(conv.locator('.cv-resp textarea')).toHaveValue('');
  expect(erros).toEqual([]);
});

test('ZAP-TRAVA-01: WhatsApp que parou de receber — aviso com o buraco e o botão "Religar o WhatsApp" (na apresentação só avisa)', async ({ page }) => {
  await page.route(/\/api\/demo\/conversas\?/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    j.travou = { em: j.buscadoEm, desde: '2026-12-13T23:04:00.000Z', voltouEm: '2026-12-14T12:01:00.000Z', motivo: 'aviso', estado: 'ok', mensagens: 42 };
    await route.fulfill({ response: r, json: j });
  });
  await abrirTela(page);
  const aviso = page.locator('[data-cv-travou]');
  await expect(aviso).toContainText('parou de receber mensagens e foi religado');
  await expect(aviso).toContainText('as 42 mensagens entre 13/12 20:04 e 14/12 09:01 foram trazidas');
  const bt = page.getByRole('button', { name: '⟳ Religar o WhatsApp' });
  await bt.scrollIntoViewIfNeeded();
  await expect(bt).toBeEnabled();
  await bt.click();
  await expect(page.locator('body')).toContainText('Na apresentação nada é salvo');
});

test('EST-CONV-01: produto citado na conversa (com erro de digitação) mostra o estoque; "Responder temos" escreve na caixa; acabou leva à Lista de espera', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const u = j.mensagens[j.mensagens.length - 1];
    j.mensagens.push({ id: 'est1', deMim: false, em: new Date(Date.parse(u.em) + 60e3).toISOString(), tipo: 'texto', texto: 'Oi! Tem rooibos paradize?' });
    await route.fulfill({ response: r, json: j });
  });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const est = await abrirEst(page);
  await expect(est).toContainText('No estoque');
  await expect(est.locator('.cv-est-chip', { hasText: 'Rooibos Paradise' }).first()).toBeVisible();
  await expect(page.locator('mark.cv-est-m', { hasText: 'paradize' })).toBeVisible();
  await expect(est).not.toContainText(/custo/i);
  await est.locator('.cv-est-chip', { hasText: /^Rooibos Paradise\s*\d/ }).first().click();
  await est.getByRole('button', { name: 'Responder "temos"' }).click();
  await expect(page.locator('.cv-resp-txt')).toHaveValue(/^Temos sim! \*Rooibos Paradise\*.*Quer que eu separe\?/s);
  // consultar outro produto: o que acabou leva à Lista de espera com o cliente e o produto
  const acabou = await page.evaluate(async () => { const r = await (await fetch('/api/demo/conversas/estoque?loja=' + encodeURIComponent(TS.state.loja))).json(); const it = r.itens.find((i) => i.situacao === 'acabou'); return it && it.desc; });
  test.skip(!acabou, 'a loja fictícia não tem produto zerado');
  await est.getByRole('button', { name: '🔎 outro' }).click();
  await est.locator('.cv-est-busca').fill(acabou);
  await expect(est.locator('.cv-est-det')).toContainText('acabou');
  await est.getByRole('button', { name: 'Anotar na lista de espera' }).click();
  await expect(page.locator('.esp-form')).toBeVisible();
  await expect(page.locator('.esp-form .cp-prod-chips')).toContainText(acabou);
  expect(erros).toEqual([]);
});

test('EST-CONV-02: perguntou pelo ingrediente → lista dos chás com estoque; a pessoa marca e "Responder com os escolhidos" escreve na caixa', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const u = j.mensagens[j.mensagens.length - 1];
    j.mensagens.push({ id: 'ing1', deMim: false, em: new Date(Date.parse(u.em) + 60e3).toISOString(), tipo: 'texto', texto: 'Boa tarde! Vocês têm chás com camumila?' });
    await route.fulfill({ response: r, json: j });
  });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const est = await abrirEst(page);
  const chip = est.locator('.cv-est-chip.assunto', { hasText: 'com camomila' });
  await expect(chip).toBeVisible();
  await expect(page.locator('mark.cv-est-m', { hasText: 'camumila' })).toBeVisible();
  if (!(await chip.evaluate((el) => el.classList.contains('on')))) await chip.click();
  const ass = est.locator('.cv-est-ass');
  await expect(ass).toContainText('Chás com camomila');
  await expect(est).not.toContainText(/custo/i);
  const marcados = ass.locator('input[type=checkbox]:checked');
  expect(await marcados.count()).toBeGreaterThan(0);
  await ass.getByRole('button', { name: 'Responder com os escolhidos' }).click();
  await expect(page.locator('.cv-resp-txt')).toHaveValue(/^Temos sim! Com camomila:\n• .+\nQual prefere\? Posso separar/s);
  expect(erros).toEqual([]);
});

test('CONV-RAPIDO-01: chega mensagem nova enquanto a pessoa escreve — a caixa de resposta não é refeita (texto, cursor e foco ficam)', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  let nova = false;
  await page.route(/\/api\/demo\/conversas\?/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    if (nova && j.conversas[1]) { j.conversas[1].n += 1; j.conversas[1].ult = { ...j.conversas[1].ult, em: new Date().toISOString(), texto: 'Mais uma coisa', deMim: false }; }
    expect(j.atualizaSeg).toBe(4);
    await route.fulfill({ response: r, json: j });
  });
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    if (nova) { const u = j.mensagens[j.mensagens.length - 1]; j.mensagens.push({ id: 'nova1', deMim: false, em: new Date(Date.parse(u.em) + 60e3).toISOString(), tipo: 'texto', texto: 'Mais uma coisa: vocês abrem domingo?' }); }
    await route.fulfill({ response: r, json: j });
  });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const ta = page.locator('.cv-resp-txt');
  await ta.click();
  await ta.pressSequentially('Oi! Temos sim');
  await ta.evaluate((el) => { el.dataset.marca = 'mesma'; el.setSelectionRange(3, 3); });
  nova = true;
  await expect(page.locator('.cv-msg', { hasText: 'vocês abrem domingo?' })).toBeVisible({ timeout: 15000 });
  await expect(ta).toHaveValue('Oi! Temos sim');
  expect(await ta.evaluate((el) => [el.dataset.marca, document.activeElement === el, el.selectionStart])).toEqual(['mesma', true, 3]);
  expect(erros).toEqual([]);
});

test('EST-CONV-03: o ✕ fecha a consulta do estoque até o cliente escrever de novo (e não volta ao reabrir a conversa)', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  let outra = false;
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const u = j.mensagens[j.mensagens.length - 1];
    j.mensagens.push({ id: 'fx1', deMim: false, em: new Date(Date.parse(u.em) + 60e3).toISOString(), tipo: 'texto', texto: 'Tem rooibos paradise?' });
    if (outra) j.mensagens.push({ id: 'fx2', deMim: false, em: new Date(Date.parse(u.em) + 120e3).toISOString(), tipo: 'texto', texto: 'E camomila?' });
    await route.fulfill({ response: r, json: j });
  });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const est = await abrirEst(page);
  await expect(est.locator('.cv-est-chip', { hasText: 'Rooibos Paradise' }).first()).toBeVisible();
  await est.getByRole('button', { name: 'Fechar esta consulta' }).click();
  await expect(est.locator('.cv-est-chip', { hasText: 'Rooibos Paradise' })).toHaveCount(0);
  await expect(est).toBeHidden(); // CONV-LAYOUT-01: sem consulta, o quadro some e fica o "📦 Estoque" da barra
  await expect(page.locator('.cv-acoes-resp .cv-estoque')).toBeVisible();
  await expect(page.locator('mark.cv-est-m')).toHaveCount(0);
  // reabre a conversa: continua fechada
  await page.reload();
  const lista2 = await abrirTela(page);
  await lista2.locator('.cv-item').nth(1).click();
  await expect(page.locator('.cv-acoes-resp .cv-estoque')).toBeVisible();
  await expect(page.locator('[data-cv-est]')).toBeHidden();
  await expect(page.locator('[data-cv-est] .cv-est-chip', { hasText: 'Rooibos Paradise' })).toHaveCount(0);
  // o cliente escreveu de novo: a consulta volta
  outra = true;
  await page.reload();
  const lista3 = await abrirTela(page);
  await lista3.locator('.cv-item').nth(1).click();
  await expect(page.locator('[data-cv-est].cv-est-novo .cv-est-resumo')).toContainText(/camomila/i); // EST-CONV-11: volta fechada e em dourado
  expect(erros).toEqual([]);
});

test('EST-CONV-04: "com preço" desmarcado tira o preço da resposta pronta (fica guardado); responder fecha a lista e devolve o espaço da conversa', async ({ page }) => {
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const u = j.mensagens[j.mensagens.length - 1];
    j.mensagens.push({ id: 'pr1', deMim: false, em: new Date(Date.parse(u.em) + 60e3).toISOString(), tipo: 'texto', texto: 'Vocês têm chás com camomila?' });
    await route.fulfill({ response: r, json: j });
  });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const est = await abrirEst(page);
  const chip = est.locator('.cv-est-chip.assunto', { hasText: 'com camomila' });
  if (!(await chip.evaluate((el) => el.classList.contains('on')))) await chip.click();
  const ass = est.locator('.cv-est-ass');
  const alt = await ass.locator('.cv-est-its').evaluate((el) => el.getBoundingClientRect().height);
  expect(alt).toBeLessThanOrEqual(160);
  await ass.getByText('com preço').click();
  await ass.getByRole('button', { name: 'Responder com os escolhidos' }).click();
  const v = await page.locator('.cv-resp-txt').inputValue();
  expect(v).toMatch(/^Temos sim! Com camomila:\n• /);
  expect(v).not.toMatch(/R\$/);
  await expect(est.locator('.cv-est-ass')).toHaveCount(0);
  // a escolha fica: de novo, já vem desmarcado
  await chip.click();
  await expect(est.locator('.cv-est-ass .cv-est-preco-cb')).not.toBeChecked();
});

test('EST-CONV-05: já respondida, a consulta vem recolhida numa linha; nome inteiro não traz o chip do ingrediente; "🔎 outro" acha ingrediente e efeito', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const t = Date.parse(j.mensagens[j.mensagens.length - 1].em);
    j.mensagens.push({ id: 'rc1', deMim: false, em: new Date(t + 60e3).toISOString(), tipo: 'texto', texto: 'Tem Rooibus paradize ?' },
      { id: 'rc2', deMim: true, em: new Date(t + 120e3).toISOString(), tipo: 'texto', texto: 'Sim' });
    await route.fulfill({ response: r, json: j });
  });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const est = page.locator('[data-cv-est]');
  await expect(est.locator('.cv-est-resumo')).toHaveText(/^Rooibos Paradise\b.* · respondido$/);
  await expect(est).not.toHaveClass(/cv-est-novo/); // já respondida: nada de novo
  await expect(est.locator('.cv-est-det')).toBeHidden();
  await est.getByRole('button', { name: '▾ Abrir' }).click();
  await expect(est.locator('.cv-est-chip', { hasText: /^Rooibos Paradise\s*\d/ }).first()).toBeVisible();
  await expect(est.locator('.cv-est-chip.assunto', { hasText: 'com rooibos' })).toHaveCount(0);
  await est.getByRole('button', { name: '🔎 outro' }).click();
  await est.locator('.cv-est-busca').fill('dormir');
  await expect(est.locator('.cv-est-chip.assunto', { hasText: 'Sono' })).toBeVisible();
  await expect(est.locator('.cv-est-ass')).toContainText('Chás para "Sono"');
  expect(erros).toEqual([]);
});

/** o livre do Rooibos Paradise na apresentação (kg), para o teste não depender do estoque sorteado */
async function livreParadise(page, kg, minimo = 0) {
  await page.route(/\/api\/demo\/conversas\/estoque/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    for (const x of j.itens || []) if (/rooibos paradise/i.test(x.desc) && x.un === 'kg') Object.assign(x, { qtd: kg, situacao: kg > 0.7 ? 'tem' : 'pouco' });
      else if (minimo && x.un === 'kg' && x.qtd < minimo) Object.assign(x, { qtd: minimo, situacao: 'tem' });
    await route.fulfill({ response: r, json: j });
  });
}

test('EST-CONV-06: com preço, a pessoa escolhe os tamanhos (50 g … 1 kg) que vão na resposta; a escolha fica guardada', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const u = j.mensagens[j.mensagens.length - 1];
    j.mensagens.push({ id: 'tm1', deMim: false, em: new Date(Date.parse(u.em) + 60e3).toISOString(), tipo: 'texto', texto: 'Tem rooibos paradise?' });
    await route.fulfill({ response: r, json: j });
  });
  await livreParadise(page, 5, 2); // e os chás "para dormir" com 1 kg: o estoque sorteado muda com o dia (caiu nas noites de 18 e 19/12/2026)
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const est = await abrirEst(page);
  await est.locator('.cv-est-chip', { hasText: /^Rooibos Paradise\s*\d/ }).first().click();
  const tams = est.locator('.cv-est-det .cv-est-tams');
  await expect(tams).toBeVisible();
  await expect(tams.locator('.cv-est-tam.on')).toHaveText([/100 g/]);
  await tams.locator('.cv-est-tam', { hasText: /^50 g/ }).click();
  await tams.locator('.cv-est-tam', { hasText: /^1 kg/ }).click();
  await est.getByRole('button', { name: 'Responder "temos"' }).click();
  await expect(page.locator('.cv-resp-txt')).toHaveValue(/^Temos sim! \*Rooibos Paradise\*: 50 g R\$\s[\d.,]+ · 100 g R\$\s[\d.,]+ · 1 kg R\$\s[\d.,]+\.\s.*Quer que eu separe\?/s);
  // a escolha fica para a próxima: na lista do assunto, os mesmos tamanhos vêm marcados
  await est.getByRole('button', { name: '🔎 outro' }).click();
  await est.locator('.cv-est-busca').fill('dormir');
  await expect(est.locator('.cv-est-ass .cv-est-tam.on')).toHaveText([/50 g/, /100 g/, /1 kg/]);
  expect(erros).toEqual([]);
});

test('EST-CONV-07: o vendedor escolhe as partes da ficha do site (ingredientes, benefícios…) que vão na resposta do chá', async ({ page }) => {
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const u = j.mensagens[j.mensagens.length - 1];
    j.mensagens.push({ id: 'fi1', deMim: false, em: new Date(Date.parse(u.em) + 60e3).toISOString(), tipo: 'texto', texto: 'O que vai no rooibos paradise?' });
    await route.fulfill({ response: r, json: j });
  });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const est = await abrirEst(page);
  await est.locator('.cv-est-chip', { hasText: /^Rooibos Paradise\s*\d/ }).first().click();
  const fic = est.locator('.cv-est-ficha');
  await expect(fic.getByRole('checkbox', { name: 'ingredientes' })).toBeChecked();
  await fic.getByRole('checkbox', { name: 'benefícios' }).check();
  await est.locator('.cv-est-preco', { hasText: 'com preço' }).locator('input').uncheck();
  await est.getByRole('button', { name: 'Responder "temos"' }).click();
  const v = await page.locator('.cv-resp-txt').inputValue();
  expect(v).toMatch(/^Temos sim! \*Rooibos Paradise\*\.\n\*Ingredientes:\* .+\n\*Benefícios:\* .+\nQuer que eu separe\? 😊$/);
  expect(v).not.toMatch(/R\$/);
});

test('EST-CONV-08: "🔎 outro" com o nome do chá abre o chá (não o ingrediente do nome); a lista de chás também tem a ficha na resposta', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const u = j.mensagens[j.mensagens.length - 1];
    j.mensagens.push({ id: 'bs1', deMim: false, em: new Date(Date.parse(u.em) + 60e3).toISOString(), tipo: 'texto', texto: 'Tem rooibos paradise?' });
    await route.fulfill({ response: r, json: j });
  });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const est = await abrirEst(page);
  await est.getByRole('button', { name: '🔎 outro' }).click();
  await est.locator('.cv-est-busca').fill('rooibos paradi');
  await expect(est.locator('.cv-est-det')).toContainText('Rooibos Paradise');
  await expect(est.locator('.cv-est-chip.assunto', { hasText: 'com rooibos' })).toHaveCount(0);
  await expect(est.locator('.cv-est-det .cv-est-ficha')).toBeVisible();
  // a lista de um assunto: as mesmas caixinhas da ficha, uma linha por chá marcado
  await est.locator('.cv-est-busca').fill('dormir');
  const ass = est.locator('.cv-est-ass');
  await expect(ass).toBeVisible();
  const fic = ass.locator('.cv-est-ficha');
  await expect(fic.getByRole('checkbox', { name: 'ingredientes' })).toBeChecked();
  await ass.locator('.cv-est-preco', { hasText: 'com preço' }).locator('input').uncheck();
  await ass.getByRole('button', { name: 'Responder com os escolhidos' }).click();
  const v = await page.locator('.cv-resp-txt').inputValue();
  expect(v).toMatch(/^Temos sim! Para .+:\n• \*[^*\n]+\*.*\n   \*Ingredientes:\* .+/);
  expect(v).toMatch(/Qual prefere\? Posso separar 😊$/);
  expect(erros).toEqual([]);
});

test('EST-CONV-09: pacote maior que o estoque livre do chá fica apagado e não vai na resposta', async ({ page }) => {
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const u = j.mensagens[j.mensagens.length - 1];
    j.mensagens.push({ id: 'pk1', deMim: false, em: new Date(Date.parse(u.em) + 60e3).toISOString(), tipo: 'texto', texto: 'Tem rooibos paradise?' });
    await route.fulfill({ response: r, json: j });
  });
  await livreParadise(page, 0.3);
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const est = await abrirEst(page);
  await est.locator('.cv-est-chip', { hasText: /^Rooibos Paradise\s*\d/ }).first().click();
  const tams = est.locator('.cv-est-det .cv-est-tams');
  await expect(tams).toBeVisible();
  await expect(tams.locator('.cv-est-tam', { hasText: /^1 kg/ })).toBeDisabled();
  await expect(tams.locator('.cv-est-tam', { hasText: /^500 g/ })).toBeDisabled();
  await expect(tams.locator('.cv-est-tam', { hasText: /^1 kg/ })).toContainText('sem estoque');
  await expect(tams.locator('.cv-est-tam', { hasText: /^100 g/ })).toBeEnabled();
  await est.getByRole('button', { name: 'Responder "temos"' }).click();
  const v = await page.locator('.cv-resp-txt').inputValue();
  expect(v).not.toMatch(/1 kg|500 g/);
});

test('EST-CONV-11: a sugestão do estoque chega fechada em dourado (NOVO); aberta perde o dourado e ganha Minimizar; fechada fica assim', async ({ page }, info) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const u = j.mensagens[j.mensagens.length - 1];
    j.mensagens.push({ id: 'nv1', deMim: false, em: new Date(Date.parse(u.em) + 60e3).toISOString(), tipo: 'texto', texto: 'Oi! Tem rooibos paradize?' });
    await route.fulfill({ response: r, json: j });
  });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const est = page.locator('[data-cv-est]');
  await expect(est).toHaveClass(/cv-est-novo/);
  await expect(est.locator('.cv-est-selo')).toHaveText('NOVO');
  await expect(est.locator('.cv-est-resumo')).toContainText('Rooibos Paradise');
  await expect(est.locator('.cv-est-det')).toBeHidden();
  await est.getByRole('button', { name: '▾ Abrir' }).click();
  await expect(est).not.toHaveClass(/cv-est-novo/);
  await expect(est.locator('.cv-est-chip', { hasText: /^Rooibos Paradise\s*\d/ }).first()).toBeVisible();
  await est.getByRole('button', { name: 'Minimizar' }).click();
  await expect(est).toHaveClass(/cv-est-min/);
  await expect(est).not.toHaveClass(/cv-est-novo/);
  await expect(est.locator('.cv-est-selo')).toHaveCount(0);
  // volta para a conversa: continua fechada e sem o dourado
  if (/celular/.test(info.project.name)) await page.getByRole('button', { name: '‹ Voltar' }).click(); // a conversa fica no lugar da lista
  else await lista.locator('.cv-item').nth(0).click();
  await expect(lista.locator('.cv-item').nth(1)).toBeVisible();
  await lista.locator('.cv-item').nth(1).click();
  await expect(page.locator('[data-cv-est]')).toHaveClass(/cv-est-min/);
  await expect(page.locator('[data-cv-est]')).not.toHaveClass(/cv-est-novo/);
  expect(erros).toEqual([]);
});

test('CONV-LAYOUT-01 / CONV-CAT-01: topo numa linha com "👤 Ficha"; "📖 Catálogo" põe o link do catálogo (loja ou Espaço Gourmet) na resposta, sem enviar', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const lista = await abrirTela(page);
  // um cliente da lista que está na fidelidade (os fictícios mudam com a data; quem não está não mostra pontos)
  await expect(lista.locator('.cv-item').first()).toBeVisible();
  const nome = await lista.locator('.cv-item').evaluateAll((els) => { const l = TS.cli.lista.filter((c) => c.fx && TS.foneConversa(c).length >= 12); for (const e of els) { const c = l.find((x) => e.textContent.includes(x.nome)); if (c) return c.nome; } return null; });
  expect(nome, 'há conversa com cliente da fidelidade').toBeTruthy();
  await lista.locator('.cv-item', { hasText: nome }).first().click();
  const conv = page.locator('.cv-conversa');
  // nome numa linha só (cortado com "…"), telefone e pontos embaixo
  const nm = await conv.locator('.cv-nome').evaluate((e) => getComputedStyle(e).whiteSpace);
  expect(nm).toBe('nowrap');
  await expect(conv.locator('.cv-fone')).toContainText('pts');
  // a Ficha junta o nome inteiro e as ações do cadastro
  await conv.getByRole('button', { name: '👤 Ficha' }).click();
  const ficha = page.getByRole('dialog', { name: 'Ficha do cliente' });
  await expect(ficha.locator('h3')).toHaveText(nome);
  await expect(ficha.getByRole('button', { name: 'É outro cliente?' })).toBeVisible();
  await ficha.getByRole('button', { name: 'Fechar' }).click();
  await expect(ficha).toHaveCount(0);
  // 📖 Catálogo → Espaço Gourmet: a frase e o link (com v=eg) na caixa; nada foi enviado
  const barra = conv.locator('.cv-acoes-resp');
  await barra.getByRole('button', { name: '📖 Catálogo' }).click();
  const folha = page.getByRole('dialog', { name: '📖 Mandar o catálogo' });
  await expect(folha).toContainText('Catálogo da loja');
  await folha.locator('.folha-op[data-v=eg]').click();
  const ta = conv.locator('.cv-resp-txt');
  await expect(ta).toHaveValue(/Espaço Gourmet: http.*\/catalogo\/demo\?.*v=eg/);
  await expect(conv.locator('.cv-msg.eu .cv-meta', { hasText: 'apresentação, nada foi enviado' })).toHaveCount(0);
  // o link abre a aba do Espaço Gourmet
  const url = (await ta.inputValue()).match(/https?:\S+/)[0];
  const html = await (await page.request.get(url)).text();
  expect(html).toMatch(/id="v-eg"[^>]*checked/);
  // catálogo da loja: entra numa linha nova, sem apagar o que já estava escrito
  await barra.getByRole('button', { name: '📖 Catálogo' }).click();
  await page.getByRole('dialog', { name: '📖 Mandar o catálogo' }).locator('.folha-op[data-v=loja]').click();
  await expect(ta).toHaveValue(/v=eg\nDá uma olhada nos chás que temos hoje: http/);
  // 📦 Estoque abre a consulta do estoque
  await barra.getByRole('button', { name: '📦 Estoque' }).click();
  await expect(page.locator('[data-cv-est]')).toBeVisible();
  expect(erros).toEqual([]);
});

test('ESP-CONV-01: a conversa de quem está na Lista de espera mostra "⏳ Esperando…" ao abrir; a janela lista cada produto e o aviso pede confirmação', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const lista = await abrirTela(page);
  const n = await lista.locator('.cv-item').count();
  const chip = page.locator('.cv-conversa .cv-esp-chip');
  let achou = false;
  for (let i = 0; i < n && !achou; i++) {
    if (await page.locator('.cp-acoes').getByRole('button', { name: '‹ Voltar' }).count()) await page.locator('.cp-acoes').getByRole('button', { name: '‹ Voltar' }).click();
    await lista.locator('.cv-item').nth(i).click();
    await expect(page.locator('.cv-conversa .cv-msgs')).toBeVisible();
    await page.waitForTimeout(300);
    achou = (await chip.count()) > 0;
  }
  expect(achou, 'a apresentação tem uma conversa de quem espera produto').toBe(true);
  // sem o cliente falar do produto: a etiqueta aparece sozinha, com quantos e quantos chegaram
  await expect(chip).toHaveText(/⏳ Esperando 3 produtos · 1 chegou/);
  await chip.click();
  const jan = page.locator('.cv-esp-jan');
  await expect(jan.locator('.cv-esp-it')).toHaveCount(3);
  await expect(jan.locator('.cv-esp-it').first()).toHaveAttribute('data-st', 'chegou'); // o que chegou primeiro
  await expect(jan.locator('.cv-esp-it[data-st="esperando"]')).toContainText(/há \d+ dias/);
  await expect(jan.locator('.cv-esp-it[data-st="avisado"]')).toContainText(/avisado em/);
  await jan.getByRole('button', { name: 'Avisar que chegou' }).click();
  const conf = page.locator('.ts-aviso-bg').filter({ hasText: 'Enviar o aviso de que chegou?' });
  await expect(conf).toContainText('que você pediu chegou');
  await conf.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.locator('.ts-aviso-bg')).toContainText('Na apresentação nada é enviado');
  expect(erros).toEqual([]);
});

test('EST-CONV-13 / EST-CONV-12: "🔎 outro" com vários produtos dá para marcar mais de um (continua marcado na próxima busca); "📷 Enviar com foto" manda uma foto por chá com a descrição', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const pedidos = [];
  await page.route('**/api/demo/conversas/responder-foto', async (route) => { pedidos.push(route.request().postDataJSON()); await route.continue(); });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  await page.locator('.cv-acoes-resp').getByRole('button', { name: '📦 Estoque' }).click();
  const est = page.locator('[data-cv-est]');
  const busca = est.locator('.cv-est-busca');
  if (!(await busca.isVisible())) await est.locator('.cv-est-chip.mais').click();
  // dois produtos de busca diferentes, com foto (os envasados da apresentação têm foto desenhada)
  const [a, b] = await page.evaluate(async () => {
    await TS.foto.carregar();
    const r = await (await fetch('/api/demo/conversas/estoque?loja=' + encodeURIComponent(TS.state.loja))).json();
    const ok = r.itens.filter((i) => i.situacao !== 'acabou' && i.un !== 'kg' && TS.foto.de(i.cod, i.desc));
    const palavra = (x) => x.desc.split(/\s+/).find((w) => w.length >= 5 && r.itens.filter((y) => y.desc.toLowerCase().includes(w.toLowerCase())).length > 1);
    const x = ok.find((i) => palavra(i)), y = ok.find((i) => palavra(i) && palavra(i).toLowerCase() !== palavra(x).toLowerCase() && !i.desc.toLowerCase().includes(palavra(x).toLowerCase()));
    return [x && { cod: x.cod, q: palavra(x) }, y && { cod: y.cod, q: palavra(y) }];
  });
  expect(a && b, 'a apresentação precisa de dois produtos com foto').toBeTruthy();
  // a conversa pode abrir com chás já marcados pela sugestão do assunto: começa sem nenhum
  const marcados = est.locator('.cv-est-it input:checked');
  for (let i = 0; i < 10 && await marcados.count(); i++) await marcados.first().uncheck();
  await expect(marcados).toHaveCount(0);
  await busca.fill(a.q);
  await expect(est.locator('.cv-est-chip.assunto[aria-pressed="true"]')).toContainText('🔎');
  await est.locator(`.cv-est-it[data-cod="${a.cod}"] input`).check();
  await busca.fill(b.q);
  await expect(est.locator('.cv-est-sec').first()).toContainText('Marcados antes (1)');
  await expect(est.locator(`.cv-est-it[data-cod="${a.cod}"] input`)).toBeChecked(); // ficou marcado
  await est.locator(`.cv-est-it[data-cod="${b.cod}"] input`).check();
  await expect(est.locator('.cv-est-pe small')).toContainText('2 escolhidos');
  await est.getByRole('button', { name: '📷 Enviar com foto' }).click();
  const conf = page.locator('.ts-aviso-bg').filter({ hasText: 'Mandar 2 fotos' });
  await expect(conf.locator('.pr-fotos-conf li')).toHaveCount(2);
  await expect(conf.locator('.cv-foto-mini')).toHaveCount(2);
  expect(pedidos).toHaveLength(0); // nada sai antes de confirmar
  await conf.getByRole('button', { name: 'Mandar as fotos' }).click();
  await expect.poll(() => pedidos.length).toBe(2);
  for (const p of pedidos) { expect(p.tipo).toBe('cha'); expect(p.legenda).toMatch(/^\*[^*]+\*/); } // nome em negrito na legenda
  await expect(page.locator('.cv-resp-txt')).toHaveValue(/Qual prefere\? Posso separar 😊$/);
  await expect(page.locator('.cv-conversa .cv-msg.eu').filter({ hasText: '📷' })).toHaveCount(2);
  expect(erros).toEqual([]);
});

test('CONV-ALTO-01: no computador de tela baixa (1366×768), a conversa aberta ocupa a janela e as mensagens têm espaço', async ({ page }, info) => {
  test.skip(info.project.name.includes('celular'), 'só no computador');
  await page.setViewportSize({ width: 1366, height: 768 });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').first().click();
  await expect(page.locator('.cv-conversa .cv-msgs')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Math.round(document.querySelector('.cv-msgs').getBoundingClientRect().height))).toBeGreaterThanOrEqual(220);
  const pe = await page.evaluate(() => ({ fim: document.querySelector('.cv-split').getBoundingClientRect().bottom, alto: innerHeight, enviar: document.querySelector('.cv-resp').getBoundingClientRect().bottom }));
  expect(pe.fim).toBeLessThanOrEqual(pe.alto); // a caixa de resposta e o Enviar à vista, sem rolar a página
  expect(pe.enviar).toBeLessThanOrEqual(pe.alto);
});

test('EST-CONV-14: produtos parecidos — os com estoque primeiro e todos na lista (não só 6), pela mensagem e pelo "🔎 outro"', async ({ page }) => {
  const NOMES = ['Amalfi', 'Amber', 'Arasaris', 'Astral', 'Botanic', 'Coral', 'Dune', 'Fiji', 'Yoga Balance'];
  await page.route(/\/api\/demo\/conversas\/estoque/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const lista = j.itens || j.estoque || [];
    const base = lista.find((x) => x.un !== 'kg') || lista[0];
    NOMES.forEach((n, i) => lista.push({ ...base, cod: 'MUG' + i, desc: `INFUSOR MUG HARMONY ${n.toUpperCase()}`, situacao: i % 2 ? 'tem' : 'acabou', qtd: i % 2 ? 5 : 0, tamanhos: [] }));
    await route.fulfill({ response: r, json: j });
  });
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const u = j.mensagens[j.mensagens.length - 1];
    j.mensagens.push({ id: 'mug1', deMim: false, em: new Date(Date.parse(u.em) + 60e3).toISOString(), tipo: 'texto', texto: 'Tem o infusor mug harmony yoga balance?' });
    await route.fulfill({ response: r, json: j });
  });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const est = await abrirEst(page);
  const chips = est.locator('.cv-est-l .cv-est-chip:not(.assunto):not(.mais)');
  await expect(chips.first()).toHaveAttribute('title', /YOGA BALANCE/); // o que o cliente citou continua em primeiro
  await expect(chips.nth(1)).not.toContainText('acabou'); // depois, os com estoque
  // os que não couberam nos botões: a lista com todos
  const todos = est.locator('.cv-est-chip.assunto', { hasText: /\d+ produtos/ }).first();
  await todos.click();
  const n = await est.locator('.cv-est-ass .cv-est-it').count();
  expect(n).toBeGreaterThanOrEqual(9); // os 9 infusores e os outros "mug harmony" da loja: nenhum fica de fora
  await expect(est.locator('.cv-est-ass .cv-est-it').first()).not.toContainText('acabou');
  // "🔎 outro" com duas palavras que acham vários: a lista (não um produto só)
  await est.getByRole('button', { name: '🔎 outro' }).click();
  await est.locator('.cv-est-busca').fill('infusor mug');
  await expect(est.locator('.cv-est-chip.assunto', { hasText: '"infusor mug"' })).toBeVisible();
  await expect(est.locator('.cv-est-ass .cv-est-it[data-cod^="MUG"]')).toHaveCount(9);
  // EST-CONV-15: produto sem foto no site fica marcado "sem foto" antes de mandar
  await expect(est.locator('.cv-est-ass .cv-est-it[data-cod="MUG1"] .cv-est-semfoto')).toBeVisible();
  await expect(est.locator('.cv-est-ass .cv-est-it').first()).not.toContainText('acabou');
});

test('CONV-CIT-01: a cliente respondeu marcando uma mensagem → a marcada aparece em cima (de quem e o texto) e tocar leva até ela', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route(/\/api\/demo\/conversas\/mensagens/, async (route) => {
    const r = await route.fetch(); const j = await r.json();
    const u = j.mensagens[j.mensagens.length - 1];
    const t = (s) => new Date(Date.parse(u.em) + s * 60e3).toISOString();
    j.mensagens.push({ id: 'cit1', deMim: false, em: t(1), tipo: 'texto', texto: 'Esse mesmo, pode separar!', cit: { sid: 'd2', tipo: 'texto', texto: 'Que bom! Volte sempre 😊' } });
    j.mensagens.push({ id: 'cit2', deMim: false, em: t(2), tipo: 'texto', texto: 'E esse aqui?', cit: { sid: 'ANTIGA99', tipo: 'imagem', texto: '' } });
    await route.fulfill({ response: r, json: j });
  });
  const lista = await abrirTela(page);
  await lista.locator('.cv-item').nth(1).click();
  const conv = page.locator('.cv-conversa');
  const b1 = conv.locator('.cv-msg', { hasText: 'Esse mesmo, pode separar!' });
  const cit = b1.locator('.cv-cit');
  await expect(cit).toContainText('Loja');
  await expect(cit).toContainText('Que bom! Volte sempre');
  await cit.click();
  await expect(conv.locator('.cv-msg[data-id="d2"]')).toHaveClass(/cv-msg-luz/);
  // a marcada que não está entre as guardadas: mostra o que o WhatsApp mandou (aqui, uma foto) e não é botão
  const cit2 = conv.locator('.cv-msg', { hasText: 'E esse aqui?' }).locator('.cv-cit');
  await expect(cit2).toContainText('Mensagem marcada');
  await expect(cit2).toContainText('Foto');
  await expect(conv.locator('.cv-msg', { hasText: 'E esse aqui?' }).locator('button.cv-cit')).toHaveCount(0);
  expect(erros).toEqual([]);
});
