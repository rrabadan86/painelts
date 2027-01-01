const { test, expect } = require('./_base');

// Segunda rodada de testes (23/12/2026): totais que acompanham a lista, data do orçamento e avisos que faltavam.
const abrir = async (page, hash) => {
  await page.goto('/apresentacao');
  await page.waitForFunction(() => window.TS && TS.db && TS.state.loja && TS.state.loja !== 'todas');
  if (hash) await page.evaluate((h) => { TS.aplicarPreset(__mesComVenda()); location.hash = '#' + h; TS.render(); }, hash);
};

test('CUP-TOT-01: Lista de itens dos Cupons — o total em reais é das linhas mostradas (busca e "só com desconto")', async ({ page }) => {
  await abrir(page);
  await page.evaluate(() => { TS.aplicarPreset(__mesComVenda()); TS.state.cupSoDesc = false; TS.state.cupModo = 'lista'; location.hash = '#cupons'; TS.render(); });
  const total = page.locator('main .table-wrap').last().locator('tfoot tr, .lmob-total');
  const conta = (so) => page.evaluate((s) => {
    const db = TS.db, idx = TS.filtrar(), cli = TS.norm(JSON.stringify(db.clientes || ''));
    // vendedora sem cliente de mesmo nome: a busca também olha o nome do cliente do cupom
    const nome = idx.map((i) => db.D.vendedor[db.vend[i]]).find((v) => v && !cli.includes(TS.norm(v)));
    const m = TS.metricas(s ? idx.filter((i) => TS.norm(db.D.vendedor[db.vend[i]]) === TS.norm(nome)) : idx);
    return { nome, vt: TS.fmt.brl(m.vt).replace(/\s/g, ' '), n: `${TS.fmt.int(m.cupons)} cupom`.slice(0, -1) };
  }, so);
  const txt = async () => (await total.innerText()).replace(/\s/g, ' ');
  const cheio = await conta(false), um = await conta(true);
  await expect.poll(txt).toContain(cheio.vt);
  await page.locator('input[placeholder^="Buscar produto, vendedor"]').fill(um.nome);
  await expect.poll(txt).toContain(um.vt);
  expect(await txt()).toContain(um.n);
  expect(um.vt).not.toBe(cheio.vt);
});

test('REN-TOT-01: Rentabilidade → Produtos — com uma classe ou busca, o total é só do que está na lista', async ({ page }, info) => {
  test.skip(info.project.name === 'celular', 'no celular a lista de produtos não tem linha de total');
  await abrir(page);
  await page.evaluate(() => { TS.aplicarPreset(__mesComVenda()); TS.state.rentAba = 'produtos'; TS.state.estClasse = null; location.hash = '#rentab'; TS.render(); });
  const wrap = page.locator('.table-wrap', { has: page.locator('.est-t-lucro') }).first();
  const total = wrap.locator('tfoot tr, .lmob-total');
  await expect(total).toBeVisible();
  const antes = await total.innerText();
  const nome = (await wrap.locator('tbody tr td:first-child b, tbody tr td:first-child .prod-n, tbody tr td:first-child button, .lmob-nome').first().innerText()).split('\n')[0].trim();
  await page.locator('input[placeholder^="Buscar produto ou grupo"]').fill(nome);
  await expect.poll(() => total.innerText()).not.toBe(antes);
  await expect(total).toContainText(/Total de \d+ produtos?/);
});

test('ORC-DATA-01: o documento do orçamento guarda a data em que foi enviado; rascunho sai com a data de hoje', async ({ page }) => {
  await abrir(page, 'orcamento');
  const r = await page.evaluate(() => ({
    hoje: TS.hojeSP(),
    rascunho: TS.orcEmitidoEm({ situacao: 'rascunho', criadoEm: '2026-01-02T12:00:00Z' }),
    enviado: TS.orcEmitidoEm({ situacao: 'enviado', criadoEm: '2026-01-02T12:00:00Z', historico: [{ sit: 'enviado', em: '2026-01-05T01:30:00Z' }] }),
    mudado: TS.orcEmitidoEm({ situacao: 'enviado', criadoEm: '2026-01-02T12:00:00Z', alteradoEm: '2026-01-09T15:00:00Z', historico: [{ sit: 'enviado', em: '2026-01-05T01:30:00Z' }] }),
    aprovado: TS.orcEmitidoEm({ situacao: 'aprovado', criadoEm: '2026-01-02T12:00:00Z', alteradoEm: '2026-01-20T15:00:00Z', historico: [{ sit: 'enviado', em: '2026-01-05T01:30:00Z' }, { sit: 'aprovado', em: '2026-01-08T12:00:00Z' }] }),
  }));
  expect(r).toEqual({ hoje: r.hoje, rascunho: r.hoje, enviado: '2026-01-04', mudado: '2026-01-09', aprovado: '2026-01-04' }); // 01h30 UTC = 22h30 do dia 4 em Brasília
});

test('OPTOUT-TODAS-01: em "Todas as lojas", quem usa o celular de um cliente que não quer mensagens fica travado na loja que marcou', async ({ page }) => {
  await abrir(page);
  await page.evaluate(() => { TS.state.loja = 'todas'; });
  await page.evaluate(() => { location.hash = '#clientes'; TS.render(); });
  await page.waitForFunction(() => TS.cliApi && TS.cli && TS.cli.contatos && TS.db);
  const r = await page.evaluate(() => {
    const lojas = (TS.db.metas || []).map((m) => m.id), alvo = { cpf: '00000000191', celular: '62911112222' };
    const cad = TS.cli.cad, porCPF = TS.cli.porCPF;
    const de = (lojasOpt) => {
      TS.cli.contatos = { 99999999999: { optout: true, loja: lojas[0], optoutLojas: lojasOpt } };
      TS.cli.porCPF = new Map([['99999999999', { cpf: '99999999999', celular: '62911112222' }]]);
      const ct = TS.cliApi.contatoDe({ ...alvo, lojaId: lojas[1], loja: lojas[1] });
      return !!(ct && ct.optout);
    };
    const out = [de(lojas), de([])];
    TS.cli.cad = cad; TS.cli.porCPF = porCPF;
    return out;
  });
  expect(r).toEqual([true, false]);
});

test('APG-ROY-02: sem os descontos da franquia o A pagar avisa que os royalties estão cheios e tenta de novo depois', async ({ page }) => {
  await page.route('**/resultado/descontos-royalties**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"erro":"x"}' }));
  await abrir(page);
  await page.evaluate(() => { TS.state.dreAba = 'apagar'; location.hash = '#dre'; TS.render(); });
  await expect(page.getByText('Não consegui ler agora os descontos da franquia')).toBeVisible({ timeout: 30000 });
  await page.unroute('**/resultado/descontos-royalties**');
  await page.evaluate(() => TS.render());
  await expect(page.getByText('Não consegui ler agora os descontos da franquia')).toHaveCount(0, { timeout: 30000 });
});

test('IA-LOJA-01: trocar de loja no meio da pergunta interrompe a resposta; nada da loja nova entra na conversa', async ({ page }) => {
  await abrir(page, 'resumo');
  let solta; const segura = new Promise((ok) => { solta = ok; });
  const lojas = [];
  await page.route('**/ia/perguntar', async (r) => { lojas.push(r.request().postDataJSON().loja); await segura; await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Resposta da loja antiga' }] }) }); });
  const antes = await page.evaluate(() => { const l = TS.state.loja; TS.iaAbrir('Quanto vendemos este mês?'); return l; });
  await expect.poll(() => lojas.length).toBe(1);
  await page.evaluate(() => { TS.state.loja = TS.db.metas.map((m) => m.id).find((x) => x !== TS.state.loja) || 'outra'; });
  solta();
  await expect(page.locator('.ia-gaveta')).toContainText('A loja foi trocada no meio da pergunta');
  await expect(page.locator('.ia-gaveta')).not.toContainText('Resposta da loja antiga');
  expect(lojas).toEqual([antes]);
});

test('ORC-LIVRE-01: o orçamento mostra o saldo livre (sem o reservado para outra encomenda); a reserva dele mesmo não vira falta', async ({ page }) => {
  await abrir(page);
  const x = await page.evaluate(async () => {
    const e = await TS.estoqueBuscar(TS.state.loja);
    const item = new Map(e.estoque.itens.map((i) => [String(i.cod), i]));
    const tab = new Map(e.tabela.itens.filter((t) => t.preco > 0.011).map((t) => [String(t.cod), t.desc]));
    const [cod, r] = Object.entries(e.reservas.porCod).find(([c, y]) => y.livre > 0 && tab.has(c) && item.get(c).un !== 'Kg');
    return { cod, nome: tab.get(cod), saldo: item.get(cod).qtd, livre: item.get(cod).qtd - r.qtd };
  });
  expect(x.livre).toBeLessThan(x.saldo);
  await page.evaluate(() => { location.hash = '#orcamento'; });
  await page.getByRole('button', { name: /Novo orçamento/ }).click();
  await page.locator('input[placeholder*="roduto"]').first().fill(x.cod);
  const sug = page.locator('.orc-sug', { hasText: `cód. ${x.cod}` }).first();
  await expect(sug).toContainText(`${x.livre} livres em estoque`);
});
