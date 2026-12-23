# O servidor pronto para a tela de importar planilha do MAK Studio (D-PROD-739)

- **Tarefa:** pôr automações e relatórios no MAK Studio
- **Branch:** `claude/studio-importador-servidor`

Sem migração, sem tela nova e sem mudança visual.

## O que mudou

| Pedido | Antes | Agora |
|---|---|---|
| `POST /plataforma/importacoes` e `GET …/:id/sugestao` | os campos do cadastro, sem as listas | cada campo de escolha com os nomes aceitos, as primeiras linhas da aba e quantas linhas de dados há |
| `GET …/:id/linhas` | uma situação por vez | também `situacao=FORA`: tudo o que não entra, na ordem da planilha |
| Aviso de arquivo repetido | data ao contrário (2026-12-22) | 22/12/2026 |

## Conferido

`plataformaImportador` contra PostgreSQL, pelas rotas de verdade.

## Falta

A tela, em PR própria, com as fotos para o ok do proprietário antes do merge.
