/**
 * Descoberta do sistema (D-PROD-603) — regras de classificação, PURAS.
 *
 * As poucas anotações que o código ainda não diz sozinho moram aqui, num lugar só:
 *  - `DOMINIOS`: a pasta do módulo (`backend/src/modules/<pasta>`) → domínio do relatório. Pasta nova sem linha
 *    aqui não reprova nada: vira o próprio nome e aparece como lacuna "domínio não anotado".
 *  - `REGRAS_DE_CLASSE`: a classe da rota (interna, técnica, pública, administrativa ou de negócio), na ordem.
 *    Rota sem regra: de negócio se autenticada; pública e INCERTA se não.
 *
 * Este arquivo não importa nada do app: os testes de gate o usam sem banco e sem cliente do Prisma.
 */

/** As classes de rota do relatório. Só `negocio` conta como lacuna da IA. */
export const CLASSES = Object.freeze(['negocio', 'interna', 'tecnica', 'publica', 'administrativa']);

/** Pasta do módulo → domínio. */
export const DOMINIOS = Object.freeze({
  setores: 'mapa',
  areas: 'mapa',
  mapGeography: 'mapa',
  pontosSuplementacao: 'mapa',
  bebedouros: 'mapa',
  bebedourosHistorico: 'mapa',
  bebedourosSanidade: 'mapa',
  bebedourosAlertas: 'mapa',
  leiturasCocho: 'mapa',
  medicoesForragem: 'mapa',
  movimentacoesMapa: 'mapa',
  culturas: 'mapa',
  estacoes: 'mapa',
  lotes: 'rebanho',
  categoriasManejo: 'rebanho',
  rebanhoLedger: 'rebanho',
  movimentacoesPecuaria: 'rebanho',
  manejosTecnicoRebanho: 'rebanho',
  aplicacoesMedicamento: 'rebanho',
  eventosSanitarios: 'rebanho',
  suplementacaoEventos: 'rebanho',
  suplementacaoLotes: 'rebanho',
  curvasGanho: 'rebanho',
  formulacoes: 'rebanho',
  gruposAtividade: 'atividades',
  tiposTarefa: 'atividades',
  tiposAtividade: 'atividades',
  modelosProcesso: 'atividades',
  processosArea: 'atividades',
  lancamentosTarefa: 'atividades',
  produtos: 'estoque',
  categorias: 'estoque',
  marcas: 'estoque',
  unidadesMedida: 'estoque',
  locaisEstoque: 'estoque',
  estoqueLotesNota: 'estoque',
  movimentacoesEstoque: 'estoque',
  estoqueFisico: 'estoque',
  estoqueConsulta: 'estoque',
  estoqueRecalculo: 'estoque',
  estoqueEntradas: 'estoque',
  estoqueSaidas: 'estoque',
  estoqueAjustes: 'estoque',
  financeiro: 'financeiro',
  gestao: 'financeiro',
  fornecedores: 'financeiro',
  patrimonio: 'patrimonio',
  auth: 'conta_acesso',
  conta: 'conta_acesso',
  usuarios: 'conta_acesso',
  permissoes: 'conta_acesso',
  empresas: 'conta_acesso',
  assistente: 'mak_ia',
  automacoes: 'mak_ia',
  conhecimento: 'mak_ia',
  etiquetas: 'mak_ia',
  registrosAnexo: 'anexos',
  health: 'tecnico',
  diagnosticoIntegridade: 'tecnico',
  idGlobal: 'tecnico',
  arquivos: 'tecnico',
  referencias: 'tecnico',
  catalogoGlobal: 'catalogo_global',
  adminMaike: 'admin_produto',
});

/**
 * Regras de classe, na ordem (a primeira que casar vale). `motivo` vai para o relatório.
 * @type {ReadonlyArray<{ classe: string, motivo: string, casa: (r: { metodo: string, url: string, autenticada: boolean }) => boolean }>}
 */
export const REGRAS_DE_CLASSE = Object.freeze([
  { classe: 'tecnica', motivo: 'saúde do serviço', casa: (r) => r.url === '/health' || r.url.startsWith('/health/') },
  { classe: 'administrativa', motivo: 'agendador das automações (chave própria, sem sessão)', casa: (r) => r.url === '/automacoes/rodar' },
  { classe: 'administrativa', motivo: 'administração do produto', casa: (r) => r.url === '/admin-maike' || r.url.startsWith('/admin-maike/') },
  { classe: 'administrativa', motivo: 'administração do catálogo global', casa: (r) => r.url.startsWith('/catalogo-global/admin') },
  { classe: 'publica', motivo: 'entrada (sem sessão)', casa: (r) => r.url.startsWith('/auth/') && !r.autenticada },
  { classe: 'tecnica', motivo: 'sessão e senha', casa: (r) => r.url.startsWith('/auth/') },
  { classe: 'interna', motivo: 'conduto do próprio chat (a IA não chama a si mesma)', casa: (r) => r.url === '/assistente' || r.url.startsWith('/assistente/') },
  { classe: 'tecnica', motivo: 'número global do lançamento', casa: (r) => r.url.startsWith('/registros-globais') },
  { classe: 'tecnica', motivo: 'diagnóstico de integridade dos dados (só administrador)', casa: (r) => r.url.startsWith('/diagnostico/integridade') },
  { classe: 'tecnica', motivo: 'envio de arquivo', casa: (r) => r.url.startsWith('/arquivos') },
  { classe: 'tecnica', motivo: 'conferência de vínculos antes de excluir', casa: (r) => r.url.startsWith('/referencias') },
  { classe: 'tecnica', motivo: 'lista de escolha de formulário', casa: (r) => /^\/[^/]+-opcoes(\/|$)/.test(r.url) },
]);

/**
 * Classe da rota. Pura.
 * @param {{ metodo: string, url: string, autenticada: boolean }} rota
 * @returns {{ classe: string, motivo: string, incerta: boolean }}
 */
export const classificarRota = (rota) => {
  const regra = REGRAS_DE_CLASSE.find((r) => r.casa(rota));
  if (regra) return { classe: regra.classe, motivo: regra.motivo, incerta: false };
  if (rota.autenticada) return { classe: 'negocio', motivo: 'rota autenticada do produto', incerta: false };
  return { classe: 'publica', motivo: 'rota sem sessão e sem regra de classe', incerta: true };
};

/** @param {string|null|undefined} pasta */
export const dominioDaPasta = (pasta) => {
  if (!pasta) return { dominio: 'sem_origem', anotado: false };
  const d = /** @type {Record<string, string>} */ (DOMINIOS)[pasta];
  return d ? { dominio: d, anotado: true } : { dominio: pasta, anotado: false };
};

const PREVIA = /(^|[/-])previa([/-]|$)/;

/**
 * Efeito pela forma da rota, quando o catálogo não declara: GET lê; POST com "previa" no caminho é prévia
 * (sem gravação, INFERIDO); o resto grava.
 * @param {string} metodo @param {string} url
 * @returns {{ efeito: 'leitura'|'previa'|'escrita', inferido: boolean }}
 */
export const efeitoDaForma = (metodo, url) => {
  if (metodo === 'GET') return { efeito: 'leitura', inferido: false };
  if (PREVIA.test(url)) return { efeito: 'previa', inferido: true };
  return { efeito: 'escrita', inferido: false };
};

/** Tipo do catálogo → efeito. */
export const efeitoDoTipoCatalogo = (tipo) => (tipo === 'leitura' ? 'leitura' : tipo === 'previa' ? 'previa' : 'escrita');
