# Engenharia, PR 3 — auditoria e rastreabilidade (D-PROD-703)

**Tarefa:** Engenharia, PR 3 (rastreabilidade) · **Branch:** `claude/engenharia-03-rastreabilidade` · **PR:** #789

Sem tela nova nem CSS. Nenhuma linha antiga da trilha foi apagada ou reescrita, e não há prazo de guarda. As colunas novas da `AuditLog` (fazenda, origem, operação, aparelho), a trilha só de acréscimo, a base do plano de manutenção e os índices entram pela migração `20270107110000_rastreabilidade_e_indices`, descrita no [runbook](./MAIKE-RASTREABILIDADE-E-INDICES-RUNBOOK-RELEASE.md).

## O que passou a ser registrado

| O quê | Linha na trilha |
|---|---|
| Entrada no sistema | `SessaoUsuario` · `sessao.entrada`: a conta, o aparelho (quando o app o informa) e se a pessoa pediu para continuar conectada |
| Senha errada em conta ativa | `SessaoUsuario` · `sessao.entrada_recusada`, sem ator: não está provado quem tentou |
| Troca de senha em Usuários | `Usuario` · `update` com `senha_alterada: true` (a própria) ou `senha_redefinida: true` (a de outra pessoa) |
| Administração do produto sobre um cliente | `administracao_maike.cliente_editar`, `.cliente_suspender`, `.cliente_reativar`, `.usuario_senha_reemitir`: evento de sistema, na mesma transação, com `por: 'administração do MAIKE'` |
| `POST /suplementacao-lotes/bulk` | uma linha e um número por registro, como na criação unitária |
| Motivos de entrada e de saída do estoque | cadastro e linha na mesma transação: sem a linha, o cadastro também não fica |
| Cartões, cotações, conversa ao vivo e extrato do assistente | mesmos dados de antes, agora pelo serviço e pelo filtro comuns, com o `request_id` da chamada |
| Lançamento feito pelo assistente | o mesmo `request_id` do cartão que a pessoa confirmou |

A renovação da sessão não gera linha.

## O que nunca é registrado

- **Segredo.** Reconhecido pela palavra na chave (`senhaAtual`, `senha_atual`, `Senha-Atual`): o valor vira `[removido]`. Verdadeiro e falso passam, porque são o fato e não a senha.
- **CPF, chave Pix, conta bancária e cartão.** Saem mascarados (`***01`).
- **Imagem, áudio ou arquivo em texto** (`data:…;base64,…`). Vira `{ removido: 'binario', tipo, bytes, sha256 }`: prova que mudou, sem guardar a cópia.
- **Na entrada:** a senha, o token, o texto digitado no login e o IP. Login que não existe não gera linha.
- **Na ação da administração:** quem é a pessoa, a justificativa e a senha. O registro completo continua só na trilha da administração.
- **Na descrição do extrato:** e-mail e sequências de cinco ou mais algarismos.

O filtro é `backend/src/modules/auditoria/filtroDaTrilha.js`. Tem uma exceção de segredo: a impressão SHA-256 da resposta de cotação, que o assistente lê de volta para não repeti-la.

## Entrada sem revelar se o login existe

A recusa tem a mesma resposta e espera 250 ms depois de conferir a senha, exista a conta ou não. A gravação corre dentro dessa espera e a resposta não depende dela. Cabem por conta e por hora 30 entradas e 10 recusas; a última que cabe leva `limite_da_hora: true`. Se a gravação falhar, a pessoa entra do mesmo jeito e o erro vai para o log do servidor.

## Só o que mudou

Vale na edição de sete entidades, em lista fechada: `AreaPastagem`, `Bebedouro`, `ConfiguracaoIcone`, `LancamentoTarefa`, `LinhaGeografica`, `PontoReferencia` e `PosicaoRebanho`. A linha guarda, dos dois lados, `id`, `empresa_id` e os campos que mudaram, e a lista em `campos_alterados`.

- Criação e exclusão continuam inteiras. Da criação para a frente, as linhas refazem o registro.
- Registro sem nenhum retrato inteiro na trilha grava a primeira edição inteira. É o caso do grupo do rebanho criado por uma entrada de animais.
- Edição que não muda nada não grava linha. Em área, ponto, linha e tarefa também não muda a versão do registro.
- `Lote`, `SuplementacaoEvento`, `SuplementacaoLote`, `EstoqueLoteNota` e `Produto` ficam inteiras: exclusão, cancelamento, retificação e conferência refazem o passado a partir delas.

### Tamanho da linha de edição

Bytes de `dados_anteriores` + `dados_novos` em texto, medidos no mesmo roteiro contra a `main` (6963e18) e contra esta branch. Entre parênteses, o espaço no banco (`pg_column_size`).

| Edição de um campo | Antes | Depois |
|---|---|---|
| Tarefa com duas fotos de 200 KB | 821.419 (821.430) | 219 (240) |
| Tarefa sem foto | 2.115 (1.809) | 219 (240) |
| Ícone com imagem de 100 KB | 205.478 (205.466) | 196 (210) |
| Área com 150 pontos | 14.075 (5.920) | 219 (239) |
| Área com 60 pontos | 6.373 (2.857) | 217 (238) |
| Área com 20 pontos | 3.145 (1.860) | 217 (238) |
| Grupo do rebanho, segundo manejo | 1.626 (1.624) | 250 (289) |

O primeiro manejo do grupo segue com 1.627. A criação também encolhe quando há imagem: tarefa com duas fotos, de 410.713 para 1.343; ícone, de 102.743 para 457.

## Linha do tempo de um registro

`GET /registros-globais/:entidade/:registroId/linha-do-tempo?empresa_id=&cursor=&limite=`

- **O que traz:** as linhas da trilha do registro e do que nasceu dele, mais os fatos sem linha própria (movimento do estoque, parcela, baixa, estorno, cabeças que entraram ou saíram do grupo), do mais novo para o mais antigo. Na compra e na venda, segue a cadeia de retificações.
- **Quais registros:** 22 entidades, em `auditoria/linhaDoTempoEntidades.js`. Só entra quem tem fazenda própria. Fora da lista, 404.
- **Isolamento:** antes de ler a trilha, prova que o registro é da fazenda pedida. Registro inexistente, de outra fazenda ou de outro cliente recebe o mesmo 404. No excluído de vez, vale a fazenda gravada na linha da exclusão.
- **Permissão:** ver a tela do módulo; sem ela, 403. O antes e o depois só saem para quem tem acesso total, porque a trilha guarda custo. Os outros veem quem, quando, o quê e o nome dos campos.
- **Páginas:** 50 por vez, até 200. O cursor é assinado e só serve para o mesmo cliente, fazenda e registro.
- **Linhas antigas:** passam pelo filtro de hoje antes de sair.

## Limites

- Retrato maior que 64 KB, ou o que passar de 2 MB na página, sai sem os valores (`valores_omitidos`). A cadeia de retificações para em 50 (`cadeia_cortada`).
- A recusa em conta desativada e a senha atual errada na troca de senha não geram linha.
- A gravação da recusa não segura a resposta: se demorar mais que 250 ms e o servidor for congelado, essa linha pode se perder.
- Nome de terceiro no texto do extrato não é reconhecido. Só e-mail e números são.
- `Bebedouro` e `ConfiguracaoIcone` não gravam linha na edição igual, mas o registro ainda recebe carimbo novo de atualização.
- Mudança propagada por outra tela (o nome do setor na área, por exemplo) aparece na trilha de quem mudou, não na do registro que recebeu a cópia.

## O que ficou de fora

- A proteção da trilha no banco vale para o papel `maike_vercel`. Em 2026-12-22 o servidor de produção conectava como `postgres`, dono das tabelas: até a conexão ser trocada, o banco não impede apagar a trilha. No código do servidor, só a exclusão de conta altera linhas, e nenhuma rota apaga.
- Tela da linha do tempo: a rota existe, nenhuma tela a usa ainda.
- Prazo de guarda e limpeza de linhas antigas: não decidido.
- Criação de cliente pela administração e execução das automações: seguem como estavam.

## Testes

Novos: `trilhaFiltroD703`, `trilhaSessaoD703`, `trilhaEdicaoD703`, `linhaDoTempoD703`, `rastreabilidadeTrilha` e `rastreabilidadeIndicesMigration`, mais um caso em `assistenteCartoesP5`. Contra a `main`, falham; aqui, passam.

Testes antigos que mudaram, porque fixavam o que a decisão troca:

| Teste | O que mudou |
|---|---|
| `adminReemitirSenhaS04P3` (RS-01) | a reemissão soma exatamente uma linha na trilha do cliente; o teste confere também que ela não tem ator nem segredo |
| `excluirContaCopiasDoNome`, `senhaUsuariosD534`, `trocaSenhaInicialS04P2` | as contagens da trilha deixam de fora as linhas de entrada |
| `setorNativo` e as fotos do banco em `gestaoP3Cenario.mjs`, `patrimonioP1AbastecimentoCenario.mjs` e `estoqueP1MCenario.mjs` | idem: provam o que as operações gravam, não quem entrou |
| `sqlEditorPreservaMaike` (PM-06) | 125 linhas apagadas, não 124: o próprio teste entra no sistema antes |
| `sessaoTenantRevalidada` (SR-02) | tira as linhas da conta antes de apagá-la, porque a de entrada a prende pela chave estrangeira |

`estoqueP0ReconciliacaoR2` (RX1) mede o plano que o banco escolhe e depende do estado físico dele: num dos bancos de teste, já muito usado, falha igual na `main` e nesta branch; no outro, passa nas duas.
