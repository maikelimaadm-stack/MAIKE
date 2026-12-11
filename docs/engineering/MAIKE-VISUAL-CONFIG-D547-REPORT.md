# D-PROD-547 — Configurações: as telas no padrão visual

**Data:** 2026-12-11 · **Tipo:** só visual · **PR:** #643 · **Branch:** `claude/vis-config` · **Build novo do app:** não (só página) · **Banco/servidor:** não

## Pedido

O proprietário quer todo o sistema no mesmo padrão visual antes de publicar na loja de aplicativos. Esta PR cuida da área Configurações (auditoria `05-configuracoes-casca.md`): listas de ajustes em grupos, como no app de referência, e cores só dos tokens do tema.

## O que mudou

| Tela | Antes | Agora |
| --- | --- | --- |
| Configurações Gerais | `Card` com caixas âmbar e azul, texto de 10px; "Acesso restrito" em cartão âmbar | Lista em grupos (`mk-fm`): "Regras de Ícones Mistos" com as linhas "Como funciona" e "Exemplo de uso" (ícone de contorno, texto de apoio cinza) e a explicação embaixo do cartão; "Acesso restrito" numa linha com cadeado. Largura de leitura no computador (`max-w-2xl`) |
| Gerenciador de ícones | Cartão com cabeçalho `#FAFCFE`, bolinha verde fixa, cartões soltos em grade, "Novo Ícone" e "Salvar" `emerald` | Um grupo por tipo ("Área (n)", "Ponto (n)"…), cada ícone numa linha com linha fina; editar e remover em botões redondos; "Novo Ícone", "Salvar" e "Cancelar" em pílula com as cores do botão principal/secundário; amostras de cor redondas; prévias e textos nas cores do tema |
| Permissões → telas (`ConfiguracaoPermissoesTelas`) | Caixas `#FAFCFE` em grade, tudo em MAIÚSCULAS 11px, fundos `emerald/sky/slate` | Grupos: "Módulos Permitidos" e "Botões do menu mobile" em linhas com a caixa à direita; cada tela num cartão com "Visualizar" na primeira linha e as ações em pílulas; ações extras e permissões internas do Mapa Geral em blocos com a linha fina; texto em caixa normal (só o desenho: os rótulos guardados continuam os mesmos) |
| Permissões → usuário (`FormularioUsuario`) | Caixa `#FAFCFE`, selo violeta, aviso azul em MAIÚSCULAS | "Nível de acesso" em grupo com a linha do Administrador; aviso com `--ds-info-fundo`/`--ds-info-borda`, em caixa normal |
| Permissões (página) | "Como funciona" e erro em azul/âmbar do Tailwind | `--ds-info-*` e `--ds-aviso-*`, canto 16, texto do tema |
| Tabelas de usuários, contas e empresas | Selos com cores fixas; tabela antiga com `gray-200/300`, `bg-white` | Selos pelo `tom` do `Badge` (ponto + texto do DS); bordas, fundo e hover com `--ds-linha`, `--ds-superficie*`; "Perfil Base44"/"Admin Base44" viram "Perfil"/"Admin" (nome do provedor antigo na tela) |
| Empresa (formulário) | `#FAFCFE`, `slate-500/600` | `--ds-superficie-2`, `--ds-texto-2` |
| Início (painel) | Cartão com canto 16; tinta, trilho e "acima" em hex com par escuro à parte | Canto 24; essas três cores vêm de `--ds-texto`, `--ds-superficie-2` e `--ds-erro` (claro e escuro) |
| Assistente (casca) | Cores inline `#16A34A`, `#F1F5F9`, `#0F172A`, `#FEF2F2`, `#15803D`; painel `bg-white` | Tudo em `var(--ds-*)`: botão e balão do usuário no acento com o texto `--ds-acento-sobre`, resposta em `--ds-superficie-2`, erro em `--ds-erro-*`; painel `--ds-superficie` com canto 28 e a sombra da folha. No escuro o balão e o "Abrir de novo" ficam legíveis |

## Arquivos

- `src/pages/ConfiguracoesGerais.jsx`, `src/pages/Permissoes.jsx`
- `src/components/configuracoes/GerenciadorIcones.jsx`
- `src/components/usuarios/ConfiguracaoPermissoesTelas.jsx`, `FormularioUsuario.jsx`, `TabelaUsuarios.jsx`, `TabelaContasAcesso.jsx`
- `src/components/empresa/FormularioEmpresa.jsx`, `TabelaEmpresas.jsx`
- `src/components/assistente/AssistenteFlutuante.jsx`
- `src/styles/inicio-d504.css` (folha só da tela Início)
- Testes (seletor da estrutura nova, sem mudar o que verificam): `gerenciadorIconesCategoriaDigitada`, `gestaoMenuPermissoes`, `patrimonioMenuPermissoes`, `permissoesAntigasInertes`.

As peças base, o CSS global, `Layout.jsx`, a tabbar, Minha conta, as páginas legais, as telas de senha e o voltar não foram tocados. Em `Permissoes.jsx` e `ConfiguracoesGerais.jsx` as linhas da PR #637 ficaram de fora (teste de `git merge-tree` com a branch dela: só o marcador de `DECISIONS.md` conflita, como em toda PR).

## Verificação

- `npx eslint` nos 10 arquivos `.jsx` mudados: sem erro.
- `npx vitest run` nos 23 testes de `tests/smoke` que importam ou leem essas telas: 23 arquivos, 278 testes passaram.
- `gate:base44`, `gate:import-integrity`, `gate:sem-referencias-externas`, `gate:paridade-app-site`, `gate:css-repetido`, `gate:product-scope`, `gate:usuario-admin`, `gate:types`: passaram.

## Quando entrarem o pop-up preso e o interruptor novo

- Pop-up preso ao campo (≤ 8 opções, sem pesquisa): Gerenciador de ícones → "Tipo de Entidade" (5) e "Categoria" de Linha (6) e Área (8); Empresa → "Tipo" (Física/Jurídica). "Categoria" de Ponto (11), "Usuário" do `FormularioUsuario` e o seletor de empresa continuam lista com pesquisa.
- Interruptor novo: as linhas de "Módulos Permitidos", "Botões do menu mobile" e "Visualizar" de cada tela (`ConfiguracaoPermissoesTelas`) e a linha "Administrador" do `FormularioUsuario` (já passa pelo `SimNao`). As pílulas de ação (Novo, Salvar…) ficam caixas.

## Fica de fora

- **Peça base / CSS global (outra tarefa):** raio do cartão `mk-fm__grupo` 16 → ~24 e cabeçalho `mk-fm__titulo` em caixa normal (`ds-navegacao.css`); `--ds-r-menu` 14; fundo `#FAFCFE` de `ios-nativo.css`; cores fixas de `maike-notify.css`; `hover:bg-[#FAFCFE]` das variantes `outline`/`secondary` em `ui/button.jsx`; modo pop-up de `MgSelect`/`ui/select`.
- **Outras PRs:** Tema, Trocar empresa, menu do computador e seletor de empresa (`Layout.jsx`); Minha conta; páginas legais (#633); "perfil Base44" do texto da Permissões e o texto do "tipo Lote" das Configurações Gerais (#637).
- **Gerenciador de ícones em folha do celular** (hoje `Dialog` centrado): pede trocar a moldura do formulário; fica para a tarefa do pop-up/folha.
- **Bugs anotados (não corrigidos):** `GerenciadorIcones.jsx` grava o formulário de antes do envio da imagem (`setFormData({ ...formData })` depois do `await`, nas duas imagens); `DadosOffline.jsx` (`baixar` sem `catch`) e `FilaDeEnvio.jsx` (`executar` sem `catch`) não avisam falhas; os textos "o que ele vê e faz" (`ConfiguracaoPermissoesTelas`) e "Ele passou a ser administrador" (Minha conta) supõem o gênero.
