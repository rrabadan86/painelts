'use strict';
/**
 * Laço do robô do WhatsApp: a cada ~30 s, por loja com o robô ligado e o WhatsApp conectado, manda UMA mensagem
 * (se a fila em src/zapfila.js disser que é hora), grava o resultado na campanha como o envio manual (por: 'robô'),
 * sorteia o próximo horário dentro do ritmo, conta as falhas seguidas e pausa sozinho no limite.
 * Também lê quem respondeu "parar" e tira a pessoa de todas as campanhas.
 * Nunca vai para o log: o texto das mensagens e o número completo (só os 4 últimos dígitos).
 */
const C = require('./config');
const CAMP = require('./campanhas');
const ZF = require('./zapfila');
const M = require('../public/js/msgwpp');

const POR = 'robô';
const CEL = require('./celulares');
const mascara = (cpf) => String(cpf).slice(0, 3) + '…' + String(cpf).slice(-2);
/** "não quer mensagens" vindo de uma resposta no WhatsApp: fica a origem, para a loja poder desfazer na ficha do cliente
 *  (uma frase curta como "vou sair agora" pode ser entendida errado) */
const naoQuer = (lojaId, cpf, agora) => ZF.mudarContato(lojaId, cpf, (c) => { if (!c.optout) Object.assign(c, { optout: true, optoutEm: new Date(agora).toISOString(), optoutPor: POR, optoutOrigem: ZF.ORIGEM_RESPOSTA }); });

/** respostas "parar", "sair"…: o número entra em "não quer mensagens" e o cliente dono dele também */
async function lerOptouts(lojaId, agora, zap, travou) {
  const e = ZF.lerEstado(lojaId);
  let desde = e.optoutsDesde || new Date(agora - 864e5).toISOString();
  // o WhatsApp foi religado e trouxe o que faltou: os "parar" desse tempo têm hora antiga — relê uma vez desde o começo (ZAP-PARAR-REG-01)
  const religou = travou && travou.voltouEm && travou.voltouEm !== e.optoutsTravou && Number.isFinite(Date.parse(travou.desde)) ? travou.voltouEm : null;
  if (religou && Date.parse(travou.desde) < Date.parse(desde)) desde = new Date(Date.parse(travou.desde)).toISOString();
  const r = await zap.optouts(lojaId, desde);
  const itens = (r && Array.isArray(r.itens) ? r.itens : []).filter((x) => x && ZF.NUMERO.test(String(x.de || '')));
  if (itens.length) {
    const naoquer = ZF.porChave(ZF.lerJson(lojaId, 'naoquer'));
    // o mesmo celular com e sem o 9º dígito é um número só (ZF.foneChave)
    const novos = [...new Map(itens.map((x) => [ZF.foneChave(x.de), { ...x, de: ZF.foneChave(x.de) }])).values()].filter((x) => !naoquer[x.de] && !ZF.pararAntigo(lojaId, x.de, x.em));
    if (novos.length) {
      // de quem é o número: pelo que o robô já enviou e pelas listas conferidas
      const enviados = ZF.porChave(ZF.lerJson(lojaId, 'enviados')), preparo = ZF.lerPreparo(lojaId);
      for (const x of novos) {
        const cpfs = new Set();
        if (enviados[x.de] && enviados[x.de].cpf) cpfs.add(enviados[x.de].cpf);
        for (const p of Object.values(preparo)) for (const [cpf, it] of Object.entries((p && p.itens) || {})) if (ZF.foneChave(it.para) === x.de) cpfs.add(cpf);
        // celular trocado pelo painel (vínculo da conversa): o número novo é do cliente mesmo antes de o robô mandar algo
        for (const [cpf, v] of Object.entries(CEL.ler(lojaId))) if (v && CEL.mesmoNumero(v.cel, x.de)) cpfs.add(cpf);
        naoquer[x.de] = { em: String(x.em || new Date(agora).toISOString()).slice(0, 30), cpfs: [...cpfs] };
        for (const cpf of cpfs) {
          naoQuer(lojaId, cpf, agora);
          // NAOQUER-03 (pedido do dono, 23/11/2026): sai na hora dos pendentes de todas as listas, como quando a equipe marca na ficha
          let saiu = [];
          try { saiu = CAMP.tirarNaoQuer(lojaId, cpf, POR, 'não quer mensagens (' + ZF.ORIGEM_RESPOSTA + ')'); } catch (e) { console.error('[zap] tirar das campanhas:', C.msgErro(e)); }
          C.auditar(POR, 'cliente não quer contato', lojaId, { loja: lojaId, cpf: mascara(cpf), origem: ZF.ORIGEM_RESPOSTA, campanhas: saiu.length || undefined });
        }
        if (!cpfs.size) C.auditar(POR, 'número pediu para não receber mensagens', lojaId, { loja: lojaId, fim: ZF.fim4(x.de) });
      }
      ZF.gravarJson(lojaId, 'naoquer', naoquer);
    }
  }
  ZF.mudarEstado(lojaId, (s) => { s.optoutsDesde = new Date(agora - 60e3).toISOString(); if (religou) s.optoutsTravou = religou; }); // um minuto de folga: repetido não faz mal
}

/** notificação no aparelho de quem cuida do robô (sem texto de mensagem nem número de cliente) */
function avisarAparelhos(lojaId, chave, texto) {
  try {
    const l = C.get().lojas.find((x) => x.id === lojaId);
    require('./push').avisarDepois({ tipo: 'zap', loja: lojaId, chave: `zap:${lojaId}:${chave}`, titulo: `Robô do WhatsApp · ${l ? l.nome : lojaId}`, texto, link: '/#campanhas' });
  } catch (e) { console.error('[zap] aviso no aparelho:', C.msgErro(e)); }
}
/** a conexão caiu com o robô ligado: marca para a tela e o Início avisarem (uma vez na auditoria) */
function marcarQueda(lojaId, estadoZap, agora) {
  const antes = ZF.lerEstado(lojaId).conexao;
  if (antes && antes.estado === estadoZap) return;
  ZF.mudarEstado(lojaId, (s) => { s.conexao = { estado: estadoZap, desde: new Date(agora).toISOString() }; });
  if (!antes) C.auditar(POR, 'robô do WhatsApp: a conexão caiu', lojaId, { loja: lojaId, situacao: estadoZap });
  if (!antes) avisarAparelhos(lojaId, `queda:${new Date(agora).toISOString()}`, 'A conexão com o WhatsApp da loja caiu. As campanhas do robô estão paradas até conectar de novo.');
}

/** anota no histórico do dia que o robô ligado ficou sem conexão (só quando muda: não grava a cada 30 s) */
function anotarQueda(lojaId, e0, agora) {
  if (e0.ligado && ZF.marcoMudou(e0, agora, 'desconectado')) ZF.mudarEstado(lojaId, (s) => ZF.anotarDia(s, agora, { motivo: 'desconectado' }));
}

/** o cliente sai da vez como "pode ter saído" (ZAP-INCERTO-01): nem o robô nem a equipe mandam de novo até a loja conferir */
function incerto(lojaId, id, agora) {
  const x = (ZF.lerEstado(lojaId).andamento || {})[id];
  if (!x || !ZF.marcarIncerto(lojaId, id, POR)) return;
  ZF.mudarEstado(lojaId, (s) => ZF.anotarDia(s, agora, { pulos: [M.categoriaPulo('x', ZF.MOTIVO_INCERTO)] }));
  C.auditar(POR, 'robô do WhatsApp: envio sem confirmação (pode ter saído)', lojaId, { loja: lojaId, cpf: mascara(x.cpf), campanha: x.nome });
}
/**
 * Envios sem resultado (o painel reiniciou ou o serviço não respondeu; ZAP-ANDAMENTO-01): pergunta pelo id, sem enviar nada.
 * O serviço antigo não sabe responder: ali o próprio envio repete o mesmo id (ele devolve o resultado guardado), e se o WhatsApp
 * religou depois do envio não há como saber. → o resultado do passo, ou null (nada para resolver)
 */
async function recuperar(lojaId, loja, st, agora, zap, rnd) {
  for (const [id, x] of Object.entries(ZF.lerEstado(lojaId).andamento || {})) {
    if (agora - Date.parse(x.em) > ZF.ANDAMENTO_MS) {
      if (x.incerta === false) ZF.mudarEstado(lojaId, (s) => ZF.fecharAndamento(s, id)); else incerto(lojaId, id, agora);
      continue;
    }
    if (x.resp) continue;
    if (!x.reg || st.registraEnvio !== true) { if (st.desde && Date.parse(st.desde) > Date.parse(x.em)) incerto(lojaId, id, agora); continue; }
    let r;
    try { r = await zap.resultado(lojaId, id); } catch (err) { console.error(`[zap] ${lojaId}: não li o resultado de um envio:`, err.message); return { motivo: 'sem_confirmacao' }; }
    if (r && r.situacao === 'nunca') { ZF.mudarEstado(lojaId, (s) => ZF.fecharAndamento(s, id)); continue; }
    if (!r || r.situacao !== 'pronto') return { motivo: 'sem_confirmacao' }; // ainda saindo
    const msg = { id, campanha: x.campanha, nome: x.nome, rodada: x.rodada, cliente: { cpf: x.cpf }, para: x.para, v: x.v == null ? null : x.v, ...(x.m ? { m: x.m } : {}) };
    return concluir(lojaId, loja, msg, r.res, agora, rnd, x);
  }
  return null;
}

/**
 * Um passo do laço para uma loja. → { enviou?, motivo?, pausou? } (para os testes e o log)
 * `zap` = cliente do serviço (src/zap.js; de mentira nos testes) · `rnd` = gerador do sorteio do ritmo
 */
async function passo(lojaId, agora = Date.now(), { zap = require('./zap'), rnd = Math.random } = {}) {
  if (!zap.ativo()) return { motivo: 'sem_servico' };
  const loja = C.get().lojas.find((l) => l.id === lojaId);
  if (!loja || !ZF.temEstado(lojaId)) return { motivo: 'desligado' };
  const e0 = ZF.lerEstado(lojaId);
  if (!e0.ligado && !e0.sessao) return { motivo: 'desligado' };
  let st;
  try { st = await zap.status(lojaId); } catch { if (e0.ligado && !e0.pausa) marcarQueda(lojaId, 'indisponivel', agora); anotarQueda(lojaId, e0, agora); return { motivo: 'desconectado' }; }
  if (!st || st.estado !== 'conectado') {
    // "iniciando" é passageiro (o serviço acabou de subir): só avisa quando caiu de fato ou pede QR/código de novo
    if (e0.ligado && !e0.pausa && st && st.estado !== 'iniciando') marcarQueda(lojaId, st.estado || 'caiu', agora);
    if (!st || st.estado !== 'iniciando') anotarQueda(lojaId, e0, agora);
    return { motivo: 'desconectado' };
  }
  if (e0.conexao) ZF.mudarEstado(lojaId, (s) => { s.conexao = null; });
  try { await lerOptouts(lojaId, agora, zap, st.travou); } catch (err) { console.error(`[zap] ${lojaId}: não li as respostas de saída:`, err.message); }
  const volta = await recuperar(lojaId, loja, st, agora, zap, rnd);
  if (volta) return volta;

  // a partir daqui nada assíncrono até o envio: decide com o estado de agora (um "Pausar" de segundos atrás vale)
  const d = ZF.proxima(lojaId, agora);
  for (const m of d.marcar) {
    if (m.incerto) { incerto(lojaId, m.incerto, agora); continue; }
    CAMP.marcar(lojaId, m.campanha, m.rodada, m.cpf, m.st, POR, m.motivo, null, m.dono);
    if (m.optout) { naoQuer(lojaId, m.cpf, agora); ZF.ligarNumeroAoCliente(lojaId, m.para, m.cpf); }
  }
  // histórico do dia (linha "Ontem" da faixa, ZAP-ONTEM-01): pulados por categoria e a situação quando muda
  const pulos = d.marcar.filter((m) => !m.incerto).map((m) => M.categoriaPulo(m.st, m.motivo));
  const situ = d.msg ? 'ativo' : d.motivo;
  if (pulos.length || ZF.marcoMudou(ZF.lerEstado(lojaId), agora, situ)) {
    ZF.mudarEstado(lojaId, (s) => ZF.anotarDia(s, agora, { motivo: situ, det: situ === 'pausado' && s.pausa ? s.pausa.motivo : null, pulos }));
  }
  if (!d.msg) return { motivo: d.motivo };
  const msg = d.msg;
  ZF.abrirAndamento(lojaId, msg, agora, st.registraEnvio === true); // antes de chamar o serviço (ZAP-ANDAMENTO-01)
  let r;
  try { r = await zap.enviar(lojaId, msg); } catch (err) { r = { ok: false, motivo: 'falha', erro: err.message, semResposta: true }; }
  return concluir(lojaId, loja, msg, r, agora, rnd);
}

/** grava o resultado de um envio na campanha, no contato e no estado. `rec` = o registro, quando o resultado foi recuperado depois */
function concluir(lojaId, loja, msg, r, agora, rnd, rec) {
  r = r || { ok: false };
  const cfg = ZF.cfgDe(loja);
  const dia = ZF.relogio(agora).dia;
  const proximoEm = new Date(ZF.sortear(cfg, agora, rnd)).toISOString();
  if (r && r.ok) {
    CAMP.marcar(lojaId, msg.campanha, msg.rodada, msg.cliente.cpf, 'e', POR, null, msg.v);
    try { require('./conversas').marcarRobo(lojaId, r.idMsg, msg.nome, agora); } catch { /* só a marca 🤖 na conversa */ }
    const quando = rec ? rec.em : new Date(agora).toISOString();
    ZF.mudarContato(lojaId, msg.cliente.cpf, (c) => M.anotarMotivo(Object.assign(c, { em: quando, por: POR, motivo: M.motivoCampanha(msg.nome) }), msg.m, quando)); // RESUMO-MOTIVO-01
    const env = ZF.porChave(ZF.lerJson(lojaId, 'enviados'));
    for (const k of Object.keys(env)) if (agora - Date.parse(env[k].em) > 120 * 864e5) delete env[k];
    env[ZF.foneChave(msg.para)] = { em: quando, cpf: msg.cliente.cpf };
    ZF.gravarJson(lojaId, 'enviados', env);
    ZF.mudarEstado(lojaId, (s) => { s.enviadosDia = (s.dia === dia ? s.enviadosDia || 0 : 0) + 1; s.dia = dia; s.falhas = 0; s.semWppSeguidos = 0; s.proximoEm = proximoEm; s.ultimo = { em: quando, ok: true }; ZF.fecharAndamento(s, msg.id); ZF.anotarDia(s, agora, { env: 1 }); });
    console.log(`[zap] ${lojaId}: mensagem enviada para ···${ZF.fim4(msg.para)} (campanha ${msg.campanha})`);
    return { enviou: true, msg };
  }
  const motivo = (r && r.motivo) || 'falha';
  if (motivo === 'sem_whatsapp') {
    // número sem WhatsApp: sai da fila com o motivo e o robô segue (não conta como falha nem no teto)
    CAMP.marcar(lojaId, msg.campanha, msg.rodada, msg.cliente.cpf, 'x', POR, 'sem WhatsApp');
    try { ZF.registrarSemWpp(lojaId, msg.para, msg.cliente.cpf, agora); } catch (e) { console.error('[zap] sem WhatsApp:', C.msgErro(e)); }
    // trava (decisão do dono): N clientes SEGUIDOS sem WhatsApp é sinal de que a conferência do número falhou —
    // o robô pausa sozinho em vez de marcar a lista inteira por engano
    let seguidos = 0, pausouSem = false;
    // não saiu mensagem: a próxima tentativa vem em 1 a 2 minutos, sem gastar o intervalo inteiro (ZAP-SEMWPP-RAPIDO-01)
    ZF.mudarEstado(lojaId, (s) => {
      s.proximoEm = new Date(ZF.sortearCurto(cfg, agora, rnd)).toISOString();
      ZF.fecharAndamento(s, msg.id);
      ZF.anotarDia(s, agora, { pulos: ['semwpp'] });
      s.semWppSeguidos = seguidos = (s.semWppSeguidos || 0) + 1;
      if (seguidos >= ZF.SEM_WPP_PAUSA && !s.pausa) {
        pausouSem = true;
        s.pausa = { auto: true, semWpp: true, em: new Date(agora).toISOString(), por: POR, motivo: `${seguidos} clientes seguidos sem WhatsApp — confira se a conferência do número está funcionando (abra um desses números no WhatsApp do celular)` };
      }
    });
    if (pausouSem) {
      C.auditar(POR, 'robô do WhatsApp pausou sozinho', lojaId, { loja: lojaId, semWhatsappSeguidos: seguidos, fim: ZF.fim4(msg.para) });
      avisarAparelhos(lojaId, `pausa-semwpp:${new Date(agora).toISOString()}`, `O robô pausou sozinho: ${seguidos} clientes seguidos apareceram como "sem WhatsApp". Confira se a conferência do número está funcionando antes de religar.`);
    }
    return { motivo: 'sem_whatsapp', pausou: pausouSem, msg };
  }
  if (motivo === 'desconectado') { ZF.mudarEstado(lojaId, (s) => ZF.fecharAndamento(s, msg.id)); marcarQueda(lojaId, 'caiu', agora); anotarQueda(lojaId, ZF.lerEstado(lojaId), agora); return { motivo: 'desconectado' }; }
  // ZAP-INCERTO-01: a falha depois de entregar ao WhatsApp pode ter saído → sai da vez. O serviço antigo não diz qual das duas foi:
  // o cliente vai para o fim da vez e, se falhar de novo, sai como incerto. Certeza de que não saiu (incerta: false): só vai para o fim.
  let pausou = false, falhas = 0, duvida = r.incerta === true;
  ZF.mudarEstado(lojaId, (s) => {
    const x = (s.andamento || {})[msg.id];
    const contada = rec && rec.contada; // a falta de resposta deste envio já contou
    if (x && r.semResposta) x.contada = true;
    else if (x) { if (x.resp && r.incerta == null) duvida = true; x.resp = true; if (r.incerta === false) x.incerta = false; }
    s.falhas = falhas = (s.falhas || 0) + (contada ? 0 : 1); s.proximoEm = proximoEm; s.ultimo = { em: new Date(agora).toISOString(), ok: false };
    if (s.falhas >= cfg.falhas && !s.pausa) { pausou = true; s.pausa = { auto: true, em: new Date(agora).toISOString(), por: POR, motivo: `${s.falhas} ${s.falhas === 1 ? 'falha' : 'falhas seguidas'} ao enviar` }; }
  });
  if (duvida) incerto(lojaId, msg.id, agora);
  console.error(`[zap] ${lojaId}: falha ao enviar para ···${ZF.fim4(msg.para)} (${falhas} seguidas)`);
  if (pausou) C.auditar(POR, 'robô do WhatsApp pausou sozinho', lojaId, { loja: lojaId, falhas });
  if (pausou) avisarAparelhos(lojaId, `pausa:${new Date(agora).toISOString()}`, `O robô pausou sozinho depois de ${falhas} ${falhas === 1 ? 'falha' : 'falhas seguidas'} ao enviar. Nada mais é enviado até alguém religar.`);
  return { motivo: 'falha', pausou, msg };
}

// ---------- o laço ----------
let rodando = false;
async function rodada(opcoes) {
  if (rodando) return; // trava contra sobreposição: um envio demora (o serviço simula "digitando")
  rodando = true;
  try {
    for (const l of C.get().lojas) { try { await passo(l.id, Date.now(), opcoes); } catch (e) { console.error(`[zap] ${l.id}:`, C.msgErro(e)); } }
  } finally { rodando = false; }
}
function iniciar() {
  if (!require('./zap').ativo()) return null; // sem ZAP_URL/ZAP_TOKEN nada roda (a tela explica)
  const t = setInterval(() => { rodada(); }, 30e3);
  t.unref();
  return t;
}

module.exports = { passo, rodada, iniciar, lerOptouts };
