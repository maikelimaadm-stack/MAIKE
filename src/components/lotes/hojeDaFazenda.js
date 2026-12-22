import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { listEmpresas } from "@/services/empresaService";
import { useDiaCivil } from "@/hooks/useDiaCivil";
import { hojeNoFuso } from "@/lib/diaCivil";
import { lerEmpresaSelecionadaIdArmazenada } from "@/lib/empresa/empresaSelecionada";
import { getOfflineTenant } from "@/lib/offline/offlineTenant";
import { t } from "@/lib/i18n";

/**
 * D-PROD-567 (item 1) — o "hoje" dos manejos do rebanho é o dia civil da FAZENDA (`Empresa.fuso_horario`), o mesmo
 * que o servidor usa para recusar data futura (`REBANHO_DATA_FUTURA`). Antes os formulários abriam com o dia do
 * aparelho: com o celular num fuso adiantado, perto da meia-noite o manejo nascia "amanhã" e era recusado.
 *
 * Mesmo resumo de empresas do Layout e da suplementação (`["empresas"]`). Sem fuso (ou enquanto ele não chega, ou
 * sem o cliente de consultas), o relógio do aparelho, como `useDiaCivil(null)`.
 */

/** @param {unknown} lista @param {string|null|undefined} empresaId @returns {string|null} */
export const fusoDaEmpresaNaLista = (lista, empresaId) => {
  if (!empresaId) return null;
  const empresa = (Array.isArray(lista) ? lista : []).find((e) => String(e?.id) === String(empresaId));
  return typeof empresa?.fuso_horario === "string" && empresa.fuso_horario ? empresa.fuso_horario : null;
};

/** D-PROD-647: a guardada, conferindo a organização da sessão (a de outra organização não vale). */
const empresaGuardada = () => lerEmpresaSelecionadaIdArmazenada(getOfflineTenant());

/**
 * "Hoje" da fazenda (AAAA-MM-DD) e o fuso dela (null = sem fuso: relógio do aparelho).
 * @param {string|null} [empresaIdInformado]  sem ele, a empresa selecionada guardada no aparelho
 * @returns {{ hoje: string, fuso: string|null }}
 */
export function useHojeDaFazenda(empresaIdInformado) {
  const empresaId = empresaIdInformado || empresaGuardada();
  const cliente = useContext(QueryClientContext) ?? null;
  const [fuso, setFuso] = useState(() => fusoDaEmpresaNaLista(cliente?.getQueryData(["empresas"]), empresaId));

  useEffect(() => {
    if (!cliente || !empresaId) return undefined;
    let vivo = true;
    cliente
      .fetchQuery({ queryKey: ["empresas"], queryFn: () => listEmpresas(), staleTime: 5 * 60 * 1000 })
      .then((lista) => { if (vivo) setFuso(fusoDaEmpresaNaLista(lista, empresaId)); })
      .catch(() => { /* sem a lista (ex.: sem internet): fica o que havia na memória, ou o relógio do aparelho */ });
    return () => { vivo = false; };
  }, [cliente, empresaId]);

  return { hoje: useDiaCivil(fuso), fuso };
}

/**
 * Confere a data do manejo antes de enviar: vazia ou depois de hoje da fazenda recusa com a frase do aviso.
 * @param {string} data AAAA-MM-DD
 * @param {string} hoje AAAA-MM-DD
 * @returns {string|null}
 */
export const conferirDataDoManejo = (data, hoje) => {
  if (!data) return t("livestock.informeAData", "Informe a data");
  if (hoje && String(data) > String(hoje)) return t("livestock.aDataNaoPodeSerDepoisDe", "A data não pode ser depois de hoje na fazenda");
  return null;
};

/**
 * A data de um manejo: abre em hoje da fazenda e devolve `hoje` para o limite (`max`) do campo. Como na
 * suplementação, o padrão da fazenda é aplicado UMA vez, quando o fuso chega; a data que a pessoa escolheu não é
 * trocada, nem muda sozinha na virada do dia com o formulário aberto.
 * @param {string|null} [empresaId]
 * @returns {{ data: string, setData: (v: string) => void, hoje: string }}
 */
export function useDataDoManejo(empresaId) {
  const { hoje, fuso } = useHojeDaFazenda(empresaId);
  const [data, setDataInterna] = useState(hoje);
  const editada = useRef(false);
  const padraoAplicado = useRef(false);

  useEffect(() => {
    if (!fuso || padraoAplicado.current) return;
    padraoAplicado.current = true;
    if (editada.current) return;
    setDataInterna(hojeNoFuso(fuso));
  }, [fuso]);

  const setData = useCallback((/** @type {string} */ v) => {
    editada.current = true;
    setDataInterna(v);
  }, []);

  return { data, setData, hoje };
}
