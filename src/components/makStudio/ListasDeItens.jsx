import React, { useState } from "react";
import JanelaDaLista from "./JanelaDaLista";
import JanelaDoCampoDoItem from "./JanelaDoCampoDoItem";
import JanelaDoTotal from "./JanelaDoTotal";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { comTotaisEmDia, listasDeItens, totaisDaLista, totalEmPalavras } from "@/domain/makStudio/listaDeItens";
import { campoComONome, contaEmPalavras } from "@/domain/makStudio/montagem";
import { condicaoEmPalavras, descricaoDoTipo, usosEmPalavras } from "@/domain/makStudio/textosDoStudio";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";
import { camposVivos } from "../../../compartilhado/makStudio/definicao.js";

/** @typedef {Record<string, any>} Campo */

/**
 * As listas de itens do módulo: o que cada item tem, na ordem em que aparece, e os totais que saem dela.
 * @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio, secoes: Array<{ id: string, rotulo: string }>, publicados: readonly string[], retirarCampo: (c: Campo) => void }} props
 *   `publicados`: `lista.campo` para o de dentro de um item; `retirarCampo`: o mesmo de qualquer campo do módulo, para o total
 */
export default function ListasDeItens({ mesa, secoes, publicados, retirarCampo }) {
  const def = /** @type {Campo} */ (mesa.modulo);
  const listas = listasDeItens(def);
  const [janela, setJanela] = useState(/** @type {null|{ o: "lista" }|{ o: "campo"|"total", lista: string, campo: Campo|null }} */ (null));
  const fechar = () => setJanela(null);
  const salvar = (/** @type {any[]} */ alteracoes) => mesa.mudar("modulo", comTotaisEmDia(def, alteracoes, publicados));
  const mudar = async (/** @type {any[]} */ alteracoes) => {
    const problema = await salvar(alteracoes);
    if (problema) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), problema);
  };
  const retirar = async (/** @type {Campo} */ lista, /** @type {Campo} */ c) => {
    const onde = usosEmPalavras(def, `${lista.id}.${c.id}`);
    const ok = await confirmar({
      titulo: t("studio.retirarCampo", "Retirar {{campo}}?", { campo: c.rotulo }),
      descricao: [
        publicados.includes(`${lista.id}.${c.id}`) ? t("studio.retirarDoItemNota", "O campo sai dos itens. O que já foi gravado nele continua guardado, e dá para trazer de volta.") : t("studio.retirarCampoDeVezNota", "O campo ainda não foi usado, então some de vez e não dá para trazer de volta."),
        onde ? t("studio.campoEmUso", "Ele é usado em: {{onde}}. Mude isso também, senão pode não dar para publicar.", { onde }) : "",
      ].filter(Boolean).join(" "),
      textoConfirmar: t("studio.retirar", "Retirar"), perigo: true,
    });
    if (ok) await mudar([{ op: "remover_campo_do_item", lista: lista.id, campo: c.id }]);
  };
  const trazer = async (/** @type {Campo} */ lista, /** @type {Campo} */ c) => {
    const outro = campoComONome(lista, c.rotulo, c.id);
    if (outro) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), t("studio.jaExisteOCampo", "Já existe o campo \"{{campo}}\". Dê outro nome.", { campo: outro.rotulo }));
    else await mudar([{ op: "reativar_campo_do_item", lista: lista.id, campo: c.id }]);
  };
  const detalhe = (/** @type {Campo} */ lista, /** @type {Campo} */ c) => {
    const origem = c.restrito_por && (lista.campos ?? []).find((/** @type {Campo} */ x) => x.id === c.restrito_por.vinculo);
    return [
      c.formula ? contaEmPalavras(c.formula, lista.campos ?? []) : descricaoDoTipo(c, mesa.modulos), c.unidade ?? "",
      origem ? t("studio.soOQueServe", "só o que serve para {{campo}}", { campo: origem.rotulo }) : "",
      c.obrigatorio === true ? t("studio.obrigatorioMinusculo", "obrigatório") : "",
      c.visivel_se ? t("studio.apareceQuando", "aparece quando: {{condicao}}", { condicao: condicaoEmPalavras(c.visivel_se, lista.campos ?? []) }) : "",
    ].filter(Boolean).join(" · ");
  };
  const itens = (/** @type {Campo} */ lista, /** @type {Campo[]} */ vivos, /** @type {number} */ i) => {
    const mover = (/** @type {string|null} */ antes_de) => mudar([{ op: "mover_campo_do_item", lista: lista.id, campo: vivos[i].id, antes_de }]);
    return [
      { id: "editar", titulo: t("common.editar", "Editar"), simbolo: "pencil", fazer: () => setJanela({ o: "campo", lista: lista.id, campo: vivos[i] }) },
      { id: "subir", titulo: t("studio.subir", "Subir"), simbolo: "arrow.up", desativado: i === 0, fazer: () => mover(vivos[i - 1].id) },
      { id: "descer", titulo: t("studio.descer", "Descer"), simbolo: "arrow.down", desativado: i === vivos.length - 1, fazer: () => mover(vivos[i + 2]?.id ?? null) },
      { id: "retirar", titulo: t("studio.retirar", "Retirar"), simbolo: "trash", destrutivo: true, fazer: () => retirar(lista, vivos[i]) },
    ];
  };
  const aberta = janela && janela.o !== "lista" ? listas.find((l) => l.id === janela.lista) : undefined;
  const nova = <Botao comMais rotulo={t("studio.novaListaDeItens", "Nova lista de itens")} onClick={() => setJanela({ o: "lista" })} disabled={mesa.guardando} testId="studio-nova-lista" />;
  return (
    <>
      {listas.map((lista) => {
        const vivos = camposVivos(lista);
        const totais = totaisDaLista(def, lista.id);
        return (
          <Cartao key={lista.id} titulo={t("studio.itensDe", "Itens de {{lista}}", { lista: lista.rotulo })} testId={`studio-itens-${lista.id}`} acao={(
            <div className="mk-studio__cab-acoes">
              <Botao comMais rotulo={t("studio.campoDoItem", "Campo do item")} onClick={() => setJanela({ o: "campo", lista: lista.id, campo: null })} disabled={mesa.guardando} />
              <Botao comMais rotulo={t("studio.total", "Total")} onClick={() => setJanela({ o: "total", lista: lista.id, campo: null })} disabled={mesa.guardando} />
            </div>
          )}>
            <Linhas>
              {vivos.map((c, i) => <Linha key={c.id} testId={`studio-item-${c.id}`} nome={c.rotulo} detalhe={detalhe(lista, c)} itens={itens(lista, vivos, i)} rotuloDoMenu={t("studio.opcoesDoCampoDoItem", "Opções de {{campo}}, em {{lista}}", { campo: c.rotulo, lista: lista.rotulo })} />)}
              {totais.map((c) => (
                <Linha
                  key={c.id}
                  testId={`studio-total-${c.id}`}
                  nome={c.rotulo}
                  detalhe={[t("studio.total", "Total"), totalEmPalavras(lista, c.total)].join(" · ")}
                  itens={[
                    { id: "editar", titulo: t("common.editar", "Editar"), simbolo: "pencil", fazer: () => setJanela({ o: "total", lista: lista.id, campo: c }) },
                    { id: "retirar", titulo: t("studio.retirar", "Retirar"), simbolo: "trash", destrutivo: true, fazer: () => retirarCampo(c) },
                  ]}
                  rotuloDoMenu={t("studio.opcoesDoTotal", "Opções do total {{campo}}", { campo: c.rotulo })}
                />
              ))}
              {(lista.campos ?? []).filter((/** @type {Campo} */ c) => c.aposentado === true).map((/** @type {Campo} */ c) => (
                <Linha key={c.id} nome={c.rotulo} detalhe={t("studio.foraDosItens", "Fora dos itens")} lado={<Botao rotulo={t("studio.trazerDeVolta", "Trazer de volta")} onClick={() => trazer(lista, c)} disabled={mesa.guardando} />} />
              ))}
            </Linhas>
          </Cartao>
        );
      })}
      {listas.length ? <div className="mk-studio__nova-parte">{nova}</div> : (
        <Cartao titulo={t("studio.listasDeItens", "Listas de itens")} acao={nova}>
          <Nota>{t("studio.listasDeItensNota", "Para uma nota, uma carga ou um romaneio: vários itens no mesmo registro, com o total deles.")}</Nota>
        </Cartao>
      )}
      {janela?.o === "lista" ? <JanelaDaLista def={def} secoes={secoes} salvar={salvar} aoFechar={fechar} /> : null}
      {janela?.o === "campo" && aberta ? <JanelaDoCampoDoItem lista={aberta} campo={janela.campo} publicado={publicados.includes(`${aberta.id}.${janela.campo?.id}`)} modulos={mesa.modulos} salvar={salvar} aoFechar={fechar} /> : null}
      {janela?.o === "total" && aberta ? <JanelaDoTotal def={def} campo={janela.campo} lista={aberta.id} salvar={salvar} aoFechar={fechar} /> : null}
    </>
  );
}
