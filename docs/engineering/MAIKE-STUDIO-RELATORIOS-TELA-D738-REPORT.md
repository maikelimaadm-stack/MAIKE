# As telas de relatórios e indicadores do MAK Studio (D-PROD-738, parte 2)

- **Tarefa:** pôr automações e relatórios no MAK Studio
- **Branch:** `claude/studio-relatorios-tela` (imagem aprovada pelo proprietário em 22/12/2026, às 19h47, e as fotos reais às 21h19)

Só tela. Sem migração. Escondida para quem não tem o Studio ligado.

## O que entrou

| Onde | O quê |
|---|---|
| `src/components/makRelatorios/` | lista, Ver, Montar em três etapas com prévia, Versões, relatórios prontos, indicadores, baixar e imprimir |
| `src/domain/makRelatorios/` | do documento para os campos da tela e de volta, as palavras e os seis prontos |
| `src/services/makRelatoriosService.js`, `src/apis/mak-relatorios/` | o que a tela chama |
| `src/services/publicarDefinicao.js`, `src/components/makStudio/` | o que era só das automações e agora serve às duas |

## Conferido

- Contra o servidor de verdade com PostgreSQL, pela própria tela: os seis prontos abrem; em branco, com prévia, em todas as fontes de dados; guardar só para si, publicar, baixar CSV e planilha, trocar o período, tirar de uso, publicar de novo e arquivar; os 29 indicadores.
- `makRelatoriosTelaD738` e `makRelatoriosDominioD738` repetem o caminho sem banco, em toda verificação.
- Achado e corrigido: o relatório guardado não oferecia publicar na aba Ver; o relatório em branco abria com código interno e nome técnico de origem; "1 linha, de 1 registros".
- Da revisão automática da tela de automações, dois defeitos corrigidos aqui, com teste: o que se escrevia enquanto o rascunho era salvo se perdia, e o lançamento criado pela conversa com a máquina escolhida virava aviso ao trocar o que a automação olha. Os relatórios nascem com a mesma proteção.

## Falta

- Relatório sobre módulo criado no Studio: o servidor ainda não oferece esses dados aos relatórios.
