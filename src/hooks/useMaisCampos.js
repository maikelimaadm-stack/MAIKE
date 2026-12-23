/**
 * D-PROD-749 — os campos que a pessoa criou no MAK Studio para um cadastro que o MAIKE já tem. Devolve `null` em `mais`
 * para quem não tem o Studio ligado ou não criou campo nenhum: a tela fica igual a antes.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useCelular } from '@/components/common/MobileSheet';
import { useDoStudio } from '@/hooks/useModulosCriados';

/** O motor do Studio só é baixado quando há campo criado; baixado uma vez, vale para todas as telas. @type {typeof import('@/components/makStudio/maisCampos')|null} */
let pecas = null;

/**
 * @param {string} alvo o código do cadastro no Studio (`produto`)
 * @returns {{ pronto: boolean, mais: import('@/components/makStudio/maisCampos').MaisCamposDoCadastro|null }} `pronto`: já se sabe se há campos; antes disso a tabela não monta, para não perder as colunas escolhidas
 */
export function useMaisCampos(alvo) {
  const { consulta: { data, isPending }, ligado } = useDoStudio({ escolher: useCallback((todos) => todos.find((d) => d.tipo === 'extensao' && d.documento.alvo === alvo) ?? null, [alvo]) });
  const extensao = ligado ? data ?? null : null;
  const [motor, setMotor] = useState(pecas);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    if (!extensao || motor) return undefined;
    let vivo = true;
    import('@/components/makStudio/maisCampos').then((m) => { pecas = m; if (vivo) setMotor(m); }, () => { if (vivo) setFalhou(true); });
    return () => { vivo = false; };
  }, [extensao, motor]);
  const mais = useMemo(() => (extensao && motor ? motor.prepararMaisCampos(extensao) : null), [extensao, motor]);
  return { pronto: !ligado || (!isPending && (!extensao || Boolean(motor) || falhou)), mais };
}

/** As colunas da tela com as dos campos criados no fim. @template {{ id: string }} C @param {C[]} colunas @param {{ colunas: any[] }|null} mais @returns {C[]} */
export const comMaisColunas = (colunas, mais) => (mais ? [...colunas, ...mais.colunas] : colunas);
/** O texto de uma coluna, da tela ou de um campo criado. @param {(item: any, id: string) => any} valor @param {{ temColuna: (id: string) => boolean, valor: (item: any, id: string) => string }|null} mais */
export const comMaisValores = (valor, mais) => (mais ? (/** @type {any} */ item, /** @type {string} */ id) => (mais.temColuna(id) ? mais.valor(item, id) : valor(item, id)) : valor);

/**
 * D-PROD-774 — o que a tela de um cadastro usa dos campos criados: as colunas com as deles no fim, o texto de cada uma e o `mais`.
 * @param {string} alvo @param {any[]} colunas as da tela, sempre a mesma lista @param {(item: any, id: string) => any} valor
 */
export function useCadastroComMaisCampos(alvo, colunas, valor) {
  const { pronto, mais } = useMaisCampos(alvo);
  return useMemo(() => ({ pronto, mais, colunas: comMaisColunas(colunas, mais), valor: comMaisValores(valor, mais) }), [pronto, mais, colunas, valor]);
}

/**
 * D-PROD-774 — a grade de um cadastro com as colunas criadas no fim. No celular, os valores abrem o detalhe da linha, porque
 * no fim ela corta antes deles. `chave`: campos publicados de novo remontam a grade, para as colunas novas aparecerem.
 * @param {{ colunas: any[], valor: (item: any, id: string) => any, celula: (item: any, id: string) => any, mais?: import('@/components/makStudio/maisCampos').MaisCamposDoCadastro|null }} grade
 */
export function useGradeComMaisCampos({ colunas, valor, celula, mais = null }) {
  const celular = useCelular();
  return useMemo(() => ({
    chave: mais ? `v${mais.extensao.versao}` : '',
    colunas: comMaisColunas(colunas, mais),
    valor: comMaisValores(valor, mais),
    celula: mais ? (/** @type {any} */ item, /** @type {string} */ id) => (mais.temColuna(id) ? mais.celula(item, id) || '–' : celula(item, id)) : celula,
    naLinha: celular && mais ? (/** @type {any} */ item) => mais.naLinha(item).join(' · ') : undefined,
  }), [colunas, valor, celula, mais, celular]);
}
