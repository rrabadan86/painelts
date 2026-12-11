---
paths:
  - "src/webpush.js"
  - "src/push.js"
  - "src/push-api.js"
  - "public/sw.js"
  - "public/js/notificacoes.js"
  - "tests/unit/push*.test.js"
  - "tests/e2e/aplicativo.spec.js"
---
# Notificações no aparelho (Web Push)

Movido do CLAUDE.md em 11/12/2026 (o CLAUDE.md guarda só o que vale para o projeto todo; lá ficou a trava `enderecoOk`).

- Sem biblioteca: `src/webpush.js` usa só o crypto do Node (RFC 8291 e RFC 8292). Mexeu na cifra ou no VAPID: confira de novo contra `http_ece` e `web-push` numa pasta de rascunho, sem adicioná-las ao projeto (o teste tem o vetor do RFC).
- Endereço de entrega: só https dos serviços conhecidos (`enderecoOk`). Nunca afrouxe: sem isso o servidor chama qualquer endereço.
- A permissão é conferida **a cada envio** (`podeReceber`: usuário ativo, com a loja e com a tela do assunto), não só ao ativar. Cada pessoa só vê e remove os próprios aparelhos; a tela nunca recebe chave nem endereço.
- Evento novo: um item em `TIPOS` (`src/push.js`, com a regra de quem pode) + `PUSH.avisarDepois({ tipo, loja, chave, titulo, texto, link, menos })` no ponto do evento. A `chave` identifica o evento e é marcada antes do envio (nunca repete). O texto segue as regras de perfil: sem custo, sem dado de cliente, sem texto de mensagem do WhatsApp.
- O service worker só mostra a notificação e abre o painel; não guarda página em cache (o painel sempre vem do servidor) e só aceita link começando com "/".
- Teste em navegador: `tests/e2e/aplicativo.spec.js` usa o Chromium completo com perfil normal (no "sem tela" enxuto e em janela anônima as notificações vêm bloqueadas).
