import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { B1CampoChave } from "@/components/cadastro/base1/B1Field";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import CondicaoDoCampo, { condicaoPronta } from "./CondicaoDoCampo";
import ContaDoCampo, { DataDoCampo, contaNaTela, contaPronta } from "./ContaDoCampo";
import { Nota } from "./PecasDoStudio";
import { TIPOS_DO_ITEM, alteracoesDoCampoDoItem, comoNasceNoItem, dependeDe, dependenciasPossiveis, opcaoRepetida, unidadePadrao, unidadesDoTipo } from "@/domain/makStudio/listaDeItens";
import { CASAS_DA_CONTA, arvoreDaConta, arvoreDaData, camposDaCondicao, camposParaConta, campoComONome, contaVazia, dadosDaConta, dataNaTela, dataVazia, escolhaDaCondicao, medidaDaConta, parcelasDaConta } from "@/domain/makStudio/montagem";
import { condicaoEmPalavras } from "@/domain/makStudio/textosDoStudio";
import { paraTextoDeEdicao } from "@/lib/dinheiroDecimal";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";
import { campoAutomatico, casasDoCampo, tipoDe } from "../../../compartilhado/makStudio/tipos.js";

const naEdicao = (/** @type {string} */ n) => paraTextoDeEdicao(n, undefined, { casasMax: CASAS_DA_CONTA });
/** A lista de escolha não oferece valor vazio. */
const PADRAO = "padrao";
const baseDe = (/** @type {string} */ tipo) => String(tipoDe(tipo)?.base);

/**
 * Um campo de dentro de uma lista de itens. A conta e a condição só enxergam o próprio item.
 * @param {{ lista: Record<string, any>, campo: Record<string, any>|null, publicado: boolean, modulos: ReadonlyMap<string, { nome: string, publicado: boolean }>, salvar: (alteracoes: any[]) => Promise<string|null>, aoFechar: () => void }} props
 *   `publicado`: já saiu numa versão, e a unidade não muda mais
 */
export default function JanelaDoCampoDoItem({ lista, campo, publicado, modulos, salvar, aoFechar }) {
  const [f, setF] = useState(() => ({
    rotulo: campo?.rotulo ?? "", tipo: campo?.tipo ?? "texto_curto", alvo: campo?.alvo ?? "", obrigatorio: campo?.obrigatorio === true, ajuda: campo?.ajuda ?? "",
    opcoes: (campo?.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true).map((/** @type {any} */ o) => o.rotulo).join("\n"),
    unidade: campo?.unidade ?? unidadePadrao(campo?.tipo ?? ""), casas: Number.isInteger(campo?.casas) ? String(campo?.casas) : "", depende: dependeDe(campo),
  }));
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  // Depois que a pessoa escolhe o tipo, o nome não mexe mais nele.
  const [escolheuTipo, setEscolheuTipo] = useState(Boolean(campo));
  const numeros = camposParaConta(lista, campo?.id);
  const daCondicao = camposDaCondicao(lista, campo?.id);
  // A conta ou a condição que esta tela não sabe montar fica como está.
  const contaDeAntes = campo?.tipo === "formula" && campo.formula ? parcelasDaConta(campo.formula) : null;
  const dataDeAntes = campo?.tipo === "data_calculada" ? dataNaTela(campo.formula, naEdicao) : null;
  const [dataDaConta, setDataDaConta] = useState(() => dataDeAntes ?? dataVazia());
  const temData = numeros.some((c) => tipoDe(c.tipo)?.base === "data");
  const [conta, setConta] = useState(() => contaNaTela(contaDeAntes ?? contaVazia(), naEdicao));
  const [escolha, setEscolha] = useState(() => {
    const e = escolhaDaCondicao(campo?.visivel_se, daCondicao);
    return e && baseDe(daCondicao.find((c) => c.id === e.campo)?.tipo) === "numero" ? { ...e, valor: naEdicao(e.valor) } : e ?? { campo: "", op: "", valor: "" };
  });
  const propria = Boolean(campo?.visivel_se) && !escolha.campo;
  const [aparece, setAparece] = useState(campo?.visivel_se ? "condicao" : "sempre");
  const por = (/** @type {string} */ k) => (/** @type {any} */ v) => setF((x) => ({ ...x, [k]: v }));
  const porOuPadrao = (/** @type {string} */ k) => (/** @type {string} */ v) => por(k)(v === PADRAO ? "" : v);

  const temOpcoes = ["opcao", "opcoes"].includes(baseDe(f.tipo));
  const temOpcaoEscrita = (/** @type {string} */ s) => s.split("\n").some((x) => x.trim());
  const cadastros = [
    ...Object.entries(CATALOGO_DO_MAIKE.alvos).filter(([, a]) => a.estado === "funcional").map(([value, a]) => ({ value, label: a.nome })),
    ...[...modulos].filter(([, m]) => m.publicado).map(([id, m]) => ({ value: `modulo:${id}`, label: m.nome })),
  ];
  const oferecidos = TIPOS_DO_ITEM.filter((x) => (numeros.length || x.value !== "formula") && (temData || x.value !== "data_calculada"));
  const tipos = oferecidos.some((x) => x.value === f.tipo) ? oferecidos : [...oferecidos, { value: f.tipo, label: tipoDe(f.tipo)?.nome ?? f.tipo }];
  const unidades = unidadesDoTipo(f.tipo);
  const dependencias = f.tipo === "vinculo" ? dependenciasPossiveis(lista, f.alvo, campo?.id) : [];
  const nasce = (/** @type {{ tipo: string, alvo?: string, casas?: number, unidade?: string }} */ c) => ({ tipo: c.tipo, alvo: c.alvo ?? "", unidade: c.unidade ?? unidadePadrao(c.tipo), casas: c.casas === undefined ? "" : String(c.casas), depende: "" });
  const porNome = (/** @type {string} */ v) => setF((x) => ({ ...x, rotulo: v, ...(escolheuTipo || temOpcaoEscrita(x.opcoes) ? {} : nasce(/** @type {any} */ (comoNasceNoItem(v)))) }));
  const porTipo = (/** @type {string} */ v) => { setEscolheuTipo(true); setF((x) => ({ ...x, ...nasce({ tipo: v }) })); };
  const porAlvo = (/** @type {string} */ v) => { setEscolheuTipo(true); setF((x) => ({ ...x, alvo: v, depende: "", rotulo: x.rotulo || String(cadastros.find((c) => c.value === v)?.label ?? "") })); };

  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const outro = f.rotulo.trim() && f.rotulo.trim() !== campo?.rotulo ? campoComONome(lista, f.rotulo, campo?.id) : null;
    const falta = !f.rotulo.trim() ? t("studio.digaONome", "Diga o nome do campo.") : f.tipo === "vinculo" && !f.alvo ? t("studio.escolhaOCadastro", "Escolha o cadastro.")
      : temOpcoes && !temOpcaoEscrita(f.opcoes) ? t("studio.escrevaAsOpcoes", "Escreva pelo menos uma opção.") : temOpcoes && opcaoRepetida(f.opcoes) ? t("studio.opcaoRepetida", "A opção \"{{opcao}}\" está repetida.", { opcao: String(opcaoRepetida(f.opcoes)) }) : outro ? t("studio.jaExisteOCampo", "Já existe o campo \"{{campo}}\". Dê outro nome.", { campo: outro.rotulo }) : "";
    if (falta) { setErro(falta); return; }
    /** @type {Record<string, any>} */
    const montado = {};
    if (f.tipo === "formula" && (!campo || contaDeAntes)) {
      const pronta = contaPronta(conta);
      if (!pronta) { setErro(t("studio.completeAConta", "Complete a conta: falta escolher um valor.")); return; }
      const arvore = arvoreDaConta(pronta);
      const medida = medidaDaConta(arvore, numeros);
      if ("problema" in medida) { setErro(medida.problema); return; }
      Object.assign(montado, dadosDaConta(campo, arvore, medida, numeros));
    }
    if (f.tipo === "data_calculada" && (!campo || dataDeAntes)) {
      const pronta = arvoreDaData(dataDaConta, numeros);
      if ("problema" in pronta) { setErro(pronta.problema); return; }
      montado.formula = pronta.arvore;
    }
    if (aparece === "condicao" && !propria) {
      montado.visivel_se = condicaoPronta(escolha, daCondicao);
      if (!montado.visivel_se) { setErro(t("studio.completeACondicao", "Complete quando o campo aparece.")); return; }
    } else if (aparece === "sempre" && campo) montado.visivel_se = null;
    const alteracoes = alteracoesDoCampoDoItem(lista, campo, { ...f, montado });
    if (!alteracoes.length) { aoFechar(); return; }
    setSalvando(true);
    const problema = await salvar(alteracoes);
    setSalvando(false);
    if (problema) setErro(problema); else aoFechar();
  };
  return (
    <B1Janela
      aberto
      onFechar={aoFechar}
      podeFechar={!salvando}
      titulo={campo ? t("studio.alterarCampoDoItem", "Alterar campo do item") : t("studio.novoCampoDoItem", "Novo campo do item")}
      testId="studio-janela-item"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={salvando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="studio-item" className="tb-btn tb-btn-green" disabled={salvando}>{salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      <form id="studio-item" onSubmit={enviar} noValidate>
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
          <CampoTexto label={t("common.nome", "Nome")} value={f.rotulo} onChange={porNome} required keepCase maxLength={LIMITES.rotulo} span={12} testId="studio-item-nome" />
          <CampoSelect label={t("studio.tipo", "Tipo")} value={f.tipo} onChange={porTipo} options={tipos} readOnly={Boolean(campo)} required span={12} dica={campo ? t("studio.paraTrocarOTipo", "Para trocar o tipo, retire este campo e crie outro.") : undefined} />
          {f.tipo === "vinculo" ? <CampoSelect label={t("studio.cadastro", "Cadastro")} value={f.alvo} onChange={porAlvo} options={cadastros} readOnly={Boolean(campo)} required span={12} /> : null}
          {dependencias.length || f.depende ? <CampoSelect label={t("studio.soOQueServePara", "Só mostrar o que serve para")} value={f.depende || PADRAO} onChange={porOuPadrao("depende")} options={[{ value: PADRAO, label: t("studio.mostrarTodos", "Mostrar todos") }, ...dependencias]} span={12} /> : null}
          {f.tipo === "formula" ? (!campo || contaDeAntes ? <ContaDoCampo parcelas={conta} campos={numeros} aoMudar={setConta} casas={casasDoCampo({ tipo: f.tipo, ...(f.casas === "" ? {} : { casas: Number(f.casas) }) })} />
            : <div style={{ gridColumn: "1 / -1" }}><Nota>{t("studio.contaDaConversa", "Esta conta foi montada pela conversa ou por um modelo. Para mudar, peça na conversa.")}</Nota></div>) : null}
          {f.tipo === "data_calculada" ? (!campo || dataDeAntes ? <DataDoCampo data={dataDaConta} campos={numeros} aoMudar={setDataDaConta} />
            : <div style={{ gridColumn: "1 / -1" }}><Nota>{t("studio.contaDaConversa", "Esta conta foi montada pela conversa ou por um modelo. Para mudar, peça na conversa.")}</Nota></div>) : null}
          {temOpcoes ? <CampoTextoLongo label={t("studio.opcoesUmaPorLinha", "Opções, uma por linha")} value={f.opcoes} onChange={por("opcoes")} maxLength={LIMITES.textoLongo} /> : null}
          {unidades.length ? <CampoSelect label={t("studio.unidadeDoItem", "Unidade")} value={f.unidade} onChange={por("unidade")} options={(unidades.includes(f.unidade) ? unidades : [...unidades, f.unidade]).map((u) => ({ value: u, label: u }))} readOnly={publicado} span={12} dica={publicado ? t("studio.unidadeFixa", "Este campo já foi usado: outra unidade mudaria o sentido dos números gravados.") : undefined} /> : null}
          {baseDe(f.tipo) === "numero" && f.tipo !== "inteiro" ? <CampoSelect label={t("studio.casasDoItem", "Casas decimais")} value={f.casas || PADRAO} onChange={porOuPadrao("casas")} options={[{ value: PADRAO, label: t("studio.casasDeSempre", "As de sempre para este tipo") }, ...[0, 1, 2, 3, 4].map((n) => ({ value: String(n), label: String(n) })), ...(Number(f.casas) > 4 ? [{ value: f.casas, label: f.casas }] : [])]} span={12} /> : null}
          <CampoTexto label={t("studio.ajuda", "Texto de ajuda")} value={f.ajuda} onChange={por("ajuda")} keepCase maxLength={LIMITES.ajuda} span={12} />
          {campoAutomatico({ tipo: f.tipo }) ? null : <B1CampoChave label={t("studio.obrigatorio", "Obrigatório")} span={12} checked={f.obrigatorio} onChange={por("obrigatorio")} />}
          {daCondicao.length || propria ? <CampoSelect label={t("studio.aparece", "Aparece")} value={aparece} onChange={setAparece} options={[{ value: "sempre", label: t("studio.sempre", "Sempre") }, { value: "condicao", label: propria ? condicaoEmPalavras(campo?.visivel_se, lista.campos ?? []) : t("studio.soQuando", "Só quando…") }]} span={12} /> : null}
          {aparece === "condicao" && !propria ? <CondicaoDoCampo escolha={escolha} campos={daCondicao} aoMudar={setEscolha} /> : null}
        </div>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
