# Motor do MAK IA: catálogo, documentos, WhatsApp simulado e nota fiscal

**Fatia:** Entregas 1, 2 e 3 do motor e as telas · **Branches:** `claude/mak-ia-motor-03` (motor, contém a `01` e a `02`) e `claude/mak-ia-motor-04-telas` (telas, em cima da `03`) · **PR:** nenhuma ainda · **Decisões:** D-PROD-753 a 759

Tudo desligado por chave. Nenhuma chamada paga, nenhuma mensagem real, nenhuma migração em produção.

## O que muda

Antes: módulo novo pedia texto escrito à mão no MAK IA, e a conversa só existia dentro do app.

Depois: o módulo diz na própria descrição como se conversa sobre ele, e a mesma conversa atende o app, o simulador e o WhatsApp. A nota vira a entrada com a conta a pagar numa gravação só, e os avisos da central podem sair também pelo WhatsApp.

| Parte | Onde |
|---|---|
| Motor, confirmação, leitura conferida, canais | `compartilhado/interacoes/` |
| Contrato de conversa dos 11 módulos | `backend/src/catalogoSistema/modulos/` (`conversa`) |
| Foto, PDF e planilha | `backend/src/modules/assistente/documentos/` |
| WhatsApp: vínculo, fila, porta, envio, custos, simulador | `backend/src/modules/canais/` |
| Quem é cada nome do papel; a conta copiada da entrada | `documentos/cadastrosDoDocumento.js`, `assistente/contaDaEntrada.js` |
| Avisos pelo WhatsApp | `canais/avisosDoCanal.js`, chamado pelo agendador das automações |
| Clipe da conversa: foto, PDF e planilha (branch `04`) | `src/components/assistente/AnexosDoAssistente.jsx`, `src/hooks/useAnexosDoAssistente.js` |
| Guia WhatsApp em Minha conta (branch `04`) | `src/components/conta/WhatsappDaConta.jsx`, `src/hooks/useWhatsappDaConta.js` |
| Banco (EXPAND) | `20270201100000_mak_documentos`, `20270202100000_mak_canais` |

## Rotas novas

| Rota | Quem |
|---|---|
| `POST /assistente/documentos`, `POST /assistente/documentos/ler`, `GET` e `DELETE /assistente/documentos/:id` | a pessoa, no piloto de documentos |
| `GET /assistente/documentos/estado` | a pessoa: diz se ela pode anexar e os limites |
| `GET /conta/whatsapp`, `POST /conta/whatsapp/codigo`, `DELETE /conta/whatsapp/:id` | a pessoa, no piloto do WhatsApp; quem administra desliga o de qualquer um do cliente |
| `PUT /conta/whatsapp/:id/avisos` | a própria pessoa: todos, só críticos ou nenhum |
| `GET` e `POST /canais/whatsapp/aviso` | a Meta, com assinatura |
| `POST /canais/whatsapp/simular` | quem administra, no piloto, só no modo simulado |
| `GET /canais/custos` | quem administra |

## Testes

**Testado com simulação** (PostgreSQL de verdade, IA e rede de mentira)
- módulo inventado achado, perguntado e lançado sem mudar o motor;
- documento: tipo pelo conteúdo, dono, repetição, trecho e página por campo, soma, instrução escrita no papel ignorada, prazo;
- aviso com assinatura errada, corpo mexido, repetido e fora de ordem;
- código do número: vencido, usado, errado, fora do piloto; senha trocada, conta desativada, número desligado, telefone que mudou de dono;
- confirmar uma vez, corrigir, cancelar, dois pedidos juntos, vários registros numa confirmação, permissão perdida antes do toque, botão de outra pessoa, troca de empresa;
- queda no meio, duas passadas ao mesmo tempo, envio que falhou, que pode ter saído e que foi recusado;
- planilha pelo WhatsApp; álbum de fotos junta os arquivos numa leitura;
- nota com desconto e frete até o comprovante, folhas, foto ruim, conta que não fecha, outra moeda, nota de outra fazenda;
- fornecedor e produto parecido, repetido, desativado ou inexistente, unidade que não serve, nota e comprovante já usados;
- avisos: só para quem pediu, silêncio, espaço e teto por dia, permissão relida, 24 h sem conversa, parar por mensagem.

**Testado com integração real:** nada.

**Implementado, mas não testado**
- leitura de foto e PDF com a OpenAI de verdade: qualidade e custo;
- transcrição de áudio do WhatsApp com a OpenAI;
- envio, download de mídia e situação pela Meta;
- depósito privado no Supabase;
- `waitUntil` da Vercel e a função que chama outra quando a fila é grande. Sem eles, o agendador termina em até 5 minutos.

**Depende de credenciais ou do dono:** número, conta na Meta, termos, chaves `WHATSAPP_*`, depósito `maike-documentos`, as duas migrações.

**Depende de outra frente:** importador e relatórios da Plataforma na `main`, e as listas de migração dos testes de CONTRACT, que mudam conforme a ordem em que as PRs entram.

## Limites conhecidos

- HEIC é recusado com o motivo; a conversão é do aparelho e vem com o botão de anexar.
- Texto da conversa em português; o motor já aceita outro dicionário.
- Mensagem de até 1.000 letras, a mesma da conversa do app.
- Leitura de documento e resposta cabem na função de 60 s; se ela cair, o que foi lido não é pago de novo.
- Telas (branch `04`): com tudo desligado, ou no simulado, o clipe não existe sem a leitura ligada, e a guia WhatsApp só aparece para quem administra, dizendo que ainda não está disponível, sem código. No iPhone a conversa segue desligada (D-PROD-230), então lá só existe a guia WhatsApp.
- Arquivo anexado sem internet fica no aparelho, no cofre das fotos de tarefa, e não sobe sozinho: a leitura é paga, então quem manda é a pessoa, quando a internet voltar.
- As telas foram vistas em navegador de teste com dados inventados. Câmera, seletor e guarda no aparelho não foram testados em iPhone nem Android de verdade.
- A guia mostra o número para onde mandar o código só com `MAK_IA_WHATSAPP_NUMERO` preenchida.
- `07-DO-NOT-DO.md` tem uma nota proposta sobre a nota fiscal; vale só com a aprovação do dono no merge.

## Para ligar, na ordem

1. GO do dono e as duas migrações.
2. Depósito privado e `MAK_IA_DOCUMENTOS_*`, com uma leitura de teste.
3. `MAK_IA_WHATSAPP_MODO=simulado` e o piloto, para conversar pelo simulador.
4. Número de teste da Meta em `teste`; depois `producao`.

**Voltar atrás:** esvaziar as chaves. As tabelas vazias não atrapalham.
