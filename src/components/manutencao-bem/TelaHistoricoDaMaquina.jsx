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
  const titulo = nome || String(bem?.nome || "Máquina").toUpperCase();

  /** As linhas da lista: as 10 primeiras e "Ver todos" (`chave` lembra quais listas estão abertas). @param {string} chave @param {any[]} lista */
  const visiveis = (chave, lista) => (abertas.has(chave) ? lista : lista.slice(0, LINHAS_POR_LISTA));
  /** @param {string} chave @param {any[]} lista */
  const verTodos = (chave, lista) =>
    lista.length > LINHAS_POR_LISTA && !abertas.has(chave) ? (
      <button type="button" className="mk-atp__link" onClick={() => setAbertas((s) => new Set([...s, chave]))} data-testid={`historico-${chave}-todos`}>
        Ver todos ({lista.length})
      </button>
    ) : null;

  let corpo;
  if (consulta.isLoading) corpo = <Nota>Lendo o histórico…</Nota>;
  else if (consulta.isError) corpo = <Nota alerta>{getApiErrorMessage(consulta.error, "Não foi possível ler o histórico da máquina.")}</Nota>;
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
    const custoUnitario = temValor(resumo?.custo_unitario) ? `${reais(resumo.custo_unitario)}${unidade ? ` por ${unidade}` : ""}` : null;
    const litrosPorUnidade = numeroDoTexto(comb.litros_por_unidade);
    corpo = (
      <>
        <ResumoDoServico testId="historico-resumo">
          <Dado rotulo={medidor ? `${medidor.cartao} atual` : "Medidor"}>
            {!medidor ? "Sem medidor no cadastro" : leituraAtual ? `${comUnidade(leituraAtual.leitura, unidade)}${leituraAtual.data ? ` em ${diaBr(String(leituraAtual.data).slice(0, 10))}` : ""}` : "Sem leitura"}
          </Dado>
          {medidor ? <Dado rotulo={medidor.uso}>{comUnidade(resumo?.uso, unidade)}</Dado> : null}
          <Dado rotulo="Combustível">
            {`${numeroBr(Math.round((numeroDoTexto(comb.litros) || 0) * 10) / 10)} L`}
            {litrosPorUnidade !== null && unidade ? ` · ${numeroBr(Math.round(litrosPorUnidade * 100) / 100)} L/${unidade}` : ""}
          </Dado>
          <Dado rotulo="Manutenções">
            {`${manut.registros ?? 0}`}
            {numeroDoTexto(manut.horas_parada) ? ` · ${numeroBr(numeroDoTexto(manut.horas_parada))} h parada` : ""}
          </Dado>
          <Dado rotulo="Paradas no diário">{String(resumo?.paradas?.registros ?? 0)}</Dado>
        </ResumoDoServico>
        {custoTotal !== null ? (
          <ResumoDoServico testId="historico-custos">
            {custoCombustivel !== null ? <Dado rotulo="Custo do combustível">{custoCombustivel}</Dado> : null}
            {custoManutencao !== null ? <Dado rotulo="Custo das manutenções">{custoManutencao}</Dado> : null}
            {custoDepreciacao !== null ? <Dado rotulo={`Depreciação (${resumo?.depreciacao?.meses ?? 0} meses)`}>{custoDepreciacao}</Dado> : null}
            <Dado rotulo="Custo total">{custoTotal}</Dado>
            {custoUnitario !== null ? <Dado rotulo={unidade ? `Custo por ${unidade}` : "Custo por unidade"}>{custoUnitario}</Dado> : null}
          </ResumoDoServico>
        ) : null}

        <TituloDaSecao>Serviços</TituloDaSecao>
        {servicos.length ? (
          <div className="mk-atp__lista" data-testid="historico-servicos">
            {visiveis("servicos", servicos).map((s) => (
              <LinhaDaLista
                key={s.id}
                titulo={String(s.tipo_atividade_nome || "Serviço").toUpperCase()}
                pilula={s.ativo === false ? <Pilula tom="neutro">{s.servico_concluido_em ? "Concluído" : "Saiu"}</Pilula> : <Pilula tom="ok">No serviço</Pilula>}
                texto={[s.area_nome ? String(s.area_nome).toUpperCase() : "Sem áreas", s.operador_nome ? String(s.operador_nome).toUpperCase() : "", `entrou ${diaDoIso(s.entrou_em)}`, s.saiu_em ? `saiu ${diaDoIso(s.saiu_em)}` : ""]
                  .filter(Boolean)
                  .join(" · ")}
                testId="historico-servico"
              />
            ))}
          </div>
        ) : (
          <TextoVazio>Nenhum serviço no período.</TextoVazio>
        )}
        {verTodos("servicos", servicos)}

        <TituloDaSecao>Diário</TituloDaSecao>
        {diario.length ? (
          <div className="mk-atp__lista" data-testid="historico-diario">
            {visiveis("diario", diario).map((d) => {
              const { texto, valor } = linhaDoDiario(d, op, medidor || textosDoMedidor(null));
              const tipo = tipoDoRegistro(d);
              return (
                <LinhaDaLista
                  key={d.id}
                  titulo={`${diaBr(d.data)} · ${TITULO_DO_REGISTRO[/** @type {keyof typeof TITULO_DO_REGISTRO} */ (tipo)] || "Dia da máquina"}`}
                  texto={texto || "—"}
                  valor={valor}
                  testId="historico-dia"
                />
              );
            })}
          </div>
        ) : (
          <TextoVazio>Nada no diário no período.</TextoVazio>
        )}
        {verTodos("diario", diario)}

        <TituloDaSecao>Abastecimentos</TituloDaSecao>
        {abastecimentos.length ? (
          <div className="mk-atp__lista" data-testid="historico-abastecimentos">
            {visiveis("abastecimentos", abastecimentos).map((a) => (
              <LinhaDaLista
                key={a.id}
                titulo={`${diaBr(a.data)} · ${String(a.produto_nome || "Combustível").toUpperCase()}`}
                texto={[numeroDoTexto(a.leitura) !== null ? `Leitura ${comUnidade(a.leitura, unidade)}` : "", temValor(a.custo) ? reais(a.custo) : ""].filter(Boolean).join(" · ") || null}
                valor={`${numeroBr(numeroDoTexto(a.quantidade))} ${String(a.unidade || "L")}`}
                testId="historico-abastecimento"
              />
            ))}
          </div>
        ) : (
          <TextoVazio>Nenhum abastecimento no período.</TextoVazio>
        )}
        {verTodos("abastecimentos", abastecimentos)}

        <TituloDaSecao>Manutenções</TituloDaSecao>
        {manutencoes.length ? (
          <div className="mk-atp__lista" data-testid="historico-manutencoes">
            {visiveis("manutencoes", manutencoes).map((m) => (
              <LinhaDaLista
                key={m.id}
                titulo={`${diaBr(m.data)} · ${rotuloDoTipo(m.tipo)}`}
                pilula={<Pilula tom={m.situacao === "CONCLUIDA" ? "ok" : "atencao"}>{rotuloDaSituacao(m.situacao)}</Pilula>}
                texto={[
                  String(m.descricao || ""),
                  m.itens?.length ? `${m.itens.length} peça${m.itens.length === 1 ? "" : "s"}` : "",
                  numeroDoTexto(m.horas_parada) ? `${numeroBr(numeroDoTexto(m.horas_parada))} h parada` : "",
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
          <TextoVazio>Nenhuma manutenção no período.</TextoVazio>
        )}
        {verTodos("manutencoes", manutencoes)}

        {lancamentos.length ? (
          <>
            <TituloDaSecao>Lançamentos de atividade</TituloDaSecao>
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
    <CascaDetalhe titulo={titulo} sub={sub || "Histórico da máquina"} onVoltar={onVoltar} chaveTela={`historico-${bemId}`} anim="empurrar" data-testid="tela-historico-maquina">
      <div className="mk-atp">
        <Cartao>
          <CampoEscolha rotulo="Período" valor={periodo} opcoes={[...PERIODOS]} onEscolher={setPeriodo} testId="historico-periodo" semPesquisa />
        </Cartao>
        {corpo}
      </div>
    </CascaDetalhe>
  );
}
