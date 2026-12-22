/** Superfície pública do Assistente só de leitura (D-PROD-230). */

export { perguntarAoAssistente, perguntarAoAssistenteAoVivo, confirmarLancamentoDoAssistente, cancelarLancamentoDoAssistente, listarAvisosDoAssistente, vozNaturalDoAssistente, carregarConversaDoAssistente, novaConversaDoAssistente, estadoConversaAoVivo, abrirConversaAoVivo, encerrarConversaAoVivo, estadoDosDocumentos, enviarDocumentoAoAssistente, lerDocumentosNoAssistente, removerDocumentoDoAssistente } from './assistenteNativePort.js';
