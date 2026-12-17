# Modelo Base1 nas atividades, no mapa e nas cores — relatório (D-PROD-594)

**Missão:** levar o modelo Base1 do celular (D-PROD-593) para o que ficou de fora. **Tipo:** visual. **Decisão:** D-PROD-594.

## O que entrou

- **Atividades** (celular): lançar atividade, telas de produto, máquina e pessoa, "Onde foi feita", nova atividade,
  lista das lançadas e detalhe da lançada, só com as peças do modelo.
- **Mapa** (celular): filtros, Visualização, "Tipo de mapa" de reserva, cor da linha, parâmetros do pasto,
  "Salvar e adicionar outro", Situação do capim e ações em lote nas áreas.
- **Cores gerais:** `ds-tokens.css` com os papéis de cor do modelo (claro e escuro); verde `#34C759` no lugar de
  `#40DE63` nas telas e nas cores de reserva.
- **Correções:** `textoDeLinha` ("Setor A" ficava "Setor a"), fundo do topo da folha com `.b1l-tela`, aviso duplo
  ao leitor de tela na falha de leitura das atividades.

## O que ficou de fora

- Funções novas de atividades que pedem servidor (diário, operador, máquinas por serviço): sem rota nem tabela.
- Mapa em si, botões flutuantes, legenda, insights e painéis de detalhe (desenho aprovado).
- Tela de entrada (login) com o verde e o degradê de antes.
- Texto sobre o verde continua escuro (escolha do dono).

## Conferência

- Testes novos: `atividadesModeloBase1.test.jsx`, `mapaFolhasModeloBase1.test.jsx`. Testes do desenho antigo e das
  cores antigas atualizados, nenhum apagado nem pulado.
- Na tela do aparelho e no app instalado do iPhone: não conferido aqui.
- Build novo do iOS: não precisa.
