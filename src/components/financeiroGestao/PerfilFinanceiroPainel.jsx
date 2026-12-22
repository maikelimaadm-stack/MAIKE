import React, { useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { B1CartaoCampos, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { AvisoGestao, CampoSelect, SecaoForm } from "@/components/gestao/GestaoFormParts";
import { formatarMoeda } from "@/lib/dinheiroDecimal";
import { sugestaoDoPais } from "@/lib/regional/paises";
import { PERFIL_PADRAO, ROTULO_LOCALE, ROTULO_PAIS } from "@/services/operacaoFinanceiraService";

import { B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { t, tn } from "@/lib/i18n";
/**
 * Perfil financeiro da empresa (§2.1/§8.6): país (só metadado, sem efeito
 * fiscal), moeda (fixa depois do 1º lançamento) e formato de números/datas.
 * Sem perfil não há lançamento. Só o administrador grava; os demais veem o
 * aviso. Padrões EXPLICADOS: Brasil, Real (BRL) e português do Brasil.
 * Desenho do motor Base1 (D-PROD-172): cartão de campos, campos de escolha do
 * motor e os botões verde/cinza do rodapé dos formulários.
 *
 * @param {{
 *   catalogo: { moedas: Array<{ codigo: string, casas: number }>, paises: string[], locales: string[] },
 *   perfilAtual?: { pais: string, moeda: string, locale: string } | null,
 *   podeEditar: boolean,
 *   onSalvar: (dados: { pais: string, moeda: string, locale: string }) => void,
 *   salvando?: boolean,
 *   erro?: string|null,
 *   onFechar?: (() => void) | null,
 * }} props
 */
export default function PerfilFinanceiroPainel({ catalogo, perfilAtual = null, podeEditar, onSalvar, salvando = false, erro = null, onFechar = null }) {
  const [pais, setPais] = useState(perfilAtual?.pais ?? PERFIL_PADRAO.pais);
  const [moeda, setMoeda] = useState(perfilAtual?.moeda ?? PERFIL_PADRAO.moeda);
  const [locale, setLocale] = useState(perfilAtual?.locale ?? PERFIL_PADRAO.locale);
  const casas = catalogo.moedas.find((m) => m.codigo === moeda)?.casas ?? 2;
  const exemplo = formatarMoeda(casas > 0 ? "1234.5" : "1234", { locale, moeda, casas });
  const novo = !perfilAtual;

  if (!podeEditar) {
    return (
      <AvisoGestao testId="perfil-financeiro-aviso">
        {novo
          ? t("finance.estaEmpresaAindaNaoTemPerfilFinanceiro", "Esta empresa ainda não tem perfil financeiro (país, moeda e formato). Peça ao administrador da fazenda para configurá-lo; sem ele não há lançamentos.")
          : t("finance.somenteOAdministradorDaFazendaAlteraO", "Somente o administrador da fazenda altera o perfil financeiro.")}
      </AvisoGestao>
    );
  }

  return (
    <section data-testid="perfil-financeiro-painel" aria-label={t("finance.configurarPerfilFinanceiroDaEmpresa", "Configurar perfil financeiro da empresa")} className="cadastro-b1 mb-2">
      <form
        data-densidade={DENSIDADE_BASE1}
        className="b1 mg-b1-form-grid b1-form-embutido"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!salvando) onSalvar({ pais, moeda, locale });
        }}
      >
        <B1CartaoCampos>
          <SecaoForm titulo={novo ? t("finance.configurarPerfilFinanceiroDaEmpresa", "Configurar perfil financeiro da empresa") : t("finance.perfilFinanceiroDaEmpresa", "Perfil financeiro da empresa")} />
          <div className="col-span-12">
            <AvisoGestao tone="blue">
              {!novo ? <span className="mb-1 block font-semibold">{t("finance.paisEFormatoPodemMudarAMoeda", "País e formato podem mudar; a moeda fica fixa depois do primeiro lançamento.")}</span> : null}
              {t("finance.padraoSugeridoBrasilRealBrlEPortugues", "Padrão sugerido: Brasil, Real (BRL) e português do Brasil — o comum para fazendas no Brasil. O país é só informativo (sem efeito fiscal); a moeda vale para todos os lançamentos desta empresa e não pode ser trocada depois que houver lançamentos; o formato define como números e datas aparecem e são digitados.")}
            </AvisoGestao>
          </div>
          <CampoSelect
            label={t("finance.pais", "País")}
            span={4}
            value={pais}
            onChange={(/** @type {string} */ p) => {
              setPais(p);
              // D-PROD-711: na primeira configuração o país sugere a moeda e o formato; os dois continuam livres.
              const sugestao = novo ? sugestaoDoPais(p) : null;
              if (sugestao) {
                setMoeda(sugestao.moeda);
                setLocale(sugestao.locale);
              }
            }}
            options={catalogo.paises.map((p) => ({ value: p, label: ROTULO_PAIS[/** @type {keyof typeof ROTULO_PAIS} */ (p)] ?? p }))}
          />
          <CampoSelect
            label={t("finance.moeda", "Moeda")}
            span={4}
            value={moeda}
            onChange={setMoeda}
            options={catalogo.moedas.map((m) => ({ value: m.codigo, label: `${m.codigo} (${m.casas} ${m.casas === 1 ? "casa" : "casas"})` }))}
          />
          <CampoSelect
            label={t("finance.formatoDeNumerosEDatas", "Formato de números e datas")}
            span={4}
            value={locale}
            onChange={setLocale}
            options={catalogo.locales.map((l) => ({ value: l, label: ROTULO_LOCALE[/** @type {keyof typeof ROTULO_LOCALE} */ (l)] ?? l }))}
          />
          <B1TextoDeApoio classeNoComputador="col-span-12 text-[13px] text-[var(--ds-texto-2)]" data-testid="perfil-exemplo">
            {pais === "BR" && moeda === "BRL" ? tn("finance.exemploPixFicaDisponivelComoFormaDe", "Exemplo: {{exemplo}}. Pix fica disponível como forma de pagamento.", { exemplo }) : tn("finance.exemploPixSoExisteParaBrasilCom", "Exemplo: {{exemplo}}. Pix só existe para Brasil com Real.", { exemplo })}
          </B1TextoDeApoio>
          {erro ? (
            <p role="alert" className="col-span-12 rounded-lg !rounded-[var(--ds-r-card)] border border-[var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)] p-2 text-[13px] text-[var(--ds-erro)]">
              {erro}
            </p>
          ) : null}
          <div className="col-span-12 flex flex-wrap items-center justify-end gap-1">
            {onFechar ? (
              <button type="button" className="tb-btn tb-btn-gray" onClick={onFechar} disabled={salvando}>
                <X className="h-4 w-4" aria-hidden />
                {t("common.fechar", "Fechar")}
              </button>
            ) : null}
            <button type="submit" className="tb-btn tb-btn-green" disabled={salvando} data-testid="botao-confirmar-perfil">
              {salvando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
              {novo ? t("finance.confirmarPerfil", "Confirmar perfil") : t("finance.salvarPerfil", "Salvar perfil")}
            </button>
          </div>
        </B1CartaoCampos>
      </form>
    </section>
  );
}
