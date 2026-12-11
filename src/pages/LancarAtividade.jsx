import React, { useMemo, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import "@/styles/lancar-atividade.css";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { LancLoteDialogo } from "@/components/lotes/LancamentoLoteUi";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { BOTAO_TOQUE } from "@/components/processos-area/opcoesProcessoArea";
import { historicoDeLancamentos } from "@/domain/atividades/lancarAtividadeLogica";
import { lancamentoDeEdicao } from "@/components/lancar-atividade/montarLancamento";
import { useLancarAtividadeDados } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { usePermissoesDeAtividade } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import ListaDeLancadas from "@/components/lancar-atividade/ListaDeLancadas";
import AtividadesNoPasto, { TelaDaLancada } from "@/components/lancar-atividade/AtividadesNoPasto";
import TelaLancarAtividade from "@/components/lancar-atividade/TelaLancarAtividade";

/**
 * D-PROD-531 — "Atividades" (menu Manejo), no desenho aprovado: as Lançadas de todos os pastos (filtro Todas /
 * Planejado / Sem planejamento, por mês, com o pasto na linha) e "+ Nova", que pergunta o pasto e abre os MESMOS
 * quadros dos Detalhes da Área (Do planejamento, Nova atividade, Histórico). Tocar numa linha abre o detalhe
 * (Voltar / Excluir / Editar). Tudo pelos mesmos serviços da tela do pasto.
 */
export default function LancarAtividade() {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const dados = useLancarAtividadeDados(fazenda);
  const permissoes = usePermissoesDeAtividade();
  const [filtro, setFiltro] = useState("todas");
  const [lancada, setLancada] = useState(/** @type {any} */ (null));
  const [edicao, setEdicao] = useState(/** @type {any} */ (null));
  const [novaAberta, setNovaAberta] = useState(false);
  const itens = useMemo(() => historicoDeLancamentos(dados.processos, dados.avulsos), [dados.processos, dados.avulsos]);

  if (!fazenda) {
    return (
      <div className="p-4 text-[14px]" data-testid="lancar-atividade-sem-fazenda">
        Escolha uma fazenda para lançar atividades.
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-3" data-testid="lancar-atividade">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[18px] font-bold">Atividades</h1>
        {permissoes.lancar ? (
          <button type="button" className={`tb-btn tb-btn-green ${BOTAO_TOQUE}`} onClick={() => setNovaAberta(true)} data-testid="lancar-atividade-nova">
            <Plus size={16} aria-hidden /> Nova
          </button>
        ) : null}
      </div>
      <div className="mk-ll">
        <ListaDeLancadas itens={itens} filtro={filtro} onFiltro={setFiltro} onAbrir={setLancada} comPasto carregando={dados.carregandoProcessos} />
      </div>

      <LancLoteDialogo open={Boolean(lancada)} onOpenChange={(v) => (v ? null : setLancada(null))} titulo="Lançamento" largo somenteLeitura popupDesde="tablet">
        {lancada ? (
          <TelaDaLancada
            item={lancada}
            dados={dados}
            sub={lancada.area_nome || ""}
            onVoltar={() => setLancada(null)}
            onEditar={(item) => {
              setLancada(null);
              setEdicao(lancamentoDeEdicao(item, dados.tipos));
            }}
          />
        ) : null}
      </LancLoteDialogo>

      <LancLoteDialogo open={novaAberta} onOpenChange={setNovaAberta} titulo="Nova atividade" largo somenteLeitura popupDesde="tablet">
        {novaAberta ? <NovaAtividade dados={dados} fazenda={fazenda} onFechar={() => setNovaAberta(false)} /> : null}
      </LancLoteDialogo>

      {edicao ? <TelaLancarAtividade lancamento={edicao} dados={dados} fazenda={fazenda} onFechar={() => setEdicao(null)} /> : null}
    </div>
  );
}

/**
 * "+ Nova": primeiro o pasto (lista com pesquisa), depois os quadros do pasto. ‹ volta à escolha do pasto.
 * @param {{ dados: any, fazenda: string, onFechar: () => void }} props
 */
function NovaAtividade({ dados, fazenda, onFechar }) {
  const [area, setArea] = useState(/** @type {any} */ (null));
  const [busca, setBusca] = useState("");
  if (area) return <AtividadesNoPasto area={area} dados={dados} fazenda={fazenda} onSair={() => setArea(null)} />;
  const termo = busca.trim().toLowerCase();
  const areas = (dados.areas ?? [])
    .filter((/** @type {any} */ a) => a && a.ativo !== false)
    .filter((/** @type {any} */ a) => !termo || String(a.nome || "").toLowerCase().includes(termo))
    .sort((/** @type {any} */ a, /** @type {any} */ b) => String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR", { numeric: true }));
  return (
    <CascaDetalhe titulo="Nova atividade" sub="Escolha o pasto" onVoltar={onFechar} corpo="lista" chaveTela="pasto" data-testid="lancar-atividade-pasto">
      <div className="mk-mv__filtros">
        <div className="mk-mv__busca">
          <Search size={20} aria-hidden />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar pasto…" aria-label="Pesquisar pasto" />
          {busca ? <button type="button" aria-label="Limpar pesquisa" onClick={() => setBusca("")}><X size={18} /></button> : null}
        </div>
      </div>
      <div className="mk-mv__pastos" role="listbox" aria-label="Pastos">
        {!areas.length ? <div className="mk-mv__pastos-vazio">Nenhum pasto</div> : null}
        {areas.map((/** @type {any} */ a) => (
          <button key={a.id} type="button" role="option" aria-selected={false} className="mk-mv__pasto" onClick={() => setArea(a)} data-testid="lancar-atividade-escolher-pasto">
            <span className="mk-mv__radio" aria-hidden />
            <span className="mk-ati__opcao">
              <span className="mk-mv__pasto-nome">{a.nome}</span>
              {Number(a.tamanho_hectares) > 0 ? <span className="mk-ati__opcao-det">{String(Number(a.tamanho_hectares)).replace(".", ",")} ha</span> : null}
            </span>
          </button>
        ))}
      </div>
    </CascaDetalhe>
  );
}
