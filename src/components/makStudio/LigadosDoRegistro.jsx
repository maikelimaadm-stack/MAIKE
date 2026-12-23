import React, { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import SeloDoRegistro from "./SeloDoRegistro";
import { semRegistros } from "./TabelaDoModulo";
import { useFilaDeEnvio } from "@/hooks/useFilaDeEnvio";
import { comoFrase, fraseDaRecusa } from "@/domain/makStudio/frasesDoUso";
import { linhaDoCelular, nomeDesteRegistro, nomesDoRegistro, semAUnidade, valorNaLista, valorNoRegistro } from "@/domain/makStudio/usoNaTela";
import { quantosRegistros } from "@/domain/makStudio/visoes";
import { CHAVE_DO_USO, usoDoStudio } from "@/services/usoDoStudioService";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { campoDe } from "../../../compartilhado/makStudio/definicao.js";
import { podeIncluirLigado, quemAponta, valorDaLigacao } from "../../../compartilhado/makStudio/ligados.js";
import { listaDoModulo } from "../../../compartilhado/makStudio/tela.js";

/** @typedef {import("../../../compartilhado/makStudio/ligados.js").Ligacao} Ligacao */
const PRIMEIROS = 5;
const MAIS = 20;

/**
 * Os registros de um módulo que apontam para o registro aberto: quantos, as somas da lista dele, abrir um e incluir outro já ligado.
 * @param {{ ligacao: Ligacao, comOCampo: boolean, quem: import("@/services/usoDoStudioService").Quem, registro: any, online: boolean, aoIr: (moduloId: string, para: { registro?: string, entrada?: Record<string, any> }) => void }} props
 *   `comOCampo`: o módulo aponta por mais de um campo, e o nome dele vai no título
 */
function Ligados({ ligacao, comOCampo, quem, registro, online, aoIr }) {
  const { modulo, campo } = ligacao;
  const def = modulo.documento;
  const [quantos, setQuantos] = useState(PRIMEIROS);
  // O que foi lançado aqui e subiu, voltou ou parou também muda esta lista.
  const fila = useFilaDeEnvio().itens.map((i) => `${i.operationId}${i.estado}`).join(" ");
  const { data, isError, refetch } = useQuery({
    // Junto da lista do módulo: gravar nele refaz as duas.
    queryKey: [CHAVE_DO_USO, "registros", modulo.id, quem.empresa_id, quem.ambiente, "ligados", campo.id, registro.id, quantos, online, fila],
    queryFn: async () => /** @type {any} */ (await usoDoStudio.ligados(quem, ligacao, registro.id, quantos)), placeholderData: keepPreviousData, staleTime: 0, retry: false,
  });
  const lista = listaDoModulo(def, modulo.grupos ?? null);
  const nomes = nomesDoRegistro(def);
  const registros = /** @type {any[]} */ (data?.ok ? data.registros : []);
  const politica = /** @type {Record<string, any>} */ (usoDoStudio.politica(modulo, quem));
  const incluir = registro.situacao !== "cancelado" && podeIncluirLigado(ligacao) && (online || politica.criar === true);
  const somas = lista.totais.filter((/** @type {string} */ id) => registros.length && data.totais?.[id] !== undefined)
    .map((/** @type {string} */ id) => { const c = campoDe(def, id); return `${semAUnidade(c?.rotulo)} ${valorNoRegistro(c, data.totais[id], { comUnidade: true })}`; });
  const soDaqui = data?.ok && !data.completo;
  return (
    <Cartao
      titulo={comOCampo ? `${lista.nome} · ${campo.rotulo}` : lista.nome}
      testId={`uso-ligados-${modulo.id}-${campo.id}`}
      acao={incluir ? <Botao comMais rotulo={t("studio.incluir", "Incluir")} nome={nomes.novo} onClick={() => aoIr(modulo.id, { entrada: { [campo.id]: valorDaLigacao(campo, { id: registro.id, rotulo: String(registro.titulo) }) } })} testId="uso-incluir-ligado" /> : null}
    >
      {isError ? <><Nota>{t("studio.naoDeuParaListar", "Não foi possível carregar a lista. Confira a internet e tente de novo.")}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void refetch()} /></>
        : !data ? <Nota>{t("common.carregando", "Carregando…")}</Nota>
          : !data.ok ? <Nota>{comoFrase(fraseDaRecusa(def, data))}</Nota>
            : (
              <>
                {registros.length ? <Nota>{[quantosRegistros(data.quantidade ?? registros.length), ...somas].join(" · ")}</Nota> : soDaqui ? null : <Nota>{semRegistros(def)}</Nota>}
                {soDaqui ? <Nota>{registros.length ? t("studio.ligadosSoDaqui", "Aqui está só o que ficou guardado neste aparelho.") : t("studio.ligadosSemInternet", "Neste aparelho não há nenhum guardado. Com internet, a lista vem completa.")}</Nota> : null}
                <Linhas>
                  {registros.map((r) => {
                    const { titulo, detalhe, selos = [] } = linhaDoCelular(def, lista.colunas, r);
                    const linha = [...selos.map((id) => valorNoRegistro(campoDe(def, id), valorNaLista(def, r, id))), detalhe].filter(Boolean).join(" · ");
                    return <Linha key={r.id} testId="uso-ligado" nome={titulo} detalhe={linha} lado={<><SeloDoRegistro registro={r} /><Botao rotulo={t("studio.abrirModulo", "Abrir")} nome={t("studio.abrirEste", "Abrir {{nome}}", { nome: r.titulo || nomeDesteRegistro(def, r) })} onClick={() => aoIr(modulo.id, { registro: r.id })} /></>} />;
                  })}
                </Linhas>
                {data.proximo && quantos < LIMITES.registrosPorPagina ? <Botao rotulo={t("studio.verMais", "Ver mais")} onClick={() => setQuantos(Math.min(quantos + MAIS, LIMITES.registrosPorPagina))} testId="uso-ligados-mais" />
                  : data.proximo ? <Nota>{t("studio.ligadosHaMais", "Há mais em {{lista}}.", { lista: lista.nome })}</Nota> : null}
              </>
            )}
    </Cartao>
  );
}

/**
 * Tudo o que aponta para o registro aberto, um cartão por ligação. Sem ninguém que aponte para o módulo, nada aparece.
 * @param {{ modulo: { id: string }, modulos: import("@/services/usoDoStudioService").Disponivel[] } & Omit<Parameters<typeof Ligados>[0], "ligacao"|"comOCampo">} props
 */
export default function LigadosDoRegistro({ modulo, modulos, ...props }) {
  const ligacoes = quemAponta(modulo.id, modulos);
  return <>{ligacoes.map((l) => <Ligados key={`${l.modulo.id}.${l.campo.id}`} ligacao={l} comOCampo={ligacoes.filter((x) => x.modulo.id === l.modulo.id).length > 1} {...props} />)}</>;
}
