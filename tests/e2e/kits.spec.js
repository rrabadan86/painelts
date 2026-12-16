// Produtos → Kits e Sets na apresentação (KIT-06…09): a lista com a receita de cada kit, o custo pela receita, o editor
// (itens, chá à escolha, "vale a partir de") e o custo entrando no motor da Rentabilidade (nada é gravado na apresentação).
const { test, expect } = require('./_base');

async function abrir(page) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.db.n);
  await page.evaluate(() => { location.hash = '#kits'; });
  await expect(page.locator('.page-title')).toHaveText(/Kits e Sets/);
  await expect(page.getByRole('button', { name: 'Ver receita' }).first()).toBeVisible();
}

test('KIT-06: lista com a origem da receita e o custo do kit pela receita (a mesma conta do motor)', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page);
  await expect(page.locator('.heroi-col').first()).toContainText('Kits com receita');
  const ver = page.getByRole('button', { name: 'Ver receita' });
  await expect(ver.first()).toBeVisible();
  // o custo do kit na tela é o do motor de custos (TS.custosLoja → kitHoje)
  const c = await page.evaluate(async () => { const M = await TS.custosLoja(); const cod = [...M.kits.keys()][0]; return { cod, v: M.kitHoje(cod).v }; });
  expect(c.v).toBeGreaterThan(0);
  const brl = await page.evaluate((v) => TS.fmt.brl(v), c.v);
  await expect(page.locator('#content')).toContainText(brl);
  expect(erros).toEqual([]);
});

test('KIT-07: o editor muda a receita (chá à escolha) e o custo do kit acompanha', async ({ page }) => {
  await abrir(page);
  await page.getByRole('button', { name: 'Ver receita' }).first().click();
  const ed = page.locator('.kit-ed');
  await expect(ed).toBeVisible();
  const antes = await ed.locator('.kit-custo').innerText();
  await ed.getByLabel('Quantos chás à escolha').fill('4');
  await ed.getByLabel('Gramas de cada chá').fill('50');
  await ed.getByLabel('Gramas de cada chá').blur();
  await expect(ed.locator('.kit-custo')).not.toHaveText(antes);
  await ed.getByRole('button', { name: 'Salvar a receita' }).click();
  await expect(ed).toHaveCount(0);
  await expect(page.locator('#content')).toContainText('4 chás à escolha de 50 g');
});

test('KIT-01: venda de kit custa pela receita no motor (Rentabilidade) e o consumo sai dos itens de dentro', async ({ page }) => {
  await abrir(page);
  const r = await page.evaluate(async () => {
    const M = await TS.custosLoja(), db = TS.db;
    const nomes = new Set([...M.kits.values()].map((k) => TS.norm(k.nome)));
    for (let i = 0; i < db.n; i++) {
      if (!nomes.has(TS.norm(db.D.descricao[db.desc[i]]))) continue;
      const c = M.casar(i);
      return { via: c && c.via, custo: M.custo(i), itens: M.consumo(i).length };
    }
    return null;
  });
  test.skip(!r, 'a apresentação não vendeu um kit no período carregado');
  expect(r.via).toBe('kit');
  expect(r.custo).toBeGreaterThan(0);
  expect(r.itens).toBeGreaterThan(1);
});
