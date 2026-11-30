/* ESC-VIG-01…05 (pedido do dono, 30/11/2026): regras de horário e equipe com data de início.
   "A partir de janeiro o horário muda: como fazer sem perder a escala passada e já montar a de janeiro?" */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const VIG = require('../../public/js/vigencia');

const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
const func = (abre = '10:00', fecha = '22:00', x = {}) => ({ ...Object.fromEntries(DIAS.map((d) => [d, { abre, fecha, fechado: false }])), ...x });
const equipe = (x = {}) => ({ funcionarios: 2, cargaSemanal: 44, escala: '6x1', intervalo: 60, capacidade: 4, pessoas: [{ nome: 'ANA' }, { nome: 'BIA' }], ...x });
const opCom = () => ({ funcionamento: func(), equipe: equipe(), vigencias: [
  { desde: '2027-03', funcionamento: func('09:00', '21:00'), equipe: equipe({ pessoas: [{ nome: 'ANA' }, { nome: 'CAU', vendedor: 'CAUANA' }] }) },
  { desde: '2027-01', funcionamento: func('11:00', '21:00', { dom: { abre: '14:00', fecha: '20:00', fechado: true } }), equipe: equipe() },
] });

test('ESC-VIG-01: cada mês usa as regras que valem nele — antes da primeira, as de base; depois, a mais recente que já começou', () => {
  const op = opCom();
  assert.strictEqual(VIG.opDoMes(op, '2026-12'), op, 'dezembro: as regras de antes (o próprio objeto)');
  assert.strictEqual(VIG.opDoMes(op, '2027-01').funcionamento.seg.abre, '11:00');
  assert.strictEqual(VIG.opDoMes(op, '2027-02').vigente, '2027-01', 'fevereiro continua com as de janeiro');
  assert.strictEqual(VIG.opDoMes(op, '2027-03').funcionamento.seg.abre, '09:00', 'a ordem salva não importa');
  assert.strictEqual(VIG.opDoMes(op, '2027-03-15').vigente, '2027-03', 'aceita a data inteira');
  assert.strictEqual(VIG.opDoMes({ funcionamento: func(), equipe: equipe() }, '2030-01').vigente, undefined, 'sem vigência: sempre as mesmas');
  assert.strictEqual(VIG.cfgDoDia({ id: 'l', operacao: op }, '2027-01-10').operacao.funcionamento.dom.fechado, true);
  assert.strictEqual(VIG.cfgDoDia({ id: 'l', operacao: op }, '2026-12-10').operacao, op);
  // as pessoas de todas as regras, a mais nova primeiro (o vendedor de quem só está nas novas também é achado)
  assert.deepStrictEqual(VIG.equipeTodas(op).pessoas.map((p) => p.nome), ['ANA', 'CAU', 'BIA']);
});

test('ESC-VIG-02: dia de loja aberta (meta de hoje) e horário de feriado seguem as regras do mês, no servidor e na tela', () => {
  const IND = require('../../src/indicadores');
  const op = opCom();
  assert.strictEqual(IND.lojaAberta({ id: 'l1', operacao: op }, '2026-12-06'), true, 'domingo de dezembro: aberto');
  assert.strictEqual(IND.lojaAberta({ id: 'l1', operacao: op }, '2027-01-10'), false, 'domingo de janeiro: fechado pelas regras novas');
  // tela: feriados.js + extras.js com vigencia.js
  const vm = require('vm');
  const ctx = vm.createContext({ console });
  vm.runInContext("var window = globalThis; var location = { pathname: '/', hash: '' }; var document = { addEventListener(){}, querySelector(){ return null; } };", ctx);
  for (const f of ['core.js', 'vigencia.js', 'feriados.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../../public/js', f), 'utf8'), ctx, { filename: f });
  const TS = vm.runInContext('TS', ctx);
  assert.strictEqual(TS.horarioFeriado({ operacao: op }, '2026-12-07').abre, '10:00', 'dezembro: o dia da semana de antes');
  assert.strictEqual(TS.horarioFeriado({ operacao: op }, '2027-01-11').abre, '11:00', 'janeiro: o das regras novas');
});

test('ESC-VIG-03: robô do WhatsApp — a janela de envio de cada dia usa o horário que vale no mês', () => {
  const ZF = require('../../src/zapfila');
  const loja = { operacao: opCom(), feriadosHorario: {} };
  const cfg = { horario: 'loja' };
  assert.deepStrictEqual(ZF.janelaDoDia(loja, cfg, '2026-12-07', 1), { das: '09:30', as: '21:30', origem: 'loja' }, 'segunda de dezembro: 10h às 22h');
  assert.deepStrictEqual(ZF.janelaDoDia(loja, cfg, '2027-01-11', 1), { das: '10:30', as: '20:30', origem: 'loja' }, 'segunda de janeiro: 11h às 21h');
  assert.strictEqual(ZF.janelaDoDia(loja, cfg, '2027-01-10', 0), null, 'domingo de janeiro fechado');
});

test('ESC-VIG-04: o servidor aceita regras por mês válidas, ordena, limpa e recusa mês repetido, formato errado e regra inválida', () => {
  const val = require('../../src/admin-api.js').validarOperacao;
  const o = opCom();
  o.vigencias[0].lixo = 1; o.vigente = '2027-01';
  assert.strictEqual(val(o, []), null);
  assert.deepStrictEqual(o.vigencias.map((v) => v.desde), ['2027-01', '2027-03'], 'em ordem');
  assert.strictEqual(o.vigencias[1].lixo, undefined, 'só desde, funcionamento e equipe');
  assert.strictEqual(o.vigente, undefined);
  const rep = opCom(); rep.vigencias[1].desde = '2027-03';
  assert.match(val(rep, []), /Já existem regras a partir de 03\/2027/);
  const fmt = opCom(); fmt.vigencias[0].desde = '03/2027';
  assert.match(val(fmt, []), /Mês de início das regras inválido/);
  const ruim = opCom(); ruim.vigencias[0].funcionamento.seg = { abre: '22:00', fecha: '10:00', fechado: false };
  assert.match(val(ruim, []), /^Regras a partir de 03\/2027: /);
  const vazio = opCom(); vazio.vigencias = [];
  assert.strictEqual(val(vazio, []), null); assert.strictEqual(vazio.vigencias, undefined, 'lista vazia some');
  // o vendedor de cada regra é conferido como o das regras de base
  const vend = opCom();
  assert.match(val(vend, [{ nome: 'ANA' }]), /Não é vendedor desta loja: CAUANA/);
  assert.strictEqual(val(opCom(), [{ nome: 'ANA' }], opCom()), null, 'o vendedor que já estava salvo continua aceito');
});

test('ESC-VIG-05: a vendedora não recebe os nomes da equipe das regras por mês; o pacote da tela carrega vigencia.js', () => {
  const srv = fs.readFileSync(path.join(__dirname, '../../server.js'), 'utf8');
  assert.match(srv, /vigencias: Array\.isArray\(m\.operacao\.vigencias\) \? m\.operacao\.vigencias\.map\(\(v\) => \(\{ \.\.\.v, equipe: v && v\.equipe \? \{ \.\.\.v\.equipe, nomes: undefined, pessoas: undefined \}/);
  assert.match(srv, /'core\.js', 'vigencia\.js',/);
});
