// DEV-FOTO-01 (S25 do dono, 30/11/2026): no formulário de devolução, os danificados têm "📷 Tirar foto" (abre a câmera:
// campo com capture="environment", uma por vez) e "🖼 Da galeria" (várias de uma vez) — o seletor de várias fotos do
// Android novo só mostra a galeria
const { test, expect } = require('./_base');

test('DEV-FOTO-01: devolução — "Tirar foto" abre a câmera e "Da galeria" escolhe várias', async ({ page }) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && document.querySelector('#tabs a'), null, { timeout: 60000 });
  await page.evaluate(() => { location.hash = '#notas'; });
  const linha = page.locator('main table.t tbody tr, main .lmob-it').first();
  await expect(linha).toBeVisible({ timeout: 30000 });
  await linha.click();
  await page.getByRole('button', { name: /Devolver itens ao fornecedor/ }).first().click();
  const cb = page.locator('.dev-barra input[type=checkbox]').first();
  await cb.check();
  await page.locator('.dev-barra input.dev-dan').first().fill('1');
  await expect(page.locator('.dev-barra .dev-bt-cam').first()).toContainText('Tirar foto (0/3)');
  await expect(page.locator('.dev-barra .dev-bt-gal').first()).toContainText('Da galeria');
  const campos = await page.locator('.dev-barra input[type=file]').evaluateAll((xs) => xs.map((x) => ({ capture: x.getAttribute('capture'), multiple: x.multiple })));
  expect(campos).toEqual(expect.arrayContaining([{ capture: 'environment', multiple: false }, { capture: null, multiple: true }]));
  // a foto tirada entra na lista (uma de cada vez)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.locator('.dev-barra input[type=file][capture]').first().setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('.dev-barra .dev-bt-cam').first()).toContainText('Tirar foto (1/3)');
});
