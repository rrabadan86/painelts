// USU-01…05 — Configurações → Usuários (mockup aprovado pelo dono em 01/12/2026): números que filtram, perfil com contagem,
// busca, lista agrupada por loja (ou lista única) e o Editar de sempre. Apresentação, computador e celular.
const { test, expect } = require('./_base');

const abrir = async (page) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db && TS.state.loja);
  await page.evaluate(() => { TS.state.cfgUsuFiltro = null; TS.state.cfgAba = 'usuarios'; location.hash = '#config'; });
  await expect(page.locator('.cfg-usu-t')).toBeVisible({ timeout: 20000 });
};
const linhasUsu = (page) => page.locator('.cfg-usu-t tbody tr[data-usuario]');

test('USU-01/02: números do topo com a conta da situação, e tocar filtra a lista', async ({ page }) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page);
  const heroi = page.locator('.cfg-usu-heroi');
  await expect(heroi.locator('.heroi-col')).toHaveCount(4); // admin: Ativos, Atenção, Com prazo, Desativados
  const ativos = +(await heroi.locator('[data-sit=ativo]').innerText());
  expect(ativos).toBeGreaterThan(0);
  await heroi.locator('[data-sit=ativo]').click();
  await expect(heroi.locator('[data-sit=ativo]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.cfg-usu-chip')).toContainText('Ativos');
  await expect(page.locator('.cfg-usu-qtd')).toContainText(`${ativos} de`);
  await page.locator('.cfg-usu-chip').click();
  await expect(page.locator('.cfg-usu-chip')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'rolagem para o lado').toBeLessThanOrEqual(1);
  expect(erros).toEqual([]);
});

test('USU-03: agrupado por loja (quem tem várias lojas aparece em cada uma), recolher a loja e lista única', async ({ page }) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page);
  const grupos = page.locator('.cfg-usu-t tr.cfg-usu-grupo');
  expect(await grupos.count()).toBeGreaterThan(1);
  await expect(grupos.first()).toContainText('Rede (todas as lojas)');
  const total = await linhasUsu(page).count();
  const unicos = await page.evaluate(() => new Set([...document.querySelectorAll('.cfg-usu-t tr[data-usuario]')].map((t) => t.dataset.usuario)).size);
  expect(total).toBeGreaterThanOrEqual(unicos); // o franqueado de 3 lojas aparece 3 vezes
  // recolher uma loja tira as pessoas dela
  const g = grupos.nth(1);
  await g.locator('.cfg-usu-g-btn').click();
  await expect(g.locator('.cfg-usu-g-btn')).toHaveAttribute('aria-expanded', 'false');
  expect(await linhasUsu(page).count()).toBeLessThan(total);
  // lista única: cada pessoa uma vez, sem grupos
  await page.locator('.cfg-usu-modo button', { hasText: 'lista única' }).click();
  await expect(page.locator('.cfg-usu-t tr.cfg-usu-grupo')).toHaveCount(0);
  await expect(linhasUsu(page)).toHaveCount(unicos);
  expect(erros).toEqual([]);
});

test('USU-04: busca por nome ou loja e perfil com contagem; Editar abre o formulário de sempre', async ({ page }, info) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page);
  const busca = page.locator('.cfg-usu-busca');
  await busca.fill('gerente.c');
  await expect(linhasUsu(page)).toHaveCount(1);
  await expect(busca).toBeFocused(); // a busca não redesenha a página (o teclado não fecha)
  await busca.fill('');
  // perfil Vendedores
  if (info.project.name.endsWith('computador')) await page.locator('.cfg-usu-ferr').getByRole('button', { name: /^Vendedores \(\d+\)/ }).click();
  else { await page.locator('.cfg-usu-ferr button', { hasText: 'Perfil' }).click(); await page.locator('.cp-modal-bg button', { hasText: /Vendedores/ }).first().click(); }
  await expect(linhasUsu(page).first()).toContainText('Vendedor');
  for (const t of await linhasUsu(page).allInnerTexts()) expect(t).toContain('Vendedor');
  await linhasUsu(page).first().getByRole('button', { name: 'Editar' }).click();
  await expect(page.locator('.cfg-user-form')).toBeVisible();
  expect(erros).toEqual([]);
});
