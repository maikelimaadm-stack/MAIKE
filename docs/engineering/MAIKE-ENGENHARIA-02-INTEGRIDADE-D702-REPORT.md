# Engenharia, PR 2 — integridade: diagnóstico e correções (D-PROD-702)

**Tarefa:** Engenharia, PR 2 (integridade) · **Branch:** `claude/engenharia-02-integridade` · **PR:** #783

O diagnóstico é só leitura. As correções do sistema estão na seção "Correções". Tudo sem migração, sem tela nova e sem CSS.

## O que é

Uma consulta que procura registros que se contradizem: o documento diz uma coisa e o estoque outra, as parcelas não fecham com o total, o manejo sumiu com cabeças, um registro aponta para outro que não existe mais. Ela **nunca corrige**: diz qual regra falhou, em qual registro, o que se esperava, o que se encontrou e o que fazer.

- `GET /diagnostico/integridade`: roda as regras. Filtros: `empresa_id`, `modulo` (estoque, financeiro, pecuaria, maquinas, atividades, transversal), `codigo`, `limite` (padrão 100, máximo 500) e `cursor`.
- `GET /diagnostico/integridade/regras`: a lista das regras, sem ir aos dados.
- Só o administrador do cliente. O cliente vem do login; `cliente_id` ou qualquer chave a mais na consulta é 400.
- No código: `executarDiagnostico(contexto, filtro, opcoes)`, em `backend/src/modules/diagnosticoIntegridade/diagnosticoIntegridadeService.js`, para a rotina automática e o assistente usarem depois.

## Como ler a resposta

- `resumo.situacao`: `SEM_ACHADOS`, `COM_ACHADOS`, `INCOMPLETO` (há mais para ler: repita com `cobertura.proximo_cursor`) ou `INCONCLUSIVO` (alguma regra não rodou).
- `cobertura`: quais regras rodaram, quais falharam (`com_erro`), quais ficaram para a próxima página e quais não valem com filtro de fazenda (`regras_sem_fazenda`: TRV-004 a TRV-007). **Zero achados só quer dizer "tudo certo" quando `cobertura.completa` é verdadeira.**
- Cada achado: `gravidade` (CRITICA, ALTA, MEDIA, BAIXA, INFORMATIVA) e `certeza`: `divergencia` (os dados se contradizem), `possivel` (parece repetido, uma pessoa decide) ou `legado` (registro antigo, sem ação).

## Limites

- Cada regra lê numa transação própria, `REPEATABLE READ` e `READ ONLY`: o banco recusa qualquer gravação. Máximo de 15 s por consulta e cerca de 8 s por chamada; o que não coube continua pelo cursor.
- Regra que falha não derruba as outras: sai em `com_erro`, sem o texto do erro (que fica só no log do servidor).
- O cursor é assinado e vale só para o mesmo cliente, filtro, limite e catálogo. A assinatura saiu da reconciliação do estoque para `shared/pagination/cursorAssinado.js`, e as duas usam a mesma; o cursor da reconciliação não mudou.
- A resposta não traz nome, telefone, documento nem texto livre; só identificadores, números, datas e situações.

## De onde vêm as regras

39 regras em SQL e 3 que reaproveitam cálculo que já existia, sem refazer conta: a reconciliação do estoque (`EST-R`), o recálculo do custo médio (`EST-R-CUSTO`) e a verificação do rebanho (`PEC-R`). As regras da pecuária moram em `rebanhoLedger/rebanhoLedgerRegrasDiagnostico.js`, porque o `gate:rebanho-ssot` só deixa aquele módulo citar as partidas.

| Código | Gravidade | Certeza | O que confere |
|---|---|---|---|
| EST-001 | ALTA | divergencia | a linha do documento e o movimento que ela cita têm o mesmo produto, empresa, depósito, sentido, origem, documento e quantidade |
| EST-002 | CRITICA | divergencia | documento em vigor tem a baixa/entrada ativa e sem estorno; documento cancelado, excluído ou linha trocada tem o movimento estornado pelo estorno que a linha cita |
| EST-003 | ALTA | divergencia | todo movimento ativo nascido de um documento é citado por exatamente uma linha de documento |
| EST-004 | MEDIA | divergencia | o valor gravado no documento é o valor do movimento (saída, ajuste, abastecimento; entrada = bruto − desconto + acréscimo + despesas; compra = líquido + despesas externas). Venda não entra: o movimento leva o custo, não o preço |
| EST-005 | MEDIA | divergencia | no movimento: quantidade positiva, valor total = quantidade × custo unitário (tolerância do arredondamento de 4 casas do unitário) e saldo depois = saldo antes ± quantidade |
| EST-006 | ALTA | divergencia | lançamento de cocho em vigor cita uma baixa (e uma devolução) ativa e só dele; cancelado, estornada; e toda baixa de suplementação com mais de 1 dia tem o lançamento (a tela grava em dois pedidos: baixa e depois lançamento) |
| EST-007 | INFORMATIVA | possivel | o mesmo documento do mesmo fornecedor, na mesma fazenda, só entra uma vez no estoque, somando a entrada manual e a compra do Financeiro que mexe no estoque. A compra ligada a uma entrada (ou só no financeiro) é a mesma nota de propósito e não conta |
| EST-008 | MEDIA | divergencia | na entrada manual confirmada, a parte das despesas posta no custo das linhas em vigor soma exatamente as despesas da entrada (frete, seguro…); e linha com custo zero não recebe nem perde valor |
| FIN-001 | CRITICA | divergencia | a soma das parcelas é o valor total do lançamento; numeração 1..n e total de parcelas iguais à quantidade de títulos |
| FIN-002 | ALTA | divergencia | rateio geral soma o valor total; rateio por item soma o valor líquido de cada item; o documento usa só uma das duas formas |
| FIN-003 | ALTA | divergencia | com itens, a soma dos itens fecha com o cabeçalho: bruto, desconto, acréscimo e líquido (vale também com as linhas de desconto/acréscimo/despesa da PR #759, que continuam somando no cabeçalho) |
| FIN-004 | MEDIA | divergencia | no item, total = quantidade × valor unitário arredondado nas casas da moeda; e nenhum valor do lançamento tem mais casas do que a moeda |
| FIN-005 | CRITICA | divergencia | o valor baixado do título é a soma das baixas sem estorno (o banco já garante valor_liquidado entre 0 e o valor, e a situação coerente com ele; não garante que as baixas existam) |
| FIN-006 | ALTA | divergencia | título acompanha o lançamento: rascunho → previsto; confirmado → aberto/parcial/quitado; cancelado → cancelado (sem baixa ativa); mesma direção, parceiro e moeda |
| FIN-007 | CRITICA | divergencia | mercadoria de lançamento confirmado que gera estoque tem movimento (compra: e o lote que ela criou); de rascunho, de lançamento ligado a um documento do Estoque ou só no financeiro, não tem |
| FIN-008 | ALTA | divergencia | a conta a pagar da compra de animais (CADANIMAIS.operacao_financeira_id, sem FK) existe, é a pagar, da mesma fazenda, e está em vigor enquanto a entrada está; entrada excluída não deixa conta em vigor; uma conta por entrada |
| FIN-009 | INFORMATIVA | possivel | dois lançamentos em vigor, sem número de documento, com o mesmo parceiro, direção, data, valor e parcelas na mesma fazenda, criados com menos de 10 minutos de diferença (com número, o banco já impede) |
| FIN-010 | ALTA | divergencia | as despesas do lançamento somam o cabeçalho e as linhas (cobradas no documento e fora dele), e o ajuste geral mais os das linhas somam o desconto e o acréscimo do cabeçalho |
| FIN-011 | ALTA | divergencia | lançamento ligado ao Estoque tem exatamente uma entrada (compra) ou saída (venda) em vigor apontando para ele, da mesma fazenda; e o documento do Estoque só aponta para lançamento que existe, está confirmado e se declara ligado |
| PEC-001 | CRITICA | divergencia | transferência, mudança de categoria e junção conservam cabeças: no evento em vigor, a soma das partidas é zero, no total e por entrada de origem |
| PEC-002 | ALTA | divergencia | sinal e data da partida seguem o evento: entrada e nascimento só somam (nascimento não reduz a matriz e só entra na origem criada por ele); morte e abate só baixam; pesagem não tem partida; mesma data |
| PEC-003 | CRITICA | divergencia | evento cancelado não tem partida nem peso em vigor; evento em vigor que tem partidas tem ao menos uma em vigor (exceto saldo de abertura e ativação agregada, em que a exclusão de uma entrada desativa só as dela) |
| PEC-004 | ALTA | divergencia | o grupo de animais está em pasto e lote da mesma fazenda (a FK só exige o mesmo cliente) |
| PEC-005 | MEDIA | divergencia | o evento em vigor aponta para a movimentação do histórico que existe, e ela aponta de volta para ele (os dois lados sem FK) |
| PEC-006 | CRITICA | divergencia | as cabeças das linhas da entrada de animais (ou da origem do nascimento) são as que o evento dela pôs no pasto; entrada excluída não deixa cabeça em vigor. Entrada anterior à ativação do ledger (só saldo de abertura) não é comparada |
| MAQ-001 | MEDIA | divergencia | o medidor do bem só anda para a frente: nenhuma leitura é menor que a maior de um dia anterior, juntando cadastro, abastecimento, atividade, diário e manutenção (a de vários dias vale desde a conclusão para as leituras depois dela, e desde o começo para as de antes) |
| MAQ-002 | INFORMATIVA | possivel | o mesmo abastecimento (bem, dia e litros) não está ao mesmo tempo em Patrimônio e no diário da máquina, que baixariam o combustível duas vezes |
| ATV-001 | MEDIA | divergencia | atividade excluída não deixa máquina ativa nem diário em vigor preso a ela (sem a atividade, o diário não pode mais ser corrigido nem excluído e a baixa não volta) |
| ATV-002 | MEDIA | divergencia | área trabalhada do processo ≤ tamanho do pasto; hectares lançados numa etapa ≤ área trabalhada; hectares da atividade avulsa ≤ pasto; e a atividade está num pasto da mesma fazenda (a tela confere na gravação, o tamanho do pasto pode mudar depois) |
| ATV-003 | INFORMATIVA | possivel | duas atividades iguais (etapa ou pasto/centro + tipo, dia, quantidade, operador) criadas com menos de 10 minutos de diferença: sem produto, máquina ou mão de obra o lançamento não leva operation_id e o reenvio duplica |
| ATV-004 | BAIXA | divergencia | o diário copia o serviço e o bem da máquina dele, e a máquina copia o pasto e o tipo do serviço (cópias em texto, sem FK) |
| TRV-001 | ALTA | divergencia | todo registro com fazenda aponta para uma fazenda que existe neste cliente (só as tabelas em que o banco não garante) |
| TRV-002 | MEDIA | divergencia | referência gravada como texto, sem chave no banco, aponta para um registro que existe no mesmo cliente |
| TRV-003 | ALTA | divergencia | registro só se liga a registro da mesma fazenda (as chaves do banco exigem o mesmo cliente, mas não a mesma fazenda) |
| TRV-004 | MEDIA | divergencia | nenhum recibo de idempotência parado: a chave nasce e termina na mesma transação, então linha gravada em processamento, ou concluída sem resposta, faz todo reenvio dessa operação ser recusado para sempre |
| TRV-005 | BAIXA | divergencia | todo número global aponta para um lançamento que existe, ou cuja exclusão está na auditoria (o número repetido o banco já impede) |
| TRV-006 | BAIXA | divergencia | todo lançamento criado depois que o cliente passou a numerar tem número global (a lista de entidades e ações é a de idGlobal/entidadesLancamento.js) |
| TRV-007 | INFORMATIVA | possivel | a mesma operação, com o mesmo conteúdo, não foi concluída duas vezes em menos de 10 minutos com códigos diferentes (o código igual o banco já impede). Vale para as operações cujo conteúdo não inclui o código |
| TRV-008 | BAIXA | divergencia | tarefa longa do assistente não fica parada: em execução com a reserva vencida há mais de 1 hora, ou pendente depois do prazo |
| PEC-R | CRITICA | divergencia | as cabeças de cada grupo são a soma das partidas dele, nunca negativas em nenhum dia; entradas e nascimentos menos mortes e abates dão o rebanho da fazenda; pesagem e nascimento têm animais na data (a verificação do rebanho) |
| EST-R | CRITICA | divergencia | o saldo do produto e de cada depósito é a soma dos lotes e dos movimentos; cada lote, fatia, estorno e transferência fecha (a reconciliação do estoque) |
| EST-R-CUSTO | ALTA | divergencia | refazendo todos os movimentos do produto na ordem, o custo médio, os saldos e os lotes dão o que está gravado |

## O que mudou em relação ao desenho

- **FIN-011 é nova:** o lançamento ligado a um documento do Estoque tem exatamente uma entrada ou saída em vigor, da mesma fazenda. FIN-007 e EST-007 passaram a entender o lançamento ligado e o "só financeiro".
- **TRV-002:** a origem do cocho é outro ponto de suplementação, não um depósito; o documento de conhecimento substituído pode ser apagado; o grupo antigo do rebanho virou motivo próprio, informativo.
- **TRV-005:** o número do evento do rebanho apagado se explica pela auditoria da movimentação, o do rascunho descartado, pela ação de descarte; e o do histórico de tarefa apagada, pela auditoria da tarefa.
- **TRV-004 e TRV-007:** o código da operação saiu da resposta.
- As listas de vínculos de TRV-001 e TRV-003 são conferidas por teste contra o banco: tabela nova sem regra quebra o teste.

## Tempo

Banco de volume com dados inventados (1 cliente, 5 fazendas, 186 mil movimentos de estoque, 50 mil lançamentos, 75 mil manejos), na máquina de desenvolvimento.

- As 39 regras em SQL: a mais lenta leva 1,5 s por página (EST-001); 35 ficam abaixo de 0,5 s.
- `PEC-R`: cerca de 7,5 s por fazenda de 15 mil manejos. `EST-R-CUSTO`: 12 s para 300 produtos. `EST-R`: não terminou em 2 minutos, em 14 páginas; é o custo de sempre da reconciliação nesse volume.
- Base pequena: cerca de 0,3 s o diagnóstico inteiro.

## Testes

- `diagnosticoIntegridade.test.mjs`: cada regra com caso certo e errado em 2 clientes, paginação, cursor de outro cliente, 403, 400, gravação recusada pelo banco e regra com erro isolada.
- `diagnosticoIntegridadeCenarios.test.mjs`: **zero achados depois de uso real pelas rotas** (compra com desconto, acréscimo e despesas, saída, ajuste, transferência, lançamento ligado ao estoque, venda, abastecimento, manutenção, diário de máquina, atividade, cocho, entrada de animais com conta, nascimento, morte, tarefa, edições, cancelamentos e exclusões).
- O diagnóstico também foi rodado, fora do repositório, sobre os dados deixados por outros 171 arquivos de teste. O que apareceu era dado escrito direto no banco pelo próprio teste, regra que foi corrigida ou um dos defeitos do sistema, listados adiante.

## Defeitos do sistema que ele apontou

Os quatro que os cenários provavam foram corrigidos, e cada teste virou cenário limpo (zero achados):

1. **Cancelar o cocho que devolveu sobra ao depósito** numerava os dois estornos na ordem contrária à do efeito, e o recálculo do custo do produto deixava de bater (`EST-R-CUSTO`). Agora os dois são numerados juntos, a devolução antes da baixa (`suplementacaoEventoCancelamentoService.js`).
2. **Excluir de vez um nascimento** deixava a origem dos filhotes em vigor, citando o evento apagado (`TRV-002`). Os filhotes já saíam do pasto; sobrava a entrada escondida que os rastreia, sem cabeça nenhuma. Agora ela sai junto, por exclusão lógica, na mesma transação e com auditoria (`lotes/origemNascimentoExclusao.js`), como a entrada de animais excluída. O motor do rebanho continua sem escrever no cadastro.
3. **Retificar por substituição a conta da compra de animais** deixava a entrada na conta antiga (`FIN-008`). Corrigido pelo INT-08.
4. **Excluir a categoria de manejo** era aceito com animais nela (`TRV-002`). Agora é 409 `CATEGORIA_DELETE_BLOCKED` quando há grupo de animais, entrada de animais ou formulação com ela, mesmo no histórico, e a tela mostra a frase do servidor (antes a recusa sumia sem aviso).

**O que resta:**

- Os dados já gravados não foram mexidos. Estornos de cocho numerados ao contrário, nascimentos já excluídos e categorias já apagadas continuam aparecendo em `EST-R-CUSTO` e `TRV-002`.
- A entrada de animais grava a categoria de manejo que veio no pedido sem conferir se ela existe nem de qual fazenda é.
- No cocho e no bebedouro, o depósito de origem, o local de estoque e o ponto do mapa continuam sem conferência.
- A exclusão da categoria não trava uma entrada de animais que esteja sendo gravada no mesmo instante com ela.

## Correções

| Item | O que mudou |
|---|---|
| INT-03 | Repetir a mesma atividade (avulsa ou do planejamento) com o mesmo código de operação devolve a mesma, também sem produto, máquina nem mão de obra. O sistema já fazia isso; entrou o teste que garante. Sem o código, o app antigo segue gravando |
| INT-04 | A fazenda que vem no pedido tem de ser do cliente, nos cadastros e documentos que a levavam direto para o banco: 404 `EMPRESA_NOT_FOUND`, nada gravado. Na edição, só quando ela muda |
| INT-05 | Setor, pasto e grupo de outra fazenda do mesmo cliente são recusados no pasto, na entrada de animais e na tarefa: 400 com o motivo. O vínculo já gravado e o registro antigo sem fazenda seguem aceitos |
| INT-05, continuação | O mesmo para o setor e os pastos do cocho e do bebedouro e para o cocho da tarefa, que também não eram conferidos quanto ao cliente (`gestao/ligacoesDaFazenda.js`): `setor_inexistente`, `area_inexistente`, `ponto_inexistente` ou `*_de_outra_fazenda`. O registro criado sem internet já nasce com o id definitivo e sobe na ordem em que foi feito, então o pasto novo chega antes do cocho |
| INT-06 | A leitura da manutenção entra na série do medidor da máquina: não pode ser menor que a de um dia anterior nem maior que a de um dia depois, e vale para o abastecimento, a atividade e o diário. `MAQ-001` segue a mesma conta, inclusive na manutenção de vários dias |
| INT-07 | A verificação do rebanho é só do administrador, roda numa transação só de leitura com tempo máximo e limite de itens, e faz uma consulta por tipo de fato em vez de uma por registro |
| INT-08 | Retificar por substituição a conta da compra de animais leva o vínculo da entrada para a conta nova, na mesma transação |
| INT-11 | A correção da manutenção confere a versão que a pessoa viu: se outra pessoa alterou depois, 409. Sem a versão (app antigo), grava como antes |

## O que ficou de fora

Tela, rotina automática que avisa, uso pelo assistente e qualquer correção de dado já gravado.
