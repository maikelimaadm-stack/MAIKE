import React, { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import B1Select from "@/components/cadastro/base1/B1Select";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import { BOTAO_TOQUE } from "@/components/processos-area/opcoesProcessoArea";
import SimNao from "@/components/common/SimNao";
import { B1BotaoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { decimalNoCampo, soDecimal } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

/**
 * ATIVIDADES-E2 — as seções "Máquinas" e "Mão de obra" do Lançar.
 *
 * Máquina: a pessoa escolhe o bem (máquina ou veículo), o implemento (opcional) e digita só a leitura FINAL. A inicial
 * vem da série do bem na data (`lerLeitura`); sem leitura até a data, a pessoa digita a inicial. Uso acima do salto
 * máximo do tipo do bem pede a confirmação na linha.
 *
 * Mão de obra: funcionário da fazenda, horas ou diárias (diarista abre em diárias, os outros em horas) e a quantidade.
 */

const BOTAO = `tb-btn ${BOTAO_TOQUE}`;
const CTL_NUMERO = `${B1_FIELD_CTL_CLS} text-center tabular-nums`;
const BOTAO_TIRAR =
  "ds-botao ds-botao--icone ds-botao--perigo inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-red-200 text-red-700 hover:bg-red-50 max-lg:h-11 max-lg:w-11";
const TEXTO_FRACO = "text-[12px] text-[var(--mg-text-2,#475569)]";
const CARTAO = "grid grid-cols-12 items-start gap-2 rounded-lg border border-[var(--mg-divider,#cbd5e1)] p-2";

export const MAQUINAS_MAX = 10;
export const MAO_DE_OBRA_MAX = 20;
export const DIARIAS_MAX = 31;

const UNIDADE_DO_MEDIDOR = { HORIMETRO: "h", ODOMETRO: "km", CICLOS: "ciclos" };

/** Número → texto pt-BR ("1008,5"); sem número, "". @param {unknown} valor */
const textoDoNumero = (valor) => {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  return Number.isFinite(n) ? decimalNoCampo(Math.round(n * 10000) / 10000) : "";
};

let contador = 0;
const novaChave = (prefixo) => {
  contador += 1;
  return `${prefixo}-${contador}`;
};

/** Só dígitos e uma vírgula. @param {string} v */

/** @param {any} apontamento */
export const maquinasIniciais = (apontamento) =>
  (Array.isArray(apontamento?.maquinas) ? apontamento.maquinas : []).map((m) => ({
    chave: novaChave("maquina"),
    bem_id: m.bem_id,
    bem_nome: m.bem_nome || "",
    implemento_bem_id: m.implemento_bem_id || "",
    implemento_nome: m.implemento_nome || "",
    leitura_final: textoDoNumero(m.leitura_final),
    leitura_inicial: "",
    confirmar_salto: false,
  }));

/**
 * D-PROD-561 — as máquinas ao abrir o "Lançar atividade": as de `maquinasIniciais` com a hora inicial gravada no
 * campo (editável) e marcada como mexida (não é trocada pela última hora lançada).
 * @param {any} apontamento
 */
export const maquinasDoLancamento = (apontamento) => {
  const gravadas = Array.isArray(apontamento?.maquinas) ? apontamento.maquinas : [];
  return maquinasIniciais(apontamento).map((l, k) => {
    const inicial = gravadas[k]?.leitura_final !== null && gravadas[k]?.leitura_final !== undefined ? textoDoNumero(gravadas[k]?.leitura_inicial) : "";
    return { ...l, leitura_inicial: inicial, inicial_mexida: Boolean(inicial) };
  });
};

/**
 * D-PROD-561 — texto que compara as máquinas do "Lançar atividade": sem a hora final, a inicial não conta (ela só
 * vai com a final).
 * @param {any[]} linhas
 */
export const assinaturaDasMaquinasDoLancamento = (linhas) =>
  JSON.stringify(
    linhas.map((l) => {
      const final = parseDecimalPtBR(l.leitura_final);
      return [l.bem_id, l.implemento_bem_id || "", final, final === null ? null : parseDecimalPtBR(l.leitura_inicial), l.operador_id || "", l.servico_tipo_id || "", parseDecimalPtBR(l.area_feita)];
    }),
  );

/** @param {any} apontamento */
export const maoDeObraInicial = (apontamento) =>
  (Array.isArray(apontamento?.mao_de_obra) ? apontamento.mao_de_obra : []).map((m) => ({
    chave: novaChave("pessoa"),
    parceiro_id: m.parceiro_id,
    parceiro_nome: m.parceiro_nome || "",
    unidade: m.unidade === "DIARIA" ? "DIARIA" : "HORA",
    quantidade: textoDoNumero(m.quantidade),
  }));

/** Texto que compara listas de máquinas. @param {any[]} linhas */
export const assinaturaDasMaquinas = (linhas) =>
  JSON.stringify(linhas.map((l) => [l.bem_id, l.implemento_bem_id || "", parseDecimalPtBR(l.leitura_final), parseDecimalPtBR(l.leitura_inicial)]));

/** Texto que compara listas de mão de obra. @param {any[]} linhas */
export const assinaturaDaMaoDeObra = (linhas) => JSON.stringify(linhas.map((l) => [l.parceiro_id, l.unidade, parseDecimalPtBR(l.quantidade)]));

/**
 * A leitura de cada máquina na data (a inicial automática, a posterior e o teto do salto), lida pela tela.
 * @param {{ bemIds: string[], data: string, apontamentoId?: string|null, lerLeitura?: (bemId: string, data: string, apontamentoId?: string|null) => Promise<any> }} p
 * @returns {Map<string, { carregando: boolean, info: any }>}
 */
export function useLeiturasDasMaquinas({ bemIds, data, apontamentoId = null, lerLeitura }) {
  const [lidas, setLidas] = useState(() => new Map());
  // Cada (bem, data) é pedido uma vez por janela.
  const pedidas = useRef(new Set());
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);
  const chaves = bemIds.filter(Boolean).map((id) => `${id}|${data}`);
  const assinatura = chaves.join(",");
  useEffect(() => {
    if (!lerLeitura || !/^\d{4}-\d{2}-\d{2}$/.test(String(data || ""))) return;
    for (const chave of assinatura ? assinatura.split(",") : []) {
      if (pedidas.current.has(chave)) continue;
      pedidas.current.add(chave);
      const [bemId] = chave.split("|");
      setLidas((m) => new Map(m).set(chave, { carregando: true, info: null }));
      const guardar = (info) => montado.current && setLidas((m) => new Map(m).set(chave, { carregando: false, info }));
      Promise.resolve(lerLeitura(bemId, data, apontamentoId))
        .then((info) => guardar(info ?? null))
        .catch(() => guardar(null));
    }
  }, [assinatura, data, apontamentoId, lerLeitura]);
  /** @type {Map<string, { carregando: boolean, info: any }>} */
  const porBem = new Map();
  for (const id of bemIds.filter(Boolean)) {
    const lida = lidas.get(`${id}|${data}`);
    if (lida) porBem.set(String(id), lida);
  }
  return porBem;
}

/**
 * A conta de uma linha de máquina: a inicial (automática ou digitada), o uso e se passa do salto.
 *
 * D-PROD-561 (`inicialEditavel`, a tela "Lançar atividade"): a hora inicial é a digitada; vazia, vale a última hora
 * lançada da máquina (`anterior`). `menorQueAnterior` quando a digitada é menor que a última; `vaiInicial` quando a
 * inicial tem de ir ao servidor (há a final e a inicial é outra que a última, ou não há última). Sem a final, a linha
 * não tem horas (`semHoras`).
 * @param {any} linha @param {{ carregando: boolean, info: any }|undefined} leitura @param {{ inicialEditavel?: boolean }} [opcoes]
 */
export const contaDaMaquina = (linha, leitura, { inicialEditavel = false } = {}) => {
  const info = leitura?.info ?? null;
  const automatica = info?.leitura_inicial ? Number(info.leitura_inicial.leitura) : null;
  const precisaInicial = Boolean(leitura && !leitura.carregando && info && !info.leitura_inicial);
  // D-PROD-561: na tela nova, a inicial que veio sozinha segue a última hora da data escolhida; só a digitada fica.
  const digitada = inicialEditavel && !linha.inicial_mexida && automatica !== null ? automatica : parseDecimalPtBR(linha.leitura_inicial);
  const inicial = inicialEditavel ? digitada ?? automatica : automatica ?? (precisaInicial ? digitada : null);
  const final = parseDecimalPtBR(linha.leitura_final);
  const uso = inicial !== null && final !== null ? Math.round((final - inicial) * 10000) / 10000 : null;
  const teto = info?.salto_maximo !== null && info?.salto_maximo !== undefined ? Number(info.salto_maximo) : null;
  const saltoGrande = uso !== null && teto !== null && uso > teto;
  const menorQueAnterior = inicialEditavel && digitada !== null && automatica !== null && digitada < automatica - 1e-9;
  const vaiInicial = inicialEditavel && final !== null && digitada !== null && (automatica === null || Math.abs(digitada - automatica) > 1e-9);
  return {
    automatica,
    precisaInicial,
    inicial,
    final,
    uso,
    teto,
    saltoGrande,
    unidade: info?.medidor_unidade || UNIDADE_DO_MEDIDOR[info?.medidor_tipo] || "",
    anterior: automatica,
    anteriorData: info?.leitura_inicial?.data ?? null,
    menorQueAnterior,
    vaiInicial,
    semHoras: final === null,
  };
};

/**
 * Os campos faltando numa máquina.
 *
 * D-PROD-561 (`horasOpcionais`, a tela "Lançar atividade"): nada de hora é obrigatório. Sem a final, só a máquina
 * conta. Com a final: a inicial (quando não há a última hora), a inicial que não pode ser menor que a última
 * (`inicial`), a final maior que a inicial e o salto confirmado.
 * @param {any} linha @param {number} k @param {ReturnType<typeof contaDaMaquina>} conta @param {{ horasOpcionais?: boolean }} [opcoes]
 */
export const faltandoNaMaquina = (linha, k, conta, { horasOpcionais = false } = {}) => {
  const faltando = [];
  if (!linha.bem_id) faltando.push(`maquinas.${k}.bem`);
  if (horasOpcionais) {
    if (conta.final === null) return faltando;
    if (conta.menorQueAnterior || (conta.precisaInicial && (conta.inicial === null || conta.inicial < 0))) faltando.push(`maquinas.${k}.inicial`);
    if (conta.inicial !== null && conta.final <= conta.inicial) faltando.push(`maquinas.${k}.final`);
    if (conta.saltoGrande && !linha.confirmar_salto) faltando.push(`maquinas.${k}.salto`);
    return faltando;
  }
  if (conta.precisaInicial && (conta.inicial === null || conta.inicial < 0)) faltando.push(`maquinas.${k}.inicial`);
  if (conta.final === null || (conta.inicial !== null && conta.final <= conta.inicial)) faltando.push(`maquinas.${k}.final`);
  if (conta.saltoGrande && !linha.confirmar_salto) faltando.push(`maquinas.${k}.salto`);
  return faltando;
};

/** Os campos faltando numa linha de mão de obra. @param {any} linha @param {number} k */
export const faltandoNaPessoa = (linha, k) => {
  const faltando = [];
  if (!linha.parceiro_id) faltando.push(`mao_de_obra.${k}.pessoa`);
  const q = parseDecimalPtBR(linha.quantidade);
  if (q === null || q <= 0 || (linha.unidade === "DIARIA" && q > DIARIAS_MAX)) faltando.push(`mao_de_obra.${k}.quantidade`);
  return faltando;
};

/** As opções do select, com a gravada que não está mais na lista (inativa). */
const opcoesComGravada = (itens, id, nome, rotulo) => {
  const opcoes = itens.map((i) => ({ value: String(i.id), label: rotulo(i) }));
  if (id && !opcoes.some((o) => o.value === String(id))) opcoes.unshift({ value: String(id), label: String(nome || "—").toUpperCase() });
  return opcoes;
};

const nomeComFrota = (b) => [b.codigo_frota, b.nome].filter(Boolean).join(" · ").toUpperCase();

/**
 * @param {{
 *   linhas: any[], setLinhas: (f: (l: any[]) => any[]) => void, maquinas: any[], implementos: any[],
 *   leituras: Map<string, { carregando: boolean, info: any }>, podeIncluir: boolean, enviando: boolean,
 *   invalidos: string[], limparInvalido: (prefixo: string) => void,
 * }} props
 */
export function SecaoMaquinas({ linhas, setLinhas, maquinas, implementos, leituras, podeIncluir, enviando, invalidos, limparInvalido }) {
  /** @param {number} k @param {Record<string, any>} patch */
  const mudar = (k, patch) => {
    limparInvalido(`maquinas.${k}`);
    setLinhas((lista) => lista.map((l, j) => (j === k ? { ...l, ...patch } : l)));
  };
  return (
    <section className="col-span-12 min-w-0" aria-label={t("activities.maquinas", "Máquinas")} data-testid="lancar-etapa-maquinas">
      <p className="mb-1 text-[12px] font-semibold uppercase text-[var(--mg-text-2,#475569)]">{t("activities.maquinas", "Máquinas")}</p>
      <p className={`mb-2 ${TEXTO_FRACO}`}>{t("activities.digiteSoALeituraFinalAInicial", "Digite só a leitura final: a inicial vem da última leitura da máquina.")}</p>
      {linhas.length === 0 ? <p className={TEXTO_FRACO}>{t("activities.nenhumaMaquina", "Nenhuma máquina.")}</p> : null}
      <div className="space-y-2">
        {linhas.map((l, k) => {
          const conta = contaDaMaquina(l, leituras.get(String(l.bem_id)));
          const carregando = Boolean(l.bem_id && leituras.get(String(l.bem_id))?.carregando);
          const unidade = conta.unidade;
          return (
            <div key={l.chave} className={CARTAO} data-testid={`lancar-etapa-maquina-${k}`}>
              <B1Field label={t("activities.maquina", "Máquina")} required span={6} hasValue={Boolean(l.bem_id)} disabled={enviando} error={invalidos.includes(`maquinas.${k}.bem`) ? t("activities.escolhaAMaquina", "Escolha a máquina") : undefined}>
                <B1Select
                  value={l.bem_id}
                  onChange={(e) => {
                    const b = maquinas.find((m) => String(m.id) === e.target.value);
                    mudar(k, { bem_id: e.target.value, bem_nome: b?.nome || "", leitura_inicial: "", confirmar_salto: false });
                  }}
                  className={B1_FIELD_CTL_CLS}
                  aria-label={t("activities.maquina2", "Máquina {{k}}", { k: k + 1 })}
                  pesquisa="sempre"
                  maiusculas
                  disabled={enviando}
                >
                  <option value="">{t("common.selecione", "Selecione")}</option>
                  {opcoesComGravada(maquinas, l.bem_id, l.bem_nome, nomeComFrota).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </B1Select>
              </B1Field>
              <B1Field label={t("activities.implemento", "Implemento")} span={5} hasValue={Boolean(l.implemento_bem_id)} disabled={enviando}>
                <B1Select
                  value={l.implemento_bem_id}
                  onChange={(e) => {
                    const i = implementos.find((m) => String(m.id) === e.target.value);
                    mudar(k, { implemento_bem_id: e.target.value, implemento_nome: i?.nome || "" });
                  }}
                  className={B1_FIELD_CTL_CLS}
                  aria-label={t("activities.implementoDaMaquina", "Implemento da máquina {{k}}", { k: k + 1 })}
                  pesquisa="sempre"
                  maiusculas
                  disabled={enviando}
                >
                  <option value="">{t("activities.nenhum2", "Nenhum")}</option>
                  {opcoesComGravada(implementos, l.implemento_bem_id, l.implemento_nome, nomeComFrota).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </B1Select>
              </B1Field>
              <div className="col-span-1 flex items-end justify-end pt-5">
                <button
                  type="button"
                  className={BOTAO_TIRAR}
                  aria-label={t("activities.tirarAMaquina", "Tirar a máquina {{k}}", { k: k + 1 })}
                  title={t("activities.tirarMaquina", "Tirar máquina")}
                  disabled={enviando}
                  onClick={() => {
                    limparInvalido("maquinas.");
                    setLinhas((lista) => lista.filter((_, j) => j !== k));
                  }}
                >
                  <Trash2 size={16} aria-hidden />
                </button>
              </div>
              {conta.precisaInicial ? (
                <B1Field
                  label={unidade ? t("activities.leituraInicial4", "Leitura inicial ({{unidade}})", { unidade }) : t("activities.leituraInicial3", "Leitura inicial")}
                  required
                  span={6}
                  hasValue={Boolean(l.leitura_inicial)}
                  disabled={enviando}
                  error={invalidos.includes(`maquinas.${k}.inicial`) ? t("activities.informeALeituraInicial", "Informe a leitura inicial") : undefined}
                >
                  <input
                    type="text"
                    inputMode="decimal"
                    value={l.leitura_inicial}
                    onChange={(e) => mudar(k, { leitura_inicial: soDecimal(e.target.value), confirmar_salto: false })}
                    className={CTL_NUMERO}
                    disabled={enviando}
                    autoComplete="off"
                    aria-label={t("activities.leituraInicialDaMaquina", "Leitura inicial da máquina {{k}}", { k: k + 1 })}
                    data-testid={`lancar-etapa-maquina-${k}-inicial`}
                  />
                </B1Field>
              ) : (
                <div className="col-span-6 min-w-0 self-center text-[13px] tabular-nums" data-testid={`lancar-etapa-maquina-${k}-inicial-auto`}>
                  <span className={TEXTO_FRACO}>{t("activities.leituraInicial2", "Leitura inicial:")} </span>
                  {carregando ? "…" : conta.automatica !== null ? `${textoDoNumero(conta.automatica)} ${unidade}`.trim() : "—"}
                </div>
              )}
              <B1Field
                label={unidade ? t("activities.leituraFinal3", "Leitura final ({{unidade}})", { unidade }) : t("activities.leituraFinal2", "Leitura final")}
                required
                span={6}
                hasValue={Boolean(l.leitura_final)}
                disabled={enviando}
                error={invalidos.includes(`maquinas.${k}.final`) ? t("activities.maiorQueAInicial", "Maior que a inicial") : undefined}
              >
                <input
                  type="text"
                  inputMode="decimal"
                  value={l.leitura_final}
                  onChange={(e) => mudar(k, { leitura_final: soDecimal(e.target.value), confirmar_salto: false })}
                  className={CTL_NUMERO}
                  disabled={enviando}
                  autoComplete="off"
                  aria-label={t("activities.leituraFinalDaMaquina", "Leitura final da máquina {{k}}", { k: k + 1 })}
                  data-testid={`lancar-etapa-maquina-${k}-final`}
                />
              </B1Field>
              {conta.uso !== null && conta.uso > 0 ? (
                <p className={`col-span-12 ${TEXTO_FRACO}`} data-testid={`lancar-etapa-maquina-${k}-uso`}>
                  {tn("activities.uso", "Uso: {{uso}} {{unidade}}", { uso: textoDoNumero(conta.uso), unidade })}
                </p>
              ) : null}
              {conta.saltoGrande ? (
                <label className="mk-simnao col-span-12 flex min-h-[40px] min-w-0 items-center gap-2 text-[13px] text-amber-900 max-lg:min-h-[44px]">
                  <SimNao
                    className="shrink-0"
                    style={{ width: 20, height: 20 }}
                    checked={l.confirmar_salto === true}
                    disabled={enviando}
                    onChange={(v) => mudar(k, { confirmar_salto: v })}
                    testId={`lancar-etapa-maquina-${k}-salto`}
                  />
                  <span className="min-w-0">
                    {tn("activities.oUsoPassaDoSaltoMaximoConfirmo", "O uso passa do salto máximo ({{teto}} {{unidade}}). Confirmo a leitura.", { teto: textoDoNumero(conta.teto), unidade })}
                  </span>
                </label>
              ) : null}
              {invalidos.includes(`maquinas.${k}.salto`) ? (
                <p role="alert" className="col-span-12 text-[12px] text-red-700">
                  {t("activities.confiraALeituraEConfirmeOSalto", "Confira a leitura e confirme o salto.")}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      {podeIncluir ? (
        <B1BotaoDeApoio
          rotulo={t("activities.porMaquina", "Pôr máquina")}
          onClick={() =>
            setLinhas((lista) => [
              ...lista,
              { chave: novaChave("maquina"), bem_id: maquinas.length === 1 ? String(maquinas[0].id) : "", bem_nome: maquinas.length === 1 ? maquinas[0].nome : "", implemento_bem_id: "", implemento_nome: "", leitura_final: "", leitura_inicial: "", confirmar_salto: false },
            ])
          }
          comMais
          disabled={enviando || linhas.length >= MAQUINAS_MAX}
          testId="lancar-etapa-maquina-incluir"
          noComputador={
            <button
              type="button"
              className={`${BOTAO} mt-2`}
              disabled={enviando || linhas.length >= MAQUINAS_MAX}
              onClick={() =>
                setLinhas((lista) => [
                  ...lista,
                  { chave: novaChave("maquina"), bem_id: maquinas.length === 1 ? String(maquinas[0].id) : "", bem_nome: maquinas.length === 1 ? maquinas[0].nome : "", implemento_bem_id: "", implemento_nome: "", leitura_final: "", leitura_inicial: "", confirmar_salto: false },
                ])
              }
              data-testid="lancar-etapa-maquina-incluir"
            >
              <Plus size={16} aria-hidden /> {t("activities.porMaquina", "Pôr máquina")}
            </button>
          }
        />
      ) : null}
    </section>
  );
}

/**
 * @param {{
 *   linhas: any[], setLinhas: (f: (l: any[]) => any[]) => void, funcionarios: any[], podeIncluir: boolean,
 *   enviando: boolean, invalidos: string[], limparInvalido: (prefixo: string) => void,
 * }} props
 */
export function SecaoMaoDeObra({ linhas, setLinhas, funcionarios, podeIncluir, enviando, invalidos, limparInvalido }) {
  /** @param {number} k @param {Record<string, any>} patch */
  const mudar = (k, patch) => {
    limparInvalido(`mao_de_obra.${k}`);
    setLinhas((lista) => lista.map((l, j) => (j === k ? { ...l, ...patch } : l)));
  };
  return (
    <section className="col-span-12 min-w-0" aria-label={t("activities.maoDeObra", "Mão de obra")} data-testid="lancar-etapa-mao-de-obra">
      <p className="mb-1 text-[12px] font-semibold uppercase text-[var(--mg-text-2,#475569)]">{t("activities.maoDeObra", "Mão de obra")}</p>
      {linhas.length === 0 ? <p className={TEXTO_FRACO}>{t("activities.ninguem", "Ninguém.")}</p> : null}
      <div className="space-y-2">
        {linhas.map((l, k) => (
          <div key={l.chave} className={CARTAO} data-testid={`lancar-etapa-pessoa-${k}`}>
            <B1Field label={t("activities.pessoa", "Pessoa")} required span={12} hasValue={Boolean(l.parceiro_id)} disabled={enviando} error={invalidos.includes(`mao_de_obra.${k}.pessoa`) ? t("activities.escolhaAPessoa", "Escolha a pessoa") : undefined}>
              <B1Select
                value={l.parceiro_id}
                onChange={(e) => {
                  const p = funcionarios.find((f) => String(f.id) === e.target.value);
                  // Diarista abre em diárias; os outros, em horas. A pessoa pode trocar.
                  mudar(k, { parceiro_id: e.target.value, parceiro_nome: p?.nome || "", unidade: p?.funcionario_tipo === "DIARISTA" ? "DIARIA" : "HORA" });
                }}
                className={B1_FIELD_CTL_CLS}
                aria-label={t("activities.pessoa2", "Pessoa {{k}}", { k: k + 1 })}
                pesquisa="sempre"
                maiusculas
                disabled={enviando}
              >
                <option value="">{t("common.selecione", "Selecione")}</option>
                {opcoesComGravada(funcionarios, l.parceiro_id, l.parceiro_nome, (f) => String(f.nome || "").toUpperCase()).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </B1Select>
            </B1Field>
            <B1Field label={t("activities.em", "Em")} required span={5} hasValue disabled={enviando}>
              <B1Select
                value={l.unidade}
                onChange={(e) => mudar(k, { unidade: e.target.value === "DIARIA" ? "DIARIA" : "HORA" })}
                className={B1_FIELD_CTL_CLS}
                aria-label={t("activities.horasOuDiariasDaPessoa", "Horas ou diárias da pessoa {{k}}", { k: k + 1 })}
                disabled={enviando}
              >
                <option value="HORA">{t("activities.horas", "Horas")}</option>
                <option value="DIARIA">{t("activities.diarias", "Diárias")}</option>
              </B1Select>
            </B1Field>
            <B1Field
              label={l.unidade === "DIARIA" ? t("activities.diarias", "Diárias") : t("activities.horas", "Horas")}
              required
              span={6}
              hasValue={Boolean(l.quantidade)}
              disabled={enviando}
              error={invalidos.includes(`mao_de_obra.${k}.quantidade`) ? (l.unidade === "DIARIA" ? t("activities.de0A", "De 0 a {{maximo}}", { maximo: DIARIAS_MAX }) : t("activities.maiorQueZero", "Maior que zero")) : undefined}
            >
              <input
                type="text"
                inputMode="decimal"
                value={l.quantidade}
                onChange={(e) => mudar(k, { quantidade: soDecimal(e.target.value) })}
                className={CTL_NUMERO}
                disabled={enviando}
                autoComplete="off"
                aria-label={t("activities.quantidadeDaPessoa", "Quantidade da pessoa {{k}}", { k: k + 1 })}
                data-testid={`lancar-etapa-pessoa-${k}-quantidade`}
              />
            </B1Field>
            <div className="col-span-1 flex items-end justify-end pt-5">
              <button
                type="button"
                className={BOTAO_TIRAR}
                aria-label={t("activities.tirarAPessoa", "Tirar a pessoa {{k}}", { k: k + 1 })}
                title={t("activities.tirarPessoa", "Tirar pessoa")}
                disabled={enviando}
                onClick={() => {
                  limparInvalido("mao_de_obra.");
                  setLinhas((lista) => lista.filter((_, j) => j !== k));
                }}
              >
                <Trash2 size={16} aria-hidden />
              </button>
            </div>
          </div>
        ))}
      </div>
      {podeIncluir ? (
        <B1BotaoDeApoio
          rotulo={t("activities.porPessoa", "Pôr pessoa")}
          onClick={() => setLinhas((lista) => [...lista, { chave: novaChave("pessoa"), parceiro_id: "", parceiro_nome: "", unidade: "HORA", quantidade: "" }])}
          comMais
          disabled={enviando || linhas.length >= MAO_DE_OBRA_MAX}
          testId="lancar-etapa-pessoa-incluir"
          noComputador={
            <button
              type="button"
              className={`${BOTAO} mt-2`}
              disabled={enviando || linhas.length >= MAO_DE_OBRA_MAX}
              onClick={() => setLinhas((lista) => [...lista, { chave: novaChave("pessoa"), parceiro_id: "", parceiro_nome: "", unidade: "HORA", quantidade: "" }])}
              data-testid="lancar-etapa-pessoa-incluir"
            >
              <Plus size={16} aria-hidden /> {t("activities.porPessoa", "Pôr pessoa")}
            </button>
          }
        />
      ) : null}
    </section>
  );
}

/** "TRATOR 1: 1000 → 1008,5 h". @param {any} m */
export const textoDaMaquina = (m) =>
  `${String(m?.bem_nome || "—").toUpperCase()}${m?.implemento_nome ? ` + ${String(m.implemento_nome).toUpperCase()}` : ""}: ${textoDoNumero(m?.leitura_inicial)} → ${textoDoNumero(m?.leitura_final)} ${m?.medidor_unidade || ""}`.trim();

/** "JOÃO: 1 diária" / "ANA: 6,5 h". @param {any} p */
export const textoDaPessoa = (p) => {
  const q = Number(p?.quantidade);
  const quanto = p?.unidade === "DIARIA" ? t("activities.diarias2", { one: "{{quantidade}} diária", other: "{{quantidade}} diárias" }, { count: q, quantidade: textoDoNumero(q) }) : `${textoDoNumero(q)} h`;
  return `${String(p?.parceiro_nome || "—").toUpperCase()}: ${quanto}`;
};
