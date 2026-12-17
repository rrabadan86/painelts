// EMB-CONF-01 (pedido do dono, 17/12/2026): Configurações → loja → Estoque e margem — a embalagem de cada tamanho de pacote de chá
// conferida com a Composição do AppNext (na apresentação, o 250 g vem diferente de propósito). Nada é salvo.
const { test, expect } = require('./_base');

test('EMB-CONF-01: embalagem dos pacotes — igual ao AppNext ✓; diferente mostra a do AppNext e "Usar a do AppNext" preenche o campo sem salvar', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { location.hash = '#config'; });
  await page.locator('table.cfg-lojas-t .cfg-abrir').first().click();
  const links = page.locator('.cfg-loja .cfg-sub a');
  const k = (await links.allInnerTexts()).findIndex((t) => /Estoque e margem/.test(t));
  await links.nth(k).evaluate((a) => a.click());
  const emb = page.locator('.est-emb');
  await expect(emb).toBeVisible();
  const l50 = emb.locator('label', { hasText: /^50 g/ });
  await expect(l50.locator('.est-emb-conf')).toContainText('Igual ao AppNext (4 pacotes lidos)');
  const l250 = emb.locator('label').filter({ hasText: '250 g' });
  const conf = l250.locator('.est-emb-conf');
  await expect(conf).toContainText('Diferente do AppNext');
  const inp = l250.locator('input');
  const antes = await inp.inputValue();
  const do100 = await emb.locator('label').filter({ hasText: '100 g' }).locator('input').inputValue();
  await conf.getByRole('button', { name: 'Usar a do AppNext' }).click();
  await expect(inp).not.toHaveValue(antes);
  expect((await inp.inputValue()).split(', ').sort()).toEqual(do100.split(', ').sort());
  await expect(page.locator('.est-sujo').first()).toBeVisible(); // avisa que falta salvar
  await expect(page.locator('.cfg-loja')).toContainText('Conferido com a Composição dos pacotes no AppNext');
  expect(erros).toEqual([]);
});
