# Visual: menu do administrador e Minha conta no computador (D-PROD-729)

**Missão:** tirar o que se repete e separar os assuntos no menu que o administrador vê no computador e na tela Minha conta. Sem migração e sem mudança de dados.

## O que mudou

| Antes | Agora |
|---|---|
| Empresa trocada no topo e no menu do nome | só no topo |
| Menu do nome com 7 itens e 3 submenus, sem divisão | Minha conta, Configurações, Ajuda e suporte, Sair |
| Administração com quatro telas soltas | Cadastros (Empresas; Mapa e ícones) e Acesso (Usuários; Permissões) |
| "Configurações" e "Configurações Gerais" | "Configurações" (da pessoa) e "Mapa e ícones" (da empresa) |
| Configurações repetia Minha conta, Fazenda e Administração | Aparência, Idioma e região, Sincronização e offline, Ajuda e suporte |

## Para onde foi cada coisa do menu do nome

- **Trocar empresa:** topo.
- **Tema:** Configurações › Aparência.
- **Sincronização:** botão do topo quando há algo a enviar (no aplicativo, sempre) e Configurações › Sincronização e offline.
- **Privacidade, Termos e Suporte:** Ajuda e suporte.

## Minha conta (computador e tablet)

| Antes | Agora |
|---|---|
| Nome e e-mail no alto e de novo em Perfil | uma vez, em Dados e senha |
| Perfil; Senha e segurança | guia 1, Dados e senha (dados, senha e outros aparelhos) |
| Organização com o dono e a transferência | guia 2, Organização, também com a exclusão da organização |
| Excluir com a organização e a conta juntas | guia 3, Excluir minha conta |
| Campos só com a dica dentro | campos dos cadastros, com o nome sempre à vista |
| Avisos em cores fixas | cores do sistema, também no tema escuro |

As confirmações, as permissões e as chamadas ao servidor são as mesmas. Trocar de guia limpa o que ficou pela metade. O celular não muda.

## Quem alcança o quê

Conferido para os seis papéis da matriz. As telas que saíram de Configurações só apareciam ali para o administrador, que as tem no módulo Administração. Os outros papéis não viam nenhuma delas ali.

## Mantido de propósito

A folha da Conta do celular, os ids, as urls, as permissões, os botões, as tabelas e os ícones.

## O que ficou para depois

Uma tela por vez, com imagem aprovada antes: Configurações, Permissões e Mapa e ícones.

## Arquivos

`src/lib/conta/menuDaConta.js`, `src/components/navigation/MenuDaContaSuspenso.jsx`, `src/components/navigation/useMenuDoBotao.js`, `src/Layout.jsx`, `src/lib/menuConfig.js`, `src/lib/configuracoes/categorias.js`, `src/pages/Configuracoes.jsx`, `src/pages/ConfiguracoesGerais.jsx`, `src/pages/MinhaConta.jsx`, `src/styles/mk-minha-conta.css`, os catálogos de idioma, `backend/src/conhecimentoProduto/conhecimento.gerado.js` (gerado) e os testes citados na decisão.
