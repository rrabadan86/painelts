---
name: conferir-pr
description: O ciclo depois do push — abrir o PR, acompanhar os testes do GitHub, ler o log quando falha, fazer o merge com ✓, conferir os testes do main e avisar o dono que pode instalar. Use logo depois do passo 7 da skill subir-versao.
---
# Conferir o PR até o dono poder instalar

**GitHub só por `gh api` (REST)**: as ferramentas `mcp__github__*` foram retiradas e `gh pr`/`gh issue` (GraphQL) são recusados. Os comandos de cada passo estão abaixo; assinar/cancelar a atividade do PR continua por `subscribe_pr_activity`/`unsubscribe_pr_activity`.

1. **Abrir o PR** para o `main` (`gh api -X POST repos/rrabadan86/painelts/pulls --input pr.json`, com `title`, `head`, `base: main` e `body`; para mudar a descrição de um PR aberto, `gh api -X PATCH repos/rrabadan86/painelts/pulls/<n> --input corpo.json`) (título = o que muda para quem usa; corpo com O que muda / Testes / Instruções e as linhas de atribuição da sessão). Antes, `npm run testar-alteracao` já rodou (regras afetadas e os testes delas) e a matriz `docs/rastreabilidade.md` tem as linhas das regras mexidas; diga no corpo as regras afetadas que seguem sem teste.
   Assine a atividade do PR (`subscribe_pr_activity`) e agende **um** lembrete para ~10 min com o **SHA completo** do commit no texto
   (`git rev-parse HEAD`). Lembrete com SHA diferente do atual = vencido: responda em uma linha ("já atendido") e não faça nada.
1b. **Layout mudou de propósito** (ou o check "Prints" diz que faltam referências): rode o workflow "Prints de referência" no ramo do PR (`gh api -X POST repos/rrabadan86/painelts/actions/workflows/prints.yml/dispatches -f ref=<ramo> -f 'inputs[atualizar]=true'`); ele grava as imagens num commit e roda os testes de novo nesse commit. Confira as imagens novas antes do merge. Nunca suba prints gerados aqui.
2. **Esperar sem ficar perguntando:** os avisos do GitHub acordam a sessão. Não use `sleep`. Ao acordar, leia os checks do SHA atual: `gh api repos/rrabadan86/painelts/commits/<sha>/check-runs --jq '.check_runs[] | "\(.name) \(.status) \(.conclusion)"'` e `gh api repos/rrabadan86/painelts/pulls/<n> --jq '.mergeable,.mergeable_state'`.
   - O check `testes` (junta os blocos que rodam em paralelo: "Unitários e perfis", "Telas 1/2", "Telas 2/2" e "Datas difíceis", CI-PAR-01) precisa estar `success` no SHA atual (`registrar` aparece como `skipped`: normal). Só roda pelo PR (push só no main): sem PR aberto não há teste no ramo. Bloco que falhou: o log é o do job dele.
3. **Falhou:** leia o log (`gh api repos/rrabadan86/painelts/actions/jobs/<job_id>/logs > log.txt`, o `job_id` é o `check_run_id` do aviso; procure `not ok`, `✘` e `Error:` no arquivo). Falha que também quebraria o `main` (ex.: teste que depende da data) se corrige neste PR e se explica uma vez num comentário (`gh api -X POST repos/rrabadan86/painelts/issues/<n>/comments -F body=@c.md`, com o rodapé do Claude Code).
   - **Hipóteses antes de mexer.** Escreva 2 ou 3 causas possíveis (data/fuso, tempo ou carga do GitHub, largura ou fonte, dado de teste, a mudança deste PR) e a prova que confirmaria ou descartaria cada uma — ex.: rodar o mesmo teste no `main` (`git worktree add <pasta-de-rascunho> origin/main`): se falha lá também, não é deste PR. Mexa só depois de uma hipótese confirmada. **Três correções seguidas sem resolver: pare**, não tente a quarta — conte ao dono o que foi descartado e por quê e registre nos Achados no formato *armadilha → por que não aparece → regra*.
   - Ache a causa antes de mexer. Rode o mesmo teste aqui; se passa aqui e falha lá, desconfie de tempo/carga (servidor que não subiu em 10 s,
     espera fixa, teste pesado rodando junto), de fonte mais larga no GitHub (tabela que rola de lado: confira com `* { letter-spacing: 1.2px }`)
     e de data/hora: o GitHub roda em UTC (das 21h às 24h de Brasília já é o dia seguinte — "mês anterior" sempre por `TS.hojeSP`) e
     **no dia 1º** o mês atual quase não tem vendas nem feriado (teste que precisa de um mês inteiro usa `TS.aplicarPreset('mesAnt')`).
   - Bloco **cancelado por tempo** (`cancelled`, passou do `timeout-minutes`) sem teste vermelho: compare com a duração dele em PRs anteriores (`gh api repos/rrabadan86/painelts/actions/runs/<run>/jobs`); uma nova rodada só do que falhou é permitida **uma vez** (`gh api -X POST repos/rrabadan86/painelts/actions/runs/<run>/rerun-failed-jobs`). Cancelou de novo: é causa a achar, não acaso.
   - Nunca pule, desligue ou "repita até passar". Corrija a causa, rode a bateria do que mexeu, suba e agende novo lembrete com o novo SHA.
   - Registre nos Achados de `docs/rastreabilidade.md` quando a causa for um teste frágil.
4. **Passou:** merge com o SHA atual (`gh api -X PUT repos/rrabadan86/painelts/pulls/<n>/merge -f sha=<sha> -f merge_method=merge`; autorizado pelo dono; nunca com ✗). Depois:
   ```bash
   git fetch origin main && git merge --ff-only FETCH_HEAD && git push -u origin <ramo>
   ```
   Cancele a assinatura do PR e agende um lembrete (~10 min) para o run **"Testes" do main** desse merge.
5. **Testes do main ✓** (confira você mesmo o run do SHA do merge — o aviso ao dono cita o SHA e o resultado, nunca "deve ter passado"): a versão vai sozinha para a **homologação** (até 5 min; `docs/homologacao.md`). Avise o dono em poucas linhas o que mudou e o que conferir lá (o roteiro do PR). **Quem libera é ele**, pelo botão "Liberar esta versão para a produção" em Atualizações do painel da homologação; depois ele instala na produção (Ctrl+F5). Correção urgente: o mesmo caminho, no mesmo dia. Toda mudança que a pessoa nota tem a linha em `src/novidades.js`. ✗ no main: mesmo caminho do passo 3, num PR novo.
6. **Avisos repetidos** (assinatura criada, PR fechado, lembrete antigo): uma linha dizendo o estado atual, sem repetir o relatório.

**Automático:** o hook `conferir-pr` (`.claude/hooks/`) entrega este roteiro ao Claude logo depois de todo `git push` de ramo (tag de versão não conta).
