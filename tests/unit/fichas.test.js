// Ficha do chá no site (CAT-05): descrição, benefícios, ingredientes e preparo lidos da página do produto (página fictícia)
const { test, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fichas-'));
process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = path.join(tmp, 'lojas.json');
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: [], usuarios: {} }));
const F = require('../../src/fichas');
after(() => fs.rmSync(tmp, { recursive: true, force: true })); // dados temporários do teste: apaga

const bloco = (tit, corpo) => `<details class="accordion"><summary><h2 class="h4">${tit}</h2></summary><div class="accordion-content rte">${corpo}</div></details>`;
const PAGINA = '<html><body><h1>Chá Fictício</h1>'
  + bloco('Descrição', '<p>Um chá <b>fictício</b> para o teste &amp; nada mais.</p><script>alert(1)</script>')
  + bloco('Benefícios', '<ul><li>Calmante</li><li>Digestivo</li></ul>')
  + bloco('Ingredientes', 'Camomila, erva-doce.')
  + bloco('Método de Preparo', 'Temperatura da água: 90&deg;C<br />Tempo de infusão: 3 min')
  + bloco('Alérgicos', 'Não contém glúten.')
  + '</body></html>';

test('CAT-05: extrai os quatro blocos como texto simples, sem marcação nem script', () => {
  const f = F.extrair(PAGINA);
  assert.deepStrictEqual(Object.keys(f).sort(), ['beneficios', 'descricao', 'ingredientes', 'preparo']);
  assert.strictEqual(f.descricao, 'Um chá fictício para o teste & nada mais.');
  assert.strictEqual(f.beneficios, 'Calmante\nDigestivo');
  assert.strictEqual(f.preparo, 'Temperatura da água: 90°C\nTempo de infusão: 3 min');
  assert.strictEqual(F.extrair('<html>sem blocos</html>'), null);
});

test('CAT-05: lê só o que falta, guarda e não lê de novo antes de 7 dias; endereço estranho nunca vai para o site', async () => {
  const pedidos = [];
  const baixar = async (h) => { pedidos.push(h); if (h === 'quebrado') throw new Error('o site respondeu 404'); return PAGINA; };
  const r = await F.atualizar(['cha-ficticio', 'quebrado', '../etc/passwd', 'cha-ficticio'], { baixar, pausa: 0 });
  assert.deepStrictEqual(pedidos, ['cha-ficticio', 'quebrado']);
  assert.strictEqual(r.lidas, 1);
  assert.ok(F.todas()['cha-ficticio'].beneficios);
  assert.deepStrictEqual(F.pendentes(['cha-ficticio', 'quebrado']), []);
  assert.deepStrictEqual(F.pendentes(['quebrado'], Date.now() + 2 * 864e5), ['quebrado'], 'erro tenta de novo no outro dia');
  assert.deepStrictEqual(F.pendentes(['cha-ficticio'], Date.now() + 8 * 864e5), ['cha-ficticio']);
});

test('CAT-11: "Ler as fichas agora" relê também as que ainda valem e mostra o andamento', async () => {
  const pedidos = [];
  let meio = null;
  const baixar = async (h) => { pedidos.push(h); if (!meio) meio = F.progresso(); return PAGINA; };
  const r = await F.atualizar(['cha-ficticio', '../x'], { baixar, pausa: 0, forcar: true });
  assert.deepStrictEqual(pedidos, ['cha-ficticio'], 'relê a que ainda vale; endereço estranho nunca');
  assert.strictEqual(r.n, 1);
  assert.deepStrictEqual(meio, { feitas: 0, total: 1 });
  assert.strictEqual(F.progresso(), null, 'terminou: sem andamento');
});

test('HOMOLOG-01: na homologação a ficha não é lida do site', async () => {
  process.env.PAINEL_AMBIENTE = 'homologacao';
  try {
    let chamou = false;
    const r = await F.atualizar(['outro-cha'], { baixar: async () => { chamou = true; return PAGINA; }, pausa: 0 });
    assert.strictEqual(chamou, false);
    assert.strictEqual(r.homolog, true);
  } finally { delete process.env.PAINEL_AMBIENTE; }
});
