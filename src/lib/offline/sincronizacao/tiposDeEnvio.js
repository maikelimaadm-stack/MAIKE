/**
 * Nomes dos tipos de envio do motor de sincronização (D-PROD-295/296).
 *
 * Só constantes, sem dependências: quem só LÊ a fila (o saldo do depósito, a
 * lista do cocho) usa o nome sem carregar o módulo que envia. O nome é estável:
 * já pode haver item dele guardado em celular, então nunca muda.
 */

/** Leitura de cocho (a sobra, escore e estrutura). */
export const TIPO_LEITURA_COCHO = 'cocho.leitura';
/** Transferência entre locais de estoque (entrada/saída do depósito). */
export const TIPO_TRANSFERENCIA_DEPOSITO = 'deposito.transferencia';
/** Lançamento de suplementação no cocho (baixa do depósito + lançamento + fechamento do período anterior). */
export const TIPO_LANCAMENTO_COCHO = 'cocho.lancamento';
/** Cancelamento (estorno) de um lançamento do cocho que já está no servidor. */
export const TIPO_CANCELAMENTO_LANCAMENTO_COCHO = 'cocho.cancelamento';
/** Cancelamento (estorno) de uma transferência entre depósitos que já está no servidor. */
export const TIPO_CANCELAMENTO_TRANSFERENCIA = 'deposito.cancelamento-transferencia';
/** D-PROD-398: ação da tarefa (iniciar, pausar, retomar, concluir, reabrir, cancelar). */
export const TIPO_ACAO_TAREFA = 'tarefa.acao';
/** D-PROD-398: comentário da tarefa (texto, foto e/ou áudio). */
export const TIPO_COMENTARIO_TAREFA = 'tarefa.comentario';
/**
 * D-PROD-429: manejo do rebanho — transferência, baixa (morte, abate), manejo (nascimento, pesagem, mudança de
 * categoria) e identificador. Um tipo só, para os manejos saírem na ordem em que foram feitos (o comando vai no payload).
 */
export const TIPO_COMANDO_REBANHO = 'rebanho.comando';
/** D-PROD-691: lançamento no bebedouro (limpeza, inspeção, manutenção…). */
export const TIPO_LANCAMENTO_BEBEDOURO = 'bebedouro.lancamento';
/** D-PROD-691: atividade lançada (num pasto, em vários, sem áreas ou numa etapa do planejamento). */
export const TIPO_ATIVIDADE = 'atividade.lancamento';
/** D-PROD-691: registro do diário da máquina no serviço (o dia, deslocamento, insumos, abastecimento…). */
export const TIPO_DIARIO_MAQUINA = 'maquina.diario';
/** D-PROD-691: manutenção do bem, com ou sem peças do estoque (a preventiva também). */
export const TIPO_MANUTENCAO = 'maquina.manutencao';
/** D-PROD-691: abastecimento da tela Abastecimentos. */
export const TIPO_ABASTECIMENTO = 'maquina.abastecimento';
/** D-PROD-741: registro de qualquer módulo criado no MAK Studio (o módulo vai no payload). Igual a `TIPO_DE_ENVIO` do núcleo. */
export const TIPO_REGISTRO_STUDIO = 'studio.registro';
