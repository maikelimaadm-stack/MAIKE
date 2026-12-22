import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { B1CampoChave } from "@/components/cadastro/base1/B1Field";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import { t } from "@/lib/i18n";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";
import { comoNasce } from "../../../compartilhado/makStudio/simulado/palavras.js";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { campoAutomatico, catalogoDeTipos, tipoDe } from "../../../compartilhado/makStudio/tipos.js";

/** Conta, total e lista de itens dependem de outros campos: nascem pela conversa ou de um modelo. */
const PELA_CONVERSA = ["formula", "totalizador", "subtabela"];
const TIPOS = catalogoDeTipos().filter((x) => x.estado === "funcional" && !PELA_CONVERSA.includes(String(x.id))).map((x) => ({ value: String(x.id), label: String(x.nome) }));
/** O mesmo palpite da conversa: "Data" nasce data, "Quantidade" nasce número. @param {string} nome @param {Array<{ value: string }>} cadastros @param {readonly string[]} [aceitos] */
const palpite = (nome, cadastros, aceitos) => {
  const { tipo, alvo, ...jeito } = comoNasce(nome);
  const serve = TIPOS.some((x) => x.value === tipo) && (!aceitos || aceitos.includes(String(tipo))) && (tipo !== "vinculo" || cadastros.some((c) => c.value === alvo));
  return serve ? { tipo, alvo: alvo ?? "", jeito } : { tipo: "texto_curto", alvo: "", jeito: {} };
};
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
      ...(f.tipo === "vinculo" ? { alvo: f.alvo } : {}), ...(temOpcoes ? { opcoes: ditas.map((rotulo, i) => ({ id: `o_${i + 1}`, rotulo })) } : {}),
    } }];
  }
  const dados = {
    ...(f.rotulo.trim() !== campo.rotulo ? { rotulo: f.rotulo.trim() } : {}), ...(f.obrigatorio !== (campo.obrigatorio === true) ? { obrigatorio: f.obrigatorio || null } : {}),
    ...(f.ajuda.trim() !== (campo.ajuda ?? "") ? { ajuda: f.ajuda.trim() || null } : {}),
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
 * @param {{ campo: Record<string, any>|null, secoes: Array<{ id: string, rotulo: string }>, secao?: string, modulos: ReadonlyMap<string, { nome: string, publicado: boolean }>,
 *   salvar: (alteracoes: any[]) => Promise<string|null>, aoFechar: () => void, aceitos?: readonly string[] }} props `aceitos`: os tipos que cabem aqui, quando não são todos
 */
export default function JanelaDoCampo({ campo, secoes, secao = undefined, modulos, salvar, aoFechar, aceitos = undefined }) {
  const [f, setF] = useState(() => ({
    rotulo: campo?.rotulo ?? "", tipo: campo?.tipo ?? "texto_curto", alvo: campo?.alvo ?? "", obrigatorio: campo?.obrigatorio === true, ajuda: campo?.ajuda ?? "",
    opcoes: (campo?.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true).map((/** @type {any} */ o) => o.rotulo).join("\n"), secao: secao ?? (campo ? "" : secoes[0]?.id ?? ""), jeito: /** @type {Record<string, any>} */ ({}),
  }));
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  // Depois que a pessoa escolhe o tipo, o nome não mexe mais nele.
  const [escolheuTipo, setEscolheuTipo] = useState(Boolean(campo));
  const por = (/** @type {string} */ k) => (/** @type {any} */ v) => setF((x) => ({ ...x, [k]: v }));
  const temOpcoes = ["opcao", "opcoes"].includes(String(tipoDe(f.tipo)?.base));
  const cadastros = [
    ...Object.entries(CATALOGO_DO_MAIKE.alvos).filter(([, a]) => a.estado === "funcional").map(([value, a]) => ({ value, label: a.nome })),
    ...[...modulos].filter(([, m]) => m.publicado).map(([id, m]) => ({ value: `modulo:${id}`, label: m.nome })),
  ];
  const cabem = aceitos ? TIPOS.filter((x) => aceitos.includes(x.value)) : TIPOS;
  const tipos = campo && !cabem.some((x) => x.value === campo.tipo) ? [...cabem, { value: campo.tipo, label: tipoDe(campo.tipo)?.nome ?? campo.tipo }] : cabem;

  const porNome = (/** @type {string} */ v) => setF((x) => ({ ...x, rotulo: v, ...(escolheuTipo ? {} : palpite(v, cadastros, aceitos)) }));
  const porAlvo = (/** @type {string} */ v) => { setEscolheuTipo(true); setF((x) => ({ ...x, alvo: v, jeito: {} })); };
  const porTipo = (/** @type {string} */ v) => { setEscolheuTipo(true); setF((x) => ({ ...x, tipo: v, jeito: {} })); };

  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const falta = !f.rotulo.trim() ? t("studio.digaONome", "Diga o nome do campo.") : f.tipo === "vinculo" && !f.alvo ? t("studio.escolhaOCadastro", "Escolha o cadastro.") : temOpcoes && !linhas(f.opcoes).length ? t("studio.escrevaAsOpcoes", "Escreva pelo menos uma opção.") : "";
    if (falta) { setErro(falta); return; }
    const alteracoes = alteracoesDoCampo(campo, f, secao);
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
          {temOpcoes ? <CampoTextoLongo label={t("studio.opcoesUmaPorLinha", "Opções, uma por linha")} value={f.opcoes} onChange={por("opcoes")} maxLength={LIMITES.textoLongo} /> : null}
          {secoes.length > 1 ? <CampoSelect label={t("studio.parteDoFormulario", "Parte do formulário")} value={f.secao} onChange={por("secao")} options={secoes.map((s) => ({ value: s.id, label: s.rotulo }))} span={12} /> : null}
          <CampoTexto label={t("studio.ajuda", "Texto de ajuda")} value={f.ajuda} onChange={por("ajuda")} keepCase maxLength={LIMITES.ajuda} span={12} />
          {campoAutomatico({ tipo: f.tipo }) ? null : <B1CampoChave label={t("studio.obrigatorio", "Obrigatório")} span={12} checked={f.obrigatorio} onChange={por("obrigatorio")} />}
        </div>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
