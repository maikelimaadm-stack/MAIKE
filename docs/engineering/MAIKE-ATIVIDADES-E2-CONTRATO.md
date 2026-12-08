# MAIKE-ATIVIDADES-E2 — Máquina e mão de obra no lançamento (contrato)

**Origem:** o proprietário liberou a fatia E2 ("Pode começar a fatia E2") e escolheu:

- **máquina:** a pessoa digita **só o horímetro final**. O inicial vem sozinho, da leitura que o bem já tem;
- **bens:** máquina ou veículo e, se quiser, o **implemento** puxado por ela;
- **mão de obra:** o parceiro com o papel **Funcionário**, em **horas ou diárias**;
- máquina e mão de obra entram **só no lançamento**. O modelo de processo continua só com os produtos (E1).

Sem custo nem carência na tela (fatia F), sem Mapa Geral nem modo sem internet (fatia G).

## 1. Dados (migration `20261215100000_atividades_maquina_mao_de_obra`, só EXPAND)

| Tabela | O que guarda | Ligações |
|---|---|---|
| `ApontamentoAtividadeMaquina` | a máquina de um apontamento: `ordem`, o bem, o implemento (opcional), o tipo e a unidade do medidor, a leitura inicial, a final, o uso (final − inicial), o custo de uso do cadastro naquele dia (`custo_unitario`, anulável) e `excluido_em` | apontamento, bem e implemento RESTRICT (bem pela fazenda: `cliente_id, empresa_id, id`) |
| `ApontamentoAtividadeMaoObra` | a mão de obra de um apontamento: `ordem`, o parceiro, `unidade` (`HORA` ou `DIARIA`), a quantidade, o custo do cadastro naquele dia (`custo_unitario`, anulável) e `excluido_em` | apontamento e parceiro RESTRICT |

- **Nada com custo é apagado:** as linhas nunca são apagadas de verdade. Trocar as linhas na edição marca as antigas com
  `excluido_em` e grava as novas; excluir o apontamento que tem qualquer linha (produto, máquina ou mão de obra) é lógico.
- **Custo guardado, conta depois:** o custo unitário do cadastro (o custo de uso do bem; o custo da hora ou da diária do
  funcionário) fica guardado na linha no dia do lançamento, para a fatia F somar sem depender de mudanças no cadastro.
  A E2 não mostra custo.
- **Banco (CHECK):** `leitura_final > leitura_inicial`, `uso = leitura_final − leitura_inicial`, quantidade > 0,
  `unidade` em `HORA | DIARIA`, custo ≥ 0 quando houver.

## 2. Máquina no lançamento

O corpo do lançamento ganha `maquinas: [{ bem_id, implemento_bem_id?, leitura_final (texto decimal), leitura_inicial?, confirmar_salto? }]`.

**Quem pode:** só a etapa cujo Tipo de atividade tem "pede máquina" (`maquina_nao_pedida`). No máximo 10 máquinas por
lançamento (`maquinas_demais`), e o mesmo bem uma vez só (`maquina_repetida`).

**O bem:**

- máquina ou veículo, ativo, da fazenda do processo (`maquina_inexistente`, `maquina_inativa`, `maquina_natureza`);
- com medidor contador (horímetro, hodômetro ou ciclos). O uso fica na unidade do medidor (h, km ou ciclos);
- o **implemento** é opcional: natureza Implemento, ativo, da mesma fazenda (`implemento_invalido`).

**A leitura inicial vem sozinha.** É a maior leitura do bem **até a data do lançamento**, olhando:

- a leitura do cadastro do bem (se a data dela não for depois);
- as leituras dos abastecimentos confirmados;
- as leituras finais das máquinas dos outros apontamentos em vigor.

Se o bem ainda não tem nenhuma leitura até aquela data, a pessoa digita a inicial também (`leitura_inicial` só é aceita
nesse caso; com leitura anterior ela é recusada: `leitura_inicial_automatica`).

**A leitura final:**

- texto decimal com até 4 casas, **maior** que a inicial (`leitura_final_invalida`);
- não pode passar da primeira leitura que vem **depois** da data do lançamento (abastecimento ou outra máquina):
  `leitura_passa_posterior`, com a leitura e a data dessa leitura posterior;
- **salto grande:** se o uso passa do "salto máximo do medidor" do tipo do bem, o pedido volta com `salto_grande` e o teto.
  A tela mostra o aviso e a pessoa confirma (`confirmar_salto: true`). Sem teto cadastrado, não há aviso.

**Série do medidor (Patrimônio):** a leitura final da máquina passa a fazer parte da série do bem, como os abastecimentos.
Isso vale para a leitura atual mostrada no bem, para o piso do ajuste da leitura no cadastro e para os vizinhos da leitura
de um abastecimento novo.

## 3. Mão de obra no lançamento

O corpo ganha `mao_de_obra: [{ parceiro_id, unidade: 'HORA' | 'DIARIA', quantidade (texto decimal) }]`.

- Só com "pede mão de obra" no Tipo de atividade (`mao_de_obra_nao_pedida`). No máximo 20 pessoas (`mao_de_obra_demais`),
  cada uma uma vez (`pessoa_repetida`).
- O parceiro: da fazenda do processo, ativo e com o papel Funcionário (`pessoa_inexistente`, `pessoa_inativa`,
  `pessoa_nao_funcionario`).
- Quantidade: texto decimal maior que zero, até 4 casas (`mao_de_obra_quantidade_invalida`). Diárias: até 31 por linha.
- A tela abre a unidade pelo tipo do funcionário: diarista em diárias, os outros em horas. A pessoa pode trocar.

## 4. Editar e excluir

**Editar:**

- **Sem `maquinas` no corpo:** as máquinas não mudam. Se a data mudar e houver máquina, a edição é recusada com
  `data_com_maquina` (como `data_com_produto`): exclua e lance de novo.
- **Com `maquinas`:** as linhas em vigor são marcadas como excluídas e as novas são gravadas, com a inicial calculada sem
  as antigas. **Só o último:** se o bem já tem leitura maior que a final de uma linha em vigor (um abastecimento ou outro
  lançamento depois), a troca é recusada com `APONTAMENTO_MAQUINA_LEITURA_POSTERIOR` (409). Nada é gravado.
- **Com `mao_de_obra`:** as linhas em vigor são marcadas como excluídas e as novas são gravadas. Sem a chave, não mudam.
- Com `maquinas` ou `mao_de_obra`, o pedido leva `operation_id` (repetível), como os produtos.

**Excluir o apontamento:**

- Sem nenhuma linha (nunca teve): apaga de verdade, como na fatia D.
- Com qualquer linha: exclusão lógica. As máquinas e a mão de obra ficam marcadas como excluídas.
- **Só o último** para as máquinas: com leitura maior depois no mesmo bem, a exclusão é recusada com
  `APONTAMENTO_MAQUINA_LEITURA_POSTERIOR` (409).

**Cadastros:**

- Um bem usado como máquina ou implemento num apontamento não pode ser excluído (`BEM_PATRIMONIAL_EM_USO`, vínculo `processos`).
- Um parceiro usado na mão de obra não pode ser excluído (`PARCEIRO_EM_USO`, vínculo `processos`).

## 5. Listas da tela (só com login)

- `GET /processos-area/opcoes/maquinas?empresa_id=…` — máquinas e veículos ativos da fazenda, com o medidor e a unidade.
- `GET /processos-area/opcoes/maquinas/:bemId/leitura?data=AAAA-MM-DD` — a leitura inicial que o lançamento usaria
  (`null` quando o bem não tem leitura até a data) e o teto do salto.
- `GET /processos-area/opcoes/implementos?empresa_id=…` — implementos ativos da fazenda.
- `GET /processos-area/opcoes/funcionarios?empresa_id=…` — parceiros ativos com o papel Funcionário, com o tipo
  (mensalista, diarista, terceirizado) para a tela escolher horas ou diárias.
- As listas respondem `{ itens, has_more, next_cursor }`, como as da E1. Quem usa Processos não precisa da permissão
  do Patrimônio nem de Parceiros para escolher.

## 6. Tela

- **Lançar:** quando o tipo pede máquina, a seção "Máquinas": máquina, implemento (opcional), "Horímetro inicial: 1.250,0 h"
  (só leitura) e o campo "Horímetro final". As horas aparecem ao lado (final − inicial). Sem leitura anterior, aparece
  também o campo da inicial. O aviso de salto grande pede confirmação.
- Quando o tipo pede mão de obra, a seção "Mão de obra": funcionário, quantidade e horas ou diárias.
- **Apontamentos:** a lista mostra as máquinas (com as horas) e as pessoas (com horas ou diárias).
- **Paridade (R14):** o mesmo no app, no site no computador e no site no celular.
