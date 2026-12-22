# MAK IA no módulo único: porta comum, criação por conversa e quatro áreas no catálogo (D-PROD-750 a 752, com o cartão completo da D-PROD-754)

**Fatia:** módulo único, passos 3 e 7 (primeira parte) · **Branch:** `claude/mak-ia-construtor-01`

Sem migração, sem chave mudada, sem chamada paga. Toda resposta de IA nos testes é simulada.

## O que muda

| Parte | Antes | Depois |
|---|---|---|
| Executar uma operação | dentro do chat | `plataforma/porta/executorDeOperacoes.js`, para o chat, as automações e o Studio |
| Criar automação pela conversa | a IA escrevia o corpo da rota | a IA manda alterações de uma lista; o servidor confere, simula e monta o cartão (desligado) |
| Catálogo do sistema | 6 áreas, 67 operações | 10 áreas, 79 operações |
| Cartão de confirmação | parava em 20 linhas; desconto, frete, lote e validade não apareciam | mostra tudo o que vai ser gravado; o que não cabe é recusado |

## Como a conversa cria

1. O servidor decide, sem IA, se o pedido é de criação e se a pessoa está no piloto.
2. `vocabulario_construcao`: as alterações aceitas e o que esta pessoa pode citar.
3. `propor_construcao`: aplica numa cópia (tudo ou nada) e confere. Com problema, volta a lista de problemas para a IA corrigir e a pessoa não vê nada.
4. Sem problema: simula, só lendo, e prepara o cartão pelo caminho que já existe (ensaio na rota real, vale assinado).
5. A pessoa toca em Confirmar. Ajuste antes disso continua a proposta e invalida o cartão antigo.

Tipo que ainda não tem onde gravar (`operacoes: null`) mostra a prévia e não oferece Confirmar.

## Contrato do construtor

`alteracoes`, `vazia`, `aplicar`, `conferir`, `vocabulario`, `resumir`, `simular` são da frente dona, sem sessão nem banco. `ligarConstrutor` junta o que é deste sistema: descrição para a conversa, operações do catálogo que gravam, consulta que traz a definição gravada e o contexto. `conferir` pode marcar um problema com `impede: 'publicacao'`: ele não barra a proposta e volta como o que falta.

## Chaves (servidor)

| Nome | Efeito |
|---|---|
| `MAK_IA_CONSTRUTOR_ENABLED` | `true` liga; vazio, desligado |
| `MAK_IA_CONSTRUTOR_PILOTO` | ids de usuário separados por vírgula; vazio = ninguém |

## Limites conhecidos

- O cartão da criação por conversa usa 18 linhas; o que não couber vira "E mais N itens", e a simulação sempre aparece.
- Definição grande não cabe no vale (24 mil caracteres) e é recusada com o motivo. Módulo grande deve gravar rascunho por alterações, quando a rota do Studio existir.
- A simulação lê até 1.000 fatos dos últimos 7 dias; acima disso diz "mais de".

## Reversão

Criação por conversa: apagar a chave. As três partes: reverter o commit. Nada gravado muda.
