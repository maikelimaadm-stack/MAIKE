import React, { useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { ArrowDown, Lock } from "lucide-react";
import EscolhaPasto from "@/components/lotes/EscolhaPasto";
import { listarTodosPontosSuplementacao } from "@/services/mapaService";
import { listarEventosSuplementacao } from "@/services/loteManejoService";
import useSetorAreas from "@/hooks/useSetorAreas";
import { getTodayLocalDate } from "../utils/pecuariaUtils";
import { LancLoteForm, LancLoteRodape, LancLoteAviso, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import B1Select from "@/components/cadastro/base1/B1Select";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { notifyWarning } from "@/lib/maikeNotify";
import { categoriaDoGrupo } from "@/domain/rebanho/nomeDoGrupo";
import { cochosDoPasto } from "@/components/mapa/detalhes-lote/suplementacaoDoPasto";
import { listarPastosEmCarencia } from "@/services/tarefaCadastroService";
import { confirmar } from "@/lib/maikeConfirmar";
import { formatarDia } from "@/lib/diaCivil";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

/**
 * D-PROD-440 (fatia 4): aviso INFORMATIVO do cocho do pasto de destino — não bloqueia e não pergunta nada.
 * O saldo é o do nível do cocho (`calcularNivelCocho`, pelo `cochosDoPasto`), sem conta nova, no dia da
 * movimentação. Sem os dados do cocho (ex.: sem internet), não há aviso: nunca diz "sem cocho" por falta de dado.
 * @param {{ areaId: string, empresaId: string|null, pontos: any[]|null, eventos: any[], hoje: string }} p
 * @returns {string|null}
 */
export function avisoDoCochoNoDestino({ areaId, empresaId, pontos, eventos, hoje }) {
  if (!areaId || !Array.isArray(pontos)) return null;
  const ativos = pontos.filter((ponto) => ponto?.empresa_id === empresaId && ponto?.status !== "Inativo");
  const daEmpresa = (Array.isArray(eventos) ? eventos : []).filter((evento) => evento?.empresa_id === empresaId);
  const cochos = cochosDoPasto({ pontos: ativos, eventos: daEmpresa, hoje, areaId });
  if (!cochos.length) return "Pasto destino sem cocho";
  const frases = cochos
    .filter((cocho) => cocho.nivel?.saldoTipo === "estimado" && Number.isFinite(Number(cocho.nivel?.saldoKg)))
    .map((cocho) => `Cocho ${cocho.nome} com ~${Math.round(Number(cocho.nivel.saldoKg)).toLocaleString("pt-BR")} kg (estimado)`);
  return frases.length ? frases.join(" · ") : null;
}

/**
 * ATIVIDADES-F2 — a carência do pasto de destino na data da movimentação: a data final (`AAAA-MM-DD`) quando o pasto
 * ainda está em carência nesse dia (inclusive), senão nulo. Sem a lista (ex.: sem internet), nulo: o aviso só informa.
 * @param {{ areaId: string, carencias: Array<{area_id: string, ate: string}>|null, data: string }} p
 * @returns {string|null}
 */
export function carenciaNoDestino({ areaId, carencias, data }) {
  if (!areaId || !Array.isArray(carencias)) return null;
  const item = carencias.find((c) => String(c?.area_id) === String(areaId));
  if (!item?.ate) return null;
  const dia = typeof data === "string" && data ? data.slice(0, 10) : "";
  return !dia || item.ate >= dia ? item.ate : null;
}

/**
 * Mover o gado (D-PROD-432). D-PROD-440 (fatia 4): a movimentação NÃO pergunta nada sobre o cocho. Saíram a pergunta
 * "Deseja fechar o consumo antes de mover?" (com a etapa que fechava o ciclo pedindo a sobra) e a de "aproveitar sobra
 * no destino": o servidor abre e fecha as passagens do cocho na mesma transação da movimentação, e o gado que entra
 * herda o saldo. Fica só o aviso informativo do cocho do destino.
 *
 * `categoriasManejo` (cache do mapa): o subícone de cada linha vem do código pela
 * Categoria de Manejo das posições (D-PROD-191).
 */
export default function FormularioMovimentacaoLote({ lotesOriginais, areaOrigem, areaDestinoPreSelecionada, onSubmit, onCancel, categoriasManejo = [] }) {
  const empresaSelecionadaId = localStorage.getItem('empresa_selecionada_id');
  const [loading, setLoading] = useState(false);
  /** Pontos e lançamentos de suplementação, só para o aviso do cocho do destino (null = não carregou). */
  const [cochosDaFazenda, setCochosDaFazenda] = useState(/** @type {{ pontos: any[], eventos: any[] } | null} */ (null));
  const [carenciasDaFazenda, setCarenciasDaFazenda] = useState(/** @type {Array<{area_id: string, ate: string}> | null} */ (null));
  const { setores, areas, getAreasBySetor } = useSetorAreas(empresaSelecionadaId);

  const [formData, setFormData] = useState(() => {
    const areaDestino = areaDestinoPreSelecionada;

    // Agrupar lotes por categoria e pré-preencher movimentações
    const categoriasPorLote = lotesOriginais.reduce((acc, lote) => {
      const cat = categoriaDoGrupo(lote).toUpperCase(); // D-PROD-435: a categoria do cadastro
      if (!acc[cat]) {
        acc[cat] = {
          categoria: cat,
          quantidade_total: 0,
          peso_medio: lote.peso_medio_kg || 0,
          lotes: []
        };
      }
      acc[cat].quantidade_total += lote.quantidade_cabecas || 0;
      acc[cat].lotes.push(lote);
      return acc;
    }, {});

    const movimentacoesPre = Object.values(categoriasPorLote).map((cat) => ({
      categoria: cat.categoria,
      quantidade: cat.quantidade_total,
      peso_medio: cat.peso_medio,
      quantidade_maxima: cat.quantidade_total,
      selecionada: true
    }));

    // Área de saída: priorizar areaOrigem, depois pegar do primeiro lote
    const areaSaidaId = areaOrigem?.id || lotesOriginais[0]?.area_atual_id || '';

    return {
      data_movimentacao: getTodayLocalDate(),
      mover_todos: 'sim',
      setor_saida_id: areaOrigem?.setor_id || '',
      area_saida_id: areaSaidaId,
      setor_entrada_id: '',
      area_entrada_id: areaDestino || '',
      movimentacoes: movimentacoesPre,
    };
  });

  React.useEffect(() => {
    if (!areaDestinoPreSelecionada) return;
    const areaDestino = areas.find((item) => item.id === areaDestinoPreSelecionada);
    setFormData((prev) => ({ ...prev, area_entrada_id: areaDestinoPreSelecionada, setor_entrada_id: areaDestino?.setor_id || prev.setor_entrada_id }));
  }, [areaDestinoPreSelecionada, areas]);

  React.useEffect(() => {
    const areaSaida = areas.find((item) => item.id === formData.area_saida_id);
    const areaEntrada = areas.find((item) => item.id === formData.area_entrada_id);
    setFormData((prev) => ({
      ...prev,
      setor_saida_id: areaSaida?.setor_id || prev.setor_saida_id,
      setor_entrada_id: areaEntrada?.setor_id || prev.setor_entrada_id,
    }));
  }, [areas, formData.area_saida_id, formData.area_entrada_id]);

  // D-PROD-430 (6): a saída já é conhecida (o pasto de onde se abriu ou o pasto do lote): não se pede de novo.
  // Os campos de saída só aparecem quando o lote não tem pasto.
  const origemFixa = Boolean(areaOrigem?.id || lotesOriginais[0]?.area_atual_id);
  const areaSaidaInfo = areas.find((item) => item.id === formData.area_saida_id) || areaOrigem || null;
  const setorSaidaInfo = setores.find((item) => item.id === (areaSaidaInfo?.setor_id || formData.setor_saida_id)) || null;
  const areasSaida = formData.setor_saida_id ? getAreasBySetor(formData.setor_saida_id) : [];

  const areasDestino = areas.filter((item) => item.id !== formData.area_saida_id);

  // D-PROD-440: lê os cochos uma vez, sem travar o formulário; falha (ex.: sem internet) = sem aviso.
  useEffect(() => {
    let vivo = true;
    Promise.all([listarTodosPontosSuplementacao(), listarEventosSuplementacao()])
      .then(([pontos, eventos]) => {
        if (vivo) setCochosDaFazenda({ pontos: Array.isArray(pontos) ? pontos : [], eventos: Array.isArray(eventos) ? eventos : [] });
      })
      .catch(() => { /* o aviso só informa: sem os dados, não aparece */ });
    return () => { vivo = false; };
  }, [empresaSelecionadaId]);

  // ATIVIDADES-F2: os pastos em carência, uma vez; falha (ex.: sem internet) = sem aviso.
  useEffect(() => {
    let vivo = true;
    if (!empresaSelecionadaId) return undefined;
    Promise.resolve()
      .then(() => listarPastosEmCarencia(empresaSelecionadaId))
      .then((lista) => {
        if (vivo) setCarenciasDaFazenda(Array.isArray(lista) ? lista : []);
      })
      .catch(() => { /* o aviso só informa: sem os dados, não aparece */ });
    return () => { vivo = false; };
  }, [empresaSelecionadaId]);

  const carenciaDestino = useMemo(
    () => carenciaNoDestino({ areaId: formData.area_entrada_id, carencias: carenciasDaFazenda, data: formData.data_movimentacao }),
    [formData.area_entrada_id, formData.data_movimentacao, carenciasDaFazenda],
  );

  const avisoCochoDestino = useMemo(() => avisoDoCochoNoDestino({
    areaId: formData.area_entrada_id,
    empresaId: empresaSelecionadaId,
    pontos: cochosDaFazenda?.pontos ?? null,
    eventos: cochosDaFazenda?.eventos ?? [],
    hoje: formData.data_movimentacao,
  }), [formData.area_entrada_id, formData.data_movimentacao, empresaSelecionadaId, cochosDaFazenda]);

  // Agrupar lotes por categoria
  const categoriasPorLote = lotesOriginais.reduce((acc, lote) => {
    const cat = categoriaDoGrupo(lote).toUpperCase(); // D-PROD-435: a categoria do cadastro
    if (!acc[cat]) {
      acc[cat] = {
        categoria: cat,
        quantidade_total: 0,
        peso_medio: lote.peso_medio_kg || 0,
        lotes: []
      };
    }
    acc[cat].quantidade_total += lote.quantidade_cabecas || 0;
    acc[cat].lotes.push(lote);
    return acc;
  }, {});

  const handleMovimentacaoChange = (index, field, value) => {
    setFormData((prev) => {
      const novasMovimentacoes = [...prev.movimentacoes];
      novasMovimentacoes[index] = {
        ...novasMovimentacoes[index],
        [field]: field === 'quantidade' || field === 'peso_medio' ? value === '' ? '' : parseFloat(value) || 0 : value
      };
      return { ...prev, movimentacoes: novasMovimentacoes };
    });
  };

  // D-PROD-432: só as categorias marcadas seguem; "Mover todos?" ligado = todas, com o total.
  const movimentacoesEfetivas = (dados) => dados.mover_todos === 'sim'
    ? dados.movimentacoes.map(({ selecionada, ...m }) => ({ ...m, quantidade: m.quantidade_maxima }))
    : dados.movimentacoes.filter((m) => m.selecionada !== false).map(({ selecionada, ...m }) => m);
  const totalDisponivel = formData.movimentacoes.reduce((s, m) => s + (Number(m.quantidade_maxima) || 0), 0);
  const totalMovendo = movimentacoesEfetivas(formData).reduce((s, m) => s + (Number(m.quantidade) || 0), 0);
  const totaisSolicitadosPorCategoria = movimentacoesEfetivas(formData).reduce((acc, item) => {
    const categoria = item.categoria;
    acc[categoria] = (acc[categoria] || 0) + (parseFloat(item.quantidade) || 0);
    return acc;
  }, {});

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;

    if (!formData.area_saida_id) {
      notifyWarning("Atenção", 'Selecione a área de saída');
      return;
    }

    if (!formData.area_entrada_id) {
      notifyWarning("Atenção", 'Selecione a área de entrada');
      return;
    }

    if (formData.mover_todos === 'nao') {
      if (movimentacoesEfetivas(formData).length === 0) {
        notifyWarning("Atenção", 'Marque pelo menos uma categoria');
        return;
      }

      const temQuantidadeInvalida = movimentacoesEfetivas(formData).some((m) => !m.quantidade || m.quantidade <= 0);
      if (temQuantidadeInvalida) {
        notifyWarning("Atenção", 'Todas as movimentações devem ter quantidade maior que zero');
        return;
      }

      const categoriasExcedidas = Object.entries(totaisSolicitadosPorCategoria).filter(([categoria, total]) => total > (categoriasPorLote[categoria]?.quantidade_total || 0));
      if (categoriasExcedidas.length > 0) {
        notifyWarning("Atenção", 'A soma movimentada por categoria excede o total disponível em um ou mais grupos.');
        return;
      }
    }

    // ATIVIDADES-F2: pasto de destino em carência → pergunta antes (pode mover mesmo assim).
    if (carenciaDestino) {
      const nome = areas.find((item) => item.id === formData.area_entrada_id)?.nome || "de destino";
      const seguir = await confirmar({
        titulo: "Pasto em carência",
        descricao: `O pasto ${nome} está em carência até ${formatarDia(carenciaDestino)}. Mover o gado mesmo assim?`,
        textoConfirmar: "Mover mesmo assim",
        textoCancelar: "Voltar",
        perigo: true,
      });
      if (!seguir) return;
    }

    // D-PROD-440: vai direto (com ou sem internet — D-PROD-429); o cocho é tratado pelo servidor na mesma transação.
    setLoading(true);
    try {
      await onSubmit({ ...formData, movimentacoes: movimentacoesEfetivas(formData) });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
    <LancLoteForm onSubmit={handleSubmit}>
          {carenciaDestino ? (
            <LancLoteAviso tom="ambar" data-testid="aviso-carencia-destino">
              <p className="text-xs">Pasto em carência até {formatarDia(carenciaDestino)}</p>
            </LancLoteAviso>
          ) : null}
          {avisoCochoDestino &&
          <LancLoteAviso data-testid="aviso-cocho-destino">
              <p className="text-xs">{avisoCochoDestino}</p>
            </LancLoteAviso>
          }
          {/* D-PROD-432: cards brancos — Trajeto (saindo → entrando), data + "Mover todos?", Categorias. */}
          <section className="mk-mv__card" data-testid="mov-rota">
            <div className="mk-mv__card-tit">Trajeto</div>
            <div className="mk-mv__rota">
            <div className="mk-mv__trilho" aria-hidden>
              <span className="mk-mv__ponto" />
              <span className="mk-mv__linha" />
              <ArrowDown size={12} className="mk-mv__seta" />
              <span className="mk-mv__linha" />
              <span className="mk-mv__ponto mk-mv__ponto--destino" />
            </div>
            <div className="mk-mv__locais">
              {origemFixa ?
              <div data-testid="mov-saida-fixa" className="mk-mv__campo mk-mv__campo--travado" aria-readonly="true">
                  <span className="mk-mv__rotulo"><Lock size={12} aria-label="bloqueado" />Saindo de</span>
                  <span className="mk-mv__valor">
                    {setorSaidaInfo?.nome ? `${setorSaidaInfo.nome} · ` : ""}
                    <b>{areaSaidaInfo ? areaSaidaInfo.nome : "pasto atual do lote"}</b>
                  </span>
                </div> :
              <>
              <FL label="Setor de saída" required>
                <B1Select value={formData.setor_saida_id || ''} onChange={(e) => { const v = e.target.value; setFormData({ ...formData, setor_saida_id: v === '__none__' ? '' : v, area_saida_id: '' }); }} className={LL_CTL}>
                    {setores.map((setor) =>
                    <option key={setor.id} value={setor.id}>{setor.nome}</option>
                    )}
                </B1Select>
              </FL>
              <FL label="Área e módulo de saída" required>
                <B1Select value={formData.area_saida_id || ''} onChange={(e) => { const v = e.target.value; setFormData({ ...formData, area_saida_id: v === '__none__' ? '' : v }); }} disabled={!formData.setor_saida_id} className={LL_CTL}>
                    {areasSaida.map((area) =>
                    <option key={area.id} value={area.id}>
                        {area.nome}
                      </option>
                    )}
                </B1Select>
              </FL>
              </>
              }
              <EscolhaPasto
                setores={setores}
                areas={areasDestino}
                setorInicial={formData.setor_entrada_id || setorSaidaInfo?.id || ''}
                value={formData.area_entrada_id || ''}
                onChange={(area) => setFormData((prev) => ({ ...prev, area_entrada_id: area.id, setor_entrada_id: area.setor_id || '' }))} />
            </div>
            </div>
          </section>

          <section className="mk-mv__card mk-mv__card--linha">
            <div className="mk-mv__data">
              <FL label="Data da Movimentação" required>
                <B1DatePicker value={formData.data_movimentacao} onChange={(v) => setFormData((prev) => ({ ...prev, data_movimentacao: v }))} className={LL_CTL} required />
              </FL>
            </div>
            <label className="mk-mv__todos">
              <span>Mover todos? <span className="req">*</span></span>
              <ToggleSwitch ariaLabel="Mover todos?" checked={formData.mover_todos === "sim"} onChange={(checked) => setFormData({ ...formData, mover_todos: checked ? "sim" : "nao" })} />
            </label>
          </section>

          <section className="mk-mv__card mk-mv__cats" data-testid="mov-categorias">
            <div className="mk-mv__card-tit">Categorias</div>
            {formData.movimentacoes.map((mov, index) => {
              const todos = formData.mover_todos === 'sim';
              const marcada = mov.selecionada !== false;
              return (
                <div key={mov.categoria} className={`mk-mv__cat${!todos && !marcada ? ' mk-mv__cat--fora' : ''}`} data-testid="mov-categoria">
                  {!todos &&
                  <input type="checkbox" className="mk-mv__check" aria-label={`Mover ${mov.categoria}`} checked={marcada} onChange={(e) => handleMovimentacaoChange(index, 'selecionada', e.target.checked)} />
                  }
                  <span className="mk-mv__cat-txt">
                    <span className="mk-mv__cat-nome">{mov.categoria}</span>
                    {!todos && !marcada && <span className="mk-mv__cat-sub">{mov.quantidade_maxima} cab</span>}
                  </span>
                  {todos && <span className="mk-mv__cat-total">{mov.quantidade_maxima} cab</span>}
                  {!todos && marcada &&
                  <span className="mk-mv__qtd">
                      <input type="number" inputMode="numeric" min="1" max={mov.quantidade_maxima} aria-label={`Quantidade de ${mov.categoria}`} className="mk-mv__qtd-ed" value={mov.quantidade}
                        onChange={(e) => { const v = e.target.value; if (v === '' || parseFloat(v) <= mov.quantidade_maxima) handleMovimentacaoChange(index, 'quantidade', v); }} />
                      <span className="mk-mv__de">de</span>
                      <span className="mk-mv__qtd-max" aria-readonly="true" aria-label={`total ${mov.quantidade_maxima}`}><Lock size={12} aria-hidden />{mov.quantidade_maxima}</span>
                    </span>
                  }
                </div>);
            })}
            <div className="mk-mv__resumo" data-testid="mov-resumo"><span>Movendo</span><strong>{totalMovendo} de {totalDisponivel} cab</strong></div>
          </section>

          <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={loading} textoAcao="Confirmar Movimentação" textoEnviando="Movimentando..." enviando={loading} />
    </LancLoteForm>
    </>);

}
