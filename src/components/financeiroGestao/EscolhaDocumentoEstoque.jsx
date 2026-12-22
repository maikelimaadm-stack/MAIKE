import React from "react";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { useCelular } from "@/components/common/MobileSheet";
import { conferirDocumento, detalheDoDocumento, rotuloDoDocumento } from "@/lib/vinculoEstoqueRegras";
import { listarEntradasEstoque } from "@/services/estoqueEntradasService";
import { listarSaidasEstoque } from "@/services/estoqueSaidasService";
import { t } from "@/lib/i18n";

/**
 * D-PROD-724 — escolhe o documento do Estoque que já moveu a mercadoria: a ENTRADA na compra, a SAÍDA na venda. A lista
 * traz só os documentos confirmados que ainda não têm lançamento e que contêm o primeiro produto dele; a busca é pelo
 * número, pela nota ou pelo produto. Embaixo, o que não combina (o servidor recusaria) e a quantidade diferente (ele
 * aceita e avisa), antes de enviar. No celular (D-PROD-725) o campo mostra só o número, e o detalhe vem escrito embaixo.
 * @param {{ empresaId: string|null, registro: any, value: any, onChange: (documento: any|null) => void, locale: string, desabilitado?: boolean, testId?: string }} props
 *   `value`: a linha da lista (`id`, `numero`, `itens`…) ou só `{ id, numero }`, quando o servidor apontou o documento
 */
export default function EscolhaDocumentoEstoque({ empresaId, registro, value, onChange, locale, desabilitado = false, testId = "documento-estoque" }) {
  const direcao = registro?.direcao;
  const venda = direcao === "RECEBER";
  const produtoId = (Array.isArray(registro?.itens) ? registro.itens : []).find((/** @type {any} */ i) => i?.tipo_item === "MERCADORIA")?.produto_id ?? null;
  const celular = useCelular();
  const nome = value ? rotuloDoDocumento(value, direcao) : "";
  const detalhe = value ? detalheDoDocumento(value, locale) : "";
  const { erro, avisos } = conferirDocumento(registro, value, { locale });
  return (
    <div className="b1 mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2 [--b1-colunas:1]">
      <SeletorPaginadoGestao
        rotulo={venda ? t("inventory.saidaDoEstoque", "Saída do Estoque") : t("inventory.entradaDoEstoque", "Entrada do Estoque")}
        obrigatorio
        span={12}
        testId={testId}
        chave={["estoque-para-ligar", empresaId, direcao, produtoId]}
        buscar={async ({ q, cursor, limit }) => {
          const filtros = { q, cursor, limit, produtoId, status: "CONFIRMADA", semLancamento: true };
          const pagina = await (venda ? listarSaidasEstoque(empresaId, filtros) : listarEntradasEstoque(empresaId, filtros));
          return { itens: pagina?.items ?? [], has_more: Boolean(pagina?.has_more), next_cursor: pagina?.next_cursor ?? null };
        }}
        value={value ? { id: String(value.id), rotulo: celular ? nome : [nome, detalhe].filter(Boolean).join(" · ") } : null}
        rotuloDaOpcao={(o) => rotuloDoDocumento(o, direcao)}
        detalheDaOpcao={(o) => detalheDoDocumento(o, locale)}
        textoSemOpcoes={venda ? t("inventory.nenhumaSaidaComEsteProdutoParaLigar", "Nenhuma saída com este produto para ligar.") : t("inventory.nenhumaEntradaComEsteProdutoParaLigar", "Nenhuma entrada com este produto para ligar.")}
        maiusculas={false}
        comNumero={false}
        readOnly={desabilitado}
        permitirLimpar
        erro={erro || undefined}
        onChange={onChange}
      />
      {celular && detalhe ? <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid={`${testId}-detalhe`}>{detalhe}</B1TextoDeApoio> : null}
      {avisos.map((a) => (
        <B1TextoDeApoio key={a} classeNoComputador="col-span-12 text-[12px] text-[var(--ds-aviso-texto)]" role="status" data-testid={`${testId}-aviso`}>
          {a}
        </B1TextoDeApoio>
      ))}
    </div>
  );
}
