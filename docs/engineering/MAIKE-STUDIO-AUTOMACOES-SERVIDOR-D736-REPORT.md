# O servidor pronto para as telas de automações do MAK Studio (D-PROD-736)

- **Tarefa:** pôr automações e relatórios no MAK Studio
- **Branch:** `claude/studio-automacoes-servidor`

Sem migração, sem tela nova e sem mudança visual.

## O que mudou

| Pedido | Antes | Agora |
|---|---|---|
| `POST /plataforma/automacoes/ligar` | não havia: depois de publicar, esperava até cinco minutos para poder ligar | liga ou desliga pela definição, na hora, só na fazenda pedida |
| `GET /plataforma/automacoes` | só as publicadas | também `definicoes`: rascunhos e fora do ar, com quando roda e o que faz |
| `GET /plataforma/automacoes/montador` | não havia | o que a pessoa pode citar e quem pode receber |
| `POST /plataforma/automacoes/simular` | quantos casos e três exemplos | também o primeiro aviso, escrito como chega |
| `GET /plataforma/propostas` | o corpo com códigos | também `linhas`, com os nomes |
| `GET /studio/disponiveis` | entregava automações e relatórios a quem usa os módulos | só módulos e aplicativos |

## Segurança

- Só o administrador com a chave `MAK_STUDIO_LIGADO_PARA` entra nas rotas de montar.
- `ligar` usa o cliente da sessão e recusa fazenda de outro cliente, definição só em teste, fora do ar ou que não vale naquela fazenda. Repetir o mesmo pedido devolve a mesma resposta.
- O montador devolve nome e id das pessoas ativas do próprio cliente, sem login.

## Conferido

Contra PostgreSQL, pelas rotas de verdade: `plataformaAutomacoes`, `plataformaAutomacoesMotor`, `makStudio*`, `assistenteLancamentos`, `assistenteCartaoCompleto`, `assistenteConstrutor` e `plataformaRelatorios`.

## Falta

A tela (D-PROD-737), em PR própria, com as fotos para o ok do proprietário antes do merge.
