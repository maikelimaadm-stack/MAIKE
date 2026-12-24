# Do número ao registro (D-PROD-853)

**Branch:** `claude/do-numero-ao-registro`. **Migração:** nenhuma.

## Antes e depois

- **Antes:** o relatório dizia quais registros formavam o número, e parava ali. **Depois:** cada registro se abre na tela dele. A parcela e a baixa abrem o lançamento financeiro, e o lote do estoque, a entrada dele.
- **Antes:** o gráfico só mostrava o valor. **Depois:** cada barra, fatia ou ponto abre os registros dele, no relatório e no painel do módulo.
- **Antes:** a simulação da automação que só deixa pronto dizia quantos casos achou. **Depois:** diz quais.
- **Antes:** o modelo de planilha mostrava só quantas colunas tem. **Depois:** mostra que coluna vira que campo.
- **Antes:** o aviso de uma conta a vencer só informava. **Depois:** abre o lançamento dela.

## O que mudou no código

| Parte | Arquivos |
|---|---|
| O que cada lista abre | `backend/src/plataforma/porta/fontes/*.js` (`abre`), `catalogoDados/contratoFonte.js`, `catalogoDados/leitorFonte.js` (`com_destino`) |
| O registro na linha | `backend/src/plataforma/relatorios/gerar.js`, `compartilhado/plataforma/relatorios/montar.js`, `useAbrirRegistro.js` |
| O gráfico | `GraficoDoRelatorio.jsx`, `PainelDaFonte.jsx`, `JanelaDosRegistros.jsx` |
| Simulação e modelos | `PainelDaAutomacao.jsx`, `JanelaDeModelos.jsx`, `importador/importador.js` |

## Como foi conferido

- Com PostgreSQL de verdade: a linha da lista traz o lançamento certo, com o número dele, e o arquivo baixado não traz código nenhum.
- Telas: abrir pela lista, pela janela e pelo gráfico; no toque (com a ordem de eventos de quem não paira), no mouse e no teclado.
- Uma revisão à parte achou 7 erros, os 7 corrigidos antes de entrar.

## Riscos

- **A tela de destino acha o registro pelo número ou pelo nome,** e só depois abre. Se um filtro dela o esconde, ela avisa.
- **O registro inativo** de máquina, pasto, cocho e bebedouro fica sem botão, porque a tela deles só mostra os ativos.

**Reversão:** reverter o commit; nada muda no banco.
