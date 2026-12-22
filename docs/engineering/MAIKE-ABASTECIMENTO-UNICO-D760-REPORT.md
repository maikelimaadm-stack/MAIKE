# Abastecimento único — servidor (D-PROD-760)

**Tarefa:** Deixar o abastecimento igual ao lançamento do mapa · **Branch:** `claude/abastecimento-servidor` · **PR:** servidor (1 de 2)

O abastecimento passa a ser um registro só, o do menu Abastecimentos (`AbastecimentoBem`), lançado pelo menu ou pelo mapa. Esta PR é só o servidor: sem tela e sem CSS. A migração `20270109100000_abastecimento_unico` só acrescenta campos e entra **antes** do merge ([runbook](./MAIKE-ABASTECIMENTO-UNICO-RUNBOOK-RELEASE.md)).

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

## O que falta

A tela nova, em site, iPhone e Android, com as fotos para o ok do proprietário: PR 2.
