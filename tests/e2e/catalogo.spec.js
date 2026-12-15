const { test, expect } = require('./_base');

// Catálogo online de chás (CAT-01…): a tela Estoque → Compartilhar catálogo e a página pública da apresentação

test('CAT-06: Compartilhar catálogo mostra o link, as opções e marca funcionalidade', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
  await page.evaluate(() => { location.hash = '#catalogo'; });
  await expect(page.locator('.page-title')).toContainText('Compartilhar catálogo');
  await expect(page.locator('.heroi-col').first()).toContainText('No catálogo agora');
  const link = page.locator('.cat-link');
  await expect(link).toHaveValue(/\/catalogo\/demo\?loja=/);
  await expect(page.locator('a[data-acao=enviar]')).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=/);
  // sem foto: aviso com os nomes; ligar "Produtos sem foto" põe todos no catálogo
  await expect(page.locator('[data-aviso=sem-foto]')).toBeVisible();
  const antes = Number((await page.locator('.heroi-col').first().locator('.heroi-num').innerText()).replace(/\D/g, ''));
  await page.locator('input[data-op=semFoto]').check();
  await expect(page.locator('[data-aviso=sem-foto]')).toHaveCount(0);
  await expect.poll(async () => Number((await page.locator('.heroi-col').first().locator('.heroi-num').innerText()).replace(/\D/g, ''))).toBeGreaterThan(antes);
  await expect(link).toHaveValue(/semFoto=1/);
  // marcar uma funcionalidade num chá: passa a ser "da equipe" e "voltar ao site" desfaz
  const mob = await page.evaluate(() => matchMedia('(max-width: 860px)').matches);
  const item = mob ? page.locator('.lmob-it').first() : page.locator('.cat-t tbody tr').first();
  const chip = item.locator('.cat-f:not(.on)').first();
  const nome = await chip.innerText();
  await chip.click();
  const item2 = mob ? page.locator('.lmob-it').first() : page.locator('.cat-t tbody tr').first();
  await expect(item2.locator('.cat-f.on', { hasText: nome })).toBeVisible();
  await expect(item2.getByRole('button', { name: 'voltar ao site' })).toBeVisible();
  // a lista de funcionalidades: criar uma nova
  await page.locator('[data-acao=editar-lista]').click();
  await page.getByRole('textbox', { name: 'Nome da funcionalidade nova' }).fill('Gestantes');
  await page.getByRole('button', { name: '+ Criar' }).click();
  await expect(page.locator('.cat-lista')).toContainText('Gestantes');
  await expect(page.locator('.cat-f', { hasText: 'Gestantes' }).first()).toBeVisible();
});

test('CAT-11: "Ler as fichas agora" aparece para o dono e, na apresentação, só explica', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
  await page.evaluate(() => { location.hash = '#catalogo'; });
  const b = page.locator('[data-acao=fichas]');
  await expect(b).toHaveText('Ler as fichas agora');
  await b.click();
  await expect(page.locator('.ts-aviso-bg')).toContainText('fichas são fictícias');
});

test('CAT-12/13: a cliente escolhe os chás, busca por ingrediente sem perder a escolha e envia a lista', async ({ page }) => {
  await page.goto('/catalogo/demo?loja=demo-centro');
  const quero = page.locator('.vista-tipo label.sel:visible');
  // sem nada escolhido: só o botão geral (o "Enviar" aparece com o 1º chá escolhido)
  await expect(page.locator('button.env')).toBeHidden();
  // CAT-13: escolher não leva a página de volta ao topo (a caixa escondida fica fixa na tela)
  await quero.nth(16).scrollIntoViewIfNeeded();
  const antes = await page.evaluate(() => scrollY);
  expect(antes).toBeGreaterThan(200);
  await quero.nth(16).click();
  await expect(quero.nth(16)).toContainText('Escolhido');
  expect(Math.abs(await page.evaluate(() => scrollY) - antes)).toBeLessThan(50);
  await quero.nth(16).click(); // tira de novo
  await quero.nth(0).click();
  await quero.nth(1).click();
  await expect(page.locator('.rod .esc')).toBeVisible();
  await expect(page.locator('.rod .chip:visible')).toHaveCount(2); // o número (2) é contador do CSS
  await page.locator('input[name=q]').fill('camomila');
  await page.locator('.busca button').first().click();
  await expect(page).toHaveURL(/q=camomila/);
  await expect(page.locator('.res')).toContainText('camomila');
  await expect(page.locator('.rod .chip:visible'), 'a busca não perde a escolha').toHaveCount(2);
  // CAT-13: a lista pronta abre na mesma aba; o WhatsApp abre pelo toque (na apresentação, nunca)
  await page.locator('button.env').click();
  await expect(page.locator('h1')).toHaveText('Sua lista está pronta');
  await expect(page.locator('pre')).toContainText('quero estes chás');
  await page.getByText('← Voltar ao catálogo').click();
  await expect(page.locator('.rod .chip:visible'), 'voltar mantém a escolha').toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('CAT-01/02/17: página pública da apresentação sem preço, sem quantidade, sem rolar para o lado e com os tipos recolhidos', async ({ page }) => {
  const r = await page.goto('/catalogo/demo?loja=demo-centro');
  expect(r.status()).toBe(200);
  expect(r.headers()['x-robots-tag']).toContain('noindex');
  expect(r.headers()['content-security-policy']).toContain("default-src 'none'");
  await expect(page.locator('h1')).toHaveText('Nossos chás e acessórios de hoje'); // CAT-14: com acessórios (opção ligada por padrão)
  for (const v of ['.vista-tipo', '.vista-func', 'header', 'footer']) await expect(page.locator(v).first()).not.toContainText(/R\$|\bkg\b|\bunidades em estoque\b/); // preço só na aba do Espaço Gourmet (CAT-18)
  await expect(page.locator('.vista-eg')).not.toContainText(/\bkg\b|\bunidades em estoque\b/);
  const larg = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(larg).toBeLessThanOrEqual(0);
  // trocar para "por funcionalidade" (sem JavaScript: rádio + CSS)
  await expect(page.locator('.vista-tipo')).toBeVisible();
  await page.locator('label[for=v-func]').first().click();
  await expect(page.locator('.vista-func')).toBeVisible();
  await expect(page.locator('.vista-tipo')).toBeHidden();
  // a ficha abre no próprio card
  await page.locator('label[for=v-tipo]').first().click();
  const cha = page.locator('.vista-tipo details.cha').first();
  await cha.locator('summary').click();
  await expect(cha.locator('.ficha')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // CAT-17: os tipos ficam recolhidos numa linha e abrem em grade; a busca fica presa no topo ao rolar
  const fil = page.locator('details.fil.at-tipo');
  await expect(fil.locator('.ats')).toBeHidden();
  await fil.locator('summary').click();
  await expect(fil.locator('.at', { hasText: 'Acessórios' })).toBeVisible();
  await fil.locator('.at', { hasText: 'Acessórios' }).click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(400);
  await expect(page.locator('.topo .busca input')).toBeInViewport();
  expect(await page.evaluate(() => document.querySelector('.topo').getBoundingClientRect().top)).toBe(0);
  // link que não existe: 404 com a frase para a cliente
  const r2 = await page.goto('/catalogo/AAAAAAAAAAAAAAAAAAAAAAAA');
  expect(r2.status()).toBe(404);
  await expect(page.locator('body')).toContainText('Peça o link novo à loja');
});

test('CAT-18: Espaço Gourmet na tela — marcar chá "☕ EG", tirar, item disponível, "Aparece em" e complemento', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
  await page.evaluate(() => { location.hash = '#catalogo'; });
  const card = page.locator('[data-card=eg]');
  // duas partes na tela: 🍃 Loja (abre nela) e ☕ Espaço Gourmet
  const abaLoja = page.locator('.cat-secoes button', { hasText: 'Loja' }), abaEg = page.locator('.cat-secoes button', { hasText: 'Espaço Gourmet' });
  await expect(page.locator('[data-acao=editar-lista]')).toBeVisible();
  await expect(card).toHaveCount(0);
  await abaEg.click();
  await expect(card).toBeVisible();
  await expect(page.locator('[data-acao=editar-lista]')).toHaveCount(0);
  await expect(card.locator('[data-eg-preco=xicara]')).toContainText('R$');
  const contar = async () => Number(/\((\d+)\)/.exec(await card.locator('.seg button').first().innerText())[1]);
  const antes = await contar();
  // o chip ☕ EG na tabela dos chás (aba Loja) marca o chá como servido no EG
  await abaLoja.click();
  await page.locator('.cat-f-eg:not(.on)').first().click();
  await abaEg.click();
  await expect.poll(contar).toBe(antes + 1);
  // tirar pela lista do quadro
  await card.locator('[data-eg-tirar]').first().click();
  await expect.poll(contar).toBe(antes);
  // comidas e bebidas: marcar disponível e trocar onde aparece
  await card.locator('.seg button').nth(1).click();
  // complemento (Adicional de Leite): a tela diz que ele vai dentro de cada chá
  await expect(card.locator('[data-eg-comp]').first()).toContainText('Aparece dentro de cada chá: "+ Adicional de');
  const fora = card.locator('input[data-eg-disp]:not(:checked)').first();
  const cod = await fora.getAttribute('data-eg-disp');
  await fora.click(); // o quadro se redesenha
  await expect(card.locator(`input[data-eg-disp="${cod}"]`)).toBeChecked();
  const sel = card.locator('select[data-eg-sec]').first();
  const cs = await sel.getAttribute('data-eg-sec'), v = await sel.inputValue();
  await sel.selectOption(v === 'beb' ? 'com' : 'beb');
  await expect(card.locator(`select[data-eg-sec="${cs}"]`)).toHaveValue(v === 'beb' ? 'com' : 'beb');
  // CAT-18: sem nada marcado a aba não aparece na página — o quadro avisa
  await expect(card.locator('[data-aviso=eg-vazio]')).toHaveCount(0);
  while (await card.locator('input[data-eg-disp]:checked').count()) await card.locator('input[data-eg-disp]:checked').first().click();
  await card.locator('.seg button').first().click();
  while (await card.locator('[data-eg-tirar]').count()) await card.locator('[data-eg-tirar]').first().click();
  await expect(card.locator('[data-aviso=eg-vazio]')).toContainText('só aparece quando há algo marcado');
  // desligar a aba deixa só a caixa no quadro e tira o chip
  await card.locator('input[data-op=eg]').click();
  await expect(card.locator('input[data-op=eg]')).not.toBeChecked();
  await expect(card.locator('[data-eg-preco]')).toHaveCount(0);
  await abaLoja.click();
  await expect(page.locator('.cat-f-eg')).toHaveCount(0);
});

test('CAT-18: a aba ☕ Espaço Gourmet da página mostra os chás com o preço da xícara e do take away e entra na lista', async ({ page }) => {
  await page.goto('/catalogo/demo?loja=demo-centro');
  await expect(page.locator('.vista-eg')).toBeHidden();
  await page.locator('label[for=v-eg]').click();
  const eg = page.locator('.vista-eg');
  await expect(eg).toBeVisible();
  await expect(page.locator('.vista-tipo')).toBeHidden();
  await expect(eg.locator('.pr-eg').first()).toContainText(/Xícara R\$\s?\d+,\d\d · Take away R\$/);
  await expect(eg).toContainText('Para comer');
  // complemento: dentro de cada chá servido, nunca solto na lista
  await expect(eg.locator('.pr-comp').first()).toContainText(/\+ Adicional de Leite R\$\s?3,90/);
  await expect(eg.locator('.item-eg', { hasText: 'Adicional de' })).toHaveCount(0);
  await eg.locator('label.sel').first().click();
  await page.locator('.pop-bg:visible .pronto').click(); // CAT-19: a janela "Como você quer?"
  await page.locator('button.env').click();
  await expect(page.locator('pre')).toContainText('(Espaço Gourmet)');
});

test('CAT-19: chá do Espaço Gourmet abre "Como você quer?" com a quantidade de cada opção, e o submenu fixo leva às partes', async ({ page }) => {
  await page.goto('/catalogo/demo?loja=demo-centro');
  await expect(page.locator('.egnav')).toBeHidden();
  await page.locator('label[for=v-eg]').click();
  const nav = page.locator('.egnav');
  await expect(nav).toBeVisible();
  await expect(nav.locator('a')).toHaveText([/Chás servidos\s*\d+/, /Bebidas\s*\d+/, /Para comer\s*\d+/]);
  const eg = page.locator('.vista-eg');
  await eg.locator('.sel-q').first().click();
  const pop = page.locator('.pop-bg:visible');
  await expect(pop).toHaveCount(1);
  const linha = (t) => pop.locator('.ln', { hasText: t }).locator('select');
  await expect(linha('Na xícara')).toHaveValue(/\|x\|1$/); // 1 na xícara já vem escolhido
  // pode misturar: 2 na xícara e 1 take away, mais 1 Adicional de Leite
  await linha('Na xícara').selectOption({ label: '2' });
  await linha('Take away').selectOption({ label: '1' });
  await linha('Adicional de Leite').selectOption({ label: '1' });
  await pop.locator('.pronto').click();
  await expect(page.locator('.pop-bg:visible')).toHaveCount(0);
  // escolhido: o botão reabre a janela para mudar
  await expect(eg.locator('.sel-m:visible')).toHaveCount(1);
  await eg.locator('.sel-m:visible').click();
  await expect(page.locator('.pop-bg:visible')).toHaveCount(1);
  await page.locator('.pop-bg:visible .pronto').click();
  // o submenu continua à vista ao rolar e leva à parte
  await nav.locator('a', { hasText: 'Bebidas' }).click();
  await expect(nav).toBeInViewport();
  await expect(page.locator('#e0 h2')).toBeInViewport();
  await page.locator('button.env').click();
  await expect(page.locator('pre')).toContainText(/\(Espaço Gourmet\): 2 na xícara, 1 take away, 1 Adicional de Leite/);
  await expect(page.locator('pre')).not.toContainText('R$');
});

test('CAT-20: bule do tipo do chá, quantidade da comida e foto com descrição na página', async ({ page }) => {
  await page.goto('/catalogo/demo?loja=demo-centro');
  await page.locator('label[for=v-eg]').click();
  const eg = page.locator('.vista-eg');
  // Bule Infusão só nos chás do tipo Infusões; "Bule para 2 Pessoas" em todos
  const inf = eg.locator('.cha-w', { hasText: 'Bule Infusão' }).first();
  await expect(inf.locator('.pr-eg')).toContainText(/Bule Infusão R\$\s?29,90/);
  await expect(eg.locator('.pr-eg')).not.toHaveCount(await eg.locator('.pr-eg', { hasText: 'Bule Infusão' }).count());
  await inf.locator('.sel-q').click();
  const pop = page.locator('.pop-bg:visible');
  await pop.locator('.ln', { hasText: 'Bule Infusão' }).locator('select').selectOption({ label: '1' });
  await pop.locator('.pronto').click();
  // comida com foto e descrição; "Quero" abre a quantidade
  const pq = eg.locator('.cha-w', { hasText: 'Pão de Queijo' });
  await expect(pq.locator('.item-eg img')).toBeVisible();
  await expect(pq.locator('.desc')).toContainText('Porção com 6 unidades');
  await pq.locator('.sel-q').click();
  await page.locator('.pop-bg:visible select').selectOption({ label: '3' });
  await page.locator('.pop-bg:visible .pronto').click();
  await page.locator('button.env').click();
  await expect(page.locator('pre')).toContainText(/\(Espaço Gourmet\): 1 na xícara, 1 Bule Infusão/);
  await expect(page.locator('pre')).toContainText('• Pão de Queijo (porção): 3');
});

test('CAT-20: na tela, bule com o tipo de chá e "Foto e descrição" da comida (apresentação: só no navegador)', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
  await page.evaluate(() => { location.hash = '#catalogo'; });
  await page.locator('.cat-secoes button', { hasText: 'Espaço Gourmet' }).click();
  const card = page.locator('[data-card=eg]');
  await card.locator('.seg button').nth(1).click();
  const tipo = card.locator('select[data-eg-tipo]').first();
  await expect(tipo).toBeVisible();
  const cod = await tipo.getAttribute('data-eg-tipo');
  await tipo.selectOption('*');
  await expect(card.locator(`select[data-eg-tipo="${cod}"]`)).toHaveValue('*');
  // foto e descrição: só em comidas e bebidas
  const bt = card.locator('[data-eg-foto]', { hasText: '+ Foto e descrição' }).first();
  const fcod = await bt.getAttribute('data-eg-foto');
  await bt.click();
  const jan = page.locator('.cat-eg-fjan');
  await expect(jan).toBeVisible();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await jan.locator('input[type=file]').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: png });
  await expect(jan.locator('.cat-eg-fprev img')).toBeVisible();
  await jan.locator('[data-eg-desc]').fill('Feito na loja todos os dias.');
  await jan.locator('[data-acao=eg-foto-salvar]').click();
  await expect(jan).toHaveCount(0);
  const linha = card.locator(`[data-eg-foto="${fcod}"]`).locator('xpath=../..');
  await expect(linha).toContainText('Feito na loja todos os dias.');
  await expect(linha.locator('img.cat-eg-mini')).toBeVisible();
});

test('CAT-21: tocar na foto abre a foto grande (sem abrir a ficha), troca as fotos do site, "＋ Quero" marca e fecha', async ({ page }) => {
  await page.goto('/catalogo/demo?loja=demo-centro');
  // um produto com mais de uma foto no site (na apresentação, 1 em cada 3)
  const zid = await page.evaluate(() => [...document.querySelectorAll('.zoom')].find((z) => z.querySelectorAll('.zth').length > 1 && z.querySelector('.zq')).previousElementSibling.id);
  const cha = page.locator('.vista-tipo .cha-w').filter({ has: page.locator(`label.zoomavel[for=${zid}]`) }).first();
  await cha.locator('.zoomavel').click();
  const jan = page.locator(`#${zid} + .zoom`);
  await expect(jan).toBeVisible();
  await expect(cha.locator('details.cha')).not.toHaveAttribute('open', '');
  const grandes = jan.locator('.zim');
  await expect(grandes.nth(0)).toBeVisible();
  await expect(grandes.nth(1)).toBeHidden();
  await jan.locator('.zth').nth(1).click();
  await expect(grandes.nth(1)).toBeVisible();
  await expect(grandes.nth(0)).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // "＋ Quero" na janela marca o produto (o rodapé passa a enviar) e "Fechar" fecha
  await jan.locator('.zq').click();
  await expect(jan.locator('.zq')).toContainText('Escolhido');
  await jan.locator('.zfe').click();
  await expect(jan).toBeHidden();
  await expect(page.locator('footer .env')).toBeVisible();
  // o ✕ e o toque fora também fecham
  await cha.locator('.zoomavel').click();
  await jan.locator('.zx').click();
  await expect(jan).toBeHidden();
  await expect(jan.locator('.zim').first()).toHaveAttribute('src', /^data:image\/svg|width=900/);
});

test('CAT-22: preço especial — grupo com xícara e take away próprios, chá no grupo pela coluna Preço; o catálogo mostra o preço do grupo', async ({ page }, info) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
  await page.evaluate(() => { location.hash = '#catalogo'; });
  await page.locator('.cat-secoes button', { hasText: 'Espaço Gourmet' }).click();
  const card = page.locator('[data-card=eg]');
  // a apresentação já vem com "Seleção Especial" (itens próprios) e um chá nele
  const esp = card.locator('[data-eg-grupo="Seleção Especial"]');
  await expect(esp).toBeVisible();
  await expect(esp.locator('select').first()).toContainText('Xícara Seleção Especial');
  // criar "Matcha" pelo "+ Outro preço"
  await card.locator('[data-acao=eg-novo-preco]').click();
  await page.locator('.modal input, dialog input, [role=dialog] input').first().fill('Matcha');
  await page.getByRole('button', { name: 'Criar' }).click();
  await expect(card.locator('[data-eg-grupo="Matcha"]')).toBeVisible();
  // pôr um chá no Matcha pela coluna Preço
  const sel = card.locator('[data-eg-pcha]:visible').nth(1);
  await sel.selectOption({ label: 'Matcha' });
  await expect(card.locator('[data-eg-grupo="Matcha"]')).toContainText('1 chá');
  await card.locator('[data-eg-grupo="Matcha"] [data-eg-gremover]').click();
  await expect(card.locator('[data-eg-grupo="Matcha"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // o catálogo: o chá da Seleção Especial com o preço dela, os outros com o de Todos os chás
  await page.goto('/catalogo/demo?loja=demo-centro&ordem=eg');
  await page.locator('label[for=v-eg]').click();
  const precos = await page.locator('.vista-eg .pr-eg').allTextContents();
  expect(precos.some((t) => /Xícara R\$\s?19,90 · Take away R\$\s?17,90/.test(t))).toBe(true);
  expect(precos.some((t) => /Xícara R\$\s?14,00 · Take away R\$\s?12,00/.test(t))).toBe(true);
  if (info.project.name === 'celular') await page.screenshot({ path: 'test-results/cat22-pag.png' });
});
