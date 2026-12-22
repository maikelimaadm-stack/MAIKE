/**
 * D-PROD-429 — no Histórico de Movimentação, os manejos do rebanho (transferência, baixa, manejo) que ainda estão
 * só neste aparelho. Antes eles ficavam na fila sem aparecer no histórico: a pessoa não via nem conseguia excluir.
 * Mostra a situação (aguardando envio, enviado sem resposta, precisa de atenção com o motivo) e oferece
 * "Enviar agora" e "Excluir" (com a mesma regra da tela Sincronização: o mais recente sai primeiro).
 */
import React from "react";
import { Button } from "@/components/ui/button";
import { registrosDoAparelhoDoTipo } from "@/lib/offline/sincronizacao/motorDeSincronizacao";
import { TIPO_COMANDO_REBANHO } from "@/lib/offline/sincronizacao/tiposDeEnvio";
import {
  dependentesDoRegistro,
  descartarRegistroNaoEnviado,
  eventosDaFilaDeEnvio,
  lerFilaDeEnvio,
  tentarEnviarDeNovo,
} from "@/services/sincronizacaoService";
import { pastosDoComando } from "@/services/manejoRebanhoService";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifyError } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

/**
 * O registro toca este pasto ou estes lotes? Regra pura (testada).
 * @param {any} payload @param {{ areaId?: string|null, lotesIds?: string[] }} foco
 */
export const registroDoFoco = (payload, { areaId = null, lotesIds = [] } = {}) => {
  if (areaId && pastosDoComando(payload).includes(String(areaId))) return true;
  if (!lotesIds.length) return !areaId;
  const texto = JSON.stringify(payload?.corpo ?? {});
  return lotesIds.some((id) => id && texto.includes(`"${id}"`));
};

/** @param {{ estado: string }} item */
export const situacaoDoRegistro = (item) =>
  item.estado === "atencao" ? t("activities.precisaDeAtencao", "Precisa de atenção") : item.estado === "confirmando" ? t("livestock.enviadoEsperandoResposta", "Enviado, esperando resposta") : t("livestock.aguardandoEnvio", "Aguardando envio");

export default function MovimentacoesNoAparelho({ areaId = null, lotesIds = [] }) {
  const [itens, setItens] = React.useState(/** @type {any[]} */ ([]));
  const [ocupado, setOcupado] = React.useState(false);
  const chaveLotes = lotesIds.join("|");

  const ler = React.useCallback(async () => {
    try {
      const [registros, fila] = await Promise.all([registrosDoAparelhoDoTipo(TIPO_COMANDO_REBANHO), lerFilaDeEnvio()]);
      const daFila = new Map(fila.itens.map((i) => [String(i.id), i]));
      const ids = chaveLotes ? chaveLotes.split("|") : [];
      setItens(
        registros
          .filter((r) => r.estado !== "enviado" && daFila.has(String(r.operationId)))
          .filter((r) => registroDoFoco(r.payload, { areaId, lotesIds: ids }))
          .map((r) => daFila.get(String(r.operationId)))
      );
    } catch {
      setItens([]);
    }
  }, [areaId, chaveLotes]);

  React.useEffect(() => {
    void ler();
    const eventos = eventosDaFilaDeEnvio();
    const aoMudar = () => void ler();
    eventos.forEach((e) => window.addEventListener(e, aoMudar));
    return () => eventos.forEach((e) => window.removeEventListener(e, aoMudar));
  }, [ler]);

  if (!itens.length) return null;

  const executar = async (acao) => {
    setOcupado(true);
    try {
      await acao();
    } finally {
      setOcupado(false);
      void ler();
    }
  };

  const excluir = async (item) => {
    const dependentes = await dependentesDoRegistro(item.id);
    if (dependentes.length) {
      notifyError(t("livestock.excluaPrimeiroOMaisRecente", "Exclua primeiro o mais recente"), t("livestock.esteRegistroTemOutroDepoisDeleQue", "Este registro tem outro depois dele que depende dele. Exclua antes: {{dependentes}}.", { dependentes: dependentes.map((d) => d.rotulo).join("; ") }));
      return;
    }
    const ok = await confirmar({
      titulo: t("livestock.excluirEstaMovimentacao", "Excluir esta movimentação?"),
      descricao: t("livestock.aindaNaoChegouAoSistemaENao", "\"{{rotulo}}\" ainda não chegou ao sistema e não vai chegar.{{valor}} Isso não pode ser desfeito.", { rotulo: item.rotulo, valor: item.avisoAoExcluir ? ` ${item.avisoAoExcluir}` : "" }),
      textoConfirmar: t("common.excluir", "Excluir"),
      perigo: true,
    });
    if (ok) {
      await executar(() => descartarRegistroNaoEnviado(item.id));
      window.dispatchEvent(new CustomEvent("atualizar-mapa"));
    }
  };

  return (
    <div data-testid="movimentacoes-no-aparelho" className="mx-2 mt-2 space-y-2 rounded-[var(--ds-r-card)] border border-[color:var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] p-2">
      <div className="text-xs font-semibold text-[color:var(--ds-aviso-texto)]">{t("livestock.aindaNesteAparelhoNaoChegaramAoSistema", "Ainda neste aparelho (não chegaram ao sistema)")}</div>
      {itens.map((item) => (
        <div key={item.id} className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-aviso-borda)] bg-[var(--ds-superficie)] p-2 text-[11px] text-[color:var(--ds-texto)] space-y-1">
          <div className="font-semibold text-[color:var(--ds-texto)]">{item.rotulo}</div>
          <div>
            <strong>{t("livestock.situacao", "Situação:")}</strong> {situacaoDoRegistro(item)}
            {item.motivo ? <> · {item.motivo}</> : null}
          </div>
          <div className="flex gap-2 pt-1">
            <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" disabled={ocupado} onClick={() => executar(() => tentarEnviarDeNovo(item.id))}>
              {t("livestock.enviarAgora", "Enviar agora")}
            </Button>
            <Button type="button" size="sm" variant="outline" className="ds-botao--perigo h-7 text-[11px] text-[color:var(--ds-erro)] border-[color:var(--ds-erro-borda)]" disabled={ocupado} onClick={() => excluir(item)}>
              {t("common.excluir", "Excluir")}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
