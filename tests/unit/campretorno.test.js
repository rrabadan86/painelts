'use strict';
// Campanhas: retorno só depois do envio, % sobre o prazo fechado e grupo de comparação (public/js/campretorno.js + src/campanhas.js)
const { test, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'campret-'));
process.env.DATA_DIR = tmp;
const C = require('../../src/config');
C.pastaLoja = (id) => path.join(tmp, 'lojas', id);
const CAMP = require('../../src/campanhas');
const R = require('../../public/js/campretorno');
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
// envio em 10/03/2026 às 15h de Brasília = dia 20522
const EM = '2026-03-10T18:00:00.000Z', E = R.diaDe(EM);
const item = (o = {}) => ({ cpf: '1', st: 'e', em: EM, ...o });

test('CAMP-RET-01 só conta compra DEPOIS do envio: a do mesmo dia (antes era "voltou") e as anteriores ficam de fora', () => {
  assert.strictEqual(E, Math.floor(Date.UTC(2026, 2, 10) / 864e5));
  // comprou de manhã no dia do envio (antes da mensagem): antes contava como retorno de R$ 80; agora não
  let x = R.retornoItem(item(), [{ day: E, vt: 80 }], 30, E + 40);
  assert.strictEqual(x.voltou, false); assert.strictEqual(x.vt, 0); assert.strictEqual(x.primeira, null);
  // do dia seguinte até o último dia do prazo conta; um dia depois do prazo, não
  x = R.retornoItem(item(), [{ day: E - 3, vt: 10 }, { day: E, vt: 80 }, { day: E + 1, vt: 50 }, { day: E + 30, vt: 20 }, { day: E + 31, vt: 99 }], 30, E + 40);
  assert.strictEqual(x.voltou, true); assert.strictEqual(x.vt, 70); assert.strictEqual(x.primeira, E + 1);
  // com a hora da compra: no mesmo dia vale só a que foi depois da hora do envio
  x = R.retornoItem(item(), [{ day: E, vt: 30, em: '2026-03-10T14:00:00.000Z' }, { day: E, vt: 45, em: '2026-03-10T20:30:00.000Z' }], 30, E + 40);
  assert.strictEqual(x.voltou, true); assert.strictEqual(x.vt, 45);
  // envio às 22h de Brasília (já é dia seguinte em UTC): o dia do envio é o de Brasília
  assert.strictEqual(R.diaDe('2026-03-11T01:00:00.000Z'), E);
  // pendente, pulado ou sem data: sem retorno
  assert.strictEqual(R.retornoItem(item({ st: 'p' }), [], 30, E), null);
  assert.strictEqual(R.retornoItem(item({ st: 'x' }), [], 30, E), null);
  assert.strictEqual(R.retornoItem(item({ em: undefined }), [], 30, E), null);
});

test('CAMP-RET-02 prazo: fechado só depois do último dia; "ainda no prazo" fica separado', () => {
  assert.strictEqual(R.retornoItem(item(), [], 30, E + 30).aberto, true); // o último dia ainda não acabou
  assert.strictEqual(R.retornoItem(item(), [], 30, E + 31).fechado, true);
});

test('CAMP-RET-03 "% voltaram" = voltaram ÷ enviados com o prazo fechado (antes: ÷ todos os enviados)', () => {
  // 10 enviados há 40 dias (prazo fechado), 3 voltaram; 10 enviados há 5 dias (no prazo), 1 já voltou
  const lista = [], cup = {};
  for (let k = 0; k < 10; k++) { lista.push({ cpf: 'a' + k, st: 'e', em: EM }); if (k < 3) cup['a' + k] = [{ day: E + 5, vt: 100 }]; }
  const NOVO = new Date(Date.parse(EM) + 35 * 864e5).toISOString();
  for (let k = 0; k < 10; k++) { lista.push({ cpf: 'b' + k, st: 'e', em: NOVO }); if (k < 1) cup['b' + k] = [{ day: E + 37, vt: 60 }]; }
  lista.push({ cpf: 'p', st: 'p' }, { cpf: 'o', st: 'o', em: EM }, { cpf: 'x', st: 'x', em: EM });
  const s = R.resumo(lista, (cpf) => cup[cpf] || [], 30, E + 40);
  assert.deepStrictEqual([s.total, s.env, s.pend, s.opt, s.pul, s.comp], [23, 20, 1, 1, 1, 0]);
  assert.deepStrictEqual([s.rec.fechados, s.rec.abertos, s.rec.voltFech, s.rec.voltAbertos, s.rec.volt], [10, 10, 3, 1, 4]);
  perto(s.rec.taxa, 0.3); // antes: 4 ÷ 20 = 20%
  perto(s.rec.gasto, 30); // R$ 300 ÷ 10 clientes de prazo fechado
  assert.strictEqual(s.rec.vt, 360);
  assert.strictEqual(s.efeito, null); // sem grupo de comparação
  // ninguém com prazo fechado: sem % (não vira 0%)
  assert.strictEqual(R.resumo(lista.slice(10, 20), () => [], 30, E + 40).rec.taxa, null);
});

test('CAMP-RET-04 efeito da campanha = quem recebeu − quem não recebeu, na mesma janela; "poucos dados" abaixo de 20', () => {
  const lista = [], cup = {};
  // 100 receberam: 30 voltaram gastando R$ 100 cada (30%, R$ 30 por cliente)
  for (let k = 0; k < 100; k++) { lista.push({ cpf: 'e' + k, st: 'e', em: EM }); if (k < 30) cup['e' + k] = [{ day: E + 3, vt: 100 }]; }
  // 25 ficaram sem mensagem: 5 voltaram gastando R$ 100 cada (20%, R$ 20 por cliente)
  for (let k = 0; k < 25; k++) { lista.push({ cpf: 'c' + k, st: 'c', em: EM }); if (k < 5) cup['c' + k] = [{ day: E + 3, vt: 100 }]; }
  const s = R.resumo(lista, (cpf) => cup[cpf] || [], 30, E + 40);
  assert.strictEqual(s.comp, 25); assert.strictEqual(s.env, 100);
  perto(s.rec.taxa, 0.3); perto(s.ctl.taxa, 0.2);
  perto(s.efeito.taxa, 0.1); // +10 pontos
  perto(s.efeito.gasto, 10); // R$ 10 a mais por cliente
  perto(s.efeito.vendasAMais, 1000); // × 100 que receberam (o "faturamento do retorno" bruto seria R$ 3.000)
  assert.strictEqual(s.efeito.poucos, false);
  // grupo de comparação com 19 de prazo fechado: poucos dados
  const menor = lista.filter((x) => x.st === 'e' || +x.cpf.slice(1) < 19);
  assert.strictEqual(R.resumo(menor, (cpf) => cup[cpf] || [], 30, E + 40).efeito.poucos, true);
  // comparação ainda no prazo: sem efeito para mostrar
  assert.strictEqual(R.resumo(lista, (cpf) => cup[cpf] || [], 30, E + 10).efeito, null);
});

test('CAMP-CMP-01 sorteio estável por CPF + campanha: cerca de 10%, só em lista com 50+ e só entre pendentes', () => {
  const cpfs = Array.from({ length: 2000 }, (_, k) => String(10000000000 + k * 7919));
  const n = cpfs.filter((c) => R.noGrupo('camp1', c)).length;
  assert.ok(n > 150 && n < 250, `esperava perto de 200 em 2000, deu ${n}`);
  assert.strictEqual(R.noGrupo('camp1', cpfs[0]), R.noGrupo('camp1', cpfs[0])); // sempre a mesma resposta
  assert.notDeepStrictEqual(cpfs.map((c) => R.noGrupo('camp1', c)), cpfs.map((c) => R.noGrupo('camp2', c))); // outra campanha, outro sorteio
  const lista = cpfs.slice(0, 200).map((cpf) => ({ cpf, nome: 'x', st: 'p' }));
  const sep = R.separar(lista, 'camp1', { ligado: true, em: EM });
  const c = sep.filter((x) => x.st === 'c');
  assert.ok(c.length >= 8 && c.length <= 35, String(c.length));
  assert.ok(c.every((x) => x.em === EM));
  assert.strictEqual(sep.length, 200);
  // desligado ou lista com menos de 50: ninguém
  assert.ok(R.separar(lista, 'camp1', { ligado: false, em: EM }).every((x) => x.st === 'p'));
  assert.ok(R.separar(lista.slice(0, 49), 'camp1', { ligado: true, em: EM }).every((x) => x.st === 'p'));
  // quem já foi enviado não é mexido
  const env = lista.map((x) => ({ ...x, st: 'e' }));
  assert.ok(R.separar(env, 'camp1', { ligado: true, em: EM }).every((x) => x.st === 'e'));
});

test('CAMP-CMP-02 servidor: cria o grupo ao criar a lista, na lista nova da recorrente e ao refazer; "c" não pode ser marcado', () => {
  const lista = Array.from({ length: 120 }, (_, k) => ({ cpf: String(20000000000 + k * 104729), nome: 'Cliente ' + k }));
  const r = CAMP.criar('cmp', { nome: 'Volta', mensagem: 'Oi {nome}', recorrente: 'semanal', lista }, 'adm');
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.ok.comparar, true, 'campanha nova: padrão ligado');
  const l0 = r.ok.rodadas[0].lista, c0 = l0.filter((x) => x.st === 'c');
  assert.ok(c0.length >= 3 && c0.length <= 25, String(c0.length));
  assert.strictEqual(l0.filter((x) => x.st === 'p').length + c0.length, 120);
  assert.ok(c0.every((x) => x.em === r.ok.rodadas[0].em && R.noGrupo(r.ok.id, x.cpf)));
  // não dá para enviar, pular nem voltar para a fila quem é do grupo de comparação
  for (const st of ['e', 'p', 'x', 'o']) assert.match(CAMP.marcar('cmp', r.ok.id, r.ok.rodadas[0].id, c0[0].cpf, st, 'adm').erro, /grupo de comparação/);
  assert.strictEqual(CAMP.marcar('cmp', r.ok.id, r.ok.rodadas[0].id, c0[0].cpf, 'c', 'adm').erro, 'Situação inválida.');
  const pend = l0.find((x) => x.st === 'p');
  assert.strictEqual(CAMP.marcar('cmp', r.ok.id, r.ok.rodadas[0].id, pend.cpf, 'c', 'adm').erro, 'Situação inválida.'); // ninguém entra no grupo à mão
  // lista nova da recorrente: os mesmos clientes ficam no grupo (sorteio estável)
  const t1 = Date.parse(r.ok.rodadas[0].em) + 8 * 864e5;
  const n = CAMP.novaRodada('cmp', r.ok.id, lista, 'robô', t1);
  assert.deepStrictEqual(n.ok.rodadas[0].lista.filter((x) => x.st === 'c').map((x) => x.cpf), c0.map((x) => x.cpf));
  // refazer a lista: quem é "c" continua; pendente novo passa pelo mesmo sorteio
  const z = CAMP.refazerLista('cmp', r.ok.id, n.ok.rodadas[0].id, lista.slice(0, 80));
  const lz = z.ok.rodadas[0].lista;
  assert.ok(lz.filter((x) => x.st === 'c').length >= c0.length);
  assert.ok(lz.filter((x) => x.st === 'p').every((x) => !R.noGrupo(r.ok.id, x.cpf)));
  // desligado na criação: ninguém; campanha antiga (sem o campo) continua sem grupo ao editar outra coisa
  const s = CAMP.criar('cmp', { nome: 'Sem', mensagem: 'Oi', comparar: false, lista }, 'adm');
  assert.strictEqual(s.ok.comparar, false);
  assert.ok(s.ok.rodadas[0].lista.every((x) => x.st === 'p'));
  assert.strictEqual(CAMP.dadosOk({ nome: 'Outro nome' }, { id: 'velha', nome: 'Velha', mensagem: 'Oi', janela: 30 }).ok.comparar, false);
  assert.strictEqual(CAMP.alterar('cmp', s.ok.id, { comparar: true }).ok.comparar, true);
  // lista pequena: sem grupo, mesmo ligado
  const p = CAMP.criar('cmp', { nome: 'Pequena', mensagem: 'Oi', lista: lista.slice(0, 49) }, 'adm');
  assert.ok(p.ok.rodadas[0].lista.every((x) => x.st === 'p'));
});

test('CAMP-CMP-03 campanha que se repete, criada antes do grupo de comparação: passa a guardar os 10% na próxima lista; lista única antiga não muda', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cmp-'));
  process.env.DATA_DIR = tmp;
  for (const k of Object.keys(require.cache)) if (/src[\\/](campanhas|config)\.js$/.test(k)) delete require.cache[k];
  const C = require('../../src/config'), CAMP = require('../../src/campanhas');
  const dir = path.join(C.pastaLoja('lz'), 'clientes');
  const achar = () => { const base = C.pastaLoja('lz'); const out = []; const anda = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) anda(p); else out.push(p); } }; try { anda(base); } catch { /* vazio */ } return out; };
  // cria uma campanha nova só para descobrir onde o arquivo fica, depois grava o formato antigo (sem "comparar")
  const lista = Array.from({ length: 60 }, (_, i) => ({ cpf: String(10000000000 + i), nome: 'C' + i }));
  CAMP.criar('lz', { nome: 'X', mensagem: 'oi', lista }, 'dono');
  const arq = achar().find((f) => /campanha/i.test(f));
  assert.ok(arq, 'arquivo das campanhas');
  const antigas = [{ id: 'rec1', nome: 'Toda semana', mensagem: 'oi', recorrente: 'semanal', ativa: true, filtros: {}, rodadas: [{ id: 'r0', em: '2026-01-01T12:00:00.000Z', lista: [] }] },
    { id: 'uni1', nome: 'Única', mensagem: 'oi', recorrente: '', ativa: true, filtros: {}, rodadas: [{ id: 'r0', em: '2026-01-01T12:00:00.000Z', lista: [] }] },
    { id: 'rec2', nome: 'Desmarcada', mensagem: 'oi', recorrente: 'mensal', comparar: false, ativa: true, filtros: {}, rodadas: [{ id: 'r0', em: '2026-01-01T12:00:00.000Z', lista: [] }] }];
  fs.writeFileSync(arq, JSON.stringify(antigas));
  const lidas = Object.fromEntries(CAMP.ler('lz').map((c) => [c.id, c.comparar]));
  assert.deepEqual(lidas, { rec1: true, uni1: undefined, rec2: false });
  const r = CAMP.novaRodada('lz', 'rec1', lista, 'robô', Date.parse('2026-11-20T12:00:00Z'));
  const nova = r.ok.rodadas[0].lista;
  assert.ok(nova.some((x) => x.st === 'c'), 'a lista nova tem grupo de comparação');
  assert.ok(nova.filter((x) => x.st === 'c').length <= 12);
  fs.rmSync(tmp, { recursive: true, force: true });
  void dir;
});

test('CAMP-TOT-01 retorno de todas as campanhas: a mesma compra e o mesmo cliente contam uma vez só', () => {
  const k1 = { day: E + 2, vt: 100 }, k2 = { day: E + 20, vt: 50 }, k3 = { day: E + 5, vt: 70 };
  const cup = { 1: [k1, k2], 2: [k3], 3: [], 4: [{ day: E + 3, vt: 40 }] };
  const cuponsDe = (cpf) => cup[cpf] || [];
  const A = { janela: 30, rodadas: [{ lista: [item({ cpf: '1' }), item({ cpf: '2' }), item({ cpf: '3' }), { cpf: '9', st: 'p' }] }] };
  // a cliente 1 recebeu também a campanha B, 1 dia depois: as compras de R$ 100 e R$ 50 são retorno das duas, mas no total entram uma vez
  const B = { janela: 30, rodadas: [{ lista: [item({ cpf: '1', em: '2026-03-11T18:00:00.000Z' }), item({ cpf: '4', st: 'c' }), item({ cpf: '2', st: 'c' })] }] };
  const g = R.geral([A, B], cuponsDe, E + 40);
  assert.strictEqual(g.campanhas, 2);
  assert.strictEqual(g.rec.n, 3); // 1, 2, 3 (a 1 conta uma vez)
  assert.strictEqual(g.rec.volt, 2);
  assert.strictEqual(g.rec.vt, 220); // 100 + 50 + 70, sem repetir os 150 da campanha B
  assert.strictEqual(g.rec.fechados, 3); perto(g.rec.taxa, 2 / 3);
  // cada campanha sozinha conta a compra (é retorno dela): 100 + 50
  assert.strictEqual(R.resumo(B.rodadas[0].lista, cuponsDe, 30, E + 40).rec.vt, 150);
  // comparação no total: quem recebeu alguma campanha (a 2) não entra; fica a 4, que voltou
  assert.strictEqual(g.ctl.n, 1); assert.strictEqual(g.ctl.voltFech, 1);
  // efeito (CAMP-RET-EFE-01): campanha por campanha — só a B tem comparação: 1 de 1 que recebeu × 2 de 2 sem mensagem
  // (a 2 é do grupo de comparação da B: o sorteio é da campanha) → 0 ponto. Antes: taxa geral − comparação = 2/3 − 1
  perto(g.efeito, 0); assert.strictEqual(g.efeitoCamps, 1); assert.strictEqual(g.poucos, true);
  // prazo aberto: entra no faturamento, não no %
  const h = R.geral([A], cuponsDe, E + 10);
  assert.strictEqual(h.rec.fechados, 0); assert.strictEqual(h.rec.taxa, null); assert.strictEqual(h.rec.vt, 220);
  // período: só envios com o dia no período
  assert.strictEqual(R.geral([A, B], cuponsDe, E + 40, (d) => d > E).rec.n, 1);
  assert.strictEqual(R.geral([], cuponsDe, E).campanhas, 0);
});

test('CAMP-RET-LISTA-01: a lista de quem voltou tem uma linha por compra contada (a mesma soma do faturamento), com a campanha que a conta', () => {
  const k1 = { day: E + 2, vt: 100, cupom: 501 }, k2 = { day: E + 20, vt: 50, cupom: 777 }, k3 = { day: E + 5, vt: 70, cupom: 'A9' };
  const cup = { 1: [k1, k2], 2: [k3], 3: [] };
  const cuponsDe = (cpf) => cup[cpf] || [];
  const A = { nome: 'Sumidos', janela: 30, rodadas: [{ lista: [item({ cpf: '1' }), item({ cpf: '2' }), item({ cpf: '3' })] }] };
  const B = { nome: 'Aniversário', janela: 30, rodadas: [{ lista: [item({ cpf: '1', em: '2026-03-11T18:00:00.000Z' })] }] };
  const g = R.geral([A, B], cuponsDe, E + 40);
  const l = g.rec.compras;
  assert.strictEqual(l.length, 3, 'cada compra uma vez (a cliente 1 recebeu as duas)');
  assert.strictEqual(l.reduce((s, x) => s + x.vt, 0), g.rec.vt);
  assert.strictEqual(new Set(l.map((x) => x.cpf)).size, g.rec.volt);
  // a compra é da campanha que chegou primeiro
  assert.deepStrictEqual(l.filter((x) => x.cpf === '1').map((x) => [x.campanha, x.cupom, x.vt]).sort(), [['Sumidos', '501', 100], ['Sumidos', '777', 50]]);
  assert.deepStrictEqual(l.find((x) => x.cpf === '2'), { cpf: '2', campanha: 'Sumidos', envio: E, envioEm: EM, day: E + 5, em: null, cupom: 'A9', vt: 70 });
  // CAMP-RET-APOS-01: a compra leva a hora do envio (para a linha do tempo) e a da venda quando o cupom tem
  assert.ok(l.every((x) => 'envioEm' in x && 'em' in x));
});

test('CAMP-RET-DIAS-02: compra antiga só no FIXE (sem cupom ligado) conta como compra anterior; outra loja e anulada não', () => {
  const cli = { cupons: [{ day: 21000 }] };
  const fx = { movs: [
    { tipo: 'compra', day: 19727, propria: true },              // 05/01/2024, histórico antigo do FIXE
    { tipo: 'pontos', day: 19731, propria: true },              // 09/01/2024, "Só no FIXE"
    { tipo: 'pontos', day: 19800, propria: false, loja: 'X' },  // outra loja da rede: não é desta loja
    { tipo: 'pontos', day: 19900, propria: true, anulado: true },
    { tipo: 'resgate', day: 19950, propria: true },
  ] };
  // a 1ª compra com CPF (dia 21000): antes dela só as do FIXE → 09/01/2024
  assert.strictEqual(R.compraAnterior(cli, fx, 21000), 19731);
  // sem o FIXE seria "primeira compra"
  assert.strictEqual(R.compraAnterior(cli, null, 21000), null);
  // a seguinte usa o cupom mais recente
  assert.strictEqual(R.compraAnterior(cli, fx, 21010), 21000);
  // cliente só do FIXE (sem cupons)
  assert.strictEqual(R.compraAnterior(null, fx, 21000), 19731);
  assert.strictEqual(R.compraAnterior(null, null, 21000), null);
});

test('CAMP-RET-PRIM-01: a taxa mede cada cliente na janela da PRIMEIRA mensagem (antes: só quando fechava a última, e a taxa subia sozinha)', () => {
  const dia = (d) => new Date(d * 864e5 + 18 * 3600e3).toISOString(); // 15h de Brasília do dia d
  // campanha mensal (prazo 30): 40 clientes; metade volta 10 dias depois da 1ª mensagem e sai das listas seguintes;
  // a outra metade não volta e recebe de novo todo mês (6 listas). Antes: só os que voltaram "fechavam" → taxa 100%
  const rodadas = [], cup = {};
  for (let k = 0; k < 40; k += 2) cup['x' + k] = [{ day: E + 10, vt: 100 }];
  for (let m = 0; m < 6; m++) rodadas.push({ lista: Array.from({ length: 40 }, (_, k) => 'x' + k).filter((c) => m === 0 || !cup[c]).map((cpf) => ({ cpf, st: 'e', em: dia(E + 30 * m) })) });
  let g = R.geral([{ janela: 30, rodadas }], (c) => cup[c] || [], E + 155);
  assert.strictEqual(g.rec.n, 40); assert.strictEqual(g.rec.fechados, 40); assert.strictEqual(g.rec.voltFech, 20);
  perto(g.rec.taxa, 0.5);
  assert.strictEqual(g.rec.volt1, 20); assert.strictEqual(g.rec.volt, 20);
  // o cenário do antigo CAMP-RET-ULT-01: A no dia E (prazo 28), B no dia E+28 (prazo 28); a 1 compra no dia E+40 (só no prazo da B)
  const k = { day: E + 40, vt: 90 };
  const cuponsDe = (cpf) => (cpf === '1' ? [k] : []);
  const A = { janela: 28, rodadas: [{ lista: [{ cpf: '1', st: 'e', em: dia(E) }, { cpf: '2', st: 'e', em: dia(E) }] }] };
  const B = { janela: 28, rodadas: [{ lista: [{ cpf: '1', st: 'e', em: dia(E + 28) }] }] };
  // dia E+35: o prazo da 1ª mensagem (A) já fechou para as duas, e nenhuma comprou nele → 0 de 2
  g = R.geral([A, B], cuponsDe, E + 35);
  assert.strictEqual(g.rec.fechados, 2); assert.strictEqual(g.rec.voltFech, 0);
  // dia E+60: a 1 comprou no prazo da B — entra no "Voltaram" e no faturamento, não na taxa (fora da janela da 1ª mensagem)
  g = R.geral([A, B], cuponsDe, E + 60);
  assert.strictEqual(g.rec.fechados, 2); assert.strictEqual(g.rec.voltFech, 0); perto(g.rec.taxa, 0);
  assert.strictEqual(g.rec.volt, 1); assert.strictEqual(g.rec.vt, 90); assert.strictEqual(g.rec.volt1, 0);
  assert.strictEqual(g.rec.compras.length, 1); assert.strictEqual(g.rec.compras[0].envio, E + 28);
  // ainda no prazo da 1ª mensagem: fora dos fechados; a compra já conta na parcial (volt1 ÷ n)
  g = R.geral([A, B], (cpf) => (cpf === '2' ? [{ day: E + 5, vt: 30 }] : []), E + 10);
  assert.strictEqual(g.rec.fechados, 0); assert.strictEqual(g.rec.volt1, 1); assert.strictEqual(g.rec.n, 2);
});

test('CAMP-RET-PRIM-01: duas mensagens no mesmo dia — a primeira é a de hora mais cedo', () => {
  const cup = { 1: [{ day: E + 20, vt: 10 }] };
  const A = { janela: 30, rodadas: [{ lista: [{ cpf: '1', st: 'e', em: '2026-03-10T20:00:00.000Z' }] }] }; // 17h
  const B = { janela: 7, rodadas: [{ lista: [{ cpf: '1', st: 'e', em: '2026-03-10T12:00:00.000Z' }] }] };  // 9h, prazo 7
  const g = R.geral([A, B], (c) => cup[c] || [], E + 40);
  assert.strictEqual(g.rec.fechados, 1); assert.strictEqual(g.rec.voltFech, 0, 'mede na janela de 7 dias da B (a primeira)');
  assert.strictEqual(g.rec.volt, 1);
});

test('CAMP-RET-EFE-01: efeito campanha por campanha, ponderado pelos de prazo fechado (antes comparava janelas de tamanhos diferentes)', () => {
  const dia = (d) => new Date(d * 864e5 + 18 * 3600e3).toISOString();
  // mensagem sem efeito: todos compram 45 dias depois da 1ª lista. Quem recebeu também ganhou a campanha B (dia E+30):
  // na conta antiga a taxa de quem recebeu "via" a compra pela B e a comparação (só da A) não → efeito +100 pontos
  const A = { janela: 30, rodadas: [{ lista: [] }] }, B = { janela: 30, rodadas: [{ lista: [] }] }, cup = {};
  for (let k = 0; k < 40; k++) { A.rodadas[0].lista.push({ cpf: 'r' + k, st: 'e', em: dia(E) }); B.rodadas[0].lista.push({ cpf: 'r' + k, st: 'e', em: dia(E + 30) }); cup['r' + k] = [{ day: E + 45, vt: 100 }]; }
  for (let k = 0; k < 40; k++) { A.rodadas[0].lista.push({ cpf: 'c' + k, st: 'c', em: dia(E) }); cup['c' + k] = [{ day: E + 45, vt: 100 }]; }
  let g = R.geral([A, B], (c) => cup[c] || [], E + 200);
  perto(g.efeito, 0); assert.strictEqual(g.poucos, false); assert.strictEqual(g.efeitoCamps, 1);
  // duas campanhas com comparação: +20 pontos (30 fechados) e −10 pontos (10 fechados) → (20×30 − 10×10) ÷ 40 = +12,5
  const mk = (nome, nR, vR, nC, vC, d0) => {
    const l = [];
    for (let k = 0; k < nR; k++) { const cpf = nome + 'r' + k; l.push({ cpf, st: 'e', em: dia(d0) }); if (k < vR) cup[cpf] = [{ day: d0 + 3, vt: 10 }]; }
    for (let k = 0; k < nC; k++) { const cpf = nome + 'c' + k; l.push({ cpf, st: 'c', em: dia(d0) }); if (k < vC) cup[cpf] = [{ day: d0 + 3, vt: 10 }]; }
    return { nome, janela: 30, rodadas: [{ lista: l }] };
  };
  const X = mk('X', 30, 15, 10, 3, E), Y = mk('Y', 10, 2, 10, 3, E + 5); // X: 50% × 30%; Y: 20% × 30%
  g = R.geral([X, Y], (c) => cup[c] || [], E + 100);
  perto(g.efeito, (0.2 * 30 - 0.1 * 10) / 40); assert.strictEqual(g.efeitoCamps, 2);
  assert.strictEqual(g.poucos, false); // 40 que receberam e 20 de comparação, somando as campanhas
  // poucos dados: a soma dos grupos de comparação abaixo de MIN_GRUPO
  g = R.geral([X], (c) => cup[c] || [], E + 100);
  assert.strictEqual(g.poucos, true);
  // comparação ainda no prazo ou campanha sem comparação: sem efeito
  assert.strictEqual(R.geral([X], (c) => cup[c] || [], E + 10).efeito, null);
  assert.strictEqual(R.geral([B], (c) => cup[c] || [], E + 200).efeito, null);
});

test('CAMP-RET-COL-01: a coluna "Voltaram" da lista de campanhas soma todas as listas (antes só a de hoje: a diária ficava sempre "ainda no prazo")', () => {
  const H = E + 100, dia = (d) => new Date(d * 864e5 + 18 * 3600e3).toISOString();
  // campanha diária: a lista de hoje (rodadas[0]) e uma de 60 dias atrás, em que 9 de 30 voltaram
  const hoje = Array.from({ length: 30 }, (_, k) => ({ cpf: 'h' + k, st: 'e', em: dia(H) }));
  const antiga = Array.from({ length: 30 }, (_, k) => ({ cpf: 'a' + k, st: 'e', em: dia(H - 60) }));
  const cup = (c) => (c.startsWith('a') && +c.slice(1) < 9 ? [{ day: H - 50, vt: 80 }] : []);
  const camp = { nome: 'Todo dia', janela: 30, recorrente: 'diaria', rodadas: [{ lista: hoje }, { lista: antiga }] };
  assert.strictEqual(R.resumo(camp.rodadas[0].lista, cup, 30, H).rec.taxa, null, 'só a lista de hoje: nunca fecha');
  const g = R.geral([camp], cup, H).rec;
  perto(g.taxa, 0.3); assert.strictEqual(g.fechados, 30); assert.strictEqual(g.voltFech, 9);
  // a tela usa essa conta (todas as listas da campanha, sem o filtro de período) e o ⓘ diz isso
  const src = fs.readFileSync(path.join(__dirname, '../../public/js/campanhas.js'), 'utf8');
  const pintar = src.slice(src.indexOf('function pintarLista('), src.indexOf('const tabC = '));
  assert.match(pintar, /TS\.campRetorno\.geral\(\[c\], cuponsDe, dia\(\)\)/);
  assert.doesNotMatch(pintar, /voltou: s\.rec\.taxa/);
  const col = src.slice(src.indexOf("{ key: 'voltou', label: 'Voltaram'"), src.indexOf("rows: rowsC"));
  assert.match(col, /todas as listas/);
});
