const { test, expect } = require('./_base');

// COM-PER-01 (bug visto pelo dono em 24/11/2026): Equipe → Comissionamento com "Hoje" comparava as vendas do dia com a meta
// do mês inteiro (3% da meta). Agora, com período menor que o mês, o topo compara as vendas do período com a meta do período
// (para "Hoje", a mesma Meta de hoje do Início) e a comissão continua sendo do mês, contra a meta do mês.
const abrir = async (page) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas', null, { timeout: 60000 });
  // a loja que abre todos os dias: a Centro fecha no domingo e aí "Hoje" fica sem venda
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.waitForFunction(() => TS.state.loja === 'demo-parque' && TS.db);
  await page.waitForLoadState('networkidle'); // os dados da loja nova chegam depois da troca
};

test('COM-PER-01: "Hoje" no Comissionamento usa a meta de hoje (a mesma do Início); a comissão segue do mês', async ({ page }) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page);
  // a Meta de hoje do Início (cartão da coluna da direita)
  await page.evaluate(() => { location.hash = '#inicio'; });
  const metaInicio = (await page.locator('.md-card .md-num b').first().innerText()).trim();
  // Comissionamento com o mês atual: o topo é o do mês (sem a linha do período)
  await page.evaluate(() => { TS.aplicarPreset(__mesComVenda()); location.hash = '#comissionamento'; TS.render(); });
  await expect(page.locator('.heroi-col').first()).toContainText('Vendas da meta');
  await expect(page.locator('[data-aviso="periodo-parcial"]')).toHaveCount(0);
  const aPagarMes = (await page.locator('.heroi-col', { hasText: 'Total a pagar' }).locator('.heroi-num').innerText()).trim();
  // "Hoje": a meta do período é a Meta de hoje do Início; a comissão (total a pagar) não muda — é do mês
  // (DATA-03: no dia em que a loja não abre, 01/01, o Início diz "Loja fechada hoje" e não há vendas de hoje para comparar)
  const fechadaHoje = await page.evaluate(() => !TS.lojaAberta((TS.db.metas || []).find((m) => m.id === TS.state.loja), TS.hojeSP()));
  if (fechadaHoje) expect(metaInicio).toBe('Loja fechada hoje');
  else {
    await page.evaluate(() => { TS.aplicarPreset('hoje'); TS.render(); });
    const col = page.locator('.heroi-col', { hasText: 'Vendas da meta hoje' });
    await expect(col).toBeVisible();
    await expect(col.locator('.com-meta-per')).toContainText(`Meta de hoje ${metaInicio}`); // o nome segue o filtro
    await expect(page.locator('[data-aviso="periodo-parcial"]')).toContainText('A comissão, o total a pagar e a tabela abaixo são do mês');
    await expect(page.locator('.heroi-col', { hasText: 'Total a pagar' }).locator('.heroi-num')).toHaveText(aPagarMes);
  }
  // "Semana atual" também é período parcial (a menos que a semana comece no dia 1)
  // (a semana que passa para o outro mês, como 30/11 a 06/12, pede para escolher um mês — COM-PER: a comissão é de um mês só)
  const sem = await page.evaluate(() => { TS.aplicarPreset('semana'); TS.render(); return { inicioMes: TS.dayToIso(TS.state.f.de).slice(8) === '01', umMes: !!TS.periodoUmMes() }; });
  if (!sem.umMes) await expect(page.locator('.notice[data-aviso="escolha-um-mes"]')).toContainText('Escolha um mês');
  else if (!sem.inicioMes) await expect(page.locator('.heroi-col', { hasText: 'Vendas da meta na semana' })).toContainText('Meta da semana');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'rolagem para o lado').toBeLessThanOrEqual(1);
  expect(erros).toEqual([]);
});
