# Carga sintética

Enche um PostgreSQL **local e descartável** com dados inventados e mede as leituras do MAIKE. Nunca roda em produção, não usa dado real e não faz parte da CI (D-PROD-701).

## O que tem aqui

| Arquivo | Faz |
|---|---|
| `gerar.mjs` + `sql/` | enche o banco; confere tudo no fim |
| `medir-consultas.mjs` + `consultas/leituras.sql` | tempo de cada leitura em SQL, com o plano |
| `medir-api.mjs` + `rotas.mjs` | sobe o servidor de verdade e mede as rotas com várias pessoas ao mesmo tempo |
| `cenarios.mjs` | os cenários e a trava de ambiente |

## Cenários

| Nome | Clientes | Fazendas | Cabeças | Movimentações | Banco | Tempo para gerar |
|---|---|---|---|---|---|---|
| `pequeno` | 1 | 3 | 5 mil | 10 mil | 53 MB | 5 s |
| `medio` | 10 | 50 | 100 mil | 500 mil | 1,5 GB | cerca de 1 min |
| `longo` | 1 | 5 | 50 mil | 500 mil | 1,4 GB | cerca de 1 min |
| `grande` | 100 | 500 | 1 milhão | 5 milhões | não medido | não medido |

O `longo` existe porque as leituras são por cliente e fazenda: o que pesa é o histórico de cada fazenda. O rebanho é por lote e pasto, com quantidade, como no sistema.

## Como rodar

```bash
export PERF_TEST_LOCAL=sim
export DATABASE_URL=postgresql://USUARIO:SENHA@localhost:5432/maike_perf   # o nome precisa ter "perf"

createdb maike_perf
MIGRATION_DATABASE_URL=$DATABASE_URL npm run deploy:migrate
node scripts/performance/carga/gerar.mjs pequeno

node scripts/performance/carga/medir-consultas.mjs            # todas; aceita um filtro: estoque
node scripts/performance/carga/medir-api.mjs                  # 1, 10 e 50 pessoas, 3 rodadas
PERF_PESSOAS=1,10 PERF_ROTAS=rebanho PERF_SAIDA=/tmp/antes.json node scripts/performance/carga/medir-api.mjs
```

O gerador precisa do `psql` e de um banco vazio. Para começar de novo, apague o banco e crie outro.

## A trava

Os três scripts param antes de abrir conexão se faltar `PERF_TEST_LOCAL=sim`, se o servidor não for local, se o nome do banco não tiver "perf" ou se outra variável de conexão (inclusive no `.env`, na medição pela API) apontar para outro lugar. A base é `../benchGuard.mjs`. Teste: `scripts/tests/deploy/carga-guard.test.mjs`.

## Como ler os números

- Servidor, banco e quem pede dividem a mesma máquina: servem para comparar antes e depois, não para prometer o tempo de produção.
- Cada "pessoa" pede uma rota atrás da outra, sem pausa. Dez pessoas aqui são bem mais do que dez pessoas usando o app.
- Compare sempre no mesmo banco, com a máquina parada, e olhe a mediana das rodadas.
- As datas da carga terminam em 20/12/2026.
- A medição pela API cria um administrador sintético e o apaga no fim. O limite de pedidos por minuto é aumentado só dentro dela.
