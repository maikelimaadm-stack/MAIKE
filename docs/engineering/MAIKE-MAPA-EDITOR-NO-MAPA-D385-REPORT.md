# MAIKE — Editor no próprio Mapa Geral, app e site (D-PROD-385)

**Data:** 2026-11-29 · **Decisão:** [D-PROD-385](./DECISIONS.md) · **Branch:** `claude/editor-no-mapa` · **Migration:** nenhuma

## 1. Pedido

O proprietário queria cadastrar e ajustar pastos, pontos e linhas no mesmo mapa do Mapa Geral, sem trocar de tela e sem o mapa "mudar", com os botões e as cores do sistema, a mesma lógica no app e no site. Depois pediu a régua em metros com a metragem entre os pontos, os botões do mapa reorganizados e uma revisão da lógica de salvar.

## 2. O que mudou

| Onde | Mudança |
|---|---|
| `src/components/mapa/EditorNoMapa.jsx` (novo) | o editor: mira no meio, Adicionar · Desfazer · Salvar, janela dos dados por cima do mapa, ações do item tocado, edição da forma no mapa (Confirmar ponto, pontinho do meio, Estender, Desfazer), excluir, régua, imagem, ímã, linha tracejada e metragens ao vivo, ✕ que volta um passo e confirmação antes de descartar, permissões |
| `src/lib/mapaNativo/editorNoMapa.js` (novo) | ímã, pontos do meio, alvos do ímã, `mesmosPontos`, `cabeNaTela`, `hectaresDepoisDaForma` |
| `src/components/mapa/editorNoMapaLibre.jsx` (novo) | o editor no site sem o Google: `mapaDoEditorMapLibre` e o rascunho por cima do mapa (`DesenhoNaTela`) |
| `MapaGoogleNativo.jsx`, `mapaGoogleWeb.js` | `centro`, `enquadrar`, câmera a cada quadro só com o editor aberto, rascunho com as medidas do cadastro |
| `useMapRenderer.jsx` | o toque na linha vai para o editor quando ele está aberto |
| `src/pages/MapaGeral.jsx` | o "+" e a régua de todas as abas abrem o editor; sem Atualizar (relê ao voltar para a tela); localização no alto (liga/desliga e centralizar); Mover só em Lotes; permissões do Cadastro do Mapa |
| `MapaControlesMobile.jsx`, `mapa-controles-v13.css`, `editor-no-mapa.css` | botões redondos de 52 px, ligado em verde, localização no alto |
| `FormularioArea.jsx`, `FormularioLinha.jsx`, `FormularioPonto.jsx` | hectares no formato da tela, motivo do erro do servidor, pastejada igual à total no desenho novo, tipo inicial do ponto |
| `app-version.json` | APK 1.0.10 (código 11) |

## 3. Revisão da lógica (pedida pelo proprietário)

- Toque num item fora de hora não fica guardado.
- "Confirmar ponto" vale onde a mira está, mesmo antes de o mapa avisar que parou.
- O ✕ volta um passo e pede confirmação antes de descartar.
- Desfazer na edição da forma; sem mudança, nada é gravado.
- Hectares e pastejada pelas regras do formulário; infraestrutura 0 ha.
- Desenho que se cruza, ou linha sem comprimento, barrado antes de abrir os dados.
- Sempre o registro mais novo (versão conferida pelo servidor).
- Depois de gravar ou excluir, o mapa mostra na hora e relê só o que mudou.
- O mapa só sai do lugar ao editar a forma se o desenho não couber na tela.

## 4. Testes

- `editorNoMapaD385.test.jsx` (35 testes, E1–E10), `mapaControlesV13`, `mapaFocoBarraV12` (BARRA-9 a 11), `mapaPreferenciasIntegrada`, `cadastroMapaFecharD340`, `mapaV2Visualizacao`.
- Conferência visual no harness (`tests/e2e/harness`, cenas `editor` e `geral`): celular e computador, mapa do Google simulado e MapLibre.
- `npm run verify:all` antes do PR.

## 5. Celular

Atualizações de teste TESTE 30 a 37 (sem APK novo). O APK oficial 1.0.10 sai no merge desta PR.

## 6. Fica para depois

- Mover ponto ainda abre a janela dos dados: é o formulário dele que grava junto o cocho, o depósito ou o bebedouro ligado.
