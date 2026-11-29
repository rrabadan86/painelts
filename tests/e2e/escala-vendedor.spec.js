const { test, expect } = require('./_base');
// ESC-19 (decisão do dono, 29/11/2026): em Movimento e escala → Equipe e regras, cada pessoa tem o "Vendedor no AppNext"
// (escolha entre os vendedores ativos da loja, "— mesmo nome —" de padrão). Na apresentação os nomes da escala da loja
// Shopping Parque (Lívia, Gabi…) não são os dos vendedores fictícios: aparece o aviso embaixo do nome; escolhendo o
// vendedor, aparece "AppNext: …" e as férias cadastradas para esse vendedor passam a valer na Escala do mês (nada é gravado).
// Não depende do dia: as férias de exemplo da apresentação ficam sempre no mês anterior ao de hoje (dias 5 a 14).

test('ESC-19: escolher o vendedor no AppNext liga a pessoa da escala às férias do vendedor', async ({ page }, info) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.waitForFunction(() => TS.state.loja === 'demo-parque' && TS.db && (TS.db.metas || []).some((m) => m.id === 'demo-parque'));
  const ferias = await page.evaluate(() => ((TS.db.metas.find((m) => m.id === 'demo-parque') || {}).ferias || [])[0] || null);
  expect(ferias, 'a apresentação tem férias de exemplo').not.toBeNull();
  await page.evaluate(() => { TS.state.mapaOp = null; TS.state.mapaAba = 'equipe'; location.hash = '#mapa'; TS.render(); });

  const linha = page.locator('table.op-pessoas tbody tr').nth(1); // Lívia, Gabi, Renata, Bia (src/demo.js)
  await expect(linha.locator('input[aria-label="Nome na escala"]')).toHaveValue('Gabi');
  const nota = linha.locator('[data-vend-nota]');
  await expect(nota).toContainText('Nenhum vendedor com esse nome nas vendas');
  const sel = linha.locator('select[data-vend]');
  await expect(sel.locator('option').first()).toHaveText('— mesmo nome —');
  const vend = String(ferias.vendedor).trim().toUpperCase();
  await expect(sel.locator(`option[value="${vend}"]`)).toHaveCount(1);
  await sel.selectOption(vend);
  await expect(linha.locator('[data-vend-nota]')).toHaveText(`AppNext: ${vend}`);

  // a Escala do mês do mês das férias: Gabi aparece com os 10 dias de férias
  await page.evaluate((ym) => { TS.state.escMesYm = ym; TS.state.mapaAba = 'escala'; TS.render(); }, ferias.de.slice(0, 7));
  if (info.project.name === 'celular') {
    await expect(page.locator('.lmob-it', { hasText: '10 férias' }).filter({ hasText: 'Gabi' })).toHaveCount(1);
  } else {
    const resumo = page.locator('table.sem-t.resumo tbody tr').filter({ has: page.locator('th', { hasText: /^Gabi$/ }) });
    await expect(resumo.locator('td').nth(2)).toHaveText('10');
  }
});
