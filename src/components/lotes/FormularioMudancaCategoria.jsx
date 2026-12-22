import React, { useState } from "react";
import { Lock } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { listarCategoriasManejoDaEmpresa } from "@/services/categoriaManejoService";
import { useDataDoManejo, conferirDataDoManejo } from "@/components/lotes/hojeDaFazenda";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { agruparPorCategoria, idsDosGrupos, minDataDosLotes, CardData, LinhaCategoria, Resumo, CartaoSimples } from "@/components/lotes/LancLotePadrao";
import B1Select from "@/components/cadastro/base1/B1Select";
import LancField from "@/components/cadastro/base1/LancField";
import { notifyWarning } from "@/lib/maikeNotify";
import { categoriaOficialDaCategoriaManejo, sexoOficial } from "@/domain/lotes/categoriaOficialDerivada";
import { useEmpresaDoFormulario } from "@/hooks/useEmpresaDoFormulario";
import { t } from "@/lib/i18n";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

/**
 * D-PROD-435 — para onde o grupo pode ir: as categorias do cadastro ATIVAS que
 * têm categoria oficial (sexo + faixa de idade), do mesmo sexo do grupo e
 * diferentes da dele. Uma escolha só: a oficial sai da categoria escolhida.
 * @param {any[]} categorias
 * @param {{ categoriaManejoId: string|null, sexo: string|null }} grupo
 */
export const destinosDaMudanca = (categorias, grupo) =>
  (categorias || [])
    .filter((c) => c && c.ativo !== false && categoriaOficialDaCategoriaManejo(c))
    .filter((c) => String(c.id) !== String(grupo.categoriaManejoId ?? ""))
    .filter((c) => !sexoOficial(grupo.sexo) || sexoOficial(c.sexo) === sexoOficial(grupo.sexo))
    .sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"));

/**
 * D-PROD-538 — confere as linhas marcadas antes de enviar. Linha marcada sem "Para" ou sem quantidade não é mais
 * descartada em silêncio, e quantidade com casa decimal (2,5) não é mais cortada para 2: os dois casos recusam com
 * aviso e nada é enviado. Quantidade acima do total da categoria também recusa.
 * @param {Array<{ chave: string, nome: string, total: number }>} marcados
 * @param {Record<string, { quantidade: string, para: string }>} linhas
 * @returns {{ erro: string, validos: null } | { erro: null, validos: Array<{ grupo: any, quantidade: number }> }}
 */
export function conferirLinhasDaMudanca(marcados, linhas) {
  if (!marcados.length) return { erro: t("livestock.marquePeloMenosUmaCategoriaEscolhaPara", "Marque pelo menos uma categoria, escolha para qual vai e informe a quantidade"), validos: null };
  const validos = [];
  for (const g of marcados) {
    const linha = linhas[g.chave] || { quantidade: "", para: "" };
    const texto = String(linha.quantidade ?? "").trim();
    if (!linha.para || texto === "") return { erro: t("livestock.completeALinhaDeEscolhaParaQual", "Complete a linha de {{nome}}: escolha para qual vai e informe a quantidade", { nome: g.nome }), validos: null };
    if (!/^\d+$/.test(texto)) return { erro: t("livestock.aQuantidadeDeTemQueSerUm", "A quantidade de {{nome}} tem que ser um número inteiro de cabeças", { nome: g.nome }), validos: null };
    const quantidade = Number(texto);
    if (quantidade <= 0) return { erro: t("livestock.aQuantidadeDeTemQueSerMaior", "A quantidade de {{nome}} tem que ser maior que zero", { nome: g.nome }), validos: null };
    if (quantidade > Number(g.total)) return { erro: t("livestock.aQuantidadeDePassaDoTotalDa", "A quantidade de {{nome}} passa do total da categoria ({{total}})", { nome: g.nome, total: g.total }), validos: null };
    validos.push({ grupo: g, quantidade });
  }
  return { erro: null, validos };
}

/**
 * Mudança de Categoria no padrão do Mover (D-PROD-434): uma linha por categoria
 * do cadastro (D-PROD-435); marcada, escolhe "Para" (outra categoria do
 * cadastro) e a quantidade.
 */
export default function FormularioMudancaCategoria({ lote, onSubmit, onCancel }) {
  const empresaSelecionadaId = useEmpresaDoFormulario();
  const { data: categoriasManejo = [] } = useQuery({
    queryKey: ['categorias-manejo-mudanca', empresaSelecionadaId],
    queryFn: () => listarCategoriasManejoDaEmpresa(empresaSelecionadaId),
    enabled: !!empresaSelecionadaId,
  });

  const grupos = agruparPorCategoria(Array.isArray(lote) ? lote : [lote]);
  // D-PROD-567: abre em hoje da fazenda e não aceita dia futuro.
  const { data, setData, hoje } = useDataDoManejo(empresaSelecionadaId);
  const [linhas, setLinhas] = useState(/** @type {Record<string, { quantidade: string, para: string }>} */ ({}));
  const [saving, setSaving] = useState(false);

  const marcados = grupos.filter((g) => linhas[g.chave]);
  const mudando = marcados.reduce((s, g) => s + (parseInt(linhas[g.chave].quantidade) || 0), 0);

  /** R2B-P1 (D-PROD-101): uma confirmação = um envio (tudo ou nada no servidor); duplo clique bloqueado. */
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const erroData = conferirDataDoManejo(data, hoje);
    if (erroData) { notifyWarning(t("common.atencao", "Atenção"), erroData); return; }
    const conferido = conferirLinhasDaMudanca(marcados, linhas);
    if (conferido.erro) {
      notifyWarning(t("common.atencao", "Atenção"), conferido.erro);
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        data_mudanca: data,
        observacoes: "",
        lotes_selecionados: idsDosGrupos(conferido.validos.map((v) => v.grupo)),
        mudancas: conferido.validos.map(({ grupo: g, quantidade }) => {
          const cm = categoriasManejo.find((c) => String(c.id) === linhas[g.chave].para);
          const nova = categoriaOficialDaCategoriaManejo(cm);
          // De onde sai: necessário quando outra categoria do cadastro tem a mesma oficial no pasto
          // (ou na mesma faixa, como mamando → desmama); sem isso o servidor tiraria de qualquer uma.
          const precisaDeOnde = g.categoriaManejoId && (nova === g.categoria || grupos.some((x) => x !== g && x.categoria === g.categoria));
          return {
            categoria_atual: g.categoria,
            categoria_nova: nova,
            ...(precisaDeOnde ? { categoria_manejo_id_atual: g.categoriaManejoId } : {}),
            sexo_novo: cm?.sexo || undefined,
            categoria_manejo_id_novo: String(cm?.id ?? ""),
            categoria_manejo_nome_novo: cm?.nome || undefined,
            quantidade,
            peso_medio: null,
          };
        }),
      });
    } finally {
      setSaving(false);
    }
  };

  const muda = (chave, campo, v) => setLinhas((l) => ({ ...l, [chave]: { ...l[chave], [campo]: v } }));
  const marcar = (chave, sim) => setLinhas((l) => { const n = { ...l }; if (sim) n[chave] = { quantidade: "", para: "" }; else delete n[chave]; return n; });

  return (
    <LancLoteForm onSubmit={handleSubmit}>
      <CardData rotulo={t("livestock.dataDaMudanca", "Data da Mudança")} value={data} onChange={setData} min={minDataDosLotes(grupos.flatMap((g) => g.lotes))} max={hoje} />
      <CartaoSimples titulo={t("livestock.categorias", "Categorias")} className="mk-mv__cats" data-testid="mudanca-categorias">
        {grupos.map((g) => {
          const l = linhas[g.chave];
          const destinos = destinosDaMudanca(categoriasManejo, g);
          return (
            <LinhaCategoria key={g.chave} verbo="Mudar" categoria={g.nome} total={g.total} marcada={!!l} semQuantidade
              onMarcar={(sim) => marcar(g.chave, sim)}>
              <div className="mk-lt__para">
                <FL label={t("livestock.para", "Para")} required>
                  <B1Select value={l?.para ?? ""} onChange={(e) => muda(g.chave, 'para', e.target.value)} className={LL_CTL}>
                    <option value="">{t("livestock.escolha", "Escolha")}</option>
                    {destinos.map((c) => <option key={String(c.id)} value={String(c.id)}>{c.nome}</option>)}
                  </B1Select>
                </FL>
                <span className="mk-mv__qtd">
                  <input type="number" inputMode="numeric" min="1" max={g.total} aria-label={t("livestock.quantidadeDe2", "Quantidade de {{nome}}", { nome: g.nome })} className="mk-mv__qtd-ed" value={l?.quantidade ?? ""}
                    onChange={(e) => { const v = e.target.value; if (v === "" || parseFloat(v) <= g.total) muda(g.chave, 'quantidade', v); }} />
                  <span className="mk-mv__de">{t("livestock.de2", "de")}</span>
                  <span className="mk-mv__qtd-max" aria-readonly="true" aria-label={t("livestock.total4", "total {{total}}", { total: g.total })}><Lock size={12} aria-hidden />{g.total}</span>
                </span>
              </div>
              {l && destinos.length === 0 ? (
                <p className="mk-lt__aviso" data-testid="mudanca-sem-destino">{t("livestock.nenhumaOutraCategoriaAtivaDoMesmoSexo", "Nenhuma outra categoria ativa do mesmo sexo no cadastro.")}</p>
              ) : null}
            </LinhaCategoria>
          );
        })}
        <Resumo rotulo={t("livestock.mudando", "Mudando")} testId="mudanca-resumo">{mudando} cab</Resumo>
      </CartaoSimples>
      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={saving} textoAcao={t("livestock.confirmarMudancas", "Confirmar Mudanças")} textoEnviando={t("livestock.salvando", "Salvando...")} enviando={saving} />
    </LancLoteForm>
  );
}
