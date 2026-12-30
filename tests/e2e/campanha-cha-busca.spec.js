const { test, expect } = require('./_base');

// CAMP-CHA-BUSCA-01 (achado do dono, 30/12/2026): a campanha procura um chá e a mensagem cita ESSE chá, não o favorito do cliente
test('CAMP-CHA-BUSCA-01: o chá da busca aparece no "Como fica para…" e na fila de envio, no lugar do favorito', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas' && TS.cli && TS.cliApi, null, { timeout: 60000 });
  await page.evaluate(() => { location.hash = '#campanhas'; });
  await expect(page.getByRole('button', { name: '+ Criar campanha' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  // um chá que todo mundo da lista levou e que não é o favorito nem o último do primeiro cliente
  const alvo = await page.evaluate(() => {
    const db = TS.db, vistos = new Set();
    for (const c of TS.cliApi.universo()) for (const k of c.cupons || []) for (const i of k.itens) {
      const cha = db.D.produto[db.prod[i]], desc = db.D.descricao[db.desc[i]];
      if (!TS.rules.ids.chaTotal.has(db.grupo[i]) || !(db.cha[i] > 0) || vistos.has(desc)) continue;
      vistos.add(desc);
      const l = TS.campanhasCalc.listaDe({ produtos: [desc] });
      const p = l[0] && TS.cliApi.universo().find((x) => x.cpf === l[0].cpf);
      if (p && p.chaFavorito !== cha && p.chaUltimo !== cha) return { cha, desc, favorito: p.chaFavorito, nome: p.nome };
    }
    return null;
  });
  expect(alvo, 'a apresentação precisa de um cliente assim').not.toBeNull();
  await page.evaluate((a) => {
    TS.campanhaPronta = { pronta: true, nome: 'Chá da busca', recorrente: '', janela: 15, mensagem: 'Oi, {nome}! O [{cha}] e o [{ultimocha}] chegaram.', filtros: { produtos: [a.desc] } };
    TS.render();
  }, alvo);
  const certo = `O [${alvo.cha}] e o [${alvo.cha}] chegaram.`;
  await expect(page.locator('.cp-tela')).toContainText(certo);
  await expect(page.locator('.cp-tela')).not.toContainText(`[${alvo.favorito}]`);
  await page.getByRole('button', { name: 'Salvar campanha' }).click();
  await expect(page.locator('main')).toContainText('Fila de envio');
  const cita = page.locator('main', { hasText: `[${alvo.cha}] e o [${alvo.cha}] chegaram` });
  await expect(cita.or(page.locator('.cp-estoque', { hasText: alvo.cha })).first()).toBeVisible(); // sem estoque dele: a fila diz que espera ESTE chá
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  expect(erros).toEqual([]);
});
