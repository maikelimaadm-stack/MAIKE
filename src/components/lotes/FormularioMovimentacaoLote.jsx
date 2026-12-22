import React, { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { ArrowDown, Lock } from "lucide-react";
import EscolhaPasto from "@/components/lotes/EscolhaPasto";
import { listarTodosPontosSuplementacao } from "@/services/mapaService";
import { listarEventosSuplementacao } from "@/services/loteManejoService";
import useSetorAreas from "@/hooks/useSetorAreas";
import { useHojeDaFazenda, conferirDataDoManejo } from "@/components/lotes/hojeDaFazenda";
import { hojeNoFuso } from "@/lib/diaCivil";
import { LancLoteForm, LancLoteRodape, LancLoteAviso, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import B1Select from "@/components/cadastro/base1/B1Select";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { minDataDosLotes, CartaoSimples, LinhaCategoria, Resumo } from "@/components/lotes/LancLotePadrao";
import { B1LinhasGrupo, B1Linha } from "@/components/cadastro/base1/B1Linhas";
import { useCelular } from "@/components/common/MobileSheet";
import { notifyWarning } from "@/lib/maikeNotify";
import { categoriaDoGrupo } from "@/domain/rebanho/nomeDoGrupo";
import { cochosDoPasto } from "@/components/mapa/detalhes-lote/suplementacaoDoPasto";
import { textoDeLinha } from "@/components/cadastro/base1/B1MenuDeEscolha";
import { useEmpresaDoFormulario } from "@/hooks/useEmpresaDoFormulario";
import { numeroNaTela } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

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
  if (!cochos.length) return t("livestock.pastoDestinoSemCocho", "Pasto destino sem cocho");
  const frases = cochos
    .filter((cocho) => cocho.nivel?.saldoTipo === "estimado" && Number.isFinite(Number(cocho.nivel?.saldoKg)))
    .map((cocho) => t("livestock.cochoComKgEstimado", "Cocho {{nome}} com ~{{saldoKg}} kg (estimado)", { nome: cocho.nome, saldoKg: numeroNaTela(Math.round(Number(cocho.nivel.saldoKg))) }));
  return frases.length ? frases.join(" · ") : null;
}

/**
 * D-PROD-538: peso médio da categoria = média PONDERADA pelas cabeças entre os grupos COM peso
 * (Σ peso × cabeças ÷ Σ cabeças). Antes ficava o peso do PRIMEIRO grupo da categoria. Grupo sem peso não entra
 * (não puxa a média para zero); nenhum com peso → 0. Duas casas decimais.
 * @param {any[]} lotes
 */
export function pesoMedioPonderadoDaCategoria(lotes) {
  let cabecas = 0;
  let soma = 0;
  for (const lote of lotes || []) {
    const peso = Number(lote?.peso_medio_kg);
    const cab = Number(lote?.quantidade_cabecas);
    if (!(Number.isFinite(peso) && peso > 0) || !(Number.isFinite(cab) && cab > 0)) continue;
    cabecas += cab;
    soma += peso * cab;
  }
  return cabecas > 0 ? Math.round((soma / cabecas) * 100) / 100 : 0;
}

/**
 * Os grupos por categoria do cadastro (D-PROD-435), com o total de cabeças e o peso médio ponderado (D-PROD-538).
 * @param {any[]} lotesOriginais
 * @returns {Record<string, { categoria: string, quantidade_total: number, peso_medio: number, lotes: any[] }>}
 */
export function agruparCategoriasParaMover(lotesOriginais) {
  const grupos = (lotesOriginais || []).reduce((acc, lote) => {
    const cat = categoriaDoGrupo(lote).toUpperCase(); // D-PROD-435: a categoria do cadastro
    if (!acc[cat]) acc[cat] = { categoria: cat, quantidade_total: 0, peso_medio: 0, lotes: [] };
    acc[cat].quantidade_total += lote.quantidade_cabecas || 0;
    acc[cat].lotes.push(lote);
    return acc;
  }, /** @type {Record<string, any>} */ ({}));
  for (const grupo of Object.values(grupos)) grupo.peso_medio = pesoMedioPonderadoDaCategoria(grupo.lotes);
  return grupos;
}

/**
 * D-PROD-538: a quantidade de cabeças só aceita número INTEIRO (de 0 até o máximo). "" limpa o campo; decimal,
 * negativo ou acima do máximo → null (o campo fica como estava).
 * @param {string} texto
 * @param {number} maximo
 * @returns {number | "" | null}
 */
export function quantidadeDeCabecasDigitada(texto, maximo) {
  const v = String(texto ?? "").trim();
  if (v === "") return "";
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return n <= Number(maximo) ? n : null;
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
  const celular = useCelular();
  const empresaSelecionadaId = useEmpresaDoFormulario();
  const [loading, setLoading] = useState(false);
  /** Pontos e lançamentos de suplementação, só para o aviso do cocho do destino (null = não carregou). */
  const [cochosDaFazenda, setCochosDaFazenda] = useState(/** @type {{ pontos: any[], eventos: any[] } | null} */ (null));
  const { setores, areas, getAreasBySetor } = useSetorAreas(empresaSelecionadaId);
  // D-PROD-567: a data abre em hoje da FAZENDA e o limite é esse dia (o servidor recusa dia futuro).
  const { hoje, fuso } = useHojeDaFazenda(empresaSelecionadaId);
  const dataEditada = useRef(false);
  const padraoDoFusoAplicado = useRef(false);

  const [formData, setFormData] = useState(() => {
    const areaDestino = areaDestinoPreSelecionada;

    // Agrupar lotes por categoria e pré-preencher movimentações
    const categoriasPorLote = agruparCategoriasParaMover(lotesOriginais);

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
      data_movimentacao: hoje,
      mover_todos: 'sim',
      setor_saida_id: areaOrigem?.setor_id || '',
      area_saida_id: areaSaidaId,
      setor_entrada_id: '',
      area_entrada_id: areaDestino || '',
      movimentacoes: movimentacoesPre,
    };
  });

  // Como na suplementação: o padrão da fazenda entra UMA vez, quando o fuso chega; a data escolhida não é trocada.
  useEffect(() => {
    if (!fuso || padraoDoFusoAplicado.current) return;
    padraoDoFusoAplicado.current = true;
    if (dataEditada.current) return;
    const hojeFazenda = hojeNoFuso(fuso);
    setFormData((prev) => (prev.data_movimentacao === hojeFazenda ? prev : { ...prev, data_movimentacao: hojeFazenda }));
  }, [fuso]);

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
  const categoriasPorLote = agruparCategoriasParaMover(lotesOriginais);

  const handleMovimentacaoChange = (index, field, value) => {
    setFormData((prev) => {
      const novasMovimentacoes = [...prev.movimentacoes];
      novasMovimentacoes[index] = {
        ...novasMovimentacoes[index],
        [field]: field === 'peso_medio' ? value === '' ? '' : parseFloat(value) || 0 : value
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

    const erroData = conferirDataDoManejo(formData.data_movimentacao, hoje);
    if (erroData) {
      notifyWarning(t("common.atencao", "Atenção"), erroData);
      return;
    }

    if (!formData.area_saida_id) {
      notifyWarning(t("common.atencao", "Atenção"), t("livestock.selecioneAAreaDeSaida", "Selecione a área de saída"));
      return;
    }

    if (!formData.area_entrada_id) {
      notifyWarning(t("common.atencao", "Atenção"), t("livestock.selecioneAAreaDeEntrada", "Selecione a área de entrada"));
      return;
    }

    if (formData.mover_todos === 'nao') {
      if (movimentacoesEfetivas(formData).length === 0) {
        notifyWarning(t("common.atencao", "Atenção"), t("livestock.marquePeloMenosUmaCategoria", "Marque pelo menos uma categoria"));
        return;
      }

      const temQuantidadeInvalida = movimentacoesEfetivas(formData).some((m) => !m.quantidade || m.quantidade <= 0);
      if (temQuantidadeInvalida) {
        notifyWarning(t("common.atencao", "Atenção"), t("livestock.todasAsMovimentacoesDevemTerQuantidadeMaior", "Todas as movimentações devem ter quantidade maior que zero"));
        return;
      }

      const categoriasExcedidas = Object.entries(totaisSolicitadosPorCategoria).filter(([categoria, total]) => total > (categoriasPorLote[categoria]?.quantidade_total || 0));
      if (categoriasExcedidas.length > 0) {
        notifyWarning(t("common.atencao", "Atenção"), t("livestock.aSomaMovimentadaPorCategoriaExcedeO", "A soma movimentada por categoria excede o total disponível em um ou mais grupos."));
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
          {/* MODELO BASE1 DO CELULAR: os mesmos três blocos (Trajeto, data + "Mover todos?", Categorias) com as peças do
              modelo — cartão `.b1l-grupo`, título em cima e a linha única. */}
          {celular ? (
            <>
              <B1LinhasGrupo titulo={t("livestock.trajeto", "Trajeto")} testId="mov-rota">
                {origemFixa ? (
                  <B1Linha travado rotulo={t("livestock.saindoDe", "Saindo de")} testId="mov-saida-fixa" aria-readonly="true" valor={`${setorSaidaInfo?.nome ? `${textoDeLinha(setorSaidaInfo.nome)} · ` : ""}${areaSaidaInfo ? textoDeLinha(areaSaidaInfo.nome) : t("livestock.pastoAtualDoLote", "pasto atual do lote")}`} />
                ) : (
                  <>
              <FL label={t("livestock.setorDeSaida", "Setor de saída")} required>
                <B1Select value={formData.setor_saida_id || ''} onChange={(e) => { const v = e.target.value; setFormData({ ...formData, setor_saida_id: v === '__none__' ? '' : v, area_saida_id: '' }); }} className={LL_CTL}>
                    {setores.map((setor) =>
                    <option key={setor.id} value={setor.id}>{setor.nome}</option>
                    )}
                </B1Select>
              </FL>
              <FL label={t("livestock.areaEModuloDeSaida", "Área e módulo de saída")} required>
                <B1Select value={formData.area_saida_id || ''} onChange={(e) => { const v = e.target.value; setFormData({ ...formData, area_saida_id: v === '__none__' ? '' : v }); }} disabled={!formData.setor_saida_id} className={LL_CTL}>
                    {areasSaida.map((area) =>
                    <option key={area.id} value={area.id}>
                        {area.nome}
                      </option>
                    )}
                </B1Select>
              </FL>
                  </>
                )}
              <EscolhaPasto
                setores={setores}
                areas={areasDestino}
                setorInicial={formData.setor_entrada_id || setorSaidaInfo?.id || ''}
                value={formData.area_entrada_id || ''}
                onChange={(area) => setFormData((prev) => ({ ...prev, area_entrada_id: area.id, setor_entrada_id: area.setor_id || '' }))} />
              </B1LinhasGrupo>
              <B1LinhasGrupo>
              <FL label={t("livestock.dataDaMovimentacao", "Data da Movimentação")} required>
                <B1DatePicker value={formData.data_movimentacao} min={minDataDosLotes(lotesOriginais)} max={hoje} onChange={(v) => { dataEditada.current = true; setFormData((prev) => ({ ...prev, data_movimentacao: v })); }} className={LL_CTL} required />
              </FL>
                <B1Linha rotulo={t("livestock.moverTodos", "Mover todos?")} obrigatorio tipo="chave">
                  <ToggleSwitch ariaLabel={t("livestock.moverTodos", "Mover todos?")} checked={formData.mover_todos === "sim"} onChange={(checked) => setFormData({ ...formData, mover_todos: checked ? "sim" : "nao" })} />
                </B1Linha>
              </B1LinhasGrupo>
              <B1LinhasGrupo titulo={t("livestock.categorias", "Categorias")} testId="mov-categorias">
                {formData.movimentacoes.map((mov, index) =>
                  formData.mover_todos === "sim" ? (
                    <B1Linha key={mov.categoria} tipo="item" testId="mov-categoria" rotulo={typeof mov.categoria === "string" ? textoDeLinha(mostrarGravado(mov.categoria, "categoria")) : mov.categoria} valor={t("livestock.cabecasCurto", "{{n}} cab", { n: mov.quantidade_maxima })} cinza />
                  ) : (
                    <LinhaCategoria
                      key={mov.categoria}
                      testId="mov-categoria"
                      verbo="Mover"
                      categoria={mostrarGravado(mov.categoria, "categoria")}
                      total={mov.quantidade_maxima}
                      marcada={mov.selecionada !== false}
                      onMarcar={(sim) => handleMovimentacaoChange(index, "selecionada", sim)}
                      quantidade={String(mov.quantidade ?? "")}
                      onQuantidade={(v) => handleMovimentacaoChange(index, "quantidade", v)}
                    />
                  ),
                )}
                <Resumo rotulo={t("livestock.movendo", "Movendo")} testId="mov-resumo">{tn("livestock.deCab", "{{totalMovendo}} de {{totalDisponivel}} cab", { totalMovendo, totalDisponivel })}</Resumo>
              </B1LinhasGrupo>
            </>
          ) : (
            <>
          {/* D-PROD-432: cards brancos — Trajeto (saindo → entrando), data + "Mover todos?", Categorias. */}
          <CartaoSimples titulo={t("livestock.trajeto", "Trajeto")} data-testid="mov-rota">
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
                  <span className="mk-mv__rotulo"><Lock size={12} aria-label={t("livestock.bloqueado", "bloqueado")} />{t("livestock.saindoDe", "Saindo de")}</span>
                  <span className="mk-mv__valor">
                    {setorSaidaInfo?.nome ? `${setorSaidaInfo.nome} · ` : ""}
                    <b>{areaSaidaInfo ? areaSaidaInfo.nome : t("livestock.pastoAtualDoLote", "pasto atual do lote")}</b>
                  </span>
                </div> :
              <>
              <FL label={t("livestock.setorDeSaida", "Setor de saída")} required>
                <B1Select value={formData.setor_saida_id || ''} onChange={(e) => { const v = e.target.value; setFormData({ ...formData, setor_saida_id: v === '__none__' ? '' : v, area_saida_id: '' }); }} className={LL_CTL}>
                    {setores.map((setor) =>
                    <option key={setor.id} value={setor.id}>{setor.nome}</option>
                    )}
                </B1Select>
              </FL>
              <FL label={t("livestock.areaEModuloDeSaida", "Área e módulo de saída")} required>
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
          </CartaoSimples>

          <CartaoSimples className="mk-mv__card--linha">
            <div className="mk-mv__data">
              <FL label={t("livestock.dataDaMovimentacao", "Data da Movimentação")} required>
                <B1DatePicker value={formData.data_movimentacao} min={minDataDosLotes(lotesOriginais)} max={hoje} onChange={(v) => { dataEditada.current = true; setFormData((prev) => ({ ...prev, data_movimentacao: v })); }} className={LL_CTL} required />
              </FL>
            </div>
            <label className="mk-mv__todos">
              <span>{t("livestock.moverTodos", "Mover todos?")} <span className="req">*</span></span>
              <ToggleSwitch ariaLabel={t("livestock.moverTodos", "Mover todos?")} checked={formData.mover_todos === "sim"} onChange={(checked) => setFormData({ ...formData, mover_todos: checked ? "sim" : "nao" })} />
            </label>
          </CartaoSimples>

          <CartaoSimples titulo={t("livestock.categorias", "Categorias")} className="mk-mv__cats" data-testid="mov-categorias">
            {formData.movimentacoes.map((mov, index) => {
              const todos = formData.mover_todos === 'sim';
              const marcada = mov.selecionada !== false;
              return (
                <div key={mov.categoria} className={`mk-mv__cat${!todos && !marcada ? ' mk-mv__cat--fora' : ''}`} data-testid="mov-categoria">
                  {/* D-PROD-568 (item 9): com a caixa, ela e o nome são um alvo de toque só, de 44 pt. */}
                  {todos ?
                  <span className="mk-mv__cat-txt">
                      <span className="mk-mv__cat-nome">{typeof mov.categoria === "string" ? textoDeLinha(mostrarGravado(mov.categoria, "categoria")) : mov.categoria}</span>
                    </span> :
                  <label className="mk-mv__cat-toque">
                      <input type="checkbox" className="mk-mv__check" aria-label={t("livestock.mover", "Mover {{categoria}}", { categoria: mostrarGravado(mov.categoria, "categoria") })} checked={marcada} onChange={(e) => handleMovimentacaoChange(index, 'selecionada', e.target.checked)} />
                      <span className="mk-mv__cat-txt">
                        <span className="mk-mv__cat-nome">{typeof mov.categoria === "string" ? textoDeLinha(mostrarGravado(mov.categoria, "categoria")) : mov.categoria}</span>
                        {!marcada && <span className="mk-mv__cat-sub">{mov.quantidade_maxima} cab</span>}
                      </span>
                    </label>
                  }
                  {todos && <span className="mk-mv__cat-total">{mov.quantidade_maxima} cab</span>}
                  {!todos && marcada &&
                  <span className="mk-mv__qtd">
                      <input type="number" inputMode="numeric" min="1" max={mov.quantidade_maxima} aria-label={t("livestock.quantidadeDe", "Quantidade de {{categoria}}", { categoria: mostrarGravado(mov.categoria, "categoria") })} className="mk-mv__qtd-ed" value={mov.quantidade}
                        onChange={(e) => { const v = quantidadeDeCabecasDigitada(e.target.value, mov.quantidade_maxima); if (v !== null) handleMovimentacaoChange(index, 'quantidade', v); }} />
                      <span className="mk-mv__de">{t("livestock.de2", "de")}</span>
                      <span className="mk-mv__qtd-max" aria-readonly="true" aria-label={t("livestock.total3", "total {{quantidade_maxima}}", { quantidade_maxima: mov.quantidade_maxima })}><Lock size={12} aria-hidden />{mov.quantidade_maxima}</span>
                    </span>
                  }
                </div>);
            })}
            <div className="mk-mv__resumo" data-testid="mov-resumo"><span>{t("livestock.movendo", "Movendo")}</span><strong>{tn("livestock.deCab", "{{totalMovendo}} de {{totalDisponivel}} cab", { totalMovendo, totalDisponivel })}</strong></div>
          </CartaoSimples>

            </>
          )}

          <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={loading} textoAcao={t("livestock.confirmarMovimentacao", "Confirmar Movimentação")} textoEnviando={t("livestock.movimentando", "Movimentando...")} enviando={loading} />
    </LancLoteForm>
    </>);

}
