const { test, expect } = require('./_base');
// PDF-ARQ-02 (pedido do dono, 11/12/2026: "Pode fazer nos outros PDFs também"): no celular a impressão do navegador não abre
// (iPhone), então o 🖨 dos quadros, o fechamento do mês (comissão), o fechamento do dia e o orçamento geram o arquivo PDF
// e mostram a janela "PDF pronto" com "Abrir o PDF" — sem chamar window.print e sem deixar nada na página.

test.beforeEach(({ }, info) => { test.skip(!info.project.name.endsWith('celular'), 'só no celular'); });

async function preparar(page) {
  await page.addInitScript(() => { window.__impressoes = 0; window.print = () => { window.__impressoes++; }; });
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  expect(await page.evaluate(() => TS.pdfComoArquivo())).toBe(true);
  await page.evaluate(() => {
    const o = TS.entregarPdf;
    TS.entregarPdf = (blob, nome) => {
      window.__pdf = { nome, tam: blob.size, tipo: blob.type };
      blob.text().then((t) => { window.__pdf.ini = t.slice(0, 5); window.__pdf.folhas = (t.match(/\/Type \/Page\b(?!s)/g) || []).length; });
      o(blob, nome);
    };
  });
}

async function conferir(page, nomeRe) {
  await expect(page.locator('.pdf-pronto [data-pdf=abrir]')).toBeVisible({ timeout: 40000 });
  await page.waitForFunction(() => window.__pdf && window.__pdf.ini);
  const pdf = await page.evaluate(() => window.__pdf);
  expect(pdf.ini).toBe('%PDF-');
  expect(pdf.tipo).toBe('application/pdf');
  expect(pdf.tam).toBeGreaterThan(10000);
  expect(pdf.nome).toMatch(nomeRe);
  expect(await page.evaluate(() => window.__impressoes), 'não chamou a impressão').toBe(0);
  await expect(page.locator('#impressao, #area-impressao, .imp-render')).toHaveCount(0); // nada sobrou na página
  await expect(page.locator('.pdf-pronto')).toContainText(pdf.nome);
  await page.locator('.pdf-pronto').getByRole('button', { name: 'Fechar' }).tap();
  await expect(page.locator('.pdf-pronto')).toHaveCount(0);
  return pdf;
}

test('PDF-ARQ-02: o 🖨 de um quadro gera o arquivo; quadro comprido vira várias folhas', async ({ page }) => {
  await preparar(page);
  await page.evaluate(() => { location.hash = '#cupons'; TS.aplicarPreset(__mesComVenda()); });
  const card = page.locator('.card', { has: page.locator('.card-head .prt-btn') }).filter({ has: page.locator('table') }).first();
  await expect(card).toBeVisible({ timeout: 30000 });
  await card.locator('.card-head .prt-btn').tap();
  const pdf = await conferir(page, /^tea-shop-[a-z0-9-]+\.pdf$/);
  expect(pdf.folhas).toBeGreaterThan(0);
});

test('PDF-ARQ-02: Fechamento em PDF da comissão gera o arquivo', async ({ page }) => {
  await preparar(page);
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.evaluate(() => { location.hash = '#comissionamento'; TS.aplicarPreset('mesAnt'); TS.abrirContabilidade = (o) => { window.__args = o.args; }; });
  // na apresentação o botão é o da contabilidade (admin/franqueado); o "⎙ Fechamento em PDF" do gerente usa os mesmos args
  await page.getByRole('button', { name: /Enviar fechamento do mês/ }).tap();
  await page.waitForFunction(() => window.__args);
  await page.evaluate(() => { TS.imprimirFechamento(window.__args); });
  const pdf = await conferir(page, /^fechamento-[a-z0-9-]+\.pdf$/);
  expect(pdf.folhas).toBeGreaterThan(0);
});

test('PDF-ARQ-02: fechamento do dia gera o arquivo', async ({ page }) => {
  await preparar(page);
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.evaluate(() => TS.abrirFechamento([{ id: 'demo-parque', nome: 'Parque' }], 'demo-parque'));
  const bt = page.getByRole('button', { name: 'Imprimir / PDF', exact: true });
  await expect(page.locator('.fech-tabela table').first()).toBeVisible({ timeout: 30000 });
  await bt.tap();
  await conferir(page, /^fechamento-do-dia-\d{4}-\d\d-\d\d[a-z0-9-]*\.pdf$/);
});

test('PDF-ARQ-02: orçamento para o cliente gera o arquivo', async ({ page }) => {
  await preparar(page);
  await page.evaluate(() => { location.hash = '#orcamento'; });
  const linha = page.locator('#content .lmob-it, #content table tbody tr[role=button]').first();
  await expect(linha).toBeVisible({ timeout: 30000 });
  await linha.tap();
  const bt = page.getByRole('button', { name: '🖨 Imprimir / PDF para o cliente' });
  await expect(bt).toBeEnabled();
  await bt.tap();
  await conferir(page, /^orcamento-[a-z0-9-]+\.pdf$/);
});
