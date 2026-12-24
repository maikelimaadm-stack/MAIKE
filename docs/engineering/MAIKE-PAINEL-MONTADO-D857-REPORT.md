# O painel montado pela pessoa, e só de uma máquina (D-PROD-857 e 858)

**Branch:** `claude/painel-montado`. **Migração:** nenhuma.

## Antes e depois

- **Antes:** cada lista de dados tinha o painel pronto dela, e juntar números de lugares diferentes pedia abrir um relatório por vez.
- **Depois:** em MAK Studio > Relatórios > Painéis, a pessoa escolhe relatórios e indicadores, põe na ordem que quer, separa com títulos e escolhe gráfico ou tabela, meia largura ou inteira. Guarda só para ela ou publica para todos.
- **Só de um:** no alto do painel, escolher uma máquina, um produto ou um depósito muda todos os cartões que se separam por ele; os outros dizem que continuam da fazenda toda.
- **Botões de quem só vê o Studio:** guardar só para si, excluir o próprio e gravar uma planilha eram barrados pela trava que lê o rótulo do botão, embora o servidor aceite. Agora seguem a regra do servidor.

## O que mudou no código

| Parte | Arquivos |
|---|---|
| O documento e as alterações | `compartilhado/plataforma/paineis/*` |
| Servidor | `backend/src/plataforma/rotasDosPaineis.js`, `porta/{relatorios,studio,portaMaike}.js` |
| Guardar e publicar, igual para relatório e painel | `src/services/{guardadosEDeTodos,makPaineisService,makRelatoriosService}.js` |
| Telas | `src/components/makRelatorios/{ParteDosPaineis,MeuPainel,DetalheDoPainel,JanelaDeIncluir}.jsx` |
| Só de um | `compartilhado/plataforma/relatorios/soDe.js`, `src/domain/makRelatorios/{painel,meuPainel}.js` |
| Poucas contas por vez | `src/lib/filaDePedidos.js` |

## Como foi conferido

Com PostgreSQL de verdade e as rotas reais: guardar, mudar e excluir; outra pessoa, outro cliente e a lista dos relatórios não enxergam; publicar com o que é só de uma pessoa é recusado; quem não abre nenhuma parte não vê nem o nome. Na tela, `tests/smoke/makMeuPainelD857.test.jsx`, com as definições e as contas reais, e quatro telas nas referências visuais. Uma revisão independente achou 12 pontos, todos corrigidos com teste.

## O que ficou de fora

- O painel no começo de um aplicativo criado.
- Montar painel pela conversa do MAK IA: o documento e a lista de alterações já servem a ela.

**Reversão:** reverter o commit. Os painéis guardados ficam na tabela e deixam de aparecer; a versão anterior os mostraria entre os relatórios guardados, sem abrir.
