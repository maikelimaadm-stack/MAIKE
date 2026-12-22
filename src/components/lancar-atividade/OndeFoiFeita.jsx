import React, { useMemo, useRef, useState } from "react";
import "@/styles/atividades-sem-areas.css";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import { useListaDoSistema } from "@/lib/nativo/listaDoSistema";
import { achaNaPesquisa } from "@/lib/base1/pesquisaDoModelo";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { B1BuscaDaLista, B1FolhaDeLista, B1OpcaoDaLista, B1OpcoesDaLista } from "@/components/cadastro/base1/B1Escolha";
import { LancLoteAdicionar } from "@/components/lotes/LancamentoLoteUi";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { numeroBr, q4 } from "@/components/lancar-atividade/regrasDaTela";
import { setorDaArea, setorEmUso, setoresDasAreas } from "@/domain/pastagem/setoresDasAreas";
import { t, tn } from "@/lib/i18n";

/** O servidor aceita de 2 a 20 pastos num lançamento em lote (D-PROD-560). */
export const PASTOS_POR_VEZ_MAX = 20;

/**
 * D-PROD-561 — o cartão "Onde foi feita" do "Lançar atividade" sem planejamento: o segmento "Com áreas | Sem áreas"
 * (trilho cinza, a opção escolhida branca). Com áreas: os pastos em pílulas com o tamanho, "+ Pasto" (a folha dos
 * pastos por setor, com pesquisa e escolha múltipla) e a nota "N pastos, X ha no total.". Sem áreas: o Centro de
 * custo (lista com pesquisa, obrigatório) e, quando veio da máquina, a nota que diz de qual.
 *
 * O segmento, as pílulas e o "+ Pasto" são os mesmos no celular, no tablet e no computador. A folha dos pastos usa a
 * pesquisa, o cartão e as linhas do modelo Base1; no app do iPhone, no celular, é a lista do sistema que marca vários.
 */

// R17: os ícones vêm da biblioteca única.
const X = ICONE_DA_ACAO.fechar.web;

export const ONDE_COM_AREAS = "com_areas";
export const ONDE_SEM_AREAS = "sem_areas";

/** As duas opções de onde foi feita. */
const OPCOES_ONDE = Object.freeze([
  { id: ONDE_COM_AREAS, get rotulo() { return t("activities.comAreas", "Com áreas"); } },
  { id: ONDE_SEM_AREAS, get rotulo() { return t("activities.semAreas", "Sem áreas"); } },
]);

/** O tamanho do pasto (ha) ou null. @param {any} area */
export const haDoPasto = (area) => (Number(area?.tamanho_hectares) > 0 ? Number(area.tamanho_hectares) : null);

/** "1 pasto, 60 ha no total." / "3 pastos, 140 ha no total.". @param {any[]} areas */
export const notaDosPastos = (areas) => {
  const n = areas.length;
  const total = q4(areas.reduce((t, a) => t + (haDoPasto(a) ?? 0), 0));
  return t("activities.pastosHaNoTotal", { one: "{{count}} pasto, {{total}} ha no total.", other: "{{count}} pastos, {{total}} ha no total." }, { count: n, total: numeroBr(total) });
};

/**
 * @param {{ valor: string, onMudar: (v: string) => void, travado?: boolean }} props
 */
export function SegmentoOnde({ valor, onMudar, travado = false }) {
  return (
    <div className="mk-ati-sa__seg" role="radiogroup" aria-label={t("activities.ondeFoiFeita", "Onde foi feita")} data-testid="atividade-onde">
      {OPCOES_ONDE.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={valor === o.id}
          className={`mk-ati-sa__seg-op${valor === o.id ? " is-on" : ""}`}
          disabled={travado}
          onClick={() => onMudar(o.id)}
          data-testid={`atividade-onde-${o.id}`}
        >
          {o.rotulo}
        </button>
      ))}
    </div>
  );
}

/**
 * @param {{ onde: string, onOnde: (v: string) => void, travado?: boolean, areas: any[], areaIds: string[],
 *   onAreaIds: (ids: string[]) => void, centros: { id: string, nome: string, numero?: any }[], carregandoCentros?: boolean,
 *   centroId: string, centroNome?: string, onCentro: (centro: { id: string, nome: string }) => void, notaDaMaquina?: string|null,
 *   erroPastos?: boolean, erroCentro?: boolean, avisoPastos?: string|null }} props
 */
export default function OndeFoiFeita({
  onde,
  onOnde,
  travado = false,
  areas,
  areaIds,
  onAreaIds,
  centros,
  carregandoCentros = false,
  centroId,
  centroNome = "",
  onCentro,
  notaDaMaquina = null,
  erroPastos = false,
  erroCentro = false,
  avisoPastos = null,
}) {
  const [folha, setFolha] = useState(false);
  const porId = useMemo(() => new Map(areas.map((a) => [String(a.id), a])), [areas]);
  const escolhidas = areaIds.map((id) => porId.get(String(id))).filter(Boolean);
  const opcoesCentro = centros.map((c) => ({ id: String(c.id), rotulo: String(c.nome || "").toUpperCase(), detalhe: c.numero !== null && c.numero !== undefined && c.numero !== "" ? `Nº ${c.numero}` : null }));
  if (centroId && !opcoesCentro.some((o) => o.id === String(centroId))) opcoesCentro.unshift({ id: String(centroId), rotulo: String(centroNome || "—").toUpperCase(), detalhe: null });
  const atual = opcoesCentro.find((o) => o.id === String(centroId));
  return (
    <Cartao titulo={t("activities.ondeFoiFeita", "Onde foi feita")} testId="atividade-onde-cartao">
      {travado && onde === ONDE_SEM_AREAS ? null : <SegmentoOnde valor={onde} onMudar={onOnde} travado={travado} />}
      <div className="mk-ati-sa__seg-corpo">
        {onde === ONDE_COM_AREAS ? (
          <>
            {escolhidas.length ? (
              <div className={`mk-ati-sa__pilulas${erroPastos ? " is-erro" : ""}`} data-testid="atividade-pastos">
                {escolhidas.map((a) => (
                  <span key={a.id} className="mk-ati-sa__pilula" data-testid="atividade-pasto-pilula">
                    {String(a.nome || "").toUpperCase()}
                    {haDoPasto(a) !== null ? <span className="mk-ati-sa__pilula-ha">{numeroBr(haDoPasto(a))} ha</span> : null}
                    {!travado ? (
                      <button type="button" className="mk-ati-sa__pilula-tirar" aria-label={t("activities.tirar2", "Tirar {{nome}}", { nome: a.nome })} onClick={() => onAreaIds(areaIds.filter((id) => String(id) !== String(a.id)))}>
                        <X size={12} aria-hidden />
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : (
              <div className={`mk-ati-sa__vazio${erroPastos ? " is-erro" : ""}`} data-testid="atividade-pastos-vazio">
                {t("activities.escolhaUmOuMaisPastos", "Escolha um ou mais pastos.")}
              </div>
            )}
            {!travado ? <LancLoteAdicionar onClick={() => setFolha(true)} testId="atividade-add-pasto">{t("activities.pasto", "Pasto")}</LancLoteAdicionar> : null}
            {escolhidas.length ? <Nota testId="atividade-pastos-nota">{notaDosPastos(escolhidas)}</Nota> : null}
            {avisoPastos ? <Nota alerta testId="atividade-pastos-aviso">{avisoPastos}</Nota> : null}
          </>
        ) : (
          <>
            {travado ? (
              <CampoEscolha rotulo={t("activities.centroDeCusto", "Centro de custo")} travado textoTravado={atual?.rotulo || String(centroNome || "—").toUpperCase()} valor={String(centroId || "")} opcoes={[]} onEscolher={() => {}} testId="atividade-centro-custo-travado" />
            ) : (
              <CampoEscolha
                rotulo={t("activities.centroDeCusto", "Centro de custo")}
                obrigatorio
                valor={String(centroId || "")}
                opcoes={opcoesCentro}
                onEscolher={(id) => onCentro({ id, nome: centros.find((c) => String(c.id) === id)?.nome || "" })}
                vazio={carregandoCentros ? t("common.carregando", "Carregando…") : t("activities.escolherOCentroDeCusto", "Escolher o centro de custo")}
                erro={erroCentro}
                testId="atividade-centro-custo"
                dica={t("activities.pesquisarCentroDeCusto", "Pesquisar centro de custo…")}
                textoVazio={t("activities.nenhumCentroDeCustoAtivo", "Nenhum centro de custo ativo")}
              />
            )}
            {notaDaMaquina ? <Nota testId="atividade-centro-da-maquina">{tn("activities.veioDaMaquinaDaParaTrocarNa", "Veio da máquina {{notaDaMaquina}}. Dá para trocar na lista.", { notaDaMaquina })}</Nota> : null}
          </>
        )}
      </div>
      {folha ? <FolhaDosPastos areas={areas} marcados={areaIds} onMarcados={onAreaIds} onFechar={() => setFolha(false)} /> : null}
    </Cartao>
  );
}

/**
 * A folha dos pastos (D-PROD-761: primeiro o setor, depois os pastos dele): o setor em botões, a pesquisa (sem ligar
 * para acento) e os pastos do setor com a caixa de marcar. Cada toque marca ou desmarca; trocar o setor não tira o que
 * já foi marcado; "Pronto" fecha. No iPhone (app), no celular, são as listas do sistema: a dos setores e, escolhido um,
 * a dos pastos dele, que marca vários (D-PROD-568).
 * @param {{ areas: any[], marcados: string[], onMarcados: (ids: string[]) => void, onFechar: () => void }} props
 */
function FolhaDosPastos({ areas, marcados, onMarcados, onFechar }) {
  const [busca, setBusca] = useState("");
  const [escolhido, setEscolhido] = useState("");
  const ativas = areas.filter((a) => a && a.ativo !== false);
  const setores = setoresDasAreas(ativas, t("activities.semSetor", "Sem setor"));
  const setor = setorEmUso(setores, escolhido);
  const termo = busca.trim();
  const doSetor = ativas
    .filter((a) => setor && setorDaArea(a) === setor)
    .sort((x, y) => String(x.nome || "").localeCompare(String(y.nome || ""), "pt-BR", { numeric: true }));
  const lista = doSetor.filter((a) => achaNaPesquisa(a.nome, termo));
  const marcado = (/** @type {any} */ a) => marcados.some((id) => String(id) === String(a.id));
  const noLimite = marcados.length >= PASTOS_POR_VEZ_MAX;
  const alternar = (/** @type {any} */ a) => {
    if (marcado(a)) onMarcados(marcados.filter((id) => String(id) !== String(a.id)));
    else if (!noLimite) onMarcados([...marcados, String(a.id)]);
  };
  const celular = useCelular();
  // A lista dos setores fechou com a escolha feita: a dos pastos abre em seguida, a folha não fecha.
  const escolheu = useRef(false);
  const setoresNoSistema = useListaDoSistema({
    aberta: celular && setores.length > 1 && !setor,
    titulo: t("activities.setor", "Setor"),
    opcoes: setores.map((s) => ({ id: s.id, rotulo: s.nome, detalhe: t("activities.quantosPastos", { one: "{{count}} pasto", other: "{{count}} pastos" }, { count: s.quantas }) })),
    aoEscolher: (id) => {
      escolheu.current = true;
      setEscolhido(id);
    },
    aoFechar: () => {
      if (!escolheu.current) onFechar();
    },
  });
  const idsDoSetor = new Set(doSetor.map((a) => String(a.id)));
  const pastosNoSistema = useListaDoSistema({
    aberta: celular && (setores.length <= 1 || Boolean(setor)),
    titulo: setores.length > 1 ? setores.find((s) => s.id === setor)?.nome : t("activities.pastos", "Pastos"),
    multipla: true,
    dica: t("activities.pesquisarPasto2", "Pesquisar pasto…"),
    vazio: t("activities.nenhumPasto", "Nenhum pasto"),
    opcoes: doSetor.map((a) => ({ id: String(a.id), rotulo: String(a.nome || "").toUpperCase(), detalhe: haDoPasto(a) !== null ? `${numeroBr(haDoPasto(a))} ha` : null, desativada: noLimite && !marcado(a) })),
    marcados: marcados.map(String).filter((id) => idsDoSetor.has(id)),
    rodape: noLimite ? t("activities.daParaEscolherAtePastosDeUma", "Dá para escolher até {{PASTOS_POR_VEZ_MAX}} pastos de uma vez.", { PASTOS_POR_VEZ_MAX }) : undefined,
    // O sistema só conhece os pastos deste setor: os marcados nos outros continuam.
    aoMarcar: (ids) => onMarcados([...marcados.map(String).filter((id) => !idsDoSetor.has(id)), ...ids].slice(0, PASTOS_POR_VEZ_MAX)),
    aoFechar: onFechar,
  });
  if (setoresNoSistema || pastosNoSistema) return null;
  return (
    <MobileSheet open onClose={onFechar} label={t("activities.pastos", "Pastos")} title={t("activities.pastos", "Pastos")}>
      <B1FolhaDeLista>
        {setores.length > 1 ? (
          <>
            <div className="b1l-secao">{t("activities.setor", "Setor")}</div>
            <div className="mk-mv__setores b1l-filtros" role="radiogroup" aria-label={t("activities.setor", "Setor")}>
              {setores.map((s) => (
                <button key={s.id} type="button" role="radio" aria-checked={s.id === setor} className={`mk-mv__setor${s.id === setor ? " is-on" : ""}`} onClick={() => setEscolhido(s.id)}>{s.nome}</button>
              ))}
            </div>
          </>
        ) : null}
        {setores.length > 1 && !setor ? (
          <Nota testId="atividade-pastos-escolha-setor">{t("activities.escolhaOSetorParaVerOsPastos", "Escolha o setor para ver os pastos.")}</Nota>
        ) : (
          <>
            <B1BuscaDaLista valor={busca} onMudar={setBusca} rotulo={t("activities.pasto2", "pasto")} />
            {noLimite ? <Nota testId="atividade-pastos-limite">{tn("activities.daParaEscolherAtePastosDeUma", "Dá para escolher até {{PASTOS_POR_VEZ_MAX}} pastos de uma vez.", { PASTOS_POR_VEZ_MAX })}</Nota> : null}
            <B1OpcoesDaLista rotulo={t("activities.pastos", "Pastos")} varias vazio={termo ? t("common.nenhumResultado", "Nenhum resultado") : t("activities.nenhumPasto", "Nenhum pasto")} testId="atividade-pastos-lista">
              {lista.map((a) => (
                <B1OpcaoDaLista
                  key={a.id}
                  caixa
                  rotulo={String(a.nome || "")}
                  detalhe={haDoPasto(a) !== null ? `${numeroBr(haDoPasto(a))} ha` : null}
                  marcada={marcado(a)}
                  desativada={noLimite && !marcado(a)}
                  onClick={() => alternar(a)}
                />
              ))}
            </B1OpcoesDaLista>
          </>
        )}
      </B1FolhaDeLista>
      <div className="mk-ati-sa__pronto">
        <button type="button" className="ds-botao ds-botao--principal" onClick={onFechar} data-testid="atividade-pastos-pronto">
          {tn("activities.pronto", "Pronto{{valor}}", { valor: marcados.length ? ` (${marcados.length})` : "" })}
        </button>
      </div>
    </MobileSheet>
  );
}
