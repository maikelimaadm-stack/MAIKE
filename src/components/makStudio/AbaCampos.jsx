import React, { useState } from "react";
import JanelaDoCampo from "./JanelaDoCampo";
import JanelaDoNome from "./JanelaDoNome";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { descricaoDoTipo } from "@/domain/makStudio/textosDoStudio";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";
import { camposVivos } from "../../../compartilhado/makStudio/definicao.js";

/** As partes do formulário com os campos na ordem em que aparecem; o que não tem parte vai no fim. @param {Record<string, any>} def */
export const partesDoFormulario = (def) => {
  const vivos = camposVivos(def);
  const partes = (def.telas?.formulario?.secoes ?? []).map((/** @type {any} */ s) => ({ id: String(s.id), rotulo: s.rotulo ?? t("studio.dados", "Dados"), campos: s.grupos.flat().flatMap((/** @type {string} */ id) => vivos.filter((c) => c.id === id)) }));
  const postos = new Set(partes.flatMap((/** @type {any} */ p) => p.campos.map((/** @type {any} */ c) => c.id)));
  const soltos = vivos.filter((c) => !postos.has(c.id));
  return /** @type {Array<{ id: string|null, rotulo: string, campos: any[] }>} */ (soltos.length || !partes.length ? [...partes, { id: null, rotulo: partes.length ? t("studio.outrosDados", "Outros dados") : t("studio.campos", "Campos"), campos: soltos }] : partes);
};

/** @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio }} props */
export default function AbaCampos({ mesa }) {
  const def = /** @type {Record<string, any>} */ (mesa.modulo);
  const [janela, setJanela] = useState(/** @type {null|{ campo: any, secao?: string }|"nome"} */ (null));
  const partes = partesDoFormulario(def);
  const secoes = partes.filter((p) => p.id !== null).map((p) => ({ id: String(p.id), rotulo: p.rotulo }));
  const fora = (def.campos ?? []).filter((/** @type {any} */ c) => c.aposentado === true);
  const mudar = async (/** @type {any[]} */ alteracoes) => {
    const problema = await mesa.mudar("modulo", alteracoes);
    if (problema) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), problema);
  };
  const retirar = async (/** @type {any} */ c) => {
    const ok = await confirmar({
      titulo: t("studio.retirarCampo", "Retirar {{campo}}?", { campo: c.rotulo }), descricao: t("studio.retirarCampoNota", "O campo sai do formulário. O que já foi gravado nele continua guardado, e dá para trazer de volta."),
      textoConfirmar: t("studio.retirar", "Retirar"), perigo: true,
    });
    if (ok) await mudar([{ op: "remover_campo", campo: c.id }]);
  };
  const itens = (/** @type {any} */ parte, /** @type {any} */ c, /** @type {number} */ i) => {
    const [antes, depois] = [parte.campos[i - 1], parte.campos[i + 1]];
    const mover = (/** @type {string|null} */ antes_de) => mudar([{ op: "mover_campo", campo: c.id, antes_de, ...(parte.id ? { secao: parte.id } : {}) }]);
    return [
      { id: "editar", titulo: t("common.editar", "Editar"), simbolo: "pencil", fazer: () => setJanela({ campo: c, secao: parte.id ?? undefined }) },
      { id: "subir", titulo: t("studio.subir", "Subir"), simbolo: "arrow.up", desativado: !antes, fazer: () => mover(antes.id) },
      { id: "descer", titulo: t("studio.descer", "Descer"), simbolo: "arrow.down", desativado: !depois, fazer: () => mover(parte.campos[i + 2]?.id ?? null) },
      { id: "retirar", titulo: t("studio.retirar", "Retirar"), simbolo: "trash", destrutivo: true, fazer: () => retirar(c) },
    ];
  };
  return (
    <>
      <Cartao titulo={t("studio.nomeEDescricao", "Nome e descrição")} acao={<Botao rotulo={t("studio.alterar", "Alterar")} onClick={() => setJanela("nome")} disabled={mesa.guardando} />}>
        <Linhas><Linha nome={def.nome} detalhe={def.descricao || t("studio.semDescricao", "Sem descrição")} /></Linhas>
      </Cartao>
      {partes.map((parte) => (
        <Cartao key={parte.id ?? "outros"} titulo={parte.rotulo} acao={<Botao comMais rotulo={t("studio.novoCampo", "Novo campo")} onClick={() => setJanela({ campo: null, secao: parte.id ?? undefined })} disabled={mesa.guardando} />}>
          {parte.campos.length ? (
            <Linhas>
              {parte.campos.map((c, i) => (
                <Linha
                  key={c.id}
                  testId={`studio-campo-${c.id}`}
                  nome={<>{c.rotulo}{mesa.novos.includes(c.id) ? <span className="mk-studio__etiqueta">{t("common.novo", "Novo")}</span> : null}</>}
                  detalhe={[descricaoDoTipo(c, mesa.modulos), c.obrigatorio === true ? t("studio.obrigatorioMinusculo", "obrigatório") : "", c.visivel_se ? t("studio.aparecePorCondicao", "aparece por condição") : ""].filter(Boolean).join(" · ")}
                  itens={itens(parte, c, i)}
                  rotuloDoMenu={t("studio.opcoesDoCampo", "Opções de {{campo}}", { campo: c.rotulo })}
                />
              ))}
            </Linhas>
          ) : <Nota>{t("studio.nenhumCampo", "Nenhum campo ainda.")}</Nota>}
        </Cartao>
      ))}
      {fora.length ? (
        <Cartao titulo={t("studio.foraDoFormulario", "Fora do formulário")}>
          <Linhas>{fora.map((/** @type {any} */ c) => <Linha key={c.id} nome={c.rotulo} detalhe={descricaoDoTipo(c, mesa.modulos)} lado={<Botao rotulo={t("studio.trazerDeVolta", "Trazer de volta")} onClick={() => mudar([{ op: "reativar_campo", campo: c.id }])} disabled={mesa.guardando} />} />)}</Linhas>
        </Cartao>
      ) : null}
      {janela === "nome" ? <JanelaDoNome mesa={mesa} aoFechar={() => setJanela(null)} /> : janela ? (
        <JanelaDoCampo campo={janela.campo} secao={janela.secao} secoes={secoes} modulos={mesa.modulos} salvar={(a) => mesa.mudar("modulo", a)} aoFechar={() => setJanela(null)} />
      ) : null}
    </>
  );
}
