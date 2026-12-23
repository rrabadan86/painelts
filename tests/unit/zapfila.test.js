'use strict';
// Robô do WhatsApp das campanhas: a fila (todas as travas ficam no servidor) e o laço de envio, com um robô de mentira.
// Nada sai daqui: o "serviço zap" é um objeto (ou um servidor HTTP local) que só anota o que recebeu.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zap-'));
process.env.DATA_DIR = tmp;
process.env.CONFIG_FILE = path.join(tmp, 'lojas.json');
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({ lojas: [{ id: 'l1', nome: 'Loja Um', wppIntervalo: 21 }], usuarios: {} }));
const C = require('../../src/config');
const CAMP = require('../../src/campanhas');
const ZF = require('../../src/zapfila');
const ZL = require('../../src/zaplaco');
const M = require('../../public/js/msgwpp');
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

// quarta-feira, 4 de março de 2026, 10:00 em Brasília
const QUARTA_10H = Date.parse('2026-03-04T13:00:00Z');
const DIA = 864e5, MIN = 60e3;
const CPF = ['11111111111', '22222222222', '33333333333', '44444444444'];
const NUM = ['5562911110001', '5562911110002', '5562911110003', '5562911110004'];
const valores = (nome) => ({ nome, nomecompleto: nome + ' Silva', loja: 'Loja Um', cha: 'Earl Grey', ultimocha: 'Sencha', pacote: '100g', vendedora: 'Ana', pontos: '1.250', vence: '31/03/2026', vencepts: '300', ultimacompra: '10/01/2026', dias: '53', aniversario: '12/05', visitas: '8' });
const camp = (id, o = {}) => ({ id, nome: 'Pontos ' + id, mensagem: '{saudacao}, {nome}! Você tem {pontos} pontos na {loja}.', variacoes: [], limiteDia: 20, janela: 30, recorrente: '', ativa: true, robo: true, filtros: {}, criadaEm: '2026-03-01T12:00:00.000Z',
  rodadas: [{ id: 'r' + id, em: '2026-03-01T12:00:00.000Z', lista: CPF.slice(0, 3).map((cpf, k) => ({ cpf, nome: 'Cliente ' + (k + 1), st: 'p' })) }], ...o });
const prep = (c, agora = QUARTA_10H, mudar = {}) => ({ em: new Date(agora - 3600e3).toISOString(), por: 'dono', rodada: c.rodadas[0].id,
  itens: Object.fromEntries(c.rodadas[0].lista.map((it) => { const k = CPF.indexOf(it.cpf); return [it.cpf, { para: NUM[k], v: valores('Cliente' + (k + 1)), ...(mudar[it.cpf] || {}) }]; })) });
/** tudo certo para enviar: ligado, quarta às 10h, uma campanha do robô com três pendentes conferidos */
const cena = (o = {}) => {
  const c = camp('a');
  return { cfg: { ...ZF.PADRAO }, estado: { ligado: true, pausa: null, proximoEm: null, dia: null, enviadosDia: 0 }, campanhas: [c], contatos: {}, preparo: { a: prep(c) }, naoquer: {}, enviados: {}, intervalo: 21, agora: QUARTA_10H, ...o };
};

// ---------- a fila: conta pura ----------
test('envia para o primeiro pendente, com o texto e o número iguais aos do envio manual', () => {
  const s = cena();
  const d = ZF.decidir(s);
  assert.deepStrictEqual(d.marcar, []);
  assert.strictEqual(d.msg.cliente.cpf, CPF[0]);
  assert.strictEqual(d.msg.para, NUM[0]);
  assert.strictEqual(d.msg.texto, 'Bom dia, Cliente1! Você tem 1.250 pontos na Loja Um.');
  // o envio manual monta com a mesma função e os mesmos valores (clientes.js → TS.msgWpp.montar)
  assert.strictEqual(d.msg.texto, M.montar(s.campanhas[0].mensagem, { ...valores('Cliente1'), saudacao: 'Bom dia' }, M.extras(s.campanhas[0])));
  assert.strictEqual(d.msg.id, 'a-ra-' + CPF[0]);
  assert.strictEqual(d.msg.v, null);
});

test('a tela usa a mesma montagem: clientes.js e campanhas.js chamam o módulo comum', () => {
  const cli = fs.readFileSync(path.join(__dirname, '../../public/js/clientes.js'), 'utf8');
  const cp = fs.readFileSync(path.join(__dirname, '../../public/js/campanhas.js'), 'utf8');
  assert.match(cli, /const textoWpp = \(modelo, c\) => TS\.msgWpp\.montar\(modelo\.texto, valoresWpp\(c\)\)/);
  assert.match(cli, /texto: \(txt, c, extra = \{\}\) => TS\.msgWpp\.montar\(txt, valoresWpp\(c\), extra\)/);
  assert.match(cp, /TS\.msgWpp\.bloqueio\(/);
  assert.match(cp, /TS\.msgWpp\.variacaoDaVez\(/);
  // a conta antiga da tela (regex + espaços duplos + extras) dá o mesmo resultado
  const antiga = (texto, v, extra) => { let t = texto.replace(/\{([a-z]+)\}/g, (m, k) => (k in v ? v[k] : m)).replace(/ {2,}/g, ' '); for (const [k, x] of Object.entries(extra)) t = t.split('{' + k + '}').join(x); return t; };
  const v = { ...valores('Bia'), pacote: '', saudacao: 'Boa tarde' };
  for (const t of ['Oi, {nome}! Leve {pacote}  de {cha}.', '{saudacao}, {nomecompleto}: {produto} chegou. {naoexiste}', 'Sem campos', '{pontos} pts vencem em {vence} ({vencepts})'])
    assert.strictEqual(M.montar(t, v, { produto: 'Sencha 100G' }), antiga(t, v, { produto: 'Sencha 100G' }));
});

test('telefone: o número do robô sai do mesmo link wa.me do envio manual', () => {
  assert.strictEqual(M.paraDoLink(M.linkDoCelular('(62) 99999-8888')), '5562999998888');
  assert.strictEqual(M.paraDoLink(M.linkDoCelular('5562999998888')), '5562999998888');
  assert.strictEqual(M.paraDoLink(M.linkDoCelular('6233334444')), '556233334444');
  assert.strictEqual(M.linkDoCelular('99998888'), null, 'sem DDD não tem link');
  assert.strictEqual(M.paraDoLink('#demo'), null, 'na apresentação não há número');
  assert.strictEqual(M.paraDoLink(null), null);
});

test('saudação pela hora de Brasília e {produto} pelos critérios da campanha', () => {
  const c = camp('a', { mensagem: '{saudacao}! Chegou {produto}.', filtros: { produtos: ['Sencha 100G', '~earl grey'] } });
  const tarde = QUARTA_10H + 5 * 3600e3; // 15:00
  const d = ZF.decidir(cena({ campanhas: [c], preparo: { a: prep(c, tarde) }, agora: tarde }));
  assert.strictEqual(d.msg.texto, 'Boa tarde! Chegou Sencha 100G e earl grey.');
});

test('desligado ou pausado: não envia', () => {
  assert.strictEqual(ZF.decidir(cena({ estado: { ligado: false } })).motivo, 'desligado');
  const d = ZF.decidir(cena({ estado: { ligado: true, pausa: { auto: true, em: 'x' } } }));
  assert.strictEqual(d.motivo, 'pausado');
  assert.strictEqual(d.msg, undefined);
});

test('janela: fora dos dias e do horário não envia (horário de Brasília)', () => {
  const domingo = QUARTA_10H - 3 * DIA;
  assert.strictEqual(ZF.decidir(cena({ agora: domingo })).motivo, 'fora_dia');
  assert.strictEqual(ZF.decidir(cena({ agora: QUARTA_10H - 61 * MIN })).motivo, 'fora_janela', '08:59');
  assert.ok(ZF.decidir(cena({ agora: QUARTA_10H - 60 * MIN })).msg, '09:00 já vale');
  const c = camp('a');
  const fim = QUARTA_10H + 8 * 3600e3 + 30 * MIN; // 18:30
  assert.strictEqual(ZF.decidir(cena({ agora: fim, campanhas: [c], preparo: { a: prep(c, fim) } })).motivo, 'fora_janela', '18:30 já não vale');
  assert.ok(ZF.decidir(cena({ agora: fim - MIN, campanhas: [c], preparo: { a: prep(c, fim) } })).msg, '18:29 ainda vale');
  assert.strictEqual(ZF.decidir(cena({ cfg: { ...ZF.PADRAO, dias: [0, 6] } })).motivo, 'fora_dia', 'quarta fora dos dias escolhidos');
});

test('teto do número por dia: para no limite e zera na virada do dia', () => {
  assert.strictEqual(ZF.decidir(cena({ estado: { ligado: true, dia: '2026-03-04', enviadosDia: 30 } })).motivo, 'teto');
  assert.ok(ZF.decidir(cena({ estado: { ligado: true, dia: '2026-03-04', enviadosDia: 29 } })).msg);
  assert.ok(ZF.decidir(cena({ estado: { ligado: true, dia: '2026-03-03', enviadosDia: 30 } })).msg, 'o que foi enviado ontem não conta hoje');
  assert.strictEqual(ZF.enviadosHoje({ dia: '2026-03-03', enviadosDia: 30 }, QUARTA_10H), 0);
  // 23:30 de terça em Brasília ainda é terça (02:30 UTC de quarta)
  assert.strictEqual(ZF.relogio(Date.parse('2026-03-04T02:30:00Z')).dia, '2026-03-03');
});

test('ritmo: espera o horário sorteado; o sorteio fica sempre entre o mínimo e o máximo', () => {
  assert.strictEqual(ZF.decidir(cena({ estado: { ligado: true, proximoEm: new Date(QUARTA_10H + 1000).toISOString() } })).motivo, 'ritmo');
  assert.ok(ZF.decidir(cena({ estado: { ligado: true, proximoEm: new Date(QUARTA_10H).toISOString() } })).msg);
  const cfg = { ...ZF.PADRAO, min: 900, max: 1200 };
  assert.strictEqual(ZF.sortear(cfg, 0, () => 0), 900e3);
  assert.strictEqual(ZF.sortear(cfg, 0, () => 0.999999), 1200e3);
  assert.strictEqual(ZF.sortear(cfg, 0, () => 0.5), 1050e3);
  assert.strictEqual(ZF.sortear({ ...cfg, min: 60, max: 60 }, 5000, () => 0.7), 65000);
  for (let k = 0; k < 200; k++) { const t = ZF.sortear(cfg, 0); assert.ok(t >= 900e3 && t <= 1200e3); }
});

test('quem pediu para não receber sai da fila e o robô segue para o próximo', () => {
  const d = ZF.decidir(cena({ contatos: { [CPF[0]]: { optout: true } } }));
  assert.deepStrictEqual(d.marcar, [{ campanha: 'a', rodada: 'ra', cpf: CPF[0], st: 'x', motivo: 'não quer mensagens' }]);
  assert.strictEqual(d.msg.cliente.cpf, CPF[1]);
});

test('intervalo da loja vale no servidor: quem recebeu há pouco não recebe de novo', () => {
  const ha = (dias, motivo) => ({ [CPF[0]]: { em: new Date(QUARTA_10H - dias * DIA).toISOString(), por: 'ana', motivo } });
  let d = ZF.decidir(cena({ contatos: ha(5, 'Hoje') }));
  assert.strictEqual(d.marcar[0].st, 'x');
  assert.match(d.marcar[0].motivo, /^já recebeu em 27\/02\/2026 \(Hoje\)$/);
  assert.strictEqual(d.msg.cliente.cpf, CPF[1]);
  assert.strictEqual(ZF.decidir(cena({ contatos: ha(22, 'Hoje') })).msg.cliente.cpf, CPF[0], 'passou o intervalo');
  assert.strictEqual(ZF.decidir(cena({ contatos: ha(20.9, 'Hoje'), intervalo: 21 })).msg.cliente.cpf, CPF[1]);
  // prazo maior pedido na campanha (60 dias): vale para mensagem de outra origem, não para a própria campanha nem para o liberado
  const c = camp('a', { filtros: { semContato: 60 } });
  const com = (contatos, lista) => { const cc = { ...c, rodadas: [{ ...c.rodadas[0], lista: lista || c.rodadas[0].lista }] }; return ZF.decidir(cena({ campanhas: [cc], preparo: { a: prep(cc) }, contatos })); };
  assert.strictEqual(com(ha(40, 'Hoje')).msg.cliente.cpf, CPF[1]);
  assert.strictEqual(com(ha(40, M.motivoCampanha(c.nome))).msg.cliente.cpf, CPF[0]);
  assert.strictEqual(com(ha(40, 'Hoje'), [{ cpf: CPF[0], nome: 'A', st: 'p', liberado: true }]).msg.cliente.cpf, CPF[0]);
  // mesmo liberado à mão, o intervalo da loja continua valendo
  assert.strictEqual(com(ha(5, 'Hoje'), [{ cpf: CPF[0], nome: 'A', st: 'p', liberado: true }]).msg, undefined);
});

test('só campanhas ativas marcadas para o robô; enviado e pulado não recebem de novo', () => {
  assert.strictEqual(ZF.decidir(cena({ campanhas: [camp('a', { robo: false })] })).motivo, 'sem_campanha');
  assert.strictEqual(ZF.decidir(cena({ campanhas: [camp('a', { robo: undefined })] })).motivo, 'sem_campanha', 'padrão desligado');
  assert.strictEqual(ZF.decidir(cena({ campanhas: [camp('a', { ativa: false })] })).motivo, 'sem_campanha');
  const c = camp('a');
  c.rodadas[0].lista[0].st = 'e'; c.rodadas[0].lista[1].st = 'x';
  assert.strictEqual(ZF.decidir(cena({ campanhas: [c] })).msg.cliente.cpf, CPF[2]);
  c.rodadas[0].lista[2].st = 'o';
  assert.strictEqual(ZF.decidir(cena({ campanhas: [c] })).motivo, 'sem_pendentes');
});

test('grupo de comparação (st "c"): o robô nunca envia, não conta como pendente e não entra na lista conferida', () => {
  const c = camp('a');
  c.rodadas[0].lista[0].st = 'c'; c.rodadas[0].lista[0].em = c.rodadas[0].em; // o primeiro da fila foi sorteado para ficar sem mensagem
  const d = ZF.decidir(cena({ campanhas: [c] }));
  assert.strictEqual(d.msg.cliente.cpf, CPF[1], 'pula o cliente da comparação e segue para o próximo pendente');
  assert.deepStrictEqual(d.marcar, [], 'não marca o cliente da comparação como pulado');
  // só sobraram clientes da comparação: não há pendentes (nem "conferir a lista")
  c.rodadas[0].lista[1].st = 'e'; c.rodadas[0].lista[2].st = 'c';
  assert.strictEqual(ZF.decidir(cena({ campanhas: [c] })).motivo, 'sem_pendentes');
  assert.strictEqual(ZF.decidir(cena({ campanhas: [c], preparo: {} })).motivo, 'sem_pendentes');
  // a lista conferida só guarda pendentes: quem é da comparação fica de fora mesmo que a tela mande
  CAMP.criar('l1', { nome: 'Comparar', mensagem: 'Oi {nome}', robo: true, comparar: false, lista: CPF.slice(0, 3).map((cpf) => ({ cpf, nome: 'x' })) }, 'dono');
  const todas = CAMP.ler('l1'), nova = todas[0];
  nova.rodadas[0].lista[0].st = 'c';
  fs.writeFileSync(path.join(C.pastaLoja('l1'), 'campanhas.json'), JSON.stringify(todas));
  const g = ZF.gravarPreparo('l1', nova.id, CPF.slice(0, 3).map((cpf, k) => ({ cpf, para: NUM[k], v: valores('C' + k) })), 'dono');
  assert.strictEqual(g.ok.clientes, 2);
  assert.ok(!ZF.lerPreparo('l1')[nova.id].itens[CPF[0]]);
  // e o cliente da comparação não pode ser marcado como enviado pela rota de marcar
  assert.match(CAMP.marcar('l1', nova.id, nova.rodadas[0].id, CPF[0], 'e', 'robô').erro, /grupo de comparação/);
  CAMP.apagar('l1', nova.id);
});

test('duas campanhas: acabou uma (ou bateu o limite dela), passa para a próxima, sempre na mesma ordem', () => {
  const nova = camp('b', { criadaEm: '2026-03-02T12:00:00.000Z', rodadas: [{ id: 'rb', em: '2026-03-02T12:00:00.000Z', lista: [{ cpf: CPF[3], nome: 'Cliente 4', st: 'p' }] }] });
  const velha = camp('a');
  const preparo = { a: prep(velha), b: prep(nova) };
  assert.strictEqual(ZF.decidir(cena({ campanhas: [nova, velha], preparo })).msg.campanha, 'a', 'a mais antiga primeiro, em qualquer ordem do arquivo');
  assert.strictEqual(ZF.decidir(cena({ campanhas: [velha, nova], preparo })).msg.campanha, 'a');
  // limite por dia da campanha (1): com um envio hoje, ela espera e a outra segue
  const noLimite = camp('a', { limiteDia: 1 });
  Object.assign(noLimite.rodadas[0].lista[0], { st: 'e', em: new Date(QUARTA_10H - 3600e3).toISOString(), por: 'robô' });
  let d = ZF.decidir(cena({ campanhas: [noLimite, nova], preparo }));
  assert.strictEqual(d.msg.campanha, 'b');
  assert.strictEqual(d.msg.cliente.cpf, CPF[3]);
  // o envio de ontem não conta no limite de hoje
  noLimite.rodadas[0].lista[0].em = new Date(QUARTA_10H - DIA).toISOString();
  assert.strictEqual(ZF.decidir(cena({ campanhas: [noLimite, nova], preparo })).msg.campanha, 'a');
  // sem a segunda campanha: o motivo é o limite
  noLimite.rodadas[0].lista[0].em = new Date(QUARTA_10H - 3600e3).toISOString();
  assert.strictEqual(ZF.decidir(cena({ campanhas: [noLimite], preparo })).motivo, 'limite_campanha');
  // primeira campanha terminada: vai para a segunda
  const feita = camp('a');
  feita.rodadas[0].lista.forEach((x) => { x.st = 'e'; x.em = new Date(QUARTA_10H - 5 * DIA).toISOString(); });
  assert.strictEqual(ZF.decidir(cena({ campanhas: [feita, nova], preparo })).msg.campanha, 'b');
});

test('variações: rodízio pela quantidade já enviada, como na fila manual', () => {
  const c = camp('a', { variacoes: ['Segunda versão, {nome}.'] });
  assert.strictEqual(ZF.decidir(cena({ campanhas: [c] })).msg.v, 0);
  c.rodadas[0].lista[0].st = 'e'; c.rodadas[0].lista[0].em = new Date(QUARTA_10H - 30 * DIA).toISOString();
  const d = ZF.decidir(cena({ campanhas: [c] }));
  assert.strictEqual(d.msg.v, 1);
  assert.strictEqual(d.msg.texto, 'Segunda versão, Cliente2.');
});

test('lista sem conferência, vencida ou de outra rodada: não envia e pede para conferir', () => {
  assert.strictEqual(ZF.decidir(cena({ preparo: {} })).motivo, 'conferir_lista');
  const c = camp('a');
  assert.strictEqual(ZF.decidir(cena({ preparo: { a: prep(c, QUARTA_10H - ZF.PREPARO_DIAS * DIA) } })).motivo, 'conferir_lista', 'conferida há mais de 3 dias');
  assert.strictEqual(ZF.decidir(cena({ preparo: { a: { ...prep(c), rodada: 'outra' } } })).motivo, 'conferir_lista');
  // cliente que entrou na lista depois da conferência espera; os outros seguem
  const p = prep(c); delete p.itens[CPF[0]];
  const d = ZF.decidir(cena({ preparo: { a: p } }));
  assert.strictEqual(d.msg.cliente.cpf, CPF[1]);
  assert.deepStrictEqual(d.marcar, []);
});

test('telefone inválido: marca e segue; esperando estoque: fica na lista sem enviar', () => {
  const c = camp('a');
  let d = ZF.decidir(cena({ preparo: { a: prep(c, QUARTA_10H, { [CPF[0]]: { para: null }, [CPF[1]]: { para: '62999' } }) } }));
  assert.deepStrictEqual(d.marcar.map((m) => [m.cpf, m.st, m.motivo]), [[CPF[0], 'x', 'sem celular válido'], [CPF[1], 'x', 'sem celular válido']]);
  assert.strictEqual(d.msg.cliente.cpf, CPF[2]);
  const todos = Object.fromEntries(CPF.slice(0, 3).map((cpf) => [cpf, { espera: 'Sencha 100G' }]));
  d = ZF.decidir(cena({ preparo: { a: prep(c, QUARTA_10H, todos) } }));
  assert.deepStrictEqual(d.marcar, []);
  assert.strictEqual(d.motivo, 'esperando_estoque');
});

test('ZAP-9DIG: o mesmo celular com e sem o 9º dígito é um número só (parar, já recebeu e vínculo do "parar")', () => {
  // 62981718205 = 6281718205 (pedido do dono); fixo e números já com o 9 ficam como estão
  assert.strictEqual(ZF.foneChave('62981718205'), '5562981718205');
  assert.strictEqual(ZF.foneChave('6281718205'), '5562981718205');
  assert.strictEqual(ZF.foneChave('556281718205'), '5562981718205');
  assert.strictEqual(ZF.foneChave('+55 (62) 8171-8205'), '5562981718205');
  assert.strictEqual(ZF.foneChave('556232221111'), '556232221111'); // fixo (começa com 3): sem o 9
  const sem9 = (n) => n.slice(0, 4) + n.slice(5); // 5562981718205 → 556281718205
  const CEL = '5562981718205';
  const comCel = (o) => { const c = cena(o); c.preparo.a.itens[CPF[0]].para = CEL; return c; };
  // respondeu "parar" de uma conta antiga, sem o 9: o cliente com o 9 no cadastro não recebe
  let d = ZF.decidir(comCel({ naoquer: { [sem9(CEL)]: { em: '2026-03-03T12:00:00.000Z', cpfs: [] } } }));
  assert.strictEqual(d.marcar[0].cpf, CPF[0]);
  assert.strictEqual(d.marcar[0].st, 'o');
  // o robô mandou para o número sem o 9 para outro cliente: o mesmo celular, com o 9, não recebe de novo dentro do intervalo
  d = ZF.decidir(comCel({ enviados: { [sem9(CEL)]: { em: new Date(QUARTA_10H - 2 * DIA).toISOString(), cpf: '99999999999' } } }));
  assert.strictEqual(d.marcar[0].motivo, 'mesmo celular de outro cliente que já recebeu');
  // registros guardados das duas formas viram um só, com os clientes dos dois
  const j = ZF.porChave({ [CEL]: { em: '2026-03-01T00:00:00Z', cpfs: ['1'] }, [sem9(CEL)]: { em: '2026-03-02T00:00:00Z', cpfs: ['2'] } });
  assert.deepStrictEqual(Object.keys(j), [CEL]);
  assert.deepStrictEqual(j[CEL].cpfs.sort(), ['1', '2']);
});

test('número que respondeu "parar" e celular repetido em outro cliente: não recebem', () => {
  let d = ZF.decidir(cena({ naoquer: { [NUM[0]]: '2026-03-03T12:00:00.000Z' } }));
  assert.deepStrictEqual(d.marcar, [{ campanha: 'a', rodada: 'ra', cpf: CPF[0], st: 'o', motivo: 'respondeu parar pelo WhatsApp', optout: true, para: NUM[0] }]);
  assert.strictEqual(d.msg.cliente.cpf, CPF[1]);
  d = ZF.decidir(cena({ enviados: { [NUM[0]]: { em: new Date(QUARTA_10H - 2 * DIA).toISOString(), cpf: '99999999999' } } }));
  assert.strictEqual(d.marcar[0].motivo, 'mesmo celular de outro cliente que já recebeu');
  assert.strictEqual(d.msg.cliente.cpf, CPF[1]);
});

// ---------- rodízio entre campanhas (decisão do dono, 24/11/2026) ----------
/** três campanhas do robô com `n` pendentes cada (cpfs próprios), conferidas */
function rodizioCena(n = 12, o = {}) {
  const cs = ['a', 'b', 'c'].map((id, k) => {
    const lista = Array.from({ length: n }, (_, i) => ({ cpf: String(10000000000 + k * 1000 + i), nome: `C${id}${i}`, st: 'p' }));
    return camp(id, { criadaEm: `2026-03-0${k + 1}T12:00:00.000Z`, limiteDia: 0, rodadas: [{ id: 'r' + id, em: '2026-03-01T12:00:00.000Z', lista }] });
  });
  const preparo = Object.fromEntries(cs.map((c, k) => [c.id, { em: new Date(QUARTA_10H - 3600e3).toISOString(), por: 'dono', rodada: c.rodadas[0].id,
    itens: Object.fromEntries(c.rodadas[0].lista.map((it, i) => [it.cpf, { para: '55629' + String(10000000 + k * 1000 + i), v: valores(it.nome) }])) }]));
  return cena({ campanhas: cs, preparo, cfg: { ...ZF.PADRAO, teto: 200, ...(o.cfg || {}) } });
}
/** envia `vezes` mensagens como o laço do robô faz (marca enviado por 'robô') e devolve a sequência de campanhas */
function enviar(s, vezes) {
  const seq = [];
  for (let i = 0; i < vezes; i++) {
    s.agora += 20 * MIN;
    const d = ZF.decidir(s);
    if (!d.msg) { seq.push(d.motivo); continue; }
    const it = s.campanhas.find((c) => c.id === d.msg.campanha).rodadas[0].lista.find((x) => x.cpf === d.msg.cliente.cpf);
    Object.assign(it, { st: 'e', em: new Date(s.agora).toISOString(), por: 'robô' });
    seq.push(d.msg.campanha);
  }
  return seq.join('');
}

test('ZAP-RODIZIO-01: com várias campanhas no robô, 5 seguidas de cada uma e passa a vez, em ciclo (da mais antiga para a mais nova)', () => {
  const s = rodizioCena();
  assert.strictEqual(enviar(s, 20), 'aaaaabbbbbcccccaaaaa');
  // sem estado guardado: a vez continua de onde parou (servidor reiniciado relê as listas)
  assert.deepStrictEqual(ZF.vezDoRodizio(ZF.campanhasDoRobo(s.campanhas), 5), { vez: 'b', seguidas: 0 });
});

test('ZAP-RODIZIO-02: campanha sem ninguém para enviar agora passa a vez; acabada sai do ciclo', () => {
  const s = rodizioCena(8);
  // "b" só com gente esperando estoque: passa a vez sem travar o ciclo
  for (const k of Object.keys(s.preparo.b.itens)) s.preparo.b.itens[k].espera = true;
  assert.strictEqual(enviar(s, 13), 'aaaaacccccaaa');
  // "a" acaba (8 na lista): o ciclo segue só com "c" até ela acabar; depois sobra só quem espera estoque
  assert.strictEqual(enviar(s, 4), 'cccesperando_estoque');
});

test('ZAP-RODIZIO-03: o limite por dia de cada campanha continua valendo dentro do rodízio', () => {
  const s = rodizioCena();
  s.campanhas[0].limiteDia = 3;
  assert.strictEqual(enviar(s, 13), 'aaabbbbbcccccbbbbb'.slice(0, 13));
});

test('ZAP-RODIZIO-04: bloco 1 alterna mensagem a mensagem; configuração antiga sem o campo fica com 5', () => {
  const s = rodizioCena(4, { cfg: { bloco: 1 } });
  assert.strictEqual(enviar(s, 9), 'abcabcabc');
  assert.strictEqual(ZF.validarCfg({ min: 900, max: 1200, das: '09:00', as: '18:30', dias: [1], teto: 30, falhas: 3 }).ok.bloco, 5);
  // envio manual (por outra pessoa) não conta na vez do robô
  const m = rodizioCena(4);
  Object.assign(m.campanhas[1].rodadas[0].lista[0], { st: 'e', em: new Date(QUARTA_10H).toISOString(), por: 'gerente' });
  assert.strictEqual(enviar(m, 2), 'aa');
});

test('configuração: valida ritmo, horário, dias, teto e falhas', () => {
  const ok = (o) => ZF.validarCfg({ ...ZF.PADRAO, ...o });
  assert.deepStrictEqual(ok({}).ok, ZF.PADRAO);
  assert.deepStrictEqual(ZF.PADRAO, { horario: 'loja', min: 900, max: 1200, das: '09:00', as: '18:30', dias: [1, 2, 3, 4, 5, 6], teto: 30, falhas: 3, esperaConversa: 3, bloco: 5, atualizaSeg: 4 });
  for (const ruim of [{ min: 59 }, { max: 7201 }, { min: 1300, max: 1200 }, { min: 'abc' }, { min: 90.5 }, { das: '9:00' }, { as: '24:00' }, { das: '18:30', as: '09:00' }, { das: '10:00', as: '10:00' },
    { dias: [] }, { dias: [7] }, { dias: 'seg' }, { horario: 'sempre' }, { teto: 0 }, { teto: 201 }, { falhas: 0 }, { falhas: 11 }, { bloco: 0 }, { bloco: 51 }, { bloco: 'x' }]) assert.ok(ok(ruim).erro, JSON.stringify(ruim));
  assert.deepStrictEqual(ok({ min: 60, max: 7200, dias: [6, 0, 0], teto: 200, falhas: 10 }).ok, { ...ZF.PADRAO, min: 60, max: 7200, dias: [0, 6], teto: 200, falhas: 10 });
  assert.deepStrictEqual(ok({ min: '300', max: '300', teto: '1' }).ok, { ...ZF.PADRAO, min: 300, max: 300, teto: 1 });
  assert.strictEqual(ok({ horario: 'proprio' }).ok.horario, 'proprio');
  assert.strictEqual(ZF.validarCfg({ min: 900, max: 1200, das: '09:00', as: '18:30', dias: [1], teto: 30, falhas: 3 }).ok.horario, 'loja', 'config antiga sem o campo: horário da loja (decisão do dono)');
  // configuração estragada no arquivo: volta ao padrão seguro
  assert.deepStrictEqual(ZF.cfgDe({ zap: { min: 1, max: 2 } }), ZF.PADRAO);
  assert.deepStrictEqual(ZF.cfgDe({ zap: { teto: 10 } }), { ...ZF.PADRAO, teto: 10 });
});

test('ZAP-HORA-LOJA: o robô envia no horário de funcionamento da loja, dia a dia, de 30 min antes de abrir até 30 min antes de fechar', () => {
  const F = (abre, fecha) => ({ abre, fecha, fechado: false }), FECH = { fechado: true };
  const loja = { operacao: { funcionamento: { seg: F('09:00', '19:00'), ter: F('09:00', '19:00'), qua: F('09:00', '19:00'), qui: F('09:00', '19:00'), sex: F('10:00', '22:00'), sab: F('09:00', '17:00'), dom: FECH } },
    feriadosHorario: { '2026-11-20': { fechado: true }, '2026-12-24': { abre: '09:00', fecha: '14:00', fechado: false }, '2026-12-31': { abre: '10:00', fecha: '10:20', fechado: false } } };
  const cfg = { ...ZF.PADRAO }; // horario 'loja'
  assert.strictEqual(ZF.MARGEM_FECHA_MIN, 30);
  assert.strictEqual(ZF.MARGEM_ABRE_MIN, 30);
  assert.deepStrictEqual(ZF.janelaDoDia(loja, cfg, '2026-11-23', 1), { das: '08:30', as: '18:30', origem: 'loja' }, 'segunda: 30 min antes das 09:00 até 30 min antes das 19:00');
  assert.deepStrictEqual(ZF.janelaDoDia(loja, cfg, '2026-11-27', 5), { das: '09:30', as: '21:30', origem: 'loja' }, 'sexta tem outro horário');
  assert.deepStrictEqual(ZF.janelaDoDia(loja, cfg, '2026-11-28', 6), { das: '08:30', as: '16:30', origem: 'loja' });
  assert.strictEqual(ZF.janelaDoDia(loja, cfg, '2026-11-22', 0), null, 'domingo: loja fechada, não envia');
  assert.strictEqual(ZF.janelaDoDia(loja, cfg, '2026-11-20', 5), null, 'feriado marcado como fechado');
  assert.deepStrictEqual(ZF.janelaDoDia(loja, cfg, '2026-12-24', 4), { das: '08:30', as: '13:30', origem: 'feriado' }, 'feriado com horário especial, também com a margem');
  assert.strictEqual(ZF.janelaDoDia(loja, cfg, '2026-12-31', 4), null, 'abre menos de 30 min: sem envio');
  // horário próprio, e loja sem funcionamento cadastrado: das/as/dias da configuração
  assert.deepStrictEqual(ZF.janelaDoDia(loja, { ...cfg, horario: 'proprio' }, '2026-11-22', 0), null);
  assert.deepStrictEqual(ZF.janelaDoDia(loja, { ...cfg, horario: 'proprio' }, '2026-11-23', 1), { das: '09:00', as: '18:30', origem: 'proprio' });
  assert.deepStrictEqual(ZF.janelaDoDia({}, cfg, '2026-11-23', 1), { das: '09:00', as: '18:30', origem: 'proprio' });
  // decidir com a janela de hoje (quarta 10h de Brasília)
  assert.strictEqual(ZF.decidir(cena({ janela: null, horarioLoja: true })).motivo, 'loja_fechada');
  assert.strictEqual(ZF.decidir(cena({ janela: null })).motivo, 'fora_dia');
  assert.strictEqual(ZF.decidir(cena({ janela: { das: '11:00', as: '19:00' } })).motivo, 'fora_janela');
  assert.strictEqual(ZF.decidir(cena({ janela: { das: '08:00', as: '09:59' } })).motivo, 'fora_janela', 'depois do fim');
  assert.ok(ZF.decidir(cena({ janela: { das: '09:00', as: '18:30' } })).msg, 'dentro do horário: envia');
  // agenda: 21 dias pela mesma função
  const ag = ZF.agenda(loja, cfg, Date.parse('2026-11-23T13:00:00Z'));
  assert.strictEqual(ag.length, 21);
  assert.deepStrictEqual(ag[0], { dia: '2026-11-23', sem: 1, das: '08:30', as: '18:30' });
  assert.strictEqual(ag[6], null, 'domingo 29/11');
});

test('ZAP-FERIADO-01: o robô não envia nos dias em que a loja não abre, nem no horário próprio, e segue o padrão de feriados', () => {
  const F = (abre, fecha) => ({ abre, fecha, fechado: false });
  const sem = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay();
  const todo = Object.fromEntries(['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'].map((d) => [d, F('10:00', '22:00')]));
  const loja = (feriado, feriadosHorario) => ({ operacao: { funcionamento: { ...todo, ...(feriado ? { feriado } : {}) } }, feriadosHorario });
  const jan = (l, iso, horario) => ZF.janelaDoDia(l, { ...ZF.PADRAO, dias: [0, 1, 2, 3, 4, 5, 6], horario: horario || 'loja' }, iso, sem(iso));
  for (const d of ['2026-12-25', '2027-01-01', '2027-05-01']) {
    assert.strictEqual(jan(loja(), d), null, `${d}: horário da loja`);
    assert.strictEqual(jan(loja(), d, 'proprio'), null, `${d}: horário próprio`);
    assert.strictEqual(jan({}, d), null, `${d}: loja sem horário cadastrado`);
  }
  assert.deepStrictEqual(jan(loja(), '2026-12-24'), { das: '09:30', as: '21:30', origem: 'loja' }, 'véspera: dia normal');
  // só o horário definido para a data abre o Natal
  const abre = { '2026-12-25': F('14:00', '20:00') };
  assert.deepStrictEqual(jan(loja(null, abre), '2026-12-25'), { das: '13:30', as: '19:30', origem: 'feriado' });
  assert.deepStrictEqual(jan(loja(null, abre), '2026-12-25', 'proprio'), { das: '09:00', as: '18:30', origem: 'proprio' });
  assert.strictEqual(jan(loja(null, { '2026-12-25': { fechado: true } }), '2026-12-25', 'proprio'), null);
  // padrão de feriados da loja
  assert.strictEqual(jan(loja({ fechado: true }), '2026-09-07'), null, 'padrão fechado');
  assert.deepStrictEqual(jan(loja(F('14:00', '20:00')), '2026-09-07'), { das: '13:30', as: '19:30', origem: 'feriado' });
  assert.deepStrictEqual(jan(loja({ mesmoDoDia: true }), '2026-09-07'), { das: '09:30', as: '21:30', origem: 'loja' });
  assert.deepStrictEqual(jan(loja({ fechado: true }), '2026-09-08'), { das: '09:30', as: '21:30', origem: 'loja' }, 'dia comum não muda');
  assert.strictEqual(jan({ ...loja({ fechado: true }), feriadosLocais: [{ data: '2026-10-24', nome: 'Aniversário', anual: true }] }, '2026-10-24'), null, 'feriado local');
});

// ---------- o laço, com um robô de mentira ----------
function roboDeMentira(o = {}) {
  const z = { enviados: [], chamadas: [], estado: 'conectado', resposta: () => ({ ok: true, idMsg: 'm1' }), saidas: [], ligado: true, ...o };
  z.ativo = () => z.ligado;
  z.status = async () => { z.chamadas.push('status'); return { estado: z.estado, numeroFim: '8888' }; };
  z.enviar = async (loja, msg) => { z.chamadas.push('enviar'); z.enviados.push({ loja, ...msg }); const r = z.resposta(msg); if (r instanceof Error) throw r; return r; };
  z.optouts = async () => { z.chamadas.push('optouts'); return { itens: z.saidas }; };
  return z;
}
let criada;
function montarLoja(o = {}) {
  fs.rmSync(path.join(tmp, 'l1'), { recursive: true, force: true });
  const r = CAMP.criar('l1', { nome: 'Pontos', mensagem: 'Oi, {nome}! Você tem {pontos} pontos.', robo: true, limiteDia: 20, lista: CPF.slice(0, 3).map((cpf, k) => ({ cpf, nome: 'Cliente ' + (k + 1) })), ...o }, 'dono');
  criada = r.ok;
  ZF.gravarPreparo('l1', criada.id, CPF.slice(0, 3).map((cpf, k) => ({ cpf, para: NUM[k], v: valores('Cliente' + (k + 1)) })), 'dono', QUARTA_10H - 3600e3);
  ZF.mudarEstado('l1', (s) => { s.ligado = true; s.sessao = true; });
}
const itemDe = (cpf) => CAMP.ler('l1')[0].rodadas[0].lista.find((x) => x.cpf === cpf);
const auditoria = () => C.lerAuditoria(200).map((x) => x.acao);
beforeEach(() => montarLoja());

test('laço: envia uma mensagem, grava na campanha como o envio manual (por: robô) e sorteia o próximo horário', async () => {
  const zap = roboDeMentira();
  const r = await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  assert.strictEqual(r.enviou, true);
  assert.deepStrictEqual(zap.enviados, [{ loja: 'l1', id: `${criada.id}-${criada.rodadas[0].id}-${CPF[0]}`, campanha: criada.id, nome: 'Pontos', rodada: criada.rodadas[0].id, cliente: { cpf: CPF[0], nome: 'Cliente 1' }, para: NUM[0], texto: 'Oi, Cliente1! Você tem 1.250 pontos.', v: null }]);
  const it = itemDe(CPF[0]);
  assert.strictEqual(it.st, 'e'); assert.strictEqual(it.por, 'robô'); assert.ok(it.em);
  const ct = ZF.lerContatos('l1')[CPF[0]];
  assert.strictEqual(ct.por, 'robô'); assert.strictEqual(ct.motivo, 'Campanha: Pontos');
  const e = ZF.lerEstado('l1');
  assert.strictEqual(e.enviadosDia, 1); assert.strictEqual(e.dia, '2026-03-04'); assert.strictEqual(e.falhas, 0);
  assert.strictEqual(Date.parse(e.proximoEm), QUARTA_10H + 900e3, 'sorteio no mínimo do ritmo (gerador injetado)');
  // 30 segundos depois: ainda no intervalo, nada sai
  const r2 = await ZL.passo('l1', QUARTA_10H + 30e3, { zap, rnd: () => 0 });
  assert.strictEqual(r2.motivo, 'ritmo');
  assert.strictEqual(zap.enviados.length, 1);
  // passado o intervalo: o segundo cliente
  await ZL.passo('l1', QUARTA_10H + 900e3, { zap, rnd: () => 0.999999 });
  assert.strictEqual(zap.enviados[1].cliente.cpf, CPF[1]);
  assert.strictEqual(Date.parse(ZF.lerEstado('l1').proximoEm), QUARTA_10H + 900e3 + 1200e3);
  assert.strictEqual(ZF.lerEstado('l1').enviadosDia, 2);
});

test('laço: teto do dia e virada do dia', async () => {
  const zap = roboDeMentira();
  C.alterar((cfg) => { cfg.lojas[0].zap = { ...ZF.PADRAO, teto: 1, min: 60, max: 60 }; });
  try {
    await ZL.passo('l1', QUARTA_10H, { zap });
    const r = await ZL.passo('l1', QUARTA_10H + 2 * 3600e3, { zap });
    assert.strictEqual(r.motivo, 'teto');
    assert.strictEqual(zap.enviados.length, 1);
    ZF.gravarPreparo('l1', criada.id, CPF.slice(1, 3).map((cpf, k) => ({ cpf, para: NUM[k + 1], v: valores('Cliente' + (k + 2)) })), 'dono', QUARTA_10H + DIA - 3600e3);
    const r2 = await ZL.passo('l1', QUARTA_10H + DIA, { zap });
    assert.strictEqual(r2.enviou, true, 'quinta-feira: o contador zerou');
    assert.strictEqual(ZF.lerEstado('l1').enviadosDia, 1);
    assert.strictEqual(ZF.lerEstado('l1').dia, '2026-03-05');
  } finally { C.alterar((cfg) => { delete cfg.lojas[0].zap; }); }
});

test('laço: número sem WhatsApp sai da fila com o motivo e não conta como falha', async () => {
  const zap = roboDeMentira({ resposta: () => ({ ok: false, motivo: 'sem_whatsapp' }) });
  const r = await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  assert.strictEqual(r.motivo, 'sem_whatsapp');
  const it = itemDe(CPF[0]);
  assert.strictEqual(it.st, 'x'); assert.strictEqual(it.motivo, 'sem WhatsApp'); assert.strictEqual(it.por, 'robô');
  const e = ZF.lerEstado('l1');
  assert.strictEqual(e.falhas, 0); assert.strictEqual(e.enviadosDia, 0); assert.strictEqual(e.pausa, null);
  assert.strictEqual(ZF.lerContatos('l1')[CPF[0]], undefined, 'não fica como contatado');
});

test('ZAP-SEMWPP: 5 clientes seguidos "sem WhatsApp" pausam o robô (a conferência do número pode ter falhado); um envio no meio zera', async () => {
  assert.strictEqual(ZF.SEM_WPP_PAUSA, 5);
  // já vinham 3 seguidos: mais 2 sem WhatsApp → pausa sozinho
  ZF.mudarEstado('l1', (s) => { s.semWppSeguidos = 3; });
  const zap = roboDeMentira({ resposta: () => ({ ok: false, motivo: 'sem_whatsapp' }) });
  let r = await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  assert.strictEqual(r.pausou, false);
  assert.strictEqual(ZF.lerEstado('l1').semWppSeguidos, 4);
  r = await ZL.passo('l1', QUARTA_10H + 900e3, { zap, rnd: () => 0 });
  assert.strictEqual(r.pausou, true);
  const e = ZF.lerEstado('l1');
  assert.strictEqual(e.pausa.auto, true); assert.strictEqual(e.pausa.semWpp, true);
  assert.match(e.pausa.motivo, /^5 clientes seguidos sem WhatsApp — confira se a conferência do número está funcionando/);
  assert.strictEqual(itemDe(CPF[1]).motivo, 'sem WhatsApp', 'os marcados continuam "Pulada · sem WhatsApp"');
  const aud = C.lerAuditoria(200).find((x) => x.acao === 'robô do WhatsApp pausou sozinho');
  assert.ok(aud && aud.detalhe.semWhatsappSeguidos === 5);
  assert.ok(!JSON.stringify(aud).includes(NUM[1]), 'sem o número completo');
  // pausado: nada mais sai
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H + 1800e3, { zap, rnd: () => 0 })).motivo, 'pausado');
});

test('ZAP-SEMWPP: um envio que dá certo no meio zera a contagem', async () => {
  ZF.mudarEstado('l1', (s) => { s.semWppSeguidos = 3; });
  let k = 0;
  const zap = roboDeMentira({ resposta: () => (k++ === 1 ? { ok: true, idMsg: 'm' } : { ok: false, motivo: 'sem_whatsapp' }) });
  await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  assert.strictEqual(ZF.lerEstado('l1').semWppSeguidos, 4);
  await ZL.passo('l1', QUARTA_10H + 900e3, { zap, rnd: () => 0 });
  assert.strictEqual(ZF.lerEstado('l1').semWppSeguidos, 0, 'enviou: zera');
  const r = await ZL.passo('l1', QUARTA_10H + 1800e3, { zap, rnd: () => 0 });
  assert.strictEqual(r.pausou, false);
  assert.strictEqual(ZF.lerEstado('l1').semWppSeguidos, 1);
  assert.strictEqual(ZF.lerEstado('l1').pausa, null);
});

// ZAP-SEMWPP-RAPIDO-01 (pedido do dono, 10/12/2026): número sem WhatsApp não gasta o intervalo inteiro
test('ZAP-SEMWPP-RAPIDO-01: depois de um número sem WhatsApp a próxima tentativa vem em 1 a 2 minutos (nunca mais que o mínimo do ritmo)', async () => {
  assert.strictEqual(ZF.sortearCurto({ min: 420 }, 0, () => 0), 60e3);
  assert.strictEqual(ZF.sortearCurto({ min: 420 }, 0, () => 0.999999), 120e3);
  assert.strictEqual(ZF.sortearCurto({ min: 90 }, 0, () => 0.999999), 90e3, 'ritmo mais curto que 2 min: vale o mínimo dele');
  let k = 0;
  const zap = roboDeMentira({ resposta: () => (k++ === 0 ? { ok: false, motivo: 'sem_whatsapp' } : { ok: true, idMsg: 'm' }) });
  await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  assert.strictEqual(Date.parse(ZF.lerEstado('l1').proximoEm), QUARTA_10H + 60e3, 'não o intervalo inteiro (900 s)');
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H + 30e3, { zap, rnd: () => 0 })).motivo, 'ritmo');
  const r = await ZL.passo('l1', QUARTA_10H + 60e3, { zap, rnd: () => 0 });
  assert.strictEqual(r.enviou, true, 'um minuto depois já tenta o próximo cliente');
  assert.strictEqual(r.msg.cliente.cpf, CPF[1]);
  assert.strictEqual(Date.parse(ZF.lerEstado('l1').proximoEm), QUARTA_10H + 60e3 + 900e3, 'depois de um envio, o ritmo normal');
});

// ZAP-ONTEM-01 (pedido do dono, 10/12/2026): o histórico do dia para a linha "Ontem" da faixa
test('ZAP-ONTEM-01: o robô guarda quantas saíram, as puladas por motivo e quando parou; no dia seguinte vira "ontem"', async () => {
  let k = 0;
  const zap = roboDeMentira({ resposta: () => (k++ === 0 ? { ok: false, motivo: 'sem_whatsapp' } : { ok: true, idMsg: 'm' + k }) });
  await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 }); // 10:00 sem WhatsApp
  await ZL.passo('l1', QUARTA_10H + 60e3, { zap, rnd: () => 0 }); // 10:01 envia
  const gravacoes = ZF.lerEstado('l1').diaLog.marcos.length;
  await ZL.passo('l1', QUARTA_10H + 90e3, { zap, rnd: () => 0 }); // ritmo: não muda o histórico
  assert.strictEqual(ZF.lerEstado('l1').diaLog.marcos.length, gravacoes, 'ritmo conta como ativo: não grava de novo');
  await ZL.passo('l1', QUARTA_10H + 961e3, { zap, rnd: () => 0 }); // 10:16 envia o terceiro
  const r = await ZL.passo('l1', QUARTA_10H + 2000e3, { zap, rnd: () => 0 }); // 10:33 acabou a lista
  assert.strictEqual(r.motivo, 'sem_pendentes');
  assert.strictEqual(ZF.ontemDe(ZF.lerEstado('l1'), QUARTA_10H + 3000e3), null, 'hoje ainda não é "ontem"');
  const o = ZF.ontemDe(ZF.lerEstado('l1'), QUARTA_10H + DIA);
  assert.strictEqual(o.dia, '2026-03-04');
  assert.strictEqual(o.env, 2);
  assert.deepStrictEqual(o.pul, { semwpp: 1 });
  assert.strictEqual(o.puladas, 1);
  assert.deepStrictEqual(o.paradas.map((p) => [p.motivo, p.texto, p.de, p.ate]), [['sem_pendentes', 'sem clientes para enviar', '10:33', null]]);
  // o dia seguinte começa zerado e o anterior fica guardado
  await ZL.passo('l1', QUARTA_10H + DIA, { zap, rnd: () => 0 });
  const e = ZF.lerEstado('l1');
  assert.strictEqual(e.diaLog.dia, '2026-03-05'); assert.strictEqual(e.ontemLog.dia, '2026-03-04');
  assert.strictEqual(ZF.ontemDe(e, QUARTA_10H + DIA).env, 2);
  assert.ok(!JSON.stringify(e.diaLog).includes(CPF[0]) && !JSON.stringify(e.ontemLog).includes(NUM[0]), 'sem cliente nem número');
});

test('ZAP-ONTEM-01: paradas só dentro do horário de envio; pausa leva o motivo; pulados da fila contam pela categoria da aba', () => {
  const o = ZF.resumoDia({ dia: '2026-03-04', env: 7, pul: { recebeu: 3, semwpp: 5 }, marcos: [[0, 'fora_janela'], [510, 'ativo'], [600, 'pausado', '5 clientes seguidos sem WhatsApp'], [700, 'ativo'], [845, 'sem_pendentes'], [1110, 'fora_janela']] });
  assert.strictEqual(o.puladas, 8);
  assert.deepStrictEqual(o.paradas.map((p) => [p.texto, p.de, p.ate, p.det || null]), [['pausado', '10:00', '11:40', '5 clientes seguidos sem WhatsApp'], ['sem clientes para enviar', '14:05', '18:30', null]]);
  const M = require('../../public/js/msgwpp');
  assert.deepStrictEqual(['sem WhatsApp (conferido em 01/03)', 'já recebeu em 02/03/2026', 'mesmo celular de outro cliente que já recebeu', 'sem celular válido', 'mensagem vazia'].map((m) => M.categoriaPulo('x', m)), ['semwpp', 'recebeu', 'recebeu', 'semcel', 'outros']);
  assert.strictEqual(M.categoriaPulo('o', 'qualquer'), 'naoquer');
});

test('laço: depois de N falhas seguidas pausa sozinho, avisa na auditoria e não envia mais', async () => {
  const zap = roboDeMentira({ resposta: () => ({ ok: false, motivo: 'falha', erro: 'x' }) });
  let t = QUARTA_10H;
  for (let k = 1; k <= 3; k++) {
    const r = await ZL.passo('l1', t, { zap, rnd: () => 0 });
    assert.strictEqual(r.motivo, 'falha');
    assert.strictEqual(r.pausou, k === 3);
    assert.strictEqual(ZF.lerEstado('l1').falhas, k);
    t += 900e3;
  }
  const e = ZF.lerEstado('l1');
  assert.strictEqual(e.pausa.auto, true);
  assert.ok(auditoria().includes('robô do WhatsApp pausou sozinho'));
  assert.strictEqual(itemDe(CPF[0]).st, 'p', 'quem não recebeu continua pendente');
  const antes = zap.enviados.length;
  assert.strictEqual((await ZL.passo('l1', t + 3600e3, { zap })).motivo, 'pausado');
  assert.strictEqual(zap.enviados.length, antes);
  // erro de rede (o serviço não respondeu) também conta como falha; um envio certo zera a contagem
  montarLoja();
  const z2 = roboDeMentira({ resposta: () => new Error('o robô do WhatsApp não respondeu') });
  await ZL.passo('l1', QUARTA_10H, { zap: z2, rnd: () => 0 });
  assert.strictEqual(ZF.lerEstado('l1').falhas, 1);
  z2.resposta = () => ({ ok: true });
  await ZL.passo('l1', QUARTA_10H + 900e3, { zap: z2, rnd: () => 0 });
  assert.strictEqual(ZF.lerEstado('l1').falhas, 0);
  assert.strictEqual(z2.enviados[0].id, z2.enviados[1].id, 'a nova tentativa usa o mesmo id (o serviço não reenvia)');
});

test('laço: cliente que respondeu "parar" entra em "não quer mensagens" e não recebe', async () => {
  const zap = roboDeMentira({ saidas: [{ de: NUM[0], em: '2026-03-04T12:50:00.000Z' }, { de: 'lixo' }] });
  const r = await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  assert.strictEqual(r.msg.cliente.cpf, CPF[1], 'pulou o primeiro');
  assert.strictEqual(ZF.lerContatos('l1')[CPF[0]].optout, true);
  assert.strictEqual(ZF.lerContatos('l1')[CPF[0]].optoutPor, 'robô');
  assert.strictEqual(ZF.lerContatos('l1')[CPF[0]].optoutOrigem, 'respondeu parar pelo WhatsApp', 'fica a origem, para a loja poder desfazer');
  assert.deepStrictEqual(ZF.lerJson('l1', 'naoquer')[NUM[0]].cpfs, [CPF[0]]);
  // a loja desfaz ("Voltou a aceitar"): o número sai da lista do robô
  ZF.voltouAAceitar('l1', CPF[0]);
  assert.strictEqual(ZF.lerJson('l1', 'naoquer')[NUM[0]], undefined);
  assert.strictEqual(itemDe(CPF[0]).st, 'o', 'saiu na hora dos pendentes como "não quer" (NAOQUER-03), com a origem');
  assert.match(itemDe(CPF[0]).motivo, /respondeu parar pelo WhatsApp/);
  assert.ok(!zap.enviados.some((m) => m.para === NUM[0]));
  assert.ok(auditoria().includes('cliente não quer contato'));
  // pausado também lê as respostas (quem responde depois não fica sem ser atendido)
  montarLoja();
  ZF.mudarEstado('l1', (s) => { s.pausa = { auto: false, em: 'x' }; });
  const z2 = roboDeMentira({ saidas: [{ de: NUM[2], em: '2026-03-04T12:50:00.000Z' }] });
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H, { zap: z2 })).motivo, 'pausado');
  assert.strictEqual(ZF.lerContatos('l1')[CPF[2]].optout, true);
  assert.strictEqual(z2.enviados.length, 0);
});

test('laço: desconectado, desligado ou sem o serviço instalado, nada é enviado', async () => {
  const zap = roboDeMentira({ estado: 'caiu' });
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H, { zap })).motivo, 'desconectado');
  assert.strictEqual(zap.enviados.length, 0);
  assert.strictEqual(ZF.lerEstado('l1').conexao.estado, 'caiu');
  assert.ok(auditoria().includes('robô do WhatsApp: a conexão caiu'));
  // voltou: a marca some e o envio continua
  zap.estado = 'conectado';
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H + MIN, { zap })).enviou, true);
  assert.strictEqual(ZF.lerEstado('l1').conexao, null);
  // o serviço respondeu "desconectado" no envio: ninguém é marcado como enviado
  montarLoja();
  const z2 = roboDeMentira({ resposta: () => ({ ok: false, motivo: 'desconectado' }) });
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H, { zap: z2 })).motivo, 'desconectado');
  assert.strictEqual(itemDe(CPF[0]).st, 'p');
  assert.strictEqual(ZF.lerEstado('l1').falhas, 0);
  // desligado (sem sessão): nem chama o serviço
  montarLoja();
  ZF.mudarEstado('l1', (s) => { s.ligado = false; s.sessao = false; });
  const z3 = roboDeMentira();
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H, { zap: z3 })).motivo, 'desligado');
  assert.deepStrictEqual(z3.chamadas, []);
  // sem ZAP_URL/ZAP_TOKEN
  montarLoja();
  const z4 = roboDeMentira({ ligado: false });
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H, { zap: z4 })).motivo, 'sem_servico');
  assert.deepStrictEqual(z4.chamadas, []);
});

test('laço: fora do horário não envia; quem recebeu pelo painel há pouco é pulado no servidor', async () => {
  const zap = roboDeMentira();
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H - 2 * 3600e3, { zap })).motivo, 'fora_janela');
  assert.strictEqual(zap.enviados.length, 0);
  ZF.mudarContato('l1', CPF[0], (c) => Object.assign(c, { em: new Date(QUARTA_10H - 2 * DIA).toISOString(), por: 'ana', motivo: 'Hoje' }));
  const r = await ZL.passo('l1', QUARTA_10H, { zap });
  assert.strictEqual(r.msg.cliente.cpf, CPF[1]);
  assert.strictEqual(itemDe(CPF[0]).st, 'x');
  assert.match(itemDe(CPF[0]).motivo, /^já recebeu em 02\/03\/2026/);
});

test('lista conferida: só guarda pendentes da campanha, campos conhecidos e número válido; some ao apagar a campanha', () => {
  const r = ZF.gravarPreparo('l1', criada.id, [
    { cpf: CPF[0], para: NUM[0], v: { nome: 'Ana\n\u0007', intruso: 'x', saudacao: 'Oi', pontos: 12 } },
    { cpf: CPF[1], para: '123', v: { nome: 'Bia' }, espera: 'Sencha' },
    { cpf: CPF[3], para: NUM[3], v: { nome: 'fora da lista' } }, { cpf: 'abc' }, null,
  ], 'dono', QUARTA_10H);
  assert.deepStrictEqual(r.ok, { clientes: 2 });
  const p = ZF.lerPreparo('l1')[criada.id];
  assert.deepStrictEqual(p.itens, { [CPF[0]]: { para: NUM[0], v: { nome: 'Ana' } }, [CPF[1]]: { para: null, v: { nome: 'Bia' }, espera: 'Sencha' } });
  assert.ok(ZF.gravarPreparo('l1', 'nao-existe', [], 'dono').erro);
  ZF.limparPreparo('l1', criada.id);
  assert.strictEqual(ZF.lerPreparo('l1')[criada.id], undefined);
});

// ---------- o cliente do serviço (src/zap.js) contra um robô de mentira em HTTP ----------
test('cliente do serviço: manda o token, segue o contrato e não roda sem ZAP_URL/ZAP_TOKEN', async () => {
  const pedidos = [];
  const srv = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', (d) => { corpo += d; });
    req.on('end', () => {
      pedidos.push({ m: req.method, url: req.url, token: req.headers['x-zap-token'], corpo: corpo ? JSON.parse(corpo) : null });
      res.setHeader('Content-Type', 'application/json');
      if (req.headers['x-zap-token'] !== 'segredo-teste') { res.statusCode = 401; return res.end('{}'); }
      res.end(JSON.stringify(req.url.startsWith('/status/') ? { estado: 'conectado', numeroFim: '8888' } : req.url.startsWith('/optouts/') ? { itens: [] } : { ok: true, idMsg: 'abc' }));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const ZAP = require('../../src/zap');
  try {
    delete process.env.ZAP_URL; delete process.env.ZAP_TOKEN;
    assert.strictEqual(ZAP.ativo(), false);
    await assert.rejects(ZAP.status('l1'), /não está instalado/);
    process.env.ZAP_URL = `http://127.0.0.1:${srv.address().port}/`; process.env.ZAP_TOKEN = 'segredo-teste';
    assert.strictEqual(ZAP.ativo(), true);
    assert.strictEqual((await ZAP.status('l1')).estado, 'conectado');
    assert.deepStrictEqual(await ZAP.enviar('l1', { id: 'i1', para: NUM[0], texto: 'Oi', campanha: 'não vai', cliente: { cpf: CPF[0] } }), { ok: true, idMsg: 'abc' });
    await ZAP.conectar('l1'); await ZAP.conectar('l1', NUM[1]); await ZAP.desconectar('l1'); await ZAP.optouts('l1', '2026-03-04T00:00:00.000Z');
    assert.deepStrictEqual(pedidos.map((p) => `${p.m} ${p.url}`), ['GET /status/l1', 'POST /enviar/l1', 'POST /conectar/l1', 'POST /conectar/l1', 'POST /desconectar/l1', 'GET /optouts/l1?desde=2026-03-04T00%3A00%3A00.000Z']);
    assert.ok(pedidos.every((p) => p.token === 'segredo-teste'));
    assert.deepStrictEqual(pedidos[1].corpo, { id: 'i1', para: NUM[0], texto: 'Oi' }, 'só id, número e texto vão para o serviço (nada de CPF)');
    assert.deepStrictEqual(pedidos[2].corpo, {}); assert.deepStrictEqual(pedidos[3].corpo, { numero: NUM[1] });
    process.env.ZAP_TOKEN = 'errado';
    await assert.rejects(ZAP.status('l1'), /ZAP_TOKEN diferente/);
  } finally { delete process.env.ZAP_URL; delete process.env.ZAP_TOKEN; await new Promise((ok) => srv.close(ok)); }
});

test('período da campanha: antes do início e depois do término o robô não envia; com outra campanha no período, segue por ela', () => {
  // QUARTA_10H = 04/03/2026 em Brasília
  const s = cena(); s.campanhas[0].inicio = '2026-03-05';
  assert.strictEqual(ZF.decidir(s).motivo, 'fora_periodo');
  const t = cena(); t.campanhas[0].fim = '2026-03-03';
  assert.strictEqual(ZF.decidir(t).motivo, 'fora_periodo');
  const u = cena(); Object.assign(u.campanhas[0], { inicio: '2026-03-04', fim: '2026-03-04' });
  assert.ok(ZF.decidir(u).msg, 'no dia do início e do término envia');
  // duas campanhas: a que terminou é pulada, a outra envia
  const v = cena(); const b = camp('b', { criadaEm: '2026-03-02T12:00:00.000Z' });
  v.campanhas[0].fim = '2026-03-01'; v.campanhas.push(b); v.preparo.b = prep(b);
  assert.strictEqual(ZF.decidir(v).msg.campanha, 'b');
  assert.ok(ZF.MOTIVOS.fora_periodo);
});

test('WPP-EMOJI-01: link do envio manual vai por api.whatsapp.com com o texto bem codificado (emoji inteiro, acento, quebra de linha)', () => {
  const W = require('../../public/js/msgwpp');
  const txt = 'Lienny, tudo bem? 😊🍵\n\nO Rooibos Provence voltou ao estoque! ✨ Será um prazer 💚';
  const l = W.linkComTexto('https://wa.me/5562999998888', txt);
  assert.match(l, /^https:\/\/api\.whatsapp\.com\/send\?phone=5562999998888&text=/);
  assert.strictEqual(decodeURIComponent(l.split('text=')[1]), txt, 'o texto volta igual, com os emojis');
  assert.ok(!l.includes('%EF%BF%BD'), 'nenhum caractere de substituição');
  assert.match(l, /%F0%9F%98%8A/, 'emoji codificado em 4 bytes');
  // só o número, com ou sem 55; sem número abre para escolher o contato
  assert.match(W.linkComTexto('5562999998888', 'oi'), /phone=5562999998888&text=oi$/);
  assert.strictEqual(W.linkComTexto('', 'oi'), 'https://api.whatsapp.com/send?text=oi');
  // emoji partido (metade de um par) não derruba o envio: some, o resto vai
  const partido = 'oi ' + '😊'.slice(0, 1) + ' fim';
  assert.strictEqual(decodeURIComponent(W.linkComTexto('5562999998888', partido).split('text=')[1]).replace(/\uFFFD/g, ''), 'oi  fim');
});

// ---------- Campanha Resumo diário (decisão do dono) ----------
test('RESUMO-01: Resumo diário — cada cliente recebe o texto do motivo dele, com a vendedora que mais o atende', () => {
  const c = camp('r', {
    nome: M.NOME_RESUMO, mensagem: 'reserva', filtros: { resumo: ['vence', 'repor'] },
    porMotivo: { vence: '{nome}, {apresentacao}: seus {pontos} pontos vencem em {vence}.', repor: '{nome}, {apresentacao}: seu {cha} está acabando?' },
    rodadas: [{ id: 'rr', em: '2026-03-04T09:00:00.000Z', lista: [{ cpf: CPF[0], nome: 'A', st: 'e' }, { cpf: CPF[1], nome: 'B', st: 'p', m: 'repor' }, { cpf: CPF[2], nome: 'C', st: 'p', m: 'vence' }] }],
  });
  const v = (nome) => ({ ...valores(nome), apresentacao: 'Aqui é a Ana, da Loja Um' });
  const pr = { em: new Date(QUARTA_10H - 3600e3).toISOString(), por: 'robô', rodada: 'rr', itens: { [CPF[1]]: { para: NUM[1], v: v('Bia') }, [CPF[2]]: { para: NUM[2], v: v('Caio') } } };
  const d = ZF.decidir(cena({ campanhas: [c], preparo: { r: pr } }));
  assert.strictEqual(d.msg.texto, 'Bia, Aqui é a Ana, da Loja Um: seu Earl Grey está acabando?');
  assert.strictEqual(d.msg.v, null, 'texto do motivo não tem variação');
  assert.strictEqual(d.msg.m, 'repor', 'RESUMO-MOTIVO-01: a mensagem leva o motivo (o envio anota no contato)');
  // o mesmo item, na tela: TS.msgWpp.textosDe dá o mesmo texto
  assert.deepStrictEqual(M.textosDe(c, { m: 'vence' }), [c.porMotivo.vence]);
  assert.deepStrictEqual(M.textosDe(c, { m: 'aniv' }), ['reserva'], 'motivo sem texto: a mensagem principal');
  assert.deepStrictEqual(M.textosDe(camp('x'), { m: 'vence' }), [camp('x').mensagem], 'campanha comum: ignora o motivo');
});

test('RESUMO-02: a campanha guarda o texto de cada motivo e o motivo de cada cliente (só os conhecidos)', () => {
  const r = CAMP.criar('l1', { nome: M.NOME_RESUMO, mensagem: 'x', recorrente: 'diaria', comparar: false, filtros: { resumo: ['repor'] }, porMotivo: { repor: 'oi {nome}', inventado: 'não' },
    lista: [{ cpf: CPF[0], nome: 'A', m: 'repor' }, { cpf: CPF[1], nome: 'B', m: 'qualquer', o: 'x' }, { cpf: CPF[2], nome: 'C', m: 'validade', o: 'EARL GREY' }] }, 'dono');
  assert.ok(r.ok, r.erro);
  assert.deepStrictEqual(r.ok.porMotivo, { repor: 'oi {nome}' });
  assert.deepStrictEqual(r.ok.rodadas[0].lista.map((x) => [x.m || null, x.o || null]), [['repor', null], [null, null], ['validade', 'EARL GREY']]);
  assert.ok(M.ehResumo(r.ok));
  CAMP.apagar('l1', r.ok.id);
});

test('RESUMO-03: regra forte do envio manual — já recebeu, não quer ou está na fila do robô: o servidor recusa e explica', () => {
  const agora = QUARTA_10H, SO_ROBO = '55555555555'; // cliente que só está nesta campanha
  ZF.mudarEstado('l1', (s) => { s.ligado = false; }); // os testes de cima deixaram o robô ligado
  // pode: nunca recebeu
  assert.strictEqual(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: CPF[0], contato: {}, agora }), null);
  // não quer
  assert.match(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: CPF[0], contato: { optout: true }, agora }), /pediu para não receber/);
  // recebeu há 5 dias (intervalo da loja 21): explica quando e até quando
  const b = ZF.envioManualBloqueado({ lojaId: 'l1', cpf: CPF[0], contato: { em: new Date(agora - 5 * DIA).toISOString(), por: 'robô', motivo: 'Campanha: Campanha Resumo diário' }, agora });
  assert.match(b, /já recebeu mensagem em 27\/02\/2026 pelo robô do WhatsApp \(campanha Campanha Resumo diário\)/);
  assert.match(b, /uma mensagem a cada 21 dias/);
  assert.match(b, /a partir de 20\/03\/2026/);
  // passou o intervalo: pode
  assert.strictEqual(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: CPF[0], contato: { em: new Date(agora - 22 * DIA).toISOString() }, agora }), null);
  // na fila do robô ligado: não (mas a própria campanha da fila manual não conta; robô pausado também não segura)
  const c = CAMP.criar('l1', { nome: 'Robô X', mensagem: 'oi', comparar: false, robo: true, lista: [{ cpf: SO_ROBO, nome: 'D' }] }, 'dono').ok;
  ZF.mudarEstado('l1', (s) => { s.ligado = true; s.pausa = null; });
  assert.match(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: SO_ROBO, contato: {}, agora }), /fila do robô do WhatsApp \(Robô X\)/);
  assert.strictEqual(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: SO_ROBO, contato: {}, campanha: c.id, agora }), null);
  ZF.mudarEstado('l1', (s) => { s.pausa = { em: new Date(agora).toISOString() }; });
  assert.strictEqual(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: SO_ROBO, contato: {}, agora }), null);
  ZF.mudarEstado('l1', (s) => { s.ligado = false; s.pausa = null; });
  CAMP.apagar('l1', c.id);
});

test('ZAP-NUMERO-01: envio manual trava pelo NÚMERO — outro cliente com o mesmo celular recebeu dentro do intervalo (robô ou equipe)', () => {
  const agora = QUARTA_10H, MAE = '11111111111', FILHA = '22222222222', CEL = '5562992038820';
  ZF.mudarEstado('l1', (s) => { s.ligado = false; s.pausa = null; });
  ZF.gravarJson('l1', 'enviados', {});
  // ninguém recebeu nesse número: pode
  assert.strictEqual(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: FILHA, contato: {}, para: CEL, agora }), null);
  // o robô mandou para a mãe ontem nesse número: a filha (outro CPF, mesmo celular) não recebe pela equipe
  ZF.gravarJson('l1', 'enviados', { [ZF.foneChave(CEL)]: { em: new Date(agora - DIA).toISOString(), cpf: MAE } });
  const b = ZF.envioManualBloqueado({ lojaId: 'l1', cpf: FILHA, contato: {}, para: CEL, agora });
  assert.match(b, /este celular é o mesmo de outro cliente, que já recebeu mensagem nele em/);
  assert.match(b, /pelo robô do WhatsApp/);
  assert.match(b, /uma mensagem a cada 21 dias por número/);
  // o mesmo número sem o 9º dígito também trava
  assert.match(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: FILHA, contato: {}, para: '556292038820', agora }), /mesmo de outro cliente/);
  // a própria mãe cai na trava do CPF (contato.em), não nesta; sem número na conta, esta não se aplica
  assert.strictEqual(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: MAE, contato: {}, para: CEL, agora }), null);
  assert.strictEqual(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: FILHA, contato: {}, agora }), null);
  // passou o intervalo: pode
  ZF.gravarJson('l1', 'enviados', { [ZF.foneChave(CEL)]: { em: new Date(agora - 22 * DIA).toISOString(), cpf: MAE } });
  assert.strictEqual(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: FILHA, contato: {}, para: CEL, agora }), null);
  // envio pela equipe registra o número (o robô e a equipe passam a ver um ao outro)
  ZF.gravarJson('l1', 'enviados', {});
  ZF.registrarEnvioNumero('l1', CEL, MAE, 'lyandra', agora);
  const b2 = ZF.envioManualBloqueado({ lojaId: 'l1', cpf: FILHA, contato: {}, para: CEL, agora: agora + 3600e3 });
  assert.match(b2, /por lyandra/);
  ZF.gravarJson('l1', 'enviados', {});
});

// ---------- trava "em conversa" (decisão do dono, 23/11/2026) ----------
// "A cliente começou a conversar e no mesmo dia o robô mandou a campanha: não deveria enviar hoje, mas pode lembrá-la depois."
const CONV = require('../../src/conversas');
const HORA = 3600e3;

test('ZAP-CONVERSA-01: conversa recente do cliente segura o envio, ele continua pendente e o robô manda para o próximo', () => {
  const conversas = { [NUM[0]]: new Date(QUARTA_10H - 2 * HORA).toISOString() };
  const d = ZF.decidir(cena({ conversas }));
  assert.strictEqual(d.msg.cliente.cpf, CPF[1], 'pula o primeiro (conversando) e manda para o segundo');
  assert.deepStrictEqual(d.marcar, [], 'quem está conversando não sai da fila (nada marcado)');
  // todos conversando: não envia, não marca ninguém e diz por quê
  const todos = Object.fromEntries(NUM.slice(0, 3).map((n) => [n, new Date(QUARTA_10H - HORA).toISOString()]));
  const t = ZF.decidir(cena({ conversas: todos }));
  assert.strictEqual(t.msg, undefined);
  assert.deepStrictEqual(t.marcar, []);
  assert.strictEqual(t.motivo, 'em_conversa');
  assert.ok(ZF.MOTIVOS.em_conversa);
  // quem está conversando conta nos adiados (faixa do robô), com a data em que pode sair
  const ad = ZF.adiadosConversa({ cfg: ZF.PADRAO, campanhas: cena().campanhas, preparo: cena().preparo, conversas, agora: QUARTA_10H });
  assert.deepStrictEqual(ad.map((x) => [x.cpf, x.nome, x.aPartir]), [[CPF[0], 'Pontos a', new Date(QUARTA_10H - 2 * HORA + 3 * DIA).toISOString()]]);
});

test('ZAP-CONVERSA-02: depois de N dias de conversa parada o cliente volta a receber; esperaConversa 0 desliga', () => {
  const conv = (ms) => ({ [NUM[0]]: new Date(QUARTA_10H - ms).toISOString() });
  assert.strictEqual(ZF.decidir(cena({ conversas: conv(3 * DIA - MIN) })).msg.cliente.cpf, CPF[1], 'ainda dentro dos 3 dias');
  assert.strictEqual(ZF.decidir(cena({ conversas: conv(3 * DIA) })).msg.cliente.cpf, CPF[0], 'parada há 3 dias: volta');
  const cfg5 = { ...ZF.PADRAO, esperaConversa: 5 };
  assert.strictEqual(ZF.decidir(cena({ cfg: cfg5, conversas: conv(4 * DIA) })).msg.cliente.cpf, CPF[1], 'N vem da configuração da loja');
  const cfg0 = { ...ZF.PADRAO, esperaConversa: 0 };
  assert.strictEqual(ZF.decidir(cena({ cfg: cfg0, conversas: conv(MIN) })).msg.cliente.cpf, CPF[0], '0 desliga a trava');
  assert.deepStrictEqual(ZF.adiadosConversa({ cfg: cfg0, campanhas: cena().campanhas, preparo: cena().preparo, conversas: conv(MIN), agora: QUARTA_10H }), []);
  // sem conversas: envia como antes
  assert.strictEqual(ZF.decidir(cena()).msg.cliente.cpf, CPF[0]);
  // fora do período da campanha não conta como adiado
  const c = camp('a', { fim: '2026-03-01' });
  assert.deepStrictEqual(ZF.adiadosConversa({ cfg: ZF.PADRAO, campanhas: [c], preparo: { a: prep(c) }, conversas: conv(MIN), agora: QUARTA_10H }), []);
});

test('ZAP-CONVERSA-03: o número da conversa com ou sem o 9º dígito é o mesmo cliente', () => {
  const com9 = '5562981718205', sem9 = '556281718205'; // o exemplo do dono: 62981718205 = 6281718205
  assert.strictEqual(ZF.foneChave(sem9), com9);
  const c = camp('a'), ha1h = new Date(QUARTA_10H - HORA).toISOString();
  // lista conferida com o 9 e a conversa (chave do WhatsApp) sem o 9
  const p9 = prep(c, QUARTA_10H, { [CPF[0]]: { para: com9 } });
  assert.strictEqual(ZF.decidir(cena({ preparo: { a: p9 }, conversas: { [ZF.foneChave(sem9)]: ha1h } })).msg.cliente.cpf, CPF[1]);
  // lista conferida sem o 9 e a conversa com o 9: também segura
  const p8 = prep(c, QUARTA_10H, { [CPF[0]]: { para: sem9 } });
  assert.strictEqual(ZF.decidir(cena({ preparo: { a: p8 }, conversas: { [com9]: ha1h } })).msg.cliente.cpf, CPF[1]);
});

test('ZAP-CONVERSA-04: validarCfg aceita de 0 a 30 dias; configuração antiga sem o campo fica com 3', () => {
  const ok = (o) => ZF.validarCfg({ ...ZF.PADRAO, ...o });
  assert.strictEqual(ok({ esperaConversa: 0 }).ok.esperaConversa, 0);
  assert.strictEqual(ok({ esperaConversa: '30' }).ok.esperaConversa, 30);
  for (const ruim of [-1, 31, 2.5, 'abc']) assert.ok(ok({ esperaConversa: ruim }).erro, String(ruim));
  const { esperaConversa, ...antiga } = ZF.PADRAO;
  assert.strictEqual(esperaConversa, 3);
  assert.strictEqual(ZF.validarCfg(antiga).ok.esperaConversa, 3);
  assert.strictEqual(ZF.cfgDe({ zap: { teto: 10 } }).esperaConversa, 3);
});

test('ZAP-CONVERSA-05: a conta das conversas — mensagem do robô não conta; cliente e loja (gente) contam; "lid:" fica de fora', () => {
  const ag = QUARTA_10H;
  const em = (ms) => new Date(ag - ms).toISOString();
  CONV.aplicar('l1', [
    { chat: NUM[0], id: 'a1', em: em(10 * DIA), tipo: 'texto', deMim: false, texto: 'oi' },
    { chat: NUM[0], id: 'a2', em: em(HORA), tipo: 'texto', deMim: true, texto: 'campanha' }, // do robô
    { chat: '556281718205', id: 'b1', em: em(2 * HORA), tipo: 'texto', deMim: true, texto: 'resposta da loja' }, // sem o 9
    { chat: 'lid:123456789', id: 'c1', em: em(HORA), tipo: 'texto', deMim: false, texto: 'x' },
    { chat: NUM[2], id: 'd1', em: em(40 * DIA), tipo: 'texto', deMim: false, texto: 'antiga' },
  ], ag);
  CONV.marcarRobo('l1', 'a2', 'Pontos', ag);
  const u = CONV.ultimaConversa('l1', ag);
  assert.strictEqual(u[NUM[0]], em(10 * DIA), 'a do robô (1 h atrás) não conta: vale a do cliente de 10 dias');
  assert.strictEqual(u['5562981718205'], em(2 * HORA), 'resposta da loja escrita por gente conta, na chave com o 9');
  assert.ok(!Object.keys(u).some((k) => k.startsWith('lid')), 'conversa sem número fica de fora');
  assert.strictEqual(u[NUM[2]], undefined, 'mais de 30 dias: nem lê');
  // cache pela data do índice: mensagem nova muda a conta
  CONV.aplicar('l1', [{ chat: NUM[0], id: 'a3', em: em(MIN), tipo: 'texto', deMim: false, texto: 'oi de novo' }], ag);
  assert.strictEqual(CONV.ultimaConversa('l1', ag)[NUM[0]], em(MIN));
});

test('ZAP-CONVERSA-06: laço — quem conversou hoje fica pendente, o robô manda ao próximo, a situação conta e a conversa mostra a adiada', async () => {
  CONV.aplicar('l1', [{ chat: NUM[0], id: 'k1', em: new Date(QUARTA_10H - HORA).toISOString(), tipo: 'texto', deMim: false, texto: 'oi, tem chá?' }], QUARTA_10H);
  const zap = roboDeMentira();
  const r = await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  assert.strictEqual(r.enviou, true);
  assert.strictEqual(zap.enviados[0].cliente.cpf, CPF[1], 'o primeiro está conversando: vai o segundo');
  assert.strictEqual(itemDe(CPF[0]).st, 'p', 'continua pendente');
  assert.strictEqual(ZF.adiadosDaLoja('l1', QUARTA_10H).length, 1);
  assert.deepStrictEqual(ZF.adiadaDaConversa('l1', NUM[0], QUARTA_10H), { campanha: 'Pontos', aPartir: new Date(QUARTA_10H - HORA + 3 * DIA).toISOString() });
  assert.strictEqual(ZF.adiadaDaConversa('l1', 'lid:123456789', QUARTA_10H), null);
  assert.strictEqual(ZF.adiadaDaConversa('l1', NUM[2], QUARTA_10H), null, 'quem não conversa não tem adiada');
  // pausado: a conversa não mostra adiada (o robô não está mandando)
  ZF.mudarEstado('l1', (s) => { s.pausa = { auto: false }; });
  assert.strictEqual(ZF.adiadaDaConversa('l1', NUM[0], QUARTA_10H), null);
  ZF.mudarEstado('l1', (s) => { s.pausa = null; });
  // 3 dias depois, com a conversa parada: o primeiro recebe
  const depois = QUARTA_10H + 3 * DIA; // sábado 10h (a lista é conferida de novo todo dia pelo servidor)
  ZF.gravarPreparo('l1', criada.id, [CPF[0], CPF[2]].map((cpf) => ({ cpf, para: NUM[CPF.indexOf(cpf)], v: valores('Cliente') })), 'dono', depois - HORA);
  const r2 = await ZL.passo('l1', depois, { zap, rnd: () => 0 });
  assert.strictEqual(r2.enviou, true);
  assert.strictEqual(zap.enviados[1].cliente.cpf, CPF[0]);
  assert.ok(!JSON.stringify(C.lerAuditoria(200)).includes('tem chá'), 'texto da conversa nunca na auditoria');
});

test('ZAP-CONVERSA-07: a conversa não conta como "já recebeu" no intervalo da loja (envio manual) nem grava contato', () => {
  CONV.aplicar('l1', [{ chat: NUM[3], id: 'z1', em: new Date().toISOString(), tipo: 'texto', deMim: true, texto: 'oi' }]);
  assert.strictEqual(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: CPF[3], contato: ZF.lerContatos('l1')[CPF[3]], para: NUM[3] }), null);
  assert.strictEqual(ZF.lerContatos('l1')[CPF[3]], undefined);
});

// ZAP-SEMWPP-MEM-01 (pedido do dono, 27/11/2026): número conferido "sem WhatsApp" não é tentado de novo em outra campanha
test('ZAP-SEMWPP-MEM-01: número já conferido sem WhatsApp sai das outras campanhas sem tentar e sem contar para a pausa', async () => {
  const zap = roboDeMentira({ resposta: () => ({ ok: false, motivo: 'sem_whatsapp' }) });
  await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  const sw = ZF.porChave(ZF.lerJson('l1', 'semwpp'));
  assert.ok(sw[ZF.foneChave(NUM[0])] && sw[ZF.foneChave(NUM[0])].cpf === CPF[0], 'guardou o número');
  // na decisão pura: outra campanha com o mesmo número → marca "sem WhatsApp (conferido em …)" e passa ao próximo
  const s = cena({ semwpp: { [NUM[0]]: { em: new Date(QUARTA_10H - DIA).toISOString(), cpf: CPF[0] } } });
  const d = ZF.decidir(s);
  assert.strictEqual(d.marcar.length, 1);
  assert.strictEqual(d.marcar[0].cpf, CPF[0]);
  assert.match(d.marcar[0].motivo, /^sem WhatsApp \(conferido em 03\/03\)$/);
  assert.strictEqual(d.msg.cliente.cpf, CPF[1], 'segue para o próximo');
  // depois de 180 dias, tenta de novo
  const velho = cena({ semwpp: { [NUM[0]]: { em: new Date(QUARTA_10H - (ZF.SEM_WPP_DIAS + 1) * DIA).toISOString(), cpf: CPF[0] } } });
  assert.strictEqual(ZF.decidir(velho).msg.cliente.cpf, CPF[0]);
  // "Voltar para a fila" esquece a marca daquele cliente
  assert.strictEqual(ZF.esquecerSemWpp('l1', CPF[0]), 1);
  assert.deepStrictEqual(ZF.porChave(ZF.lerJson('l1', 'semwpp')), {});
});

test('CONV-RAPIDO-01: "Atualizar as Conversas a cada" — padrão 4 s, de 3 a 60', () => {
  const ZFr = require('../../src/zapfila');
  const base = { ...ZFr.PADRAO };
  delete base.atualizaSeg;
  assert.strictEqual(ZFr.validarCfg(base).ok.atualizaSeg, 4, 'configuração antiga sem o campo: 4 s');
  assert.strictEqual(ZFr.validarCfg({ ...base, atualizaSeg: '10' }).ok.atualizaSeg, 10);
  assert.ok(ZFr.validarCfg({ ...base, atualizaSeg: 2 }).erro);
  assert.ok(ZFr.validarCfg({ ...base, atualizaSeg: 61 }).erro);
  assert.strictEqual(ZFr.cfgDe({ zap: {} }).atualizaSeg, 4);
});

test('RESUMO-MOTIVO-01: envios do Resumo diário de antes da regra entram no contato pelo histórico das listas, uma vez por loja', () => {
  const id = 'lmot';
  fs.mkdirSync(path.join(tmp, id), { recursive: true });
  fs.writeFileSync(path.join(tmp, id, 'campanhas.json'), JSON.stringify([
    { id: 'r', nome: M.NOME_RESUMO, mensagem: 'x', filtros: { resumo: ['risco'] }, recorrente: 'diaria', rodadas: [
      { id: 'b', em: '2026-12-15T12:00:00.000Z', lista: [{ cpf: CPF[0], st: 'e', m: 'risco', em: '2026-12-15T12:45:00.000Z' }, { cpf: CPF[1], st: 'p', m: 'repor' }] },
      { id: 'a', em: '2026-11-23T12:00:00.000Z', lista: [{ cpf: CPF[0], st: 'e', m: 'atencao', em: '2026-11-23T19:19:00.000Z' }, { cpf: CPF[2], st: 'e', m: 'repor', em: '2026-11-23T19:20:00.000Z' }] }] },
    { id: 'n', nome: 'Comum', mensagem: 'x', filtros: {}, rodadas: [{ id: 'c', em: '2026-11-23T12:00:00.000Z', lista: [{ cpf: CPF[3], st: 'e', m: 'repor', em: '2026-11-23T19:21:00.000Z' }] }] },
  ]));
  fs.writeFileSync(path.join(tmp, id, 'contatos.json'), JSON.stringify({ [CPF[0]]: { em: '2026-12-15T12:45:00.000Z', motivo: 'Campanha: Campanha Resumo diário' } }));
  assert.strictEqual(ZF.motivosDoHistorico(id), 2);
  const ct = JSON.parse(fs.readFileSync(path.join(tmp, id, 'contatos.json'), 'utf8'));
  assert.deepStrictEqual(ct[CPF[0]].mot, { sumiu: '2026-12-15T12:45:00.000Z' }, 'o envio mais novo do mesmo assunto');
  assert.strictEqual(ct[CPF[0]].motivo, 'Campanha: Campanha Resumo diário', 'o resto do contato fica');
  assert.deepStrictEqual(ct[CPF[2]], { mot: { repor: '2026-11-23T19:20:00.000Z' } });
  assert.ok(!ct[CPF[1]] && !ct[CPF[3]], 'pendente e campanha comum não contam');
  assert.strictEqual(ZF.motivosDoHistorico(id), 0, 'uma vez só');
});

// ---------- envio em andamento, resultado incerto e número (rodada de testes, 23/12/2026) ----------
const LINK = (n) => 'https://wa.me/' + n; // o que a tela manda (clientes.js e campanhas.js)
/** robô de mentira que guarda o envio e responde pelo id (serviço novo); `mem` = o que o serviço sabe */
function roboNovo(o = {}) {
  const z = roboDeMentira(o);
  z.mem = {}; z.perguntas = [];
  z.status = async () => ({ estado: z.estado, numeroFim: '8888', desde: z.desde || null, registraEnvio: true, ...(z.travou ? { travou: z.travou } : {}) });
  z.resultado = async (loja, id) => { z.perguntas.push(id); return z.mem[id] || { situacao: 'nunca' }; };
  return z;
}
const idDe = (cpf) => `${criada.id}-${criada.rodadas[0].id}-${cpf}`;
const lojaAgora = (t) => new Date(t).toISOString();

test('ZAP-NUMERO-02: a trava pelo número vale com o link que a tela manda (não só com os dígitos)', () => {
  assert.strictEqual(ZF.numeroDe(LINK(NUM[0])), NUM[0]);
  assert.strictEqual(ZF.numeroDe(LINK('556281718205') + '?text=Oi 10'), '5562981718205', 'sem o 9º dígito e com texto no link');
  assert.strictEqual(ZF.numeroDe('62911110001'), NUM[0]);
  for (const ruim of ['', null, '123', LINK('55')]) assert.strictEqual(ZF.numeroDe(ruim), '');
  ZF.mudarEstado('l1', (s) => { s.ligado = false; });
  ZF.registrarEnvioNumero('l1', LINK(NUM[0]), CPF[0], 'ana', QUARTA_10H);
  assert.deepStrictEqual(ZF.lerJson('l1', 'enviados')[NUM[0]], { em: lojaAgora(QUARTA_10H), cpf: CPF[0], por: 'ana' });
  assert.match(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: CPF[1], contato: {}, para: LINK(NUM[0]), agora: QUARTA_10H + MIN }), /mesmo de outro cliente/);
});

test('ZAP-ANDAMENTO-01: o painel reiniciou no meio do envio → pergunta o resultado pelo id e não manda de novo', async () => {
  // o painel gravou o envio e caiu antes da resposta (o robô mandou e guardou o resultado)
  const zap = roboNovo();
  let noMeio = null;
  zap.enviar = async (loja, msg) => { zap.enviados.push(msg); noMeio = ZF.lerEstado('l1').andamento; throw new Error('caiu'); };
  await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  assert.deepStrictEqual(Object.keys(noMeio), [idDe(CPF[0])], 'o registro é gravado antes de chamar o serviço');
  assert.ok(!JSON.stringify(noMeio).includes('1.250 pontos'), 'sem o texto da mensagem');
  // ainda saindo: espera, sem mandar a ninguém
  zap.mem[idDe(CPF[0])] = { situacao: 'andamento' };
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H + 3600e3, { zap, rnd: () => 0 })).motivo, 'sem_confirmacao');
  assert.strictEqual(zap.enviados.length, 1);
  // saiu: marca enviada com a hora do envio, uma vez só — mesmo com o robô pausado
  ZF.mudarEstado('l1', (s) => { s.pausa = { em: 'x' }; });
  zap.mem[idDe(CPF[0])] = { situacao: 'pronto', res: { ok: true, idMsg: 'm9' } };
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H + 2 * 3600e3, { zap, rnd: () => 0 })).enviou, true);
  assert.strictEqual(zap.enviados.length, 1, 'não reenviou');
  assert.strictEqual(itemDe(CPF[0]).st, 'e');
  assert.strictEqual(ZF.lerContatos('l1')[CPF[0]].em, lojaAgora(QUARTA_10H));
  assert.strictEqual(ZF.lerEstado('l1').andamento, null);
  assert.strictEqual(ZF.lerEstado('l1').falhas, 0);
});

test('ZAP-ANDAMENTO-01: o serviço nunca entregou → tenta de novo com o mesmo id; sem resposta por 20 h → sai como incerto', async () => {
  const zap = roboNovo({ resposta: () => new Error('indisponível') });
  await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  zap.resposta = () => ({ ok: true });
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H + 900e3, { zap, rnd: () => 0 })).enviou, true);
  assert.deepStrictEqual(zap.enviados.map((m) => m.id), [idDe(CPF[0]), idDe(CPF[0])]);
  // sem resposta até o serviço esquecer o id
  montarLoja();
  const z2 = roboNovo({ resposta: () => new Error('indisponível') });
  z2.resultado = async () => { throw new Error('indisponível'); };
  await ZL.passo('l1', QUARTA_10H, { zap: z2, rnd: () => 0 });
  await ZL.passo('l1', QUARTA_10H + 3600e3, { zap: z2, rnd: () => 0 });
  assert.strictEqual(z2.enviados.length, 1);
  z2.resposta = () => ({ ok: true });
  await ZL.passo('l1', QUARTA_10H + DIA, { zap: z2, rnd: () => 0 });
  assert.strictEqual(itemDe(CPF[0]).st, 'x');
  assert.strictEqual(itemDe(CPF[0]).motivo, 'pode ter saído: confira na conversa');
  assert.ok(z2.enviados.slice(1).every((m) => m.para !== NUM[0]), 'nunca de novo para o mesmo cliente');
});

test('ZAP-ANDAMENTO-01: serviço antigo — repete o mesmo id; se o WhatsApp religou depois do envio, ou a conversa andou, não repete', async () => {
  // religou depois do envio: não há como saber
  const zap = roboDeMentira({ resposta: () => new Error('o robô do WhatsApp não respondeu') });
  await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  zap.status = async () => ({ estado: 'conectado', desde: lojaAgora(QUARTA_10H + MIN) });
  zap.resposta = () => ({ ok: true });
  const r = await ZL.passo('l1', QUARTA_10H + 900e3, { zap, rnd: () => 0 });
  assert.strictEqual(r.msg.cliente.cpf, CPF[1], 'o robô segue para o próximo');
  assert.match(itemDe(CPF[0]).motivo, /pode ter saído/);
  // a conversa andou depois do envio (pode ser a própria mensagem)
  const c = camp('a'), id = `a-ra-${CPF[0]}`;
  const x = { cpf: CPF[0], para: NUM[0], em: lojaAgora(QUARTA_10H - 3600e3) };
  const d = ZF.decidir(cena({ campanhas: [c], estado: { ligado: true, andamento: { [id]: x } }, conversas: { [NUM[0]]: lojaAgora(QUARTA_10H - 3500e3) } }));
  assert.strictEqual(d.marcar[0].incerto, id);
  assert.strictEqual(d.msg.cliente.cpf, CPF[1]);
  // outra campanha, mesmo cliente: espera o resultado em vez de mandar
  const d2 = ZF.decidir(cena({ campanhas: [c], estado: { ligado: true, andamento: { 'outra-r-1': x } } }));
  assert.deepStrictEqual([d2.marcar, d2.msg.cliente.cpf], [[], CPF[1]]);
});

test('ZAP-INCERTO-01: falha que pode ter saído — o cliente sai da vez com o motivo, o robô segue, e só a loja devolve à fila', async () => {
  const zap = roboNovo({ resposta: (m) => (m.para === NUM[0] ? { ok: false, motivo: 'falha', incerta: true } : { ok: true }) });
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 })).motivo, 'falha');
  assert.strictEqual(itemDe(CPF[0]).st, 'x');
  assert.strictEqual(itemDe(CPF[0]).motivo, 'pode ter saído: confira na conversa');
  assert.strictEqual(M.categoriaPulo('x', itemDe(CPF[0]).motivo), 'outros');
  assert.strictEqual(ZF.lerEstado('l1').falhas, 1, 'conta para a pausa por falhas seguidas');
  assert.ok(auditoria().includes('robô do WhatsApp: envio sem confirmação (pode ter saído)'));
  assert.ok(!JSON.stringify(C.lerAuditoria(5)).includes(NUM[0]) && !JSON.stringify(C.lerAuditoria(5)).includes(CPF[0]), 'sem número nem CPF completos');
  const r = await ZL.passo('l1', QUARTA_10H + 900e3, { zap, rnd: () => 0 });
  assert.strictEqual(r.msg.cliente.cpf, CPF[1], 'o robô segue para o próximo');
  // a equipe também não manda em cima, nem para outro cliente do mesmo número
  const ct = ZF.lerContatos('l1')[CPF[0]];
  assert.match(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: CPF[0], contato: ct, agora: QUARTA_10H + DIA, campanha: criada.id }), /pode já ter recebido/);
  assert.match(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: CPF[3], contato: {}, para: LINK(NUM[0]), agora: QUARTA_10H + DIA }), /mesmo de outro cliente/);
  // a loja conferiu que não saiu: volta para a fila, sem a marca, com um id novo
  CAMP.marcar('l1', criada.id, criada.rodadas[0].id, CPF[0], 'p', 'ana', 'liberado');
  ZF.esquecerIncerto('l1', CPF[0]);
  assert.strictEqual(ZF.lerContatos('l1')[CPF[0]].em, undefined);
  assert.strictEqual(ZF.lerJson('l1', 'enviados')[NUM[0]], undefined);
  zap.resposta = () => ({ ok: true });
  const r2 = await ZL.passo('l1', QUARTA_10H + 1800e3, { zap, rnd: () => 0 });
  assert.strictEqual(r2.msg.id, idDe(CPF[0]) + '-v1');
  assert.strictEqual(itemDe(CPF[0]).st, 'e');
});

test('ZAP-INCERTO-01: a marca de contatado de antes volta quando a loja devolve à fila', async () => {
  const antes = { em: lojaAgora(QUARTA_10H - 60 * DIA), por: 'ana', motivo: 'Hoje' };
  ZF.mudarContato('l1', CPF[0], (c) => Object.assign(c, antes));
  const zap = roboNovo({ resposta: () => ({ ok: false, motivo: 'falha', incerta: true }) });
  await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  assert.strictEqual(ZF.lerContatos('l1')[CPF[0]].em, lojaAgora(QUARTA_10H));
  ZF.esquecerIncerto('l1', CPF[0]);
  assert.deepStrictEqual(ZF.lerContatos('l1')[CPF[0]], antes);
});

test('ZAP-INCERTO-01: serviço antigo (falha sem dizer se saiu) — o cliente vai para o fim da vez; falhou de novo, sai como incerto', async () => {
  // o serviço antigo devolve a mesma falha guardada para o id do primeiro cliente
  const zap = roboDeMentira({ resposta: (m) => (m.para === NUM[0] ? { ok: false, motivo: 'falha' } : { ok: true }) });
  let t = QUARTA_10H;
  for (let k = 0; k < 4; k++) { await ZL.passo('l1', t, { zap, rnd: () => 0 }); t += 900e3; }
  assert.deepStrictEqual(zap.enviados.map((m) => m.para), [NUM[0], NUM[1], NUM[2], NUM[0]], 'não trava os outros');
  assert.strictEqual(ZF.lerEstado('l1').pausa, null);
  assert.match(itemDe(CPF[0]).motivo, /pode ter saído/);
  // certeza de que não saiu (serviço novo): só vai para o fim da vez e não segura a equipe
  montarLoja();
  const z2 = roboNovo({ resposta: () => ({ ok: false, motivo: 'falha', incerta: false }) });
  await ZL.passo('l1', QUARTA_10H, { zap: z2, rnd: () => 0 });
  assert.strictEqual(itemDe(CPF[0]).st, 'p');
  assert.strictEqual(ZF.envioManualBloqueado({ lojaId: 'l1', cpf: CPF[0], contato: {}, para: NUM[0], campanha: criada.id, agora: QUARTA_10H + MIN }), null);
  // e as falhas seguidas continuam pausando o robô
  await ZL.passo('l1', QUARTA_10H + 900e3, { zap: z2, rnd: () => 0 });
  assert.strictEqual((await ZL.passo('l1', QUARTA_10H + 1800e3, { zap: z2, rnd: () => 0 })).pausou, true);
});

test('ZAP-ANDAMENTO-02: enquanto o robô está mandando, a equipe não manda para o mesmo cliente nem para o mesmo número — nem pela própria campanha', async () => {
  const zap = roboNovo(), b = [];
  const manual = (o) => ZF.envioManualBloqueado({ lojaId: 'l1', contato: {}, agora: QUARTA_10H + 20e3, ...o });
  zap.enviar = async () => {
    b.push(manual({ cpf: CPF[0], campanha: criada.id }), manual({ cpf: CPF[3], para: LINK(NUM[0]) }), manual({ cpf: CPF[1], campanha: criada.id, para: LINK(NUM[1]) }), manual({ cpf: CPF[0], soOptout: true }));
    return { ok: true };
  };
  await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  assert.match(b[0], /o robô do WhatsApp está mandando/); assert.match(b[1], /o robô do WhatsApp está mandando/);
  assert.strictEqual(b[2], null, 'outro cliente da campanha pode');
  assert.strictEqual(b[3], null, 'Lista de espera: só "não quer" trava');
});

test('ZAP-NAOQUER-NUM-01: quem respondeu "parar" não recebe da equipe por nenhum cliente do mesmo número, nem pela Lista de espera', () => {
  ZF.mudarEstado('l1', (s) => { s.ligado = false; });
  ZF.gravarJson('l1', 'naoquer', { [NUM[0]]: { em: lojaAgora(QUARTA_10H), cpfs: [CPF[0]] }, [NUM[2]]: { em: lojaAgora(QUARTA_10H), cpfs: [] }, 5562981718205: { em: lojaAgora(QUARTA_10H), cpfs: [CPF[0]] } });
  const b = (o) => ZF.envioManualBloqueado({ lojaId: 'l1', contato: {}, agora: QUARTA_10H + DIA, ...o });
  for (const para of [NUM[0], LINK(NUM[0]), LINK('556281718205')]) for (const soOptout of [false, true]) assert.match(b({ cpf: CPF[1], para, soOptout }), /pediu para não receber/, para);
  assert.strictEqual(ZF.lerContatos('l1')[CPF[1]], undefined, 'o número é de outro cliente: não marca este');
  assert.match(b({ cpf: undefined, para: LINK(NUM[0]), soOptout: true }), /pediu para não receber/, 'Lista de espera sem CPF');
  assert.strictEqual(b({ cpf: CPF[1], para: LINK(NUM[1]) }), null);
  // a tela da Lista de espera manda o número
  assert.match(fs.readFileSync(path.join(__dirname, '../../public/js/espera.js'), 'utf8'), /contatos\/conferir'.*body: JSON\.stringify\(\{ loja, cpf: p\.cliente\.cpf \|\| undefined, para, espera: true \}\)/);
  // número ainda sem dono: é deste cliente, e "Voltou a aceitar" na ficha dele libera
  assert.match(b({ cpf: CPF[2], para: LINK(NUM[2]) }), /pediu para não receber/);
  assert.strictEqual(ZF.lerContatos('l1')[CPF[2]].optout, true);
  ZF.voltouAAceitar('l1', CPF[2]);
  assert.strictEqual(b({ cpf: CPF[2], para: LINK(NUM[2]) }), null);
});

test('ZAP-SEMWPP-VOLTA-01: "Voltar para a fila" depois de "sem WhatsApp" confere de novo (id novo), mesmo com a lista refeita', async () => {
  // o serviço lembra o "sem WhatsApp" do id por 24 h
  const sem = new Set([NUM[0]]), mem = {};
  const zap = roboDeMentira({ resposta: (m) => mem[m.id] || (mem[m.id] = sem.has(m.para) ? { ok: false, motivo: 'sem_whatsapp' } : { ok: true }) });
  await ZL.passo('l1', QUARTA_10H, { zap, rnd: () => 0 });
  assert.strictEqual(itemDe(CPF[0]).motivo, 'sem WhatsApp');
  sem.clear(); // a loja conferiu: o número tem WhatsApp
  CAMP.marcar('l1', criada.id, criada.rodadas[0].id, CPF[0], 'p', 'ana', 'liberado');
  ZF.esquecerSemWpp('l1', CPF[0]);
  CAMP.refazerLista('l1', criada.id, criada.rodadas[0].id, CPF.slice(0, 3).map((cpf) => ({ cpf, nome: 'C' })));
  await ZL.passo('l1', QUARTA_10H + 900e3, { zap, rnd: () => 0 });
  assert.strictEqual(itemDe(CPF[0]).st, 'e', 'conferiu de novo e saiu');
  // devolver quem foi pulado por outro motivo não muda o id
  CAMP.marcar('l1', criada.id, criada.rodadas[0].id, CPF[1], 'x', 'ana', 'viajando');
  CAMP.marcar('l1', criada.id, criada.rodadas[0].id, CPF[1], 'p', 'ana', 'liberado');
  assert.strictEqual(itemDe(CPF[1]).tent, undefined);
});

test('ZAP-PARAR-REG-01: o WhatsApp foi religado → o painel relê os "parar" desde o começo do buraco, uma vez (vale com o serviço antigo)', async () => {
  const zap = roboDeMentira(), pedidos = [];
  const velho = { de: NUM[0], em: lojaAgora(QUARTA_10H - 3 * 3600e3) };
  let travou = null, itens = [];
  zap.status = async () => ({ estado: 'conectado', ...(travou ? { travou } : {}) });
  zap.optouts = async (l, desde) => { pedidos.push(desde); return { itens: itens.filter((x) => x.em >= desde) }; }; // como o serviço antigo: filtra pela hora da mensagem
  ZF.mudarEstado('l1', (s) => { s.pausa = { em: 'x' }; s.optoutsDesde = lojaAgora(QUARTA_10H - MIN); });
  await ZL.passo('l1', QUARTA_10H, { zap });
  itens = [velho];
  travou = { em: velho.em, desde: lojaAgora(QUARTA_10H - 4 * 3600e3), estado: 'ok', voltouEm: lojaAgora(QUARTA_10H + MIN), mensagens: 1 };
  await ZL.passo('l1', QUARTA_10H + 2 * MIN, { zap });
  assert.strictEqual(ZF.lerContatos('l1')[CPF[0]].optout, true, 'o "parar" do buraco vale');
  await ZL.passo('l1', QUARTA_10H + 3 * MIN, { zap });
  assert.deepStrictEqual(pedidos.map((x) => Date.parse(x) - QUARTA_10H), [-MIN, -4 * 3600e3, MIN], 'relê uma vez só');
});

test('MSG-DIA-01: "já recebeu em" mostra o dia de Brasília (envio depois das 21h)', () => {
  assert.strictEqual(M.textoBloqueio({ tipo: 'recente', em: '2026-12-15T00:30:00.000Z', motivo: 'Hoje' }), 'já recebeu em 14/12/2026 (Hoje)');
  assert.strictEqual(M.textoBloqueio({ tipo: 'recente', em: '2026-12-15T13:00:00.000Z' }), 'já recebeu em 15/12/2026');
  const d = ZF.decidir(cena({ semwpp: { [NUM[0]]: { em: '2026-03-04T01:00:00.000Z', cpf: CPF[0] } } }));
  assert.strictEqual(d.marcar[0].motivo, 'sem WhatsApp (conferido em 03/03)');
});

test('ZAP-CEL-TROCA-01: celular trocado pelo painel — a lista conferida com o número antigo não vale mais para o cliente', () => {
  assert.strictEqual(ZF.tirarDoPreparo('l1', [CPF[0]], NUM[1]), 2, 'o cliente e quem estava com o número novo');
  const d = ZF.proxima('l1', QUARTA_10H);
  assert.strictEqual(d.msg.cliente.cpf, CPF[2], 'os outros continuam');
  assert.strictEqual(itemDe(CPF[0]).st, 'p', 'espera a próxima conferência');
});

test('ZAP-NAOQUER-FICHA-01: "não quer" marcado na ficha trava o celular para o robô e para a equipe, sem marcar o outro cliente', () => {
  const f = () => ZF.lerJson('l1', 'naoquerficha'), b = (o) => ZF.envioManualBloqueado({ lojaId: 'l1', contato: {}, agora: QUARTA_10H + DIA, ...o });
  ZF.mudarEstado('l1', (s) => { s.ligado = false; });
  ZF.gravarJson('l1', 'naoquer', {}); ZF.gravarJson('l1', 'naoquerficha', {});
  assert.strictEqual(ZF.naoQuerNaFicha('l1', CPF[0], LINK(NUM[0])), NUM[0]);
  // robô: o cliente do mesmo número sai da fila; a ficha dele não é marcada
  const c0 = cena({}), c = c0.campanhas[0], it = c.rodadas[0].lista[1], preparo = { a: { ...c0.preparo.a, itens: { ...c0.preparo.a.itens, [it.cpf]: { ...c0.preparo.a.itens[it.cpf], para: NUM[0] } } } };
  const d = ZF.decidir({ ...c0, preparo, naoquerFicha: f() });
  const m = d.marcar.find((x) => x.cpf === it.cpf);
  assert.deepStrictEqual([m.st, m.motivo, m.optout], ['o', ZF.ORIGEM_FICHA, undefined]);
  // equipe, Lista de espera e Conversas
  for (const soOptout of [false, true]) assert.match(b({ cpf: CPF[1], para: LINK(NUM[0]), soOptout }), /mesmo de outro cliente, que pediu para não receber/);
  assert.strictEqual(ZF.numeroNaoQuer('l1', NUM[0]), true);
  assert.strictEqual(ZF.lerContatos('l1')[CPF[1]], undefined);
  assert.strictEqual(b({ cpf: CPF[1], para: LINK(NUM[1]) }), null);
  // dois clientes do mesmo número marcados: só fica livre quando os dois voltam a aceitar
  ZF.naoQuerNaFicha('l1', CPF[1], NUM[0]);
  ZF.voltouAAceitar('l1', CPF[0]);
  assert.strictEqual(ZF.numeroNaoQuer('l1', NUM[0]), true);
  ZF.voltouAAceitar('l1', CPF[1]);
  assert.deepStrictEqual([ZF.numeroNaoQuer('l1', NUM[0]), f()], [false, {}]);
});

test('ZAP-NAOQUER-FICHA-01: ao carregar os dados, entram os marcados antes da regra e o número acompanha quem trocou de celular', () => {
  ZF.gravarJson('l1', 'naoquerficha', {});
  ZF.mudarContato('l1', CPF[2], (c) => Object.assign(c, { optout: true }));
  ZF.mudarContato('l1', CPF[3], (c) => Object.assign(c, { optout: true }));
  const nums = () => Object.keys(ZF.lerJson('l1', 'naoquerficha')).sort();
  assert.strictEqual(ZF.conferirNaoQuerFicha('l1', [{ cpf: CPF[2], celular: '(62) 91111-0003' }, { cpf: CPF[0], celular: NUM[0] }]), true);
  assert.deepStrictEqual(nums(), [NUM[2]]);
  assert.strictEqual(ZF.conferirNaoQuerFicha('l1', [{ cpf: CPF[2], celular: NUM[2] }]), false, 'nada mudou: não grava');
  assert.strictEqual(ZF.conferirNaoQuerFicha('l1', []), false, 'cadastro não carregou: fica o que tinha');
  ZF.naoQuerNaFicha('l1', CPF[3], NUM[3]);
  ZF.conferirNaoQuerFicha('l1', [{ cpf: CPF[2], celular: NUM[1] }]);
  assert.deepStrictEqual(nums(), [NUM[1], NUM[3]], 'trocou de celular; quem está fora do cadastro continua com o número que tinha');
  for (const k of [2, 3]) { ZF.mudarContato('l1', CPF[k], (c) => { delete c.optout; }); }
  ZF.conferirNaoQuerFicha('l1', [{ cpf: CPF[2], celular: NUM[1] }]);
  assert.deepStrictEqual(nums(), []);
});
