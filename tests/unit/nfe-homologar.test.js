'use strict';
// NFE-HOMOLOG-01 (primeira NF-e de venda real, 02/12/2026): o robô ficava com a saída CONCLUÍDA sem transmitir porque chamava
// a função de transmitir por dentro e pulava a janela "Deseja homologar NF-e nº 73 de Modelo 55". Agora faz o caminho da
// pessoa. Aqui o fluxo inteiro do homologar() roda com um AppNext de mentira (nenhum site é aberto, nada é transmitido).
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawnSync } = require('child_process');

const RAIZ = path.join(__dirname, '../..');
function rodar(cenario) {
  const prog = `
import sys, types, json, os
pw = types.ModuleType('playwright'); api = types.ModuleType('playwright.sync_api'); api.sync_playwright = None; api.TimeoutError = Exception
sys.modules['playwright'] = pw; sys.modules['playwright.sync_api'] = api
# o GitHub não instala as bibliotecas do coletor (dotenv, openpyxl): módulos de mentira quando faltam (só as funções do homologar rodam)
for nome, attrs in (('dotenv', {'load_dotenv': lambda *a, **k: None}), ('openpyxl', {'Workbook': object}), ('openpyxl.styles', {'Font': object, 'Alignment': object})):
    try:
        __import__(nome)
    except ImportError:
        m = types.ModuleType(nome); m.__dict__.update(attrs); sys.modules[nome] = m
sys.path.insert(0, ${JSON.stringify(path.join(RAIZ, 'coletor'))})
import nextsoft_nfe as N
N.log = lambda t: None
C = json.loads(${JSON.stringify(JSON.stringify(cenario))})
class Pagina:
    def __init__(s): s.botao = 0; s.confirmou = 0; s.leituras = 0; s.janela = False
    def wait_for_timeout(s, ms): pass
    def evaluate(s, js, arg=None):
        if js == N.DETALHES_JS:
            s.leituras += 1
            st = C['antes'] if not s.confirmou else (C['depois'] if s.leituras >= C.get('demora', 0) else C['antes'])
            return dict(st)
        if js == N.BOTAO_HOMOLOGAR_JS:
            s.botao += 1; s.janela = True; return {'ok': True}
        if js == N.CONFIRMAR_HOMOLOGAR_JS:
            if not s.janela: return {'aberta': False}
            ok = C['janela'] == arg
            if ok: s.confirmou += 1; s.leituras = 0
            s.janela = False
            return {'aberta': True, 'ok': ok, 'numero': C['janela'], 'texto': 'Deseja homologar NF-e nº %s de Modelo 55' % C['janela']}
        if js == N.AVISO_HOMOLOGAR_JS:
            return C.get('aviso') if s.confirmou else None
        return None
p = Pagina()
try:
    r = N.homologar(p, 'id-73', espera_s=C.get('espera', 30))
    out = {'ok': True, 'r': r}
except Exception as e:
    out = {'ok': False, 'erro': str(e)}
out.update(botao=p.botao, confirmou=p.confirmou)
print(json.dumps(out))
`;
  const r = spawnSync('python3', ['-c', prog], { encoding: 'utf8', env: { ...process.env, ACAO: 'cadastros', SAIDA_RESULTADO: path.join(require('os').tmpdir(), 'nfe-homolog-teste.json'), APPNEXT_REDE: 'teste', APPNEXT_USER: 'teste', APPNEXT_PASS: 'teste' } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}
const CONCL = { status: 'Concluído', numero: 73, serie: 1, chave: '', protocolo: '', cStat: null, mensagem: '' };
const HOMOL = { status: 'Homologada', numero: 73, serie: 1, chave: '5226…', protocolo: '152260000001', cStat: 100, mensagem: 'Autorizado o uso da NF-e' };

test('NFE-HOMOLOG-01: clica no Homologar da tela, confirma a janela do mesmo nº e espera a autorização', (t) => {
  if (spawnSync('python3', ['--version']).status !== 0) { t.skip('sem python3'); return; }
  const r = rodar({ antes: CONCL, depois: HOMOL, janela: 73, demora: 3 });
  assert.ok(r.ok, r.erro);
  assert.equal(r.botao, 1, 'um clique só no Homologar da tela');
  assert.equal(r.confirmou, 1, 'confirmou a janela uma vez');
  assert.equal(r.r.status, 'Homologada');
  assert.equal(r.r.protocolo, '152260000001');
});

test('NFE-HOMOLOG-01: janela de outra nota → "Voltar", nada transmitido', (t) => {
  if (spawnSync('python3', ['--version']).status !== 0) { t.skip('sem python3'); return; }
  const r = rodar({ antes: CONCL, depois: HOMOL, janela: 74 });
  assert.equal(r.ok, false);
  assert.match(r.erro, /outra nota.*nº 73.*Voltar, nada foi transmitido/);
  assert.equal(r.confirmou, 0);
});

test('NFE-HOMOLOG-01: sem autorização no prazo → manda conferir no AppNext e não pede de novo', (t) => {
  if (spawnSync('python3', ['--version']).status !== 0) { t.skip('sem python3'); return; }
  const r = rodar({ antes: CONCL, depois: CONCL, janela: 73, espera: 30 });
  assert.equal(r.ok, false);
  assert.match(r.erro, /CONFIRA no AppNext.*antes de fazer qualquer coisa/);
  assert.equal(r.botao, 1, 'nunca clica no Homologar de novo sozinho');
  assert.equal(r.confirmou, 1);
});

test('NFE-HOMOLOG-01: rejeição da SEFAZ → para na hora com a mensagem', (t) => {
  if (spawnSync('python3', ['--version']).status !== 0) { t.skip('sem python3'); return; }
  const r = rodar({ antes: CONCL, depois: { ...CONCL, cStat: 539, mensagem: 'Rejeição: Duplicidade de NF-e' }, janela: 73 });
  assert.equal(r.ok, false);
  assert.match(r.erro, /a SEFAZ não autorizou a NF-e nº 73: Rejeição: Duplicidade/);
});

test('NFE-HOMOLOG-01: saída já homologada → não clica em nada', (t) => {
  if (spawnSync('python3', ['--version']).status !== 0) { t.skip('sem python3'); return; }
  const r = rodar({ antes: HOMOL, depois: HOMOL, janela: 73 });
  assert.ok(r.ok, r.erro);
  assert.equal(r.botao, 0);
  assert.equal(r.r.protocolo, '152260000001');
});

test('NFE-HOMOLOG-02: a nota que o robô deixou concluída e a pessoa homologou no AppNext sai da lista quando o XML chega', () => {
  const NFE = require('../../src/nfe');
  const r = { estado: 'concluida', em: '2026-12-02T15:15:00.000Z', parceiro: { nome: 'RESTAURANTE IZ', doc: '20.964.388/0001-58' }, total: 270.9 };
  const nota = (o) => ({ situacao: 'autorizada', numero: 73, serie: 1, chave: '52261', emissao: '2026-12-02T12:20:38-03:00', valor: 270.9, dest: { doc: '20964388000158' }, ...o });
  assert.deepStrictEqual(NFE.homologadaLa(r, [nota()]), { numero: 73, serie: 1, chave: '52261' });
  assert.equal(NFE.homologadaLa(r, [nota({ valor: 270.8 })]), null, 'outro total');
  assert.equal(NFE.homologadaLa(r, [nota({ dest: { doc: '11111111000191' } })]), null, 'outro destinatário');
  assert.equal(NFE.homologadaLa(r, [nota({ emissao: '2026-12-01T10:00:00-03:00' })]), null, 'nota de antes do pedido');
  assert.equal(NFE.homologadaLa(r, [nota(), nota({ numero: 74, chave: '52262' })]), null, 'duas iguais: na dúvida continua pedindo atenção');
  assert.equal(NFE.homologadaLa(r, [nota({ situacao: 'cancelada' })]), null);
  assert.equal(NFE.homologadaLa({ ...r, estado: 'erro' }, [nota()]), null, 'só a concluída sem transmitir');
});
