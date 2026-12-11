import React, { useMemo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AlertTriangle, TrendingUp, Beef, MapPin, Droplets, BarChart3, Scale, Target } from "lucide-react";
import { fmtNum, fmtHa, fmtKg } from "../common/formatNumber";
import { categoriaDoGrupo } from "@/domain/rebanho/nomeDoGrupo";
import { TEXTO_UA, uaDoGrupo } from "@/domain/pastagem/unidadeAnimal";

/**
 * D-PROD-541 — cada insight tem um tom (positivo, erro, aviso, info, neutro): o cartão é a superfície do tema e só o
 * ícone leva a cor do tom, sempre pelos tokens do design system (claro e escuro).
 */
const COR_DO_TOM = Object.freeze({
  positivo: "text-[var(--ds-acento-texto)]",
  erro: "text-[var(--ds-erro)]",
  aviso: "text-[var(--ds-aviso-texto)]",
  info: "text-[var(--ds-info)]",
  neutro: "text-[var(--ds-texto-2)]",
});

export default function MapaInsights({ lotes, areas, eventosSupl, pontosSuplementacao, pontosReferencia = [], capacidades = null }) {
  const insights = useMemo(() => {
    const result = [];

    const totalCabecas = lotes.reduce((sum, l) => sum + (l.quantidade_cabecas || 0), 0);
    const totalAreas = areas.length;
    const areasComLotes = new Set(lotes.map((l) => l.area_atual_id).filter(Boolean)).size;
    const areasVazias = totalAreas - areasComLotes;

    const porIdentificador = {};
    const porSexo = {};
    const porSetor = {};

    lotes.forEach((lote) => {
      const qtd = lote.quantidade_cabecas || 0;
      const identificador = lote.identificador_nome || lote.identificador_sigla || 'Sem identificador';
      const sexo = lote.sexo || 'Sem sexo';
      const setor = lote.setor_nome || 'Sem setor';

      porIdentificador[identificador] = (porIdentificador[identificador] || 0) + qtd;
      porSexo[sexo] = (porSexo[sexo] || 0) + qtd;
      porSetor[setor] = (porSetor[setor] || 0) + qtd;
    });

    result.push({
      tipo: 'resumo',
      icone: BarChart3,
      cor: 'positivo',
      titulo: 'Resumo Geral',
      valores: [
        { label: 'Qtd. Animais', valor: totalCabecas },
        { label: 'Áreas', valor: totalAreas },
        { label: 'Áreas Ocupadas', valor: areasComLotes },
        { label: 'Áreas Vazias', valor: areasVazias },
      ]
    });

    result.push({
      tipo: 'identificador',
      icone: TrendingUp,
      cor: 'info',
      titulo: 'Resumo por Identificador',
      lista: Object.entries(porIdentificador).sort((a, b) => b[1] - a[1]).map(([nome, qtd]) => `${nome}: ${qtd} cab`)
    });

    result.push({
      tipo: 'sexo',
      icone: Beef,
      cor: 'info',
      titulo: 'Resumo por Sexo',
      lista: Object.entries(porSexo).sort((a, b) => b[1] - a[1]).map(([nome, qtd]) => `${nome}: ${qtd} cab`)
    });

    result.push({
      tipo: 'setor',
      icone: MapPin,
      cor: 'info',
      titulo: 'Resumo por Setor',
      lista: Object.entries(porSetor).sort((a, b) => a[0].localeCompare(b[0])).map(([nome, qtd]) => `${nome}: ${qtd} cab`)
    });

    // Lotação por área (UA/ha)
    const lotacoes = [];
    const lotesPorArea = {};
    lotes.forEach(l => {
      if (!l.area_atual_id) return;
      if (!lotesPorArea[l.area_atual_id]) lotesPorArea[l.area_atual_id] = [];
      lotesPorArea[l.area_atual_id].push(l);
    });

    Object.entries(lotesPorArea).forEach(([areaId, lotesArea]) => {
      const area = areas.find(a => a.id === areaId);
      if (!area) return;
      // Usa área efetiva (pastejada) se disponível, senão área total
      const ha = (area.area_pastejada && area.area_pastejada > 0) ? area.area_pastejada : (area.tamanho_hectares || 0);
      const cabecas = lotesArea.reduce((s, l) => s + (l.quantidade_cabecas || 0), 0);
      if (ha > 0) {
        lotacoes.push({ nome: area.nome, cabecas, ha, lotacao: fmtNum(cabecas / ha, 2) });
      }
    });

    if (lotacoes.length > 0) {
      const lotacaoMediaRaw = lotacoes.reduce((s, l) => s + (l.cabecas / l.ha), 0) / lotacoes.length;
      const areasMaisLotadas = [...lotacoes].sort((a, b) => (b.cabecas / b.ha) - (a.cabecas / a.ha)).slice(0, 3);

      result.push({
        tipo: 'lotacao',
        icone: Beef,
        cor: 'aviso',
        titulo: 'Lotação (cab/ha)',
        texto: `Média: ${fmtNum(lotacaoMediaRaw, 2)} cab/ha`,
        lista: areasMaisLotadas.map(a => `${a.nome}: ${a.lotacao} cab/ha (${a.cabecas} cab)`)
      });
    }

    // Alertas inteligentes de suplementação
    const pontosAtivos = pontosSuplementacao.filter(p => p.status === 'Ativo');
    const pontosComAlerta = [];
    const lotesComAlertaSuplementacao = [];

    lotes.forEach((lote) => {
      const alertaSuplementacao = (lote.alertas || []).find((alerta) => alerta.tipo === 'suplementacao_pendente');
      if (alertaSuplementacao) {
        lotesComAlertaSuplementacao.push(`${lote.nome}: ${alertaSuplementacao.titulo}`);
      }
    });

    pontosAtivos.forEach((ponto) => {
      const alertas = ponto.alertas_inteligentes || [];
      alertas.forEach((alerta) => {
        pontosComAlerta.push({ nome: ponto.nome_ponto || ponto.nome, descricao: alerta.descricao || alerta.titulo, tipo: alerta.tipo });
      });
    });

    if (lotesComAlertaSuplementacao.length > 0) {
      result.push({
        tipo: 'alerta_lote_supl',
        icone: AlertTriangle,
        cor: 'erro',
        titulo: `Lotes Precisando de Suplementação (${lotesComAlertaSuplementacao.length})`,
        lista: lotesComAlertaSuplementacao.slice(0, 12)
      });
    }

    if (pontosComAlerta.length > 0) {
      result.push({
        tipo: 'alerta_supl',
        icone: Droplets,
        cor: 'aviso',
        titulo: `Alertas de Cochos e Depósitos (${pontosComAlerta.length})`,
        lista: pontosComAlerta.slice(0, 12).map(p => `${p.nome}: ${p.descricao}`)
      });
    }

    const pontosSemSuplementacao = areas.filter((area) => {
      const possuiPonto = pontosAtivos.some((ponto) => {
        const ids = [
          ponto.area_vinculada_id,
          ...(ponto.area_vinculada_ids || []),
          ponto.area_id
        ].filter(Boolean);
        return ids.includes(area.id);
      });
      return !possuiPonto;
    });

    result.push({
      tipo: 'pontos_sem_suplementacao',
      icone: MapPin,
      cor: 'neutro',
      titulo: `Pontos sem Suplementação (${pontosSemSuplementacao.length})`,
      lista: pontosSemSuplementacao.map((area) => area.nome)
    });

    if (pontosComAlerta.length > 0) {
      result.push({
        tipo: 'pontos_alerta',
        icone: AlertTriangle,
        cor: 'erro',
        titulo: `Pontos de Alerta (${pontosComAlerta.length})`,
        lista: pontosComAlerta.map((p) => `${p.nome}: ${p.descricao}`)
      });
    }

    const depositosSaldo = pontosAtivos
      .filter((ponto) => ponto.categoria_ponto === 'DEPOSITO')
      .filter((ponto) => Array.isArray(ponto.alertas_inteligentes) && ponto.alertas_inteligentes.some((alerta) => ['deposito_sem_saldo', 'deposito_baixo', 'reposicao_deposito'].includes(alerta.tipo)));

    if (depositosSaldo.length > 0) {
      result.push({
        tipo: 'depositos_saldo',
        icone: Droplets,
        cor: 'aviso',
        titulo: `Atualização Saldo Depósitos (${depositosSaldo.length})`,
        lista: depositosSaldo.map((deposito) => deposito.nome_ponto || deposito.nome)
      });
    }

    // Peso médio por categoria
    const pesosPorCategoria = {};
    lotes.forEach(l => {
      if (!l.peso_medio_kg) return;
      const cat = categoriaDoGrupo(l);
      if (!pesosPorCategoria[cat]) pesosPorCategoria[cat] = { total: 0, count: 0, cabecas: 0 };
      pesosPorCategoria[cat].total += l.peso_medio_kg * (l.quantidade_cabecas || 1);
      pesosPorCategoria[cat].cabecas += (l.quantidade_cabecas || 1);
      pesosPorCategoria[cat].count++;
    });
    const pesosOrdenados = Object.entries(pesosPorCategoria).map(([cat, d]) => ({
      cat, pesoMedio: d.total / d.cabecas, cabecas: d.cabecas
    })).sort((a, b) => b.pesoMedio - a.pesoMedio);
    if (pesosOrdenados.length > 0) {
      result.push({
        tipo: 'pesos',
        icone: TrendingUp,
        cor: 'info',
        titulo: 'Peso Médio por Categoria',
        lista: pesosOrdenados.map(p => `${p.cat}: ${fmtNum(p.pesoMedio, 1)} kg (${fmtNum(p.cabecas)} cab)`)
      });
    }

    // ─── Análise de Lotação e Manejo da Pastagem ───
    // UA pela regra da fazenda (MAIKE-UA-FORRAGEM): por peso (1 UA = 450 kg PV, o padrão), por categoria ou por % do PV
    // UA total do lote = UA individual × quantidade de animais
    // UA total do pasto = soma de todas as UA dos lotes no pasto
    // Taxa de lotação = UA total do pasto / área efetiva (ha)
    // Capacidade do pasto (D-PROD-465) = a de `capacidades` (a mesma do Detalhes do pasto): pelo crescimento medido no
    // próprio pasto × 50% de aproveitamento ÷ 10 kg MS por UA × ha; sem ele, a digitada no cadastro; sem as duas, a
    // estimada pela curva do capim (D-PROD-475); sem capim, o pasto fica sem capacidade. Sem `capacidades`, a digitada
    // (`capacidade_maxima`).
    // Percentual de utilização = (UA atual / capacidade) × 100

    const analiseAreas = [];
    let totalUA = 0;
    let totalCapacidade = 0;
    let areasSuperlotadas = 0;
    let areasBaixaLotacao = 0;
    let areasIdeais = 0;

    // Incluir TODAS as áreas (com e sem lotes) para análise completa
    areas.forEach(area => {
      const haEfetiva = (area.area_pastejada && area.area_pastejada > 0) ? area.area_pastejada : (area.tamanho_hectares || 0);
      const lotesArea = lotesPorArea[area.id] || [];
      
      // Calcular UA total do pasto
      let uaArea = 0;
      lotesArea.forEach(l => {
        uaArea += uaDoGrupo(l) ?? 0;
      });
      totalUA += uaArea;

      const cabTotal = lotesArea.reduce((s, l) => s + (l.quantidade_cabecas || 0), 0);
      const taxaLotacao = haEfetiva > 0 ? uaArea / haEfetiva : 0;
      
      // Capacidade de suporte (em UA): a calculada; a digitada só quando a tela não passa as calculadas.
      const capacidadeMaxUA = capacidades && typeof capacidades === 'object'
        ? Number(capacidades[String(area.id)]?.ua) || 0
        : Number(area.capacidade_maxima) || 0;
      totalCapacidade += capacidadeMaxUA;

      // Percentual de utilização
      const percentUtil = capacidadeMaxUA > 0 ? (uaArea / capacidadeMaxUA) * 100 : null;
      const uaDisponivel = capacidadeMaxUA > 0 ? capacidadeMaxUA - uaArea : null;

      // Classificação de manejo
      let classificacao = 'sem_dados';
      if (capacidadeMaxUA > 0) {
        if (percentUtil <= 70) { classificacao = 'baixa'; areasBaixaLotacao++; }
        else if (percentUtil <= 110) { classificacao = 'ideal'; areasIdeais++; }
        else { classificacao = 'superlotacao'; areasSuperlotadas++; }
      } else if (lotesArea.length > 0) {
        classificacao = 'sem_capacidade';
      }

      analiseAreas.push({
        nome: area.nome,
        ua: uaArea,
        ha: haEfetiva,
        taxaLotacao,
        cabecas: cabTotal,
        capacidadeMaxUA,
        percentUtil,
        uaDisponivel,
        classificacao,
      });
    });

    if (analiseAreas.some(a => a.ua > 0 || a.capacidadeMaxUA > 0)) {
      const comGado = analiseAreas.filter(a => a.ua > 0);
      const comHa = comGado.filter(a => a.ha > 0);
      const uaHaMedia = comHa.length > 0 ? comHa.reduce((s, a) => s + a.taxaLotacao, 0) / comHa.length : 0;
      const percentGeral = totalCapacidade > 0 ? (totalUA / totalCapacidade) * 100 : null;

      result.push({
        tipo: 'ua_total',
        icone: Scale,
        cor: 'info',
        titulo: `Unidade Animal (${TEXTO_UA})`,
        texto: `Taxa média: ${fmtNum(uaHaMedia, 2)} UA/ha${percentGeral !== null ? `  •  Utilização geral: ${fmtNum(percentGeral, 0)}%` : ''}`,
        valores: [
          { label: 'UA Total', valor: fmtNum(totalUA, 1) },
          { label: 'Taxa Média UA/ha', valor: fmtNum(uaHaMedia, 2) },
          { label: 'Capacidade Total', valor: totalCapacidade > 0 ? fmtNum(totalCapacidade, 1) + ' UA' : 'N/I' },
          { label: 'Ha Efetivos', valor: fmtNum(comHa.reduce((s, a) => s + a.ha, 0), 0) },
        ]
      });

      const comCapacidade = analiseAreas.filter((a) => a.capacidadeMaxUA > 0);
      if (comCapacidade.length > 0) {
        result.push({
          tipo: 'lotacao',
          icone: Target,
          cor: 'info',
          titulo: 'Lotação',
          valores: [
            { label: 'Lotação Ideal', valor: areasIdeais },
            { label: 'Baixa Lotação', valor: areasBaixaLotacao },
            { label: 'Superlotação', valor: areasSuperlotadas },
            { label: 'Utilização', valor: percentGeral !== null ? fmtNum(percentGeral, 0) + '%' : '-' }
          ]
        });
      }

      const uaPorPastoSetor = [...comGado]
        .sort((a, b) => {
          const setorA = areas.find((area) => area.nome === a.nome)?.setor_nome || '';
          const setorB = areas.find((area) => area.nome === b.nome)?.setor_nome || '';
          if (setorA !== setorB) return setorA.localeCompare(setorB);
          return a.nome.localeCompare(b.nome);
        })
        .map((a) => {
          const areaRef = areas.find((area) => area.nome === a.nome);
          const setorNome = areaRef?.setor_nome || 'Sem setor';
          return `${setorNome} • ${a.nome}: ${fmtNum(a.ua, 1)} UA`;
        });

      result.push({
        tipo: 'ua_por_pasto',
        icone: Scale,
        cor: 'info',
        titulo: 'UA por Pasto',
        lista: uaPorPastoSetor
      });
    }


    // Categorias em campo
    const categoriasCounts = {};
    lotes.forEach(l => {
      const cat = categoriaDoGrupo(l);
      categoriasCounts[cat] = (categoriasCounts[cat] || 0) + (l.quantidade_cabecas || 0);
    });

    const categoriasOrdenadas = Object.entries(categoriasCounts).sort((a, b) => b[1] - a[1]);
    if (categoriasOrdenadas.length > 0) {
      result.push({
        tipo: 'categorias',
        icone: TrendingUp,
        cor: 'info',
        titulo: 'Categorias de Manejo em Campo',
        lista: categoriasOrdenadas.map(([cat, qtd]) => `${cat}: ${qtd} cab`)
      });
    }

    return result;
  }, [lotes, areas, eventosSupl, pontosSuplementacao, capacidades]);

  return (
    <div className="space-y-2 max-h-[70vh] overflow-y-auto">
      {insights.map((insight, idx) => {
        const Icon = insight.icone;
        return (
          <Card key={idx} className="block rounded-[var(--ds-r-card)] border-0 bg-[var(--ds-superficie)] shadow-[var(--ds-s1)]" data-tom={insight.cor}>
            <CardContent className="p-3">
              <div className="flex items-center gap-2 mb-2">
                <Icon className={`w-4 h-4 ${COR_DO_TOM[insight.cor] || COR_DO_TOM.neutro}`} />
                <span className="text-sm font-semibold text-[var(--ds-texto)]">{insight.titulo}</span>
              </div>

              {insight.valores && (
                <div className="grid grid-cols-2 gap-2">
                  {insight.valores.map((v, i) => (
                    <div key={i} className="rounded-[var(--ds-r-campo)] bg-[var(--ds-superficie-2)] p-1.5 text-center">
                      <div className="text-lg font-bold text-[var(--ds-texto)]">{v.valor}</div>
                      <div className="text-xs text-[var(--ds-texto-2)]">{v.label}</div>
                    </div>
                  ))}
                </div>
              )}

              {insight.texto && (
                <div className="text-xs font-semibold text-[var(--ds-texto-2)] mb-1">{insight.texto}</div>
              )}

              {insight.lista && (
                <div className="space-y-1">
                  {insight.lista.map((item, i) => (
                    <div key={i} className="text-xs text-[var(--ds-texto)] flex items-start gap-1.5">
                      <span className="text-[var(--ds-texto-3)] mt-0.5">•</span>
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}