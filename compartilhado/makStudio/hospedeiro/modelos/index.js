/**
 * Os modelos prontos do MAIKE. Modelo novo é um arquivo de dados aqui (ou mais um num dos que já juntam vários) e um nome
 * nesta lista. A conversa usa o primeiro cujas `palavras` aparecem no pedido.
 * @type {readonly import('../../modelos.js').Modelo[]}
 */
import { CONTROLE_DE_CHUVA, CONTROLE_DE_PRAGAS, OCORRENCIA, VISITA_TECNICA } from './campoESeguranca.js';
import { CHECKLIST_DE_MAQUINAS } from './checklistDeMaquinas.js';
import { DESCONTO_DE_FUNCIONARIOS } from './descontoDeFuncionarios.js';
import { COMPRA_DE_INSUMO, FOLGA_E_HORA_EXTRA, FRETE, ORDEM_DE_SERVICO } from './gestao.js';
import { ROMANEIO_DE_CARGA } from './romaneioDeCarga.js';
import { SAIDA_DE_MADEIRA } from './saidaDeMadeira.js';

export const MODELOS_DO_MAIKE = Object.freeze([
  SAIDA_DE_MADEIRA, CHECKLIST_DE_MAQUINAS, ROMANEIO_DE_CARGA, ORDEM_DE_SERVICO, FRETE, COMPRA_DE_INSUMO, VISITA_TECNICA, OCORRENCIA, CONTROLE_DE_PRAGAS, CONTROLE_DE_CHUVA, FOLGA_E_HORA_EXTRA, DESCONTO_DE_FUNCIONARIOS,
]);
