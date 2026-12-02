const { test, expect } = require('./_base');

// Pedido do dono (24/11/2026): nas Campanhas, "Comprou entre" (período de compra) em Frequência e, em Perfil, "Mora em" (cidade
// do cadastro, com "sem cidade no cadastro") e "Só nesta loja"; na Lista de clientes, cidade sem diferença de caixa/acento
// com "Sem cidade no cadastro" e "Compra mais em". Apresentação, computador e celular.
const abrirCampanhas = async (page) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas', null, { timeout: 60000 });
  await page.evaluate(() => { location.hash = '#campanhas'; });
  await expect(page.getByRole('button', { name: '+ Criar campanha' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: '+ Criar campanha' }).click();
};
const total = (page) => async () => +(await page.locator('.cp-contagem b').innerText()).replace(/\D/g, '');

test('CAMP-PER-01: "Comprou entre" filtra quem comprou no período e aparece no resumo da Frequência', async ({ page }) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await abrirCampanhas(page);
  await expect.poll(total(page)).toBeGreaterThan(0);
  const tudo = await total(page)();
  const b = page.locator('details.cp-bloco').filter({ has: page.locator('summary b', { hasText: /^Frequência$/ }) });
  if (!(await b.locator('.cp-linha', { hasText: 'Comprou entre' }).isVisible())) await b.locator('summary').click();
  const linha = b.locator('.cp-linha', { hasText: 'Comprou entre' });
  await expect(linha.locator('.dica-i')).toHaveCount(1);
  const [de, ate] = [linha.locator('input[type=date]').nth(0), linha.locator('input[type=date]').nth(1)];
  // os últimos 30 dias (pela data da apresentação): menos gente que o total, e alguém
  const [d0, d1] = await page.evaluate(() => { const h = TS.hojeSP(); const t = Date.parse(h + 'T12:00:00Z'); return [new Date(t - 30 * 864e5).toISOString().slice(0, 10), h]; });
  await de.fill(d0); await de.blur(); await ate.fill(d1); await ate.blur();
  await expect.poll(total(page)).toBeLessThan(tudo);
  await expect.poll(total(page)).toBeGreaterThan(0);
  await expect(b.locator('.cp-bloco-res')).toContainText('comprou de');
  // um período em que ninguém comprou: ninguém entra
  await de.fill('2001-01-01'); await de.blur(); await ate.fill('2001-01-31'); await ate.blur();
  await expect.poll(total(page)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'rolagem para o lado').toBeLessThanOrEqual(1);
  expect(erros).toEqual([]);
});

test('CID-01 e CAMP-MULTI-01: Perfil tem "Mora em", aniversário, vendedora e loja com várias escolhas; duas cidades somam as duas listas', async ({ page }) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await abrirCampanhas(page);
  await expect.poll(total(page)).toBeGreaterThan(0);
  const tudo = await total(page)();
  const b = page.locator('.cp-bloco', { hasText: 'Perfil' });
  if (!(await b.locator('.cp-linha', { hasText: 'Mora em' }).isVisible())) await b.locator('summary').click();
  // CAMP-MULTI-01: caixa de marcar várias (a mesma da Lista de clientes); vazio = qualquer cidade
  const mora = b.locator('.cp-linha', { hasText: 'Mora em' });
  await expect(mora.locator('.ms-btn')).toHaveText('qualquer cidade');
  await mora.locator('.ms-btn').click();
  const itens = mora.locator('.ms-item');
  const nomes = await itens.allInnerTexts();
  expect(nomes.length).toBeGreaterThan(1);
  // "sem cidade no cadastro" só aparece quando há cliente sem cidade (a apresentação pode não ter)
  // marca duas cidades: a lista é quem mora em qualquer uma delas (a soma das duas, separadas)
  const cids = nomes.filter((o) => !/sem cidade/.test(o)).slice(0, 2);
  // vazio = tudo desmarcado: marcar ESCOLHE a cidade (CAMP-MULTI-01)
  expect(await mora.locator('.ms-item input:checked').count()).toBe(0);
  const so = async (nome) => {
    await mora.locator('.ms-actions').getByRole('button', { name: 'Limpar' }).click();
    await mora.locator('.ms-item', { hasText: nome }).locator('input').check();
    await page.waitForTimeout(300);
    return total(page)();
  };
  const n1 = await so(cids[0]);
  const n2 = cids[1] ? await so(cids[1]) : 0;
  if (cids[1]) {
    await mora.locator('.ms-item', { hasText: cids[0] }).locator('input').check();
    await expect.poll(total(page)).toBe(n1 + n2);
    await expect(mora.locator('.ms-btn')).toHaveText('2 selecionados');
    await expect(b.locator('.cp-bloco-res')).toContainText(cids[0].replace(/ \(\d+\)$/, ''));
  }
  expect(n1).toBeLessThanOrEqual(tudo);
  await page.keyboard.press('Escape');
  // aniversário em dois meses e "Só nesta loja" entre as lojas
  const loja = b.locator('.cp-linha', { hasText: 'Compra mais em' });
  await loja.locator('.ms-btn').click();
  expect((await loja.locator('.ms-item').allInnerTexts()).some((o) => /^Só nesta loja/.test(o))).toBe(true);
  await page.keyboard.press('Escape');
  const aniv = b.locator('.cp-linha', { hasText: 'Faz aniversário em' });
  await aniv.locator('.ms-btn').click();
  await aniv.locator('.ms-actions').getByRole('button', { name: 'Limpar' }).click();
  await aniv.locator('.ms-item', { hasText: /^janeiro$/i }).locator('input').check();
  await aniv.locator('.ms-item', { hasText: /^fevereiro$/i }).locator('input').check();
  await expect(b.locator('.cp-bloco-res')).toContainText(/aniversário: janeiro, fevereiro/i);
  // a conta: lista guardada como texto (campanha antiga) continua valendo
  expect(await page.evaluate(() => [TS.campListaFiltro('3'), TS.campListaFiltro(['1', '2']), TS.campListaFiltro('')])).toEqual([['3'], ['1', '2'], []]);
  expect(erros).toEqual([]);
});

test('CID-02: Lista de clientes — "Cidade (cadastro)" com contagem e "Compra mais em" nos filtros', async ({ page }, info) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas', null, { timeout: 60000 });
  await page.evaluate(() => { location.hash = '#clilista'; });
  await page.waitForFunction(() => TS.cli && TS.cli.cidades);
  // a conta das cidades: mesma cidade com caixa/acento diferente é uma só; sem cidade fica à parte
  const conta = await page.evaluate(() => {
    const r = TS.cidadesDe([{ cidade: 'TORRES' }, { cidade: 'Torres ' }, { cidade: 'torres' }, { cidade: 'São Paulo' }, { cidade: 'SAO PAULO' }, { cidade: '' }, {}]);
    return { cidades: r.cidades, torres: r.cidadeQtd.get(TS.cidadeChave('Torres')), sem: r.semCidade };
  });
  expect(conta.cidades.map((x) => x[1])).toEqual(['São Paulo', 'Torres']);
  expect(conta.torres).toBe(3);
  expect(conta.sem).toBe(2);
  if (info.project.name.endsWith('computador')) await page.locator('#btnMaisFiltros').click();
  else await page.locator('#btnFiltros').click();
  await expect(page.getByText('Compra mais em', { exact: true }).first()).toBeVisible();
  expect(erros).toEqual([]);
});

test('CAMP-LISTA-01: "Quem entra" lista todos os clientes da campanha (antes parava em 300); a regra de cada segmento aparece no chip', async ({ page }) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await abrirCampanhas(page);
  await expect.poll(total(page)).toBeGreaterThan(0);
  const n = await total(page)();
  const pager = page.locator('.pager').filter({ hasText: / de / }).first();
  if (n > 100) await expect(pager).toContainText(`de ${n.toLocaleString('pt-BR')}`); // as páginas da tabela contam todos
  await expect(page.getByText(/Mostrando 300 de/)).toHaveCount(0);
  // segmentos: a regra no chip e o caminho para a primeira compra de outro período
  const b = page.locator('details.cp-bloco').filter({ has: page.locator('summary b', { hasText: /^Segmentos$/ }) });
  if (!(await b.locator('.chip', { hasText: 'Uma compra só' }).isVisible())) await b.locator('summary').click();
  await expect(b.locator('.chip', { hasText: 'Uma compra só' })).toHaveAttribute('title', /30 dias ou mais/);
  await expect(b.locator('[data-dica=primeira]')).toContainText('Já fez de 1 a 1 compras');
  expect(erros).toEqual([]);
});
