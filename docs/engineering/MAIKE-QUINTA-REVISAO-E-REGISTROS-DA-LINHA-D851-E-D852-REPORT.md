# Quinta revisão do Studio e os registros de uma linha (D-PROD-851 e 852)

**Branch:** `claude/quinta-revisao`. **Migração:** nenhuma.

## Antes e depois

- **Antes:** o relatório agrupado mostrava o número e parava ali. **Depois:** tocar na linha abre os registros que o formam, com o mesmo total, e dá para baixar só eles.
- **Antes:** sair do Studio pelo menu, pelo chat ou pelo MAK IA perdia o que faltava guardar, sem avisar. **Depois:** pergunta antes, uma vez só.
- **Antes:** os lançamentos prontos paravam nos 50 primeiros, sem ordem de vencimento, e os da versão antiga de uma automação ficavam junto dos novos. **Depois:** o que vence antes vem primeiro, em páginas, e a versão nova troca os da antiga.
- **Antes:** a rodada em que a automação falhou se perdia. **Depois:** ao religar, roda uma vez, por até 31 dias.
- **Antes:** o relatório aberto podia misturar números de momentos diferentes. **Depois:** cada página traz a marca das contas, e a tela relê quando ela muda; há também o botão "Atualizar".

## O que mudou no código

| Parte | Arquivos |
|---|---|
| Registros da linha | `compartilhado/plataforma/relatorios/detalhe.js`, `backend/src/plataforma/relatorios/gerar.js`, `rotasDosRelatorios.js`, `JanelaDosRegistros.jsx`, `TabelaDoRelatorio.jsx`, `AbaVer.jsx` |
| Prontos e rodada que falhou | `backend/src/plataforma/automacoes/` (`propostas.js`, `rodar.js`, `agendador.js`), `JanelaDePropostas.jsx` |
| Sair com algo por guardar | `useSairDoRegistro.js`, `Layout.jsx`, `AssistenteFlutuante.jsx` |
| Relatório com os dados de agora | `AbaVer.jsx`, `makRelatoriosService.js`, `rotasDosRelatorios.js` |

## Como foi conferido

- Com PostgreSQL de verdade: a soma dos registros de cada linha dá o número dela, e todas juntas dão todos os registros do relatório; subtotal e cruzado também; grupo que não é do relatório é recusado; exportar pede a permissão de exportar.
- Telas em computador, tablet e celular, claro e escuro, com fotos novas em `tests/visual/referencias/`.
- Cada erro da revisão tem o teste que o reproduz.

## Riscos

- **Dois cliques na linha** antes não faziam nada; agora abrem a janela. A seleção de texto na célula continua.
- **Janela com muitas linhas:** vem de 100 em 100, com "Mostrar mais".

**Reversão:** reverter o commit; nada muda no banco.
