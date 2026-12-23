---
paths:
  - "public/js/mapa.js"
  - "public/js/bancohoras.js"
  - "public/js/vigencia.js"
  - "public/js/feriados.js"
  - "public/js/metadia.js"
  - "public/js/equipe.js"
  - "src/metahoje.js"
  - "tests/e2e/escala*.spec.js"
  - "tests/e2e/banco-horas.spec.js"
  - "tests/unit/bancohoras.test.js"
  - "tests/unit/escala-regras.test.js"
  - "tests/unit/vigencia.test.js"
  - "tests/unit/feriados-regras.test.js"
---
# Escala, feriados e banco de horas (decisões do dono)

Movido do CLAUDE.md em 11/12/2026 (o CLAUDE.md guarda só o que vale para o projeto todo). O detalhe de tela continua em `tela.md` (Movimento e escala).

- **Banco de horas dos feriados** (decisão do dono, 26/11/2026; BANCO-01…10): o feriado trabalhado vale o dobro: vai para o banco (6h = +12h) ou é pago (6h = 12h a pagar) — escolha no cartão de feriados do Comissionamento (o dia todo ou uma pessoa; padrão em Movimento e escala → Equipe e regras). Saldo em Movimento e escala → Banco de horas (extrato, lançamentos com motivo) e "Folga pelo banco" na escala desconta a jornada. A hora que a pessoa deve vence no prazo (6 ou 12 meses) e some; o crédito dela não vence: passado o prazo, aviso no Início para dar a folga ou pagar. Começa zerado (feriados a partir de nov/2026); admin e franqueado podem **zerar a partir de uma data** (o antes fica guardado, só não conta) e **importar o saldo de antes** de cada pessoa (BANCO-ZERO-01/IMP-01, 30/11/2026). A diferença da escala (horas líquidas − deveria trabalhar) **não entra sozinha**: só pelo botão "Lançar a diferença final do mês no banco" da Escala do mês (BANCO-DIF-01); desde 30/11/2026 a qualquer momento, e lançar de novo substitui o do mês, com o aviso "a escala mudou desde então · Atualizar no banco" (BANCO-DIF-02). **Na escala desde** (ESC-INI-01): pessoa nova com a data de entrada em Equipe e regras não aparece nem conta nos dias de antes. **Regras a partir de um mês** (ESC-VIG-01…07): horário e equipe podem mudar de um mês em diante sem mexer nos meses de antes (`operacao.vigencias`, conta única `public/js/vigencia.js`, usada pela escala, feriados, meta, banco de horas e robô do WhatsApp). Trocar o feriado entre banco e pagar muda o saldo na hora (o saldo é sempre recalculado). Conta única em `public/js/bancohoras.js`; vai no e-mail e PDF do fechamento e no PDF da escala. Só gestão (a vendedora não recebe).
- **Dias em que a loja não abre** (decisão do dono, 30/11/2026; FER-FECHA-01): 25/12, 01/01 e 01/05 — `TS.DIAS_FECHADOS`/`TS.horarioFeriado` (feriados.js) devolve fechado antes do padrão de feriados; só o horário definido para a própria data (tela Feriados) muda. **Semana inteira na virada do mês** (ESC-VIZ-01): a Escala do mês (tela e PDF) mostra os dias do mês vizinho mais claros, com a escala daquele mês e ajustáveis ali (salvos no mês deles). **Horas por semana inteira** (ESC-SEM-01, 01/12/2026): a semana conta no mês em que termina, com os dias dos dois meses; "Deveria trabalhar" = carga semanal por semana do mês.
- **Pessoa da escala × vendedor** (decisão do dono, 29/11/2026; ESC-19): cada pessoa da escala tem o "Vendedor no AppNext" (Equipe e regras, escolha entre os vendedores ativos); férias, meta de hoje por horas, rendimento e banco de horas ligam por `TS.vendedorDaPessoa` (core.js), nunca pelo nome solto. **Pedido × notas** (EST-51): o Pedido usa os dias dele e desconta o que já chegou em nota lançada depois da planilha (`notasdepois.js`, a mesma conta da marca do Estoque).
- **Duas folgas seguidas** (decisão do dono, 15/12/2026, loja de SP; ESC-ROD2-01): modelo `rodizio-2` (escala 5x2) — quem folga no domingo (rodízio) folga também na segunda; quem trabalha no domingo folga segunda e terça. Na segunda ninguém da escala trabalha (a proprietária atende, ela não está na escala): a necessidade da segunda é zerada só nesse modelo (`duasSeguidas` em `mapa.js`), sem aviso de descoberto nem de excesso de folgas. O máximo de folgas por dia vale para o domingo.
- **Duas pessoas editando** (ESC-CONF-01, 23/12/2026): escala do mês e feriados mandam a `versao` lida; outra pessoa salvou depois → 409, nada é gravado por cima. **Feriado com horário próprio** em dia da semana fechado é dia aberto (FER-HORA-01); as horas automáticas só contam quem vendeu na própria loja (FER-LOJA-01); importar o banco de novo na mesma data substitui (BANCO-IMP-02).
