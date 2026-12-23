/**
 * D-PROD-749 — os campos que a pessoa criou no MAK Studio para um cadastro que o MAIKE já tem. Devolve `null` em `mais`
 * para quem não tem o Studio ligado ou não criou campo nenhum: a tela fica igual a antes.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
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
