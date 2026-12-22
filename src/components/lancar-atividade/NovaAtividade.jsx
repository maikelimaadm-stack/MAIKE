import React, { useState } from "react";
import { Sprout } from "lucide-react";
import "@/styles/lancar-atividade.css";
import "@/styles/atividades-sem-areas.css";
import { useCelular } from "@/components/common/MobileSheet";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { B1Apoio, B1Linha, B1LinhasGrupo, textoDeLinha } from "@/components/cadastro/base1/B1Linhas";
import { B1BuscaDaLista } from "@/components/cadastro/base1/B1Escolha";
import AcoesDoLote from "@/components/mapa/AcoesDoLote";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { Nota } from "@/components/lotes/LancLotePadrao";
import ErroDeLeitura from "@/components/lancar-atividade/ErroDeLeitura";
import { lancamentoSemPlanejamento } from "@/components/lancar-atividade/montarLancamento";
import AtividadesNoPasto from "@/components/lancar-atividade/AtividadesNoPasto";
import TelaLancarAtividade from "@/components/lancar-atividade/TelaLancarAtividade";
import { ONDE_COM_AREAS, ONDE_SEM_AREAS, SegmentoOnde } from "@/components/lancar-atividade/OndeFoiFeita";
import { fraseDoTipo, numeroBr, tiposEmOrdem } from "@/components/lancar-atividade/regrasDaTela";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { achaNaPesquisa } from "@/lib/base1/pesquisaDoModelo";
import { setorDaArea, setorEmUso, setoresDasAreas } from "@/domain/pastagem/setoresDasAreas";
import { t } from "@/lib/i18n";

// R17: os ícones vêm da biblioteca única.
const ChevronRight = ICONE_DO_CONTROLE.seguinte.web;
const Search = ICONE_DA_ACAO.buscar.web;
const X = ICONE_DA_ACAO.fechar.web;

/**
 * D-PROD-561 — "+ Nova" (página Atividades) e o "+" da aba Atividades do Mapa Geral: primeiro a escolha "Com áreas |
 * Sem áreas".
 *  - Com áreas, `pastoPrimeiro` (a página): o setor (D-PROD-761), os pastos dele (com pesquisa) e, escolhido o pasto, os quadros dele
 *    (o caminho de sempre). Sem `pastoPrimeiro` (o mapa): os tipos ativos, e o lançamento abre sem pasto escolhido.
 *  - Sem áreas: os tipos ativos; o lançamento abre em "Sem áreas", com o centro de custo.
 *
 * MODELO BASE1 DO CELULAR (D-PROD-593): no celular "Com áreas | Sem áreas" é a linha de escolha do modelo, a pesquisa
 * é a cápsula do modelo e cada pasto é uma linha que abre o pasto (o nome, o tamanho e ›), num cartão do modelo.
 * @param {{ dados: any, fazenda: string, onFechar: () => void, pastoPrimeiro?: boolean }} props
 */
export default function NovaAtividade({ dados, fazenda, onFechar, pastoPrimeiro = true }) {
  const [onde, setOnde] = useState(ONDE_COM_AREAS);
  const [area, setArea] = useState(/** @type {any} */ (null));
  const [setorEscolhido, setSetorEscolhido] = useState("");
  const [busca, setBusca] = useState("");
  const [lancamento, setLancamento] = useState(/** @type {any} */ (null));
  const celular = useCelular();
  if (area) return <AtividadesNoPasto area={area} dados={dados} fazenda={fazenda} onSair={() => setArea(null)} />;

  const lancamentoAberto = lancamento ? <TelaLancarAtividade lancamento={lancamento} dados={dados} fazenda={fazenda} onFechar={() => setLancamento(null)} /> : null;
  const comPastos = onde === ONDE_COM_AREAS && pastoPrimeiro;
  const termo = busca.trim();
  const ativas = (dados.areas ?? []).filter((/** @type {any} */ a) => a && a.ativo !== false);
  const setores = setoresDasAreas(ativas, t("activities.semSetor", "Sem setor"));
  const setor = setorEmUso(setores, setorEscolhido);
  const faltaSetor = setores.length > 1 && !setor;
  const areas = ativas
    .filter((/** @type {any} */ a) => setor && setorDaArea(a) === setor)
    .filter((/** @type {any} */ a) => achaNaPesquisa(String(a.nome || ""), termo))
    .sort((/** @type {any} */ a, /** @type {any} */ b) => String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR", { numeric: true }));
  const campoSetor = comPastos && setores.length ? (
    <CampoEscolha
      rotulo={t("activities.setor", "Setor")}
      valor={setor}
      opcoes={setores.map((s) => ({ id: s.id, rotulo: s.nome }))}
      onEscolher={(id) => { setSetorEscolhido(id); setBusca(""); }}
      vazio={t("activities.escolhaOSetor", "Escolha o setor")}
      testId="lancar-atividade-setor"
    />
  ) : null;
  const tipos = tiposEmOrdem(dados.tipos);
  const grupos = [
    {
      titulo: t("activities.novaAtividade", "Nova atividade"),
      itens: tipos.map((/** @type {any} */ t) => ({
        chave: String(t.id),
        nome: String(t.nome || "").toUpperCase(),
        frase: fraseDoTipo(t),
        Icone: Sprout,
        onClick: () => setLancamento(lancamentoSemPlanejamento({ tipo: t, onde }, dados.avulsos, dados.hoje)),
        testId: "atividade-nova-tipo",
      })),
    },
  ];
  return (
    <>
      <CascaDetalhe
        titulo={t("activities.novaAtividade", "Nova atividade")}
        sub={comPastos && faltaSetor ? t("activities.escolhaOSetor", "Escolha o setor") : comPastos ? t("activities.escolhaOPasto", "Escolha o pasto") : onde === ONDE_SEM_AREAS ? t("activities.semAreasEscolhaAAtividade", "Sem áreas · escolha a atividade") : t("activities.comAreasEscolhaAAtividade", "Com áreas · escolha a atividade")}
        onVoltar={onFechar}
        corpo="lista"
        chaveTela="nova"
        data-testid="lancar-atividade-pasto"
      >
        {celular ? (
          <B1LinhasGrupo>
            <SegmentoOnde valor={onde} onMudar={setOnde} />
          </B1LinhasGrupo>
        ) : (
          <div className="mk-ati-sa__nova-seg">
            <SegmentoOnde valor={onde} onMudar={setOnde} />
          </div>
        )}
        {comPastos && celular ? (
          // No celular: a pesquisa do modelo e os pastos em linhas que abrem o pasto.
          <>
            {campoSetor ? <B1LinhasGrupo>{campoSetor}</B1LinhasGrupo> : null}
            {faltaSetor ? <B1Apoio>{t("activities.escolhaOSetorParaVerOsPastos", "Escolha o setor para ver os pastos.")}</B1Apoio> : <div className="pb-5"><B1BuscaDaLista valor={busca} onMudar={setBusca} rotulo={t("activities.pasto2", "pasto")} /></div>}
            {dados.falhouAreas ? <ErroDeLeitura texto={t("activities.naoDeuParaLerOsPastosConfira", "Não deu para ler os pastos. Confira a internet.")} onTentarDeNovo={dados.tentarDeNovo} /> : null}
            {faltaSetor ? null : !areas.length && !dados.falhouAreas ? (
              <B1Apoio>{termo ? t("common.nenhumResultado", "Nenhum resultado") : t("activities.nenhumPasto", "Nenhum pasto")}</B1Apoio>
            ) : areas.length ? (
              <B1LinhasGrupo titulo={t("activities.pastos", "Pastos")}>
                {areas.map((/** @type {any} */ a) => (
                  <B1Linha
                    key={a.id}
                    rotulo={textoDeLinha(String(a.nome || ""))}
                    valor={Number(a.tamanho_hectares) > 0 ? `${numeroBr(Number(a.tamanho_hectares))} ha` : ""}
                    cinza
                    seta="abrir"
                    aoTocar={() => setArea(a)}
                    testId="lancar-atividade-escolher-pasto"
                  />
                ))}
              </B1LinhasGrupo>
            ) : null}
          </>
        ) : comPastos ? (
          <>
            <div className="mk-mv__filtros">
              {campoSetor}
              {faltaSetor ? null : <div className="mk-mv__busca">
                <Search size={20} aria-hidden />
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={t("activities.pesquisarPasto2", "Pesquisar pasto…")} aria-label={t("activities.pesquisarPasto", "Pesquisar pasto")} />
                {busca ? <button type="button" data-limpar="pesquisa" aria-label={t("common.limparPesquisa", "Limpar pesquisa")} onClick={() => setBusca("")}><X size={18} /></button> : null}
              </div>}
            </div>
            {dados.falhouAreas ? <ErroDeLeitura texto={t("activities.naoDeuParaLerOsPastosConfira", "Não deu para ler os pastos. Confira a internet.")} onTentarDeNovo={dados.tentarDeNovo} /> : null}
            {/* D-PROD-568: lista de navegação (o toque abre o pasto), não de escolha: a setinha › à direita, sem círculo. */}
            {faltaSetor ? null : <div className="mk-mv__pastos" role="list" aria-label={t("activities.pastos", "Pastos")}>
              {!areas.length && !dados.falhouAreas ? <div className="mk-mv__pastos-vazio">{t("activities.nenhumPasto", "Nenhum pasto")}</div> : null}
              {areas.map((/** @type {any} */ a) => (
                <button key={a.id} type="button" role="listitem" className="mk-mv__pasto" onClick={() => setArea(a)} data-testid="lancar-atividade-escolher-pasto">
                  <span className="mk-ati__opcao flex-1">
                    <span className="mk-mv__pasto-nome">{a.nome}</span>
                    {Number(a.tamanho_hectares) > 0 ? <span className="mk-ati__opcao-det">{numeroBr(Number(a.tamanho_hectares))} ha</span> : null}
                  </span>
                  <ChevronRight size={20} className="shrink-0 text-[var(--ds-texto-3)]" aria-hidden />
                </button>
              ))}
            </div>}
          </>
        ) : dados.falhouTipos && !tipos.length ? (
          <ErroDeLeitura texto={t("activities.naoDeuParaLerOsTiposDe", "Não deu para ler os tipos de atividade. Confira a internet.")} onTentarDeNovo={dados.tentarDeNovo} />
        ) : tipos.length ? (
          <AcoesDoLote grupos={grupos} />
        ) : (
          <Nota>{t("activities.nenhumTipoDeAtividadeAtivo", "Nenhum tipo de atividade ativo.")}</Nota>
        )}
      </CascaDetalhe>
      {lancamentoAberto}
    </>
  );
}
