import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { CardData, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { BotaoDeTexto, CampoNumero, Embrulho } from "@/components/lancar-atividade/TelasDosItens";
import { numeroNoCampo } from "@/components/lancar-atividade/regrasDaTela";
import { depositosDosProdutos } from "@/lib/depositosDoProduto";
import { BotaoTirarProduto, IconeMais, rodapeDeGravar } from "./pecas";
import { litrosBr, numeroDe } from "./regrasDoServico";
import { t, tn } from "@/lib/i18n";

/**
 * "Receita da calda" ou "Carga do implemento" (artefato: Pve): a data, o volume do tanque (só na calda, até a
 * capacidade), o depósito de onde os produtos saem e os produtos POR calda (ou por carga), cada um com a quantidade
 * na unidade de estoque. O rodapé "Lançar a calda" grava. Começa com a última receita, se houver.
 *
 * Regra do dono: a lista de depósitos mostra só os que têm registro de estoque de TODOS os produtos escolhidos (mesmo
 * com saldo zero); sem produto escolhido, todos. Com produto escolhido e um depósito só na lista, ele já vem escolhido
 * (a mesma regra do "Lançar etapa", `depositoInicialDoProduto`); o escolhido que sai da lista não grava.
 *
 * Props (as mesmas do artefato):
 * - `termo`: "calda" ou "carga". `ultima`: o último registro (calda ou carga) para começar igual, ou `null`.
 * - `produtos`, `depositos`: os cadastros. `deposito0`: o depósito que já vem escolhido.
 * - `capacidade`: a capacidade do tanque em litros (ou `null`). `hoje`, `sub`, `enviando`, `erro`.
 * - `onVoltar()`; `onGravar({ data, volume_l, local_estoque_id, produtos: [{ produto_id, produto_nome, quantidade, unidade }] })`.
 *
 * @param {{ termo: "calda"|"carga", ultima: any, produtos: any[], depositos: any[], deposito0: string, capacidade: number|null, hoje: string,
 *   sub: string, enviando: boolean, erro: string|null, onVoltar: () => void, onGravar: (dados: Record<string, any>) => void }} props
 */
export default function TelaReceita({ termo, ultima, produtos, depositos, deposito0, capacidade, hoje, sub, enviando, erro, onVoltar, onGravar }) {
  const [data, setData] = useState(hoje || "");
  const [volume, setVolume] = useState(ultima?.volume_l ? numeroNoCampo(numeroDe(ultima.volume_l)) : capacidade ? numeroNoCampo(capacidade) : "");
  const [depositoEscolhido, setDeposito] = useState(deposito0);
  const [linhas, setLinhas] = useState(() =>
    ultima?.produtos?.length
      ? ultima.produtos.map((/** @type {any} */ p, /** @type {number} */ k) => ({ k, produto_id: String(p.produto_id), quantidade: numeroNoCampo(numeroDe(p.quantidade)), unidade: p.unidade || "" }))
      : [{ k: 0, produto_id: "", quantidade: "", unidade: "" }],
  );
  const [erros, setErros] = useState(/** @type {string[]} */ ([]));

  const opcoesDeProduto = (produtos || []).map((p) => ({ id: String(p.id), rotulo: String(p.nome || "").toUpperCase(), detalhe: p.unidade_estoque || "" }));
  const escolhidos = linhas.map((l) => (produtos || []).find((p) => String(p.id) === l.produto_id)).filter(Boolean);
  const opcoesDeDeposito = depositosDosProdutos(depositos || [], escolhidos).map((d) => ({ id: String(d.id), rotulo: String(d.nome || "").toUpperCase(), detalhe: null }));
  // Escolhido fora da lista e um depósito só para os produtos: vale o único (não o primeiro cadastrado).
  const deposito = !opcoesDeDeposito.some((d) => d.id === depositoEscolhido) && escolhidos.length > 0 && opcoesDeDeposito.length === 1 ? opcoesDeDeposito[0].id : depositoEscolhido;
  const depositoValido = opcoesDeDeposito.some((d) => d.id === deposito);

  const mudarLinha = (/** @type {number} */ k, /** @type {Record<string, any>} */ mudanca) => setLinhas((atual) => atual.map((l) => (l.k === k ? { ...l, ...mudanca } : l)));

  const gravar = () => {
    /** @type {string[]} */
    const faltas = [];
    if (!data) faltas.push("data");
    if (!deposito || !depositoValido) faltas.push("deposito");
    const vol = numeroDe(volume);
    if (termo === "calda" && capacidade && vol !== null && vol > capacidade) faltas.push("volume");
    linhas.forEach((l) => {
      const q = numeroDe(l.quantidade);
      if (!l.produto_id || !(q !== null && q > 0)) faltas.push(`linha-${l.k}`);
    });
    setErros(faltas);
    if (faltas.length) return;
    onGravar({
      data,
      volume_l: termo === "calda" ? volume : null,
      local_estoque_id: deposito,
      produtos: linhas.map((l) => ({
        produto_id: l.produto_id,
        produto_nome: opcoesDeProduto.find((p) => p.id === l.produto_id)?.rotulo || "",
        quantidade: l.quantidade,
        unidade: l.unidade,
      })),
    });
  };

  return (
    <CascaDetalhe
      titulo={termo === "calda" ? t("machinery.receitaDaCalda2", "Receita da calda") : t("machinery.cargaDoImplemento", "Carga do implemento")}
      sub={sub}
      onVoltar={onVoltar}
      chaveTela="receita"
      anim="empurrar"
      rodape={rodapeDeGravar({ rotulo: t("machinery.lancarA", "Lançar a {{termo}}", { termo }), enviando, onClick: gravar })}
      data-testid="atividade-tela-receita"
    >
      <div className="mk-atp mk-atp--form">
        <CardData rotulo={t("machinery.data", "Data")} value={data} max={hoje || undefined} onChange={setData} />
        <Cartao titulo={termo === "calda" ? t("machinery.calda", "Calda") : t("machinery.deOndeSai", "De onde sai")}>
          {termo === "calda" ? <CampoNumero rotulo={t("machinery.volumeDoTanqueL", "Volume do tanque (L)")} valor={volume} onMudar={setVolume} erro={erros.includes("volume")} testId="receita-volume" /> : null}
          {erros.includes("volume") ? <Nota alerta>{tn("machinery.oTanqueSoCabe", "O tanque só cabe {{capacidade}}.", { capacidade: litrosBr(capacidade) })}</Nota> : null}
          <CampoEscolha
            rotulo={t("machinery.saiDe", "Sai de")}
            obrigatorio
            valor={deposito}
            opcoes={opcoesDeDeposito}
            onEscolher={setDeposito}
            vazio={t("machinery.escolherODeposito", "Escolher o depósito")}
            erro={erros.includes("deposito")}
            testId="receita-deposito"
          />
        </Cartao>
        <Cartao titulo={t("machinery.produtosPor", "Produtos (por {{termo}})", { termo })}>
          {linhas.map((l) => (
            <Embrulho key={l.k} className={`mk-atp__receita-campos${erros.includes(`linha-${l.k}`) ? " is-erro" : ""}`}>
              <CampoEscolha
                rotulo={t("machinery.produto", "Produto")}
                obrigatorio
                erro={erros.includes(`linha-${l.k}`) && !l.produto_id}
                valor={l.produto_id}
                opcoes={opcoesDeProduto}
                onEscolher={(id) => mudarLinha(l.k, { produto_id: id, unidade: (produtos || []).find((p) => String(p.id) === id)?.unidade_estoque || "" })}
                vazio={t("machinery.escolherOProduto", "Escolher o produto")}
                testId="receita-produto"
                dica={t("machinery.pesquisarProduto", "Pesquisar produto…")}
              />
              <Embrulho className="mk-atp__receita-qtd">
                <CampoNumero
                  rotulo={t("machinery.quantidade", "Quantidade{{valor}}", { valor: l.unidade ? ` (${String(l.unidade).toLowerCase()})` : "" })}
                  valor={l.quantidade}
                  onMudar={(v) => mudarLinha(l.k, { quantidade: v })}
                  testId="receita-quantidade"
                />
                {linhas.length > 1 ? <BotaoTirarProduto onClick={() => setLinhas((atual) => atual.filter((x) => x.k !== l.k))} /> : null}
              </Embrulho>
            </Embrulho>
          ))}
          <BotaoDeTexto
            comMais
            classeNoComputador="mk-atp__adicionar"
            onClick={() => setLinhas((atual) => [...atual, { k: Date.now(), produto_id: "", quantidade: "", unidade: "" }])}
            testId="receita-mais-produto"
          >
            <IconeMais />
            {t("machinery.adicionarProduto", "Adicionar produto")}
          </BotaoDeTexto>
          {erros.some((e) => e.startsWith("linha-")) ? <Nota alerta>{t("machinery.confiraOsProdutosMarcados", "Confira os produtos marcados.")}</Nota> : null}
        </Cartao>
        <Nota>
          {termo === "calda" ? tn("machinery.depoisCada1IgualRepeteEstaReceita", "Depois, cada \"+1 {{termo}} igual\" repete esta receita.", { termo }) : tn("machinery.depoisCada1IgualRepeteEstaCarga", "Depois, cada \"+1 {{termo}} igual\" repete esta carga.", { termo })}
        </Nota>
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
