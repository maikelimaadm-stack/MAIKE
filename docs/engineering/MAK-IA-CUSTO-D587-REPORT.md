# MAK IA etapa 2 — controle de custo do assistente (D-PROD-587)

## O que mudou

- `backend/src/modules/assistente/assistenteCusto.js` (novo): tabela de preços, soma do `usage` de cada chamada, limites em vigor, uso recente pela janela do banco, conferência dos limites e gravação do uso na `AuditLog`.
- `backend/src/modules/assistente/assistenteService.js`: `perguntar` confere os limites antes de chamar a API, soma o uso de cada volta e grava uma linha no fim (também quando dá erro depois de alguma resposta). Modelo e tamanho do resultado de ferramenta vêm do ambiente, com padrão seguro.
- `backend/src/shared/errors/errorCodes.js`, `src/apis/_core/ApiError.js`, `src/apis/_core/nativeHttpClient.js`: códigos `ASSISTENTE_LIMITE_DIARIO` e `ASSISTENTE_TETO_MENSAL` (429).

## Variáveis de ambiente (todas opcionais)

| Variável | Padrão | O que faz |
|---|---|---|
| `ASSISTENTE_PERGUNTAS_DIA_USUARIO` | 40 | Perguntas por pessoa em 24 h (0 desliga) |
| `ASSISTENTE_TETO_30D_CLIENTE_USD` | 30 | Gasto em dólar por conta em 30 dias (0 desliga) |
| `ASSISTENTE_MODELO` | modelo de hoje | Troca o modelo (`claude-…`) |
| `ASSISTENTE_MAX_RESULTADO_CHARS` | 30000 | Tamanho máximo do resultado de cada ferramenta |

## Consulta do gasto

```sql
select date_trunc('day', "createdAt") as dia,
       count(*) as perguntas,
       sum((dados_novos->>'custo_usd')::numeric) as custo_usd
from "AuditLog"
where entidade = 'AssistenteUso' and acao = 'assistente.uso' and cliente_id = $1
group by 1 order by 1 desc;
```

## Sem migração

O uso fica na `AuditLog`, que já existe e já tem o índice certo. Nada para aplicar no banco.
