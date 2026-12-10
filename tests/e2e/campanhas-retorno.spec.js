// Retorno das campanhas (CAMP-TOT-01): cartão-herói em Clientes → Campanhas e em Indicadores, com a mesma conta
// (TS.campRetorno.geral: cada cliente e cada compra contam uma vez, mesmo com duas campanhas no mesmo prazo).
const { test, expect } = require('./_base');

const abrir = async (page, tela) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate((t) => { location.hash = '#' + t; }, tela);
};
const semLixo = async (loc) => expect(await loc.innerText()).not.toMatch(/(^|[\s>(\d])(null|undefined|NaN|\[object Object\])(?=$|[\s<).,])/m);

test('CAMP-TOT-01 Campanhas e Indicadores mostram o mesmo retorno, sem repetir compra', async ({ page }) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page, 'campanhas');
  const heroi = page.locator('.heroi[aria-label="Retorno das campanhas"]');
  await expect(heroi).toBeVisible();
  await expect(heroi.locator('.heroi-col')).toHaveCount(3);
  // os números são os da conta única
  const conta = await page.evaluate(async () => {
    const l = await TS.campanhasDaLoja();
    const cup = (cpf) => { const c = TS.cli.porCPF.get(cpf); return c ? c.cupons : []; };
    const g = TS.campRetorno.geral(l, cup, TS.todayDay(), TS.cliApi.noPeriodo());
    return { fat: TS.fmt.brl0(g.rec.vt), volt: TS.fmt.int(g.rec.volt), n: g.rec.n };
  });
  expect(conta.n).toBeGreaterThan(0);
  await expect(heroi.locator('.heroi-col').nth(0).locator('.heroi-num')).toHaveText(conta.fat);
  await expect(heroi.locator('.heroi-col').nth(1).locator('.heroi-num')).toHaveText(conta.volt);
  await expect(heroi.locator('.heroi-col').nth(1)).toContainText(`de ${conta.n}`);
  await semLixo(heroi);
  // Indicadores: o mesmo cartão, com o caminho para as campanhas
  await page.evaluate(() => { location.hash = '#clientes'; });
  const ind = page.locator('.heroi[aria-label="Retorno das campanhas"]');
  await expect(ind.locator('.heroi-col').nth(0).locator('.heroi-num')).toHaveText(conta.fat);
  await ind.getByRole('link', { name: 'Ver campanhas ›' }).click();
  await expect(page).toHaveURL(/#campanhas/);
  expect(erros).toEqual([]);
});

test('CAMP-RET-LISTA-01: tocar no faturamento ou no "voltaram" abre quem voltou, agrupado por cliente (CPF, campanha, total e as compras com data, cupom e valor) e a linha abre a ficha', async ({ page }) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page, 'campanhas');
  const heroi = page.locator('.heroi[aria-label="Retorno das campanhas"]');
  await expect(heroi).toBeVisible();
  const conta = await page.evaluate(async () => {
    const l = await TS.campanhasDaLoja();
    const cup = (cpf) => { const c = TS.cli.porCPF.get(cpf); return c ? c.cupons : []; };
    const g = TS.campRetorno.geral(l, cup, TS.todayDay(), TS.cliApi.noPeriodo());
    return { volt: g.rec.volt, compras: g.rec.compras.length, vt: g.rec.vt, nome: g.rec.compras[0] && g.rec.compras[0].campanha };
  });
  test.skip(!conta.volt, 'a apresentação ainda não tem retorno');
  // pelo faturamento
  await heroi.locator('.heroi-col').nth(0).locator('.heroi-num-btn').click();
  const jan = page.locator('.cp-voltaram');
  await expect(jan).toBeVisible();
  await expect(jan).toContainText(`${conta.volt} ${conta.volt === 1 ? 'cliente' : 'clientes'}`);
  await expect(jan).toContainText(`${conta.compras} ${conta.compras === 1 ? 'compra' : 'compras'}`);
  await expect(jan).toContainText('CPF');
  if (conta.nome) await expect(jan).toContainText(conta.nome);
  // agrupado por cliente (pedido do dono): uma linha por pessoa; as compras abrem embaixo sem abrir a ficha
  await expect(jan.locator('tbody tr, .lmob-it')).toHaveCount(conta.volt);
  const det = jan.locator('details.cp-volt-det').first();
  await det.locator('summary').click();
  // CAMP-RET-APOS-01: as compras abrem em linha do tempo — a mensagem, quantos dias depois e a compra com o cupom
  await expect(det.locator('.cp-tl-msg').first()).toContainText('Mensagem');
  await expect(det.locator('.cp-tl-buy').first()).toContainText('cupom');
  await expect(det.locator('.cp-tl-gap').first()).toHaveText(/no mesmo dia|\d+ dias? depois/);
  // CAMP-RET-DIAS-01: há quantos dias estava sem comprar (ou primeira compra)
  await expect(det.locator('.cp-volt-dias').first()).toHaveText(/depois da compra anterior|primeira compra/);
  await expect(jan).toContainText(/\d+ dias?|primeira compra/);
  // CAMP-RET-APOS-01: cada cliente com a etiqueta de quantos dias depois da mensagem comprou e, no topo, em até quantos dias a metade comprou
  const pil = jan.locator('.cp-pil-rap, .cp-pil-sem, .cp-pil-len');
  await expect(pil).toHaveCount(conta.volt);
  await expect(pil.first()).toHaveText(/🛒 (no mesmo dia|\d+ dias? depois)/);
  const tempo = jan.locator('.cp-tempo');
  await expect(tempo).toContainText('para a metade dos clientes');
  const med = await page.evaluate(async () => {
    const l = await TS.campanhasDaLoja();
    const cup = (cpf) => { const c = TS.cli.porCPF.get(cpf); return c ? c.cupons : []; };
    const g = TS.campRetorno.geral(l, cup, TS.todayDay(), TS.cliApi.noPeriodo());
    const pri = new Map(); for (const k of g.rec.compras) { const a = pri.get(k.cpf); if (!a || k.day < a.day) pri.set(k.cpf, k); }
    const ds = [...pri.values()].map((k) => Math.max(0, k.day - k.envio)).sort((a, b) => a - b);
    return ds[Math.floor((ds.length - 1) / 2)];
  });
  await expect(tempo).toHaveAttribute('data-mediana', String(med));
  const leg = await tempo.locator('.cp-tempo-leg span').allTextContents();
  expect(leg.reduce((s, t) => s + Number(t.replace(/\D+/g, ' ').trim().split(' ').pop()), 0), 'a legenda soma os clientes').toBe(conta.volt);
  // a conta: a compra anterior do cliente é a última antes da compra (qualquer compra da ficha)
  const conf = await page.evaluate(async () => {
    const l = await TS.campanhasDaLoja();
    const cup = (cpf) => { const c = TS.cli.porCPF.get(cpf); return c ? c.cupons : []; };
    const g = TS.campRetorno.geral(l, cup, TS.todayDay(), TS.cliApi.noPeriodo());
    const k = g.rec.compras[0]; const antes = cup(k.cpf).filter((x) => x.day < k.day).map((x) => x.day);
    return { cpf: k.cpf, dias: antes.length ? k.day - Math.max(...antes) : null };
  });
  expect(conf.dias === null || conf.dias > 0).toBe(true);
  await expect(jan).toBeVisible();
  await semLixo(jan);
  const lado = await page.evaluate(() => { const w = document.querySelector('.cp-voltaram .table-wrap'); return w ? w.scrollWidth - w.clientWidth : 0; });
  expect(lado, 'a tabela não rola para o lado').toBeLessThanOrEqual(2);
  await jan.getByRole('button', { name: 'Fechar' }).click();
  await expect(jan).toHaveCount(0);
  // pelo "voltaram", e a linha abre a ficha do cliente
  await heroi.locator('.heroi-col').nth(1).locator('.heroi-num-btn').click();
  await expect(jan).toBeVisible();
  await jan.locator('tbody tr, .lmob-it').first().click();
  await expect(jan).toHaveCount(0);
  await expect(page.locator('.camada-cheia').first()).toBeVisible();
  expect(erros).toEqual([]);
});
