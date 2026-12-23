import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { B1CampoChave } from "@/components/cadastro/base1/B1Field";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import CondicaoDoCampo, { condicaoPronta } from "./CondicaoDoCampo";
import ContaDoCampo, { contaNaTela, contaPronta } from "./ContaDoCampo";
import { CASAS_DA_CONTA, arvoreDaConta, camposDaCondicao, camposParaConta, contaVazia, escolhaDaCondicao, medidaDaConta, parcelasDaConta } from "@/domain/makStudio/montagem";
import { condicaoEmPalavras } from "@/domain/makStudio/textosDoStudio";
import { paraTextoDeEdicao } from "@/lib/dinheiroDecimal";
import { t } from "@/lib/i18n";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";
import { comoNasce } from "../../../compartilhado/makStudio/simulado/palavras.js";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { campoAutomatico, catalogoDeTipos, tipoDe } from "../../../compartilhado/makStudio/tipos.js";

/** Lista de itens e o total dela dependem de campos dentro de campos: nascem pela conversa ou de um modelo. */
const PELA_CONVERSA = ["totalizador", "subtabela"];
const TIPOS = catalogoDeTipos().filter((x) => x.estado === "funcional" && !PELA_CONVERSA.includes(String(x.id))).map((x) => ({ value: String(x.id), label: String(x.nome) }));
/** O mesmo palpite da conversa: "Data" nasce data, "Quantidade" nasce número. @param {string} nome @param {Array<{ value: string }>} cadastros @param {readonly string[]} [aceitos] */
const palpite = (nome, cadastros, aceitos) => {
  const { tipo, alvo, ...jeito } = comoNasce(nome);
  const serve = TIPOS.some((x) => x.value === tipo) && (!aceitos || aceitos.includes(String(tipo))) && (tipo !== "vinculo" || cadastros.some((c) => c.value === alvo));
  return serve ? { tipo, alvo: alvo ?? "", jeito } : { tipo: "texto_curto", alvo: "", jeito: {} };
};
/** O número guardado, inteiro: arredondar aqui mudaria a conta de quem só trocou o nome. */
const naEdicao = (/** @type {string} */ n) => paraTextoDeEdicao(n, undefined, { casasMax: CASAS_DA_CONTA });
const igual = (/** @type {any} */ a, /** @type {any} */ b) => JSON.stringify(a) === JSON.stringify(b);
const linhas = (/** @type {string} */ s) => [...new Set(s.split("\n").map((x) => x.trim()).filter(Boolean))];

/**
 * O campo, novo ou existente, vira alterações da lista fechada.
 * @param {Record<string, any>|null} campo @param {Record<string, any>} f @param {string|undefined} secaoAtual
 */
export const alteracoesDoCampo = (campo, f, secaoAtual) => {
  const temOpcoes = ["opcao", "opcoes"].includes(String(tipoDe(f.tipo)?.base));
  const ditas = temOpcoes ? linhas(f.opcoes) : [];
  if (!campo) {
    return [{ op: "adicionar_campo", ...(f.secao ? { secao: f.secao } : {}), campo: {
      ...f.jeito, tipo: f.tipo, rotulo: f.rotulo.trim(), ...(f.obrigatorio && !campoAutomatico({ tipo: f.tipo }) ? { obrigatorio: true } : {}), ...(f.ajuda.trim() ? { ajuda: f.ajuda.trim() } : {}),
      ...f.montado, ...(f.tipo === "vinculo" ? { alvo: f.alvo } : {}), ...(temOpcoes ? { opcoes: ditas.map((rotulo, i) => ({ id: `o_${i + 1}`, rotulo })) } : {}),
    } }];
  }
  const dados = {
    ...(f.rotulo.trim() !== campo.rotulo ? { rotulo: f.rotulo.trim() } : {}), ...(f.obrigatorio !== (campo.obrigatorio === true) ? { obrigatorio: f.obrigatorio || null } : {}),
    ...(f.ajuda.trim() !== (campo.ajuda ?? "") ? { ajuda: f.ajuda.trim() || null } : {}),
    // Conta e condição: só o que mudou; o que deixou de existir sai do campo.
    ...Object.fromEntries(["formula", "grandeza", "unidade", "visivel_se"].filter((k) => Object.hasOwn(f.montado ?? {}, k) && !igual(f.montado[k] ?? null, campo[k] ?? null)).map((k) => [k, f.montado[k] ?? null])),
  };
  const antes = /** @type {any[]} */ (campo.opcoes ?? []);
  return [
    ...(Object.keys(dados).length ? [{ op: "alterar_campo", campo: campo.id, dados }] : []),
    ...ditas.filter((d) => !antes.some((o) => o.rotulo === d)).map((rotulo) => ({ op: "adicionar_opcao", campo: campo.id, opcao: { rotulo } })),
    // Opção tirada só deixa de ser oferecida: quem já a usou continua com ela.
    ...antes.filter((o) => temOpcoes && (o.inativa === true) === ditas.includes(o.rotulo)).map((o) => ({ op: "alterar_opcao", campo: campo.id, opcao: o.id, dados: { inativa: o.inativa === true ? null : true } })),
    ...(f.secao && f.secao !== secaoAtual ? [{ op: "mover_campo", campo: campo.id, antes_de: null, secao: f.secao }] : []),
  ];
};

/**
 * `definicao`: o módulo, para a conta e a condição citarem os outros campos (sem ela, a janela não as oferece); `tipoInicial`:
 * o tipo de um campo novo, quando quem abriu já sabe.
 * @param {{ campo: Record<string, any>|null, definicao?: Record<string, any>|null, tipoInicial?: string, secoes: Array<{ id: string, rotulo: string }>, secao?: string, modulos: ReadonlyMap<string, { nome: string, publicado: boolean }>,
 *   salvar: (alteracoes: any[]) => Promise<string|null>, aoFechar: () => void, aceitos?: readonly string[] }} props `aceitos`: os tipos que cabem aqui, quando não são todos
 */
export default function JanelaDoCampo({ campo, definicao = null, tipoInicial = undefined, secoes, secao = undefined, modulos, salvar, aoFechar, aceitos = undefined }) {
  const [f, setF] = useState(() => ({
    rotulo: campo?.rotulo ?? "", tipo: campo?.tipo ?? tipoInicial ?? "texto_curto", alvo: campo?.alvo ?? "", obrigatorio: campo?.obrigatorio === true, ajuda: campo?.ajuda ?? "",
    opcoes: (campo?.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true).map((/** @type {any} */ o) => o.rotulo).join("\n"), secao: secao ?? (campo ? "" : secoes[0]?.id ?? ""), jeito: /** @type {Record<string, any>} */ ({}),
  }));
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  // Depois que a pessoa escolhe o tipo, o nome não mexe mais nele.
  const [escolheuTipo, setEscolheuTipo] = useState(Boolean(campo || tipoInicial));
  const numeros = definicao ? camposParaConta(definicao, campo?.id) : [];
  const daCondicao = definicao ? camposDaCondicao(definicao, campo?.id) : [];
  // A conta ou a condição que esta tela não sabe montar fica como está, e em palavras.
  const contaDeAntes = campo?.formula ? parcelasDaConta(campo.formula) : null;
  const [conta, setConta] = useState(() => contaNaTela(contaDeAntes ?? contaVazia(), naEdicao));
  const [escolha, setEscolha] = useState(() => {
    const e = escolhaDaCondicao(campo?.visivel_se, daCondicao);
    return e && tipoDe(daCondicao.find((c) => c.id === e.campo)?.tipo)?.base === "numero" ? { ...e, valor: naEdicao(e.valor) } : e ?? { campo: "", op: "", valor: "" };
  });
  const propria = Boolean(campo?.visivel_se) && !escolha.campo;
  const [aparece, setAparece] = useState(campo?.visivel_se ? "condicao" : "sempre");
  const por = (/** @type {string} */ k) => (/** @type {any} */ v) => setF((x) => ({ ...x, [k]: v }));
  const temOpcoes = ["opcao", "opcoes"].includes(String(tipoDe(f.tipo)?.base));
  const cadastros = [
    ...Object.entries(CATALOGO_DO_MAIKE.alvos).filter(([, a]) => a.estado === "funcional").map(([value, a]) => ({ value, label: a.nome })),
    ...[...modulos].filter(([, m]) => m.publicado).map(([id, m]) => ({ value: `modulo:${id}`, label: m.nome })),
  ];
  const oferecidos = TIPOS.filter((x) => (numeros.length || x.value !== "formula") && (!aceitos || aceitos.includes(x.value)));
  const tipos = campo && !oferecidos.some((x) => x.value === campo.tipo) ? [...oferecidos, { value: campo.tipo, label: tipoDe(campo.tipo)?.nome ?? campo.tipo }] : oferecidos;

  const porNome = (/** @type {string} */ v) => setF((x) => ({ ...x, rotulo: v, ...(escolheuTipo ? {} : palpite(v, cadastros, aceitos)) }));
  const porAlvo = (/** @type {string} */ v) => { setEscolheuTipo(true); setF((x) => ({ ...x, alvo: v, jeito: {}, rotulo: x.rotulo || String(cadastros.find((c) => c.value === v)?.label ?? "") })); };
  const porTipo = (/** @type {string} */ v) => { setEscolheuTipo(true); setF((x) => ({ ...x, tipo: v, jeito: {} })); };

  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const falta = !f.rotulo.trim() ? t("studio.digaONome", "Diga o nome do campo.") : f.tipo === "vinculo" && !f.alvo ? t("studio.escolhaOCadastro", "Escolha o cadastro.") : temOpcoes && !linhas(f.opcoes).length ? t("studio.escrevaAsOpcoes", "Escreva pelo menos uma opção.") : "";
    if (falta) { setErro(falta); return; }
    /** @type {Record<string, any>} */
    const montado = {};
    if (f.tipo === "formula" && (!campo || contaDeAntes)) {
      const pronta = contaPronta(conta);
      if (!pronta) { setErro(t("studio.completeAConta", "Complete a conta: falta escolher um valor.")); return; }
      montado.formula = arvoreDaConta(pronta);
      const medida = medidaDaConta(montado.formula, numeros);
      if ("problema" in medida) { setErro(medida.problema); return; }
      for (const k of /** @type {const} */ (["grandeza", "unidade"])) if (campo || medida[k]) montado[k] = medida[k];
    }
    if (aparece === "condicao" && !propria) {
      montado.visivel_se = condicaoPronta(escolha, daCondicao);
      if (!montado.visivel_se) { setErro(t("studio.completeACondicao", "Complete quando o campo aparece.")); return; }
    } else if (aparece === "sempre" && campo) montado.visivel_se = null;
    const alteracoes = alteracoesDoCampo(campo, { ...f, montado }, secao);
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
      titulo={campo ? t("studio.alterarCampo", "Alterar campo") : t("studio.novoCampo", "Novo campo")}
      testId="studio-janela-campo"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={salvando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="studio-campo" className="tb-btn tb-btn-green" disabled={salvando}>{salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      <form id="studio-campo" onSubmit={enviar} noValidate>
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
          <CampoTexto label={t("common.nome", "Nome")} value={f.rotulo} onChange={porNome} required keepCase maxLength={LIMITES.rotulo} span={12} testId="studio-campo-nome" />
          <CampoSelect label={t("studio.tipo", "Tipo")} value={f.tipo} onChange={porTipo} options={tipos} readOnly={Boolean(campo)} required span={12} dica={campo ? t("studio.paraTrocarOTipo", "Para trocar o tipo, retire este campo e crie outro.") : undefined} />
          {f.tipo === "vinculo" ? <CampoSelect label={t("studio.cadastro", "Cadastro")} value={f.alvo} onChange={porAlvo} options={cadastros} readOnly={Boolean(campo)} required span={12} /> : null}
          {f.tipo === "formula" ? (!campo || contaDeAntes
            ? <ContaDoCampo parcelas={conta} campos={numeros} aoMudar={setConta} />
            : <p className="mk-studio__nota" style={{ gridColumn: "1 / -1" }}>{t("studio.contaDaConversa", "Esta conta foi montada pela conversa ou por um modelo. Para mudar, peça na conversa.")}</p>) : null}
          {temOpcoes ? <CampoTextoLongo label={t("studio.opcoesUmaPorLinha", "Opções, uma por linha")} value={f.opcoes} onChange={por("opcoes")} maxLength={LIMITES.textoLongo} /> : null}
          {secoes.length > 1 ? <CampoSelect label={t("studio.parteDoFormulario", "Parte do formulário")} value={f.secao} onChange={por("secao")} options={secoes.map((s) => ({ value: s.id, label: s.rotulo }))} span={12} /> : null}
          <CampoTexto label={t("studio.ajuda", "Texto de ajuda")} value={f.ajuda} onChange={por("ajuda")} keepCase maxLength={LIMITES.ajuda} span={12} />
          {campoAutomatico({ tipo: f.tipo }) ? null : <B1CampoChave label={t("studio.obrigatorio", "Obrigatório")} span={12} checked={f.obrigatorio} onChange={por("obrigatorio")} />}
          {daCondicao.length || propria ? <CampoSelect label={t("studio.aparece", "Aparece")} value={aparece} onChange={setAparece} options={[{ value: "sempre", label: t("studio.sempre", "Sempre") }, { value: "condicao", label: propria ? condicaoEmPalavras(campo?.visivel_se, definicao?.campos ?? []) : t("studio.soQuando", "Só quando…") }]} span={12} /> : null}
          {aparece === "condicao" && !propria ? <CondicaoDoCampo escolha={escolha} campos={daCondicao} aoMudar={setEscolha} /> : null}
        </div>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
