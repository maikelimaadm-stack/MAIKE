/**
 * D-PROD-567 — o login que liga uma `Permissao` à conta (`Permissao.user_email = Usuario.login`).
 *
 * O login da conta é guardado aparado e em minúsculas (`usuarioService`, `authService`). A permissão gravava o texto
 * como veio: um espaço ou uma maiúscula deixava a linha órfã e a pessoa "sem acesso". Agora a entrada é normalizada
 * do mesmo jeito, e a consulta acha também as linhas antigas gravadas com outra caixa (sem migração: nada é
 * regravado no banco).
 *
 * @param {unknown} valor
 * @returns {unknown} o texto aparado e em minúsculas; qualquer outra coisa volta como veio (a validação decide)
 */
export const normalizarLoginDaPermissao = (valor) => (typeof valor === 'string' ? valor.trim().toLowerCase() : valor);
