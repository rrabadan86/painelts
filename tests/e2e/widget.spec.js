// Widget do celular (WIDGET-04): menu do nome → "📱 Widget do celular" gera a chave (de mentira na apresentação),
// mostra o endereço e a chave uma vez só, com Copiar, e deixa gerar outra ou apagar.
const { test, expect } = require('./_base');

test('WIDGET-04: menu do nome → Widget do celular — gerar, ver uma vez, gerar outra e apagar', async ({ page }) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.widgetCel);
  await page.locator('#btnUsuario').click();
  await page.locator('#btnWidget').click();
  const jan = page.getByRole('dialog', { name: 'Widget do celular' });
  await expect(jan).toContainText('Nenhuma chave ainda');
  await jan.getByRole('button', { name: 'Gerar a chave' }).click();
  await expect(jan).toContainText('aparece só desta vez');
  await expect(jan.locator('code').first()).toHaveText(/\/api\/widget$/);
  await expect(jan.locator('code').nth(1)).toHaveText(/^tsw_/);
  await expect(jan).toContainText('de mentira');
  expect(await jan.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  // WIDGET-06: o admin marca a loja que abre sem chave (confirma antes; na apresentação nada é gravado)
  const ab = jan.locator('.wcel-ab').first();
  await ab.locator('input').check();
  await page.locator('.ts-aviso-bg').getByRole('button', { name: 'Abrir sem chave' }).click();
  await expect(jan.locator('.wcel-ab').first()).toContainText('?loja=');
  await expect(jan.locator('.wcel-ab input').first()).toBeChecked();
  // gerar outra pede confirmação
  await jan.getByRole('button', { name: 'Gerar outra chave' }).click();
  await page.locator('.ts-aviso-bg').getByRole('button', { name: 'Gerar outra' }).click();
  await expect(jan.locator('code').nth(1)).toHaveText(/^tsw_/);
  // apagar
  await jan.getByRole('button', { name: 'Apagar a chave' }).click();
  await page.locator('.ts-aviso-bg').getByRole('button', { name: 'Apagar' }).click();
  await expect(jan).toContainText('Nenhuma chave ainda');
  await jan.getByRole('button', { name: 'Fechar' }).click();
  await expect(jan).toHaveCount(0);
  expect(await page.locator('body').innerText()).not.toMatch(/\b(null|undefined|NaN)\b/);
  expect(erros).toEqual([]);
});
