# Lixeira de 30 dias — servidor (D-PROD-730)

**Tarefa:** Criar uma lixeira de 30 dias no MAIKE · **Branch:** `claude/lixeira-servidor` · **PR:** servidor (1 de 2)

O que a pessoa exclui fica guardado 30 dias e pode voltar, com o registro de quem excluiu e de quem restaurou. Esta PR é só o servidor: sem tela e sem CSS. A migração `20270108100000_lixeira` cria uma tabela vazia e entra **antes** do merge ([runbook](./MAIKE-LIXEIRA-RUNBOOK-RELEASE.md)).

## Como funciona

1. A exclusão guarda a cópia em `ItemLixeira`, na mesma transação, e apaga como sempre apagou. Se a cópia falhar, a exclusão não acontece.
2. O registro sai de verdade da tabela dele. O documento de estoque, financeiro e rebanho continua estornado como hoje. Por isso nenhum saldo, lista, relatório, busca ou resposta do MAK IA precisou de filtro.
3. Restaurar devolve, registra na trilha e esvazia a cópia. Pedir duas vezes não faz duas vezes.
4. Passados 30 dias o item não aparece nem volta. A remoção definitiva da cópia está pronta e **desligada**.

## O que volta, e como

| O quê | Como volta |
|---|---|
| Cadastros, bens, automações, documentos do MAK IA | Igual, com o mesmo número. A automação volta desligada |
| Tarefas, com comentários, anexos e responsáveis | Igual |
| Áreas, pontos, cochos e bebedouros do mapa | Igual |
| Planejamento, anexos e manejo do lote | Igual |
| Movimentação do rebanho e entrada de animais | Igual. Se algo posterior depende dela, recusa e diz o que excluir antes |
| Entrada e saída de estoque, atividade, diário de máquina, manutenção, leitura de cocho | Lançado de novo, com número novo e os mesmos lotes. Sem saldo no lote, recusa |
| Lançamento financeiro e rascunho | Lançado de novo, com as parcelas. Moeda da empresa mudou: recusa |
| Ajuste de contagem do estoque | Não volta: a contagem vale para o dia em que foi feita |

A saída e a venda lançadas de novo usam o custo médio de hoje, e a resposta avisa. O que dependia do item e já não existe (a categoria, o depósito) impede a volta com o nome do que restaurar primeiro. Nome já usado por outro cadastro também impede.

**Fora da lixeira:** usuário, permissão, conversa e anotações do MAK IA. Cancelamento também: o cancelado continua visível no módulo.

## Quem pode

Vê e restaura quem pode excluir aquele tipo naquela fazenda. O item de outro cliente responde "não encontrado".

## Organização

- `POST /conta/organizacao/excluir` com `guardar_30_dias: true`: o acesso fecha na hora; os outros usuários perdem nome, login e e-mail na hora, como hoje; a conta do dono fica só para ele poder voltar atrás.
- `POST /conta/organizacao/restaurar`, com o login e a senha do dono, dentro de 30 dias. Os outros usuários precisam ser cadastrados de novo.
- Passados os 30 dias, a rodada das automações termina a exclusão. Isso sempre roda: é o prazo que o dono escolheu.
- Sem o campo, a exclusão é imediata, como hoje. O aplicativo de hoje não manda o campo, então a tela e a Privacidade continuam dizendo a verdade até a PR da tela.
- A troca do nome da pessoa excluída também limpa as cópias que estão na lixeira.

## Rotas novas

`GET /lixeira`, `POST /lixeira/:id/restaurar`, `POST /conta/organizacao/restaurar` (pública, 10 tentativas por minuto).

## Travas

- LX8 (`lixeira.test.mjs`): arquivo do servidor que apaga registro sem guardar reprova, salvo os explicados na lista do teste.
- `lixeiraCopia.test.mjs`: compara as tabelas filhas de cada tipo com as chaves do banco. Tabela filha nova reprova até entrar na lista.
- `diagnosticoIntegridade`: a fazenda guardada na lixeira é retrato, como na trilha.

## O que falta

- **Tela**, em site, iPhone e Android, com os textos de Privacidade e de Excluir organização: ver [o relatório da tela](./MAIKE-LIXEIRA-TELA-D735-REPORT.md).
- **Ligar a remoção definitiva:** só com o sim do proprietário.
- O que foi excluído antes desta versão não está na lixeira.

## Limites conhecidos

- Com a remoção definitiva desligada, a cópia vencida continua no banco, sem aparecer e sem voltar.
- Aparelho sem internet com uma exclusão na fila apaga de novo o registro que outra pessoa já restaurou. Ele vai outra vez para a lixeira.
- "Restaure antes" diz só o tipo, sem o nome, a quem não pode ver aquele tipo.

## Revisão independente

Uma segunda leitura do código, antes da PR, achou e esta PR já corrige: fazenda com item na lixeira não podia ser excluída; automações do dono seguiam rodando com a organização fechada; a organização que falhasse no fim do prazo segurava as outras; a compra de animais restaurada depois da conta perdia a ligação; atividade, diário, manutenção e venda não achavam o lote novo da entrada restaurada; exclusões simultâneas do mesmo anexo deixavam dois itens; nome de pessoa como nome do item. Cada um com teste, menos o último.

## Conferência

2026-12-22, PostgreSQL 16 local, com a main de hoje junto:

- servidor: 3.650 testes; os da lixeira cobrem excluir, ver, restaurar, repetir, recusar, permissão, outra organização, prazo e organização;
- migração: os 9 ensaios de ordem de produção e o runner (551 testes) com a tabela nova na lista; aplicar, recusar a segunda vez e voltar, no runbook §7;
- telas atuais: a suíte inteira, sem mudança;
- `gate:*`, tipos, lint, build e tamanho do app.
