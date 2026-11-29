'use strict';
/* ✨ Pergunte ao painel — regras do navegador que não tinham teste na matriz (docs/rastreabilidade.md):
   IA-03 (o navegador confere `pode` de novo antes de executar a ferramenta) e IA-15 (clientes só com primeiro nome + inicial).
   Sem mudar código de produção: core.js e ia.js rodam no Node (vm) como em margem-resultado.test.js. As funções internas
   (executar, consultarClientes e pode) não são exportadas: o teste lê o texto do ia.js e, só na cópia que roda aqui, acrescenta
   antes do fim do arquivo uma linha que as entrega (o recorte falha se o nome mudar, e o teste avisa). */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '../../public/js');
const ler = (f) => fs.readFileSync(path.join(JS, f), 'utf8');

const PECAS = `
TS.h = (tag, attrs, ...kids) => ({ tag, attrs: attrs || {}, kids });
TS.ehCelular = () => false;
`;

/** core + ia num contexto novo, com vendas (uma por dia) e clientes; devolve { TS, IA: { executar, consultarClientes, pode }, chamadas } */
function painel({ eu = { perfil: 'franqueado', pode: { clientes: true, custos: true, configurar: true } }, loja = 'l1', clientes = null } = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' };", ctx);
  vm.runInContext(ler('core.js'), ctx, { filename: 'core.js' });
  vm.runInContext(ler('contas.js'), ctx, { filename: 'contas.js' });
  vm.runInContext(PECAS, ctx);
  const src = ler('ia.js');
  const fim = src.lastIndexOf('})();');
  assert.ok(fim > 0 && /async function executar\(nome, inp, pode, resp\)/.test(src) && /function consultarClientes\(inp, resp\)/.test(src) && /const pode = \(\) =>/.test(src),
    'ia.js mudou: executar/consultarClientes/pode não estão mais com esses nomes (atualize o teste)');
  vm.runInContext(src.slice(0, fim) + 'TS.__ia = { executar, consultarClientes, pode };\n' + src.slice(fim), ctx, { filename: 'ia.js' });
  const dict = { loja: ['LOJA'], vendedor: ['ANA'], descricao: ['Infusor'], produto: ['Infusor'], grupo: ['ACESSÓRIOS'], grupoC: ['ACESSÓRIOS'], cat: ['Acessórios, LOJA'], cod: ['500'] };
  const datas = ['2026-11-18', '2026-11-19', '2026-11-20'];
  const col = (v) => datas.map(() => v);
  const vendas = { data: datas, cupom: [1, 2, 3], min: col(600), qtd: col(1), soNumeros: col(null), qtdCha: col(0), vu: col(100), du: col(0), vt: col(100), loja: col(0), vendedor: col(0), cod: col(0), descricao: col(0), produto: col(0), grupo: col(0), grupoC: col(0), cat: col(0) };
  ctx.__raw = JSON.stringify({ vendas, dict, metas: [], clientes: clientes ? [] : null });
  ctx.__eu = JSON.stringify(eu);
  ctx.__loja = loja;
  const chamadas = { garantirClientes: 0, estoqueBuscar: 0, custosLoja: 0 };
  ctx.__chamadas = chamadas;
  ctx.__lista = clientes;
  vm.runInContext(`TS.db = TS.decode(JSON.parse(__raw)); TS.eu = JSON.parse(__eu); TS.state.loja = __loja;
    TS.garantirClientes = () => { __chamadas.garantirClientes++; return __lista ? { lista: __lista } : null; };
    TS.estoqueBuscar = async () => { __chamadas.estoqueBuscar++; return { estoque: { em: '2026-11-20T10:00:00Z', itens: [{ cod: '500', desc: 'Infusor', un: 'UN', qtd: 3, custo: 40 }] }, compras: { itens: {} }, tabela: { itens: [] } }; };
    TS.custosLoja = async () => { __chamadas.custosLoja++; return { custo: () => 40, consumo: () => [], custoCadastro: () => null }; };`, ctx);
  const TS = vm.runInContext('TS', ctx);
  return { TS, IA: TS.__ia, chamadas };
}
const resp = () => ({ clientes: [], graficos: [] });
const js = (x) => JSON.parse(JSON.stringify(x));

/** cadastro como o painel monta (TS.cli.lista): com CPF, celular e e-mail que nunca podem ir para a IA */
const CLIENTES = [
  { cpf: '11122233344', nome: 'Maria Aparecida da Silva Souza', celular: '62999990001', email: 'maria@exemplo.com', gasto12: 900, visitas: 9, ultima: 20770, ausencia: 10, chaFavorito: 'Chá Preto', cidade: 'Goiânia', tags: new Set(['vip']) },
  { cpf: '55566677788', nome: 'JOÃO PEDRO', celular: '62999990002', email: 'joao@exemplo.com', gasto12: 500, visitas: 5, ultima: 20760, ausencia: 20, chaFavorito: '', cidade: '', tags: new Set() },
  { cpf: '99988877766', nome: '  Cher  ', celular: '62999990003', email: '', gasto12: 300, visitas: 2, ultima: 20700, ausencia: 80, tags: new Set() },
  { cpf: '12312312312', nome: '', celular: '62999990004', email: '', gasto12: 100, visitas: 1, ultima: 20600, ausencia: 180, tags: new Set() },
];

// ======================================= IA-03 =======================================
test('IA-03: sem permissão de clientes, consultar_clientes é recusada no navegador (nem lê o cadastro)', async () => {
  const { IA, chamadas } = painel({ clientes: CLIENTES });
  const r = resp();
  const out = await IA.executar('consultar_clientes', {}, { clientes: false, custos: true }, r);
  assert.deepStrictEqual(js(out), { erro: 'Ferramenta indisponível para este perfil.' });
  assert.strictEqual(chamadas.garantirClientes, 0, 'o cadastro não foi lido');
  assert.strictEqual(r.clientes.length, 0, 'nenhum cliente marcado na resposta');
  // com a permissão, a mesma chamada consulta
  const ok = await IA.executar('consultar_clientes', {}, { clientes: true, custos: false }, resp());
  assert.strictEqual(ok.total, CLIENTES.length);
  assert.strictEqual(chamadas.garantirClientes, 1);
});

test('IA-03: sem permissão de custo, consultar_estoque e consultar_compras são recusadas (nem buscam o estoque)', async () => {
  const { IA, chamadas } = painel();
  for (const nome of ['consultar_estoque', 'consultar_compras']) {
    const out = await IA.executar(nome, {}, { clientes: true, custos: false }, resp());
    assert.deepStrictEqual(js(out), { erro: 'Ferramenta indisponível para este perfil.' }, nome);
  }
  assert.deepStrictEqual({ ...chamadas }, { garantirClientes: 0, estoqueBuscar: 0, custosLoja: 0 });
  const ok = await IA.executar('consultar_estoque', {}, { clientes: false, custos: true }, resp());
  assert.ok(!ok.erro, 'com custo, o estoque é consultado');
  assert.strictEqual(chamadas.estoqueBuscar, 1);
});

test('IA-03: consultar_vendas com incluir_lucro sem permissão de custo não busca custo e responde sem lucro', async () => {
  const { IA, chamadas } = painel();
  const sem = await IA.executar('consultar_vendas', { incluir_lucro: true, periodo: { de: '2026-11-18', ate: '2026-11-20' } }, { clientes: false, custos: false }, resp());
  assert.strictEqual(chamadas.custosLoja, 0, 'o custo não foi buscado');
  assert.strictEqual(sem.total.faturamento, 300);
  for (const k of ['custo', 'lucro_bruto', 'margem_bruta']) assert.ok(!(k in sem.total), `sem ${k}`);
  assert.match(sem.aviso_lucro, /Sem custo disponível/);
  const com = await IA.executar('consultar_vendas', { incluir_lucro: true, periodo: { de: '2026-11-18', ate: '2026-11-20' } }, { clientes: false, custos: true }, resp());
  assert.strictEqual(chamadas.custosLoja, 1);
  assert.strictEqual(com.total.custo, 120);
  assert.strictEqual(com.total.lucro_bruto, 180);
});

test('IA-03: ferramenta desconhecida (ou que grava) é recusada; consultas sem dado sensível rodam para todos', async () => {
  const { IA } = painel();
  const nada = { clientes: false, custos: false };
  for (const nome of ['gravar_preco', 'enviar_mensagem', 'consultar_tudo', '']) assert.deepStrictEqual(js(await IA.executar(nome, {}, nada, resp())), { erro: 'Ferramenta indisponível para este perfil.' }, nome);
  assert.ok(!(await IA.executar('listar_valores', { campo: 'vendedores' }, nada, resp())).erro);
  const r = resp();
  assert.deepStrictEqual(js(await IA.executar('mostrar_grafico', { tipo: 'barra' }, nada, r)), { ok: true });
  assert.strictEqual(r.graficos.length, 1);
});

test('IA-03: o `pode` do navegador vem do perfil — clientes só com a permissão e o cadastro na memória; custo só com uma loja', () => {
  const com = painel({ clientes: CLIENTES }).IA.pode();
  assert.deepStrictEqual(js(com), { clientes: true, custos: true });
  assert.strictEqual(painel({ clientes: null }).IA.pode().clientes, false, 'sem o cadastro (o servidor não mandou): sem clientes');
  assert.strictEqual(painel({ eu: { perfil: 'gerente', pode: { clientes: false, custos: false } }, clientes: CLIENTES }).IA.pode().clientes, false);
  assert.strictEqual(painel({ eu: { perfil: 'gerente', pode: { clientes: false, custos: false } } }).IA.pode().custos, false);
  assert.strictEqual(painel({ loja: 'todas' }).IA.pode().custos, false, '"Todas as lojas": sem custo');
  assert.strictEqual(painel({ eu: { perfil: 'franqueado', pode: { configurar: true } } }).IA.pode().custos, true, 'quem configura vê custo');
});

// ======================================= IA-15 =======================================
test('IA-15: clientes vão para a IA só com o primeiro nome + a inicial do último', async () => {
  const { IA } = painel({ clientes: CLIENTES });
  const out = js(await IA.executar('consultar_clientes', { ordenar_por: 'gasto_12m' }, { clientes: true, custos: false }, resp()));
  assert.deepStrictEqual(out.clientes.map((c) => c.nome), ['Maria S.', 'JOÃO P.', 'Cher', '(sem nome)']);
});

test('IA-15: nada de CPF, celular nem e-mail no que vai para a IA (a lista de CPFs fica só na tela)', async () => {
  const { IA } = painel({ clientes: CLIENTES });
  const r = resp();
  const out = await IA.executar('consultar_clientes', { limite: 50 }, { clientes: true, custos: false }, r);
  const txt = JSON.stringify(out);
  for (const c of CLIENTES) {
    assert.ok(!txt.includes(c.cpf), 'sem CPF: ' + c.cpf);
    assert.ok(!txt.includes(c.celular), 'sem celular: ' + c.celular);
    if (c.email) assert.ok(!txt.includes(c.email), 'sem e-mail: ' + c.email);
    if (c.nome.trim().includes(' ')) assert.ok(!txt.includes(c.nome.trim()), 'sem o nome completo: ' + c.nome);
  }
  const campos = new Set(out.clientes.flatMap((c) => Object.keys(c)));
  assert.deepStrictEqual([...campos].sort(), ['cha_favorito', 'cidade', 'compras', 'dias_sem_comprar', 'gasto_12m', 'grupo', 'nome', 'ultima_compra']);
  // os CPFs ficam na resposta da tela (para "ver os clientes"), não no resultado da ferramenta
  assert.deepStrictEqual(js(r.clientes), [{ cpfs: CLIENTES.map((c) => c.cpf), n: CLIENTES.length }]);
});

test('IA-15: o filtro por segmento e o limite valem antes de sair (no máximo 50 clientes)', async () => {
  const muitos = Array.from({ length: 80 }, (_, k) => ({ cpf: String(10000000000 + k), nome: `Cliente Numero ${k}`, gasto12: k, visitas: 1, ultima: 20700, ausencia: 5, tags: new Set(k % 2 ? ['vip'] : []) }));
  const { IA } = painel({ clientes: muitos });
  const out = await IA.executar('consultar_clientes', { limite: 500 }, { clientes: true, custos: false }, resp());
  assert.strictEqual(out.total, 80);
  assert.strictEqual(out.clientes.length, 50, 'no máximo 50');
  assert.ok(out.clientes.every((c) => /^Cliente \d\.$/.test(c.nome)), 'primeiro nome + inicial');
  const vip = await IA.executar('consultar_clientes', { segmento: 'vip' }, { clientes: true, custos: false }, resp());
  assert.strictEqual(vip.total, 40);
  assert.strictEqual(vip.clientes.length, 20, 'padrão: 20');
});
