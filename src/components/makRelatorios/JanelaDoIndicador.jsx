import React, { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { Campos, Resumo } from "@/components/makAutomacoes/PecasDaAutomacao";
import { Nota } from "@/components/makStudio/PecasDoStudio";
import { CHAVE_DOS_RELATORIOS, semInternet } from "./useMesaDoRelatorio";
import { periodoDoIndicador, valorDoIndicador } from "@/domain/makRelatorios/indicador";
import { avisosDoIndicador } from "@/domain/makRelatorios/valores";
import { depositoValeParaProduto } from "@/lib/depositosDoProduto";
import { listarBensPagina } from "@/services/bemPatrimonialService";
import { listarDepositosDaEntrada, listarDepositosDaSaida, listarProdutosDaEntrada } from "@/services/estoqueEntradasService";
import { fraseDaRecusa, valorDoIndicadorDe } from "@/services/makRelatoriosService";
import { t } from "@/lib/i18n";

/** Os cadastros por onde um indicador se separa. @type {Record<string, () => string>} */
const DE_QUAL = {
  bem_id: () => t("reports.maquinaOuBem", "Máquina ou bem"), produto_id: () => t("reports.produto", "Produto"), local_id: () => t("reports.deposito", "Depósito"),
};
/** @param {string} campo @param {string} empresaId @param {any} escolhas @returns {(p: { q?: string, cursor?: string|null, limit?: number }) => Promise<any>} */
const buscador = (campo, empresaId, escolhas) => async (p) => {
  if (campo === "produto_id") return listarProdutosDaEntrada(empresaId, p);
  // Com um produto escolhido, só os depósitos que têm aquele produto, mesmo com saldo zero.
  if (campo === "local_id") return escolhas.produto_id ? listarDepositosDaSaida(escolhas.produto_id, { ...p, empresaId }) : listarDepositosDaEntrada(p);
  const r = await listarBensPagina(empresaId, p);
  return { ...r, itens: r.items ?? [] };
};

/**
 * Um indicador por extenso: o valor, de quando é e como se calcula; e, onde dá, só de uma máquina, de um produto ou de um depósito.
 * @param {{ indicador: any, empresaId: string, comparar: string|null, aoFechar: () => void }} props `indicador`: o da lista, com o período escolhido nela
 */
export default function JanelaDoIndicador({ indicador, empresaId, comparar, aoFechar }) {
  const [escolhas, setEscolhas] = useState(/** @type {Record<string, any>} */ ({}));
  const recorte = Object.fromEntries(Object.entries(escolhas).filter(([, v]) => v).map(([k, v]) => [k, String(v.id)]));
  const separado = Object.keys(recorte).length > 0;
  const so = useQuery({
    queryKey: [CHAVE_DOS_RELATORIOS, "indicador", empresaId, indicador.id, JSON.stringify([indicador.escolhido, comparar, recorte])], enabled: separado, retry: false, staleTime: 60_000, placeholderData: keepPreviousData,
    queryFn: () => valorDoIndicadorDe(empresaId, indicador.id, indicador.escolhido, comparar, recorte),
  });
  const i = separado ? { ...indicador, ...so.data } : indicador;
  const espera = separado && (so.isPending || so.isPlaceholderData);
  const falhou = separado && so.error;
  const escolher = (/** @type {string} */ campo, /** @type {any} */ o) => setEscolhas((e) => ({ ...e, [campo]: o, ...(campo === "produto_id" && o && e.local_id && !depositoValeParaProduto(e.local_id.id, o) ? { local_id: null } : {}) }));
  const antes = valorDoIndicador(i, "antes");
  const recortes = (indicador.recortes ?? []).filter((/** @type {any} */ r) => Object.hasOwn(DE_QUAL, r.campo));
  return (
    <B1Janela aberto onFechar={aoFechar} titulo={indicador.nome} testId="indicador-janela">
      {recortes.length ? (
        <Campos>
          {recortes.map((/** @type {any} */ { campo }) => (
            <SeletorPaginadoGestao
              key={campo} rotulo={DE_QUAL[campo]()} testId={`indicador-${campo}`} chave={["mak-relatorios", "recorte", campo, empresaId, campo === "local_id" ? escolhas.produto_id?.id ?? "" : ""]}
              buscar={buscador(campo, empresaId, escolhas)} value={escolhas[campo] ?? null} onChange={(/** @type {any} */ o) => escolher(campo, o ? { ...o, rotulo: String(o.nome ?? "") } : null)} permitirLimpar maiusculas={false} span={12}
            />
          ))}
        </Campos>
      ) : null}
      {falhou ? <Nota>{fraseDaRecusa(so.error, semInternet())}</Nota> : (
        <Resumo linhas={[
          { rotulo: t("reports.valor", "Valor"), valor: espera ? t("reports.fazendoAsContas", "Fazendo as contas…") : valorDoIndicador(i, "valor") || t("reports.semValor", "Sem dados") },
          { rotulo: t("automation.periodo", "Período"), valor: periodoDoIndicador(i) },
          ...(antes && !espera ? [{ rotulo: t("reports.contaAntes", "Antes"), valor: [antes, valorDoIndicador(i, "variacao")].filter(Boolean).join(" · ") }] : []),
          ...(avisosDoIndicador(i).length && !espera ? [{ rotulo: t("reports.atencao", "Atenção"), valor: avisosDoIndicador(i).join(" ") }] : []),
          { rotulo: t("reports.comoSeCalcula", "Como se calcula"), valor: String(indicador.descricao ?? "") },
        ]} />
      )}
    </B1Janela>
  );
}
