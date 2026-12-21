# MAK IA voz natural · claude/mak-ia-voz-natural · PR (número no corpo da PR)

## MAK IA com voz natural (D-PROD-605)

Só configuração e funcionamento: rota nova no servidor e a fala no cliente. Nenhuma tela, componente, visual, banco ou migração mudou.

### O que mudou
- **Servidor:** `POST /assistente/voz` {texto} (até 1.200 caracteres, corpo fechado), com a autenticação, a permissão do chat (`mak-ia-chat`) e o limite de taxa das rotas do assistente. Pede o áudio ao Text-to-Speech do Google Cloud (vozes Chirp 3: HD, `pt-BR`, MP3, prazo de 10 s) e devolve o MP3 em base64. Cache das 40 falas mais recentes em memória (chave = hash; o texto não fica guardado).
- **Chave e voz:** `GOOGLE_TTS_API_KEY` só no servidor, no cabeçalho `X-Goog-Api-Key`. `MAK_IA_VOZ` opcional (`pt-BR-<modelo>-<voz>`); sem ela, `pt-BR-Chirp3-HD-Algieba` (masculina, suave). Outras suaves: Achernar e Vindemiatrix (femininas).
- **Erros:** sem chave ou chave recusada → 503 `ASSISTENTE_VOZ_NAO_CONFIGURADA`; falha, prazo, rede ou resposta sem áudio → 503 `ASSISTENTE_VOZ_INDISPONIVEL`. Os dois códigos estão no catálogo do servidor (`errorCodes.js`) e do cliente (`ApiError.js`, `nativeHttpClient.js`).
- **Cliente:** `falar` tenta primeiro a voz natural (site e app; o áudio toca no WebView). Sem chave no servidor, desliga a voz natural até reabrir o app e usa a voz do aparelho, sem aviso. Falha de uma vez: só aquela fala vai pela voz do aparelho. Sem internet, nem tenta. Calar, falar por cima, fechar o chat e desmontar param o áudio e cancelam o pedido. Eco, número da fala e `terminou` iguais.
- **Docs:** `.env.example` (as duas variáveis) e `DECISIONS.md` (D-PROD-605).

### Para ligar
O proprietário cadastra `GOOGLE_TTS_API_KEY` (e, se quiser, `MAK_IA_VOZ`) no ambiente do backend em produção e publica de novo. Sem isso, nada muda: o chat continua com a voz do aparelho. Recomendado: restringir a chave à Cloud Text-to-Speech API e pôr uma cota diária de caracteres no projeto do Google Cloud (1 milhão de caracteres por mês sem custo; depois, US$ 30 por milhão).

### R14/R15/R16 e iOS
Mesma regra no site e no app Android. No iPhone o chat segue desligado (D-PROD-230). Não precisa de build novo do iOS nem de APK novo.

### O que não deu para conferir aqui
- A chamada real ao serviço de voz: os testes usam um serviço falso. Não foi possível conferir com uma chave de verdade que o serviço aceita a chave no cabeçalho para as vozes Chirp 3: HD, nem ouvir a voz.
- O áudio tocando num aparelho de verdade (o WebView do Android e o Safari podem exigir um toque recente para tocar áudio; nesse caso a fala cai na voz do aparelho, como antes).

### Testes
- Novo: `backend/tests/assistenteVozNatural.test.mjs` e `tests/smoke/vozNaturalD605.test.jsx`.
- Atualizado: `tests/smoke/assistenteFlutuante.test.jsx` (serviço falso da voz natural, respondendo "não configurada").
