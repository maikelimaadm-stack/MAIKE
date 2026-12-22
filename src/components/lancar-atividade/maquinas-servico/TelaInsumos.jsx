import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { RodapeBotoes } from "@/components/mapa/detalhes-lote/blocos";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { textoDeLinha } from "@/components/cadastro/base1/B1Linhas";
import { numeroBr } from "@/components/lancar-atividade/regrasDaTela";
import { BotaoDeTexto, Dado, Embrulho } from "@/components/lancar-atividade/TelasDosItens";
import { ResumoDoServico, TextoVazio } from "./pecas";
import { litrosBr, numeroDe, ordemDoRegistro, saldoDoTanque, tipoDoRegistro } from "./regrasDoServico";
import TelaReceita from "./TelaReceita";
import TelaSobra from "./TelaSobra";
import TelaDestinoDaSobra from "./TelaDestinoDaSobra";
import { t, tn } from "@/lib/i18n";

/**
 * "Insumos" da máquina do serviço (artefato: Rve): o que o implemento leva. Implemento com tanque (capacidade) leva
 * CALDA (receita por tanque, sobra no tanque, destino da sobra); sem tanque, leva CARGA (sem mistura). Mostra o
 * resumo (implemento, tanque, caldas/cargas de hoje e do serviço), o aviso da sobra que está no tanque ("Usar aqui" /
 * "Outro destino"), a última receita ou carga e o rodapé "+1 calda igual" (ou "Nova receita"/"Nova carga").
 * Empilha as telas Receita, Sobra e Destino da sobra.
 *
 * Props (as mesmas do artefato):
 * - `item`: a máquina do serviço (id, implemento_bem_id, operador_id, operador_nome).
 * - `servicoId`: o id do serviço aberto (para saber se a sobra é dele).
 * - `nomeDoServico(servicoId)`: o nome de outro serviço ("ADUBAÇÃO · PASTO 2"), para a sobra que veio de lá.
 * - `registros`: o diário de todas as máquinas; `escala`: as máquinas de todos os serviços.
 * - `op`: as opções do serviço (`opcoesDoServico`: maquinas, implementos, pessoas).
 * - `implementosCadastro`: o cadastro dos implementos (com `capacidade_tanque_l`).
 * - `produtos`, `depositos`: os cadastros (produto com `unidade_estoque` e `locais_estoque_ids`).
 * - `hoje` (AAAA-MM-DD), `sub` (o subtítulo da casca), `enviando`, `erro`.
 * - `onGravar(dados, depois)`: grava um registro do diário; `depois` (ou `null`) roda quando gravou.
 * - `onVoltar()`.
 *
 * @param {{ item: any, servicoId: string, nomeDoServico: (id: string|null) => string, registros: any[], escala: any[],
 *   op: import("./regrasDoServico").OpcoesDoServico, implementosCadastro: any[], produtos: any[], depositos: any[], hoje: string,
 *   sub: string, enviando: boolean, erro: string|null, onGravar: (dados: Record<string, any>, depois: (() => void) | null) => void,
 *   onVoltar: () => void }} props
 */
export default function TelaInsumos({ item, servicoId, nomeDoServico, registros, escala, op, implementosCadastro, produtos, depositos, hoje, sub, enviando, erro, onGravar, onVoltar }) {
  const [tela, setTela] = useState(/** @type {"inicio" | "receita" | "sobra" | "destino"} */ ("inicio"));
  const implementoId = String(item.implemento_bem_id || "");
  const implemento = (implementosCadastro || []).find((i) => String(i.id) === implementoId) || null;
  const capacidade = numeroDe(implemento?.capacidade_tanque_l);
  const temTanque = capacidade !== null && capacidade > 0;
  const termo = temTanque ? "calda" : "carga";
  const tanque = saldoDoTanque(implementoId, registros, escala);
  const sobraDesteServico = tanque.origemServicoId === String(servicoId);

  const doTermo = registros.filter((r) => tipoDoRegistro(r) === termo).sort((a, b) => (ordemDoRegistro(a) < ordemDoRegistro(b) ? 1 : -1));
  const destaMaquina = doTermo.filter((r) => String(r.maquina_servico_id) === String(item.id));
  const ultima = destaMaquina[0] || doTermo.find((r) => String(r.implemento_bem_id || "") === implementoId) || null;
  const deHoje = destaMaquina.filter((r) => String(r.data) === String(hoje));
  // O depósito que já vem: o da última receita. Sem ela, nenhum: a lista é a dos produtos escolhidos (D-PROD-531), e o
  // primeiro depósito cadastrado pode não ter registro de nenhum deles.
  const deposito0 = String(ultima?.local_estoque_id || "");
  const nomeDoDeposito = (/** @type {unknown} */ id) => (depositos || []).find((d) => String(d.id) === String(id))?.nome || t("machinery.oDeposito", "o depósito");
  const base = { data: hoje, operador_id: item.operador_id, operador_nome: item.operador_nome, implemento_bem_id: implementoId };
  const voltarAoInicio = () => setTela("inicio");

  if (tela === "receita") {
    return (
      <TelaReceita
        termo={termo}
        ultima={ultima}
        produtos={produtos}
        depositos={depositos}
        deposito0={deposito0}
        capacidade={capacidade}
        hoje={hoje}
        sub={sub}
        enviando={enviando}
        erro={erro}
        onVoltar={voltarAoInicio}
        onGravar={(dados) => onGravar({ ...base, ...dados, tipo: termo }, voltarAoInicio)}
      />
    );
  }
  if (tela === "sobra") {
    return <TelaSobra capacidade={capacidade} sub={sub} hoje={hoje} enviando={enviando} erro={erro} onVoltar={voltarAoInicio} onGravar={(dados) => onGravar({ ...base, ...dados, tipo: "sobra" }, voltarAoInicio)} />;
  }
  if (tela === "destino") {
    return (
      <TelaDestinoDaSobra
        saldo={tanque.saldo}
        impId={implementoId}
        op={op}
        sub={sub}
        hoje={hoje}
        enviando={enviando}
        erro={erro}
        onVoltar={voltarAoInicio}
        onGravar={(dados) => onGravar({ ...base, ...dados, origem_servico_id: tanque.origemServicoId }, voltarAoInicio)}
      />
    );
  }

  // "+1 calda igual": repete a última receita (ou carga), do mesmo depósito.
  const repetir = () =>
    onGravar(
      {
        ...base,
        tipo: termo,
        volume_l: temTanque ? ultima.volume_l : null,
        local_estoque_id: ultima.local_estoque_id || deposito0,
        produtos: (ultima.produtos || []).map((/** @type {any} */ p) => ({ produto_id: p.produto_id, produto_nome: p.produto_nome, quantidade: p.quantidade, unidade: p.unidade })),
      },
      null,
    );
  // "Usar aqui": a sobra de outro serviço passa a contar neste.
  const usarAqui = () => onGravar({ ...base, tipo: "uso_sobra", litros: tanque.saldo, origem_servico_id: tanque.origemServicoId }, null);

  const botoes = ultima
    ? [{ chave: "mais1", rotulo: enviando ? t("machinery.gravando", "Gravando…") : t("machinery.n1Igual", "+1 {{termo}} igual", { termo }), tom: /** @type {const} */ ("verde"), desabilitado: enviando, onClick: repetir }]
    : [{ chave: "nova", rotulo: temTanque ? t("machinery.novaReceita", "Nova receita") : t("machinery.novaCarga", "Nova carga"), tom: /** @type {const} */ ("verde"), onClick: () => setTela("receita") }];
  const nomeDoImplemento = op.implementos.find((i) => i.id === implementoId)?.rotulo || t("machinery.nenhum", "Nenhum");

  return (
    <CascaDetalhe titulo={t("common.insumos", "Insumos")} sub={sub} onVoltar={onVoltar} chaveTela={`calda-${item.id}`} anim="empurrar" rodape={<RodapeBotoes itens={botoes} />} data-testid="atividade-tela-calda">
      <div className="mk-atp mk-atp--form">
        <ResumoDoServico>
          <Dado rotulo={t("machinery.implemento", "Implemento")}>{textoDeLinha(nomeDoImplemento)}</Dado>
          {temTanque ? (
            <Dado rotulo={t("machinery.tanque", "Tanque")}>
              {tanque.saldo ? t("machinery.deSobra", "{{saldo}} de sobra", { saldo: litrosBr(tanque.saldo) }) : t("machinery.vazio", "Vazio")}
              {t("machinery.cabe", " · cabe ")}
              {litrosBr(capacidade)}
            </Dado>
          ) : (
            <Dado rotulo={t("machinery.leva", "Leva")}>{t("machinery.cargaSemMistura", "Carga (sem mistura)")}</Dado>
          )}
          <Dado rotulo={temTanque ? t("machinery.caldasHoje", "Caldas hoje") : t("machinery.cargasHoje", "Cargas hoje")}>
            {deHoje.length}
            {temTanque && deHoje.length ? ` · ${litrosBr(deHoje.reduce((s, r) => s + (numeroDe(r.volume_l) || 0), 0))}` : ""}
          </Dado>
          <Dado rotulo={temTanque ? t("machinery.caldasNoServico", "Caldas no serviço") : t("machinery.cargasNoServico", "Cargas no serviço")}>{destaMaquina.length}</Dado>
        </ResumoDoServico>

        {temTanque && tanque.saldo > 0 ? (
          <div className="mk-atp__aviso" data-testid="calda-sobra-aviso">
            <strong>
              {sobraDesteServico
                ? t("machinery.sobrouDeCaldaDesteServicoNoTanque", "Sobrou {{saldo}} de calda deste serviço no tanque.", { saldo: litrosBr(tanque.saldo) })
                : t("machinery.temDeCaldaNoTanqueDe", "Tem {{saldo}} de calda no tanque, de {{origemServicoId}}.", { saldo: litrosBr(tanque.saldo), origemServicoId: nomeDoServico(tanque.origemServicoId) })}
            </strong>
            <span>{sobraDesteServico ? t("machinery.elaFicaNoImplementoAteTerUm", "Ela fica no implemento até ter um destino.") : t("machinery.usarAquiOCustoVaiParaEste", "Usar aqui? O custo vai para este serviço.")}</span>
            <div className="mk-atp__aviso-botoes">
              {sobraDesteServico ? null : (
                <button type="button" className="mk-atp__botao is-verde" onClick={usarAqui} disabled={enviando} data-testid="calda-usar-aqui">
                  {t("machinery.usarAqui", "Usar aqui")}
                </button>
              )}
              <button type="button" className="mk-atp__botao" onClick={() => setTela("destino")} data-testid="calda-destino">
                {t("machinery.outroDestino", "Outro destino")}
              </button>
            </div>
          </div>
        ) : null}

        {ultima ? (
          <Cartao titulo={temTanque ? t("machinery.receitaDaCalda", "Receita da calda · {{volume_l}}", { volume_l: litrosBr(numeroDe(ultima.volume_l)) }) : t("machinery.cargaDoImplemento", "Carga do implemento")}>
            <Embrulho className="mk-atp__receita">
              {(ultima.produtos || []).map((/** @type {any} */ p) => (
                <Dado
                  key={p.produto_id}
                  classeNoComputador="mk-atp__receita-linha"
                  rotulo={textoDeLinha(String(p.produto_nome || (produtos || []).find((x) => String(x.id) === String(p.produto_id))?.nome || t("machinery.produto", "Produto")).toUpperCase())}
                >
                  {numeroBr(numeroDe(p.quantidade))} {String(p.unidade || "").toLowerCase()}
                </Dado>
              ))}
            </Embrulho>
            <Nota>
              {tn("machinery.cadaTiraOsProdutosDe", "Cada {{termo}} tira os produtos de {{local_estoque_id}}.", { termo, local_estoque_id: nomeDoDeposito(ultima.local_estoque_id || deposito0) })}
            </Nota>
          </Cartao>
        ) : (
          <TextoVazio>{temTanque ? t("machinery.nenhumaCaldaAindaToqueEmNovaReceita", "Nenhuma calda ainda. Toque em \"Nova receita\".") : t("machinery.nenhumaCargaAindaToqueEmNovaCarga", "Nenhuma carga ainda. Toque em \"Nova carga\".")}</TextoVazio>
        )}

        {ultima || temTanque ? (
          <Embrulho className="mk-atp__acoes" noCelular="b1l-grupo">
            {ultima ? (
              <BotaoDeTexto classeNoComputador="mk-atp__adicionar" onClick={() => setTela("receita")} testId="calda-mudar">
                {temTanque ? t("machinery.mudarAReceita", "Mudar a receita") : t("machinery.mudarACarga", "Mudar a carga")}
              </BotaoDeTexto>
            ) : null}
            {temTanque ? (
              <BotaoDeTexto classeNoComputador="mk-atp__adicionar" onClick={() => setTela("sobra")} testId="calda-sobrou">
                {t("machinery.sobrouNoTanque", "Sobrou no tanque")}
              </BotaoDeTexto>
            ) : null}
          </Embrulho>
        ) : null}

        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
