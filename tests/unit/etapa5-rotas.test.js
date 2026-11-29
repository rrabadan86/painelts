'use strict';
/* Etapa 5 da matriz (docs/rastreabilidade.md): as rotas do servidor de IA-01, IA-05, IA-07, IA-08, OPE-01, OPE-02 e ORC-03.
   O servidor sobe de verdade (faixa de portas 7400–7499, só da etapa 5) com dados numa pasta temporária, apagada no fim.
   Nada sai para fora: IA_FALSO=1 (respostas simuladas, nenhuma chamada à Anthropic), sem coletor, WhatsApp, GitHub nem e-mail. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const RAIZ = path.join(__dirname, '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e5r-'));
const CONFIG_FILE = path.join(tmp, 'lojas.json');
const PORTA = require('./_porta')(7400, 100);
const BASE = `http://127.0.0.1:${PORTA}`;
const SENHA = 'senha-teste-123';
const CHAVE = 'sk-ant-api03-' + 'q'.repeat(40) + 'ZX98';
let srv;
const cookies = {};

before(async () => {
  process.env.DATA_DIR = tmp; process.env.CONFIG_FILE = CONFIG_FILE;
  const C = require('../../src/config');
  const senha = await C.hashSenhaAsync(SENHA);
  const u = (perfil, lojas, x = {}) => ({ senha, perfil, lojas, ativo: true, nome: perfil, ...x });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    lojas: [{ id: 'l1', nome: 'Loja Um' }, { id: 'l2', nome: 'Loja Dois' }],
    usuarios: {
      adm: u('admin', ['*']),
      dono: u('franqueado', ['l1']),
      dono2: u('franqueado', ['l2']),
      ger: u('gerente', ['l1'], { telas: ['resumo', 'pedido', 'estoque', 'checklist', 'resultado'] }),
      vend: u('vendedor', ['l1'], { vendedor: 'ANA' }),
    },
  }));
  srv = spawn(process.execPath, ['server.js'], { cwd: RAIZ, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT: String(PORTA), DATA_DIR: tmp, CONFIG_FILE, SESSION_SECRET: 'teste-etapa5', NODE_ENV: 'test', IA_FALSO: '1', ZAP_URL: '', ZAP_TOKEN: '', COLETOR_URL: '', COLETOR_TOKEN: '', GITHUB_TOKEN: '', SMTP_HOST: '', TELEGRAM_TOKEN: '' } });
  await require('./_subir')(srv, BASE);
  for (const nome of ['adm', 'dono', 'dono2', 'ger', 'vend']) {
    const r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `usuario=${nome}&senha=${SENHA}` });
    cookies[nome] = (r.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookies[nome], 'login de ' + nome);
  }
});
after(async () => {
  if (srv) { const fim = new Promise((ok) => srv.once('exit', ok)); srv.kill(); await fim; }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // dados temporários do teste: apaga
});

async function pedir(quem, metodo, rota, corpo, { painel = true } = {}) {
  const headers = { Cookie: cookies[quem] };
  if (corpo) headers['Content-Type'] = 'application/json';
  if (painel && metodo !== 'GET') headers['X-Painel'] = '1';
  const r = await fetch(BASE + rota, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
  const txt = await r.text();
  let j = null; try { j = JSON.parse(txt); } catch { /* não é JSON */ }
  return { status: r.status, j, txt };
}
const auditoria = () => { try { return fs.readFileSync(path.join(tmp, 'auditoria.jsonl'), 'utf8'); } catch { return ''; } };
const hojeSP = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const maisDias = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// ======================================= IA-08 / IA-07 =======================================
test('IA-08: configurar a chave da IA — só admin e franqueado, com X-Painel, só na loja dele, auditado', async () => {
  // sem X-Painel: recusa antes de tudo
  assert.strictEqual((await pedir('dono', 'PUT', '/api/ia/chave', { loja: 'l1', chave: CHAVE }, { painel: false })).status, 403);
  // gerente e vendedora não configuram
  assert.strictEqual((await pedir('ger', 'PUT', '/api/ia/chave', { loja: 'l1', chave: CHAVE })).status, 403);
  assert.strictEqual((await pedir('vend', 'PUT', '/api/ia/chave', { loja: 'l1', chave: CHAVE })).status, 403);
  assert.strictEqual((await pedir('ger', 'GET', '/api/ia/config?loja=l1')).status, 403);
  // franqueado de outra loja não mexe na l1
  assert.strictEqual((await pedir('dono2', 'PUT', '/api/ia/chave', { loja: 'l1', chave: CHAVE })).status, 400);
  // chave com formato errado
  const ruim = await pedir('dono', 'PUT', '/api/ia/chave', { loja: 'l1', chave: 'abc' });
  assert.strictEqual(ruim.status, 400); assert.match(ruim.j.erro, /sk-ant-/);
  // o franqueado cadastra; a resposta só tem os 4 últimos caracteres
  const ok = await pedir('dono', 'PUT', '/api/ia/chave', { loja: 'l1', chave: CHAVE, teto: 5 });
  assert.strictEqual(ok.status, 200, ok.txt);
  assert.deepStrictEqual(ok.j, { ok: true, fim: 'ZX98' });
  const aud = auditoria();
  assert.match(aud, /cadastrou a chave da IA/);
  assert.ok(!aud.includes(CHAVE) && !aud.includes('q'.repeat(20)), 'a chave nunca vai para a auditoria');
  // desligar e ligar: auditado
  assert.strictEqual((await pedir('dono', 'PATCH', '/api/ia/chave', { loja: 'l1', ligada: false })).status, 200);
  assert.strictEqual((await pedir('dono', 'PATCH', '/api/ia/chave', { loja: 'l1', ligada: true })).status, 200);
  assert.match(auditoria(), /desligou a IA[\s\S]*ligou a IA/);
  // o admin também configura
  assert.strictEqual((await pedir('adm', 'GET', '/api/ia/config?loja=l1')).status, 200);
});

test('IA-07: nenhuma rota devolve a chave — só os 4 últimos caracteres', async () => {
  for (const [quem, rota] of [['dono', '/api/ia/config?loja=l1'], ['adm', '/api/ia/config?loja=l1'], ['dono', '/api/ia/estado?loja=l1'], ['dono', '/api/ia/estado?loja=todas']]) {
    const r = await pedir(quem, 'GET', rota);
    assert.strictEqual(r.status, 200, rota);
    assert.ok(!r.txt.includes(CHAVE) && !r.txt.includes('q'.repeat(10)) && !r.txt.includes('sk-ant'), `${rota} não traz a chave: ${r.txt}`);
  }
  const cfg = await pedir('dono', 'GET', '/api/ia/config?loja=l1');
  assert.match(cfg.txt, /ZX98/, 'mostra o final para a pessoa reconhecer a chave');
  // nem o arquivo guardado tem a chave em texto
  const guardado = fs.readdirSync(tmp).filter((f) => /^ia/.test(f)).map((f) => { try { return fs.readFileSync(path.join(tmp, f), 'utf8'); } catch { return ''; } }).join('');
  assert.ok(guardado.length > 0, 'config/ia.json gravado');
  assert.ok(!guardado.includes(CHAVE), 'a chave fica cifrada no disco');
});

// ======================================= IA-01 =======================================
test('IA-01: só admin e franqueado usam a IA — gerente e vendedora são recusados no servidor em todas as rotas', async () => {
  const fatos = { semana: { variacao_pct: 5 } };
  for (const quem of ['ger', 'vend']) {
    const est = await pedir(quem, 'GET', '/api/ia/estado?loja=l1');
    assert.deepStrictEqual(est.j, { ativa: false, pode: false }, quem);
    assert.strictEqual((await pedir(quem, 'POST', '/api/ia/perguntar', { loja: 'l1', mensagens: [{ role: 'user', content: 'quanto vendemos?' }] })).status, 403, quem + ' perguntar');
    assert.strictEqual((await pedir(quem, 'POST', '/api/ia/diagnostico', { loja: 'l1', fatos })).status, 403, quem + ' diagnóstico');
    assert.strictEqual((await pedir(quem, 'POST', '/api/ia/pedido', { loja: 'l1', itens: [] })).status, 403, quem + ' revisão do pedido');
    assert.strictEqual((await pedir(quem, 'GET', '/api/ia/conversas?loja=l1')).status, 403, quem + ' histórico');
  }
  // o franqueado usa (resposta simulada)
  const est = await pedir('dono', 'GET', '/api/ia/estado?loja=l1');
  assert.strictEqual(est.j.pode, true); assert.strictEqual(est.j.ativa, true);
  const p = await pedir('dono', 'POST', '/api/ia/perguntar', { loja: 'l1', mensagens: [{ role: 'user', content: 'quanto vendemos?' }] });
  assert.strictEqual(p.status, 200, p.txt);
  assert.ok(Array.isArray(p.j.content));
  // franqueado em loja que não é dele
  assert.strictEqual((await pedir('dono2', 'POST', '/api/ia/perguntar', { loja: 'l1', mensagens: [{ role: 'user', content: 'oi' }] })).status, 400);
});

// ======================================= IA-05 =======================================
test('IA-05: análise do dia — uma por loja por dia, a mesma para o franqueado e o admin (o segundo lê a guardada)', async () => {
  const fatos = { semana: { variacao_pct: 12.5, explicado_por_reais: { movimento_atendimentos: 300, itens_por_atendimento: -50 } } };
  const [a, b] = await Promise.all([pedir('dono', 'POST', '/api/ia/diagnostico', { loja: 'l1', fatos }), pedir('adm', 'POST', '/api/ia/diagnostico', { loja: 'l1', fatos })]);
  assert.strictEqual(a.status, 200, a.txt); assert.strictEqual(b.status, 200, b.txt);
  assert.strictEqual(a.j.em, b.j.em, 'duas pessoas juntas: uma geração só');
  assert.deepStrictEqual(a.j.diagnostico, b.j.diagnostico);
  // depois, com outros números, continua a mesma análise do dia (guardada)
  const c = await pedir('adm', 'POST', '/api/ia/diagnostico', { loja: 'l1', fatos: { semana: { variacao_pct: -40 } } });
  assert.strictEqual(c.j.guardada, true);
  assert.strictEqual(c.j.em, a.j.em);
  assert.match(c.j.diagnostico.manchete, /\+12,5%/);
  assert.strictEqual(c.j.dia, a.j.dia);
  assert.ok(c.j.por, 'guarda quem gerou');
  const arqs = fs.readdirSync(path.join(tmp, 'l1', 'ia')).filter((f) => f.startsWith('diag-'));
  assert.deepStrictEqual(arqs, [`diag-${a.j.dia}-loja.json`], 'um arquivo por loja por dia');
  assert.strictEqual((auditoria().match(/gerou a análise do dia/g) || []).length, 1, 'auditada uma vez');
});

// ======================================= OPE-01 =======================================
test('OPE-01: checklist — qualquer pessoa da loja marca (com quem e hora), só hoje ou ontem; sem X-Painel recusa', async () => {
  const hoje = hojeSP();
  const d = await pedir('vend', 'GET', '/api/checklist?loja=l1');
  assert.strictEqual(d.status, 200);
  const item = d.j.itens.abertura[0].id;
  for (const quem of ['vend', 'ger', 'dono']) {
    const r = await pedir(quem, 'POST', '/api/checklist/marcar', { loja: 'l1', dia: hoje, tipo: 'abertura', item, feito: true });
    assert.strictEqual(r.status, 200, quem + ': ' + r.txt);
  }
  const m = (await pedir('dono', 'GET', `/api/checklist?loja=l1&dia=${hoje}`)).j.marcados.abertura[item];
  assert.strictEqual(m.por, 'dono', 'guarda quem marcou por último');
  assert.ok(!isNaN(Date.parse(m.em)), 'e a hora');
  // a vendedora não vê o login das colegas
  const v = (await pedir('vend', 'GET', `/api/checklist?loja=l1&dia=${hoje}`)).j.marcados.abertura[item];
  assert.strictEqual(v.por, 'equipe');
  // ontem vale (fechamento depois da meia-noite); anteontem e amanhã não
  assert.strictEqual((await pedir('vend', 'POST', '/api/checklist/marcar', { loja: 'l1', dia: maisDias(hoje, -1), tipo: 'fechamento', item: d.j.itens.fechamento[0].id, feito: true })).status, 200);
  for (const dd of [maisDias(hoje, -2), maisDias(hoje, 1), '']) {
    const r = await pedir('vend', 'POST', '/api/checklist/marcar', { loja: 'l1', dia: dd, tipo: 'abertura', item, feito: true });
    assert.strictEqual(r.status, 400, 'dia ' + dd); assert.match(r.j.erro, /hoje/);
  }
  assert.strictEqual((await pedir('vend', 'POST', '/api/checklist/marcar', { loja: 'l1', dia: hoje, tipo: 'abertura', item, feito: true }, { painel: false })).status, 403);
  // loja de fora
  assert.strictEqual((await pedir('vend', 'POST', '/api/checklist/marcar', { loja: 'l2', dia: hoje, tipo: 'abertura', item, feito: true })).status, 400);
});

// ======================================= OPE-02 =======================================
test('OPE-02: itens do checklist — vendedora não edita; gerente/franqueado editam de 1 a 40 itens por parte, mais que isso é recusado com a explicação (auditado)', async () => {
  const lista = (n, p) => Array.from({ length: n }, (_, k) => ({ texto: `${p} ${k + 1}` }));
  const v = await pedir('vend', 'PUT', '/api/checklist/itens', { loja: 'l1', abertura: lista(3, 'A'), fechamento: lista(3, 'F') });
  assert.strictEqual(v.status, 403);
  assert.strictEqual((await pedir('vend', 'GET', '/api/checklist?loja=l1')).j.podeEditar, false);
  assert.strictEqual((await pedir('ger', 'GET', '/api/checklist?loja=l1')).j.podeEditar, true);
  // 0 itens numa parte: recusado; item só com espaços não conta
  assert.strictEqual((await pedir('ger', 'PUT', '/api/checklist/itens', { loja: 'l1', abertura: [], fechamento: lista(3, 'F') })).status, 400);
  assert.strictEqual((await pedir('ger', 'PUT', '/api/checklist/itens', { loja: 'l1', abertura: [{ texto: '   ' }], fechamento: lista(3, 'F') })).status, 400);
  // 41 itens: o servidor recusa e explica quantos tirar (decisão do dono, 29/11/2026; antes cortava sem avisar)
  const muito = await pedir('ger', 'PUT', '/api/checklist/itens', { loja: 'l1', abertura: lista(41, 'A'), fechamento: lista(3, 'F') });
  assert.strictEqual(muito.status, 400, muito.txt);
  assert.match(muito.j.erro, /até 40 itens; você tem 41\. Tire 1 para salvar/);
  // 1 e 40 passam
  const ok = await pedir('ger', 'PUT', '/api/checklist/itens', { loja: 'l1', abertura: lista(40, 'A'), fechamento: lista(1, 'F') });
  assert.strictEqual(ok.status, 200, ok.txt);
  assert.strictEqual(ok.j.ok.abertura.length, 40); assert.strictEqual(ok.j.ok.fechamento.length, 1);
  assert.match(auditoria(), /alterou o checklist de abertura e fechamento/);
  assert.strictEqual((await pedir('ger', 'PUT', '/api/checklist/itens', { loja: 'l1', abertura: lista(2, 'A'), fechamento: lista(2, 'F') }, { painel: false })).status, 403);
});

// ======================================= ORC-03 =======================================
test('ORC-03: orçamento aprovado não muda pelo servidor — nem editar, nem excluir, nem voltar a rascunho', async () => {
  const corpo = { loja: 'l1', cliente: { empresa: 'Empresa X' }, itens: [{ cod: '1', nome: 'Caneca', qtd: 10, preco: 50, desc: 0, custo: 20 }] };
  assert.strictEqual((await pedir('ger', 'POST', '/api/orcamentos', corpo)).status, 403, 'gerente não faz orçamento');
  const o = await pedir('dono', 'POST', '/api/orcamentos', corpo);
  assert.strictEqual(o.status, 200, o.txt);
  const id = o.j.ok.id;
  assert.strictEqual((await pedir('dono', 'POST', `/api/orcamentos/${id}/situacao`, { loja: 'l1', situacao: 'aprovado' })).status, 200);
  assert.strictEqual((await pedir('dono', 'POST', '/api/orcamentos', { ...corpo, id, itens: [{ ...corpo.itens[0], preco: 1 }] })).status, 400, 'editar aprovado');
  assert.strictEqual((await pedir('dono', 'DELETE', `/api/orcamentos/${id}?loja=l1`)).status, 400, 'excluir aprovado');
  for (const sit of ['rascunho', 'enviado', 'perdido']) {
    const r = await pedir('dono', 'POST', `/api/orcamentos/${id}/situacao`, { loja: 'l1', situacao: sit, motivo: 'teste' });
    assert.strictEqual(r.status, 400, `aprovado → ${sit} tem de ser recusado`);
  }
});
