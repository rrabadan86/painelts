// Entrar com o Google (GOOGLE-01…06, decisão do dono, 04/12/2026): o Google só confirma o e-mail da pessoa; quem decide se ela
// entra é o painel, pelo e-mail do cadastro (Configurações → Usuários) e pelas mesmas travas da senha (ativo, prazo, loja).
// Nunca cria usuário. A senha do painel continua valendo como reserva.
// Configuração só no .env (nunca no código): GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REDIRECT_URI
// (o endereço completo de volta, ex.: https://painel.exemplo.com.br/login/google/volta — o mesmo cadastrado no Google Cloud).
// Não passa pela trava da homologação: não envia nada para ninguém, só confirma quem está entrando.
const crypto = require('crypto');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const EMISSORES = new Set(['https://accounts.google.com', 'accounts.google.com']);
const EMAIL_OK = /^[^\s@<>"']{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/;

const limpo = (s) => String(s || '').trim();
/** só no teste automático (NODE_ENV=test) o endereço de troca do código pode apontar para um servidor de mentira */
const tokenUrl = () => (process.env.NODE_ENV === 'test' && process.env.GOOGLE_TOKEN_URL_TESTE) || TOKEN_URL;

function cfg() {
  const id = limpo(process.env.GOOGLE_CLIENT_ID), segredo = limpo(process.env.GOOGLE_CLIENT_SECRET), volta = limpo(process.env.GOOGLE_REDIRECT_URI);
  let ok = !!(id && segredo && volta);
  if (ok) {
    try {
      const u = new URL(volta);
      const local = ['127.0.0.1', 'localhost'].includes(u.hostname);
      ok = (u.protocol === 'https:' || (local && u.protocol === 'http:')) && u.pathname === '/login/google/volta' && !u.search && !u.hash;
    } catch { ok = false; }
  }
  return ok ? { id, segredo, volta } : null;
}
const configurado = () => !!cfg();

/** e-mail como fica guardado no usuário (minúsculo, sem espaço); '' = sem e-mail; null = inválido */
function normalizarEmail(v) {
  const e = limpo(v).toLowerCase();
  if (!e) return '';
  return EMAIL_OK.test(e) && e.length <= 254 ? e : null;
}

/** nome do usuário cujo e-mail é este (ou null); '*' nunca */
function usuarioDoEmail(usuarios, email) {
  const e = normalizarEmail(email);
  if (!e) return null;
  for (const [nome, u] of Object.entries(usuarios || {})) if (nome !== '*' && u && u.email === e) return nome;
  return null;
}

const aleatorio = () => crypto.randomBytes(24).toString('base64url');

/** endereço do Google para escolher a conta; state e nonce voltam conferidos em `conferir` */
function urlInicio(state, nonce) {
  const c = cfg();
  if (!c) return null;
  const q = new URLSearchParams({ client_id: c.id, redirect_uri: c.volta, response_type: 'code', scope: 'openid email', state, nonce, prompt: 'select_account' });
  return `${AUTH_URL}?${q}`;
}

/** lê o miolo do id_token (veio direto do Google, pela conexão segura da troca do código: a assinatura não precisa ser
 *  conferida de novo — OpenID Connect Core 3.1.3.7) e confere emissor, destinatário, validade, nonce e e-mail verificado */
function lerIdToken(idToken, { id, nonce, agora = Date.now() }) {
  const partes = String(idToken || '').split('.');
  if (partes.length !== 3) throw new Error('resposta do Google sem identificação');
  let p;
  try { p = JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8')); } catch { throw new Error('resposta do Google ilegível'); }
  if (!EMISSORES.has(p.iss)) throw new Error('emissor diferente do Google');
  const aud = Array.isArray(p.aud) ? p.aud : [p.aud];
  if (!aud.includes(id)) throw new Error('identificação de outro aplicativo');
  if (Array.isArray(p.aud) && p.aud.length > 1 && p.azp !== id) throw new Error('identificação de outro aplicativo');
  if (!(Number(p.exp) * 1000 > agora - 60e3)) throw new Error('identificação vencida');
  if (!nonce || p.nonce !== nonce) throw new Error('identificação de outra tentativa');
  if (p.email_verified !== true && p.email_verified !== 'true') throw new Error('e-mail não verificado no Google');
  const email = normalizarEmail(p.email);
  if (!email) throw new Error('e-mail não veio do Google');
  return email;
}

/** troca o código pelo e-mail confirmado */
async function emailDoCodigo(code, nonce) {
  const c = cfg();
  if (!c) throw new Error('login com o Google não configurado');
  const corpo = new URLSearchParams({ code: String(code || '').slice(0, 2000), client_id: c.id, client_secret: c.segredo, redirect_uri: c.volta, grant_type: 'authorization_code' });
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  let r;
  try { r = await fetch(tokenUrl(), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: corpo, signal: ctl.signal }); } finally { clearTimeout(t); }
  if (!r.ok) throw new Error(`o Google recusou o código (${r.status})`);
  const j = await r.json();
  return lerIdToken(j.id_token, { id: c.id, nonce });
}

module.exports = { configurado, normalizarEmail, usuarioDoEmail, urlInicio, lerIdToken, emailDoCodigo, aleatorio };
