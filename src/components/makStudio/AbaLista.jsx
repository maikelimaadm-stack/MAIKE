import React from "react";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import { CampoSelect } from "@/components/gestao/GestaoFormParts";
import PreviaDaLista from "./PreviaDaLista";
import { Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import {
  camposForaDaLista, camposParaAgrupar, camposParaFiltrar, camposParaONome, camposParaSomar, colunasDaLista, ligarNaLista, mudarLista, opcoesDaOrdem, ordemDaLista, sentidosDaOrdem, trocarLugar,
} from "@/domain/makStudio/lista";
import { descricaoDoTipo } from "@/domain/makStudio/textosDoStudio";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { campoDe, camposVivos } from "../../../compartilhado/makStudio/definicao.js";
import { visoesDoModulo } from "../../../compartilhado/makStudio/tela.js";

/** @param {{ children: React.ReactNode, colunas?: 1|2 }} props */
const Escolhas = ({ children, colunas = 1 }) => <div className="mk-studio__nova-parte"><div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": colunas })}>{children}</div></div>;
const SEM_GRUPO = "#sem";
const emOpcoes = (/** @type {Record<string, any>[]} */ campos) => campos.map((c) => ({ value: String(c.id), label: String(c.rotulo) }));

/**
 * D-PROD-786 — a lista do módulo: colunas, nome do registro, ordem, filtros rápidos, somas e como ela abre (D-PROD-785).
 * @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio, usuario: { id: string, rotulo: string } }} props
 */
export default function AbaLista({ mesa, usuario }) {
  const def = /** @type {Record<string, any>} */ (mesa.modulo);
  // Cada mudança leva a lista inteira: a seguinte espera a de antes gravar, para partir dela.
  const parado = mesa.guardando;
  const mudar = async (/** @type {ReturnType<typeof mudarLista>} */ r) => {
    const problema = "problema" in r ? r.problema : await mesa.mudar("modulo", r.alteracoes);
    if (problema) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), problema);
  };
  if (!camposVivos(def).length) return <Cartao titulo={t("studio.oQueAparece", "O que aparece na lista")}><Nota>{t("studio.semCampos", "Ainda não há campos. Inclua o primeiro em Campos, ou peça na conversa.")}</Nota></Cartao>;

  const rotulo = (/** @type {string} */ id) => String(campoDe(def, id)?.rotulo ?? "");
  const detalhe = (/** @type {Record<string, any>|undefined} */ c) => (c ? [descricaoDoTipo(c, mesa.modulos), c.grupo_acesso ? t("studio.soQuemTemAcesso", "só quem tem acesso vê") : ""].filter(Boolean).join(" · ") : "");
  /** O que dá para fazer com um campo posto numa lista com ordem. @template T @param {readonly T[]} lista @param {number} i @param {(nova: T[]) => void} por @param {boolean} [ultimo] o último não sai */
  const lugar = (lista, i, por, ultimo = false) => [
    { id: "subir", titulo: t("studio.subir", "Subir"), simbolo: "arrow.up", desativado: parado || i === 0, fazer: () => por(trocarLugar(lista, i, -1)) },
    { id: "descer", titulo: t("studio.descer", "Descer"), simbolo: "arrow.down", desativado: parado || i === lista.length - 1, fazer: () => por(trocarLugar(lista, i, 1)) },
    { id: "tirar", titulo: t("studio.tirar", "Tirar"), simbolo: "trash", desativado: parado || (ultimo && lista.length === 1), fazer: () => por(lista.filter((_, n) => n !== i)) },
  ];
  const opcoesDe = (/** @type {string} */ id) => t("studio.opcoesDoCampo", "Opções de {{campo}}", { campo: rotulo(id) });

  const colunas = colunasDaLista(def);
  const porColunas = (/** @type {typeof colunas} */ novas) => void mudar(mudarLista(def, { colunas: novas }));
  const fora = camposForaDaLista(def);

  const nome = /** @type {string[]} */ (def.titulo ?? []).filter((id) => campoDe(def, id));
  const porNome = (/** @type {string[]} */ campos) => void mudar({ alteracoes: [{ op: "definir_titulo", campos }] });
  const paraONome = camposParaONome(def);

  const ordem = ordemDaLista(def);
  const sentidos = sentidosDaOrdem(def, ordem.campo);
  const porOrdem = (/** @type {string} */ campo, /** @type {string|undefined} */ direcao = undefined) => void mudar(mudarLista(def, { ordem: { campo, direcao: direcao ?? sentidosDaOrdem(def, campo)[0].value } }));

  const listagem = def.telas?.listagem ?? {};
  const chaves = (/** @type {"filtros_rapidos"|"totais"} */ onde, /** @type {Record<string, any>[]} */ campos) => (
    <Linhas>
      {campos.map((c) => (
        <Linha
          key={c.id} testId={`studio-${onde}-${c.id}`} nome={c.rotulo} detalhe={detalhe(c)}
          lado={<B1Switch checked={(listagem[onde] ?? []).includes(c.id)} onChange={(/** @type {boolean} */ v) => void mudar(ligarNaLista(def, onde, c.id, v))} disabled={parado} ariaLabel={onde === "totais" ? t("studio.somarCampo", "Somar {{campo}}", { campo: c.rotulo }) : t("studio.filtrarPor", "Filtrar por {{campo}}", { campo: c.rotulo })} />}
        />
      ))}
    </Linhas>
  );
  const [filtraveis, somaveis, grupos] = [camposParaFiltrar(def), camposParaSomar(def), camposParaAgrupar(def)];
  const { quadro, calendario } = visoesDoModulo(def, null);
  const modo = listagem.modo ?? "tabela";
  const modos = [
    { value: "tabela", label: t("studio.modoTabela", "Tabela") }, { value: "cartoes", label: t("studio.modoCartoes", "Cartões") },
    ...(quadro.length ? [{ value: "quadro", label: t("studio.modoQuadro", "Quadro, em colunas") }] : []), ...(calendario.length ? [{ value: "calendario", label: t("studio.visaoCalendario", "Calendário") }] : []),
  ];
  /** O campo que divide o quadro ou marca o dia fica guardado mesmo com a lista abrindo de outro jeito. @param {string} novo */
  const abrirEm = (novo) => void mudar(mudarLista(def, {
    modo: novo === "tabela" ? null : novo, ...(novo === "cartoes" ? {} : { agrupar: null }),
    ...(novo === "quadro" ? { quadro_por: listagem.quadro_por ?? quadro[0].id } : novo === "calendario" ? { calendario_por: listagem.calendario_por ?? calendario[0].id } : {}),
  }));

  return (
    <>
      <PreviaDaLista definicao={def} hoje={mesa.hoje} usuario={usuario} />
      <Cartao titulo={t("studio.oQueAparece", "O que aparece na lista")} testId="studio-lista-colunas">
        <Linhas>{colunas.map((c, i) => <Linha key={c.campo} testId={`studio-coluna-${c.campo}`} nome={rotulo(c.campo)} detalhe={detalhe(campoDe(def, c.campo))} itens={lugar(colunas, i, porColunas, true)} rotuloDoMenu={opcoesDe(c.campo)} />)}</Linhas>
        {fora.length ? <Escolhas><CampoSelect label={t("studio.mostrarUmCampo", "Mostrar um campo")} value="" onChange={(id) => { if (id) porColunas([...colunas, { campo: id }]); }} placeholder={t("studio.escolhaUmCampo", "Escolha um campo")} options={emOpcoes(fora)} readOnly={parado} span={12} /></Escolhas> : null}
        <Nota>{t("studio.situacaoNoFim", "A situação do registro aparece sempre, no fim.")}</Nota>
      </Cartao>
      <Cartao titulo={t("studio.nomeDeCadaRegistro", "Nome de cada registro")} testId="studio-lista-nome">
        <Nota>{nome.length ? t("studio.nomeDeCadaRegistroNota", "Estes campos, juntos, dizem de qual registro se trata na busca, no celular e em outros módulos.") : t("studio.nomePeloNumero", "Hoje cada registro se chama pelo nome do módulo e o número dele. Escolha um campo para dar um nome melhor.")}</Nota>
        {nome.length ? <Linhas>{nome.map((id, i) => <Linha key={id} testId={`studio-nome-${id}`} nome={rotulo(id)} detalhe={detalhe(campoDe(def, id))} itens={lugar(nome, i, porNome)} rotuloDoMenu={t("studio.opcoesNoNome", "Opções de {{campo}} no nome", { campo: rotulo(id) })} />)}</Linhas> : null}
        {paraONome.length && nome.length < LIMITES.camposNoTitulo ? <Escolhas><CampoSelect label={t("studio.usarNoNome", "Usar no nome")} value="" onChange={(id) => { if (id) porNome([...nome, id]); }} placeholder={t("studio.escolhaUmCampo", "Escolha um campo")} options={emOpcoes(paraONome)} readOnly={parado} span={12} /></Escolhas> : null}
        {nome.length >= LIMITES.camposNoTitulo ? <Nota>{t("studio.nomeCheio", "O nome usa até {{maximo}} campos. Tire um para usar outro.", { maximo: LIMITES.camposNoTitulo })}</Nota> : null}
        {camposVivos(def).some((c) => c.grupo_acesso) ? <Nota>{t("studio.nomeSemRestrito", "Campo de acesso restrito não entra, porque o nome aparece para todos.")}</Nota> : null}
      </Cartao>
      <Cartao titulo={t("studio.ordem", "Ordem")} testId="studio-lista-ordem">
        <Escolhas colunas={2}>
          <CampoSelect label={t("studio.ordenarPor", "Ordenar por")} value={ordem.campo} onChange={(campo) => { if (campo !== ordem.campo) porOrdem(campo); }} options={opcoesDaOrdem(def)} readOnly={parado} span={6} />
          <CampoSelect label={t("studio.emQueOrdem", "Em que ordem")} value={ordem.direcao} onChange={(direcao) => { if (direcao !== ordem.direcao) porOrdem(ordem.campo, direcao); }} options={sentidos} readOnly={parado} span={6} />
        </Escolhas>
      </Cartao>
      {filtraveis.length ? (
        <Cartao titulo={t("studio.filtrosRapidos", "Filtros rápidos")} testId="studio-lista-filtros">
          <Nota>{t("studio.filtrosRapidosNota", "Ficam em cima da lista, para achar um registro com um toque.")}</Nota>
          {chaves("filtros_rapidos", filtraveis)}
        </Cartao>
      ) : null}
      {somaveis.length ? (
        <Cartao titulo={t("studio.somarNoRodape", "Somar no rodapé")} testId="studio-lista-somas">
          <Nota>{t("studio.somarNoRodapeNota", "No computador, a soma dos registros que estão à vista aparece embaixo da lista.")}</Nota>
          {chaves("totais", somaveis)}
        </Cartao>
      ) : null}
      <Cartao titulo={t("studio.comoAListaAbre", "Como a lista abre")} testId="studio-lista-modo">
        <Nota>{t("studio.comoAListaAbreNota", "Quem usa pode trocar, e o aparelho lembra a escolha. No celular, a tabela e os cartões aparecem em linhas.")}</Nota>
        <Escolhas colunas={2}>
          <CampoSelect label={t("studio.abrirEm", "Abrir em")} value={modo} onChange={(v) => { if (v !== modo) abrirEm(v); }} options={modos} readOnly={parado} span={6} />
          {modo === "quadro" ? <CampoSelect label={t("studio.umaColunaPara", "Uma coluna para cada")} value={listagem.quadro_por ?? ""} onChange={(id) => void mudar(mudarLista(def, { quadro_por: id }))} options={emOpcoes(quadro)} readOnly={parado} span={6} /> : null}
          {modo === "calendario" ? <CampoSelect label={t("studio.noDiaDe", "No dia de")} value={listagem.calendario_por ?? ""} onChange={(id) => void mudar(mudarLista(def, { calendario_por: id }))} options={emOpcoes(calendario)} readOnly={parado} span={6} /> : null}
          {modo === "cartoes" && grupos.length ? <CampoSelect label={t("studio.agruparPor", "Agrupar por")} dica={t("studio.agruparPorNota", "Vale nos cartões e no celular. Na tabela, a lista fica sem grupos.")} value={listagem.agrupar ?? SEM_GRUPO} onChange={(id) => void mudar(mudarLista(def, { agrupar: id === SEM_GRUPO ? null : id }))} options={[{ value: SEM_GRUPO, label: t("studio.naoAgrupar", "Não agrupar") }, ...emOpcoes(grupos)]} readOnly={parado} span={6} /> : null}
        </Escolhas>
      </Cartao>
    </>
  );
}
