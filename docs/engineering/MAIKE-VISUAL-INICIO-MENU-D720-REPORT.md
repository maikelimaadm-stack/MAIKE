# Visual: Início e menu lateral, a tela modelo (D-PROD-720)

**Missão:** levar para o código o desenho do Início com o menu lateral. Só visual, sem migração e sem mudança de dados.

## O que mudou

- **Casca (tablet e computador):** topo e menu lateral sem cartão, sobre o fundo da página. No topo, a empresa e o nome da tela; no pé do menu, a conta e o recolher.
- **Tela aberta no menu:** fundo cinza neutro com o ícone verde, no lugar da faixa e do traço verdes. Com o módulo fechado ou o menu recolhido, a marca fica no módulo.
- **Início:** faixa com quatro números; linha dos 30 dias com régua e o número do dia; Hoje; categorias; ocupação; estoque; peso projetado.
- **Larguras:** quatro números em linha e três colunas a partir de 1180 px; dois a dois e duas colunas no tablet; dois a dois e uma coluna no celular.
- **Toque:** itens do menu com 40 px no tablet (menu de 224 px) e 44 px quando o aparelho é de toque.

## Mantido de propósito

Botões, ícones, verde, animação do menu, cores da ocupação, tabelas, barra de baixo e topo do celular.

## O que ficou para depois

- As outras telas continuam como estão, agora sobre o fundo cinza da casca; entram no painel branco uma a uma.
- `lerRebanhoDoInicio` devolve lista vazia quando a leitura falha no servidor, e o Início não tem como distinguir de um rebanho vazio. É mudança de dados, fora desta missão.

## Arquivos

- Novo: `src/components/navigation/SeletorDeEmpresa.jsx`.
- Alterados: `src/Layout.jsx`, `src/components/navigation/NavegacaoLateral.jsx`, `src/components/navigation/MenuDaContaSuspenso.jsx`, `src/pages/Inicio.jsx`, `src/domain/inicio/resumoInicio.js`, `src/styles/mk-menu-lateral.css`, `src/styles/inicio-d504.css`, `src/styles/mk-listas-padrao.css` e os testes citados na decisão.
