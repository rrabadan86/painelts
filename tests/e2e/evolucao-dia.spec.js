// EVO-DIA-01: Comparativos → Evolução mensal com "Acumulado | Dia a dia" (mockup aprovado pelo dono em 10/12/2026).
const { test, expect } = require('./_base');

const abrir = async (page) => { await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas' && TS.contas); };
const brl = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v).replace(/ /g, ' ');
const diaADia = async (page, preset) => {
  await page.evaluate((p) => { TS.state.evoModo = 'acum'; TS.aplicarPreset(p === 'mes' ? __mesComVenda() : p); location.hash = '#comparativos'; }, preset);
  const seg = page.locator('#cp-evol .evo-modo');
  await expect(seg).toBeVisible({ timeout: 20000 });
  await seg.getByRole('button', { name: 'Dia a dia' }).click();
  await expect(seg.getByRole('button', { name: 'Dia a dia' })).toHaveAttribute('aria-pressed', 'true');
};

test('EVO-DIA-01: um dia por linha, o mais recente em cima, com os números do dia e o Total do Acumulado', async ({ page }, info) => {
  await abrir(page);
  await diaADia(page, 'mes');
  const conf = await page.evaluate(() => {
    const base = TS.filtrar(), porDia = TS.agrupar(base, (i) => TS.db.day[i]);
    const dias = [...porDia.keys()].sort((a, b) => b - a);
    const d = dias[0], a = TS.indicadores(porDia.get(d));
    const corte = d === TS.todayDay() ? TS.corteHoje(porDia.get(d), d) : null; // CMP-HORA-01: hoje compara só até a hora da última venda
    const ant = TS.ateCorte(TS.filtrar({ ignorar: ['datas'] }).filter((i) => TS.db.day[i] === d - 364), d - 364, corte);
    return { iso: TS.dayToIso(d), dia: d, vt: a.vt, total: TS.indicadores(base).vt, ini: Math.min(...dias), fim: d, vtAnt: ant.length ? TS.indicadores(ant).vt : null };
  });
  const cel = info.project.name.endsWith('celular');
  const linhas = page.locator(cel ? '#cp-evol .evd [data-dia]' : '#cp-evol table.evd tbody tr.lv0');
  // todos os dias do primeiro com venda até o último, um por linha
  await expect(linhas).toHaveCount(conf.fim - conf.ini + 1);
  const prim = linhas.first();
  await expect(prim).toContainText(`${conf.iso.slice(8, 10)}/${conf.iso.slice(5, 7)}`);
  await expect(prim).toContainText(brl(conf.vt));
  if (conf.vtAnt) await expect(prim).toContainText(brl(conf.vtAnt));
  // a data comparada: o mesmo dia da semana, 364 dias antes
  const antIso = await page.evaluate((d) => TS.dayToIso(d - 364), conf.dia);
  if (conf.vtAnt) await expect(prim).toContainText(`${antIso.slice(8, 10)}/${antIso.slice(5, 7)}/${antIso.slice(2, 4)}`);
  const total = cel ? page.locator('#cp-evol .evd-total') : page.locator('#cp-evol table.evd tfoot');
  await expect(total).toContainText(brl(conf.total));
  await expect(total).toContainText('Total ·');
  // o Acumulado tem o mesmo total (no celular sem centavos, arredondado: 14.767,60 → R$ 14.768)
  await page.locator('#cp-evol .evo-modo').getByRole('button', { name: 'Acumulado' }).click();
  await expect(page.locator('#cp-evol')).toContainText(cel ? brl(Math.round(conf.total)).replace(/,\d\d$/, '') : brl(conf.total));
});

test('EVO-DIA-01: o selo do dia é o % da meta do dia (a conta do Início) e abre a conta', async ({ page }) => {
  await abrir(page);
  await diaADia(page, 'mes');
  const selo = page.locator('#cp-evol .evd-selo[data-meta-dia]').first();
  await expect(selo).toBeVisible();
  const iso = await selo.getAttribute('data-meta-dia');
  const r = await page.evaluate((x) => { const m = TS.metaDoDia(TS.isoToDay(x)); return { meta: m.metaHoje, vend: m.vendHoje, falta: m.falta, restam: m.restam }; }, iso);
  // a conta: (meta do mês − vendas da meta até a véspera) ÷ dias de loja aberta que faltavam
  expect(Math.abs(r.meta - r.falta / r.restam)).toBeLessThan(0.01);
  if (r.meta > 0) {
    const pct = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format((r.vend / r.meta) * 100) + '%';
    await expect(selo).toContainText(pct);
  }
  await selo.click();
  const jan = page.locator('.meta-j');
  await expect(jan).toContainText('Meta do dia');
  await expect(jan).toContainText('Vendas da meta até a véspera');
  await page.keyboard.press('Escape');
  await expect(jan).toHaveCount(0);
});

test('EVO-DIA-01: abrir o dia mostra as vendedoras com o % da parte delas', async ({ page }, info) => {
  await abrir(page);
  await diaADia(page, 'mes');
  // o 1º dia da lista é hoje: de manhã (a apresentação segue o relógio) ainda não tem venda de ninguém e não abre vendedora
  // (falhou no GitHub às 08:45 de 11/12/2026). Abre os dias de cima para baixo até achar um com a parte da vendedora.
  const celular = info.project.name.endsWith('celular');
  const dias = celular ? page.locator('#cp-evol .evd .evm-mes') : page.locator('#cp-evol table.evd tbody tr.lv0 .tree-btn');
  for (let k = 0; k < 3; k++) {
    await dias.nth(k).click();
    if (celular) {
      await expect(page.locator('#cp-evol .evd .evm-sub').first()).toBeVisible();
      await expect(page.locator('#cp-evol .evd .evm-mini').first()).toContainText('TKM');
    }
    if (await page.locator('#cp-evol [data-meta-parte]').count()) break;
  }
  await expect(page.locator('#cp-evol [data-meta-parte]').first()).toContainText('da parte dela');
});

test('EVO-DIA-01: período longo vem em páginas de 31 dias', async ({ page }) => {
  await abrir(page);
  await diaADia(page, '12m');
  const pag = page.locator('#cp-evol .evd-pag');
  await expect(pag).toContainText('página 1 de');
  await pag.getByRole('button', { name: 'Mais antigos ›' }).click();
  await expect(page.locator('#cp-evol .evd-pag')).toContainText('página 2 de');
});
