import React, { useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { ArrowDown, Calendar, ChevronDown, Lock, Search, X } from "lucide-react";
import MobileSheet from "@/components/common/MobileSheet";
import { listarTodosPontosSuplementacao } from "@/services/mapaService";
import { listarEventosSuplementacao } from "@/services/loteManejoService";
import useSetorAreas from "@/hooks/useSetorAreas";
import { getTodayLocalDate } from "../utils/pecuariaUtils";
import { LancLoteForm, LancLoteRodape, LancLoteAviso, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import B1Select from "@/components/cadastro/base1/B1Select";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import LancField from "@/components/cadastro/base1/LancField";
import { notifyWarning } from "@/lib/maikeNotify";
import { categoriaDoGrupo } from "@/domain/rebanho/nomeDoGrupo";
import { cochosDoPasto } from "@/components/mapa/detalhes-lote/suplementacaoDoPasto";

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
                <Input type="date" value={formData.data_movimentacao} onChange={(e) => setFormData({ ...formData, data_movimentacao: e.target.value })} className={LL_CTL} required />
              </FL>
              <Calendar size={18} className="mk-mv__data-ic" aria-hidden />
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

const nomeArea = (area) => area?.nome || "";

/**
 * D-PROD-432: "Entrando em" — escolhe o setor (um só, em botões) e o pasto do setor, com pesquisa.
 * A lista mostra só o nome do pasto: o setor já está escolhido em cima.
 */
function EscolhaPasto({ setores, areas, setorInicial, value, onChange }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const atual = areas.find((a) => a.id === value) || null;
  const setoresComPasto = setores.filter((s) => areas.some((a) => a.setor_id === s.id));
  const [setorId, setSetorId] = useState("");
  const setorAtual = setores.find((s) => s.id === atual?.setor_id) || null;
  const abrir = () => {
    const inicial = atual?.setor_id || setorInicial;
    setSetorId(setoresComPasto.some((s) => s.id === inicial) ? inicial : setoresComPasto[0]?.id || "");
    setBusca("");
    setAberto(true);
  };
  const termo = busca.trim().toLowerCase();
  const lista = areas
    .filter((a) => a.setor_id === setorId)
    .filter((a) => !termo || nomeArea(a).toLowerCase().includes(termo));
  return (
    <>
      <button type="button" className="mk-mv__campo mk-mv__escolha" aria-haspopup="dialog" aria-label="Entrando em" onClick={abrir}>
        <span className="mk-mv__rotulo">Entrando em <span className="req">*</span></span>
        <span className="mk-mv__valor mk-mv__valor--ativo">
          {atual ? <>{setorAtual?.nome ? `${setorAtual.nome} · ` : ""}<b>{nomeArea(atual)}</b></> : <span className="mk-mv__vazio">Escolha o pasto</span>}
        </span>
        <ChevronDown size={18} className="mk-mv__chev" aria-hidden />
      </button>
      {aberto ?
      <MobileSheet open onClose={() => setAberto(false)} label="Entrando em" title="Entrando em" initialLarge>
          <div className="mk-mv__filtros">
          <div className="mk-mv__busca">
            <Search size={20} aria-hidden />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar pasto…" aria-label="Pesquisar pasto" />
            {busca ? <button type="button" aria-label="Limpar pesquisa" onClick={() => setBusca("")}><X size={18} /></button> : null}
          </div>
          <div className="mk-mv__setor-tit">Setor</div>
          <div className="mk-mv__setores" role="radiogroup" aria-label="Setor">
            {setoresComPasto.map((s) =>
            <button key={s.id} type="button" role="radio" aria-checked={s.id === setorId} className={`mk-mv__setor${s.id === setorId ? " is-on" : ""}`} onClick={() => setSetorId(s.id)}>{s.nome}</button>
            )}
          </div>
          </div>
          <div className="mk-mv__pastos" data-no-sheet-drag role="listbox" aria-label="Pastos">
            {!lista.length ? <div className="mk-mv__pastos-vazio">Nenhum pasto</div> : null}
            {lista.map((a) =>
            <button key={a.id} type="button" role="option" aria-selected={a.id === value} className={`mk-mv__pasto${a.id === value ? " is-on" : ""}`} onClick={() => { onChange(a); setAberto(false); }}>
                <span className="mk-mv__radio" aria-hidden />
                <span className="mk-mv__pasto-nome">{nomeArea(a)}</span>
              </button>
            )}
          </div>
        </MobileSheet> :
      null}
    </>);
}
