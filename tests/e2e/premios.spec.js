// Clientes → Prêmios da fidelidade na apresentação (PREMIO-01…04): a lista da rede com o estoque da loja, filtros pelos
// pontos do cliente, tipo, funcionalidade e ingrediente; o admin importa a planilha do sistema e muda pontos (na
// apresentação nada é gravado); na conversa, "🎁 O que dá para resgatar" escreve a lista na caixa de resposta.
const { test, expect } = require('./_base');
const ExcelJS = require('exceljs');

async function abrir(page) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.cli && TS.cli.lista);
  await page.evaluate(() => { location.hash = '#premios'; });
  await expect(page.locator('.page-title')).toHaveText(/Prêmios da fidelidade/);
  await expect(page.locator('.pr-filtros')).toBeVisible();
}

test('PREMIO-02: lista com pontos e estoque; "Pontos do cliente" mostra só o que dá para resgatar', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page);
  await expect(page.locator('.submenu a.on')).toHaveText('Prêmios');
  const total = await page.evaluate(async () => (await TS.premios.carregar(TS.state.loja)).itens.length);
  expect(total).toBeGreaterThan(10);
  await expect(page.locator('.card .card-title').filter({ hasText: /prêmios$/ }).first()).toHaveText(`${total} prêmios`);
  // com 10 pontos, só os que custam até 10
  await page.locator('.pr-filtros .pr-pts').fill('10');
  await expect(page.locator('.card .card-title').filter({ hasText: /^Com 10 pontos/ })).toBeVisible();
  const ate10 = await page.evaluate(async () => (await TS.premios.carregar(TS.state.loja)).itens.filter((x) => x.pontos <= 10).length);
  await expect(page.locator('.card .card-title').filter({ hasText: /^Com 10 pontos/ })).toContainText(`${ate10} prêmios`);
  // tipo e funcionalidade
  await page.locator('.pr-filtros .seg').getByText('Chás', { exact: true }).click();
  const sel = page.locator('.pr-filtros select');
  const opc = await sel.locator('option').nth(1).textContent();
  await sel.selectOption(opc);
  const esperado = await page.evaluate(async (f) => TS.premios.filtrar((await TS.premios.carregar(TS.state.loja)).itens, { pontos: 10, tipo: 'cha', func: f }).length, opc);
  await expect(page.locator('.card .card-title').filter({ hasText: /^Com 10 pontos/ })).toContainText(`${esperado} prêm`);
  expect(erros).toEqual([]);
});

test('PREMIO-03: admin importa a planilha do sistema (mostra o que entra, muda e sai) e muda os pontos na linha', async ({ page }, info) => {
  test.skip(info.project.name.endsWith('celular'), 'o mesmo fluxo; basta no computador');
  await abrir(page);
  const itens = await page.evaluate(async () => (await TS.premios.carregar(TS.state.loja)).itens);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Prêmios');
  ws.addRow(['Relação de prêmios']);
  ws.addRow(['Nome', 'SKU', 'Pontos', 'Resgate?']);
  // o primeiro com outros pontos, o segundo fora da planilha (sai), um novo
  ws.addRow([itens[0].desc, itens[0].cod, itens[0].pontos + 5, 'Sim']);
  for (const x of itens.slice(2)) ws.addRow([x.desc, x.cod, x.pontos, 'Sim']);
  ws.addRow(['Prêmio Novo de Teste - Fidelidade', '999991', 30, 'Sim']);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  await page.locator('input[type=file][aria-label="Planilha de prêmios"]').setInputFiles({ name: 'premios.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buf });
  const jan = page.locator('[role=dialog]', { hasText: 'Importar a planilha?' });
  await expect(jan).toContainText('Entram (1)');
  await expect(jan).toContainText('Mudam de pontos (1)');
  await expect(jan).toContainText('Saem (1)');
  await jan.getByRole('button', { name: 'Salvar a lista' }).click();
  await expect(page.locator('.t')).toContainText('Prêmio Novo de Teste');
  await expect(page.locator('.t')).not.toContainText(itens[1].nomeCurto);
  // pontos na linha (aplica ao sair do campo)
  const campo = page.getByRole('spinbutton', { name: 'Pontos de Prêmio Novo de Teste' });
  await campo.fill('31');
  await campo.press('Tab');
  await expect(page.getByRole('spinbutton', { name: 'Pontos de Prêmio Novo de Teste' })).toHaveValue('31');
});

test('PREMIO-04: na conversa, "🎁 O que dá para resgatar" escreve os prêmios escolhidos na caixa (nada sai sozinho)', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.cli && TS.cli.lista);
  await page.evaluate(() => { location.hash = '#conversas'; });
  const lista = page.locator('.cv-col-lista');
  await expect(lista).toContainText('Contato sem cadastro');
  await lista.locator('.cv-item').nth(1).click();
  const bt = page.locator('.cv-ficha').getByRole('button', { name: '🎁 O que dá para resgatar' });
  await bt.click();
  const jan = page.locator('.pr-janela');
  await expect(jan).toBeVisible();
  await jan.locator('.pr-pts').fill('99');
  const primeiro = jan.locator('.pr-it:not(.pr-acabou)').first();
  const nome = (await primeiro.locator('.pr-it-n b').textContent()).trim();
  await primeiro.locator('input[type=checkbox]').check();
  await jan.getByRole('button', { name: 'Escrever na resposta' }).click();
  await expect(jan).toHaveCount(0);
  const v = await page.locator('.cv-resp-txt').inputValue();
  expect(v).toMatch(/^Com os seus 99 pontos você pode resgatar:\n• /);
  expect(v).toContain(`• *${nome}* — `); // nome em negrito no WhatsApp (EST-CONV-10)
  expect(erros).toEqual([]);
});

test('PREMIO-05: "📷 Enviar com foto" manda uma foto por acessório com só nome e pontos na legenda, depois de confirmar', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const pedidos = [];
  await page.route('**/api/demo/conversas/responder-foto', async (route) => { await new Promise((ok) => setTimeout(ok, 800)); pedidos.push(route.request().postDataJSON()); await route.continue(); });
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.cli && TS.cli.lista);
  await page.evaluate(() => { location.hash = '#conversas'; });
  const lista = page.locator('.cv-col-lista');
  await expect(lista).toContainText('Contato sem cadastro');
  await lista.locator('.cv-item').nth(1).click();
  await page.locator('.cv-ficha').getByRole('button', { name: '🎁 O que dá para resgatar' }).click();
  const jan = page.locator('.pr-janela');
  await expect(jan).toBeVisible();
  // um acessório com foto e estoque (a apresentação desenha as fotos dos produtos que não são a granel)
  const alvo = await page.evaluate(async () => {
    await TS.foto.carregar();
    const d = await TS.premios.carregar(TS.state.loja);
    const x = d.itens.find((i) => i.ativo !== false && i.situacao !== 'acabou' && TS.premios.fotoDe(i));
    return x && { nome: x.nomeCurto, pontos: x.pontos, legenda: TS.premios.legendaDe(x) };
  });
  expect(alvo, 'a apresentação precisa de um prêmio com foto').toBeTruthy();
  await jan.locator('.pr-pts').fill(String(alvo.pontos + 1000));
  const marcados = jan.locator('.pr-it input[type=checkbox]:checked'); // PREMIO-10: o mais comprado vem marcado
  while (await marcados.count()) await marcados.first().click(); // a lista é redesenhada a cada clique
  await jan.locator('.pr-it').filter({ hasText: alvo.nome }).first().locator('input[type=checkbox]').check();
  await jan.getByRole('button', { name: '📷 Enviar com foto' }).click();
  await expect(jan).toHaveCount(0);
  const conf = page.locator('.ts-aviso-bg').filter({ hasText: 'Mandar 1 foto' });
  await expect(conf).toContainText(alvo.legenda);
  expect(pedidos).toHaveLength(0); // nada sai antes de confirmar
  await conf.getByRole('button', { name: 'Mandar as fotos' }).click();
  await expect(page.locator('.cv-envio')).toContainText('Enviando a foto…'); // PREMIO-06: aviso enquanto sai
  await expect.poll(() => pedidos.length).toBe(1);
  await expect(page.locator('.cv-envio')).toHaveCount(0);
  expect(pedidos[0].legenda).toBe(alvo.legenda);
  expect(pedidos[0].legenda).toMatch(/ — [\d.]+ pontos?$/);
  await expect(page.locator('.cv-msgs')).toContainText('📷 ' + alvo.legenda);
  await expect(page.locator('.cv-resp-txt')).toHaveValue('Quer que eu separe algum? 😊');
  expect(erros).toEqual([]);
});

test('PREMIO-08: o pacote do chá vai com a foto do chá a granel de onde sai', async ({ page }) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.premios && TS.foto);
  const r = await page.evaluate(() => {
    const antes = TS.foto.de;
    const pedidos = [];
    TS.foto.de = (c, n) => { pedidos.push(String(c)); return String(c) === '2910' ? { imgs: ['https://x/caprice.jpg'] } : null; };
    try {
      return {
        url: TS.premios.fotoDe({ cod: '29101', codEst: '2910', descEst: 'CAPRICE', nomeCurto: 'Caprice 50G', desc: 'CAPRICE 50G - FIDELIDADE', pacote: 50 }),
        pedidos,
        sem: TS.premios.fotoDe({ cod: '1', codEst: '9', nomeCurto: 'X 50G', pacote: 50 }),
      };
    } finally { TS.foto.de = antes; }
  });
  expect(r.url).toBe('https://x/caprice.jpg');
  expect(r.pedidos.slice(0, 2)).toEqual(['29101', '2910']); // primeiro o pacote, depois o chá a granel
  expect(r.sem).toBeNull();
});

test('PREMIO-09: com os ingredientes, a lista e a legenda da foto levam os ingredientes do chá', async ({ page }) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.premios);
  const r = await page.evaluate(() => {
    const cha = { nomeCurto: 'Caprice 50G', pontos: 8, ing: 'Chá preto, *pétalas* de rosa' };
    const ace = { nomeCurto: 'Medida Bambu', pontos: 6 };
    return {
      com: TS.premios.textoResposta([cha, ace], 9, true),
      sem: TS.premios.textoResposta([cha], 9, false),
      leg: TS.premios.legendaDe(cha, true),
      legSem: TS.premios.legendaDe(cha, false),
      legAce: TS.premios.legendaDe(ace, true),
    };
  });
  expect(r.com).toContain('• *Caprice 50G* — 8 pontos\n   _Ingredientes:_ Chá preto, pétalas de rosa');
  expect(r.com).toContain('• *Medida Bambu* — 6 pontos\n'); // acessório não tem ingrediente
  expect(r.sem).not.toContain('Ingredientes');
  expect(r.leg).toBe('Caprice 50G — 8 pontos\n*Ingredientes:* Chá preto, pétalas de rosa');
  expect(r.legSem).toBe('Caprice 50G — 8 pontos');
  expect(r.legAce).toBe('Medida Bambu — 6 pontos');
});

test('PREMIO-10: na janela dos prêmios, os que o cliente mais compra vêm no topo (o 1º marcado); sem compra, como antes', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.cli && TS.cli.lista && TS.premios);
  const alvo = await page.evaluate(async () => {
    const d = await TS.premios.carregar(TS.state.loja);
    const itens = d.itens.filter((x) => x.ativo !== false);
    let com = null, sem = null;
    for (const c of TS.cli.porCPF.values()) {
      const m = TS.premios.comprasPorPremio(itens, c.cupons);
      const vivos = [...m.keys()].filter((x) => x.situacao !== 'acabou');
      if (!com && m.size >= 2 && vivos.length) {
        const cmp = (a, b) => b[1].q - a[1].q || b[1].ultima - a[1].ultima || String(a[0].nomeCurto).localeCompare(String(b[0].nomeCurto), 'pt-BR');
        const ord = [...m].sort(cmp).map(([x]) => x.nomeCurto);
        com = { cpf: c.cpf, ord, prim: [...m].filter(([x]) => x.situacao !== 'acabou').sort(cmp)[0][0].nomeCurto };
      }
      if (!sem && c.cupons.length && !m.size) sem = c.cpf;
      if (com && sem) break;
    }
    return { com, sem };
  });
  expect(alvo.com, 'a apresentação precisa de um cliente que comprou chá dos prêmios').toBeTruthy();
  // com compras: a parte ⭐ no topo, na ordem do mais comprado, e o 1º (que tem na loja) já marcado
  page.evaluate((cpf) => { window.__r = TS.premios.escolherParaResposta(TS.state.loja, 99999, { cpf }); }, alvo.com.cpf);
  const jan = page.locator('.pr-janela');
  await expect(jan.locator('.pr-sec-fav')).toContainText('Os que o cliente mais compra');
  const favs = jan.locator('.pr-it.pr-fav');
  await expect(favs.first()).toContainText(/comprou [\d.,]+ (g|kg|un\.)/);
  const nomes = await favs.locator('b').allTextContents();
  expect(nomes).toEqual(alvo.com.ord.filter((n) => nomes.includes(n)));
  await expect(jan.locator('.pr-it', { hasText: alvo.com.prim }).first().locator('input[type=checkbox]')).toBeChecked();
  await expect(jan).not.toContainText('R$');
  await jan.getByRole('button', { name: 'Cancelar' }).click();
  // sem compra de prêmio: sem a parte ⭐
  if (alvo.sem) {
    page.evaluate((cpf) => { window.__r = TS.premios.escolherParaResposta(TS.state.loja, 99999, { cpf }); }, alvo.sem);
    await expect(jan).toBeVisible();
    await expect(jan.locator('.pr-sec-fav')).toHaveCount(0);
    await expect(jan.locator('.pr-it.pr-fav')).toHaveCount(0);
    await jan.getByRole('button', { name: 'Cancelar' }).click();
  }
  expect(erros).toEqual([]);
});
