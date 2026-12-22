import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { Input as InputBase } from "@/components/ui/input";
import { Textarea as TextareaBase } from "@/components/ui/textarea";
import B1Select from "@/components/cadastro/base1/B1Select";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { LancLoteForm, LancLoteRodape, LancLoteSegmento, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { Cartao, LinhaCategoria, Nota } from "@/components/lotes/LancLotePadrao";
import SimNao from "@/components/common/SimNao";
import {
  NOME_LOTE_MAX,
  rotuloSemLote,
  calcularPreviaLoteOperacional,
  categoriasDoLoteNoEscopo,
  loteDaPosicao,
} from "@/domain/rebanho/loteOperacional";
import { dataOperacional } from "@/domain/lotes/manejoRebanho";
import { getTodayLocalDate } from "@/components/utils/pecuariaUtils";
import { t, tn } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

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
  const acaoRotulo = loteSelecionado?.semLote ? t("livestock.atribuirLote", "Atribuir lote") : t("livestock.renomearLote", "Renomear lote");
  const precisaConfirmarExistente = previa.conflitoLoteExistente && !confirmarExistente;
  const podeEnviar = Boolean(online && previa.valido && !precisaConfirmarExistente && !enviando && (ehRenomeacaoIntegral || data));

  const handleSubmit = async (/** @type {any} */ e) => {
    e?.preventDefault?.();
    if (enviandoRef.current) return;
    if (!online) {
      setErro(t("livestock.semInternetAAlteracaoDeLoteExige2", "Sem internet: a alteração de lote exige conexão com o servidor. Nada foi gravado."));
      return;
    }
    if (!loteSelecionado) {
      setErro(t("livestock.nenhumaPosicaoAtivaDisponivelNestePasto", "Nenhuma posição ativa disponível neste pasto."));
      return;
    }
    if (!previa.valido) {
      setErro(previa.motivoErro || t("livestock.confiraOsDadosInformados", "Confira os dados informados."));
      return;
    }
    if (previa.conflitoLoteExistente && !confirmarExistente) {
      setErro(t("livestock.jaExisteOLoteMarqueAConfirmacao", "Já existe o lote \"{{nome}}\". Marque a confirmação para atribuir os animais ao lote existente ou informe outro nome.", { nome: previa.loteExistente?.nome }));
      return;
    }
    if (!ehRenomeacaoIntegral && !data) {
      setErro(t("livestock.informeADataDaOperacao", "Informe a data da operação."));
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
      const msg = /** @type {any} */ (falha)?.mensagemTela || getApiErrorMessage(falha, t("livestock.naoFoiPossivelRegistrarAAlteracaoDo", "Não foi possível registrar a alteração do lote."));
      setErro(msg);
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  if (!lotesNoContexto.length) {
    return (
      <LancLoteForm onSubmit={(e) => e.preventDefault()}>
        <Cartao titulo={t("livestock.lote", "Lote")}>
          <Nota data-testid="renomear-lote-vazio">
            {t("livestock.naoHaPosicoesSincronizadasComCabecasNeste", "Não há posições sincronizadas com cabeças neste pasto para alterar o lote.")}
          </Nota>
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
            {t("livestock.semInternetAAlteracaoDeLoteExige", "Sem internet: a alteração de lote exige conexão com o servidor para manter saldos e histórico consistentes. Nada será gravado offline.")}
          </span>
        </Nota>
      ) : null}

      <Cartao titulo={t("livestock.lote", "Lote")} testId="renomear-lote-cartao-origem">
        {lotesNoContexto.length > 1 ? (
          <FL label={t("livestock.loteAtual", "Lote atual")} required>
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
              aria-label={t("livestock.loteAtual", "Lote atual")}
            >
              {lotesNoContexto.map((l) => (
                <option key={l.chave} value={l.chave}>
                  {`${l.nome} · ${t("livestock.cabecasCurto", "{{n}} cab", { n: l.cabecas })}`}
                </option>
              ))}
            </B1Select>
          </FL>
        ) : (
          <FL label={t("livestock.loteAtual", "Lote atual")}>
            <Input
              value={t("livestock.loteCabNestePasto", "{{lote}} ({{n}} cab neste pasto)", { lote: loteSelecionado?.nome ?? rotuloSemLote(), n: loteSelecionado?.cabecas ?? 0 })}
              readOnly
              className={LL_CTL}
              aria-label={t("livestock.loteAtual", "Lote atual")}
            />
          </FL>
        )}

        <FL label={t("livestock.novoNomeDoLote", "Novo nome do lote")} required>
          <Input
            value={novoNome}
            onChange={(e) => {
              resetarIntencao();
              setNovoNome(e.target.value);
              setConfirmarExistente(false);
            }}
            list={datalistId}
            maxLength={NOME_LOTE_MAX}
            placeholder={t("livestock.exLote15", "Ex.: LOTE 15")}
            className={LL_CTL}
            aria-label={t("livestock.novoNomeDoLote", "Novo nome do lote")}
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
          <div className="flex flex-wrap items-center gap-1.5 pt-1" aria-label={t("livestock.lotesExistentesNaFazenda", "Lotes existentes na fazenda")}>
            <span className="text-[11px] text-[var(--ds-texto-2)]">{t("livestock.lotesDaFazenda", "Lotes da fazenda:")}</span>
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

      <Cartao titulo={t("livestock.aplicarEm", "Aplicar em")} testId="renomear-lote-cartao-escopo">
        <LancLoteSegmento
          rotulo={t("livestock.aplicarEm", "Aplicar em")}
          opcoes={[
            { value: TODAS, label: t("livestock.todasAsCategorias", "Todas as categorias") },
            { value: SELECIONADAS, label: t("livestock.categoriasSelecionadas", "Categorias selecionadas") },
          ]}
          valor={modoCategorias}
          onChange={(v) => {
            resetarIntencao();
            setModoCategorias(/** @type {'todas'|'selecionadas'} */ (v));
            if (v === SELECIONADAS) setEscopoGlobal(false);
          }}
        />

        <Nota data-testid="renomear-lote-escopo">
          {tn("livestock.escopo", "Escopo:{{valor}}", { valor: " " })}
          <strong>
            {escopoAtual === "fazenda"
              ? t("livestock.todaAFazendaPastos", "Toda a fazenda ({{nAreasAfetadas}} pastos)", { nAreasAfetadas: previa.areasAfetadas.length })
              : t("livestock.pasto2", "Pasto {{areaNome}}", { areaNome: areaNome || t("livestock.atual", "atual") })}
          </strong>{" "}
          {t("livestock.somenteAnimaisDe", "· Somente animais de")} <strong>{loteSelecionado?.nome ?? rotuloSemLote()}</strong>.
        </Nota>

        {modoCategorias === SELECIONADAS ? (
          <div className="space-y-1.5" role="group" aria-label={t("livestock.categoriasSelecionadas", "Categorias selecionadas")}>
            {/* D-PROD-494: a lista de marcar vários usa a linha de categoria dos lançamentos de lote (LinhaCategoria). */}
            {categoriasDisponiveis.map((cat) => (
              <LinhaCategoria
                key={cat.categoriaIdentidade}
                verbo="Renomear"
                categoria={cat.rotulo}
                total={cat.cabecas}
                marcada={categoriasMarcadas.includes(cat.categoriaIdentidade)}
                onMarcar={() => alternarCategoria(cat.categoriaIdentidade)}
                semQuantidade
              >
                <span className="block text-[11px] text-[var(--ds-texto-2)]">
                  {cat.cabecas} cab{cat.subdivisoes.length > 0 ? ` · ${cat.subdivisoes.join(" · ")}` : ""}
                </span>
              </LinhaCategoria>
            ))}
          </div>
        ) : null}

        {outrosPastosCount > 0 && loteSelecionado?.id ? (
          <div className="rounded-lg border border-[var(--ds-linha)] bg-[var(--ds-superficie-suave)] p-2.5 text-xs text-[var(--ds-texto)]">
            <p className="mb-1.5">
              <strong>{loteSelecionado.nome}</strong> {tn("livestock.tambemPossui", "também possui{{valor}}", { valor: " " })}
              <strong>{cabecasEmOutrosPastos} cab</strong> {tn("livestock.emOutros", "em outros{{valor}}", { valor: " " })}
              <strong>{outrosPastosCount}</strong> {tn("livestock.pastosDaFazendaPorPadraoSomenteO", { one: "pasto da fazenda. Por padrão, somente o pasto atual é alterado.", other: "pastos da fazenda. Por padrão, somente o pasto atual é alterado." }, { count: outrosPastosCount })}
            </p>
            {modoCategorias === TODAS ? (
              <label className="mk-simnao flex cursor-pointer items-start gap-2">
                <SimNao
                  checked={escopoGlobal}
                  onChange={(v) => {
                    resetarIntencao();
                    setEscopoGlobal(v);
                  }}
                  ariaLabel={t("livestock.aplicarEmTodaAFazenda", "Aplicar em toda a fazenda")}
                  className="mt-0.5 accent-[var(--ds-acento)]"
                />
                <span>
                  {t("livestock.aplicarEm", "Aplicar em")} <strong>{t("livestock.todaAFazenda", "toda a fazenda")}</strong> {tn("livestock.renomearTodasAs", "(renomear todas as{{valor}}", { valor: " " })}
                  {tn("livestock.cabDeEmTodosOsPastos", "{{totalCabecasOrigemFazenda}} cab de {{nome}} em todos os pastos).", { totalCabecasOrigemFazenda: previa.totalCabecasOrigemFazenda, nome: loteSelecionado.nome })}
                </span>
              </label>
            ) : null}
          </div>
        ) : null}

        {!ehRenomeacaoIntegral ? (
          <FL label={t("livestock.data", "Data")} required>
            <B1DatePicker
              value={data}
              max={getTodayLocalDate()}
              onChange={(v) => {
                resetarIntencao();
                setData(v);
              }}
              className={LL_CTL}
              aria-label={t("livestock.data", "Data")}
            />
          </FL>
        ) : null}

        <FL label={t("common.observacoes", "Observações")}>
          <Textarea
            value={observacoes}
            onChange={(e) => {
              resetarIntencao();
              setObservacoes(e.target.value);
            }}
            rows={2}
            maxLength={4000}
            placeholder={t("livestock.opcional", "Opcional")}
            className={LL_CTL}
            aria-label={t("common.observacoes", "Observações")}
          />
        </FL>
      </Cartao>

      <Cartao titulo={t("livestock.previaDaAlteracao", "Prévia da alteração")} testId="renomear-lote-cartao-previa">
        <div className="space-y-1.5 text-xs text-[var(--ds-texto)]" data-testid="renomear-lote-previa">
          <p>
            <strong>{t("livestock.acao", "Ação:")}</strong>{" "}
            {previa.modoExecucao === "renomeacao_integral"
              ? t("livestock.renomeacaoIntegralDeParaMantemAIdentidade", "Renomeação integral de \"{{nome}}\" para \"{{nomeNormalizado}}\" (mantém a identidade interna estável, sem mover cabeças).", { nome: loteSelecionado?.nome, nomeNormalizado: previa.nomeNormalizado || "—" })
              : previa.modoExecucao === "atribuicao"
                ? t("livestock.atribuicaoDeCabAoNovoLote", "Atribuição de {{totalCabecas}} cab ({{SEM_LOTE_ROTULO}}) ao novo lote \"{{nomeNormalizado}}\".", { totalCabecas: previa.totalCabecas, SEM_LOTE_ROTULO: rotuloSemLote(), nomeNormalizado: previa.nomeNormalizado || "—" })
                : previa.modoExecucao === "atribuicao_lote_existente"
                  ? t("livestock.atribuicaoDeCabAoLoteExistentePreserva", "Atribuição de {{totalCabecas}} cab ao lote existente \"{{nome}}\" (preserva categorias, identificadores e origens).", { totalCabecas: previa.totalCabecas, nome: previa.loteExistente?.nome || previa.nomeNormalizado || "—" })
                  : t("livestock.reatribuicaoDeCabDeParaMantemCab", "Reatribuição de {{totalCabecas}} cab de \"{{nome}}\" para \"{{nomeNormalizado}}\" ({{nome}} mantém {{restantesNaOrigem}} cab).", { totalCabecas: previa.totalCabecas, nome: loteSelecionado?.nome, nomeNormalizado: previa.nomeNormalizado || "—", restantesNaOrigem: previa.restantesNaOrigem })}
          </p>
          <p>
            <strong>{t("livestock.afetados", "Afetados:")}</strong> {t("livestock.cabecasCurto", "{{n}} cab", { n: previa.totalCabecas })} ·{" "}
            {previa.categoriasAfetadas.length ? previa.categoriasAfetadas.map((c) => mostrarGravado(c, "categoria")).join(", ") : t("livestock.nenhumaCategoria", "nenhuma categoria")}
          </p>
        </div>

        {previa.conflitoLoteExistente && previa.loteExistente ? (
          <div className="mt-2 space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-100" data-testid="renomear-lote-conflito">
            <p>
              {t("livestock.jaExisteOLote", "Já existe o lote")} <strong>{previa.loteExistente.nome}</strong> {t("livestock.nestaFazenda", "nesta fazenda")}
              {typeof previa.loteExistente.cabecas_ativas === "number" ? tn("livestock.cabAtivasNaoHaFusaoSilenciosaConfirme", " ({{cabecas_ativas}} cab ativas). Não há fusão silenciosa: confirme abaixo se deseja atribuir estes animais ao lote existente ou escolha outro nome.", { cabecas_ativas: previa.loteExistente.cabecas_ativas }) : t("livestock.naoHaFusaoSilenciosaConfirmeAbaixoSe", ". Não há fusão silenciosa: confirme abaixo se deseja atribuir estes animais ao lote existente ou escolha outro nome.")}
            </p>
            <label className="mk-simnao flex cursor-pointer items-start gap-2 font-medium">
              <SimNao
                checked={confirmarExistente}
                onChange={(v) => {
                  resetarIntencao();
                  setConfirmarExistente(v);
                }}
                ariaLabel={t("livestock.confirmarAtribuicaoAoLoteExistente", "Confirmar atribuição ao lote existente")}
                className="mt-0.5 accent-[var(--ds-acento)]"
              />
              <span>{tn("livestock.confirmoAtribuirEstesAnimaisAoLoteExistente", "Confirmo atribuir estes animais ao lote existente {{nome}}.", { nome: previa.loteExistente.nome })}</span>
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
        textoEnviando={t("livestock.registrando2", "Registrando...")}
        enviando={enviando}
        disabled={!podeEnviar}
      />
    </LancLoteForm>
  );
}
