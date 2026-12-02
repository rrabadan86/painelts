const { test, expect } = require('./_base');

// CMP-ANOANT-01 (pedido do dono, 02/12/2026): nos Comparativos, "Histórico de faturamento" e "<período> por vendedor" ganham a
// linha da média do mesmo período do ano anterior (TS.periodosIguais), reta, em traço longo dourado, com as datas no subtítulo.
test('CMP-ANOANT-01: Histórico de faturamento e indicador por vendedor com a média do ano anterior', async ({ page }) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
  await page.evaluate(() => { TS.aplicarPreset('30d'); location.hash = '#comparativos'; });
  await page.waitForFunction(() => TS.state.page === 'comparativos' && document.querySelectorAll('main canvas').length >= 2);
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => {
    const charts = [...document.querySelectorAll('main canvas')].map((c) => Chart.getChart(c)).filter(Boolean);
    const achar = (re) => charts.map((ch) => ch.data.datasets.find((d) => re.test(d.label))).find(Boolean);
    const fat = achar(/^Média (diária|semanal|mensal) do ano anterior$/);
    const vend = achar(/^Média da loja no ano anterior$/);
    // a conta esperada do faturamento: média por dia com venda, no mesmo período 364 dias antes
    const db = TS.db, f = TS.state.f, pi = TS.periodosIguais(f.de, f.ate);
    const idx = TS.filtrar({ usarTamanho: true, de: pi.ano.de, ate: pi.ano.ate }).filter((i) => db.D.grupoC[db.grupoC[i]] !== '');
    const B = TS.baldes(f.de, f.ate), m = new Map();
    for (const i of idx) { const k = B.chave(db.day[i]); m.set(k, (m.get(k) || 0) + (db.vt[i] || 0)); }
    const esperado = TS.mediaPontos([...m.values()]);
    const subs = [...document.querySelectorAll('main .card')].map((c) => c.textContent).filter((t) => /Histórico de faturamento|por vendedor/.test(t)).join(' | ');
    return { fat: fat && { v: fat.data[0], plana: new Set(fat.data).size === 1, cor: fat.borderColor, dash: fat.borderDash }, vend: vend && { v: vend.data[0] }, esperado, subs, ano: pi.ano.de - f.de };
  });
  expect(r.ano).toBe(-364);
  expect(r.fat, 'linha no Histórico de faturamento').toBeTruthy();
  expect(r.fat.plana).toBe(true);
  expect(Math.abs(r.fat.v - r.esperado)).toBeLessThan(0.01);
  expect(r.fat.dash).toEqual([12, 6]);
  expect(r.vend, 'linha no indicador por vendedor').toBeTruthy();
  expect(r.vend.v).toBeGreaterThan(0);
  expect(r.subs).toMatch(/traço longo dourado = média do ano anterior \(\d{2}\/\d{2}\/\d{4} a \d{2}\/\d{2}\/\d{4}\)/);
  expect(erros).toEqual([]);
});
