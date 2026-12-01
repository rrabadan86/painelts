// Etapa 5 dos testes que faltavam — regras da escala que só se veem na tela (na apresentação, loja demo-parque):
// ESC-23 (o botão "Replicar para <mês> ›" leva só os ajustes que repetem) e ESC-31 (campo de hora aplica ao sair, sem perder o
// foco, também no celular). Nada depende do dia de hoje: o mês vem do seletor da própria tela e o dia é uma quarta do mês.
const { test, expect } = require('./_base');

async function abrirEscala(page) {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.waitForFunction(() => TS.state.loja === 'demo-parque'); await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => TS.lojaCarregada === 'demo-parque' && !document.querySelector('#updated.carregando'));
}

test('ESC-23: "Replicar para o mês seguinte" leva só os ajustes que repetem, nos mesmos dias da semana; o pontual fica', async ({ page }) => {
  await abrirEscala(page);
  await page.evaluate(() => { TS.state.mapaAba = 'escala'; location.hash = '#mapa'; });
  await page.waitForFunction(() => TS.state.mapaOp && document.querySelector('.mes-sel'));
  const r = await page.evaluate(() => {
    const ym = document.querySelector('.mes-sel').value;
    const nome = TS.state.mapaOp.op.equipe.pessoas[0].nome.trim().toUpperCase();
    const outro = TS.state.mapaOp.op.equipe.pessoas[1].nome.trim().toUpperCase();
    // a 1ª e a 2ª quarta-feira do mês (dia 1 a 14)
    const quartas = [];
    for (let d = 1; d <= 14; d++) { const iso = `${ym}-${String(d).padStart(2, '0')}`; if (new Date(iso + 'T12:00:00Z').getUTCDay() === 3) quartas.push(iso); }
    TS.state.escAj = { chave: `demo-parque|${ym}`, dados: { [quartas[0]]: { [nome]: { tipo: 'folga', repete: true } }, [quartas[1]]: { [outro]: { tipo: 'folga' } } }, sujo: false, sel: null };
    TS.render();
    return { ym, nome, outro };
  });
  const btn = page.getByRole('button', { name: /^Replicar para / });
  await expect(btn).toBeVisible();
  await btn.click();
  await expect(page.locator('.aj-barra')).toContainText('ajuste(s) que repetem trazidos de');
  const depois = await page.evaluate(() => ({ ym: TS.state.escMesYm, dados: TS.state.escAj.dados, sujo: TS.state.escAj.sujo }));
  expect(depois.ym > r.ym).toBe(true);
  expect(depois.sujo).toBe(true); // a pessoa confere antes de salvar
  const dias = Object.keys(depois.dados).filter((d) => depois.dados[d][r.nome]);
  expect(dias.length).toBeGreaterThanOrEqual(2); // 4 ou 5 quartas, menos feriado e férias da pessoa
  for (const d of dias) {
    expect(d.startsWith(depois.ym)).toBe(true);
    expect(new Date(d + 'T12:00:00Z').getUTCDay()).toBe(3); // todas as quartas do mês seguinte (menos feriados e férias)
  }
  expect(Object.values(depois.dados).some((a) => a[r.outro])).toBe(false); // o pontual ficou no dia dele
  await expect(page.getByRole('button', { name: /Salvar ajustes/ })).toBeVisible();
});

test('ESC-31: campo de hora — no computador o "change" de cada parte não redesenha nem tira o foco e aplica ao sair; no celular (seletor do sistema) aplica na hora', async ({ page }, info) => {
  await abrirEscala(page);
  await page.evaluate(() => { TS.state.mapaAba = 'equipe'; location.hash = '#mapa'; });
  const campo = page.locator('table.op-horas input[type=time]').first();
  await campo.waitFor();
  const celular = info.project.name.endsWith('celular');
  const r = await campo.evaluate(async (el, celular) => {
    const novo = el.value === '09:50' ? '09:40' : '09:50';
    const muda = (v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    el.focus();
    if (celular) muda(novo); // o seletor do celular devolve a hora inteira de uma vez
    else { muda(novo.slice(0, 3) + '00'); muda(novo); } // o Chrome do computador dispara "change" a cada parte (hora, minuto)
    await new Promise((ok) => setTimeout(ok, 400));
    const durante = { conectado: el.isConnected, foco: document.activeElement === el };
    if (el.isConnected) el.blur();
    await new Promise((ok) => setTimeout(ok, 600));
    return { novo, durante };
  }, celular);
  // computador: continua no mesmo campo, com o foco, até sair; celular: já aplicou (a tela redesenhou com o valor)
  expect(r.durante).toEqual(celular ? { conectado: false, foco: false } : { conectado: true, foco: true });
  await expect(page.locator('table.op-horas input[type=time]').first()).toHaveValue(r.novo);
});
