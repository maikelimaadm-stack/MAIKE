# Internacionalização, PR 2 — moedas, números, datas e medidas (D-PROD-711)

**Missão:** uma camada só de formato, na moeda e no formato da empresa aberta. Só configuração: sem migração e sem CSS.

## O que entrou

- Camada em `src/lib/regional`: `formato.js` (número, dinheiro, data, hora e campos), `calendario.js`, `medidas.js`, `fusos.js` e `paises.js`.
- `GET /empresas` com `formato_regional`, para todo usuário mostrar a moeda certa.
- 12 moedas e 13 países no catálogo: entram Bolívia, México, Canadá e Austrália.
- Campo de data, calendário e seletor do iPhone na ordem do país da empresa.
- Fuso da fazenda: 54 fusos de outros países depois dos 16 do Brasil.
- Na primeira configuração do perfil financeiro, o país sugere a moeda e o formato.
- Telas de estoque e de compra, inclusive a impressão do estoque atual, na moeda da empresa.
- Compra de gado e conta a pagar nas casas da moeda da empresa.
- Dias contados certo na mudança de horário e arroba única no MAK IA (30 kg de peso vivo).

## O que não muda

Empresa do Brasil em Real vê o mesmo de antes; o teste compara com a conta antiga. Nada muda em valor gravado, fila de envio, permissões ou visual.

## O que falta

- Mensagens do servidor e cartões do MAK IA, ainda em Real.
- Medidas nas telas (só a régua e as distâncias do mapa já seguem o país), relógio de 12/24 horas nas Configurações e tradução: PR 3.
- Conta em ponto flutuante na compra de gado, no cocho e nos processos: é cálculo de custo, da frente Estoque e Financeiro.
- Migrações, cada uma com liberação própria: documento do parceiro, placa por país e três colunas de custo com duas casas (`DiarioMaquina.custo`, `ManutencaoBem.valor_mao_de_obra` e `valor_terceiro`), que só importam para moeda de três casas.

## Plataformas

Site e Android recebem sem build. No iPhone, com build novo.

## Como desfazer

Reverter o commit.
