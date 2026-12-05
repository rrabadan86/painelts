// Etapa 5 da matriz (docs/rastreabilidade.md): regras que só se veem na tela — APP-09 (ⓘ tocável nas colunas fora de Preços),
// APP-11 (Pedido no celular sem "null"), APP-12 (apresentação nunca grava), APP-21 (estados "sem suporte", "bloqueado" e
// "iPhone sem instalar") e PASSADA-2 (Evolução mensal no celular: um mês por linha, botões juntos no canto).
// Sempre na apresentação, na loja demo-parque (abre todo dia) e com o período fixo de outubro/2026 quando importa.
const { test, expect } = require('./_base');

async function abrir(page, hash, { loja = 'demo-parque', mes = null } = {}) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db, null, { timeout: 60000 });
  if (loja && await page.locator('#lojaSel').count()) {
    await page.selectOption('#lojaSel', loja);
    await page.waitForFunction((l) => TS.state.loja === l && TS.db, loja);
    await page.waitForLoadState('networkidle');
  }
  if (mes) await page.evaluate(([a, m]) => { TS.aplicarAnoMes(a, m); }, mes);
  await page.evaluate((h) => { location.hash = h; TS.render(); }, hash);
  await page.waitForLoadState('networkidle');
}

// ======================================= APP-09 =======================================
for (const [nome, hash, alvo, soPc] of [['Estoque', '#estoque', '#content', false], ['Resumo', '#resumo', '#content', true], ['Rentabilidade', '#rentab', '#content', false]]) {
  test(`APP-09: ${nome} — o ⓘ das colunas da tabela abre a explicação${soPc ? ' (no celular, lista em linhas: ⓘ no título)' : ' no computador e no celular'}`, async ({ page }, info) => {
    const celular = info.project.name.endsWith('celular');
    test.skip(soPc && celular, 'no celular o Resumo usa a lista em linhas (LMOB-01): o ⓘ fica no título do cartão');
    await abrir(page, hash, { mes: [2026, 10] });
    const box = page.locator(alvo);
    const i = (celular ? box.locator('.table-wrap .dica-i, .lmob-it .dica-i, .t-mob .dica-i') : box.locator('table.t thead th .dica-i')).first();
    await expect(i).toBeVisible({ timeout: 30000 });
    // rola até o ⓘ antes de tocar: rolar a página fecha o balão (o toque com rolagem junto abria e fechava no mesmo instante)
    await i.scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
    // toca só com o balão fechado: tocar de novo com ele aberto o fecha (o laço tocava duas vezes no servidor do GitHub)
    const balao = page.locator('.dica-balao:visible').first();
    await expect(async () => {
      if (!(await balao.count())) { if (celular) await i.tap(); else await i.click(); }
      await expect(balao).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });
    expect((await balao.textContent({ timeout: 5000 }) || '').trim().length).toBeGreaterThan(10);
    if (!celular) {
      // o ⓘ no cabeçalho não reordena a tabela: a coluna ordenada continua a mesma
      const ordenada = await box.locator('table.t thead th.sorted').first().innerText();
      await i.click();
      await expect(box.locator('table.t thead th.sorted').first()).toHaveText(ordenada);
    }
  });
}

// ======================================= APP-11 =======================================
test('APP-11: Pedido no celular — nada de "null", "undefined" ou "NaN" na lista de produtos nem no fim dela', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('celular'), 'o achado A-08 é dos cartões do celular');
  await abrir(page, '#pedido');
  await expect(page.locator('#content .ped-heroi, #content .heroi').first()).toBeVisible({ timeout: 30000 });
  // todas as abas da tabela de Produtos, até o fim de cada lista
  const abas = page.locator('#content .est-abas .seg button, #content .ped-abas .seg button');
  const n = await abas.count();
  for (let k = 0; k < Math.max(1, n); k++) {
    if (n) await abas.nth(k).click();
    await page.waitForTimeout(200);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const txt = await page.locator('#content').innerText();
    expect(txt, `aba ${k + 1}`).not.toMatch(/\bnull\b|\bundefined\b|\bNaN\b/);
  }
});

// ======================================= APP-12 =======================================
test('APP-12: apresentação nunca grava — toda gravação da tela é respondida no navegador e não chega ao servidor', async ({ page }) => {
  const saiu = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && /\/api\//.test(r.url()) && !/\/api\/demo\//.test(r.url())) saiu.push(r.method() + ' ' + r.url()); });
  await abrir(page, '#checklist');
  const r = await page.evaluate(async () => {
    const out = [];
    for (const [m, u] of [['POST', '/api/checklist/marcar'], ['PUT', '/api/checklist/itens'], ['POST', '/api/orcamentos'], ['DELETE', '/api/orcamentos/x'], ['POST', '/api/campanhas'],
      ['POST', '/api/resultado/fixo-mes'], ['PUT', '/api/ia/chave'], ['POST', '/api/admin/lojas/demo-parque/fechamento-email/enviar'], ['PATCH', '/api/ia/chave']]) {
      const res = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Painel': '1' }, body: m === 'DELETE' ? undefined : '{}' });
      out.push([m, u, res.status, (await res.json()).erro]);
    }
    return { out, aviso: TS.DEMO_AVISO };
  });
  for (const [m, u, st, erro] of r.out) {
    expect(st, `${m} ${u}`).toBe(403);
    expect(erro).toBe(r.aviso);
  }
  // as leituras vão para os dados fictícios
  const leitura = await page.evaluate(async () => (await fetch('/api/checklist?loja=demo-parque')).url);
  expect(leitura).toMatch(/\/api\/demo\/checklist/);
  expect(saiu, 'nenhuma gravação saiu do navegador').toEqual([]);
});

// ======================================= APP-21 =======================================
async function abrirNotif(page) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.notif, null, { timeout: 60000 });
  // a apresentação mostra só "nada é ativado" antes de olhar o navegador: aqui a tela segue como no painel de verdade, mas o
  // fetch da apresentação (instalado ao carregar) continua mandando as leituras para /api/demo e recusando as gravações
  await page.evaluate(() => { TS.demo = false; });
  await page.locator('#btnUsuario').click();
  await page.locator('#btnNotif').click();
  const n = page.locator('.notif');
  await expect(n.locator('h2')).toHaveText('Notificações e aplicativo');
  return n;
}
test('APP-21: navegador sem suporte a notificações — explica e não oferece "Ativar"', async ({ page }) => {
  await page.addInitScript(() => { delete window.PushManager; });
  const n = await abrirNotif(page);
  await expect(n).toContainText('Este navegador não recebe notificações do painel');
  await expect(n).toContainText(/Chrome, o Edge ou o Firefox/);
  await expect(n.getByRole('button', { name: /^Ativar/ })).toHaveCount(0);
});
test('APP-21: notificações bloqueadas no navegador — mostra o aviso e como liberar', async ({ page }) => {
  await page.addInitScript(() => {
    if (!('PushManager' in window)) window.PushManager = function () {};
    Object.defineProperty(Notification, 'permission', { get: () => 'denied' });
  });
  const n = await abrirNotif(page);
  await expect(n.locator('.notice.err')).toContainText('As notificações do painel estão bloqueadas neste navegador');
});
test('APP-21: iPhone sem o painel instalado — pede para instalar pela Tela de Início antes de ativar', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1' });
  });
  const n = await abrirNotif(page);
  await expect(n.locator('.notice.warn')).toContainText('No iPhone e no iPad as notificações só funcionam com o painel instalado');
  await expect(n).toContainText('Adicionar à Tela de Início');
});

// ======================================= PASSADA-2 =======================================
async function evolucaoMob(page) {
  await abrir(page, '#comparativos', { mes: [2026, 10] });
  await page.evaluate(() => { TS.aplicarPreset('12m'); TS.render(); });
  await page.waitForLoadState('networkidle');
  const card = page.locator('#cp-evol .card').first();
  await expect(card).toBeVisible({ timeout: 30000 });
  await expect(card.locator('.evm .evm-mes').first()).toBeVisible();
  return card;
}
const rolamDeLado = (card) => card.evaluate((c) => [...c.querySelectorAll('*')].filter((e) => e.scrollWidth - e.clientWidth > 2 && !e.closest('.seg, .submenu') && getComputedStyle(e).overflowX !== 'visible')
  .map((e) => `${e.tagName.toLowerCase()}.${String(e.className).trim().split(/\s+/).join('.')} (${e.scrollWidth}>${e.clientWidth})`));
test('PASSADA-2: Comparativos → Evolução mensal no celular — um mês por linha, sem rolar de lado, Imprimir e Expandir juntos no canto', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('celular'), 'regra do celular');
  const card = await evolucaoMob(page);
  expect(await card.locator('table.t').count(), 'no celular não é a tabela larga').toBe(0);
  expect(await card.locator('.evm .evm-mes').count()).toBeGreaterThan(1);
  // Imprimir e Expandir na mesma linha (nunca um sozinho), no cabeçalho do cartão
  const prt = card.locator('.card-head .prt-btn'), exp = card.locator('.card-head .exp-btn:not(.prt-btn)');
  await expect(prt).toHaveCount(1); await expect(exp).toHaveCount(1);
  const [a, b] = [await prt.boundingBox(), await exp.boundingBox()];
  expect(Math.abs(a.y - b.y), 'Imprimir e Expandir na mesma linha').toBeLessThan(8);
  expect(await rolamDeLado(card), 'nada rola de lado dentro do cartão').toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  // tocar no nome do mês abre a grade de indicadores (o 🎯 da meta, no meio da linha, abre a janela da meta)
  await card.locator('.evm .evm-mes .lmob-nome').first().tap();
  await expect(card.locator('.evm .evm-mes').first()).toHaveAttribute('aria-expanded', 'true');
});
test('PASSADA-2: Evolução mensal no celular — com um mês aberto, a lista continua sem rolar de lado', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('celular'), 'regra do celular');
  const card = await evolucaoMob(page);
  await card.locator('.evm .evm-mes .lmob-nome').first().tap();
  await expect(card.locator('.evm .evm-mes').first()).toHaveAttribute('aria-expanded', 'true');
  expect(await rolamDeLado(card), 'nada rola de lado com o mês aberto').toEqual([]);
});

test('EVM-FECHAR-01: Evolução mensal no celular — tocar de novo no mês aberto recolhe (antes abria e não fechava mais)', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('celular'), 'regra do celular');
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  const card = await evolucaoMob(page);
  const mes = () => card.locator('.evm .evm-mes').first();
  await mes().locator('.lmob-nome').tap();
  await expect(mes()).toHaveAttribute('aria-expanded', 'true');
  await mes().locator('.lmob-nome').tap();
  await expect(mes()).toHaveAttribute('aria-expanded', 'false');
  expect(erros).toEqual([]);
});

test('EVM-MOB-02, EVM-MOB-03: Evolução mensal no celular — total no topo, barrinha da meta, um mês aberto por vez, "Recolher" no fim e Faturamento/Cupons/TKM', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('celular'), 'regra do celular');
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  const card = await evolucaoMob(page);
  const lista = card.locator('.evm');
  // o total do período é o primeiro item da lista
  await expect(lista.locator('> *').first()).toHaveClass(/evm-total/);
  await expect(lista.locator('.evm-total')).toContainText('Total do período');
  // cada mês com meta tem a barrinha e o texto da meta (que continua abrindo a janela)
  const m0 = lista.locator('.evm-mes').first(), m1 = lista.locator('.evm-mes').nth(1);
  await expect(m1.locator('.evm-barra')).toHaveCount(1);
  await expect(m1.locator('.meta-selo.evm-meta')).toContainText('%');
  // abrir um mês fecha o outro
  await m0.locator('.lmob-nome').tap();
  await expect(m0).toHaveAttribute('aria-expanded', 'true');
  await lista.locator('.evm-mes').nth(1).locator('.lmob-nome').tap();
  await expect(lista.locator('.evm-mes').first()).toHaveAttribute('aria-expanded', 'false');
  const ab = lista.locator('.evm-mes').nth(1);
  await expect(ab).toHaveAttribute('aria-expanded', 'true');
  await expect(ab.locator('.evm-sec')).toBeVisible();
  // EVM-MOB-03 (pedido do dono, 04/12/2026): no mês aberto, os valores da direita não colam na borda (folga ≥ 10 px)
  const folga = await ab.evaluate((el) => { const r = el.getBoundingClientRect(); const v = el.querySelector('.lmob-val'); return r.right - v.getBoundingClientRect().right; });
  expect(folga, 'folga à direita do mês aberto').toBeGreaterThanOrEqual(10);
  const folgaF = await lista.locator('.evm-mes').nth(2).evaluate((el) => el.getBoundingClientRect().right - el.querySelector('.lmob-val').getBoundingClientRect().right);
  expect(folgaF, 'folga à direita do mês fechado').toBeGreaterThanOrEqual(10);
  if (process.env.PRINTS_DIR) await page.screenshot({ path: require('path').join(process.env.PRINTS_DIR, 'evm-aberto.png') });
  // "Recolher" no fim do mês aberto
  await ab.locator('.evm-rec').tap();
  await expect(lista.locator('.evm-mes[aria-expanded="true"]')).toHaveCount(0);
  // o seletor troca o número principal: Cupons mostra os cupons do mês (sem "R$")
  const val = () => lista.locator('.evm-mes').nth(1).locator('.lmob-val').innerText();
  expect(await val()).toMatch(/R\$/);
  await card.locator('.evm-tools .seg button', { hasText: 'Cupons' }).tap();
  await expect.poll(val).not.toMatch(/R\$/);
  expect(await rolamDeLado(card), 'nada rola de lado').toEqual([]);
  expect(erros).toEqual([]);
});
