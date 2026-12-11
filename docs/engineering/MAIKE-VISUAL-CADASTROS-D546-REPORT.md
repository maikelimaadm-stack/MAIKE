# MAIKE-VISUAL-CADASTROS — telas de cadastro no padrão visual (D-PROD-546)

**Fatia:** MAIKE-VISUAL-CADASTROS · **Branch:** `claude/vis-cadastros` · **PR:** #639 · **Decisão:** D-PROD-546

## Escopo

Cadastros pecuários e gerais que não são de estoque nem de financeiro: Categorias de Manejo, Setores
(retiros), Estações, Culturas, Curvas de Ganho, Formulações, Grupos de Atividades, Tipos de Tarefa, o
formulário de Tipo de Atividade e o motor dinâmico de cadastro (`src/components/dynamic/**`).

Fora (outras missões): mapa, manejo, entrada de animais (`CadastroLotes.jsx`, `FormularioLote*`),
estoque, financeiro e patrimônio (os implementos ficam no cadastro do bem, área do financeiro), Empresa
(fazendas, área das configurações), permissões e usuários, peças base e CSS global, e os arquivos das PRs
abertas de Atividades (#580, #617, #627: `pages/TiposAtividade.jsx`, `modelos-processo/**`,
`processos-area/**`). Raças e responsáveis não têm tela de cadastro própria (são campos do lote, do mapa e
da tarefa).

## O que mudou (só visual)

| Tela | Antes | Depois |
|---|---|---|
| Curvas de Ganho, formulário | textos em `#3D3D3A`/`#73726C`; link "repetir →" em azul-petróleo fora da paleta | `--ds-texto` / `--ds-texto-2`; link na cor de acento do tema |
| Curvas de Ganho, gráfico | linha `#B9B8B3`, rótulos `#73726C`, barras `#D97757`/`#16a34a` | `--ds-borda-forte`, `--ds-texto-2`, `--ds-erro`, `--ds-acento-texto` (muda no escuro) |
| Formulações, formulário | 7 textos em hex fixo | `--ds-texto` / `--ds-texto-2` |
| Culturas, formulário | quadro dos números em `slate-500/600` | `--ds-texto-2` |
| Tipo de Atividade, formulário | dica em `var(--mg-text-2,#475569)` (legado) | `--ds-texto-2` |
| Categorias de Manejo (Sexo), Estações (Situação do capim), Culturas (Tipo), Tipos de Tarefa e Tipo de Atividade (Grupo) | "SELECIONE" aparecia como opção dentro da lista curta | "SELECIONE" é só o marcador do campo vazio, fora da lista (limpa pelo ✕), igual à Faixa de idade |
| Categorias de Manejo (Curva de ganho) | pesquisa forçada mesmo com 2 ou 3 curvas | pesquisa só acima de 8 opções, como as outras listas |
| Motor dinâmico, formulário (modo antigo) | rótulo `slate-500`, `*` `red-500`, moldura `rounded-md` `slate-300`/`red-50`, foco `emerald-500`, marca do campo customizado `emerald-500` | `--ds-texto-2`, `--ds-erro`, `--ds-borda`, `--ds-acento`, raio `--ds-r-campo` |
| Motor dinâmico, configurador de layout | botões quadrados colados (`rounded-none`, `slate-300`, `bg-white`, hover `#FAFCFE`), verde Tailwind, chips `rounded-sm` cinza, abas quadradas com `#FAFCFE` | botões de ícone redondos com folga, acento do tema no "Novo painel", chips e pesquisa arredondados, abas com o canto de cima arredondado, tudo em `--ds-*` (funciona no tema escuro) |
| Motor dinâmico, "Exibir se" | gatilhos `rounded-none bg-white` | raio `--ds-r-campo`, superfície do tema |

Regras, cálculos, salvamento, nomes de telas, menus e rótulos não mudaram. Igual no app e no site (R14)
e no iPhone e no Android (R15): são as mesmas telas da web, sem build novo.

## Testes ajustados de propósito

- `tests/smoke/curvasGanho.test.jsx`: a cor da barra agora está em `style` (variável do tema), não em `fill`.
- `tests/smoke/culturas.test.jsx`, `tests/smoke/estacoes.test.jsx`: a lista do Tipo e da Situação do capim não traz mais "SELECIONE".
- `tests/smoke/categoriaManejoCurvaGanho.test.jsx` (CMC-1): com 2 curvas a lista abre com a setinha, sem a lupa.
- `tests/smoke/botoesDoCelularD496.test.jsx`: o configurador de layout passa de 2 para 1 botão com cor fixa (sobra só a chave local, ver abaixo).

## Verificação

- `npx eslint` nos arquivos mudados: sem erro.
- `npx vitest run` nos 41 testes de `tests/smoke` que importam estas telas e nos 7 de guarda do Design System: todos passam (630 + 141 testes).
- `gate:sem-referencias-externas` e `gate:import-integrity`: passaram.

## Onde trocar quando entrarem as peças novas (missão "Visual mobile iOS/Android igual à web")

Pop-up pequeno preso ao campo (lista curta, ✓ à esquerda). Estes campos usam `B1Select` e passam sozinhos
quando a peça base mudar; nenhuma tela precisa de troca de código:

- `src/components/categorias-manejo/FormularioCategoriaManejo.jsx`: Espécie (3), Sexo (2), Faixa de idade (5), Curva de ganho (se até 8).
- `src/components/setores/FormularioSetor.jsx`: Tipo do setor (4). Estado (27) fica lista longa com pesquisa.
- `src/components/estacoes/FormularioEstacao.jsx`: Situação do capim (3).
- `src/components/culturas/FormularioCultura.jsx`: Tipo da cultura (4). Capim (20+) fica lista longa.
- `src/components/formulacoes/FormularioFormulacao.jsx`: Tipo (2), Base do consumo (2), Categoria da regra (se até 8). Produto fica com pesquisa (lista longa do estoque).
- `src/components/tipos-tarefa/FormularioTipoTarefa.jsx`: Grupo e Gera atividade (se até 8).
- `src/components/tipos-atividade/FormularioTipoAtividade.jsx`: Grupo (se até 8), Vale para (3), Medido em (4).

Estes precisam de troca de código quando o pop-up novo existir:

- `src/components/dynamic/DynamicFormRenderer.jsx:28-41`: todo campo `select` do motor vira `AutocompleteGenerico` (lupa e pesquisa mesmo com 2 opções). O `select` com até 8 opções deve usar o pop-up novo. Hoje o motor só é usado pela entrada de animais (Tipo de entrada, Forma do preço), que é de outra missão; por isso ficou como está.
- `src/components/dynamic/ConditionalVisibilityEditor.jsx:56` e `:71`, `src/components/dynamic/LayoutConfiguratorDialog.jsx:542`: `ui/select` (raio 6, ✓ à direita), listas curtas; trocar pelo pop-up novo.

Interruptor novo:

- `src/components/dynamic/LayoutConfiguratorDialog.jsx:45` (`GreenCheck`): chave própria do configurador (Oculto, Bloqueado, Obrigatório, Totalizar), em verde e cinza do Tailwind. Ficou como estava de propósito (é um interruptor, da outra missão); trocar pelo interruptor do sistema quando ele entrar.
- `src/components/dynamic/DynamicFormRenderer.jsx:48` (campo `checkbox` do motor) já usa `ToggleSwitch` e as chaves `B1ChaveRow` dos formulários (Ativo etc.) passam sozinhas.

## Ficou de fora

- Itens que dependem da peça base: folha no celular para lista curta, ✓ à direita e opção marcada com fundo em `B1Select`, `MgSelect`, `AutocompleteGenerico` e `B1MultiSelecao`; ✕ "Limpar" do `B1Select` com `#373733`; raio 14 do pop-up.
- Telas de Atividades nas PRs abertas (#617, #627): `FormularioModeloProcesso.jsx` (Vale para com 3 opções, Tipo da etapa com pesquisa forçada, `--mg-*` legado) e `pages/TiposAtividade.jsx`.
- Bugs funcionais da auditoria, não corrigidos aqui:
  - `src/components/tipos-atividade/FormularioTipoAtividade.jsx:154` e `src/components/tipos-tarefa/FormularioTipoTarefa.jsx:140`: grupo INATIVO continua escolhível num tipo novo.
  - `src/components/grupos-atividades/FormularioGrupoAtividade.jsx:49`, `src/components/tipos-tarefa/FormularioTipoTarefa.jsx:61`, `src/components/tipos-atividade/FormularioTipoAtividade.jsx:78`: nome salvo sem `trim()` (a busca de duplicado falha com espaço nas pontas).
