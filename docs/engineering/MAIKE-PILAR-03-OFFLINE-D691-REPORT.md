# Pilar 3 — lançar no campo sem internet (D-PROD-691)

**Missão:** terceiro pilar do programa, segundo na ordem. **Sem migração, sem CSS.** Usa o motor de sincronização, os estados e o "Apagar cópias" que já existem (D-PROD-295, D-PROD-655).

## O que passa a funcionar sem internet

| Lançamento | Enquanto espera | Quando sobe |
|---|---|---|
| Bebedouro | primeiro na linha do tempo; dá para excluir | na ordem, por bebedouro |
| Atividade (um ou vários pastos, com ou sem planejamento, produtos, máquinas, equipe) | na lista; dá para excluir | cada uma por si: a recusada não segura as outras |
| Diário da máquina (uso, troca de implemento, deslocamento, insumos) | no dia da máquina; dá para excluir e informar a chegada | registro e troca do implemento no mesmo envio |
| Manutenção com peças | na lista do bem; dá para excluir | o servidor confere o saldo das peças |
| Abastecimento | primeiro na lista; dá para excluir | o servidor confere saldo, lotes e medidor |

Recusa do servidor: o registro fica na janela **Sincronização**, com o motivo, **Tentar de novo** e **Excluir**.

## Garantias e a prova de cada uma

| Garantia | Teste |
|---|---|
| Nada duplica quando a resposta se perde | BSI-03; backend `bebedouroHistoricoSemInternet` |
| O excluído no servidor não volta por um reenvio atrasado | backend `bebedouroHistoricoSemInternet` |
| 7 e 15 dias sem sinal, com o app atualizado no meio | DIAS-01 |
| 5.000 registros, com a rede caindo no meio: retoma de onde parou, na ordem | VOL-01 (fila em memória) |
| Um recusado não segura os outros | ASI-03 |
| Sinal fraco no abastecimento: pergunta e guarda; sem sinal, guarda direto | `abastecimentoSemInternetD691` |
| O formulário de abastecimento abre sem sinal com máquinas, produtos e depósitos | CSI-02 |

## Limites

- Provado em teste, com servidor falso e banco de testes. Falta conferir num iPhone e num Android de verdade, em modo avião.
- Editar o que já está no servidor, concluir manutenção ou serviço, escalar máquina e cancelar abastecimento pedem internet.
- Sem sinal, o abastecimento e a atividade não mostram o saldo real do estoque: quem confere é o servidor, ao receber.
- A baixa guarda produtos, depósitos, manutenções e planos de até 60 máquinas por fazenda; das demais, só o que já foi aberto no aparelho.
- O token de acesso continua onde está hoje. Levar para o cofre do aparelho pede plugin nativo e build novo nas lojas.

## Reversão

Reverter o commit. O que já estiver na fila de um aparelho fica guardado, sem ser apagado.
