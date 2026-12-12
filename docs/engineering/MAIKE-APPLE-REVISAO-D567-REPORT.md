# Revisão para a Apple — parte de configuração (D-PROD-567)

**Data:** 2026-12-12 · **Branch:** `claude/apple-config-567` · **Migration:** nenhuma · **Build iOS novo:** sim

## Por quê

O proprietário tirou a versão 1.0 da revisão da Apple e pediu uma revisão de todo o sistema. A auditoria cobriu 8 áreas (configuração iOS, Mapa, Rebanho, Estoque, Financeiro e Patrimônio, Planejamento e Atividades, Conta e sincronização, padrão nativo dos cadastros) e achou cerca de 140 pontos: 16 com risco de recusa, 66 bugs e 56 visuais. Esta PR leva a configuração e os bugs; o visual vai na D-PROD-568.

## Risco de recusa corrigido

| Ponto | Diretriz | O que mudou |
| --- | --- | --- |
| Atualização do conteúdo pelo ar no iPhone | 2.5.2 | Desligada no iOS (só `notifyAppReady`), Android igual |
| Mapa em branco sem chave iOS | 2.1 | Build iOS falha sem `VITE_GOOGLE_MAPS_IOS_KEY` |
| Imprimir e Exportar CSV sem efeito no app | 2.1 | Só no site; escondidos no app |
| Importar áreas com arquivo cinza no iOS | 2.1 | Seletor sem `accept` no iOS e extensão conferida |
| Textos de permissão genéricos | 5.1.1 | Câmera, fotos e localização dizem o uso |
| Política × manifesto de privacidade | 5.1.2 | Política cita os dados técnicos do mapa |
| Exclusão de conta: texto × servidor; dono recebia erro | 5.1.1(v) | Textos iguais ao servidor; dono vai a "Excluir organização" |
| iPhone deitado quebrava as barras nativas | 4.0 | iPhone só em retrato |
| Tela branca em erro | 2.1 | Tela "Algo deu errado nesta tela" |
| Sessão vencida sem aviso | 2.1 | Sai no aparelho e avisa no login |

## Bugs por área

Ver a D-PROD-567, item 4. Testes `tests/smoke/apple567*`.

## Fica para depois

Remendos Swift do mapa, plugin de localização, FEFO × lote mais antigo, bebedouro sem internet (precisa de chave contra duplicar), alvo iOS 16 e storyboard.

## O que o proprietário faz

1. Conferir que `VITE_GOOGLE_MAPS_IOS_KEY` está no grupo `mak_build_env` do Codemagic (chave com "Maps SDK for iOS" e restrita ao bundle `com.makgestao.app`). Sem ela o build para de propósito.
2. Rodar o workflow `ios-testflight` na `main` depois dos merges.
3. Reenviar a versão no App Store Connect.

## Parte visual (D-PROD-568)

Caixas e menus do sistema no iPhone, letra do sistema no topo e nos menus, toque de 44 pt, cores do tema e as telas das 7 áreas. Ver a D-PROD-568. Precisa do mesmo build iOS novo (Swift).
