import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { B1CampoChave } from "@/components/cadastro/base1/B1Field";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import AjustesDoCampo from "./AjustesDoCampo";
import OpcoesDoCampo from "./OpcoesDoCampo";
import { Botao, Nota } from "./PecasDoStudio";
import CondicaoDoCampo, { condicaoPronta } from "./CondicaoDoCampo";
import ContaDoCampo, { DataDoCampo, contaNaTela, contaPronta } from "./ContaDoCampo";
import { CASAS_DA_CONTA, arvoreDaConta, arvoreDaData, camposDaCondicao, camposParaConta, campoComONome, contaVazia, dadosDaConta, dataNaTela, dataVazia, escolhaDaCondicao, medidaDaConta, parcelasDaConta } from "@/domain/makStudio/montagem";
import { GRUPO_NOVO, ajustesNaTela, alteracoesDaLista, alteracoesDasOpcoes, arrumarOpcoes, dadosDosAjustes, grupoNovo, opcoesDoTexto, opcoesNaTela, quemVeDepois, temOpcoes as temOpcoesNoTipo } from "@/domain/makStudio/campoCompleto";
import { condicaoEmPalavras } from "@/domain/makStudio/textosDoStudio";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { paraTextoDeEdicao } from "@/lib/dinheiroDecimal";
import { notifyInfo } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";
import { OPERACOES_DO_MODULO, aplicarNaDefinicao } from "../../../compartilhado/makStudio/alteracoes.js";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";
import { comoNasce } from "../../../compartilhado/makStudio/simulado/palavras.js";
import { LIMITES, iguais, novoIdDe } from "../../../compartilhado/makStudio/constantes.js";
import { campoAutomatico, catalogoDeTipos, tipoDe } from "../../../compartilhado/makStudio/tipos.js";

const Abrir = ICONE_DO_CONTROLE.setaAbaixo.web;
const Fechar = ICONE_DO_CONTROLE.setaAcima.web;
/** Lista de itens e o total dela dependem de campos dentro de campos: têm janelas próprias (`ListasDeItens`). */
const PELA_CONVERSA = ["totalizador", "subtabela"];
const TIPOS = catalogoDeTipos().filter((x) => x.estado === "funcional" && !x.apelido && !PELA_CONVERSA.includes(String(x.id))).map((x) => ({ value: String(x.id), label: String(x.nome) }));
/** O mesmo palpite da conversa: "Data" nasce data, "Quantidade" nasce número. @param {string} nome @param {Array<{ value: string }>} cadastros @param {readonly string[]} [aceitos] */
const palpite = (nome, cadastros, aceitos) => {
  const { tipo, alvo, ...jeito } = comoNasce(nome);
  const serve = TIPOS.some((x) => x.value === tipo) && (!aceitos || aceitos.includes(String(tipo))) && (tipo !== "vinculo" || cadastros.some((c) => c.value === alvo));
  return serve ? { tipo, alvo: alvo ?? "", jeito } : { tipo: "texto_curto", alvo: "", jeito: {} };
};
/** O número guardado, inteiro: arredondar aqui mudaria a conta de quem só trocou o nome. */
const naEdicao = (/** @type {string} */ n) => paraTextoDeEdicao(n, undefined, { casasMax: CASAS_DA_CONTA });
/** Vários cadastros num campo são uma lista: a condição do motor não os lê. */
const umaEscolha = (/** @type {any} */ c) => c.multiplo !== true;
/** A condição guardada como a tela a edita; vazia quando não há, ou quando é mais do que ela monta. @param {any} cond @param {readonly Record<string, any>[]} campos */
const condicaoNaTela = (cond, campos) => {
  const e = escolhaDaCondicao(cond, campos);
  return e && tipoDe(campos.find((c) => c.id === e.campo)?.tipo)?.base === "numero" ? { ...e, valor: naEdicao(e.valor) } : e ?? { campo: "", op: "", valor: "" };
};

/**
 * O campo, novo ou existente, vira alterações da lista fechada.
 * @param {Record<string, any>|null} campo
 * @param {Record<string, any>} f `opcoes`: já conferidas (`arrumarOpcoes`); `montado`: o resto do campo, em que `null` tira a chave
 * @param {string|null|undefined} secaoAtual
 */
export const alteracoesDoCampo = (campo, f, secaoAtual) => {
  const comOpcoes = temOpcoesNoTipo({ tipo: f.tipo });
  const montado = Object.entries(f.montado ?? {});
  if (!campo) {
    return [{ op: "adicionar_campo", ...(f.secao ? { secao: f.secao } : {}), campo: {
      ...f.jeito, tipo: f.tipo, rotulo: f.rotulo.trim(), ...(f.obrigatorio && !campoAutomatico({ tipo: f.tipo }) ? { obrigatorio: true } : {}), ...(f.ajuda.trim() ? { ajuda: f.ajuda.trim() } : {}),
      ...(f.tipo === "vinculo" ? { alvo: f.alvo } : {}), ...(comOpcoes ? { opcoes: f.opcoes.map((/** @type {any} */ { id, rotulo, cor }) => ({ id, rotulo, ...(cor ? { cor } : {}) })) } : {}),
      ...Object.fromEntries(montado.map(([k, v]) => [k, v ?? undefined])),
    } }];
  }
  const dados = {
    ...(f.rotulo.trim() !== campo.rotulo ? { rotulo: f.rotulo.trim() } : {}), ...(f.obrigatorio !== (campo.obrigatorio === true) ? { obrigatorio: f.obrigatorio || null } : {}),
    ...(f.ajuda.trim() !== (campo.ajuda ?? "") ? { ajuda: f.ajuda.trim() || null } : {}),
    // Só o que mudou; o que deixou de existir sai do campo.
    ...Object.fromEntries(montado.filter(([k, v]) => !iguais(v ?? null, campo[k] ?? null)).map(([k, v]) => [k, v ?? null])),
  };
  return [
    ...(Object.keys(dados).length ? [{ op: "alterar_campo", campo: campo.id, dados }] : []),
    ...(comOpcoes ? alteracoesDasOpcoes(campo, f.opcoes) : []),
    ...(f.secao && f.secao !== secaoAtual ? [{ op: "mover_campo", campo: campo.id, antes_de: null, secao: f.secao }] : []),
  ];
};

/**
 * `definicao`: o módulo, para a conta e a condição citarem os outros campos (sem ela, a janela não as oferece); `tipoInicial`:
 * o tipo de um campo novo, quando quem abriu já sabe.
 * @param {{ campo: Record<string, any>|null, definicao?: Record<string, any>|null, tipoInicial?: string, secoes: Array<{ id: string, rotulo: string }>, secao?: string|null, modulos: ReadonlyMap<string, { nome: string, publicado: boolean }>,
 *   salvar: (alteracoes: any[]) => Promise<string|null>, aoFechar: () => void, aceitos?: readonly string[], emUso?: boolean }} props `aceitos`: os tipos que cabem num cadastro do sistema, quando é nele; `emUso`: o campo já foi publicado; `secao` nula: em "Outros dados", fora das partes
 */
export default function JanelaDoCampo({ campo, definicao = null, tipoInicial = undefined, secoes, secao = undefined, modulos, salvar, aoFechar, aceitos = undefined, emUso = false }) {
  const [f, setF] = useState(() => ({
    rotulo: campo?.rotulo ?? "", tipo: campo?.tipo ?? tipoInicial ?? "texto_curto", alvo: campo?.alvo ?? "", obrigatorio: campo?.obrigatorio === true, ajuda: campo?.ajuda ?? "",
    opcoes: "", lista: campo ? opcoesNaTela(campo) : null, secao: secao ?? (campo || secao === null ? "" : secoes[0]?.id ?? ""), jeito: /** @type {Record<string, any>} */ ({}),
  }));
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  // Depois que a pessoa escolhe o tipo, o nome não mexe mais nele.
  const [escolheuTipo, setEscolheuTipo] = useState(Boolean(campo || tipoInicial));
  const numeros = definicao ? camposParaConta(definicao, campo?.id) : [];
  const daCondicao = definicao ? camposDaCondicao(definicao, campo?.id).filter(umaEscolha) : [];
  // A conta ou a condição que esta tela não sabe montar fica como está, e em palavras.
  const contaDeAntes = campo?.tipo === "formula" && campo.formula ? parcelasDaConta(campo.formula) : null;
  const dataDeAntes = campo?.tipo === "data_calculada" ? dataNaTela(campo.formula, naEdicao) : null;
  const [dataDaConta, setDataDaConta] = useState(() => dataDeAntes ?? dataVazia());
  const temData = numeros.some((c) => tipoDe(c.tipo)?.base === "data");
  const [conta, setConta] = useState(() => contaNaTela(contaDeAntes ?? contaVazia(), naEdicao));
  const [escolha, setEscolha] = useState(() => condicaoNaTela(campo?.visivel_se, daCondicao));
  const propria = Boolean(campo?.visivel_se) && !escolha.campo;
  const [aparece, setAparece] = useState(campo?.visivel_se ? "condicao" : "sempre");
  const [exigida, setExigida] = useState(() => condicaoNaTela(campo?.obrigatorio_se, daCondicao));
  const exigePropria = campo?.obrigatorio_se && !exigida.campo ? campo.obrigatorio_se : null;
  const [exige, setExige] = useState(Boolean(campo?.obrigatorio_se));
  const [ajustes, setAjustes] = useState(() => ajustesNaTela(campo ?? { tipo: f.tipo, alvo: f.alvo }, definicao));
  const [mais, setMais] = useState(false);
  const por = (/** @type {string} */ k) => (/** @type {any} */ v) => setF((x) => ({ ...x, [k]: v }));
  const temOpcoes = temOpcoesNoTipo({ tipo: f.tipo });
  /** O campo de antes; no que nasce, o tipo e o que o nome dele já sugeriu. */
  const deAntes = campo ?? { ...f.jeito, tipo: f.tipo, ...(f.tipo === "vinculo" ? { alvo: f.alvo } : {}) };
  const opcoes = f.lista ?? opcoesDoTexto(f.opcoes);
  const cadastros = [
    ...Object.entries(CATALOGO_DO_MAIKE.alvos).filter(([, a]) => a.estado === "funcional").map(([value, a]) => ({ value, label: a.nome })),
    ...[...modulos].filter(([, m]) => m.publicado).map(([id, m]) => ({ value: `modulo:${id}`, label: m.nome })),
  ];
  const oferecidos = TIPOS.filter((x) => (numeros.length || x.value !== "formula") && (temData || x.value !== "data_calculada") && (!aceitos || aceitos.includes(x.value)));
  const tipos = campo && !oferecidos.some((x) => x.value === campo.tipo) ? [...oferecidos, { value: campo.tipo, label: tipoDe(campo.tipo)?.nome ?? campo.tipo }] : oferecidos;

  const partes = [...(secao ? [] : [{ value: "", label: t("studio.outrosDados", "Outros dados") }]), ...secoes.map((s) => ({ value: s.id, label: s.rotulo }))];

  /** Outro tipo recomeça os ajustes; quem vê continua. @param {{ tipo: string, alvo: string, jeito: Record<string, any> }} novo */
  const recomecar = ({ tipo, alvo, jeito }) => setAjustes((a) => ({ ...ajustesNaTela({ ...jeito, tipo, alvo }, definicao), grupo: a.grupo, nomeDoGrupo: a.nomeDoGrupo }));
  const porNome = (/** @type {string} */ v) => {
    // Com opções escritas, outro palpite as jogaria fora.
    if (escolheuTipo || opcoes.length) { setF((x) => ({ ...x, rotulo: v })); return; }
    const novo = palpite(v, cadastros, aceitos);
    setF((x) => ({ ...x, rotulo: v, ...novo }));
    recomecar(novo);
  };
  const porAlvo = (/** @type {string} */ v) => { setEscolheuTipo(true); setF((x) => ({ ...x, alvo: v, jeito: {}, rotulo: x.rotulo || String(cadastros.find((c) => c.value === v)?.label ?? "") })); recomecar({ tipo: f.tipo, alvo: v, jeito: {} }); };
  const porTipo = (/** @type {string} */ v) => { setEscolheuTipo(true); setF((x) => ({ ...x, tipo: v, jeito: {} })); recomecar({ tipo: v, alvo: f.alvo, jeito: {} }); };
  /** Quem já ajustou o campo não quer que o nome troque o tipo dele. */
  const porAjustes = (/** @type {Partial<typeof ajustes>} */ dados) => { setEscolheuTipo(true); setAjustes((a) => ({ ...a, ...dados })); };

  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const falta = !f.rotulo.trim() ? t("studio.digaONome", "Diga o nome do campo.") : f.tipo === "vinculo" && !f.alvo ? t("studio.escolhaOCadastro", "Escolha o cadastro.") : "";
    if (falta) { setErro(falta); return; }
    const igualAoNome = definicao && f.rotulo.trim() !== campo?.rotulo ? campoComONome(definicao, f.rotulo, campo?.id) : null;
    /** O que falta está nos ajustes: eles se abrem, para a pessoa ver o que corrigir. @param {string} problema */
    const nosAjustes = (problema) => { setMais(true); setErro(problema); };
    const arrumadas = temOpcoes ? arrumarOpcoes(opcoes, !campo) : { opcoes: [] };
    if ("problema" in arrumadas) { setErro(arrumadas.problema); return; }
    if (igualAoNome) { setErro(t("studio.jaExisteOCampo", "Já existe o campo \"{{campo}}\". Dê outro nome.", { campo: igualAoNome.rotulo })); return; }
    /** @type {Record<string, any>} */
    const montado = {};
    const doTipo = dadosDosAjustes(deAntes, ajustes, arrumadas.opcoes, { def: definicao, emUso });
    if ("problema" in doTipo) { nosAjustes(doTipo.problema); return; }
    Object.assign(montado, doTipo.dados);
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
    if (f.obrigatorio || !exige) { if (campo?.obrigatorio_se) montado.obrigatorio_se = null; } else if (!exigePropria) {
      montado.obrigatorio_se = condicaoPronta(exigida, daCondicao);
      if (!montado.obrigatorio_se) { nosAjustes(t("studio.completeOObrigatorio", "Complete quando o campo é obrigatório.")); return; }
    }
    const antes = [];
    const depois = [];
    let restrito = /** @type {string[]} */ ([]);
    if (definicao) {
      const id = campo?.id ?? novoIdDe(f.rotulo, (definicao.campos ?? []).map((/** @type {any} */ c) => c.id));
      const grupoDeAntes = campo?.grupo_acesso ?? "";
      let pedido = ajustes.grupo;
      if (pedido === GRUPO_NOVO) {
        const novo = grupoNovo(definicao, ajustes.nomeDoGrupo);
        if ("problema" in novo) { nosAjustes(novo.problema); return; }
        pedido = novo.item.id;
        antes.push({ op: "definir_grupo", item: novo.item });
      }
      const fica = { ...deAntes, id, rotulo: f.rotulo.trim(), ...Object.fromEntries(Object.entries(montado).map(([k, v]) => [k, v ?? undefined])) };
      const ve = quemVeDepois(definicao, fica, pedido, grupoDeAntes);
      if (!("problema" in ve) && !pedido && grupoDeAntes && ve.grupo) { nosAjustes(t("studio.naoAbreParaTodos", "Este campo usa um valor restrito, e não pode ser visto por todos.")); return; }
      if (!("problema" in ve)) {
        if (ve.grupo !== grupoDeAntes) montado.grupo_acesso = ve.grupo || null;
        // A marca de busca de um campo que se fechou calaria a busca dos outros.
        if (ve.grupo && campo?.pesquisa === true) montado.pesquisa = null;
        depois.push(...Object.entries(ve.outros).map(([outro, grupo]) => ({ op: "alterar_campo", campo: outro, dados: { grupo_acesso: grupo } })));
        const nomeDe = (/** @type {string} */ x) => String(definicao.campos.find((/** @type {any} */ c) => c.id === x)?.rotulo ?? "");
        restrito = [...(ve.grupo && ve.grupo !== pedido ? [f.rotulo.trim()] : []), ...Object.keys(ve.outros).map(nomeDe)];
      } else if (!campo || pedido !== grupoDeAntes || ["formula", "visivel_se", "obrigatorio_se"].some((k) => Object.hasOwn(montado, k) && !iguais(montado[k] ?? null, campo[k] ?? null))) { setErro(ve.problema); return; }
    }
    const alteracoes = [...antes, ...alteracoesDoCampo(campo, { ...f, opcoes: arrumadas.opcoes, montado }, secao), ...depois];
    if (definicao && !aceitos) {
      // O que a lista faz com o campo parte dele já no lugar.
      const r = alteracoes.length ? aplicarNaDefinicao(definicao, alteracoes, { operacoes: OPERACOES_DO_MODULO }) : null;
      const pronta = r === null ? { def: definicao, id: campo?.id } : r.ok === true ? { def: r.definicao, id: campo?.id ?? r.criados[0] } : null;
      if (pronta) {
        const naLista = alteracoesDaLista(pronta.def, pronta.id, ajustes);
        if ("problema" in naLista) { nosAjustes(naLista.problema); return; }
        alteracoes.push(...naLista.alteracoes);
      }
    }
    if (!alteracoes.length) { aoFechar(); return; }
    setSalvando(true);
    const problema = await salvar(alteracoes);
    setSalvando(false);
    if (problema) { setErro(problema); return; }
    if (restrito.length === 1) notifyInfo(t("studio.ficouRestrito", "{{campo}} ficou restrito", { campo: restrito[0] }), t("studio.ficouRestritoNota", "Ele usa um valor que só algumas pessoas veem, então só elas veem este também."));
    else if (restrito.length) notifyInfo(t("studio.ficaramRestritos", "Outros campos ficaram restritos"), t("studio.ficaramRestritosNota", "Eles usam um valor que só algumas pessoas veem: {{campos}}.", { campos: restrito.join(", ") }));
    aoFechar();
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
            ? <ContaDoCampo parcelas={conta} campos={numeros} aoMudar={setConta} casas={Number(ajustes.casas)} />
            : <p className="mk-studio__nota" style={{ gridColumn: "1 / -1" }}>{t("studio.contaDaConversa", "Esta conta foi montada pela conversa ou por um modelo. Para mudar, peça na conversa.")}</p>) : null}
          {f.tipo === "data_calculada" ? (!campo || dataDeAntes ? <DataDoCampo data={dataDaConta} campos={numeros} aoMudar={setDataDaConta} /> : <div style={{ gridColumn: "1 / -1" }}><Nota>{t("studio.contaDaConversa", "Esta conta foi montada pela conversa ou por um modelo. Para mudar, peça na conversa.")}</Nota></div>) : null}
          {temOpcoes && f.lista ? <OpcoesDoCampo opcoes={f.lista} aoMudar={por("lista")} /> : null}
          {temOpcoes && !f.lista ? (
            <>
              <CampoTextoLongo label={t("studio.opcoesUmaPorLinha", "Opções, uma por linha")} value={f.opcoes} onChange={por("opcoes")} maxLength={LIMITES.textoLongo} />
              {opcoes.length ? <div style={{ gridColumn: "1 / -1" }}><Botao rotulo={t("studio.darCor", "Dar cor às opções")} onClick={() => setF((x) => ({ ...x, lista: opcoesDoTexto(x.opcoes) }))} testId="studio-dar-cor" /></div> : null}
            </>
          ) : null}
          {partes.length > 1 ? <CampoSelect label={t("studio.parteDoFormulario", "Parte do formulário")} value={f.secao} onChange={por("secao")} options={partes} span={12} /> : null}
          <CampoTexto label={t("studio.ajuda", "Texto de ajuda")} value={f.ajuda} onChange={por("ajuda")} keepCase maxLength={LIMITES.ajuda} span={12} />
          {campoAutomatico({ tipo: f.tipo }) ? null : <B1CampoChave label={t("studio.obrigatorio", "Obrigatório")} span={12} checked={f.obrigatorio} onChange={por("obrigatorio")} />}
          {daCondicao.length || propria ? <CampoSelect label={t("studio.aparece", "Aparece")} value={aparece} onChange={setAparece} options={[{ value: "sempre", label: t("studio.sempre", "Sempre") }, { value: "condicao", label: propria ? condicaoEmPalavras(campo?.visivel_se, definicao?.campos ?? []) : t("studio.soQuando", "Só quando…") }]} span={12} /> : null}
          {aparece === "condicao" && !propria ? <CondicaoDoCampo escolha={escolha} campos={daCondicao} aoMudar={setEscolha} /> : null}
          {f.tipo === "numero_automatico" ? null : (
            <div style={{ gridColumn: "1 / -1" }}>
              <button type="button" className="tb-btn tb-btn-gray" aria-expanded={mais} onClick={() => setMais((x) => !x)} data-testid="studio-mais-ajustes">
                {mais ? <Fechar className="h-4 w-4" aria-hidden /> : <Abrir className="h-4 w-4" aria-hidden />} {mais ? t("studio.menosAjustes", "Menos ajustes") : t("studio.maisAjustes", "Mais ajustes")}
              </button>
            </div>
          )}
          {mais && f.tipo !== "numero_automatico" ? (
            <AjustesDoCampo
              campo={deAntes} ajustes={ajustes} por={porAjustes} opcoes={temOpcoes ? opcoes : []} definicao={definicao} emUso={emUso} cadastro={Boolean(aceitos)}
              exigir={{ ligado: exige, propria: exigePropria, escolha: exigida, campos: daCondicao, obrigatorio: f.obrigatorio, aoLigar: setExige, aoMudar: setExigida }}
            />
          ) : null}
        </div>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
