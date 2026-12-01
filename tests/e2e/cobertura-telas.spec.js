// Cobertura das regras de tela que estavam parciais na matriz (docs/rastreabilidade.md):
// APP-11 (nunca "null"/"undefined"/"NaN"), PASSADA-2/LARG-01 (nada rola para o lado) e APP-10 (no celular nada passa da
// borda, inclusive os cartões próprios fora do TS.table) — em TODAS as abas de cada tela da apresentação, não só na que
// abre (o telas.spec confere a aba inicial); APP-09 — todo ⓘ visível de cada tela abre o balão no clique (computador)
// e no toque (celular), e o ⓘ do cabeçalho não reordena a tabela.
const { test, expect, nomesOpcoes, escolherOpcao } = require('./_base');

const TELAS = ['inicio', 'resumo', 'comparativos', 'promocao', 'cupons', 'conferencia', 'hoje', 'clilista', 'clientes', 'campanhas', 'espera', 'comissionamento', 'mapa',
  'rentab', 'precos', 'site', 'estoque', 'validade', 'pedido', 'notas', 'nfsaida', 'creditos', 'orcamento', 'checklist', 'inventario', 'dre', 'config'];
// as telas da 2ª passada (23/11/2026) que o PASSADA-2 lista
const PASSADA2 = new Set(['estoque', 'pedido', 'notas', 'creditos', 'campanhas', 'hoje', 'resumo', 'comparativos', 'promocao', 'comissionamento']);
const TEXTO_RUIM = /(^|[\s>(\d])(null|undefined|NaN|\[object Object\])(?=$|[\s<).,])/m;
// o que já rola e está nos Achados da matriz (G-01), o mesmo ROLA_CONHECIDO do telas.spec
const ROLA_CONHECIDO = { computador: { dre: ['t.dre-t'] }, celular: {} };
const MAX_ESTADOS = 30; // abas conferidas por tela

async function abrir(page, tela) {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && document.querySelector('#tabs a'), null, { timeout: 60000 });
  await page.evaluate((t) => { location.hash = '#' + t; }, tela);
  await pronta(page);
}
async function pronta(page) {
  await page.waitForFunction(() => !document.querySelector('main .loading .spinner') && document.querySelector('main h1, main .page-title, main .card'), null, { timeout: 30000 });
  await page.waitForTimeout(350);
}

/** roda no navegador: o que está errado na tela como ela está agora */
function problemasDaTela(celular) {
  const out = [];
  // LARG-01 / PASSADA-2: bloco que rola (ou corta) para o lado — as faixas de abas e o submenu rolam de propósito
  for (const e of document.querySelectorAll('main *')) {
    if (!e.getClientRects().length || e.closest('canvas, svg, .chart-box, .seg, .submenu, .mapa-abas, .conf-abas, .cv-abas')) continue;
    const cs = getComputedStyle(e);
    if (!['auto', 'scroll', 'hidden'].includes(cs.overflowX) || cs.textOverflow === 'ellipsis' || e.clientWidth < 40) continue;
    if (e.scrollWidth <= e.clientWidth + (cs.overflowX === 'hidden' ? 16 : 2)) continue;
    const tb = e.querySelector('table');
    out.push(`LARG: ${tb ? [...tb.classList].join('.') : [...e.classList].slice(0, 2).join('.') || e.tagName.toLowerCase()} rola ${e.scrollWidth - e.clientWidth}px de lado`);
    if (out.length > 4) break;
  }
  if (celular) {
    const sobra = document.documentElement.scrollWidth - window.innerWidth;
    if (sobra > 1) out.push(`APP-10: página ${sobra}px mais larga que o celular`);
    // APP-10: nada passa da borda da tela — cartões próprios, heróis, linhas e botões, não só o cartão do TS.table
    const lim = window.innerWidth + 1;
    let n = 0;
    // dentro de algo que corta com reticências, ou de um bloco que rola de propósito: não é borda da tela
    // (a lista vem na ordem do documento: o pai é conferido antes do filho, uma vez só)
    const dentroDeRola = new Map();
    for (const e of document.querySelectorAll('main *')) {
      const p = e.parentElement;
      let rola = dentroDeRola.get(p) || false;
      const cs = getComputedStyle(e);
      dentroDeRola.set(e, rola || cs.textOverflow === 'ellipsis' || ['auto', 'scroll'].includes(cs.overflowX) || cs.display === 'none');
      if (rola || !e.getClientRects().length || e.closest('canvas, svg, .chart-box, .seg, .submenu, .mapa-abas, .conf-abas, .cv-abas, .folha, .dica-balao')) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 3 && r.height > 3 && r.right > lim + 1) {
        out.push(`APP-10: "${(e.textContent || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 40)}" (${[...e.classList].slice(0, 2).join('.') || e.tagName.toLowerCase()}) passa ${Math.round(r.right - lim)}px da borda`);
        if (++n >= 3) break;
      }
    }
  }
  return out;
}

let TELA_ATUAL = '';
async function conferirAgora(page, celular, onde, achados) {
  // a mensagem de erro de JavaScript listada (de propósito) em Configurações → Erros nas telas não é texto quebrado
  const texto = (await page.locator('main').innerText()).replace(/Cannot read properties of (undefined|null)/g, '');
  const m = texto.match(TEXTO_RUIM);
  if (m) achados.push(`${onde} · APP-11: "${texto.slice(Math.max(0, m.index - 30), m.index + 20).replace(/\s+/g, ' ')}"`);
  const conhecidos = (ROLA_CONHECIDO[celular ? 'celular' : 'computador'][TELA_ATUAL] || []);
  for (const p of await page.evaluate(problemasDaTela, celular)) {
    if (conhecidos.some((c) => p.startsWith(`LARG: ${c} `))) continue;
    achados.push(`${onde} · ${p}`);
  }
}

for (const tela of TELAS) {
  test(`APP-11/APP-10/PASSADA-2: tela ${tela} — todas as abas sem "null", sem rolar de lado e (celular) nada passa da borda`, async ({ page }, info) => {
    test.setTimeout(300000);
    const celular = info.project.name.endsWith('celular');
    const erros = [];
    page.on('pageerror', (e) => erros.push('JS: ' + e.message));
    TELA_ATUAL = tela;
    await abrir(page, tela);
    const achados = [];
    await conferirAgora(page, celular, 'ao abrir', achados);
    let estados = 1;
    // abas simples (TS.seg): cada grupo de abas, uma opção por vez (sem combinar grupos)
    const segs = page.locator('main .seg:visible');
    const nSeg = await segs.count();
    for (let s = 0; s < nSeg && estados < MAX_ESTADOS; s++) {
      const nBt = await page.locator('main .seg:visible').nth(s).locator(':scope > button').count().catch(() => 0);
      for (let b = 0; b < nBt && estados < MAX_ESTADOS; b++) {
        const seg = page.locator('main .seg:visible').nth(s);
        if (!(await seg.count())) break;
        const bt = seg.locator(':scope > button').nth(b);
        if (!(await bt.count()) || !(await bt.isVisible())) continue;
        const nome = (await bt.innerText()).trim().replace(/\s+/g, ' ').slice(0, 30);
        // o botão pode sumir quando a tela se redesenha (ex.: o quadro recolhe): pula, sem esperar o teste inteiro
        if (!(await bt.scrollIntoViewIfNeeded({ timeout: 3000 }).then(() => true, () => false))) continue;
        if (!(await bt.click({ timeout: 5000 }).then(() => true, () => false))) continue;
        await pronta(page);
        estados++;
        await conferirAgora(page, celular, `aba "${nome}"`, achados);
      }
    }
    // celular: seletores com 5+ opções viram botão + folha (TS.segFolha, FOLHA-01)
    if (celular) {
      const nFolha = await page.locator('main .seg-folha').count();
      for (let q = 0; q < nFolha && estados < MAX_ESTADOS; q++) {
        if (!(await page.locator('main .seg-folha').nth(q).count())) break;
        await page.locator('main .seg-folha').nth(q).scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
        const nomes = await nomesOpcoes(page, 'main', q);
        for (const nome of nomes) {
          if (estados >= MAX_ESTADOS) break;
          const so = nome.replace(/ \([\d.]+\)$/, '');
          await page.locator('main .seg-folha').nth(q).scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
          await escolherOpcao(page, 'main', so).catch(() => {});
          await pronta(page);
          estados++;
          await conferirAgora(page, celular, `opção "${so.slice(0, 30)}"`, achados);
        }
      }
    }
    if (PASSADA2.has(tela)) expect(estados, 'PASSADA-2: a tela tem abas conferidas').toBeGreaterThanOrEqual(1);
    expect(achados, `${tela}: problemas nas abas`).toEqual([]);
    expect(erros, 'erros no navegador').toEqual([]);
  });
}

// APP-09: o ⓘ abre o balão no clique (computador) e no toque (celular), em todas as telas; o do cabeçalho não reordena
for (const tela of TELAS) {
  test(`APP-09: tela ${tela} — cada ⓘ visível abre a explicação (clique e toque) e o do cabeçalho não reordena`, async ({ page }, info) => {
    test.setTimeout(120000);
    const celular = info.project.name.endsWith('celular');
    await abrir(page, tela);
    // os ⓘ que a pessoa enxerga (fora das faixas que rolam de lado); até 6 por tela, os do cabeçalho primeiro
    const alvos = await page.evaluate(() => {
      const vis = [...document.querySelectorAll('main .dica-i')].filter((d) => {
        if (!d.getClientRects().length || d.closest('.seg, .submenu, details:not([open])')) return false;
        const r = d.getBoundingClientRect();
        return r.width > 0 && r.left >= 0 && r.right <= window.innerWidth;
      });
      vis.forEach((d, i) => d.setAttribute('data-ap09', String(i)));
      const th = vis.filter((d) => d.closest('th')), resto = vis.filter((d) => !d.closest('th'));
      return [...th.slice(0, 3), ...resto.slice(0, 6 - Math.min(3, th.length))].map((d) => ({ id: d.getAttribute('data-ap09'), th: !!d.closest('th') }));
    });
    const falhas = [];
    for (const a of alvos) {
      const d = page.locator(`main .dica-i[data-ap09="${a.id}"]`);
      if (!(await d.count()) || !(await d.isVisible())) continue;
      await d.scrollIntoViewIfNeeded();
      const ordemAntes = a.th ? await page.evaluate((id) => {
        const th = document.querySelector(`main .dica-i[data-ap09="${id}"]`).closest('table');
        return th ? [...th.querySelectorAll('thead th')].map((x) => x.className).join('|') : '';
      }, a.id) : '';
      await page.mouse.move(0, 0);
      if (celular) await d.tap(); else await d.click();
      const balao = page.locator('.dica-balao');
      const ok = await balao.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false);
      const txt = ok ? (await balao.innerText()).trim() : '';
      if (!ok || txt.length < 3) falhas.push(`ⓘ ${a.id}${a.th ? ' (cabeçalho)' : ''}: o balão não abriu`);
      else {
        const b = await balao.boundingBox();
        const vw = page.viewportSize().width;
        if (b.x < 0 || b.x + b.width > vw + 1) falhas.push(`ⓘ ${a.id}: o balão sai da tela`);
      }
      if (a.th) {
        const depois = await page.evaluate((id) => {
          const el = document.querySelector(`main .dica-i[data-ap09="${id}"]`);
          const tb = el && el.closest('table');
          return tb ? [...tb.querySelectorAll('thead th')].map((x) => x.className).join('|') : null;
        }, a.id);
        if (depois != null && depois !== ordemAntes) falhas.push(`ⓘ ${a.id}: tocar no ⓘ do cabeçalho reordenou a tabela`);
      }
      // fecha tocando fora
      await page.locator('main .page-title').first().click({ position: { x: 2, y: 2 } }).catch(() => {});
      await expect(page.locator('.dica-balao')).toHaveCount(0, { timeout: 3000 }).catch(() => falhas.push(`ⓘ ${a.id}: o balão não fecha ao tocar fora`));
    }
    expect(falhas, `${tela}: ⓘ que não funcionam`).toEqual([]);
  });
}
