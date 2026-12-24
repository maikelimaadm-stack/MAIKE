/**
 * A porta do MAK Studio no aplicativo do MAIKE (D-PROD-741): liga o uso dos módulos, que não conhece rede, cópia nem
 * fila, ao que o MAIKE já tem. Para o Studio rodar separado, troca-se este arquivo.
 */
import { operacoesDoStudio, prepararStudioSemInternet } from '@/apis/mak-studio';
import { isApiError, getApiErrorMessage } from '@/apis/_core/ApiError';
import { idDaInstalacao } from '@/lib/app/idDaInstalacao';
import { tipoDeRede } from '@/lib/app/tipoDeRede';
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';
import { alterarNaFila, descartarDaFila, enviarOuGuardar, payloadCompletoNaFila, referenciaAoResultado, registrosDoAparelhoDoTipo, sincronizar } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { pedidoDaPessoa } from '@/lib/offline/sincronizacao/pedidosDaPessoa';
import { TIPO_REGISTRO_STUDIO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { criarUsoDoStudio } from '../../../compartilhado/makStudio/uso.js';

const comInternet = () => typeof navigator === 'undefined' || navigator.onLine !== false;

export const usoDoStudio = Object.freeze({
  ...criarUsoDoStudio({
    online: comInternet,
    rede: tipoDeRede,
    pedido: pedidoDaPessoa,
    agora: () => new Date().toISOString(),
    novoId: novoIdDoAparelho,
    aparelho: idDaInstalacao,
    disponiveis: operacoesDoStudio.disponiveis,
    lista: operacoesDoStudio.lista,
    listaLidaEm: operacoesDoStudio.listaLidaEm,
    opcoes: operacoesDoStudio.opcoes,
    consultar: operacoesDoStudio.consultar,
    registro: operacoesDoStudio.registro,
    foto: operacoesDoStudio.foto,
    baixar: operacoesDoStudio.baixar,
    fila: async () => /** @type {any} */ (await registrosDoAparelhoDoTipo(TIPO_REGISTRO_STUDIO)),
    conteudoDaFila: payloadCompletoNaFila,
    referenciar: referenciaAoResultado,
    enviar: (tipo, envio, empresaId, operationId) => enviarOuGuardar(tipo, envio, { empresaId, operationId }),
    corrigir: async (operationId, envio, juntando) => {
      if (!(await alterarNaFila(operationId, envio, { juntando }))) return null;
      if (comInternet()) await sincronizar();
      const item = (await registrosDoAparelhoDoTipo(TIPO_REGISTRO_STUDIO)).find((i) => i.operationId === operationId);
      if (item?.estado === 'enviado') return { estado: 'enviado', resultado: item.resultado };
      const erro = item?.estado === 'atencao' ? /** @type {any} */ (item.ultimo_erro) : null;
      return erro ? { estado: 'recusado', recusa: { codigo: String(erro.codigo ?? 'recusado'), mensagem: String(erro.mensagem ?? '') } } : { estado: 'aguardando' };
    },
    descartar: (operationId, juntando) => descartarDaFila(operationId, { juntando }),
    recusa: (erro) => {
      const motivo = isApiError(erro) ? /** @type {any} */ (erro).details?.motivo : null;
      return typeof motivo === 'string' ? { codigo: motivo, mensagem: /** @type {any} */ (erro).mensagemDaFila ?? getApiErrorMessage(erro), detalhes: /** @type {any} */ (erro).details } : null;
    },
  }),
  preparar: prepararStudioSemInternet,
});
