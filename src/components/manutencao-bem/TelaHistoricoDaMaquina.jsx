import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { Dado } from "@/components/lancar-atividade/TelasDosItens";
import { diaBr, numeroBr, textosDoMedidor } from "@/components/lancar-atividade/regrasDaTela";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { ResumoDoServico, TextoVazio } from "@/components/lancar-atividade/maquinas-servico/pecas";
import { TITULO_DO_REGISTRO, tipoDoRegistro } from "@/components/lancar-atividade/maquinas-servico/regrasDoServico";
import { linhaDoDiario } from "@/components/lancar-atividade/maquinas-servico/TelaLancamentosDaMaquina";
import { LinhaDaLista, Pilula, TituloDaSecao } from "./pecasDaManutencao";
import { useHistoricoDaMaquina } from "./useManutencaoDoBem";
import { PERIODOS, comUnidade, medidorDoBem, datasDoPeriodo, numeroDoTexto, reais, rotuloDaSituacao, rotuloDoTipo, temValor } from "./regrasDaManutencao";
import { t, tn } from "@/lib/i18n";

/** Quantas linhas cada lista mostra antes do "Ver todos". */
const LINHAS_POR_LISTA = 10;

/** As opções do serviço sem cadastro à mão (o histórico vem com os nomes gravados). */
const OP_VAZIA = Object.freeze({ maquinas: [], implementos: [], pessoas: [] });

/** "05/06/2027" de um ISO com hora. @param {unknown} iso */
const diaDoIso = (iso) => diaBr(String(iso || "").slice(0, 10));

/**
 * D-PROD-643 — o HISTÓRICO DA MÁQUINA (só leitura): o filtro de período, o resumo (a leitura atual, o uso na unidade do
 * medidor do cadastro, o combustível e os litros por unidade, as manutenções e as paradas e, para quem vê custos, o
 * combustível, a manutenção, a depreciação, o custo e o custo por unidade) e as listas: os serviços (com os que a
 * máquina saiu), o diário, os abastecimentos, as manutenções e os lançamentos de atividade.
 *
 * Os valores em R$ só aparecem quando o servidor manda (ele tira de quem não tem "ver custos").
 *
 * @param {{ bemId: string, nome?: string, fazenda: string, hoje: string, sub?: string, onVoltar: () => void, op?: import("@/components/lancar-atividade/maquinas-servico/regrasDoServico").OpcoesDoServico }} props
 */
export default function TelaHistoricoDaMaquina({ bemId, nome = "", fazenda, hoje, sub = "", onVoltar, op = OP_VAZIA }) {
  const [periodo, setPeriodo] = useState("90");
  const [abertas, setAbertas] = useState(/** @type {Set<string>} */ (new Set()));
  const consulta = useHistoricoDaMaquina(fazenda, bemId, datasDoPeriodo(periodo, hoje));
  const dados = /** @type {any} */ (consulta.data ?? null);
  const bem = dados?.bem ?? null;
  const resumo = dados?.resumo ?? null;
  const medidor = medidorDoBem(bem);
  const unidade = resumo?.unidade || bem?.medidor_unidade || medidor?.unidade || "";
  const titulo = nome || String(bem?.nome || t("machinery.maquina", "Máquina")).toUpperCase();

  /** As linhas da lista: as 10 primeiras e "Ver todos" (`chave` lembra quais listas estão abertas). @param {string} chave @param {any[]} lista */
  const visiveis = (chave, lista) => (abertas.has(chave) ? lista : lista.slice(0, LINHAS_POR_LISTA));
  /** @param {string} chave @param {any[]} lista */
  const verTodos = (chave, lista) =>
    lista.length > LINHAS_POR_LISTA && !abertas.has(chave) ? (
      <button type="button" className="mk-atp__link" onClick={() => setAbertas((s) => new Set([...s, chave]))} data-testid={`historico-${chave}-todos`}>
        {tn("machinery.verTodos", "Ver todos ({{nLista}})", { nLista: lista.length })}
      </button>
    ) : null;

  let corpo;
  if (consulta.isLoading) corpo = <Nota>{t("machinery.lendoOHistorico", "Lendo o histórico…")}</Nota>;
  else if (consulta.isError) corpo = <Nota alerta>{getApiErrorMessage(consulta.error, t("machinery.naoFoiPossivelLerOHistoricoDa", "Não foi possível ler o histórico da máquina."))}</Nota>;
  else if (dados) {
    const servicos = /** @type {any[]} */ (dados.servicos ?? []);
    const diario = /** @type {any[]} */ (dados.diario ?? []);
    const abastecimentos = /** @type {any[]} */ (dados.abastecimentos ?? []);
    const manutencoes = /** @type {any[]} */ (dados.manutencoes ?? []);
    const lancamentos = /** @type {any[]} */ (dados.lancamentos ?? []);
    const comb = resumo?.combustivel ?? {};
    const manut = resumo?.manutencao ?? {};
    const leituraAtual = bem?.leitura_atual ?? null;
    const custoCombustivel = temValor(comb.custo) ? reais(comb.custo) : null;
    const custoManutencao = temValor(manut.custo) ? reais(manut.custo) : null;
    const custoDepreciacao = temValor(resumo?.depreciacao?.custo) ? reais(resumo.depreciacao.custo) : null;
    const custoTotal = temValor(resumo?.custo) ? reais(resumo.custo) : null;
    const custoUnitario = temValor(resumo?.custo_unitario) ? (unidade ? t("inventory.custoPorUnidade", "{{custo}} por {{unidade}}", { custo: reais(resumo.custo_unitario), unidade: unidade }) : reais(resumo.custo_unitario)) : null;
    const litrosPorUnidade = numeroDoTexto(comb.litros_por_unidade);
    corpo = (
      <>
        <ResumoDoServico testId="historico-resumo">
          <Dado rotulo={medidor ? t("machinery.atual", "{{cartao}} atual", { cartao: medidor.cartao }) : t("machinery.medidor", "Medidor")}>
            {!medidor ? t("machinery.semMedidorNoCadastro", "Sem medidor no cadastro") : leituraAtual ? (leituraAtual.data ? t("machinery.leituraEmData", "{{leitura}} em {{data}}", { leitura: comUnidade(leituraAtual.leitura, unidade), data: diaBr(String(leituraAtual.data).slice(0, 10)) }) : comUnidade(leituraAtual.leitura, unidade)) : t("machinery.semLeitura", "Sem leitura")}
          </Dado>
          {medidor ? <Dado rotulo={medidor.uso}>{comUnidade(resumo?.uso, unidade)}</Dado> : null}
          <Dado rotulo={t("machinery.combustivel", "Combustível")}>
            {`${numeroBr(Math.round((numeroDoTexto(comb.litros) || 0) * 10) / 10)} L`}
            {litrosPorUnidade !== null && unidade ? ` · ${numeroBr(Math.round(litrosPorUnidade * 100) / 100)} L/${unidade}` : ""}
          </Dado>
          <Dado rotulo={t("machinery.manutencoes", "Manutenções")}>
            {`${manut.registros ?? 0}`}
            {numeroDoTexto(manut.horas_parada) ? t("machinery.hParada", " · {{horas_parada}} h parada", { horas_parada: numeroBr(numeroDoTexto(manut.horas_parada)) }) : ""}
          </Dado>
          <Dado rotulo={t("machinery.paradasNoDiario", "Paradas no diário")}>{String(resumo?.paradas?.registros ?? 0)}</Dado>
        </ResumoDoServico>
        {custoTotal !== null ? (
          <ResumoDoServico testId="historico-custos">
            {custoCombustivel !== null ? <Dado rotulo={t("machinery.custoDoCombustivel", "Custo do combustível")}>{custoCombustivel}</Dado> : null}
            {custoManutencao !== null ? <Dado rotulo={t("machinery.custoDasManutencoes", "Custo das manutenções")}>{custoManutencao}</Dado> : null}
            {custoDepreciacao !== null ? <Dado rotulo={t("machinery.depreciacaoMeses", "Depreciação ({{meses}} meses)", { meses: resumo?.depreciacao?.meses ?? 0 })}>{custoDepreciacao}</Dado> : null}
            <Dado rotulo={t("machinery.custoTotal", "Custo total")}>{custoTotal}</Dado>
            {custoUnitario !== null ? <Dado rotulo={unidade ? t("machinery.custoPor", "Custo por {{unidade}}", { unidade }) : t("machinery.custoPorUnidade", "Custo por unidade")}>{custoUnitario}</Dado> : null}
          </ResumoDoServico>
        ) : null}

        <TituloDaSecao>{t("machinery.servicos", "Serviços")}</TituloDaSecao>
        {servicos.length ? (
          <div className="mk-atp__lista" data-testid="historico-servicos">
            {visiveis("servicos", servicos).map((s) => (
              <LinhaDaLista
                key={s.id}
                titulo={String(s.tipo_atividade_nome || t("activities.servico", "Serviço")).toUpperCase()}
                pilula={s.ativo === false ? <Pilula tom="neutro">{s.servico_concluido_em ? t("common.concluido", "Concluído") : t("machinery.saiu", "Saiu")}</Pilula> : <Pilula tom="ok">{t("machinery.noServico", "No serviço")}</Pilula>}
                texto={[s.area_nome ? String(s.area_nome).toUpperCase() : t("activities.semAreas", "Sem áreas"), s.operador_nome ? String(s.operador_nome).toUpperCase() : "", t("machinery.entrou", "entrou {{dia}}", { dia: diaDoIso(s.entrou_em) }), s.saiu_em ? t("machinery.saiu2", "saiu {{dia}}", { dia: diaDoIso(s.saiu_em) }) : ""]
                  .filter(Boolean)
                  .join(" · ")}
                testId="historico-servico"
              />
            ))}
          </div>
        ) : (
          <TextoVazio>{t("machinery.nenhumServicoNoPeriodo", "Nenhum serviço no período.")}</TextoVazio>
        )}
        {verTodos("servicos", servicos)}

        <TituloDaSecao>{t("machinery.diario", "Diário")}</TituloDaSecao>
        {diario.length ? (
          <div className="mk-atp__lista" data-testid="historico-diario">
            {visiveis("diario", diario).map((d) => {
              const { texto, valor } = linhaDoDiario(d, op, medidor || textosDoMedidor(null));
              const tipo = tipoDoRegistro(d);
              return (
                <LinhaDaLista
                  key={d.id}
                  titulo={`${diaBr(d.data)} · ${TITULO_DO_REGISTRO[/** @type {keyof typeof TITULO_DO_REGISTRO} */ (tipo)] || t("machinery.diaDaMaquina", "Dia da máquina")}`}
                  texto={texto || "—"}
                  valor={valor}
                  testId="historico-dia"
                />
              );
            })}
          </div>
        ) : (
          <TextoVazio>{t("machinery.nadaNoDiarioNoPeriodo", "Nada no diário no período.")}</TextoVazio>
        )}
        {verTodos("diario", diario)}

        <TituloDaSecao>{t("machinery.abastecimentos", "Abastecimentos")}</TituloDaSecao>
        {abastecimentos.length ? (
          <div className="mk-atp__lista" data-testid="historico-abastecimentos">
            {visiveis("abastecimentos", abastecimentos).map((a) => (
              <LinhaDaLista
                key={a.id}
                titulo={`${diaBr(a.data)} · ${String(a.produto_nome || t("machinery.combustivel", "Combustível")).toUpperCase()}`}
                texto={[numeroDoTexto(a.leitura) !== null ? t("machinery.leitura2", "Leitura {{leitura}}", { leitura: comUnidade(a.leitura, unidade) }) : "", temValor(a.custo) ? reais(a.custo) : ""].filter(Boolean).join(" · ") || null}
                valor={`${numeroBr(numeroDoTexto(a.quantidade))} ${String(a.unidade || "L")}`}
                testId="historico-abastecimento"
              />
            ))}
          </div>
        ) : (
          <TextoVazio>{t("machinery.nenhumAbastecimentoNoPeriodo", "Nenhum abastecimento no período.")}</TextoVazio>
        )}
        {verTodos("abastecimentos", abastecimentos)}

        <TituloDaSecao>{t("machinery.manutencoes", "Manutenções")}</TituloDaSecao>
        {manutencoes.length ? (
          <div className="mk-atp__lista" data-testid="historico-manutencoes">
            {visiveis("manutencoes", manutencoes).map((m) => (
              <LinhaDaLista
                key={m.id}
                titulo={`${diaBr(m.data)} · ${rotuloDoTipo(m.tipo)}`}
                pilula={<Pilula tom={m.situacao === "CONCLUIDA" ? "ok" : "atencao"}>{rotuloDaSituacao(m.situacao)}</Pilula>}
                texto={[
                  String(m.descricao || ""),
                  m.itens?.length ? t("machinery.pecas2", { one: "{{count}} peça", other: "{{count}} peças" }, { count: m.itens.length }) : "",
                  numeroDoTexto(m.horas_parada) ? t("machinery.hParada2", "{{horas}} h parada", { horas: numeroBr(numeroDoTexto(m.horas_parada)) }) : "",
                  m.oficina_nome ? String(m.oficina_nome).toUpperCase() : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
                valor={temValor(m.custo) ? reais(m.custo) : null}
                testId="historico-manutencao"
              />
            ))}
          </div>
        ) : (
          <TextoVazio>{t("machinery.nenhumaManutencaoNoPeriodo", "Nenhuma manutenção no período.")}</TextoVazio>
        )}
        {verTodos("manutencoes", manutencoes)}

        {lancamentos.length ? (
          <>
            <TituloDaSecao>{t("machinery.lancamentosDeAtividade", "Lançamentos de atividade")}</TituloDaSecao>
            <div className="mk-atp__lista" data-testid="historico-lancamentos">
              {visiveis("lancamentos", lancamentos).map((l) => (
                <LinhaDaLista
                  key={l.id}
                  titulo={`${diaBr(l.data)} · ${String(l.tipo_atividade_nome || "Atividade").toUpperCase()}`}
                  texto={[l.area_nome ? String(l.area_nome).toUpperCase() : "", l.operador_nome ? String(l.operador_nome).toUpperCase() : ""].filter(Boolean).join(" · ") || null}
                  valor={numeroDoTexto(l.uso) !== null ? comUnidade(l.uso, unidade) : null}
                  testId="historico-lancamento"
                />
              ))}
            </div>
            {verTodos("lancamentos", lancamentos)}
          </>
        ) : null}
      </>
    );
  }

  return (
    <CascaDetalhe titulo={titulo} sub={sub || t("machinery.historicoDaMaquina", "Histórico da máquina")} onVoltar={onVoltar} chaveTela={`historico-${bemId}`} anim="empurrar" data-testid="tela-historico-maquina">
      <div className="mk-atp">
        <Cartao>
          <CampoEscolha rotulo={t("machinery.periodo", "Período")} valor={periodo} opcoes={[...PERIODOS]} onEscolher={setPeriodo} testId="historico-periodo" semPesquisa />
        </Cartao>
        {corpo}
      </div>
    </CascaDetalhe>
  );
}
