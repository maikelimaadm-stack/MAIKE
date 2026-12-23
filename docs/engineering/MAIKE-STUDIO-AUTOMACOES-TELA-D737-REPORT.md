# A tela de automações do MAK Studio (D-PROD-737)

- **Tarefa:** pôr automações e relatórios no MAK Studio
- **Branch:** `claude/studio-automacoes-tela` (fotos aprovadas pelo proprietário em 22/12/2026)

Só tela. Sem migração. Escondida para quem não tem o Studio ligado.

## O que entrou

| Onde | O quê |
|---|---|
| `src/components/makAutomacoes/` | lista, as três etapas, resumo e simulação, publicar, histórico, versões, prontas e lançamentos prontos |
| `src/domain/makAutomacoes/` | da definição para os campos da tela e de volta, as palavras e as sete prontas |
| `src/services/makAutomacoesService.js`, `src/apis/mak-automacoes/` | o que a tela chama |
| `src/components/makStudio/partesDoStudio.js` | a linha que põe a parte na moldura |
| `compartilhado/plataforma/automacoes/definicao.js` | uma frase de recusa mais clara |

## Conferido

- Contra o servidor de verdade com PostgreSQL, pela própria tela: montar em branco e de uma pronta, simular, publicar e ligar, rodar, confirmar o lançamento que ela deixou, sair com mudança por salvar, voltar versão, tirar de uso, publicar de novo e arquivar. As sete prontas simulam.
- `makAutomacoesD737` repete o caminho sem banco, em toda verificação.
- Achado e corrigido: depois de salvar uma automação nova, a tela perguntava se era para sair sem salvar.

## Falta

- Automação sobre módulo criado no Studio: o servidor ainda não oferece esses dados às regras.
