'use strict';
// HORA-XML-01 e HORA-ORDEM-01 (cupom 9030 do dono, 02/12/2026): o relatório de vendas do AppNext veio sem a hora de um
// cupom; ele aparecia no fim do dia, "sem hora". Agora o XML da nota dá a hora de emissão e, sem ela, o cupom fica na
// ordem do número.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hora-xml-'));
process.env.DATA_DIR = tmp;
process.env.CONFIG_FILE = path.join(tmp, 'lojas.json');
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja 1' }], usuarios: {} }));
const XB = require('../../src/xmlbase');
const RAIZ = path.join(__dirname, '../..');

test('HORA-XML-01: o robô tira a hora de Brasília do dhEmi do XML (com e sem fuso)', (t) => {
  if (spawnSync('python3', ['--version']).status !== 0) { t.skip('sem python3'); return; }
  // só a função pura: o arquivo importa coisas do coletor que aqui não estão, então ela é lida e executada à parte
  const py = fs.readFileSync(path.join(RAIZ, 'coletor/nextsoft_xml.py'), 'utf8');
  const fn = py.slice(py.indexOf('def hora_emissao('), py.indexOf('def ler_zip('));
  const prog = `import re, json\n${fn}\nprint(json.dumps([hora_emissao(x) for x in ['2026-12-02T09:47:12-03:00', '2026-12-02T12:47:12Z', '2026-12-02T01:10:00+00:00', '2026-12-02T09:05:00', '2026-12-02', '', None]]))`;
  const r = spawnSync('python3', ['-c', prog], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(r.stdout.trim()), ['09:47', '09:47', '22:10', '09:05', '', '', '']);
});

test('HORA-XML-01: a base de XML guarda a hora e devolve o minuto do dia por data|cupom (NFC-e primeiro)', () => {
  const ent = path.join(tmp, 'l1', 'entrada');
  fs.mkdirSync(ent, { recursive: true });
  const arq = path.join(ent, 'x_xml.json');
  fs.writeFileSync(arq, JSON.stringify({ de: '2026-12-02', ate: '2026-12-02', total: 3, notas: [
    { chave: 'a', cupom: 9030, data: '2026-12-02', hora: '10:42', cpf: '54755441153', mod: '65', serie: '1' },
    { chave: 'b', cupom: 9031, data: '2026-12-02', hora: '25:99', cpf: '11122233344', mod: '65', serie: '1' }, // hora inválida: ignorada
    { chave: 'c', cupom: 73, data: '2026-12-02', hora: '12:15', cnpj: '20964388000158', mod: '55', serie: '1' },
  ] }));
  XB.importar('l1', arq);
  const b = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(tmp, 'l1', 'base', 'xml.json.gz'))).toString('utf8'));
  assert.strictEqual(b.notas.a.h, '10:42');
  assert.ok(!('h' in b.notas.b), 'hora inválida não entra');
  const x = XB.ler('l1');
  assert.strictEqual(x.horas.get('2026-12-02|9030'), 10 * 60 + 42);
  assert.strictEqual(x.horas.get('2026-12-02|73'), 12 * 60 + 15);
  assert.ok(!x.horas.has('2026-12-02|9031'));
});

test('HORA-ORDEM-01: sem hora, o cupom fica na ordem do número (não no fim do dia)', () => {
  const vm = require('vm');
  const src = fs.readFileSync(path.join(RAIZ, 'public/js/pages.js'), 'utf8');
  const fn = src.slice(src.indexOf('  function ordemDoDia(cups) {'), src.indexOf('  TS.cupomOrdemDoDia = ordemDoDia;'));
  const ordem = vm.runInNewContext(`${fn}; ordemDoDia`);
  const c = (num, min) => ({ num, min });
  const nums = (l) => JSON.parse(JSON.stringify(ordem(l).map((x) => x.num))); // a lista vem de outro contexto (vm)
  // o caso do dono: o 9030 (primeiro do dia) sem hora ia para depois do 9046
  assert.deepStrictEqual(nums([c(9031, 711), c(9032, 712), c(9046, 1254), c(9030, null)]), [9030, 9031, 9032, 9046]);
  // no meio: logo depois do anterior que tem hora
  assert.deepStrictEqual(nums([c(9040, 1066), c(9042, 1130), c(9041, null)]), [9040, 9041, 9042]);
  // ninguém tem hora: pelo número
  assert.deepStrictEqual(nums([c(3, null), c(1, null), c(2, null)]), [1, 2, 3]);
});
