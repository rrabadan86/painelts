'use strict';
/**
 * Fala com o serviço "zap" (robô do WhatsApp das campanhas, rodando na própria VPS, sem porta publicada).
 * O serviço só conecta, envia o que o painel manda e informa a situação: quem, quando e quanto é decidido
 * aqui no painel (src/zapfila.js e src/zaplaco.js). ZAP_TOKEN é compartilhado entre os dois.
 */
const base = () => (process.env.ZAP_URL || '').replace(/\/$/, '');
const token = () => process.env.ZAP_TOKEN || '';

const ativo = () => Boolean(base() && token()) && !require('./config').homolog(); // homologação: nunca conecta nem envia WhatsApp (HOMOLOG-01)
const loja = (id) => encodeURIComponent(String(id || '').toLowerCase().replace(/[^a-z0-9_-]/g, ''));

async function chamar(caminho, { method = 'GET', body, espera = 8000 } = {}) {
  if (!ativo()) throw new Error('o robô do WhatsApp não está instalado neste servidor');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), espera);
  try {
    const res = await fetch(base() + caminho, {
      method, signal: ctrl.signal,
      headers: { 'X-Zap-Token': token(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('ZAP_TOKEN diferente entre o painel e o robô do WhatsApp');
    if (!res.ok) throw new Error(`o robô do WhatsApp respondeu ${res.status}`);
    return json;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('o robô do WhatsApp não respondeu');
    if (/^o robô|^ZAP_TOKEN/.test(e.message)) throw e;
    throw new Error('robô do WhatsApp indisponível');
  } finally { clearTimeout(t); }
}

const saude = async () => { try { return await chamar('/saude'); } catch (e) { return { ok: false, erro: e.message }; } };
/** { estado: 'desligado'|'iniciando'|'qr'|'codigo'|'conectado'|'caiu', qr, codigo, numeroFim, desde, erro } */
const status = (id) => chamar(`/status/${loja(id)}`);
/** com número → pareamento por código; sem → QR */
const conectar = (id, numero) => chamar(`/conectar/${loja(id)}`, { method: 'POST', body: numero ? { numero } : {}, espera: 20000 });
const desconectar = (id) => chamar(`/desconectar/${loja(id)}`, { method: 'POST', body: {}, espera: 50000 }); // espera > o limite do zap (sair 20 s + fechar 20 s), senão o painel diz que falhou e o número saiu (ZAP-DESCONECTAR-01)
/** uma mensagem; o mesmo id repetido em 24 h devolve o resultado anterior sem reenviar */
const enviar = (id, msg) => chamar(`/enviar/${loja(id)}`, { method: 'POST', body: { id: msg.id, para: msg.para, texto: msg.texto, ...(msg.imagem ? { imagem: msg.imagem } : {}) }, espera: 130000 }); // imagem: { mimetype, base64 } (PREMIO-05); espera > o limite do zap (120 s), senão a foto sai e o painel diz que não (PREMIO-07)
/** o que houve com um envio já pedido, sem enviar nada → { situacao: 'andamento' | 'pronto' | 'nunca', res? } (só no serviço que diz `registraEnvio` no status; ZAP-ANDAMENTO-01) */
const resultado = (id, idEnvio) => chamar(`/resultado/${loja(id)}?id=${encodeURIComponent(idEnvio)}`);
/** quem respondeu "parar", "sair"… desde a data (só o número e a hora; o texto não vem) */
const optouts = (id, desde) => chamar(`/optouts/${loja(id)}?desde=${encodeURIComponent(desde)}`);

/** Clientes → Conversas: as mensagens das conversas individuais depois do número `desde` → { ultimo, itens, mais } */
const conversas = (id, desde) => chamar(`/conversas/${loja(id)}?desde=${encodeURIComponent(desde || 0)}`, { espera: 20000 });
/** importa as conversas dos últimos `dias` (roda no serviço; a situação vem em status().historico) */
const historico = (id, dias) => chamar(`/historico/${loja(id)}`, { method: 'POST', body: { dias }, espera: 20000 });

/** ZAP-TRAVA-01: religa o WhatsApp da loja com a sessão salva (sem QR) e traz as mensagens que faltaram (a situação vem em status().travou) */
const religar = (id) => chamar(`/religar/${loja(id)}`, { method: 'POST', body: {}, espera: 20000 });

/**
 * Mídia de uma mensagem (Clientes → Conversas), baixada na hora do WhatsApp (decisão do dono: nada guardado na VPS).
 * → { ok: true, dados: Buffer, mimetype, nome } · { ok: false, codigo, erro }. Nada vai para disco nem para log.
 */
async function midia(id, idMsg) {
  if (!ativo()) return { ok: false, codigo: 503, erro: 'O robô do WhatsApp não está instalado neste servidor.' };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 130000);
  try {
    const res = await fetch(`${base()}/midia/${loja(id)}?id=${encodeURIComponent(String(idMsg || ''))}`, { signal: ctrl.signal, headers: { 'X-Zap-Token': token() } });
    if (res.status === 401) return { ok: false, codigo: 502, erro: 'ZAP_TOKEN diferente entre o painel e o robô do WhatsApp.' };
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      // serviço antigo (sem /midia): precisa ser reconstruído
      if (res.status === 404 && !j.erro) return { ok: false, codigo: 501, erro: 'O serviço do WhatsApp é de uma versão antiga: reconstrua com docker compose --profile zap up -d --build zap.' };
      if (res.status === 404 && j.erro === 'Não existe.') return { ok: false, codigo: 501, erro: 'O serviço do WhatsApp é de uma versão antiga: reconstrua com docker compose --profile zap up -d --build zap.' };
      return { ok: false, codigo: res.status, erro: String(j.erro || 'O WhatsApp não respondeu agora.').slice(0, 200) };
    }
    let nome = null;
    try { nome = res.headers.get('x-zap-nome') ? decodeURIComponent(res.headers.get('x-zap-nome')) : null; } catch { nome = null; }
    return { ok: true, dados: Buffer.from(await res.arrayBuffer()), mimetype: res.headers.get('content-type') || 'application/octet-stream', nome };
  } catch (e) {
    return { ok: false, codigo: 502, erro: e.name === 'AbortError' ? 'O WhatsApp não respondeu a tempo.' : 'Robô do WhatsApp indisponível agora.' };
  } finally { clearTimeout(t); }
}

module.exports = { ativo, saude, status, conectar, desconectar, enviar, resultado, optouts, conversas, historico, religar, midia };
