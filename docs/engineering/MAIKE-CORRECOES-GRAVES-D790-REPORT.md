# Correção dos erros graves achados na revisão do sistema (D-PROD-790 a 795)

**Data:** 2026-12-23 · **Branch:** `claude/correcoes-graves` · **Sem migração, sem mudar o desenho das telas**

## De onde veio

O proprietário pediu a procura de erros em cada parte do sistema, com correção e teste. O levantamento leu e testou sete partes (o MAK Studio e a conversa do MAK IA ficaram com as frentes deles) e achou 132 itens, 19 graves. Esta entrega corrige 18 dos 19 e os vizinhos que moram no mesmo código. Falta a contagem com sobra de produto com lote, que ganha um campo na tela e vai à parte, com fotos.

## O que mudou para quem usa

| Parte | Antes | Agora |
|---|---|---|
| Números | "1.250" gravava 1,25 em compra de gado, cocho, atividades, manutenção, setores e conversão | vale 1250 em todo campo |
| Saída de estoque | editar trocava o lote pelo mais antigo | mantém o lote e o custo |
| Transferência | não editava quando levava todo o saldo; perdia observação e unidade | edita e reabre como foi lançada |
| Cocho | lançamento recusado deixava o estoque baixado | nada baixa; o que já ficou solto volta ao excluir |
| Cocho | consumo e custo por cabeça erravam quando parte do gado saía | conta só os dias de quem estava |
| Rebanho sem internet | duas categorias da mesma faixa se misturavam | cada uma é um grupo |
| Atividades | Concluir e Adicionar máquina falhavam na etapa planejada; serviço e máquina sumiam da tela | funcionam e continuam à vista |
| Custo da atividade | sem os insumos e o combustível do diário | com eles, uma vez só |
| Sinal fraco | uma resposta parada travava a sincronização; salvar de novo duplicava o cadastro | desiste e tenta depois; não duplica |
| Foto de tarefa | ia para a outra conta do mesmo celular | é só da conta que tirou |
| Permissões | as setas gravavam na pessoa anterior; login com `_` se confundia com outro | cada um com o seu |
| Mapa | cocho renomeado pela metade podia nascer duas vezes | acha o mesmo cocho |

## Números que mudam sozinhos

- Atividades antigas com diário de máquina passam a mostrar um custo maior: o gasto existia e não aparecia.
- Serviços com diário que nunca foram concluídos voltam a "Em andamento".
- Períodos de cocho já fechados não são refeitos.

## Compatibilidade

O servidor aceita o corpo do app antigo em todas as rotas tocadas, e as filas já guardadas no aparelho sobem no formato antigo. No iPhone e no Android a parte da tela chega no próximo build; o que é do servidor vale já.

## Testes

Cada item tem teste que falhava antes: `estoqueEdicaoMantemLote`, `cochoBaixaJuntoDoLancamento`, `cochoConsumoPorAnimalDia`, `servicoDeMaquinasCustoEHistorico`, `idDoAparelhoPlanoCategoriaIcone` e `loginComCuringa` contra PostgreSQL; nas telas, `servicoDoPastoIdentidade`, `categoriasDeManejoNoAparelho`, `consumoPorAnimalDiaCocho`, `numeroDigitadoMilhar`, `prazoCobreCorpoDaResposta`, `salvarDeNovoSemDuplicar`, `cadastroNaListaDepoisDeSubir`, `guardadoAtrasDeRecusado`, `edicaoEnviadaSemMarcaDeEspera`, `fotoDeTarefaDaContaDona`, `permissoesSetasTrocamAFicha` e casos novos em `g2FormularioPontoLigacoes` e `ligacaoPontoLugarOcupado`.

Não conferido: navegador e aparelho de verdade.
