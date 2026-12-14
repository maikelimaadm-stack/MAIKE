# MAIKE-SINCRONIZACAO-C3 — tela "Sincronização" no modelo C3 e a sincronização no topo (D-PROD-526)

**Data:** 2026-12-11 · **Decisão:** D-PROD-526 · **Build novo do app:** não precisa

## Pedido

O proprietário pediu uma tela de sincronização mais bonita e profissional. Viu os modelos A, B, C, C2 e C3 e aprovou o C3:

- o progresso com porcentagem e o carregando no topo (do C2);
- a lista "Aguardando envio" (do B);
- sem as etapas do que vem do servidor;
- sem "Enviados hoje" e sem o botão de baixo, porque o topo já mostra a sincronização.

## O que mudou

| Onde | Antes | Agora |
|---|---|---|
| Tela (celular) | janela no meio | folha da página com "Concluído" |
| Cartão de cima | linha "Com internet" e "Última sincronização" | anel com a porcentagem, título, frase e Para enviar · Última · Atenção |
| Dados no celular | mapa, cadastros e telas, cada um com a data | sai (só o aviso "Parte dos dados não veio" quando falta algo) |
| Fila | lista única com três botões em cada item | grupos "Precisa de atenção" e "Aguardando envio"; a linha abre detalhes, Excluir e Tentar de novo |
| Pé da tela | Fechar e Sincronizar agora | sai; tocar no cartão de cima sincroniza |
| Topo, sincronizando | ícone girando só com envio pendente | subtítulo "Sincronizando · 62%", linha verde embaixo do topo e ícone girando, na pedida e na automática |
| Cartão no meio da tela | aparecia na sincronização pedida | sai |

## Arquivos

- Novo: `src/components/offline/SincroniaNoTopo.jsx` (andamento, subtítulo e linha do topo).
- Mudam: `DadosOffline.jsx`, `FilaDeEnvio.jsx`, `BotaoSincronizacao.jsx`, `Layout.jsx` (subtítulo e linha), `App.jsx` (sem o cartão do meio), `src/styles/mk-sincronia.css`.
- Sai: `CirculoDeSincronizacao.jsx`.
- Testes: `sincronizacaoOrganizada.test.jsx` (SO-05), `sincronizacaoCompletaCirculo.test.jsx` (SC-05 e SC-07 agora no topo), `filaUnicaFotosETela.test.jsx` (FU-09 com os grupos).

## Não muda

O serviço de sincronização, a fila, o motor e as regras de excluir e tentar de novo.

## Build

Não precisa: só página, chega pela atualização automática no iPhone e no Android.

## A conferir num aparelho

No iPhone, a linha fina fica no pé do cabeçalho da página, embaixo da barra do sistema. Se a barra a cobrir, o subtítulo e o botão girando continuam mostrando a sincronização.
