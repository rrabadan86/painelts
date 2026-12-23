'use strict';
/**
 * Fila do robô do WhatsApp (campanhas com "Enviar pelo robô"): quem recebe a próxima mensagem, ou por que não há.
 * TODAS as travas ficam aqui, no servidor (decisão do dono — o número é o da loja e pode ser bloqueado):
 *   ligado/pausado · dias e horário · teto do número por dia · ritmo aleatório · limite por dia de cada campanha ·
 *   intervalo da loja entre mensagens ao mesmo cliente · "não quer mensagens" · número sem WhatsApp · trava de estoque.
 * `decidir` é conta pura (testada em tests/unit/zapfila.test.js); o resto só lê e grava os arquivos da loja:
 *   dados/<loja>/zap/estado.json   { ligado, pausa, proximoEm, falhas, dia, enviadosDia, optoutsDesde, conexao, sessao,
 *                                  andamento: { <id do envio>: … } (envios sem resultado certo; ver `abrirAndamento`) }
 *   dados/<loja>/zap/preparo.json  { <campanha>: { em, por, rodada, itens: { <cpf>: { para, v, espera? } } } }
 *   dados/<loja>/zap/naoquer.json  { <número>: { em, cpfs } } — quem respondeu "parar": não recebe pelo robô
 *   dados/<loja>/zap/naoquerficha.json  { <número>: { em, cpfs } } — o celular de quem a equipe marcou "não quer" na ficha:
 *     vale para qualquer cliente do mesmo celular (decisão do dono, 23/12/2026; ZAP-NAOQUER-FICHA-01)
 *                                  (até a loja marcar "Voltou a aceitar" na ficha do cliente)
 *   dados/<loja>/zap/enviados.json { <número>: { em, cpf } } — último envio do robô para cada número
 * O texto sai igual ao do envio manual: os valores dos {campos} de cada cliente são os mesmos que a tela usa
 * (calculados com os dados de vendas e do FIXE) e a montagem é a de public/js/msgwpp.js nos dois lados. Quem manda
 * esses valores (o `preparo`): o servidor sozinho, todo dia (src/zapauto.js, a conta da própria tela), e o navegador
 * de quem abre Campanhas.
 */
const fs = require('fs');
const path = require('path');
const C = require('./config');
const CAMP = require('./campanhas');
const M = require('../public/js/msgwpp');
const VIG = require('../public/js/vigencia'); // regras de horário com data de início (ESC-VIG-01)

// horario: 'loja' (padrão, decisão do dono) = envia no horário de funcionamento da loja, dia a dia; 'proprio' = das/as/dias abaixo
// esperaConversa (decisão do dono, 23/11/2026): dias sem mensagem do robô para quem está conversando com a loja (0 desliga)
// bloco (decisão do dono, 24/11/2026; ZAP-RODIZIO): quantas mensagens seguidas de cada campanha antes de passar a vez à próxima
const PADRAO = { horario: 'loja', min: 900, max: 1200, das: '09:00', as: '18:30', dias: [1, 2, 3, 4, 5, 6], teto: 30, falhas: 3, esperaConversa: 3, bloco: 5, atualizaSeg: 4 };
const ORIGEM_FICHA = 'mesmo celular de outro cliente que não quer mensagens'; // sai da fila sem marcar a ficha dele: quem manda é a do outro
const ORIGEM_RESPOSTA = 'respondeu parar pelo WhatsApp'; // fica no contato e na fila: a loja vê de onde veio e pode desfazer
const PREPARO_DIAS = 3; // os valores dos campos ({pontos}, {dias}…) envelhecem: depois disso a lista precisa ser conferida de novo
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const NUMERO = /^55\d{10,11}$/;
/**
 * Chave única do celular (pedido do dono): o mesmo número com e sem o 9º dígito é o mesmo cliente.
 * Ex.: 62981718205 = 6281718205 → '5562981718205'. Contas antigas do WhatsApp respondem sem o 9; o FIXE pode ter qualquer um.
 * Só celular (o número local de 8 dígitos começando com 6, 7, 8 ou 9) ganha o 9; fixo fica como está.
 */
function foneChave(n) {
  let d = String(n || '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  if (d.length === 12 && d.startsWith('55') && /[6-9]/.test(d[4])) d = d.slice(0, 4) + '9' + d.slice(4);
  return d;
}
/** o mesmo objeto, com as chaves de celular na forma única (junta o que estava guardado com e sem o 9) */
function porChave(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    const c = foneChave(k);
    if (!out[c]) { out[c] = v; continue; }
    // dois registros do mesmo número: fica o mais recente, e os clientes dos dois
    const a = out[c], b = v, ea = String((a && a.em) || a || ''), eb = String((b && b.em) || b || '');
    const novo = eb > ea ? b : a;
    const cpfs = [...new Set([...((a && a.cpfs) || []), ...((b && b.cpfs) || [])])];
    out[c] = novo && typeof novo === 'object' ? { ...novo, ...(cpfs.length || (novo.cpfs) ? { cpfs } : {}) } : novo;
  }
  return out;
}
/** o celular que a tela manda, em link ("https://wa.me/55…") ou só dígitos → a chave única, ou '' (ZAP-NUMERO-02) */
const numeroDe = (v) => { const k = foneChave(String(v || '').split('?')[0]); return NUMERO.test(k) ? k : ''; };
const CPF_OK = /^\d{11}(\d{3})?$/;
const hm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const limpo = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const fim4 = (n) => String(n || '').slice(-4);

// ---------- configuração da loja (lojas.json → zap) ----------
function cfgDe(loja) {
  const z = (loja && loja.zap) || {};
  const r = validarCfg({ ...PADRAO, ...z });
  return r.ok || { ...PADRAO };
}
function validarCfg(b) {
  b = b || {};
  const int = (v) => (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v.trim())) ? Number(v) : NaN);
  const min = int(b.min), max = int(b.max), teto = int(b.teto), falhas = int(b.falhas);
  if (!(Number.isInteger(min) && Number.isInteger(max) && min >= 60 && max <= 7200)) return { erro: 'Ritmo: de 60 a 7200 segundos entre uma mensagem e outra.' };
  if (min > max) return { erro: 'Ritmo: o primeiro número precisa ser menor ou igual ao segundo.' };
  const das = String(b.das || ''), as = String(b.as || '');
  if (!HORA.test(das) || !HORA.test(as)) return { erro: 'Horário de envio inválido (use HH:MM).' };
  if (hm(das) >= hm(as)) return { erro: 'Horário de envio: o início precisa ser antes do fim.' };
  const dias = Array.isArray(b.dias) ? [...new Set(b.dias.map((d) => int(d)))].sort() : null;
  if (!dias || !dias.length || dias.some((d) => !(Number.isInteger(d) && d >= 0 && d <= 6))) return { erro: 'Escolha pelo menos um dia da semana.' };
  if (!(Number.isInteger(teto) && teto >= 1 && teto <= 200)) return { erro: 'Máximo por dia: de 1 a 200 mensagens.' };
  if (!(Number.isInteger(falhas) && falhas >= 1 && falhas <= 10)) return { erro: 'Parar sozinho: de 1 a 10 falhas seguidas.' };
  const horario = b.horario == null ? 'loja' : b.horario;
  if (horario !== 'loja' && horario !== 'proprio') return { erro: 'Horário de envio: escolha "igual ao funcionamento da loja" ou "horário próprio".' };
  // configuração antiga sem o campo: o padrão (3 dias)
  const esperaConversa = b.esperaConversa == null || b.esperaConversa === '' ? PADRAO.esperaConversa : int(b.esperaConversa);
  if (!(Number.isInteger(esperaConversa) && esperaConversa >= 0 && esperaConversa <= 30)) return { erro: 'Em conversa com a loja: de 0 a 30 dias (0 desliga).' };
  const bloco = b.bloco == null || b.bloco === '' ? PADRAO.bloco : int(b.bloco);
  if (!(Number.isInteger(bloco) && bloco >= 1 && bloco <= 50)) return { erro: 'Rodízio entre campanhas: de 1 a 50 mensagens seguidas de cada campanha.' };
  // CONV-RAPIDO-01 (pedido do dono, 14/12/2026): de quantos em quantos segundos as Conversas se atualizam (busca no WhatsApp e tela)
  const atualizaSeg = b.atualizaSeg == null || b.atualizaSeg === '' ? PADRAO.atualizaSeg : int(b.atualizaSeg);
  if (!(Number.isInteger(atualizaSeg) && atualizaSeg >= 3 && atualizaSeg <= 60)) return { erro: 'Atualizar as Conversas: de 3 a 60 segundos.' };
  return { ok: { horario, min, max, das, as, dias, teto, falhas, esperaConversa, bloco, atualizaSeg } };
}

// ---------- arquivos ----------
const pasta = (id) => path.join(C.pastaLoja(id), 'zap');
const arq = (id, nome) => path.join(pasta(id), nome + '.json');
function lerJson(id, nome) { try { const j = JSON.parse(fs.readFileSync(arq(id, nome), 'utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { return {}; } }
function gravarJson(id, nome, j) { C.gravarAtomico(arq(id, nome), JSON.stringify(j), 0o640); }

const ESTADO0 = { ligado: false, pausa: null, proximoEm: null, falhas: 0, dia: null, enviadosDia: 0, optoutsDesde: null, conexao: null, sessao: false, andamento: null };
const lerEstado = (id) => ({ ...ESTADO0, ...lerJson(id, 'estado') });
const temEstado = (id) => fs.existsSync(arq(id, 'estado'));
/** lê, muda e grava de uma vez (nada assíncrono no meio: um "Pausar" durante um envio não se perde) */
function mudarEstado(id, fn) { const e = lerEstado(id); fn(e); gravarJson(id, 'estado', e); return e; }

const arqContatos = (id) => path.join(C.pastaLoja(id), 'contatos.json');
function lerContatos(id) { try { return JSON.parse(fs.readFileSync(arqContatos(id), 'utf8')) || {}; } catch { return {}; } }
/**
 * RESUMO-MOTIVO-01: os envios do Resumo diário de antes da regra (quem recebeu em 23/11 e de novo em 15/12) entram no contato
 * pelo histórico das listas (`m` de cada item enviado), uma vez por loja; quem já tem a marca mais nova fica como está.
 */
function motivosDoHistorico(id) {
  const marca = path.join(C.pastaLoja(id), 'zap', 'motivos-v1.json');
  if (fs.existsSync(marca)) return 0;
  const todos = lerContatos(id);
  let n = 0;
  for (const c of CAMP.ler(id)) {
    if (!M.ehResumo(c)) continue;
    for (const r of c.rodadas || []) for (const it of r.lista || []) {
      if (it.st !== 'e' || !it.m || !it.em || !it.cpf || !M.MOTIVOS_RESUMO.includes(it.m)) continue;
      const ct = todos[it.cpf] || (todos[it.cpf] = {});
      const f = M.familiaMotivo(it.m), ja = ct.mot && ct.mot[f];
      if (!ja || Date.parse(ja) < Date.parse(it.em)) { M.anotarMotivo(ct, it.m, it.em); n++; }
    }
  }
  if (n) C.gravarAtomico(arqContatos(id), JSON.stringify(todos), 0o640);
  fs.mkdirSync(path.dirname(marca), { recursive: true });
  fs.writeFileSync(marca, JSON.stringify({ em: new Date().toISOString(), n }));
  return n;
}

function mudarContato(id, cpf, fn) {
  const todos = lerContatos(id);
  const c = todos[cpf] || {};
  fn(c);
  todos[cpf] = c;
  C.gravarAtomico(arqContatos(id), JSON.stringify(todos), 0o640);
}

const lerPreparo = (id) => lerJson(id, 'preparo');
/** os valores dos campos e o número de cada cliente pendente: do servidor (src/zapauto.js) ou do navegador de quem tem a tela Clientes */
function gravarPreparo(id, campId, itens, por, agora = Date.now()) {
  const c = CAMP.ler(id).find((x) => x.id === campId);
  const rod = c && c.rodadas && c.rodadas[0];
  if (!rod) return { erro: 'Campanha não encontrada.' };
  if (!Array.isArray(itens) || itens.length > 5000) return { erro: 'Lista inválida.' };
  const pend = new Set(rod.lista.filter((x) => x.st === 'p').map((x) => x.cpf));
  const out = {};
  for (const x of itens) {
    const cpf = String((x && x.cpf) || '');
    if (!CPF_OK.test(cpf) || !pend.has(cpf)) continue;
    const v = {};
    for (const k of M.CAMPOS) if (k !== 'saudacao' && x.v && typeof x.v[k] === 'string') v[k] = limpo(x.v[k], 80);
    const para = NUMERO.test(String(x.para || '')) ? String(x.para) : null;
    out[cpf] = { para, v, ...(x.espera ? { espera: limpo(x.espera, 80) } : {}) };
  }
  const todos = lerPreparo(id);
  const vivas = new Set(CAMP.ler(id).map((x) => x.id));
  for (const k of Object.keys(todos)) if (!vivas.has(k)) delete todos[k]; // campanha apagada: os dados vão junto
  todos[campId] = { em: new Date(agora).toISOString(), por, rodada: rod.id, itens: out };
  gravarJson(id, 'preparo', todos);
  return { ok: { clientes: Object.keys(out).length } };
}
/** mensagem ou critérios mudaram: o que foi conferido antes não vale mais */
function limparPreparo(id, campId) {
  const todos = lerPreparo(id);
  if (!todos[campId]) return;
  delete todos[campId];
  gravarJson(id, 'preparo', todos);
}

// ---------- relógio de Brasília ----------
const FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const SEM = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
function relogio(agora) {
  const p = {};
  for (const x of FMT.formatToParts(new Date(agora))) p[x.type] = x.value;
  return { dia: C.diaSP(agora), sem: SEM[p.weekday], hora: +p.hour, min: +p.hour * 60 + +p.minute };
}
/**
 * Janela de envio de um dia (decisão do dono: "igual ao funcionamento da loja, cada dia da semana um horário").
 * → { das, as, origem: 'loja'|'feriado'|'proprio' } ou null (não envia nesse dia). iso = 'AAAA-MM-DD' (Brasília); sem = 0 (dom)…6 (sáb).
 * horario 'loja' com o funcionamento cadastrado: horário especial da data (feriado: fechado → null) primeiro, depois o do dia da
 * semana (fechado → null), de 30 minutos antes de abrir (MARGEM_ABRE_MIN) até 30 minutos antes de fechar (MARGEM_FECHA_MIN). Sem funcionamento cadastrado (ou horario 'proprio'): das/as/dias.
 */
const DIAS_OP = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
/** número conferido "sem WhatsApp" fica fora das campanhas do robô por este tempo (pedido do dono, 27/11/2026; ZAP-SEMWPP-MEM-01) */
const SEM_WPP_DIAS = 180;
const SEM_WPP_PAUSA = 5; // decisão do dono: 5 clientes seguidos "sem WhatsApp" pausam o robô (a conferência do número pode ter falhado)
const MARGEM_FECHA_MIN = 30; // decisão do dono: pelo horário da loja, o robô para 30 minutos antes de fechar
const MARGEM_ABRE_MIN = 30; // decisão do dono (23/11/2026): e começa 30 minutos antes de abrir
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** janela de envio pelo horário da loja: de 30 min antes de abrir até 30 min antes de fechar → { das, as } ou null */
const janelaLoja = (abre, fecha) => {
  const ini = Math.max(0, hm(abre) - MARGEM_ABRE_MIN), fim = hm(fecha) - MARGEM_FECHA_MIN;
  if (fim <= hm(abre)) return null; // não sobra tempo de envio nesse dia (conta pelo horário aberto, não pela margem da manhã)
  return { das: hhmm(ini), as: hhmm(fim) };
};
function temFuncionamento(loja) {
  const f = loja && loja.operacao && loja.operacao.funcionamento;
  return !!(f && DIAS_OP.every((d) => f[d] && typeof f[d] === 'object' && (f[d].fechado === true || (HORA.test(f[d].abre || '') && HORA.test(f[d].fecha || '')))));
}
/** a conta de feriados é a da tela (public/js/feriados.js), a mesma da meta e da escala: nunca uma lista daqui */
const FERIADOS = () => require('./indicadores').feriados();
const diaQueNaoAbre = (iso) => (FERIADOS().DIAS_FECHADOS || []).includes(String(iso).slice(5, 10));
/** horário do padrão de feriados, quando o dia é feriado (nacional ou da loja) e ele difere do dia da semana; senão null */
function padraoFeriado(loja, iso) {
  const F = FERIADOS();
  if (!F.feriadosDoMes || !F.feriadosDoMes(loja, iso.slice(0, 7)).some((x) => x.data === iso)) return null;
  const h = F.horarioFeriado(loja, iso);
  return h && h.origem === 'feriados' ? h : null;
}
function janelaDoDia(loja, cfg, iso, sem) {
  cfg = cfg || PADRAO;
  if (iso) loja = VIG.cfgDoDia(loja, iso); // o horário que vale no mês do dia (ESC-VIG-01)
  // 25/12, 01/01 e 01/05 a loja não abre (FER-FECHA-01): o robô não envia, nem no horário próprio; só o horário definido para a data muda (ZAP-FERIADO-01)
  const esp = iso && loja && loja.feriadosHorario && loja.feriadosHorario[iso];
  if (iso && diaQueNaoAbre(iso) && !(esp && typeof esp === 'object' && !esp.fechado)) return null;
  if (cfg.horario !== 'proprio' && temFuncionamento(loja)) {
    if (esp && typeof esp === 'object') {
      if (esp.fechado) return null;
      if (HORA.test(esp.abre || '') && HORA.test(esp.fecha || '') && esp.abre < esp.fecha) { const j = janelaLoja(esp.abre, esp.fecha); return j ? { ...j, origem: 'feriado' } : null; }
    }
    const f = loja.operacao.funcionamento[DIAS_OP[sem]];
    if (f.fechado) return null;
    const pad = iso ? padraoFeriado(loja, iso) : null; // feriado sem horário da data: vale o padrão de feriados da loja, como na escala
    if (pad) {
      if (pad.fechado) return null;
      if (HORA.test(pad.abre || '') && HORA.test(pad.fecha || '') && pad.abre < pad.fecha) { const j = janelaLoja(pad.abre, pad.fecha); return j ? { ...j, origem: 'feriado' } : null; }
    }
    if (!(f.abre < f.fecha)) return null;
    const j = janelaLoja(f.abre, f.fecha);
    return j ? { ...j, origem: 'loja' } : null;
  }
  return cfg.dias.includes(sem) ? { das: cfg.das, as: cfg.as, origem: 'proprio' } : null;
}
/** os próximos N dias de envio da loja (a tela usa para "volta segunda às 09:00" e o término estimado) */
function agenda(loja, cfg, agora = Date.now(), n = 21) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const r = relogio(agora + k * 864e5);
    const j = janelaDoDia(loja, cfg, r.dia, r.sem);
    out.push(j ? { dia: r.dia, sem: r.sem, das: j.das, as: j.as } : null);
  }
  return out;
}
/** mensagens que o robô já mandou hoje pelo número da loja (todas as campanhas) */
const enviadosHoje = (estado, agora) => (estado.dia === relogio(agora).dia ? estado.enviadosDia || 0 : 0);

// ---------- a decisão (conta pura) ----------
const MOTIVOS = {
  sem_servico: 'O robô do WhatsApp não está instalado neste servidor.',
  desconectado: 'O WhatsApp da loja não está conectado.',
  desligado: 'O robô está desligado.',
  pausado: 'O robô está pausado.',
  fora_dia: 'Hoje não é dia de envio.',
  loja_fechada: 'Hoje a loja está fechada: o robô envia no horário de funcionamento da loja.',
  fora_janela: 'Fora do horário de envio.',
  teto: 'O máximo de mensagens de hoje foi atingido. Continua no próximo dia de envio.',
  ritmo: 'Esperando o intervalo entre uma mensagem e outra.',
  sem_campanha: 'Nenhuma campanha está marcada para enviar pelo robô.',
  conferir_lista: 'A lista precisa ser conferida: o painel não conseguiu conferir sozinho. Abra a tela Campanhas (ela confere ao abrir).',
  limite_campanha: 'As campanhas chegaram ao limite de hoje. Continua amanhã.',
  esperando_estoque: 'Só faltam clientes esperando estoque do produto oferecido (no chá a granel, pelo menos 100 g).',
  sem_pendentes: 'Todas as mensagens das campanhas do robô já foram enviadas.',
  fora_periodo: 'As campanhas do robô estão fora do período (data de início ou de término).',
  sem_confirmacao: 'Só faltam clientes com uma mensagem do robô ainda sem confirmação: o painel espera o resultado para não mandar em dobro.',
  em_conversa: 'Só faltam clientes que estão conversando com a loja: a mensagem do robô espera a conversa parar.',
};
/**
 * Trava "em conversa" (decisão do dono, 23/11/2026: "a cliente começou a conversar e no mesmo dia o robô mandou a campanha"):
 * o robô não manda para um número que teve mensagem na conversa (do cliente ou da loja escrita por gente; as do robô não contam)
 * nos últimos `cfg.esperaConversa` dias. O cliente continua pendente: volta sozinho quando a conversa ficar parada esse tempo.
 * conversas = { <foneChave>: ISO da última mensagem que não é do robô } (src/conversas.js → ultimaConversa).
 * → ISO de quando pode sair (a conversa está segurando) ou null.
 */
function adiadoAte(cfg, conversas, para, agora) {
  const dias = cfg && cfg.esperaConversa != null ? cfg.esperaConversa : PADRAO.esperaConversa;
  if (!(dias > 0) || !para || !conversas) return null;
  const ult = conversas[foneChave(para)];
  const t = ult ? Date.parse(ult) : NaN;
  if (!Number.isFinite(t) || agora - t >= dias * 864e5) return null;
  return new Date(t + dias * 864e5).toISOString();
}
const ordem = (a, b) => String(a.criadaEm || '').localeCompare(String(b.criadaEm || '')) || String(a.id).localeCompare(String(b.id));
/** campanhas que o robô envia: ligadas para o robô e não pausadas, da mais antiga para a mais nova (ordem estável) */
const campanhasDoRobo = (campanhas) => (campanhas || []).filter((c) => c.robo === true && c.ativa !== false && c.rodadas && c.rodadas[0]).sort(ordem);
/**
 * Rodízio entre as campanhas do robô (decisão do dono, 24/11/2026; ZAP-RODIZIO): `bloco` mensagens seguidas de uma campanha,
 * depois a vez passa à próxima (na ordem de `campanhasDoRobo`), em ciclo. Sem estado guardado: a vez sai dos últimos envios
 * do próprio robô (st 'e', por 'robô') nas listas das campanhas. Campanha sem ninguém para enviar agora só perde a vez
 * (`decidir` segue para a próxima da ordem). → { vez: id da campanha da vez | null, seguidas: envios seguidos dela }
 */
function vezDoRodizio(robos, bloco) {
  const envios = [];
  for (const c of robos) for (const r of c.rodadas) for (const x of r.lista) if (x.st === 'e' && x.por === 'robô' && x.em) envios.push([x.em, c.id]);
  if (!envios.length || !robos.length) return { vez: robos.length ? robos[0].id : null, seguidas: 0 };
  envios.sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
  const ultima = envios[0][1];
  let seguidas = 0;
  while (seguidas < envios.length && envios[seguidas][1] === ultima) seguidas++;
  const i = robos.findIndex((c) => c.id === ultima);
  if (i < 0) return { vez: robos[0].id, seguidas: 0 };
  if (seguidas < bloco) return { vez: ultima, seguidas };
  return { vez: robos[(i + 1) % robos.length].id, seguidas: 0 };
}
/** as campanhas na ordem em que o robô tenta agora: a da vez primeiro, depois as seguintes em ciclo */
function ordemDoRodizio(robos, bloco) {
  const { vez } = vezDoRodizio(robos, bloco);
  const i = Math.max(0, robos.findIndex((c) => c.id === vez));
  return [...robos.slice(i), ...robos.slice(0, i)];
}
/** envios de hoje da campanha (todas as listas, manuais e do robô): é o mesmo limite da fila manual */
const enviadosCampanhaHoje = (c, dia) => c.rodadas.reduce((n, r) => n + r.lista.filter((x) => x.st === 'e' && x.em && C.diaSP(x.em) === dia).length, 0);

/**
 * → { marcar: [{ campanha, rodada, cpf, st, motivo, optout? }], msg?: { id, campanha, nome, rodada, cliente, para, texto, v }, motivo? }
 * `marcar` são os clientes que saem da fila sem receber (pediu para não receber, recebeu há pouco, sem celular válido).
 */
function decidir({ cfg, estado, campanhas, contatos, preparo, naoquer, naoquerFicha, enviados, semwpp, intervalo, agora, janela, horarioLoja, conversas }) {
  const marcar = [];
  const fim = (motivo) => ({ marcar, motivo });
  if (!estado.ligado) return fim('desligado');
  if (estado.pausa) return fim('pausado');
  const r = relogio(agora);
  // janela de hoje (quem chama calcula pelo horário da loja: janelaDoDia); sem ela, das/as/dias da configuração
  const jan = janela !== undefined ? janela : (cfg.dias.includes(r.sem) ? { das: cfg.das, as: cfg.as } : null);
  if (!jan) return fim(horarioLoja ? 'loja_fechada' : 'fora_dia');
  if (r.min < hm(jan.das) || r.min >= hm(jan.as)) return fim('fora_janela');
  if (enviadosHoje(estado, agora) >= cfg.teto) return fim('teto');
  if (estado.proximoEm && agora < Date.parse(estado.proximoEm)) return fim('ritmo');
  const todasRobo = campanhasDoRobo(campanhas);
  if (!todasRobo.length) return fim('sem_campanha');
  const robos = todasRobo.filter((c) => !M.foraDoPeriodo(c, r.dia)); // só as campanhas dentro do período (início e término)
  if (!robos.length) return fim('fora_periodo');
  contatos = contatos || {}; preparo = preparo || {}; naoquer = porChave(naoquer); naoquerFicha = porChave(naoquerFicha); enviados = porChave(enviados); semwpp = porChave(semwpp);
  let conferir = false, limite = false, estoque = false, emConversa = false, aberto = false, depois = null;
  const andamento = estado.andamento || {}, emAberto = Object.entries(andamento).filter(([, x]) => x.incerta !== false);
  for (const c of ordemDoRodizio(robos, cfg.bloco || PADRAO.bloco)) {
    const rod = c.rodadas[0];
    if (!rod.lista.some((x) => x.st === 'p')) continue;
    const limiteDia = c.limiteDia != null ? c.limiteDia : 20;
    if (limiteDia > 0 && enviadosCampanhaHoje(c, r.dia) >= limiteDia) { limite = true; continue; }
    const prep = preparo[c.id];
    const prepOk = prep && prep.rodada === rod.id && prep.itens && agora - Date.parse(prep.em) < PREPARO_DIAS * 864e5;
    const dias = M.prazoCampanha(c, intervalo), minha = M.motivoCampanha(c.nome);
    const sai = (it, st, motivo, extra) => marcar.push({ campanha: c.id, rodada: rod.id, cpf: it.cpf, st, motivo, ...extra });
    for (const it of rod.lista) {
      if (it.st !== 'p') continue;
      const b = M.bloqueio(it, contatos[it.cpf], { intervalo, dias, minha, agora });
      if (b) { sai(it, 'x', M.textoBloqueio(b)); continue; }
      if (!prepOk) { conferir = true; break; }
      const id = `${c.id}-${rod.id}-${it.cpf}${it.tent ? '-v' + it.tent : ''}`, meu = andamento[id]; // -vN: a loja devolveu à fila (ZAP-SEMWPP-VOLTA-01)
      const p = prep.itens[it.cpf];
      if (!p) { conferir = true; continue; } // entrou na lista depois da última conferência: espera a próxima
      if (p.para && naoquer[foneChave(p.para)]) { sai(it, 'o', ORIGEM_RESPOSTA, { optout: true, para: p.para }); continue; }
      if (p.para && naoquerFicha[foneChave(p.para)]) { sai(it, 'o', ORIGEM_FICHA, { dono: naoquerFicha[foneChave(p.para)].cpfs }); continue; }
      if (p.espera) { estoque = true; continue; } // a mensagem ofereceria produto sem estoque: continua na lista
      if (!NUMERO.test(p.para || '')) { sai(it, 'x', 'sem celular válido'); continue; }
      // já conferido sem WhatsApp (em outra campanha ou rodada): sai sem tentar de novo e sem contar para a pausa
      const sw = semwpp[foneChave(p.para)];
      if (sw && agora - Date.parse(sw.em) < SEM_WPP_DIAS * 864e5) { sai(it, 'x', `sem WhatsApp (conferido em ${C.diaSP(sw.em).slice(8, 10)}/${C.diaSP(sw.em).slice(5, 7)})`); continue; }
      const ja = enviados[foneChave(p.para)];
      if (ja && ja.cpf !== it.cpf && agora - Date.parse(ja.em) < intervalo * 864e5) { sai(it, 'x', 'mesmo celular de outro cliente que já recebeu'); continue; }
      // outra mensagem do robô para este cliente (ou este número) ainda sem confirmação: espera (ZAP-ANDAMENTO-01)
      if (emAberto.some(([k, x]) => k !== id && (x.cpf === it.cpf || (p.para && foneChave(x.para) === foneChave(p.para))))) { aberto = true; continue; }
      const adiado = adiadoAte(cfg, conversas, p.para, agora);
      // sem confirmação e a conversa andou desde então (pode ser a própria mensagem): não repete
      if (adiado && meu && meu.incerta !== false) { sai(it, 'x', MOTIVO_INCERTO, { incerto: id }); continue; }
      if (adiado) { emConversa = true; continue; } // conversando com a loja: fica pendente, o robô passa ao próximo
      const textos = M.textosDe(c, it); // Resumo diário: o texto do motivo do cliente
      const k = M.variacaoDaVez(rod.lista, textos.length);
      const texto = M.montar(textos[k], { ...p.v, saudacao: M.saudacao(r.hora) }, M.extras(c)).trim();
      if (!texto) { sai(it, 'x', 'mensagem vazia'); continue; }
      const msg = { id, campanha: c.id, nome: c.nome, rodada: rod.id, cliente: { cpf: it.cpf, nome: it.nome || '' }, para: p.para, texto, v: textos.length > 1 ? k : null, ...(it.m ? { m: it.m } : {}) };
      if (meu && meu.resp) { depois = depois || msg; continue; } // já falhou uma vez: vai para o fim da vez, não trava os outros (ZAP-INCERTO-01)
      return { marcar, msg };
    }
  }
  if (depois) return { marcar, msg: depois };
  return fim(conferir ? 'conferir_lista' : limite ? 'limite_campanha' : estoque ? 'esperando_estoque' : emConversa ? 'em_conversa' : aberto ? 'sem_confirmacao' : 'sem_pendentes');
}

/**
 * Quem a trava "em conversa" está segurando agora (para a faixa do robô e o chip da conversa): pendentes das campanhas do robô
 * dentro do período, com a lista conferida, cujo número conversou com a loja há menos de `esperaConversa` dias.
 * → [{ campanha, nome, cpf, para, aPartir }] (conta pura)
 */
function adiadosConversa({ cfg, campanhas, preparo, conversas, agora }) {
  const out = [];
  if (!(cfg && cfg.esperaConversa > 0)) return out;
  const dia = relogio(agora).dia;
  for (const c of campanhasDoRobo(campanhas).filter((x) => !M.foraDoPeriodo(x, dia))) {
    const rod = c.rodadas[0], prep = (preparo || {})[c.id];
    if (!prep || prep.rodada !== rod.id || !prep.itens) continue;
    for (const it of rod.lista) {
      if (it.st !== 'p') continue;
      const p = prep.itens[it.cpf];
      const ate = p && p.para && adiadoAte(cfg, conversas, p.para, agora);
      if (ate) out.push({ campanha: c.id, nome: c.nome, cpf: it.cpf, para: p.para, aPartir: ate });
    }
  }
  return out;
}
/** as últimas mensagens das conversas da loja (cliente ou loja, menos o robô), por número — vazio se der erro */
function conversasDe(lojaId, agora = Date.now()) { try { return require('./conversas').ultimaConversa(lojaId, agora); } catch { return {}; } }

/** guarda o número conferido sem WhatsApp (só a chave do número, a data e o CPF) */
function registrarSemWpp(lojaId, para, cpf, agora = Date.now()) {
  const m = porChave(lerJson(lojaId, 'semwpp'));
  for (const k of Object.keys(m)) if (agora - Date.parse(m[k].em) > SEM_WPP_DIAS * 864e5) delete m[k];
  m[foneChave(para)] = { em: new Date(agora).toISOString(), cpf: String(cpf || '') };
  gravarJson(lojaId, 'semwpp', m);
}
/** "Voltar para a fila" (a loja conferiu que o número tem WhatsApp): esquece a marca desse cliente → quantas tirou */
function esquecerSemWpp(lojaId, cpf) {
  const m = porChave(lerJson(lojaId, 'semwpp'));
  let n = 0;
  for (const k of Object.keys(m)) if (m[k].cpf && m[k].cpf === String(cpf)) { delete m[k]; n++; }
  if (n) gravarJson(lojaId, 'semwpp', m);
  return n;
}

/**
 * Envio em andamento (ZAP-ANDAMENTO-01, ZAP-INCERTO-01): gravado ANTES de chamar o serviço e tirado quando o resultado é certo.
 * Se o painel reiniciar ou o serviço não responder, o próximo passo pergunta pelo mesmo id em vez de mandar de novo; sem resposta
 * certa, o cliente sai da vez como "pode ter saído". Na dúvida, não envia.
 *   estado.andamento[<id do envio>] = { campanha, rodada, cpf, para, nome, em, v?, m?, reg?, resp?, incerta?, contada? }
 *   reg = o serviço guarda o envio e responde pelo id · resp = respondeu falha · incerta: false = certeza de que não saiu
 */
const MOTIVO_INCERTO = 'pode ter saído: confira na conversa';
const ANDAMENTO_MS = 20 * 3600e3; // o serviço lembra do id por 24 h: antes disso o que não teve resposta vira incerto
function abrirAndamento(lojaId, msg, agora, reg) {
  mudarEstado(lojaId, (s) => {
    const a = s.andamento || (s.andamento = {}), ja = a[msg.id];
    if (ja && ja.incerta !== false) return; // nova tentativa do mesmo id: vale a hora da primeira
    a[msg.id] = { campanha: msg.campanha, rodada: msg.rodada, cpf: msg.cliente.cpf, para: foneChave(msg.para), nome: msg.nome, em: new Date(agora).toISOString(), ...(msg.v != null ? { v: msg.v } : {}), ...(msg.m ? { m: msg.m } : {}), ...(reg ? { reg: true } : {}) };
  });
}
/** tira o envio do estado `s` (dentro de mudarEstado) */
function fecharAndamento(s, id) { if (s.andamento) { delete s.andamento[id]; if (!Object.keys(s.andamento).length) s.andamento = null; } }
/**
 * Não dá para saber se saiu: o cliente sai da fila com o motivo e conta como contatado (nem o robô nem a equipe mandam de novo
 * dentro do intervalo). Só a loja desfaz, em "Voltar para a fila" (`esquecerIncerto`). → true se marcou
 */
function marcarIncerto(lojaId, id, por) {
  const x = (lerEstado(lojaId).andamento || {})[id];
  if (!x) return false;
  const c = CAMP.ler(lojaId).find((y) => y.id === x.campanha), r = c && c.rodadas.find((y) => y.id === x.rodada), it = r && r.lista.find((y) => y.cpf === x.cpf);
  const saiu = it && it.st === 'e'; // o resultado já tinha sido gravado (o painel caiu logo depois)
  if (!saiu) {
    if (it && it.st === 'p') CAMP.marcar(lojaId, x.campanha, x.rodada, x.cpf, 'x', por, MOTIVO_INCERTO);
    mudarContato(lojaId, x.cpf, (ct) => {
      if (ct.em && Date.parse(ct.em) >= Date.parse(x.em)) return;
      const antes = ct.em ? { em: ct.em, por: ct.por, motivo: ct.motivo } : {};
      if (ct.mot) antes.mot = ct.mot;
      delete ct.desfazer;
      M.anotarMotivo(Object.assign(ct, { em: x.em, por, motivo: M.motivoCampanha(x.nome), incerto: { em: x.em, antes } }), x.m, x.em);
    });
    const env = porChave(lerJson(lojaId, 'enviados')), ja = env[x.para];
    if (!ja || Date.parse(ja.em) < Date.parse(x.em)) { env[x.para] = { em: x.em, cpf: x.cpf, incerto: true, ...(ja ? { antes: ja } : {}) }; gravarJson(lojaId, 'enviados', env); }
  }
  mudarEstado(lojaId, (s) => fecharAndamento(s, id));
  return !saiu;
}
/** "Voltar para a fila": a loja conferiu na conversa que não saiu → a marca do envio incerto se desfaz */
function esquecerIncerto(lojaId, cpf) {
  const ct = lerContatos(lojaId)[cpf];
  if (ct && ct.incerto) mudarContato(lojaId, cpf, (c) => {
    const { em, antes } = c.incerto;
    delete c.incerto;
    if (c.em !== em) return; // recebeu outra mensagem depois
    delete c.em; delete c.por; delete c.motivo; delete c.mot;
    Object.assign(c, antes);
  });
  const env = porChave(lerJson(lojaId, 'enviados'));
  let n = 0;
  for (const k of Object.keys(env)) if (env[k].incerto && env[k].cpf === String(cpf)) { if (env[k].antes) env[k] = env[k].antes; else delete env[k]; n++; }
  if (n) gravarJson(lojaId, 'enviados', env);
}

/** o celular do cliente mudou (vínculo da conversa): o que foi conferido com o número ou o nome antigo não vale; ele espera a próxima conferência */
function tirarDoPreparo(lojaId, cpfs, numero) {
  const todos = lerPreparo(lojaId), k = numero ? foneChave(numero) : null;
  let n = 0;
  for (const p of Object.values(todos)) for (const [cpf, it] of Object.entries((p && p.itens) || {})) if (cpfs.includes(cpf) || (k && it.para && foneChave(it.para) === k)) { delete p.itens[cpf]; n++; }
  if (n) gravarJson(lojaId, 'preparo', todos);
  return n;
}

/** lê os dados da loja e decide: a próxima mensagem, ou o motivo de não haver */
function proxima(lojaId, agora = Date.now()) {
  const loja = C.get().lojas.find((l) => l.id === lojaId);
  if (!loja) return { marcar: [], motivo: 'desligado' };
  const cfg = cfgDe(loja), r = relogio(agora);
  return decidir({
    janela: janelaDoDia(loja, cfg, r.dia, r.sem), horarioLoja: cfg.horario !== 'proprio' && temFuncionamento(VIG.cfgDoDia(loja, r.dia)),
    cfg, estado: lerEstado(lojaId), campanhas: CAMP.ler(lojaId), contatos: lerContatos(lojaId), preparo: lerPreparo(lojaId),
    naoquer: lerJson(lojaId, 'naoquer'), naoquerFicha: lerJson(lojaId, 'naoquerficha'), enviados: lerJson(lojaId, 'enviados'), semwpp: lerJson(lojaId, 'semwpp'), intervalo: loja.wppIntervalo || 21, agora,
    conversas: cfg.esperaConversa > 0 ? conversasDe(lojaId, agora) : {},
  });
}

/** os adiados por conversa da loja (lê os arquivos) — só com o robô ligado e não pausado */
function adiadosDaLoja(lojaId, agora = Date.now()) {
  const loja = C.get().lojas.find((l) => l.id === lojaId);
  if (!loja || !temEstado(lojaId)) return [];
  const e = lerEstado(lojaId), cfg = cfgDe(loja);
  if (!e.ligado || e.pausa || !(cfg.esperaConversa > 0)) return [];
  return adiadosConversa({ cfg, campanhas: CAMP.ler(lojaId), preparo: lerPreparo(lojaId), conversas: conversasDe(lojaId, agora), agora });
}
/** a conversa aberta (Clientes → Conversas) tem mensagem do robô adiada por causa dela? → { campanha, aPartir } ou null */
function adiadaDaConversa(lojaId, chave, agora = Date.now()) {
  if (!/^\d{10,15}$/.test(String(chave || ''))) return null;
  const k = foneChave(chave);
  const x = adiadosDaLoja(lojaId, agora).filter((a) => foneChave(a.para) === k).sort((a, b) => a.aPartir.localeCompare(b.aPartir))[0];
  return x ? { campanha: x.nome, aPartir: x.aPartir } : null;
}

/** o número que respondeu "parar" era deste cliente (descoberto quando ele chegou na fila) */
function ligarNumeroAoCliente(id, para, cpf) {
  const n = porChave(lerJson(id, 'naoquer')), k = foneChave(para);
  if (!n[k]) return;
  const e = typeof n[k] === 'object' ? n[k] : { em: String(n[k]), cpfs: [] };
  if (!Array.isArray(e.cpfs)) e.cpfs = [];
  if (!e.cpfs.includes(cpf)) e.cpfs.push(cpf);
  n[k] = e;
  gravarJson(id, 'naoquer', n);
}
/** a loja desfez na ficha do cliente ("Voltou a aceitar"): o número dele sai da lista de quem respondeu "parar" */
const VOLTOU_DIAS = 180;
function voltouAAceitar(id, cpf, agora = Date.now()) {
  const n = porChave(lerJson(id, 'naoquer'));
  const dele = new Set(Object.values(lerPreparo(id)).map((p) => p && p.itens && p.itens[cpf] && p.itens[cpf].para).filter(Boolean).map(foneChave));
  let mudou = false;
  // quando voltou, por número: se o WhatsApp religar e trouxer de novo o "parar" antigo, ele não vale mais (ZAP-VOLTOU-02)
  const voltou = porChave(lerJson(id, 'voltou')), em = new Date(agora).toISOString();
  for (const [num, x] of Object.entries(voltou)) if (!(agora - Date.parse(x) < VOLTOU_DIAS * 864e5)) delete voltou[num];
  for (const num of dele) voltou[num] = em;
  for (const [num, e] of Object.entries(n)) if (dele.has(num) || (e && Array.isArray(e.cpfs) && e.cpfs.includes(cpf))) { delete n[num]; voltou[num] = em; mudou = true; }
  if (mudou) gravarJson(id, 'naoquer', n);
  if (Object.keys(voltou).length) gravarJson(id, 'voltou', voltou);
  tirarDaFicha(id, cpf);
  // quem saiu das campanhas só por usar o mesmo celular volta para a fila (ZAP-VOLTOU-01)
  const contatos = lerContatos(id);
  return CAMP.devolverMesmoNumero(id, cpf, ORIGEM_FICHA, (x) => !!(contatos[x] && contatos[x].optout));
}
/** este "parar" é de antes de a loja marcar "Voltou a aceitar"? (reenviado quando o WhatsApp religa) */
function pararAntigo(id, de, em) {
  const v = porChave(lerJson(id, 'voltou'))[foneChave(de)], t = Date.parse(em || '');
  return !!v && Number.isFinite(t) && t <= Date.parse(v);
}

// ---------- "não quer" marcado na ficha vale para o celular (decisão do dono, 23/12/2026; ZAP-NAOQUER-FICHA-01) ----------
/** tira o cliente da lista por celular; o número só fica livre quando mais ninguém dele está marcado */
function semCliente(n, cpf) {
  let mudou = false;
  for (const [num, e] of Object.entries(n)) {
    if (!e || !Array.isArray(e.cpfs) || !e.cpfs.includes(cpf)) continue;
    e.cpfs = e.cpfs.filter((x) => x !== cpf); mudou = true;
    if (!e.cpfs.length) delete n[num];
  }
  return mudou;
}
function tirarDaFicha(id, cpf) {
  const n = porChave(lerJson(id, 'naoquerficha'));
  if (semCliente(n, cpf)) gravarJson(id, 'naoquerficha', n);
}
/** a equipe marcou "não quer" na ficha: guarda o celular do cliente (o da tela; sem ele, o trocado pelo painel ou o da lista conferida) */
function naoQuerNaFicha(id, cpf, para, agora = Date.now()) {
  const vinc = require('./celulares').ler(id)[cpf];
  const lista = Object.values(lerPreparo(id)).map((p) => p && p.itens && p.itens[cpf] && p.itens[cpf].para).find(Boolean);
  const num = numeroDe(para) || numeroDe(vinc && vinc.cel) || numeroDe(lista);
  if (!num) return '';
  const n = porChave(lerJson(id, 'naoquerficha'));
  semCliente(n, cpf); // trocou de celular: vale o de agora
  const e = n[num] || (n[num] = { em: new Date(agora).toISOString(), cpfs: [] });
  e.cpfs.push(cpf);
  gravarJson(id, 'naoquerficha', n);
  return num;
}
/**
 * Refaz a lista por celular a partir das fichas marcadas e do cadastro de agora (ao carregar os dados da loja e ao trocar um
 * celular pelo painel): pega quem foi marcado antes desta regra e quem trocou de número. Só grava quando muda.
 */
function conferirNaoQuerFicha(id, clientes, agora = Date.now()) {
  if (!Array.isArray(clientes) || !clientes.length) return false;
  const contatos = lerContatos(id), antes = porChave(lerJson(id, 'naoquerficha')), novo = {};
  const por = new Map(clientes.map((c) => [c.cpf, c]));
  const por1 = (num, cpf) => { const e = novo[num] || (novo[num] = { em: (antes[num] && antes[num].em) || new Date(agora).toISOString(), cpfs: [] }); if (!e.cpfs.includes(cpf)) e.cpfs.push(cpf); };
  for (const [cpf, ct] of Object.entries(contatos)) {
    if (!ct || !ct.optout) continue;
    const c = por.get(cpf);
    if (c) { const num = numeroDe(c.celular); if (num) por1(num, cpf); continue; }
    // fora do cadastro carregado agora: continua com o número que tinha
    for (const [num, e] of Object.entries(antes)) if (e && Array.isArray(e.cpfs) && e.cpfs.includes(cpf)) por1(num, cpf);
  }
  const txt = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, [...o[k].cpfs].sort()]));
  if (txt(novo) === txt(antes)) return false;
  gravarJson(id, 'naoquerficha', novo);
  return true;
}
/** este número não pode receber: alguém dele respondeu "parar" ou foi marcado na ficha (as respostas das Conversas e a Lista de espera) */
function numeroNaoQuer(id, para) {
  const k = numeroDe(para);
  return !!k && (!!porChave(lerJson(id, 'naoquer'))[k] || !!porChave(lerJson(id, 'naoquerficha'))[k]);
}

/**
 * Regra forte do envio manual (decisão do dono): antes de o WhatsApp abrir na tela (Hoje, ficha do cliente, fila de Campanhas),
 * o servidor confere. → null (pode) ou a explicação em português de por que não pode:
 *   pediu para não receber (inclusive "parar" respondido ao robô) · já recebeu mensagem dentro do intervalo da loja (de qualquer
 *   tela, campanha ou do robô) · está na fila de hoje de uma campanha do robô ligado (o robô é quem manda; `campanha` = a própria
 *   campanha da fila manual não conta).
 */
function envioManualBloqueado({ lojaId, cpf, contato, campanha, agora = Date.now(), soOptout = false, para = '' }) {
  const loja = C.get().lojas.find((l) => l.id === lojaId);
  const intervalo = (loja && loja.wppIntervalo) || 21;
  const ct = contato || {};
  const nq = porChave(lerJson(lojaId, 'naoquer')), num = numeroDe(para);
  if (ct.optout || Object.values(nq).some((e) => e && Array.isArray(e.cpfs) && e.cpfs.includes(cpf))) return 'Mensagem não enviada: este cliente pediu para não receber mensagens.';
  // "parar" respondido por este NÚMERO (ZAP-NAOQUER-NUM-01): vale para qualquer cliente dele, como no robô
  if (num && nq[num]) {
    if (Array.isArray(nq[num].cpfs) && nq[num].cpfs.length) return 'Mensagem não enviada: este celular é o mesmo de outro cliente, que pediu para não receber mensagens. Se ele voltou a aceitar, marque "Voltou a aceitar" na ficha dele.';
    // ninguém ligado ao número ainda: é deste cliente (o robô faz igual quando ele chega na fila); na ficha dele dá para desfazer
    if (CPF_OK.test(String(cpf || ''))) {
      mudarContato(lojaId, cpf, (c) => Object.assign(c, { optout: true, optoutEm: new Date(agora).toISOString(), optoutPor: 'robô', optoutOrigem: ORIGEM_RESPOSTA }));
      ligarNumeroAoCliente(lojaId, num, cpf);
      C.auditar('robô', 'cliente não quer contato', lojaId, { loja: lojaId, cpf: String(cpf).slice(0, 3) + '…' + String(cpf).slice(-2), origem: ORIGEM_RESPOSTA });
    }
    return 'Mensagem não enviada: este cliente pediu para não receber mensagens.';
  }
  if (num && porChave(lerJson(lojaId, 'naoquerficha'))[num]) return 'Mensagem não enviada: este celular é o mesmo de outro cliente, que pediu para não receber mensagens. Se ele voltou a aceitar, marque "Voltou a aceitar" na ficha dele.';
  // Lista de espera (avisar que o produto chegou, pedido do próprio cliente): só "não quer mensagens" trava
  if (soOptout) return null;
  // o robô está mandando agora, ou mandou e não teve confirmação (ZAP-ANDAMENTO-02): vale por cliente e por número, também na própria campanha
  const x = Object.values(lerEstado(lojaId).andamento || {}).find((y) => y.incerta !== false && (y.cpf === cpf || (num && foneChave(y.para) === num)) && agora - Date.parse(y.em) < intervalo * 864e5);
  if (x) return `Mensagem não enviada: o robô do WhatsApp está mandando, ou pode já ter mandado, uma mensagem para este número (campanha ${x.nome}). Confira na conversa antes de escrever.`;
  if (ct.em && agora - Date.parse(ct.em) < intervalo * 864e5) {
    const quando = new Date(ct.em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const ate = new Date(Date.parse(ct.em) + intervalo * 864e5).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const deQuem = ct.por === 'robô' ? 'pelo robô do WhatsApp' : ct.por ? `por ${ct.por}` : '';
    return `Mensagem não enviada: este cliente ${ct.incerto && ct.incerto.em === ct.em ? 'pode já ter recebido' : 'já recebeu'} mensagem em ${quando}${deQuem ? ' ' + deQuem : ''}${ct.motivo ? ` (${String(ct.motivo).replace(/^Campanha: /, 'campanha ')})` : ''}. Regra da loja: uma mensagem a cada ${intervalo} dias por cliente — a próxima pode sair a partir de ${ate}.`;
  }
  // o MESMO CELULAR de outro cliente (mãe e filha, casal: CPFs diferentes, um WhatsApp só) já recebeu dentro do intervalo —
  // a trava é pelo número, como no robô (visto pelo dono em 23/11/2026: Giovana recebeu do robô e a Pallomma, no mesmo número, pela equipe no dia seguinte)
  if (num) {
    const ja = porChave(lerJson(lojaId, 'enviados'))[num];
    if (ja && ja.cpf !== cpf && agora - Date.parse(ja.em) < intervalo * 864e5) {
      const quando = new Date(ja.em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      const ate = new Date(Date.parse(ja.em) + intervalo * 864e5).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      return `Mensagem não enviada: este celular é o mesmo de outro cliente, que já recebeu mensagem nele em ${quando}${ja.por === 'robô' || !ja.por ? ' pelo robô do WhatsApp' : ' por ' + ja.por}. Regra da loja: uma mensagem a cada ${intervalo} dias por número — a próxima pode sair a partir de ${ate}.`;
    }
  }
  if (temEstado(lojaId) && lerEstado(lojaId).ligado && !lerEstado(lojaId).pausa) {
    const c = campanhasDoRobo(CAMP.ler(lojaId)).find((x) => x.id !== campanha && x.rodadas[0].lista.some((it) => it.cpf === cpf && it.st === 'p'));
    if (c) return `Mensagem não enviada: este cliente está na fila do robô do WhatsApp (${c.nome}). O robô envia sozinho; mandar pela equipe também seria mensagem em dobro.`;
  }
  return null;
}

/** envio pela equipe aceito: o número entra no mesmo registro do robô ("enviados"), para a trava valer por número dos dois lados */
function registrarEnvioNumero(lojaId, para, cpf, por, agora = Date.now()) {
  const num = numeroDe(para);
  if (!num) return;
  const env = porChave(lerJson(lojaId, 'enviados'));
  for (const k of Object.keys(env)) if (agora - Date.parse(env[k].em) > 120 * 864e5) delete env[k];
  env[num] = { em: new Date(agora).toISOString(), cpf, por };
  gravarJson(lojaId, 'enviados', env);
}

/** "O número não tem WhatsApp" (envio à mão): tira o registro do envio desse cliente feito perto de `em` (10 min) → quantos tirou */
function desfazerEnvioNumero(lojaId, cpf, em) {
  const env = porChave(lerJson(lojaId, 'enviados'));
  const t = Date.parse(em || '');
  let n = 0;
  for (const k of Object.keys(env)) if (env[k] && env[k].cpf === String(cpf) && Number.isFinite(t) && Math.abs(Date.parse(env[k].em) - t) <= 10 * 60e3) { delete env[k]; n++; }
  if (n) gravarJson(lojaId, 'enviados', env);
  return n;
}

/**
 * Histórico do dia do robô (pedido do dono, 10/12/2026; ZAP-ONTEM-01): quantas saíram, quantas foram puladas e por quê, e os
 * momentos em que a situação mudou (ativo → sem clientes, pausado…), para a faixa mostrar "Ontem". Guardado no estado
 * (`diaLog` = hoje, `ontemLog` = o último dia antes de hoje); só códigos, contagens e horas — nunca cliente nem número.
 * A categoria do pulo é a mesma da aba "Não enviadas" (`M.categoriaPulo`).
 */
const MARCOS_MAX = 60;
const ATIVO = new Set(['ativo', 'ritmo']);
const SEM_PARADA = new Set(['ativo', 'ritmo', 'fora_janela', 'fora_dia', 'loja_fechada']);
const MOTIVO_CURTO = {
  sem_servico: 'robô fora do ar', desconectado: 'WhatsApp desconectado', desligado: 'robô desligado', pausado: 'pausado',
  teto: 'chegou ao máximo do dia', sem_campanha: 'nenhuma campanha no robô', conferir_lista: 'esperando a conferência da lista',
  limite_campanha: 'campanhas no limite do dia', esperando_estoque: 'só faltavam clientes esperando estoque',
  sem_pendentes: 'sem clientes para enviar', fora_periodo: 'campanhas fora do período', em_conversa: 'só faltavam clientes conversando com a loja', sem_confirmacao: 'esperando a confirmação de um envio',
};
function logDoDia(s, agora) {
  const dia = relogio(agora).dia;
  if (!s.diaLog || s.diaLog.dia !== dia) {
    if (s.diaLog && s.diaLog.dia < dia) s.ontemLog = s.diaLog;
    s.diaLog = { dia, env: 0, pul: {}, marcos: [] };
  }
  return s.diaLog;
}
/** o motivo de agora mudou desde a última anotação? (para não gravar o estado a cada 30 s) */
function marcoMudou(s, agora, motivo) {
  const m = ATIVO.has(motivo) ? 'ativo' : motivo;
  const l = s.diaLog;
  if (!l || l.dia !== relogio(agora).dia) return true;
  const u = l.marcos[l.marcos.length - 1];
  return !u || u[1] !== m;
}
/** anota no histórico do dia: { motivo?, det?, env?, pulos?: [categoria] } */
function anotarDia(s, agora, { motivo, det, env, pulos } = {}) {
  const l = logDoDia(s, agora);
  if (env) l.env = (l.env || 0) + env;
  for (const c of pulos || []) l.pul[c] = (l.pul[c] || 0) + 1;
  if (motivo && marcoMudou(s, agora, motivo)) {
    const m = ATIVO.has(motivo) ? 'ativo' : motivo;
    l.marcos.push(det ? [relogio(agora).min, m, String(det).slice(0, 160)] : [relogio(agora).min, m]);
    if (l.marcos.length > MARCOS_MAX) l.marcos.splice(0, l.marcos.length - MARCOS_MAX);
  }
}
/** o resumo de um dia guardado → { dia, env, pul, puladas, paradas: [{ motivo, texto, det?, de, ate }] } ou null */
function resumoDia(log) {
  if (!log || !log.dia) return null;
  const marcos = Array.isArray(log.marcos) ? log.marcos : [];
  const paradas = [];
  marcos.forEach((m, k) => {
    if (SEM_PARADA.has(m[1])) return;
    const prox = marcos[k + 1];
    paradas.push({ motivo: m[1], texto: MOTIVO_CURTO[m[1]] || m[1], det: m[2] || undefined, de: hhmm(m[0]), ate: prox ? hhmm(prox[0]) : null });
  });
  const pul = { ...(log.pul || {}) };
  return { dia: log.dia, env: log.env || 0, pul, puladas: Object.values(pul).reduce((a, b) => a + b, 0), paradas };
}
/** o último dia antes de hoje que tem histórico (ontem, ou o último em que o robô rodou) */
function ontemDe(estado, agora) {
  const hoje = relogio(agora).dia;
  const l = estado && estado.diaLog && estado.diaLog.dia < hoje ? estado.diaLog : estado && estado.ontemLog;
  return resumoDia(l && l.dia < hoje ? l : null);
}

/**
 * Número sem WhatsApp não gasta o intervalo inteiro (pedido do dono, 10/12/2026; ZAP-SEMWPP-RAPIDO-01): não saiu mensagem,
 * então a próxima tentativa vem em 1 a 2 minutos (nunca mais que o mínimo do ritmo). A pausa depois de 5 seguidos continua.
 */
const sortearCurto = (cfg, agora, rnd = Math.random) => agora + Math.min(cfg.min, 60 + Math.floor(rnd() * 61)) * 1000;

/** próximo horário dentro do ritmo "de X a Y segundos" (sorteio; o gerador é injetado nos testes) */
const sortear = (cfg, agora, rnd = Math.random) => agora + (cfg.min + Math.floor(rnd() * (cfg.max - cfg.min + 1))) * 1000;

module.exports = { motivosDoHistorico,
  foneChave, numeroDe, porChave, MOTIVO_INCERTO, ANDAMENTO_MS, abrirAndamento, fecharAndamento, marcarIncerto, esquecerIncerto, tirarDoPreparo, adiadoAte, adiadosConversa, adiadosDaLoja, adiadaDaConversa, conversasDe, janelaDoDia, agenda, temFuncionamento, MARGEM_FECHA_MIN, MARGEM_ABRE_MIN, SEM_WPP_PAUSA, SEM_WPP_DIAS, registrarSemWpp, esquecerSemWpp, desfazerEnvioNumero,
  envioManualBloqueado, registrarEnvioNumero, PADRAO, PREPARO_DIAS, ORIGEM_RESPOSTA, ORIGEM_FICHA, naoQuerNaFicha, conferirNaoQuerFicha, numeroNaoQuer, ligarNumeroAoCliente, voltouAAceitar, pararAntigo, MOTIVOS, NUMERO, fim4, cfgDe, validarCfg, relogio, enviadosHoje, campanhasDoRobo, vezDoRodizio, ordemDoRodizio, decidir, proxima, sortear, sortearCurto, anotarDia, marcoMudou, resumoDia, ontemDe, MOTIVO_CURTO,
  lerEstado, temEstado, mudarEstado, lerContatos, mudarContato, lerPreparo, gravarPreparo, limparPreparo, lerJson, gravarJson,
};
