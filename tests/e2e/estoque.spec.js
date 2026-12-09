const { test, expect, nomesOpcoes, opcaoAtiva } = require('./_base');

// Estoque: tabela única com todos os produtos da planilha do AppNext, busca em todos e aviso de nota lançada depois da planilha
test('Estoque: tabela única — filtros, busca em todos os produtos, quadros que filtram e nota ainda fora do saldo', async ({ page }) => {
  // nota fictícia lançada depois da planilha de estoque, com um produto que tem saldo
  await page.route('**/api/demo/estoque/notas*', async (route) => {
    const j = await (await route.fetch()).json();
    const e = await (await page.request.get('/api/demo/estoque?loja=demo-centro')).json();
    const it = (e.estoque || e).itens.find((x) => x.qtd > 0);
    const amanha = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
    j.notas = [{ nf: 7777, serie: 1, entrada: amanha, emissao: amanha, status: 'Concluída', motivo: 'Compra', fornecedor: 'Teste', itens: [{ cod: it.cod, nome: it.desc, un: it.un, qtd: 3, custo: 10 }] }, ...(j.notas || [])];
    await route.fulfill({ json: j });
  });
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { location.hash = '#estoque'; });
  const card = page.locator('#est-tabela');
  await expect(card).toBeVisible();
  // filtros: abas no computador, folha de opções no celular (FOLHA-01)
  const filtros = await nomesOpcoes(page, card.locator('.est-tools'));
  [/O que repor/, /Perdendo venda/, /Parados/, /Sobrando/, /Fora de linha · liquidar/, /Com saldo/, /Todos/].forEach((re, i) => expect(filtros[i]).toMatch(re));
  expect(filtros).toHaveLength(7);
  expect(await opcaoAtiva(page, card.locator('.est-tools'))).toMatch(/O que repor/);

  // aviso da nota lançada depois da planilha
  await expect(card.locator('.est-notas-depois')).toContainText('NF 7777');

  // busca acha produto que NÃO está em "O que repor" (busca em todos)
  const fora = await page.evaluate(async () => {
    const e = await TS.estoqueBuscar(TS.state.loja);
    const nomes = new Set([...document.querySelectorAll('#est-tabela tbody tr, #est-tabela .lmob-it')].map((tr) => (tr.querySelector('td') || tr.querySelector('.lmob-nome')).textContent));
    return e.estoque.itens.find((i) => i.qtd > 0 && ![...nomes].some((n) => n.includes(i.desc))).desc;
  });
  await card.locator('.est-busca').fill(fora);
  await expect(card.locator('.est-busca-info')).toContainText('entre todos');
  await expect(card.locator('tbody, .lmob').first()).toContainText(fora);
  await card.locator('.est-busca').fill('');

  // a linha "Parado" do cartão-herói filtra a tabela
  await page.locator('.est-p2-heroi .linhas-num-a', { hasText: 'Parado' }).click();
  await expect.poll(() => opcaoAtiva(page, card.locator('.est-tools'))).toContain('Parados');
  await expect(card.locator('tbody .badge, .lmob-it .badge').first()).toHaveText('Parado');

  // o produto da nota aparece marcado, com a quantidade que ainda não está no saldo
  const daNota = await page.evaluate(async () => (await TS.estoqueBuscar(TS.state.loja)).estoque.itens.find((x) => x.qtd > 0).desc);
  await card.locator('.est-busca').fill(daNota);
  await expect(card.locator('tr.est-tem-entrada, .lmob-it.est-tem-entrada').first()).toBeVisible();
  await expect(card.locator('.est-entrada').first()).toContainText('NF 7777');
  await expect(card.locator('.est-entrada').first()).toContainText('ainda não está no saldo');
  const larga = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(larga).toBeLessThanOrEqual(1);
});

// ESTQ-GRP-01 (pedido do dono, 09/12/2026): Grupo e Subgrupo na tabela de Produtos do Estoque, como no Pedido
test('ESTQ-GRP-01: Estoque → Produtos filtra por grupo e subgrupo e as abas contam só o filtrado', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { TS.state.estSit = 'todos'; TS.state.estFx = null; location.hash = '#estoque'; });
  const card = page.locator('#est-tabela');
  await expect(card.locator('select[data-fx="gp"]')).toBeVisible();
  const linhas = () => card.locator('tbody tr:not(.t-vazio-tr), .lmob-it').count();
  const opGp = await card.locator('select[data-fx="gp"] option').allInnerTexts();
  expect(opGp[0]).toBe('Grupo: todos');
  // escolhe o primeiro grupo de verdade: a tabela e a contagem diminuem e a opção diz quantos são
  const op = opGp.find((t) => /\(\d+\)$/.test(t) && !/sem grupo/.test(t));
  const n = Number(op.match(/\((\d+)\)$/)[1]);
  const valor = op.replace(/^Grupo: /, '').replace(/ \(\d+\)$/, '');
  await card.locator('select[data-fx="gp"]').selectOption(valor);
  await expect(card.locator('.est-fx-n')).toHaveText(`${n} ${n === 1 ? 'produto' : 'produtos'}`);
  await expect(card.locator('select[data-fx="gp"]')).toHaveClass(/\bon\b/);
  // a aba "Todos" conta o mesmo número
  expect((await nomesOpcoes(page, card.locator('.est-tools'))).find((t) => /Todos/.test(t))).toContain(`(${n})`);
  if (n <= 40) expect(await linhas()).toBe(n);
  // subgrupo: as opções contam dentro do grupo escolhido
  const sb = card.locator('select[data-fx="sb"]');
  if (await sb.count()) {
    const opSb = (await sb.locator('option').allInnerTexts()).slice(1);
    const soma = opSb.reduce((a, t) => a + Number((t.match(/\((\d+)\)$/) || [0, 0])[1]), 0);
    expect(soma).toBe(n);
  }
  await card.locator('.est-fx-limpa').click();
  await expect(card.locator('.est-fx-n')).toHaveCount(0);
  await expect(card.locator('select[data-fx="gp"]')).toHaveValue('');
});
