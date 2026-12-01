const { test, expect } = require('./_base');
// Banco de horas dos feriados (decisão do dono, 26/11/2026): aba em Movimento e escala, acerto no cartão de feriados,
// regras em Equipe e regras e as linhas do e-mail do fechamento. Na apresentação nada é gravado.

async function abrir(page, hash) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.bancoHoras);
  await page.evaluate((h) => { TS.state.loja = TS.db.metas[0].id; location.hash = h; }, hash);
  await page.waitForFunction(() => !document.querySelector('main .loading .spinner') && document.querySelector('main h1'));
}

test('BANCO-08: aba Banco de horas — lançamento entra no saldo e no extrato; regras em Equipe e regras', async ({ page }) => {
  await abrir(page, '#mapa');
  await page.getByRole('tab', { name: 'Banco de horas' }).click();
  await expect(page.locator('.heroi')).toContainText('Saldo da equipe');
  await page.locator('[data-bh=novo]').click();
  await page.fill('#bh-horas', '2:30');
  await page.fill('#bh-motivo', 'Saiu mais cedo');
  await page.locator('[data-bh=form] .btn.primary').click();
  await expect(page.locator('.bh-ext')).toContainText('Saiu mais cedo');
  await expect(page.locator('.bh-ext')).toContainText('−2h30');
  await expect(page.locator('.heroi')).toContainText('−2h30');
  await page.getByRole('tab', { name: 'Equipe e regras' }).click();
  const regras = page.locator('[data-bh=regras]');
  await expect(regras).toContainText('Banco de horas (×2)');
  await expect(regras).toContainText('12 meses');
});

test('BANCO-09: cartão de feriados com o acerto — banco e pago em dobro, tocar no selo troca só para a pessoa', async ({ page }) => {
  await abrir(page, '#comissionamento');
  // novembro de 2026: o 1º mês do banco de horas (antes dele não há acerto), com Finados, 15 e 20/11 trabalhados. Fixo, e não
  // "mês anterior", porque o teste roda também em outras datas (DATA-03: no dia 30/11 o mês anterior é outubro, sem banco)
  await page.evaluate(() => { const f = TS.state.f; f.preset = null; f.ano = null; f.mes = null; f.de = TS.isoToDay('2026-11-01'); f.ate = TS.isoToDay('2026-11-30'); TS.render(); });
  const card = page.locator('.feriados-card');
  await expect(card).toBeVisible();
  await expect(card.locator('.linha-acerto')).toContainText('Acerto');
  const inp = card.locator('input.hora-in').first();
  const selo = card.locator('.bh-selo').first();
  // (a tela pode se redesenhar logo depois de abrir, quando chegam as regras da loja, e levar o que foi digitado: digita de novo)
  await expect(async () => {
    await inp.fill('6:00'); await inp.press('Tab');
    await expect(selo).toHaveText(/banco \+12h00/, { timeout: 2000 });
  }).toPass({ timeout: 20000 });
  await selo.click();
  await expect(card.locator('.bh-selo').first()).toHaveText(/pagar 12h00/); // pago também vale o dobro (decisão do dono)
});

test('BANCO-10: e-mail do fechamento mostra o destino do feriado, o que pagar e o saldo do banco', async ({ page }) => {
  await abrir(page, '#inicio');
  const html = await page.evaluate(() => TS.emailContabilidade({ loja: 'Loja', ym: '2026-12', mensagem: '', dados: {
    rg: {}, gorj: new Map(), linhas: [{ vendedor: 'ANA', aPagar: 100, premiacao: 0 }, { vendedor: 'BIA', aPagar: 50, premiacao: 0 }], totalDe: (r) => r.aPagar,
    ferDe: (v) => (v === 'ANA' ? [{ data: '2026-12-08', min: 360, acerto: 'banco' }] : [{ data: '2026-12-08', min: 360, acerto: 'pagar' }]), temFeriado: true, comBanco: true,
    minPagar: (v) => (v === 'ANA' ? 0 : 720), bancoMes: (v) => (v === 'ANA' ? { inicio: -1200, entrou: 720, saiu: 0, venceu: 0, fim: -480 } : { inicio: 0, entrou: 0, saiu: 0, venceu: 0, fim: 0 }) } }));
  expect(html).toContain('08/12 (6h00) → banco');
  expect(html).toContain('08/12 (6h00) → pagar');
  expect(html).toContain('−8h00 (devendo)');
  expect(html).toContain('era −20h00');
  expect(html).toContain('Horas de feriado a pagar');
  expect(html).toContain('12h00 (BIA)');
  expect(html).toContain('Feriados a pagar (em dobro)');
});

test('BANCO-03 (tela): escala — "Folga pelo banco de horas" marca o dia e entra no banco (desconta a jornada)', async ({ page }) => {
  await abrir(page, '#mapa');
  // celular: um dia de semana (a loja da apresentação fecha no domingo; o dia de hoje pode não ter ninguém trabalhando)
  await page.evaluate(() => { const d = new Date(Date.parse(TS.hojeSP() + 'T12:00:00Z')); while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1); TS.state.escDia = d.toISOString().slice(0, 10); });
  await page.getByRole('tab', { name: 'Escala do mês' }).click();
  const cel = page.locator('td.trab.clicavel, .escm-p.clicavel:not(:has(.escm-h.folga))').first();
  await cel.click();
  const ed = page.locator('.aj-editor');
  // AJUDA-04: o título do editor do dia não pega o estilo do "?" da Ajuda (eram a mesma classe e ficava espremido num círculo)
  expect((await ed.locator('.aj-tit').boundingBox()).width).toBeGreaterThan(150);
  await ed.locator('select').first().selectOption('banco');
  await expect(ed.locator('.aj-vale')).toBeHidden();
  await ed.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.locator('td.bh-folga, .escm-h.folga').filter({ hasText: 'Folga (banco)' }).first()).toBeVisible();
  // a conta do banco lê o ajuste (mesmo sem salvar, na memória da tela) depois de salvo; aqui conferimos a conta direto
  const saldo = await page.evaluate(() => {
    const cfg = { ...TS.db.metas[0], escalaAjustes: { [TS.hojeSP().slice(0, 7)]: { [TS.hojeSP()]: { ANA: { tipo: 'folga', banco: true } } } } };
    return TS.bancoHoras.daLoja(cfg).pessoas.get('ANA').saldo === -TS.bancoHoras.jornadaMin(cfg);
  });
  expect(saldo).toBe(true);
});

test('ESC-DEVE-01: resumo do mês da escala mostra quanto deveria trabalhar (carga ÷ 7 × dias), a diferença e o saldo do banco', async ({ page }, info) => {
  await abrir(page, '#mapa');
  await page.getByRole('tab', { name: 'Escala do mês' }).click();
  const esperado = await page.evaluate(() => TS.db.metas[0].operacao.equipe.cargaSemanal);
  expect(esperado).toBeGreaterThan(0);
  if (info.project.name.endsWith('celular')) {
    await expect(page.locator('.escm-res').first()).toContainText(/líquidas de \d+h/);
    await expect(page.locator('.escm-res').first()).toContainText(/banco [+−]?\d+h\d* \/ [+−]?\d+h/); // BANCO-MES-01: do mês / total
  } else {
    const res = page.locator('.sem-t.resumo').first();
    await expect(res.locator('thead')).toContainText('Deveria trabalhar');
    await expect(res.locator('thead')).toContainText('Saldo do banco');
    await expect(res.locator('.esc-dif').first()).toHaveText(/^ ?[+−]?\d+h/);
    // BANCO-MES-01 (pedido do dono, 01/12/2026): "do mês / total", e o ⓘ explica os dois
    await expect(res.locator('td.bh-saldo').first()).toHaveText(/^[+−]?\d+h\d* \/ [+−]?\d+h\d*$/);
    await expect(res.locator('thead th', { hasText: 'Saldo do banco' }).locator('.dica-i')).toHaveAttribute('aria-label', /o primeiro é o do mês[\s\S]*o segundo é o total/);
  }
});

test('BANCO-ZERO-01 / BANCO-IMP-01: zerar a partir de uma data e importar o saldo de cada pessoa', async ({ page }) => {
  await abrir(page, '#mapa');
  await page.getByRole('tab', { name: 'Banco de horas' }).click();
  await page.locator('[data-bh=zerar]').click();
  await page.locator('[data-bh=form-zero] .btn.primary').click();
  const jan = page.locator('.ts-aviso-bg').last();
  await expect(jan).toContainText('Zerar o banco de horas');
  await jan.getByRole('button', { name: 'Zerar' }).click();
  await expect(page.locator('[data-bh=zero-info]')).toContainText('Banco zerado em');
  await expect(page.locator('.heroi')).toContainText('0h00'); // tudo antes de hoje deixou de contar
  // depois de zerar, abre a importação: o saldo de uma pessoa entra e aparece no extrato
  const campo = page.locator('[data-bh=form-imp] .bh-imp-h').first();
  await campo.fill('-3:30');
  await page.fill('#bh-imp-motivo', 'Planilha antiga');
  await page.locator('[data-bh=form-imp] .btn.primary').click();
  await expect(page.locator('.heroi')).toContainText('−3h30');
  await page.locator('main table.t tbody tr, main .lmob-it').filter({ hasText: '−3h30' }).first().click();
  await expect(page.locator('.bh-ext')).toContainText('Saldo trazido de antes · Planilha antiga');
});

test('BANCO-DIF-01/02: escala — "Lançar a diferença final do mês no banco" a qualquer momento, lançar de novo substitui, aviso quando a escala muda, desfazer', async ({ page }) => {
  await abrir(page, '#mapa');
  const mes = async (ym) => { await page.evaluate((y) => { TS.state.escMesYm = y; TS.state.mapaAba = 'escala'; TS.state.escAj = null; TS.render(); }, ym); };
  const ymHoje = await page.evaluate(() => TS.hojeSP().slice(0, 7));
  const loja = await page.evaluate(() => TS.state.loja);
  const lanc = () => page.evaluate((l) => (((TS.db.metas.find((m) => m.id === l) || {}).bancoHoras || {}).lanc || []).filter((x) => x.dif).length, loja);
  // mês em andamento: o botão já vale (a confirmação avisa que o mês não acabou)
  await mes(ymHoje);
  const bt = page.locator('[data-dif=lancar]');
  await expect(bt).toBeEnabled();
  await bt.click();
  let jan = page.locator('.ts-aviso-bg').last();
  await expect(jan).toContainText('Lançar a diferença de');
  const ultimoDia = await page.evaluate(() => { const h = TS.hojeSP(); return new Date(Date.UTC(+h.slice(0, 4), +h.slice(5, 7), 0)).toISOString().slice(0, 10) === h; });
  if (!ultimoDia) await expect(jan).toContainText('ainda não acabou');
  await jan.getByRole('button', { name: 'Lançar' }).click();
  await expect(page.locator('[data-dif=lancada]')).toContainText('lançada no banco de horas');
  await expect(page.locator('[data-dif=mudou]')).toHaveCount(0);
  const n = await lanc();
  expect(n).toBeGreaterThan(0);
  // a escala muda depois do lançamento (um lançado diferente do de agora): aparece o aviso e "Atualizar no banco" substitui
  await page.evaluate((l) => { const c = TS.db.metas.find((m) => m.id === l); const x = c.bancoHoras.lanc.find((y) => y.dif); x.min += 60; TS.render(); }, loja);
  await expect(page.locator('[data-dif=mudou]')).toContainText('A escala mudou desde então');
  await page.locator('[data-dif=atualizar]').click();
  jan = page.locator('.ts-aviso-bg').last();
  await expect(jan).toContainText('Substitui o que foi lançado antes');
  await jan.getByRole('button', { name: 'Atualizar' }).click();
  await expect(page.locator('[data-dif=mudou]')).toHaveCount(0);
  expect(await lanc()).toBe(n); // substituiu, não duplicou
  // desfazer tira os lançamentos e o botão volta
  await page.locator('[data-dif=desfazer]').click();
  await page.locator('.ts-aviso-bg').last().getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.locator('[data-dif=lancar]')).toBeEnabled();
  expect(await lanc()).toBe(0);
});
