// GOOGLE-03 (decisão do dono, 04/12/2026): o botão "Entrar com o Google" só aparece com o Google configurado no painel, e a
// senha continua lá; GOOGLE-02: o campo "E-mail da conta Google" no cadastro do usuário (na apresentação).
const { test, expect } = require('./_base');

test('GOOGLE-03: sem o Google configurado, a tela de entrar fica só com usuário e senha', async ({ page }) => {
  await page.goto('/login');
  await expect(page.locator('form button[type=submit]')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.btn-google')).toHaveCount(0);
});

test('GOOGLE-03: com o Google configurado, aparece "Entrar com o Google" embaixo da senha, e as mensagens de erro são próprias', async ({ page }) => {
  await page.route('**/login/contato.json', (r) => r.fulfill({ json: { contato: null, google: true } }));
  await page.goto('/login?e=google-sem');
  const g = page.locator('.btn-google');
  await expect(g).toBeVisible();
  await expect(g).toHaveAttribute('href', '/login/google');
  await expect(page.locator('form input[name=senha]')).toBeVisible(); // a senha continua de reserva
  await expect(page.locator('#err')).toContainText('Esta conta Google não está cadastrada no painel');
  const [bf, bg] = [await page.locator('form').boundingBox(), await g.boundingBox()];
  expect(bg.y, 'o botão vem depois do formulário').toBeGreaterThan(bf.y + bf.height - 1);
  await page.goto('/login?e=google-erro');
  await expect(page.locator('#err')).toContainText('Não deu para entrar com o Google agora');
});

test('GOOGLE-02: Configurações → Usuários — o cadastro tem "E-mail da conta Google" e a lista marca quem entra com o Google', async ({ page }) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db, null, { timeout: 60000 });
  await page.evaluate(() => { location.hash = '#config'; });
  await page.locator('#content').getByRole('button', { name: /Usuários/ }).first().click();
  const linha = page.locator('.cfg-usu-t tr[data-usuario="gerente.centro"]').first();
  await expect(linha).toContainText('entra com o Google');
  await linha.getByRole('button', { name: 'Editar' }).click();
  const campo = page.getByLabel('E-mail da conta Google');
  await expect(campo).toHaveValue('gerente.centro@exemplo.com');
});
