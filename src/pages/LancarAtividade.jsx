import React, { useMemo, useState } from "react";
import "@/styles/lancar-atividade.css";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { usePublishAcaoDoTopo } from "@/lib/mobileShellContext";
import { iconeDaAcao } from "@/lib/icones/iconesDoSistema";
import { LancLoteDialogo } from "@/components/lotes/LancamentoLoteUi";
import { BOTAO_TOQUE } from "@/components/processos-area/opcoesProcessoArea";
import { historicoDeLancamentos } from "@/domain/atividades/lancarAtividadeLogica";
import { lancamentoDeEdicao } from "@/components/lancar-atividade/montarLancamento";
import { useLancarAtividadeDados } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { usePermissoesDeAtividade } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import ListaDeLancadas from "@/components/lancar-atividade/ListaDeLancadas";
import { TelaDaLancada } from "@/components/lancar-atividade/AtividadesNoPasto";
import NovaAtividade from "@/components/lancar-atividade/NovaAtividade";
import TelaLancarAtividade from "@/components/lancar-atividade/TelaLancarAtividade";
import { t, tn } from "@/lib/i18n";

/**
 * D-PROD-540 — "Atividades" (menu Manejo), no desenho aprovado: as Lançadas de todos os pastos (filtro Todas /
 * Planejado / Sem planejamento, por mês, com o pasto na linha) e "+ Nova", que pergunta o pasto e abre os MESMOS
 * quadros dos Detalhes da Área (Do planejamento, Nova atividade, Histórico). Tocar numa linha abre o detalhe
 * (Voltar / Excluir / Editar). Tudo pelos mesmos serviços da tela do pasto.
 *
 * D-PROD-561: o filtro é Todas / Com áreas / Sem áreas (a linha mostra o pasto ou o centro de custo) e o "+ Nova"
 * começa pela escolha Com áreas | Sem áreas (`NovaAtividade`).
 *
 * D-PROD-568: no celular o título é o do topo do sistema (sem o `h1` repetido) e o "Nova" é o "+" do topo.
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
  usePublishAcaoDoTopo(fazenda && permissoes.lancar ? { rotulo: t("activities.novaAtividade", "Nova atividade"), acao: "novo", aoTocar: () => setNovaAberta(true) } : null);
  const IconeNovo = iconeDaAcao("novo");

  if (!fazenda) {
    return (
      <div className="p-4 text-[14px]" data-testid="lancar-atividade-sem-fazenda">
        {t("activities.escolhaUmaFazendaParaLancarAtividades", "Escolha uma fazenda para lançar atividades.")}
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-3" data-testid="lancar-atividade">
      <div className="flex items-center justify-between gap-2 max-md:hidden">
        <h1 className="text-[18px] font-bold">{t("activities.atividades", "Atividades")}</h1>
        {permissoes.lancar ? (
          <button type="button" className={`tb-btn tb-btn-green ${BOTAO_TOQUE}`} onClick={() => setNovaAberta(true)} data-testid="lancar-atividade-nova">
            {tn("activities.nova", "{{valor}} Nova", { valor: IconeNovo ? <IconeNovo size={16} aria-hidden /> : null })}
          </button>
        ) : null}
      </div>
      <div className="mk-ll">
        <ListaDeLancadas mais={dados.mais} itens={itens} filtro={filtro} onFiltro={setFiltro} onAbrir={setLancada} comPasto carregando={dados.carregandoProcessos} falhou={dados.falhouLancadas} onTentarDeNovo={dados.tentarDeNovo} onLancar={permissoes.lancar ? () => setNovaAberta(true) : null} />
      </div>

      <LancLoteDialogo open={Boolean(lancada)} onOpenChange={(v) => (v ? null : setLancada(null))} titulo={t("activities.lancamento", "Lançamento")} largo somenteLeitura popupDesde="tablet">
        {lancada ? (
          <TelaDaLancada
            item={lancada}
            dados={dados}
            sub={lancada.area_nome || lancada.centro_custo_nome || ""}
            onVoltar={() => setLancada(null)}
            onEditar={(item) => {
              setLancada(null);
              setEdicao(lancamentoDeEdicao(item, dados.tipos, dados.hoje));
            }}
          />
        ) : null}
      </LancLoteDialogo>

      <LancLoteDialogo open={novaAberta} onOpenChange={setNovaAberta} titulo={t("activities.novaAtividade", "Nova atividade")} largo somenteLeitura popupDesde="tablet">
        {novaAberta ? <NovaAtividade dados={dados} fazenda={fazenda} onFechar={() => setNovaAberta(false)} /> : null}
      </LancLoteDialogo>

      {edicao ? <TelaLancarAtividade lancamento={edicao} dados={dados} fazenda={fazenda} onFechar={() => setEdicao(null)} /> : null}
    </div>
  );
}
