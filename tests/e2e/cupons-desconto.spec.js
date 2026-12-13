const { test, expect } = require('./_base');

// CUP-DESC-01/02 (mockup aprovado pelo dono em 01/12/2026): Vendas → Cupons mostra o valor pago e, embaixo, o preço cheio
// riscado e o desconto (R$ e %); no item, o preço de cada unidade; e o filtro "Só cupons com desconto".
const brl = (t) => Number(String(t).replace(/[^\d,-]/g, '').replace(',', '.'));

async function abrirCupons(page) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja);
  await page.evaluate(() => { TS.state.cupSoDesc = false; TS.state.cupModo = 'dia'; TS.state.cupAberto = new Set(); location.hash = '#cupons'; TS.render(); });
  await expect(page.locator('.cupons-t')).toHaveCount(1);
}

test('CUP-DESC-01: cupom com desconto mostra pago, preço cheio riscado e desconto; o item mostra o preço de cada unidade', async ({ page }) => {
  await abrirCupons(page);
  // o topo tem o valor pago com a conta (preço cheio − descontos = pago)
  await expect(page.locator('main .heroi-col', { hasText: 'Valor pago' }).first()).toContainText('Descontos dados');
  await page.locator('[data-so-desc]').click();
  await page.locator('.cupons-t tr.lv0 .tree-btn').first().click();
  await page.locator('.cupons-t tr.lv1 .tree-btn').first().click();
  const cup = page.locator('.cupons-t tr.lv1').first();
  const val = cup.locator('.cup-val').last();
  const pago = brl(await val.locator('b').innerText());
  const cheio = brl(await val.locator('.cup-cheio').innerText());
  const desc = brl((await val.locator('.cup-desc').innerText()).split('(')[0]);
  expect(desc).toBeGreaterThan(0);
  expect(Math.abs(cheio - desc - pago)).toBeLessThan(0.02); // preço cheio − desconto = pago
  // item: "N × R$ unidade" e, com desconto, riscado; N × unidade = preço cheio do item
  const item = page.locator('.cupons-t tr.lv2').first().locator('.cup-val').last();
  const det = await item.locator('.cup-det').innerText();
  const m = /(\d+) × R\$\s*([\d.,]+)/.exec(det);
  expect(m, det).not.toBeNull();
  const pagoI = brl(await item.locator('b').innerText());
  const descI = (await item.locator('.cup-desc').count()) ? brl((await item.locator('.cup-desc').innerText()).split('(')[0]) : 0;
  // o preço de cada unidade é arredondado a centavos: com N unidades a conta pode errar até N × meio centavo (ex.: 30 × R$ 45,31)
  expect(Math.abs(+m[1] * brl(m[2]) - descI - pagoI)).toBeLessThan(0.02 + +m[1] * 0.005);
});

test('CUP-DESC-02: "Só cupons com desconto" deixa só os cupons com desconto, nos dois modos, e o botão reflete o estado', async ({ page }) => {
  await abrirCupons(page);
  const chip = page.locator('[data-so-desc]');
  const n = +/\((\d+)\)/.exec(await chip.innerText())[1];
  expect(n).toBeGreaterThan(0);
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.cupons-tools, .card').first(); // a tela continua
  await page.getByRole('button', { name: 'Expandir tudo' }).click();
  const cups = page.locator('.cupons-t tr.lv1');
  const total = await cups.count();
  expect(total).toBeGreaterThan(0);
  for (let k = 0; k < Math.min(total, 15); k++) await expect(cups.nth(k).locator('.cup-desc').first()).toBeAttached();
  // lista de itens: o mesmo filtro (todos os itens dos cupons com desconto)
  await page.locator('main .seg button', { hasText: 'Lista de itens' }).click();
  await expect(page.locator('[data-so-desc]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-so-desc]').click();
  await expect(page.locator('[data-so-desc]')).toHaveAttribute('aria-pressed', 'false');
});
