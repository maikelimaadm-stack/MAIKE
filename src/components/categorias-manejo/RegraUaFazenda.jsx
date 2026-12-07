import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { listEmpresas, configurarUnidadeAnimalEmpresa } from "@/services/empresaService";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import B1Select from "@/components/cadastro/base1/B1Select";
import {
  MODELOS_UA,
  MODELO_UA_PADRAO,
  PERCENTUAL_PV_PADRAO,
  PERCENTUAL_PV_MINIMO,
  PERCENTUAL_PV_MAXIMO,
  ROTULO_MODELO_UA,
  KG_POR_UA,
  KG_MS_POR_UA_DIA,
} from "@/domain/pastagem/unidadeAnimal";

/** Explicação curta de cada jeito de calcular a UA. */
const EXPLICACAO = Object.freeze({
  PESO: `1 UA = ${KG_POR_UA} kg de peso vivo. É o jeito mais usado e não precisa de mais nada.`,
  CATEGORIA:
    "Cada categoria vale a UA por cabeça da coluna \"UA/cab\". Categoria sem valor usa a sugestão pela idade e pelo sexo.",
  PERCENTUAL_PV: `O gado come esse % do peso vivo em matéria seca por dia. 1 UA = ${KG_MS_POR_UA_DIA} kg de MS por dia.`,
});

/** "2,5" → 2.5; vazio → null; inválido → NaN. */
const numeroDoTexto = (/** @type {string} */ texto) => {
  const limpo = String(texto ?? "").trim().replace(",", ".");
  if (limpo === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return Number.NaN;
  return Number(limpo);
};

const textoDoNumero = (/** @type {number|null|undefined} */ n) =>
  typeof n === "number" && Number.isFinite(n) ? String(n).replace(".", ",") : "";

/**
 * MAIKE-UA-FORRAGEM — escolha, para a fazenda inteira, de como a UA é calculada (por peso, por categoria ou por %
 * do peso vivo). Vale para o mapa, a lotação, o resumo do rebanho e os dias de pastejo.
 * @param {{ empresaId: string|null|undefined }} props
 */
export default function RegraUaFazenda({ empresaId }) {
  const queryClient = useQueryClient();
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas"],
    queryFn: () => listEmpresas(),
    enabled: Boolean(empresaId),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const empresa = useMemo(
    () => (Array.isArray(empresas) ? empresas : []).find((e) => String(e?.id) === String(empresaId)) ?? null,
    [empresas, empresaId],
  );
  const modeloSalvo = MODELOS_UA.includes(empresa?.ua_modelo) ? empresa.ua_modelo : MODELO_UA_PADRAO;
  const pctSalvo = typeof empresa?.ua_percentual_pv === "number" ? empresa.ua_percentual_pv : null;

  const [modelo, setModelo] = useState(modeloSalvo);
  const [pct, setPct] = useState(textoDoNumero(pctSalvo));
  useEffect(() => {
    setModelo(modeloSalvo);
    setPct(textoDoNumero(pctSalvo));
  }, [modeloSalvo, pctSalvo, empresaId]);

  const salvar = useMutation({
    mutationFn: (/** @type {{ ua_modelo: 'PESO'|'CATEGORIA'|'PERCENTUAL_PV', ua_percentual_pv: number|null }} */ dados) =>
      configurarUnidadeAnimalEmpresa(/** @type {string} */ (empresaId), dados),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["empresas"] });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("atualizar-mapa", { detail: { origem: "regra-ua" } }));
      }
      notifySuccess("Sucesso", "Cálculo da UA atualizado");
    },
    onError: (err) => notifyWarning("Atenção", getApiErrorMessage(err, "Não foi possível salvar o cálculo da UA.")),
  });

  if (!empresaId || !empresa) return null;

  const pctNumero = numeroDoTexto(pct);
  const pctInvalido =
    modelo === "PERCENTUAL_PV" &&
    pctNumero !== null &&
    (Number.isNaN(pctNumero) || pctNumero < PERCENTUAL_PV_MINIMO || pctNumero > PERCENTUAL_PV_MAXIMO);
  const pctParaSalvar = modelo === "PERCENTUAL_PV" ? (pctNumero ?? PERCENTUAL_PV_PADRAO) : pctSalvo;
  const mudou = modelo !== modeloSalvo || (modelo === "PERCENTUAL_PV" && pctParaSalvar !== pctSalvo);

  return (
    <div
      className="cadastro-b1 mg-card p-3 text-xs border border-slate-200 bg-white mb-2 flex flex-wrap items-end gap-3"
      data-testid="regra-ua-fazenda"
    >
      <div className="flex flex-col gap-1 min-w-[220px]">
        <span className="font-semibold text-slate-700">Cálculo da UA nesta fazenda</span>
        <B1Select
          className="b1-input"
          aria-label="Cálculo da UA nesta fazenda"
          data-testid="regra-ua-modelo"
          value={modelo}
          disabled={salvar.isPending}
          onChange={(e) => setModelo(e.target.value)}
        >
          {MODELOS_UA.map((m) => (
            <option key={m} value={m}>
              {ROTULO_MODELO_UA[m]}
            </option>
          ))}
        </B1Select>
      </div>
      {modelo === "PERCENTUAL_PV" ? (
        <label className="flex flex-col gap-1 w-[140px]">
          <span className="font-semibold text-slate-700">Consumo (% do PV)</span>
          <input
            className="b1-input"
            inputMode="decimal"
            data-testid="regra-ua-percentual"
            placeholder={textoDoNumero(PERCENTUAL_PV_PADRAO)}
            value={pct}
            disabled={salvar.isPending}
            onChange={(e) => setPct(e.target.value)}
          />
        </label>
      ) : null}
      <p className="flex-1 min-w-[200px] text-slate-600" data-testid="regra-ua-explicacao">
        {EXPLICACAO[/** @type {keyof typeof EXPLICACAO} */ (modelo)]}
        {pctInvalido ? (
          <span className="block text-amber-700">
            Informe de {textoDoNumero(PERCENTUAL_PV_MINIMO)} a {textoDoNumero(PERCENTUAL_PV_MAXIMO)}%.
          </span>
        ) : null}
      </p>
      {mudou ? (
        <button
          type="button"
          className="tb-btn tb-btn-green"
          data-testid="regra-ua-salvar"
          disabled={salvar.isPending || pctInvalido}
          onClick={() =>
            salvar.mutate({
              ua_modelo: /** @type {'PESO'|'CATEGORIA'|'PERCENTUAL_PV'} */ (modelo),
              ua_percentual_pv: pctParaSalvar,
            })
          }
        >
          {salvar.isPending ? "Salvando…" : "Salvar"}
        </button>
      ) : null}
    </div>
  );
}
