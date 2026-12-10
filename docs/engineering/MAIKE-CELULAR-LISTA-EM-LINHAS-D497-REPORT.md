# MAIKE-CELULAR-LISTA-EM-LINHAS — a lista de registros do celular em linhas (D-PROD-497)

**Data:** 2026-12-09 · **Decisão:** [D-PROD-497](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** não precisa (chega pela atualização automática)

## Pedido

O proprietário: "ajustar minha tabela no modelo do iPhone". Entrega 4 do plano aprovado, com o desenho que ele viu:
"A lista de registros vira linhas: nome, detalhe embaixo, valor à direita e a setinha. Igual em todas as telas de lista."

## O que foi encontrado (393×852)

| Onde | Como estava |
|---|---|
| Toda lista do celular | cartões soltos de 157 a 194px, com selo de letras, caixa de marcar e pares rótulo/valor; 2 ou 3 por tela |
| Sair do registro | voltava sempre para a tabela (por isso "a tabela" aparecia no celular) |
| Bebedouros, Permissões | abriam em tabela no celular |
| Produtos | cartão próprio grande, com selo colorido |

## O que esta missão entrega

1. Até 639px, os registros em **linhas** num bloco branco por grupo: nome; detalhe embaixo (campos escolhidos com "·",
   rótulo antes de número/data/Sim-Não, código por último); valor à direita (a primeira coluna de número escolhida,
   com o rótulo); a setinha de 44px que abre com um toque. Sem selo e sem caixa de marcar.
2. Gestos de sempre (D-PROD-86): um toque marca, dois abrem. Marcada: fundo verde claro e barra verde à esquerda.
3. Só a situação entra desenhada no detalhe (Ativo, Cancelado, Excluído); o resto vira texto.
4. Saldo de estoque mantém o conteúdo aprovado dentro da linha; Produtos ganhou linha própria (estoque à direita,
   vermelho quando falta).
5. Toda lista abre em linhas no celular; sair do registro volta para a forma em que a pessoa estava.
6. Menu: "Tabela | Lista | Registro" e "Campos da lista".

## Medido

| Tela | Antes | Depois |
|---|---|---|
| Entrada de animais | 194px, 2 inteiros na tela | 81px, 7 |
| Cadastro do mapa | 194px, 2 | 81px, 6 |
| Produtos | 165px, 3 | 64px, 8 |
| Naturezas | 157px, 3 | 64px, 4 (todas) |
| Permissões | tabela | 91px, 3 (todas) |

## O que não muda

Tablet e computador (foto pixel a pixel igual à versão publicada a 1366 e 700px), a tabela, o servidor e o banco.
Paridade (R14): igual no app e no site no celular; regra pela largura.

## Conferido

- `listaEmLinhasCelularD497` (49 casos) e os 6 testes antigos ajustados ao modelo novo; verificador de código e tipos.
- No navegador a 393×852, claro e escuro: Entrada de animais, Cadastro do mapa, Empresa, Parceiros, Naturezas,
  Centros de custo, Setores, Usuários, Permissões, Produtos, Estoque (saldo e movimentos, com excluído), Locais.
- Marcar duas linhas, abrir pela setinha, voltar; tabela → registro → volta na tabela; menu e janela "Campos da lista".

## Limite

Conferido no navegador, não num iPhone de verdade; dados das fazendas de teste locais.

## Próximas

5) cor cheia com os efeitos, na parte nativa; limpeza ("Nova área por GPS" sai, decisão do proprietário; data da
"Excluir movimentação"); no fim, um build.
