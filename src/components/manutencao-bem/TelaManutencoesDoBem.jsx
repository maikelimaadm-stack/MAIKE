import React from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { RodapeBotoes } from "@/components/mapa/detalhes-lote/blocos";
import { Nota } from "@/components/lotes/LancLotePadrao";
import { BotaoDeTexto, Dado } from "@/components/lancar-atividade/TelasDosItens";
import { diaBr, numeroBr } from "@/components/lancar-atividade/regrasDaTela";
import { ResumoDoServico, TextoVazio } from "@/components/lancar-atividade/maquinas-servico/pecas";
import { LinhaDaLista, Pilula, TituloDaSecao } from "./pecasDaManutencao";
import { comUnidade, fraseDoPlano, medidorDoBem, numeroDoTexto, planosEmOrdem, reais, rotuloDaSituacao, rotuloDoTipo, situacaoDoPlano, temValor } from "./regrasDaManutencao";
import { t } from "@/lib/i18n";

/**
 * @typedef {{ ver: boolean, criar: boolean, editar: boolean, excluir: boolean }} PermissoesDaManutencao
 */

/**
 * D-PROD-644 — as MANUTENÇÕES DO BEM: os planos de preventiva (com a situação: vencido, próximo, em dia; "Novo plano")
 * e as manutenções em vigor (data, tipo, aberta ou concluída, o que foi feito, as peças e, para quem vê custos, o
 * custo). Cada linha abre o detalhe (a manutenção) ou o plano. O rodapé "Lançar manutenção" (com permissão de criar).
 *
 * @param {{ bem: { id: string, nome?: string, medidor_tipo?: string|null, medidor_unidade?: string|null }, manutencoes: any[], planos: any[], carregando: boolean,
 *   erroDeLeitura: string|null, permissoes: PermissoesDaManutencao, sub?: string, onVoltar: () => void, onLancar: () => void, onAbrir: (registro: any) => void,
 *   onNovoPlano: () => void, onAbrirPlano: (plano: any) => void, onHistorico?: (() => void) | null }} props
 */
export default function TelaManutencoesDoBem({ bem, manutencoes, planos, carregando, erroDeLeitura, permissoes, sub = "", onVoltar, onLancar, onAbrir, onNovoPlano, onAbrirPlano, onHistorico = null }) {
  const unidade = medidorDoBem(bem)?.unidade || bem?.medidor_unidade || "";
  const lista = planosEmOrdem(planos);
  const abertas = manutencoes.filter((m) => m.situacao === "ABERTA").length;

  let corpo;
  if (carregando) corpo = <Nota>{t("machinery.lendoAsManutencoes", "Lendo as manutenções…")}</Nota>;
  else if (erroDeLeitura) corpo = <Nota alerta>{erroDeLeitura}</Nota>;
  else {
    corpo = (
      <>
        {abertas ? (
          <div className="mk-atp__situacao" data-testid="manutencao-aberta-aviso">
            <span className="mk-atp__pilula">{t("machinery.emManutencao", "Em manutenção")}</span>
            <span>{abertas === 1 ? t("machinery.n1ManutencaoAberta", "1 manutenção aberta") : t("machinery.manutencoesAbertas", "{{abertas}} manutenções abertas", { abertas })}</span>
          </div>
        ) : null}
        <TituloDaSecao botao={permissoes.criar ? { rotulo: t("machinery.novoPlano", "Novo plano"), onClick: onNovoPlano, testId: "plano-novo" } : null}>{t("machinery.planosDePreventiva", "Planos de preventiva")}</TituloDaSecao>
        {lista.length ? (
          <div className="mk-atp__lista" data-testid="planos-lista">
            {lista.map((p) => {
              const sit = situacaoDoPlano(p.situacao);
              return (
                <LinhaDaLista
                  key={p.id}
                  titulo={String(p.nome || t("machinery.plano", "Plano")).toUpperCase()}
                  pilula={<Pilula tom={sit.tom} testId="plano-situacao">{sit.rotulo}</Pilula>}
                  texto={fraseDoPlano(p, unidade)}
                  alerta={p.situacao === "VENCIDO"}
                  onClick={permissoes.editar || permissoes.excluir ? () => onAbrirPlano(p) : null}
                  testId="plano-linha"
                />
              );
            })}
          </div>
        ) : (
          <TextoVazio>{t("machinery.nenhumPlanoDePreventivaParaEsteBem", "Nenhum plano de preventiva para este bem.")}</TextoVazio>
        )}

        <TituloDaSecao>{t("machinery.manutencoes", "Manutenções")}</TituloDaSecao>
        {manutencoes.length ? (
          <div className="mk-atp__lista" data-testid="manutencoes-lista">
            {manutencoes.map((m) => (
              <LinhaDaLista
                key={m.id}
                titulo={`${diaBr(m.data)} · ${rotuloDoTipo(m.tipo)}`}
                pilula={<Pilula tom={m.situacao === "CONCLUIDA" && !m._aguardando ? "ok" : "atencao"}>{m._aguardando ? t("machinery.aguardandoEnvio", "Aguardando envio") : rotuloDaSituacao(m.situacao)}</Pilula>}
                texto={[String(m.descricao || ""), m.itens?.length ? t("machinery.pecas2", { one: "{{count}} peça", other: "{{count}} peças" }, { count: m.itens.length }) : ""].filter(Boolean).join(" · ")}
                valor={temValor(m.custo_total) ? reais(m.custo_total) : null}
                onClick={() => onAbrir(m)}
                testId="manutencao-linha"
              />
            ))}
          </div>
        ) : (
          <TextoVazio>{t("machinery.nenhumaManutencaoLancadaParaEsteBem", "Nenhuma manutenção lançada para este bem.")}</TextoVazio>
        )}
        {onHistorico ? (
          <button type="button" className="mk-atp__link" onClick={onHistorico} data-testid="manutencao-ver-historico">
            {t("machinery.verOHistoricoDaMaquina", "Ver o histórico da máquina")}
          </button>
        ) : null}
        {unidade ? null : <Nota>{t("machinery.esteBemNaoTemMedidorNoCadastro", "Este bem não tem medidor no cadastro: a manutenção vai sem leitura e o plano é só por dias.")}</Nota>}
      </>
    );
  }

  return (
    <CascaDetalhe
      titulo={t("machinery.manutencoes", "Manutenções")}
      sub={sub || String(bem?.nome || "").toUpperCase()}
      onVoltar={onVoltar}
      chaveTela={`manutencoes-${bem?.id}`}
      anim="empurrar"
      rodape={permissoes.criar ? <RodapeBotoes itens={[{ chave: "lancar-manutencao", rotulo: t("machinery.lancarManutencao", "Lançar manutenção"), tom: "verde", onClick: onLancar }]} /> : null}
      data-testid="tela-manutencoes-bem"
    >
      <div className="mk-atp">{corpo}</div>
    </CascaDetalhe>
  );
}

/**
 * O DETALHE de uma manutenção (só leitura): data, tipo, situação, o que foi feito, a leitura, a oficina, o plano, as
 * horas paradas e, para quem vê custos, os valores; as peças (produto, de onde saiu, quantidade). No rodapé, "Concluir"
 * (aberta, com permissão de editar) e "Corrigir"; embaixo, "Excluir a manutenção" (com permissão de excluir).
 *
 * @param {{ registro: any, bem: { medidor_tipo?: string|null, medidor_unidade?: string|null }, permissoes: PermissoesDaManutencao, sub?: string, excluindo: boolean,
 *   onVoltar: () => void, onCorrigir: () => void, onConcluir: () => void, onExcluir: () => void }} props
 */
export function TelaManutencaoDoBem({ registro: m, bem, permissoes, sub = "", excluindo, onVoltar, onCorrigir, onConcluir, onExcluir }) {
  const unidade = m.medidor_unidade || medidorDoBem(bem)?.unidade || "";
  /** @type {import("@/components/mapa/detalhes-lote/blocos").BotaoRodape[]} */
  const botoes = [];
  // D-PROD-691: a que espera envio só se exclui; para mudar, exclui e lança de novo.
  const podeMudar = permissoes.editar && !m._aguardando;
  if (podeMudar && m.situacao === "ABERTA") botoes.push({ chave: "concluir", rotulo: t("common.concluir", "Concluir"), tom: "verde", desabilitado: excluindo, onClick: onConcluir });
  if (podeMudar) botoes.push({ chave: "corrigir", rotulo: t("machinery.corrigir2", "Corrigir"), tom: m.situacao === "ABERTA" ? "branco" : "verde", desabilitado: excluindo, onClick: onCorrigir });
  const itens = /** @type {any[]} */ (m.itens || []);
  return (
    <CascaDetalhe
      titulo={t("machinery.manutencao", "Manutenção {{tipo}}", { tipo: rotuloDoTipo(m.tipo).toLowerCase() })}
      sub={sub}
      onVoltar={onVoltar}
      chaveTela={`manutencao-detalhe-${m.id}`}
      anim="empurrar"
      rodape={botoes.length ? <RodapeBotoes itens={botoes} /> : null}
      data-testid="tela-manutencao-detalhe"
    >
      <div className="mk-atp">
        <ResumoDoServico testId="manutencao-detalhe-dados">
          <Dado rotulo={t("machinery.data", "Data")}>{diaBr(m.data)}</Dado>
          <Dado rotulo={t("common.situacao", "Situação")}>{m.situacao === "CONCLUIDA" ? t("machinery.concluidaEm", "Concluída em {{data_conclusao}}", { data_conclusao: diaBr(m.data_conclusao) }) : t("machinery.aberta", "Aberta")}</Dado>
          <Dado rotulo={t("machinery.oQueFoiFeito", "O que foi feito")}>{String(m.descricao || "—")}</Dado>
          {numeroDoTexto(m.leitura) !== null ? <Dado rotulo={t("machinery.leitura", "Leitura")}>{comUnidade(m.leitura, unidade)}</Dado> : null}
          {m.plano_nome ? <Dado rotulo={t("machinery.planoQueCumpre", "Plano que cumpre")}>{String(m.plano_nome).toUpperCase()}</Dado> : null}
          {m.oficina_nome ? <Dado rotulo={t("machinery.oficina", "Oficina")}>{String(m.oficina_nome).toUpperCase()}</Dado> : null}
          {m.responsavel_nome ? <Dado rotulo={t("machinery.responsavel", "Responsável")}>{String(m.responsavel_nome).toUpperCase()}</Dado> : null}
          {numeroDoTexto(m.horas_parada) ? <Dado rotulo={t("machinery.horasParada", "Horas parada")}>{`${numeroBr(numeroDoTexto(m.horas_parada))} h`}</Dado> : null}
          {temValor(m.valor_mao_de_obra) ? <Dado rotulo={t("machinery.maoDeObra2", "Mão de obra")}>{reais(m.valor_mao_de_obra)}</Dado> : null}
          {temValor(m.valor_terceiro) ? <Dado rotulo={t("machinery.servicoDeTerceiro2", "Serviço de terceiro")}>{reais(m.valor_terceiro)}</Dado> : null}
          {temValor(m.custo_pecas) ? <Dado rotulo={t("machinery.pecas", "Peças")}>{reais(m.custo_pecas)}</Dado> : null}
          {temValor(m.custo_total) ? <Dado rotulo={t("machinery.custoTotal", "Custo total")}>{reais(m.custo_total)}</Dado> : null}
          {m.observacao ? <Dado rotulo={t("machinery.observacao", "Observação")}>{String(m.observacao)}</Dado> : null}
          {m.usuario_nome ? <Dado rotulo={t("machinery.lancadoPor", "Lançado por")}>{String(m.usuario_nome).toUpperCase()}</Dado> : null}
        </ResumoDoServico>
        <TituloDaSecao>{t("machinery.pecasDoEstoque", "Peças do estoque")}</TituloDaSecao>
        {itens.length ? (
          <div className="mk-atp__lista" data-testid="manutencao-detalhe-pecas">
            {itens.map((i, n) => (
              <LinhaDaLista
                key={`${i.produto_id}-${n}`}
                titulo={String(i.produto_nome || t("machinery.produto", "Produto")).toUpperCase()}
                texto={[i.local_estoque_nome ? t("machinery.saiuDe2", "Saiu de {{deposito}}", { deposito: String(i.local_estoque_nome).toUpperCase() }) : "", temValor(i.custo) ? reais(i.custo) : ""].filter(Boolean).join(" · ") || null}
                valor={`${numeroBr(numeroDoTexto(i.quantidade))} ${String(i.unidade || "")}`.trim()}
                testId="manutencao-detalhe-peca"
              />
            ))}
          </div>
        ) : (
          <TextoVazio>{t("machinery.nenhumaPecaSaiuDoEstoque", "Nenhuma peça saiu do estoque.")}</TextoVazio>
        )}
        {permissoes.excluir ? (
          <BotaoDeTexto classeNoComputador="mk-atp__link" tom="erro" onClick={onExcluir} disabled={excluindo} testId="manutencao-excluir">
            {t("machinery.excluirAManutencao2", "Excluir a manutenção")}
          </BotaoDeTexto>
        ) : null}
      </div>
    </CascaDetalhe>
  );
}
