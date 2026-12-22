import React from "react";
import CampoLotes from "@/components/estoque/CampoLotes";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { numeroNaTela } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

const CTL = "h-10 w-full min-w-0 rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] px-3 text-[14px] outline-none focus:border-[var(--ds-acento)]";

const quantidade = (/** @type {unknown} */ v) => {
  const n = Number(v);
  return Number.isFinite(n) ? numeroNaTela(n, { maximumFractionDigits: 4 }) : String(v ?? "");
};

/**
 * D-PROD-282 em todas as telas — o lote na CONFIRMAÇÃO do lançamento financeiro (o servidor só recebe o lote ali,
 * em `lotes_por_item`; o rascunho não guarda lote). Um bloco por efeito de estoque de produto que controla lote:
 *  - compra: "Lote do fabricante" (obrigatório) e "Validade" (obrigatória se o produto controla validade), como na
 *    entrada do Estoque;
 *  - venda: o `CampoLotes` (sugestão FEFO, escolher e dividir, vencido pede confirmação).
 * Produto sem lote: o bloco não aparece. Empilhado (cabe em 390 px).
 * @param {{
 *   empresaId: string|null|undefined, direcao: string, efeitos: any[], estado: Record<string|number, any>,
 *   onMudar: (itemOrdem: number, patch: Record<string, unknown>) => void, desabilitado?: boolean, pendencia?: string,
 *   aviso?: string, hoje?: string,
 * }} props
 * D-PROD-306 (retificação por substituição): `aviso` é uma linha sob o título (de onde vieram os campos); na venda,
 * `efeito.devolvidos` (`[{ lote_id, quantidade }]`) são as fatias que a versão anterior baixou e o estorno devolve.
 * D-PROD-568: a validade é o seletor de data padrão (dd/mm/aaaa; data do sistema no iPhone). Com `hoje` (dia da fazenda),
 * a validade já passada ganha um aviso embaixo — só aviso: quem decide é o servidor.
 */
export default function LotesDaConfirmacao({ empresaId, direcao, efeitos, estado, onMudar, desabilitado = false, pendencia = "", aviso = "", hoje = "" }) {
  const comLote = (efeitos ?? []).filter((e) => e?.controla_lote);
  if (!comLote.length) return null;
  const compra = direcao === "PAGAR";
  return (
    <section className="space-y-2 rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] p-3 text-[13px]" data-testid="confirmacao-lotes">
      <p className="font-semibold">{compra ? t("livestock.loteDaCompra", "Lote da compra") : t("livestock.loteDaVenda", "Lote da venda")}</p>
      {aviso ? <p className="text-[12px] text-[var(--ds-texto-2)]" data-testid="confirmacao-lotes-aviso">{aviso}</p> : null}
      {comLote.map((e) => {
        const n = e.item_ordem;
        const s = estado?.[n] ?? {};
        const titulo = (
          <p className="text-[12px] text-[var(--ds-texto-2)]">
            {tn("livestock.itemEm", "Item {{n}} · {{produto_nome}} · {{kg}} em {{local_nome}}", { n, produto_nome: e.produto_nome || t("livestock.produto", "Produto"), kg: quantidade(e.kg), local_nome: e.local_nome || t("livestock.deposito", "depósito") })}
          </p>
        );
        if (compra) {
          return (
            <div key={n} className="space-y-1" data-testid={`confirmacao-lote-${n}`}>
              {titulo}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="min-w-0 text-[12px]">
                  {t("livestock.loteDoFabricante", "Lote do fabricante *")}
                  <input
                    type="text"
                    className={CTL}
                    value={s.lote ?? ""}
                    maxLength={64}
                    disabled={desabilitado}
                    onChange={(ev) => onMudar(n, { lote: ev.target.value })}
                    aria-label={t("livestock.loteDoFabricanteDoItem", "Lote do fabricante do item {{n}}", { n })}
                    data-testid={`confirmacao-lote-${n}-lote`}
                  />
                </label>
                <label className="min-w-0 text-[12px]">
                  {tn("livestock.validade2", "Validade{{valor}}", { valor: e.controla_validade ? " *" : "" })}
                  <B1DatePicker
                    className={CTL}
                    value={s.validade ?? ""}
                    disabled={desabilitado}
                    onChange={(iso) => onMudar(n, { validade: iso })}
                    aria-label={t("livestock.validadeDoItem", "Validade do item {{n}}", { n })}
                    data-testid={`confirmacao-lote-${n}-validade`}
                  />
                  {hoje && s.validade && s.validade < hoje ? (
                    <span className="mt-1 block text-[var(--ds-aviso-texto)]" role="status" data-testid={`confirmacao-lote-${n}-validade-vencida`}>
                      {t("livestock.estaValidadeJaPassou", "Esta validade já passou.")}
                    </span>
                  ) : null}
                </label>
              </div>
            </div>
          );
        }
        return (
          <div key={n} className="space-y-1" data-testid={`confirmacao-lote-${n}-item`}>
            {titulo}
            <CampoLotes
              empresaId={empresaId}
              produto={{ id: e.produto_id, controla_lote: true, controla_validade: e.controla_validade === true }}
              localId={e.local_estoque_id}
              quantidade={Number(e.kg)}
              lotes={s.lotes}
              confirmaVencido={s.confirmaVencido}
              loteVencido={s.loteVencido}
              erroLote={s.erroLote}
              devolvidos={e.devolvidos ?? null}
              onMudar={(patch) => onMudar(n, patch)}
              desabilitado={desabilitado}
              className=""
              testId={`confirmacao-lote-${n}`}
            />
          </div>
        );
      })}
      {pendencia ? (
        <p className="text-[12px] text-[var(--ds-erro)]" role="alert" data-testid="confirmacao-lotes-pendencia">{pendencia}</p>
      ) : null}
    </section>
  );
}
