// Filtros em faixa no topo (computador): período na faixa, o resto em "Mais filtros", com etiqueta e contador do que está valendo.
// No celular os filtros continuam na gaveta aberta pelo botão de filtros.
const { test, expect } = require('./_base');

const abrir = async (page) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
};
const ir = async (page, tela) => {
  await page.evaluate((t) => { location.hash = '#' + t; }, tela);
  await page.waitForFunction((t) => TS.state.page === t && !document.querySelector('main .loading .spinner'), tela);
};
const caixa = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, width: r.width, height: r.height }; }, sel);

test('computador: a faixa de filtros fica no topo e o conteúdo usa a largura toda', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('computador'), 'só no computador');
  await abrir(page);
  for (const largura of [1366, 1100]) {
    await page.setViewportSize({ width: largura, height: 900 });
    await ir(page, 'estoque'); // redesenha a tela já na largura nova (os gráficos acompanham)
    await ir(page, 'resumo');
    const faixa = await caixa(page, '#sidebar'), conteudo = await caixa(page, '#content');
    expect(faixa.bottom).toBeLessThanOrEqual(conteudo.top + 1); // em cima, não ao lado
    expect(faixa.height).toBeLessThan(140);
    // moldura do redesenho: o conteúdo é uma coluna de até 1360 px, centralizada (sem coluna de filtros ao lado)
    expect(conteudo.left).toBeLessThanOrEqual(Math.max(0, (largura - 1360) / 2) + 1);
    expect(conteudo.width).toBeGreaterThan(Math.min(largura, 1360) - 20);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: 'a página não rola para o lado em ' + largura + ' px' }).toBeLessThanOrEqual(0);
  }
  const faixa = page.locator('#sidebar');
  await expect(faixa.locator('.chip', { hasText: '28 dias' })).toBeVisible();
  await expect(faixa.locator('input[type=date]')).toHaveCount(2);
  await expect(page.locator('#btnMaisFiltros')).toBeVisible();
  await expect(page.locator('#btnMaisFiltros')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#maisFiltros')).toBeHidden();
  await expect(page.locator('#btnFiltros')).toBeHidden(); // o botão da gaveta é só do celular
});

test('computador: "Mais filtros" abre, filtra, mostra a etiqueta e o contador, e "Limpar" volta', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('computador'), 'só no computador');
  await abrir(page);
  await ir(page, 'resumo');
  const bt = page.locator('#btnMaisFiltros'), pop = page.locator('#maisFiltros');
  await bt.click();
  await expect(pop).toBeVisible();
  await expect(pop).toHaveAttribute('role', 'dialog');
  await expect(bt).toHaveAttribute('aria-expanded', 'true');
  for (const rotulo of ['Ano e mês', 'Vendedor', 'Grupo', 'Categoria', 'Produto contém']) await expect(pop.locator('.f-label', { hasText: rotulo })).toBeVisible();
  // escolhe um vendedor: o painel continua aberto, a etiqueta e o contador aparecem na faixa
  const vend = pop.locator('.f-group', { has: page.locator('.f-label', { hasText: 'Vendedor' }) });
  await vend.locator('.ms-btn').click();
  await vend.locator('.ms-actions button', { hasText: 'Limpar' }).click(); // desmarca todos para escolher um só
  const nome = (await vend.locator('.ms-item').first().innerText()).trim();
  await vend.locator('.ms-item').first().click();
  await page.waitForFunction(() => TS.state.f.vendedores.size === 1);
  await expect(page.locator('#maisFiltros')).toBeVisible();
  await expect(page.locator('.fx-tag')).toHaveText(new RegExp('Vendedor: ' + nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  await expect(page.locator('#btnMaisFiltros .fx-n')).toHaveText('1');
  // digitar no painel não perde o campo quando a tela é redesenhada
  await page.locator('#maisFiltros input[placeholder="Ex.: earl grey"]').pressSequentially('cha', { delay: 200 });
  await page.waitForFunction(() => TS.state.f.produto === 'cha');
  await expect(page.locator('#maisFiltros input[placeholder="Ex.: earl grey"]')).toBeFocused();
  await expect(page.locator('#btnMaisFiltros .fx-n')).toHaveText('2');
  await expect(page.locator('.fx-tag', { hasText: 'Produto: cha' })).toBeVisible();
  // Esc fecha e devolve o foco ao botão
  await page.keyboard.press('Escape');
  await expect(page.locator('#maisFiltros')).toBeHidden();
  await expect(page.locator('#btnMaisFiltros')).toBeFocused();
  // o ✕ da etiqueta tira só aquele filtro
  await page.locator('.fx-tag', { hasText: 'Produto: cha' }).getByRole('button').click();
  await page.waitForFunction(() => TS.state.f.produto === '' && TS.state.f.vendedores.size === 1);
  await expect(page.locator('#btnMaisFiltros .fx-n')).toHaveText('1');
  // clique fora fecha
  await page.locator('#btnMaisFiltros').click();
  await expect(page.locator('#maisFiltros')).toBeVisible();
  await page.locator('h1.page-title').click();
  await expect(page.locator('#maisFiltros')).toBeHidden();
  // Limpar volta ao começo
  await page.locator('#btnLimpar').click();
  await page.waitForFunction(() => TS.state.f.vendedores.size === 0);
  await expect(page.locator('.fx-tag')).toHaveCount(0);
  await expect(page.locator('#btnMaisFiltros .fx-n')).toHaveCount(0);
});

test('computador: tela de um filtro só não tem coluna nem "Mais filtros"; tela sem filtro não tem faixa', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('computador'), 'só no computador');
  await abrir(page);
  for (const tela of ['estoque', 'pedido']) {
    await ir(page, tela);
    const faixa = await caixa(page, '#sidebar'), conteudo = await caixa(page, '#content');
    expect(faixa.height).toBeGreaterThan(0);
    expect(faixa.height).toBeLessThan(70);
    expect(conteudo.left).toBeLessThanOrEqual(4); // coluna de até 1360 px centralizada: em 1366 sobram 3 px de cada lado
    await expect(page.locator('#sidebar input[placeholder="Ex.: earl grey"]')).toBeVisible();
    await expect(page.locator('#btnMaisFiltros')).toHaveCount(0);
    await expect(page.locator('#sidebar .f-uso')).toHaveCount(0); // o aviso de contexto virou o ⓘ ao lado do rótulo
    await expect(page.locator('#sidebar .f-label .dica-i')).toHaveCount(1);
  }
  for (const tela of ['inventario', 'campanhas', 'inicio']) {
    await ir(page, tela);
    await expect(page.locator('#sidebar')).toBeHidden();
    expect((await caixa(page, '#content')).width).toBeGreaterThan(1340);
  }
});

test('celular: os filtros continuam na gaveta, sem faixa nem "Mais filtros"', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('celular'), 'só no celular');
  await abrir(page);
  await ir(page, 'resumo');
  await expect(page.locator('#btnMaisFiltros')).toHaveCount(0);
  await expect(page.locator('.fx-tags')).toHaveCount(0);
  expect((await caixa(page, '#sidebar')).left).toBeLessThan(0); // gaveta fechada, fora da tela
  await page.locator('#btnFiltros').click();
  await expect(page.locator('#sidebar .f-label', { hasText: 'Vendedor' })).toBeVisible();
  await expect(page.locator('#sidebar .f-label', { hasText: 'Produto contém' })).toBeVisible();
  await expect(page.locator('#sidebar .chip', { hasText: '28 dias' })).toBeVisible();
  await page.locator('#btnFecharFiltros').click();
  await expect(page.locator('body')).not.toHaveClass(/filters-open/);
});

test('PER-ONTEM: atalho "Ontem" no período — o dia anterior ao de hoje, comparado com o mesmo dia da semana passada', async ({ page }, info) => {
  await abrir(page);
  await ir(page, 'resumo');
  if (info.project.name.endsWith('celular')) await page.locator('#btnFiltros').click();
  const chip = page.locator(info.project.name.endsWith('celular') ? '.chip' : '#sidebar .chip', { hasText: /^Ontem$/ }).first();
  await expect(chip).toBeVisible();
  await chip.click();
  const r = await page.evaluate(() => ({ de: TS.state.f.de, ate: TS.state.f.ate, hoje: TS.todayDay(), txt: TS.periodoTexto(), preset: TS.state.f.preset }));
  expect(r.preset).toBe('ontem');
  expect([r.de, r.ate]).toEqual([r.hoje - 1, r.hoje - 1]);
  expect(r.txt).toMatch(/^Ontem · \d{2}\/\d{2}\/\d{4}$/);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('FIXO-01: computador — ao rolar, a faixa de filtros fica embaixo da barra e o submenu embaixo dela; celular não prende', async ({ page }, info) => {
  await abrir(page);
  await ir(page, 'resumo');
  await page.waitForTimeout(500);
  await page.mouse.wheel(0, 1500);
  await page.waitForFunction(() => window.scrollY > 300);
  await page.waitForTimeout(300);
  const m = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    return { barra: r('.topbar').bottom, faixa: r('#sidebar'), sub: r('#content .submenu'), fixo: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fixo')) || 0 };
  });
  if (info.project.name.endsWith('computador')) {
    expect(Math.abs(m.faixa.top - m.barra)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.sub.top - m.faixa.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.fixo - m.sub.bottom)).toBeLessThanOrEqual(2); // o que gruda embaixo deles (e o "ver na tabela ›") usa --fixo
    // o painel "Mais filtros" abre por cima do conteúdo mesmo com a página rolada
    await page.click('#btnMaisFiltros');
    await expect(page.locator('#maisFiltros')).toBeVisible();
    const topo = await page.evaluate(() => { const r = document.querySelector('#maisFiltros').getBoundingClientRect(); const el = document.elementFromPoint(r.left + 20, r.top + 20); return !!el && !!el.closest('#maisFiltros'); });
    expect(topo).toBe(true);
  } else {
    expect(m.sub.top).toBeLessThan(0); // no celular o submenu sobe com a página (a barra do topo já ocupa duas linhas)
    expect(m.fixo).toBe(0);
  }
});

// SEM-ANT-01 (pedido do dono, 07/12/2026): atalho "Semana anterior" — a semana passada inteira, de segunda a domingo
test('SEM-ANT-01: o atalho "Semana anterior" escolhe a semana passada inteira, de segunda a domingo', async ({ page }, info) => {
  await abrir(page);
  await ir(page, 'resumo');
  if (info.project.name.endsWith('celular')) await page.locator('#btnFiltros').click();
  const chip = page.locator('#sidebar .chip', { hasText: 'Semana anterior' });
  await chip.click();
  await expect(page.locator('#sidebar .chip.on', { hasText: 'Semana anterior' })).toHaveCount(1);
  const r = await page.evaluate(() => { const f = TS.state.f, hj = TS.todayDay(); const wd = (d) => new Date(d * 864e5).getUTCDay();
    const segAtual = hj - ((wd(hj) + 6) % 7); return { preset: f.preset, seg: wd(f.de), dom: wd(f.ate), dias: f.ate - f.de, fimAntes: f.ate === segAtual - 1, txt: TS.periodoTexto() }; });
  expect(r).toMatchObject({ preset: 'semanaAnt', seg: 1, dom: 0, dias: 6, fimAntes: true });
  expect(r.txt).toMatch(/^Semana anterior · \d{2}\/\d{2}\/\d{4} a \d{2}\/\d{2}\/\d{4}$/);
});
