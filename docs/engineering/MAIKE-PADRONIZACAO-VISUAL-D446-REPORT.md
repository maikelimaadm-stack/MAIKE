PADRONIZAÇÃO VISUAL BASE1 · branch feat/base1-floating-label-borda · PR #539 · D-PROD-446

# Padronização visual Base1: campos, data, impressão e o modelo do celular (D-PROD-446)

## Pedido

O proprietário fez a PR #539 em outro ambiente e pediu: "organize ela e feche ela".

## O que a PR traz

- Campos, buscas e botões do Base1 com a mesma borda, sombra e ícones. O ✕ de limpar aparece em todo campo de escolha que tem a opção vazia.
- O campo de data do sistema (dd/mm/aaaa, com o calendário) no lugar do campo de data do navegador nos formulários Base1.
- A folha de impressão padrão dos cadastros, no desenho do relatório de estoque (logo, empresa, data de emissão).
- No celular, nas listas:
  - uma linha só com a busca, Registro/Cartões e Mais opções;
  - o botão flutuante de ações (Novo, Editar, Duplicar, Excluir);
  - a faixa de filtros do celular e os cartões de produtos.

## O que estava quebrado e foi corrigido

O CI da PR estava vermelho: 1 gate e 34 testes.

| Problema | Causa | Correção |
|---|---|---|
| `gate:motorbase1-independence` | A folha de impressão buscava a empresa no serviço de empresas de dentro do motor Base1 | O hook `useEmpresaDaFolhaImpressa` busca a empresa; o motor só recebe |
| Botões repetidos no celular (Mais opções, Registro, Duplicar, Novo movimento) | A linha nova copiava peças que continuavam escondidas na barra antiga | Cada peça existe uma vez; os botões extras da tela vão para a linha nova |
| Datas não chegavam ao formulário | O campo novo só aceitava a data ao sair do campo e não aceitava AAAA-MM-DD colada | Data completa vale na hora; colada também |
| Limites de data sumiram | O campo novo ignorava `min`/`max` | Voltam: dia fora do intervalo não é aceito |
| Escolha pelo teclado | A PR tinha uma versão antiga do campo de escolha | Volta a lógica da D-PROD-222, com o visual novo |
| R13 | Nome do arquivo do modelo visual no código | Fica "modelo visual de referência" |

Os testes que liam a data no campo como AAAA-MM-DD agora leem dd/mm/aaaa, que é o visual novo. O que vai para o servidor continua AAAA-MM-DD.

## O que NÃO foi feito, e por quê

- Os campos de data fora do Base1 (telas que não usam `CampoTexto`, `CampoDia` ou o formulário dinâmico) continuam com o campo do navegador. A PR não mexeu neles, e mudar seria outra missão.

## Testes

- `tests/smoke/padronizacaoVisualD446.test.jsx` (novo):
  - V1: digitar e colar a data;
  - V2: os limites;
  - V3: as funções puras.
- `tests/smoke/base1ImpressaoPadrao.test.jsx`, que veio da PR.
- Os 11 arquivos que falhavam passam (331 testes).

## Para conferir depois do merge

1. No computador, abrir um cadastro: campos com a borda nova; o ✕ limpa a escolha.
2. Num formulário com data, digitar a data inteira (14062027): aparece 14/06/2027 e vale na hora.
3. No estoque, tentar uma entrada com data de amanhã: o campo não aceita.
4. Imprimir uma lista de cadastro: sai a folha com logo, empresa e data.
5. No celular (app ou site), abrir uma lista:
   - a busca, Registro/Cartões e Mais opções ficam numa linha só;
   - o botão + abre Novo, Editar, Duplicar e Excluir;
   - nada aparece repetido.
