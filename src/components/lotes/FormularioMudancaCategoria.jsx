import React, { useState } from "react";
import { Lock } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { listarCategoriasManejoDaEmpresa } from "@/services/categoriaManejoService";
import { getTodayLocalDate } from "../utils/pecuariaUtils";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { agruparPorCategoria, CardData, LinhaCategoria, Resumo } from "@/components/lotes/LancLotePadrao";
import B1Select from "@/components/cadastro/base1/B1Select";
import LancField from "@/components/cadastro/base1/LancField";
import { notifyWarning } from "@/lib/maikeNotify";
import { CATEGORIAS_OFICIAIS, categoriasManejoParaMudanca } from "@/domain/lotes/categoriaOficialDerivada";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

/** As 8 categorias oficiais (mesma ordem do servidor) — fonte única em `categoriaOficialDerivada`. */
const CATEGORIAS = CATEGORIAS_OFICIAIS;


/**
 * D-PROD-199 — a categoria de manejo que a linha vai receber: a escolhida (se
 * ainda é candidata), senão a única candidata; com mais de uma e nenhuma
 * escolhida, `null` (a tela pede a escolha e não envia).
 * @param {{ categoria_manejo_id_novo?: string }} mudanca
 * @param {Array<{ id: unknown, nome?: string, sexo?: string }>} candidatas
 */
export const categoriaManejoDaLinha = (mudanca, candidatas) => {
  const escolhida = candidatas.find((c) => String(c.id) === String(mudanca?.categoria_manejo_id_novo ?? ""));
  if (escolhida) return escolhida;
  return candidatas.length === 1 ? candidatas[0] : null;
};

/**
 * `categoriasManejo` (cache do mapa, ativas e inativas): o subícone de cada linha vem do
 * código pela Categoria de Manejo das posições (D-PROD-191). A categoria de manejo NOVA
 * sai das ativas lidas do servidor (`categoriasManejoAtivas`), como antes.
 */
export default function FormularioMudancaCategoria({ lote, onSubmit, onCancel }) {
  const empresaSelecionadaId = localStorage.getItem('empresa_selecionada_id');
  const { data: categoriasManejoAtivas = [] } = useQuery({
    queryKey: ['categorias-manejo-mudanca', empresaSelecionadaId],
    queryFn: async () => {
      const categorias = await listarCategoriasManejoDaEmpresa(empresaSelecionadaId);
      return categorias.filter((c) => c.ativo !== false);
    },
    enabled: !!empresaSelecionadaId,
  });

  const grupos = agruparPorCategoria(Array.isArray(lote) ? lote : [lote]);
  const [data, setData] = useState(getTodayLocalDate());
  /** D-PROD-434: uma mudança por categoria marcada (padrão visual do Mover). */
  const [linhas, setLinhas] = useState(/** @type {Record<string, any>} */ ({}));
  const [saving, setSaving] = useState(false);

  const mudancas = grupos.filter((g) => linhas[g.categoria]).map((g) => ({ categoria_atual: g.categoria, peso_medio: "", ...linhas[g.categoria] }));
  const mudando = mudancas.reduce((s, m) => s + (parseInt(m.quantidade) || 0), 0);

  /** R2B-P1 (D-PROD-101): uma confirmação = um envio (tudo ou nada no servidor); duplo clique bloqueado. */
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const mudancasValidas = mudancas.filter(m => m.categoria_nova && parseInt(m.quantidade) > 0);
    if (mudancasValidas.length === 0) {
      notifyWarning("Atenção", "Marque pelo menos uma categoria com quantidade e a categoria nova");
      return;
    }
    // D-PROD-199: com mais de uma categoria de manejo possível, a escolha é obrigatória (não se adivinha).
    const semEscolha = mudancasValidas.find(
      (m) => categoriasManejoParaMudanca(categoriasManejoAtivas, m.categoria_nova).length > 1 &&
        !categoriaManejoDaLinha(m, categoriasManejoParaMudanca(categoriasManejoAtivas, m.categoria_nova)),
    );
    if (semEscolha) {
      notifyWarning("Atenção", `Escolha a categoria de manejo para ${semEscolha.categoria_nova}: há mais de uma cadastrada.`);
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        data_mudanca: data,
        observacoes: "",
        mudancas: mudancasValidas.map(m => {
          const cm = categoriaManejoDaLinha(m, categoriasManejoParaMudanca(categoriasManejoAtivas, m.categoria_nova));
          return {
            ...m,
            sexo_novo: cm?.sexo || undefined,
            categoria_manejo_id_novo: cm?.id || undefined,
            categoria_manejo_nome_novo: cm?.nome || undefined,
            quantidade: parseInt(m.quantidade),
            peso_medio: null
          };
        })
      });
    } finally {
      setSaving(false);
    }
  };

  const muda = (cat, campo, v) => setLinhas((l) => {
    const linha = { ...l[cat], [campo]: v };
    // D-PROD-199: trocar a nova limpa a escolha da categoria de manejo.
    if (campo === 'categoria_nova') linha.categoria_manejo_id_novo = undefined;
    return { ...l, [cat]: linha };
  });
  const marcar = (cat, sim) => setLinhas((l) => { const n = { ...l }; if (sim) n[cat] = { quantidade: "", categoria_nova: "" }; else delete n[cat]; return n; });

  return (
    <LancLoteForm onSubmit={handleSubmit}>
      <CardData rotulo="Data da Mudança" value={data} onChange={setData} />
      <section className="mk-mv__card mk-mv__cats" data-testid="mudanca-categorias">
        <div className="mk-mv__card-tit">Categorias</div>
        {grupos.map((g) => {
          const l = linhas[g.categoria];
          return (
            <LinhaCategoria key={g.categoria} verbo="Mudar" categoria={g.categoria} total={g.total} marcada={!!l} semQuantidade
              onMarcar={(sim) => marcar(g.categoria, sim)}>
              <div className="mk-lt__para">
                <FL label="Para" required>
                  <B1Select value={l?.categoria_nova ?? ""} onChange={(e) => muda(g.categoria, 'categoria_nova', e.target.value)} className={LL_CTL}>
                    <option value="">Escolha</option>
                    {CATEGORIAS.filter(c => c !== g.categoria).map(cat => <option key={cat} value={cat}>{cat}</option>)}
                  </B1Select>
                </FL>
                <span className="mk-mv__qtd">
                  <input type="number" inputMode="numeric" min="1" max={g.total} aria-label={`Quantidade de ${g.categoria}`} className="mk-mv__qtd-ed" value={l?.quantidade ?? ""}
                    onChange={(e) => { const v = e.target.value; if (v === "" || parseFloat(v) <= g.total) muda(g.categoria, 'quantidade', v); }} />
                  <span className="mk-mv__de">de</span>
                  <span className="mk-mv__qtd-max" aria-readonly="true" aria-label={`total ${g.total}`}><Lock size={12} aria-hidden />{g.total}</span>
                </span>
              </div>
              {l?.categoria_nova ? (
                <CategoriaManejoDestino
                  mudanca={l}
                  candidatas={categoriasManejoParaMudanca(categoriasManejoAtivas, l.categoria_nova)}
                  onEscolher={(id) => muda(g.categoria, 'categoria_manejo_id_novo', id || undefined)}
                />
              ) : null}
            </LinhaCategoria>
          );
        })}
        <Resumo rotulo="Mudando" testId="mudanca-resumo">{mudando} cab</Resumo>
      </section>
      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={saving} textoAcao="Confirmar Mudanças" textoEnviando="Salvando..." enviando={saving} />
    </LancLoteForm>
  );
}

/**
 * D-PROD-199 — a categoria de manejo que o lote vai receber. Uma candidata: mostra
 * qual é (e o sexo). Mais de uma: select obrigatório, sem pré-escolha. Nenhuma:
 * avisa que o lote fica sem categoria de manejo (sem curva de ganho nem objetivo).
 * @param {{ mudanca: any, candidatas: any[], onEscolher: (id: string) => void }} props
 */
function CategoriaManejoDestino({ mudanca, candidatas, onEscolher }) {
  if (candidatas.length === 0) {
    return (
      <div className="text-xs text-amber-700" data-testid="mudanca-manejo-nenhuma">
        Nenhuma categoria de manejo ativa para {mudanca.categoria_nova}: o lote fica sem curva de ganho e sem peso objetivo.
      </div>
    );
  }
  if (candidatas.length === 1) {
    const c = candidatas[0];
    return (
      <div className="text-xs text-slate-500" data-testid="mudanca-manejo-unica">
        Categoria de manejo: <span className="font-semibold text-slate-700">{c.nome}</span>
        {c.sexo ? <> · Sexo: <span className="font-semibold text-slate-700">{c.sexo}</span></> : null}
      </div>
    );
  }
  const escolhida = categoriaManejoDaLinha(mudanca, candidatas);
  return (
    <FL label="Categoria de Manejo" required>
      <B1Select
        value={escolhida ? String(escolhida.id) : ""}
        onChange={(e) => onEscolher(e.target.value)}
        className={LL_CTL}
        data-testid="mudanca-manejo-escolha"
      >
        <option value="">ESCOLHA ({candidatas.length} cadastradas)</option>
        {candidatas.map((c) => (
          <option key={String(c.id)} value={String(c.id)}>{c.nome}</option>
        ))}
      </B1Select>
    </FL>
  );
}
