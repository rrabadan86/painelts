// NAV-MOB-01 (opção B aprovada pelo dono, 10/12/2026): no celular o menu é a barra fixa embaixo, como nos aplicativos —
// Início, Vendas, Clientes, Estoque e "Mais" (os outros grupos, Configurações e Ajuda numa folha). As pílulas do topo saem;
// o que era fixo no pé da tela (✨, barra do Pedido) sobe a altura da barra; com o teclado aberto a barra sai.
const { test, expect } = require('./_base');

async function abrir(page, tela) {
  await page.goto('/apresentacao#' + tela);
  await page.waitForFunction(() => window.TS && TS.db && document.querySelector('#barraMob .bmob-it'), null, { timeout: 60000 });
  await page.waitForTimeout(400);
}

test('NAV-MOB-01: barra embaixo no celular, com "Mais" para os outros grupos', async ({ page }, info) => {
  if (!info.project.name.endsWith('celular')) {
    await abrir(page, 'resumo');
    await expect(page.locator('#barraMob')).toBeHidden(); // no computador o menu é a coluna da esquerda
    return;
  }
  await abrir(page, 'resumo');
  const bar = page.locator('#barraMob');
  await expect(bar).toBeVisible();
  await expect(page.locator('#tabs')).toBeHidden();
  await expect(bar.locator('.bmob-it')).toHaveText(['Início', 'Vendas', 'Clientes', 'Estoque', 'Mais']);
  await expect(bar.locator('.bmob-it.on')).toHaveText('Vendas');
  // presa no pé da tela
  const vp = page.viewportSize();
  const caixa = await bar.boundingBox();
  expect(Math.abs(caixa.y + caixa.height - vp.height)).toBeLessThanOrEqual(1);
  // o submenu do grupo continua no alto da tela
  await expect(page.locator('#content .submenu-grupo')).toBeVisible();

  // trocar de grupo pela barra
  await bar.getByText('Estoque').click();
  await expect(page).toHaveURL(/#estoque$/);
  await expect(bar.locator('.bmob-it.on')).toHaveText('Estoque');

  // "Mais": folha com os outros grupos; tocar numa tela abre e fecha a folha; a barra marca "Mais"
  await page.locator('#bmobMais').click();
  const folha = page.locator('.bmob-folha');
  await expect(folha).toBeVisible();
  await expect(folha.locator('.bmob-gt')).toContainText(['Equipe', 'Produtos', 'Resultado', 'Painel']);
  await folha.getByRole('link', { name: 'Rentabilidade' }).click();
  await expect(page).toHaveURL(/#rentab$/);
  await expect(folha).toHaveCount(0);
  await expect(page.locator('#bmobMais')).toHaveClass(/\bon\b/);

  // o ✨ fica acima da barra
  const fab = page.locator('.ia-fab');
  if (await fab.isVisible()) {
    const f = await fab.boundingBox(), b = await bar.boundingBox();
    expect(f.y + f.height).toBeLessThanOrEqual(b.y);
  }
});

test('NAV-MOB-01: a barra do Pedido fica acima da barra do menu e o teclado esconde o menu', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('celular'), 'só no celular');
  await abrir(page, 'pedido');
  const bar = page.locator('#barraMob');
  const ped = page.locator('.ped-barra');
  if (await ped.count()) {
    const p = await ped.boundingBox(), b = await bar.boundingBox();
    expect(p.y + p.height).toBeLessThanOrEqual(b.y + 1);
  }
  await abrir(page, 'clilista');
  const busca = page.locator('#content input[type="search"], #content input[type="text"]').first();
  await busca.focus();
  await expect(bar).toBeHidden();
  await busca.blur();
  await expect(bar).toBeVisible();
});
