# Plataforma, PR 1 — base comum, dados, indicadores e porta (D-PROD-734)

- **Tarefa:** módulo único (MAK Studio, automações, relatórios, indicadores, importador e MAK IA), passo 1
- **Branch:** `claude/plataforma-01-base`

Sem migração, sem tela nova, sem mudança visual e sem regra de negócio nova.

## O que existe agora

| Peça | Onde | Quem usa |
|---|---|---|
| Motor: conta exata, medidas com unidade, condições, fórmulas, agregações, períodos, ordem de cálculo | `compartilhado/plataforma/` | indicadores agora; Studio, automações, relatórios e importador depois |
| Catálogo de dados: 18 fontes, com campos, permissões e leitura | `backend/src/plataforma/catalogoDados/` e `porta/fontes/` | indicadores agora; relatórios e automações depois |
| 29 indicadores oficiais, com comparação entre períodos | `backend/src/plataforma/indicadores/` e `porta/indicadores.js` | rotas de leitura |
| Porta: acesso, gravação com recibo e histórico, numeração, leitura de cadastro | `backend/src/plataforma/porta/` | Studio, no próximo passo |
| Trava da fronteira | `gate:fronteira-plataforma` | CI |

Rotas, todas de leitura: `GET /plataforma/fontes`, `GET /plataforma/indicadores`, `GET /plataforma/indicadores/valores`.

**Disponível para quem usa o app: nada ainda.** As rotas respondem, mas nenhuma tela as chama.

## Limites conhecidos

- Custo por hectare, custo por arroba e margens não entram (motivo na decisão).
- Horas paradas somam as manutenções do cadastro do bem e as do diário da máquina. Os dois registros não têm ligação: a mesma parada lançada nos dois lugares conta duas vezes.
- A média do rebanho vem somada do banco, por dia; as outras leituras são linha a linha.
- Leitura acima de 50.000 linhas ou de 12 segundos é recusada com o motivo. Medido num banco de teste com 40 mil lotes de estoque e 60 mil movimentos de rebanho: valor em estoque em 0,4 s, mortalidade com comparação em 0,2 s, 20 indicadores comparados com o ano anterior em 0,8 s.
- Unidade fora da tabela do motor (barril, saca) só se junta com ela mesma e não tem conversão.

## Código existente que mudou

- `modules/patrimonio/abastecimentoConsumo.js`: a consulta dos tanques cheios aceita a fazenda inteira e um período. A consulta por máquina, usada pela tela, continua igual.
- `app.js`: registra as três rotas. `errorCodes.js`: dois códigos novos, `PLATAFORMA_NAO_ENCONTRADO` (404) e `PLATAFORMA_CONFLITO` (409).
- `config/ciclos-permitidos.json`: a pasta `compartilhado` entra na conferência de imports em roda.

## Revisão antes da PR

Uma segunda leitura do código, feita sem ver as conclusões da primeira, achou erros que os testes não pegavam. Todos corrigidos e com teste:

- litros por hora estimado usava o medidor desde a última leitura de qualquer tela, e podia dar 200 L/h no lugar de 2,5;
- máquina com dois tanques tinha as horas contadas duas vezes;
- a disponibilidade descontava parada de implemento e de bem inativo;
- UA por hectare contava gado de curral e de lavoura sobre a área só de pastagem;
- contas a pagar e média do rebanho parariam de responder quando a fazenda passasse de 50.000 linhas;
- somar centenas de divisões estourava; quilo de uma lista somava com litro de outra; leitura demorada saía como "outra pessoa alterou".

## Conferência

Na nuvem, contra PostgreSQL 16: suíte inteira do servidor (4 partes, como na CI), 1.373 testes das travas, suíte das telas, build e tamanho do app. Nada foi medido em aparelho nem em produção.
