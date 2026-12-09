# MAIKE-CELULAR-BOTOES-FAMILIA-UNICA — todo botão do celular numa família só (D-PROD-496)

**Data:** 2026-12-09 · **Decisão:** [D-PROD-496](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** não precisa (chega pela atualização automática)

## Pedido

O proprietário, na padronização completa do celular:

- "Tem vários botões que ele editou, mas tem outros que ele deixou para trás";
- "Eu não quero aquele modelinho claro […] meio que transparente que dá pra ver do outro lado. Não. Eu quero que
  mantenha a cor, mas eu quero os efeitos".

É a entrega 3 do plano que ele aprovou, com o desenho que ele viu: "Uma família só em todas as telas: mesma altura,
mesma forma, mesmas cores. Os botões que ficaram para trás (laranja, verde diferente, cores soltas) entram nela".
Ordem: 1) listas inteiras, "Novo" e chaves (D-PROD-494, publicada); 2) filtros e janelas (D-PROD-495, publicada);
3) botões (esta); 4) tabela no modelo do iPhone; 5) cor cheia com os efeitos, na parte nativa. Os merges são feitos
um a um e o build do app sai uma vez só, no fim.

## O que foi encontrado

Medido tela a tela no celular (393×852), antes da mudança:

| Onde | Como estava |
|---|---|
| Quase todo `<Button>` | branco, sem borda, 40px, letra de 14px, fosse qual fosse o papel |
| "Marcar ponto 1", "Escolher arquivo", "Novo Ícone" | brancos com a letra verde (eram a ação da tela) |
| "Gravar caminhando" (vermelho no código), "Confirmar" (azul no código) | brancos |
| "Salvar" do editor do mapa, "Nova tarefa" do mapa | verde com letra branca |
| "Entrar" do login | outro verde, mais escuro, letra branca, 48px, cantos de 12px |
| Entrada de animais ("+ Incluir categoria") | retângulo de 24px |
| Fila de envio | retângulos pequenos, letra de 12px |
| Financeiro | cápsulas de 40px em verde escuro, vermelho cheio e borda âmbar |
| Modos do editor de desenho do mapa | retângulos; o escolhido em azul-escuro; o mapa de fundo escolhido sem marca |
| "Restaurar padrão" | sem borda, letra de 12px |
| Redondos do topo | 44px nos cadastros, 40px nas outras telas |
| Botão desativado | o mesmo botão a 40–60% de opacidade |

A causa do branco geral: a regra antiga que unificou os botões pintava todo `<Button>` de branco e deixava só a cor
da letra. No celular não dava para saber qual era a ação da tela.

## O que esta missão entrega

1. **Uma família só no celular** (até 767px), igual no app do iPhone, no Android e no site no celular:
   - cápsula de 44px, letra de 15px;
   - redondo de 44px;
   - a ação flutuante da tela, 56px.
2. **Quatro papéis**, com o desenho que o proprietário já aprovou no par Cancelar/Salvar do cadastro:

   | Papel | Desenho | Exemplos |
   |---|---|---|
   | Principal | o verde do sistema com o brilho do Salvar, letra escura | Salvar, Confirmar, Aplicar, Entrar, Marcar ponto |
   | Secundário | branco, borda fina, a sombra do Cancelar | Cancelar, Voltar, Fechar, Gravar caminhando |
   | Perigo | vermelho claro, letra e borda vermelhas | Excluir, Descartar, Remover, Cancelar lançamento |
   | Texto | só a letra verde | Ver histórico, Verificar de novo |

3. **Como cada botão ganha o papel:**
   - o `<Button>`, pela variante (`default` é o principal; `outline`, `secondary` e `ghost`, o secundário;
     `destructive`, o perigo; `link`, o texto; `size="icon"`, o redondo). A tela troca o papel passando outro
     `ds-botao--*` no `className`;
   - os botões do motor (`tb-btn` verde, cinza e vermelho), os do lançamento (`mk-ll__btn`), os da página de detalhes
     (`mk-dp-botao`, `mk-dp-hist__botao`) e os "Restaurar padrão" entram pelo que já são;
   - o `<button>` solto leva `ds-botao` e o papel.
4. **Cor fixa não manda no celular.** A classe de cor escrita no botão continua valendo no computador; no celular quem
   pinta é o papel. Botão vermelho tem de dizer o papel (o teste trava).
5. **Ao tocar, a cor continua cheia:** o botão afunda, ganha um anel de luz de 6px da sua cor e um leve brilho, e
   volta com mola. Sem opacidade e sem desfoque. Os redondos do topo, das folhas e das janelas ganham o mesmo anel, o
   mesmo brilho e a mesma mola, mantendo o afundar que já tinham. O + das listas ganha o anel e o brilho e não tem o
   movimento mexido: o mesmo movimento que o afunda também o esconde ao rolar (D-PROD-464), e a volta dele continua
   como foi aprovada. Quem pediu menos movimento no aparelho fica sem a mola e sem o encolher da família.
6. **Desativado é sólido** nos botões da família: cinza cheio, sem transparência. Os redondos do topo e das folhas não
   mudam quando desativados: o par Cancelar/Salvar aprovado continua como está.
7. **Redondos do sistema com 44px em qualquer tela** (antes, 40px fora dos cadastros).
8. **Sobre o mapa:** o botão flutua com a sombra do cromo do mapa; a ferramenta ligada (ímã, régua, modo de desenho,
   mapa de fundo) fica verde, como os redondos do Mapa Geral já eram. Fora do mapa, o escolhido é neutro.
9. **Folga para a letra maior onde o botão era justo** (só no celular): os dois botões do mapa de fundo, a fila de
   envio e os botões da captura por GPS.

**Telas acertadas:** login, troca de senha e sessão indisponível; captura por GPS; editor de desenho do mapa; editor
sobre o mapa; seleção de áreas e de depósito no mapa; "Nova tarefa" do mapa; tarefas (ações e comentários);
importação de áreas; configurações e ícones; entrada de animais; histórico e exclusão de movimentações; financeiro
(formulário, consulta, diálogos e seções do lançamento); processos da área e modelos de processo; patrimônio; medição
de forragem; fila de envio; página não encontrada; os avisos do topo; o assistente (desligado, mas já na família).

## O que fica fora, de propósito

Não é botão da família:

- link dentro de frase ("Tentar novamente" dentro do aviso, "Ou colar o conteúdo do arquivo");
- o ✕ e o olho de dentro do campo;
- linha de lista, aba, segmentado, chip de filtro e amostra de cor;
- o ✕ pequeno sobre a miniatura da foto;
- os controles de dentro da barra do Mapa Geral e os redondos de 52px do mapa;
- a barra de ferramentas da lista (não aparece no celular);
- a faixa escura de mover lote do mapa (a cor dela é da entrega 5);
- nos detalhes do mapa, os botões do rodapé ("Mover lotes", "Pesar", "Manejos", "Histórico completo"…) e os quadros de
  ação de "Manejos e históricos": o desenho deles foi aprovado pelo proprietário na D-PROD-224 ("o desenho v12 fica")
  e não é trocado sem ele pedir. Fica como pergunta no relato final.

A lista dos `<button>` de cor fixa que ficaram fora está no teste e só pode diminuir.

## O que não muda

- **O tablet e o computador.** A folha nova não tem nenhuma regra fora do corte do celular.
- O que cada botão faz.
- O botão flutuante das listas (D-PROD-464) e o Cancelar/Salvar só no topo (D-PROD-467).
- O servidor e o banco.

## Regras do repositório

- **R14 (paridade):** a mesma família no app do iPhone, no Android e no site no celular; nada pergunta pela
  plataforma (a regra é pela largura da tela). `config/paridade-app-site.json` não muda.
- **Design System (D-PROD-462):** folha nova `src/styles/ds-botoes-celular.css`, importada depois de
  `ds-navegacao.css`, toda dentro de `@media (max-width: 767px)`, com os cinco ids e só tokens. Tokens novos nos dois
  temas: `--ds-botao-off`, `--ds-botao-off-texto`, `--ds-anel-neutro`; de medida: `--ds-t-botao-toque` (15px) e
  `--ds-h-botao-grande` (56px). O brilho do Salvar continua nos tokens `--b1-btn-*`. Guia atualizado: seção "Botões
  no celular" de [`DESIGN-SYSTEM.md`](./DESIGN-SYSTEM.md).
- **R13:** sem nomes de outros aplicativos.

## Como foi conferido

- **Teste de tela:** `tests/smoke/botoesDoCelularD496.test.jsx`, 43 casos:
  - o papel do `<Button>` por variante e pelo `className`;
  - a folha importada depois da navegação, toda dentro do corte do celular, com os cinco ids e só tokens, sem
    opacidade e sem desfoque;
  - quem entra na família e os redondos;
  - o toque, o + das listas sem o movimento mexido e o desativado;
  - os tokens nos dois temas;
  - travas de tela: botão vermelho com papel, `<button>` solto de cor fixa com `ds-botao`, as constantes de botão das
    telas.
- **Na tela (navegador em largura de celular, 393×852, com a pilha local), no claro e no escuro**, com o antes e o
  depois medidos botão a botão: login, entrada de animais, Mapa Geral, editor sobre o mapa, editor de desenho,
  importação de áreas, captura por GPS, campos dos cartões e configurações.
- **Com dados** (uma fazenda de demonstração local, com 6 pastos, 12 lotes e uma pesagem lançada pela tela): os
  detalhes do pasto (abas, vista em lista e "Configurar tabela", com o Redefinir e o Aplicar), a pesagem e o mover
  lotes (o ✕ e o ✓ de 44px), o Histórico de Movimentação (a escolha "Área / Lotes atuais" e o cartão com "Excluir
  movimentação"), a janela de excluir (com o botão desativado em cinza cheio), a medição de forragem (o + redondo),
  "Selecionar no mapa" com as ações em lote e a janela "Definir Cor", e as três etapas da importação de áreas.
- **O toque:** com o botão apertado, medido no navegador: encolhe para 0,96, anel de 6px da cor do papel, brilho,
  opacidade 1 e o fundo com a cor cheia, nos quatro papéis e nos dois temas.
- **O + das listas:** a transição dele, medida antes e depois, é a mesma (solto, apertado e recolhido); apertado, ganha
  o anel e o brilho.
- **Computador e tablet não mudaram:** 62 botões da página de conferência medidos a 1280px (claro e escuro) e a
  900px, e os botões de 6 telas reais medidos a 1280px e a 768px, antes e depois: zero diferença.
- **Sem erro de página** em nenhuma das telas abertas.

**Limites:**

- o toque foi conferido no navegador, não num iPhone de verdade; o proprietário confere no aparelho depois da
  atualização automática;
- o "Carregar mais" e o "Tentar de novo" da aba Histórico dos detalhes só aparecem com histórico longo ou com falha de
  rede: foram conferidos por medida das regras, não por foto da tela;
- cocho, depósito, bebedouro e tarefa não têm dado local: os botões deles usam as mesmas peças das telas conferidas.

## Achados fora desta entrega

Defeitos antigos, anteriores a esta entrega:

- no celular, "Nova área por GPS" (Cadastro do Mapa → "⋯") abre com o painel branco do formulário por cima da captura,
  e o toque não chega aos botões dela. Avisado, o proprietário decidiu (2026-12-09): "Essa do gps você pode remover excluir isso porque hoje a gente tem o cadastro de ponto ou área direto no mapa".
  A opção não é consertada: é retirada numa limpeza própria, no fim da padronização;
- a janela "Excluir movimentação" escreve a data da pesagem sem formatar. O conserto sai junto com a limpeza.

Para o proprietário decidir: no celular de 393px, "Mover lotes" aparece cortado ("Mover l…") no rodapé dos detalhes do
pasto, que é do desenho aprovado na D-PROD-224.

## Fica para depois

- Entrega 4: a tabela no modelo do iPhone.
- Entrega 5: a cor cheia com os efeitos, na parte nativa; junto, a faixa de baixo do editor de desenho e a faixa de
  mover lote do mapa, que ainda são translúcidas.
- No computador, o verde fora das telas de cadastro ainda tem letra branca. Não faz parte da padronização do celular;
  fica como proposta.

## Arquivos

- `src/styles/ds-botoes-celular.css` (novo); `src/styles/ds-tokens.css`; `src/index.css`
- `src/components/ui/button.jsx`
- `src/components/auth/NativeLoginForm.jsx`, `NativeSessionUnavailable.jsx`, `TrocaSenhaObrigatoriaForm.jsx`
- `src/components/mapa/CapturaGPSPoligono.jsx`, `MapaDesenho.jsx`, `SelecaoAreasMapa.jsx`, `SelecaoDepositoMapa.jsx`,
  `AcoesTarefa.jsx`, `ComentariosTarefa.jsx`, `deposito/CancelarTransferenciaDeposito.jsx`; `src/pages/MapaGeral.jsx`
- `src/components/lotes/LinhasDaEntrada.jsx`, `FormularioLote.jsx`, `CartaoHistorico.jsx`, `ExcluirMovimentacao.jsx`,
  `HistoricoMovimentacoes.jsx`, `MovimentacoesNoAparelho.jsx`, `LegacyRecordToolbar.jsx`
- `src/components/financeiroGestao/FormularioLancamento.jsx`, `ConsultaLancamento.jsx`, `DialogosLancamento.jsx`,
  `SecoesLancamento.jsx`
- `src/components/processos-area/SecoesRecursos.jsx`, `DialogosEtapa.jsx`, `ProdutosPrevistos.jsx`;
  `src/components/modelos-processo/FormularioModeloProcesso.jsx`
- `src/components/patrimonio/FormularioBem.jsx`; `src/components/gestao/SeletorPaiNatureza.jsx`;
  `src/components/pastagem/FormularioMedicaoForragem.jsx`;
  `src/components/suplementacao/CancelarLancamentoCocho.jsx`
- `src/components/offline/FilaDeEnvio.jsx`; `src/components/configuracoes/GerenciadorIcones.jsx`;
  `src/components/dynamic/LayoutConfiguratorDialog.jsx`; `src/components/common/TopNoticeDialog.jsx`;
  `src/components/assistente/AssistenteFlutuante.jsx`; `src/Layout.jsx`; `src/lib/PageNotFound.jsx`
- `tests/smoke/botoesDoCelularD496.test.jsx` (novo); `tests/smoke/designSystemBotoesCamposD462.test.js` (cabeçalho)
- `docs/engineering/DESIGN-SYSTEM.md`, `DECISIONS.md`, `CURRENT-STATE.md` e este relatório
