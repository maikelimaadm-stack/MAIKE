# O servidor pronto para as telas de relatórios do MAK Studio (D-PROD-738)

- **Tarefa:** pôr automações e relatórios no MAK Studio
- **Branch:** `claude/studio-relatorios-servidor`

Sem migração, sem tela nova e sem mudança visual.

## O que mudou

| Pedido | Antes | Agora |
|---|---|---|
| `GET /plataforma/relatorios` | os publicados e os guardados pela pessoa | também `montados`: rascunhos e fora do ar, só para quem monta |
| `GET /plataforma/relatorios/montador` | não havia | o que a pessoa pode citar e o que pode fazer |
| `nativeRequest` | só lia JSON | com `arquivo`, devolve os bytes |

## Conferido

`plataformaRelatorios` contra PostgreSQL, pelas rotas de verdade, e `nativeHttpClientAbort` na tela.

## Falta

A tela, em PR própria, com as fotos para o ok do proprietário antes do merge.
