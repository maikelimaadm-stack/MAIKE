import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { useCelular } from "@/components/common/MobileSheet";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { depositoValeParaProduto } from "@/lib/depositosDoProduto";
import { lerErroGestao } from "@/lib/gestaoErros";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { listarBensPagina } from "@/services/bemPatrimonialService";
import { paginaDeDepositosDoEstoque, paginaDeProdutosDoEstoque } from "@/services/estoqueConsultaService";
import { nomeNoCadastro, paginaDoCadastro } from "@/services/makRelatoriosService";
import { t } from "@/lib/i18n";

const Mais = ICONE_DA_ACAO.novo.web;
/** Os cadastros por onde se separa. @type {Record<string, () => string>} */
const DE_QUAL = {
  bem_id: () => t("reports.maquinaOuBem", "Máquina ou bem"), produto_id: () => t("reports.produto", "Produto"), local_id: () => t("reports.deposito", "Depósito"),
};
/** Os que esta lista ou este indicador aceita. @param {readonly string[]} [campos] */
export const separaPor = (campos = []) => Object.keys(DE_QUAL).filter((c) => campos.includes(c));

/** @param {string} campo @param {string} empresaId @param {string|undefined} produtoId @returns {(p: { q?: string, cursor?: string|null, limit?: number }) => Promise<any>} */
const buscador = (campo, empresaId, produtoId) => async (p) => {
  // Com um produto escolhido, só os depósitos que têm aquele produto, mesmo com saldo zero.
  if (campo === "produto_id" || campo === "local_id") {
    try { return await (campo === "produto_id" ? paginaDeProdutosDoEstoque(empresaId, p) : paginaDeDepositosDoEstoque(empresaId, p, produtoId)); } catch (e) {
      // Quem vê Produtos ou Depósitos, mas não o Estoque, escolhe da lista do cadastro.
      if (lerErroGestao(e).code !== "ACAO_NAO_PERMITIDA" || (campo === "local_id" && produtoId)) throw e;
      return paginaDoCadastro(empresaId, campo, p);
    }
  }
  const r = await listarBensPagina(empresaId, p);
  return { ...r, itens: r.items ?? [] };
};

/**
 * Só de uma máquina, de um produto ou de um depósito. O que se guarda é o código; o nome vem do cadastro.
 * @param {{ aceitos: readonly string[], recorte: Record<string, string>, empresaId: string, onChange: (recorte: Record<string, string>) => void, testId: string, sempre?: boolean, span?: number }} props
 *   `sempre`: os campos já abertos, sem o botão de acrescentar
 */
export default function SoDeUm({ aceitos, recorte, empresaId, onChange, testId, sempre = false, span = 12 }) {
  const celular = useCelular();
  const [opcoes, setOpcoes] = useState(/** @type {Record<string, any>} */ ({}));
  const [abertos, setAbertos] = useState(/** @type {string[]} */ ([]));
  const escolhidos = Object.keys(DE_QUAL).filter((c) => recorte[c]);
  const semNome = escolhidos.filter((c) => opcoes[c]?.id !== recorte[c]);
  const nomes = useQuery({
    queryKey: ["mak-relatorios", "nome-no-cadastro", empresaId, JSON.stringify(semNome.map((c) => [c, recorte[c]]))], enabled: semNome.length > 0, staleTime: 5 * 60_000, retry: false,
    queryFn: async () => Object.fromEntries(await Promise.all(semNome.map(async (c) => [c, await nomeNoCadastro(empresaId, c, recorte[c])]))),
  });
  const rotuloDe = (/** @type {string} */ c) => (opcoes[c]?.id === recorte[c] ? opcoes[c].rotulo : nomes.data?.[c] || (nomes.isLoading ? "…" : t("reports.escolhidoAntes", "O escolhido antes")));
  // O que já estava escolhido aparece mesmo que não caiba mais, para dar como tirar.
  const vistos = Object.keys(DE_QUAL).filter((c) => recorte[c] || (aceitos.includes(c) && (sempre || abertos.includes(c))));
  const faltam = sempre ? [] : separaPor(aceitos).filter((c) => !vistos.includes(c));
  const escolher = (/** @type {string} */ campo, /** @type {any} */ o) => {
    const { [campo]: _, ...outros } = recorte;
    // Trocou o produto: o depósito que não o tem sai junto.
    if (campo === "produto_id" && o && outros.local_id && !depositoValeParaProduto(outros.local_id, o)) delete outros.local_id;
    if (o) setOpcoes((v) => ({ ...v, [campo]: { ...o, id: String(o.id), rotulo: String(o.nome ?? "") } }));
    else setAbertos((v) => v.filter((c) => c !== campo));
    onChange(o ? { ...outros, [campo]: String(o.id) } : outros);
  };
  return (
    <>
      {vistos.map((campo) => (
        <SeletorPaginadoGestao
          key={campo} rotulo={DE_QUAL[campo]()} testId={`${testId}-${campo}`} chave={["mak-relatorios", "recorte", campo, empresaId, campo === "local_id" ? recorte.produto_id ?? "" : ""]}
          buscar={buscador(campo, empresaId, recorte.produto_id)} value={recorte[campo] ? { id: recorte[campo], rotulo: rotuloDe(campo) } : null} onChange={(/** @type {any} */ o) => escolher(campo, o)} permitirLimpar maiusculas={false} span={span}
        />
      ))}
      {faltam.length ? (
        <MenuSuspenso
          className={celular ? "b1l b1l--acao" : "mk-aut__mais col-span-12"} rotulo={t("reports.soDe", "Só de um")} titulo={t("reports.soDe", "Só de um")} alinhar="start" testId={`${testId}-mais`} icone={<><Mais {...(celular ? { size: 18 } : { className: "h-4 w-4" })} aria-hidden /> <span>{t("reports.soDe", "Só de um")}</span></>}
          menu={{ itens: faltam.map((c) => ({ id: c, titulo: DE_QUAL[c]() })), aoEscolher: (/** @type {string} */ c) => setAbertos((v) => [...v, c]) }}
        />
      ) : null}
    </>
  );
}
