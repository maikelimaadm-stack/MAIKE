/**
 * A porta do MAK Studio no aplicativo do MAIKE (D-PROD-741): liga o uso dos módulos, que não conhece rede, cópia nem
 * fila, ao que o MAIKE já tem. Para o Studio rodar separado, troca-se este arquivo.
 */
import { operacoesDoStudio, prepararStudioSemInternet } from '@/apis/mak-studio';
import { isApiError, getApiErrorMessage } from '@/apis/_core/ApiError';
import { idDaInstalacao } from '@/lib/app/idDaInstalacao';
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';
import { enviarOuGuardar, payloadCompletoNaFila, referenciaAoResultado, registrosDoAparelhoDoTipo } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { TIPO_REGISTRO_STUDIO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { criarUsoDoStudio } from '../../../compartilhado/makStudio/uso.js';

export const usoDoStudio = Object.freeze({
  ...criarUsoDoStudio({
    online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
    agora: () => new Date().toISOString(),
    novoId: novoIdDoAparelho,
    aparelho: idDaInstalacao,
    disponiveis: operacoesDoStudio.disponiveis,
    lista: operacoesDoStudio.lista,
    opcoes: operacoesDoStudio.opcoes,
    consultar: operacoesDoStudio.consultar,
    registro: operacoesDoStudio.registro,
    foto: operacoesDoStudio.foto,
    fila: async () => /** @type {any} */ (await registrosDoAparelhoDoTipo(TIPO_REGISTRO_STUDIO)),
    conteudoDaFila: payloadCompletoNaFila,
    referenciar: referenciaAoResultado,
    enviar: (tipo, envio, empresaId) => enviarOuGuardar(tipo, envio, { empresaId }),
    recusa: (erro) => {
      const motivo = isApiError(erro) ? /** @type {any} */ (erro).details?.motivo : null;
      return typeof motivo === 'string' ? { codigo: motivo, mensagem: /** @type {any} */ (erro).mensagemDaFila ?? getApiErrorMessage(erro), detalhes: /** @type {any} */ (erro).details } : null;
    },
  }),
  preparar: prepararStudioSemInternet,
});
