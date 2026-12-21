# Sistema, etapa 5 — administração num acesso só (D-PROD-652)

**Missão:** quinta etapa do plano de organização do sistema. Só configuração: sem migração, sem CSS.

## O que mudou

- Tela Configurações: categoria **Administração** (só administrador) com Usuários e Permissões. Junto com a categoria Fazenda (Configurações Gerais, cadastro e fuso da Empresa), a administração fica toda num lugar. O módulo Administração do menu continua igual.
- Tela Empresa: o botão de salvar o fuso só funciona para o administrador, como no servidor.

## Arquivos

`src/lib/configuracoes/categorias.js`, `src/pages/Empresa.jsx`, `tests/smoke/configuracoesD650.test.jsx`.

## Decisões abertas do proprietário

Promover/rebaixar administrador pela tela (D-PROD-71) e restringir usuário por empresa.
