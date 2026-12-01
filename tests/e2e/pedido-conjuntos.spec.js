const { test, expect } = require('./_base');

// EST-PED-CONJ-03: venda conjunta do site (mug → infusor) no Pedido, na apresentação. A rota fictícia guarda um infusor para
// as mugs do catálogo; ao pôr uma mug no pedido aparece "+ N Infusor … vem junto no site" e o valor do pedido soma o infusor.
// Não depende do dia: a quantidade é posta à mão (0 e depois 2).
const brl = (t) => +String(t).replace(/[^\d,-]/g, '').replace(',', '.');

test('EST-PED-CONJ-03: mug no pedido mostra o infusor que vem junto e o valor do pedido soma os dois', async ({ page }, info) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const celular = info.project.name.endsWith('celular');
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas', null, { timeout: 60000 });
  await page.evaluate(() => { location.hash = '#pedido'; });
  await expect(page.locator('.seg button', { hasText: /^Site de pedidos completo \(/ })).toBeVisible({ timeout: 40000 });
  // a mug com conjunto fictício (a primeira de unidade em unidade) e os preços do catálogo
  const alvo = await page.evaluate(async () => {
    const p = await (await fetch(TS.api(`pedido?loja=${encodeURIComponent(TS.state.loja)}`))).json();
    const cat = new Map(p.catalogo.itens.map((c) => [String(c.cod), c]));
    const cod = Object.keys(p.conjuntos || {}).find((k) => cat.get(k) && (cat.get(k).mult || 1) === 1);
    if (!cod) return null;
    const j = p.conjuntos[cod].junto[0];
    return { nome: cat.get(cod).nome, preco: cat.get(cod).preco, junto: j.nome, precoJ: j.preco };
  });
  expect(alvo, 'a apresentação tem uma mug com infusor guardado').not.toBeNull();
  await page.locator('.seg button', { hasText: /^Site de pedidos completo \(/ }).click();
  if (celular) await page.locator('.ped-cards-busca').fill(alvo.nome);
  else await page.getByPlaceholder('Buscar produto…').fill(alvo.nome);
  const linha = () => page.locator(celular ? '.ped-card' : '.ped-t tbody tr', { hasText: alvo.nome }).first();
  const qtd = async (v) => { const q = linha().locator('input.ped-q'); await q.fill(String(v)); await q.blur(); };
  await qtd(0);
  await expect(linha().locator('.ped-junto')).toHaveCount(0);
  const antes = brl(await page.locator('.ped-h-total').innerText());
  await qtd(2);
  const junto = linha().locator('.ped-junto');
  await expect(junto).toContainText(`+ 2 ${alvo.junto}`);
  await expect(junto).toContainText('vem junto no site');
  await expect(junto.locator('.dica-i')).toHaveAttribute('aria-label', /O site vende a mug só com o infusor; o painel já soma no valor e na proporção\. Visto pelo carrinho em \d\d\/\d\d\./);
  // o valor do pedido soma a mug e o infusor (o herói mostra sem centavos)
  await expect.poll(async () => brl(await page.locator('.ped-h-total').innerText()) - antes).toBeGreaterThan(2 * alvo.preco + 2 * alvo.precoJ - 1.5);
  const depois = brl(await page.locator('.ped-h-total').innerText());
  expect(depois - antes).toBeLessThan(2 * alvo.preco + 2 * alvo.precoJ + 1.5);
  await expect(page.locator('.ped-h-junto')).toContainText('de itens que vêm junto (infusores)');
  // tirou a mug: a linha "vem junto" some
  await qtd(0);
  await expect(linha().locator('.ped-junto')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'rolagem para o lado').toBeLessThanOrEqual(1);
  expect(erros).toEqual([]);
});
