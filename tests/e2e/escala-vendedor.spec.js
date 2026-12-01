const { test, expect } = require('./_base');
// ESC-19 (decisão do dono, 29/11/2026): em Movimento e escala → Equipe e regras, cada pessoa tem o "Vendedor no AppNext"
// (escolha entre os vendedores ativos da loja, "— mesmo nome —" de padrão). Na apresentação as pessoas da escala da loja
// Shopping Parque (Lívia, Gabi…) já vêm ligadas aos vendedores fictícios ativos (decisão do dono, 29/11/2026: "AppNext: …"
// embaixo do nome, sem aviso); escolhendo o vendedor das férias de exemplo, elas passam a valer na Escala do mês (nada é gravado).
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
  await expect(nota).toContainText('AppNext: '); // a apresentação já liga a pessoa a um vendedor ativo
  await expect(nota).not.toContainText('Nenhum vendedor');
  const sel = linha.locator('select[data-vend]');
  await expect(sel.locator('option').first()).toHaveText('— mesmo nome —');
  const vend = String(ferias.vendedor).trim().toUpperCase();
  await expect(sel.locator(`option[value="${vend}"]`)).toHaveCount(1);
  await sel.selectOption(vend);
  await expect(linha.locator('[data-vend-nota]')).toHaveText(`AppNext: ${vend}`);

  // a Escala do mês do mês das férias: Gabi aparece com os 10 dias de férias
  await page.evaluate((ym) => { TS.state.escMesYm = ym; TS.state.mapaAba = 'escala'; TS.render(); }, ferias.de.slice(0, 7));
  if (info.project.name.endsWith('celular')) {
    await expect(page.locator('.lmob-it', { hasText: '10 férias' }).filter({ hasText: 'Gabi' })).toHaveCount(1);
  } else {
    const resumo = page.locator('table.sem-t.resumo tbody tr').filter({ has: page.locator('th', { hasText: /^Gabi$/ }) });
    await expect(resumo.locator('td').nth(2)).toHaveText('10');
  }
});

// ESC-INI-01 (pedido do dono, 30/11/2026): "Na escala desde" — antes da data, a pessoa aparece com "—" na Escala do mês,
// sem clique e fora de "Deveria trabalhar" (nada é gravado na apresentação).
test('ESC-INI-01: pessoa com data de entrada aparece só a partir dela na Escala do mês', async ({ page }, info) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.waitForFunction(() => TS.state.loja === 'demo-parque' && TS.db && (TS.db.metas || []).some((m) => m.id === 'demo-parque'));
  await page.evaluate(() => { TS.state.mapaOp = null; TS.state.mapaAba = 'equipe'; location.hash = '#mapa'; TS.render(); });
  const ym = await page.evaluate(() => TS.hojeSP().slice(0, 7));
  const linha = page.locator('table.op-pessoas tbody tr').nth(3); // Bia
  await expect(linha.locator('input[aria-label="Nome na escala"]')).toHaveValue('Bia');
  const ini = linha.locator('input[data-inicio]');
  await ini.fill(`${ym}-16`); await ini.press('Enter'); await ini.blur();
  await page.waitForFunction(() => ((TS.state.mapaOp.op.equipe.pessoas || [])[3] || {}).inicio);
  await page.evaluate((m) => { TS.state.escMesYm = m; TS.state.mapaAba = 'escala'; TS.render(); }, ym);
  if (info.project.name.endsWith('celular')) {
    await page.evaluate((m) => { TS.state.escDia = `${m}-02`; TS.render(); }, ym); // o dia 2: Bia ainda não entrou
    await expect(page.locator('.escm-p').filter({ hasText: 'Bia' }).locator('.escm-h.antes')).toHaveText('Ainda não entrou');
  } else {
    const antes = page.locator('table.sem-t td.antes');
    expect(await antes.count()).toBeGreaterThanOrEqual(10); // dias 1 a 15 do mês (sem os do mês vizinho)
    await expect(antes.first()).toHaveText('—');
    await expect(page.locator('.mes-leg')).toContainText('antes de entrar na escala');
  }
});

// ESC-VIG-07 (pedido do dono, 30/11/2026): "a partir de janeiro o horário muda" — novas regras a partir de um mês, sem mexer
// nos meses de antes; a Escala do mês daquele mês usa as regras novas (nada é gravado na apresentação).
test('ESC-VIG-07: novas regras a partir de um mês mudam a escala só daquele mês em diante', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.waitForFunction(() => TS.state.loja === 'demo-parque' && TS.db && (TS.db.metas || []).some((m) => m.id === 'demo-parque'));
  await page.evaluate(() => { TS.state.mapaOp = null; TS.state.opVig = {}; TS.state.mapaAba = 'equipe'; location.hash = '#mapa'; TS.render(); });
  const { prox, atual } = await page.evaluate(() => { const h = TS.hojeSP(); const d = new Date(Date.UTC(+h.slice(0, 4), +h.slice(5, 7), 1)); return { prox: d.toISOString().slice(0, 7), atual: h.slice(0, 7) }; });
  await page.locator('input[data-vig-mes]').fill(prox);
  await page.locator('button[data-vig-criar]').click();
  await expect(page.locator('.op-vig .seg')).toContainText('A partir de');
  await expect(page.locator('.op-vig-txt')).toContainText('As de antes não mudam');
  // segunda abre 1h mais tarde nas regras novas
  const seg = page.locator('table.op-horas tbody tr').first().locator('input[type=time]').first();
  const antes = await seg.inputValue();
  const novo = `${String(+antes.slice(0, 2) + 1).padStart(2, '0')}${antes.slice(2)}`;
  await seg.evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('change')); }, novo);
  const r = await page.evaluate(() => { const o = TS.state.mapaOp.op; return { base: o.funcionamento.seg.abre, vig: o.vigencias[0].funcionamento.seg.abre }; });
  expect(r).toEqual({ base: antes, vig: novo });
  // escala do mês das regras novas: diz que usa as regras a partir dele; o mês atual não
  await page.evaluate(() => { TS.state.mapaAba = 'escala'; TS.render(); });
  await expect(page.locator('.card', { hasText: 'Escala do mês' }).first()).toContainText('Usa as regras a partir de');
  await page.evaluate((m) => { TS.state.escMesYm = m; TS.render(); }, atual);
  await expect(page.locator('.card', { hasText: 'Escala do mês' }).first()).not.toContainText('Usa as regras a partir de');
  // excluir as regras novas volta tudo ao de antes
  await page.evaluate(() => { TS.state.mapaAba = 'equipe'; TS.render(); });
  await page.locator('button[data-vig-excluir]').click();
  await page.locator('.ts-aviso-bg').last().getByRole('button', { name: 'Excluir' }).click();
  await expect(page.locator('button[data-vig-excluir]')).toHaveCount(0);
  expect(await page.evaluate(() => TS.state.mapaOp.op.vigencias)).toBeUndefined();
});
