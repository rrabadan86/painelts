'use strict';
// LOGIN-APPNEXT-01 (erro visto pelo dono em 26/11/2026: "Page.fill: Timeout … waiting for input[placeholder='Rede']"):
// o login do robô espera o formulário, recarrega a página uma vez e, se o campo "Rede" não aparece, grava um diagnóstico
// sem valores digitados e para com uma mensagem clara. Todos os robôs do AppNext usam a mesma função.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const raiz = path.join(__dirname, '../..');

test('LOGIN-APPNEXT-01: todos os robôs do AppNext fazem login por preencher_login (nenhum preenche o campo Rede direto)', () => {
  for (const f of fs.readdirSync(path.join(raiz, 'coletor')).filter((x) => /^nextsoft_.*\.py$/.test(x) && x !== 'nextsoft_export_to_drive.py')) {
    const t = fs.readFileSync(path.join(raiz, 'coletor', f), 'utf8');
    assert.ok(!/fill\(nx\.SEL\["rede"\]/.test(t), `${f} preenche o login sem preencher_login`);
  }
});

test('LOGIN-APPNEXT-01: formulário que demora → recarrega uma vez e entra; que nunca aparece → diagnóstico e erro claro', (t) => {
  if (spawnSync('python3', ['--version']).status !== 0) { t.skip('sem python3'); return; }
  const prog = `
import sys, types, json, os
os.environ.update({'SAIDA_ARQUIVO': '/tmp/nao-usado.xlsx', 'APPNEXT_REDE': 'teste', 'APPNEXT_USER': 'teste', 'APPNEXT_PASS': 'teste'})  # valores de mentira: a página do teste não é o site
pw = types.ModuleType('playwright'); api = types.ModuleType('playwright.sync_api'); api.sync_playwright = None; api.TimeoutError = TimeoutError
sys.modules['playwright'] = pw; sys.modules['playwright.sync_api'] = api
# módulos que o robô usa e o ambiente de testes pode não ter (o teste só usa preencher_login)
def falso(nome, **attrs):
    try: __import__(nome)
    except ImportError:
        m = types.ModuleType(nome); m.__dict__.update(attrs); sys.modules[nome] = m
falso('dotenv', load_dotenv=lambda *a, **k: None)
falso('openpyxl', Workbook=object)
falso('openpyxl.styles', Font=object, Alignment=object)
sys.path.insert(0, ${JSON.stringify(path.join(raiz, 'coletor'))})
import nextsoft_export_to_drive as N
logs = []
N.log = lambda m: logs.append(m)
class Pagina:
    def __init__(self, aparece_apos):
        self.url = 'https://app.exemplo/#/login'; self.n = 0; self.aparece = aparece_apos; self.feitos = []
    def wait_for_selector(self, sel, state=None, timeout=None):
        self.n += 1; self.esperas = getattr(self, 'esperas', []) + [timeout]
        if self.aparece is None or self.n < self.aparece: raise TimeoutError('timeout')
    def reload(self, **k): self.feitos.append('reload')
    def evaluate(self, js): return {'titulo': 'AppNext', 'campos': ['Usuário', 'Senha'], 'botoes': ['Entrar']}
    def fill(self, sel, v): self.feitos.append('fill')
    def click(self, sel): self.feitos.append('click')
p1 = Pagina(2); N.preencher_login(p1)
p2 = Pagina(None); erro = None
try: N.preencher_login(p2)
except RuntimeError as e: erro = str(e)
p3 = Pagina(None); p3.url = 'https://app.exemplo/#/loja/1'; N.preencher_login(p3)
class Nav:
    def __init__(self, falha): self.alvos = []; self.falha = falha
    def wait_for_timeout(self, ms): pass
    def goto(self, alvo, **k):
        self.alvos.append(alvo); self.wait = k.get('wait_until')
        if self.falha(alvo): raise Exception('net::ERR_CERT_COMMON_NAME_INVALID')
n1 = Nav(lambda a: False); N.goto_login_with_retries(n1, 'https://www.appnext.com.br/#/login')
n2 = Nav(lambda a: True); erro2 = None
try: N.goto_login_with_retries(n2, 'https://www.appnext.com.br/#/login', tries=1)
except RuntimeError as e: erro2 = str(e)
print(json.dumps({'p1': p1.feitos, 'p2': p2.feitos, 'erro': erro, 'p3': p3.feitos, 'diag': any('diagnóstico' in l for l in logs), 'n1': n1.alvos, 'erro2': erro2, 'esperas': p1.esperas, 'wait': n1.wait}))`;
  const r = spawnSync('python3', ['-c', prog], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.deepEqual(o.p1, ['reload', 'fill', 'fill', 'fill', 'click'], 'recarregou uma vez e entrou');
  assert.deepEqual(o.p2, ['reload'], 'nunca apareceu: não digita nada');
  assert.match(o.erro, /não mostrou o campo "Rede"/);
  assert.ok(o.diag, 'diagnóstico no log');
  assert.deepEqual(o.p3, [], 'já logado: não mexe');
  assert.deepEqual(o.n1, ['https://www.appnext.com.br/#/login'], 'tenta primeiro o endereço com www (o sem www está com o certificado errado)');
  assert.match(o.erro2, /Não consegui abrir o AppNext a partir do servidor/);
  // o site do AppNext baixa ~9 MB antes do login (26/11/2026: ~2 min): espera 5 min antes de recarregar, e a página abre sem esperar o arquivo
  assert.deepEqual(o.esperas, [300000, 180000]);
  assert.equal(o.wait, 'domcontentloaded');
});

test('LOGIN-APPNEXT-02: depois do Entrar todos os robôs esperam a loja por esperar_entrar (nenhum espera o endereço direto)', () => {
  for (const f of fs.readdirSync(path.join(raiz, 'coletor')).filter((x) => /^nextsoft_.*\.py$/.test(x))) {
    const t = fs.readFileSync(path.join(raiz, 'coletor', f), 'utf8');
    if (!/preencher_login\(page\)/.test(t)) continue;
    assert.ok(!/wait_for_url\("\*\*\/#\/loja\/\*\*", timeout=120_000\)/.test(t), `${f} espera a loja sem esperar_entrar`);
    assert.match(t, /esperar_entrar\(page\)/, f);
  }
});

test('LOGIN-APPNEXT-02: a loja não abre depois do Entrar → senha recusada para na hora com frase clara; tela sem mensagem clica Entrar mais uma vez; nada pessoal no log', (t) => {
  if (spawnSync('python3', ['--version']).status !== 0) { t.skip('sem python3'); return; }
  const prog = `
import sys, types, json, os
os.environ.update({'SAIDA_ARQUIVO': '/tmp/nao-usado.xlsx', 'APPNEXT_REDE': 'rede-x', 'APPNEXT_USER': 'robo@exemplo.com', 'APPNEXT_PASS': 'segredo-x'})  # valores de mentira
pw = types.ModuleType('playwright'); api = types.ModuleType('playwright.sync_api'); api.sync_playwright = None; api.TimeoutError = TimeoutError
sys.modules['playwright'] = pw; sys.modules['playwright.sync_api'] = api
def falso(nome, **attrs):
    try: __import__(nome)
    except ImportError:
        m = types.ModuleType(nome); m.__dict__.update(attrs); sys.modules[nome] = m
falso('dotenv', load_dotenv=lambda *a, **k: None)
falso('openpyxl', Workbook=object)
falso('openpyxl.styles', Font=object, Alignment=object)
sys.path.insert(0, ${JSON.stringify(path.join(raiz, 'coletor'))})
import nextsoft_export_to_drive as N
logs = []
N.log = lambda m: logs.append(m)
class P:
    def __init__(self, diag, entra_no_clique=False):
        self.url = 'https://app.exemplo/#/login'; self.diag = diag; self.cliques = 0; self.entra = entra_no_clique; self.esperas = 0
    def wait_for_url(self, padrao, timeout=None):
        self.esperas += 1
        if self.entra and self.cliques: self.url = 'https://app.exemplo/#/loja/1'; return
        raise TimeoutError('Timeout')
    def evaluate(self, js): return self.diag
    def click(self, sel, timeout=None): self.cliques += 1
def roda(p):
    try: N.esperar_entrar(p, espera=1); return None
    except RuntimeError as e: return str(e)
senha = P({'titulo': 'AppNext', 'mensagens': ['Usuário ou senha inválidos para robo@exemplo.com'], 'botoes': ['Entrar'], 'texto': 'Rede Email Senha Entrar'})
e1 = roda(senha)
calada = P({'titulo': 'AppNext', 'mensagens': [], 'botoes': ['Entrar'], 'texto': 'Rede Email Senha Esqueci minha senha Entrar'}, entra_no_clique=True)
e2 = roda(calada)
lenta = P({'titulo': 'AppNext', 'mensagens': [], 'botoes': ['Entrar'], 'texto': 'Rede Email Senha Entrar'})
e3 = roda(lenta)
manut = P({'titulo': 'AppNext', 'mensagens': [], 'botoes': [], 'texto': 'Sistema em manutenção'})
e4 = roda(manut)
pronta = P({}); pronta.url = 'https://app.exemplo/#/loja/9'; e5 = roda(pronta)
print(json.dumps({'e1': e1, 'c1': senha.cliques, 'e2': e2, 'c2': calada.cliques, 'url2': calada.url, 'e3': e3, 'c3': lenta.cliques, 'e4': e4, 'e5': e5, 'esp5': pronta.esperas, 'logs': logs}))`;
  const r = spawnSync('python3', ['-c', prog], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.match(o.e1, /recusou o login/);
  assert.equal(o.c1, 0, 'senha recusada: não clica de novo (não bloqueia o usuário)');
  assert.equal(o.e2, null, 'tela sem mensagem: clica Entrar mais uma vez e entra');
  assert.equal(o.c2, 1);
  assert.match(o.url2, /#\/loja\//);
  assert.match(o.e3, /não abriu a loja em 3 minutos/);
  assert.equal(o.c3, 1, 'só um clique a mais');
  assert.match(o.e4, /manutenção/);
  assert.equal(o.e5, null); assert.equal(o.esp5, 0, 'já na loja: não espera');
  const log = o.logs.join('\n');
  assert.match(log, /a loja não abriu depois do Entrar/);
  assert.ok(!/robo@exemplo\.com|segredo-x|rede-x/.test(log), 'log sem e-mail, senha nem rede');
});

test('NF-FILA-01: o laço da fila do coletor não morre e avisa quando a fila parou; a tela não mostra mais "N na frente"', () => {
  const col = fs.readFileSync(path.join(raiz, 'coletor/coletor.py'), 'utf8');
  assert.match(col, /except BaseException as e:[^\n]*\n\s+log\(f"trabalhador: erro inesperado/);
  assert.match(col, /parado = bool\(n\) and not t and time\.time\(\) - batida_trab > 60/);
  const tela = fs.readFileSync(path.join(raiz, 'public/js/precos.js'), 'utf8');
  assert.ok(!/na frente/.test(tela));
  assert.match(tela, /roboParado/);
  assert.match(tela, /sem resposta do coletor agora; tentando de novo/, 'erro numa consulta não congela a tela em "na fila"');
});

test('NF-PER-01: "No período" das notas vai até hoje quando o filtro termina no último dia com venda', () => {
  const tela = fs.readFileSync(path.join(raiz, 'public/js/precos.js'), 'utf8');
  assert.match(tela, /const ateNotas = f\.ate != null && TS\.db && f\.ate >= TS\.db\.maxDay \? Math\.max\(f\.ate, TS\.todayDay\(\)\) : f\.ate;/);
  assert.match(tela, /state\.prcNotasFil\] \? state\.prcNotasFil : 'todas'/);
});

test('NF-FILA-02: loja marcada "na fila" sem pedido esperando e sem o robô nela volta a parado (status e clique novo); pedido de verdade na fila não é mexido', (t) => {
  const { spawnSync } = require('child_process');
  if (spawnSync('python3', ['--version']).status !== 0) { t.skip('sem python3'); return; }
  const tmpd = fs.mkdtempSync(path.join(require('os').tmpdir(), 'colfila-'));
  const prog = `
import sys, json
sys.path.insert(0, ${JSON.stringify(path.join(raiz, 'coletor'))})
import coletor as c
c.log = lambda *a, **k: None
e = c._estado("flamboyant")
e["estado"], e["atual"] = "na_fila", {"loja": "flamboyant", "gatilho": "manual", "criado": "2026-12-21T16:05:00-03:00"}
out = {"status": c.info_loja("flamboyant")["estado"]}
e["estado"], e["atual"] = "na_fila", {"loja": "flamboyant", "gatilho": "manual"}
out["clique"] = c.enfileirar("flamboyant", "manual", itens=["estoque"])
out["na_fila_de_verdade"] = c.info_loja("flamboyant")["estado"]
out["fila"] = len(c.fila)
c.fila.clear()
e["estado"] = "na_fila"
c.trabalho = {"loja": "flamboyant", "gatilho": "manual"}
out["robo_nela"] = c.info_loja("flamboyant")["estado"]
print(json.dumps(out))
`;
  const r = spawnSync('python3', ['-c', prog], { encoding: 'utf8', cwd: tmpd });
  fs.rmSync(tmpd, { recursive: true, force: true }); // dados temporários do teste: apaga
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(r.stdout.trim()), { status: 'parado', clique: true, na_fila_de_verdade: 'na_fila', fila: 1, robo_nela: 'na_fila' });
  const tela = fs.readFileSync(path.join(raiz, 'public/js/precos.js'), 'utf8');
  assert.match(tela, /o pedido saiu da fila sem rodar/, 'a tela não diz "sincronizado" com a coleta de antes');
});
