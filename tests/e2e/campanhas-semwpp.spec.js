// CAMP-SEMWPP-MAO-01 (pedido do dono, 10/12/2026): no envio à mão, "O número não tem WhatsApp" logo depois de enviar
// (e em cada linha enviada à mão da lista) passa a mensagem para "Não enviadas · Sem WhatsApp", fora do retorno.
// Apresentação: nada é gravado nem enviado.
const { test, expect } = require('./_base');

test('CAMP-SEMWPP-MAO-01: envio à mão → "O número não tem WhatsApp" tira do retorno e leva para Não enviadas', async ({ page }) => {
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { location.hash = '#campanhas'; });
  await expect(page.getByRole('button', { name: '+ Criar campanha' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const neAntes = +(await page.getByRole('button', { name: /^Não enviadas \(\d+\)$/ }).innerText()).replace(/\D/g, '');
  await page.getByRole('button', { name: '+ Criar campanha' }).click();
  await expect.poll(async () => +(await page.locator('.cp-contagem b').innerText()).replace(/\D/g, '')).toBeGreaterThan(0);
  await page.getByPlaceholder('Ex.: Pontos vencendo em dezembro').fill('Teste sem WhatsApp');
  await page.getByRole('button', { name: 'Salvar campanha' }).click();
  await page.locator('.ts-conf').getByRole('button', { name: 'Salvar assim mesmo' }).click();
  const enviadas = page.locator('.kpi', { hasText: 'Enviadas' });
  await expect(enviadas).toBeVisible();
  // envia o primeiro e o segundo à mão
  await page.locator('.cp-enviar').click();
  await expect(page.locator('.cp-ult')).toContainText('A mensagem não chegou?');
  const nome1 = await page.locator('.cp-ult b').innerText();
  await page.locator('.cp-enviar').click();
  await expect(enviadas).toContainText('2');
  // a última enviada: "O número não tem WhatsApp" pede confirmação
  const nome = await page.locator('.cp-ult b').innerText();
  await page.locator('.cp-ult-semwpp').click();
  await page.locator('.ts-aviso-bg').getByRole('button', { name: 'Sim, não tem WhatsApp' }).click();
  await expect(page.locator('.cp-ult')).toHaveCount(0);
  await expect(enviadas.locator('.kpi-value, .kpi-v, b').first()).toHaveText('1');
  await page.getByPlaceholder('Buscar por nome, CPF ou celular').fill(nome);
  await expect(page.locator('tbody tr, .t-card', { hasText: nome }).first()).toContainText('Sem WhatsApp (avisado por quem enviou)');
  // a outra enviada à mão também tem o botão na linha
  await page.getByPlaceholder('Buscar por nome, CPF ou celular').fill(nome1);
  await expect(page.locator('tbody tr, .t-card', { hasText: nome1 }).first().locator('.cp-semwpp')).toHaveCount(1);
  // volta às campanhas: entrou em Não enviadas
  await page.getByRole('button', { name: '‹ Voltar às campanhas' }).click();
  await expect(page.getByRole('button', { name: new RegExp(`^Não enviadas \\(${neAntes + 1}\\)$`) })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  expect(erros).toEqual([]);
});
