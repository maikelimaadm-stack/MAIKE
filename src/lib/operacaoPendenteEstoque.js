/**
 * D-PROD-671 (Estoque × Financeiro, etapa 05; J21) — a `operation_id` do "Novo movimento" do Estoque guardada no
 * aparelho (localStorage), como a Central de Lançamentos já faz com a dela: o envio sem resposta, depois de RECARREGAR a
 * tela, reaproveita a MESMA chave quando o conteúdo é o mesmo (impressão do corpo) — o servidor devolve o replay e não
 * lança duas vezes. Conteúdo diferente = chave nova. Sucesso limpa a pendência (o próximo lançamento igual é um fato
 * novo). Uma recusa do servidor não grava nada (a transação volta), então reenviar a mesma chave depois dela é seguro.
 * Sem localStorage (navegação privada, app sem armazenamento), a chave vale só na memória da tela, como antes.
 */

const PREFIXO = 'maike_estoque_pendente';

const armazenamentoPadrao = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

/** @param {string} tipo @param {string} empresaId @param {string} [alvo] */
const chave = (tipo, empresaId, alvo = 'novo') => `${PREFIXO}:${tipo}:${empresaId}:${alvo}`;

/**
 * Impressão curta do conteúdo (FNV-1a de 32 bits sobre o JSON, em hexadecimal, + o tamanho): guarda-se a impressão,
 * não o corpo (sem dados do lançamento no aparelho).
 * @param {unknown} conteudo
 */
export const impressaoDoConteudo = (conteudo) => {
  const texto = typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo);
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i += 1) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(16).padStart(8, '0')}-${texto.length}`;
};

/**
 * A `operation_id` do envio: a pendente (mesmo tipo, fazenda, alvo e conteúdo) ou uma nova, que fica guardada até o
 * sucesso.
 * @param {{ tipo: string, empresaId: string, alvo?: string, conteudo: unknown, gerar: () => string, storage?: Storage|null }} p
 * @returns {string}
 */
export const operacaoPersistente = (p) => {
  const storage = p.storage === undefined ? armazenamentoPadrao() : p.storage;
  const impressao = impressaoDoConteudo(p.conteudo);
  const k = chave(p.tipo, p.empresaId, p.alvo);
  try {
    const bruto = storage?.getItem(k);
    const dados = bruto ? JSON.parse(bruto) : null;
    if (dados && typeof dados.operation_id === 'string' && dados.impressao === impressao) return dados.operation_id;
  } catch {
    /* pendência ilegível: uma chave nova */
  }
  const operationId = p.gerar();
  try {
    storage?.setItem(k, JSON.stringify({ operation_id: operationId, impressao, em: new Date().toISOString() }));
  } catch {
    /* sem storage: a chave vale só nesta tentativa */
  }
  return operationId;
};

/**
 * Sucesso: a pendência sai (o próximo lançamento, mesmo igual, é um fato novo).
 * @param {{ tipo: string, empresaId: string, alvo?: string, storage?: Storage|null }} p
 */
export const limparOperacaoPersistente = (p) => {
  const storage = p.storage === undefined ? armazenamentoPadrao() : p.storage;
  try {
    storage?.removeItem(chave(p.tipo, p.empresaId, p.alvo));
  } catch {
    /* sem storage: nada guardado */
  }
};
