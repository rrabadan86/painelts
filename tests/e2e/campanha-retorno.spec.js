// Retorno das campanhas (pedido do dono, 16/12/2026): taxa parcial enquanto poucos têm o prazo fechado (CAMP-RET-PARC-01),
// "Medir o retorno em" no Resumo diário (CAMP-JAN-01) e o campo do intervalo da loja numa caixinha (CFG-WPP-INT-01)
const { test, expect } = require('./_base');

const abrir = async (page) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
};

test('CAMP-RET-PARC-01: com menos de 20 de prazo fechado, a taxa é a parcial (voltaram ÷ receberam), marcada "parcial"', async ({ page }) => {
  await abrir(page);
  // a apresentação tem prazos fechados de sobra: aqui finge que só 8 fecharam (como no Flamboyant em 16/12/2026)
  await page.evaluate(() => { const g0 = TS.campRetorno.geral; TS.campRetorno.geral = (...a) => { const g = g0(...a); g.rec.fechados = 8; g.rec.voltFech = 0; g.efeito = null; return g; }; location.hash = '#campanhas'; });
  const col = page.locator('.cp-ret .heroi-col').filter({ hasText: /Taxa de retorno/i });
  await expect(col.locator('.cp-ret-parc')).toBeVisible({ timeout: 30000 });
  await expect(col).toContainText('parcial');
  await expect(col).toContainText(/já voltaram · \d+ ainda no prazo/);
  const [volt, n, txt] = await page.evaluate(() => { const c = document.querySelector('.cp-ret-parc'); const l = c.closest('.heroi-col').innerText; const m = l.match(/(\d+) de (\d+) já voltaram/); return [+m[1], +m[2], c.innerText]; });
  expect(txt).toContain((Math.round((volt / n) * 1000) / 10).toLocaleString('pt-BR', { minimumFractionDigits: 1 }));
});

test('CAMP-JAN-01: o Resumo diário tem "Medir o retorno em" (campanha nova vem com o intervalo da loja)', async ({ page }) => {
  await abrir(page);
  await page.evaluate(() => { location.hash = '#campanhas'; });
  await page.getByRole('button', { name: /Resumo diário/ }).first().click();
  const jan = page.locator('.cp-resumo-jan');
  await expect(jan).toBeVisible({ timeout: 30000 });
  const intervalo = await page.evaluate(() => { const m = (TS.db.metas || []).find((x) => x.id === TS.state.loja); return (m && m.wppIntervalo) || 21; });
  await expect(jan).toHaveValue(String(intervalo));
});

test('CFG-WPP-INT-01: "Uma mensagem a cada N dias" é uma caixinha, não a linha toda', async ({ page }) => {
  await abrir(page);
  await page.evaluate(() => { location.hash = '#config'; });
  await page.locator('table.cfg-lojas-t .cfg-abrir').first().click();
  const links = page.locator('.cfg-loja .cfg-sub a');
  const k = (await links.allInnerTexts()).findIndex((t) => /Mensagens/.test(t));
  await links.nth(k).evaluate((a) => a.click());
  const campo = page.locator('.cfg-wpp-int input').first();
  await expect(campo).toBeVisible();
  expect((await campo.boundingBox()).width).toBeLessThanOrEqual(100);
});
