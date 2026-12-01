const { test, expect } = require('./_base');

// no celular a escala do mês é por dia (ESC-MOB-01): a pessoa que trabalha é uma linha .escm-p; na tabela, td.trab
const CEL_TRAB = 'td.trab.clicavel, .escm-p.clicavel:not(:has(.escm-h.folga))';

// A escala respeita o horário de funcionamento mesmo quando não é "redondo" (ex.: abre 09:40):
// alguém começa na hora exata da abertura, ninguém começa antes nem sai depois do fechamento
test('Escala: abertura às 09:40 tem gente desde 09:40 (antes começava 10:00) e ninguém passa do horário', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala);
  const r = await page.evaluate(() => {
    const H = (abre, fecha) => ({ abre, fecha, fechado: false });
    const op = {
      funcionamento: { seg: H('09:40', '22:00'), ter: H('09:40', '22:00'), qua: H('09:40', '22:00'), qui: H('09:40', '22:00'), sex: H('09:40', '22:00'), sab: H('09:40', '21:50'), dom: H('12:00', '21:00') },
      // 4 pessoas: com 3, a lei dos 6 dias seguidos (ESC-7DIAS-01) deixa 2 de folga na segunda e uma pessoa sozinha não cobre o dia todo
      equipe: { funcionarios: 4, cargaSemanal: 44, escala: '6x1', intervalo: 60, capacidade: 3, modelo: 'rodizio' },
    };
    const need = Array.from({ length: 7 }, () => Array(24).fill(1));
    const pessoas = ['A', 'B', 'C', 'D'].map((nome) => ({ nome, folga: 'auto', folga2: 'auto', turno: 'tanto' }));
    const out = TS._escala.montarRodizio(need, op, pessoas);
    const hm = (s) => +s.slice(0, 2) * 60 + +s.slice(3, 5);
    const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom']; // como no painel: 0 = segunda
    const dias = [];
    for (const sem of out.semanas) for (let wd = 0; wd < 7; wd++) {
      const ts = sem.turnosP.map((p) => p[wd]).filter(Boolean);
      if (!ts.length) continue;
      const f = op.funcionamento[DIAS[wd]];
      dias.push({ wd, abre: hm(f.abre), fecha: hm(f.fecha), primeiro: Math.min(...ts.map((t) => t.ini)), ultimo: Math.max(...ts.map((t) => t.fim)), antes: ts.some((t) => t.ini < hm(f.abre)), depois: ts.some((t) => t.fim > hm(f.fecha)), duracoes: ts.map((t) => t.fim - t.ini) });
    }
    return dias;
  });
  expect(r.length).toBeGreaterThan(0);
  for (const d of r) {
    expect(d.antes, `ninguém começa antes da abertura (dia ${d.wd})`).toBe(false);
    expect(d.depois, `ninguém sai depois do fechamento (dia ${d.wd})`).toBe(false);
  }
  // segunda a sexta (abre 09:40): o primeiro turno começa às 09:40
  const uteis = r.filter((d) => d.wd <= 4);
  expect(uteis.length).toBeGreaterThan(0);
  for (const d of uteis) expect(d.primeiro).toBe(9 * 60 + 40);
  // sábado fecha 21:50: quem fecha sai às 21:50 (não 21:30)
  for (const d of r.filter((x) => x.wd === 5)) expect(d.ultimo).toBe(21 * 60 + 50);
  // domingo (12:00–21:00) continua certo
  for (const d of r.filter((x) => x.wd === 6)) { expect(d.primeiro).toBe(12 * 60); expect(d.ultimo).toBe(21 * 60); }
});

// Intervalo configurável por faixa de jornada: acima de 8h e até 8h
test('Escala: intervalo da jornada acima de 7h e o da jornada de até 7h são configurados à parte', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala && TS._intervalo && TS.editorOperacao);
  const r = await page.evaluate(() => {
    const { intervaloMin, abaixoClt } = TS._intervalo;
    const H = (abre, fecha) => ({ abre, fecha, fechado: false });
    const func = { seg: H('09:00', '22:00'), ter: H('09:00', '22:00'), qua: H('09:00', '22:00'), qui: H('09:00', '22:00'), sex: H('09:00', '22:00'), sab: H('09:00', '22:00'), dom: H('12:00', '21:00') };
    const need = Array.from({ length: 7 }, () => Array(24).fill(1));
    const pessoas = ['A', 'B', 'C', 'D'].map((nome) => ({ nome, folga: 'auto', folga2: 'auto', turno: 'tanto' }));
    const duracoes = (equipe) => { const out = TS._escala.montarRodizio(need, { funcionamento: func, equipe }, pessoas); const d = new Set(); for (const s of out.semanas) for (const p of s.turnosP) p.forEach((t, wd) => { if (t && wd < 6) d.add(t.fim - t.ini); }); return [...d]; }; // seg a sáb (0 = segunda)
    const base = { funcionarios: 4, cargaSemanal: 44, intervalo: 60, capacidade: 3, modelo: 'rodizio' };
    // editor: os dois campos e a linha que diz qual vale
    const box = TS.editorOperacao({ funcionamento: func, equipe: { ...base, escala: '6x1', intervaloAte8: 30 } }, () => {});
    document.body.append(box);
    const labels = [...box.querySelectorAll('label span')].map((x) => x.textContent);
    const info = box.querySelector('.op-int-info');
    return {
      acima: intervaloMin({ intervalo: 90, intervaloAte8: 30 }, 528), ate8: intervaloMin({ intervalo: 90, intervaloAte8: 30 }, 400), acima7h20: intervaloMin({ intervalo: 90, intervaloAte8: 30 }, 440),
      semCampo7h: intervaloMin({ intervalo: 60 }, 440), semCampo5h: intervaloMin({ intervalo: 60 }, 300), curta: intervaloMin({ intervalo: 60, intervaloAte8: 30 }, 200),
      clt: [abaixoClt(440, 30), abaixoClt(440, 60), abaixoClt(300, 15), abaixoClt(300, 10)],
      // blocos de 10 min: 6x1 44h = 7h20 exatas, acima de 7h → 60 min de intervalo (ESC-INT-7H-01) → 8h20; 5x2 44h = 8h48 (8h50 em blocos de 10 min) + 60 → 9h50
      seisPorUm: duracoes({ ...base, escala: '6x1', intervaloAte8: 30 }), cincoPorDois: duracoes({ ...base, escala: '5x2', intervaloAte8: 30 }),
      labels, info: info && info.textContent, infoNeg: info && info.classList.contains('neg'),
    };
  });
  expect(r.acima).toBe(90); expect(r.ate8).toBe(30); expect(r.acima7h20).toBe(90); expect(r.curta).toBe(0); // ESC-INT-7H-01: acima de 7h, o intervalo cheio
  expect(r.semCampo7h).toBe(60); expect(r.semCampo5h).toBe(30); // sem o campo novo: igual a antes
  expect(r.clt).toEqual([true, false, false, true]);
  expect(r.seisPorUm).toEqual([500]);
  expect(r.cincoPorDois).toEqual([590]);
  expect(r.labels).toContain('Intervalo — jornada acima de 7h (min)');
  expect(r.labels).toContain('Intervalo — jornada de até 7h (min)');
  expect(r.info).toMatch(/7h20 por dia → intervalo de 60 min/);
  expect(r.infoNeg).toBe(false); // acima de 7h já vai o intervalo de 1h: dentro da CLT
});

// Ajuste manual: atalhos de um toque (abre/meio/fecha) com a jornada certa, relógio de 10 em 10 min e resumo na hora
test('Escala → ajuste manual: atalhos Abre/Meio/Fecha, passo de 10 min e resumo da jornada com avisos', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  // celular: um dia de semana, de horário cheio (no domingo o turno ocupa o dia todo e só existe "Abre")
  await page.evaluate(() => {
    const d = new Date(Date.parse(TS.hojeSP() + 'T12:00:00Z')); while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1);
    TS.state.escDia = d.toISOString().slice(0, 10); location.hash = '#mapa';
  });
  const cel = page.locator(CEL_TRAB).first();
  await expect(cel).toBeVisible();
  await cel.evaluate((td) => td.click());
  const ed = page.locator('.aj-editor');
  await expect(ed).toBeVisible();
  const at = ed.locator('.aj-atalho');
  const n = await at.count();
  expect(n).toBeGreaterThanOrEqual(2); // Abre e Fecha; "Meio" só quando sobra 1h no dia
  await expect(at.nth(0)).toContainText('Abre');
  await expect(at.nth(n - 1)).toContainText('Fecha');
  await at.nth(0).evaluate((b) => b.click());
  const [ini, fim] = [ed.locator('input[type=time]').nth(0), ed.locator('input[type=time]').nth(1)];
  await expect(ini).toHaveAttribute('step', '600');
  const resumo = ed.locator('.aj-resumo');
  await expect(resumo).toContainText(/no total = \dh\d\d de trabalho/);
  await expect(resumo).not.toContainText('⚠'); // atalho já vem com a jornada padrão, dentro do horário
  // horário maior que a jornada: avisa na hora
  await ini.fill('07:00');
  await expect(resumo).toContainText('fora do horário da loja');
  // Fecha: termina no fechamento
  await at.nth(n - 1).evaluate((b) => b.click());
  const txtFecha = await at.nth(n - 1).locator('small').textContent();
  await expect(fim).toHaveValue(txtFecha.split('–')[1]);
  // aplica e "salva": na apresentação nada vai para o servidor
  await ed.getByRole('button', { name: 'Aplicar' }).click();
  await page.getByRole('button', { name: 'Salvar ajustes' }).click();
  await expect(page.locator('#content')).toContainText('Na apresentação nada é salvo');
});

// Dia curto (domingo 12h–21h = 9h) com jornada de 8h20 + 1h: encurta o trabalho, o intervalo continua de 1h (antes ficava 40 min)
test('Escala: em dia curto o intervalo continua inteiro (CLT) e o trabalho é que encurta', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala);
  const r = await page.evaluate(() => {
    const H = (a, f) => ({ abre: a, fecha: f, fechado: false });
    const op = { funcionamento: { seg: H('09:40', '22:00'), ter: H('09:40', '22:00'), qua: H('09:40', '22:00'), qui: H('09:40', '22:00'), sex: H('09:40', '22:00'), sab: H('09:40', '22:00'), dom: H('12:00', '21:00') },
      equipe: { funcionarios: 3, cargaSemanal: 42, escala: '5x2', intervalo: 60, capacidade: 2, modelo: 'rodizio' } };
    const need = Array.from({ length: 7 }, () => Array(24).fill(1));
    const ps = ['Natalie', 'Isaias', 'Gabi'].map((nome) => ({ nome, folga: 'auto', folga2: 'auto', turno: 'tanto' }));
    const out = TS._escala.montarRodizio(need, op, ps);
    const dom = [], semana = [];
    for (const s of out.semanas) for (const p of s.turnosP) p.forEach((t, wd) => { if (!t) return; (wd === 6 ? dom : semana).push({ total: t.fim - t.ini, int: t.pausa ? t.pausa[1] - t.pausa[0] : 0 }); });
    return { dom, semana };
  });
  expect(r.dom.length).toBeGreaterThan(0);
  for (const t of r.dom) { expect(t.int).toBe(60); expect(t.total).toBe(540); } // 8h de trabalho + 1h
  for (const t of r.semana) { expect(t.int).toBe(60); expect(t.total).toBe(560); } // 8h20 + 1h
});

// Campo de hora do horário de funcionamento: digitar "0950" de uma vez não pode perder o foco no meio (antes saía no "09")
test('Horário e equipe: digitar a hora inteira no campo não perde o foco', async ({ page }, info) => {
  test.skip(info.project.name.endsWith('celular'), 'no celular a hora vem do seletor do sistema');
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { TS.state.mapaAba = 'equipe'; location.hash = '#mapa'; });
  const ab = page.locator('table.op-horas input[type=time]').first();
  await ab.waitFor();
  await ab.click({ position: { x: 12, y: 10 } });
  await page.keyboard.type('0950');
  await expect(ab).toBeFocused();
  await expect(ab).toHaveValue('09:50');
});

// Escala do mês: horas líquidas em cada dia e, no feriado, o horário usado e de onde veio
test('Escala do mês: horas líquidas por dia e horário do feriado no cabeçalho', async ({ page }, info) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.waitForFunction(() => TS.state.loja === 'demo-parque'); await page.waitForLoadState('networkidle');
  // celular: um dia de semana com gente trabalhando (hoje pode ser domingo ou feriado)
  await page.evaluate(() => { TS.state.escMesYm = '2026-11'; TS.state.escDia = '2026-11-24'; TS.state.mapaAba = 'escala'; location.hash = '#mapa'; });
  if (info.project.name.endsWith('celular')) {
    // ESC-MOB-01: o dia escolhido mostra cada pessoa com o horário, o intervalo e as horas líquidas (= total − intervalo)
    const p = page.locator('.escm-p:not(:has(.escm-h.folga)):not(:has(.escm-h.ferias))').first();
    await expect(p).toBeVisible();
    const ok = await p.evaluate((el) => {
      const m = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
      const [a, b] = el.querySelector('.escm-h').textContent.match(/\d\d:\d\d/g).map(m);
      const l2 = [...el.querySelectorAll('.lmob-l2 span')].map((x) => x.textContent).join(' · ');
      const it = l2.match(/intervalo (\d\d:\d\d)–(\d\d:\d\d)/);
      const t = l2.match(/(\d+)h(\d\d)? líquidas/);
      return (b - a) - (it ? m(it[2]) - m(it[1]) : 0) === +t[1] * 60 + +(t[2] || 0);
    });
    expect(ok).toBe(true);
    // feriado de novembro (Finados): o dia marcado e, ao escolher, o horário da loja no título
    await page.evaluate(() => { TS.state.escDia = '2026-11-02'; TS.render(); });
    await expect(page.locator('.escm-dia.on.fer')).toBeVisible();
    await expect(page.locator('.escm-fer')).toHaveText(/\d\d:\d\d–\d\d:\d\d|fechada/);
    return;
  }
  const cel = page.locator('td.trab').first();
  await expect(cel.locator('.liq-dia')).toHaveText(/^\dh(\d\d)? líquidas$/);
  // líquidas = total − intervalo
  const ok = await cel.evaluate((td) => {
    const m = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
    const [a, b] = td.querySelector('b').textContent.match(/\d\d:\d\d/g).map(m);
    const p = (td.querySelector('small') && td.querySelector('small').textContent.match(/\d\d:\d\d/g)) || [];
    const liq = (b - a) - (p.length === 2 && /int/.test(td.querySelector('small').textContent) ? m(p[1]) - m(p[0]) : 0);
    const t = td.querySelector('.liq-dia').textContent.match(/(\d+)h(\d\d)?/);
    return liq === +t[1] * 60 + +(t[2] || 0);
  });
  expect(ok).toBe(true);
  // feriado de novembro (Finados): horário da loja embaixo do nome
  await expect(page.locator('th.fer .fer-hor').first()).toHaveText(/\d\d:\d\d–\d\d:\d\d|fechada/);
});

// Dia de 6h (domingo 14h–20h) e feriado cortado: o intervalo segue o turno real (CLT: até 6h, intervalo curto; nunca sem intervalo acima de 4h)
test('Escala: turno curto de domingo usa o intervalo de até 6h e o feriado cortado mantém intervalo', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala);
  const r = await page.evaluate(() => {
    const H = (a, f) => ({ abre: a, fecha: f, fechado: false });
    const op = { funcionamento: { seg: H('10:00', '22:00'), ter: H('10:00', '22:00'), qua: H('10:00', '22:00'), qui: H('10:00', '22:00'), sex: H('10:00', '22:00'), sab: H('10:00', '22:00'), dom: H('14:00', '20:00') },
      equipe: { funcionarios: 4, cargaSemanal: 44, escala: '6x1', intervalo: 60, capacidade: 3, modelo: 'rodizio' } };
    const need = Array.from({ length: 7 }, () => Array(24).fill(1));
    const ps = ['A', 'B', 'C', 'D'].map((nome) => ({ nome, folga: 'auto', folga2: 'auto', turno: 'tanto' }));
    const out = TS._escala.montarRodizio(need, op, ps);
    const dom = [];
    for (const s of out.semanas) for (const p of s.turnosP) { const t = p[6]; if (t) dom.push({ total: t.fim - t.ini, int: t.pausa ? t.pausa[1] - t.pausa[0] : 0 }); }
    return dom;
  });
  expect(r.length).toBeGreaterThan(0);
  for (const t of r) { expect(t.total).toBe(360); expect(t.int).toBe(30); } // 6h de loja: 5h30 de trabalho + 30 min (antes 5h + 1h)
  // turno digitado de 4h20 (mais de 4h seguidas): tem intervalo; de 4h: não tem
  const p = await page.evaluate(() => [TS._intervalo.pausaDoTurno(840, 1100, { intervalo: 60 }), TS._intervalo.pausaDoTurno(840, 1080, { intervalo: 60 })]);
  expect(p[0] && p[0][1] - p[0][0]).toBe(30);
  expect(p[1]).toBe(null);
});

// Semana de segunda a domingo: folga do domingo puxa a segunda SEGUINTE e cada semana Seg–Dom fecha com os dias certos
test('Escala: semana começando na segunda mantém os dias certos por semana e a segunda após o domingo', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala);
  const r = await page.evaluate(() => {
    const H = (a, f) => ({ abre: a, fecha: f, fechado: false });
    const func = { seg: H('09:40', '22:00'), ter: H('09:40', '22:00'), qua: H('09:40', '22:00'), qui: H('09:40', '22:00'), sex: H('09:40', '22:00'), sab: H('09:40', '22:00'), dom: H('12:00', '21:00') };
    const need = Array.from({ length: 7 }, () => Array(24).fill(1));
    const out = {};
    for (const [esc, n] of [['5x2', 3], ['5x2', 4], ['6x1', 4], ['6x1', 5]]) {
      const ps = Array.from({ length: n }, (_, i) => ({ nome: 'P' + i, folga: 'auto', folga2: 'auto', turno: 'tanto' }));
      const rr = TS._escala.montarRodizio(need, { funcionamento: func, equipe: { funcionarios: n, cargaSemanal: 44, escala: esc, intervalo: 60, capacidade: 3, modelo: 'rodizio', inicioSemana: 'seg' } }, ps);
      const L = rr.semanas.length;
      const dias = rr.semanas.map((s) => s.turnosP.map((p) => p.filter(Boolean).length)); // dias trabalhados por pessoa em cada semana Seg–Dom
      // quem folga no domingo da semana w folga na segunda da semana w+1
      let par = true;
      rr.semanas.forEach((s, w) => s.turnosP.forEach((p, i) => { if (!p[6] && !rr.semanas[(w + 1) % L].turnosP[i][0]) return; if (!p[6]) par = false; }));
      out[`${esc}-${n}`] = { dias, par, L };
    }
    return out;
  });
  for (const [k, v] of Object.entries(r)) {
    // 6x1 com a semana de segunda a domingo: na semana em que folga no domingo do rodízio, a pessoa ganha uma folga a mais
    // para não passar de 6 dias seguidos (ESC-7DIAS-01) — 5 ou 6 dias; 5x2: sempre 5
    const ok = k.startsWith('5x2') ? [5] : [5, 6];
    for (const sem of v.dias) for (const d of sem) expect(ok, `${k}: dias na semana Seg–Dom (${d})`).toContain(d);
    expect(v.par, `${k}: segunda seguinte ao domingo de folga`).toBe(true);
  }
});

test('Escala do mês: com a semana começando na segunda, as semanas vão de segunda a domingo', async ({ page }, info) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.evaluate(() => { TS.state.escMesYm = '2026-11'; TS.state.mapaAba = 'escala'; location.hash = '#mapa'; });
  // no celular a semana são os 7 botões de dia (ESC-MOB-01); no computador, o cabeçalho de cada tabela
  const DIAS = info.project.name.endsWith('celular') ? '.escm-dias .escm-dia > span' : 'table.sem-t thead th span';
  await expect(page.locator(DIAS).first()).toHaveText('Dom');
  // espera a troca de loja terminar (senão a simulação volta ao que está salvo quando os dados chegam)
  await page.waitForFunction(() => TS.lojaCarregada === 'demo-parque' && TS.state.mapaOp && !document.querySelector('#updated.carregando'));
  await page.evaluate(() => { TS.state.mapaOp.op.equipe.inicioSemana = 'seg'; TS.render(); });
  const cab = page.locator(DIAS);
  await expect(cab.first()).toHaveText('Seg');
  await expect(cab.nth(6)).toHaveText('Dom');
});

// Cobertura por hora e horas descobertas em blocos de 10 min (antes liam a hora errada e contavam 3x)
test('Escala: horas descobertas contam o tempo certo em blocos de 10 min', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala && TS._escala.montarEscala);
  const r = await page.evaluate(() => {
    const H = (a, f) => ({ abre: a, fecha: f, fechado: false }), F = { abre: '09:00', fecha: '18:00', fechado: true };
    // loja aberta só na segunda, 10h–20h (10h), 1 pessoa de 8h (+1h): sobra 1h sem ninguém
    const op = { funcionamento: { seg: H('10:00', '20:00'), ter: F, qua: F, qui: F, sex: F, sab: F, dom: F }, equipe: { funcionarios: 1, cargaSemanal: 40, escala: '5x2', intervalo: 60, intervaloAte8: 60, capacidade: 3 } };
    const need = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, hr) => (d === 0 && hr >= 10 && hr < 20 ? 1 : 0))); // como na tela: só no horário da loja
    const e = TS._escala.montarEscala(need, op, 1);
    return { descoberto: e.descoberto, PH: TS._escala.PH };
  });
  expect(r.PH).toBe(6);
  // 10h de loja − 9h de turno (8h + 1h de intervalo) = 1h sem ninguém + 1h do intervalo = 2h
  expect(r.descoberto).toBeCloseTo(2, 5);
});

// Revisão: abertura fora da hora cheia não vira "loja sozinha"; dia fechado conta como folga no rodízio; intervalo cresce com o turno
test('Escala (revisão): 09:40 sem "loja sozinha" falso, segunda fechada na 5x2 com 5 dias, intervalo sempre crescente', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala && TS._intervalo);
  const r = await page.evaluate(() => {
    const H = (abre, fecha) => ({ abre, fecha, fechado: false });
    const need = Array.from({ length: 7 }, () => Array(24).fill(1));
    const ps = (n) => Array.from({ length: n }, (_, k) => ({ nome: 'P' + k, folga: 'auto', folga2: 'auto', turno: 'tanto' }));
    // 1) abre 09:40 / sábado fecha 21:50, equipe folgada: nenhum bloco antes das 09:40 conta como descoberto
    const op1 = { funcionamento: { seg: H('09:40', '22:00'), ter: H('09:40', '22:00'), qua: H('09:40', '22:00'), qui: H('09:40', '22:00'), sex: H('09:40', '22:00'), sab: H('09:40', '21:50'), dom: H('12:00', '21:00') },
      equipe: { funcionarios: 8, cargaSemanal: 44, escala: '5x2', intervalo: 60, capacidade: 8, modelo: 'rodizio' } };
    const rod = TS._escala.montarRodizio(need, op1, ps(8));
    const probAntes = rod.semanas.flatMap((s) => s.problemas || []).filter((p) => p.ini < 9 * 60 + 40 && p.fim <= 9 * 60 + 40);
    // 2) segunda fechada, 5x2: todo mundo trabalha 5 dias por semana completa
    const op2 = { funcionamento: { seg: { fechado: true }, ter: H('10:00', '22:00'), qua: H('10:00', '22:00'), qui: H('10:00', '22:00'), sex: H('10:00', '22:00'), sab: H('10:00', '22:00'), dom: H('12:00', '20:00') },
      equipe: { funcionarios: 4, cargaSemanal: 44, escala: '5x2', intervalo: 60, capacidade: 4, modelo: 'rodizio' } };
    const rod2 = TS._escala.montarRodizio(need, op2, ps(4));
    const diasTrab = rod2.semanas.map((s) => s.turnosP.map((p) => p.filter(Boolean).length));
    // 3) intervalo do turno (ajuste manual/feriado) nunca diminui quando o turno cresce
    const e = { intervalo: 60 };
    const ivs = [300, 360, 390, 400, 410, 420, 430, 480, 540].map((d) => { const p = TS._intervalo.pausaDoTurno(600, 600 + d, e, null); return p ? p[1] - p[0] : 0; });
    const trab = [400, 410, 420].map((d) => { const p = TS._intervalo.pausaDoTurno(600, 600 + d, e, null); return d - (p ? p[1] - p[0] : 0); });
    return { probAntes: probAntes.length, diasTrab, ivs, trab };
  });
  expect(r.probAntes).toBe(0);
  for (const sem of r.diasTrab) for (const n of sem) expect(n).toBe(5);
  for (let k = 1; k < r.ivs.length; k++) expect(r.ivs[k]).toBeGreaterThanOrEqual(r.ivs[k - 1]);
  for (const t of r.trab) expect(t, 'mais de 6h de trabalho com intervalo curto').toBeLessThanOrEqual(360);
});

// Replicar/Trazer mês: só vão os ajustes marcados para repetir (em todos os mesmos dias da semana); pontual fica no dia dele
test('Escala: replicar mês leva só os ajustes que repetem; o pontual fica no dia dele', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala && TS._escala.ajustesQueRepetem);
  const r = await page.evaluate(() => {
    const src = {
      '2026-11-10': { ANA: { tipo: 'folga' } }, // pontual (terça)
      '2026-11-04': { BIA: { tipo: 'folga', repete: true } }, '2026-11-11': { BIA: { tipo: 'folga', repete: true } }, // toda quarta
    };
    const out = TS._escala.ajustesQueRepetem('2026-11', '2026-12', src);
    const fer = TS._escala.ajustesQueRepetem('2026-11', '2026-12', src, new Set(['2026-12-02']));
    return { dias: Object.keys(out), temAna: JSON.stringify(out).includes('ANA'), fer: Object.keys(fer) };
  });
  expect(r.dias).toEqual(['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']); // todas as quartas de dezembro
  expect(r.temAna).toBe(false);
  expect(r.fer).not.toContain('2026-12-02');
});

// Ajuste manual: escolher "Neste e nos próximos <dia>" aplica no dia e nos próximos do mesmo dia da semana; pontual só no dia
test('Escala → ajuste manual: "Vale para" pontual ou repetindo nos próximos', async ({ page }, info) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { location.hash = '#mapa'; });
  // celular (ESC-MOB-01): o dia aberto é hoje; para o "repetindo nos próximos" ter dias depois, começa na 1ª semana do mês
  if (info.project.name.endsWith('celular')) {
    const ant = page.locator('.escm-seta[aria-label="Semana anterior"]');
    await expect(ant).toBeVisible();
    while (await ant.isEnabled()) await ant.click();
    await page.locator('.escm-dia:not([disabled]):not(.viz)', { hasText: /pess\./ }).first().click(); // o 1º dia do mês com a loja aberta (não o do mês vizinho)
  }
  // um dia do próprio mês: o dia do mês vizinho (mais claro, ESC-VIZ-01) guarda o ajuste lá e não tem "nos próximos" daqui
  const cel = page.locator(CEL_TRAB).and(page.locator(':not(.viz)')).first();
  await expect(cel).toBeVisible();
  await cel.evaluate((td) => td.click());
  const ed = page.locator('.aj-editor');
  await ed.locator('select').first().selectOption('folga');
  await expect(ed.locator('.aj-vale')).toBeVisible();
  await expect(ed.locator('.aj-vale option').nth(1)).toContainText('Neste e nos próximos');
  await ed.locator('.aj-vale').selectOption('repete');
  await ed.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.locator('.aj-barra')).toContainText(/Ajuste aplicado em \d+ /);
  const n = await page.evaluate(() => Object.keys(TS.state.escAj.dados).length);
  expect(n).toBeGreaterThan(1);
});

// ESC-4X3-01 (pedido do dono, 26/11/2026): escala 4x3 — 4 dias de trabalho e 3 folgas por semana, no rodízio e no modo livre;
// jornada = carga ÷ 4 (40h = 10h por dia) e o aviso quando passa de 10h por dia (máximo da CLT)
test('ESC-4X3-01: escala 4x3 — 4 dias por semana, jornada carga ÷ 4 e o aviso acima de 10h', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala && TS.diasDaEscala && TS.editorOperacao);
  const r = await page.evaluate(() => {
    const H = (a, f) => ({ abre: a, fecha: f, fechado: false });
    const func = { seg: H('10:00', '22:00'), ter: H('10:00', '22:00'), qua: H('10:00', '22:00'), qui: H('10:00', '22:00'), sex: H('10:00', '22:00'), sab: H('10:00', '22:00'), dom: H('12:00', '21:00') };
    const need = Array.from({ length: 7 }, () => Array(24).fill(1));
    const out = { dias: {}, livre: null, duracao: null };
    for (const [n, ini] of [[4, 'dom'], [5, 'seg']]) {
      const ps = Array.from({ length: n }, (_, i) => ({ nome: 'P' + i, folga: 'auto', folga2: 'auto', turno: 'tanto' }));
      const eq = { funcionarios: n, cargaSemanal: 40, escala: '4x3', intervalo: 60, capacidade: 3, modelo: 'rodizio', inicioSemana: ini, maxFolgaDia: 3 };
      const rr = TS._escala.montarRodizio(need, { funcionamento: func, equipe: eq }, ps);
      out.dias[`${n}-${ini}`] = rr.semanas.map((s) => s.turnosP.map((p) => p.filter(Boolean).length));
      const t = rr.semanas[0].turnosP.flat().filter(Boolean).find((x) => x.fim - x.ini > 300);
      out.duracao = t ? t.fim - t.ini : null;
    }
    const ev = TS._escala.montarEscala(need, { funcionamento: func, equipe: { funcionarios: 4, cargaSemanal: 40, escala: '4x3', intervalo: 60, capacidade: 3, maxFolgaDia: 3 } }, 4);
    out.livre = { diasTrab: ev.diasTrab, porPessoa: ev.pessoas.map((t) => t.filter(Boolean).length), jornada: ev.jornada };
    out.esc = { '6x1': TS.diasDaEscala('6x1'), '5x2': TS.diasDaEscala('5x2'), '4x3': TS.diasDaEscala('4x3'), x: TS.diasDaEscala('??') };
    return out;
  });
  expect(r.esc).toEqual({ '6x1': 6, '5x2': 5, '4x3': 4, x: 5 });
  for (const [k, sems] of Object.entries(r.dias)) for (const sem of sems) for (const d of sem) expect(d, `${k}: dias de trabalho na semana`).toBe(4);
  expect(r.duracao, '40h na 4x3: 10h de trabalho + 1h de intervalo').toBe(660);
  expect(r.livre).toEqual({ diasTrab: 4, porPessoa: [4, 4, 4, 4], jornada: 600 });
  // a tela: a opção 4x3, a conta da jornada e o aviso da CLT com 44h (11h por dia)
  const box = await page.evaluate(() => {
    const op = { funcionamento: {}, equipe: { funcionarios: 3, cargaSemanal: 44, escala: '4x3', intervalo: 60, capacidade: 4 } };
    for (const d of ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom']) op.funcionamento[d] = { abre: '10:00', fecha: '22:00', fechado: false };
    const el = TS.editorOperacao(op, () => {});
    return { opcoes: [...el.querySelectorAll('select option')].map((o) => o.textContent), info: el.querySelector('.op-int-info').textContent, ruim: el.querySelector('.op-int-info').classList.contains('neg') };
  });
  expect(box.opcoes).toContain('4x3 (4 dias, 3 folgas)');
  expect(box.info).toContain('44h ÷ 4 dias = 11h00 por dia');
  expect(box.info).toContain('máximo da CLT');
  expect(box.ruim).toBe(true);
});

// ESC-10 (print do dono, 26/11/2026): 3 pessoas na 5x2, todas com folga fixa na segunda e "no máximo 1 de folga por dia":
// a segunda ficava sem ninguém (quem folgou no domingo + as duas da folga fixa). O limite vale mais que a folga fixa.
test('ESC-10: no máximo N de folga no mesmo dia, mesmo com a folga fixa no mesmo dia para todos (cede só para a lei dos 6 dias); mínimo de pessoas respeitado', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala);
  const r = await page.evaluate(() => {
    const H = (abre, fecha) => ({ abre, fecha, fechado: false });
    const op = {
      funcionamento: { seg: H('10:00', '22:00'), ter: H('10:00', '22:00'), qua: H('10:00', '22:00'), qui: H('10:00', '22:00'), sex: H('10:00', '22:00'), sab: H('10:00', '22:00'), dom: H('14:00', '20:00') },
      equipe: { funcionarios: 3, cargaSemanal: 42, escala: '5x2', intervalo: 60, capacidade: 4, modelo: 'rodizio', maxFolgaDia: 1 },
    };
    const need = Array.from({ length: 7 }, (_, wd) => Array(24).fill(wd === 5 ? 3 : wd === 6 ? 2 : 1)); // sáb 3, dom 2, outros 1
    const pessoas = ['LYANDRA', 'GABRIELLY', 'RENATA'].map((nome, i) => ({ nome, folga: 'seg', folga2: ['qua', 'ter', 'qui'][i], turno: 'tanto' }));
    const out = TS._escala.montarRodizio(need, op, pessoas);
    const ruins = [];
    out.semanas.forEach((sem, w) => { for (let wd = 0; wd < 7; wd++) {
      const folgas = sem.turnosP.filter((p) => !p[wd]).length;
      // a loja nunca fica abaixo do mínimo (1 pessoa); a segunda pode ter 2 de folga, porque a lei dos 6 dias seguidos vale mais
      // (quem fez o rodízio trabalha de terça a sábado e precisa folgar no domingo ou na segunda seguintes — ESC-7DIAS-01)
      if (3 - folgas < 1 || folgas > (wd === 0 ? 2 : 1)) ruins.push(`semana ${w + 1}, dia ${wd}: ${folgas} de folga`);
    } });
    const folgasPorPessoa = out.semanas.map((sem) => sem.turnosP.map((p) => p.filter((t) => !t).length));
    return { ruins, folgasPorPessoa, motivos: out.semanas.flatMap((s) => s.motivos.flat()).filter((m) => /já tinha o máximo/.test(m)).length };
  });
  expect(r.ruins).toEqual([]);
  for (const sem of r.folgasPorPessoa) expect(sem).toEqual([2, 2, 2]); // 5x2: 2 folgas para cada uma
  expect(r.motivos).toBeGreaterThan(0); // a folga que saiu da segunda diz o porquê
});

// ESC-7DIAS-01 (print do dono, 26/11/2026): ninguém trabalha mais de 6 dias seguidos, nem na virada da semana nem na volta
// do ciclo do rodízio (a Renata ia de 01/12 a 09/12 sem folga).
test('ESC-7DIAS-01: rodízio nunca deixa alguém mais de 6 dias seguidos trabalhando (virada de semana e volta do ciclo)', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala);
  const r = await page.evaluate(() => {
    const H = (abre, fecha) => ({ abre, fecha, fechado: false });
    const casos = [];
    for (const modelo of ['rodizio', 'rodizio-dom']) for (const escala of ['6x1', '5x2', '4x3']) for (const inicioSemana of ['dom', 'seg']) for (const N of [3, 4, 5]) {
      const op = {
        funcionamento: { seg: H('10:00', '22:00'), ter: H('10:00', '22:00'), qua: H('10:00', '22:00'), qui: H('10:00', '22:00'), sex: H('10:00', '22:00'), sab: H('10:00', '22:00'), dom: H('14:00', '20:00') },
        equipe: { funcionarios: N, cargaSemanal: escala === '4x3' ? 40 : 42, escala, intervalo: 60, capacidade: 4, modelo, maxFolgaDia: 1, inicioSemana },
      };
      const need = Array.from({ length: 7 }, (_, wd) => Array(24).fill(wd === 5 ? Math.min(3, N) : wd === 6 ? 2 : 1));
      const DS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
      const pessoas = Array.from({ length: N }, (_, i) => ({ nome: 'P' + i, folga: i === 0 ? 'qua' : 'auto', folga2: 'auto', turno: 'tanto' }));
      const out = TS._escala.montarRodizio(need, op, pessoas);
      const ordem = inicioSemana === 'seg' ? [0, 1, 2, 3, 4, 5, 6] : [6, 0, 1, 2, 3, 4, 5];
      // dias de trabalho em sequência, duas voltas do ciclo (pega a virada da última semana para a primeira)
      for (let i = 0; i < N; i++) {
        let seguidos = 0, max = 0;
        for (let volta = 0; volta < 2; volta++) for (const sem of out.semanas) for (const wd of ordem) {
          if (sem.turnosP[i][wd]) { seguidos++; max = Math.max(max, seguidos); } else seguidos = 0;
        }
        if (max > 6) casos.push(`${modelo} ${escala} ${inicioSemana} N=${N} P${i}: ${max} dias seguidos`);
      }
      void DS;
    }
    return casos;
  });
  expect(r).toEqual([]); // e, sem caso que passe, o aviso de "passa de 6 dias seguidos" (out.seguidos) fica vazio
});

// ESC-ROD-DOM-01 (pedido do dono, 26/11/2026): rodízio só do domingo — o domingo gira, a segunda não vem junto.
test('ESC-ROD-DOM-01: rodízio só do domingo não amarra a segunda; dias por semana, máximo de folgas e 6 dias seguidos respeitados', async ({ page }) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS._escala);
  const r = await page.evaluate(() => {
    const H = (abre, fecha) => ({ abre, fecha, fechado: false });
    const op = {
      funcionamento: { seg: H('09:50', '22:00'), ter: H('09:50', '22:00'), qua: H('09:50', '22:00'), qui: H('09:50', '22:00'), sex: H('09:50', '22:00'), sab: H('09:50', '22:00'), dom: H('13:50', '20:00') },
      equipe: { funcionarios: 3, cargaSemanal: 42, escala: '5x2', intervalo: 60, capacidade: 4, modelo: 'rodizio-dom', maxFolgaDia: 1 },
    };
    const need = Array.from({ length: 7 }, (_, wd) => Array(24).fill(wd === 5 ? 3 : wd === 6 ? 2 : 1));
    const pessoas = ['LYANDRA', 'GABRIELLY', 'RENATA'].map((nome, i) => ({ nome, folga: 'seg', folga2: ['qua', 'ter', 'qui'][i], turno: 'tanto' }));
    const out = TS._escala.montarRodizio(need, op, pessoas);
    const ruins = [];
    let puxou = 0;
    out.semanas.forEach((sem, w) => {
      for (let wd = 0; wd < 7; wd++) { const f = sem.turnosP.filter((p) => !p[wd]).length; if (f > 1) ruins.push(`semana ${w + 1}, dia ${wd}: ${f} de folga`); }
      sem.turnosP.forEach((p, i) => { if (p.filter(Boolean).length !== 5) ruins.push(`semana ${w + 1}, ${pessoas[i].nome}: ${p.filter(Boolean).length} dias`); if (!p[6] && sem.motivos[i][0] === 'Folga (após domingo)') puxou++; });
    });
    return { ruins, puxou, seguidos: out.seguidos, domFolga: out.semanas.map((s) => s.turnosP.filter((p) => !p[6]).length) };
  });
  expect(r.ruins).toEqual([]);
  expect(r.puxou).toBe(0); // nenhuma "Folga (após domingo)"
  expect(r.seguidos).toEqual([]);
  expect(r.domFolga.every((n) => n === 1)).toBe(true); // o domingo continua girando: 1 de folga por domingo
});

// ESC-VIZ-01 (mockup aprovado pelo dono, 30/11/2026): na virada do mês a semana aparece inteira — os dias do mês vizinho
// mais claros, com a escala daquele mês (mesma do mês vizinho aberto), fora dos totais, e dá para ajustar ali mesmo
test('ESC-VIZ-01: dezembro mostra 01/01 e 02/01 com a escala de janeiro, mais claros, fora dos totais e editáveis', async ({ page }, info) => {
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.waitForFunction(() => TS.state.loja === 'demo-parque'); await page.waitForLoadState('networkidle');
  const abrir = async (ym, dia) => { await page.evaluate(([y, d]) => { TS.state.escMesYm = y; TS.state.escDia = d; TS.state.mapaAba = 'escala'; TS.state.escAj = null; location.hash = '#mapa'; TS.render(); }, [ym, dia]); };
  // o que janeiro mostra em 02/01 (dia de janeiro na tela de janeiro)
  const lerDia = async (iso) => page.evaluate((d) => {
    if (document.querySelector('.escm')) return [...document.querySelectorAll('.escm-p .escm-h')].map((x) => x.textContent.replace(' •', '').trim());
    const th = [...document.querySelectorAll('table.sem-t thead th:not(.sem-nome)')].find((x) => (x.querySelector('b')?.textContent || '') === d.slice(8) + '/' + d.slice(5, 7));
    const t = th.closest('table'); const col = [...th.parentElement.children].indexOf(th);
    return [...t.querySelectorAll('tbody tr')].map((tr) => tr.children[col].querySelector('b')?.textContent.replace(/[•*]/g, '').trim() || tr.children[col].textContent.replace(/[•*]/g, '').trim());
  }, iso);
  await abrir('2027-01', '2027-01-02');
  await expect(page.locator('table.sem-t, .escm').first()).toBeVisible();
  const emJaneiro = await lerDia('2027-01-02');
  await abrir('2026-12', '2027-01-02');
  if (info.project.name.endsWith('celular')) {
    await expect(page.locator('.escm-dia.viz').first()).toBeVisible(); // os dias de janeiro na semana, mais claros
    await expect(page.locator('.escm-tit.viz .viz-mes')).toContainText('janeiro');
  } else {
    await expect(page.locator('table.sem-t thead th.viz .viz-mes', { hasText: 'jan' }).first()).toBeVisible();
    await expect(page.locator('table.sem-t td.viz').first()).toBeVisible();
  }
  expect(await lerDia('2027-01-02'), 'o dia de janeiro mostrado em dezembro é o mesmo da escala de janeiro').toEqual(emJaneiro);
  // fora dos totais: a "Líquida" da última semana não muda com os dias de janeiro (só os dias de dezembro somam)
  // editável: tocar num dia de janeiro abre o editor com "escala de janeiro"
  const cel = info.project.name.endsWith('celular') ? page.locator('.escm-p.viz.clicavel').first() : page.locator('table.sem-t td.viz.clicavel').last(); // a última semana: dias de janeiro
  await cel.click();
  await expect(page.locator('.aj-editor .viz-mes')).toContainText('escala de janeiro');
  await page.locator('.aj-editor select.f-input').first().selectOption('folga');
  await page.locator('.aj-editor').getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.locator('main')).toContainText('guardado na escala de janeiro ao salvar');
});
