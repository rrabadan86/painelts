const { test, expect, relogioNov2026 } = require('./_base');
// ESC-25: Movimento e escala → Escala do mês → "⎙ Exportar PDF" monta a página de impressão (#impressao) com o cabeçalho,
// a tabela do mês, a legenda inteira, os feriados do mês e as assinaturas, e chama a janela de impressão do navegador
// (que é onde a pessoa salva em PDF). Na apresentação: window.print é trocado por um contador para o teste não travar.

test('ESC-25: Exportar PDF da escala monta a página de impressão e abre a janela de imprimir', async ({ page }) => {
  await page.addInitScript(() => {
    window.__impressoes = [];
    window.print = () => {
      const el = document.getElementById('impressao');
      window.__impressoes.push({ temPagina: !!el, classe: document.body.classList.contains('imprimindo-doc'), texto: el ? el.innerText : '',
        linhas: el ? el.querySelectorAll('table.sem-t.pdf tbody tr').length : 0, ass: el ? el.querySelectorAll('.imp-ass > div').length : 0 });
    };
  });
  await relogioNov2026(page);
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { TS.pdfComoArquivo = () => false; }); // aqui a impressão do computador (o arquivo do celular é o PDF-ARQ-01)
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.evaluate(() => { TS.state.escMesYm = '2026-11'; TS.state.mapaAba = 'escala'; location.hash = '#mapa'; });
  const botao = page.getByRole('button', { name: /Exportar PDF/ });
  await expect(botao).toBeVisible();
  await botao.click();
  await page.waitForFunction(() => window.__impressoes.length === 1);
  const imp = await page.evaluate(() => window.__impressoes[0]);
  expect(imp.temPagina, 'a página de impressão existe quando a janela abre').toBe(true);
  expect(imp.classe, 'o corpo entra no modo de impressão de documento').toBe(true);
  expect(imp.texto).toContain('Escala de trabalho');
  expect(imp.texto).toContain('Novembro de 2026');
  expect(imp.texto).toMatch(/Escala (5x2|6x1|4x3)/);
  expect(imp.texto).toContain('Feriados: 02/11 Finados'); // feriados do mês no rodapé
  expect(imp.texto).toContain('Responsável pela loja');
  expect(imp.texto).toContain('Ciente da equipe');
  expect(imp.texto).toMatch(/Emitido em \d\d\/\d\d\/\d{4}/);
  expect(imp.texto).not.toMatch(/undefined|null|NaN/);
  expect(imp.linhas, 'uma linha por pessoa na tabela do PDF (também no celular, que na tela mostra por dia)').toBeGreaterThan(0);
  expect(imp.ass).toBe(2);
  // depois de imprimir, a página de impressão some e o painel volta ao normal
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('#impressao')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.classList.contains('imprimindo-doc'))).toBe(false);
  // exportar de novo não duplica a página
  await botao.click();
  await page.waitForFunction(() => window.__impressoes.length === 2);
  await expect(page.locator('#impressao')).toHaveCount(1);
});

// BANCO-10 (parte do PDF da escala): o feriado trabalhado sai marcado "→ banco (B)" ou "→ pagar (P)", a folga pelo banco
// sai "Folga (banco)" e o resumo do mês traz o saldo do banco de cada pessoa (coluna "Saldo do banco").
test('BANCO-10: PDF da escala com o feriado → banco/pagar, a folga pelo banco e o saldo de cada pessoa', async ({ page }) => {
  await page.addInitScript(() => {
    window.__impressoes = [];
    window.print = () => { const el = document.getElementById('impressao'); window.__impressoes.push(el ? { texto: el.innerText, saldo: el.querySelectorAll('td.bh-saldo').length } : null); };
  });
  await relogioNov2026(page);
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  await page.evaluate(() => { TS.pdfComoArquivo = () => false; }); // aqui a impressão do computador (o arquivo do celular é o PDF-ARQ-01)
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.waitForFunction(() => TS.state.loja === 'demo-parque' && (TS.db.metas || []).some((m) => m.id === 'demo-parque'));
  // uma folga pelo banco salva em 10/11 para a Renata (a Gabi está de férias nesse dia) (só na memória da apresentação)
  await page.evaluate(() => {
    const c = TS.db.metas.find((m) => m.id === 'demo-parque');
    c.escalaAjustes = { ...(c.escalaAjustes || {}), '2026-11': { ...((c.escalaAjustes || {})['2026-11'] || {}), '2026-11-10': { RENATA: { tipo: 'folga', banco: true } } } };
    TS.state.escAj = null; TS.state.escMesYm = '2026-11'; TS.state.mapaAba = 'escala'; location.hash = '#mapa'; TS.render();
  });
  await page.getByRole('button', { name: /Exportar PDF/ }).click();
  await page.waitForFunction(() => window.__impressoes.length === 1);
  const imp = await page.evaluate(() => window.__impressoes[0]);
  expect(imp).not.toBeNull();
  expect(imp.texto).toContain('Folga (banco)');
  expect(imp.texto).toMatch(/feriado → (banco \(B\)|pagar \(P\))/); // 02/11 Finados trabalhado
  expect(imp.texto).toContain('Saldo do banco');
  expect(imp.saldo, 'uma célula de saldo por pessoa no resumo').toBeGreaterThanOrEqual(4);
  expect(imp.texto).not.toMatch(/undefined|null|NaN/);
});

// PDF-ARQ-01 (iPhone do dono, 11/12/2026): no celular o "Exportar PDF" gera o arquivo PDF (a impressão do navegador não abre no
// iPhone) e mostra "PDF pronto" com "Abrir o PDF"; no computador continua a impressão.
test('PDF-ARQ-01: no celular o Exportar PDF da escala gera o arquivo e mostra "Abrir o PDF"', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('celular'), 'só no celular');
  await page.addInitScript(() => { window.__impressoes = 0; window.print = () => { window.__impressoes++; }; });
  await relogioNov2026(page);
  await page.goto('/apresentacao'); await page.waitForFunction(() => window.TS && TS.db);
  expect(await page.evaluate(() => TS.pdfComoArquivo())).toBe(true);
  await page.selectOption('#lojaSel', 'demo-parque');
  await page.evaluate(() => {
    TS.state.escMesYm = '2026-11'; TS.state.mapaAba = 'escala'; location.hash = '#mapa';
    const o = TS.entregarPdf; TS.entregarPdf = (blob, nome) => { window.__pdf = { nome, tam: blob.size, tipo: blob.type }; blob.slice(0, 5).text().then((t) => { window.__pdf.ini = t; }); o(blob, nome); };
  });
  const botao = page.locator('[data-esc=pdf]');
  await expect(botao).toHaveText('Exportar PDF');
  await botao.tap();
  await expect(page.locator('.pdf-pronto [data-pdf=abrir]')).toBeVisible({ timeout: 30000 });
  await page.waitForFunction(() => window.__pdf && window.__pdf.ini);
  const pdf = await page.evaluate(() => window.__pdf);
  expect(pdf.ini).toBe('%PDF-');
  expect(pdf.tipo).toBe('application/pdf');
  expect(pdf.tam).toBeGreaterThan(20000);
  expect(pdf.nome).toMatch(/^escala-2026-11-[a-z0-9-]+\.pdf$/);
  expect(await page.evaluate(() => window.__impressoes)).toBe(0); // não chamou a impressão
  await expect(page.locator('#impressao')).toHaveCount(0); // nada sobrou na página
  await expect(botao).toBeEnabled();
  await expect(botao).toHaveText('Exportar PDF');
  await page.locator('.pdf-pronto').getByRole('button', { name: 'Fechar' }).tap();
  await expect(page.locator('.pdf-pronto')).toHaveCount(0);
});
