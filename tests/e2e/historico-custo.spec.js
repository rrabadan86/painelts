// HIST-CUSTO-01: Comparativos → Histórico com "Faturamento | CMV | Os dois" (com o markup) (mockups aprovados pelo dono em 10/12/2026).
const { test, expect } = require('./_base');

const abrir = async (page, modo) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas' && TS.contas);
  await page.evaluate((m) => { TS.state.histModo = m; TS.aplicarPreset(__mesComVenda()); location.hash = '#comparativos'; }, modo);
};

test('HIST-CUSTO-01: o custo do período é a conta de custovendas.js com o custo de cada venda (a do Resultado)', async ({ page }) => {
  await abrir(page, 'fat');
  const seg = page.locator('#cp-hist .hist-modo');
  await expect(seg).toBeVisible({ timeout: 20000 });
  await expect(seg.getByRole('button')).toHaveText(['Faturamento', 'CMV', 'Os dois']);
  await seg.getByRole('button', { name: 'CMV' }).click();
  const tot = page.locator('#cp-hist [data-custo-total]');
  await expect(tot).toBeVisible({ timeout: 20000 });
  const esperado = await page.evaluate(async () => {
    const M = await TS.custosLoja(), db = TS.db;
    const r = TS.custoVendas.calcular({ idx: TS.filtrar({ usarTamanho: true }), chave: (i) => db.day[i], vt: (i) => db.vt[i] || 0, custo: (i) => M.custo(i), conta: (i) => TS.contaFat(i), centavo: (i) => TS.contas.ehCentavo(db.vu[i]) && !TS.rules.ids.taxaServico.has(db.desc[i]) });
    return { cmv: Math.round(r.tot.total * 100) / 100, mk: r.tot.fat / r.tot.total };
  });
  expect(+(await tot.getAttribute('data-custo-total'))).toBeCloseTo(esperado.cmv, 1);
  // markup = faturamento ÷ CMV
  expect(+(await page.locator('#cp-hist [data-markup]').getAttribute('data-markup'))).toBeCloseTo(esperado.mk, 1);
  await expect(page.locator('#cp-hist [data-markup]')).toContainText('×');
  await expect(page.locator('#cp-hist canvas')).toHaveCount(1);
  await seg.getByRole('button', { name: 'Os dois' }).click();
  await expect(page.locator('#cp-hist .card-title, #cp-hist h2, #cp-hist .card-head').first()).toContainText('Faturamento e CMV');
  await expect(page.locator('#cp-hist .hist-custo[data-modo="dois"]')).toBeVisible();
});

test('HIST-CUSTO-01: produto com custo R$ 0,00 entra estimado e aparece no aviso com a lista', async ({ page }) => {
  await abrir(page, 'custo');
  await expect(page.locator('#cp-hist .hist-custo')).toBeVisible({ timeout: 20000 });
  const nomes = await page.evaluate(() => {
    const M = TS._histMotor.M, orig = M.custo, db = TS.db, alvo = new Set();
    for (let i = 0; i < db.n && alvo.size < 2; i++) if (TS.contaFat(i) && orig(i) != null && db.day[i] >= TS.state.f.de && db.day[i] <= TS.state.f.ate) alvo.add(db.desc[i]);
    M.custo = (i) => (alvo.has(db.desc[i]) ? null : orig(i));
    TS.render();
    return [...alvo].map((d) => db.D.descricao[d]);
  });
  const aviso = page.locator('#cp-hist .hist-semcusto');
  await expect(aviso).toContainText('2 produtos venderam sem custo cadastrado');
  await expect(aviso).toContainText('estimados');
  await aviso.locator('summary').click();
  await expect(aviso.locator('.hist-sc-l')).toHaveCount(2);
  await expect(aviso).toContainText(nomes[0]);
});

test('HIST-CUSTO-01: quem não vê custo fica só com o faturamento (sem o seletor)', async ({ page }) => {
  await abrir(page, 'custo');
  await expect(page.locator('#cp-hist')).toBeVisible({ timeout: 20000 });
  await page.evaluate(() => { TS.eu = { ...TS.eu, perfil: 'vendedor', pode: { ...(TS.eu.pode || {}), custos: false, configurar: false } }; TS.render(); });
  await expect(page.locator('#cp-hist .hist-modo')).toHaveCount(0);
  await expect(page.locator('#cp-hist')).toContainText('Histórico de faturamento');
  await expect(page.locator('#cp-hist [data-custo-total]')).toHaveCount(0);
});
