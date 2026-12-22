# Campos criados no MAK Studio em Produtos: a tela (D-PROD-749)

**Tarefa:** Criar campos novos nos cadastros que já existem · **Branch:** `claude/campos-extras-produtos` · **PR:** visual

Leva ao código a imagem que Maike escolheu em 22/12. O servidor é o da D-PROD-748.

## O que a pessoa faz

1. No MAK Studio, toca em **+ Novo > Campos num cadastro** e escolhe Produtos.
2. Cria os campos: nome, tipo, texto de ajuda, obrigatório. O cartão "Já vêm no MAIKE" mostra os que o sistema tem.
3. Vê na **Prévia** e toca em **Publicar**.
4. Em Produtos, os campos estão na guia **4. Mais campos**, na tabela, nos filtros e na planilha.

## Peças

| Peça | Papel |
|---|---|
| `useMaisCampos(alvo)` | diz se há campos criados para um cadastro; baixa o motor do Studio só quando há |
| `maisCampos.jsx` | as colunas, o texto de cada uma, a linha do celular e o bloco da ficha |
| `useMesaDaExtensao`, `DetalheDaExtensao` | criar, guardar e publicar no Studio |
| `cadastrosDoStudio.js` | os cadastros que já têm tela |
| `somarEdicao` | soma edições dos campos criados na cópia e na fila do aparelho |

Para os outros quatro cadastros falta ligar a tela de cada um nestas peças e pôr o cadastro na lista.

## Testes

- `camposExtrasProdutosD749.test.jsx`: do Studio até Produtos, com o serviço real em memória: criar, publicar, colunas, filtro, ficha, envio só do que mudou, obrigatório, sem internet, celular, planilha e quem não tem o Studio.
- `camposExtras.spec.mjs`: as fotos no computador, no tablet e no celular, claro e escuro.

## Falta

Máquinas, Parceiros, Setores e Depósitos; importar planilha com campos criados; relatórios e conversa do MAK IA.
