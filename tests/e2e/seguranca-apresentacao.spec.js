// SEG-15: na tela da apresentação, toda gravação é barrada no próprio navegador (core.js troca o fetch): POST/PUT/DELETE
// para /api/... nunca sai para o servidor e volta 403 com o aviso; leitura vai para /api/demo/... (dados fictícios).
const { test, expect } = require('./_base');

test('SEG-15: na apresentação, gravação não sai do navegador e leitura vai para os dados fictícios', async ({ page }) => {
  const saiu = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (/^\/api\//.test(u.pathname) && !/^\/api\/demo\//.test(u.pathname)) saiu.push(`${r.method()} ${u.pathname}`);
  });
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.demo && TS.db);
  const r = await page.evaluate(async () => {
    const out = [];
    for (const [m, url] of [['POST', '/api/estoque/cfg?loja=x'], ['PUT', '/api/pedido/acesso?loja=x'], ['DELETE', '/api/orcamentos/abc?loja=x'], ['POST', '/api/admin/usuarios'], ['PATCH', '/api/ia/chave']]) {
      const res = await fetch(url, { method: m, headers: { 'X-Painel': '1', 'Content-Type': 'application/json' }, body: m === 'DELETE' ? undefined : '{}' });
      out.push({ m, url, status: res.status, erro: (await res.json()).erro });
    }
    const leit = await fetch('/api/versao');
    out.push({ m: 'GET', url: '/api/versao', status: leit.status });
    return { out, aviso: TS.DEMO_AVISO };
  });
  for (const x of r.out.filter((y) => y.m !== 'GET')) {
    expect(x.status, `${x.m} ${x.url}`).toBe(403);
    expect(x.erro).toBe(r.aviso);
  }
  expect(r.out.find((y) => y.m === 'GET').status).toBeLessThan(500);
  expect(saiu, 'pedido que saiu do navegador para o painel de verdade (gravação ou leitura fora de /api/demo)').toEqual([]);
});
