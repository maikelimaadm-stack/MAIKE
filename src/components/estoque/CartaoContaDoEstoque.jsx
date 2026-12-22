import React from "react";
import { CartaoForm } from "@/components/gestao/GestaoFormParts";
import { CampoDia, CampoNumero, EscolhaSegmentada, ValorCalculado } from "@/components/financeiroGestao/CamposLancamento";
import { SecaoParcelas, SecaoRateio } from "@/components/financeiroGestao/SecoesLancamento";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { comValorDoItem } from "@/components/financeiroGestao/lancamentoModelo";
import { daConta, errosForaDoCartao } from "@/components/estoque/contaDoEstoque";
import SimNao from "@/components/common/SimNao";
import { useCelular } from "@/components/common/MobileSheet";
import B1Linha, { B1TextoDeApoio, B1TituloInterno } from "@/components/cadastro/base1/B1Linha";
import { LIMITES, formatarMoeda, formatarNumero, simboloDaMoeda } from "@/lib/dinheiroDecimal";
import { buscarOpcoesLancamento } from "@/services/operacaoFinanceiraService";
import { t } from "@/lib/i18n";

const CONDICOES = [
  { value: "AVISTA", get label() { return t("inventory.aVista", "À vista"); } },
  { value: "PRAZO", get label() { return t("inventory.aPrazo", "A prazo"); } },
  { value: "PARCELADO", get label() { return t("inventory.parcelado", "Parcelado"); } },
];

/**
 * D-PROD-724 — "Gerar conta a pagar" (entrada) ou "Gerar conta a receber" (saída): um sim/não no fim do movimento. Com
 * ele ligado, aparecem só os campos que o movimento não tem, com as mesmas peças dos Lançamentos financeiros:
 * vencimentos e natureza; na venda, também o cliente e o preço de cada produto. O dinheiro segue o perfil da empresa.
 * @param {{
 *   venda: boolean, empresaId: string, conta: any, onMudar: (fn: (conta: any) => any) => void,
 *   perfil: { locale: string, moeda: string, moeda_casas: number } | null, carregando?: boolean,
 *   preparada: { form: any, resumo: any } | null, tentou: boolean, mostrarOutros?: boolean,
 * }} props `preparada`: a conta montada do movimento (`prepararConta`), nula sem perfil financeiro; `mostrarOutros`: o
 *   movimento passou na conferência dele, então o que ainda impede a conta é escrito aqui
 */
export default function CartaoContaDoEstoque({ venda, empresaId, conta, onMudar, perfil, carregando = false, preparada, tentou, mostrarOutros = false }) {
  const celular = useCelular();
  const rotulo = venda ? t("inventory.gerarContaAReceber", "Gerar conta a receber") : t("inventory.gerarContaAPagar", "Gerar conta a pagar");
  const mudar = (/** @type {Record<string, any>} */ patch) => onMudar((c) => ({ ...c, ...patch }));
  const chave = <SimNao checked={conta.ligada} onChange={(v) => mudar({ ligada: v })} ariaLabel={celular ? rotulo : undefined} testId="movimento-gerar-conta" />;
  const interruptor = celular ? (
    <div className="col-span-12" data-b1-campo="">
      <B1Linha rotulo={rotulo} tipo="chave">{chave}</B1Linha>
    </div>
  ) : (
    <label className="mk-simnao col-span-12 flex min-h-9 items-center gap-2 text-[13px]">
      {chave}
      <span>{rotulo}</span>
    </label>
  );
  const titulo = venda ? t("inventory.contaAReceber", "Conta a receber") : t("inventory.contaAPagar", "Conta a pagar");
  if (!conta.ligada || !perfil || !preparada) {
    return (
      <CartaoForm titulo={titulo} testId="movimento-cartao-conta">
        {interruptor}
        <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" alerta={conta.ligada && !carregando} data-testid="movimento-conta-apoio">
          {!conta.ligada
            ? (venda ? t("inventory.desligadoOMovimentoFicaSoNoEstoque", "Desligado, o movimento fica só no estoque. Depois você pode ligar a venda em Lançamentos financeiros.") : t("inventory.desligadoOMovimentoFicaSoNoEstoque2", "Desligado, o movimento fica só no estoque. Depois você pode ligar a compra em Lançamentos financeiros."))
            : carregando
              ? t("inventory.carregandoOPerfilFinanceiroDaEmpresa", "Carregando o perfil financeiro da empresa…")
              : t("inventory.configureOPerfilFinanceiroDaEmpresaEm", "Configure o perfil financeiro da empresa em Lançamentos financeiros para gerar a conta.")}
        </B1TextoDeApoio>
      </CartaoForm>
    );
  }

  const { form, resumo } = preparada;
  const { locale, moeda, moeda_casas: casas } = perfil;
  const c = { locale, moeda, casas };
  const erroDe = (/** @type {string} */ k) => {
    const e = resumo.erros[k];
    // Formato aparece na hora; o que falta, só depois de tentar lançar (como nos Lançamentos financeiros).
    return e && (tentou || !/^Obrigatório|^Escolha|^Informe|^Inclua|^Descreva|^Confirme/.test(e)) ? e : undefined;
  };
  const ctx = { empresaId, ...c, readOnly: false, erroDe };
  const setForm = (/** @type {(f: any) => any} */ fn) => onMudar((atual) => ({ ...atual, ...daConta(fn({ ...form, ...daConta(atual) })) }));
  const fora = mostrarOutros ? errosForaDoCartao(form, resumo.erros, venda) : [];
  const digitarPreco = (/** @type {any} */ item, /** @type {'valor_unitario'|'valor_total'} */ campo, /** @type {string} */ texto, /** @type {string} */ mostrado) => {
    const novo = comValorDoItem(item, campo, texto, c, mostrado);
    mudar({ valores: { ...conta.valores, [item.chave]: { valor_unitario: novo.valor_unitario, valor_total: novo.valor_total, origem_valor: novo.origem_valor } } });
  };

  return (
    <>
      <CartaoForm titulo={titulo} testId="movimento-cartao-conta">
        {interruptor}
        {venda ? (
          <SeletorPaginadoGestao
            rotulo={t("inventory.cliente", "Cliente")}
            obrigatorio
            span={12}
            testId="conta-cliente"
            chave={["parceiros", empresaId, "RECEBER"]}
            buscar={(a) => buscarOpcoesLancamento("parceiros", empresaId, { ...a, direcao: "RECEBER" })}
            value={conta.parceiro}
            erro={erroDe("parceiro")}
            onChange={(o) => mudar({ parceiro: o ? { id: String(o.id), rotulo: String(o.nome ?? "") } : null })}
          />
        ) : null}
        <CampoDia label={t("inventory.emissao", "Emissão")} required span={6} value={form.data_emissao} onChange={(v) => mudar({ data_emissao: v })} error={erroDe("data_emissao")} testId="conta-emissao" />
        {venda
          ? form.itens.map((/** @type {any} */ item, /** @type {number} */ i) => {
              const total = item.origem_valor === "total" ? item.valor_total : resumo.itens[i]?.subtotal ? formatarNumero(resumo.itens[i].subtotal, { locale, casasMin: casas, casasMax: casas }) : "";
              const nome = `${item.produto?.rotulo || `Produto ${i + 1}`}${item.quantidade ? ` · ${item.quantidade} ${item.unidade}` : ""}`;
              return (
                <React.Fragment key={item.chave}>
                  <B1TituloInterno titulo={nome} noComputador={<p className="col-span-12 text-[12px] font-semibold text-[var(--ds-texto-2)]">{nome}</p>} />
                  <CampoNumero label={t("inventory.valorUnitario", "Valor unitário")} required span={6} locale={locale} limites={LIMITES.PRECO} value={item.valor_unitario} onChange={(v) => digitarPreco(item, "valor_unitario", v, item.valor_unitario)} error={erroDe(`itens.${i}.valor_unitario`)} testId={`conta-item-${i}-unitario`} />
                  <CampoNumero label={t("inventory.valorTotal", "Valor total")} sufixo={simboloDaMoeda(moeda)} span={6} locale={locale} limites={{ casas, inteiros: LIMITES.DINHEIRO.inteiros }} casasMin={casas} value={total} onChange={(v) => digitarPreco(item, "valor_total", v, total)} error={erroDe(`itens.${i}.valor_total`)} testId={`conta-item-${i}-total`} />
                </React.Fragment>
              );
            })
          : null}
        <EscolhaSegmentada rotulo={t("common.condicao", "Condição")} testId="conta-condicao" value={conta.condicao} onChange={(v) => mudar({ condicao: v })} opcoes={CONDICOES} />
        <SecaoParcelas form={form} resumo={resumo} ctx={ctx} setForm={setForm} />
        <ValorCalculado label={t("inventory.total", "Total ({{moeda}})", { moeda })} span={12} destaque valor={resumo.total ? formatarMoeda(resumo.total, c) : "—"} testId="conta-total" />
        {erroDe("total") ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta>{erroDe("total")}</B1TextoDeApoio> : null}
        {!venda && erroDe("parceiro") ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta role="alert">{t("inventory.escolhaOFornecedorDaEntradaParaGerar", "Escolha o fornecedor da entrada para gerar a conta.")}</B1TextoDeApoio> : null}
        {fora.map((t) => (
          <B1TextoDeApoio key={t} classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta role="alert" data-testid="conta-erro">{t}</B1TextoDeApoio>
        ))}
      </CartaoForm>
      <CartaoForm titulo={venda ? t("inventory.naturezaDaContaAReceber", "Natureza da conta a receber") : t("inventory.naturezaDaContaAPagar", "Natureza da conta a pagar")} testId="movimento-cartao-natureza">
        <SecaoRateio form={form} resumo={resumo} ctx={ctx} setForm={setForm} />
      </CartaoForm>
    </>
  );
}
