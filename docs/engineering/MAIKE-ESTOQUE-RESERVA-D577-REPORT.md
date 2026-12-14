# Estoque: reserva de insumos pelo planejamento (D-PROD-577)

## Pedido

Item 2 do plano de estoque aprovado pelo dono: mostrar quanto de cada insumo o planejamento das atividades já tem comprometido, e se vai faltar.

## Antes

- O saldo do estoque não sabia do planejamento. Um produto previsto para a adubação da semana que vem aparecia todo como livre.

## Depois

- `GET /estoque/reservas?empresa_id=…` devolve, por produto: saldo da fazenda, reservado, disponível, falta, a próxima data prevista e uma linha por etapa que reserva.
- Reservado = dose por ha × área trabalhada, na unidade de estoque, menos o que já foi lançado na etapa. Só processos em aberto e etapas pendentes ou em andamento.
- Filtros opcionais: `produto_id` e `ate` (data prevista até o dia).
- Dose numa unidade que não converte mais volta marcada `sem_conversao` e fica fora da conta.
- Somente leitura: nada é gravado nem bloqueado. Sem migration.

## Arquivos

| Arquivo | Mudança |
|---|---|
| `backend/src/modules/estoqueConsulta/estoqueReservas.js` | a conta da reserva |
| `backend/src/modules/estoqueConsulta/estoqueConsultaRoutes.js` | rota `GET /estoque/reservas` |
| `backend/tests/estoqueReservas.test.mjs` | testes novos |

## Fora desta missão

- A tela (web, iPhone e Android), numa PR visual separada.
- Próximas: ponto de reposição por depósito e documento repetido (nota + fornecedor).
