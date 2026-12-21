# Atividades — histórico da máquina e medidor pelo cadastro (D-PROD-643)

**Missão:** a máquina que sai do serviço não some; o medidor segue o cadastro do bem (h, km ou ciclos); custo por unidade do medidor.
**Migração:** nenhuma. **Visual:** nenhum novo (a tela do histórico vem numa PR de visual).

## O que mudou

| Onde | O quê |
|---|---|
| `abastecimentoMedidor.js` | O diário da máquina entra na série do medidor (`origem = 'DIARIO'`): a final do dia e do deslocamento e a leitura do abastecimento; como vizinha posterior, a inicial. Conta o registro cujo bem tem hoje o mesmo tipo de medidor. |
| `diarioMaquinaService.js` | Toda leitura do registro é conferida contra a série (anterior, posterior e salto do tipo, com `confirmar_salto`). Bem sem medidor recusa leitura (`maquina_sem_medidor`). Deslocamento: bem com medidor pede `horimetro_inicial` (abre) e `horimetro_final` (fecha); sem medidor, a hora. |
| `historicoMaquinaService.js` | Novo: o histórico do bem. |
| `diarioMaquinaRoutes.js` | `confirmar_salto` no POST; PATCH do deslocamento aceita `hora_fim` e/ou `horimetro_final`; rota do histórico. |
| App | Lista do serviço com as máquinas que saíram ("Saíram do serviço", só leitura); deslocamento pede a leitura na unidade do cadastro; "Confirmar a leitura?" no salto grande. |

## Rotas

```
GET /processos-area/maquinas/:bemId/historico?empresa_id=E1[&de=2027-01-01][&ate=2027-06-30]
→ { bem: { id, nome, medidor_tipo, medidor_unidade, leitura_atual: { leitura, data, origem } },
    periodo: { de, ate },
    resumo: { uso, unidade, combustivel: { litros, litros_por_unidade, custo }, manutencao: { registros, horas_parada, custo },
              paradas: { registros }, depreciacao: { meses, custo }, custo, custo_unitario },
    servicos: [{ id, servico_id, area_nome, tipo_atividade_nome, operador_nome, ativo, entrou_em, saiu_em, servico_concluido_em }],
    diario: [...], lancamentos: [...], abastecimentos: [...] }

POST  /processos-area/diario-maquina        { tipo: "deslocamento", horimetro_inicial: "1000", ... }   (bem com medidor)
PATCH /processos-area/diario-maquina/:id    { horimetro_final: "1050" }   ou   { hora_fim: "07:30" }   (+ confirmar_salto)
```

Recusas novas (422, `PROCESSO_AREA_INVALIDO`): `maquina_sem_medidor`, `leitura_saida_obrigatoria`, `leitura_chegada_obrigatoria`,
`hora_fim_obrigatoria`, `leitura_menor_que_anterior`, `leitura_passa_posterior`, `salto_grande`.

## Conferido

- `node --test backend/tests/diarioMaquina.test.mjs backend/tests/maquinasServico.test.mjs backend/tests/patrimonioP1AbastecimentosMedidor.test.mjs backend/tests/atividadesMaquinaMaoDeObra.test.mjs`
- `vitest` `maquinasServico*` e `atividadesDoPasto*`
- `typecheck:backend` (zero), `gate:types`, `lint`.
