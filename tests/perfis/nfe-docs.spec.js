// NFE-12 na tela (o painel de verdade: na apresentação a "Nova NF-e" e a lista de notas pedidas ao robô não aparecem).
// A resposta de /api/nfe é a de um robô que acabou de emitir notas: a autorizada com o XML já importado sai da lista
// (vai para "Notas de saída", com DANFE e XML); a que espera o XML pedido ao coletor diz "importando do AppNext"; a que
// ficou para a próxima coleta diz "chegam na próxima coleta"; e a janela da nota mostra o mesmo aviso, sem DANFE.
const { test, expect } = require('../e2e/_base');

const SENHA = 'senha-perfis-123';
const agora = () => new Date().toISOString();
const nota = (id, n, extra) => ({ id, estado: 'autorizada', em: agora(), fim: agora(), por: 'Dona Teste', parceiro: { nome: `Cliente ${n}`, doc: '' }, itens: [{ produtoId: 'p1', codigo: '406', nome: 'Top Tea', qtd: 1, preco: 10 }], total: 10, nfe: { chave: String(n).padStart(44, '3'), numero: n, protocolo: '1' + n }, ...extra });

test('NFE-12: nota emitida pelo robô mostra DANFE/XML só quando o XML chegou; antes, "importando" ou "chegam na próxima coleta"', async ({ page }) => {
  await page.route(/\/api\/nfe\?loja=/, (route) => route.fulfill({ json: {
    rascunhos: [
      nota('aaaaaaaa-0000-0000-0000-000000000001', 19101, { temXml: true, xml: 'pedido' }),
      nota('aaaaaaaa-0000-0000-0000-000000000002', 19102, { temXml: false, xml: 'pedido', xmlEm: agora() }),
      nota('aaaaaaaa-0000-0000-0000-000000000003', 19103, { temXml: false, xml: 'proxima' }),
    ],
    parceiros: [], robo: null, cadastros: null,
  } }));
  await page.goto('/login');
  await page.locator('input[name=usuario]').fill('dono');
  await page.locator('input[name=senha]').fill(SENHA);
  await Promise.all([page.waitForURL((u) => !/\/login/.test(u.pathname)), page.locator('form[action="/login"] button, form[action="/login"] [type=submit]').first().click()]);
  await page.waitForFunction(() => window.TS && TS.eu && TS.db, null, { timeout: 60000 });
  await page.evaluate(() => { location.hash = '#nfsaida'; });
  const card = page.locator('main .card', { hasText: 'Notas pedidas ao robô' });
  await expect(card).toBeVisible({ timeout: 30000 });
  // a que já tem o XML saiu da lista (está em "Notas de saída", com DANFE e XML)
  await expect(card).not.toContainText('19101');
  await expect(card).toContainText('NF-e nº 19102');
  await expect(card).toContainText('NF-e nº 19103');
  await expect(card.locator('.nfe-xml-esp', { hasText: 'importando do AppNext' })).toHaveCount(1);
  await expect(card.locator('.nfe-xml-esp', { hasText: 'chegam na próxima coleta' })).toHaveCount(1);
  // sem o XML, nenhum link de DANFE/XML na lista
  await expect(card.locator('a', { hasText: /^(DANFE|XML)$/ })).toHaveCount(0);
  // a janela da nota repete o aviso (a configuração guiada e o "O que mudou" abrem sozinhos no primeiro acesso e podem
  // chegar depois: fecha e tenta de novo)
  const janela = page.locator('.cp-modal-bg', { hasText: 'Cliente 19103' });
  await expect(async () => {
    await page.evaluate(() => document.querySelectorAll('.cp-modal-bg, .ts-aviso-bg').forEach((x) => x.remove()));
    await card.locator('tr, .lmob-it', { hasText: '19103' }).first().click({ timeout: 3000 });
    await expect(janela).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30000 });
  await expect(janela).toContainText('chegam na próxima coleta');
  await expect(janela.locator('a', { hasText: /DANFE/ })).toHaveCount(0);
});
