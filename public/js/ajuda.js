/* Ajuda do painel (pedido do dono, 25/11/2026; AJUDA-01…03): uma ficha por página do menu — para que serve, quem vê, os
 * números e como cada um é calculado, e as perguntas daquela tela — mais as perguntas frequentes.
 * - Abre pelo menu do nome ("❓ Ajuda": a lista) e pelo ⓘ ao lado do título de cada tela (a ficha daquela tela, por cima,
 *   sem sair do lugar). É uma camada (`camada-cheia`): o "voltar" do celular fecha.
 * - Cada pessoa vê só as fichas das telas do menu dela (TS.paginas()); linha marcada `custo` só para quem vê custo.
 * - Toda página do menu (src/telas.js → PAGINAS) tem ficha: o teste tests/unit/ajuda.test.js avisa quando falta.
 * Os textos seguem as contas do painel (contas.js, dre.js, campretorno.js…): mudou a conta, mude a ficha no mesmo PR. */
'use strict';
(function () {
  const C = 'custo'; // linha que só aparece para quem vê custo (nunca para a vendedora)

  /** [página, grupo, nome, para que serve, quem vê, números [[nome, conta, só?]], perguntas [[pergunta, resposta, só?]]] */
  const FICHAS = [
    ['inicio', 'Início', 'Início', 'Como está o mês da loja e o que fazer agora.', 'Admin, franqueado e gerente', [
      ['Meta do mês', 'Sempre o mês corrente (no dia 1º já é o mês novo, com 0%). Vendas da meta do mês ÷ meta da loja. A marca na barra é onde a loja deveria estar hoje: dias de loja aberta já completos ÷ dias de loja aberta do mês.'],
      ['Para bater a meta', 'O que falta da meta ÷ dias de loja aberta que faltam (com hoje; no dia em que a loja não abre, a partir do próximo). Com a meta batida, mostra quanto passou.'],
      ['No ritmo de agora', 'Projeção das vendas da meta até o fim do mês, pelo ritmo dos dias que já passaram. O ⓘ mostra a conta.'],
      ['Esta semana', 'Vendas da semana contra a semana passada, nos mesmos dias, e o que mais pesou na diferença.'],
      ['O que fazer agora', 'As ações mais importantes do momento, cada uma com o botão que leva à tela certa.'],
      ['Também pede atenção', 'Os avisos por área. "Dados e configuração" vem sempre primeiro: diz se os números estão em dia.'],
      ['Meta de hoje', 'A parte de hoje da meta do mês, dividida pelas horas da escala. No dia em que a loja não abre (domingo fechado, feriado fechado, 25/12, 01/01, 01/05) aparece "Loja fechada hoje" e a meta do próximo dia aberto.'],
      ['Próximas semanas', 'Quem tem a tela Estoque vê, depois das ações: o movimento das próximas 8 semanas pelo mesmo período do ano passado, corrigido pelo crescimento atual da loja, e os produtos que vão vender mais (compre antes) ou menos (segure a compra), com o gráfico das semanas já aberto.'],
      ['Margem da semana', 'Lucro bruto ÷ vendas da semana.', C],
    ], [
      ['O que entra nas "vendas da meta"?', 'Chás e acessórios, sem o Espaço Gourmet. O faturamento (Resumo e Resultado) inclui tudo o que a loja vendeu.'],
      ['A pílula ao lado do título ficou amarela ou vermelha. E agora?', 'Amarela: as vendas chegaram só até uma data antiga. Vermelha: a última atualização falhou. Toque nela para ver o motivo.'],
    ]],
    ['resumo', 'Vendas', 'Resumo', 'Como estão as vendas no período escolhido nos filtros.', 'Admin, franqueado e gerente com a tela', [
      ['Faturamento', 'O que os clientes pagaram: preço cheio − descontos dados no caixa. Com o Espaço Gourmet, sem a taxa de serviço e sem itens a R$ 0,01 (resgates e brindes). A conta aparece embaixo do número.'],
      ['Atendimentos', 'Cupons únicos: cada venda conta uma vez, mesmo com vários itens.'],
      ['Ticket médio (TKM)', 'Faturamento ÷ atendimentos.'],
      ['Preço médio (PMA)', 'Faturamento ÷ itens vendidos.'],
      ['Itens por atendimento (IPA)', 'Itens ÷ atendimentos.'],
      ['Chá vendido', 'Quilos dos grupos de chá; brinde e resgate não contam.'],
      ['Espaço Gourmet', 'Parte do faturamento que veio do Espaço Gourmet (sem a taxa de serviço).'],
      ['Projeção do faturamento', 'Só no mês em andamento: quanto o mês fecha no ritmo de agora, comparado com o mês anterior inteiro e o mesmo mês do ano passado.'],
      ['Comparações', 'Com um mês inteiro no filtro: o mês anterior inteiro e o mesmo mês do ano passado ("vs. out/25"). Em outros períodos: os mesmos dias da semana do ano passado e o mesmo número de dias do mês anterior, terminando no mesmo dia (29 a 31/03 → 26 a 28/02). Com o dia de hoje no período, o dia comparado conta só as vendas até a hora da última venda de hoje. Passe o mouse ou toque na comparação para ver o valor de antes, a diferença e as datas.'],
    ], [
      ['O ticket subiu e o faturamento caiu. Como?', 'Menos clientes compraram, mas cada um gastou mais. Olhe os atendimentos.'],
      ['Por que a projeção só aparece às vezes?', 'Ela só existe no mês em andamento, com o período começando no dia 1.'],
    ]],
    ['comparativos', 'Vendas', 'Comparativos', 'Evolução mês a mês, ano contra ano e por vendedora.', 'Admin, franqueado e gerente com a tela', [
      ['Faturamento e cupons', 'Do período, com as mesmas comparações do Resumo.'],
      ['Espaço Gourmet', 'A divisão entre o Espaço Gourmet e a loja (sem a taxa de serviço).'],
      ['TKM, PMA e IPA', 'As mesmas contas do Resumo.'],
      ['Evolução mensal', 'Cada mês com a variação contra o mesmo mês do ano anterior e o % da meta (no celular, a barrinha embaixo do mês: verde bateu, amarela em andamento, vermelha não bateu; o risco no fim é a meta). Toque no mês para ver os indicadores e as vendedoras; no celular, Faturamento / Cupons / TKM troca o número principal. "Dia a dia" mostra um dia por linha (o mais recente em cima), com a variação contra o mesmo dia da semana do ano anterior (364 dias antes, a data aparece escrita) e o 🎯 % da meta do dia: (meta do mês − vendas da meta até a véspera) ÷ dias de loja aberta que faltavam, a mesma conta da Meta de hoje do Início; na vendedora, o % da parte dela. Na linha de hoje, o dia do ano anterior conta só até a hora da última venda de hoje. O Total é o mesmo do Acumulado.'],
      ['Histórico do CMV e markup', 'Botão Faturamento | CMV | Os dois no Histórico (só para quem vê custo, com uma loja escolhida). CMV (custo das mercadorias vendidas) = o que saiu do estoque nas vendas, a preço de custo: nos meses passados, o custo do dia da venda; no mês em andamento, o de hoje do AppNext. Prêmios a R$ 0,01 entram. Produto com custo R$ 0,00 entra pelo mesmo % das outras vendas (estimado, em vermelho claro) e aparece na lista do aviso. Markup = faturamento ÷ CMV (2,50× = cada R$ 1,00 de custo virou R$ 2,50 de venda). Os dois: barra clara = faturamento, escura = CMV, o % em cima é CMV ÷ faturamento. No Resultado, o mês fechado com as fotos do estoque usa o CMV pelo estoque (com as perdas), por isso pode diferir.', C],
      ['Média do ano anterior', 'Traço longo dourado no Histórico de faturamento e no gráfico por vendedor: a média do mesmo período do ano passado (364 dias antes, para comparar os mesmos dias da semana; com um mês inteiro no filtro, o mesmo mês do ano passado). No gráfico por vendedor é a média da loja, porque a equipe muda de um ano para o outro. As datas estão no subtítulo.'],
      ['% da meta', 'Embaixo do faturamento de cada mês: vendas da meta (chá aromatizado, chá puro e acessórios, sem Espaço Gourmet) ÷ meta do mês, a mesma conta do Início. Verde bateu, vermelho não bateu, amarelo mês em andamento. No vendedor, contra a meta individual da comissão. Toque no % para ver a conta.'],
    ], [
      ['Por que a evolução mensal compara mês com mês e os quadros não?', 'Os quadros seguem o período dos filtros; a tabela é sempre por mês do calendário.'],
      ['Por que o % da meta não bate com faturamento ÷ meta?', 'A meta é contra as vendas da meta, que deixam de fora o Espaço Gourmet e as taxas. A janela do % mostra as duas linhas.'],
    ]],
    ['promocao', 'Vendas', 'Promoção', 'Compara o período escolhido com os dias imediatamente anteriores.', 'Admin, franqueado e gerente com a tela', [
      ['Faturamento, atendimentos e TKM', 'Do período contra o mesmo número de dias logo antes. O rodapé diz de quando a quando.'],
      ['Por vendedora', 'Cada indicador com o valor, a variação e o "antes".'],
    ], [
      ['Como meço uma promoção?', 'Escolha nos filtros exatamente os dias da promoção: a tela compara com os dias logo antes.'],
    ]],
    ['cupons', 'Vendas', 'Cupons', 'Cada venda do período, por dia e cupom, com os itens, a vendedora e o cliente.', 'Admin, franqueado e gerente com a tela', [
      ['Cupons no período', 'Cupons únicos, a mesma conta do Resumo.'],
      ['Com cliente identificado', 'Cupons com CPF ou CNPJ na nota.'],
      ['Valor pago', 'O que os clientes pagaram, já com os descontos (o mesmo faturamento do Resumo). Embaixo: preço cheio − descontos dados = pago.'],
      ['Valor de cada dia, cupom e item', 'Em destaque o valor pago; embaixo, quando houve desconto, o preço cheio riscado e o desconto em R$ e em % do preço cheio. No item, o preço de cada unidade ("2 × R$ 5,90").'],
      ['Total da Lista de itens', 'Só das linhas que estão na lista: acompanha a busca e "Só cupons com desconto".'],
      ['"não conta"', 'Taxa de serviço, item a R$ 0,01 e consumível sem controle aparecem marcados e ficam fora dos totais.'],
    ], [
      ['A soma dos cupons não bate com o faturamento. Por quê?', 'As linhas marcadas "não conta" ficam fora; com elas fora, o total é o mesmo do Resumo.'],
      ['Como acho os cupons em que houve desconto?', 'Toque em "Só cupons com desconto (N)", ao lado de "Recolher" (ou na Lista de itens). Toque de novo para ver todos.'],
    ]],
    ['conferencia', 'Vendas', 'Conferência', 'Dá para confiar nos números? O painel contra o caixa, os cancelados e a situação dos dados.', 'Admin, franqueado e gerente com a tela marcada', [
      ['Por dia', 'O faturamento do painel contra o fechamento do caixa de cada dia. Toque no dia para ver o fechamento completo.'],
      ['Cancelados', 'Cupons cancelados por vendedora. Só saem das vendas se a loja escolher isso.'],
      ['Saúde dos dados', 'Quando chegou a última atualização de cada fonte (vendas, estoque, notas, fidelidade).'],
    ], [
      ['Dá para mandar o fechamento do dia de novo?', 'Sim: no dia, "✉ Reenviar" (admin e franqueado).'],
    ]],
    ['orcamento', 'Vendas', 'Orçamento', 'Pedidos de empresas: monte, imprima ou mande pelo WhatsApp e acompanhe até virar venda.', 'Só admin e franqueado', [
      ['Em aberto', 'Orçamentos enviados que ainda não foram aprovados nem perdidos.'],
      ['Aprovados', 'Orçamentos que viraram venda.'],
      ['Taxa de conversão', 'Aprovados ÷ (aprovados + perdidos).'],
      ['Margem bruta e líquida', 'Na montagem do orçamento, pelo custo de hoje.', C],
      ['Livres em estoque', 'O saldo menos o que já está reservado para outra encomenda.'],
      ['Emitido em e Válido até', 'O dia em que o orçamento foi enviado ao cliente (ou mudado depois disso) e a validade a partir dele. Rascunho sai com a data de hoje.'],
      ['Reserva no estoque', 'Itens do orçamento aprovado com o mesmo código do estoque ficam separados até "Entregue" ou "Liberar a reserva". Faltam = reservado − saldo, e isso entra no Pedido.'],
    ], [
      ['O que acontece quando o cliente aprova?', 'Os produtos ficam reservados no estoque (🔒): o Estoque e o Pedido contam só o que sobra livre, e as mensagens não oferecem o que está separado. Ao entregar, marque "Entregue".'],
    ]],
    ['hoje', 'Clientes', 'Hoje', 'Quem contatar hoje e por quê: uma mensagem por cliente, pelo WhatsApp da loja.', 'Admin, franqueado e gerente com a tela Clientes', [
      ['Lista do dia', 'Clientes com um motivo para contatar hoje (sumindo, aniversário, hora de repor…). Cada um aparece uma vez, com o motivo mais importante.'],
      ['WhatsApp', 'Abre a conversa com a mensagem pronta. Antes, o painel confere se o cliente pode receber.'],
      ['Desfazer', 'Tocou sem querer? Dá para desfazer em até 10 segundos.'],
    ], [
      ['Por que não consigo mandar para um cliente?', 'Ele já recebeu dentro do intervalo da loja, pediu para não receber ou está na fila do robô. O painel explica qual.'],
      ['Dois clientes usam o mesmo celular e um não quer mensagens. E o outro?', 'Também não recebe, nem pela equipe nem pelo robô: o "não quer" vale para o número. A ficha do outro diz de quem é o pedido. Volta quando você marcar "Voltou a aceitar" na ficha de quem não queria.'],
      ['De onde vem essa lista?', 'É a mesma conta da Campanha Resumo diário do robô do WhatsApp.'],
      ['Por que um cliente sumido não aparece de novo?', 'O mesmo motivo só volta ao mesmo cliente depois de 120 dias ("Não pode perder", "Em risco" e "Precisa de atenção" contam como um motivo só: o cliente sumiu). Um motivo diferente, como aniversário ou hora de repor, sai depois do intervalo da loja. Vale para a lista do Hoje e para o robô.'],
    ]],
    ['clilista', 'Clientes', 'Lista de clientes', 'Cada cliente com a ficha, os cupons e os itens; segmentos para saber quem contatar.', 'Admin, franqueado e gerente com a tela Clientes', [
      ['Quem contatar', 'Os 4 números do topo filtram a lista ao tocar (de novo, tira): Contatar hoje (aniversário na semana, sumidos, hora de repor e pontos vencendo, sem quem recebeu mensagem no intervalo da loja ou não quer), Bons sumindo (grupos Não pode perder + Em risco), Pontos vencendo (em 30 dias, com o total de pontos) e Aniversário (próximos 7 dias). Contam os clientes dos filtros, sem a busca e sem o Segmento/Grupo escolhido.'],
      ['Segmento', 'Caixa de escolha com quantos clientes cada opção mostra (Contatar hoje, VIP, Fiéis…); a explicação do escolhido aparece embaixo, com "✕ limpar".'],
      ['Total e por visita', 'Total = o que o cliente gastou no período e nos filtros; por visita = total ÷ visitas.'],
      ['Sem cadastro no FIXE', 'Deu o CPF na nota mas não está no FIXE. "Só com cadastro no FIXE" esconde essas linhas.'],
      ['Grupos (RFM)', 'Nota de 1 a 5 em recência (há quanto tempo veio), frequência e valor nos últimos 12 meses, comparados com os outros clientes da loja. Campeão precisa de 3 compras ou mais no ano e Leal de 2 ou mais: uma compra grande sozinha não basta.'],
      ['Ficha do cliente', 'Compras, cupons, itens, celular e o histórico de mensagens.'],
    ], [
      ['Como a compra é ligada ao cliente?', 'Pelo CPF na nota. Sem CPF na nota, pela compra lançada no programa de fidelidade naquele dia.'],
    ]],
    ['clientes', 'Clientes', 'Indicadores de clientes', 'A base de clientes, o retorno das ações e o perfil de quem compra.', 'Admin, franqueado e gerente com a tela Clientes', [
      ['Clientes identificados', 'Clientes com compra identificada no período, o faturamento deles e as visitas por cliente.'],
      ['Clientes bons sumindo', 'Grupos "Não pode perder" e "Em risco": compravam bem e estão sumindo.'],
      ['Vendas com CPF', 'Cupons com o CPF do cliente ÷ todos os cupons.'],
      ['Recompra em 90 dias', 'Dos clientes do período, quantos compraram de novo em até 90 dias (só quem já teve o prazo inteiro).'],
      ['Retorno das campanhas', 'O mesmo número da tela Campanhas.'],
      ['Fidelidade', 'Quantos resgataram, quem resgatou voltou e prêmios × venda a mais.'],
      ['Qualidade do cadastro', 'Só admin e franqueado. Todos os clientes do cadastro: completo = celular que recebe WhatsApp, nascimento de verdade, cidade, e-mail e nome completo. Cada problema abre a lista para corrigir no FIXE.'],
      ['Conferência dos dados', 'No fim, recolhida: a ligação das compras do programa de fidelidade com os cupons.'],
    ], [
      ['Corrigi o cadastro e o cliente continua na lista. Por quê?', 'O painel lê o cadastro do FIXE: o cliente sai da lista depois da próxima importação do FIXE.'],
      ['Cada quadro segue os mesmos filtros?', 'Não: a linha embaixo de cada seção diz a quais filtros ela responde.'],
    ]],
    ['campanhas', 'Clientes', 'Campanhas', 'Monte uma lista de clientes, escreva a mensagem, envie e veja quem voltou a comprar.', 'Admin, franqueado e gerente com a tela Clientes', [
      ['Faturamento do retorno', 'Compras de quem recebeu a mensagem, depois da hora do envio (no mesmo dia, se a venda tem hora) até o fim do prazo da campanha. Cada compra conta uma vez, mesmo se a pessoa recebeu duas campanhas.'],
      ['Voltaram', 'Clientes que receberam e compraram dentro do prazo. Toque no número (ou no faturamento) para ver quem voltou: uma linha por cliente, com CPF, campanha recebida, quantos dias depois da mensagem comprou (🛒, verde até 3 dias, amarelo de 4 a 7, azul 8 ou mais), há quantos dias estava sem comprar quando voltou (contando também as compras antigas que só estão no FIXE; "primeira compra" só quando não há nenhuma), total e as compras em linha do tempo (mensagem com dia e hora → dias depois → compra com dia, hora, cupom e valor); no topo, em até quantos dias a metade dos clientes comprou e quantos em cada faixa. Tocando no cliente, abre a ficha.'],
      ['Taxa de retorno', 'Cada cliente é medido no prazo da primeira mensagem que recebeu no período: voltou se comprou dentro dele. Voltaram ÷ receberam, só com quem já teve esse prazo inteiro. O efeito é comparado campanha por campanha com quem ficou sem mensagem na mesma lista, e junto pela média. Com menos de 20 prazos fechados, aparece a parcial (voltaram no prazo da primeira mensagem ÷ receberam), marcada "parcial".'],
      ['Voltaram (lista de campanhas)', 'Na lista das campanhas, soma todas as listas da campanha (todo dia, semana ou mês), cada cliente uma vez.'],
      ['Grupo de comparação', 'Nas listas com 50 clientes ou mais, 10% ficam sem mensagem: mostra quanto a mensagem fez diferença.'],
      ['Não enviadas', 'Quem saiu da fila sem receber, da lista atual de cada campanha (não só de hoje), com o motivo. No quadro do robô, o número grande são só as que pedem ação (sem WhatsApp, sem celular, outros); em cinza, as que ficaram de fora de propósito (já recebeu, esperando estoque, não quer). O total é o mesmo da aba.'],
      ['Ontem (robô)', 'Quantas mensagens o robô mandou no dia anterior, quantos clientes pulou e por quê, e quando parou dentro do horário de envio (sem clientes para enviar, pausado, máximo do dia…).'],
    ], [
      ['Qual chá aparece na mensagem?', 'Se a campanha procura um produto, grupo ou tipo de chá, {cha} é o chá da busca que cada cliente levou. Sem essa busca, é o chá favorito dele. Confira em "Como fica para…" antes de salvar.'],
      ['O robô manda sozinho?', 'Só nas campanhas marcadas "Enviar pelo robô", no horário e no ritmo das configurações, com as mesmas travas do envio manual.'],
      ['Cliente sem WhatsApp atrasa o robô?', 'Não: o pulado não gasta o máximo do dia, e depois de um número sem WhatsApp o robô tenta o próximo cliente em 1 a 2 minutos. 5 seguidos pausam o robô para conferir.'],
      ['Mandei à mão e o número não tinha WhatsApp. Conta no retorno?', 'Não, se você avisar: logo depois de enviar aparece "O número não tem WhatsApp" (e na lista da campanha, em cada enviada à mão, "não tem WhatsApp"). A mensagem passa para Não enviadas · Sem WhatsApp, sai de "Quem voltou" e a marca de contatado é desfeita. Sem o aviso, o painel não tem como saber.'],
      ['Compra no mesmo dia do envio conta?', 'Sim, se foi depois da hora em que a mensagem saiu (pela hora da venda no AppNext). Antes da mensagem, ou venda sem hora, não conta.'],
    ]],
    ['conversas', 'Clientes', 'Conversas', 'As conversas do WhatsApp da loja, ligadas aos clientes.', 'Admin e franqueado; gerente e vendedora quando o administrador libera (Configurações → Usuários → WhatsApp)', [
      ['N sem resposta', 'Mensagens do cliente depois da última resposta da loja. Agradecimento, "ok", emoji, figurinha e pedido para parar não contam.'],
      ['Responder', 'Só texto, pelo número da loja. Resposta com mais de 2.000 caracteres (o limite do WhatsApp) sai em várias mensagens seguidas, cortadas entre os chás; o botão mostra quantas ("Enviar (3)").'],
      ['Ficha do cliente', 'Nome, chá favorito, última compra, quem atende e pontos de quem está na conversa. Gerente e vendedora liberados veem a ficha, mas não abrem o cadastro nem ligam o número a outro cliente.'],
      ['Fotos e áudios', 'Buscados no WhatsApp só ao tocar; não ficam guardados no painel.'],
      ['Este número é de…', 'Liga o número a um cliente que trocou de celular: passa a valer em todo o painel.'],
      ['📦 No estoque', 'Os produtos da loja citados nas últimas mensagens do cliente (aceita parte do nome e erro de digitação) com o que dá para vender: saldo do AppNext menos o reservado para encomendas, granel em kg e envasado em unidade. Pouco = chá a granel abaixo de 700 g.'],
      ['🌿 com … / ✨ …', 'Quando o cliente pergunta por um ingrediente ("com camomila") ou por um efeito ("pra dormir", "sem cafeína"), a lista dos chás que têm esse ingrediente na ficha do site da Tea Shop ou essa funcionalidade no catálogo, com o estoque de cada um. 🎯 junta as duas coisas quando o cliente pediu as duas.'],
    ], [
      ['A cliente respondeu marcando uma mensagem. Onde vejo qual foi?', 'Em cima da resposta dela aparece a mensagem marcada (↩ de quem é e o começo do texto), como no WhatsApp. Toque nela para ir até a mensagem na conversa. Mensagem marcada mais antiga que as guardadas no painel mostra só o que o WhatsApp mandou.'],
      ['De onde vem o preço do produto na conversa?', 'Da tabela de preços do AppNext (preço cheio, sem desconto). Quando o código do estoque e o da tabela diferem só por uma letra no fim (65372 e 65372C), ou o produto só bate pelo nome, o painel acha do mesmo jeito. Sem preço na tabela, usa o da última venda; sem nenhum dos dois, aparece "sem preço".'],
      ['Marquei dois e saiu só uma foto. Por quê?', 'Só sai foto do produto que tem foto no site da Tea Shop. O que não tem (aparece "sem foto" na lista) vai como texto para a caixa de resposta: confira e toque em Enviar.'],
      ['Procurei "mug" e não apareceram todas. Como vejo todas?', 'O painel mostra primeiro as que têm estoque. Quando há mais parecidos do que cabe nos botões, aparece o botão "🔎 … N produtos": toque nele para ver a lista com todos (rola), os com estoque em cima, e marque quantos quiser para responder.'],
      ['O cliente perguntou se tem um chá. Como vejo o estoque?', 'Abra a conversa: o painel marca o nome do produto na mensagem e mostra embaixo uma linha "📦 No estoque" fechada, em dourado com o selo NOVO enquanto você não abriu. Toque em "▾ Abrir" para ver quanto tem e o preço (o dourado some); o "—" ao lado do ✕ (minimizar, como no Windows) fecha de novo. "Responder temos" escreve a resposta na caixa para você conferir e enviar. Se acabou, "Anotar na lista de espera" abre a Lista de espera com o cliente e o produto. Não achou? Use "🔎 outro".'],
      ['A consulta do "📦 No estoque" fica na tela para sempre?', 'Não: ela some sozinha 2 dias depois da última mensagem do cliente. Se já passou antes disso, toque no ✕ do quadro: fecha até o cliente escrever de novo. Para consultar mesmo assim, use "📦 Consultar o estoque".'],
      ['Depois que respondi, o quadro do estoque fica pequeno. Como abro de novo?', 'Quando a loja já respondeu a pergunta, o "📦 No estoque" vira uma linha ("… · respondido"). Toque em "abrir" para ver tudo de novo. No "🔎 outro" dá para procurar também por ingrediente ("hibisco") ou efeito ("dormir").'],
      ['Como mando o preço de outros pacotes (50 g, 250 g, 1 kg)?', 'Com "com preço" marcado, toque nos tamanhos que quer mandar: cada um entra com o valor da tabela de preços da loja (não é o preço do site). Só aparecem os pacotes que a loja tem cadastrados. A escolha fica guardada neste aparelho.'],
      ['O cliente perguntou o que vai no chá. Como mando a descrição?', 'Procure o chá (pelo nome na mensagem ou no "🔎 outro") e marque em "na resposta:" o que quer mandar: sobre, ingredientes, benefícios ou modo de preparo, tirados da ficha do site da Tea Shop. Toque em "Responder \"temos\"": vai tudo para a caixa, para você conferir.'],
      ['Por que aparecem asteriscos na resposta?', 'É o negrito do WhatsApp: *Rooibos Paradise* chega ao cliente em negrito, sem os asteriscos. O painel põe assim o nome do chá e os títulos da descrição (Ingredientes, Benefícios, Modo de preparo).'],
      ['O cliente está esperando um chá. Como sei?', 'Ao abrir a conversa de quem está na Lista de espera aparece a etiqueta "⏳ Esperando N produtos" (verde quando algum já chegou), mesmo que ele não fale do chá. Toque nela para ver cada produto, quando pediu e a situação; no que chegou, "Avisar que chegou" manda o aviso da Lista de espera pelo WhatsApp da loja, depois de você conferir o texto.'],
      ['Dá para oferecer vários chás que achei no "🔎 outro"?', 'Sim: quando a busca acha mais de um produto, aparece a lista com caixinhas. Marque quantos quiser; o que você marcou continua marcado (em "Marcados antes") quando busca outra coisa. Depois toque em "Responder com os escolhidos" ou em "📷 Enviar com foto".'],
      ['Como mando o chá com foto?', 'Marque o chá (ou vários) e toque em "📷 Enviar com foto": sai uma foto de cada chá, a do site da Tea Shop, com o nome, o preço (se "com preço" estiver marcado) e as partes da ficha escolhidas na legenda. Você confere antes; chá sem foto no site vai para a caixa de resposta.'],
      ['Dá para responder sem o preço?', 'Sim: desmarque "com preço" ao lado do botão de responder. A escolha fica guardada neste aparelho até você marcar de novo.'],
      ['Demora para a mensagem do cliente aparecer?', 'A tela se atualiza sozinha a cada 4 segundos (dá para mudar de 3 a 60 na configuração do robô: Clientes → Campanhas → "Conectar e configurar" → "Atualizar as Conversas a cada"). Se você estiver escrevendo uma resposta, só as mensagens mudam: o texto, o cursor e o teclado ficam onde estão.'],
      ['O cliente perguntou "tem chá com camomila?". Como respondo?', 'Abra a conversa e toque em "🌿 com camomila": aparecem os chás com camomila e quanto tem de cada (os dois primeiros com estoque já vêm marcados). Marque os que quer oferecer e toque em "Responder com os escolhidos": a mensagem com nome e preço fica na caixa para você conferir e enviar.'],
      ['Como mando o link do catálogo para o cliente?', 'Toque em "📖 Catálogo", em cima da caixa de resposta, e escolha "Catálogo da loja" ou "☕ Espaço Gourmet" (abre direto na aba do EG, com os preços): o link entra na resposta com uma frase curta, e só sai quando você tocar em Enviar. "Só copiar o link" põe na área de transferência. Aparece para quem tem a tela Compartilhar catálogo. "Ver cliente" e "É outro cliente?" ficam em "👤 Ficha", no topo.'],
      ['As mensagens de hoje não aparecem, mas o WhatsApp está conectado. O que faço?', 'Toque em "⟳ Religar o WhatsApp", no fim da lista: o robô fecha e abre de novo o WhatsApp da loja com a sessão salva (sem QR, sem apagar nada) e traz as mensagens que faltaram em uns 2 minutos. O robô também confere sozinho de 3 em 3 minutos e religa quando percebe. Nunca use "Desconectar" para isso: ele apaga a sessão e as conversas.'],
    ]],
    ['espera', 'Clientes', 'Lista de espera', 'Cliente pediu um produto que acabou? Anote aqui e avise quando chegar.', 'Toda a equipe (gerente com a tela)', [
      ['Chegaram · avisar', 'Pedidos cujo produto chegou numa nota de entrada: a mensagem já vem pronta.'],
      ['Esperando', 'Pedidos anotados que ainda não chegaram.'],
      ['Voltaram para comprar', 'Clientes avisados que compraram depois.'],
    ], [
      ['Como o aviso sai?', '"Avisar pelo WhatsApp" mostra a mensagem para conferir e, ao tocar em Enviar, ela sai pelo WhatsApp da loja ligado ao painel e fica em Clientes → Conversas. Se o WhatsApp da loja não estiver ligado, o painel oferece abrir no WhatsApp Web, como antes. "Abrir conversa" abre a conversa em Clientes → Conversas (quem não tem as Conversas abre no WhatsApp Web).'],
      ['Quando um pedido vira "chegou" sozinho?', 'Quando entra uma nota de entrada com o produto ou quando o estoque volta. No chá a granel, só conta o próprio chá (não o pacote nem o sachê) e com pelo menos 100 g na loja; se marcou "chegou" pelo estoque e o chá zerou de novo, o pedido volta a esperar.'],
      ['Posso avisar quem já recebeu outra mensagem?', 'Sim: o aviso de chegada foi pedido pelo cliente. Só "não quer mensagens" trava.'],
      ['O que faz "⭐ Pedir no próximo pedido"?', 'Vem marcado: o cliente quer comprar, então o produto entra em Estoque → ⭐ Sugestões para quem faz o pedido (se já tiver estrela, o cliente se junta a ela). Desmarque quando ele só quer saber quando chega. Cancelar o pedido tira a estrela, se ninguém mais estiver esperando.'],
    ]],
    ['premios', 'Clientes', 'Prêmios da fidelidade', 'O que o cliente pode resgatar com os pontos e quantos pontos custa cada prêmio.', 'Toda a equipe (só o administrador muda a lista)', [
      ['Pontos', 'Quantos pontos da fidelidade o prêmio custa, como no sistema da franquia.'],
      ['Pontos do cliente', 'Mostra só os prêmios que o cliente consegue levar: pontos do prêmio ≤ pontos digitados.'],
      ['Na loja', 'Tem, pouco ou acabou: saldo livre do AppNext menos o reservado. No chá a granel, tem quando o saldo dá pelo menos um pacote do prêmio (50 g).'],
      ['Com estoque nesta loja', 'Dos prêmios ligados, quantos não estão "acabou".'],
      ['Menor resgate', 'O prêmio que custa menos pontos da lista.'],
    ], [
      ['Quem muda a lista?', 'Só o administrador, quando o sistema da franquia muda: "Importar planilha do sistema" (o relatório de prêmios em .xlsx) mostra o que entra, sai e muda antes de salvar; também dá para mudar os pontos na linha, ligar/desligar ou tirar um prêmio. A lista é a mesma para todas as lojas.'],
      ['Como ofereço os prêmios na conversa do WhatsApp?', 'Na conversa, toque em "🎁 O que dá para resgatar": vem com os pontos do cliente, dá para filtrar por chá, funcionalidade ou ingrediente; marque os prêmios e "Escrever na resposta" põe a lista na caixa. Confira e envie: nada sai sozinho.'],
      ['Dá para mandar a foto do prêmio?', 'Sim: na mesma janela, "📷 Enviar com foto" manda uma foto de cada prêmio marcado (a foto do site da Tea Shop; o pacote do chá usa a foto do chá) com o nome e os pontos na legenda. Antes de sair, o painel mostra a lista e pede confirmação. O que não tem foto no site vai na caixa de resposta. Cada foto leva alguns segundos. "com os ingredientes dos chás" põe os ingredientes (ficha do site) na lista e na legenda.'],
      ['Por que alguns prêmios aparecem em cima, com ⭐?', 'São os que o cliente mais compra: o painel soma tudo o que ele já comprou (histórico inteiro) de cada chá da lista, em qualquer tamanho, e mostra do mais comprado para o menos, com "comprou 450 g em 2 vezes · última …". O primeiro já vem marcado. Os resgates da fidelidade não contam e nunca aparece valor. Quem não vê as compras do cliente (vendedora) vê a lista sem essa parte.'],
      ['Por que o prêmio do chá aparece como 50G?', 'No sistema da franquia o prêmio do chá é o pacote de 50 g (o código do chá mais 1). O painel olha o estoque do chá a granel e confere se dá um pacote.'],
    ]],
    ['comissionamento', 'Equipe', 'Comissionamento', 'Metas, comissões, premiações e royalties do mês.', 'Admin, franqueado e gerente com a tela', [
      ['Vendas da meta', 'Chás e acessórios do mês, sem o Espaço Gourmet, com a barra até a meta e a marca de onde deveria estar: dias de loja aberta já completos ÷ dias de loja aberta do mês.'],
      ['Projeção do mês', 'Onde as vendas da meta fecham no ritmo de agora.'],
      ['Total a pagar', 'Comissões + premiações + quem bateu a meta individual.'],
      ['Comissão por vendedora', 'Cada categoria com o vendido, a meta e a comissão.'],
      ['Feriados do mês', 'Horas de cada pessoa em cada feriado. "Acerto": banco de horas (entra em dobro no saldo: 6h = +12h) ou pagar no fechamento (também em dobro: 6h = 12h a pagar); tocar no selo da pessoa troca só para ela.'],
    ], [
      ['E se eu escolher só uma semana?', 'A comissão continua pela meta do mês; a tela mostra a meta daquele período.'],
      ['A venda sem vendedor gera comissão?', 'Não. A linha SEM VENDEDOR aparece só para conferir: não gera comissão nem premiação, com ou sem rateio.'],
      ['O feriado vai para o banco ou é pago?', 'O padrão está em Movimento e escala → Equipe e regras. No cartão de feriados dá para mudar o dia todo ou só uma pessoa. O e-mail e o PDF do fechamento mostram o que foi para o banco e o que é para pagar.'],
    ]],
    ['minha', 'Equipe', 'Minha comissão', 'A meta e a comissão de cada vendedora (a vendedora vê só a dela).', 'Toda a equipe', [
      ['Sua meta de hoje', 'A sua parte da meta de hoje.'],
      ['A receber', 'A comissão estimada até agora. Quem só vendeu no Espaço Gourmet no mês vê a gorjeta.'],
      ['Você vendeu', 'Suas vendas da meta, com a barra até a sua meta individual e a marca do esperado (dias de loja aberta completos ÷ dias de loja aberta do mês).'],
      ['Se continuar neste ritmo', 'Onde você fecha o mês no ritmo de agora.'],
    ], []],
    ['mapa', 'Equipe', 'Movimento e escala', 'A escala do mês, o movimento da loja por hora e as regras que montam a escala.', 'Admin, franqueado e gerente com a tela', [
      ['Horas necessárias', 'Horas de atendimento que o movimento da loja pede.'],
      ['Horas da equipe', 'Horas que a escala do mês cobre.'],
      ['Equipe', 'Quantas pessoas: o ideal e o mínimo.'],
      ['Movimento por hora', 'Cupons de cada hora de cada dia da semana.'],
      ['Jornada por dia', 'Carga da semana ÷ dias de trabalho da escala (6x1: 6, 5x2: 5, 4x3: 4). Ex.: 44h na 6x1 = 7h20 por dia.'],
      ['Intervalo', 'Acima de 7h de trabalho no dia: o intervalo cheio (1h); de 4h a 7h, o intervalo curto (Equipe e regras). A pessoa fica na loja a jornada + o intervalo. No mesmo dia, cada pessoa sai para o intervalo num horário diferente.'],
      ['Deveria trabalhar', 'No resumo do mês da escala, por semana inteira: a carga semanal em cada semana que termina no mês (tirando 1/7 por dia de férias ou feriado com a loja fechada). A semana que cruza a virada conta no mês em que termina, com os dias dos dois meses. Embaixo das horas líquidas, quanto falta ou sobra; ao lado, o saldo do banco em dois números: o do mês / o total (o primeiro é o que entrou e saiu do banco no mês; o segundo, o saldo de hoje somando todos os meses).'],
      ['Banco de horas', 'Saldo de cada pessoa: + feriados no banco (×2) e lançamentos a crédito; − folgas pelo banco (a jornada) e horas devidas. Positivo = a loja deve; negativo = a pessoa deve.'],
    ], [
      ['Quais modelos de escala existem?', 'Livre (uma semana que se repete), Rodízio de domingo com a segunda (quem folga no domingo folga também na segunda) Rodízio só do domingo (o domingo gira e a outra folga da semana é escolhida pelas regras) e Duas folgas seguidas (5x2: quem folga no domingo folga também na segunda; quem trabalha no domingo folga segunda e terça; na segunda ninguém da escala trabalha). Fica em Equipe e regras → Modelo.'],
      ['A diferença da escala entra no banco de horas?', 'Só se você mandar: na Escala do mês, embaixo do Resumo do mês, "Lançar a diferença final do mês no banco" (a qualquer momento, até no mês em andamento). A diferença de cada pessoa (horas líquidas − deveria trabalhar) vira um lançamento no último dia do mês (no mês em andamento, no dia de hoje). Se a escala mudar depois, aparece "A escala mudou desde então" com "Atualizar no banco", que substitui o lançamento do mês (nunca soma duas vezes); "desfazer" tira.'],
      ['Dá para zerar o banco de horas ou trazer o saldo de antes?', 'Sim, na aba Banco de horas (admin e franqueado). "Zerar a partir de…": o saldo de todos recomeça do zero na data escolhida; o que veio antes fica guardado e dá para desfazer. "Importar saldos de antes": o saldo que cada pessoa trazia (de uma planilha, por exemplo) entra numa data, como "Saldo trazido de antes" no extrato.'],
      ['Se eu trocar o feriado de banco para pagar, o saldo muda?', 'Muda na hora: o saldo é recalculado sempre que a tela abre, pelo acerto de cada feriado (cartão de feriados do Comissionamento). Banco soma as horas em dobro no saldo; pagar tira do banco e leva as horas, também em dobro, para o fechamento como "Feriados a pagar".'],
      ['Em que dias a loja não abre?', 'Em 25/12 (Natal), 01/01 e 01/05 a loja fica fechada: a escala não põe ninguém e esses dias não contam na meta. Para abrir num desses dias, defina o horário da própria data na tela Feriados.'],
      ['Por que aparecem dias de outro mês mais claros?', 'Na virada do mês a semana aparece inteira: os dias do mês vizinho vêm mais claros, com a escala daquele mês (a mesma sequência do rodízio). Eles não entram nas horas deste mês. Dá para ajustar ali mesmo: o "Salvar ajustes" grava também no mês vizinho.'],
      ['Alguém pode trabalhar 7 dias seguidos?', 'Não: o painel monta a escala com no máximo 6 dias seguidos, também na virada da semana. Isso vale mais que o máximo de folgas por dia; quando não cabe, a escala avisa (com 3 pessoas e o rodízio de domingo, a semana começando na segunda costuma resolver).'],
      ['Por que a folga fixa mudou de dia?', 'O máximo de pessoas de folga no mesmo dia e o mínimo de pessoas na loja valem mais que a folga fixa. Se o dia já está cheio, a folga vai para outro dia da semana, e a escala mostra o motivo ao passar o dedo na folga.'],
      ['Como funciona o banco de horas?', 'Aba Banco de horas: feriado no banco entra em dobro; "Folga pelo banco" na escala desconta a jornada do dia; lançamentos com motivo valem para o resto. Compensa do mais antigo. A hora que a pessoa deve vence em 6 meses (ou 12, nas regras) e some; o crédito dela não vence: o painel avisa para dar a folga ou pagar.'],
      ['Posso usar a escala 4x3?', 'Pode: 4 dias de trabalho e 3 folgas. A jornada passa de 8h por dia e precisa de acordo de compensação; o painel avisa se passar de 10h, o máximo da CLT.'],
      ['O horário da loja (ou a equipe) vai mudar a partir de um mês. Como faço sem perder a escala passada?', 'Em Equipe e regras, no topo, escolha o mês em "Novas regras a partir deste mês" e clique: o painel copia as regras de agora e você muda só o que for diferente (horário, carga, pessoas). Salve. Esse mês e os seguintes usam as regras novas; os de antes continuam com as antigas. A Escala do mês de cada mês usa as regras dele (dá para montar a de janeiro já em dezembro), e a meta de hoje, os feriados e o horário do robô do WhatsApp também. "Excluir estas regras" volta os meses ao que era.'],
      ['Entrou uma pessoa nova. Ela aparece nos meses de antes?', 'Não, se você preencher "Na escala desde" em Equipe e regras: antes dessa data ela aparece com "—" na Escala do mês, sem turno, e não conta em "Deveria trabalhar", na diferença do mês, no banco de horas nem na meta de hoje. Os turnos das outras pessoas nesses dias não mudam sozinhos (como nas férias): ajuste o dia se precisar. Vazio = está desde sempre.'],
      ['As férias não aparecem na escala ou a pessoa não entra na meta de hoje. Por quê?', 'O nome na escala precisa achar o vendedor do AppNext. Em Equipe e regras, escolha o "Vendedor no AppNext" da pessoa (embaixo do nome aparece "AppNext: …"; o aviso diz quando o nome não acha ninguém).'],
    ]],
    ['checklist', 'Equipe', 'Checklist', 'Abertura e fechamento: marque cada item quando fizer.', 'Toda a equipe', [
      ['Itens', 'Cada item marcado guarda o nome e a hora.'],
      ['Últimos dias', 'Como foram os checklists dos dias anteriores; o resumo vai no e-mail de fechamento.'],
    ], []],
    ['rentab', 'Produtos', 'Rentabilidade', 'Quanto cada produto deixa depois do custo e das despesas.', 'Admin, franqueado e gerente com a tela', [
      ['Lucro bruto', 'Venda − Simples − custo do que foi vendido.', C],
      ['Margem de contribuição', 'Lucro bruto − despesas variáveis (maquininha, royalties, comissões).', C],
      ['Lucro com fixos', 'Margem de contribuição − a parte das despesas fixas.', C],
      ['Classe', '⭐ Estrela, 👍 Joia, 📦 Volume e 💤 Peso morto, pelas margens mínima e alvo da loja.', C],
      ['Total dos Produtos', 'Com uma classe escolhida ou uma busca, soma só os produtos da lista.', C],
    ], []],
    ['precos', 'Produtos', 'Preços', 'Reajustes de custo e de venda de cada produto e o efeito.', 'Admin, franqueado e gerente com a tela', [
      ['Perderam margem', 'Produtos cujo custo subiu mais que o preço.', C],
      ['Custo alterado e venda alterada', 'Produtos com reajuste no período dos filtros. Em Custo alterado, "Efeito no período" = cada venda × (custo do dia − custo de antes): quanto a loja pagou a mais (ou a menos) pelo que vendeu.', C],
      ['Caixa ≠ sistema', 'Produtos vendidos no caixa por um preço diferente do cadastro.'],
      ['Margem com fixos', 'Margem bruta − despesas variáveis (Simples, comissão, royalties e marketing, maquininha, custos em %) − custos fixos rateados, no preço e no custo de agora. A mesma conta da Rentabilidade; embaixo, a margem de contribuição (sem os fixos).', C],
    ], []],
    ['kits', 'Produtos', 'Kits e Sets', 'O que vai dentro de cada kit, set ou pack: os itens e os chás de dentro entram no custo da Rentabilidade, dos Preços e do Resultado e no ritmo de venda do Pedido. O saldo do estoque não muda: é sempre o do AppNext.', 'Admin, franqueado e gerente com a tela', [
      ['Kits com montagem', 'Os do AppNext (a Composição dos Produtos Compostos, lida pelo robô uma vez por semana) e os feitos aqui. Pacote de chá a granel (50 g, 100 g…) não entra: o painel já calcula pela matéria-prima e a embalagem.'],
      ['Custo', 'Custo de 1 kit hoje = soma de cada item × o custo dele no estoque. Itens marcados "é opção": a média das opções × quantos a cliente leva. Chás à escolha da loja: gramas × o custo médio do quilo dos chás a granel que a loja mais vendeu em 90 dias. Nos meses passados, o custo de cada item naquela data.', C],
      ['Margem bruta', '(Preço de venda − custo do kit) ÷ preço. Preço do cadastro do AppNext; sem cadastro, o preço médio vendido em 90 dias.', C],
      ['Sem custo completo', 'Algum item da montagem está sem custo no estoque: o kit fica sem custo e aparece em "Sem custo" da Rentabilidade.'],
      ['Parecem kit, sem montagem', 'Vendidos em 90 dias com set, kit, pack, box, caixa, combo ou presente no nome e sem montagem.'],
    ], [
      ['O kit muda de campanha para campanha. E o passado?', 'Toda montagem tem "vale a partir de": as vendas de antes continuam com a montagem de antes. Quando a composição muda no AppNext, o robô guarda a nova a partir do dia da leitura.'],
      ['O set é montado na loja com os chás que a equipe escolhe. Como faço?', 'Em "Chás à escolha da loja" diga quantos chás e quantos gramas de cada (ex.: 3 de 20 g). O custo usa o quilo médio dos chás que a loja mais vende, e, no Pedido, a venda conta para esses chás na mesma proporção.'],
      ['Para que serve "é opção"?', 'Para quando a cliente escolhe entre algumas opções (ex.: 2 chás entre 5 sabores): coloque os 5, marque "é opção" e diga em "Das opções marcadas, leva" 2 a 2. O valor usa a média dos 5 × 2. Kit com itens sempre iguais: deixe tudo desmarcado.'],
      ['A equipe escolhe os minitins na hora. Como faço?', 'Em "Minitins à escolha da loja" diga quantos minitins vão no kit. O valor usa a média dos minitins que a loja mais vende (sem venda, os que têm saldo), e, no Pedido, a venda conta para esses minitins na mesma proporção.'],
      ['A montagem tira do estoque?', 'Não. O saldo do estoque é sempre o do AppNext. A montagem só conta, no Pedido e no ritmo de venda, quanto de cada item saiu com os kits vendidos (para sugerir a compra certa).'],
      ['O próprio produto do kit (a caixa) está no estoque. Entra?', 'Coloque a caixa como item da montagem (1 unidade): com montagem, o custo do kit é só o da montagem.'],
      ['Um composto do AppNext não é kit para a loja.', 'Na linha do kit (ou dentro da montagem), use "Tirar das contas": o custo volta a ser o do próprio produto.'],
    ]],
    ['site', 'Produtos', 'Site', 'Preços do e-commerce comparados com os da loja. Consulta todo dia às 10h.', 'Admin, franqueado e gerente com a tela', [
      ['Produtos no site', 'Produtos do e-commerce ligados aos da loja.'],
      ['Em promoção no site', 'Com preço promocional hoje.'],
      ['Preço diferente', 'Preço do site diferente do preço da loja.'],
      ['Mudou em', 'Escolha um dia para ver só o que mudou nele.'],
    ], []],
    ['estoque', 'Estoque', 'Estoque', 'O que falta, o que sobra e o dinheiro parado.', 'Admin, franqueado e gerente com a tela', [
      ['Perdendo por falta', 'Quanto a loja deixa de vender por dia com produtos zerados que vendiam.'],
      ['Para repor', 'Produtos abaixo do mínimo.'],
      ['Estoque a custo', 'Valor do estoque, com o parado e o que sobra.', C],
      ['Abas', 'O que repor, Perdendo venda, Parados, Sobrando, Com saldo e Todos.'],
      ['Grupo e Subgrupo', 'Filtram a tabela de Produtos, como no Pedido: o grupo é o mesmo do filtro das Vendas e o subgrupo vem do cadastro de preços do AppNext. As abas passam a contar só o filtrado.'],
      ['Fora de linha', 'Indisponível no site de pedidos há 90 dias ou mais: liquidar.'],
      ['Livre', 'Saldo − 🔒 reservado para encomenda. Para repor, Dura e Pedir usam o livre, e o Pedir soma o que falta da encomenda.'],
      ['Cobertura', 'A meta de estoque desta tela (decide Para repor e Sobrando). O tamanho do pedido segue os dias do Pedido.'],
      ['Nota depois da planilha', 'Produto com nota de entrada lançada depois da última planilha do AppNext: o ⓘ mostra qual nota (número, data e tipo).'],
    ], []],
    ['validade', 'Estoque', 'Validade', 'Lotes, datas e o que vence primeiro.', 'Toda a equipe (gerente com a tela)', [
      ['Lotes por validade', 'Lotes vencidos, vencendo em 30 dias e o resto.'],
      ['Chá aberto', 'Vale 6 meses a partir da abertura. Pacote fechado: a validade do pacote.'],
      ['Abas', 'Chá a granel, Envasados e Alimentação.'],
      ['Valor em risco', 'Valor a custo do que vence em breve.', C],
    ], [
      ['Abri um pacote hoje. Como registro?', 'No nome do chá, "Abrir lote".'],
      ['Apareceu "Tem lote sem preencher" ao entrar. O que faço?', 'Alguma nota de entrada tem chá, envasado ou alimentação sem o nº do lote. Quem lança as notas abre Estoque → Notas fiscais em "Lote pendente" ("Preencher agora") e digita o lote e a validade. A janela só avisa, uma vez por entrada, e não bloqueia nada; o aviso fica no Início até preencher.'],
      ['Preenchi o lote e sumiu. Perdi?', 'Não: em "Lote pendente" a nota completa fica marcada "lotes preenchidos ✓" e sai da lista quando você sai da tela; abra em "Todas" para conferir. Se o lote não puder ser salvo, aparece a janela "Não foi salvo" com o motivo. O nº aceita letras, números, espaço e . / - _ , : # º ( ).'],
    ]],
    ['pedido', 'Estoque', 'Pedido', 'O pedido sugerido para a franquia e o robô que monta o carrinho no Sistema de Pedidos.', 'Admin, franqueado e gerente com a tela', [
      ['Seu pedido desta semana', 'O valor do pedido com a barra do limite.', C],
      ['Tudo que precisa', 'O que a loja precisa para os próximos dias, pelo ritmo de venda.'],
      ['Quanto pedir', 'Venda por dia × (dias de entrega + dias do Pedido) − estoque − o que vem no obrigatório − o que já chegou em nota lançada depois da planilha do estoque (📦).'],
      ['Vem junto no site', 'Mug que o site só vende com o infusor: o infusor entra no valor do pedido e na proporção (acessórios), na quantidade da mug arredondada para cima. Só depois que o favorito ou o robô viu a venda conjunta no carrinho.'],
      ['Proporção do pedido', 'No automático, a parte de chás, envasados e acessórios nas vendas do período. A venda de um kit é dividida entre os produtos de dentro, pelo custo de cada um; a embalagem só acompanha.'],
      ['Compras × teto', 'Quanto ainda cabe de compras no mês.', C],
      ['Data comemorativa', 'Vendas da data no ano passado × crescimento da loja, mais o consumo até ela, menos o estoque. Com a data já em andamento, conta só os dias que faltam.'],
      ['Abas', 'Carrinho completo, Pedido obrigatório, Complemento, Verificar e Site de pedidos completo.'],
      ['Montar carrinho no site', 'O robô só coloca no carrinho; quem finaliza o pedido é você, no site.'],
    ], [
      ['Por que o valor do pedido é maior que a soma das linhas?', 'Inclui os infusores que vêm junto das mugs (linha "inclui R$ … de itens que vêm junto").'],
    ]],
    ['notas', 'Estoque', 'Notas de entrada', 'Notas de entrada do AppNext: produtos, quantidades, valores e o que mudou no custo.', 'Admin, franqueado e gerente com a tela', [
      ['Lote e validade', 'Digitados na chegada; validade curta mostra "Incluir na devolução".'],
      ['Sincronizar agora', 'Busca no AppNext o estoque e as notas de entrada da loja (leva alguns minutos). Admin, franqueado e a gerente com esta tela. Se o robô estiver ocupado com outra tarefa ou o pedido não rodar, a tela avisa e o botão volta: é só clicar de novo. O ✓ só aparece quando o estoque e as notas foram lidos.'],
      ['Custo subiu', 'Produtos mais caros que na compra anterior.', C],
      ['Devolução', 'Itens quebrados, faltando ou com validade curta, direto da nota.'],
    ], []],
    ['nfsaida', 'Estoque', 'Notas de saída', 'NF-e emitidas pela loja (vendas com nota, transferências, devoluções), com o XML e o DANFE.', 'Admin, franqueado e gerente com a tela', [
      ['Situação', 'Rascunho, autorizada ou cancelada.'],
      ['Emitir', 'O robô conclui e homologa a NF-e só depois da revisão.'],
    ], []],
    ['creditos', 'Estoque', 'Créditos com a franquia', 'Cada devolução e onde ela foi descontada.', 'Admin, franqueado e gerente com a tela', [
      ['A receber, atrasado', 'Devoluções sem desconto há mais tempo que o combinado.'],
      ['A receber, no prazo', 'Devoluções que ainda podem vir no próximo desconto.'],
      ['Já compensado', 'Descontadas numa nota de compra ou nos royalties. As canceladas não contam: aparecem à parte no mesmo quadro.'],
    ], []],
    ['inventario', 'Estoque', 'Inventário', 'Conte o estoque pelo celular ou pelo computador e envie para o AppNext.', 'Toda a equipe (gerente com a tela)', [
      ['Itens contados', 'Quantos itens a contagem já tem.'],
      ['Com diferença', 'Itens em que a contagem difere do sistema.'],
      ['Faltou', 'Valor a custo do que faltou.', C],
    ], [
      ['Por que a contagem ficou travada?', 'O robô está enviando essa contagem para o AppNext. Quando ele terminar, ela libera (se ele parar no meio, libera em até 2 horas).'],
      ['Não vejo o botão da planilha. Por quê?', 'A planilha do AppNext leva valores que só parte da gestão vê. Quem não tem o botão usa "Enviar para o AppNext".'],
    ]],
    ['sugestoes', 'Estoque', '⭐ Sugestões', 'Marque com uma estrela o produto que você quer no próximo pedido.', 'Toda a equipe (gerente com a tela)', [
      ['Situação', 'Tem, pouco ou acabou.'],
      ['Resposta', 'Quem faz o pedido decide; a resposta aparece aqui.'],
      ['⏳ clientes esperando', 'Quantos clientes da Lista de espera aguardam o produto. A estrela de quem é "Lista de espera" veio de um pedido anotado com "Pedir no próximo pedido".'],
    ], []],
    ['catalogo', 'Estoque', 'Compartilhar catálogo', 'Um link fixo para mandar às clientes com os chás que a loja tem agora: foto, para que serve e a ficha do site, sem preço e sem quantidade; e a aba do Espaço Gourmet com o cardápio e os preços.', 'Admin, franqueado e gerente com a tela Compartilhar catálogo (Configurações → Usuários)', [
      ['No catálogo agora', 'Chás a granel, envasados e acessórios com estoque livre (saldo − reservado para encomenda) e com foto no site (ou todos, com "Produtos sem foto" ligado). Margem de segurança: chá a granel só acima de 130 g; envasado e acessório só com 2 unidades ou mais. Atualiza sozinho a cada planilha de estoque.'],
      ['Últimas unidades', 'Selo na foto: chá a granel com menos de 700 g, envasado com 2 unidades ou menos. A cliente nunca vê a quantidade.'],
      ['Com ficha do site', 'Chás com a descrição, os benefícios, os ingredientes e o modo de preparo lidos da página do site (uma vez por semana).'],
      ['Funcionalidades', 'Marcadas sozinhas pelos benefícios do site; a equipe toca para marcar ou tirar e aí vale a marcação dela ("voltar ao site" desfaz). "Editar a lista" cria e renomeia.'],
      ['☕ Espaço Gourmet', 'A aba do catálogo com o que a loja serve: os chás marcados "☕ EG" (com ou sem estoque), cada um com o preço da xícara e do take away (os itens do cadastro escolhidos no quadro), e as comidas e bebidas do Espaço Gourmet marcadas "Disponível", com o preço de venda do cadastro do AppNext, separadas em Bebidas e Para comer ("Aparece em"). O que é Complemento (Adicional de Leite, mel…) não aparece solto: o preço dele vai dentro de cada chá servido ("+ Adicional de Leite R$ 3,90"). O Bule também não: é uma forma de servir, como a xícara e o take away, nos chás do tipo escolhido (ex.: Bule Infusão só nas infusões). Comidas e bebidas podem ter foto e descrição, postas pela equipe em "📷 Foto e descrição".'],
    ], [
      ['O que a cliente vê?', 'Só o nome, o tipo, as funcionalidades, a foto, o selo e a ficha do site. Nunca preço, quantidade, custo, fornecedor nem código. A única exceção é a aba Espaço Gourmet, que mostra o preço de venda do cardápio (o mesmo do caixa).'],
      ['O que a cliente escolhe no chá do Espaço Gourmet?', 'Ao tocar em "＋ Quero" num chá servido, abre a janela "Como você quer?" com a quantidade de cada opção: na xícara, take away, bule e complementos (pode misturar: 2 na xícara e 1 bule). Nas comidas e bebidas, só a quantidade. A loja recebe no WhatsApp, por exemplo: "African Sunset (Espaço Gourmet): 2 na xícara, 1 Bule Infusão, 1 Adicional de Leite" e "Pão de Queijo: 3". Na aba do Espaço Gourmet, o submenu fixo leva a Chás servidos, Bebidas e Para comer.'],
      ['Como ponho foto e descrição numa comida?', 'Em ☕ Espaço Gourmet → Comidas e bebidas, toque em "📷 Foto e descrição" na linha do item: escolha a foto (do celular ou do computador; o painel diminui antes de guardar) e escreva até 160 letras. A cliente vê no catálogo, ao lado do nome e do preço.'],
      ['Como o bule aparece nos chás?', 'Marque o item do bule como "Bule" em "Aparece em" e escolha em quais chás ele aparece: um tipo (Infusões, Chá verde…) ou "Todos os chás". O painel sugere pelo nome (Bule Infusão → Infusões). Se um tipo tiver mais de um bule, a cliente vê todos.'],
      ['Como monto a aba Espaço Gourmet?', 'Na aba ☕ Espaço Gourmet do alto da tela: escolha o item da xícara e o do take away, adicione os chás servidos (ou toque em "☕ EG" nos chás da aba 🍃 Loja) e, em Comidas e bebidas, marque o que está disponível. Item novo do cadastro começa fora. A aba só aparece no link quando há pelo menos um chá marcado ou um item disponível (o quadro avisa). Para esconder a aba, desmarque "Mostrar a aba Espaço Gourmet no catálogo".'],
      ['O link vazou, e agora?', 'O franqueado toca em "Gerar link novo": o antigo para de funcionar na hora.'],
      ['Por que o botão do WhatsApp sumiu?', 'A loja não tem o WhatsApp cadastrado em Configurações → loja → Dados da loja.'],
      ['Tenho o chá no estoque, mas ele não aparece no catálogo. Por quê?', 'Margem de segurança: o chá a granel só aparece com mais de 130 g livres; o envasado e o acessório, com 2 unidades ou mais (o que está reservado para encomenda não conta). Também fica fora quem não tem foto no site, a não ser com "Produtos sem foto" ligado.'],
      ['Os acessórios aparecem no catálogo?', 'Sim, os do grupo ACESSÓRIOS do AppNext com estoque, num grupo próprio no fim (saco, sacola e embalagem nunca). Para tirar, desmarque "Acessórios" em Como a cliente vê.'],
      ['A Seleção Especial e o Matcha custam diferente. Como faço?', 'Na aba ☕ Espaço Gourmet, toque em "+ Outro preço" e dê o nome (ex.: Seleção Especial): o painel escolhe a xícara e o take away com esse nome no cadastro e já põe os chás que têm o nome. Os outros chás você muda na coluna "Preço" da lista dos chás servidos. Item sem escolha usa o de Todos os chás.'],
      ['A cliente consegue ver a foto maior?', 'Sim: tocando na foto do produto (tem uma 🔍 no canto) abre a foto grande, com até 4 fotos do site para trocar embaixo, e o "＋ Quero" ali mesmo. Fecha no ✕, em Fechar ou tocando fora.'],
      ['Como a cliente pede pelo catálogo?', 'Ela busca por nome ou ingrediente (ex.: camomila), toca em "＋ Quero" nos produtos que quiser (a busca fica sempre no topo; os tipos e as funcionalidades abrem em "Escolher o tipo") e em "Enviar meus chás para a loja": abre o WhatsApp da loja com a lista. Sem o WhatsApp da loja em Configurações, só a busca aparece.'],
      ['Chegou chá novo e ele está sem ficha. E agora?', 'O franqueado toca em "Ler as fichas agora" (embaixo dos números): o painel lê de novo no site a ficha de cada chá em estoque, uma página por vez, em alguns minutos. As funcionalidades marcadas pela equipe não mudam.'],
    ]],
    ['dre', 'Resultado', 'Resultado (DRE)', 'A DRE da loja mês a mês: da receita bruta ao resultado líquido.', 'Admin, franqueado e gerente com a tela', [
      ['Receita bruta', 'Vendas pelo preço cheio (Loja e Espaço Gourmet). A taxa de serviço aparece à parte e fica fora.'],
      ['Receita líquida', 'Receita bruta − descontos − Simples. Os % das linhas são sobre ela.'],
      ['CMV', 'Com as fotos do estoque: estoque inicial + compras − estoque final. Sem elas: custo do que foi vendido + perdas conhecidas. O custo dos prêmios a R$ 0,01 entra aqui; a parte da franquia volta no desconto dos royalties. O DIFAL e o DIFAL-ST (guias das compras de outro estado) também entram: clique no valor do mês para lançar.', C],
      ['Perdas e acertos', 'A diferença entre o CMV pelo estoque e o custo do que foi vendido. Mês sem nenhuma venda com custo: fica "—" e o CMV vem só da conta do estoque.', C],
      ['Compras', 'Notas de compra concluídas no AppNext com entrada no mês (não a emissão), a custo, abertas em "Da franquia (TSB)" e "Outros fornecedores". O ⓘ lista cada nota que entrou e as que ficaram fora, com o porquê. Só aparece com o mês fechado.', C],
      ['Margem de contribuição', 'Lucro bruto − despesas variáveis.', C],
      ['Resultado líquido', 'Margem de contribuição − despesas fixas ± resultado financeiro.', C],
      ['Variação', '(este mês − o mesmo mês do ano passado) ÷ o valor do ano passado, sem o sinal. Verde = melhorou: receita e resultado subindo, despesa caindo (no resultado financeiro, subir é bom).'],
      ['✎ Valor real do mês', 'Toque no valor de uma despesa para lançar o valor real daquele mês.', C],
    ], [
      ['A receita bruta é maior que o faturamento do Resumo. Por quê?', 'A receita bruta é o preço cheio; tirando os descontos, chega ao faturamento do Resumo.'],
      ['Por que as compras do mês em andamento aparecem com "—"?', 'A conta pelo estoque precisa da foto do estoque do fim do mês. Até a virada, o CMV é o custo do que foi vendido + as perdas conhecidas.', C],
      ['A devolução entra na conta?', 'Não é descontada no CMV: o crédito dela volta uma vez, nos royalties ou no desconto da nota.', C],
    ]],
    ['config', 'Configurações', 'Configurações', 'Lojas, usuários, mensagens, metas e os acessos da loja.', 'Só admin e franqueado', [
      ['Configuração guiada', 'Os acessos que faltam para a loja, passo a passo.'],
      ['Usuários', 'Quem entra no painel e quais telas cada um vê. No topo: ativos, quem precisa de atenção (nunca entrou ou acesso vencendo), acesso com prazo e desativados; tocar no número filtra. A lista tem uma linha por pessoa, com as lojas dela, e quem precisa de atenção vem primeiro; busca, abas por perfil e o filtro de loja. Tocar na linha abre o cadastro. O "E-mail da conta Google" de cada pessoa libera o "Entrar com o Google" na tela de entrar (a senha continua valendo); um e-mail é de um usuário só.'],
      ['Dados e atualização', 'Quando os dados chegaram e o botão para atualizar agora.'],
      ['Auto-conferência das contas', 'Na aba Erros e conferência: toda madrugada o painel refaz as contas com os dados de verdade de cada loja (vendas, faturamento do mês, meta de hoje, projeção, lotes × estoque, reservas) e diz se elas fecham. "Conferir agora" refaz na hora. Conta que não fecha vira aviso no Início.'],
      ['Erros no servidor', 'Só para o administrador, na mesma aba: os erros de código do servidor dos últimos 7 dias (sem dado pessoal), com o arquivo, a rota e quantas vezes. O erro novo vira aviso no Início.'],
      ['Metas', 'Uma tabela por ano: a meta de cada mês, de onde vem (digitada, automática ou padrão; a automática = vendas da meta do mesmo mês do ano anterior + o %), as vendas da meta e o % atingido, a mesma conta da Evolução mensal. Digite na linha do mês para mudar só aquele mês.'],
      ['Embalagem dos pacotes de chá', 'Em Estoque e margem: o saco e as etiquetas de cada tamanho (50 g a 1 kg), que entram no custo e no consumo. Embaixo de cada um, a conferência com a Composição do AppNext (o robô lê alguns pacotes de cada tamanho toda semana): "✓ Igual" ou "⚠ Diferente", com o que o AppNext usa e "Usar a do AppNext" (preenche o campo; confira e salve).'],
    ], []],
  ].map(([pag, grupo, nome, serve, quem, nums, perg]) => ({ pag, grupo, nome, serve, quem, nums, perg }));

  /** perguntas frequentes: `pags` = aparece para quem tem alguma dessas telas (vazio = para todos) */
  const FAQ = [
    { p: 'O faturamento do Resumo e a receita bruta do Resultado são diferentes. Por quê?', r: 'São o mesmo dinheiro. A receita bruta é o preço cheio; tirando os descontos dados no caixa, chega ao faturamento do Resumo. A conta aparece embaixo do faturamento.', pags: ['resumo', 'dre'] },
    { p: 'Por que a comparação com o ano passado muda de uma tela para outra?', r: 'Com um mês inteiro no filtro, as telas comparam com o mesmo mês do ano passado inteiro. Em outros períodos, com os mesmos dias da semana do ano passado (terça com terça: hoje, 01/12/2026, terça-feira, compara com terça, 02/12/2025). A data comparada aparece ao lado do %, como "vs. ter 02/12/25".', pags: ['resumo', 'comparativos', 'dre'] },
    { p: 'O que entra na meta e o que entra no faturamento?', r: 'Vendas da meta: chás e acessórios, sem o Espaço Gourmet e sem itens a R$ 0,01 (envasado puro, como o Matcha, conta como chá puro). Faturamento: tudo o que a loja vendeu, com o Espaço Gourmet, sem a taxa de serviço e sem itens a R$ 0,01.', pags: ['inicio', 'resumo', 'comissionamento', 'minha'] },
    { p: 'Os números estão atualizados?', r: 'A pílula ao lado do título do Início diz até quando chegaram as vendas. Amarela ou vermelha: os números podem estar velhos; toque nela para ver o motivo.', pags: ['inicio'] },
    { p: 'O que é o ⓘ ao lado dos números?', r: 'A explicação daquele número: o que é, de onde vem e a conta. O ⓘ ao lado do título da tela abre a ajuda da tela.', pags: [] },
    { p: 'Onde fica o menu e como troco o período?', r: 'No computador, o menu fica na esquerda: toque no assunto e as telas dele aparecem embaixo. O botão ‹ recolhe o menu e deixa só os ícones (em tela menor que 1440 px ele já vem recolhido e, em janela estreita, abre pelo botão ☰). No alto da página ficam o caminho ("Estoque › Pedido") e os filtros: toque no botão do período (📅): à esquerda ficam os atalhos por tipo (Dias, Semanas, Meses, Mais), cada um com as datas que dá; à direita, o período escolhido com quantos dias tem, os campos De e Até e um calendário (toque no primeiro dia e depois no último); e em "Mais filtros" para vendedor, grupo e o resto. No celular o menu fica na barra de baixo (Início, Vendas, Clientes, Estoque e "Mais" para as outras telas, Configurações e Ajuda) e os filtros no botão da esquerda, no topo.', pags: [] },
    { p: 'Como coloco as vendas na tela inicial do celular?', r: 'Admin e franqueado: menu do seu nome → "📱 Widget do celular" → Gerar a chave. Copie o endereço e a chave para o widget do Android (a chave aparece uma vez só; se perder, gere outra, e a antiga para na hora). O widget mostra hoje, semana e mês, a meta e o robô do WhatsApp; o ↻ pede a busca das vendas (no máximo uma vez a cada 5 minutos).', pags: [] },
    { p: 'Por que não vejo uma tela que outra pessoa vê?', r: 'Cada pessoa vê as telas liberadas para ela em Configurações → Usuários.', pags: [] },
  ];

  const API = { FICHAS, FAQ, C };
  if (typeof module !== 'undefined' && module.exports) { module.exports = API; return; }

  // ======================= tela =======================
  const { h } = TS;
  const A = (TS.ajuda = API);
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const veCusto = () => !!(TS.demo || (TS.eu && TS.eu.pode && TS.eu.pode.custos && TS.eu.perfil !== 'vendedor'));
  const paginas = () => new Set(TS.paginas ? TS.paginas() : []);
  /** as fichas que a pessoa vê (só as telas do menu dela), sem as linhas de custo para quem não vê custo */
  A.fichas = function () {
    const ps = paginas(), c = veCusto();
    return FICHAS.filter((f) => ps.has(f.pag)).map((f) => ({ ...f, nums: f.nums.filter((x) => c || x[2] !== C), perg: f.perg.filter((x) => c || x[2] !== C) }));
  };
  A.faq = function () { const ps = paginas(); return FAQ.filter((q) => !q.pags.length || q.pags.some((p) => ps.has(p))); };
  A.ficha = (pag) => A.fichas().find((f) => f.pag === pag) || null;

  let camada = null;
  function fechar() {
    if (!camada) return;
    camada.remove(); camada = null;
    if (!document.querySelector('.camada-cheia')) document.body.classList.remove('com-camada');
    document.removeEventListener('keydown', esc);
  }
  const esc = (e) => { if (e.key === 'Escape') fechar(); };
  const chev = () => h('span', { class: 'aj-chev', 'aria-hidden': 'true' }, '›');
  const pergunta = (p, r, aberta) => h('details', { class: 'aj-faq', open: aberta || null }, h('summary', null, h('span', null, p), chev()), h('p', null, r));

  /** abre a ajuda: sem página = a lista; com página = a ficha dela (o "‹" fecha e volta para a tela) */
  A.abrir = function (pag) {
    fechar();
    const corpo = h('div', { class: 'aj-corpo' });
    const fecharBt = h('button', { type: 'button', class: 'icon-btn aj-fechar', title: 'Fechar (Esc)', 'aria-label': 'Fechar a ajuda', onclick: fechar }, '✕');
    const painel = h('div', { class: 'aj-painel' }, fecharBt, corpo);
    camada = h('div', { class: 'camada-cheia aj-camada', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Ajuda', onclick: (e) => { if (e.target === camada) fechar(); } }, painel);
    document.body.append(camada);
    document.body.classList.add('com-camada');
    document.addEventListener('keydown', esc);
    const f = pag ? A.ficha(pag) : null;
    if (f) mostrarFicha(corpo, f, true); else mostrarLista(corpo);
    painel.focus && painel.setAttribute('tabindex', '-1');
    painel.focus && painel.focus();
  };

  function linhaTela(f, aoAbrir) {
    return h('button', { type: 'button', class: 'aj-row', onclick: aoAbrir }, h('span', { class: 'aj-row-t' }, h('b', null, f.nome), h('span', null, f.serve)), chev());
  }

  function mostrarLista(corpo, busca = '') {
    const fichas = A.fichas(), faq = A.faq();
    const campo = h('input', { type: 'search', class: 'aj-busca-in', placeholder: 'Procurar na ajuda (ex.: meta)', 'aria-label': 'Procurar na ajuda', value: busca });
    const res = h('div', { class: 'aj-res' });
    const abrirFicha = (f) => () => { mostrarFicha(corpo, f, false, campo.value); corpo.closest('.aj-painel').scrollTop = 0; };
    const pintar = () => {
      const q = semAcento(campo.value.trim());
      if (!q) {
        const grupos = [];
        for (const f of fichas) { let g = grupos.find((x) => x[0] === f.grupo); if (!g) grupos.push((g = [f.grupo, []])); g[1].push(f); }
        res.replaceChildren(...[
          faq.length ? TS.cardSec('Perguntas frequentes', {}, ...faq.map((x, i) => pergunta(x.p, x.r, i === 0))) : null,
          TS.cardSec('Telas', { sub: `${fichas.length} ${fichas.length === 1 ? 'tela' : 'telas'} · toque para ver os números e as perguntas` },
            h('div', { class: 'aj-grupos' }, ...grupos.map(([g, fs]) => h('section', { class: 'aj-grupo' }, h('div', { class: 'aj-g' }, g), ...fs.map((f) => linhaTela(f, abrirFicha(f))))))),
        ].filter(Boolean));
        return;
      }
      const casa = (...t) => semAcento(t.join(' ')).includes(q);
      const qs = faq.filter((x) => casa(x.p, x.r));
      const fs = fichas.filter((f) => casa(f.nome, f.serve, f.grupo, ...f.nums.flat(), ...f.perg.flat()));
      res.replaceChildren(...[
        !qs.length && !fs.length ? TS.cardSec('Nada encontrado', {}, h('p', { class: 'muted' }, 'Tente outra palavra, como "meta", "desconto" ou o nome da tela.')) : null,
        qs.length ? TS.cardSec('Perguntas', {}, ...qs.map((x) => pergunta(x.p, x.r, qs.length === 1))) : null,
        fs.length ? TS.cardSec('Telas', { sub: `${fs.length} ${fs.length === 1 ? 'tela fala' : 'telas falam'} disso` }, h('div', { class: 'aj-lista1' }, ...fs.map((f) => linhaTela(f, abrirFicha(f))))) : null,
      ].filter(Boolean));
    };
    campo.addEventListener('input', pintar);
    corpo.replaceChildren(
      h('div', { class: 'page-head' }, h('div', null, h('h1', { class: 'page-title' }, 'Ajuda'), h('div', { class: 'page-sub' }, 'O que cada tela mostra e como cada número é calculado.'))),
      h('div', { class: 'aj-busca' }, h('span', { class: 'aj-lupa', 'aria-hidden': 'true' }, '⌕'), campo), res);
    pintar();
    if (busca) campo.focus();
  }

  /** a ficha de uma tela; daTela = aberta pelo ⓘ do título (o "‹" fecha e volta para a tela) */
  function mostrarFicha(corpo, f, daTela, busca) {
    const voltar = daTela
      ? h('button', { type: 'button', class: 'aj-voltar', onclick: fechar }, '‹ Voltar para a tela')
      : h('button', { type: 'button', class: 'aj-voltar', onclick: () => mostrarLista(corpo, busca || '') }, '‹ Ajuda');
    const irTela = TS.state && TS.state.page === f.pag && daTela ? null
      : h('a', { href: '#' + f.pag, class: 'link-btn', onclick: () => fechar() }, 'Abrir a tela ›');
    corpo.replaceChildren(...[
      voltar,
      h('div', { class: 'page-head' }, h('div', null, h('h1', { class: 'page-title' }, f.nome), h('div', { class: 'page-sub' }, f.serve))),
      h('div', { class: 'aj-meta' }, ...[h('span', null, f.grupo), h('span', null, f.quem), irTela, daTela ? h('button', { type: 'button', class: 'link-btn', onclick: () => mostrarLista(corpo) }, 'Toda a ajuda ›') : null].filter(Boolean)),
      f.nums.length ? TS.cardSec('Os números', {}, ...f.nums.map(([n, d]) => h('div', { class: 'aj-num' }, h('b', null, n), h('span', null, d)))) : null,
      f.perg.length ? TS.cardSec('Perguntas', {}, ...f.perg.map(([p, r]) => pergunta(p, r))) : null,
    ].filter(Boolean));
  }

  /** ⓘ ao lado do título da tela: abre a ficha dela por cima (chamado pelo main.js depois de cada desenho) */
  A.marcarTitulo = function (content, pag) {
    const t = content && content.querySelector('.page-title');
    if (!t || t.querySelector('.aj-q') || !A.ficha(pag)) return;
    t.append(h('button', { type: 'button', class: 'aj-q', 'data-pag': pag, title: 'Ajuda desta tela: os números e as perguntas', 'aria-label': 'Ajuda desta tela', onclick: (e) => { e.preventDefault(); A.abrir(pag); } })); // o "?" vem do CSS: o texto do título não muda
  };

  /** tela que se redesenha sozinha (ex.: Indicadores quando os clientes chegam) também ganha o ?: observa o conteúdo */
  let obs = null;
  function observar() {
    const content = document.getElementById('content');
    if (!content || obs || typeof MutationObserver === 'undefined') return;
    let agendado = false;
    obs = new MutationObserver(() => {
      if (agendado) return;
      agendado = true;
      requestAnimationFrame(() => { agendado = false; if (TS.state) A.marcarTitulo(content, TS.state.page); });
    });
    obs.observe(content, { childList: true, subtree: true });
  }

  A.iniciar = function () {
    observar();
    const b = document.getElementById('btnAjuda');
    if (b && !b._ligado) { b._ligado = true; b.addEventListener('click', () => { const pop = document.getElementById('userPop'); if (pop) pop.hidden = true; A.abrir(); }); }
  };
})();
