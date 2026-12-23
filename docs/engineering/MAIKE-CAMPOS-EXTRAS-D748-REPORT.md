# Campos criados no MAK Studio nos cadastros que já existem: o servidor (D-PROD-748)

**Tarefa:** Criar campos novos nos cadastros que já existem · **Branch:** `claude/campos-extras-servidor` · **PR:** servidor (sem tela)

Pedido de Maike em 22/12: criar, pelo MAK Studio, campos novos em Produtos, Máquinas, Parceiros, Setores e Depósitos.

## Como ficou

1. **A definição.** `extensao` é mais um tipo do ciclo do Studio. A pessoa escolhe o cadastro, cria os campos e publica; as rotas `/studio/definicoes` são as mesmas.
2. **O valor.** Mora na coluna `extras` do próprio cadastro. Renomear o campo não perde nada, e retirar o campo guarda o valor.
3. **Ler.** As rotas de abrir e de listar juntam `extras` (só o que a pessoa vê) e `extras_versao`. Sem campo publicado, a resposta é a de antes.
4. **Gravar.** Criar e editar aceitam `extras` e `extras_versao`. Vai só o campo que mudou; os outros ficam como estavam.
5. **Cadastro citado.** Campo do tipo "cadastro" é relido no servidor: precisa existir, ser da fazenda e a pessoa precisa vê-lo.

| Recusa (400, campo `extras`) | Quando |
|---|---|
| `extras_invalidos` | obrigatório vazio, campo que não existe, valor que não serve |
| `extras_sem_versao`, `versao_desconhecida` | faltou a versão, ou ela não existe |
| `extras_indisponiveis` | não há campo publicado, ou a pessoa não tem o Studio |
| `registro_invalido` | o cadastro citado não existe ou é de outra fazenda |

Toda recusa desfaz a gravação inteira e diz "nada foi gravado".

## O que a revisão achou

- **Cadastro que o campo põe sozinho:** o valor padrão de um campo ligado a outro cadastro também é relido antes de gravar. O que não existe mais, é de outra fazenda ou não está liberado sai, e o campo começa vazio. Vale também para os módulos criados.
- **Campo restrito e depois retirado:** quem chega com a versão antiga (celular sem sinal) segue sem poder mudá-lo, e o histórico não mostra o valor.

## O que não muda

- **Saldo, custo e financeiro:** nenhuma consulta fora de `camposExtras.js` traz a coluna. Um teste compara saldo, custo e lotes antes e depois, e outro procura quem mais a cite.
- **Aplicativo antigo:** não manda `extras`, e nada se apaga.
- **Lixeira:** excluir e restaurar devolve os campos.

## Banco

`20270203100000_campos_extras_nos_cadastros`: cinco `ADD COLUMN "extras" JSONB`, vazias. Ensaiada num banco com 2.000 produtos: os dados ficaram iguais, a segunda aplicação é recusada e o esquema bate com o do código. Aplicada em produção em 23/12/2026.

O servidor confere se a coluna existe; sem ela, os campos novos ficam desligados e os cadastros continuam funcionando **desde que `extras` não venha no pedido**.

A conferência de antes do merge aprendeu a aceitar coluna JSON em tabela antiga só quando nasce vazia (testes B98a a B98c). `preflight-schema` passa a cobrar as cinco colunas.

## Falta

Telas de Produtos e depois dos outros quatro, exportação, relatórios, importação, conversa e Lotes.

## Reversão

Tirar a chave `MAK_STUDIO_LIGADO_PARA`, ou reverter o commit. A coluna pode ficar.
