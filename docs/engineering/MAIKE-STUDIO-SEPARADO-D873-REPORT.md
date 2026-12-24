# MAK Studio: funciona sem o MAIKE? (D-PROD-873)

**Branch:** `claude/studio-prova-separada` · **Data:** 2026-12-24 · Só teste. Nada muda no servidor, nas telas nem no banco.

**Resposta:** a parte de dentro, sim (servidor, regras, banco e uso no celular). As telas, ainda não.

## O que passou

A história da Saída de madeira, num sistema de mentira e num banco só com as tabelas do Studio:

| Passo | O que se conferiu |
|---|---|
| Criar | O modelo pronto vira módulo e aplicativo, ganha um campo novo, é testado e publicado para todos |
| Usar | Cada pessoa recebe só o que a permissão dela deixa; quem não monta não cria módulo |
| Lançar com internet | 61,5 m³ a R$ 250,10 dão R$ 15.381,15; a placa vem do veículo; carga acima de 60 m³ avisa na hora; acima de R$ 10.000 espera aprovação, e quem lança não aprova |
| Lançar sem internet | Duas cargas, uma com foto, e uma mudança ficam no aparelho e sobem depois. A resposta se perde no meio e nada entra duas vezes |
| Automação | Avisa de cada carga acima de 60 m³, inclusive da que veio sem internet. Rodar de novo não repete |
| Relatório | Soma volume e valor por espécie e exporta em CSV |
| Quem não vê valores | O preço e o total não aparecem no registro, na lista, na soma, no histórico, nos avisos, no relatório, na visão guardada nem no celular. Exportar é recusado |
| Comentário e visão da lista | Guardam e abrem |

O teste também estraga a cópia de propósito, com um import do MAIKE dentro do Studio, e confere que a prova cai.

## O que ainda prende o Studio ao MAIKE

| Parte | O que é | Tamanho |
|---|---|---|
| Telas | São 208 arquivos (cerca de 19.700 linhas) sem fronteira: 187 chamam direto o aplicativo do MAIKE, e abrir o Studio traz junto 435 arquivos dele (visual, textos, menu, fila). Hoje não rodam separadas | Grande: várias PRs |
| Lógica do Studio dentro da porta | Ler os módulos como dados, a agenda das automações, avisos, propostas, relatórios guardados, importador: 18 arquivos, cerca de 2.200 linhas em `porta/`. Outro sistema teria de reescrever | Médio: três ou quatro PRs, sem mudar o que se vê |
| Fila e cópia do celular | O Studio diz o que enviar; quem guarda, ordena e tenta de novo é o motor do MAIKE | Médio |
| Entrada, pessoas e permissões | O Studio só pergunta quem é e o que pode, mas a entrada, o cadastro de pessoas e a tela de permissões são do MAIKE | Médio |
| Criar pela conversa do MAK IA | 7 arquivos, cerca de 1.450 linhas, dentro do assistente do MAIKE | Médio |
| Banco | As tabelas só se ligam a `Cliente` e `Empresa`. Três arquivos do Studio leem `Usuario` e `AuditLog` direto, sem passar pela porta, e a tabela das automações ainda aceita dois avisos antigos que são só do MAIKE | Pequeno: uma PR |
| Modelos prontos | Os 11 citam cadastros e ícones pelos códigos do MAIKE; outro sistema precisa oferecer os mesmos códigos | Pequeno |

Isto só existe com o MAIKE ao lado, e é assim mesmo: campos a mais nos cadastros dele (Produtos, Máquinas, Parceiros) e lançamento em Estoque, Manutenção e Financeiro. Sem eles, o Studio funciona e a integração fica só anotada.

## O que a prova não cobre

- Nenhuma tela: o celular da prova é a parte que decide e guarda, sem desenho.
- Painéis, indicadores, importador de planilhas, planilha XLSX e lançamento deixado pronto por automação.
- A criação pela conversa do MAK IA.

## Como rodar

```bash
npm run test:backend -- studioSeparado
```
