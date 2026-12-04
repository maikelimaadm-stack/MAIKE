/**
 * Campos da sobra no lançamento do cocho — D-PROD-437 (fatia 1).
 *
 * O lançamento passa a contar o que se fez com a sobra encontrada no cocho:
 *  - `sobra_medida_kg`            — o que se mediu no cocho antes de abastecer;
 *  - `sobra_descartada_kg`        — o que foi jogado fora, com o motivo (`sobra_motivo_descarte`);
 *  - `sobra_devolvida_estoque_kg` — o que voltou para o depósito;
 *  - `sobra_kg` (já existia)      — o que FICA no cocho: medida − descartada − devolvida.
 * E mais: `vazio_dias` (há quantos dias o cocho estava vazio, só com medida 0), `cocho_precisa`
 * (NADA | LIMPAR | CONSERTAR), `dias_ate_voltar` e `quantidade_sugerida_kg` (o que o app sugeriu).
 *
 * Todos opcionais: ausente ou null = registro antigo, que continua válido. Ficam em
 * `SuplementacaoEvento.dados` (JSON), sem migration.
 *
 * Erro: 400 `REQUEST_VALIDATION_FAILED` com `details { field, reason }`; nada é gravado.
 *
 * Módulo PURO (sem banco): usado pelo comando `lancamento-com-lotes` e pelo POST genérico
 * (criar / criarEmLote), e o teste do app confere a mesma lista.
 */
import { AppError } from '../../shared/errors/AppError.js';

export const MOTIVOS_DESCARTE = Object.freeze(['MOLHADO', 'EMPEDRADO', 'SUJO', 'MOFADO']);
export const COCHO_PRECISA = Object.freeze(['NADA', 'LIMPAR', 'CONSERTAR']);

/** Campos novos do lançamento (D-PROD-437). `sobra_kg` já existia e não entra na lista. */
export const CAMPOS_SOBRA_LANCAMENTO = Object.freeze([
  'sobra_medida_kg',
  'sobra_descartada_kg',
  'sobra_motivo_descarte',
  'sobra_devolvida_estoque_kg',
  'vazio_dias',
  'cocho_precisa',
  'dias_ate_voltar',
  'quantidade_sugerida_kg',
]);

/** Tolerância das somas em kg (as frações do app em ponto flutuante). */
const TOLERANCIA = 1e-6;

/** @param {string} field @param {string} reason @param {string} mensagem */
const invalido = (field, reason, mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details: { field, reason } });

/** @param {unknown} v */
const presente = (v) => v !== undefined && v !== null;

/** @param {Record<string, unknown>} e @param {string} campo */
const kgOpcional = (e, campo) => {
  const v = e[campo];
  if (!presente(v)) return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw invalido(campo, 'type', `${campo} deve ser número`);
  if (v < 0) throw invalido(campo, 'range', `${campo} não pode ser negativo`);
  return v;
};

/** @param {Record<string, unknown>} e @param {string} campo @param {number} min @param {number} max */
const inteiroOpcional = (e, campo, min, max) => {
  const v = e[campo];
  if (!presente(v)) return null;
  if (typeof v !== 'number' || !Number.isInteger(v)) throw invalido(campo, 'type', `${campo} deve ser número inteiro`);
  if (v < min || v > max) throw invalido(campo, 'range', `${campo} deve ficar entre ${min} e ${max}`);
  return v;
};

/** @param {Record<string, unknown>} e @param {string} campo @param {readonly string[]} lista */
const enumOpcional = (e, campo, lista) => {
  const v = e[campo];
  if (!presente(v)) return null;
  if (typeof v !== 'string' || !lista.includes(v)) throw invalido(campo, 'enum', `${campo} deve ser um de: ${lista.join(', ')}`);
  return v;
};

/**
 * Confere os campos da sobra e devolve uma CÓPIA do evento, com `sobra_kg` preenchido pela conta
 * (medida − descartada − devolvida) quando veio a medida e não veio `sobra_kg`. Sem nenhum campo
 * novo, a cópia é igual ao evento (registro antigo).
 * @template {Record<string, unknown>} T
 * @param {T} evento
 * @returns {T}
 */
export const normalizarSobraDoLancamento = (evento) => {
  if (!evento || typeof evento !== 'object' || Array.isArray(evento)) return evento;
  const e = /** @type {Record<string, unknown>} */ (evento);
  const medida = kgOpcional(e, 'sobra_medida_kg');
  const descartada = kgOpcional(e, 'sobra_descartada_kg');
  const devolvida = kgOpcional(e, 'sobra_devolvida_estoque_kg');
  kgOpcional(e, 'quantidade_sugerida_kg');
  const motivo = enumOpcional(e, 'sobra_motivo_descarte', MOTIVOS_DESCARTE);
  enumOpcional(e, 'cocho_precisa', COCHO_PRECISA);
  const vazio = inteiroOpcional(e, 'vazio_dias', 0, 366);
  inteiroOpcional(e, 'dias_ate_voltar', 1, 366);

  if (medida === null) {
    // O destino da sobra e os dias vazio só existem com a sobra medida.
    for (const [campo, valor] of /** @type {const} */ ([
      ['sobra_descartada_kg', descartada],
      ['sobra_devolvida_estoque_kg', devolvida],
      ['sobra_motivo_descarte', motivo],
      ['vazio_dias', vazio],
    ])) {
      if (valor !== null) throw invalido(campo, 'requer_sobra_medida', `${campo} exige sobra_medida_kg`);
    }
    return /** @type {T} */ ({ ...e });
  }

  const tirado = (descartada ?? 0) + (devolvida ?? 0);
  if (tirado > medida + TOLERANCIA) {
    throw invalido('sobra_medida_kg', 'excede_sobra_medida', 'descartada + devolvida passam da sobra medida');
  }
  if ((descartada ?? 0) > 0 && motivo === null) {
    throw invalido('sobra_motivo_descarte', 'required', 'informe o motivo do descarte da sobra');
  }
  if (vazio !== null && medida > 0) {
    throw invalido('vazio_dias', 'vazio_com_sobra', 'cocho com sobra não estava vazio');
  }

  // A mesma conta, na mesma ordem, que o app faz (resultado igual bit a bit); só o resíduo negativo do arredondamento
  // (dentro da tolerância) vira zero.
  const restoCalculado = medida - (descartada ?? 0) - (devolvida ?? 0);
  const resto = restoCalculado < 0 ? 0 : restoCalculado;
  if (presente(e.sobra_kg)) {
    const informado = e.sobra_kg;
    if (typeof informado !== 'number' || !Number.isFinite(informado) || Math.abs(informado - resto) > TOLERANCIA) {
      throw invalido('sobra_kg', 'sobra_inconsistente', 'sobra_kg deve ser a sobra medida menos a descartada e a devolvida');
    }
    return /** @type {T} */ ({ ...e });
  }
  return /** @type {T} */ (/** @type {unknown} */ ({ ...e, sobra_kg: resto }));
};
