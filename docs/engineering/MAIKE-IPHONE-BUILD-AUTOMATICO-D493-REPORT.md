# MAIKE-IPHONE-BUILD-AUTOMATICO — o build do iPhone começa sozinho (D-PROD-493)

**Data:** 2026-12-09 · **Decisão:** [D-PROD-493](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Telas:** não mudam · **Receita do build (`codemagic.yaml`):** só o comentário do cabeçalho

## Pedido

O proprietário: "você tem que fazer isso automático" e "o Codemagic tem que mandar para ele". Ele achava que
precisava digitar de novo as credenciais da App Store Connect.

Na pergunta sobre quando o build deve começar sozinho, ele escolheu "Todo merge na main".

## O que foi encontrado

- **O envio ao TestFlight já era automático.** O Codemagic guarda a chave da App Store Connect (grupo
  `app_store_credentials`) e envia cada build ao TestFlight; os testadores internos recebem sem mais nada. Nenhuma
  chave da Apple precisa ser digitada de novo.
- **Faltava o build começar sozinho.** `codemagic.yaml` não tinha gatilho: alguém iniciava cada build à mão.
- **"Todo merge" não cabe no tempo grátis.** Medido na `main`, 30 dias até 2026-12-09:

| Regra | Builds por mês | Minutos por mês | Tempo grátis (500 min) |
|---|---|---|---|
| Todo merge na `main` | 342 pedidos (322 completos, 20 cancelados no meio) | cerca de 2.300 | acaba em cerca de 1 semana; até o dia 1º não sai build nenhum, nem à mão |
| Só quando a parte nativa muda | 22 | cerca de 150 | cabe, com folga para uns 50 builds à mão |

  Um build leva de 5 a 7 minutos (os 13 builds feitos até hoje somam cerca de 50 minutos em dezembro).
- **Os outros 320 pushes são telas e servidor.** As telas chegam ao app instalado pela atualização automática, em
  minutos, sem build. Um build novo para elas só mudaria o número no TestFlight.
- **O gatilho do próprio Codemagic gasta tempo de Mac a cada push.** Pela documentação dele, com `when: changeset`
  o build é iniciado, baixa o código e só então para; e as mudanças são contadas desde o último build que deu
  certo. Com 342 pushes por mês, boa parte do tempo grátis iria embora sem compilar nada, e um build com defeito se
  repetiria a cada push.
- **Sem cobrança escondida.** Sem assinatura paga, quando o tempo grátis acaba o Codemagic recusa o pedido de build
  (resposta 402, "no subscription permitting builds and no free build time left").

## O que esta missão entrega

1. **Workflow `app-ios-testflight`** (`.github/workflows/app-ios-testflight.yml`): no push da `main` que mexe na
   parte nativa, pede ao Codemagic o workflow `ios-testflight` na `main`. Também roda à mão (Actions → Run workflow).
2. **Caminhos que pedem build:** `ios/**`, `capacitor.config.json`, `package.json`, `package-lock.json`,
   `app-version.json`, `codemagic.yaml` e `scripts/app/**`. São os que só chegam ao aparelho com build novo, e contêm
   o que a PR confere no `app-ios-compila`.
3. **Segredo `CODEMAGIC_API_TOKEN`** nos segredos do repositório. Sem ele o workflow só avisa e não pede nada.
4. **`codemagic.yaml` sem gatilho próprio**, com o motivo no cabeçalho; só `mac_mini_m2`.
5. **Documentos:** `APP-ANDROID-IOS.md` (seção "Build automático do iPhone"), o cabeçalho do `app-ios-compila`,
   `CURRENT-STATE.md` e a decisão.

## Arquivos

| Arquivo | O que muda |
|---|---|
| `.github/workflows/app-ios-testflight.yml` | novo: o pedido do build no push da `main` e à mão |
| `codemagic.yaml` | só o comentário do cabeçalho (como o build começa; por que não há gatilho ali) |
| `.github/workflows/app-ios-compila.yml` | só o comentário do cabeçalho |
| `tests/smoke/iphoneBuildAutomaticoD493.test.js` | novo: 6 casos |
| `docs/engineering/APP-ANDROID-IOS.md` | seção "Build automático do iPhone" |
| `docs/engineering/DECISIONS.md`, `CURRENT-STATE.md` | a decisão e o estado atual |

## Segurança e custo

- O token só existe nos segredos do repositório. O workflow não o escreve no log, não roda em PR (código não
  revisado não alcança o segredo) e não tem permissão no repositório (`permissions: {}`).
- O identificador do app no Codemagic fica no arquivo: sem o token ele não dá acesso a nada, e sem gatilho em
  `codemagic.yaml` um aviso externo forjado não inicia build.
- O pedido não escolhe máquina: vale a de `codemagic.yaml`, `mac_mini_m2`.
- Quando o tempo grátis acaba, o workflow fica vermelho com o aviso e nada é cobrado.

## Conferência

| O quê | Como | Resultado |
|---|---|---|
| Regras do workflow e da receita | `tests/smoke/iphoneBuildAutomaticoD493.test.js` | 6 de 6 |
| Projeto inteiro | `npm run verify:all` | ver a PR |
| Endereço, cabeçalho e corpo do pedido | os mesmos da chamada que iniciou o build 1.0 (18) | aceitos (resposta 202) |
| Recusa sem tempo grátis | contrato publicado da API (resposta 402) | lido; não dá para provocar sem gastar o tempo |
| O pedido saindo do GitHub | só depois do merge, com o segredo colocado | pendente |

## Limites

- O pedido não pode ser testado antes do merge: o segredo só existe no repositório. A prova é o primeiro push na
  `main` que mexe na parte nativa. Esta PR mexe em `codemagic.yaml`; com o segredo já colocado, o próprio merge pede
  o primeiro build.
- O GitHub olha no máximo 300 arquivos alterados por push para decidir; num push maior, o build pode não ser
  pedido. O build à mão resolve.
- Dois merges nativos seguidos pedem dois builds; o segundo espera o primeiro.
- Mudança em `package.json` ou `package-lock.json` pede build mesmo quando só mexe em biblioteca das telas: não dá
  para separar com segurança, e o custo é de um build.

## O que o proprietário faz, uma vez

Colocar o token da API do Codemagic nos segredos do repositório, com o nome `CODEMAGIC_API_TOKEN` (Settings →
Secrets and variables → Actions → New repository secret). Enquanto isso não for feito, nada muda: o build continua
saindo quando alguém pede.
