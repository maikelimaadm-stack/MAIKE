# Pilar 1 — qualidade visual e proteção contra mudança acidental (D-PROD-656)

**Missão:** primeira PR do programa dos cinco pilares. Ferramenta, teste e registro de erros. **Nenhuma tela muda**, sem CSS de produto e sem migração.

## O que mudou

| Etapa | Entrega |
|---|---|
| 1.1 | Playwright só em desenvolvimento, versão fixa; workflow `visual` num contêiner fixo, sem banco, segredo nem internet |
| 1.2 | Imagens de referência de 14 estados de componentes e de 6 telas, uma de cada tipo, em celular, tablet e computador, no claro e no escuro. Trocar todas é um comando só |
| 1.3 | Design Lab com data, hora, dinheiro, escolha segmentada, selos, botões redondos, menu suspenso, menu da conta e a biblioteca inteira de ícones, incluindo os do rebanho |
| 1.4 | Contratos do design system também para campo, seletor, cabeçalho e tabela (estrutura, sem atributo novo na tela) |
| 1.5 | Erro de tela, de código e de promessa no aparelho chega ao registro do servidor (`POST /erros-do-app`) |
| 1.6 | CI e banco local com o PostgreSQL 17.11 da produção e o Node 24 da hospedagem; cinco pacotes sem nenhum uso retirados |
| 1.7 | `gate:css-importante`: a contagem de `!important` (3.671) só pode descer |

## Registro de erros: o que vai e o que não vai

- **Vai:** tipo, mensagem limpa, arquivo e linha, tela, quantas vezes, quando, versão, plataforma e o id técnico do cliente.
- **Não vai:** nome, login, e-mail, número de 5 dígitos ou mais, id de registro, parâmetro de endereço, conteúdo digitado.
- A limpeza acontece no aparelho e de novo no servidor. O corpo é fechado e tem limite de tamanho e de frequência.
- Nada é gravado no banco. Fica no registro da hospedagem, pelo prazo dela.
- Sem internet, espera no aparelho (20 no máximo), fora da fila de lançamentos.

## Limites

- A prova é do Chromium. Safari, iPhone e Android reais continuam sendo conferidos no aparelho.
- O mapa é comparado com um fundo sintético, não com a imagem do satélite.
- As letras do site vêm da internet; nas imagens aparece a letra reserva do contêiner. Tamanho, cor, espaço e posição são comparados; o desenho da letra, não.

## Reversão

Reverter o commit. Não há dado nem migração.
