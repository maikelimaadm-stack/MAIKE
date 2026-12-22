# Lixeira de 30 dias — a tela (D-PROD-735)

**Tarefa:** Criar uma lixeira de 30 dias no MAIKE · **Branch:** `claude/lixeira-tela` · **PR:** tela (2 de 2)

Em Administração → Lixeira, quem exclui vê o que saiu nos últimos 30 dias e restaura. A imagem foi aprovada pelo proprietário em 22/12. Sem migração.

## O que muda para quem usa

| Onde | O que muda |
|---|---|
| Computador e tablet | Lista com Registro, Tipo, Quem excluiu, Excluído em, Prazo para voltar e o botão Restaurar. Dá para marcar vários e restaurar de uma vez |
| Celular | Linhas agrupadas pelo dia, com o prazo no título do dia e o Restaurar na linha |
| Filtros | Tipo, Quem excluiu e Situação (Na lixeira ou Restaurados) |
| Prazo acabando | Três dias ou menos: em vermelho |
| O que não volta | A linha diz "Não volta" e o porquê |
| Excluir organização | Guardar por 30 dias (já escolhido) ou excluir agora, sem volta |
| Entrada | O dono da organização guardada entra com login e senha e toca em Restaurar organização |
| Páginas legais | Privacidade, Termos, Excluir conta e Suporte explicam a lixeira e a volta. Vigência: 22 de dezembro de 2026 |

O que volta igual (cadastros, tarefas, mapa) restaura num toque. Estoque, financeiro, atividade e máquina voltam como lançamento novo e a tela pergunta antes.

## Quem vê

Quem pode excluir alguma coisa em qualquer tela. O servidor decide item por item. Não há permissão nova para marcar.

## Site, Android e iPhone

A mesma tela nos três. O Android recebe sozinho depois da publicação, sem instalar de novo. O iPhone só recebe num build novo.

## Provas

- Testes de tela: lista, filtros na ordem da imagem, restaurar um e vários, recusa do servidor, o que não volta, registro aberto, Restaurados, celular, quem vê e textos.
- Minha conta e entrada: as duas escolhas, o aviso depois de excluir e a volta do dono sem guardar a senha.
- Servidor: total na primeira página, folga do último dia e login do dono que ninguém toma.
- Imagens de referência `lixeira` (celular, tablet e computador, claro e escuro) e a tela nas larguras de 320 a 1366, em três idiomas.

## O que falta

- Ligar a remoção definitiva: só com o sim do proprietário. Até lá, o que passa de 30 dias não aparece nem volta, mas a cópia continua guardada.
- O que foi excluído antes de 22/12/2026 não está na lixeira.

## Reversão

Reverter o commit. O servidor continua guardando o que é excluído.
