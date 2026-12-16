import React from "react";
import CampoEscolhaCurta from "@/components/estoque/CampoEscolhaCurta";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoNumero, ValorCalculado } from "@/components/financeiroGestao/CamposLancamento";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { formatarReais } from "@/lib/estoqueConsultaRegras";
import { iconeDaAcao } from "@/lib/icones/iconesDoSistema";
import { useCelular } from "@/components/common/MobileSheet";
import { B1BotaoDeApoio, B1TextoDeApoio, B1TituloInterno } from "@/components/cadastro/base1/B1Linha";
import {
  CRITERIOS_DESPESA,
  LIMITES_DESPESA,
  LOCALE_DESPESA,
  MAX_DESPESAS,
  TIPOS_DESPESA,
  linhaVaziaDespesa,
  totalDasDespesas,
} from "@/lib/estoqueDespesasRegras";
import { listarFornecedoresDaEntrada } from "@/services/estoqueEntradasService";

const IconeNovo = iconeDaAcao("novo");
const IconeExcluir = iconeDaAcao("excluir");

/** @param {{ id: string, nome?: string } | null | undefined} o */
const opcaoSimples = (o) => (o ? { id: String(o.id), rotulo: String(o.nome ?? "") } : null);

/**
 * D-PROD-580 — as despesas da entrada (frete, seguro, imposto, descarga ou outra; D-PROD-576), dentro da grade de um
 * cartão do formulário. Cada despesa é um grupo da lista do sistema (fundo cinza, linha suave entre os grupos), com
 * Tipo e Rateio no menu suspenso padrão (no iPhone, o menu nativo), Valor, Descrição, Fornecedor e Documento
 * (opcionais: a fatura do frete pode ser de outro fornecedor). O servidor rateia entre os produtos e grava o custo.
 * @param {{ empresaId: string|null, linhas: any[], onMudar: (linhas: any[]) => void, erros: Record<string, string>, prefixo?: string }} props
 */
export default function CamposDespesasEntrada({ empresaId, linhas, onMudar, erros, prefixo = "entrada" }) {
  const mudar = (/** @type {number} */ i, /** @type {Record<string, any>} */ mudanca) => onMudar(linhas.map((l, j) => (j === i ? { ...l, ...mudanca } : l)));
  const total = totalDasDespesas(linhas);
  // Celular: o modelo de linhas do motor. Cada despesa é um título interno do cartão ("Despesa 1", com "Tirar" à
  // direita) e as linhas dos campos dela, no próprio cartão das despesas (sem cartão dentro de cartão).
  const celular = useCelular();
  return (
    <>
      <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]">
        Frete, seguro, imposto ou descarga entram no custo dos produtos, divididos pelo valor ou pela quantidade de cada um.
      </B1TextoDeApoio>
      {linhas.length ? (
        <ul className={celular ? "col-span-12 min-w-0" : "col-span-12 min-w-0 divide-y divide-[var(--ds-linha)] rounded-[var(--ds-r-campo)] bg-[var(--ds-bg)] px-3"} data-testid={`${prefixo}-despesas`}>
          {linhas.map((d, i) => {
            const p = `despesas.${i}.`;
            return (
              <li key={d.chave} className={celular ? "min-w-0" : "min-w-0 py-2.5"} data-testid={`${prefixo}-despesa-${i}`}>
                <B1TituloInterno
                  titulo={`Despesa ${i + 1}`}
                  acao={{ rotulo: "Tirar", tom: "erro", onClick: () => onMudar(linhas.filter((_, j) => j !== i)), ariaLabel: `Tirar a despesa ${i + 1}`, testId: `${prefixo}-despesa-${i}-remover` }}
                  noComputador={
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold">Despesa {i + 1}</span>
                      <button
                        type="button"
                        className="tb-btn tb-btn-icon"
                        onClick={() => onMudar(linhas.filter((_, j) => j !== i))}
                        aria-label={`Tirar a despesa ${i + 1}`}
                        data-testid={`${prefixo}-despesa-${i}-remover`}
                      >
                        {IconeExcluir ? <IconeExcluir size={16} aria-hidden /> : null}
                      </button>
                    </div>
                  }
                />
                <div className={celular ? "min-w-0" : "b1 mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2"}>
                  <CampoEscolhaCurta label="Tipo" value={d.tipo} onChange={(v) => mudar(i, { tipo: v })} options={[...TIPOS_DESPESA]} required error={erros[`${p}tipo`]} span={4} />
                  <CampoNumero
                    label="Valor (R$)"
                    value={d.valor}
                    onChange={(v) => mudar(i, { valor: v })}
                    locale={LOCALE_DESPESA}
                    limites={LIMITES_DESPESA}
                    casasMin={2}
                    required
                    error={erros[`${p}valor`]}
                    span={4}
                    testId={`${prefixo}-despesa-${i}-valor`}
                  />
                  <CampoEscolhaCurta label="Rateio" value={d.criterio} onChange={(v) => mudar(i, { criterio: v })} options={[...CRITERIOS_DESPESA]} required error={erros[`${p}criterio`]} span={4} />
                  <CampoTexto
                    label="Descrição"
                    value={d.descricao}
                    onChange={(v) => mudar(i, { descricao: v })}
                    maxLength={120}
                    span={12}
                    required={d.tipo === "OUTRA"}
                    error={erros[`${p}descricao`]}
                    keepCase
                    testId={`${prefixo}-despesa-${i}-descricao`}
                  />
                  <SeletorPaginadoGestao
                    rotulo="Fornecedor da despesa"
                    testId={`${prefixo}-despesa-${i}-fornecedor`}
                    chave={["estoque", "entrada-fornecedores", empresaId]}
                    buscar={({ q, cursor, limit }) => listarFornecedoresDaEntrada(empresaId, { q, cursor, limit })}
                    value={d.fornecedor}
                    onChange={(o) => mudar(i, { fornecedor: opcaoSimples(o) })}
                    permitirLimpar
                    span={8}
                  />
                  <CampoTexto
                    label="Documento"
                    value={d.documento_numero}
                    onChange={(v) => mudar(i, { documento_numero: v })}
                    maxLength={64}
                    span={4}
                    error={erros[`${p}documento_numero`]}
                    keepCase
                    testId={`${prefixo}-despesa-${i}-documento`}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {erros.despesas ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-erro)]" alerta>{erros.despesas}</B1TextoDeApoio> : null}
      <B1BotaoDeApoio
        rotulo="Adicionar despesa"
        comMais
        disabled={linhas.length >= MAX_DESPESAS}
        onClick={() => onMudar([...linhas, linhaVaziaDespesa()])}
        testId={`${prefixo}-adicionar-despesa`}
        noComputador={
          <div className="col-span-12 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              className="tb-btn"
              disabled={linhas.length >= MAX_DESPESAS}
              onClick={() => onMudar([...linhas, linhaVaziaDespesa()])}
              data-testid={`${prefixo}-adicionar-despesa`}
            >
              {IconeNovo ? <IconeNovo size={14} aria-hidden /> : null} Adicionar despesa
            </button>
          </div>
        }
      />
      {linhas.length ? (
        <ValorCalculado label="Total das despesas" valor={total ? formatarReais(total) : "—"} span={12} testId={`${prefixo}-despesas-total`} />
      ) : null}
    </>
  );
}
