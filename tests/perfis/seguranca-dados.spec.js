// SEG-16 e SEG-17 no painel de verdade (dados fictícios de tests/perfis/preparar.js, com dois clientes com CPF):
// o que fica guardado no navegador é só o pacote de /api/dados da própria pessoa (IndexedDB "teashop-painel", chave
// "<usuário>|<loja>"), some ao Sair, quando outra pessoa entra no aparelho e depois de 7 dias; dado de cliente nunca vai
// para localStorage/sessionStorage nem para outro banco do navegador.
const { test, expect } = require('../e2e/_base');
const fs = require('fs');
const path = require('path');

const SENHA = 'senha-perfis-123';
const info = () => JSON.parse(fs.readFileSync(path.join(__dirname, '../.dados-perfis/perfis.json'), 'utf8'));

async function entrar(page, usuario) {
  await page.goto('/login');
  await page.locator('input[name=usuario]').fill(usuario);
  await page.locator('input[name=senha]').fill(SENHA);
  await Promise.all([page.waitForURL((u) => !/\/login/.test(u.pathname)), page.locator('form[action="/login"] button, form[action="/login"] [type=submit]').first().click()]);
  await page.waitForFunction(() => window.TS && TS.eu && TS.db, null, { timeout: 60000 });
}
/** chaves e "salvoEm" do banco do painel no navegador */
const guardadas = (page) => page.evaluate(() => new Promise((ok) => {
  const r = indexedDB.open('teashop-painel', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('dados');
  r.onsuccess = () => {
    const db = r.result, out = [];
    const c = db.transaction('dados').objectStore('dados').openCursor();
    c.onsuccess = () => { const x = c.result; if (!x) { db.close(); ok(out); return; } out.push({ k: x.key, salvoEm: x.value && x.value.salvoEm }); x.continue(); };
  };
}));
const chaves = async (page) => (await guardadas(page)).map((x) => x.k).sort();
/** grava uma entrada no banco do painel (como se tivesse ficado de outra pessoa ou de muitos dias atrás) */
const plantar = (page, k, salvoEm) => page.evaluate(([k, salvoEm]) => new Promise((ok) => {
  const r = indexedDB.open('teashop-painel', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('dados');
  r.onsuccess = () => { const db = r.result, t = db.transaction('dados', 'readwrite'); t.objectStore('dados').put({ chave: 'x', texto: '{}', etag: '"x"', em: null, salvoEm }, k); t.oncomplete = () => { db.close(); ok(); }; };
}), [k, salvoEm]);

test('SEG-16: dados guardados por pessoa e loja — somem ao Sair, quando outra pessoa entra e depois de 7 dias', async ({ page }) => {
  await entrar(page, 'dono');
  await expect.poll(() => chaves(page), { timeout: 30000 }).toEqual(['dono|l1']);
  // outra pessoa neste aparelho e uma versão de 8 dias atrás: ao abrir de novo, as duas saem e fica a versão nova
  await plantar(page, 'vend|l1', Date.now());
  await plantar(page, 'dono|l1', Date.now() - 8 * 864e5);
  await page.reload();
  await page.waitForFunction(() => window.TS && TS.eu && TS.db, null, { timeout: 60000 });
  await expect.poll(() => chaves(page), { timeout: 30000 }).toEqual(['dono|l1']);
  await expect.poll(async () => (await guardadas(page))[0].salvoEm > Date.now() - 5 * 60e3, { timeout: 30000 }).toBe(true);
  // Sair apaga antes de encerrar a sessão (o /logout responde 204 aqui, sem sair da página, para provar que foi a tela, não a página de entrar)
  await page.route('**/logout', (r) => r.fulfill({ status: 204, body: '' }));
  await page.evaluate(() => document.querySelector('form.logout-form').requestSubmit());
  await expect.poll(() => chaves(page), { timeout: 10000 }).toEqual([]);
  await page.unroute('**/logout');
  // outra pessoa entra no mesmo navegador: só a versão dela fica
  await entrar(page, 'dono');
  await expect.poll(() => chaves(page), { timeout: 30000 }).toEqual(['dono|l1']);
  await page.goto('/login');
  await entrar(page, 'ger_sem');
  await expect.poll(() => chaves(page), { timeout: 30000 }).toEqual(['ger_sem|l1']);
});

test('SEG-17: dado de cliente não vai para localStorage, sessionStorage nem outro banco do navegador', async ({ page }) => {
  const { cpfs } = info();
  await entrar(page, 'dono');
  expect(await page.evaluate(() => TS.db.clientes.length), 'controle: o franqueado recebe os clientes').toBeGreaterThan(0);
  for (const p of ['hoje', 'clilista', 'clientes', 'campanhas', 'espera']) {
    await page.evaluate((h) => { location.hash = '#' + h; }, p);
    await expect(page.locator('.page-title').first()).toBeVisible({ timeout: 30000 });
    await page.waitForLoadState('networkidle').catch(() => {});
  }
  const tudo = await page.evaluate(async () => {
    const dump = (s) => { const o = {}; for (let i = 0; i < s.length; i++) { const k = s.key(i); o[k] = s.getItem(k); } return o; };
    const bancos = indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : ['teashop-painel'];
    return { local: dump(localStorage), sessao: dump(sessionStorage), bancos, cookie: document.cookie };
  });
  const txt = JSON.stringify([tudo.local, tudo.sessao, tudo.cookie]);
  for (const c of cpfs) expect(txt, `CPF ${c} fora do banco do painel`).not.toContain(c);
  expect(txt).not.toMatch(/MARIA PERFIS|JOANA PERFIS/);
  expect(tudo.bancos.filter((n) => n !== 'teashop-painel'), 'outro banco no navegador').toEqual([]);
  // o único lugar com cliente é a versão guardada do pacote da própria pessoa (SEG-16)
  expect(await chaves(page)).toEqual(['dono|l1']);
  // o cookie de sessão é HttpOnly: o JavaScript da página não o lê
  expect(tudo.cookie).not.toContain('ts_sess');
});
