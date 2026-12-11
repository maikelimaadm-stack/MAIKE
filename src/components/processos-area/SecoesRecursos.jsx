import React, { useEffect, useRef, useState } from "react";
import B1Select from "@/components/cadastro/base1/B1Select";
import LancField from "@/components/cadastro/base1/LancField";
import { LL_CTL, LancLoteAdicionar, LancLoteAviso, LancLoteItem } from "@/components/lotes/LancamentoLoteUi";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import SimNao from "@/components/common/SimNao";

/**
 * ATIVIDADES-E2 — as seções "Máquinas" e "Mão de obra" do Lançar.
 *
 * Máquina: a pessoa escolhe o bem (máquina ou veículo), o implemento (opcional) e digita só a leitura FINAL. A inicial
 * vem da série do bem na data (`lerLeitura`); sem leitura até a data, a pessoa digita a inicial. Uso acima do salto
 * máximo do tipo do bem pede a confirmação na linha.
 *
 * Mão de obra: funcionário da fazenda, horas ou diárias (diarista abre em diárias, os outros em horas) e a quantidade.
 */

export const MAQUINAS_MAX = 10;
export const MAO_DE_OBRA_MAX = 20;
export const DIARIAS_MAX = 31;

const UNIDADE_DO_MEDIDOR = { HORIMETRO: "h", ODOMETRO: "km", CICLOS: "ciclos" };

/** Número → texto pt-BR ("1008,5"); sem número, "". @param {unknown} valor */
const textoDoNumero = (valor) => {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  return Number.isFinite(n) ? String(Math.round(n * 10000) / 10000).replace(".", ",") : "";
};

let contador = 0;
const novaChave = (prefixo) => {
  contador += 1;
  return `${prefixo}-${contador}`;
};

/** Só dígitos e uma vírgula. @param {string} v */
const soDecimal = (v) => v.replace(/[^\d,]/g, "");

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
 * @param {any} linha @param {{ carregando: boolean, info: any }|undefined} leitura
 */
export const contaDaMaquina = (linha, leitura) => {
  const info = leitura?.info ?? null;
  const automatica = info?.leitura_inicial ? Number(info.leitura_inicial.leitura) : null;
  const precisaInicial = Boolean(leitura && !leitura.carregando && info && !info.leitura_inicial);
  const inicial = automatica ?? (precisaInicial ? parseDecimalPtBR(linha.leitura_inicial) : null);
  const final = parseDecimalPtBR(linha.leitura_final);
  const uso = inicial !== null && final !== null ? Math.round((final - inicial) * 10000) / 10000 : null;
  const teto = info?.salto_maximo !== null && info?.salto_maximo !== undefined ? Number(info.salto_maximo) : null;
  const saltoGrande = uso !== null && teto !== null && uso > teto;
  return { automatica, precisaInicial, inicial, final, uso, teto, saltoGrande, unidade: info?.medidor_unidade || UNIDADE_DO_MEDIDOR[info?.medidor_tipo] || "" };
};

/** Os campos faltando numa máquina. @param {any} linha @param {number} k @param {ReturnType<typeof contaDaMaquina>} conta */
export const faltandoNaMaquina = (linha, k, conta) => {
  const faltando = [];
  if (!linha.bem_id) faltando.push(`maquinas.${k}.bem`);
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
    <Cartao titulo="Máquinas" testId="lancar-etapa-maquinas">
      <Nota>Digite só a leitura final: a inicial vem da última leitura da máquina.</Nota>
      {linhas.length === 0 ? <Nota>Nenhuma máquina.</Nota> : null}
      {linhas.map((l, k) => {
        const conta = contaDaMaquina(l, leituras.get(String(l.bem_id)));
        const carregando = Boolean(l.bem_id && leituras.get(String(l.bem_id))?.carregando);
        const unidade = conta.unidade;
        return (
          <LancLoteItem
            key={l.chave}
            testId={`lancar-etapa-maquina-${k}`}
            titulo={String(l.bem_nome || `Máquina ${k + 1}`).toUpperCase()}
            rotuloRemover={`Tirar a máquina ${k + 1}`}
            onRemover={() => {
              if (enviando) return;
              limparInvalido("maquinas.");
              setLinhas((lista) => lista.filter((_, j) => j !== k));
            }}
          >
            <LancField label="Máquina" required className="mk-ll__cheio" error={invalidos.includes(`maquinas.${k}.bem`) ? "Escolha a máquina" : undefined}>
              <B1Select
                value={l.bem_id}
                onChange={(e) => {
                  const b = maquinas.find((m) => String(m.id) === e.target.value);
                  mudar(k, { bem_id: e.target.value, bem_nome: b?.nome || "", leitura_inicial: "", confirmar_salto: false });
                }}
                className={LL_CTL}
                aria-label={`Máquina ${k + 1}`}
                pesquisa="sempre"
                maiusculas
                disabled={enviando}
              >
                <option value="">SELECIONE</option>
                {opcoesComGravada(maquinas, l.bem_id, l.bem_nome, nomeComFrota).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </B1Select>
            </LancField>
            <LancField label="Implemento" className="mk-ll__cheio">
              <B1Select
                value={l.implemento_bem_id}
                onChange={(e) => {
                  const i = implementos.find((m) => String(m.id) === e.target.value);
                  mudar(k, { implemento_bem_id: e.target.value, implemento_nome: i?.nome || "" });
                }}
                className={LL_CTL}
                aria-label={`Implemento da máquina ${k + 1}`}
                pesquisa="sempre"
                maiusculas
                disabled={enviando}
              >
                <option value="">NENHUM</option>
                {opcoesComGravada(implementos, l.implemento_bem_id, l.implemento_nome, nomeComFrota).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </B1Select>
            </LancField>
            {conta.precisaInicial ? (
              <LancField
                label={unidade ? `Leitura inicial (${unidade})` : "Leitura inicial"}
                required
                error={invalidos.includes(`maquinas.${k}.inicial`) ? "Informe a leitura inicial" : undefined}
              >
                <input
                  type="text"
                  inputMode="decimal"
                  value={l.leitura_inicial}
                  onChange={(e) => mudar(k, { leitura_inicial: soDecimal(e.target.value), confirmar_salto: false })}
                  className={`${LL_CTL} text-center tabular-nums`}
                  disabled={enviando}
                  autoComplete="off"
                  aria-label={`Leitura inicial da máquina ${k + 1}`}
                  data-testid={`lancar-etapa-maquina-${k}-inicial`}
                />
              </LancField>
            ) : (
              <Nota testId={`lancar-etapa-maquina-${k}-inicial-auto`}>
                Leitura inicial: <b>{carregando ? "…" : conta.automatica !== null ? `${textoDoNumero(conta.automatica)} ${unidade}`.trim() : "—"}</b>
              </Nota>
            )}
            <LancField
              label={unidade ? `Leitura final (${unidade})` : "Leitura final"}
              required
              error={invalidos.includes(`maquinas.${k}.final`) ? "Maior que a inicial" : undefined}
            >
              <input
                type="text"
                inputMode="decimal"
                value={l.leitura_final}
                onChange={(e) => mudar(k, { leitura_final: soDecimal(e.target.value), confirmar_salto: false })}
                className={`${LL_CTL} text-center tabular-nums`}
                disabled={enviando}
                autoComplete="off"
                aria-label={`Leitura final da máquina ${k + 1}`}
                data-testid={`lancar-etapa-maquina-${k}-final`}
              />
            </LancField>
            {conta.uso !== null && conta.uso > 0 ? (
              <Nota className="mk-ll__cheio" testId={`lancar-etapa-maquina-${k}-uso`}>
                Uso: <b>{textoDoNumero(conta.uso)} {unidade}</b>
              </Nota>
            ) : null}
            {conta.saltoGrande ? (
              <div className="mk-ll__cheio">
                <LancLoteAviso tom="ambar">
                  <label className="mk-simnao flex min-h-[44px] min-w-0 items-center gap-2 text-[13px]">
                    <SimNao
                      className="shrink-0"
                      style={{ width: 20, height: 20 }}
                      checked={l.confirmar_salto === true}
                      disabled={enviando}
                      onChange={(v) => mudar(k, { confirmar_salto: v })}
                      testId={`lancar-etapa-maquina-${k}-salto`}
                    />
                    <span className="min-w-0">
                      O uso passa do salto máximo ({textoDoNumero(conta.teto)} {unidade}). Confirmo a leitura.
                    </span>
                  </label>
                </LancLoteAviso>
              </div>
            ) : null}
            {invalidos.includes(`maquinas.${k}.salto`) ? (
              <p role="alert" className="mk-ll__cheio text-[12px] text-[var(--ds-erro)]">
                Confira a leitura e confirme o salto.
              </p>
            ) : null}
          </LancLoteItem>
        );
      })}
      {podeIncluir ? (
        <LancLoteAdicionar
          testId="lancar-etapa-maquina-incluir"
          disabled={enviando || linhas.length >= MAQUINAS_MAX}
          onClick={() =>
            setLinhas((lista) => [
              ...lista,
              { chave: novaChave("maquina"), bem_id: maquinas.length === 1 ? String(maquinas[0].id) : "", bem_nome: maquinas.length === 1 ? maquinas[0].nome : "", implemento_bem_id: "", implemento_nome: "", leitura_final: "", leitura_inicial: "", confirmar_salto: false },
            ])
          }
        >
          Pôr máquina
        </LancLoteAdicionar>
      ) : null}
    </Cartao>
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
    <Cartao titulo="Mão de obra" testId="lancar-etapa-mao-de-obra">
      {linhas.length === 0 ? <Nota>Ninguém.</Nota> : null}
      {linhas.map((l, k) => (
        <LancLoteItem
          key={l.chave}
          testId={`lancar-etapa-pessoa-${k}`}
          titulo={String(l.parceiro_nome || `Pessoa ${k + 1}`).toUpperCase()}
          rotuloRemover={`Tirar a pessoa ${k + 1}`}
          onRemover={() => {
            if (enviando) return;
            limparInvalido("mao_de_obra.");
            setLinhas((lista) => lista.filter((_, j) => j !== k));
          }}
        >
          <LancField label="Pessoa" required className="mk-ll__cheio" error={invalidos.includes(`mao_de_obra.${k}.pessoa`) ? "Escolha a pessoa" : undefined}>
            <B1Select
              value={l.parceiro_id}
              onChange={(e) => {
                const p = funcionarios.find((f) => String(f.id) === e.target.value);
                // Diarista abre em diárias; os outros, em horas. A pessoa pode trocar.
                mudar(k, { parceiro_id: e.target.value, parceiro_nome: p?.nome || "", unidade: p?.funcionario_tipo === "DIARISTA" ? "DIARIA" : "HORA" });
              }}
              className={LL_CTL}
              aria-label={`Pessoa ${k + 1}`}
              pesquisa="sempre"
              maiusculas
              disabled={enviando}
            >
              <option value="">SELECIONE</option>
              {opcoesComGravada(funcionarios, l.parceiro_id, l.parceiro_nome, (f) => String(f.nome || "").toUpperCase()).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </B1Select>
          </LancField>
          <LancField label="Em" required>
            <B1Select
              value={l.unidade}
              onChange={(e) => mudar(k, { unidade: e.target.value === "DIARIA" ? "DIARIA" : "HORA" })}
              className={LL_CTL}
              aria-label={`Horas ou diárias da pessoa ${k + 1}`}
              disabled={enviando}
            >
              <option value="HORA">HORAS</option>
              <option value="DIARIA">DIÁRIAS</option>
            </B1Select>
          </LancField>
          <LancField
            label={l.unidade === "DIARIA" ? "Diárias" : "Horas"}
            required
            error={invalidos.includes(`mao_de_obra.${k}.quantidade`) ? (l.unidade === "DIARIA" ? `De 0 a ${DIARIAS_MAX}` : "Maior que zero") : undefined}
          >
            <input
              type="text"
              inputMode="decimal"
              value={l.quantidade}
              onChange={(e) => mudar(k, { quantidade: soDecimal(e.target.value) })}
              className={`${LL_CTL} text-center tabular-nums`}
              disabled={enviando}
              autoComplete="off"
              aria-label={`Quantidade da pessoa ${k + 1}`}
              data-testid={`lancar-etapa-pessoa-${k}-quantidade`}
            />
          </LancField>
        </LancLoteItem>
      ))}
      {podeIncluir ? (
        <LancLoteAdicionar
          testId="lancar-etapa-pessoa-incluir"
          disabled={enviando || linhas.length >= MAO_DE_OBRA_MAX}
          onClick={() => setLinhas((lista) => [...lista, { chave: novaChave("pessoa"), parceiro_id: "", parceiro_nome: "", unidade: "HORA", quantidade: "" }])}
        >
          Pôr pessoa
        </LancLoteAdicionar>
      ) : null}
    </Cartao>
  );
}

/** "TRATOR 1: 1000 → 1008,5 h". @param {any} m */
export const textoDaMaquina = (m) =>
  `${String(m?.bem_nome || "—").toUpperCase()}${m?.implemento_nome ? ` + ${String(m.implemento_nome).toUpperCase()}` : ""}: ${textoDoNumero(m?.leitura_inicial)} → ${textoDoNumero(m?.leitura_final)} ${m?.medidor_unidade || ""}`.trim();

/** "JOÃO: 1 diária" / "ANA: 6,5 h". @param {any} p */
export const textoDaPessoa = (p) => {
  const q = Number(p?.quantidade);
  const quanto = p?.unidade === "DIARIA" ? `${textoDoNumero(q)} ${q === 1 ? "diária" : "diárias"}` : `${textoDoNumero(q)} h`;
  return `${String(p?.parceiro_nome || "—").toUpperCase()}: ${quanto}`;
};
