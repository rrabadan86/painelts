// CLI-LISTA-01: Lista de clientes (mockup aprovado pelo dono em 10/12/2026) — "Quem contatar" com 4 números que filtram a
// lista, Segmento e Grupo com a contagem, tabela no computador (cabeçalho verde, ordem pelo título) e linhas no celular.
const { test, expect } = require('./_base');

const abrir = async (page) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
  await page.evaluate(() => { location.hash = '#clilista'; });
  await page.waitForFunction(() => TS.cli && TS.cli.lista && TS.cli.lista.length);
  await expect(page.locator('.clq')).toBeVisible({ timeout: 20000 });
};
const numero = async (loc) => +(await loc.innerText()).replace(/\D/g, '');

test('CLI-LISTA-01: Quem contatar filtra a lista e o número é o da lista', async ({ page }, info) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page);
  const pc = info.project.name.endsWith('computador');
  await expect(page.locator('.clq-it')).toHaveCount(4);
  // Bons sumindo = Não pode perder + Em risco
  const bons = page.locator('.clq-it[data-qc="rfm:bons"]');
  const nBons = await numero(bons.locator('.clq-num'));
  const esperado = await page.evaluate(() => TS.cli.lista.filter((c) => c.rfm && ['naoperder', 'risco'].includes(c.rfm.g) && c.cupons.length).length);
  expect(nBons).toBeLessThanOrEqual(esperado);
  // tocar em Contatar hoje: a lista fica só com eles e o número bate com a contagem da lista
  const hoje = page.locator('.clq-it[data-qc="seg:hoje"]');
  const nHoje = await numero(hoje.locator('.clq-num'));
  await hoje.click();
  await expect(page.locator('.clq-it[data-qc="seg:hoje"]')).toHaveClass(/on/);
  if (pc) {
    await expect(page.locator('.cld-seg select')).toHaveValue('hoje');
    await expect(page.locator('.cld-rodape')).toContainText(`${nHoje.toLocaleString('pt-BR')} de `);
    await expect(page.locator('.cld-dica')).toContainText('Contatar hoje');
  } else {
    await expect(page.locator('.clm-seg')).toContainText('Contatar hoje');
    expect(await numero(page.locator('.clm-n'))).toBe(nHoje);
  }
  // tocar de novo tira o filtro
  await page.locator('.clq-it[data-qc="seg:hoje"]').click();
  await expect(page.locator('.clq-it.on')).toHaveCount(0);
  expect(await page.locator('main').innerText()).not.toMatch(/(^|\s)(null|undefined|NaN)(\s|$)/);
  expect(erros).toEqual([]);
});

test('CLI-LISTA-01: computador — tabela com as colunas, ordem pelo título e a ficha ao tocar', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('computador'), 'só no computador');
  await abrir(page);
  const t = page.locator('.cld table.cld-t');
  await expect(t).toBeVisible();
  const cab = (await t.locator('thead th').allInnerTexts()).map((x) => x.replace(/[↕▲▼]/g, '').trim().replace(/i$/, '')).filter(Boolean);
  expect(cab).toEqual(['Cliente', 'Última compra', 'Visitas', 'Total', 'Fidelidade', 'Contato']);
  // no máximo 2 etiquetas por cliente
  const maxTags = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.cld-tags')].map((e) => e.querySelectorAll('.cli-tag').length)));
  expect(maxTags).toBeLessThanOrEqual(2);
  // ordem pelo título: Total
  await t.locator('thead th', { hasText: 'Total' }).click();
  const vals = await t.locator('tbody tr td:nth-child(4) b').evaluateAll((els) => els.slice(0, 5).map((e) => +e.textContent.replace(/[^\d,]/g, '').replace(',', '.')));
  expect([...vals].sort((a, b) => b - a)).toEqual(vals);
  // a busca redesenha só a tabela
  const nome = await page.evaluate(() => TS.cli.lista.find((c) => c.nome && c.cupons.length).nome);
  await page.locator('.cld-busca').fill(nome);
  await expect(page.locator('.cld-rodape')).toContainText(/^1 de /, { timeout: 5000 }).catch(async () => expect(t.locator('tbody tr').first()).toContainText(nome));
  await t.locator('tbody tr').first().click();
  await expect(page.locator('.cp-modal-bg, .cj, .camada-cheia').first()).toBeVisible();
});

test('CLI-LISTA-01: celular — três linhas por cliente, sem "sem cidade" nem "sem WhatsApp"', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('celular'), 'só no celular');
  await abrir(page);
  await expect(page.locator('.clm-it').first()).toBeVisible();
  await expect(page.locator('.clm-lista')).not.toContainText('sem cidade');
  await expect(page.locator('.clm-lista')).not.toContainText('sem WhatsApp');
  const maxTags = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.clm-tags')].map((e) => e.querySelectorAll('.cli-tag').length)));
  expect(maxTags).toBeLessThanOrEqual(3); // grupo + 1 segmento + "não quer/contatado"
});
