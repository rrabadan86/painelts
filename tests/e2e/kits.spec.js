// Produtos → Kits e Sets na apresentação (KIT-06…09): a lista com a receita de cada kit, o custo pela receita, o editor
// (itens, chá à escolha, "vale a partir de") e o custo entrando no motor da Rentabilidade (nada é gravado na apresentação).
const { test, expect } = require('./_base');

async function abrir(page) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.db.n);
  await page.evaluate(() => { location.hash = '#kits'; });
  await expect(page.locator('.page-title')).toHaveText(/Kits e Sets/);
  await expect(page.getByRole('button', { name: 'Ver montagem' }).first()).toBeVisible();
}

test('KIT-06: lista com a origem da receita e o custo do kit pela receita (a mesma conta do motor)', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page);
  await expect(page.locator('.heroi-col').first()).toContainText('Kits com montagem');
  const ver = page.getByRole('button', { name: 'Ver montagem' });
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
  await page.getByRole('button', { name: 'Ver montagem' }).first().click();
  const ed = page.locator('.kit-ed');
  await expect(ed).toBeVisible();
  const antes = await ed.locator('.kit-custo').innerText();
  await ed.getByLabel('Quantos chás à escolha').fill('4');
  await ed.getByLabel('Gramas de cada chá').fill('50');
  await ed.getByLabel('Gramas de cada chá').blur();
  await ed.getByLabel('Quantos minitins à escolha').fill('2');
  await ed.getByLabel('Quantos minitins à escolha').blur();
  await expect(ed.locator('.kit-custo')).not.toHaveText(antes);
  const desde = await page.evaluate(() => TS.hojeSP().slice(0, 4) + '-01-01');
  await ed.locator('input[type="date"]').fill(desde);
  await ed.getByRole('button', { name: 'Salvar a montagem' }).click();
  await expect(ed).toHaveCount(0);
  await expect(page.locator('#content')).toContainText('4 chás à escolha de 50 g · 2 minitins à escolha');
  // reabrindo, a data da montagem salva continua no campo (não volta para hoje)
  const aviso = page.getByRole('button', { name: 'Entendi' });
  if (await aviso.isVisible().catch(() => false)) await aviso.click();
  await page.getByRole('button', { name: 'Ver montagem' }).first().click();
  await expect(page.locator('.kit-ed input[type="date"]')).toHaveValue(desde);
});

test('KIT-07: cada item mostra o custo ao lado e o mesmo item pode entrar mais de uma vez', async ({ page }) => {
  await abrir(page);
  await page.getByRole('button', { name: 'Ver montagem' }).first().click();
  const ed = page.locator('.kit-ed');
  await expect(ed.locator('.kit-bloco').first()).toBeVisible();
  await expect(ed.locator('.kit-item .kit-c').first()).toContainText('R$');
  await expect(ed).toContainText('O saldo do estoque não muda');
  const nome = await ed.locator('.kit-item input[aria-label="Item"]').first().inputValue();
  const n = await ed.locator('.kit-item').count();
  await ed.getByRole('button', { name: '+ Item' }).click();
  const vazio = ed.locator('.kit-item input[aria-label="Item"]').last();
  await vazio.fill(nome);
  await vazio.dispatchEvent('change');
  await expect(ed.locator('.kit-item')).toHaveCount(n + 1);
  for (const q of await ed.locator('.kit-item input[aria-label="Quantidade"], .kit-item input[aria-label="Gramas"]').all()) if (!(await q.inputValue())) { await q.fill('1'); await q.dispatchEvent('change'); }
  await ed.getByRole('button', { name: 'Salvar a montagem' }).click();
  await expect(ed).toHaveCount(0);
});

test('KIT-TROCA-UN-01: trocar o item de unidade para chá a granel limpa a quantidade (1 un não vira 1.000 g)', async ({ page }) => {
  await abrir(page);
  await page.getByRole('button', { name: 'Ver montagem' }).first().click();
  const ed = page.locator('.kit-ed');
  await expect(ed).toBeVisible();
  const [un, kg] = await page.evaluate(async () => { const M = await TS.custosLoja(), xs = [...M.porCod.values()], t = (i) => `${i.desc} · ${i.cod}`; return [t(xs.find((i) => i.un !== 'Kg' && i.custo > 0)), t(xs.find((i) => i.un === 'Kg' && i.custo > 0))]; });
  await ed.getByRole('button', { name: '+ Item' }).click();
  const trocar = (de, para) => ed.locator('.kit-item input[aria-label="Item"]').evaluateAll((els, [a, b]) => { const e = els.filter((x) => x.value === a).pop(); e.value = b; e.dispatchEvent(new Event('change')); }, [de, para]);
  const qtd = (nome, rot) => ed.locator('.kit-item').filter({ has: page.getByLabel(rot, { exact: true }) }).evaluateAll((els, n) => { const l = els.filter((x) => x.querySelector('input[aria-label="Item"]').value === n).pop(); return l ? l.querySelector('.kit-num').value : null; }, nome);
  await trocar('', un);
  await ed.locator('.kit-item').evaluateAll((els, n) => { const q = els.filter((x) => x.querySelector('input[aria-label="Item"]').value === n).pop().querySelector('.kit-num'); q.value = '1'; q.dispatchEvent(new Event('change')); }, un);
  expect(await qtd(un, 'Quantidade')).toBe('1');
  await trocar(un, kg);
  expect(await qtd(kg, 'Gramas')).toBe('');
  await ed.getByRole('button', { name: 'Salvar a montagem' }).click();
  await expect(ed.getByRole('alert')).toContainText('Diga a quantidade de cada item');
});

test('KIT-07: "Tirar das contas" direto na linha e "Voltar às contas" na aba dos tirados', async ({ page }) => {
  await abrir(page);
  const nome = (await page.locator('#content').getByRole('button', { name: 'Ver montagem' }).count()) > 0;
  expect(nome).toBeTruthy();
  await page.locator('#content .kit-acoes .link-btn', { hasText: 'Tirar das contas' }).first().click();
  const aviso = page.getByRole('button', { name: 'Entendi' });
  if (await aviso.isVisible().catch(() => false)) await aviso.click();
  await expect(page.locator('#content')).toContainText('Tirados das contas (1)');
  await page.locator('#content').getByText('Tirados das contas (1)').click();
  await page.locator('#content .kit-acoes .link-btn', { hasText: 'Voltar às contas' }).first().click();
  if (await aviso.isVisible().catch(() => false)) await aviso.click();
  await expect(page.locator('#content')).toContainText('Tirados das contas (0)');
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
