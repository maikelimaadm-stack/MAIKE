# Sistema, etapa 6 — Relatar um problema (D-PROD-653)

**Missão:** sexta etapa do plano de organização do sistema. Só configuração: sem migração, sem CSS.

## O que mudou

- Configurações › Ajuda e suporte › **Relatar um problema**: folha com título, descrição e as informações técnicas (lista fechada, visível antes). "Abrir no e-mail" abre o app de e-mail da pessoa com tudo preenchido para o suporte. Nada é enviado sozinho.
- A tela de onde a pessoa abriu Configurações entra no diagnóstico (ajuda contextual).

## Lista fechada do diagnóstico

Tela, módulo, versão, plataforma, navegador, conexão, registros aguardando envio, data e hora.

## Arquivos

- Novos: `src/lib/ajuda/relatarProblema.js`, `tests/smoke/relatarProblemaD653.test.js`.
- Alterados: `src/pages/Configuracoes.jsx`, `src/lib/configuracoes/categorias.js`, `src/Layout.jsx` (tela de origem ao abrir Configurações), `tests/smoke/configuracoesD650.test.jsx`.

## Conferir no aparelho

No app do iPhone e do Android, se o `mailto:` abre o app de e-mail.
