const { test, expect, nomesOpcoes, escolherOpcao, opcaoAtiva } = require('./_base');

// Preços: cada coluna tem ⓘ que explica o campo — no cabeçalho (computador) e no rótulo do cartão (celular)
test('Preços: ⓘ explica a coluna "Preço de venda" no computador e no celular', async ({ page }, info) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { location.hash = '#precos'; });
  const celular = info.project.name.endsWith('celular');
  // celular (LMOB-04): lista em linhas; o ⓘ de cada coluna fica no rótulo da primeira linha
  const tab = page.locator(celular ? '.prc-t-lmob' : 'table.prc-t');
  await expect(tab).toBeVisible();
  const alvo = celular ? tab.locator('.lmob-it').first().locator('.lmob-rot', { hasText: 'Preço de venda' }) : tab.locator('thead th', { hasText: 'Preço de venda' });
  await expect(alvo).toBeVisible();
  // a tabela de Preços pode se redesenhar quando chegam os dados do cadastro: se o toque cair no meio, toca de novo
  await expect(async () => {
    if (celular) await alvo.locator('.dica-i').tap(); else await alvo.locator('.dica-i').click();
    await expect(page.locator('.dica-balao')).toContainText('a margem usa o preço do sistema', { timeout: 2000 });
  }).toPass({ timeout: 15000 });
  // ⓘ no cabeçalho não reordena a tabela
  if (!celular) await expect(tab.locator('thead th.sorted')).not.toContainText('Preço de venda');
  // toda coluna tem ⓘ
  if (!celular) expect(await tab.locator('thead th .dica-i').count()).toBe(await tab.locator('thead th').count());
  // no celular o ⓘ não se repete nas outras linhas
  if (celular) expect(await tab.locator('.lmob-it').nth(1).locator('.dica-i').count()).toBe(0);
  const larga = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(larga).toBeLessThanOrEqual(1);
});

test('Preços: motivo provável da diferença entre vendas e cadastro (preço antigo, promoção ou PDV)', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db && TS.precoPorQueDifere);
  const r = await page.evaluate(() => {
    const ate = TS.todayDay(), sem = (d) => Math.floor((d + 3) / 7);
    const semanas = (lista) => new Map(lista.map(([d, precos]) => [sem(d), new Map(precos.map(([p, n]) => [p, { n, dia: d }]))]));
    const f = TS.precoPorQueDifere;
    return {
      // vendeu a 556 há 3 meses e nunca mais: preço antigo
      parado: f({ tab: 680.1, vAt: 556, ultDia: ate - 90, semanas: semanas([[ate - 90, [[556, 3]]]]), vendaEv: [{ dia: ate - 200, v: 556 }] }, ate),
      // nas últimas semanas, parte a 680,10 e parte a 556: promoção em parte das vendas
      misto: f({ tab: 680.1, vAt: 556, ultDia: ate - 2, semanas: semanas([[ate - 20, [[680.1, 2]]], [ate - 3, [[556, 4]]]]), vendaEv: [] }, ate),
      // vendia a 680,10 até 15 dias atrás; desde então tudo a 556
      desde: f({ tab: 680.1, vAt: 556, ultDia: ate - 1, semanas: semanas([[ate - 10, [[556, 5]]]]), vendaEv: [{ dia: ate - 100, v: 680.1 }, { dia: ate - 15, v: 556, de: 680.1 }] }, ate),
      // sempre vendeu a 556, cadastro diz 680,10
      pdv: f({ tab: 680.1, vAt: 556, ultDia: ate - 1, semanas: semanas([[ate - 10, [[556, 5]]]]), vendaEv: [{ dia: ate - 300, v: 556 }] }, ate),
    };
  });
  expect(r.parado.tipo).toBe('parado'); expect(r.parado.curto).toMatch(/^última venda \d\d\/\d\d/); expect(r.parado.longo).toMatch(/Não vende desde/);
  expect(r.misto.tipo).toBe('misto'); expect(r.misto.curto).toBe('promoção?'); expect(r.misto.longo).toMatch(/2 un\. no preço do cadastro .* 4 un\. a outro preço/);
  expect(r.desde.tipo).toBe('pdv'); expect(r.desde.curto).toMatch(/^desde \d\d\/\d\d/); expect(r.desde.longo).toMatch(/vendia no preço do cadastro/);
  expect(r.pdv.tipo).toBe('pdv'); expect(r.pdv.curto).toBe('PDV ≠ cadastro');
});

// Venda e margem pelo CADASTRO (não pelo caixa); o "antes" vem do histórico do cadastro
test('Preços: venda e margem pelo preço do cadastro, com o histórico de reajustes do cadastro', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db && TS.precoVendaPeloCadastro);
  const r = await page.evaluate(() => {
    const d = (iso) => TS.isoToDay(iso);
    const f = TS.precoVendaPeloCadastro;
    const D = { tabHist: { A: [['2026-01-10', 600], ['2026-10-05', 680.1]], B: [] } };
    const a = { cod: 'A', tab: 680.1, vAt: 556, cAnt: 198.58, cAt: 198.58 }; f(a, D, d('2026-10-01'), d('2026-10-31'));
    const b = { cod: 'B', tab: 50, vAt: 45, cAnt: 20, cAt: 20 }; f(b, D, d('2026-10-01'), d('2026-10-31'));
    const c = { cod: 'A', tab: 680.1, vAt: 556, cAnt: 198.58, cAt: 198.58 }; f(c, D, d('2026-11-01'), d('2026-11-18'));
    return { a, b, c };
  });
  // reajuste do cadastro dentro do período: 600 → 680,10, margem pelo cadastro (não pelos 556 do caixa)
  expect(r.a.vAnt).toBe(600); expect(r.a.vAt).toBe(680.1); expect(r.a.nV).toBe(1);
  expect(r.a.mAt).toBeCloseTo((680.1 - 198.58) / 680.1, 6);
  // sem histórico: preço atual do cadastro, sem reajuste
  expect(r.b.vAnt).toBe(50); expect(r.b.vAt).toBe(50); expect(r.b.nV).toBe(0); expect(r.b.mAt).toBeCloseTo(0.6, 6);
  // período depois do reajuste: sem mudança
  expect(r.c.vAnt).toBe(680.1); expect(r.c.nV).toBe(0);
});

// Um preço de venda por linha (o do sistema; sem cadastro, o do caixa); "No sistema" e "No caixa" lado a lado só na aba Caixa ≠ sistema
test('Preços: preço de venda numa coluna; sistema e caixa lado a lado na aba "Caixa ≠ sistema"', async ({ page }, info) => {
  test.skip(info.project.name.endsWith('celular'), 'cabeçalho só no computador');
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { location.hash = '#precos'; });
  const tab = page.locator('table.prc-t');
  await expect(tab).toBeVisible();
  const titulos = () => tab.locator('thead th').evaluateAll((l) => l.map((th) => { const c = th.cloneNode(true); c.querySelectorAll('.dica-i, .arrow').forEach((x) => x.remove()); return c.textContent.trim(); }));
  const ths = await titulos();
  expect(ths).toEqual(['Produto', 'Custo', 'Preço de venda', 'Margem bruta', 'Margem com fixos']);
  // a apresentação não tem códigos de produto: tudo "sem cadastro", margem pelo caixa; o que mudou vem como etiqueta no nome
  const linha = tab.locator('tbody tr').first();
  await expect(linha.locator('td').nth(2)).toContainText('sem cadastro · margem pelo caixa');
  await expect(linha.locator('td').nth(2)).toContainText('R$');
  await expect(linha.locator('td').first().locator('.prc-st')).toHaveText(/Custo \+ Venda|Só custo|Só venda|Sem reajuste/);
  // o que saiu da tabela está no painel do produto
  await linha.locator('a.prc-nome').click();
  const gaveta = page.locator('.prc-drawer');
  await expect(gaveta.locator('.card-sub .prc-st')).toBeVisible();
  await expect(gaveta).toContainText('Composição do custo');
  await expect(gaveta).toContainText('Margem bruta');
  await expect(gaveta).toContainText('Margem com fixos');
  await page.keyboard.press('Escape');
  await page.locator('.est-tools .seg button', { hasText: 'Caixa ≠ sistema' }).click();
  await expect(tab.locator('thead th').nth(1)).toContainText('No sistema');
  const cad = await titulos();
  expect(cad).toEqual(['Produto', 'No sistema', 'No caixa', 'Motivo provável']);
});

test('MARG-FIX-01: Preços → "Margem com fixos" = margem bruta − variáveis − fixos rateados (a conta da Rentabilidade)', async ({ page }, info) => {
  test.skip(info.project.name.endsWith('celular'), 'a conta é a mesma no celular');
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { location.hash = '#precos'; });
  const tab = page.locator('table.prc-t');
  await expect(tab).toBeVisible();
  const r = await page.evaluate(async () => {
    const M = await TS.custosLoja();
    const db = TS.db;
    // a venda mais recente de um produto com custo: a mesma dedução da Rentabilidade (M.ded.deducoes)
    let i = -1; for (let k = db.n - 1; k >= 0; k--) if (!M.taxa(k) && db.vt[k] > 0 && M.custo(k) != null) { i = k; break; }
    const dd = M.ded.deducoes(i);
    return { var: dd.var / db.vt[i], fix: dd.fix / db.vt[i] };
  });
  expect(r.var).toBeGreaterThan(0);
  expect(r.fix).toBeGreaterThan(0);
  // na tabela, a margem com fixos é menor que a bruta e embaixo vem a de contribuição (entre as duas)
  const pct = (t) => parseFloat(String(t).replace(/[^0-9,-]/g, '').replace(',', '.'));
  const linha = tab.locator('tbody tr').first();
  const bruta = pct(await linha.locator('td').nth(3).locator('b').first().textContent());
  const comFix = pct(await linha.locator('td').nth(4).locator('b').first().textContent());
  const contrib = pct((await linha.locator('td').nth(4).locator('small').textContent()));
  expect(comFix).toBeLessThan(contrib);
  expect(contrib).toBeLessThan(bruta);
});

// Princípio do dono: tabela sem rolagem para o lado no computador (1280 e 1100 px), em todas as abas; no celular, cartões dentro da borda
test('Preços: nenhuma aba rola para o lado (1280 e 1100 px) e o celular fica em linhas', async ({ page }, info) => {
  const celular = info.project.name.endsWith('celular');
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { location.hash = '#precos'; });
  // celular (LMOB-04): a lista é em linhas (.lmob), não tabela; nada passa da borda da lista
  const SEL = celular ? 'main .lmob' : 'table.prc-t';
  await expect(page.locator(SEL).first()).toBeVisible();
  const medir = () => page.evaluate((sel) => {
    const w = document.querySelector(sel).closest('.table-wrap');
    const borda = w.getBoundingClientRect().right + 1;
    return { sobra: w.scrollWidth - w.clientWidth, pagina: document.documentElement.scrollWidth - window.innerWidth,
      fora: [...w.querySelectorAll('tbody td, tbody td *, .lmob-it, .lmob-it *')].filter((e) => e.getBoundingClientRect().right > borda).length, mob: !!w.querySelector('.lmob') };
  }, SEL);
  const conferir = async (onde) => {
    await expect(page.locator(celular ? 'main .lmob-it, main .lmob .t-vazio' : 'table.prc-t tbody tr').first()).toBeVisible();
    const m = await medir();
    expect(m.sobra, `rolagem lateral na tabela · ${onde}`).toBeLessThanOrEqual(1);
    expect(m.pagina, `página mais larga que a tela · ${onde}`).toBeLessThanOrEqual(1);
    if (celular) { expect(m.mob, `linhas no celular · ${onde}`).toBe(true); expect(m.fora, `conteúdo fora da lista · ${onde}`).toBe(0); }
  };
  if (celular) { // as abas (7+) ficam num botão com a folha de opções (FOLHA-01)
    const nomes = await nomesOpcoes(page, '.est-tools');
    expect(nomes.length).toBeGreaterThanOrEqual(6);
    for (const nome of nomes) {
      const so = nome.replace(/ \([\d.]+\)$/, '');
      await escolherOpcao(page, '.est-tools', so);
      expect((await opcaoAtiva(page, '.est-tools')).replace(/\./g, '')).toBe(nome.replace(/\./g, ''));
      await conferir(`390px · ${nome}`);
      if (await page.locator('.efp-fil').count()) {
        for (const sub of await nomesOpcoes(page, '.efp-fil')) {
          await escolherOpcao(page, '.efp-fil', sub.replace(/ \([\d.]+\)$/, ''));
          expect((await opcaoAtiva(page, '.efp-fil')).replace(/\./g, '')).toBe(sub.replace(/\./g, ''));
          await conferir(`390px · ${nome} · ${sub}`);
        }
      }
    }
    return;
  }
  for (const largura of [1280, 1100]) {
    if (!celular) await page.setViewportSize({ width: largura, height: 900 });
    const abas = page.locator('.est-tools .seg button');
    const n = await abas.count();
    expect(n).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < n; i++) {
      const nome = (await abas.nth(i).innerText()).trim();
      await abas.nth(i).click();
      await expect(page.locator('.est-tools .seg button.on')).toHaveText(nome);
      await conferir(`${largura}px · ${nome}`);
      // aba Reajustes: os filtros de dentro (Avaliados, Cedo demais, Sem comparação, Todos…)
      const dentro = page.locator('.efp-fil .seg button');
      for (let k = 0; k < await dentro.count(); k++) {
        const sub = (await dentro.nth(k).innerText()).trim();
        await dentro.nth(k).click();
        await expect(page.locator('.efp-fil .seg button.on')).toHaveText(sub);
        await conferir(`${largura}px · ${nome} · ${sub}`);
      }
    }
  }
});
