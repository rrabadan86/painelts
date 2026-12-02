'use strict';
/* Cobertura das regras do robô da NF-e e do coletor que só tinham leitura do código (matriz de rastreabilidade):
   NFE-04 (o 409 do próprio coletor.py), NFE-06 (conferência antes de salvar, pelas funções puras do robô),
   NFE-07 (SIMULAR para antes do clique final, rodando o fluxo com uma página de mentira), COL-03 (nenhum robô grava
   fora dos fluxos aprovados), COL-04 (FIXE só observa), COL-06 (o JSON que o robô escreve é o que o painel lê, de ponta a
   ponta: o pedido do painel → robô → resultado → painel), COL-07 (logs sem segredo nem CPF inteiro) e NF-FILA-01 (o
   laço da fila não morre). Nada abre o AppNext, o FIXE nem a internet: o Python roda com o Playwright de mentira. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const RAIZ = path.join(__dirname, '..', '..');
const COLETOR = path.join(RAIZ, 'coletor');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cob-nfe-'));
process.env.DATA_DIR = tmp;
const DEV = require('../../src/devolucao');
const temPython = spawnSync('python3', ['--version']).status === 0;

test.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })); // dados temporários: apaga

/** roda um programa Python com o robô da NF-e importado (Playwright e dependências de mentira); devolve o JSON impresso */
function python(corpo, env = {}) {
  const prog = `
import sys, types, json, os
os.environ.update({'SAIDA_ARQUIVO': ${JSON.stringify(path.join(tmp, 'nao-usado.xlsx'))}, 'APPNEXT_REDE': 'teste', 'APPNEXT_USER': 'teste', 'APPNEXT_PASS': 'teste'})  # valores de mentira
pw = types.ModuleType('playwright'); api = types.ModuleType('playwright.sync_api'); api.sync_playwright = None; api.TimeoutError = TimeoutError
sys.modules['playwright'] = pw; sys.modules['playwright.sync_api'] = api
def falso(nome, **attrs):
    try: __import__(nome)
    except ImportError:
        m = types.ModuleType(nome); m.__dict__.update(attrs); sys.modules[nome] = m
falso('dotenv', load_dotenv=lambda *a, **k: None)
falso('openpyxl', Workbook=object)
falso('openpyxl.styles', Font=object, Alignment=object)
sys.path.insert(0, ${JSON.stringify(COLETOR)})
${corpo}`;
  const r = spawnSync('python3', ['-c', prog], { encoding: 'utf8', env: { ...process.env, ...env }, cwd: tmp });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

// página de mentira do AppNext: responde ao que o robô pergunta e anota se ele mandou gravar (formCadastrar/salvarRascunho)
const PAGINA = `
import nextsoft_nfe as N
logs = []
N.log = lambda m: logs.append(str(m))
class Teclado:
    def press(self, k): pass
class Loc:
    def __init__(self, pg): self.pg = pg
    def count(self): return 1 if self.pg.gravou else 0
class Pagina:
    def __init__(self, nota):
        self.nota = nota; self.gravou = []; self.url = 'https://app.exemplo/#/estoque/saida-devolucao/devolucao/x'; self.keyboard = Teclado()
    def wait_for_timeout(self, ms): pass
    def on(self, ev, fn): pass
    def locator(self, sel): return Loc(self)
    def evaluate(self, js, arg=None):
        if js is N.DEVOLVER or js is N.PARCEIRO: return json.loads(json.dumps(self.nota))
        if 'montarDevolucao' in js and 'pronta' in js:
            return {'pronta': True, 'itens': 1, 'regras': 1, 'motivos': 1, 'series': 1, 'finalidades': 1, 'fretes': 1}
        if 'formCadastrar' in js or 'salvarRascunho' in js:
            self.gravou.append(arg if arg is not None else True); self.url = 'https://app.exemplo/#/estoque/saida-produto'; return True
        if 'toast' in js: return []
        return None
homologados = []
N.id_da_resposta = lambda resp: '11111111-2222-3333-4444-555555555555'
def homologar_falso(page, sid):
    homologados.append(sid)
    return {'status': 'Homologada', 'numero': 321, 'serie': 1, 'chave': '5' * 44, 'protocolo': '1', 'cStat': '100', 'mensagem': 'Autorizado'}
N.homologar = homologar_falso
from datetime import datetime
def nota_dev(pedido, preco, produtos=None, total=None):
    pr = lambda c: preco[c] if isinstance(preco, dict) else preco
    itens = [{'codigo': i['codigo'], 'nome': 'Chá ' + i['codigo'], 'qtd': i['qtd'], 'preco': pr(i['codigo']), 'total': round(i['qtd'] * pr(i['codigo']), 2)} for i in pedido['itens']]
    soma = round(sum(i['total'] for i in itens), 2)
    return {'cfop': '5202', 'regra': 'DEVOLUÇÃO AO FORNECEDOR', 'regras': [], 'chaveRef': '4' * 44, 'datas': [], 'modLog': [], 'trocados': [],
            'invalida': [], 'idsFaltando': [], 'itens': itens, 'produtos': soma if produtos is None else produtos, 'total': soma if total is None else total}
def rodar(fn, pedido, nota, saida, simular_env=False):
    N.SAIDA = saida; N.SIMULAR = simular_env
    pg = Pagina(nota); erro = None; volta = None
    try: volta = fn(pg, pedido, datetime.now())
    except RuntimeError as e: erro = str(e)
    return {'volta': volta, 'erro': erro, 'gravou': pg.gravou}
`;

const notaEntrada = (n) => ({ id: `0000000${n}-aaaa-bbbb-cccc-dddddddddddd`, nf: 19000 + n, serie: 1, emissao: '2026-11-20', entrada: '2026-11-21', fornecedor: 'TSB', total: 100,
  itens: [{ cod: '406', nome: 'Top Tea', un: 'UN', qtd: 10, vu: 12.5 }, { cod: '11106CX', nome: 'Pu Erh', un: 'UN', qtd: 6, vu: 30 }] });
function devolucaoPedida(n, emitir) {
  const d = DEV.criar('lc', notaEntrada(n), { itens: [{ cod: '406', tipo: 'faltou', qtd: 2 }, { cod: '11106CX', tipo: 'faltou', qtd: 1 }] }, 'g').ok;
  assert.ok(DEV.pedirNfe('lc', d, !emitir, emitir).ok);
  const envio = path.join(tmp, 'lc', 'nfe', 'envio');
  return { d, entrada: path.join(envio, d.id + '.json'), saida: path.join(envio, d.id + '.resultado.json') };
}

// ======================================= NFE-06: funções puras de conferência =======================================
test('NFE-06: a conferência do robô (venda e devolução) acusa produto, quantidade, preço, estoque e total que não batem — e com erro nada é salvo', (t) => {
  if (!temPython) { t.skip('sem python3'); return; }
  const o = python(`${PAGINA}
ped = {'itens': [{'codigo': '406', 'qtd': 2}, {'codigo': '11106CX', 'qtd': 1}]}
ok = nota_dev(ped, 10)
casos = {}
casos['ok'] = N.conferir_devolucao(ped, ok)
q = json.loads(json.dumps(ok)); q['itens'][0]['qtd'] = 3
casos['qtd'] = N.conferir_devolucao(ped, q)
m = json.loads(json.dumps(ok)); m['itens'] = m['itens'][:1]
casos['itens'] = N.conferir_devolucao(ped, m)
p = nota_dev(ped, 10, produtos=40)
casos['produtos'] = N.conferir_devolucao(ped, p)
tt = nota_dev(ped, 10, total=80)
casos['total'] = N.conferir_devolucao(ped, tt)
iv = json.loads(json.dumps(ok)); iv['invalida'] = ['cfop']; iv['idsFaltando'] = ['ncmId']
casos['invalida'] = N.conferir_devolucao(ped, iv)
imp = nota_dev(ped, 10, total=36)  # impostos por fora (IPI/ST) dentro do limite
casos['impostos'] = N.conferir_devolucao(ped, imp)
pv = {'itens': [{'produtoId': 'p1', 'codigo': '406', 'qtd': 2, 'preco': 10}], 'total': 20}
lido = lambda **k: {'produtoId': 'p1', 'codigo': '406', 'nome': 'Top Tea', 'qtd': 2, 'preco': 10, 'estoque': [], **k}
venda = {
  'ok': N.conferir_venda(pv, {'invalida': False, 'itens': [lido()], 'total': 20}),
  'produto': N.conferir_venda(pv, {'invalida': False, 'itens': [lido(produtoId='p2')], 'total': 20}),
  'preco': N.conferir_venda(pv, {'invalida': False, 'itens': [lido(preco=11)], 'total': 22}),
  'estoque': N.conferir_venda(pv, {'invalida': False, 'itens': [lido(estoque=[['saldo', 1]])], 'total': 20}),
  'total': N.conferir_venda(pv, {'invalida': False, 'itens': [lido()], 'total': 25}),
  'faltou': N.conferir_venda({**pv, 'itens': pv['itens'] * 2}, {'invalida': True, 'itens': [lido()], 'total': 20}),
}
print(json.dumps({'dev': casos, 'venda': venda}))`, { ACAO: 'devolucao', ENTRADA_NFE: path.join(tmp, 'x.json'), SAIDA_RESULTADO: path.join(tmp, 'x.resultado.json') });
  assert.deepEqual(o.dev.ok, [[], 30]);
  assert.match(o.dev.qtd[0].join(), /item 406 com quantidade diferente/);
  assert.match(o.dev.itens[0].join(), /a nota ficou com 1 itens e a devolução tem 2/);
  assert.match(o.dev.produtos[0].join(), /não bate com a soma dos itens/);
  assert.match(o.dev.total[0].join(), /fora do esperado/);
  assert.match(o.dev.invalida[0].join(), /campo obrigatório faltando \(cfop\).*sem Guid válido \(ncmId\)/);
  assert.deepEqual(o.dev.impostos[0], [], 'impostos por fora até 60% não barram');
  assert.deepEqual(o.venda.ok, []);
  assert.match(o.venda.produto.join(), /produto 406 diferente do pedido/);
  assert.match(o.venda.preco.join(), /produto 406 diferente/);
  assert.match(o.venda.estoque.join(), /sem estoque no AppNext: 406 .* tem 1 e a nota pede 2/);
  assert.match(o.venda.total.join(), /total R\$ 25\.00 diferente do painel/);
  assert.match(o.venda.faltou.join(), /campo obrigatório.*1 produtos e o painel mandou 2/);
});

test('NFE-06/NFE-DEV-02: antes de concluir a devolução, o total do teste ou o valor confirmado no painel tem de bater (1 centavo por item)', (t) => {
  if (!temPython) { t.skip('sem python3'); return; }
  const o = python(`${PAGINA}
r = {'itens': [{}, {}], 'total': 30}
def caso(pedido, prod):
    try: return ['ok', N.conferir_emissao_devolucao(pedido, r, prod)]
    except RuntimeError as e: return ['erro', str(e)]
print(json.dumps({
  'teste_ok': caso({'emitir': True, 'totalTeste': 30.005}, 30),
  'teste_mudou': caso({'emitir': True, 'totalTeste': 31}, 30),
  'direto_ok': caso({'emitir': True, 'totalTeste': None, 'produtosEsperados': 30.02}, 30),
  'direto_longe': caso({'emitir': True, 'totalTeste': None, 'produtosEsperados': 30.03}, 30),
  'sem_valor': caso({'emitir': True, 'totalTeste': None}, 30),
  'teste_sem_emitir': caso({'emitir': False}, 30),
}))`, { ACAO: 'devolucao', ENTRADA_NFE: path.join(tmp, 'x.json'), SAIDA_RESULTADO: path.join(tmp, 'x.resultado.json') });
  assert.deepEqual(o.teste_ok, ['ok', true]);
  assert.match(o.teste_mudou[1], /o total da nota mudou desde o teste.*nada foi salvo/);
  assert.deepEqual(o.direto_ok, ['ok', true], '2 itens: até 2 centavos');
  assert.match(o.direto_longe[1], /não bate com o confirmado no painel.*nada foi salvo/);
  assert.match(o.sem_valor[1], /nem um teste: nada foi salvo/);
  assert.deepEqual(o.teste_sem_emitir, ['ok', false]);
});

// ======================== NFE-07 + COL-06: o fluxo da devolução de ponta a ponta com a página de mentira ========================
test('NFE-07/COL-06: devolução pelo robô com o pedido que o painel grava — teste (e SIMULAR=1) para antes de gravar; emitir conclui, homologa e o resultado é o que o painel lê', (t) => {
  if (!temPython) { t.skip('sem python3'); return; }
  const emi = devolucaoPedida(1, true);    // emitir direto
  const tst = devolucaoPedida(2, false);   // "Testar a NF-e"
  const sim = devolucaoPedida(3, true);    // emitir, mas o coletor roda com SIMULAR=1
  const ruim = devolucaoPedida(4, true);   // o AppNext mostra outro valor de produtos
  const conf = devolucaoPedida(5, true);   // a nota ficou com a quantidade errada
  const o = python(`${PAGINA}
ler = lambda p: json.load(open(p, encoding='utf-8'))
res = {}
VU = {'406': 12.5, '11106CX': 30}  # o valor unitário da nota de entrada
for nome, entrada, saida, preco, sim, mexe in [
    ('emitir', ${JSON.stringify(emi.entrada)}, ${JSON.stringify(emi.saida)}, 12.5, False, None),
    ('teste', ${JSON.stringify(tst.entrada)}, ${JSON.stringify(tst.saida)}, 12.5, False, None),
    ('simular', ${JSON.stringify(sim.entrada)}, ${JSON.stringify(sim.saida)}, 12.5, True, None),
    ('ruim', ${JSON.stringify(ruim.entrada)}, ${JSON.stringify(ruim.saida)}, 13, False, None),
    ('conf', ${JSON.stringify(conf.entrada)}, ${JSON.stringify(conf.saida)}, 12.5, False, 'qtd')]:
    ped = ler(entrada)
    nota = nota_dev(ped, VU if preco == 12.5 else {**VU, '406': preco})
    if mexe == 'qtd': nota['itens'][0]['qtd'] += 1
    res[nome] = rodar(N.devolucao, ped, nota, saida, sim)
    res[nome]['pedido'] = ped
res['homologados'] = homologados
print(json.dumps(res))`, { ACAO: 'devolucao', ENTRADA_NFE: emi.entrada, SAIDA_RESULTADO: emi.saida });
  // o pedido que o painel grava é o que o robô lê (COL-06, ida)
  assert.deepEqual(o.emitir.pedido.itens, [{ codigo: '406', qtd: 2 }, { codigo: '11106CX', qtd: 1 }]);
  assert.equal(o.emitir.pedido.produtosEsperados, 55);
  // emitir: gravou uma vez, concluindo (wizard 2), e homologou
  assert.deepEqual([o.emitir.volta, o.emitir.erro, o.emitir.gravou], [0, null, [true]]);
  assert.deepEqual(o.homologados, ['11111111-2222-3333-4444-555555555555'], 'só a emissão homologa');
  // teste e SIMULAR=1: tudo menos o clique final (NFE-07)
  assert.deepEqual([o.teste.volta, o.teste.gravou], [0, []]);
  assert.deepEqual([o.simular.volta, o.simular.gravou], [0, []], 'SIMULAR=1 não grava nem quando o pedido é emitir');
  // valor diferente do confirmado / quantidade errada: para sem gravar (NFE-06)
  assert.match(o.ruim.erro, /não bate com o confirmado no painel/); assert.deepEqual(o.ruim.gravou, []);
  assert.match(o.conf.erro, /conferência falhou, nada foi salvo/); assert.deepEqual(o.conf.gravou, []);
  // volta (COL-06): o resultado que o robô escreveu é lido pelo painel
  const e = DEV.conferirNfe('lc', DEV.ler('lc', emi.d.id)).nfe;
  assert.deepEqual([e.estado, e.total, e.cfop, e.regra, e.saidaId], ['ok', 55, '5202', 'DEVOLUÇÃO AO FORNECEDOR', '11111111-2222-3333-4444-555555555555']);
  assert.deepEqual(e.emitida, { numero: 321, serie: 1, chave: '5'.repeat(44), protocolo: '1' });
  for (const x of [tst, sim]) {
    const n = DEV.conferirNfe('lc', DEV.ler('lc', x.d.id)).nfe;
    assert.deepEqual([n.estado, n.total], ['teste', 55], 'teste vira "teste" com o total do AppNext');
  }
});

test('NFE-07: parceiro novo em teste (ou SIMULAR=1) preenche e para antes de salvar', (t) => {
  if (!temPython) { t.skip('sem python3'); return; }
  const o = python(`${PAGINA}
nota = {'nome': 'Fulana', 'doc': '12345678909', 'grupo': 'Clientes', 'invalidos': [],
        'endereco': {'logradouro': 'Rua A', 'numero': '1', 'bairro': 'B', 'municipio': 'C', 'uf': 'GO', 'cep': '74000000', 'ibge': '5208707'}}
a = rodar(N.parceiro, {'tipo': 'PF', 'simular': True}, nota, ${JSON.stringify(path.join(tmp, 'parc1.json'))})
b = rodar(N.parceiro, {'tipo': 'PF'}, nota, ${JSON.stringify(path.join(tmp, 'parc2.json'))}, True)
print(json.dumps({'a': a, 'b': b, 'logs': logs}))`, { ACAO: 'parceiro', ENTRADA_NFE: path.join(tmp, 'x.json'), SAIDA_RESULTADO: path.join(tmp, 'x.resultado.json') });
  assert.deepEqual([o.a.volta, o.a.gravou, o.b.volta, o.b.gravou], [0, [], 0, []]);
  assert.ok(!o.logs.some((l) => l.includes('12345678909')), 'COL-07: o CPF do parceiro nunca inteiro no log');
  assert.ok(o.logs.some((l) => l.includes('…8909')));
});

// ======================================= COL-06: campos que o painel lê =======================================
test('COL-06: todo resultado que o robô da NF-e grava usa só os campos que o painel lê (ok, simulado, emitida, concluida, erro, nota, nfe, cadastros, parceiro)', () => {
  const py = fs.readFileSync(path.join(COLETOR, 'nextsoft_nfe.py'), 'utf8');
  const chamadas = [...py.matchAll(/\bgravar\(\{([^\n]*)\}\)/g)].map((m) => [...m[1].matchAll(/"(\w+)":/g)].map((k) => k[1]));
  assert.ok(chamadas.length >= 10, `achou ${chamadas.length} gravações`);
  // saidaId: informação a mais na venda concluída sem homologar (o painel ignora; não quebra a leitura)
  const LIDOS = new Set(['ok', 'simulado', 'emitida', 'concluida', 'erro', 'nota', 'nfe', 'cadastros', 'parceiro', 'saidaId']);
  for (const ks of chamadas) {
    assert.ok(ks.includes('ok'), `todo resultado diz "ok": ${ks}`);
    for (const k of ks) assert.ok(LIDOS.has(k), `campo "${k}" que o painel não lê`);
  }
  // o que src/nfe.js e src/devolucao.js leem existe no que o robô grava
  const src = fs.readFileSync(path.join(RAIZ, 'src/nfe.js'), 'utf8') + fs.readFileSync(path.join(RAIZ, 'src/devolucao.js'), 'utf8');
  for (const k of ['simulado', 'emitida', 'concluida', 'cadastros', 'parceiro', 'nota', 'nfe', 'erro']) {
    assert.match(src, new RegExp(`\\b(x|r)\\.${k}\\b`), `o painel lê ${k}`);
    assert.ok(chamadas.some((ks) => ks.includes(k)), `o robô grava ${k}`);
  }
  // a nota emitida leva número, série, chave e protocolo (o que o painel guarda); a venda devolve as regras por produto
  assert.match(py, /return \{ status: x\.saida\.status, numero: x\.saida\.numeroNota, serie: x\.saida\.serie, chave: d\.chave\|\|'', protocolo: d\.protocolo\|\|''/);
  assert.match(py, /gravar\(\{"ok": True, "emitida": True, "nota": r, "nfe": nf\}\)/);
});

// ======================================= COL-03: nada grava fora dos fluxos aprovados =======================================
test('COL-03: nenhum robô clica em Concluir, Homologar, Salvar ou Finalizar fora dos fluxos aprovados (NF-e e inventário), e esses só gravam depois do teste', () => {
  const arqs = fs.readdirSync(COLETOR).filter((f) => f.endsWith('.py'));
  // NFE-HOMOLOG-01: o Homologar é o botão da tela + a confirmação da janela (BOTAO_HOMOLOGAR_JS / CONFIRMAR_HOMOLOGAR_JS)
  const GRAVA = /\.formCadastrar\(\)|\.salvarRascunho\(\)|enviarSefaz\(|evaluate\(BOTAO_HOMOLOGAR_JS\)|evaluate\(CONFIRMAR_HOMOLOGAR_JS|clicar_visivel\(page, "Salvar"\)/g;
  const BOTAO = /(click|clicar\w*|get_by_role|get_by_text|text=|innerText)[^\n]*\b(Salvar|Concluir|Homologar|Finalizar|Excluir|Gravar|Transmitir|Emitir)\b/;
  const codigo = (s) => s.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  const funcoes = (s) => [...s.matchAll(/^def (\w+)\(/gm)].map((m, i, a) => ({ nome: m[1], ini: m.index, fim: i + 1 < a.length ? a[i + 1].index : s.length }));
  const pontos = {};
  for (const f of arqs) {
    const s = codigo(fs.readFileSync(path.join(COLETOR, f), 'utf8'));
    const fns = funcoes(s);
    for (const m of s.matchAll(GRAVA)) {
      const fn = fns.find((x) => m.index >= x.ini && m.index < x.fim);
      (pontos[f] = pontos[f] || []).push(fn ? fn.nome : '?');
    }
    for (const l of s.split('\n')) if (BOTAO.test(l)) assert.ok(f === 'nextsoft_inventario.py' && /clicar_visivel\(page, "Salvar"\)/.test(l), `${f}: ${l.trim().slice(0, 120)}`);
  }
  // os únicos pontos que gravam (lista conferida: cada um tem a revisão do painel antes)
  assert.deepEqual(pontos, {
    'nextsoft_nfe.py': ['homologar', 'homologar', 'devolucao', 'parceiro', 'emitir_venda', 'main'],
    'nextsoft_inventario.py': ['main'],
  });
  // em cada fluxo, o "parei antes" do teste (return 0) vem antes do ponto que grava
  const nfe = codigo(fs.readFileSync(path.join(COLETOR, 'nextsoft_nfe.py'), 'utf8'));
  for (const fn of funcoes(nfe).filter((x) => ['devolucao', 'parceiro', 'main'].includes(x.nome))) {
    const corpo = nfe.slice(fn.ini, fn.fim);
    const teste = corpo.search(/if SIMULAR or pedido\.get\("simular"\):[^\n]*\n[^\n]*TESTE: parei antes[^\n]*\n[^\n]*\n\s+return 0/);
    const grava = corpo.search(/\.formCadastrar\(\)|\.salvarRascunho\(\)|return emitir_venda\(/);
    assert.ok(teste > 0 && grava > teste, `${fn.nome}: o teste para antes de gravar`);
  }
  // homologar só é chamado depois da conclusão (devolução e venda), nunca sozinho
  const chamadas = [...nfe.matchAll(/\bhomologar\(page, sid\)/g)].map((m) => funcoes(nfe).find((x) => m.index >= x.ini && m.index < x.fim).nome);
  assert.deepEqual(chamadas, ['devolucao', 'emitir_venda']);
  const inv = codigo(fs.readFileSync(path.join(COLETOR, 'nextsoft_inventario.py'), 'utf8'));
  assert.ok(inv.indexOf('SIMULAR=1: parei antes do Salvar') < inv.indexOf('clicar_visivel(page, "Salvar")'));
  // o robô do Sistema de Pedidos nunca finaliza
  assert.doesNotMatch(codigo(fs.readFileSync(path.join(COLETOR, 'nextsoft_pedido.py'), 'utf8')), /(click|clicar)[^\n]*(Finalizar|Fechar pedido|Pagamento|Concluir)/i);
});

// ======================================= COL-04: FIXE só observa =======================================
test('COL-04: os robôs do FIXE só entram, leem e pedem a exportação: não digitam nada além do login e do e-mail da exportação, e não chamam rota que grava', () => {
  for (const f of fs.readdirSync(COLETOR).filter((x) => /^fixe_.*\.py$/.test(x))) {
    const s = fs.readFileSync(path.join(COLETOR, f), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    for (const m of s.matchAll(/\.fill\(([^)]*)\)/g)) assert.ok(['USER', 'PASS', 'EMAIL'].includes(m[1].trim()), `${f}: fill(${m[1]})`);
    for (const m of s.matchAll(/has-text\('([^']+)'\)/g)) assert.ok(['Entrar', 'Login', 'Acessar', 'Exportar'].includes(m[1]), `${f}: botão "${m[1]}"`);
    assert.doesNotMatch(s, /\b(Salvar|Excluir|Apagar|Editar|Resgatar|Pontuar|Adicionar|Cadastrar|Remover|Estornar|Cancelar)\b/, `${f}: palavra de ação que muda dado`);
    assert.doesNotMatch(s, /method:\s*'(PUT|DELETE|PATCH)'|requests\.(post|put|delete|patch)/i, `${f}: chamada que grava`);
    for (const m of s.matchAll(/fetch\('([^']+)'/g)) assert.equal(m[1], '/bff/api/usersPaginateMulti', `${f}: só a consulta da lista de Leads`);
  }
});

// ======================================= COL-07: logs sem segredo =======================================
test('COL-07: nenhum robô escreve no log senha, token, segredo, ambiente, CPF/CNPJ inteiro ou celular (só os 4 últimos dígitos)', () => {
  const SENSIVEL = /cpf|cnpj|\bdoc\b|senha|pass|token|secret|celular|telefone|fone|email|environ|\benv\b/i;
  const PERMITIDO = { 'fixe_export.py': ['EMAIL'] }; // o Gmail da loja, para onde o FIXE manda a exportação (nunca o e-mail pessoal do dono)
  const achados = [];
  for (const f of fs.readdirSync(COLETOR).filter((x) => x.endsWith('.py'))) {
    const s = fs.readFileSync(path.join(COLETOR, f), 'utf8');
    for (const m of s.matchAll(/\b(log|print|step)\(\s*f(["'])(.*?)\2/g)) {
      for (const e of m[3].matchAll(/\{([^{}]+)\}/g)) {
        const x = e[1].trim();
        if (!SENSIVEL.test(x) || /\[-4:\]$/.test(x) || (PERMITIDO[f] || []).includes(x)) continue;
        achados.push(`${f}: {${x}}`);
      }
    }
  }
  assert.deepEqual(achados, []);
});

// ======================================= NFE-04: o 409 do coletor.py =======================================
const PY_COLETOR = (dir) => `
import sys, json, os, threading, time, urllib.request, urllib.error
sys.path.insert(0, ${JSON.stringify(COLETOR)})
import coletor as C
`;
test('NFE-04: o coletor.py recusa (409) um segundo pedido de NF-e da mesma loja enquanto o primeiro está na fila ou rodando', (t) => {
  if (!temPython) { t.skip('sem python3'); return; }
  const dir = fs.mkdtempSync(path.join(tmp, 'col-'));
  fs.mkdirSync(path.join(dir, 'config'));
  fs.writeFileSync(path.join(dir, 'config', 'l1.env'), 'APPNEXT_REDE=teste\n');
  const envio = path.join(dir, 'data', 'l1', 'nfe', 'envio');
  fs.mkdirSync(envio, { recursive: true });
  for (const id of ['aaaaaaaaaaaa', 'bbbbbbbbbbbb']) fs.writeFileSync(path.join(envio, id + '.json'), '{}');
  const env = { COLETOR_CONFIG: path.join(dir, 'config'), DATA_DIR: path.join(dir, 'data'), COLETOR_WORK: path.join(dir, 'work'), COLETOR_TOKEN: 'token-de-teste' };
  const r = spawnSync('python3', ['-c', `${PY_COLETOR(dir)}
from http.server import ThreadingHTTPServer
srv = ThreadingHTTPServer(('127.0.0.1', 0), C.API)
threading.Thread(target=srv.serve_forever, daemon=True).start()
def post(rid, token='token-de-teste'):
    req = urllib.request.Request(f'http://127.0.0.1:{srv.server_port}/nfe/l1', data=json.dumps({'id': rid, 'acao': 'devolucao'}).encode(), method='POST',
                                 headers={'Content-Type': 'application/json', 'X-Coletor-Token': token})
    try: return urllib.request.urlopen(req, timeout=10).status
    except urllib.error.HTTPError as e: return e.code
out = {'primeiro': post('aaaaaaaaaaaa'), 'repetido': post('aaaaaaaaaaaa'), 'outra': post('bbbbbbbbbbbb'), 'fila': len(C.fila_inv), 'sem_token': post('bbbbbbbbbbbb', 'errado')}
with C.lock: C.nfe_est['l1'] = {**C.nfe_est['l1'], 'estado': 'rodando'}
out['rodando'] = post('bbbbbbbbbbbb')
with C.lock: C.nfe_est['l1'] = {'estado': 'parado'}
out['depois'] = post('bbbbbbbbbbbb')
srv.shutdown()
print(json.dumps(out))`], { encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.deepEqual(o, { primeiro: 200, repetido: 409, outra: 409, fila: 1, sem_token: 401, rodando: 409, depois: 200 });
});

// ======================================= NF-FILA-01: o laço não morre =======================================
test('NF-FILA-01: o laço da fila do coletor sobrevive a erro (na volta e no robô), limpa o "trabalhando" e avisa quando a fila parou', (t) => {
  if (!temPython) { t.skip('sem python3'); return; }
  const dir = fs.mkdtempSync(path.join(tmp, 'fila-'));
  const env = { COLETOR_CONFIG: path.join(dir, 'config'), DATA_DIR: path.join(dir, 'data'), COLETOR_WORK: path.join(dir, 'work') };
  const r = spawnSync('python3', ['-c', `${PY_COLETOR(dir)}
logs = []
C.log = lambda m: logs.append(str(m))
class Parar(Exception): pass
# 1) a volta inteira falha: o trabalhador registra e segue (só paramos o teste pelo sleep)
voltas = {'n': 0}
def volta_ruim():
    voltas['n'] += 1
    raise ValueError('quebrou')
dormiu = {'n': 0}
def sono(s):
    dormiu['n'] += 1
    if dormiu['n'] >= 3: raise Parar()
real_volta, real_sleep = C._volta_trabalhador, C.time.sleep
C._volta_trabalhador = volta_ruim; C.time.sleep = sono
try: C.trabalhador()
except Parar: pass
out = {'voltas': voltas['n'], 'avisos': sum('erro inesperado no laço da fila' in l for l in logs)}
# 2) um robô falha: o estado volta a "parado", "trabalho" é limpo e o próximo pedido roda
C._volta_trabalhador = real_volta
feitos = []
def pedido_ruim(job): raise RuntimeError('robô caiu')
C.rodar_pedido = pedido_ruim
C.rodar_saldos = lambda job: feitos.append(job['loja'])
C.pedido_est['l1'] = {'estado': 'rodando'}
C.fila.append({'loja': 'l1', 'gatilho': 'pedido'}); C.fila.append({'loja': 'l2', 'gatilho': 'saldos'})
dormiu['n'] = 2
C.time.sleep = sono
try: C._volta_trabalhador()
except Parar: pass
out.update({'pedido': C.pedido_est['l1']['estado'], 'seguinte': feitos, 'trabalho': C.trabalho, 'fila': len(C.fila)})
# 3) fila parada: pedido esperando, ninguém rodando, sem volta há mais de 1 min
C.fila.append({'loja': 'l1', 'gatilho': 'coleta'})
C.batida_trab = C.time.time() - 120
out['parado'] = C.robo_agora('l1')['parado']
C.batida_trab = C.time.time()
out['andando'] = C.robo_agora('l1')['parado']
print(json.dumps(out))`], { encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.deepEqual(o, { voltas: 3, avisos: 3, pedido: 'parado', seguinte: ['l2'], trabalho: {}, fila: 0, parado: true, andando: false });
});

// NFE-DEV-03 (loja real, 30/11/2026): registrar a devolução não chama o robô — ele gravava a saída sem concluir (Nº 0)
// e o AppNext não deixa concluir nem homologar depois. A nota só sai por "Emitir NF-e" (ou "só testar").
test('NFE-DEV-03: registrar a devolução não pede nada ao robô; sem "emitir" nem "teste" o painel e o robô recusam', () => {
  const srv = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  const ini = srv.indexOf("app.post('/api/devolucoes', ");
  assert.ok(ini > 0, 'rota de registrar a devolução');
  const rota = srv.slice(ini, srv.indexOf('\napp.', ini + 10));
  assert.doesNotMatch(rota, /nfeDevolucao\(|COL\.nfe\(|pedirNfe\(/, 'registrar a devolução não chama o robô');
  const fn = srv.slice(srv.indexOf('async function nfeDevolucao('), srv.indexOf('\n}', srv.indexOf('async function nfeDevolucao(')));
  assert.match(fn, /if \(!simular && !emitir\) return \{ erroPedido/, 'nfeDevolucao recusa pedido sem teste nem emitir');
  const py = fs.readFileSync(path.join(__dirname, '..', '..', 'coletor', 'nextsoft_nfe.py'), 'utf8');
  const dev = py.slice(py.indexOf('def devolucao('), py.indexOf('\ndef ', py.indexOf('def devolucao(') + 5));
  const i = dev.indexOf('emitir = conferir_emissao_devolucao(');
  assert.ok(i > 0);
  assert.match(dev.slice(i, i + 400), /if not emitir:\s*\n\s*# [^\n]*\n\s*raise RuntimeError/, 'o robô não grava sem concluir');
});

// NFE-DEV-04 (loja real, 30/11/2026: a saída Nº 153 foi concluída e o robô parou sem homologar): sem o id na resposta do
// AppNext, a devolução procura a saída concluída agora — mesmo fornecedor (id do parceiro), mesmo total, nos últimos 30 min —
// e só homologa se houver exatamente uma
test('NFE-DEV-04: devolução sem o id na resposta acha a saída concluída (fornecedor, total, 30 min, uma só) e homologa', () => {
  const py = fs.readFileSync(path.join(__dirname, '..', '..', 'coletor', 'nextsoft_nfe.py'), 'utf8');
  assert.match(py, /parceiroId: String\(S\.parceiroId \|\| ''\)/, 'o robô guarda o id do fornecedor da devolução');
  const dev = py.slice(py.indexOf('def devolucao('), py.indexOf('\ndef ', py.indexOf('def devolucao(') + 5));
  assert.match(dev, /achar_saida_concluida\(page, None, r\["total"\], parceiro_id=r\.get\("parceiroId"\), minutos=30\)/);
  const fn = py.slice(py.indexOf('def achar_saida_concluida('), py.indexOf('\ndef ', py.indexOf('def achar_saida_concluida(') + 5));
  assert.match(fn, /r\.get\("n"\) == 1/, 'só com exatamente uma candidata');
  assert.match(fn, /a\.pid \? pidDe\(s\) === a\.pid/, 'pelo id do fornecedor');
  assert.match(fn, /'-03:00'/, 'data sem fuso = hora de Brasília');
  // a conta do "recente" roda no navegador: confere aqui com as datas do AppNext (sem fuso, hora de Brasília)
  const js = fn.match(/const recente = \(s\) => \{([\s\S]*?)\};\n/)[1].replace(/\\\\/g, '\\');
  const recente = new Function('a', 's', 'Date', js);
  const agora = Date.parse('2026-11-30T11:50:00Z'); // 08:50 em Brasília
  const D = Object.assign((x) => new Date(x), { parse: Date.parse, now: () => agora });
  assert.strictEqual(recente({ min: 30 }, { dataConclusao: '2026-11-30T08:46:29' }, D), true, '4 min atrás');
  assert.strictEqual(recente({ min: 30 }, { dataConclusao: '2026-11-30T07:27:00' }, D), false, 'mais de 30 min');
  assert.strictEqual(recente({ min: 30 }, { dataConclusao: '' }, D), false, 'sem data: não arrisca');
});

// DEV-XML-01 e DEV-EMAIL-LOG-01 (pedido do dono, 30/11/2026): NF-e de devolução autorizada → o painel pede na hora ao coletor
// o XML do dia (como a venda), também com a tela fechada (rotina de 2 min); o envio do e-mail (e a falha) vai para o log do
// servidor (sem os endereços) e para o Histórico de alterações; a tela mostra quando e, no ⓘ, para quem
test('DEV-XML-01 / DEV-EMAIL-LOG-01: XML pedido na hora da autorização; envio do e-mail no log, na auditoria e na tela', () => {
  const srv = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  const fn = srv.slice(srv.indexOf('function conferirDevolucao('), srv.indexOf('\napp.get(\'/api/devolucoes\''));
  assert.match(fn, /x\.nfe\.estado === 'ok' && x\.nfe\.emitida && COL\.ativo\(\)/);
  assert.match(fn, /COL\.historico\(loja\.id, \[\{ de: hoje, ate: hoje \}\], 'sistema', 'xml'\)/);
  assert.match(srv, /sincronizarNfDevolucao\(loja, conferirDevolucao\(loja, d\)\)/, 'a rotina também confere o resultado do robô');
  assert.match(srv, /\}, 2 \* 60e3\)\.unref\(\); \/\/ a cada 2 min/, 'rotina das devoluções a cada 2 min');
  const env = srv.slice(srv.indexOf('async function enviarDevolucao('), srv.indexOf('async function nfeDevolucao('));
  assert.match(env, /console\.log\(`\[devolução\] \$\{loja\.id\}: e-mail da devolução da NF \$\{d\.nota\.nf\} enviado a \$\{nDest\} destinatário/, 'log com a quantidade, sem os endereços');
  assert.doesNotMatch(env.match(/console\.log\([^\n]*/)[0], /para\.join|\$\{para\}/, 'o log não leva os endereços');
  assert.match(env, /C\.auditar\(por \|\| 'sistema', reenvio \? 'reenviou o e-mail da devolução ao fornecedor' : 'enviou o e-mail da devolução ao fornecedor'/);
  assert.match(env, /destinatarios: para\.length/, 'auditoria só com a quantidade');
  assert.match(env, /C\.auditar\(por \|\| 'sistema', 'o e-mail da devolução ao fornecedor não foi enviado'/);
  const tela = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'devolucao.js'), 'utf8');
  assert.match(tela, /` em \$\{quando\(e\.em\)\}`/, 'a etiqueta diz quando');
  assert.match(tela, /TS\.dica\(`Enviado em \$\{quando\(e\.em\)\} para: \$\{e\.para\.join\(', '\)\}/, 'o ⓘ diz para quem');
});
