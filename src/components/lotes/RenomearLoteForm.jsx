import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { Input as InputBase } from "@/components/ui/input";
import { Textarea as TextareaBase } from "@/components/ui/textarea";
import B1Select from "@/components/cadastro/base1/B1Select";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { LancLoteForm, LancLoteRodape, LancLoteSegmento, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import {
  NOME_LOTE_MAX,
  SEM_LOTE_ROTULO,
  calcularPreviaLoteOperacional,
  categoriasDoLoteNoEscopo,
  loteDaPosicao,
} from "@/domain/rebanho/loteOperacional";
import { dataOperacional } from "@/domain/lotes/manejoRebanho";
import { getTodayLocalDate } from "@/components/utils/pecuariaUtils";

const FL = LancField;
const Input = /** @type {any} */ (InputBase);
const Textarea = /** @type {any} */ (TextareaBase);

const SEM_LOTE_VALOR = "__sem_lote__";
const TODAS = "todas";
const SELECIONADAS = "selecionadas";

const gerarOperationId = () =>
  `loteop-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

/**
 * Formulário simples "Renomear lote" / "Atribuir lote" (D-PROD-508).
 *
 * Opera estritamente sobre o ledger único via `POST /rebanho/comandos/lote-operacional`:
 *  - Lote atual (somente leitura ou seletor se houver mais de um lote no pasto)
 *  - Novo nome do lote (sem exigir sigla ou cor; com sugestão de lotes existentes)
 *  - Aplicar em: Todas as categorias OU Categorias selecionadas (agrupando subdivisões por identificador/sexo)
 *  - Escopo visível: pasto atual por padrão; renomeação global de toda a fazenda somente explícita e confirmada
 *  - Conflito com lote existente: aviso explícito + confirmação obrigatória, sem fusão silenciosa
 *  - Prévia objetiva antes de registrar, prevenção de duplo envio e recusa clara offline.
 *
 * @param {{
 *   posicoes: any[],
 *   posicoesFazenda?: any[],
 *   lotesExistentes?: Array<{ id: string, nome: string, nome_normalizado?: string, cabecas_ativas?: number }>,
 *   empresaSelecionadaId: string,
 *   areaId: string|null,
 *   areaNome: string,
 *   onSubmit: (corpo: Record<string, any>) => Promise<unknown> | void,
 *   onCancel: () => void,
 * }} props
 */
export default function RenomearLoteForm({
  posicoes = [],
  posicoesFazenda = [],
  lotesExistentes = [],
  empresaSelecionadaId,
  areaId,
  areaNome,
  onSubmit,
  onCancel,
}) {
  const datalistId = useId();
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  useEffect(() => {
    const atualizar = () => setOnline(typeof navigator === "undefined" ? true : navigator.onLine !== false);
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => {
      window.removeEventListener("online", atualizar);
      window.removeEventListener("offline", atualizar);
    };
  }, []);

  const posicoesAtivas = useMemo(
    () => (Array.isArray(posicoes) ? posicoes.filter((p) => p && Number(p.quantidade_cabecas) > 0 && !p._grupoNovoNoAparelho) : []),
    [posicoes],
  );

  // Lotes distintos presentes no contexto atual (pasto ou seleção).
  const lotesNoContexto = useMemo(() => {
    /** @type {Map<string, { chave: string, id: string|null, nome: string, semLote: boolean, cabecas: number, posicoes: any[] }>} */
    const mapa = new Map();
    for (const p of posicoesAtivas) {
      const info = loteDaPosicao(p);
      const chave = info.id ?? SEM_LOTE_VALOR;
      let item = mapa.get(chave);
      if (!item) {
        item = { chave, id: info.id, nome: info.nome, semLote: info.semLote, cabecas: 0, posicoes: [] };
        mapa.set(chave, item);
      }
      item.cabecas += Number(p.quantidade_cabecas) || 0;
      item.posicoes.push(p);
    }
    return [...mapa.values()].sort((a, b) => {
      if (a.semLote !== b.semLote) return a.semLote ? 1 : -1;
      return a.nome.localeCompare(b.nome, "pt-BR", { numeric: true, sensitivity: "base" });
    });
  }, [posicoesAtivas]);

  const [loteChave, setLoteChave] = useState(() => lotesNoContexto[0]?.chave ?? SEM_LOTE_VALOR);
  const loteSelecionado = useMemo(
    () => lotesNoContexto.find((l) => l.chave === loteChave) ?? lotesNoContexto[0] ?? null,
    [lotesNoContexto, loteChave],
  );

  const [novoNome, setNovoNome] = useState("");
  const [modoCategorias, setModoCategorias] = useState(/** @type {'todas'|'selecionadas'} */ (TODAS));
  const [categoriasMarcadas, setCategoriasMarcadas] = useState(/** @type {string[]} */ ([]));
  const [escopoGlobal, setEscopoGlobal] = useState(false);
  const [confirmarExistente, setConfirmarExistente] = useState(false);
  const [data, setData] = useState(() => getTodayLocalDate());
  const [observacoes, setObservacoes] = useState("");
  const [erro, setErro] = useState(/** @type {string|null} */ (null));
  const [enviando, setEnviando] = useState(false);
  const enviandoRef = useRef(false);
  const operationIdRef = useRef(/** @type {string|null} */ (null));

  // Todas as posições ativas deste lote na fazenda inteira (para detectar presença em outros pastos).
  const posicoesDoLoteNaFazenda = useMemo(() => {
    if (!loteSelecionado) return [];
    const base = Array.isArray(posicoesFazenda) && posicoesFazenda.length ? posicoesFazenda : posicoesAtivas;
    return base.filter((p) => p && Number(p.quantidade_cabecas) > 0 && (loteDaPosicao(p).id ?? null) === (loteSelecionado.id ?? null));
  }, [loteSelecionado, posicoesFazenda, posicoesAtivas]);

  const outrosPastosCount = useMemo(() => {
    if (!loteSelecionado?.id || !areaId) return 0;
    const outrasAreas = new Set(
      posicoesDoLoteNaFazenda
        .map((p) => String(p.area_atual_id ?? p.area_id ?? ""))
        .filter((id) => id && id !== String(areaId)),
    );
    return outrasAreas.size;
  }, [loteSelecionado, posicoesDoLoteNaFazenda, areaId]);

  const cabecasEmOutrosPastos = useMemo(() => {
    if (!loteSelecionado?.id || !areaId) return 0;
    return posicoesDoLoteNaFazenda
      .filter((p) => String(p.area_atual_id ?? p.area_id ?? "") !== String(areaId))
      .reduce((s, p) => s + (Number(p.quantidade_cabecas) || 0), 0);
  }, [loteSelecionado, posicoesDoLoteNaFazenda, areaId]);

  const escopoAtual = escopoGlobal && Boolean(loteSelecionado?.id) && modoCategorias === TODAS ? "fazenda" : "pasto";
  const posicoesDoEscopo = useMemo(() => {
    if (!loteSelecionado) return [];
    return escopoAtual === "fazenda" ? posicoesDoLoteNaFazenda : loteSelecionado.posicoes;
  }, [escopoAtual, loteSelecionado, posicoesDoLoteNaFazenda]);

  const categoriasDisponiveis = useMemo(() => categoriasDoLoteNoEscopo(posicoesDoEscopo), [posicoesDoEscopo]);

  // Lista combinada de lotes existentes (servidor + posições da fazenda) para sugestão e alerta de conflito.
  const catalogoLotes = useMemo(() => {
    /** @type {Map<string, { id: string, nome: string, nome_normalizado?: string, cabecas_ativas?: number }>} */
    const m = new Map();
    for (const l of Array.isArray(lotesExistentes) ? lotesExistentes : []) {
      if (l?.id && l?.nome) m.set(String(l.id), { ...l, id: String(l.id) });
    }
    for (const p of Array.isArray(posicoesFazenda) ? posicoesFazenda : posicoesAtivas) {
      const info = loteDaPosicao(p);
      if (!info.id || m.has(info.id)) continue;
      m.set(info.id, { id: info.id, nome: info.nome });
    }
    return [...m.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true, sensitivity: "base" }));
  }, [lotesExistentes, posicoesFazenda, posicoesAtivas]);

  const previa = useMemo(
    () =>
      calcularPreviaLoteOperacional({
        posicoesEscopo: posicoesDoEscopo,
        posicoesFazenda: posicoesDoLoteNaFazenda,
        loteOrigemId: loteSelecionado?.id ?? null,
        loteOrigemNome: loteSelecionado?.semLote ? null : loteSelecionado?.nome ?? null,
        modoCategorias,
        categoriasManejoSelecionadas: categoriasMarcadas,
        novoNome,
        lotesExistentes: catalogoLotes,
        escopo: escopoAtual,
      }),
    [posicoesDoEscopo, posicoesDoLoteNaFazenda, loteSelecionado, modoCategorias, categoriasMarcadas, novoNome, catalogoLotes, escopoAtual],
  );

  // Reinicia confirmação de lote existente e chave idempotente se o usuário mudar a intenção.
  const resetarIntencao = () => {
    setErro(null);
    operationIdRef.current = null;
  };

  const alternarCategoria = (/** @type {string} */ cat) => {
    resetarIntencao();
    setCategoriasMarcadas((atual) => (atual.includes(cat) ? atual.filter((c) => c !== cat) : [...atual, cat]));
  };

  const ehRenomeacaoIntegral = previa.modoExecucao === "renomeacao_integral";
  const acaoRotulo = loteSelecionado?.semLote ? "Atribuir lote" : "Renomear lote";
  const precisaConfirmarExistente = previa.conflitoLoteExistente && !confirmarExistente;
  const podeEnviar = Boolean(online && previa.valido && !precisaConfirmarExistente && !enviando && (ehRenomeacaoIntegral || data));

  const handleSubmit = async (/** @type {any} */ e) => {
    e?.preventDefault?.();
    if (enviandoRef.current) return;
    if (!online) {
      setErro("Sem internet: a alteração de lote exige conexão com o servidor. Nada foi gravado.");
      return;
    }
    if (!loteSelecionado) {
      setErro("Nenhuma posição ativa disponível neste pasto.");
      return;
    }
    if (!previa.valido) {
      setErro(previa.motivoErro || "Confira os dados informados.");
      return;
    }
    if (previa.conflitoLoteExistente && !confirmarExistente) {
      setErro(`Já existe o lote "${previa.loteExistente?.nome}". Marque a confirmação para atribuir os animais ao lote existente ou informe outro nome.`);
      return;
    }
    if (!ehRenomeacaoIntegral && !data) {
      setErro("Informe a data da operação.");
      return;
    }

    if (!operationIdRef.current) operationIdRef.current = gerarOperationId();

    const corpo = {
      operation_id: operationIdRef.current,
      empresa_id: empresaSelecionadaId,
      escopo: escopoAtual,
      ...(escopoAtual === "pasto" && areaId ? { area_id: areaId } : {}),
      lote_origem_id: loteSelecionado.id ?? null,
      novo_nome: previa.nomeNormalizado,
      modo_categorias: modoCategorias,
      ...(modoCategorias === SELECIONADAS ? { categorias_manejo_selecionadas: [...categoriasMarcadas].sort() } : {}),
      esperado_posicao_ids: previa.posicaoIds,
      esperado_total_cabecas: previa.totalCabecas,
      esperado_saldos: previa.esperadoSaldos,
      confirmar_escopo_global: escopoAtual === "fazenda",
      confirmar_lote_existente: Boolean(previa.conflitoLoteExistente && confirmarExistente),
      ...(previa.conflitoLoteExistente && confirmarExistente && previa.loteExistente?.id
        ? { confirmar_lote_existente_id: previa.loteExistente.id }
        : {}),
      ...(data ? { data_movimentacao: dataOperacional(data) } : {}),
      ...(observacoes.trim() ? { observacoes: observacoes.trim() } : {}),
    };

    enviandoRef.current = true;
    setEnviando(true);
    setErro(null);
    try {
      await onSubmit(corpo);
    } catch (falha) {
      const msg = /** @type {any} */ (falha)?.mensagemTela || getApiErrorMessage(falha, "Não foi possível registrar a alteração do lote.");
      setErro(msg);
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  if (!lotesNoContexto.length) {
    return (
      <LancLoteForm onSubmit={(e) => e.preventDefault()}>
        <Cartao titulo="Lote">
          <p className="mk-lt__nota" data-testid="renomear-lote-vazio">
            Não há posições sincronizadas com cabeças neste pasto para alterar o lote.
          </p>
        </Cartao>
        <LancLoteRodape onCancelar={onCancel} textoAcao={acaoRotulo} enviando={false} disabled />
      </LancLoteForm>
    );
  }

  return (
    <LancLoteForm onSubmit={handleSubmit}>
      {!online ? (
        <Nota alerta>
          <span data-testid="renomear-lote-aviso-offline">
            Sem internet: a alteração de lote exige conexão com o servidor para manter saldos e histórico consistentes. Nada será gravado offline.
          </span>
        </Nota>
      ) : null}

      <Cartao titulo="Lote" testId="renomear-lote-cartao-origem">
        {lotesNoContexto.length > 1 ? (
          <FL label="Lote atual" required>
            <B1Select
              value={loteSelecionado?.chave ?? SEM_LOTE_VALOR}
              onChange={(e) => {
                resetarIntencao();
                setLoteChave(e.target.value);
                setCategoriasMarcadas([]);
                setEscopoGlobal(false);
                setConfirmarExistente(false);
              }}
              className={LL_CTL}
              aria-label="Lote atual"
            >
              {lotesNoContexto.map((l) => (
                <option key={l.chave} value={l.chave}>
                  {`${l.nome} · ${l.cabecas} cab`}
                </option>
              ))}
            </B1Select>
          </FL>
        ) : (
          <FL label="Lote atual">
            <Input
              value={`${loteSelecionado?.nome ?? SEM_LOTE_ROTULO} (${loteSelecionado?.cabecas ?? 0} cab neste pasto)`}
              readOnly
              className={LL_CTL}
              aria-label="Lote atual"
            />
          </FL>
        )}

        <FL label="Novo nome do lote" required>
          <Input
            value={novoNome}
            onChange={(e) => {
              resetarIntencao();
              setNovoNome(e.target.value);
              setConfirmarExistente(false);
            }}
            list={datalistId}
            maxLength={NOME_LOTE_MAX}
            placeholder="Ex.: LOTE 15"
            className={LL_CTL}
            aria-label="Novo nome do lote"
          />
          <datalist id={datalistId}>
            {catalogoLotes
              .filter((l) => l.id !== loteSelecionado?.id)
              .map((l) => (
                <option key={l.id} value={l.nome} />
              ))}
          </datalist>
        </FL>

        {catalogoLotes.filter((l) => l.id !== loteSelecionado?.id).length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1" aria-label="Lotes existentes na fazenda">
            <span className="text-[11px] text-[var(--ds-texto-2)]">Lotes da fazenda:</span>
            {catalogoLotes
              .filter((l) => l.id !== loteSelecionado?.id)
              .slice(0, 6)
              .map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => {
                    resetarIntencao();
                    setNovoNome(l.nome);
                    setConfirmarExistente(false);
                  }}
                  className="rounded-full border border-[var(--ds-linha)] bg-[var(--ds-superficie-suave)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ds-texto)] hover:border-[var(--ds-acento)]"
                >
                  {l.nome}
                </button>
              ))}
          </div>
        ) : null}
      </Cartao>

      <Cartao titulo="Aplicar em" testId="renomear-lote-cartao-escopo">
        <LancLoteSegmento
          rotulo="Aplicar em"
          opcoes={[
            { value: TODAS, label: "Todas as categorias" },
            { value: SELECIONADAS, label: "Categorias selecionadas" },
          ]}
          valor={modoCategorias}
          onChange={(v) => {
            resetarIntencao();
            setModoCategorias(/** @type {'todas'|'selecionadas'} */ (v));
            if (v === SELECIONADAS) setEscopoGlobal(false);
          }}
        />

        <p className="mk-lt__nota" data-testid="renomear-lote-escopo">
          Escopo:{" "}
          <strong>
            {escopoAtual === "fazenda"
              ? `Toda a fazenda (${previa.areasAfetadas.length} pastos)`
              : `Pasto ${areaNome || "atual"}`}
          </strong>{" "}
          · Somente animais de <strong>{loteSelecionado?.nome ?? SEM_LOTE_ROTULO}</strong>.
        </p>

        {modoCategorias === SELECIONADAS ? (
          <div className="space-y-1.5" role="group" aria-label="Categorias selecionadas">
            {categoriasDisponiveis.map((cat) => {
              const marcada = categoriasMarcadas.includes(cat.categoriaIdentidade);
              return (
                <label
                  key={cat.categoriaIdentidade}
                  className="flex cursor-pointer items-start justify-between gap-2 rounded-lg border border-[var(--ds-linha)] bg-[var(--ds-superficie)] px-3 py-2 text-xs text-[var(--ds-texto)]"
                >
                  <span className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={marcada}
                      onChange={() => alternarCategoria(cat.categoriaIdentidade)}
                      aria-label={cat.rotulo}
                      className="mt-0.5 accent-[var(--ds-acento)]"
                    />
                    <span>
                      <strong className="block font-semibold">{cat.rotulo}</strong>
                      {cat.subdivisoes.length > 0 ? (
                        <span className="block text-[11px] text-[var(--ds-texto-2)]">
                          {cat.subdivisoes.join(" · ")}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{cat.cabecas} cab</span>
                </label>
              );
            })}
          </div>
        ) : null}

        {outrosPastosCount > 0 && loteSelecionado?.id ? (
          <div className="rounded-lg border border-[var(--ds-linha)] bg-[var(--ds-superficie-suave)] p-2.5 text-xs text-[var(--ds-texto)]">
            <p className="mb-1.5">
              <strong>{loteSelecionado.nome}</strong> também possui{" "}
              <strong>{cabecasEmOutrosPastos} cab</strong> em outros{" "}
              <strong>{outrosPastosCount}</strong> {outrosPastosCount === 1 ? "pasto" : "pastos"} da fazenda.
              Por padrão, somente o pasto atual é alterado.
            </p>
            {modoCategorias === TODAS ? (
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  checked={escopoGlobal}
                  onChange={(e) => {
                    resetarIntencao();
                    setEscopoGlobal(e.target.checked);
                  }}
                  aria-label="Aplicar em toda a fazenda"
                  className="mt-0.5 accent-[var(--ds-acento)]"
                />
                <span>
                  Aplicar em <strong>toda a fazenda</strong> (renomear todas as{" "}
                  {previa.totalCabecasOrigemFazenda} cab de {loteSelecionado.nome} em todos os pastos).
                </span>
              </label>
            ) : null}
          </div>
        ) : null}

        {!ehRenomeacaoIntegral ? (
          <FL label="Data" required>
            <B1DatePicker
              value={data}
              max={getTodayLocalDate()}
              onChange={(v) => {
                resetarIntencao();
                setData(v);
              }}
              className={LL_CTL}
              aria-label="Data"
            />
          </FL>
        ) : null}

        <FL label="Observações">
          <Textarea
            value={observacoes}
            onChange={(e) => {
              resetarIntencao();
              setObservacoes(e.target.value);
            }}
            rows={2}
            maxLength={4000}
            placeholder="Opcional"
            className={LL_CTL}
            aria-label="Observações"
          />
        </FL>
      </Cartao>

      <Cartao titulo="Prévia da alteração" testId="renomear-lote-cartao-previa">
        <div className="space-y-1.5 text-xs text-[var(--ds-texto)]" data-testid="renomear-lote-previa">
          <p>
            <strong>Ação:</strong>{" "}
            {previa.modoExecucao === "renomeacao_integral"
              ? `Renomeação integral de "${loteSelecionado?.nome}" para "${previa.nomeNormalizado || "—"}" (mantém a identidade interna estável, sem mover cabeças).`
              : previa.modoExecucao === "atribuicao"
                ? `Atribuição de ${previa.totalCabecas} cab (${SEM_LOTE_ROTULO}) ao novo lote "${previa.nomeNormalizado || "—"}".`
                : previa.modoExecucao === "atribuicao_lote_existente"
                  ? `Atribuição de ${previa.totalCabecas} cab ao lote existente "${previa.loteExistente?.nome || previa.nomeNormalizado || "—"}" (preserva categorias, identificadores e origens).`
                  : `Reatribuição de ${previa.totalCabecas} cab de "${loteSelecionado?.nome}" para "${previa.nomeNormalizado || "—"}" (${loteSelecionado?.nome} mantém ${previa.restantesNaOrigem} cab).`}
          </p>
          <p>
            <strong>Afetados:</strong> {previa.totalCabecas} cab ·{" "}
            {previa.categoriasAfetadas.length ? previa.categoriasAfetadas.join(", ") : "nenhuma categoria"}
          </p>
        </div>

        {previa.conflitoLoteExistente && previa.loteExistente ? (
          <div className="mt-2 space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-100" data-testid="renomear-lote-conflito">
            <p>
              Já existe o lote <strong>{previa.loteExistente.nome}</strong> nesta fazenda
              {typeof previa.loteExistente.cabecas_ativas === "number" ? ` (${previa.loteExistente.cabecas_ativas} cab ativas)` : ""}.
              Não há fusão silenciosa: confirme abaixo se deseja atribuir estes animais ao lote existente ou escolha outro nome.
            </p>
            <label className="flex cursor-pointer items-start gap-2 font-medium">
              <input
                type="checkbox"
                checked={confirmarExistente}
                onChange={(e) => {
                  resetarIntencao();
                  setConfirmarExistente(e.target.checked);
                }}
                aria-label="Confirmar atribuição ao lote existente"
                className="mt-0.5 accent-[var(--ds-acento)]"
              />
              <span>Confirmo atribuir estes animais ao lote existente {previa.loteExistente.nome}.</span>
            </label>
          </div>
        ) : null}

        {erro ? (
          <p role="alert" className="mk-ll__texto mt-2 text-red-700 dark:text-red-400">
            {erro}
          </p>
        ) : null}
      </Cartao>

      <LancLoteRodape
        onCancelar={onCancel}
        cancelarDesabilitado={enviando}
        textoAcao={acaoRotulo}
        textoEnviando="Registrando..."
        enviando={enviando}
        disabled={!podeEnviar}
      />
    </LancLoteForm>
  );
}
