'use strict';
/**
 * Campanhas de WhatsApp da tela Clientes → Campanhas.
 *   dados/<loja>/campanhas.json = [{ id, nome, criadaEm, por, filtros, mensagem, janela, recorrente, ativa,
 *                                    robo (enviada pelo robô do WhatsApp; src/zapfila.js),
 *                                    comparar (guarda 10% da lista sem mensagem; public/js/campretorno.js),
 *                                    porMotivo (Campanha Resumo diário: o texto de cada motivo; filtros.resumo = motivos escolhidos),
 *                                    rodadas: [{ id, em, lista: [{ cpf, nome, st, em?, por?, m? (motivo), o? (chá oferecido) }] }] }]
 * A lista de cada rodada é a foto do momento em que foi criada (os filtros rodam no navegador, com os dados do painel).
 * st: 'p' pendente · 'e' enviada (clicou em "Abrir no WhatsApp") · 'o' não quer mensagens · 'x' pulada ·
 *     'c' grupo de comparação: sorteado aqui, no servidor, ao criar a lista (estável por CPF + campanha; só lista com 50+).
 *     Quem é 'c' NUNCA recebe: não é pendente (o robô e a fila manual só olham 'p') e não pode ser marcado nem voltar para a fila.
 * O celular não é guardado aqui: no envio o painel usa o do cadastro.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./config');

const arq = (id) => path.join(C.pastaLoja(id), 'campanhas.json');
const CPF_OK = /^\d{11}(\d{3})?$/;
const M = require('../public/js/msgwpp');
const RET = require('../public/js/campretorno');
const RECORRENCIAS = ['', 'diaria', 'semanal', 'mensal'];
const ST = ['p', 'e', 'o', 'x'];

/** campanha que se repete, criada antes do grupo de comparação existir (comparar indefinido): passa a guardar os 10% a partir da
 *  próxima lista (decisão do dono). Lista única antiga continua como estava; quem desmarcou (false) continua desmarcado. */
const comCompara = (c) => (c && c.comparar == null && c.recorrente ? { ...c, comparar: true } : c);
function ler(id) { try { const j = JSON.parse(fs.readFileSync(arq(id), 'utf8')); return Array.isArray(j) ? j.map(comCompara) : []; } catch { return []; } }
function gravar(id, lista) { fs.mkdirSync(path.dirname(arq(id)), { recursive: true }); C.gravarAtomico(arq(id), JSON.stringify(lista), 0o640); }
const novoId = () => crypto.randomBytes(6).toString('hex');
const texto = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);

/** filtros: só números, textos curtos e listas curtas (o painel é quem interpreta) */
function filtrosOk(f) {
  const out = {};
  if (!f || typeof f !== 'object') return out;
  for (const [k, v] of Object.entries(f).slice(0, 40)) {
    if (!/^[a-zA-Z]{1,20}$/.test(k)) continue;
    // fora: clientes tirados à mão da campanha (pedido do dono, 23/11/2026) — só CPFs, até 1.000
    if (k === 'fora') { if (Array.isArray(v)) out.fora = [...new Set(v.map(String).filter((x) => CPF_OK.test(x)))].slice(0, 1000); continue; }
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'string') out[k] = texto(v, 80);
    else if (typeof v === 'boolean') out[k] = v;
    else if (Array.isArray(v)) out[k] = v.slice(0, 30).map((x) => texto(x, 120));
  }
  return out;
}
function listaOk(l) {
  if (!Array.isArray(l)) return { erro: 'Lista inválida.' };
  if (l.length > 5000) return { erro: 'No máximo 5.000 clientes por campanha.' };
  const vistos = new Set(), out = [];
  for (const x of l) {
    const cpf = String(x && x.cpf || '');
    if (!CPF_OK.test(cpf) || vistos.has(cpf)) continue;
    vistos.add(cpf);
    // Resumo diário: o motivo do cliente (escolhe o texto) e o chá perto da validade oferecido ({chaoferta})
    const m = M.MOTIVOS_RESUMO.includes(x.m) ? x.m : null, o = m ? texto(x.o, 120) : '';
    out.push({ cpf, nome: texto(x.nome, 80), st: 'p', ...(m ? { m } : {}), ...(o ? { o } : {}) });
  }
  return { ok: out };
}
function dadosOk(b, atual = {}) {
  const nome = texto(b.nome ?? atual.nome, 60);
  if (!nome) return { erro: 'Dê um nome à campanha.' };
  const mensagem = texto(b.mensagem ?? atual.mensagem, 1000);
  if (!mensagem) return { erro: 'Escreva a mensagem.' };
  const janela = Math.round(+(b.janela ?? atual.janela ?? 30));
  if (!(janela >= 1 && janela <= 365)) return { erro: 'Prazo para medir o retorno: de 1 a 365 dias.' };
  const recorrente = String(b.recorrente ?? atual.recorrente ?? '');
  if (!RECORRENCIAS.includes(recorrente)) return { erro: 'Repetição inválida.' };
  // até 4 variações além da mensagem principal (cada cliente recebe uma; o retorno é medido por variação)
  const variacoes = (Array.isArray(b.variacoes) ? b.variacoes : atual.variacoes || []).map((x) => texto(x, 1000)).filter(Boolean).slice(0, 4);
  // limite de envios por dia nesta campanha (0 = sem limite)
  const limiteDia = Math.round(+(b.limiteDia ?? atual.limiteDia ?? 20));
  if (!(limiteDia >= 0 && limiteDia <= 500)) return { erro: 'Limite por dia: de 0 a 500.' };
  // robo: a campanha é enviada pelo robô do WhatsApp (padrão desligado; as outras continuam manuais)
  const robo = b.robo == null ? !!atual.robo : b.robo === true;
  // comparar: guarda 10% de cada lista nova sem mensagem, para medir o efeito da campanha (padrão ligado em campanha nova;
  // campanha que já existia sem a opção continua como estava até alguém marcar)
  // Resumo diário: um texto por motivo (só os motivos conhecidos)
  const pm = b.porMotivo !== undefined ? b.porMotivo : atual.porMotivo;
  const porMotivo = {};
  if (pm && typeof pm === 'object') for (const k of M.MOTIVOS_RESUMO) { const t = texto(pm[k], 1000); if (t) porMotivo[k] = t; }
  const comparar = b.comparar == null ? (atual.id ? !!atual.comparar : true) : b.comparar === true;
  // período da campanha (opcional): fora dele nada é enviado (robô ou manual) e a recorrente não monta lista nova
  const data = (v) => (v == null || v === '' ? null : String(v).slice(0, 10));
  const inicio = data(b.inicio !== undefined ? b.inicio : atual.inicio), fim = data(b.fim !== undefined ? b.fim : atual.fim);
  for (const d of [inicio, fim]) if (d && !(/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d + 'T12:00:00Z')))) return { erro: 'Data de início ou de término inválida.' };
  if (inicio && fim && fim < inicio) return { erro: 'O término da campanha não pode ser antes do início.' };
  return { ok: { ...(Object.keys(porMotivo).length ? { porMotivo } : {}), nome, mensagem, variacoes, limiteDia, janela, recorrente, robo, comparar, inicio, fim, ativa: b.ativa == null ? atual.ativa ?? true : !!b.ativa, filtros: b.filtros ? filtrosOk(b.filtros) : atual.filtros || {} } };
}

function criar(id, b, por) {
  const d = dadosOk(b);
  if (d.erro) return d;
  const l = listaOk(b.lista);
  if (l.erro) return l;
  const todas = ler(id);
  if (todas.length >= 200) return { erro: 'No máximo 200 campanhas por loja: apague as antigas.' };
  const agora = new Date().toISOString();
  const cid = novoId();
  const c = { id: cid, ...d.ok, criadaEm: agora, por, rodadas: [{ id: novoId(), em: agora, por, lista: RET.separar(l.ok, cid, { ligado: d.ok.comparar, em: agora }) }] };
  todas.unshift(c);
  gravar(id, todas);
  return { ok: c };
}
function alterar(id, cid, b) {
  const todas = ler(id);
  const c = todas.find((x) => x.id === cid);
  if (!c) return { erro: 'Campanha não encontrada.' };
  const d = dadosOk(b, c);
  if (d.erro) return d;
  Object.assign(c, d.ok);
  // cliente tirado à mão: sai dos pendentes de todas as listas (quem já recebeu continua no histórico)
  const fora = new Set((c.filtros && c.filtros.fora) || []);
  let tirados = 0;
  if (fora.size) for (const r of c.rodadas || []) { const n = r.lista.length; r.lista = r.lista.filter((x) => !(x.st === 'p' && fora.has(x.cpf))); tirados += n - r.lista.length; }
  gravar(id, todas);
  return { ok: c, tirados };
}
/** cliente marcado como "não quer mensagens" (pedido do dono, 23/11/2026): sai na hora dos pendentes de todas as listas
 *  (st 'o', com quem marcou), em vez de esperar o robô ou a fila manual chegarem nele. Quem já recebeu fica no histórico.
 *  Vale também para quem respondeu "parar/sair" no WhatsApp (`lerOptouts` em zaplaco.js, NAOQUER-03).
 *  → nomes das campanhas de onde saiu */
function tirarNaoQuer(id, cpf, por, motivo = 'não quer mensagens (marcado na ficha)') {
  const todas = ler(id), nomes = [];
  const em = new Date().toISOString();
  for (const c of todas) {
    let saiu = false;
    for (const r of c.rodadas || []) for (const it of r.lista || []) {
      if (it.cpf !== cpf || it.st !== 'p') continue;
      Object.assign(it, { st: 'o', em, por, motivo }); delete it.v; saiu = true;
    }
    if (saiu) nomes.push(c.nome || 'Campanha');
  }
  if (nomes.length) gravar(id, todas);
  return nomes;
}
/** campanha recorrente: a última lista ainda vale? (diária = mesmo dia; semanal = menos de 7 dias; mensal = mesmo mês, em Brasília) */
function rodadaEmDia(c, agora = Date.now()) {
  const ult = c && c.recorrente && c.rodadas && c.rodadas[0] ? Date.parse(c.rodadas[0].em) : NaN;
  if (!Number.isFinite(ult)) return false;
  if (c.recorrente === 'diaria') return C.diaSP(agora) <= C.diaSP(ult); // todo dia: uma lista por dia (Brasília)
  if (c.recorrente === 'semanal') return agora - ult < 7 * 864e5;
  return C.diaSP(agora).slice(0, 7) <= C.diaSP(ult).slice(0, 7);
}
/** lista nova da campanha. Recorrente com a lista do período já criada (duas abas, dois aparelhos): não cria
 *  outra — devolve a que existe, com repetida: true */
function novaRodada(id, cid, lista, por, agora = Date.now()) {
  const todas = ler(id);
  const c = todas.find((x) => x.id === cid);
  if (!c) return { erro: 'Campanha não encontrada.' };
  if (rodadaEmDia(c, agora)) return { ok: c, repetida: true };
  if (c.recorrente && c.rodadas.length && M.foraDoPeriodo(c, C.diaSP(agora))) return { ok: c, repetida: true, foraDoPeriodo: true }; // recorrente fora do período: não monta lista nova
  const l = listaOk(lista);
  if (l.erro) return l;
  const em = new Date(agora).toISOString();
  c.rodadas.unshift({ id: novoId(), em, por, lista: RET.separar(l.ok, c.id, { ligado: c.comparar === true, em }) });
  if (c.rodadas.length > 60) c.rodadas.length = 60;
  gravar(id, todas);
  return { ok: c };
}
/** critérios mudaram: a lista da rodada é refeita — quem já foi enviado, pulado, pediu para não receber ou está no grupo
 *  de comparação continua como está; os pendentes passam a ser os da lista nova (com o mesmo sorteio da comparação) */
function refazerLista(id, cid, rid, lista) {
  const todas = ler(id);
  const c = todas.find((x) => x.id === cid);
  const r = c && c.rodadas.find((x) => x.id === rid);
  if (!r) return { erro: 'Lista não encontrada.' };
  const l = listaOk(lista);
  if (l.erro) return l;
  const feitos = r.lista.filter((x) => x.st !== 'p');
  const ja = new Set(feitos.map((x) => x.cpf));
  const tent = new Map(r.lista.filter((x) => x.tent).map((x) => [x.cpf, x.tent])); // a tentativa continua valendo (ZAP-SEMWPP-VOLTA-01)
  const novos = l.ok.filter((x) => !ja.has(x.cpf)).map((x) => (tent.has(x.cpf) ? { ...x, tent: tent.get(x.cpf) } : x));
  r.lista = [...feitos, ...RET.separar(novos, c.id, { ligado: c.comparar === true, em: r.em, tamanho: feitos.length + novos.length })];
  gravar(id, todas);
  return { ok: c };
}
/**
 * O dono do número "voltou a aceitar" (ZAP-VOLTOU-01): quem saiu da lista só por usar o mesmo celular volta a pendente, nas rodadas de
 * agora. it.dono = os CPFs marcados na hora em que saiu; `ainda(cpf)` = este continua sem querer. → quantos voltaram
 */
function devolverMesmoNumero(id, dono, motivo, ainda) {
  const todas = ler(id);
  let n = 0;
  for (const c of todas) for (const it of (c.rodadas && c.rodadas[0] && c.rodadas[0].lista) || []) {
    if (it.st !== 'o' || it.motivo !== motivo || !Array.isArray(it.dono) || !it.dono.includes(dono)) continue;
    if (it.dono.some((x) => x !== dono && ainda(x))) continue;
    it.st = 'p'; for (const k of ['em', 'por', 'motivo', 'dono']) delete it[k];
    n++;
  }
  if (n) gravar(id, todas);
  return n;
}
function marcar(id, cid, rid, cpf, st, por, motivo, variacao, dono) {
  if (!ST.includes(st)) return { erro: 'Situação inválida.' };
  const todas = ler(id);
  const c = todas.find((x) => x.id === cid);
  const r = c && c.rodadas.find((x) => x.id === rid);
  const it = r && r.lista.find((x) => x.cpf === cpf);
  if (!it) return { erro: 'Cliente não está nesta campanha.' };
  if (it.st === 'c') return { erro: 'Este cliente está no grupo de comparação desta lista: fica sem mensagem para medir o efeito da campanha.' };
  // voltou de "sem WhatsApp" ou de "pode ter saído": tentativa nova, com outro id (o serviço lembra do resultado do id por 24 h; ZAP-SEMWPP-VOLTA-01)
  const motivoAntes = it.motivo || '';
  if (st === 'p' && it.st === 'x' && /sem whatsapp|pode ter saído/i.test(it.motivo || '')) it.tent = (it.tent || 0) + 1;
  it.st = st;
  delete it.v; delete it.dono;
  if (st === 'o' && Array.isArray(dono) && dono.length) it.dono = dono.filter((x) => CPF_OK.test(x)).slice(0, 20);
  if (st === 'e' && Number.isInteger(variacao) && variacao >= 0 && variacao <= 4) it.v = variacao;
  if (st === 'p') { delete it.em; delete it.por; delete it.motivo; if (motivo === 'liberado') it.liberado = true; } else { it.em = new Date().toISOString(); it.por = por; if (motivo && motivo !== 'liberado') it.motivo = texto(motivo, 120); else delete it.motivo; }
  gravar(id, todas);
  return { ok: it, motivoAntes };
}
/**
 * "O número não tem WhatsApp" no envio à mão (pedido do dono, 10/12/2026; CAMP-SEMWPP-MAO-01): quem enviava viu que a mensagem
 * não chegou. A enviada vira "Pulada · Sem WhatsApp" (sai do retorno e entra em Não enviadas), como o robô faz. Só envio à mão:
 * o robô só marca enviada quando o WhatsApp aceitou. → { ok: item, enviadaEm, enviadaPor } | { erro }
 */
const MOTIVO_SEMWPP_MAO = 'Sem WhatsApp (avisado por quem enviou)';
function marcarSemWpp(id, cid, rid, cpf, por) {
  const todas = ler(id);
  const c = todas.find((x) => x.id === cid);
  const r = c && c.rodadas.find((x) => x.id === rid);
  const it = r && r.lista.find((x) => x.cpf === cpf);
  if (!it) return { erro: 'Cliente não está nesta campanha.' };
  if (it.st !== 'e') return { erro: 'Só dá para marcar uma mensagem que está como enviada.' };
  if (it.por === 'robô') return { erro: 'O robô só marca enviada quando o WhatsApp aceitou: este número tem WhatsApp.' };
  const enviadaEm = it.em || null, enviadaPor = it.por || null;
  it.st = 'x'; delete it.v; delete it.liberado;
  it.em = new Date().toISOString(); it.por = por; it.motivo = MOTIVO_SEMWPP_MAO;
  gravar(id, todas);
  return { ok: it, enviadaEm, enviadaPor };
}
function apagar(id, cid) {
  const todas = ler(id);
  const i = todas.findIndex((x) => x.id === cid);
  if (i < 0) return { erro: 'Campanha não encontrada.' };
  todas.splice(i, 1);
  gravar(id, todas);
  return { ok: true };
}

// ---------- copiar para outra loja ----------
// A lista depende dos clientes de cada loja (os filtros rodam no navegador), então a cópia chega na outra loja
// como "campanha recebida": quem abre Campanhas lá revisa e salva, e a lista é montada com os clientes de lá.
const arqCopias = (id) => path.join(C.pastaLoja(id), 'campanhas-copias.json');
function lerCopias(id) { try { const j = JSON.parse(fs.readFileSync(arqCopias(id), 'utf8')); return Array.isArray(j) ? j : []; } catch { return []; } }
function copiar(origem, nomeOrigem, cid, destinos, por) {
  const c = ler(origem).find((x) => x.id === cid);
  if (!c) return { erro: 'Campanha não encontrada.' };
  const ds = [...new Set((destinos || []).map(String))].filter((d) => d !== origem);
  if (!ds.length) return { erro: 'Escolha pelo menos uma loja.' };
  for (const d of ds) {
    const l = lerCopias(d).filter((x) => !(x.deLoja === origem && x.deCampanha === cid)); // a mesma campanha mandada de novo substitui
    l.unshift({ id: novoId(), nome: c.nome, mensagem: c.mensagem, janela: c.janela, recorrente: c.recorrente, comparar: c.comparar === true, filtros: c.filtros || {}, deLoja: origem, deNome: nomeOrigem, deCampanha: cid, por, em: new Date().toISOString() });
    fs.mkdirSync(path.dirname(arqCopias(d)), { recursive: true });
    C.gravarAtomico(arqCopias(d), JSON.stringify(l.slice(0, 50)), 0o640);
  }
  return { ok: ds };
}
function descartarCopia(id, cpid) {
  const l = lerCopias(id);
  const n = l.filter((x) => x.id !== cpid);
  if (n.length === l.length) return { erro: 'Cópia não encontrada.' };
  C.gravarAtomico(arqCopias(id), JSON.stringify(n), 0o640);
  return { ok: true };
}

module.exports = { tirarNaoQuer, dadosOk, rodadaEmDia, lerCopias, copiar, descartarCopia, ler, criar, alterar, novaRodada, refazerLista, marcar, devolverMesmoNumero, marcarSemWpp, MOTIVO_SEMWPP_MAO, apagar };
