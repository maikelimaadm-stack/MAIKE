/**
 * MAK Studio — o contrato do sistema em que o Studio roda (o "hospedeiro").
 *
 * O núcleo não conhece nenhum cadastro, tela ou lançamento: quem hospeda entrega um catálogo fechado. No MAIKE ele está
 * em `hospedeiro/maike.js`. Sem catálogo, o Studio funciona só com os próprios módulos.
 *
 * @typedef {{ nome: string, tela: string, porEmpresa: boolean, dados: Record<string, { nome: string, base: string }>, listas: Record<string, { nome: string, alvo: string }>, estado: 'funcional'|'preparado', extensivel?: boolean, nomes?: readonly string[] }} AlvoNativo
 * `extensivel`: aceita campos a mais (D-PROD-748); `nomes`: como o sistema já chama os campos dele, que um campo novo não repete
 * @typedef {{ nome: string, destino: string, operacao: string|null, modo: 'simulado'|'proposta', parametros: Record<string, { nome: string, base: string, obrigatorio?: boolean, alvo?: string }> }} IntegracaoDeclarada
 * @typedef {{ id: string, alvos: Readonly<Record<string, AlvoNativo>>, integracoes: Readonly<Record<string, IntegracaoDeclarada>>, telas: Readonly<Record<string, { nome: string, tela: string|null }>>, icones: readonly string[] }} CatalogoDoHospedeiro
 */

/** @type {CatalogoDoHospedeiro} */
export const CATALOGO_VAZIO = Object.freeze({ id: 'nenhum', alvos: {}, integracoes: {}, telas: {}, icones: [] });

/** Item próprio de um catálogo, sem herdar nada do protótipo. @template T @param {Readonly<Record<string, T>>|undefined} lista @param {unknown} id @returns {T|undefined} */
export const doCatalogo = (lista, id) => (typeof id === 'string' && lista && Object.hasOwn(lista, id) ? lista[id] : undefined);

/**
 * O que o aparelho oferece a um campo. `plataformas`: onde funciona hoje; `alternativa`: o que a pessoa faz quando não há.
 * @typedef {{ nome: string, estado: 'funcional'|'preparado', plataformas: readonly string[], permissao: string|null, alternativa: string }} Capacidade
 * @type {Readonly<Record<string, Capacidade>>}
 */
export const CAPACIDADES = Object.freeze({
  camera: { nome: 'Câmera', estado: 'funcional', plataformas: ['web', 'android', 'ios'], permissao: 'câmera', alternativa: 'escolher uma foto da galeria' },
  galeria: { nome: 'Galeria', estado: 'funcional', plataformas: ['web', 'android', 'ios'], permissao: null, alternativa: 'deixar sem foto, se não for obrigatória' },
  gps: { nome: 'GPS', estado: 'funcional', plataformas: ['web', 'android', 'ios'], permissao: 'localização', alternativa: 'deixar sem posição, se não for obrigatória' },
  assinatura: { nome: 'Assinatura manuscrita', estado: 'preparado', plataformas: [], permissao: null, alternativa: 'usar um campo de responsável' },
  codigo_qr: { nome: 'Leitura de QR Code', estado: 'preparado', plataformas: [], permissao: 'câmera', alternativa: 'digitar o código' },
  codigo_barras: { nome: 'Leitura de código de barras', estado: 'preparado', plataformas: [], permissao: 'câmera', alternativa: 'digitar o código' },
  audio: { nome: 'Gravação de áudio', estado: 'preparado', plataformas: [], permissao: 'microfone', alternativa: 'escrever nas observações' },
  documento: { nome: 'Seleção de documentos', estado: 'preparado', plataformas: [], permissao: null, alternativa: 'fotografar o documento' },
  compartilhar: { nome: 'Compartilhamento', estado: 'preparado', plataformas: [], permissao: null, alternativa: 'exportar a lista' },
  imprimir: { nome: 'Impressão', estado: 'preparado', plataformas: [], permissao: null, alternativa: 'exportar a lista' },
  bluetooth: { nome: 'Bluetooth', estado: 'preparado', plataformas: [], permissao: 'bluetooth', alternativa: 'digitar o valor' },
  gps_externo: { nome: 'Receptor GPS externo', estado: 'preparado', plataformas: [], permissao: 'bluetooth', alternativa: 'usar o GPS do aparelho' },
  sensores: { nome: 'Sensores', estado: 'preparado', plataformas: [], permissao: null, alternativa: 'digitar o valor' },
});

/** Categorias de módulo (só organizam a lista). */
export const CATEGORIAS = Object.freeze({
  operacao: 'Operação', estoque: 'Estoque', financeiro: 'Financeiro', maquinas: 'Máquinas', pessoas: 'Pessoas', seguranca: 'Segurança', outros: 'Outros',
});
