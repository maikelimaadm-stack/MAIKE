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
  const nomeDoDeposito = (/** @type {unknown} */ id) => (depositos || []).find((d) => String(d.id) === String(id))?.nome || "o depósito";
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
    ? [{ chave: "mais1", rotulo: enviando ? "Gravando…" : `+1 ${termo} igual`, tom: /** @type {const} */ ("verde"), desabilitado: enviando, onClick: repetir }]
    : [{ chave: "nova", rotulo: temTanque ? "Nova receita" : "Nova carga", tom: /** @type {const} */ ("verde"), onClick: () => setTela("receita") }];
  const nomeDoImplemento = op.implementos.find((i) => i.id === implementoId)?.rotulo || "Nenhum";

  return (
    <CascaDetalhe titulo="Insumos" sub={sub} onVoltar={onVoltar} chaveTela={`calda-${item.id}`} anim="empurrar" rodape={<RodapeBotoes itens={botoes} />} data-testid="atividade-tela-calda">
      <div className="mk-atp mk-atp--form">
        <ResumoDoServico>
          <Dado rotulo="Implemento">{textoDeLinha(nomeDoImplemento)}</Dado>
          {temTanque ? (
            <Dado rotulo="Tanque">
              {tanque.saldo ? `${litrosBr(tanque.saldo)} de sobra` : "Vazio"}
              {" · cabe "}
              {litrosBr(capacidade)}
            </Dado>
          ) : (
            <Dado rotulo="Leva">Carga (sem mistura)</Dado>
          )}
          <Dado rotulo={temTanque ? "Caldas hoje" : "Cargas hoje"}>
            {deHoje.length}
            {temTanque && deHoje.length ? ` · ${litrosBr(deHoje.reduce((s, r) => s + (numeroDe(r.volume_l) || 0), 0))}` : ""}
          </Dado>
          <Dado rotulo={temTanque ? "Caldas no serviço" : "Cargas no serviço"}>{destaMaquina.length}</Dado>
        </ResumoDoServico>

        {temTanque && tanque.saldo > 0 ? (
          <div className="mk-atp__aviso" data-testid="calda-sobra-aviso">
            <strong>
              {sobraDesteServico
                ? `Sobrou ${litrosBr(tanque.saldo)} de calda deste serviço no tanque.`
                : `Tem ${litrosBr(tanque.saldo)} de calda no tanque, de ${nomeDoServico(tanque.origemServicoId)}.`}
            </strong>
            <span>{sobraDesteServico ? "Ela fica no implemento até ter um destino." : "Usar aqui? O custo vai para este serviço."}</span>
            <div className="mk-atp__aviso-botoes">
              {sobraDesteServico ? null : (
                <button type="button" className="mk-atp__botao is-verde" onClick={usarAqui} disabled={enviando} data-testid="calda-usar-aqui">
                  Usar aqui
                </button>
              )}
              <button type="button" className="mk-atp__botao" onClick={() => setTela("destino")} data-testid="calda-destino">
                Outro destino
              </button>
            </div>
          </div>
        ) : null}

        {ultima ? (
          <Cartao titulo={temTanque ? `Receita da calda · ${litrosBr(numeroDe(ultima.volume_l))}` : "Carga do implemento"}>
            <Embrulho className="mk-atp__receita">
              {(ultima.produtos || []).map((/** @type {any} */ p) => (
                <Dado
                  key={p.produto_id}
                  classeNoComputador="mk-atp__receita-linha"
                  rotulo={textoDeLinha(String(p.produto_nome || (produtos || []).find((x) => String(x.id) === String(p.produto_id))?.nome || "Produto").toUpperCase())}
                >
                  {numeroBr(numeroDe(p.quantidade))} {String(p.unidade || "").toLowerCase()}
                </Dado>
              ))}
            </Embrulho>
            <Nota>
              Cada {termo} tira os produtos de {nomeDoDeposito(ultima.local_estoque_id || deposito0)}.
            </Nota>
          </Cartao>
        ) : (
          <TextoVazio>{temTanque ? 'Nenhuma calda ainda. Toque em "Nova receita".' : 'Nenhuma carga ainda. Toque em "Nova carga".'}</TextoVazio>
        )}

        {ultima || temTanque ? (
          <Embrulho className="mk-atp__acoes" noCelular="b1l-grupo">
            {ultima ? (
              <BotaoDeTexto classeNoComputador="mk-atp__adicionar" onClick={() => setTela("receita")} testId="calda-mudar">
                {temTanque ? "Mudar a receita" : "Mudar a carga"}
              </BotaoDeTexto>
            ) : null}
            {temTanque ? (
              <BotaoDeTexto classeNoComputador="mk-atp__adicionar" onClick={() => setTela("sobra")} testId="calda-sobrou">
                Sobrou no tanque
              </BotaoDeTexto>
            ) : null}
          </Embrulho>
        ) : null}

        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
