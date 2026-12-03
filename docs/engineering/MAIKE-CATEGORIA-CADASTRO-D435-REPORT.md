# Categoria do cadastro em todo lugar — D-PROD-435

**Data:** 2026-12-03 · **Decisão:** [D-PROD-435](./DECISIONS.md) · **Branch:** `claude/categoria-cadastro`

## Problema

- O grupo aparecia com dois nomes: "KM - 16 · Garrote 13 a 24 meses" (pasto + categoria oficial, montado pelo servidor) e "GARROTE 13 A 24 MESES" (categoria do cadastro).
- Telas mostravam a categoria oficial antiga ("Bezerro 0 a 12 meses"), que o proprietário não usa mais.
- A Mudança de categoria pedia duas escolhas (oficial e de manejo).
- A Entrada de animais tinha "Categoria de manejo" e "Categoria" (oficial).

## O que mudou

| Parte | Antes | Agora |
|---|---|---|
| Nome do grupo | "Pasto · oficial" | categoria do cadastro (+ sigla do identificador) |
| Detalhes, mapa, filtro, insights | oficial | categoria do cadastro |
| Morte / Abate / Nascimento / Pesagem | uma linha por oficial | uma linha por categoria do cadastro |
| Mudança | "Para" oficial + categoria de manejo | só "Para", com as categorias do cadastro |
| Entrada de animais | manejo + oficial + sexo | Categoria (cadastro) + Sexo |

A regra fica em `src/domain/rebanho/nomeDoGrupo.js`. O servidor continua guardando a oficial e o nome "Pasto · oficial" (o histórico depende dele); só a tela troca.

## Servidor

A Mudança aceita `categoria_manejo_id_atual` (opcional). Serve para trocar entre duas categorias do cadastro com a mesma oficial (ex.: BEZERRO MAMANDO 0–8 → BEZERRO 09 A 12 MESES). O app só manda o campo quando precisa. Com o servidor antigo, essa troca específica é recusada; as outras funcionam. O app de teste usa a API de produção, então isso só vale depois do merge na `main`.

## Dados de produção (somente leitura)

- "GARROTE 13 A 24 MESES" cadastrada como Fêmea, 37+ meses: deriva "Vaca + 36".
- "TESTE" Macho 0–8: mesma faixa de BEZERRO MAMANDO; o nascimento de macho fica ambíguo.

**Corrigido em 2026-12-03, com o GO do proprietário:** as duas foram inativadas (`UPDATE "CADCATEGORIA" SET ativo = false` só nesses dois ids, com a condição de não haver grupo nelas). Antes, conferido: 0 grupos (`PosicaoRebanho`), 0 linhas de entrada (`CADANIMAISLINHA`), 0 regras de formulação (`CADFORMULACAOREGRA`). O servidor só usa categorias ativas; com isso some a ambiguidade do nascimento de macho (BEZERRO MAMANDO fica a única de 0–8). Para desfazer, reativar no cadastro.

## Verificação

- `npx vitest run` — suíte completa.
- `npm run gate:types`, `npm run typecheck:backend`, eslint nos arquivos alterados.
- Servidor: R4b em `backend/tests/r2eR5ComandosLedgerConvertidos.test.mjs` (Postgres local).
