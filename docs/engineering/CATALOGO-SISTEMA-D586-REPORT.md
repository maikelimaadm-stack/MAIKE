# Relatório — MAK IA, etapa 1: catálogo do sistema (D-PROD-586)

**Branch:** `claude/catalogo-sistema-etapa1`

## O que foi pedido
Etapa 1 do plano do MAK IA: um lugar único onde cada módulo declara dados, operações (com prévia, confirmação, permissão e recibo) e eventos, começando por estoque e abastecimento e reaproveitando o que já existe. Com testes que garantem que um módulo declarado aparece no catálogo e respeita a permissão. Só servidor, sem migração, sem mudar o chat.

## O que mudou
- Pasta nova `backend/src/catalogoSistema/` (nenhum arquivo existente foi alterado):
  - `contratoCatalogo.js`: formato da declaração e validação fail-closed.
  - `modulos/estoque.js`: saldo, movimentos e reposição (leitura); entrada, saída e ajuste (confirmar e excluir), cada um com a guarda, o recibo e a auditoria de hoje.
  - `modulos/abastecimento.js`: consulta, detalhe e consumo (leitura); prévia; confirmação ligada à prévia; cancelamento.
  - `catalogoSistema.js`: `CATALOGO`, `listarModulos`, `buscarOperacao`, `operacaoPermitida`, `catalogoPermitido`, `catalogoDaSessao`, `buscarCadastro`, `operacoesDoCadastro` e `operacoesDoCadastroPermitidas`.
- Tipos de cadastro com código fixo, base para etiquetas QR e NFC: `local_estoque` (saldo, movimentos, reposição, entrada, saída e ajuste naquele depósito), `produto` (as mesmas, para o produto) e `bem_patrimonial` (abastecimentos, consumo, prévia e lançar abastecimento da máquina). Cada operação diz em que campo vai o id do item.
- `DECISIONS.md`: D-PROD-586.

## Como se garante que o catálogo diz a verdade
- Cada operação declarada é conferida contra o registro real das rotas: método, caminho, autenticação e exatamente a guarda declarada. Quem grava tem `operation_id` e `empresa_id` obrigatórios no corpo.
- A regra de permissão do catálogo é comparada com a guarda real, no PostgreSQL, em dez configurações de permissão, mais administrador e conta desativada. Se uma guarda mudar e a declaração não, o teste reprova (conferido trocando de propósito uma exigência: 2 falhas).
- Um módulo novo no catálogo sem teste de rotas reprova o teste de cobertura.
- O campo de cada alvo (onde vai o id do item) existe na consulta, no corpo ou nos itens do corpo da rota real. Os códigos dos cadastros estão fixados em teste: renomear um reprova.

## O que não mudou
Nenhuma rota nova, tela, migração, assistente ou build de app. Os eventos só estão declarados; publicar é a etapa 3. Etiquetas QR e NFC, a leitura no app e o offline ficam para depois.

## Verificação
`npm run verify:all` local com PostgreSQL: tudo passou menos dois pontos, ambos resolvidos: o typecheck acusou um tipo na declaração do abastecimento (corrigido, typecheck limpo) e 3 testes de CORS do `transporteNativo` precisam de `FRONTEND_ORIGINS`, que o CI define (com ela, 20/20). Telas: 600 arquivos, 6872 testes. Build do site e do admin ok.

## Próximas etapas
2. Controle de custo da IA. 3. Central de eventos. 4. Chat religado em cima do catálogo. 5. Motor de automações. 6. Memória e conhecimento.
