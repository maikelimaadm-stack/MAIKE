# MAK IA com OpenAI — relatório P0 e P1 (D-PROD-624)

**Fatia:** MAK IA OpenAI P0+P1 · **Branch:** `claude/mak-ia-openai-p0-p1` · **Base:** `main` 9c7f5f9 (pacote de referência em b675d12)
**Ambiente dos testes:** simulado (IA falsa) + PostgreSQL local isolado. Nenhuma chamada paga, nenhum acesso a produção, nenhuma migração.

## P0 — inventário e linha de base

### O que já existe no MAIKE (aproveitado, não duplicado)

| Peça | Onde | Papel no plano OpenAI |
|---|---|---|
| Rotas do chat (POST e SSE com cancelamento e um só evento final) | `assistenteRoutes.js` | ficam iguais; o provedor muda por trás |
| Laço com ferramentas, prazo de 50 s, roteamento por regex | `assistenteService.js` (`laco`, `tipoDoPedido`) | é o "legado"; segue como está |
| Ferramentas de leitura (pastos, rebanho, cocho, catálogo) | `assistenteFerramentas.js`, `assistenteCatalogo.js` | P2 reaproveita como ferramentas de leitura da OpenAI |
| Preparar/confirmar lançamento com vale assinado | `assistenteLancamentos.js` | P5 reaproveita (a IA nunca grava) |
| Custo, limites e uso só com números | `assistenteCusto.js` | P1 soma o uso da OpenAI no mesmo registro |
| Conversa guardada (20 falas) | `assistenteConversa.js` (D-PROD-623) | P1 já usa |
| Conhecimento do produto e anotações | `conhecimentoProduto/`, `conhecimento/` | P4 |
| Automações com agendador (pg_cron) | `automacoes/` | P6 |
| Voz (TTS Google) | `voz/` | P7 (troca para o provedor de áudio) |

### As 42 falas, nas funções reais

- Rota e instruções de módulo iguais às observadas no pacote: **42/42** (na `main` 9c7f5f9).
- A rota é **observação**, não intenção. 14 falas que não gravam nada caem em `lancamento`/`complexo`:
  consulta 5, simulação 3, proibição 1, orientação 1, política 1, relato 1, automação 1, cancelar prévia 1.
  Exemplo: "Não lance nada, só me mostre o saldo de diesel" vai para `lancamento`.
- Causa: as expressões procuram verbos ("lança", "baixa", "transfere") sem negação nem tempo verbal; "simular" e "se eu lançar" acionam o mesmo verbo.
- Consequência hoje: modelo e esforço maiores do que o pedido precisa (mais lento e mais caro); a segurança não muda, porque gravar sempre passa pelo cartão confirmado.
- Entrada do P3: classificador com negação (intenções de `turno.schema.json`). O teste `assistenteRoteamento42` trava esse número (14) até o P3.

### Fronteiras

- O segredo fica no servidor (Vercel). O app (web, Android, iPhone) só fala com o MAIKE; o gate `openaiSoNoServidor` impede import do SDK ou da chave no app.
- Um provedor por pergunta. Sem troca automática.
- Dados da fazenda só saem para a IA por ferramenta de leitura autorizada (P2). No P1 só vai a data.

### Sequência (P1, caminho OpenAI)

```mermaid
sequenceDiagram
  participant App
  participant Rota as POST /assistente/perguntar/stream
  participant Svc as perguntar()
  participant Reg as registro.js
  participant OA as OpenAI Responses
  App->>Rota: pergunta (JWT)
  Rota->>Svc: perguntar(contexto, entrada, {aoTexto, sinal})
  Svc->>Reg: provedorEmUso()
  alt legado (padrão)
    Svc->>Svc: laço de hoje (Anthropic), sem mudança
  else desligado ou valor estranho
    Svc-->>Rota: 503 ASSISTENTE_NAO_CONFIGURADO
  else openai + flag
    Svc->>Reg: configOpenAI() (chave, modelo, preço)
    Svc->>Svc: fazenda do tenant, limites, conversa guardada
    Svc->>OA: responses.create(stream, store:false, sem ferramentas)
    OA-->>Svc: output_text.delta ...
    Svc-->>Rota: delta (texto)
    OA-->>Svc: completed | incomplete | failed | error
    Svc->>Svc: uso (só números) e conversa guardada
    Svc-->>Rota: fim  (ou erro: um só)
  end
  Rota-->>App: SSE
```

## P1 — o que entrou

| Requisito do pacote | Como ficou | Prova (teste) |
|---|---|---|
| Porta isolada, cliente injetável | `provedores/registro.js`, `provedores/openaiResponses.js`, `definirFabricaClienteOpenAI` | `assistenteOpenAI` |
| Flags desligadas por padrão; legado igual | `MAK_IA_PROVIDER` vazio = legado | "flag desligada: o legado responde como antes" + 116/116 testes antigos |
| Sem chave da Anthropic no caminho novo | o cliente da Anthropic nunca é criado | todos os testes do caminho OpenAI rodam sem `ANTHROPIC_API_KEY` e com a fábrica da Anthropic travada |
| Sem tráfego externo com o simulado | `fetch` global trocado e contado | `rede` vazia em todos os casos simulados |
| Sem chave real: falha controlada | 503 antes da rede; chave falsa → 401 → 503 | "falta chave, modelo ou preço"; "cliente real com chave falsa" |
| Host fixo, sem novas tentativas | `baseURL` explícito, `maxRetries: 0` | uma única chamada, para `https://api.openai.com/v1/responses`, mesmo com `OPENAI_BASE_URL` apontando para outro lugar |
| `store: false`, sem ferramentas, teto de saída | 1.200 tokens | "pergunta simples" |
| Sem dados privados | só a data; sem nome da pessoa nem da fazenda | "pergunta simples" |
| Status, recusa, incompleta, função bloqueada | 401 → não configurado; 429/5xx/falha → indisponível | casos de status, recusa, incompleta, função |
| Um só fechamento; UTF-8 partido | primeiro evento final vence; sem evento final = erro | SSE no servidor + smoke do cliente com cortes de 1 e 3 bytes |
| Cancelamento | o sinal do SSE chega ao provedor | "cancelamento" |
| Preço e uso | fórmula com cache; sem preço não chama; impossível = pendência; falha sem uso = estimativa incerta | exemplo 600/400/100 → US$ 0,0024 |

### Variáveis (só nomes, todas no servidor)

`MAK_IA_PROVIDER`, `MAK_IA_OPENAI_ENABLED`, `OPENAI_API_KEY`, `MAK_IA_TEXT_MODEL`, `MAK_IA_TEXT_PRICE`. Nenhuma foi criada na Vercel.

### Riscos e pendências

- **Preço:** a tabela de preços da OpenAI no código está vazia de propósito. Antes de ligar, o proprietário confirma o preço do modelo escolhido no painel e põe em `MAK_IA_TEXT_PRICE`.
- **Teste integrado real** (com chave de verdade) ainda não feito: é pago e precisa do GO.
- O caminho OpenAI do P1 não lê dados nem lança: ligar só ele em produção deixaria o chat mais fraco que o legado. Ligar só depois do P2 (leitura) e P5 (preparar/confirmar).

### Reversão

Deixar `MAK_IA_PROVIDER` vazio (padrão) — o legado responde. Reverter o commit remove o caminho inteiro. Sem migração.

### Próximo passo

P2: ferramentas de leitura na OpenAI reaproveitando as atuais (mesma autorização, mesmo corte de resultado) e comparação simulada com as 42 falas antes de qualquer teste real.

## P2 — ferramentas de leitura (D-PROD-625)

- Flag: `MAK_IA_OPENAI_LEITURA=true` (desligada). Inventário: 14 leituras em `provedores/ferramentasOpenAI.js`; nenhuma escrita.
- Executa só rodada concluída; chamada incompleta, fora da lista, com JSON inválido ou `call_id` repetido com argumentos diferentes não invoca o executor.
- Paralelo no máximo 3; saída correlacionada por `call_id`, na ordem das chamadas.
- Escopo pelo executor do legado (tenant e fazenda da sessão); campo extra recusado pelo validador.
- Redutor de resultado sem cortar JSON (3.000 caracteres, marcador `_corte`); limites 8 rodadas e 50 s.
- Testes: `backend/tests/assistenteOpenAILeitura.test.mjs` (13). Suíte do assistente: 147/147.
