# Internacionalização, PR 1 — fundação (D-PROD-710)

**Missão:** base de idiomas, preferências por pessoa e travas automáticas. Só configuração: sem migração, sem servidor, sem CSS.

## O que entrou

- Motor de tradução (`src/lib/i18n`): variáveis, singular e plural, reserva em português, catálogo por domínio carregado só quando escolhido.
- Preferências por pessoa no aparelho (`src/lib/regional/preferencias.js`), separadas da empresa.
- Configurações › Idioma e região, com português, inglês e espanhol.
- Tradução completa da entrada (login, troca de senha, sessão), do menu da conta e da tela Configurações.
- Trava de permissão pelo verbo do botão nos três idiomas.
- `gate:i18n`, `gate:formatos-regionais` e as ferramentas `i18n:envolver`, `i18n:traduzir` e `i18n:extrair`.

## O que não muda

O português sai idêntico. Nada muda em valores, moeda, datas gravadas, fila de envio, permissões ou visual.

## Plataformas

Site e Android recebem sem build. No iPhone, com build novo.

## Como desfazer

Reverter o commit.

## Conferido

- 7.292 testes de tela, 37 travas, tipos, lint, build do site e do admin.
- O pacote inicial fica em 657 kB comprimidos. Inglês e espanhol pesam 3 kB cada e só baixam quando escolhidos.
- Não conferido em aparelho real; os textos em inglês e espanhol não passaram por revisor nativo.
