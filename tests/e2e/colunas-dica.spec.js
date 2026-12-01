// APP-09/COL-DICA-01: toda coluna de tabela tem ⓘ (princípio 4 de visual.md: "explicação em toda coluna"), em todas as
// abas de cada tela da apresentação, no computador. Ficam de fora só as colunas que são uma data (dia da escala, mês do
// Resultado, data de feriado): a própria data já diz o que é.
const { test, expect } = require('./_base');

const TELAS = ['inicio', 'resumo', 'comparativos', 'promocao', 'cupons', 'conferencia', 'hoje', 'clilista', 'clientes', 'campanhas', 'espera', 'comissionamento', 'mapa',
  'rentab', 'precos', 'site', 'estoque', 'validade', 'pedido', 'notas', 'nfsaida', 'creditos', 'orcamento', 'checklist', 'inventario', 'dre', 'config'];
const DATA = /^([a-zç]{3}\s*)?((dom|seg|ter|qua|qui|sex|s[áa]b)\s*\d{2}\/\d{2}|\d{2}\/\d{2}|semana \d|[a-zç]{3}\/\d{2})/i; // dia do mês vizinho vem com o mês antes ("jan Sex 01/01", ESC-VIZ-01)

async function pronta(page) {
  await page.waitForFunction(() => !document.querySelector('main .loading .spinner'), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(350);
}

for (const tela of TELAS) {
  test(`COL-DICA-01: ${tela} — toda coluna tem ⓘ, em todas as abas`, async ({ page }, info) => {
    test.skip(!info.project.name.endsWith('computador'), 'o ⓘ do cabeçalho é o mesmo do rótulo do cartão no celular');
    test.setTimeout(180000);
    await page.goto('/apresentacao');
    await page.waitForFunction(() => window.TS && TS.db && document.querySelector('#tabs a'), null, { timeout: 60000 });
    await page.evaluate((t) => { location.hash = '#' + t; }, tela);
    await pronta(page);
    const faltam = new Set();
    const coleta = async (aba) => {
      const xs = await page.evaluate(() => [...document.querySelectorAll('main table thead th')]
        .filter((th) => th.getClientRects().length && !th.querySelector('.dica-i'))
        .map((th) => th.textContent.replace(/[↕▲▼]/g, '').trim()).filter(Boolean));
      for (const x of xs) if (!DATA.test(x)) faltam.add(`${aba}: "${x}"`);
    };
    await coleta('ao abrir');
    const nSeg = await page.locator('main .seg:visible').count();
    for (let s = 0; s < nSeg; s++) {
      const nBt = await page.locator('main .seg:visible').nth(s).locator(':scope > button').count().catch(() => 0);
      for (let b = 0; b < nBt; b++) {
        const bt = page.locator('main .seg:visible').nth(s).locator(':scope > button').nth(b);
        if (!(await bt.count())) continue;
        const nome = (await bt.innerText().catch(() => '?')).trim().slice(0, 25);
        if (!(await bt.click({ timeout: 4000 }).then(() => true, () => false))) continue;
        await pronta(page);
        await coleta(`aba "${nome}"`);
      }
    }
    expect([...faltam], `${tela}: colunas sem ⓘ (ponha \`title\` na coluna do TS.table ou TS.dica no th)`).toEqual([]);
  });
}
