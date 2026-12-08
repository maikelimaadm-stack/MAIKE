# MAIKE-SITE-AVISA-VERSAO-NOVA — relatório (D-PROD-477)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-477](./DECISIONS.md) · **Antes:** D-PROD-474 (a mensagem do mapa quando a janela ficou na versão antiga), D-PROD-304 (o aviso de versão do app), D-PROD-294 (a atualização automática do app)

## O pedido

No site (navegador e janela instalada no computador), perceber que saiu uma versão nova publicada e avisar a pessoa, com um botão para atualizar. Só o app Android/iOS se atualizava sozinho; a janela do site ficava com o código antigo até ser fechada e aberta de novo, e o proprietário já deixou de ver uma correção publicada por causa disso.

## O que foi achado

| Achado | Como foi confirmado |
|---|---|
| O site publicado não tinha `/app-versao.json` | O endereço respondia 404 em produção. O arquivo só era gravado dentro do pacote do app (`scripts/app/pacote-atualizacao.mjs`, pasta `dist-app`) e do APK; o build do site (`vercel.json`) não o gravava em `dist` |
| No aviso do app, o X de fechar também trocava a versão | O X fica dentro do cartão clicável de "Versão nova do app pronta": o clique subia para o cartão. O caso AV-05 do teste novo falha sem a correção |
| Não existe um registro único de formulário com dados não salvos | Não há guarda de saída da página nem marca comum de formulário alterado em `src/` |

## O que mudou

- **O site publica a versão:** o build da Vercel grava `dist/app-versao.json` com o commit (o mesmo script do APK), entregue sem cache.
- **A janela confere:** ao abrir guarda a versão lida. Lê de novo ao voltar para a janela (foco ou aba visível, no máximo uma vez por minuto), quando a internet volta, a cada 5 minutos com a janela à vista e na hora em que um arquivo da tela não vem do servidor (a biblioteca do mapa e as telas carregadas sob demanda).
- **O aviso:** "Saiu uma versão nova — Salve o que estiver fazendo e toque em Atualizar agora.", com o botão **Atualizar agora**. Fica na tela até a pessoa decidir; fechado no X, volta depois de 30 minutos.
- **Nunca recarrega sozinho.** O botão espera a pessoa:
  - sem internet não recarrega e diz "Sem internet agora";
  - com algo digitado e não salvo, pergunta antes ("Há dados não salvos" · Voltar / Atualizar assim mesmo);
  - com itens na fila de envio e internet, envia a fila antes de recarregar (até 8 segundos; o que não foi continua guardado).
- **Sem internet ou sem resposta do servidor:** não avisa e não acusa erro.
- **App:** nada muda no mecanismo dele. A conferência do site só é ligada fora do app, então os dois avisos nunca aparecem juntos. O X do aviso do app passou a só fechar.

## Arquivos

- `vercel.json` — o build grava `dist/app-versao.json`; `Cache-Control: no-store` para ele
- `scripts/app/versao-do-pacote.mjs` — só o comentário (o script já servia)
- `src/lib/app/versaoPublicada.js` — novo: a leitura de `/app-versao.json`, uma só para o app e o site
- `src/lib/app/versaoDoSite.js` — novo: a conferência e o evento `maike:versao-nova-no-site`
- `src/lib/app/atualizarSiteAgora.js` — novo: o que o botão faz
- `src/lib/app/camposMexidos.js` — novo: há algo digitado e não salvo?
- `src/lib/app/arquivoNaoVeio.js` — novo: o aviso de quem pediu um arquivo da tela e não recebeu
- `src/lib/app/atualizacaoAutomatica.js` — usa a leitura única
- `src/components/offline/AvisoDeVersao.jsx` — o aviso do site; o X do aviso do app só fecha
- `src/components/common/MaikeToastCard.jsx`, `src/styles/maike-notify.css` — botão dentro do cartão (`action`)
- `src/main.jsx` — liga a conferência fora do app
- `src/lib/maplibre/carregarMapLibre.js`, `src/lib/paginaSobDemanda.jsx` — avisam quando o arquivo não vem
- `src/lib/offline/sincronizacao/gatilhosDeSincronizacao.js` — exporta `temAlgoEsperando`
- `config/paridade-app-site.json` — o motivo de `src/main.jsx` e de `atualizacaoAutomatica.js` (nenhum arquivo novo na lista)
- `tests/smoke/versaoNovaNoSiteD477.test.jsx` — novo (20 casos)

## Conferência

- **Testes de fumaça (20 casos):** versão igual (nada); versão diferente ao voltar para a janela, de tempos em tempos e quando a internet volta (aviso); sem internet e servidor sem resposta (nada, sem erro); arquivo da tela que não veio (confere na hora); sem ligar a conferência, como no app (nada); o botão recarrega; sem internet não recarrega; dados não salvos pedem confirmação; a fila é enviada antes; o X não atualiza; o aviso do app continua um só.
- **Navegador de verdade**, com o site compilado, o servidor local e um usuário de ensaio, no computador (1440 × 900) e no celular (390 × 844), 12 passos em cada: entrar; versão igual sem aviso; versão nova publicada sem internet, sem aviso e sem erro; a internet volta e o aviso aparece; 20 segundos sem recarregar sozinho; o botão sem internet não recarrega; com um campo digitado, pergunta; "Voltar" mantém a tela; "Atualizar agora" recarrega; depois disso, sem aviso.
- `npm run verify:all`.

## Limites

- **Não foi conferido em produção.** Só vale depois do primeiro build publicado com o arquivo de versão.
- **As janelas já abertas não avisam** na publicação desta mudança: o código antigo não confere nada. Cada janela precisa ser fechada e aberta uma vez; daí em diante ela avisa sozinha.
- **A janela instalada no computador não foi aberta como aplicativo instalado**: a conferência foi feita no navegador. O código é o mesmo e não depende de como a janela foi aberta.
- **"Dados não salvos" é percebido pelo que foi digitado em campos de texto.** Um desenho em andamento no mapa, uma caixa marcada ou uma opção escolhida numa lista não são percebidos; por isso o texto do aviso pede para salvar antes. Um formulário que continua aberto depois de salvar pode pedir uma confirmação a mais.
- No passo de "dados não salvos" do navegador, o campo digitado foi posto na página pelo próprio ensaio, não por um formulário do sistema.
- Se a publicação acontecer nos segundos entre a janela abrir e ler a versão, a janela guarda a versão nova como sendo a dela e não avisa dessa vez.
- O aviso aparece no canto de cima, por cima dos botões do cabeçalho, como os outros avisos do sistema.
