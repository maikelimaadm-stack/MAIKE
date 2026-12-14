# MAIKE-ATIVIDADES-SEM-AREAS-VISUAL: aba Atividades no mapa, Com áreas | Sem áreas e hora da máquina opcional (D-PROD-561)

**Data:** 2026-12-11 · **Decisão:** D-PROD-561 · **Servidor:** PR de configuração irmã (D-PROD-560) · **Migration:** nenhuma · **Build novo do app:** não precisa

## Pedido

O proprietário aprovou quatro partes:

- a aba "Atividades" no Mapa Geral;
- a lista de atividades com Com áreas e Sem áreas;
- o cartão "Onde foi feita" no lançamento, com vários pastos ou um centro de custo;
- a hora da máquina opcional.

Esta PR é só a parte visual. O servidor vem numa PR irmã, e aqui a tela segue o contrato combinado, com a API simulada nos testes.

## O que mudou, parte por parte

| # | O que | Onde |
|---|---|---|
| A | Mapa Geral, 4ª aba "Atividades", só com a permissão de ver atividades. Na aba não aparecem lotes, tarefas, cochos nem depósitos. Cada pasto é pintado pela última atividade: verde até 30 dias, amarelo de 31 a 90, cinza depois ou nada. Embaixo do nome: "TIPO · N dias" ou "Nada lançado". Tem a legenda das três cores, "Lista de atividades" embaixo à esquerda e o "+" verde embaixo à direita. Tocar no pasto abre o que foi feito nele. | `src/lib/mapaFoco.js`, `src/components/mapa/AtividadesNoMapa.jsx`, `src/pages/MapaGeral.jsx`, `src/domain/atividades/ultimaAtividadePorPasto.js` |
| A | A barra com 4 abas: mais larga e, só no celular, com a letra menor, para caber de 360 a 390 px. | `src/components/mapa/MapaControlesMobile.jsx`, `src/styles/mapa-controles-v13.css` |
| B | Lista de atividades: Todas / Com áreas / Sem áreas, etiqueta com o pasto ou o centro de custo e "+ Lançar atividade" no fim. A lista de um pasto continua com Planejado / Sem planejamento. | `ListaDeLancadas.jsx`, `regrasDaTela.js`, `AtividadesNoPasto.jsx` |
| B | "+ Nova" e o "+" do mapa começam por Com áreas \| Sem áreas. Com áreas, na página, o pasto vem primeiro, como antes. Sem áreas mostra todos os tipos ativos. | `src/components/lancar-atividade/NovaAtividade.jsx`, `src/pages/LancarAtividade.jsx` |
| C | O cartão "Onde foi feita", logo depois do cartão da atividade (veja abaixo). | `OndeFoiFeita.jsx`, `TelaLancarAtividade.jsx`, `montarLancamento.js`, `useLancarAtividadeDados.js` |
| D | Hora da máquina: o cartão "Horímetro" com a etiqueta "opcional" (veja abaixo). | `TelasDosItens.jsx` (`TelaMaquina`), `SecoesRecursos.jsx`, `TelaLancarAtividade.jsx` |
| Porta | Lançar em lote, o centro de custo no POST simples, o filtro `onde` na lista e a máquina sem horas. | `src/apis/tarefas/processoAreaNativePort.js`, `tarefasApi.js`, `index.js`, `src/services/tarefaCadastroService.js`, `lancarAtividadeLogica.js` (`historicoDeLancamentos`) |
| CSS | Etiqueta, segmento, pílulas, caixa de marcar, "opcional" e a legenda do mapa, só com os tokens `--ds-*`. | `src/styles/atividades-sem-areas.css` (arquivo novo) |

### C. Onde foi feita

- **Com áreas:**
  - os pastos aparecem em pílulas com o tamanho;
  - "+ Pasto" abre a folha por setor, com pesquisa e escolha múltipla;
  - embaixo, a nota "N pastos, X ha no total.".
- **Com 1 pasto:** o POST de sempre.
- **Com 2 ou mais pastos:**
  - vai o POST em lote, sempre com o `operation_id`;
  - a escolha de lote à mão some e o lote fica só no automático;
  - "Usar o pasto todo" vira "Usar a área toda" (a soma dos pastos).
- **Sem áreas:**
  - o Centro de custo é obrigatório;
  - ao escolher a primeira máquina que tem centro de custo, com o campo vazio, ele vem preenchido com a nota "Veio da máquina NOME. Dá para trocar na lista.";
  - a quantidade fica na unidade do tipo.
- **Editando um lançamento sem áreas:** o centro de custo fica travado.

### D. Hora da máquina

- **Hora inicial:** já vem com a última hora lançada e pode ser editada. Embaixo, a nota "Última hora lançada desta máquina, em DIA.".
- **Hora final:** é opcional. As "Horas trabalhadas" saem da conta.
- **Sem a hora final:**
  - a linha mostra "Sem horas";
  - a máquina vai só com `bem_id` e o implemento.
- **Com a hora final:** a inicial vai junto.
- **Inicial menor que a última lançada:** o campo mostra "A hora inicial não pode ser menor que a última lançada (X).". A mesma frase aparece quando o servidor recusa.
- **Formulário antigo da etapa:** não muda. As contas novas são opções de `contaDaMaquina` e de `faltandoNaMaquina`.

## Onde a tela supõe algo do servidor

1. **Centros de custo.** A lista vem de `GET /processos-area/opcoes/centros-custo` (D-PROD-560), com a guarda das atividades: só os centros ativos, pela mesma paginação das máquinas e implementos (`listarCentrosDeCustoParaProcesso`).
2. **A recusa da hora inicial.** A tela lê `details.reason === "leitura_inicial_menor_que_anterior"`. Para o X da frase, usa `details.leitura_anterior`; sem ele, usa a última hora que a tela já conhece. Para marcar a linha, usa `details.indice` ou `details.bem_id`; sem os dois, marca todas as máquinas.
3. **A hora inicial no corpo.** Com a hora final, a inicial vai sempre: a digitada ou, se o campo estiver vazio, a última lançada. O servidor de hoje só aceitava a inicial sem leitura anterior. Isso depende do servidor novo.
4. **A máquina da lista.** A tela usa `centro_custo_id` e `centro_custo_nome` da máquina. Sem esses campos, a máquina não preenche nada.
5. **O lote em vários pastos.** A tela manda os totais. A divisão entre os pastos é do servidor. Um pasto sem tamanho junto com outros não deixa lançar, e a nota avisa.

## Ficou de fora

- O "Lançar etapa" da tela Planejamento continua no formulário antigo.
- A aba Atividades lê as mesmas consultas da tela Atividades, só quando a aba está aberta. Os outros dados do lançamento só são lidos quando uma janela abre.

## Testes

- `tests/smoke/ultimaAtividadePorPasto.test.js`: as faixas, a última por pasto, o texto, o filtro, a etiqueta, montar o lançamento, o corpo simples e o do lote, e a máquina sem horas.
- `tests/smoke/atividadesSemAreasVisualD561.test.jsx`: a tela com Com áreas e Sem áreas, a escolha de pastos, o POST simples e o em lote, o centro de custo obrigatório e vindo da máquina, a máquina sem horas, a inicial editável e já preenchida, a frase da inicial menor (na tela e na recusa), a lista e a edição sem áreas.
- `tests/smoke/mapaFocoBarraV12.test.jsx`: a aba Atividades e a permissão, as cores, o texto, a legenda, a lista, o toque no pasto e a barra com 4 abas.
- Os testes que já existiam continuam passando. Entre eles, `lancarAtividadeVisualD540.test.jsx`.

## Verificação

- `npx vitest run`, a suíte inteira em 2 partes: 552 arquivos e 6437 testes, já sobre a main com a D-PROD-555 (#652), todos passaram.
- `npm run test:gates`: 1229 testes, todos passaram.
- `verify:all` sem `test:backend` e `test:smoke` (o smoke rodou inteiro acima, e o backend não mudou): todas as etapas passaram, com `gate:types`, `lint`, `build`, `gate:paridade-app-site` e `gate:sem-referencias-externas`.

## Ajustes da revisão

- **Hora inicial e data:** a hora inicial que veio sozinha segue a última hora lançada da data escolhida; trocar a data troca o valor. A digitada pela pessoa fica (`contaDaMaquina`, `inicial_mexida`).
- **Até 20 pastos:** na folha dos pastos, depois de 20 marcados os outros não entram e a nota "Dá para escolher até 20 pastos de uma vez." aparece, como o servidor aceita (D-PROD-560).
