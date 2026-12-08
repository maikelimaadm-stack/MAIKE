import React from "react";
import { listarPastosEmCarencia } from "@/services/tarefaCadastroService";
import { formatarDia } from "@/lib/diaCivil";

/**
 * ATIVIDADES-F2 — a faixa "Em carência até DD/MM/AAAA" no alto do pasto, quando um processo aplicou nele algo com
 * carência (tipo de atividade ou produto) e o prazo ainda não acabou. Lê a lista dos pastos em carência da fazenda;
 * sem a lista (ex.: sem internet), não mostra nada.
 * @param {{ areaId: string|null, empresaId: string|null }} props
 */
export default function AvisoCarenciaPasto({ areaId, empresaId }) {
  const [ate, setAte] = React.useState(/** @type {string|null} */ (null));
  React.useEffect(() => {
    let vivo = true;
    setAte(null);
    if (!areaId || !empresaId) return undefined;
    Promise.resolve()
      .then(() => listarPastosEmCarencia(String(empresaId)))
      .then((lista) => {
        const item = (Array.isArray(lista) ? lista : []).find((c) => String(c?.area_id) === String(areaId));
        if (vivo) setAte(item?.ate ?? null);
      })
      .catch(() => { /* só informa: sem a lista, sem faixa */ });
    return () => { vivo = false; };
  }, [areaId, empresaId]);
  if (!ate) return null;
  return (
    <div
      className="mx-3 mt-2 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[12px] text-amber-800"
      role="status"
      data-testid="pasto-em-carencia"
    >
      Em carência até {formatarDia(ate)}
    </div>
  );
}
