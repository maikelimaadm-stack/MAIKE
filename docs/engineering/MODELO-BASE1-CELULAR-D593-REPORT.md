# Modelo Base1 do celular — relatório (D-PROD-593)

**Missão:** um modelo só para toda tela de formulário do celular. **Tipo:** visual. **Decisão:** D-PROD-593.

## O que entrou

- Peças únicas: `B1Linha` (linha), `B1Escolha` + `B1MenuDeEscolha` (escolha), `B1LinhaEscolha`, `B1Linhas`,
  `B1LinhaFoto`, e o estilo `src/styles/base1-modelo-linhas.css`.
- Configuração única: `src/lib/base1/` (medidas, lugar da linha, pesquisa, unidade, contexto da linha).
- Telas no modelo: os 24 cadastros, lançamentos de lote, tarefa, depósito, cocho, novo movimento de estoque e
  lançamento financeiro.

## O que ficou de fora

- Atividades (lista do pasto, lançar atividade, máquinas do serviço, diário, operador): dependem de servidor novo.
- Tema escuro, tablet e computador: não conferidos nesta missão.
- Entrada de estoque: cabeçalho do produto, "Duplicar" e "Adicionar produto" da tabela nova seguem como vieram.
- Bens patrimoniais: Observações fica no fim do 1º cartão. Tarefa: a descrição fica em cima.

## Conferência feita

- Na tela, 390 × 844: 24 cadastros e os lançamentos sem achado no motor do computador; amostra de 9 telas no motor
  do iPhone sem achado; toque em todas as linhas de escolha abriu.
- App instalado do iPhone: não conferido aqui (precisa do aparelho).

## Fechamento (testes de tela antigos)

- **Numeração:** a `main` já tinha usado D-PROD-588 a 592 (MAK IA e etiquetas); esta decisão passou a **D-PROD-593**
  e o marcador a D-PROD-594. Relatório renomeado junto.
- **Desenho velho (teste atualizado):** 33 dos 37 arquivos que falhavam — textos sem maiúsculas, menu colado na
  linha antes da folha, "Limpar seleção" no lugar do ✕, campo vazio "Selecionar"/"Digitar", tipo de movimento como
  linha de escolha, cartão de fotos sem título no celular, guardas de leitura de código apontando para `B1Escolha`.
- **Defeitos corrigidos no código:**
  - `B1MenuDeEscolha`: o Esc fechava o menu e também a janela ou a folha de baixo (ouvia a janela sem captura);
    o menu não punha o foco na escolhida, não andava com ↑ ↓ Home End e não devolvia o foco ao campo.
  - `B1Escolha`: no iPhone, "Pesquisar" abria a lista do sistema sem o campo de pesquisa (com até 7 opções).
  - CSS novo (`ds-menu-suspenso.css`, `ds-modelo-janelas.css`, `ds-vidro.css`): cor e sombra soltas no lugar dos
    tokens, dois tokens que não existiam (tema escuro ficava na cor reserva), altura `100dvh` sem a medida do
    aparelho e uma regra do vidro sem a força necessária. Token novo `--ds-veu-menu`.
  - `ResumoTarefasMapa`: o título da tarefa ia em maiúsculas e voltava com cada palavra em maiúscula.
  - `FormularioTipoTarefa`: texto só de leitura "NÃO GERA" diferente da opção "Não gera".
  - `MgSelect`: no celular dizia abrir uma lista (`aria-haspopup="listbox"`) e abre um menu.
- **Bateria:** `npm run test:smoke` 6905 de 6905.
