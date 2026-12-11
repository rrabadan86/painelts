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

test('computador: a linha do caminho fica no alto, o menu na esquerda e o conteúdo usa o resto da largura (NAV-LAT-01)', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('computador'), 'só no computador');
  await abrir(page);
  for (const largura of [1500, 1366, 1100]) {
    await page.setViewportSize({ width: largura, height: 900 });
    await ir(page, 'estoque'); // redesenha a tela já na largura nova (os gráficos acompanham)
    await ir(page, 'resumo');
    const faixa = await caixa(page, '#sidebar'), conteudo = await caixa(page, '#content'), menu = await caixa(page, '.topbar');
    expect(faixa.bottom).toBeLessThanOrEqual(conteudo.top + 1); // em cima, não ao lado
    expect(faixa.height).toBeLessThan(140);
    // o menu é a coluna da esquerda: aberto a partir de 1440 px, só com os ícones de 1200 a 1439 e, abaixo de 1200, fora da tela
    // (abre por cima pelo ☰); o conteúdo começa depois dele
    const lat = largura >= 1440 ? 232 : largura >= 1200 ? 68 : 0;
    if (lat) { expect(menu.left).toBe(0); expect(menu.height).toBeGreaterThan(800); expect(menu.width).toBe(lat); }
    else await expect(page.locator('.topbar')).toBeHidden();
    expect(Math.abs(faixa.left - lat)).toBeLessThanOrEqual(1);
    expect(conteudo.left).toBeGreaterThanOrEqual(lat - 1);
    expect(conteudo.width).toBeGreaterThan(largura - lat - 20);
    await expect(page.locator('#caminho')).toHaveText(/Vendas\s*›\s*Resumo/);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: 'a página não rola para o lado em ' + largura + ' px' }).toBeLessThanOrEqual(0);
  }
  // abaixo de 1200 px: o ☰ abre o menu por cima; trocar de tela fecha
  await expect(page.locator('#btnMenu')).toBeVisible();
  await expect(page.locator('#lojaSel')).toBeVisible(); // a loja fica na linha do caminho
  await page.locator('#btnMenu').click();
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.locator('#tabs .nav-sub a.on')).toHaveText('Resumo');
  await page.locator('#tabs .nav-sub a', { hasText: 'Comparativos' }).click();
  await page.waitForFunction(() => TS.state.page === 'comparativos');
  await expect(page.locator('.topbar')).toBeHidden();
  // o período é um botão com o atalho e as datas; os atalhos e as datas abrem por cima
  await page.setViewportSize({ width: 1500, height: 900 });
  await ir(page, 'estoque');
  await ir(page, 'resumo');
  const per = page.locator('#btnPeriodo');
  await expect(per).toHaveText(/\d{2}\/\d{2}\/\d{4} a \d{2}\/\d{2}\/\d{4}/);
  await expect(page.locator('#popPeriodo')).toBeHidden();
  await per.click();
  await expect(page.locator('#popPeriodo')).toBeVisible();
  await expect(page.locator('#popPeriodo .chip', { hasText: '28 dias' })).toBeVisible();
  await expect(page.locator('#popPeriodo input[type=date]')).toHaveCount(2);
  await page.locator('#popPeriodo .chip', { hasText: 'Mês anterior' }).click();
  await page.waitForFunction(() => TS.state.f.preset === 'mesAnt');
  await expect(page.locator('#popPeriodo')).toBeHidden(); // o atalho aplica e fecha
  await expect(page.locator('#btnPeriodo')).toHaveText(/Mês anterior · \d{2}\/\d{2}\/\d{4} a/);
  await expect(page.locator('#btnMaisFiltros')).toBeVisible();
  await expect(page.locator('#btnMaisFiltros')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#maisFiltros')).toBeHidden();
  await expect(page.locator('#btnFiltros')).toBeHidden(); // o botão da gaveta é só do celular
  // as telas do grupo ficam embaixo do grupo no menu (o submenu do alto some); recolhido, o submenu volta
  await expect(page.locator('#tabs .nav-sub a.on')).toHaveText('Resumo');
  await expect(page.locator('#content .submenu')).toBeHidden();
  await page.locator('#btnRecolher').click();
  await expect(page.locator('body')).toHaveClass(/nav-rec/);
  await expect(page.locator('#content .submenu')).toBeVisible();
  await expect(page.locator('#tabs .nav-sub')).toBeHidden();
  await page.locator('#btnRecolher').click();
  await expect(page.locator('body')).not.toHaveClass(/nav-rec/);
  await page.evaluate(() => localStorage.removeItem('teashop.menuRecolhido'));
});

test('NAV-PE-01: menu aberto com a loja logo abaixo da marca (acima do Início) e o pé numa linha só (Atualizado + ícones), a conta embaixo', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('computador'), 'só no computador');
  await abrir(page);
  await page.setViewportSize({ width: 1500, height: 900 });
  await ir(page, 'resumo');
  expect(await page.evaluate(() => document.getElementById('lojaSel').nextElementSibling.id)).toBe('tabs');
  const sel = await caixa(page, '#lojaSel'), tabs = await caixa(page, '#tabs');
  expect(sel.bottom).toBeLessThanOrEqual(tabs.top + 1);
  const pe = await page.evaluate(() => {
    const c = (s) => { const e = document.querySelector(s); if (!e || !e.offsetParent) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, mid: (r.top + r.bottom) / 2 }; };
    return { upd: c('#updated'), ia: c('#btnIA'), script: c('#btnScript'), conta: c('.topbar-right > .user-wrap') };
  });
  for (const k of ['ia', 'script']) if (pe[k]) expect(Math.abs(pe[k].mid - pe.upd.mid), k + ' na mesma linha do Atualizado').toBeLessThan(14);
  expect(pe.conta.top).toBeGreaterThanOrEqual(pe.upd.bottom - 1); // a conta fica embaixo
  // recolhido: a loja volta para a linha do caminho
  await page.locator('#btnRecolher').click();
  await expect(page.locator('body')).toHaveClass(/nav-rec/);
  expect(await page.evaluate(() => !!document.getElementById('lojaSel').closest('#sidebar, .caminho-linha') || document.getElementById('lojaSel').nextElementSibling === document.getElementById('caminho'))).toBe(true);
  await page.locator('#btnRecolher').click();
  await page.evaluate(() => localStorage.removeItem('teashop.menuRecolhido'));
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

test('computador: tela de um filtro só não tem "Mais filtros"; tela sem filtro só tem o caminho', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('computador'), 'só no computador');
  await abrir(page);
  for (const tela of ['estoque', 'pedido']) {
    await ir(page, tela);
    const faixa = await caixa(page, '#sidebar');
    expect(faixa.height).toBeGreaterThan(0);
    expect(faixa.height).toBeLessThan(70);
    await expect(page.locator('#sidebar input[placeholder="Ex.: earl grey"]')).toBeVisible();
    await expect(page.locator('#btnMaisFiltros')).toHaveCount(0);
    await expect(page.locator('#btnPeriodo')).toHaveCount(0);
    await expect(page.locator('#sidebar .f-uso')).toHaveCount(0); // o aviso de contexto virou o ⓘ ao lado do rótulo
    await expect(page.locator('#sidebar .f-label .dica-i')).toHaveCount(1);
  }
  for (const tela of ['inventario', 'campanhas', 'inicio']) {
    await ir(page, tela);
    await expect(page.locator('#caminho')).toBeVisible();
    await expect(page.locator('#filtros')).toBeHidden();
    await expect(page.locator('#btnLimpar')).toBeHidden();
    expect((await caixa(page, '#content')).width).toBeGreaterThan(1366 - 68 - 20);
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
  await page.locator(info.project.name.endsWith('celular') ? '#btnFiltros' : '#btnPeriodo').click();
  const chip = page.locator('#sidebar .chip[aria-label="Ontem"]').first();
  await expect(chip).toBeVisible();
  await chip.click();
  const r = await page.evaluate(() => ({ de: TS.state.f.de, ate: TS.state.f.ate, hoje: TS.todayDay(), txt: TS.periodoTexto(), preset: TS.state.f.preset }));
  expect(r.preset).toBe('ontem');
  expect([r.de, r.ate]).toEqual([r.hoje - 1, r.hoje - 1]);
  expect(r.txt).toMatch(/^Ontem · \d{2}\/\d{2}\/\d{4}$/);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('FIXO-01: computador — ao rolar, a linha do caminho fica no alto (e o submenu embaixo dela com o menu recolhido); celular não prende', async ({ page }, info) => {
  await abrir(page);
  const pc = info.project.name.endsWith('computador');
  if (pc) await page.evaluate(() => localStorage.removeItem('teashop.menuRecolhido')); // abaixo de 1440 px o menu fica recolhido e o submenu aparece no alto
  await ir(page, 'resumo');
  await page.waitForTimeout(500);
  await page.mouse.wheel(0, 1500);
  await page.waitForFunction(() => window.scrollY > 300);
  await page.waitForTimeout(300);
  const m = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    return { barra: r('.topbar').bottom, faixa: r('#sidebar'), sub: r('#content .submenu'), fixo: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fixo')) || 0 };
  });
  if (pc) {
    expect(Math.abs(m.faixa.top)).toBeLessThanOrEqual(1); // NAV-LAT-01: o menu é a coluna da esquerda; a linha do caminho gruda no alto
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
  await page.locator(info.project.name.endsWith('celular') ? '#btnFiltros' : '#btnPeriodo').click();
  const chip = page.locator('#sidebar .chip', { hasText: 'Semana anterior' });
  await chip.click();
  await expect(page.locator('#sidebar .chip.on', { hasText: 'Semana anterior' })).toHaveCount(1);
  const r = await page.evaluate(() => { const f = TS.state.f, hj = TS.todayDay(); const wd = (d) => new Date(d * 864e5).getUTCDay();
    const segAtual = hj - ((wd(hj) + 6) % 7); return { preset: f.preset, seg: wd(f.de), dom: wd(f.ate), dias: f.ate - f.de, fimAntes: f.ate === segAtual - 1, txt: TS.periodoTexto() }; });
  expect(r).toMatchObject({ preset: 'semanaAnt', seg: 1, dom: 0, dias: 6, fimAntes: true });
  expect(r.txt).toMatch(/^Semana anterior · \d{2}\/\d{2}\/\d{4} a \d{2}\/\d{2}\/\d{4}$/);
});

test('PER-SEL-01: o período abre com os atalhos por tipo (com as datas de cada um), De → Até e o mini calendário', async ({ page }, info) => {
  await abrir(page);
  await ir(page, 'resumo');
  if (info.project.name.endsWith('computador')) {
    await page.locator('#btnPeriodo').click();
    const pop = page.locator('#popPeriodo');
    await expect(pop.locator('.per-gr-t')).toHaveText(['Dias', 'Semanas', 'Meses', 'Mais']);
    await expect(pop.getByRole('button', { name: '28 dias', exact: true })).toBeVisible();
    await expect(pop.locator('.chip.on .per-dt')).toHaveText(/^\d{2}\/\d{2}–\d{2}\/\d{2}$/);
    await expect(pop.locator('.per-campos label', { hasText: 'De' }).locator('input[type=date]')).toBeVisible();
    await expect(pop.locator('.per-campos label', { hasText: 'Até' }).locator('input[type=date]')).toBeVisible();
    await expect(pop.locator('.per-dias')).toHaveText('28 dias');
    // calendário: o primeiro toque marca o começo, o segundo aplica (e o painel fica aberto, como nas datas)
    const dias = pop.locator('.per-dia:not(.fora):not([disabled])');
    const [a, b] = [await dias.nth(2).getAttribute('data-dia'), await dias.nth(5).getAttribute('data-dia')];
    await pop.locator(`.per-dia[data-dia="${b}"]`).click();
    await expect(pop.locator('.per-cal-dica')).toContainText('agora toque no último dia');
    await pop.locator(`.per-dia[data-dia="${a}"]`).click();
    const br = (iso) => iso.split('-').reverse().join('/');
    await expect(page.locator('#btnPeriodo')).toHaveText(new RegExp(`${br(a)} a ${br(b)}`));
    await expect(page.locator('#popPeriodo')).toBeVisible();
    await expect(page.locator('#popPeriodo .per-dias')).toHaveText('4 dias');
    expect(await page.evaluate(() => TS.state.f.preset)).toBe('custom');
  } else {
    // celular: na gaveta, o período escolhido em cima e os atalhos em linhas; sem o calendário (o campo abre o do aparelho)
    await page.locator('#btnFiltros').click();
    const g = page.locator('#filtros .f-per');
    await expect(g.locator('.per-resumo')).toBeVisible();
    await expect(g.locator('.per-gr-t').first()).toHaveText('Dias');
    await expect(g.locator('.per-cal')).toBeHidden();
    await expect(g.locator('.per-dt').first()).toBeHidden();
    const y = async (s) => (await g.locator(s).boundingBox()).y;
    expect(await y('.per-resumo')).toBeLessThan(await y('.per-lista'));
  }
});
