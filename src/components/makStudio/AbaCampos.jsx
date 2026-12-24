import React, { useState } from "react";
import JanelaDoCampo from "./JanelaDoCampo";
import JanelaDaParte from "./JanelaDaParte";
import JanelaDoNome from "./JanelaDoNome";
import Ligacoes from "./Ligacoes";
import ListasDeItens from "./ListasDeItens";
import QuemVeOsCampos from "./QuemVeOsCampos";
import { Botao, Cartao, Linha, Linhas, MenuDaLinha, Nota } from "./PecasDoStudio";
import { trazerDeVolta } from "@/domain/makStudio/campoCompleto";
import { copiaDe } from "@/domain/makStudio/copiaNaTela";
import { campoComONome, contaEmPalavras, moverParte, novaParte, renomearParte, retirarParte } from "@/domain/makStudio/montagem";
import { condicaoEmPalavras, descricaoDoTipo, usosEmPalavras } from "@/domain/makStudio/textosDoStudio";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifyWarning } from "@/lib/maikeNotify";
import { useCelular } from "@/components/common/MobileSheet";
import { t } from "@/lib/i18n";
import { duplicarCampo } from "../../../compartilhado/makStudio/copia.js";
import { camposVivos } from "../../../compartilhado/makStudio/definicao.js";
import { TIPOS_DA_EXTENSAO } from "../../../compartilhado/makStudio/extensao.js";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";

/** As partes do formulário com os campos na ordem em que aparecem; o que não tem parte vai no fim. @param {Record<string, any>} def */
export const partesDoFormulario = (def) => {
  const vivos = camposVivos(def);
  const partes = (def.telas?.formulario?.secoes ?? []).map((/** @type {any} */ s) => ({ id: String(s.id), rotulo: s.rotulo ?? t("studio.dados", "Dados"), campos: s.grupos.flat().flatMap((/** @type {string} */ id) => vivos.filter((c) => c.id === id)) }));
  const postos = new Set(partes.flatMap((/** @type {any} */ p) => p.campos.map((/** @type {any} */ c) => c.id)));
  const soltos = vivos.filter((c) => !postos.has(c.id));
  return /** @type {Array<{ id: string|null, rotulo: string, campos: any[] }>} */ (soltos.length || !partes.length ? [...partes, { id: null, rotulo: partes.length ? t("studio.outrosDados", "Outros dados") : t("studio.campos", "Campos"), campos: soltos }] : partes);
};

/** Quantos campos do sistema cabem no celular sem empurrar o resto. */
const NO_CELULAR = 8;
/** O que o cadastro já tem, só para ver: o Studio acrescenta, nunca muda. @param {{ alvo: string }} props */
function JaVemNoMaike({ alvo }) {
  const celular = useCelular();
  const nomes = CATALOGO_DO_MAIKE.alvos[alvo]?.nomes ?? [];
  if (!nomes.length) return null;
  const sobram = celular ? nomes.length - NO_CELULAR : 0;
  return (
    <Cartao titulo={t("studio.jaVemNoMaike", "Já vêm no MAIKE")} testId="studio-ja-vem">
      <ul className="mk-studio__fichas">
        {(sobram > 0 ? nomes.slice(0, NO_CELULAR) : nomes).map((n) => <li key={n}>{n}</li>)}
        {sobram > 0 ? <li>{t("studio.eMais", "e mais {{quantos}}", { quantos: sobram })}</li> : null}
      </ul>
    </Cartao>
  );
}

/** @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio|import("./useMesaDaExtensao").MesaDaExtensao }} props */
export default function AbaCampos({ mesa }) {
  // Num cadastro que já existe (D-PROD-749) só há campos novos: o nome e as partes do formulário são do sistema.
  const cadastro = "cadastro" in mesa ? mesa.cadastro : null;
  const def = /** @type {Record<string, any>} */ (mesa.modulo);
  const [janela, setJanela] = useState(/** @type {null|{ campo: any, secao?: string|null, tipoInicial?: string }|"nome"} */ (null));
  const [naParte, setNaParte] = useState(/** @type {null|{ parte: { id: string, rotulo: string }|null }} */ (null));
  const partes = cadastro ? partesDoFormulario(def).map((p) => ({ ...p, rotulo: t("studio.camposNovos", "Campos novos") })) : partesDoFormulario(def);
  const vivos = !cadastro && partes.some((p) => p.campos.length);
  const secoes = partes.filter((p) => p.id !== null).map((p) => ({ id: String(p.id), rotulo: p.rotulo }));
  /** O que já foi para teste ou para todos só se aposenta; o resto some de vez. */
  const jaPublicados = mesa.conjunto?.pecas.find((p) => p.chave !== "aplicativo")?.publicados ?? [];
  const fora = (def.campos ?? []).filter((/** @type {any} */ c) => c.aposentado === true);
  const mudar = async (/** @type {any[]} */ alteracoes) => {
    const problema = await mesa.mudar("modulo", alteracoes);
    if (problema) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), problema);
  };
  const retirar = async (/** @type {any} */ c) => {
    const onde = usosEmPalavras(def, c.id);
    const nota = !jaPublicados.includes(c.id) ? t("studio.retirarCampoDeVezNota", "O campo ainda não foi usado, então some de vez e não dá para trazer de volta.")
      : cadastro ? t("studio.retirarCampoDoCadastroNota", "Quando a mudança entrar em uso, ele sai da ficha e da tabela de {{nome}}. O que já foi preenchido continua guardado, e dá para trazer de volta.", { nome: cadastro.nome }) : t("studio.retirarCampoNota", "O campo sai do formulário. O que já foi gravado nele continua guardado, e dá para trazer de volta.");
    const ok = await confirmar({
      titulo: t("studio.retirarCampo", "Retirar {{campo}}?", { campo: c.rotulo }),
      descricao: [
        nota, onde ? t("studio.campoEmUso", "Ele é usado em: {{onde}}. Mude isso também, senão pode não dar para usar.", { onde }) : "",
        def.titulo?.includes(c.id) ? t("studio.saiDoNomeDoRegistro", "Ele também sai do nome do registro.") : "",
      ].filter(Boolean).join(" "),
      textoConfirmar: t("studio.retirar", "Retirar"), perigo: true,
    });
    if (ok) await mudar([{ op: "remover_campo", campo: c.id }]);
  };
  const trazer = async (/** @type {any} */ c) => {
    const outro = cadastro ? null : campoComONome(def, c.rotulo, c.id);
    if (outro) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), t("studio.jaExisteOCampo", "Já existe o campo \"{{campo}}\". Dê outro nome.", { campo: outro.rotulo }));
    else await mudar(trazerDeVolta(def, c));
  };
  const itens = (/** @type {any} */ parte, /** @type {any} */ c, /** @type {number} */ i) => {
    const [antes, depois] = [parte.campos[i - 1], parte.campos[i + 1]];
    const mover = (/** @type {string|null} */ antes_de) => mudar([{ op: "mover_campo", campo: c.id, antes_de, ...(parte.id ? { secao: parte.id } : {}) }]);
    return [
      { id: "editar", titulo: t("common.editar", "Editar"), simbolo: "pencil", fazer: () => setJanela({ campo: c, secao: parte.id }) },
      // Só cabe um número automático por módulo.
      { id: "duplicar", titulo: t("common.duplicar", "Duplicar"), simbolo: "doc.on.doc", desativado: mesa.guardando || c.tipo === "numero_automatico", fazer: () => mudar(duplicarCampo(def, c.id, copiaDe(c.rotulo))) },
      { id: "subir", titulo: t("studio.subir", "Subir"), simbolo: "arrow.up", desativado: !antes, fazer: () => mover(antes.id) },
      { id: "descer", titulo: t("studio.descer", "Descer"), simbolo: "arrow.down", desativado: !depois, fazer: () => mover(parte.campos[i + 2]?.id ?? null) },
      { id: "retirar", titulo: t("studio.retirar", "Retirar"), simbolo: "trash", destrutivo: true, fazer: () => retirar(c) },
    ];
  };
  const itensDaParte = (/** @type {{ id: string, rotulo: string }} */ s) => {
    const i = secoes.findIndex((x) => x.id === s.id);
    // Cada mudança leva todas as partes: a seguinte espera a de antes gravar, para não desfazer o que estava na fila.
    const parado = mesa.guardando;
    return [
      { id: "renomear", titulo: t("studio.renomear", "Renomear"), simbolo: "pencil", desativado: parado, fazer: () => setNaParte({ parte: s }) },
      { id: "subir", titulo: t("studio.subir", "Subir"), simbolo: "arrow.up", desativado: parado || i === 0, fazer: () => mudar(moverParte(def, s.id, -1)) },
      { id: "descer", titulo: t("studio.descer", "Descer"), simbolo: "arrow.down", desativado: parado || i === secoes.length - 1, fazer: () => mudar(moverParte(def, s.id, 1)) },
      { id: "retirar", titulo: t("studio.juntarNaOutra", "Juntar com a parte ao lado"), simbolo: "trash", desativado: parado || secoes.length < 2, fazer: () => mudar(retirarParte(def, s.id)) },
    ];
  };
  const detalhe = (/** @type {any} */ c) => [
    c.formula ? contaEmPalavras(c.formula, def.campos ?? []) : descricaoDoTipo(c, mesa.modulos),
    c.copiado_de ? t("studio.vemDe", "vem de {{campo}}", { campo: (def.campos ?? []).find((/** @type {any} */ x) => x.id === c.copiado_de.vinculo)?.rotulo ?? "" }) : "",
    c.obrigatorio === true ? t("studio.obrigatorioMinusculo", "obrigatório") : "",
    c.grupo_acesso ? t("studio.soOGrupoVe", "acesso restrito: {{grupo}}", { grupo: (def.grupos_acesso ?? []).find((/** @type {any} */ g) => g.id === c.grupo_acesso)?.nome ?? "" }) : "",
    c.somente_leitura === true && !c.copiado_de ? t("studio.soLeituraMinusculo", "só leitura") : "",
    c.obrigatorio_se && c.obrigatorio !== true ? t("studio.obrigatorioSe", "obrigatório quando: {{condicao}}", { condicao: condicaoEmPalavras(c.obrigatorio_se, def.campos ?? []) }) : "",
    c.visivel_se ? t("studio.apareceQuando", "aparece quando: {{condicao}}", { condicao: condicaoEmPalavras(c.visivel_se, def.campos ?? []) }) : "",
  ].filter(Boolean).join(" · ");
  return (
    <>
      {cadastro ? null : <Cartao titulo={t("studio.nomeCategoriaIcone", "Nome, categoria e ícone")} acao={<Botao rotulo={t("studio.alterar", "Alterar")} onClick={() => setJanela("nome")} disabled={mesa.guardando} />}>
        <Linhas><Linha nome={def.nome} detalhe={def.descricao || t("studio.semDescricao", "Sem descrição")} /></Linhas>
      </Cartao>}
      {partes.map((parte) => (
        <Cartao key={parte.id ?? "outros"} titulo={parte.rotulo} acao={(
          <div className="mk-studio__cab-acoes">
            <Botao comMais rotulo={t("studio.novoCampo", "Novo campo")} onClick={() => setJanela({ campo: null, secao: parte.id })} disabled={mesa.guardando} />
            {parte.id !== null ? <MenuDaLinha rotulo={t("studio.opcoesDaParte", "Opções da parte {{parte}}", { parte: parte.rotulo })} itens={itensDaParte({ id: String(parte.id), rotulo: parte.rotulo })} /> : null}
          </div>
        )}>
          {parte.campos.length ? (
            <Linhas>
              {parte.campos.map((c, i) => (
                <Linha
                  key={c.id}
                  testId={`studio-campo-${c.id}`}
                  nome={<>{c.rotulo}{mesa.novos.includes(c.id) ? <span className="mk-studio__etiqueta">{t("common.novo", "Novo")}</span> : null}</>}
                  detalhe={detalhe(c)}
                  itens={itens(parte, c, i)}
                  rotuloDoMenu={t("studio.opcoesDoCampo", "Opções de {{campo}}", { campo: c.rotulo })}
                />
              ))}
            </Linhas>
          ) : <Nota>{t("studio.nenhumCampo", "Nenhum campo ainda.")}</Nota>}
        </Cartao>
      ))}
      {vivos ? <div className="mk-studio__nova-parte"><Botao comMais rotulo={t("studio.novaParte", "Nova parte")} onClick={() => setNaParte({ parte: null })} disabled={mesa.guardando || secoes.length >= 12} testId="studio-nova-parte" /></div> : null}
      {cadastro ? null : <ListasDeItens mesa={/** @type {import("./useMesaDoStudio").MesaDoStudio} */ (mesa)} secoes={secoes} publicados={jaPublicados} retirarCampo={retirar} />}
      {partes.some((p) => p.campos.length) ? <QuemVeOsCampos def={def} guardando={mesa.guardando} salvar={(a) => mesa.mudar("modulo", a)} mudar={mudar} /> : null}
      {cadastro ? null : <Ligacoes def={def} modulos={mesa.modulos} guardando={mesa.guardando} mudar={mudar} aoLigar={() => setJanela({ campo: null, secao: secoes[0]?.id, tipoInicial: "vinculo" })} />}
      {fora.length ? (
        <Cartao titulo={t("studio.foraDoFormulario", "Fora do formulário")}>
          <Linhas>{fora.map((/** @type {any} */ c) => <Linha key={c.id} nome={c.rotulo} detalhe={descricaoDoTipo(c, mesa.modulos)} lado={<Botao rotulo={t("studio.trazerDeVolta", "Trazer de volta")} onClick={() => trazer(c)} disabled={mesa.guardando} />} />)}</Linhas>
        </Cartao>
      ) : null}
      {cadastro ? <JaVemNoMaike alvo={cadastro.alvo} /> : null}
      {naParte ? <JanelaDaParte nome={naParte.parte?.rotulo ?? null} salvando={mesa.guardando} salvar={(nome) => mesa.mudar("modulo", naParte.parte ? renomearParte(def, naParte.parte.id, nome) : novaParte(def, nome))} aoFechar={() => setNaParte(null)} /> : null}
      {janela === "nome" ? <JanelaDoNome mesa={/** @type {import("./useMesaDoStudio").MesaDoStudio} */ (mesa)} aoFechar={() => setJanela(null)} /> : janela ? (
        <JanelaDoCampo campo={janela.campo} definicao={def} emUso={Boolean(janela.campo) && jaPublicados.includes(janela.campo.id)} tipoInicial={janela.tipoInicial} secao={janela.secao} secoes={secoes} modulos={mesa.modulos} aceitos={cadastro ? TIPOS_DA_EXTENSAO : undefined} salvar={(a) => mesa.mudar("modulo", a)} aoFechar={() => setJanela(null)} />
      ) : null}
    </>
  );
}
