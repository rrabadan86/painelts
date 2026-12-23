'use strict';
/* Segunda rodada de testes (23/12/2026): os erros achados com dados estragados, planilhas cortadas e horários difíceis. */
const { test, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const ExcelJS = require('exceljs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rod2-'));
process.env.DATA_DIR = path.join(tmp, 'dados');
process.env.CONFIG_FILE = path.join(tmp, 'lojas.json');
fs.mkdirSync(process.env.DATA_DIR);
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja Um' }, { id: 'l2', nome: 'Loja Dois' }], usuarios: {} }));
const B = require('../../src/base');
const INV = require('../../src/inventario');
const ORC = require('../../src/orcamentos');
const ES = require('../../src/estoque');
const CAD = require('../../src/cadastro');
const FI = require('../../src/fidelidade');
const ZF = require('../../src/zapfila');
const CAMP = require('../../src/campanhas');
const W = require('../../src/widget');
const S = require('../../src/sources');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const venda = (data, cupom, extra) => ({ data, cupom, loja: 'LOJA A', descricao: 'Chá', qtd: 1, vt: 10, vu: 10, vendedor: 'ANA', ...extra });
const planilha = async (linhas) => { const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('P'); linhas.forEach((l) => ws.addRow(l)); return Buffer.from(await wb.xlsx.writeBuffer()); };

// ---------- vendas ----------
test('VENDAS-PARC-01: planilha sem o valor nunca entra; a incompleta só com confirmação; a completa entra', () => {
  const cheio = []; for (let d = 1; d <= 10; d++) for (let k = 0; k < 6; k++) cheio.push(venda(`2026-12-${String(d).padStart(2, '0')}`, d * 100 + k));
  const per = { de: '2026-12-01', ate: '2026-12-10' }, n = () => B.ler('l1').length;
  B.importar('l1', cheio, per);
  assert.strictEqual(n(), 60);
  const semValor = cheio.map((v) => ({ ...v, vt: null }));
  assert.throws(() => B.importar('l1', semValor, per), /Valor Total/);
  assert.throws(() => B.importar('l1', semValor, { ...per, forcar: true }), /Valor Total/, 'nem confirmando');
  const cortada = cheio.slice(0, 48); // faltam os dias 9 e 10, com 6 linhas cada
  assert.throws(() => B.importar('l1', cortada, per), (e) => e.parcial === true && /09\/12/.test(e.message));
  assert.strictEqual(n(), 60, 'nada mudou');
  B.importar('l1', cheio.filter((v) => v.cupom !== 101), per); // um cupom cancelado é normal
  assert.strictEqual(n(), 59);
  B.importar('l1', cortada, { ...per, forcar: true });
  assert.strictEqual(n(), 48);
});

// ---------- inventário ----------
test('INV-FILA-01: com o envio na fila do robô a contagem não muda; passadas 2 h (robô caiu) volta a abrir', () => {
  const agora = Date.now(), c = (min) => ({ envio: { estado: 'na_fila', em: new Date(agora - min * 60e3).toISOString() } });
  assert.strictEqual(INV.naFila(c(5), agora), true);
  assert.strictEqual(INV.naFila(c(121), agora), false);
  assert.strictEqual(INV.naFila({ envio: { estado: 'ok', em: new Date(agora).toISOString() } }, agora), false);
  assert.strictEqual(INV.naFila({}, agora), false);
  assert.strictEqual(INV.ERRO_FILA.status, 409);
});

// ---------- orçamento ----------
test('ORC-FAIXA-01: validade, desconto, frete e custo extra fora da faixa dão erro (não viram 7 nem 0); mais de 200 itens não são cortados', () => {
  const b = { cliente: { empresa: 'X' }, itens: [{ cod: '1', nome: 'Caneca', qtd: 1, preco: 10 }] };
  for (const [k, v, re] of [['validadeDias', 120, /1 a 90/], ['validadeDias', 0, /1 a 90/], ['descGeral', 150, /0 a 100/], ['descGeral', -5, /0 a 100/], ['frete', -10, /frete/], ['custoExtra', -1, /custo extra/], ['frete', 'abc', /frete/]]) assert.match(ORC.salvar('l1', { ...b, [k]: v }, 'g').erro || '', re, `${k}=${v}`);
  assert.match(ORC.salvar('l1', { ...b, itens: Array.from({ length: 201 }, () => b.itens[0]) }, 'g').erro, /até 200/);
  const o = ORC.salvar('l1', { ...b, validadeDias: 90, descGeral: '', frete: null }, 'g').ok;
  assert.deepStrictEqual([o.validadeDias, o.descGeral, o.frete, ORC.salvar('l1', b, 'g').ok.validadeDias], [90, 0, 0, 7]);
});

// ---------- estoque ----------
const cabE = ['Tipo', 'Código', 'Descrição', 'Unidade', 'Quantidade', 'Estoque Mínimo', 'Custo Unitário'];
const estoque = (quando, custo) => planilha([[`NextSoft - Estoque Atual ( ${quando} )`], cabE, ['P', '1', 'Caneca', 'Un', 5000, 0, custo], ['P', '2', 'Lata', 'Un', 3000, 0, 7]]);
test('EST-VELHA-01: planilha mais antiga que o estoque de agora pede confirmação; o custo entra no lugar da data dele', async () => {
  await ES.importar('l1', await estoque('10/12/2026, 10:00:00', 20));
  await ES.importar('l1', await estoque('20/12/2026, 10:00:00', 30));
  await assert.rejects(ES.importar('l1', await estoque('15/12/2026, 10:00:00', 25)), (e) => e.parcial === true && /15\/12\/2026.*20\/12\/2026/.test(e.message));
  assert.strictEqual(ES.atual('l1').itens.find((i) => i.cod === '1').custo, 30);
  await ES.importar('l1', await estoque('15/12/2026, 10:00:00', 25), 'painel', { forcar: true });
  const h = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'l1', 'estoque', 'custos.json'), 'utf8'));
  assert.deepStrictEqual(h['1'], [['2026-12-10', 20], ['2026-12-15', 25], ['2026-12-20', 30]]);
});

// ---------- clientes ----------
test('CAD-ILEG-01: cadastro que não abre para a importação (nunca é tratado como vazio)', async () => {
  const arq = path.join(process.env.DATA_DIR, 'l2', 'Dados_Clientes.xlsx');
  const nova = await planilha([['CPF', 'NOME', 'CELULAR', 'DATA NASC.', 'EMAIL', 'CIDADE'], ['12345678909', 'Ana', '62999990000', '', '', '']]);
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, 'estragado');
  await assert.rejects(CAD.importar('l2', nova), /não abre/);
  assert.strictEqual(fs.readFileSync(arq, 'utf8'), 'estragado', 'o arquivo fica como estava, para recuperar');
  fs.unlinkSync(arq);
  assert.strictEqual((await CAD.importar('l2', nova)).total, 1, 'sem cadastro ainda: começa do zero');
});
test('FIXE-PARC-01: exportação do FIXE com menos da metade não troca a base do programa sem confirmação', async () => {
  const cab = ['Nome', 'Data Cadastro', 'Email', 'CPF', 'Loja', 'RESGATE', 'DATA TRANSAÇÃO', 'Histórico'];
  const logs = (n) => planilha([cab, ...Array.from({ length: n }, (_, k) => ['Ana', '10/03/2025', '', '123.456.789-09', 'LOJA', '', '', `15/09/2025 15:${String(k % 60).padStart(2, '0')}:${String(Math.floor(k / 60)).padStart(2, '0')} - Adicionado 6 pontos\nProduto: X ${k}\n`])]);
  assert.strictEqual((await FI.importar('l1', await logs(100))).movimentos, 100);
  await assert.rejects(FI.importar('l1', await logs(40)), (e) => e.parcial === true && /incompleta/.test(e.message));
  assert.strictEqual(FI.eventos('l1').eventos.length, 100);
  assert.strictEqual((await FI.importar('l1', await logs(60))).movimentos, 60);
  assert.strictEqual((await FI.importar('l1', await logs(10), { forcar: true })).movimentos, 10);
  FI.gravarMembros('l1', Array.from({ length: 80 }, (_, k) => [String(k)]));
  assert.throws(() => FI.conferirMembros('l1', 30), (e) => e.parcial === true);
  FI.conferirMembros('l1', 50);
});
test('CLI-TODAS-01: em "Todas as lojas", o cadastro vazio de uma loja não apaga o celular que a outra tem', () => {
  const p = (cli) => ({ vendas: [], xml: [], clientes: [cli], avisos: [], fontes: [] });
  const r = S.juntar([p({ cpf: '1', nome: 'Ana', celular: '62999990000', email: '', nascimento: '1990-01-01' }), p({ cpf: '1', nome: 'Ana Maria', celular: '', email: 'a@x.com', nascimento: null })]);
  assert.deepStrictEqual(r.clientes, [{ cpf: '1', nome: 'Ana Maria', celular: '62999990000', email: 'a@x.com', nascimento: '1990-01-01' }]);
});

test('XML-NOME-01: loja que mudou de nome no AppNext — o CPF da nota vai para o nome da venda daquele cupom', async () => {
  const zlib = require('zlib'), base = path.join(process.env.DATA_DIR, 'l2', 'base');
  B.importar('l2', [venda('2026-11-01', 1, { loja: 'NOME VELHO' })], {});
  B.importar('l2', [venda('2026-11-01', 1, { loja: 'NOME VELHO' }), venda('2026-12-01', 2, { loja: 'NOME NOVO' })], { de: '2026-11-01', ate: '2026-12-01' });
  const nota = (c, d, cpf) => ({ c, d, cpf, cnpj: null, n: 'Ana', m: '65', s: '1' });
  fs.writeFileSync(path.join(base, 'xml.json.gz'), zlib.gzipSync(JSON.stringify({ notas: { a: nota(1, '2026-11-01', '12345678909'), b: nota(2, '2026-12-01', '98765432100'), c: nota(3, '2026-12-01', '11122233344') } })));
  const r = await S.loadLoja({ id: 'l2', nome: 'Loja Dois', drive: {} });
  assert.deepStrictEqual(r.xml.map((x) => [x.cupom, x.loja]).sort(), [[1, 'NOME VELHO'], [2, 'NOME NOVO'], [3, 'NOME NOVO']]);
});

// ---------- robô do WhatsApp ----------
const CPF = ['11111111111', '22222222222'], NUM = '5562911110001', T0 = Date.parse('2026-12-23T13:00:00Z');
test('ZAP-VOLTOU-01: quem saiu da campanha só por usar o mesmo celular volta para a fila quando o dono volta a aceitar', () => {
  const c = CAMP.criar('l1', { nome: 'Teste', mensagem: 'Oi {nome}, tudo bem?', comparar: false, lista: CPF.map((cpf) => ({ cpf, nome: 'Ana' })) }, 'dono');
  const camp = c.ok, rid = camp.rodadas[0].id, st = () => CAMP.ler('l1')[0].rodadas[0].lista.find((x) => x.cpf === CPF[1]);
  ZF.mudarContato('l1', CPF[0], (x) => Object.assign(x, { optout: true }));
  ZF.naoQuerNaFicha('l1', CPF[0], NUM);
  CAMP.marcar('l1', camp.id, rid, CPF[1], 'o', 'robô', ZF.ORIGEM_FICHA, null, [CPF[0]]);
  assert.deepStrictEqual([st().st, st().dono], ['o', [CPF[0]]]);
  ZF.mudarContato('l1', CPF[0], (x) => { delete x.optout; });
  assert.strictEqual(ZF.voltouAAceitar('l1', CPF[0]), 1);
  assert.deepStrictEqual([st().st, st().motivo, st().dono], ['p', undefined, undefined]);
  // dois donos do número: só volta quando nenhum dos dois está marcado; quem pediu para não receber nunca volta por aqui
  CAMP.marcar('l1', camp.id, rid, CPF[1], 'o', 'robô', ZF.ORIGEM_FICHA, null, [CPF[0], '33333333333']);
  ZF.mudarContato('l1', '33333333333', (x) => Object.assign(x, { optout: true }));
  assert.strictEqual(ZF.voltouAAceitar('l1', CPF[0]), 0);
  CAMP.marcar('l1', camp.id, rid, CPF[1], 'o', 'dono', 'não quer mensagens (marcado na ficha)');
  assert.strictEqual(ZF.voltouAAceitar('l1', CPF[0]), 0);
  assert.strictEqual(st().st, 'o');
});
test('ZAP-VOLTOU-02: o "parar" antigo, reenviado quando o WhatsApp religa, não desfaz o "Voltou a aceitar"; um novo vale', () => {
  ZF.gravarJson('l1', 'naoquer', { [NUM]: { em: new Date(T0 - 5 * 864e5).toISOString(), cpfs: [CPF[0]] } });
  ZF.voltouAAceitar('l1', CPF[0], T0);
  assert.deepStrictEqual(ZF.lerJson('l1', 'naoquer'), {});
  assert.strictEqual(ZF.pararAntigo('l1', NUM, new Date(T0 - 5 * 864e5).toISOString()), true);
  assert.strictEqual(ZF.pararAntigo('l1', NUM, new Date(T0 + 60e3).toISOString()), false);
  assert.strictEqual(ZF.pararAntigo('l1', NUM, ''), false, 'sem hora: na dúvida, vale o pedido do cliente');
  assert.strictEqual(ZF.pararAntigo('l1', '5562922220002', new Date(T0 - 864e5).toISOString()), false);
});

// ---------- widget ----------
test('WIDGET-HORA-01: hoje e semana comparam com a semana passada até a mesma hora da última atualização', () => {
  const v = (data, hora, vt, cupom) => ({ data, min: hora * 60, vt, vu: vt, qtd: 1, cupom, descricao: 'Chá', grupoC: 'CHÁ AROMATIZADO', cat: 'CHÁ', vendedor: 'ANA', qtdCha: 0.1 });
  const vendas = [v('2026-12-14', 15, 200, 'a'), v('2026-12-16', 10, 100, 'b'), v('2026-12-16', 18, 900, 'c'), v('2026-12-21', 15, 200, 'd'), v('2026-12-23', 10, 150, 'e')];
  const base = { loja: { id: 'l1', nome: 'L' }, vendas, metaPlanilha: null, hoje: '2026-12-23' };
  const r = W.numeros({ ...base, corte: 12 * 60 });
  assert.deepStrictEqual([r.hoje.vs, r.semana.vs], [0.5, 0.167], 'até meio-dia: 150 × 100 e 350 × 300');
  assert.strictEqual(W.numeros(base).hoje.vs, -0.85, 'sem hora de atualização: o dia inteiro');
});

// ---------- IA ----------
test('IA-MESTRA-01: chave mestra ou ia.json estragado dá erro; nunca é trocado por um novo em cima', () => {
  const roda = (nome, txt) => {
    const d = fs.mkdtempSync(path.join(tmp, 'iac-'));
    fs.writeFileSync(path.join(d, 'lojas.json'), JSON.stringify({ lojas: [{ id: 'l1' }], usuarios: {} }));
    if (nome) fs.writeFileSync(path.join(d, nome), txt);
    const r = spawnSync(process.execPath, ['-e', `
      const fs=require('fs'),path=require('path'),d=process.env.D;
      const IA=require(${JSON.stringify(path.join(__dirname, '../../src/ia'))});
      let e=''; try { const r=IA.salvar({ chave:'sk-ant-api03-'+'x'.repeat(40), loja:'l1', user:'a' }); if (r.erro) e=r.erro; } catch (x) { e=x.message; }
      const l=(n)=>{ try { return fs.readFileSync(path.join(d,n),'utf8'); } catch { return null; } };
      console.log(JSON.stringify({ e, m:l('ia-mestra.key'), j:l('ia.json') }));`],
    { encoding: 'utf8', env: { ...process.env, D: d, CONFIG_FILE: path.join(d, 'lojas.json'), DATA_DIR: d, IA_SEGREDO: '' } });
    assert.strictEqual(r.status, 0, r.stderr);
    return JSON.parse(r.stdout.trim().split('\n').pop());
  };
  const ok = roda();
  assert.ok(!ok.e && ok.m && ok.j, 'primeira vez: cria as duas');
  const m = roda('ia-mestra.key', 'cortada');
  assert.match(m.e, /danificado/); assert.strictEqual(m.m, 'cortada');
  const j = roda('ia.json', '{"chaves":{"l1":');
  assert.match(j.e, /não abre/); assert.strictEqual(j.j, '{"chaves":{"l1":');
});

// ---------- tela (funções puras) ----------
test('INV-MILHAR-01 e CSV-FORM-01: "1.250" é mil duzentos e cinquenta; texto com cara de fórmula sai como texto na planilha', () => {
  const ler = (arq, ini, fim) => { const s = fs.readFileSync(path.join(__dirname, '../../public/js', arq), 'utf8'), a = s.indexOf(ini); assert.ok(a > 0, ini); return s.slice(a, s.indexOf(fim, a) + fim.length); };
  const TS = {}; vm.runInNewContext(ler('core.js', 'TS.csvCel = ', '\n};') + ler('inventario.js', 'TS.qtdDigitada = ', '\n  };'), { TS });
  for (const [t, v] of [['1.250', 1250], ['1.250,5', 1250.5], ['12.500', 12500], ['1,25', 1.25], ['0.250', 0.25], ['1.5', 1.5], ['30', 30]]) assert.strictEqual(TS.qtdDigitada(t), v, t);
  for (const [t, v] of [['=1+1', "'=1+1"], ['@soma', "'@soma"], ['-Ana', "'-Ana"], ['+5562999990000', '+5562999990000'], ['-12,50', '-12,50'], ['a;b', '"a;b"'], [null, '']]) assert.strictEqual(TS.csvCel(t), v, String(t));
});
