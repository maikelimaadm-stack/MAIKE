# Abastecimento único (D-PROD-760)

**Tarefa:** Deixar o abastecimento igual ao lançamento do mapa · **Branches:** `claude/abastecimento-servidor` (PR 1, servidor) e `claude/abastecimento-tela` (PR 2, tela)

O abastecimento passa a ser um registro só, o do menu Abastecimentos (`AbastecimentoBem`), lançado pelo menu ou pelo mapa. A PR 1 é só o servidor; a tela está na PR 2 ([abaixo](#a-tela-pr-2)). A migração `20270109100000_abastecimento_unico` só acrescenta campos e entra **antes** do merge ([runbook](./MAIKE-ABASTECIMENTO-UNICO-RUNBOOK-RELEASE.md)).

## Antes e depois

| | Antes | Depois |
|---|---|---|
| Lançar pelo mapa | Gravava no diário da máquina; não aparecia em Abastecimentos | Grava o abastecimento, e o diário mostra o mesmo registro |
| Atividade, responsável, setor e área | Só no diário | No abastecimento, opcionais |
| Tanque | Obrigatório, com o produto marcado | O servidor acha; sem tanque também grava |
| Produto em LT, LITRO ou LITROS | Recusado | Vale como litro |
| Leitura do medidor | Obrigatória e maior que a do mesmo dia | A do mesmo dia não barra; quebrado grava sem leitura |
| Errou | Cancelar e lançar de novo | Corrige no próprio registro, com o mesmo número |

## Como funciona

1. **Corpo sem `tanque_id` é o lançamento novo.** Com `tanque_id`, vale a regra de antes: o aplicativo instalado não muda.
2. **Tanque:** o único tanque ativo que aceita o produto. Se a máquina tem um tanque só, sem nenhum produto marcado, ele passa a aceitar. Fora disso, grava sem tanque e só não confere a capacidade.
3. **Atividade:** é a máquina do serviço (`maquina_servico_id`). A área e o setor vêm dela. Sem atividade, a área traz o setor; o setor sozinho também vale. Atividade concluída recusa lançar, corrigir e cancelar.
4. **Volta para a pessoa confirmar:** leitura acima do salto máximo do tipo (`confirmar_salto`) e outro abastecimento da mesma máquina, dia e produto com até 5% de diferença (`confirmar_repetido`). Nada é gravado antes.
5. **Corrigir** (`PATCH /patrimonio-abastecimentos/:id`): só mexe no estoque quando muda o produto, o depósito, a quantidade, a data ou o lote. A saída antiga volta por dentro e fica guardada numa linha cancelada (`versao_de_id`), fora de toda lista, total e consumo. Quem alterou e o antes e depois ficam na auditoria.
6. **Diário da máquina:** as mesmas rotas e o mesmo formato de resposta, agora sobre o abastecimento. Excluir no diário vai para a lixeira.
7. **Formulário numa resposta só** (`GET …-opcoes/formulario`): máquinas, funcionários, atividades abertas, setores, áreas e combustíveis com os depósitos que têm o produto, mesmo com saldo zero. Serve para a tela funcionar sem internet.

## Quem pode

Lançar, ver e corrigir: quem pode em Abastecimentos ou quem lança pelo mapa. Quem só lança pelo mapa, sem "ver custo", recebe tudo sem valores. Em Abastecimentos, corrigir pede a permissão de cancelar.

## O que mais acompanhou

Consumo por máquina na tela e nos relatórios da Plataforma (sem tanque, por produto; o que entrou sem leitura no meio soma), leitura atual, histórico da máquina, linha do tempo, consulta de estoque, diagnóstico de integridade, lixeira, vínculos (quem abasteceu não pode ser excluído; setor e área mostram onde são usados), roteiros do editor de SQL e MAK IA (uma consulta em vez de quatro, e corrigir).

## Limites conhecidos

- **Corrigir a quantidade de um abastecimento que tem outra saída do mesmo combustível depois** é recusado, com o nome do que excluir antes. É a regra do estoque de sempre (D-PROD-314). O que não mexe no estoque corrige sempre.
- Posto externo não se corrige: cancela e lança de novo.
- Produto guardado em unidade que não é litro, quilo nem saco (tambor, por exemplo) continua recusado.
- Abastecimento já gravado no diário antes desta versão continua lá e é lido como sempre. Em produção não havia nenhum em 2026-12-22.

## A tela (PR 2)

Um formulário só, `LancamentoAbastecimento`, o mesmo no menu Abastecimentos e na máquina da atividade no mapa. As regras puras estão em `lib/abastecimentoLancamento.js` e o fluxo em `hooks/useLancamentoAbastecimento.js`.

1. **Máquina e atividade:** data, responsável, máquina, atividade, setor e área, nesta ordem. A máquina com uma atividade aberta traz a atividade; a atividade traz o setor, a área e quem está com a máquina, e trava o lugar. Sem atividade, primeiro o setor, depois as áreas dele. Setor e área não são obrigatórios. No mapa, a máquina, a atividade, o setor e a área já vêm escolhidos.
2. **Abastecimento:** horímetro ou odômetro (com a última leitura embaixo), combustível, de onde saiu (só os depósitos com o produto, mesmo zerados), litros ou quilos, se completou o tanque e observação.
3. **Grava direto.** A janela de revisão saiu. O que falta e o que o servidor recusa aparecem no campo. Medidor quebrado, leitura muito acima e abastecimento parecido viram pergunta.
4. **Corrigir abastecimento** abre o mesmo formulário e manda só o que mudou, com a versão lida. Só com internet.
5. **Sem internet** o lançamento fica no aparelho e sobe com o mesmo código. A baixa de dados busca as opções num pedido só, no lugar de um por máquina e um por produto.
6. **Consulta:** mostra responsável, atividade, setor e área. Tanque, referência e centro de custo só aparecem no registro que os tem.
7. **Campo de escolha com ✕** (todas as telas): o texto comprido corta antes do ✕, sem encostar.

Saíram da tela: o formulário por etapas, a revisão e o posto externo. As funções do corpo antigo continuam em `lib/abastecimentoRegras.js` e na porta, porque os testes de contrato as usam para garantir o aplicativo já instalado.

**Testes:** `abastecimentoLancamentoD760` (regras), `patrimonioAbastecimentos` (tela inteira), `abastecimentoSemInternetD691`, `estoqueLoteAbastecimento`, `depositoDoProdutoMaquinasServico` e `lancamentosSemInternetD691`.
