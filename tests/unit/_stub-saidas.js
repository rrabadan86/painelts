'use strict';
/**
 * Carregado antes do server.js nos testes (`node -r tests/unit/_stub-saidas.js server.js`): nada sai do servidor de teste.
 *   - notificações no aparelho: o envio (src/webpush.js → enviar) só anota em STUB_PUSH_LOG (uma linha JSON por aviso);
 *   - site da Tea Shop: `fetch` para www.teashop.com.br devolve um catálogo de mentira e anota em STUB_SITE_LOG;
 *     qualquer outro endereço de fora é recusado (o teste falha em vez de sair para a internet).
 * Não é um arquivo de teste (o `npm test` roda só *.test.js).
 */
const fs = require('fs');
const path = require('path');

const anotar = (arq, obj) => { if (arq) fs.appendFileSync(arq, JSON.stringify(obj) + '\n'); };

const W = require(path.join(__dirname, '../../src/webpush'));
W.enviar = async (ap, corpo) => { anotar(process.env.STUB_PUSH_LOG, { ap: ap.id, ...corpo }); return { ok: true, status: 201 }; };

const PRODUTOS = [
  { id: 1, title: 'Earl Grey - Tea Shop', handle: 'earl-grey', product_type: 'Chá', images: [{ src: 'https://cdn.shopify.com/s/files/earl.jpg' }],
    variants: [{ id: 11, title: '100g', sku: '00406', price: '49.90', compare_at_price: '59.90', available: true }] },
  { id: 2, title: 'Caneca Azul', handle: 'caneca-azul', product_type: 'Acessórios', images: [],
    variants: [{ id: 21, title: 'Default Title', sku: '9001', price: '79.00', compare_at_price: null, available: false }] },
];
const fetchDeVerdade = globalThis.fetch;
globalThis.fetch = async (url, opt) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return fetchDeVerdade(url, opt);
  if (u.hostname === 'www.teashop.com.br' && u.pathname === '/products.json') {
    anotar(process.env.STUB_SITE_LOG, { host: u.hostname, caminho: u.pathname, pagina: u.searchParams.get('page'), ua: (opt && opt.headers && opt.headers['User-Agent']) || '' });
    const pag = +u.searchParams.get('page') || 1;
    return new Response(JSON.stringify({ products: pag === 1 ? PRODUTOS : [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  anotar(process.env.STUB_SITE_LOG, { recusado: u.hostname });
  throw new Error(`teste: o servidor tentou sair para ${u.hostname}`);
};
