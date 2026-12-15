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
