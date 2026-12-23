'use strict';
/* Fila do coletor (22/12/2026: "Sincronizar agora" se perdeu da fila sem erro). COL-FILA-DISCO-01 (a fila sobrevive ao reinício, só
   leituras voltam), COL-ROTINA-01 (rotina nunca é descartada; erro inesperado vira falha registrada; o laço dos horários não morre) e
   NF-SINC-409-01 na tela. Roda o coletor.py de verdade com robôs de mentira (scripts vazios); nada entra no AppNext, no FIXE nem
   no Sistema de Pedidos. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const RAIZ = path.join(__dirname, '../..');
const temPython = spawnSync('python3', ['--version']).status === 0;

/** roda um ou mais programas Python (cada um é uma "subida" do coletor) na mesma pasta temporária; devolve o JSON da última linha */
function rodar(...progs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'colfila-'));
  try {
    for (const d of ['cfg', 'data', 'work', 'robos']) fs.mkdirSync(path.join(dir, d));
    for (const l of ['l1', 'l2']) fs.writeFileSync(path.join(dir, 'cfg', l + '.env'), 'APPNEXT_REDE=teste\n');
    const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', COLETOR_CONFIG: path.join(dir, 'cfg'), DATA_DIR: path.join(dir, 'data'), COLETOR_WORK: path.join(dir, 'work'), COLETOR_TOKEN: 't' };
    return progs.map((p) => {
      const r = spawnSync('python3', ['-c', `
import sys, json, os, threading, time
from pathlib import Path
sys.path.insert(0, ${JSON.stringify(path.join(RAIZ, 'coletor'))})
import coletor as C
logs = []
C.log = lambda m: logs.append(str(m))
W = Path(os.environ["COLETOR_WORK"])
# nenhum robô de verdade: todo SCRIPT_* vira um arquivo que só termina bem
for n in [x for x in dir(C) if x == "SCRIPT" or x.startswith("SCRIPT_")]:
    f = Path(${JSON.stringify(path.join(dir, 'robos'))}) / (n.lower() + ".py"); f.write_text("print('ok')\\n"); setattr(C, n, f)
C.SCRIPT_SESSAO.unlink()  # sem a sessão única: cada etapa é um script
class Parar(BaseException): pass
def volta():
    "dá voltas na fila até esvaziar"
    real = C.time.sleep
    def sono(s):
        if sys._getframe(1).f_code.co_name == "_volta_trabalhador": raise Parar()  # fila vazia
        real(s)  # o subprocess também espera por aqui
    C.time.sleep = sono
    try: C._volta_trabalhador()
    except Parar: pass
    finally: C.time.sleep = real
def pegar(chave="principal"):
    "tira da fila como o trabalhador faz, e o coletor cai no meio"
    with C.lock:
        q = C.fila_inv if chave == "inventario" else (C.fila or C.fila_hist)
        j = q.popleft(); C.em_curso[chave] = j
        if chave == "principal": C._estado(j["loja"])["estado"] = "rodando"
        C.salvar_fila()
    return j
${p}`], { encoding: 'utf8', env, cwd: dir });
      assert.strictEqual(r.status, 0, r.stderr);
      return JSON.parse(r.stdout.trim().split('\n').pop());
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); } // dados temporários do teste: apaga
}
const comPython = (nome, fn) => test(nome, (t) => { if (!temPython) { t.skip('sem python3'); return; } fn(t); });
const SUBIR = 'C.carregar_ultimas(); C.recarregar_fila()\n';

// ======================================= COL-FILA-DISCO-01 =======================================
comPython('COL-FILA-DISCO-01: o reinício devolve à fila a leitura que rodava e as que esperavam; a tela não vê o "ok" de antes', () => {
  const [, o] = rodar(`
C.enfileirar("l1", "manual", "gerente", itens=["estoque"]); criado = C._estado("l1")["atual"]["criado"]
C.enfileirar("l2", "manual", "dono")
C.enfileirar_saldos("l2", "dono"); C.fila.rotate(-1)
pegar(); print(json.dumps(criado))`, SUBIR + `
e = C.info_loja("l1")
antes = {"l1": e["estado"], "itens": e["atual"]["itens"], "retomada": e["atual"]["retomada"], "l2": C.info_loja("l2")["estado"], "saldos": C.saldos_est["l2"]["estado"], "fila": len(C.fila)}
volta()
print(json.dumps({**antes, "fim": C.info_loja("l1")["estado"], "estoque": C._estado("l1")["ultima"]["estoque"], "vazia": len(C.fila), "disco": json.loads((W / "fila.json").read_text())["rodando"]}))`);
  assert.deepStrictEqual({ ...o, estoque: [o.estoque.ok, o.estoque.compras] }, { l1: 'na_fila', itens: ['estoque'], retomada: 1, l2: 'na_fila', saldos: 'na_fila', fila: 3, fim: 'parado', estoque: [true, true], vazia: 0, disco: {} });
});

comPython('COL-FILA-DISCO-01: a tarefa que derruba o coletor é retomada no máximo uma vez; na segunda vira falha registrada', () => {
  const [, a, b, c] = rodar('C.enfileirar("l1", "manual", "x", itens=["estoque"]); pegar(); print(1)',
    SUBIR + 'pegar(); print(json.dumps(C._estado("l1")["atual"]["retomada"]))',
    SUBIR + 'u = C._estado("l1")["ultima"]; print(json.dumps({"estado": C._estado("l1")["estado"], "fila": len(C.fila), "ok": u["ok"], "codigo": u["codigo"], "estoque": u["estoque"]["ok"], "log": u["log"]}))',
    SUBIR + 'print(json.dumps([len(C.fila), C._estado("l1")["ultima"]["codigo"]]))');
  assert.strictEqual(a, 1);
  assert.deepStrictEqual({ ...b, log: undefined }, { estado: 'parado', fila: 0, ok: false, codigo: 'reinicio', estoque: false, log: undefined });
  assert.match(b.log[0], /interrompida por reinício/);
  assert.deepStrictEqual(c, [0, 'reinicio'], 'a falha fica guardada e nada volta');
});

comPython('COL-FILA-DISCO-01: o que grava no AppNext ou mexe no Sistema de Pedidos nunca volta sozinho: vira falha "interrompida por reinício"', () => {
  const [, o] = rodar(`
C.enfileirar_nfe("l1", "aaaaaaaaaaaa", "rascunho", "x"); pegar("inventario")
C.enfileirar_nfe("l2", "bbbbbbbbbbbb", "devolucao", "x")
C.enfileirar_inventario("l1", "cccccccccccc", "importar", "x")
C.enfileirar_pedido("l1", "carrinho", "x"); pegar()
print(1)`, SUBIR + `
print(json.dumps({"filas": [len(C.fila), len(C.fila_inv), len(C.fila_hist)], "nfe1": C.nfe_est["l1"], "nfe2": C.nfe_est["l2"], "inv": C.inv_est["l1"], "ped": C.pedido_est["l1"],
  "disco": json.loads((W / "l1" / "nfe.json").read_text())["codigo"]}))`);
  assert.deepStrictEqual(o.filas, [0, 0, 0]);
  for (const k of ['nfe1', 'nfe2', 'inv', 'ped']) { assert.strictEqual(o[k].estado, 'parado', k); assert.strictEqual(o[k].ultima.ok, false, k); assert.match(o[k].ultima.motivo, /interrompida por reinício/, k); }
  assert.strictEqual(o.nfe1.ultima.id, 'aaaaaaaaaaaa');
  assert.match(o.nfe1.ultima.motivo, /confira no AppNext/, 'rodava: pode ter ficado pela metade');
  assert.doesNotMatch(o.nfe2.ultima.motivo, /metade/, 'nem começou');
  assert.match(o.ped.ultima.motivo, /confira no Sistema de Pedidos/);
  assert.strictEqual(o.disco, 'reinicio');
});

comPython('COL-FILA-DISCO-01: o histórico em partes continua de onde parou; sem partes na fila o lote nunca fica "em andamento" para sempre', () => {
  const partes = '[{"de": f"2025-0{m}-01", "ate": f"2025-0{m}-28"} for m in (1, 2, 3)]';
  const [, o, , d] = rodar(`
C.enfileirar_historico("l1", ${partes}, "dono", "xml")
j = C.fila_hist.popleft(); C.rodar(j); pegar(); print(1)`, SUBIR + `
l = dict(C._estado("l1")["lote"]); ordem = [j["de"] for j in C.fila_hist]; volta()
print(json.dumps({"feitas": l["feitas"], "fim": l["fim"], "ordem": ordem, "final": C._estado("l1")["lote"]["feitas"], "acabou": bool(C._estado("l1")["lote"]["fim"])}))`,
  // o lote preso de antes desta correção: ultima.json com fim vazio e nenhuma fila em disco
  `(W / "fila.json").unlink(); f = W / "l1" / "ultima.json"; x = json.loads(f.read_text()); x["lote"].update(feitas=1, fim=None); f.write_text(json.dumps(x)); print(1)`,
  SUBIR + 'print(json.dumps([bool(C._estado("l1")["lote"]["fim"]), C._estado("l1")["lote"]["interrompido"], bool(json.loads((W / "l1" / "ultima.json").read_text())["lote"]["fim"])]))');
  assert.deepStrictEqual(o, { feitas: 1, fim: null, ordem: ['2025-02-01', '2025-03-01'], final: 3, acabou: true });
  assert.deepStrictEqual(d, [true, true, true]);
});

comPython('COL-FILA-DISCO-01: a coleta cancelada não volta no reinício e a fila estragada não impede o coletor de subir', () => {
  const [, a, b] = rodar('C.enfileirar("l1", "manual", "x"); pegar(); C.cancelar("l1"); print(1)',
    SUBIR + 'print(json.dumps([len(C.fila), C._estado("l1")["estado"]]))',
    `(W / "fila.json").write_text('{"rodando": [1], "fila": 3, "lojas": "x"}')
subiu = []
class S:
    def __init__(s, *a): pass
    def serve_forever(s): subiu.append(1)
C.ThreadingHTTPServer = S; C.threading.Thread = lambda **k: type("T", (), {"start": lambda s: None})()
C.main(); print(json.dumps(subiu))`);
  assert.deepStrictEqual(a, [0, 'parado']);
  assert.deepStrictEqual(b, [1]);
});

// ======================================= COL-ROTINA-01 =======================================
comPython('COL-ROTINA-01: a rotina das 23h que chega durante uma coleta parcial (notas, extrato, compostos, XML) roda logo depois, com o FIXE e o fechamento', () => {
  const [o] = rodar(`
out = {}
for nome, kw in {"notas": {"itens": ["estoque"]}, "extrato": {"tipo": "extrato", "de": "2025-06-01"}, "compostos": {"tipo": "compostos"}, "xml": {"tipo": "xml"}}.items():
    C.enfileirar("l1", "manual", "x", **kw); C.enfileirar("l1", "agendado", fixe=True, ultima_do_dia=True, data_ref="2026-12-22")
    C.rodar(C.fila.popleft())
    out[nome] = [(j["gatilho"], j["fixe"], j["ultimaDoDia"]) for j in C.fila]; C.cancelar("l1")
# coleta completa em andamento: ela já vale como a última do dia (não roda duas vezes)
C.enfileirar("l1", "manual", "x"); C.enfileirar("l1", "agendado", fixe=True, ultima_do_dia=True, data_ref="2026-12-22")
out["completa"] = [C._estado("l1").get("agendado_pendente"), C._estado("l1").get("marcar_ultima_do_dia")]
print(json.dumps(out))`);
  for (const k of ['notas', 'extrato', 'compostos', 'xml']) assert.deepStrictEqual(o[k], [['agendado', true, '2026-12-22']], k);
  assert.deepStrictEqual(o.completa, [null, '2026-12-22']);
});

comPython('COL-ROTINA-01: erro inesperado na coleta vira falha registrada (antes ficava o "ok" da anterior) e solta a rotina guardada', () => {
  const [o] = rodar(`
C.enfileirar("l1", "manual", "x", itens=["estoque"]); volta(); antes = C._estado("l1")["ultima"]
(W / "l1" / "ultimo.log").unlink(); (W / "l1" / "ultimo.log").mkdir()  # o log não pode ser gravado
C.enfileirar("l1", "manual", "gerente", itens=["estoque"]); criado = C._estado("l1")["atual"]["criado"]
C.enfileirar("l1", "agendado", ultima_do_dia=True, data_ref="2026-12-22")
rodou = []; real = C.rodar
def so_a_primeira(j):
    rodou.append(j["gatilho"])
    if j["gatilho"] == "manual": real(j)
C.rodar = so_a_primeira
volta(); u = C._estado("l1")["ultima"]
print(json.dumps({"mesmo": u["criado"] == criado, "ok": u["ok"], "tipo": u["tipo"], "estoque": u["estoque"]["ok"], "log": u["log"][0], "rodou": rodou}))`);
  assert.deepStrictEqual({ ...o, log: undefined }, { mesmo: true, ok: false, tipo: 'nada', estoque: false, rodou: ['manual', 'agendado'], log: undefined });
  assert.match(o.log, /erro inesperado no coletor/);
});

comPython('COL-ROTINA-01: arquivo ilegível de uma loja não mata o laço dos horários nem tira a coleta das outras', () => {
  const [o] = rodar(`
(Path(os.environ["COLETOR_CONFIG"]) / "l1.env").write_bytes(b"SENHA=caf\\xe9\\n")
C.horarios_do_dia = lambda loja=None, quando=None: [C.datetime.now(C.TZ).strftime("%H:%M")]
n = {"v": 0}
def sono(s):
    n["v"] += 1
    if n["v"] >= 2: raise Parar()
C.time.sleep = sono
try: C.agendador()
except Parar: pass
print(json.dumps({"voltas": n["v"], "l1": C._estado("l1")["estado"], "l2": C._estado("l2")["estado"]}))`);
  assert.deepStrictEqual(o, { voltas: 2, l1: 'na_fila', l2: 'na_fila' });
});

// ======================================= NF-SINC-409-01 (a tela) =======================================
/** o botão "Sincronizar agora" de verdade (public/js/precos.js) numa página de mentira; respostas = o que o servidor devolve */
async function clicar(post, gets) {
  const src = fs.readFileSync(path.join(RAIZ, 'public/js/precos.js'), 'utf8');
  const ini = src.indexOf('  const sinc = {}; // loja -> timer'), fim = src.indexOf('  /** custo de um item antes da nota');
  assert.ok(ini > 0 && fim > ini);
  const els = [];
  const h = (tag, a) => { const e = { tag, ...(a || {}), textContent: '', isConnected: true, querySelector: () => null }; els.push(e); return e; };
  const document = { querySelector: (q) => els.find((e) => (e.class || '').split(' ').includes(q.slice(1))) || null };
  let k = 0, recarregou = 0;
  const parado = { estado: 'parado', buscaNotas: null, ultima: null, atualizado: 'A' };
  const resp = (status, j) => ({ ok: status === 200, status, json: async () => j });
  let clicou = false;
  const fetch = async (u, o) => (o && o.method === 'POST' ? (clicou = true, resp(...post)) : resp(200, clicou ? gets[Math.min(k++, gets.length - 1)] : parado));
  const TS = { eu: { perfil: 'franqueado' }, api: (u) => u, render() { recarregou++; } };
  const botao = new Function('TS', 'h', 'state', 'document', 'fetch', 'cacheNotas', 'setTimeout', src.slice(ini, fim) + '\nreturn botaoSincronizar;')(TS, h, {}, document, fetch, new Map(), (fn) => setImmediate(fn));
  botao({ loja: 'l1' }, { atualizado: 'A' });
  await new Promise((ok) => setTimeout(ok, 10));
  const btn = els.find((e) => e.class === 'btn nf-sinc'), st = els.find((e) => (e.class || '').includes('nf-sinc-st'));
  await btn.onclick();
  for (let i = 0; i < 100 && !/✓|✗|atualizadas/.test(st.textContent); i++) await new Promise((ok) => setTimeout(ok, 5));
  return { txt: st.textContent, livre: !btn.disabled, recarregou, voltas: k };
}
const fim = (criado, notas, extra) => ({ estado: 'ok', fim: new Date().toISOString(), criado, buscaNotas: null, ultima: { criado, fim: new Date().toISOString(), notas }, atualizado: 'A', ...extra });
const ambos = { estoque: true, compras: true };

test('NF-SINC-409-01: robô ocupado com tarefa que não busca notas: a tela diz que o pedido não entrou e libera o botão', async () => {
  const r = await clicar([409, { buscaNotas: false, erro: 'O robô está ocupado com outra tarefa desta loja e o seu pedido não entrou na fila.' }], [fim('X', null)]);
  assert.match(r.txt, /^✗ .*não entrou na fila/);
  assert.deepStrictEqual([r.livre, r.recarregou, r.voltas], [true, 0, 0]);
});

test('NF-SINC-409-01: "✓ sincronizado" só com o estoque e as notas lidos neste pedido', async () => {
  assert.strictEqual((await clicar([200, { ok: true, criado: 'P' }], [fim('P', ambos)])).txt, '✓ sincronizado');
  assert.strictEqual((await clicar([409, { buscaNotas: true, criado: 'P' }], [{ ...fim('Z', null), estado: 'rodando', criado: 'P', buscaNotas: true }, fim('P', ambos)])).txt, '✓ sincronizado', 'já estava buscando as notas: acompanha');
  assert.match((await clicar([200, { ok: true, criado: 'P' }], [fim('P', { estoque: true, compras: false })])).txt, /^✗ o estoque foi lido, mas as notas de entrada não/);
  assert.match((await clicar([200, { ok: true, criado: 'P' }], [fim('P', { estoque: false, compras: false }, { estado: 'falhou' })])).txt, /^✗ a busca no AppNext falhou/);
  // a coleta que terminou não é a deste pedido, mesmo que tenha acabado agora há pouco
  assert.match((await clicar([200, { ok: true, criado: 'P' }], [fim('OUTRA', ambos)])).txt, /^✗ o pedido saiu da fila sem rodar/);
  // terminou e a loja já passou para o XML: vale a coleta deste pedido
  const xml = { ...fim('P', ambos), estado: 'rodando', criado: 'XML', buscaNotas: false };
  assert.strictEqual((await clicar([200, { ok: true, criado: 'P' }], [xml])).txt, '✓ sincronizado');
});

test('NF-SINC-409-01: quais tarefas do coletor buscam o estoque e as notas', () => {
  const { buscaNotas } = require('../../src/coletor');
  for (const t of [{ gatilho: 'manual', itens: ['estoque'] }, { gatilho: 'agendado' }, { gatilho: 'manual', itens: null }]) assert.strictEqual(buscaNotas(t), true, JSON.stringify(t));
  for (const t of [null, { gatilho: 'historico', tipo: 'xml' }, { gatilho: 'manual', tipo: 'extrato' }, { gatilho: 'manual', tipo: 'fixe' }, { gatilho: 'manual', itens: ['vendas'] }]) assert.strictEqual(buscaNotas(t), false, JSON.stringify(t));
});

// ======================================= COL-ESPERA-01 / COL-FIXE-NOITE-01 =======================================
comPython('COL-ESPERA-01: reinício com o envio do inventário ainda esperando a vez não diz "ficou pela metade"; o que já tinha começado diz', () => {
  const [o] = rodar(`
def motivo(j):
    C.interrompido(j, True); return C.inv_est["l1"]["ultima"]["motivo"]
b = {"loja": "l1", "gatilho": "inventario", "cid": "a1", "tipo": "contagem", "acao": "enviar"}
# a espera de verdade: o trabalhador pega o envio, a loja está ocupada, e o disco já diz que ainda não começou
C.adquirir_loja_appnext("l1", "manual")
C.fila_inv.append(dict(b)); threading.Thread(target=C.trabalhador_inventario, daemon=True).start(); time.sleep(0.6)
disco = json.loads((W / "fila.json").read_text())["rodando"]["inventario"]["iniciou"]
print(json.dumps({"disco": disco, "espera": motivo({**b, "iniciou": False}), "comecou": motivo({**b, "iniciou": True}), "antigo": motivo(dict(b))})); sys.stdout.flush(); os._exit(0)`);
  assert.strictEqual(o.disco, false);
  assert.match(o.espera, /peça de novo/); assert.doesNotMatch(o.espera, /metade/);
  assert.match(o.comecou, /metade/); assert.match(o.antigo, /metade/);
});
comPython('COL-FIXE-NOITE-01: a rotina da noite que chega com uma coleta completa rodando entrega a ela o cadastro do FIXE', () => {
  const [o] = rodar(`
C.enfileirar("l1", "manual", "dono"); j = pegar()
r = C.enfileirar("l1", "agendado", fixe=True, ultima_do_dia=True)
print(json.dumps({"r": r, "fixe": bool(j.get("fixe")), "guardada": bool(C._estado("l1").get("agendado_pendente")), "marca": bool(C._estado("l1").get("marcar_ultima_do_dia"))}))`);
  assert.deepStrictEqual(o, { r: false, fixe: true, guardada: false, marca: true });
});
