# Importar planilha dentro do MAK Studio (D-PROD-739)

- **Tarefa:** pôr automações e relatórios no MAK Studio
- **Branch:** `claude/studio-importador-tela`

Sem migração. A tela usa o importador da D-PROD-733.

## O que mudou

| Onde | Agora |
|---|---|
| MAK Studio, faixa de partes | "Importar planilha" ("Importar" no celular) |
| Lista | cada planilha enviada na fazenda: cadastro, linhas, quantas entraram, situação e quando foi enviada |
| Nova importação | escolher o cadastro (produtos, parceiros ou máquinas e veículos) e o arquivo, em Excel ou CSV |
| 1. Colunas | qual coluna é qual campo, já sugerido; valor igual para todas as linhas; modelo guardado; prévia |
| 2. Conferir | o que entra e o que fica de fora, com o motivo de cada linha; nada foi gravado |
| 3. Gravar | em pedaços, com andamento, pausa e continuação; no fim, guardar o modelo e abrir o cadastro |

## Conferido

- Domínio e tela com a leitura, a conferência e a gravação reais em memória (`makImportadorDominioD739`, `makImportadorTelaD739`).
- A tela contra o servidor e o PostgreSQL de teste: 130 produtos em XLSX, em dois pedaços, com linha repetida e modelo reaproveitado; parceiros em CSV com data de duas leituras.
- Fotos no computador, no tablet e no celular, claro e escuro (`tests/visual/makImportador.spec.mjs`).

## Ok do proprietário

Fotos reais aprovadas em 23/12/2026 (4h06, Cuiabá): "Levar as três telas", em resposta à pergunta que nomeia a tela de importar planilha.
