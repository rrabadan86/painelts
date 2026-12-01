// Testes de tela em DATAS DIFÍCEIS: a apresentação com o "hoje" fixo (1º do mês, último dia do mês, domingo com a loja
// fechada, 1º de janeiro). Um servidor por data (PAINEL_HOJE_TESTE, só vale com NODE_ENV=test) e o relógio do navegador
// parado no mesmo instante (page.clock), nos tamanhos de computador (1100 px) e celular (390 px).
// Local: npx playwright test -c playwright.datas.config.js
const { defineConfig, devices } = require('@playwright/test');
const launchOptions = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {};
// [nome, PAINEL_HOJE_TESTE (dia e hora de Brasília), porta] — portas fora da lista que o fetch recusa (tests/unit/_porta.js)
// [nome, hoje, porta, contas?] — contas: também rodam aí os testes das contas da apresentação (CONTAS_DATAS, DATA-03)
const DATAS = [
  ['1o-do-mes', '2026-12-01T10', 3521, true],
  ['ultimo-dia', '2026-11-30T20', 3522, true],
  ['domingo-fechada', '2026-11-29T15', 3523],
  ['1o-de-janeiro', '2027-01-01T11', 3524, true],
  // DATA-03 (pedido do dono, 01/12/2026: os bugs da semana dependiam da data): o dia 1º antes da primeira venda, as 23h de
  // Brasília (o UTC já está no dia seguinte), o fim de fevereiro e o 29 de fevereiro
  ['1o-antes-da-venda', '2026-12-01T07', 3525, true],
  ['23h-brasilia', '2026-11-30T23', 3526, true],
  ['fevereiro', '2027-02-28T15', 3527, true],
  ['29-de-fevereiro', '2028-02-29T15', 3528, true],
];
// os testes das contas que dependem do dia (comissão, meta, escala, banco de horas, Resultado, Cupons, validade)
const CONTAS_DATAS = ['contas', 'comissao-periodo', 'banco-horas', 'cupons-desconto', 'escala-vendedor', 'escala-pdf', 'escala-horario', 'regras', 'meta-evolucao']
  .map((n) => `**/${n}.spec.js`);
// testes da escala montados sobre a escala fictícia de nov/2026 (Finados) e da virada dez/2026 → jan/2027: a Escala do mês só
// deixa escolher do mês anterior até 3 meses à frente, então em datas depois disso esses meses não estão mais na tela
const fixosFora = (hoje) => [hoje.slice(0, 7) > '2026-12' && '**/escala-pdf.spec.js', hoje.slice(0, 7) > '2027-01' && '**/escala-horario.spec.js'].filter(Boolean);
const DADOS = (n) => `tests/.dados-datas/${n}`;
module.exports = defineConfig({
  testDir: 'tests/datas',
  timeout: 120000,
  expect: { timeout: 20000 },
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-datas' }]] : 'list',
  use: { locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', launchOptions },
  projects: DATAS.flatMap(([nome, hoje, porta, contas]) => [
    { name: `${nome} · computador`, metadata: { hoje }, use: { baseURL: `http://127.0.0.1:${porta}`, viewport: { width: 1100, height: 900 } } },
    { name: `${nome} · celular`, metadata: { hoje }, use: { ...devices['Pixel 7'], baseURL: `http://127.0.0.1:${porta}`, viewport: { width: 390, height: 844 }, launchOptions } },
    // DATA-03: os testes das contas no computador, com o relógio do navegador parado no mesmo "hoje" (tests/e2e/_base.js)
    ...(contas ? [{ name: `${nome} · contas · computador`, testDir: 'tests/e2e', testMatch: CONTAS_DATAS, testIgnore: fixosFora(hoje), metadata: { hoje }, use: { baseURL: `http://127.0.0.1:${porta}`, viewport: { width: 1366, height: 900 } } }] : []),
  ]),
  webServer: DATAS.map(([nome, hoje, porta]) => ({
    command: `node -e "require('fs').mkdirSync('${DADOS(nome)}',{recursive:true});require('fs').copyFileSync('tests/fixtures/lojas.json','${DADOS(nome)}/lojas.json')" && node server.js`,
    url: `http://127.0.0.1:${porta}/apresentacao`,
    reuseExistingServer: false,
    timeout: 90000,
    env: { PORT: String(porta), CONFIG_FILE: `${DADOS(nome)}/lojas.json`, DATA_DIR: DADOS(nome), SESSION_SECRET: 'teste-datas', NODE_ENV: 'test', PAINEL_HOJE_TESTE: hoje },
  })),
});
