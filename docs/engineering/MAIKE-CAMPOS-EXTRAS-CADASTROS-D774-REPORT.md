# Campos criados no MAK Studio nos outros quatro cadastros (D-PROD-774)

**Tarefa:** Criar campos novos nos cadastros que já existem · **Branch:** `claude/campos-extras-maquinas` · **PR:** visual

Leva a Máquinas (Bens Patrimoniais), Parceiros, Setores e Depósitos (Locais de Estoque) o que Produtos ganhou na D-PROD-749.

## O que a pessoa vê

| Cadastro | Na ficha | Na tabela |
|---|---|---|
| Máquinas | guia 6. Mais campos | colunas no fim, filtros e planilha |
| Parceiros | guia 7. Mais campos (8 com o papel Funcionário) | colunas no fim, filtros e planilha |
| Setores | parte Mais campos, no fim do formulário | colunas no fim, filtros e planilha |
| Depósitos | parte Mais campos, no fim do formulário | colunas no fim, filtros e planilha |

No celular, os campos criados aparecem na segunda linha de cada registro e no último grupo da ficha.

## Peças

| Peça | Papel |
|---|---|
| `useCadastroComMaisCampos(alvo, colunas, valor)` | as colunas do sistema com as criadas, e o valor de cada uma |
| `useGradeComMaisCampos(...)` | o que a tabela precisa: colunas, texto da célula e a linha do celular |
| `SecaoMaisCampos` | a parte Mais campos de um formulário sem guias |
| `cadastrosDoStudio.js` | os cinco cadastros agora aparecem em + Novo > Campos num cadastro |

## Testes

- `camposExtrasMaquinasD774.test.jsx` e `camposExtrasCadastrosD774.test.jsx`: colunas, filtro, ficha, envio só do que mudou, obrigatório, sem internet onde o cadastro aceita, e quem não tem o Studio.
- `camposExtrasCadastros.spec.mjs`: as fotos no computador, no tablet e no celular, claro e escuro.

## Falta

Importar planilha com campos criados; relatórios e conversa do MAK IA.
