/**
 * Regras puras do Lote Operacional e da preferência de visualização do rebanho (MAIKE-REBANHO-LOTES-01).
 *
 * Sem banco, sem Fastify: importável tanto pelo motor do ledger quanto pelo
 * módulo de empresas e pelos testes unitários.
 */

export const NOME_LOTE_MAX = 120;
export const SEM_LOTE_ROTULO = 'Sem lote';
const SEM_LOTE_RESERVADO = 'SEM LOTE';

export const VISUALIZACOES_REBANHO = Object.freeze(['por_lote', 'por_categoria', 'por_identificador']);
export const VISUALIZACAO_REBANHO_PADRAO = 'por_lote';

/** @param {string} texto */
const temCaractereInvalido = (texto) => {
  for (let i = 0; i < texto.length; i += 1) {
    const code = texto.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
    if (code >= 0xd800 && code <= 0xdbff) {
      const prox = i + 1 < texto.length ? texto.charCodeAt(i + 1) : 0;
      if (prox < 0xdc00 || prox > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
};

/**
 * Normaliza o nome de exibição do lote operacional:
 *  - remove espaços nas pontas e colapsa espaços internos múltiplos em um único espaço;
 *  - preserva caixa legível (ou maiúsculas conforme digitado pelo usuário);
 *  - devolve `nome` (exibição) e `nomeNormalizado` (chave única sem acento, caixa alta, espaços colapsados).
 *
 * Rejeita vazio, caracteres de controle/surrogates, comprimento > 120 e o rótulo reservado "SEM LOTE".
 *
 * @param {unknown} bruto
 * @returns {{ ok: boolean, nome: string|null, nomeNormalizado: string|null, motivo: string|null, mensagem: string|null }}
 */
export const validarENormalizarNomeLote = (bruto) => {
  if (typeof bruto !== 'string') {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'obrigatorio', mensagem: 'informe o nome do lote' };
  }
  if (temCaractereInvalido(bruto)) {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'caractere_invalido', mensagem: 'o nome do lote contém caracteres inválidos' };
  }
  const nome = bruto.replace(/\s+/g, ' ').trim();
  if (!nome) {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'vazio', mensagem: 'o nome do lote não pode ficar vazio' };
  }
  if (nome.length > NOME_LOTE_MAX) {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'muito_longo', mensagem: `o nome do lote deve ter no máximo ${NOME_LOTE_MAX} caracteres` };
  }
  const nomeNormalizado = nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  if (!nomeNormalizado) {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'vazio', mensagem: 'o nome do lote não pode ficar vazio' };
  }
  if (nomeNormalizado === SEM_LOTE_RESERVADO) {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'nome_reservado', mensagem: '"Sem lote" é reservado para animais sem lote operacional' };
  }
  return { ok: true, nome, nomeNormalizado, motivo: null, mensagem: null };
};

/**
 * Normaliza a preferência de apresentação do rebanho da fazenda (`Empresa.visualizacao_rebanho`).
 * @param {unknown} valor
 * @returns {'por_lote' | 'por_categoria' | 'por_identificador' | null}
 */
export const normalizarVisualizacaoRebanho = (valor) => {
  if (typeof valor !== 'string') return null;
  const limpo = valor.trim().toLowerCase();
  return VISUALIZACOES_REBANHO.includes(limpo)
    ? /** @type {'por_lote' | 'por_categoria' | 'por_identificador'} */ (limpo)
    : null;
};
