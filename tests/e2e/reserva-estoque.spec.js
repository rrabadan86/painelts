const { test, expect } = require('./_base');

// Reserva de estoque para encomenda (RES-ENC): na apresentação, o orçamento fictício nº 3 está aprovado com dois produtos do
// estoque fictício reservados (um que o estoque cobre e outro que não cobre) e a entrega já vencida. A escolha dos produtos é
// pelo código (não depende do dia); as ações ficam só na memória da página.
async function abrir(page, hash) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas', null, { timeout: 60000 });
  await page.evaluate((h) => { location.hash = h; }, hash);
}
const reservas = (page) => page.evaluate(async () => {
  const e = await TS.estoqueBuscar(TS.state.loja);
  const nome = new Map(e.estoque.itens.map((i) => [String(i.cod), i.desc]));
  return Object.entries(e.reservas.porCod).map(([cod, r]) => ({ cod, nome: nome.get(cod), ...r }));
});
const semRolarDeLado = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

test('RES-ENC-01: orçamento aprovado mostra a reserva no estoque, avisa o que falta e "Entregue" encerra (só na memória)', async ({ page }) => {
  await abrir(page, '#orcamento');
  const linha = page.locator('tr, .lmob-it', { hasText: 'Empresa Exemplo Ltda' }).first();
  await expect(linha).toBeVisible({ timeout: 40000 });
  await expect(linha).toContainText('🔒 reservado');
  await linha.click();
  const q = page.locator('.orc-reserva[data-reserva="reservado"]');
  await expect(q).toBeVisible();
  await expect(q).toContainText('Reserva no estoque');
  await expect(q.locator('.orc-res-falta')).toContainText(/faltam .* — entra no Pedido/);
  await expect(q.locator('.orc-ate')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await expect(q).toContainText('a data passou');
  await semRolarDeLado(page);
  // "Liberar a reserva" pede confirmação; cancelar não muda nada
  await q.getByRole('button', { name: 'Liberar a reserva', exact: true }).click();
  await page.locator('.ts-conf').getByRole('button', { name: 'Cancelar' }).click();
  await expect(q).toBeVisible();
  // "Entregue": confirma e a reserva acaba; o orçamento continua aprovado
  await q.getByRole('button', { name: '✓ Entregue', exact: true }).click();
  await page.locator('.ts-conf').getByRole('button', { name: '✓ Entregue' }).click();
  await expect(page.locator('.orc-reserva[data-reserva="entregue"]')).toContainText('a reserva do estoque acabou');
  await expect(page.locator('.inv-cab')).toContainText('Aprovado');
  await page.getByRole('button', { name: '‹ Orçamentos' }).click();
  await expect(page.locator('tr, .lmob-it', { hasText: 'Empresa Exemplo Ltda' }).first()).toContainText('entregue');
});

test('RES-ENC-04: Estoque mostra "🔒 reservado" com o livre e o nº do orçamento, sem o cliente', async ({ page }) => {
  await abrir(page, '#estoque');
  const card = page.locator('#est-tabela');
  await expect(card).toBeVisible({ timeout: 40000 });
  const rs = await reservas(page);
  expect(rs.length).toBeGreaterThanOrEqual(1);
  const r = rs.find((x) => x.livre > 0) || rs[0];
  await card.locator('.est-busca').fill(r.nome);
  const marca = card.locator('.est-reserva').first();
  await expect(marca).toBeVisible();
  await expect(marca).toContainText(/🔒 .* reservado · livre/);
  // a explicação diz o orçamento e não o cliente
  const dica = await marca.getAttribute('title');
  expect(dica).toContain('orçamento nº 3');
  expect(dica).not.toContain('Empresa Exemplo');
  await semRolarDeLado(page);
});

test('RES-ENC-02: entrega vencida aparece no Início', async ({ page }) => {
  await abrir(page, '#inicio');
  await page.locator('.ini-ver-todos').click({ timeout: 40000 });
  await expect(page.locator('body')).toContainText(/Encomenda do orçamento nº 3 era para entregar até \d{2}\/\d{2}/, { timeout: 40000 });
});

test('RES-ENC-04: Pedido conta o reservado — o produto que o estoque não cobre entra com a marca 🔒', async ({ page }) => {
  await abrir(page, '#pedido');
  const completo = page.locator('.seg button', { hasText: /^Site de pedidos completo \(/ }).first();
  await expect(completo).toBeVisible({ timeout: 40000 });
  const r = (await reservas(page)).find((x) => x.falta > 0);
  expect(r, 'a apresentação tem um produto reservado que o estoque não cobre').toBeTruthy();
  // a conta do Pedido põe o produto (sem venda que peça) por causa da encomenda: aparece em "Site de pedidos completo"
  await completo.click();
  await page.locator('.ped-cards-busca, .ped-p2-tools .est-busca').first().fill(r.cod);
  const marca = page.locator('.ped-res').first();
  await expect(marca).toContainText(/🔒 .* reservado · orç\. nº 3/);
  expect(await marca.getAttribute('title')).toContain('Separado para encomenda do orçamento nº 3');
  await semRolarDeLado(page);
});
