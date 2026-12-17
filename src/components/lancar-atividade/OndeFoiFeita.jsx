import React, { useMemo, useState } from "react";
import "@/styles/atividades-sem-areas.css";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import { useListaDoSistema } from "@/lib/nativo/listaDoSistema";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { B1Linha, B1LinhaAcao, B1LinhaEscolha, B1LinhaValor, B1LinhasGrupo, textoDeLinha } from "@/components/cadastro/base1/B1Linhas";
import { B1BuscaDaLista, B1FolhaDeLista, B1OpcaoDaLista, B1OpcoesDaLista } from "@/components/cadastro/base1/B1Escolha";
import { LancLoteAdicionar } from "@/components/lotes/LancamentoLoteUi";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { numeroBr, q4 } from "@/components/lancar-atividade/regrasDaTela";

/** O servidor aceita de 2 a 20 pastos num lançamento em lote (D-PROD-560). */
export const PASTOS_POR_VEZ_MAX = 20;

/**
 * D-PROD-561 — o cartão "Onde foi feita" do "Lançar atividade" sem planejamento: o segmento "Com áreas | Sem áreas"
 * (trilho cinza, a opção escolhida branca). Com áreas: os pastos em pílulas com o tamanho, "+ Pasto" (a folha dos
 * pastos por setor, com pesquisa e escolha múltipla) e a nota "N pastos, X ha no total.". Sem áreas: o Centro de
 * custo (lista com pesquisa, obrigatório) e, quando veio da máquina, a nota que diz de qual.
 *
 * MODELO BASE1 DO CELULAR (D-PROD-593): no celular, "Com áreas | Sem áreas" é a linha de escolha do modelo (poucas
 * opções também são linha, nunca botões lado a lado), cada pasto escolhido é uma linha de leitura com o tamanho, a
 * escolha dos pastos é a linha de ação que abre a lista de marcar vários (no app do iPhone, a do sistema) e a folha da
 * página usa a pesquisa, o cartão e as linhas do modelo. No computador e no tablet, o desenho de sempre.
 */

// R17: os ícones vêm da biblioteca única.
const Search = ICONE_DA_ACAO.buscar.web;
const X = ICONE_DA_ACAO.fechar.web;

export const ONDE_COM_AREAS = "com_areas";
export const ONDE_SEM_AREAS = "sem_areas";

/** As duas opções de onde foi feita. */
const OPCOES_ONDE = Object.freeze([
  { id: ONDE_COM_AREAS, rotulo: "Com áreas" },
  { id: ONDE_SEM_AREAS, rotulo: "Sem áreas" },
]);

const SEM_SETOR = "__sem_setor__";

/** O tamanho do pasto (ha) ou null. @param {any} area */
export const haDoPasto = (area) => (Number(area?.tamanho_hectares) > 0 ? Number(area.tamanho_hectares) : null);

/** "1 pasto, 60 ha no total." / "3 pastos, 140 ha no total.". @param {any[]} areas */
export const notaDosPastos = (areas) => {
  const n = areas.length;
  const total = q4(areas.reduce((t, a) => t + (haDoPasto(a) ?? 0), 0));
  return `${n} ${n === 1 ? "pasto" : "pastos"}, ${numeroBr(total)} ha no total.`;
};

/**
 * @param {{ valor: string, onMudar: (v: string) => void, travado?: boolean }} props
 */
export function SegmentoOnde({ valor, onMudar, travado = false }) {
  const celular = useCelular();
  // No celular: a linha de escolha do modelo (o menu com as duas opções); travado, a linha só de leitura.
  if (celular) {
    if (travado) return <B1LinhaValor rotulo="Onde foi feita" valor={OPCOES_ONDE.find((o) => o.id === valor)?.rotulo ?? "—"} testId="atividade-onde" />;
    return <B1LinhaEscolha rotulo="Onde foi feita" valor={valor} opcoes={[...OPCOES_ONDE]} onEscolher={(v) => v !== valor && onMudar(v)} semPesquisa testId="atividade-onde" />;
  }
  return (
    <div className="mk-ati-sa__seg" role="radiogroup" aria-label="Onde foi feita" data-testid="atividade-onde">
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
  const celular = useCelular();
  const Corpo = celular ? React.Fragment : "div";
  return (
    <Cartao titulo="Onde foi feita" testId="atividade-onde-cartao">
      {travado && onde === ONDE_SEM_AREAS ? null : <SegmentoOnde valor={onde} onMudar={onOnde} travado={travado} />}
      <Corpo {...(celular ? {} : { className: "mk-ati-sa__seg-corpo" })}>
        {onde === ONDE_COM_AREAS && celular ? (
          // No celular: uma linha por pasto escolhido (nome e tamanho) e a linha que abre a lista de marcar vários.
          <>
            {escolhidas.length ? (
              <>
                {escolhidas.map((a) => (
                  <B1LinhaValor key={a.id} rotulo={textoDeLinha(String(a.nome || ""))} valor={haDoPasto(a) !== null ? `${numeroBr(haDoPasto(a))} ha` : "Sem tamanho"} testId="atividade-pasto-pilula" />
                ))}
                {!travado ? <B1LinhaAcao rotulo="Escolher os pastos" aoTocar={() => setFolha(true)} semIcone testId="atividade-add-pasto" /> : null}
              </>
            ) : (
              <B1Linha rotulo="Pastos" obrigatorio erro={erroPastos} valor="" vazio="Selecionar" seta="abrir" travado={travado} aoTocar={() => setFolha(true)} testId="atividade-add-pasto" />
            )}
            {escolhidas.length ? <Nota testId="atividade-pastos-nota">{notaDosPastos(escolhidas)}</Nota> : null}
            {avisoPastos ? <Nota alerta testId="atividade-pastos-aviso">{avisoPastos}</Nota> : null}
          </>
        ) : onde === ONDE_COM_AREAS ? (
          <>
            {escolhidas.length ? (
              <div className={`mk-ati-sa__pilulas${erroPastos ? " is-erro" : ""}`} data-testid="atividade-pastos">
                {escolhidas.map((a) => (
                  <span key={a.id} className="mk-ati-sa__pilula" data-testid="atividade-pasto-pilula">
                    {String(a.nome || "").toUpperCase()}
                    {haDoPasto(a) !== null ? <span className="mk-ati-sa__pilula-ha">{numeroBr(haDoPasto(a))} ha</span> : null}
                    {!travado ? (
                      <button type="button" className="mk-ati-sa__pilula-tirar" aria-label={`Tirar ${a.nome}`} onClick={() => onAreaIds(areaIds.filter((id) => String(id) !== String(a.id)))}>
                        <X size={12} aria-hidden />
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : (
              <div className={`mk-ati-sa__vazio${erroPastos ? " is-erro" : ""}`} data-testid="atividade-pastos-vazio">
                Escolha um ou mais pastos.
              </div>
            )}
            {!travado ? <LancLoteAdicionar onClick={() => setFolha(true)} testId="atividade-add-pasto">Pasto</LancLoteAdicionar> : null}
            {escolhidas.length ? <Nota testId="atividade-pastos-nota">{notaDosPastos(escolhidas)}</Nota> : null}
            {avisoPastos ? <Nota alerta testId="atividade-pastos-aviso">{avisoPastos}</Nota> : null}
          </>
        ) : (
          <>
            {travado ? (
              <CampoEscolha rotulo="Centro de custo" travado textoTravado={atual?.rotulo || String(centroNome || "—").toUpperCase()} valor={String(centroId || "")} opcoes={[]} onEscolher={() => {}} testId="atividade-centro-custo-travado" />
            ) : (
              <CampoEscolha
                rotulo="Centro de custo"
                obrigatorio
                valor={String(centroId || "")}
                opcoes={opcoesCentro}
                onEscolher={(id) => onCentro({ id, nome: centros.find((c) => String(c.id) === id)?.nome || "" })}
                vazio={carregandoCentros ? "Carregando…" : "Escolher o centro de custo"}
                erro={erroCentro}
                testId="atividade-centro-custo"
                dica="Pesquisar centro de custo…"
                textoVazio="Nenhum centro de custo ativo"
              />
            )}
            {notaDaMaquina ? <Nota testId="atividade-centro-da-maquina">Veio da máquina {notaDaMaquina}. Dá para trocar na lista.</Nota> : null}
          </>
        )}
      </Corpo>
      {folha ? <FolhaDosPastos areas={areas} marcados={areaIds} onMarcados={onAreaIds} onFechar={() => setFolha(false)} /> : null}
    </Cartao>
  );
}

/** "SETOR · 12 ha" (o detalhe da linha na lista do sistema; a pesquisa do sistema acha pelo setor). @param {any} a */
export const detalheDoPasto = (a) => {
  const setor = a?.setor_id ? String(a.setor_nome || "Setor").toUpperCase() : "Sem setor";
  return haDoPasto(a) !== null ? `${setor} · ${numeroBr(haDoPasto(a))} ha` : setor;
};

/**
 * A folha dos pastos: pesquisa, o setor em botões (Todos e cada setor) e os pastos com a caixa de marcar. Cada toque
 * marca ou desmarca; "Pronto" fecha. No iPhone (app), no celular, é a lista do sistema que marca vários, com o setor
 * e o tamanho no detalhe da linha (D-PROD-568).
 * @param {{ areas: any[], marcados: string[], onMarcados: (ids: string[]) => void, onFechar: () => void }} props
 */
function FolhaDosPastos({ areas, marcados, onMarcados, onFechar }) {
  const [busca, setBusca] = useState("");
  const [setor, setSetor] = useState("");
  const ativas = areas.filter((a) => a && a.ativo !== false);
  /** @type {{ id: string, nome: string }[]} */
  const setores = [];
  for (const a of ativas) {
    const id = a.setor_id ? String(a.setor_id) : SEM_SETOR;
    if (!setores.some((s) => s.id === id)) setores.push({ id, nome: id === SEM_SETOR ? "Sem setor" : String(a.setor_nome || "Setor").toUpperCase() });
  }
  setores.sort((x, y) => (x.id === SEM_SETOR ? 1 : y.id === SEM_SETOR ? -1 : x.nome.localeCompare(y.nome, "pt-BR", { numeric: true })));
  const termo = busca.trim().toLowerCase();
  const lista = ativas
    .filter((a) => !setor || (a.setor_id ? String(a.setor_id) : SEM_SETOR) === setor)
    .filter((a) => !termo || String(a.nome || "").toLowerCase().includes(termo))
    .sort((x, y) => String(x.nome || "").localeCompare(String(y.nome || ""), "pt-BR", { numeric: true }));
  const marcado = (/** @type {any} */ a) => marcados.some((id) => String(id) === String(a.id));
  const noLimite = marcados.length >= PASTOS_POR_VEZ_MAX;
  const alternar = (/** @type {any} */ a) => {
    if (marcado(a)) onMarcados(marcados.filter((id) => String(id) !== String(a.id)));
    else if (!noLimite) onMarcados([...marcados, String(a.id)]);
  };
  const celular = useCelular();
  const noSistema = useListaDoSistema({
    aberta: celular,
    titulo: "Pastos",
    multipla: true,
    dica: "Pesquisar pasto…",
    vazio: "Nenhum pasto",
    opcoes: [...ativas]
      .sort((x, y) => String(x.nome || "").localeCompare(String(y.nome || ""), "pt-BR", { numeric: true }))
      .map((a) => ({ id: String(a.id), rotulo: String(a.nome || "").toUpperCase(), detalhe: detalheDoPasto(a), desativada: noLimite && !marcado(a) })),
    marcados: marcados.map(String),
    rodape: noLimite ? `Dá para escolher até ${PASTOS_POR_VEZ_MAX} pastos de uma vez.` : undefined,
    aoMarcar: (ids) => onMarcados(ids.slice(0, PASTOS_POR_VEZ_MAX)),
    aoFechar: onFechar,
  });
  if (noSistema) return null;
  if (celular) {
    // No celular (site, Android): a folha com a pesquisa, o cartão e as linhas do modelo (a caixa de marcar à direita).
    return (
      <MobileSheet open onClose={onFechar} label="Pastos" title="Pastos">
        <B1FolhaDeLista>
          <B1BuscaDaLista valor={busca} onMudar={setBusca} rotulo="pasto" />
          {setores.length > 1 ? (
            <>
              <div className="b1l-secao">Setor</div>
              <div className="mk-mv__setores b1l-filtros" role="radiogroup" aria-label="Setor">
                <button type="button" role="radio" aria-checked={!setor} className={`mk-mv__setor${!setor ? " is-on" : ""}`} onClick={() => setSetor("")}>Todos</button>
                {setores.map((s) => (
                  <button key={s.id} type="button" role="radio" aria-checked={s.id === setor} className={`mk-mv__setor${s.id === setor ? " is-on" : ""}`} onClick={() => setSetor(s.id)}>{s.nome}</button>
                ))}
              </div>
            </>
          ) : null}
          {noLimite ? <Nota testId="atividade-pastos-limite">Dá para escolher até {PASTOS_POR_VEZ_MAX} pastos de uma vez.</Nota> : null}
          <B1OpcoesDaLista rotulo="Pastos" varias vazio={termo ? "Nenhum resultado" : "Nenhum pasto"} testId="atividade-pastos-lista">
            {lista.map((a) => (
              <B1OpcaoDaLista
                key={a.id}
                rotulo={String(a.nome || "").toUpperCase()}
                detalhe={haDoPasto(a) !== null ? `${numeroBr(haDoPasto(a))} ha` : null}
                marcada={marcado(a)}
                desativada={noLimite && !marcado(a)}
                caixa
                onClick={() => alternar(a)}
                testId="atividade-pasto-opcao"
              />
            ))}
          </B1OpcoesDaLista>
          <B1LinhasGrupo>
            <B1LinhaAcao rotulo={`Pronto${marcados.length ? ` (${marcados.length})` : ""}`} aoTocar={onFechar} semIcone testId="atividade-pastos-pronto" />
          </B1LinhasGrupo>
        </B1FolhaDeLista>
      </MobileSheet>
    );
  }
  return (
    <MobileSheet open onClose={onFechar} label="Pastos" title="Pastos">
      <div className="mk-mv__filtros">
        <div className="mk-mv__busca">
          <Search size={20} aria-hidden />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar pasto…" aria-label="Pesquisar pasto" />
          {busca ? <button type="button" aria-label="Limpar pesquisa" onClick={() => setBusca("")}><X size={18} /></button> : null}
        </div>
        {setores.length > 1 ? (
          <>
            <div className="mk-mv__setor-tit">Setor</div>
            <div className="mk-mv__setores" role="radiogroup" aria-label="Setor">
              <button type="button" role="radio" aria-checked={!setor} className={`mk-mv__setor${!setor ? " is-on" : ""}`} onClick={() => setSetor("")}>Todos</button>
              {setores.map((s) => (
                <button key={s.id} type="button" role="radio" aria-checked={s.id === setor} className={`mk-mv__setor${s.id === setor ? " is-on" : ""}`} onClick={() => setSetor(s.id)}>{s.nome}</button>
              ))}
            </div>
          </>
        ) : null}
      </div>
      {noLimite ? <Nota testId="atividade-pastos-limite">Dá para escolher até {PASTOS_POR_VEZ_MAX} pastos de uma vez.</Nota> : null}
      <div className="mk-mv__pastos" data-no-sheet-drag role="listbox" aria-multiselectable="true" aria-label="Pastos" data-testid="atividade-pastos-lista">
        {!lista.length ? <div className="mk-mv__pastos-vazio">{termo ? "Nada encontrado" : "Nenhum pasto"}</div> : null}
        {lista.map((a) => (
          <button key={a.id} type="button" role="option" aria-selected={marcado(a)} aria-disabled={noLimite && !marcado(a) ? true : undefined} className={`mk-mv__pasto${marcado(a) ? " is-on" : ""}`} onClick={() => alternar(a)} data-testid="atividade-pasto-opcao">
            <span className="mk-ati-sa__caixa" aria-hidden />
            <span className="mk-ati__opcao">
              <span className="mk-mv__pasto-nome">{String(a.nome || "").toUpperCase()}</span>
              {haDoPasto(a) !== null ? <span className="mk-ati__opcao-det">{numeroBr(haDoPasto(a))} ha</span> : null}
            </span>
          </button>
        ))}
      </div>
      <div className="mk-ati-sa__pronto">
        <button type="button" className="ds-botao ds-botao--principal" onClick={onFechar} data-testid="atividade-pastos-pronto">
          Pronto{marcados.length ? ` (${marcados.length})` : ""}
        </button>
      </div>
    </MobileSheet>
  );
}
