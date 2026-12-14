# D-PROD-571 — Folhas que fecham uma de cada vez e sessão na lista e no pop-up do iPhone

## O que mudou

| Arquivo | Mudança |
|---|---|
| `src/components/common/MobileSheet.jsx` | Relógio único da saída animada, cancelado ao fechar por fora, reabrir e desmontar; relógios e ouvintes do arraste limpos ao fechar; pilha de folhas: o Esc fecha só a de cima |
| `src/lib/nativo/abasNativasIos.js` | `novaSessaoNativa`, `fecharListaNativa(sessao)`, `fecharMenuNativo(sessao)`; `ouvirListaNativa` ignora avisos de outra sessão |
| `src/lib/nativo/listaDoSistema.js` | Cada abertura leva sua sessão em abrir, atualizar e fechar; resposta de outra sessão é ignorada |
| `src/lib/nativo/menuDoSistema.js` | `abrirMenuDoSistema(botao, pedido, { sinal })`: com a desistência, fecha o pop-up desta abertura e devolve `{ cancelou: true }` |
| `src/components/common/MenuSuspenso.jsx`, `MenuPresoAoCampo.jsx`, `src/components/mapa/MapaFiltroSelecao.jsx` | Desistem do pop-up do sistema ao fechar ou sair da tela |
| `ios/App/App/NavegacaoNativa.swift` | Sessão da lista aberta e da que espera; a espera desiste se a página fechou ou pediu outra; `fecharLista`/`atualizarLista` só para a mesma sessão; avisos e respostas com a sessão; método novo `fecharMenu` |
| `ios/App/App/MenuNativo.swift` | `fecharPelaPagina()` no pop-up |

## Compatibilidade

- Página nova + app instalado antigo: o app ignora `sessao`; avisos sem sessão valem; `fecharMenu` ausente é ignorado.
- Página antiga + app novo: sem sessão, o app cria uma por abertura e se comporta como antes.

## Build do iOS

Mudou Swift: **precisa de build novo do iOS** (Codemagic) para a parte nativa.

## Testes

- `tests/smoke/folhasEListaSessaoD571.test.jsx` (novo): Esc só na folha de cima; saída de 200 ms sem fechar a folha reaberta nem a desmontada; sessão da lista; desistência do pop-up; código nativo.
- `tests/smoke/listaDoSistemaD485.test.jsx`: a troca enviada ao sistema leva a sessão.
- `npm run verify:all`.
