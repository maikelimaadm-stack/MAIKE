import React, { useState } from "react";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { CardData, CardObservacoes, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { CampoNumero, LinhaDaChave } from "@/components/lancar-atividade/TelasDosItens";
import { CampoTexto, rodapeDeGravar } from "./pecas";
import { ehDosInsumos, motivoDeEnvio, motivoSemMarca } from "@/domain/atividades/tipoDoRegistroDaMaquina";
import { TEXTO_SEM_FUNCIONARIO, TIPOS_DE_MANUTENCAO, TITULO_DO_REGISTRO, numeroDe, textosDoMedidorDaMaquina, tipoDoRegistro } from "./regrasDoServico";
import { decimalNoCampo, digitadoComVirgula, simboloDaEmpresa } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/**
 * @typedef {{ campo: string, rotulo: string, tipo: "numero" | "texto" | "hora" | "pessoa" | "implemento" | "tipoManutencao" }} CampoDaCorrecao
 */

/** Os textos que o lançamento grava em MAIÚSCULAS (a correção manda igual). */
const TEXTOS_EM_MAIUSCULAS = new Set(["motivo", "descricao", "motivo_parada", "motivo_troca_implemento", "observacao"]);

/** "1.250,5" → "1250.5" (o decimal do servidor); vazio → `null`. @param {string} texto */
const decimal = (texto) => {
  const t = digitadoComVirgula(String(texto ?? "").trim());
  if (!t) return null;
  return t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
};

/** O decimal gravado ("1250.0000") no formato do campo ("1250"; "12,5"). @param {unknown} v */
const noCampo = (v) => {
  const n = numeroDe(typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v);
  return n === null ? "" : decimalNoCampo(n);
};

/**
 * Os campos que cada tipo de registro corrige (a data e, no dia, a parada e a observação vêm à parte). O tipo é o da
 * tela (`tipoDoRegistro`): o `insumos` do servidor já chega como calda, carga, sobra, uso_sobra, transferencia, descarte
 * ou perda, e cada um corrige só os campos de insumos que o servidor aceita (volume, litros, motivo; os produtos à parte).
 * @param {string} tipo @param {{ inicial: string, final: string }} medidor @param {boolean} temMedidor @param {any} registro
 * @returns {CampoDaCorrecao[]}
 */
export const camposDaCorrecao = (tipo, medidor, temMedidor, registro) => {
  switch (tipo) {
    case "dia":
      return [
        { campo: "operador_id", rotulo: t("machinery.operador", "Operador"), tipo: "pessoa" },
        { campo: "horimetro_inicial", rotulo: medidor.inicial, tipo: "numero" },
        { campo: "horimetro_final", rotulo: medidor.final, tipo: "numero" },
        { campo: "area_feita", rotulo: t("machinery.areaFeitaHa", "Área feita (ha)"), tipo: "numero" },
      ];
    case "deslocamento":
      return [
        { campo: "hora_inicio", rotulo: t("machinery.saidaHora", "Saída (hora)"), tipo: "hora" },
        { campo: "hora_fim", rotulo: t("machinery.chegadaHora", "Chegada (hora)"), tipo: "hora" },
        ...(temMedidor
          ? /** @type {CampoDaCorrecao[]} */ ([
              { campo: "horimetro_inicial", rotulo: medidor.inicial, tipo: "numero" },
              { campo: "horimetro_final", rotulo: medidor.final, tipo: "numero" },
            ])
          : []),
      ];
    case "troca_implemento":
      return [
        { campo: "implemento_bem_id", rotulo: t("machinery.implementoNovo", "Implemento novo"), tipo: "implemento" },
        { campo: "motivo_troca_implemento", rotulo: t("machinery.motivo", "Motivo"), tipo: "texto" },
      ];
    case "abastecimento":
      return [
        { campo: "litros", rotulo: t("machinery.litros", "Litros"), tipo: "numero" },
        { campo: "leitura", rotulo: t("machinery.leituraDoMedidor", "Leitura do medidor"), tipo: "numero" },
      ];
    case "manutencao":
      return [
        { campo: "tipo_manutencao", rotulo: t("machinery.tipo", "Tipo"), tipo: "tipoManutencao" },
        { campo: "descricao", rotulo: t("machinery.oQueFoiFeito", "O que foi feito"), tipo: "texto" },
        { campo: "horas_parada", rotulo: t("machinery.horasParada", "Horas parada"), tipo: "numero" },
        // Sem "ver custos" o servidor não manda o custo: o campo fica fora (não se apaga o que não se vê).
        ...(registro && "custo" in registro ? /** @type {CampoDaCorrecao[]} */ ([{ campo: "custo", rotulo: t("machinery.custoEm", "Custo em {{valor}}", { valor: simboloDaEmpresa() }), tipo: "numero" }]) : []),
      ];
    case "calda":
      return [{ campo: "volume_l", rotulo: t("machinery.volumeDoTanqueL", "Volume do tanque (L)"), tipo: "numero" }];
    case "carga":
      return [];
    case "descarte":
    case "perda":
      return [
        { campo: "litros", rotulo: t("machinery.litros", "Litros"), tipo: "numero" },
        { campo: "motivo", rotulo: t("machinery.motivo", "Motivo"), tipo: "texto" },
      ];
    case "sobra":
    case "uso_sobra":
    case "transferencia":
      return [{ campo: "litros", rotulo: t("machinery.litros", "Litros"), tipo: "numero" }];
    default:
      return [];
  }
};

/** O valor do registro no formato do campo. @param {any} registro @param {CampoDaCorrecao} c */
const valorNoCampo = (registro, c) => {
  const v = registro?.[c.campo];
  if (c.tipo === "numero") return noCampo(v);
  // O descarte grava o motivo com a marca: a pessoa vê e corrige só o que escreveu.
  if (c.campo === "motivo") return motivoSemMarca(v);
  if (c.tipo === "tipoManutencao") return TIPOS_DE_MANUTENCAO.find((t) => t.id.toUpperCase() === String(v || "").toUpperCase())?.id || "";
  return v === null || v === undefined ? "" : String(v);
};

/**
 * O formulário da correção a partir do registro gravado. Os produtos só entram nos insumos: no abastecimento o servidor
 * devolve o combustível em `produtos`, mas ele se corrige pelos litros (mandar `produtos` ali é `campo_fora_do_tipo`).
 * @param {any} registro @param {CampoDaCorrecao[]} campos @param {string} tipo o tipo da tela
 */
export const formDaCorrecao = (registro, campos, tipo) => ({
  data: String(registro?.data || "").slice(0, 10),
  parou: registro?.parou === true,
  motivo_parada: String(registro?.motivo_parada || ""),
  observacao: String(registro?.observacao || ""),
  campos: Object.fromEntries(campos.map((c) => [c.campo, valorNoCampo(registro, c)])),
  produtos: (ehDosInsumos(tipo) ? registro?.produtos || [] : []).map((/** @type {any} */ p) => ({ produto_id: String(p.produto_id || ""), produto_nome: String(p.produto_nome || ""), unidade: String(p.unidade || ""), quantidade: noCampo(p.quantidade) })),
});

/**
 * D-PROD-644 — o corpo da correção: SÓ o que mudou, no formato do lançamento (decimais com ponto, textos em
 * maiúsculas, o operador com o nome, os produtos inteiros quando uma quantidade mudou). Sem mudança, `{}`.
 * @param {ReturnType<typeof formDaCorrecao>} antes @param {ReturnType<typeof formDaCorrecao>} depois @param {CampoDaCorrecao[]} campos
 * @param {Array<{ id: string, rotulo: string }>} pessoas @param {string} tipo
 * @returns {Record<string, any>}
 */
export const mudancasDaCorrecao = (antes, depois, campos, pessoas, tipo) => {
  /** @type {Record<string, any>} */
  const corpo = {};
  if (depois.data !== antes.data) corpo.data = depois.data;
  for (const c of campos) {
    const novo = depois.campos[c.campo] ?? "";
    if (novo === (antes.campos[c.campo] ?? "")) continue;
    if (c.tipo === "numero") corpo[c.campo] = decimal(novo);
    else if (c.tipo === "pessoa") {
      corpo.operador_id = novo;
      corpo.operador_nome = pessoas.find((p) => p.id === novo)?.rotulo || null;
    } else if (c.tipo === "implemento") corpo.implemento_bem_id = novo || null;
    else if (c.tipo === "tipoManutencao") corpo.tipo_manutencao = novo || null;
    else corpo[c.campo] = novo.trim() ? (TEXTOS_EM_MAIUSCULAS.has(c.campo) ? novo.trim().toUpperCase() : novo.trim()) : null;
    if (c.campo === "motivo" && corpo.motivo) corpo.motivo = motivoDeEnvio(tipo, corpo.motivo);
  }
  if (tipo === "dia") {
    if (depois.parou !== antes.parou) corpo.parou = depois.parou;
    if (depois.parou && depois.motivo_parada.trim() !== antes.motivo_parada.trim()) corpo.motivo_parada = depois.motivo_parada.trim().toUpperCase() || null;
    if (!depois.parou && antes.parou) corpo.motivo_parada = null;
  }
  if (depois.observacao.trim() !== antes.observacao.trim()) corpo.observacao = depois.observacao.trim() ? depois.observacao.trim().toUpperCase() : null;
  if (depois.produtos.some((p, i) => p.quantidade !== antes.produtos[i]?.quantidade)) {
    corpo.produtos = depois.produtos.map((p) => ({ produto_id: p.produto_id, quantidade: decimal(p.quantidade), unidade: p.unidade }));
  }
  return corpo;
};

/**
 * D-PROD-644 — CORRIGIR um registro do diário da máquina, SEM ESTORNO visível: o próprio registro muda (o estoque é
 * ajustado por dentro pelo servidor). Cada tipo corrige os seus campos (o dia: operador, leituras, área, parada; o
 * deslocamento: as horas e as leituras; a troca: o implemento e o motivo; o abastecimento: litros e leitura; a calda e
 * a carga: o volume e a quantidade de cada produto; a sobra e o destino: os litros; o descarte e a perda, também o motivo), mais a data e a observação. O tipo
 * e a máquina do serviço não mudam. O ✓ grava só o que mudou.
 *
 * @param {{ registro: any, op: import("./regrasDoServico").OpcoesDoServico, cadastro: any, sub: string, hoje: string, enviando: boolean, erro: string|null,
 *   onGravar: (mudancas: Record<string, any>) => void, onVoltar: () => void }} props
 */
export default function TelaCorrigirRegistro({ registro, op, cadastro, sub, hoje, enviando, erro, onGravar, onVoltar }) {
  const tipo = tipoDoRegistro(registro);
  const medidor = textosDoMedidorDaMaquina(cadastro);
  const temMedidor = Boolean(cadastro?.medidor_tipo) || numeroDe(registro?.horimetro_inicial) !== null;
  const campos = camposDaCorrecao(tipo, medidor, temMedidor, registro);
  const [original] = useState(() => formDaCorrecao(registro, campos, tipo));
  const [form, setForm] = useState(original);
  const [aviso, setAviso] = useState(/** @type {string|null} */ (null));
  const mudarCampo = (/** @type {string} */ campo, /** @type {string} */ valor) => setForm((f) => ({ ...f, campos: { ...f.campos, [campo]: valor } }));
  const titulo = TITULO_DO_REGISTRO[/** @type {keyof typeof TITULO_DO_REGISTRO} */ (tipo)] || t("machinery.diaDaMaquina", "Dia da máquina");

  const gravar = () => {
    if (!form.data) return setAviso(t("machinery.informeAData", "Informe a data."));
    if (tipo === "dia" && form.parou && !form.motivo_parada.trim()) return setAviso(t("machinery.digaOQueAconteceuNaParada", "Diga o que aconteceu na parada."));
    const inicial = numeroDe(form.campos.horimetro_inicial);
    const final = numeroDe(form.campos.horimetro_final);
    if (inicial !== null && final !== null && final < inicial) return setAviso(t("machinery.aLeituraFinalTemQueSerMaior", "A leitura final tem que ser maior que a inicial."));
    const mudancas = mudancasDaCorrecao(original, form, campos, op.pessoas, tipo);
    if (!Object.keys(mudancas).length) return setAviso(t("machinery.nadaMudou", "Nada mudou."));
    setAviso(null);
    return onGravar(mudancas);
  };

  return (
    <CascaDetalhe
      titulo={t("machinery.corrigir", "Corrigir: {{titulo}}", { titulo: titulo.toLowerCase() })}
      sub={sub}
      onVoltar={onVoltar}
      chaveTela={`corrigir-${registro.id}`}
      anim="empurrar"
      rodape={rodapeDeGravar({ rotulo: t("machinery.gravar", "Gravar"), enviando, onClick: gravar })}
      data-testid="atividade-tela-corrigir-registro"
    >
      <div className="mk-atp mk-atp--form">
        <CardData rotulo={t("machinery.data", "Data")} value={form.data} max={hoje || undefined} onChange={(v) => setForm((f) => ({ ...f, data: v }))} />
        {campos.length ? (
          <Cartao titulo={titulo}>
            {campos.map((c) => {
              const valor = form.campos[c.campo] ?? "";
              const testId = `corrigir-${c.campo}`;
              if (c.tipo === "numero") return <CampoNumero key={c.campo} rotulo={c.rotulo} valor={valor} onMudar={(v) => mudarCampo(c.campo, v)} placeholder={t("machinery.opcional", "Opcional")} testId={testId} />;
              if (c.tipo === "pessoa")
                return (
                  <CampoEscolha key={c.campo} rotulo={c.rotulo} obrigatorio valor={valor} opcoes={op.pessoas} onEscolher={(v) => mudarCampo(c.campo, v)} vazio={t("common.escolher", "Escolher")} testId={testId} textoVazio={t("machinery.nenhumFuncionarioNestaFazendaCadastreEmParceiros", "Nenhum funcionário nesta fazenda. Cadastre em Parceiros com o papel Funcionário.")} />
                );
              if (c.tipo === "implemento") return <CampoEscolha key={c.campo} rotulo={c.rotulo} valor={valor} opcoes={op.implementos} onEscolher={(v) => mudarCampo(c.campo, v)} vazio={t("common.escolher", "Escolher")} testId={testId} />;
              if (c.tipo === "tipoManutencao")
                return <CampoEscolha key={c.campo} rotulo={c.rotulo} valor={valor} opcoes={[...TIPOS_DE_MANUTENCAO]} onEscolher={(v) => mudarCampo(c.campo, v)} vazio={t("common.escolher", "Escolher")} testId={testId} semPesquisa />;
              return <CampoTexto key={c.campo} rotulo={c.rotulo} valor={valor} onMudar={(v) => mudarCampo(c.campo, v)} testId={testId} obrigatorio={false} tipo={c.tipo === "hora" ? "time" : "text"} />;
            })}
          </Cartao>
        ) : null}
        {form.produtos.length ? (
          <Cartao titulo={t("machinery.produtos", "Produtos")}>
            {form.produtos.map((p, i) => (
              <CampoNumero
                key={`${p.produto_id}-${i}`}
                rotulo={`${String(p.produto_nome || t("machinery.produto", "Produto")).toUpperCase()}${p.unidade ? ` (${p.unidade.toLowerCase()})` : ""}`}
                valor={p.quantidade}
                onMudar={(v) => setForm((f) => ({ ...f, produtos: f.produtos.map((x, k) => (k === i ? { ...x, quantidade: v } : x)) }))}
                testId="corrigir-produto-quantidade"
              />
            ))}
          </Cartao>
        ) : null}
        {tipo === "dia" ? (
          <Cartao titulo={t("common.paradaOuProblema", "Parada ou problema")}>
            <LinhaDaChave nome={t("machinery.parouOuDeuProblema", "Parou ou deu problema")}>
              <ToggleSwitch checked={form.parou} onChange={(v) => setForm((f) => ({ ...f, parou: Boolean(v) }))} ariaLabel={t("machinery.parouOuDeuProblema", "Parou ou deu problema")} />
            </LinhaDaChave>
            {form.parou ? <CampoTexto rotulo={t("machinery.oQueAconteceu", "O que aconteceu")} valor={form.motivo_parada} onMudar={(v) => setForm((f) => ({ ...f, motivo_parada: v }))} testId="corrigir-motivo-parada" /> : null}
          </Cartao>
        ) : null}
        <CardObservacoes value={form.observacao} onChange={(v) => setForm((f) => ({ ...f, observacao: v }))} />
        <Nota>{t("machinery.oRegistroECorrigidoNoLugarSem", "O registro é corrigido no lugar, sem estorno no diário. O que saiu do estoque é ajustado sozinho.")}</Nota>
        {aviso ? <Nota alerta>{aviso}</Nota> : null}
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
