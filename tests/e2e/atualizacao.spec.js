// APP-06: aviso "O painel foi atualizado" — a aba aberta compara a versão dos arquivos da tela (o ?v= do app.js) com
// /api/versao e, se mudou, oferece "Recarregar agora". A apresentação não mostra o aviso (TS.demo); aqui o teste
// desliga TS.demo só no instante da conferência e responde /api/versao com uma versão de mentira (nada é gravado).
// APP-02 (lado da tela): ao recarregar os dados sem forçar, o painel manda o If-None-Match e aceita o 304.
const { test, expect } = require('./_base');
// na apresentação o fetch de /api/versao é levado para /api/demo/versao: a rota de mentira pega os dois
const VERSAO = /\/api\/(demo\/)?versao(\?|$)/;

async function abrir(page) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db);
}
/** a conferência roda ao voltar para a aba (visibilitychange); TS.demo é lido antes do fetch e volta logo depois */
const conferir = (page) => page.evaluate(() => { TS.demo = false; document.dispatchEvent(new Event('visibilitychange')); TS.demo = true; });
const minhaVersao = (page) => page.evaluate(() => new URL([...document.scripts].find((x) => /\?v=/.test(x.src)).src).searchParams.get('v'));

test('APP-06: versão nova no servidor mostra "O painel foi atualizado" com "Recarregar agora", que recarrega a página', async ({ page }) => {
  await abrir(page);
  await page.route(VERSAO, (route) => route.fulfill({ json: { v: 'outraversao1' } }));
  await conferir(page);
  const aviso = page.locator('.aviso-versao');
  await expect(aviso).toBeVisible();
  await expect(aviso).toContainText('O painel foi atualizado.');
  // avisa uma vez só
  await conferir(page);
  await page.waitForTimeout(300);
  await expect(page.locator('.aviso-versao')).toHaveCount(1);
  await page.unroute(VERSAO);
  const recarregou = page.waitForEvent('load');
  await aviso.getByRole('button', { name: 'Recarregar agora' }).click();
  await recarregou;
  await page.waitForFunction(() => window.TS && TS.db);
  await expect(page.locator('.aviso-versao')).toHaveCount(0);
});

test('APP-06: mesma versão, nenhum aviso; na apresentação, nunca avisa', async ({ page }) => {
  await abrir(page);
  const v = await minhaVersao(page);
  expect(v).toMatch(/^[0-9a-f]{12}$/);
  let pedidos = 0;
  await page.route(VERSAO, (route) => { pedidos++; route.fulfill({ json: { v } }); });
  await conferir(page);
  await expect.poll(() => pedidos).toBe(1);
  await page.waitForTimeout(300);
  await expect(page.locator('.aviso-versao')).toHaveCount(0);
  // apresentação (TS.demo): nem pergunta ao servidor
  await page.route(VERSAO, (route) => { pedidos++; route.fulfill({ json: { v: 'outraversao1' } }); });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(300);
  expect(pedidos).toBe(1);
  await expect(page.locator('.aviso-versao')).toHaveCount(0);
});

test('APP-02: recarregar os dados sem forçar manda o If-None-Match e o 304 mantém a tela', async ({ page }) => {
  await abrir(page);
  const etag = await page.evaluate(() => TS.etag);
  expect(etag).toBeTruthy();
  const resp = page.waitForResponse((r) => r.url().includes('/api/demo/dados'));
  await page.evaluate(() => TS.recarregar(false));
  const r = await resp;
  expect(r.request().headers()['if-none-match']).toBe(etag);
  expect(r.status()).toBe(304);
  await expect(page.locator('#updated')).not.toHaveClass(/carregando/);
  expect(await page.evaluate(() => !!TS.db)).toBe(true);
});
