---
paths:
  - "src/webpush.js"
  - "src/push.js"
  - "src/push-api.js"
  - "public/sw.js"
  - "public/js/notificacoes.js"
  - "tests/unit/push*.test.js"
  - "src/widget.js"
  - "public/js/widgetcel.js"
  - "tests/unit/widget.test.js"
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

## Widget do celular (Android, WIDGET-01…05, pedido do dono de 15/12/2026)
- Só admin e franqueado. Menu do nome → "📱 Widget do celular" (`public/js/widgetcel.js`) gera a chave (`tsw_…`), mostra **uma vez só** com o endereço `/api/widget` e "Copiar"; "Gerar outra" corta a anterior na hora; "Apagar" desliga. O painel guarda só o SHA-256, os 4 últimos e a data (`usuarios[].widget`, `src/widget.js`); nunca devolve a chave depois, nunca vai para log nem auditoria (só os 4 últimos).
- A chave só lê `GET /api/widget` (Bearer ou `?k=`) e só pede `POST /api/widget/atualizar?loja=` (o ↻, mesma busca do "Atualizar agora", no máximo 1 a cada 5 min por loja, auditado; desligado sem o coletor, e na homologação). Nunca abre outra rota do painel. Vale só com o usuário ativo, no prazo e ainda admin/franqueado; lojas = as da pessoa. 20 chaves erradas por IP em 15 min → 429.
- Números do widget pela conta oficial: `CT.resumo` (faturamento, atendimentos, TKM, chá, EG), `MH.calcular` (meta de hoje), `IND.projecaoMes` e `IND.lojaAberta` (meta da semana e esperado do mês = dias abertos); nunca refaça. Sem custo, margem nem cliente na resposta. Robô em uma palavra (`resumoRobo`, a partir de `zap-api.situacao`), sem texto de mensagem nem número.
- **Comparação até a mesma hora** (WIDGET-HORA-01, decisão do dono 23/12/2026): `vs` de hoje e da semana corta o último dia da semana passada no horário de `dadosEm` (`corte`), como as telas.
- Apresentação: `/api/demo/widget-chave` (chave de mentira, nada gravado).
- **Sem chave** (WIDGET-06, decisão do dono 15/12/2026: o widget do app do Claude não guarda segredo; ele aceitou que quem souber o endereço lê os números): só a loja que o **admin** marcou em "📱 Widget do celular" → "Sem chave" (`loja.widgetAberto`, `POST /api/widget-aberto`, auditado; nunca id de loja no código). Sem cabeçalho, `GET /api/widget?loja=<id>` e `POST /api/widget/atualizar?loja=<id>` respondem só para ela, no mesmo formato; sem `?loja=` ou outra loja, 401. Limite por IP: leitura 30/min, ↻ 6 a cada 15 min; ↻ 1 a cada 5 min por loja com `{ erro: "Aguarde N min para atualizar de novo" }` (429) e `podeAtualizar` falso enquanto espera. Auditoria "widget sem chave". O resto da API não muda.
- **Ano anterior** (WIDGET-07, pedido do dono 15/12/2026): cada bloco (`hoje`, `semana`, `mes`) leva `anoAnt` = `{ fat, cupons, tkm, vs: { fat, cupons, tkm } (fração), txt }` pela conta oficial (`CT.resumo`); hoje e semana 364 dias antes (mesmo dia da semana), mês nas mesmas datas do mesmo mês (29/02 → até 28/02); o último dia só até o horário de `dadosEm` em Brasília (`corteDe`; dados de um dia anterior = nada de hoje); `null` sem venda naquele período. Campo novo só se acrescenta: nunca mude os que o widget já lê.
