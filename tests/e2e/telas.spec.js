// Abre todas as telas da apresentação e procura problemas que já apareceram antes:
// erro de JavaScript, "null"/"undefined"/"NaN" na tela, aviso de erro, página mais larga que a tela (celular)
// e (LARG-01) tabela, grade ou cartão que rola para o lado dentro da tela
const { test, expect } = require('./_base');

const TELAS = ['inicio', 'resumo', 'comparativos', 'promocao', 'cupons', 'conferencia', 'hoje', 'clilista', 'clientes', 'campanhas', 'espera', 'premios', 'comissionamento', 'mapa',
  'rentab', 'precos', 'kits', 'site', 'estoque', 'validade', 'pedido', 'notas', 'nfsaida', 'creditos', 'orcamento', 'checklist', 'inventario', 'catalogo', 'dre', 'config'];

/** carrega a apresentação uma vez por página do navegador */
async function abrirApresentacao(page) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && document.querySelector('#tabs a'), null, { timeout: 60000 });
}
async function irPara(page, tela) {
  await page.evaluate((t) => { location.hash = '#' + t; }, tela);
  // a tela terminou de desenhar: sem "carregando" e com o título
  await page.waitForFunction(() => !document.querySelector('main .loading .spinner') && document.querySelector('main h1, main .page-title, main .card'), null, { timeout: 30000 });
  await page.waitForTimeout(400);
}
// LARG-01: nada rola para o lado dentro da tela (tabela, grade, cartão), no computador e no celular.
// Só as faixas de abas e o submenu rolam de propósito. As exceções abaixo já existiam em 23/11/2026 e estão
// nos Achados da matriz para corrigir; se uma delas deixar de rolar, o teste pede para tirá-la daqui.
const ROLA_CONHECIDO = {
  computador: { dre: ['dre-t'] }, // a 1100 px (a regra vale de 1100 a 1400 px)
  celular: {},
};
function quemRolaDeLado() {
  const out = [];
  for (const e of document.querySelectorAll('main *')) {
    if (!e.getClientRects().length || e.closest('canvas, svg, .chart-box, .seg, .submenu')) continue;
    const cs = getComputedStyle(e);
    if (!['auto', 'scroll', 'hidden'].includes(cs.overflowX) || cs.textOverflow === 'ellipsis' || e.clientWidth < 40) continue;
    // bloco que a pessoa rola (auto/scroll): qualquer sobra. Bloco que só corta (hidden, ex.: o cartão): sobra de até 16 px é
    // a letra mais larga do servidor de testes do GitHub cortando a borda de um texto, não algo escondido para rolar
    if (e.scrollWidth <= e.clientWidth + (cs.overflowX === 'hidden' ? 16 : 2)) continue;
    const tb = e.querySelector('table');
    const chave = tb ? [...tb.classList].find((c) => c !== 't' && c !== 't-mob') || 't' : [...e.classList][0] || e.tagName.toLowerCase();
    out.push({ chave, px: e.scrollWidth - e.clientWidth });
  }
  return out;
}
const TEXTO_RUIM = /(^|[\s>(\d])(null|undefined|NaN|\[object Object\])(?=$|[\s<).,])/m;

for (const tela of TELAS) {
  test(`tela ${tela}`, async ({ page }, info) => {
    const erros = [];
    page.on('pageerror', (e) => erros.push('JS: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/i.test(m.text())) erros.push('console: ' + m.text()); });
    await abrirApresentacao(page);
    await irPara(page, tela);
    const main = page.locator('main');
    const texto = await main.innerText();
    expect(texto, 'texto quebrado na tela').not.toMatch(TEXTO_RUIM);
    // avisos vermelhos de falha (os vermelhos de negócio, como "a promoção não se pagou", são normais)
    const avisosErro = (await page.locator('main .notice.err').allInnerTexts()).filter((t) => /falha|erro|failed|não foi possível|sem permissão/i.test(t));
    expect(avisosErro, 'aviso de falha na tela').toEqual([]);
    const rolam = await page.evaluate(quemRolaDeLado);
    if (info.project.name.endsWith('computador')) { // a regra vale de 1100 a 1400 px: mede também na menor
      await page.setViewportSize({ width: 1100, height: 900 }); await page.waitForTimeout(400);
      for (const r of await page.evaluate(quemRolaDeLado)) if (!rolam.some((x) => x.chave === r.chave)) rolam.push(r);
    }
    const conhecidos = (ROLA_CONHECIDO[info.project.name] || {})[tela] || [];
    const novos = rolam.filter((r) => !conhecidos.includes(r.chave)).map((r) => `${r.chave} (+${r.px}px)`);
    expect(novos, 'LARG-01: algo rola para o lado dentro da tela (junte informações na mesma célula ou vire cartão)').toEqual([]);
    const corrigidos = conhecidos.filter((c) => !rolam.some((r) => r.chave === c));
    expect(corrigidos, 'LARG-01: não rola mais de lado — tire de ROLA_CONHECIDO e do Achado da matriz').toEqual([]);
    if (info.project.name.endsWith('celular')) {
      const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(sobra, 'página mais larga que a tela do celular').toBeLessThanOrEqual(1);
      // nada pode sair do cartão (tabela que vira cartão no celular): data, caixa de escolha ou texto comprido empurrando a coluna
      const vazam = await page.evaluate(() => {
        const out = [];
        for (const tr of document.querySelectorAll('main .t.t-mob > tbody > tr')) {
          tr.style.contentVisibility = 'visible';
          const lim = tr.getBoundingClientRect().right + 1;
          for (const e of tr.querySelectorAll('*')) {
            if (!e.getClientRects().length || e.closest('canvas, svg, .chart-box')) continue;
            const r = e.getBoundingClientRect();
            if (r.width > 3 && r.right > lim) { out.push(`${(e.textContent || e.tagName).trim().slice(0, 40)} (+${Math.round(r.right - lim)}px)`); break; }
          }
          if (out.length >= 3) break;
        }
        return out;
      });
      expect(vazam, 'algo sai do cartão no celular').toEqual([]);
      // LMOB-07: título ou rótulo espremido numa coluna estreita (uma palavra por linha), como o
      // "Movimento médio por hora" ao lado das abas. Corrija com quebra para a linha de baixo, nunca com fonte menor.
      const espremidos = await page.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll('#content *')) {
          if (!el.getClientRects().length || el.closest('table, svg, canvas, .lmob-it, .heroi-barra, details:not([open]), .aj-camada')) continue;
          const txt = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim();
          const pal = txt.split(/\s+/).filter(Boolean).length;
          if (pal < 3) continue;
          const r = el.getBoundingClientRect();
          if (r.width >= 120) continue; // a fonte do GitHub é mais larga: abaixo de 120 px é coluna espremida de verdade
          const rg = document.createRange(); const tops = new Set();
          for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) { rg.selectNodeContents(n); for (const q of rg.getClientRects()) if (q.width > 1) tops.add(Math.round(q.top / 4)); }
          if (tops.size >= 3 && tops.size >= pal * 0.6) out.push(`${txt.slice(0, 50)} (${Math.round(r.width)}px, ${tops.size} linhas)`);
          if (out.length >= 5) break;
        }
        return out;
      });
      expect(espremidos, 'LMOB-07: texto espremido no celular (uma palavra por linha)').toEqual([]);
    }
    expect(erros, 'erros no navegador').toEqual([]);
  });
}

test('menu: cada grupo abre e o submenu marca a tela', async ({ page }, info) => {
  await abrirApresentacao(page);
  if (info.project.name.endsWith('celular')) {
    // NAV-MOB-01: no celular o menu é a barra de baixo (as pílulas do topo saem)
    await expect(page.locator('#tabs')).toBeHidden();
    const itens = page.locator('#barraMob a.bmob-it');
    const n = await itens.count();
    expect(n).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < n; i++) { await itens.nth(i).click(); await expect(itens.nth(i)).toHaveClass(/\bon\b/); }
    return;
  }
  const grupos = await page.locator('#tabs > a[data-grupo]').count();
  expect(grupos).toBeGreaterThanOrEqual(6);
  for (let i = 0; i < grupos; i++) {
    const a = page.locator('#tabs > a[data-grupo]').nth(i);
    await a.click();
    await expect(a).toHaveClass(/active/);
  }
});
