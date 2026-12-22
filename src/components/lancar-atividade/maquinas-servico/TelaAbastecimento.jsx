import React from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import LancamentoAbastecimento from "@/components/patrimonio/LancamentoAbastecimento";
import { useLancamentoAbastecimento } from "@/hooks/useLancamentoAbastecimento";
import { rodapeDeGravar } from "./pecas";
import { t } from "@/lib/i18n";

/**
 * "Abastecimento" da máquina do serviço, no mapa (D-PROD-760): o MESMO formulário e a mesma gravação da tela
 * Abastecimentos, já com a máquina, a atividade, o setor e a área escolhidos.
 * @param {{ item: any, fazenda: string, sub: string, hoje: string, onGravado: () => void, onVoltar: () => void }} props
 *   `item`: a máquina do serviço; `onGravado`: gravado ou guardado no aparelho (quem usa relê o diário e volta)
 */
export default function TelaAbastecimento({ item, fazenda, sub, hoje, onGravado, onVoltar }) {
  const lancamento = useLancamentoAbastecimento({ empresaId: fazenda, hoje, maquinaServicoId: String(item.id), onGravado, onGuardado: onGravado });
  return (
    <CascaDetalhe
      titulo={t("common.abastecimento", "Abastecimento")}
      sub={sub}
      onVoltar={onVoltar}
      chaveTela={`abast-${item.id}`}
      anim="empurrar"
      rodape={rodapeDeGravar({ rotulo: t("machinery.lancar", "Lançar"), enviando: lancamento.gravando, onClick: lancamento.gravar })}
      data-testid="atividade-tela-abastecimento"
    >
      <div className="mk-atp mk-atp--form cadastro-b1">
        <LancamentoAbastecimento lancamento={lancamento} empresaId={fazenda} hoje={hoje} />
      </div>
    </CascaDetalhe>
  );
}
