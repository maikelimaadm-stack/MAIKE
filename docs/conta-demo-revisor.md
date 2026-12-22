# Conta demo para os revisores das lojas

Organização fictícia **Fazenda Demonstração** (`codigo = fazenda-demonstracao`) com um usuário administrador
(`revisor.makgestao`), usada pelos revisores da Apple, do Google Play e da Microsoft para entrar no app e ver o
produto funcionando com dados. Tudo é fictício: nenhum nome, documento ou coordenada é de pessoa ou propriedade real.

> **A senha nunca fica neste documento, no repositório nem em log.** Ela é gerada pelo seed e gravada só no arquivo
> de credenciais (`chmod 600`).

## O que o seed cria

Tudo pertence ao tenant demo; datas relativas à âncora fixa `2026-12-10` (rodar outro dia não duplica nada).

| Área | Conteúdo |
|---|---|
| Conta | 1 `Cliente`, 1 `Usuario` administrador (sem troca de senha pendente) |
| Cadastros | 1 empresa (`DEMO`), 2 setores, 9 áreas no mapa (pastos, reserva, curral), 3 estações, 2 curvas de ganho, 8 categorias de manejo |
| Rebanho | 8 entradas (saldo inicial e compras) e 16 manejos: pesagens, transferências, nascimentos, mortes, mudança de categoria e 1 abate — ~540 cabeças. O seed exige `GET /rebanho/verificacao` com `integro:true` |
| Estoque | unidades, 2 marcas, 3 categorias, 2 locais, 6 produtos, entradas (implantação e compra) e 2 saídas de consumo interno |
| Financeiro | perfil BR/BRL, naturezas, centros de custo e de resultado, 4 parceiros e 8 operações a pagar e a receber: pagas, parciais, vencidas, a vencer e 1 rascunho |

## Como rodar

```bash
# DRY-RUN (padrão): só leitura, imprime "criaria N / já existem M" por entidade. Nunca escreve.
npm run ops:seed-demo-revisor

# Cria o que faltar. Idempotente: repetir dá 0 criações.
npm run ops:seed-demo-revisor -- --executar
```

Flags: `--fase=conta|dados|tudo` (padrão `tudo`), `--executar`, `--api=URL` (env `MAIKE_API_URL`; padrão a API de
produção), `--credenciais=ARQUIVO` (env `DEMO_REVISOR_CREDENCIAIS`; padrão `~/.config/maike/demo-revisor.cred`),
`--emitir-sql=ARQUIVO`.

- **Fase conta** usa o Prisma (`DATABASE_URL` ou `MIGRATION_DATABASE_URL`), cria o `Cliente` e o `Usuario` se faltarem
  e **nunca altera** usuário nem senha existentes. Aborta se o login já for de conta ativa de outro cliente.
- **Fase dados** só usa a API HTTP, entrando como o revisor (o tenant vem do token).
- Se a senha ainda não existe no arquivo de credenciais, o `--executar` gera uma e grava (`chmod 600`).

### Local

```bash
export DATABASE_URL=postgres://...@127.0.0.1:<porta>/maike
npm run ops:seed-demo-revisor -- --executar --api=http://127.0.0.1:3333 --credenciais=/tmp/cred_demo.txt
```

### Produção

1. Rode o dry-run e confira o plano.
2. Se o banco de produção é alcançável: `npm run ops:seed-demo-revisor -- --executar --fase=conta` (com
   `MIGRATION_DATABASE_URL` no ambiente), depois `--executar --fase=dados` (API padrão).
3. Se o banco **não** é alcançável: `--fase=conta --emitir-sql=conta.sql` gera um SQL transacional
   (`INSERT ... WHERE NOT EXISTS`, `chmod 600`, contém o hash da senha). Aplique-o por um canal autorizado,
   **apague o arquivo** em seguida e rode `--executar --fase=dados`.
4. Entregue o arquivo de credenciais aos revisores pelo canal de cada loja e não o versione.

## Como apagar tudo

```bash
npm run ops:limpar-demo-revisor                 # DRY-RUN: conta linhas por tabela
npm run ops:limpar-demo-revisor -- --executar   # apaga, numa transação
npm run ops:limpar-demo-revisor -- --emitir-sql=limpeza.sql   # só grava o SQL, sem conectar
```

A limpeza acha o `Cliente` pelo código, **aborta se o nome não for `Fazenda Demonstração`**, descobre no catálogo todas
as tabelas com `cliente_id`, apaga as filhas antes das pais e só emite `DELETE ... WHERE cliente_id = <id demo>` e
`DELETE FROM "Cliente" WHERE id = ... AND codigo = ...`. Se o cliente não existe, termina sem fazer nada. Termina
mostrando 0 linhas restantes (senão, falha).

Para apagar, a conexão tem de ser a do **dono das tabelas** (a das migrations): o papel do servidor não apaga a trilha de
auditoria (D-PROD-703). Com ele, o script para antes de apagar qualquer linha.

## Riscos e cuidados

- A API de produção é o alvo padrão: **sempre** rode o dry-run antes e confira `--api`.
- O arquivo de credenciais e o SQL emitido são segredos: `chmod 600`, fora do repositório, descartados após o uso.
- A senha do revisor nunca é redefinida pelo seed; para trocá-la, use o fluxo normal de gestão de usuários.
- A limpeza apaga a organização inteira e é irreversível; qualquer dado que o revisor criar depois também some.
- O seed não altera schema nem migrations e não escreve fora do tenant demo.
- Entradas de estoque e operações financeiras não expõem o `operation_id` na listagem: a idempotência usa chave
  natural (data, motivo, itens, parceiro, valor) e, em último caso, o reenvio com o mesmo `operation_id` devolve o
  documento original.

## Testes

`node --test backend/tests/demoRevisorLib.test.mjs` — funções puras (uuid, datas, hectares, SQL de conta e de limpeza,
ordem de FK, coerência dos dados); não exige banco.
