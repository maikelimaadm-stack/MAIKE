/**
 * MAK Studio — porta para o motor de fórmulas e de condições.
 *
 * O Studio NÃO tem motor próprio: ele usa o motor comum da plataforma (o mesmo das automações, dos indicadores e dos
 * relatórios), entregue por parâmetro. Fórmulas e condições são árvores JSON fechadas, com campos citados pelo id; nunca
 * texto executável.
 *
 * @typedef {Record<string, { tipo: string, base: string, casas?: number, grandeza?: string|null, linhas?: Record<string, { tipo: string, base: string, casas?: number, grandeza?: string|null }> }>} CamposDoMotor
 * @typedef {{ codigo: string, mensagem: string, caminho?: string }} ProblemaDoMotor
 * @typedef {{
 *   validarFormula: (arvore: any, contexto: { campos: CamposDoMotor }) => { ok: boolean, dependencias: string[], erros: ProblemaDoMotor[] },
 *   avaliarFormula: (arvore: any, valores: Record<string, any>) => { ok: boolean, valor: string|null, motivo?: string|null },
 *   validarCondicao: (arvore: any, contexto: { campos: CamposDoMotor }) => { ok: boolean, dependencias: string[], erros: ProblemaDoMotor[] },
 *   avaliarCondicao: (arvore: any, valores: Record<string, any>) => boolean,
 * }} MotorDeRegras
 */

/** Motivos de "sem valor" que não são erro: falta preencher um operando, ou a conta divide por zero. */
export const SEM_VALOR = Object.freeze(['VALOR_AUSENTE', 'DIVISAO_POR_ZERO']);

const FALTA = Object.freeze({ codigo: 'motor_indisponivel', mensagem: 'o motor de fórmulas e condições ainda não está ligado' });
const semMotor = () => ({ ok: false, dependencias: [], erros: [FALTA] });

/** Sem motor: definição com fórmula ou condição não passa na conferência, e nada é calculado em silêncio. @type {MotorDeRegras} */
export const MOTOR_AUSENTE = Object.freeze({
  validarFormula: semMotor,
  validarCondicao: semMotor,
  avaliarFormula: () => ({ ok: false, valor: null, motivo: 'MOTOR_INDISPONIVEL' }),
  avaliarCondicao: () => { throw new Error('MAK Studio: motor de condições não está ligado'); },
});
