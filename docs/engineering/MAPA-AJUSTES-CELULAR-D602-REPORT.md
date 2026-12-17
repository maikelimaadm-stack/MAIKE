# fatia B · claude/mapa-ajustes-celular · PR (número no corpo da PR)

## Mapa Geral no celular: quatro ajustes (D-PROD-602)

Só tela e CSS. Nenhuma regra de negócio, rota, banco ou migração. Computador e tablet não mudam (tudo passa por `useCelular()`, até 639 px). Feito em cima da `main` com as folhas do modelo Base1 (D-PROD-594); nenhum desenho novo.

### 1. Botão do olho na barra do mapa
- O botão "Visualização" saiu do fim da barra (onde ficava escondido embaixo da pilha de localização) e entrou como primeiro botão da pilha de cima à direita, na mesma faixa do Filtro.
- Abre a mesma folha de Visualização (tipo de mapa e camadas). Não há folha nova; a folha passou a ser controlada pela tela do mapa.
- Leva `data-topo-simbolo="eye"` e o ícone `visualizacao` de `iconesDoSistema.js`. Aparece mesmo sem a permissão de ver a localização.
- A barra ganhou folga à direita no celular para não passar por baixo da pilha.

### 2. Régua dentro do "+"
- No mapa: a régua solta e o "+" de Pontos viraram um só "+" com as ações da aba (Editar o mapa, Lançar atividade quando a aba e a permissão deixam) e "Medir distância".
- No editor: a régua saiu da coluna e virou "Medir distância" no "+". O "+" aparece mesmo sem a permissão de adicionar (só com a régua) e continua visível com o pasto selecionado, acima da folha do pasto.
- Com a folha de Visualização ou de Filtro aberta, o "+" fica escondido. Desenhando, nada de "+".

### 3. Centralizar em 2 toques
- 1º toque: o mapa vai até a pessoa no nível de rua (zoom 17, ou o máximo do mapa se for menor).
- 2º toque, com o mapa ainda onde o 1º deixou (até 40 m): mostra a fazenda inteira, com zoom máximo 18 ou o máximo do mapa. Vale também com a pessoa fora da fazenda.
- Se a pessoa arrastou o mapa entre os toques, o toque centraliza de novo.

### 4. Mover lote arrastando
- No celular, arrastar o lote para outro pasto vale sempre, sem a preferência "abrir Mover lotes ao tocar". A preferência continua só para o toque simples. O botão Mover sai da pilha no celular.

### O que não deu para fazer igual ao pedido
- "Na mesma faixa do filtro": o olho ficou na mesma faixa de cima, mas na pilha da direita (junto da localização), e não dentro da barra branca. Dentro da barra ele continuaria escondido embaixo da pilha em telas estreitas.
- Na aba Pontos, "Editar o mapa" agora fica dentro do "+" (um toque a mais), porque o "+" passou a reunir as ações e a régua.
- No app com o mapa Google de um APK antigo, que não tem o arraste nativo dos lotes, o arraste continua indisponível e vale só o toque pela preferência. Em APK atual e no iPhone o arraste já funciona.
- Em telas de 360 px com as quatro abas (Lotes, Pastos, Pontos, Atividades), a barra fica cerca de 60 px mais estreita por causa da folga da pilha. Não foi possível conferir na tela de um aparelho neste ambiente.

### R14/R15/R16 e iOS
A mesma tela web roda no site do celular, no Android e no iPhone. O mapa Google nativo já expõe centro, centrar, enquadrar e o arraste dos lotes pelas pontes de `src/lib/nativo/*`; nenhuma ponte mudou. Não precisa de build novo do iOS nem de APK novo.

### Testes
- Novo: `tests/smoke/mapaAjustesCelularD602.test.jsx`.
- Atualizados (lugar novo das chamadas, nenhum apagado nem com skip): `editorNoMapaD385`, `moverLotePorToqueD414`, `moverLotesAoAbrirD455`.
