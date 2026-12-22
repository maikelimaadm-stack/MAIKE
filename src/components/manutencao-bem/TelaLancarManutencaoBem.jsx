import React, { useState } from "react";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { CardData, CardObservacoes, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { LancLoteAdicionar } from "@/components/lotes/LancamentoLoteUi";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { CampoNumero, LinhaDaChave } from "@/components/lancar-atividade/TelasDosItens";
import { unidadesDoProduto } from "@/components/lancar-atividade/regrasDaTela";
import { BotaoTirarProduto, CampoTexto, rodapeDeGravar } from "@/components/lancar-atividade/maquinas-servico/pecas";
import { depositoInicialDoProduto, depositosDoProduto } from "@/lib/depositosDoProduto";
import { unidadeDeEstoqueDoProduto } from "@/lib/unidadeLancamentoRegras";
import { TIPOS_DA_MANUTENCAO, dadosDaManutencao, faltasDaManutencao, formDaManutencao, medidorDoBem, pecaVazia, temValor } from "./regrasDaManutencao";
import { simboloDaEmpresa } from "@/lib/regional/formato";

/**
 * D-PROD-644 — LANÇAR (ou CORRIGIR) a manutenção do bem: a data, o tipo (corretiva ou preventiva), o que foi feito, o
 * plano que a preventiva cumpre, a leitura do medidor na unidade do cadastro do bem (h, km ou ciclos), a oficina, se
 * já terminou (e quando), as PEÇAS que saem do estoque (produto, depósito, unidade e quantidade, cada uma com o seu
 * depósito), as horas paradas, a mão de obra, o terceiro e as observações. O ✓ grava.
 *
 * Regra do dono: o depósito de cada peça mostra só os depósitos que têm registro de estoque daquele produto (mesmo com
 * saldo zero); a unidade é escolhida na lista (a de estoque e as conversões do produto).
 *
 * Na correção (`registro`): a manutenção aberta só termina por "Concluir" (o servidor recusa a conclusão aqui) e os
 * valores em R$ que a pessoa não vê (sem "ver custos") não aparecem nem são mexidos.
 *
 * @param {{ registro?: any, bem: { id: string, nome?: string, medidor_tipo?: string|null, medidor_unidade?: string|null }, planos: any[],
 *   produtos: any[], depositos: any[], oficinas: Array<{ id: string, rotulo: string }> | null, hoje: string, sub?: string, enviando: boolean,
 *   erro: string|null, onGravar: (dados: Record<string, any>, form: ReturnType<typeof formDaManutencao>) => void, onVoltar: () => void }} props
 */
export default function TelaLancarManutencaoBem({ registro = null, bem, planos, produtos, depositos, oficinas, hoje, sub = "", enviando, erro, onGravar, onVoltar }) {
  const [form, setForm] = useState(() => formDaManutencao(registro, hoje));
  const [erros, setErros] = useState(/** @type {string[]} */ ([]));
  const mudar = (/** @type {Partial<typeof form>} */ m) => setForm((f) => ({ ...f, ...m }));
  const medidor = medidorDoBem(bem);
  const corrigindo = Boolean(registro);
  // Sem "ver custos" o servidor não manda os valores: na correção os campos de R$ ficam fora (não se apaga o que não se vê).
  const mostraValores = !corrigindo || temValor(registro?.valor_mao_de_obra) || temValor(registro?.valor_terceiro) || temValor(registro?.custo_total);
  const produtoDe = (/** @type {string} */ id) => (produtos || []).find((p) => String(p.id) === String(id)) || null;
  /** Os depósitos da peça: só os que têm o produto (o gravado na correção continua). @param {string} produtoId @param {string} [manter] */
  const depositosDaPeca = (produtoId, manter = "") =>
    depositosDoProduto(depositos || [], produtoDe(produtoId), { manter: manter || null }).map((d) => ({ id: String(d.id), rotulo: String(d.nome || "").toUpperCase(), detalhe: null }));
  const originais = new Map((registro?.itens || []).map((/** @type {any} */ i) => [String(i.produto_id), String(i.local_estoque_id)]));
  const depositosValidos = (/** @type {string} */ produtoId) => depositosDaPeca(produtoId, originais.get(String(produtoId)) || "").map((d) => d.id);

  const opcoesDeProduto = (produtos || []).map((p) => ({ id: String(p.id), rotulo: String(p.nome || "").toUpperCase(), detalhe: [p.codigo, p.unidade_estoque].filter(Boolean).join(" · ") || null }));
  const opcoesDePlano = [
    { id: "", rotulo: "NENHUM", detalhe: "Não cumpre um plano" },
    ...(planos || []).filter((p) => p?.ativo !== false || String(p.id) === form.plano_id).map((p) => ({ id: String(p.id), rotulo: String(p.nome || "").toUpperCase(), detalhe: null })),
  ];
  const opcoesDeOficina = oficinas ? [{ id: "", rotulo: "NENHUMA", detalhe: "Feita na fazenda" }, ...oficinas] : null;

  const mudarPeca = (/** @type {number} */ n, /** @type {Partial<ReturnType<typeof pecaVazia>>} */ m) => setForm((f) => ({ ...f, itens: f.itens.map((i, k) => (k === n ? { ...i, ...m } : i)) }));
  const escolherProduto = (/** @type {number} */ n, /** @type {string} */ id) => {
    const p = produtoDe(id);
    mudarPeca(n, { produto_id: id, local_estoque_id: depositoInicialDoProduto(depositos || [], p), unidade: p ? unidadeDeEstoqueDoProduto(p) : "" });
  };

  const gravar = () => {
    const faltas = faltasDaManutencao(form, depositosValidos);
    setErros(faltas);
    if (faltas.length) return;
    onGravar(dadosDaManutencao(form), form);
  };

  return (
    <CascaDetalhe
      titulo={corrigindo ? "Corrigir manutenção" : "Lançar manutenção"}
      sub={sub || String(bem?.nome || "").toUpperCase()}
      onVoltar={onVoltar}
      chaveTela={`manutencao-${registro?.id || "nova"}`}
      anim="empurrar"
      rodape={rodapeDeGravar({ rotulo: corrigindo ? "Gravar" : "Lançar", enviando, onClick: gravar })}
      data-testid="tela-lancar-manutencao-bem"
    >
      <div className="mk-atp mk-atp--form">
        <CardData rotulo="Data" value={form.data} max={hoje || undefined} onChange={(v) => mudar({ data: v })} />
        <Cartao titulo="Manutenção">
          <CampoEscolha
            rotulo="Tipo"
            obrigatorio
            valor={form.tipo}
            opcoes={[...TIPOS_DA_MANUTENCAO]}
            onEscolher={(v) => mudar({ tipo: v, plano_id: v === "PREVENTIVA" ? form.plano_id : "" })}
            vazio="Escolher"
            erro={erros.includes("tipo")}
            testId="manutencao-tipo"
            semPesquisa
          />
          <CampoTexto
            rotulo="O que foi feito"
            valor={form.descricao}
            onMudar={(v) => mudar({ descricao: v })}
            erro={erros.includes("descricao")}
            testId="manutencao-descricao"
            placeholder="Ex.: troca do filtro de óleo"
          />
          {form.tipo === "PREVENTIVA" && (planos || []).length ? (
            <CampoEscolha rotulo="Plano que cumpre" valor={form.plano_id} opcoes={opcoesDePlano} onEscolher={(v) => mudar({ plano_id: v })} vazio="Nenhum" testId="manutencao-plano" semPesquisa />
          ) : null}
          {medidor ? (
            <CampoNumero rotulo={`Leitura do ${medidor.cartao.toLowerCase()} (${medidor.unidade})`} placeholder="Opcional" valor={form.leitura} onMudar={(v) => mudar({ leitura: v })} testId="manutencao-leitura" />
          ) : null}
          {opcoesDeOficina ? (
            <CampoEscolha rotulo="Oficina" valor={form.oficina_id} opcoes={opcoesDeOficina} onEscolher={(v) => mudar({ oficina_id: v })} vazio="Nenhuma" testId="manutencao-oficina" dica="Pesquisar oficina…" />
          ) : null}
        </Cartao>

        {!corrigindo ? (
          <Cartao titulo="Situação">
            <LinhaDaChave nome="Já terminou" nota="Desligado, fica aberta até “Concluir”" testId="manutencao-terminou">
              <ToggleSwitch checked={form.concluida} onChange={(v) => mudar({ concluida: Boolean(v), data_conclusao: v ? form.data_conclusao || hoje || "" : "" })} ariaLabel="Já terminou" />
            </LinhaDaChave>
            {form.concluida ? null : <Nota>Aberta: a máquina aparece “em manutenção” ao entrar num serviço.</Nota>}
          </Cartao>
        ) : null}
        {form.concluida ? (
          <CardData rotulo="Terminou em" value={form.data_conclusao} min={form.data || undefined} max={hoje || undefined} onChange={(v) => mudar({ data_conclusao: v })}>
            {erros.includes("data_conclusao") ? <Nota alerta>Informe quando terminou.</Nota> : null}
            {erros.includes("conclusao_antes") ? <Nota alerta>O fim não pode ser antes da data da manutenção.</Nota> : null}
          </CardData>
        ) : null}

        {form.itens.map((peca, n) => {
          const produto = produtoDe(peca.produto_id);
          const unidades = unidadesDoProduto(produto);
          return (
            <Cartao key={`peca-${n}`} titulo={`Peça ${n + 1}`} testId="manutencao-peca">
                <CampoEscolha
                  rotulo="Produto"
                  obrigatorio
                  valor={peca.produto_id}
                  opcoes={opcoesDeProduto}
                  onEscolher={(id) => escolherProduto(n, id)}
                  vazio="Escolher o produto"
                  erro={erros.includes(`peca-${n}-produto`)}
                  testId={`manutencao-peca-${n}-produto`}
                  dica="Pesquisar produto…"
                  textoVazio="Nenhum produto ativo"
                />
                <CampoEscolha
                  rotulo="Saiu de"
                  obrigatorio
                  travado={!produto}
                  textoTravado="Escolha o produto"
                  valor={peca.local_estoque_id}
                  opcoes={depositosDaPeca(peca.produto_id, originais.get(String(peca.produto_id)) || "")}
                  onEscolher={(id) => mudarPeca(n, { local_estoque_id: id })}
                  vazio="Escolher o depósito"
                  erro={erros.includes(`peca-${n}-deposito`)}
                  testId={`manutencao-peca-${n}-deposito`}
                  textoVazio="Nenhum depósito tem este produto"
                />
                <CampoEscolha
                  rotulo="Unidade"
                  travado={!produto || unidades.length <= 1}
                  textoTravado={peca.unidade || "—"}
                  valor={peca.unidade}
                  opcoes={unidades}
                  onEscolher={(id) => mudarPeca(n, { unidade: id })}
                  testId={`manutencao-peca-${n}-unidade`}
                  semPesquisa
                />
                <CampoNumero
                  rotulo={`Quantidade${peca.unidade ? ` (${peca.unidade})` : ""}`}
                  obrigatorio
                  valor={peca.quantidade}
                  onMudar={(v) => mudarPeca(n, { quantidade: v })}
                  erro={erros.includes(`peca-${n}-quantidade`)}
                  testId={`manutencao-peca-${n}-quantidade`}
                />
                <BotaoTirarProduto onClick={() => setForm((f) => ({ ...f, itens: f.itens.filter((_, k) => k !== n) }))} />
            </Cartao>
          );
        })}
        <Cartao titulo={form.itens.length ? null : "Peças do estoque"}>
          {form.itens.length ? null : <Nota>Nenhuma peça. As peças saem do estoque e entram no custo da máquina.</Nota>}
          <LancLoteAdicionar onClick={() => setForm((f) => ({ ...f, itens: [...f.itens, pecaVazia()] }))} testId="manutencao-adicionar-peca">
            Adicionar peça
          </LancLoteAdicionar>
        </Cartao>

        <Cartao titulo={mostraValores ? "Parada e valores" : "Parada"}>
          <CampoNumero rotulo="Horas parada" placeholder="Opcional" valor={form.horas_parada} onMudar={(v) => mudar({ horas_parada: v })} testId="manutencao-horas" />
          {mostraValores ? (
            <>
              <CampoNumero rotulo={`Mão de obra (${simboloDaEmpresa()})`} placeholder="Opcional" valor={form.valor_mao_de_obra} onMudar={(v) => mudar({ valor_mao_de_obra: v })} testId="manutencao-mao-de-obra" />
              <CampoNumero rotulo={`Serviço de terceiro (${simboloDaEmpresa()})`} placeholder="Opcional" valor={form.valor_terceiro} onMudar={(v) => mudar({ valor_terceiro: v })} testId="manutencao-terceiro" />
            </>
          ) : null}
        </Cartao>
        <CardObservacoes value={form.observacao} onChange={(v) => mudar({ observacao: v })} />
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
