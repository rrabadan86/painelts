// LOTE-PEND-01 (mockup aprovado pelo dono em 15/12/2026): lote sem preencher nas notas de entrada vira aviso no Início
// ("Também pede atenção") e janela ao entrar (uma vez por login, todos os perfis; só fecha, não bloqueia).
// Na apresentação a janela não abre sozinha: o teste abre por TS.lotesPend.janela com a resposta da rota fictícia.
const { test, expect } = require('./_base');

test('LOTE-PEND-01: aviso no Início e janela com "Preencher agora" que leva às notas com lote pendente', async ({ page }) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
  await page.evaluate(() => { location.hash = '#inicio'; });
  // a janela não abre sozinha na apresentação
  await page.waitForTimeout(500);
  await expect(page.locator('.lp-bg')).toHaveCount(0);
  // a lista completa tem a linha dos lotes
  const todos = page.locator('main').getByText(/Ver todos os \d+ avisos/).first();
  if (await todos.count()) await todos.click();
  await expect(page.locator('main').getByText(/sem o nº do lote em \d+ notas? de entrada/).first()).toBeAttached({ timeout: 30000 });

  // a janela: lista, Fechar e Preencher agora
  await page.evaluate(async () => { const j = await TS.lotesPend.carregar(TS.state.loja); TS.lotesPend.janela([{ nome: 'Loja', j }]); });
  const jan = page.locator('.lp-bg [role="dialog"]');
  await expect(jan).toContainText('Tem lote sem preencher');
  await expect(jan.locator('.lp-it').first()).toContainText('sem lote');
  await expect(jan.locator('.lp-avise')).toHaveCount(0);
  await jan.getByRole('button', { name: 'Fechar' }).click();
  await expect(page.locator('.lp-bg')).toHaveCount(0);

  await page.evaluate(async () => { const j = await TS.lotesPend.carregar(TS.state.loja); TS.lotesPend.janela([{ nome: 'Loja', j }]); });
  await page.locator('.lp-bg').getByRole('button', { name: /Preencher agora/ }).click();
  await expect(page).toHaveURL(/#notas/);
  await expect(page.locator('main')).toContainText('Notas fiscais de entrada', { timeout: 30000 });
  expect(await page.evaluate(() => TS.state.prcNotasFil)).toBe('lote');
});

test('LOTE-PEND-01: sem a tela Notas fiscais, a janela pede para avisar quem lança as notas', async ({ page }) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.lotesPend);
  await page.evaluate(() => TS.lotesPend.janela([{ nome: 'Loja', j: { notas: [{ id: 'x', nf: '123', entrada: '2026-11-02', n: 2 }], total: 2, podePreencher: false } }]));
  const jan = page.locator('.lp-bg [role="dialog"]');
  await expect(jan.locator('.lp-avise')).toContainText('Avise quem lança as notas na loja');
  await expect(jan.getByRole('button', { name: /Preencher agora/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.lp-bg')).toHaveCount(0);
});

// LOTE-FEITO-01: em "Lote pendente", a nota que ficou completa continua na lista, marcada "lotes preenchidos ✓", até sair da tela
test('LOTE-FEITO-01: nota preenchida fica em "Lote pendente" com "lotes preenchidos ✓"', async ({ page }) => {
  let tirar = null; // id da nota que "ficou completa" (a apresentação não grava: a resposta das pendentes é ajustada aqui)
  await page.route('**/api/demo/validade/notas?*', async (route) => {
    const url = route.request().url();
    if (!tirar || url.includes('nota=')) return route.continue();
    const r = await route.fetch(); const j = await r.json();
    delete j.pendentes[tirar];
    return route.fulfill({ response: r, json: j });
  });
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
  await page.evaluate(() => { TS.state.prcNotasFil = 'lote'; location.hash = '#notas'; });
  const link = page.locator('main a.prc-nome').first();
  await expect(link).toBeVisible({ timeout: 30000 });
  const nf = (await link.textContent()).trim();
  await link.click();
  const inp = page.locator('.prc-drawer input.vl-lote').first();
  await expect(inp).toBeVisible({ timeout: 30000 });
  tirar = await page.evaluate(async (nfTxt) => { const r = await fetch(TS.api(`validade/notas?loja=${encodeURIComponent(TS.state.loja)}`)); const j = await r.json(); return Object.keys(j.pendentes)[0] && (j.notas.find((n) => `${n.nf}` === nfTxt.split(' ')[0]) || {}).id; }, nf);
  expect(tirar).toBeTruthy();
  await inp.fill('L123');
  await inp.press('Enter');
  await page.locator('.prc-drawer .exp-fechar').click();
  const linha = page.locator('main a.prc-nome', { hasText: nf }).first();
  await expect(linha).toBeVisible();
  await expect(page.locator('main .vl-feito').first()).toContainText('lotes preenchidos ✓');
});

// LOTE-ERRO-01: lote recusado pelo servidor abre "Não foi salvo" e marca o campo (nunca só um aviso que some)
test('LOTE-ERRO-01: lote recusado abre "Não foi salvo" e marca o campo', async ({ page }) => {
  await page.route('**/api/validade/lote', (route) => route.fulfill({ status: 400, json: { erro: 'O nº do lote só pode ter letras, números, espaço e . / - _ , : # º ( ) — até 30. Confira o que foi digitado e salve de novo.' } }));
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
  await page.evaluate(() => { TS.state.prcNotasFil = 'lote'; location.hash = '#notas'; });
  await page.locator('main a.prc-nome').first().click();
  const inp = page.locator('.prc-drawer input.vl-lote').first();
  await expect(inp).toBeVisible({ timeout: 30000 });
  await page.evaluate(() => { TS.demo = false; }); // só o salvar vai ao servidor (respondido acima com a recusa)
  await inp.fill('A<B');
  await inp.press('Enter');
  await expect(page.getByRole('heading', { name: /Não foi salvo/ }).or(page.getByText('Não foi salvo')).first()).toBeVisible();
  await page.getByRole('button', { name: 'Corrigir' }).click();
  await expect(inp).toHaveAttribute('aria-invalid', 'true');
  await expect(inp).toHaveValue('A<B');
});
