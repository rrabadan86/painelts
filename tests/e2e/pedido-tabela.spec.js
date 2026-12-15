const { test, expect } = require('./_base');

// Estoque → Pedido, tabela de Produtos (apresentação): a página não volta ao mudar uma quantidade, a linha que muda de aba não some
// na hora, filtro por subgrupo, margem bruta do pacote, classe como ícone no nome e sem a coluna "Lucro sem fixos/dia".
async function abrir(page) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas', null, { timeout: 60000 });
  await page.evaluate(() => { location.hash = '#pedido'; });
  await expect(page.locator('.seg button', { hasText: /^Site de pedidos completo \(/ })).toBeVisible({ timeout: 40000 });
}
const aba = (page, nome) => page.locator('.seg button', { hasText: nome }).first();

test('Pedido: colunas novas (margem bruta do pacote, classe em ícone) e filtro por subgrupo', async ({ page }, info) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page);
  await aba(page, /^Site de pedidos completo \(/).click();
  const linhas = await page.evaluate(async () => {
    // as mesmas linhas da tela: pega do cadastro o que a tabela deve mostrar
    const e = await (await fetch(`/api/demo/estoque?loja=${encodeURIComponent(TS.state.loja)}`)).json();
    return { grupos: TS.db.D.grupoC.filter(Boolean), tipos: TS.db.D.grupo.filter(Boolean), subs: [...new Set(e.tabela.itens.map((t) => t.sub).filter(Boolean))].sort(), cha50: e.tabela.itens.filter((t) => / 50G$/.test(t.desc)).length, cha100: e.tabela.itens.filter((t) => / 100G$/.test(t.desc)).length };
  });
  expect(linhas.subs.length).toBeGreaterThan(1);
  expect(linhas.cha50).toBeGreaterThan(0);
  if (info.project.name.endsWith('computador')) {
    const cab = page.locator('.ped-t thead');
    await expect(cab).toContainText('Margem bruta');
    await expect(cab).not.toContainText('Lucro sem fixos');
    await expect(cab).not.toContainText('Classe');
  }
  if (info.project.name.endsWith('celular')) { // no celular a lista é em cartões e os filtros ficam recolhidos: confere só o ícone da classe e a largura
    const ic = page.locator('.ped-cl-ico').first();
    await expect(ic).toHaveText(/^(⭐|👍|📦|💤)$/);
    // sem a coluna Grupo, o subgrupo aparece ao lado do código
    const sub = page.locator('.ped-card .est-tam .ped-cod-sub').first();
    await expect(sub).toBeVisible();
    expect(linhas.subs).toContain(await sub.innerText());
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'rolagem para o lado').toBeLessThanOrEqual(1);
    expect(erros).toEqual([]);
    return;
  }
  // filtro Grupo: os mesmos grupos do filtro das Vendas, não as partes do pedido (essas ficam em "Parte do pedido");
  // a coluna mostra o grupo do AppNext como sai na venda (ex.: CHÁ VERDE AROMATIZADO)
  const selGrupo = page.locator('select.ped-fx[aria-label="Grupo"]');
  const gruposTela = (await selGrupo.locator('option').allInnerTexts()).slice(1).map((t) => t.replace(/^Grupo: /, '').replace(/ \(\d+\)$/, ''));
  expect(gruposTela.length).toBeGreaterThan(1);
  expect(gruposTela.some((g) => linhas.grupos.includes(g)), gruposTela.join(', ')).toBe(true);
  // só grupos que existem no filtro das Vendas (o que não tem grupo vai para "sem grupo"): nada de grupo detalhado do cadastro nem parte do pedido
  expect(gruposTela.filter((g) => g !== 'sem grupo' && !linhas.grupos.includes(g)), 'grupos fora do filtro das Vendas').toEqual([]);
  expect(gruposTela).not.toContain('Chás a granel');
  await expect(page.locator('select.ped-fx[aria-label="Parte do pedido"]')).toContainText('Chás a granel');
  const gAlvo = gruposTela.find((g) => linhas.grupos.includes(g));
  await selGrupo.selectOption(gAlvo);
  expect(+(await page.locator('.ped-fx-n').innerText()).replace(/\D/g, '')).toBeGreaterThan(0);
  if (info.project.name.endsWith('computador')) {
    // o grupo fica embaixo do nome (sem a coluna Grupo: a tabela não rola para o lado a 1100 px)
    const cel = (await page.locator('.ped-t tbody tr').first().locator('.ped-grp').evaluate((el) => el.firstChild.textContent)).trim();
    expect(linhas.tipos, cel).toContain(cel);
  }
  await page.locator('.ped-fx-limpa').click();
  // filtro "No site": só o que dá para colocar no carrinho agora
  const selSite = page.locator('select.ped-fx[aria-label="No site"]');
  const antesSite = +(await page.locator('.ped-fx-n').innerText()).replace(/\D/g, '');
  await selSite.selectOption('ok');
  const soDisp = +(await page.locator('.ped-fx-n').innerText()).replace(/\D/g, '');
  expect(soDisp).toBeGreaterThan(0);
  expect(soDisp).toBeLessThan(antesSite);
  expect(await page.evaluate(() => TS.state.pedFx.d)).toBe('ok');
  await page.locator('.ped-fx-limpa').click();
  // filtro por subgrupo: aparece, filtra e conta
  const selSub = page.locator('select.ped-fx[aria-label="Subgrupo"]');
  await expect(selSub).toBeVisible();
  const total = +(await page.locator('.ped-fx-n').innerText()).replace(/\D/g, '');
  await selSub.selectOption(linhas.subs[0]);
  const filtrado = +(await page.locator('.ped-fx-n').innerText()).replace(/\D/g, '');
  expect(filtrado).toBeGreaterThan(0);
  expect(filtrado).toBeLessThan(total);
  await expect(page.locator('.ped-sub').first()).toHaveText(linhas.subs[0]);
  // chá a granel: margem bruta = média dos pacotes de 50 g e 100 g, com a conta na dica; classe como ícone com explicação
  if (info.project.name.endsWith('computador')) {
    const m = page.locator('.ped-t tbody .est-dica[title*="Média dos pacotes de 50 g e 100 g"]').first();
    await expect(m).toHaveText(/^-?\d+,\d%$/);
    const t = await m.getAttribute('title');
    const ps = [...t.matchAll(/= (-?\d+,\d)%/g)].map((x) => +x[1].replace(',', '.'));
    expect(ps.length).toBe(2);
    expect(Math.abs((ps[0] + ps[1]) / 2 - +(await m.innerText()).replace('%', '').replace(',', '.'))).toBeLessThanOrEqual(0.11);
  }
  await page.locator('.ped-fx-limpa').click();
  const ico = page.locator('.ped-cl-ico').first();
  await expect(ico).toHaveText(/^(⭐|👍|📦|💤)$/);
  await expect(ico).toHaveAttribute('title', /^(Estrela|Joia|Volume|Peso morto): /);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'rolagem para o lado da página').toBeLessThanOrEqual(1);
  if (process.env.PRINTS) await page.screenshot({ path: `${process.env.PRINTS}/pedido-${info.project.name}.png` });
  expect(erros).toEqual([]);
});

test('Pedido: adicionar na 2ª página não volta para a 1ª; a linha que muda de aba fica até trocar de aba', async ({ page }, info) => {
  test.skip(info.project.name.endsWith('celular'), 'no celular a lista é em cartões, sem páginas');
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page);
  await aba(page, /^Site de pedidos completo \(/).click();
  const pager = page.locator('.card', { has: page.locator('.ped-t') }).getByRole('button', { name: 'Próxima ›' });
  await expect(pager).toBeVisible();
  await pager.click();
  const faixa = page.locator('.card', { has: page.locator('.ped-t') }).locator('text=/\\d+–\\d+ de \\d+/').first();
  const antes = await faixa.innerText();
  expect(antes).not.toMatch(/^1–/);
  // adiciona o primeiro produto da 2ª página que tem o ＋
  const mais = page.locator('.ped-t tbody .ped-ab.poe').first();
  const nome = (await mais.locator('xpath=ancestor::tr').locator('td').first().innerText()).match(/cód\. \S+/)[0];
  await mais.click();
  await expect(page.locator('.ped-t tbody tr', { hasText: nome }).first().locator('.ped-ab.tira')).toBeVisible();
  expect(await faixa.innerText(), 'continua na mesma página').toBe(antes);
  // numa aba de onde a linha sai ("Verificar"): ela fica, marcada, até trocar de aba
  await aba(page, /^Verificar \(/).click();
  await expect(page.locator('.ped-t tbody .ped-ab.poe').first()).toBeVisible();
  const b = page.locator('.ped-t tbody .ped-ab.poe').first();
  const tr = b.locator('xpath=ancestor::tr');
  const prod = (await tr.locator('td').first().innerText()).match(/cód\. \S+/)[0]; // o código identifica a linha
  await b.click();
  const ficou = page.locator('.ped-t tbody tr', { has: page.locator('.ped-ficou') });
  await expect(ficou).toHaveCount(1);
  await expect(ficou).toContainText(prod);
  await expect(ficou.locator('.ped-ficou')).toContainText('foi para "Complemento"');
  await page.waitForTimeout(700); // não some sozinha depois
  await expect(ficou).toHaveCount(1);
  // trocou de aba e voltou: aí sim ela não está mais aqui; está em "Complemento"
  await aba(page, /^Complemento \(/).click();
  await expect(page.locator('.ped-t tbody tr', { hasText: prod }).first()).toBeVisible();
  await expect(page.locator('.ped-ficou')).toHaveCount(0);
  expect(erros).toEqual([]);
});

test('Pedido: "Data comemorativa" abre na PRÓXIMA data, não na primeira da lista (revisão de 22/11/2026)', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('computador'));
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.pedidoCalc && TS.state.loja && TS.state.loja !== 'todas', null, { timeout: 60000 });
  const r = await page.evaluate(() => {
    const ev = [{ id: 'maes', nome: 'Dia das Mães', regra: 'maes', diasAntes: 14 }, { id: 'natal', nome: 'Natal', de: '12-01', ate: '12-25' }, { id: 'pascoa', nome: 'Páscoa', de: '03-20', ate: '04-10' }];
    const d = (iso) => TS.isoToDay(iso);
    return { nov: TS.pedidoCalc.eventoPadrao(ev, d('2026-11-22')).id, jan: TS.pedidoCalc.eventoPadrao(ev, d('2027-01-05')).id, abr: TS.pedidoCalc.eventoPadrao(ev, d('2027-04-01')).id, vazio: TS.pedidoCalc.eventoPadrao([], d('2026-11-22')) };
  });
  // em novembro, o Natal; em janeiro, a Páscoa; durante a Páscoa, ela mesma (ainda não terminou)
  expect(r).toEqual({ nov: 'natal', jan: 'pascoa', abr: 'pascoa', vazio: null });
  // na tela: sem escolher, o seletor abre na próxima data pela data dos dados
  await page.evaluate(() => { TS.state.pedModo = 'evento'; TS.state.pedEvento = null; location.hash = '#pedido'; });
  const sel = page.locator('.ped-ctl select');
  await expect(sel).toBeVisible({ timeout: 40000 });
  const esperado = await page.evaluate(async () => { const p = await (await fetch(`/api/demo/pedido?loja=${encodeURIComponent(TS.state.loja)}`)).json(); return TS.pedidoCalc.eventoPadrao(p.cfg.eventos, TS.db.maxDay + 1).id; });
  await expect(sel).toHaveValue(esperado);
});

test('EST-51: o Pedido desconta a nota de entrada lançada depois da planilha e mostra qual nota (decisão do dono, 29/11/2026)', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  // nota fictícia depois da planilha com 1 de cada produto do estoque (a apresentação não tem nenhuma)
  await page.route('**/api/demo/estoque/notas*', async (route) => {
    const j = await (await route.fetch()).json();
    const e = await (await page.request.get('/api/demo/estoque?loja=demo-centro')).json();
    const depois = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
    j.notas = [{ nf: 8888, serie: 1, entrada: depois, emissao: depois, status: 'Concluída', motivo: 'Compra', fornecedor: 'Teste',
      itens: (e.estoque || e).itens.map((x) => ({ cod: x.cod, nome: x.desc, un: x.un, qtd: 1, custo: 10 })) }, ...(j.notas || [])];
    await route.fulfill({ json: j });
  });
  await abrir(page);
  await aba(page, /^Site de pedidos completo \(/).click();
  const tag = page.locator('.ped-tag-nota').first();
  await expect(tag).toBeVisible();
  await expect(tag).toContainText('NF 8888');
  expect(await tag.getAttribute('title')).toMatch(/Já chegou .* na NF 8888 de \d\d\/\d\d \(Compra\), ainda fora da planilha/);
  expect(erros).toEqual([]);
});

test('PED-EST-COL-01: Situação e Estoque em colunas separadas (a situação só com a etiqueta; o estoque com quanto dura embaixo)', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('computador'));
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await abrir(page);
  await aba(page, /^Site de pedidos completo \(/).click();
  const ths = page.locator('.ped-t thead th');
  await expect(ths.filter({ hasText: /^Situação/ })).toHaveCount(1);
  await expect(ths.filter({ hasText: /^Estoque/ })).toHaveCount(1);
  const l1 = page.locator('.ped-t tbody tr').first();
  await expect(l1.locator('td.ped-sit-c .badge')).toBeVisible();
  await expect(l1.locator('td.ped-sit-c')).not.toContainText('em estoque');
  await expect(l1.locator('.ped-estq')).toContainText(/\d.*(kg|un)/);
  await expect(l1.locator('.ped-estq')).toContainText('dura');
  // continua sem rolar para o lado a 1100 px
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.waitForTimeout(400);
  const sobra = await page.evaluate(() => { const t = document.querySelector('.ped-t'); let e = t; while (e && !['auto', 'scroll'].includes(getComputedStyle(e).overflowX)) e = e.parentElement; return e ? e.scrollWidth - e.clientWidth : 0; });
  expect(sobra).toBeLessThanOrEqual(2);
  expect(erros).toEqual([]);
});
