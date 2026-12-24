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
import { t } from "@/lib/i18n";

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
 *   produtos: any[], depositos: any[], oficinas: Array<{ id: string, rotulo: string }> | null, responsaveis?: Array<{ id: string, rotulo: string }> | null, hoje: string, sub?: string, enviando: boolean,
 *   erro: string|null, onGravar: (dados: Record<string, any>, form: ReturnType<typeof formDaManutencao>) => void, onVoltar: () => void }} props
 */
export default function TelaLancarManutencaoBem({ registro = null, bem, planos, produtos, depositos, oficinas, responsaveis = null, hoje, sub = "", enviando, erro, onGravar, onVoltar }) {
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
    { id: "", rotulo: t("machinery.nenhum2", "NENHUM"), detalhe: t("machinery.naoCumpreUmPlano", "Não cumpre um plano") },
    ...(planos || []).filter((p) => p?.ativo !== false || String(p.id) === form.plano_id).map((p) => ({ id: String(p.id), rotulo: String(p.nome || "").toUpperCase(), detalhe: null })),
  ];
  const opcoesDeOficina = oficinas ? [{ id: "", rotulo: t("machinery.nenhuma2", "NENHUMA"), detalhe: t("machinery.feitaNaFazenda", "Feita na fazenda") }, ...oficinas] : null;
  const opcoesDeResponsavel = responsaveis ? [{ id: "", rotulo: t("machinery.nenhum2", "NENHUM"), detalhe: null }, ...responsaveis] : null;
  // O já gravado que saiu da lista (inativado) continua escolhido, com o nome que o servidor mandou.
  if (opcoesDeResponsavel && registro?.responsavel_usuario_id && !opcoesDeResponsavel.some((o) => o.id === String(registro.responsavel_usuario_id))) {
    opcoesDeResponsavel.push({ id: String(registro.responsavel_usuario_id), rotulo: String(registro.responsavel_nome || "").toUpperCase(), detalhe: null });
  }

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
      titulo={corrigindo ? t("machinery.corrigirManutencao", "Corrigir manutenção") : t("machinery.lancarManutencao", "Lançar manutenção")}
      sub={sub || String(bem?.nome || "").toUpperCase()}
      onVoltar={onVoltar}
      chaveTela={`manutencao-${registro?.id || "nova"}`}
      anim="empurrar"
      rodape={rodapeDeGravar({ rotulo: corrigindo ? t("machinery.gravar", "Gravar") : t("machinery.lancar", "Lançar"), enviando, onClick: gravar })}
      data-testid="tela-lancar-manutencao-bem"
    >
      <div className="mk-atp mk-atp--form">
        <CardData rotulo={t("machinery.data", "Data")} value={form.data} max={hoje || undefined} onChange={(v) => mudar({ data: v })} />
        <Cartao titulo={t("common.manutencao", "Manutenção")}>
          <CampoEscolha
            rotulo={t("machinery.tipo", "Tipo")}
            obrigatorio
            valor={form.tipo}
            opcoes={[...TIPOS_DA_MANUTENCAO]}
            onEscolher={(v) => mudar({ tipo: v, plano_id: v === "PREVENTIVA" ? form.plano_id : "" })}
            vazio={t("common.escolher", "Escolher")}
            erro={erros.includes("tipo")}
            testId="manutencao-tipo"
            semPesquisa
          />
          <CampoTexto
            rotulo={t("machinery.oQueFoiFeito", "O que foi feito")}
            valor={form.descricao}
            onMudar={(v) => mudar({ descricao: v })}
            erro={erros.includes("descricao")}
            testId="manutencao-descricao"
            placeholder={t("machinery.exTrocaDoFiltroDeOleo", "Ex.: troca do filtro de óleo")}
          />
          {form.tipo === "PREVENTIVA" && (planos || []).length ? (
            <CampoEscolha rotulo={t("machinery.planoQueCumpre", "Plano que cumpre")} valor={form.plano_id} opcoes={opcoesDePlano} onEscolher={(v) => mudar({ plano_id: v })} vazio={t("machinery.nenhum", "Nenhum")} testId="manutencao-plano" semPesquisa />
          ) : null}
          {medidor ? (
            <CampoNumero rotulo={t("machinery.leituraDo", "Leitura do {{cartao}} ({{unidade}})", { cartao: medidor.cartao.toLowerCase(), unidade: medidor.unidade })} placeholder={t("machinery.opcional", "Opcional")} valor={form.leitura} onMudar={(v) => mudar({ leitura: v })} testId="manutencao-leitura" />
          ) : null}
          {opcoesDeOficina ? (
            <CampoEscolha rotulo={t("machinery.oficina", "Oficina")} valor={form.oficina_id} opcoes={opcoesDeOficina} onEscolher={(v) => mudar({ oficina_id: v })} vazio={t("machinery.nenhuma", "Nenhuma")} testId="manutencao-oficina" dica={t("machinery.pesquisarOficina", "Pesquisar oficina…")} />
          ) : null}
          {opcoesDeResponsavel ? (
            <CampoEscolha rotulo={t("machinery.responsavel", "Responsável")} valor={form.responsavel_usuario_id} opcoes={opcoesDeResponsavel} onEscolher={(v) => mudar({ responsavel_usuario_id: v })} vazio={t("machinery.nenhum", "Nenhum")} testId="manutencao-responsavel" />
          ) : null}
        </Cartao>

        {!corrigindo ? (
          <Cartao titulo={t("common.situacao", "Situação")}>
            <LinhaDaChave nome={t("machinery.jaTerminou", "Já terminou")} nota={t("machinery.desligadoFicaAbertaAteConcluir", "Desligado, fica aberta até “Concluir”")} testId="manutencao-terminou">
              <ToggleSwitch checked={form.concluida} onChange={(v) => mudar({ concluida: Boolean(v), data_conclusao: v ? form.data_conclusao || hoje || "" : "" })} ariaLabel={t("machinery.jaTerminou", "Já terminou")} />
            </LinhaDaChave>
            {form.concluida ? null : <Nota>{t("machinery.abertaAMaquinaApareceEmManutencaoAo", "Aberta: a máquina aparece “em manutenção” ao entrar num serviço.")}</Nota>}
          </Cartao>
        ) : null}
        {form.concluida ? (
          <CardData rotulo={t("machinery.terminouEm", "Terminou em")} value={form.data_conclusao} min={form.data || undefined} max={hoje || undefined} onChange={(v) => mudar({ data_conclusao: v })}>
            {erros.includes("data_conclusao") ? <Nota alerta>{t("machinery.informeQuandoTerminou", "Informe quando terminou.")}</Nota> : null}
            {erros.includes("conclusao_antes") ? <Nota alerta>{t("machinery.oFimNaoPodeSerAntesDa", "O fim não pode ser antes da data da manutenção.")}</Nota> : null}
          </CardData>
        ) : null}

        {form.itens.map((peca, n) => {
          const produto = produtoDe(peca.produto_id);
          const unidades = unidadesDoProduto(produto);
          return (
            <Cartao key={`peca-${n}`} titulo={t("machinery.peca", "Peça {{n}}", { n: n + 1 })} testId="manutencao-peca">
                <CampoEscolha
                  rotulo={t("machinery.produto", "Produto")}
                  obrigatorio
                  valor={peca.produto_id}
                  opcoes={opcoesDeProduto}
                  onEscolher={(id) => escolherProduto(n, id)}
                  vazio={t("machinery.escolherOProduto", "Escolher o produto")}
                  erro={erros.includes(`peca-${n}-produto`)}
                  testId={`manutencao-peca-${n}-produto`}
                  dica={t("machinery.pesquisarProduto", "Pesquisar produto…")}
                  textoVazio={t("machinery.nenhumProdutoAtivo", "Nenhum produto ativo")}
                />
                <CampoEscolha
                  rotulo={t("machinery.saiuDe", "Saiu de")}
                  obrigatorio
                  travado={!produto}
                  textoTravado={t("inventory.escolhaOProduto", "Escolha o produto")}
                  valor={peca.local_estoque_id}
                  opcoes={depositosDaPeca(peca.produto_id, originais.get(String(peca.produto_id)) || "")}
                  onEscolher={(id) => mudarPeca(n, { local_estoque_id: id })}
                  vazio={t("machinery.escolherODeposito", "Escolher o depósito")}
                  erro={erros.includes(`peca-${n}-deposito`)}
                  testId={`manutencao-peca-${n}-deposito`}
                  textoVazio={t("machinery.nenhumDepositoTemEsteProduto", "Nenhum depósito tem este produto")}
                />
                <CampoEscolha
                  rotulo={t("common.unidade", "Unidade")}
                  travado={!produto || unidades.length <= 1}
                  textoTravado={peca.unidade || "—"}
                  valor={peca.unidade}
                  opcoes={unidades}
                  onEscolher={(id) => mudarPeca(n, { unidade: id })}
                  testId={`manutencao-peca-${n}-unidade`}
                  semPesquisa
                />
                <CampoNumero
                  rotulo={t("machinery.quantidade", "Quantidade{{valor}}", { valor: peca.unidade ? ` (${peca.unidade})` : "" })}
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
        <Cartao titulo={form.itens.length ? null : t("machinery.pecasDoEstoque", "Peças do estoque")}>
          {form.itens.length ? null : <Nota>{t("machinery.nenhumaPecaAsPecasSaemDoEstoque", "Nenhuma peça. As peças saem do estoque e entram no custo da máquina.")}</Nota>}
          <LancLoteAdicionar onClick={() => setForm((f) => ({ ...f, itens: [...f.itens, pecaVazia()] }))} testId="manutencao-adicionar-peca">
            {t("machinery.adicionarPeca", "Adicionar peça")}
          </LancLoteAdicionar>
        </Cartao>

        <Cartao titulo={mostraValores ? t("machinery.paradaEValores", "Parada e valores") : t("machinery.parada2", "Parada")}>
          <CampoNumero rotulo={t("machinery.horasParada", "Horas parada")} placeholder={t("machinery.opcional", "Opcional")} valor={form.horas_parada} onMudar={(v) => mudar({ horas_parada: v })} testId="manutencao-horas" />
          {mostraValores ? (
            <>
              <CampoNumero rotulo={t("machinery.maoDeObra", "Mão de obra ({{valor}})", { valor: simboloDaEmpresa() })} placeholder={t("machinery.opcional", "Opcional")} valor={form.valor_mao_de_obra} onMudar={(v) => mudar({ valor_mao_de_obra: v })} testId="manutencao-mao-de-obra" />
              <CampoNumero rotulo={t("machinery.servicoDeTerceiro", "Serviço de terceiro ({{valor}})", { valor: simboloDaEmpresa() })} placeholder={t("machinery.opcional", "Opcional")} valor={form.valor_terceiro} onMudar={(v) => mudar({ valor_terceiro: v })} testId="manutencao-terceiro" />
            </>
          ) : null}
        </Cartao>
        <CardObservacoes value={form.observacao} onChange={(v) => mudar({ observacao: v })} />
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
