# MAIKE-IPHONE-CHAVE-DO-SISTEMA — no iPhone, a chave liga/desliga é a do aparelho (D-PROD-486)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-486](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** não precisa

## Pedido

O proprietário pediu para terminar, tela por tela, os botões, os filtros, as listas de opções, os menus e os toggles
no iPhone. Esta é a terceira entrega do levantamento da D-PROD-484: os toggles.

## O que foi encontrado

As chaves da página já tinham um desenho só: `B1Switch` e `ToggleSwitch` usam as mesmas regras de `mk-toggles.css`,
feitas a partir do modelo que o proprietário mandou. O modelo é a chave do próprio aparelho. No iPhone, portanto, o
certo é o aparelho desenhar a chave, e não a página copiar o desenho.

## O que esta missão entrega

| Arquivo | O que mudou |
|---|---|
| `src/components/common/ChaveDoSistema.jsx` | novo: o controle de chave do motor da página, desenhado pelo aparelho |
| `src/lib/nativo/comportamentoNativoIos.js` | `chaveDoSistemaDisponivel()`: app do iPhone e motor que traz o controle |
| `src/components/cadastro/base1/B1Switch.jsx` | no iPhone desenha `ChaveDoSistema`; fora, o botão de sempre |
| `src/components/common/ToggleSwitch.jsx` | idem |
| `src/styles/mk-toggles.css` | tira de cima da chave do sistema os estilos gerais de caixa de marcar |
| `config/paridade-app-site.json` | o motivo do arquivo já liberado cita a chave |
| `tests/smoke/chaveDoSistemaD486.test.jsx` | 5 testes |

Quem usa as chaves não muda: `B1ChaveRow` (22 telas), `B1Field`, os formulários de pesagem e de movimentação do lote,
a configuração de colunas e o formulário dinâmico.

## Conferido

| O que | Como | Resultado |
|---|---|---|
| A chave do sistema | `tests/smoke/chaveDoSistemaD486.test.jsx` | 5 testes |
| Chaves da página sem regressão | 12 arquivos de `tests/smoke` que citam as chaves | 114 testes |
| Paridade | `gate:paridade-app-site` | passa |
| Verificação completa | `npm run verify:all` local | 501 arquivos e 5780 testes de tela passam; os gates, os tipos, o lint e os dois builds passam; `test:backend` não roda aqui por falta de banco local e roda no CI |

## Limite

- Não há aparelho nem simulador no ambiente desta missão. O tamanho e o alinhamento da chave do aparelho dentro de
  cada linha quem confirma é o proprietário, no iPhone.
- O controle de chave existe no motor de página dos aparelhos mais novos. Num aparelho antigo, a chave continua a da
  página.

## Próximas

Botões e filtros dentro das telas, com as telas que o proprietário apontar.
