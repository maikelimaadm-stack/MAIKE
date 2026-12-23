import React from "react";
import B1Field from "@/components/cadastro/base1/B1Field";
import B1HoraPicker from "@/components/cadastro/base1/B1HoraPicker";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoDia, CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import { Botao, Nota } from "./PecasDoStudio";
import { INTEIROS_NA_TELA, tecladoDoNumero } from "@/domain/makStudio/lerNumero";
import { LIMITE_DE_CONDICOES, comCampo, comOperador, comparacoesDoCampo, condicaoPronta, montada, operadoresDoCampo, outrosParaComparar, regraVazia, semValor } from "@/domain/makStudio/condicao";
import { condicaoEmPalavras } from "@/domain/makStudio/textosDoStudio";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { casasDoCampo, tipoDe, unidadeDoCampo } from "../../../compartilhado/makStudio/tipos.js";
import { unidadeEscrita } from "../../../compartilhado/plataforma/grandezas.js";

export { condicaoPronta };
/** @typedef {import("@/domain/makStudio/condicao").Regra} Regra @typedef {import("@/domain/makStudio/condicao").Grupo} Grupo @typedef {import("@/domain/makStudio/condicao").Escolha} Escolha */
/** Ocupa a linha inteira do formulário. */
export const LINHA_TODA = Object.freeze({ gridColumn: "1 / -1" });
const DE_LISTA = ["em", "nao_em"];
const DE_DIAS = ["proximos_dias", "ultimos_dias"];

/** O nome de um bloco e o que dá para fazer com ele. @param {{ titulo: React.ReactNode, children?: React.ReactNode }} props */
export const Cabecalho = ({ titulo, children = null }) => <div className="mk-studio__conta" style={LINHA_TODA}><Nota><b>{titulo}</b></Nota>{children ? <div className="mk-studio__conta-acoes">{children}</div> : null}</div>;
/** O que fica dentro de um grupo, recuado. @param {{ children: React.ReactNode, testId?: string }} props */
export const Dentro = ({ children, testId = undefined }) => <div className="mk-studio__dentro" style={LINHA_TODA} data-testid={testId}><div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>{children}</div></div>;

/** Uma comparação: o campo, como se compara e com o quê. @param {{ regra: Regra, campos: ReadonlyArray<Record<string, any>>, rotulo: string, aoMudar: (r: Regra) => void }} props */
function Comparacao({ regra, campos, rotulo, aoMudar }) {
  const c = campos.find((x) => x.id === regra.campo);
  const base = tipoDe(c?.tipo)?.base;
  const { op, com = "" } = regra;
  const por = (/** @type {Partial<Regra>} */ dados) => aoMudar({ ...regra, ...dados });
  const operadores = operadoresDoCampo(c, campos);
  const comparacoes = c ? comparacoesDoCampo(c, op, campos) : [];
  const valor = t("studio.valor", "Valor");
  /** @param {string} nome @param {"valor"|"ate"} k */
  const escrito = (nome, k) => {
    if (base === "numero") {
      const unidade = unidadeDoCampo(/** @type {any} */ (c));
      return <CampoNumero label={unidade && unidade !== "moeda" ? `${nome} (${unidadeEscrita(unidade)})` : nome} value={regra[k] ?? ""} onChange={(/** @type {string} */ v) => por({ [k]: v })} locale={/** @type {any} */ (undefined)} limites={{ casas: casasDoCampo(/** @type {any} */ (c)), inteiros: INTEIROS_NA_TELA }} teclado={tecladoDoNumero(c)} required span={12} testId={k === "valor" ? "studio-condicao-valor" : "studio-condicao-ate"} />;
    }
    if (base === "data") return <CampoDia label={nome} value={regra[k] ?? ""} onChange={(/** @type {string} */ v) => por({ [k]: v })} required span={12} testId={k === "valor" ? "studio-condicao-valor" : "studio-condicao-ate"} />;
    if (base === "hora") return <B1Field label={nome} required span={12} hasValue><B1HoraPicker value={regra.valor} onChange={(/** @type {string} */ v) => por({ valor: v })} data-testid="studio-condicao-valor" /></B1Field>;
    return <CampoTexto label={nome} value={regra[k] ?? ""} onChange={(/** @type {string} */ v) => por({ [k]: v })} keepCase required maxLength={LIMITES.textoCurto} span={12} testId="studio-condicao-valor" />;
  };
  const oValor = () => {
    if (!c || semValor(op)) return null;
    if (base === "logico") {
      // O interruptor que ninguém tocou fica vazio e parece desligado: "Não" conta os dois. No obrigatório, a pessoa sempre responde.
      const nao = c.obrigatorio === true ? { op: "igual", valor: "nao" } : { op: "diferente", valor: "sim" };
      return <CampoSelect label={valor} value={regra.valor && (op === "diferente" ? "nao" : regra.valor)} onChange={(/** @type {string} */ v) => por(v === "nao" ? nao : { op: "igual", valor: v })} options={[{ value: "sim", label: t("common.sim", "Sim") }, { value: "nao", label: t("common.nao", "Não") }]} placeholder={t("studio.escolha", "Escolha")} required span={12} />;
    }
    if (base === "opcao") {
      const marcadas = DE_LISTA.includes(op) ? regra.lista ?? [] : [regra.valor];
      const opcoes = (c.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true || marcadas.includes(o.id)).map((/** @type {any} */ o) => ({ value: o.id, label: o.rotulo }));
      return DE_LISTA.includes(op)
        ? <B1Field label={valor} required span={12} hasValue={marcadas.length > 0}><B1MultiSelecao rotulo={valor} opcoes={opcoes} valor={marcadas} onChange={(lista) => por({ lista })} /></B1Field>
        : <CampoSelect label={valor} value={regra.valor} onChange={(/** @type {string} */ v) => por({ valor: v })} options={opcoes} placeholder={t("studio.escolha", "Escolha")} required span={12} />;
    }
    if (op === "entre") return <>{escrito(t("studio.deValor", "De"), "valor")}{escrito(t("studio.ateValor", "Até"), "ate")}</>;
    if (com === "campo") return <CampoSelect label={t("studio.outroCampo", "Outro campo")} value={regra.outro ?? ""} onChange={(/** @type {string} */ v) => por({ outro: v })} options={outrosParaComparar(c, campos).map((x) => ({ value: x.id, label: x.rotulo }))} placeholder={t("studio.escolha", "Escolha")} required span={12} />;
    if (com === "hoje") return null;
    if (com || DE_DIAS.includes(op)) return <CampoNumero label={t("studio.quantosDias", "Quantos dias")} value={regra.valor} onChange={(/** @type {string} */ v) => por({ valor: v })} locale={/** @type {any} */ (undefined)} limites={{ casas: 0, inteiros: 4 }} required span={12} testId="studio-condicao-valor" />;
    return escrito(valor, "valor");
  };
  return (
    <>
      <CampoSelect label={rotulo} value={regra.campo} onChange={(/** @type {string} */ v) => aoMudar(comCampo(v, campos))} options={campos.map((x) => ({ value: x.id, label: x.rotulo }))} placeholder={t("studio.escolha", "Escolha")} required span={12} />
      {operadores.length > 1 ? <CampoSelect label={t("studio.comparacao", "Comparação")} value={op} onChange={(/** @type {string} */ v) => aoMudar(comOperador(regra, v, campos))} options={operadores} span={12} /> : null}
      {comparacoes.length > 1 ? <CampoSelect label={t("studio.compararCom", "Comparar com")} value={com || "valor"} onChange={(/** @type {string} */ v) => aoMudar({ campo: regra.campo, op, valor: "", ...(v === "valor" ? {} : { com: v }) })} options={comparacoes} span={12} /> : null}
      {oValor()}
    </>
  );
}

/** Todas ou qualquer uma, e cada condição do grupo. @param {{ grupo: Grupo|Escolha, campos: ReadonlyArray<Record<string, any>>, aoMudar: (g: any) => void, numero?: string }} props `numero`: o do grupo, quando está dentro de outro */
function Condicoes({ grupo, campos, aoMudar, numero = "" }) {
  const partes = /** @type {any[]} */ (grupo.partes);
  const comPartes = (/** @type {any[]} */ novas) => aoMudar({ ...grupo, partes: novas });
  const por = (/** @type {number} */ i, /** @type {any} */ parte) => comPartes(partes.map((p, n) => (n === i ? parte : p)));
  const varias = partes.length > 1;
  const cabeMais = partes.length < LIMITE_DE_CONDICOES;
  return (
    <>
      {varias ? <CampoSelect label={t("studio.precisaValer", "Precisa valer")} value={grupo.junta ?? "e"} onChange={(/** @type {string} */ v) => aoMudar({ ...grupo, junta: v })} options={[{ value: "e", label: t("studio.todasAsCondicoes", "Todas as condições") }, { value: "ou", label: t("studio.qualquerUma", "Qualquer uma delas") }]} span={12} /> : null}
      {partes.map((p, i) => {
        const n = `${numero}${i + 1}`;
        const nome = p.partes ? t("studio.grupoN", "Grupo {{n}}", { n }) : t("studio.condicaoN", "Condição {{n}}", { n });
        return (
          <React.Fragment key={i}>
            {varias || p.partes ? <Cabecalho titulo={nome}>{varias ? <Botao rotulo={t("studio.tirar", "Tirar")} nome={t("studio.tirarN", "Tirar: {{nome}}", { nome })} onClick={() => comPartes(partes.filter((_, x) => x !== i))} /> : null}</Cabecalho> : null}
            {p.partes ? <Dentro><Condicoes grupo={p} campos={campos} aoMudar={(g) => por(i, g)} numero={`${n}.`} /></Dentro>
              : <Comparacao regra={p} campos={campos} rotulo={t("studio.quandoOCampo", "Quando o campo")} aoMudar={(r) => por(i, r)} />}
          </React.Fragment>
        );
      })}
      {cabeMais ? (
        <div className="mk-studio__conta" style={LINHA_TODA}>
          <div className="mk-studio__conta-acoes">
            <Botao comMais rotulo={t("studio.maisUmaCondicao", "Mais uma condição")} onClick={() => comPartes([...partes, regraVazia()])} testId={`studio-condicao-mais${numero && `-${numero.slice(0, -1)}`}`} />
            {varias && !numero ? <Botao comMais rotulo={t("studio.maisUmGrupo", "Mais um grupo")} onClick={() => comPartes([...partes, { junta: grupo.junta === "ou" ? "e" : "ou", partes: [regraVazia(), regraVazia()] }])} testId="studio-condicao-grupo" /> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Uma condição que a tela não monta: fica intacta até a pessoa pedir outra. @param {{ condicao: any, campos: ReadonlyArray<Record<string, any>>, aoRefazer: () => void }} props */
export const CondicaoPropria = ({ condicao, campos, aoRefazer }) => (
  <div className="mk-studio__conta" style={LINHA_TODA} data-testid="studio-condicao-propria">
    <Nota>{t("studio.condicaoDaConversa", "{{condicao}}. Foi montada pela conversa ou por um modelo e continua como está.", { condicao: condicaoEmPalavras(condicao, campos) })}</Nota>
    <div className="mk-studio__conta-acoes"><Botao rotulo={t("studio.montarOutra", "Montar outra")} onClick={aoRefazer} /></div>
  </div>
);

/**
 * O montador de condição: uma comparação ou várias, com "todas" ou "qualquer uma" e um nível de grupo. Vale onde houver uma
 * condição para montar; `condicaoNaTela` abre a guardada e `condicaoPronta` devolve a árvore.
 * @param {{ escolha: Escolha, campos: ReadonlyArray<Record<string, any>>, aoMudar: (e: Escolha) => void }} props
 */
export default function CondicaoDoCampo({ escolha, campos, aoMudar }) {
  const grupo = escolha.partes ? escolha : { junta: "e", partes: [escolha] };
  const pronta = condicaoPronta(escolha, campos);
  // Uma comparação só continua sendo só ela, para quem ainda lê `campo`, `op` e `valor`.
  const mudar = (/** @type {Grupo} */ g) => aoMudar(!escolha.partes && g.partes.length === 1 ? /** @type {Escolha} */ (g.partes[0]) : montada(g));
  return (
    <>
      <Condicoes grupo={/** @type {any} */ (grupo)} campos={campos} aoMudar={mudar} />
      {pronta && (pronta.e || pronta.ou) ? <div style={LINHA_TODA} data-testid="studio-condicao-frase"><Nota>{condicaoEmPalavras(pronta, campos)}</Nota></div> : null}
    </>
  );
}
