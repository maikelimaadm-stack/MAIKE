/**
 * D-PROD-646 — a empresa (fazenda) ativa guardada no aparelho, sem React. Única porta de leitura e escrita da chave
 * `empresa_selecionada_id`: a leitura confere a organização (tenant) que gravou a escolha, para que uma conta não
 * herde a fazenda de outra organização no mesmo aparelho. Ninguém lê a chave direto do `localStorage`
 * (`tests/smoke/contextoSeguroD646.test.js` trava).
 */

export const CHAVE_EMPRESA_SELECIONADA = 'empresa_selecionada_id';
export const CHAVE_EMPRESA_SELECIONADA_TENANT = 'empresa_selecionada_cliente_id';
/** Disparado pelo Layout quando `empresa_selecionada_id` muda (mesma aba). */
export const EVENTO_EMPRESA_SELECIONADA = 'maike:empresa-selecionada';

/**
 * @param {string|null|undefined} clienteIdAtual
 * @returns {string|null}
 */
/** Leitura tenant-aware (exportada para Layout e helpers síncronos). */
export const lerEmpresaSelecionadaIdArmazenada = (clienteIdAtual) => {
  if (typeof window === 'undefined') return null;
  try {
    const id = window.localStorage.getItem(CHAVE_EMPRESA_SELECIONADA);
    if (!id) return null;
    const tenantSalvo = window.localStorage.getItem(CHAVE_EMPRESA_SELECIONADA_TENANT);
    if (tenantSalvo && clienteIdAtual && tenantSalvo !== clienteIdAtual) {
      return null;
    }
    return id;
  } catch {
    return null;
  }
};

/** Remove seleção de empresa ao encerrar sessão (evita vazamento entre logins). */
export const limparEmpresaSelecionadaSessao = () => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CHAVE_EMPRESA_SELECIONADA);
    window.localStorage.removeItem(CHAVE_EMPRESA_SELECIONADA_TENANT);
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(EVENTO_EMPRESA_SELECIONADA));
};

/**
 * @param {string} empresaId
 * @param {string|null|undefined} clienteId
 */
export const persistirEmpresaSelecionada = (empresaId, clienteId) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CHAVE_EMPRESA_SELECIONADA, empresaId);
    if (clienteId) {
      window.localStorage.setItem(CHAVE_EMPRESA_SELECIONADA_TENANT, clienteId);
    } else {
      window.localStorage.removeItem(CHAVE_EMPRESA_SELECIONADA_TENANT);
    }
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(EVENTO_EMPRESA_SELECIONADA));
};

