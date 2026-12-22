import React, { useState } from "react";
import { Plus, X } from "lucide-react";
import { notifyWarning } from "@/lib/maikeNotify";
import { AvisoGestao, CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { listarOpcoesBem } from "@/services/bemPatrimonialService";
import { SELO_UNIDADE_DO_PRODUTO, UNIDADES_ESTOQUE_TANQUE, unidadeEfetivaDoEstoque } from "@/lib/patrimonioDominio";
import { LIMITES_BEM, LIMITE_PRODUTOS_POR_TANQUE, LIMITE_TANQUES_ATIVOS, LOCALE_BEM, novaChave, produtoDoTanque } from "@/components/patrimonio/bemFormulario";
import { B1BotaoDeApoio, B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { t, tn } from "@/lib/i18n";

/** @typedef {import('./bemFormulario').TanqueForm} TanqueForm */
/** @typedef {import('./bemFormulario').ProdutoDoTanque} ProdutoDoTanque */
/** @typedef {{ indice: number, produto_id: string, reason: string }} ProdutoRecusado */

/** Nome do tanque para leitores de tela: o identificador ou o número da linha. @param {TanqueForm} t @param {number} i */
const nomeDoTanque = (t, i) => t.identificador.trim() || String(i + 1);

/**
 * Selo da unidade de estoque do Produto ("L", "kg"; SACO = "kg · saco", porque o
 * saco guarda o estoque em quilos); outra (legada) vai como veio.
 * @param {string|null} u
 */
const seloDaUnidade = (u) => (u ? /** @type {Record<string, string>} */ (SELO_UNIDADE_DO_PRODUTO)[u] ?? u : "?");

/** Filtro de unidade do seletor (achado D8; D-PROD-169 com os sacos): Todos (padrão), Litros, Quilos, Sacos. */
const OPCOES_FILTRO_UNIDADE = [
  { value: "TODAS", get label() { return t("common.todos", "Todos"); } },
  { value: "L", get label() { return t("common.litrosL", "Litros (L)"); } },
  { value: "KG", get label() { return t("common.quilosKg", "Quilos (kg)"); } },
  { value: "SACO", get label() { return t("machinery.sacosEstoqueEmKg", "Sacos (estoque em kg)"); } },
];

/** Motivo por que um Produto aceito já não serve (riscado na tela). */
const MOTIVO_RECUSA = /** @type {Record<string, string>} */ ({
  get inativo() { return t("activities.inativo", "inativo"); },
  get outra_empresa() { return t("machinery.outraFazenda", "outra fazenda"); },
  get unidade_incompativel() { return t("machinery.unidadeNaoAceita", "unidade não aceita"); },
  get inexistente() { return t("machinery.naoEstaMaisDisponivel", "não está mais disponível"); },
});

/**
 * Motivo de recusa de um Produto aceito: o que o servidor apontou no último
 * envio (422 `TANQUE_PRODUTO_INVALIDO`, inclusive "outra fazenda") ou o que o
 * detalhe já mostra (Produto inativo; unidade fora de L, KG e SACO). `null` = serve.
 * @param {ProdutoDoTanque} p @param {ProdutoRecusado|null} recusa
 */
const motivoDoProduto = (p, recusa) => {
  if (recusa && recusa.produto_id === p.id) return MOTIVO_RECUSA[recusa.reason] ?? t("machinery.recusado", "recusado");
  if (!p.ativo) return MOTIVO_RECUSA.inativo;
  if (!p.unidade || !UNIDADES_ESTOQUE_TANQUE.includes(p.unidade)) return MOTIVO_RECUSA.unidade_incompativel;
  return null;
};

/**
 * Tanques de máquinas, veículos e equipamentos (D-PROD-157; D-PROD-162;
 * D-PROD-169): identificador, capacidade em litros, observação e os **Produtos
 * aceitos** — Produtos ativos do estoque DESTA fazenda, em QUALQUER unidade de
 * estoque (litros `L`, quilos `KG` ou sacos `SACO`), escolhidos por um seletor
 * paginado (busca por nome/código no servidor, selo da unidade de estoque em
 * cada opção — o SACO aparece em kg —, filtro opcional Litros | Quilos | Sacos
 * | Todos). Até 20 por tanque (P-02). Tanque sem Produto pode ser gravado: a
 * tela avisa que ele não pode ser abastecido (P-01). Produto em quilos ou em
 * sacos aceito: aviso de que no abastecimento se digita kg (achado D8).
 *
 * Produto aceito que ficou inativo, de outra fazenda ou fora de L/KG/SACO aparece
 * riscado com o motivo e pode ser retirado (o "outra fazenda" vem do 422 do
 * servidor, que aponta o Produto: `recusa`).
 *
 * Tanque já gravado NUNCA sai da lista: ele é inativado (e pode ser reativado);
 * só o tanque novo, ainda não gravado, pode ser tirado. Até 10 tanques ativos.
 * Nada aqui calcula consumo nem mexe em estoque.
 *
 * @param {{
 *   tanques: TanqueForm[],
 *   onChange: (atualizar: (atual: TanqueForm[]) => TanqueForm[]) => void,
 *   readOnly: boolean,
 *   erros: Record<string, string>,
 *   limparErro: (chave: string) => void,
 *   empresaId: string|null,
 *   podeListarProdutos?: boolean,
 *   recusa?: ProdutoRecusado|null,
 *   onRetirarRecusado?: () => void,
 * }} props
 */
export default function TanquesBem({ tanques, onChange, readOnly, erros, limparErro, empresaId, podeListarProdutos = true, recusa = null, onRetirarRecusado = undefined }) {
  const [filtros, setFiltros] = useState(/** @type {Record<string, string>} */ ({}));
  const ativos = tanques.filter((t) => t.ativo).length;

  /** @param {string} chave @param {Partial<TanqueForm>} mudanca */
  const alterar = (chave, mudanca) => onChange((atual) => atual.map((t) => (t.chave === chave ? { ...t, ...mudanca } : t)));

  const adicionar = () => {
    if (ativos >= LIMITE_TANQUES_ATIVOS) {
      notifyWarning(t("common.atencao", "Atenção"), t("machinery.umBemPodeTerNoMaximoTanques", "Um bem pode ter no máximo {{LIMITE_TANQUES_ATIVOS}} tanques ativos.", { LIMITE_TANQUES_ATIVOS }));
      return;
    }
    onChange((atual) => [...atual, { chave: novaChave("tanque"), id: null, identificador: "", capacidade: "", observacao: "", ativo: true, produtos: [] }]);
    limparErro("tanques");
  };

  /** @param {TanqueForm} tt */
  const alternarSituacao = (tt) => {
    if (!tt.ativo && ativos >= LIMITE_TANQUES_ATIVOS) {
      notifyWarning(t("common.atencao", "Atenção"), t("machinery.umBemPodeTerNoMaximoTanques", "Um bem pode ter no máximo {{LIMITE_TANQUES_ATIVOS}} tanques ativos.", { LIMITE_TANQUES_ATIVOS }));
      return;
    }
    alterar(tt.chave, { ativo: !tt.ativo });
    limparErro("tanques");
  };

  /** Os erros (e a marca do servidor) são por linha: tirar uma linha desalinha os índices, então saem todos. @param {string} chave */
  const tirar = (chave) => {
    onChange((atual) => atual.filter((t) => t.chave !== chave));
    limparErro("tanques");
    if (recusa) onRetirarRecusado?.();
  };

  /** @param {TanqueForm} tt @param {number} i @param {any} opcao */
  const aceitar = (tt, i, opcao) => {
    const produto = produtoDoTanque(opcao);
    if (!produto) return;
    onChange((atual) =>
      atual.map((x) => {
        if (x.chave !== tt.chave || x.produtos.some((p) => p.id === produto.id)) return x;
        if (x.produtos.length >= LIMITE_PRODUTOS_POR_TANQUE) return x;
        return { ...x, produtos: [...x.produtos, produto] };
      }),
    );
    if (tt.produtos.length >= LIMITE_PRODUTOS_POR_TANQUE) notifyWarning(t("common.atencao", "Atenção"), t("machinery.umTanqueAceitaNoMaximoProdutos", "Um tanque aceita no máximo {{LIMITE_PRODUTOS_POR_TANQUE}} Produtos.", { LIMITE_PRODUTOS_POR_TANQUE }));
    limparErro(`tanques.${i}.produtos`);
  };

  /** @param {TanqueForm} t @param {number} i @param {string} produtoId */
  const retirar = (t, i, produtoId) => {
    alterar(t.chave, { produtos: t.produtos.filter((p) => p.id !== produtoId) });
    limparErro(`tanques.${i}.produtos`);
    if (recusa && recusa.indice === i && recusa.produto_id === produtoId) onRetirarRecusado?.();
  };

  return (
    <div className="mg-b1-form-grid col-span-12 grid grid-cols-12 gap-x-3 gap-y-2" data-testid="bem-tanques">
      {tanques.length === 0 ? <B1TextoDeApoio classeNoComputador="col-span-12 text-xs text-[var(--ds-texto-2)]">{t("machinery.nenhumTanque", "Nenhum tanque.")}</B1TextoDeApoio> : null}
      {tanques.map((tt, i) => {
        const nome = nomeDoTanque(tt, i);
        const travado = readOnly || !tt.ativo;
        const filtro = filtros[tt.chave] ?? "TODAS";
        const cheio = tt.produtos.length >= LIMITE_PRODUTOS_POR_TANQUE;
        const recusaDaLinha = recusa && recusa.indice === i ? recusa : null;
        const temKg = tt.produtos.some((p) => unidadeEfetivaDoEstoque(p.unidade) === "KG");
        return (
          <div key={tt.chave} className="col-span-12 grid grid-cols-12 gap-x-3 gap-y-2 rounded-lg !rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] p-2" data-testid={`bem-tanque-${i}`}>
            <div className="col-span-12 flex min-h-8 flex-wrap items-center gap-2 text-[13px]">
              <span className="min-w-0 flex-1 break-words font-medium uppercase">
                {tn("machinery.tanque2", "Tanque {{i}}", { i: i + 1 })}
                {!tt.ativo ? <span className="ml-2 normal-case text-[11px] text-[var(--ds-aviso-texto)]">{t("machinery.inativo", "(inativo)")}</span> : null}
              </span>
              {!readOnly && tt.id ? (
                <button
                  type="button"
                  aria-label={(tt.ativo ? t("machinery.inativarOTanque", "Inativar o tanque {{nome}}", { nome }) : t("machinery.reativarOTanque", "Reativar o tanque {{nome}}", { nome }))}
                  onClick={() => alternarSituacao(tt)}
                  className="min-h-8 rounded-full border border-[var(--ds-borda)] bg-[var(--ds-superficie)] px-3 text-xs font-medium [@media(pointer:coarse)]:min-h-11"
                >
                  {tt.ativo ? t("machinery.inativarTanque", "Inativar tanque") : t("machinery.reativarTanque", "Reativar tanque")}
                </button>
              ) : null}
              {!readOnly && !tt.id ? (
                <button
                  type="button"
                  aria-label={t("machinery.tirarOTanqueAindaNaoGravado", "Tirar o tanque {{nome}} (ainda não gravado)", { nome })}
                  onClick={() => tirar(tt.chave)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--ds-borda)] [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
                >
                  <X aria-hidden size={14} />
                </button>
              ) : null}
            </div>
            <CampoTexto
              label={t("machinery.identificador", "Identificador")}
              required
              span={4}
              value={tt.identificador}
              onChange={(v) => {
                alterar(tt.chave, { identificador: v });
                limparErro(`tanques.${i}.identificador`);
              }}
              readOnly={travado}
              maxLength={40}
              placeholder={t("machinery.exPrincipal", "Ex.: Principal")}
              error={erros[`tanques.${i}.identificador`]}
            />
            <CampoNumero
              label={t("machinery.capacidade", "Capacidade")}
              sufixo="L"
              value={tt.capacidade}
              onChange={(v) => {
                alterar(tt.chave, { capacidade: v });
                limparErro(`tanques.${i}.capacidade`);
              }}
              locale={LOCALE_BEM}
              limites={LIMITES_BEM.MEDIDA}
              readOnly={travado}
              required
              span={4}
              error={erros[`tanques.${i}.capacidade`] || null}
              testId={`bem-tanque-capacidade-${i}`}
            />
            <CampoTexto label={t("machinery.observacao", "Observação")} span={4} value={tt.observacao} onChange={(v) => alterar(tt.chave, { observacao: v })} readOnly={travado} maxLength={255} />

            <div className="col-span-12 min-w-0" data-testid={`bem-tanque-produtos-${i}`}>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-texto-2)]">
                {t("machinery.produtosAceitos", "Produtos aceitos")} <span className="font-normal normal-case">{tn("machinery.de", "({{nProdutos}} de {{LIMITE_PRODUTOS_POR_TANQUE}})", { nProdutos: tt.produtos.length, LIMITE_PRODUTOS_POR_TANQUE })}</span>
              </p>
              {tt.produtos.length ? (
                <ul className="flex flex-wrap gap-1.5" aria-label={t("machinery.produtosAceitosDoTanque", "Produtos aceitos do tanque {{nome}}", { nome })}>
                  {tt.produtos.map((p) => {
                    const motivo = motivoDoProduto(p, recusaDaLinha);
                    return (
                      <li
                        key={p.id}
                        className={`inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border px-3 text-[12px] ${
                          motivo ? "border-[var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] text-[var(--ds-aviso-texto)]" : "border-[var(--ds-borda)] bg-[var(--ds-superficie)]"
                        }`}
                        data-testid={`bem-tanque-${i}-produto-${p.id}`}
                        data-motivo={motivo ?? undefined}
                      >
                        <span className={`min-w-0 break-words uppercase ${motivo ? "line-through" : ""}`}>{p.rotulo || t("machinery.produto", "Produto")}</span>
                        <span className="rounded-full bg-[var(--ds-superficie-2)] px-1 text-[10px] font-semibold normal-case text-[var(--ds-texto-2)]">{seloDaUnidade(p.unidade)}</span>
                        {motivo ? <span className="text-[11px] normal-case">({motivo})</span> : null}
                        {!travado ? (
                          <button
                            type="button"
                            aria-label={t("machinery.tirarDosProdutosAceitosDoTanque", "Tirar {{rotulo}} dos Produtos aceitos do tanque {{nome}}", { rotulo: p.rotulo || t("machinery.oProduto", "o Produto"), nome })}
                            onClick={() => retirar(tt, i, p.id)}
                            // D-PROD-568: o desenho fica em 24 px; a área de toque (o ::after) chega a 44 px.
                            className="relative inline-flex h-6 w-6 items-center justify-center rounded-full after:absolute after:-inset-2.5 after:content-['']"
                          >
                            <X aria-hidden size={12} />
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              {!tt.produtos.length && tt.ativo ? (
                <p className="mt-1 text-[11px] text-[var(--ds-aviso-texto)]" role="status" data-testid={`bem-tanque-sem-produto-${i}`}>
                  {t("machinery.esteTanqueNaoPodeSerAbastecidoAte", "Este tanque não pode ser abastecido até ter um Produto aceito.")}
                </p>
              ) : null}
              {temKg ? (
                <p className="mt-1 text-[11px] text-[var(--ds-texto-2)]" data-testid={`bem-tanque-aviso-kg-${i}`}>
                  {t("machinery.produtoEmQuilosOuEmSacosTem", "Produto em quilos ou em sacos tem estoque em quilos: no abastecimento digita-se kg, não sacos nem os litros da bomba.")}
                </p>
              ) : null}
              {erros[`tanques.${i}.produtos`] ? (
                <p className="mt-1 text-[11px] text-[var(--ds-erro)]" role="alert">
                  {erros[`tanques.${i}.produtos`]}
                </p>
              ) : null}
            </div>
            {!travado && podeListarProdutos && !cheio ? (
              <>
                <SeletorPaginadoGestao
                  rotulo={t("machinery.aceitarProduto", "Aceitar Produto")}
                  testId={`bem-tanque-seletor-produto-${i}`}
                  chave={["patrimonio", "produtos-tanque", empresaId, filtro]}
                  buscar={({ q, cursor, limit }) =>
                    listarOpcoesBem("produtos", empresaId, { q, cursor, limit, unidade: filtro === "TODAS" ? null : /** @type {'L'|'KG'|'SACO'} */ (filtro) })
                  }
                  value={null}
                  onChange={(o) => aceitar(tt, i, o)}
                  detalheDaOpcao={(o) => {
                    const codigo = typeof o?.codigo_interno === "string" && o.codigo_interno ? `${o.codigo_interno} · ` : "";
                    const jaAceito = tt.produtos.some((p) => p.id === String(o?.id)) ? t("machinery.jaAceito", " · já aceito") : "";
                    return `${codigo}${seloDaUnidade(o?.unidade_principal_estoque ?? null)}${jaAceito}`;
                  }}
                  textoVazio={t("machinery.escolhaUmProdutoParaAceitar", "— Escolha um Produto para aceitar —")}
                  span={8}
                />
                <CampoSelect
                  label={t("common.unidade", "Unidade")}
                  value={filtro}
                  onChange={(v) => setFiltros((f) => ({ ...f, [tt.chave]: v || "TODAS" }))}
                  options={OPCOES_FILTRO_UNIDADE}
                  span={4}
                />
              </>
            ) : null}
            {!travado && cheio ? (
              <B1TextoDeApoio classeNoComputador="col-span-12 text-[11px] text-[var(--ds-texto-2)]" role="status">
                {tn("machinery.limiteDeProdutosAceitosNesteTanqueTire", "Limite de {{LIMITE_PRODUTOS_POR_TANQUE}} Produtos aceitos neste tanque: tire um para aceitar outro.", { LIMITE_PRODUTOS_POR_TANQUE })}
              </B1TextoDeApoio>
            ) : null}
            {!travado && !podeListarProdutos ? (
              <B1TextoDeApoio classeNoComputador="col-span-12 text-[11px] text-[var(--ds-texto-2)]" role="status">
                {t("machinery.voceNaoTemPermissaoParaEscolherOs", "Você não tem permissão para escolher os Produtos aceitos (cadastrar ou editar bens).")}
              </B1TextoDeApoio>
            ) : null}
          </div>
        );
      })}
      {erros.tanques ? (
        <B1TextoDeApoio classeNoComputador="col-span-12 text-[11px] text-[var(--ds-erro)]" alerta role="alert">
          {erros.tanques}
        </B1TextoDeApoio>
      ) : null}
      {!readOnly && tanques.length ? (
        <div className="col-span-12">
          <AvisoGestao tone="blue" testId="bem-tanques-nota">
            {t("machinery.osProdutosAceitosVemDoEstoqueDesta", "Os Produtos aceitos vêm do estoque desta fazenda, em qualquer unidade (litros, quilos ou sacos). O abastecimento baixa do estoque exatamente a quantidade digitada, na unidade de estoque do Produto (litros para L; quilos para KG e SACO); a capacidade do tanque só é conferida para Produto em litros.")}
          </AvisoGestao>
        </div>
      ) : null}
      {!readOnly && ativos < LIMITE_TANQUES_ATIVOS ? (
        <div className="col-span-12">
          <B1BotaoDeApoio
            rotulo={t("machinery.adicionarTanque", "Adicionar tanque")}
            onClick={adicionar}
            comMais
            noComputador={
              <button
                type="button"
                onClick={adicionar}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--ds-borda)] bg-[var(--ds-superficie)] px-4 text-[13px] font-medium"
              >
                <Plus aria-hidden size={14} />
                {t("machinery.adicionarTanque", "Adicionar tanque")}
              </button>
            }
          />
        </div>
      ) : null}
    </div>
  );
}
