import React from "react";
import { DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";
import { B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { AvisoGestao, CampoSelect, CartaoForm } from "@/components/gestao/GestaoFormParts";
import { CampoDia, CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import CampoLotes from "@/components/estoque/CampoLotes";
import { lerNumeroLocal } from "@/lib/dinheiroDecimal";
import { mensagemErroAbastecimento } from "@/lib/patrimonioErros";
import { LIMITES_ABASTECIMENTO, LOCALE_ABASTECIMENTO, formatarDiaAbastecimento, formatarLeitura, medidorExigeLeitura, rotuloDoBem } from "@/lib/abastecimentoRegras";
import { LIMITE_OBSERVACAO, areasDoSetor, atividadesDaMaquina, combustivelDo, escolherAtividade, escolherCombustivel, escolherMaquina, escolherSetor, lugarDaAtividade } from "@/lib/abastecimentoLancamento";
import { t } from "@/lib/i18n";

export const FORMULARIO_LANCAMENTO_ID = "formulario-lancamento-abastecimento";

const ROTULO_DO_MEDIDOR = /** @type {Record<string, string>} */ ({
  get HORIMETRO() { return t("machinery.horimetroH", "Horímetro (h)"); },
  get ODOMETRO() { return t("machinery.odometroKm", "Odômetro (km)"); },
  get CICLOS() { return t("machinery.contadorDeCiclos", "Contador de ciclos"); },
});

/** @param {{ texto: string|undefined, alerta?: boolean, testId?: string }} props */
const Apoio = ({ texto, alerta = false, testId = undefined }) =>
  texto ? (
    <B1TextoDeApoio classeNoComputador={`col-span-12 -mt-1 min-w-0 break-words text-[12px] ${alerta ? "text-[var(--ds-erro)]" : "text-[var(--ds-texto-2)]"}`} alerta={alerta} data-testid={testId}>
      {texto}
    </B1TextoDeApoio>
  ) : null;

/**
 * O formulário único do abastecimento (D-PROD-760), o mesmo no menu e no mapa: data, responsável, máquina, atividade,
 * setor e área; depois o medidor, o combustível, de onde saiu, a quantidade e se completou o tanque. No mapa a máquina, a
 * atividade, o setor e a área já vêm escolhidos e travados. Os campos criados no MAK Studio, se houver, ficam num cartão no fim. O estado e a gravação são de `useLancamentoAbastecimento`.
 * @param {{ lancamento: ReturnType<typeof import("@/hooks/useLancamentoAbastecimento").useLancamentoAbastecimento>, empresaId: string, hoje: string }} props
 */
export default function LancamentoAbastecimento({ lancamento, empresaId, hoje }) {
  const { form, mudar, conferirLeitura, erros, opcoes, opcoesQuery, ultima, tipoMedidor, unidadeMedidor, gravar, corrigindo, daAtividade, registro, mais, maisRef } = lancamento;
  const produto = combustivelDo(form, opcoes);
  const depositos = produto?.depositos ?? [];
  const atividades = atividadesDaMaquina(form, opcoes);
  const areas = areasDoSetor(form, opcoes);
  const lugarTravado = lugarDaAtividade(form, opcoes);
  const contador = medidorExigeLeitura(tipoMedidor);
  const emQuilos = produto?.unidade === "KG";
  const quantidade = lerNumeroLocal(form.quantidade, LOCALE_ABASTECIMENTO, LIMITES_ABASTECIMENTO.QUANTIDADE);
  const doId = (/** @type {any[]} */ lista) => lista.map((x) => ({ value: String(x.id), label: String(x.nome ?? "") }));
  /** Duas atividades iguais se separam pela área. @param {any} a */
  const nomeDaAtividade = (a) => (a.area_nome ? `${a.nome} · ${a.area_nome}` : String(a.nome ?? ""));

  if (opcoesQuery.isError && !opcoesQuery.data) {
    return (
      <AvisoGestao testId="lancamento-abastecimento-erro">
        {mensagemErroAbastecimento(opcoesQuery.error, t("machinery.naoFoiPossivelAbrirOLancamento", "Não foi possível abrir o lançamento."))}{" "}
        <button type="button" className="underline" onClick={() => opcoesQuery.refetch()}>
          {t("common.tentarNovamente", "Tentar novamente")}
        </button>
      </AvisoGestao>
    );
  }
  if (!opcoesQuery.data) {
    return (
      <p role="status" className="p-3 text-[13px] text-[var(--ds-texto-2)]" data-testid="lancamento-abastecimento-carregando">
        {t("machinery.carregando", "Carregando…")}
      </p>
    );
  }

  return (
    <CadastroFormShell embedded title={corrigindo ? t("machinery.corrigirAbastecimento", "Corrigir abastecimento") : t("machinery.novoAbastecimento", "Novo abastecimento")}>
      <div className="mg-b1-record-form">
        <form
          id={FORMULARIO_LANCAMENTO_ID}
          onSubmit={(ev) => {
            ev.preventDefault();
            gravar();
          }}
          className="b1 mg-b1-form-grid mk-gf__cartoes w-full min-h-0"
          noValidate
          data-testid="lancamento-abastecimento"
          data-densidade={DENSIDADE_BASE1}
        >
          <CartaoForm titulo={t("machinery.maquinaEAtividade", "Máquina e atividade")} testId="lancamento-cartao-maquina">
            <CampoDia
              label={t("machinery.data", "Data")}
              value={form.data_operacional}
              onChange={(v) => mudar((f) => ({ ...f, data_operacional: v }), ["data_operacional", "medidor_leitura"])}
              max={hoje}
              required
              span={6}
              error={erros.data_operacional}
              testId="lancamento-data"
            />
            <CampoSelect
              label={t("machinery.responsavel", "Responsável")}
              value={form.responsavel_id}
              onChange={(v) => mudar((f) => ({ ...f, responsavel_id: v, responsavel_sugerido: false }), ["responsavel_id"])}
              options={doId(opcoes.responsaveis)}
              placeholder={t("common.escolher", "Escolher")}
              required={opcoes.responsaveis.length > 0}
              readOnly={!opcoes.responsaveis.length}
              span={6}
              error={erros.responsavel_id}
              dica={opcoes.responsaveis.length ? undefined : t("machinery.cadastreOFuncionarioEmParceiros", "Cadastre o funcionário em Parceiros.")}
            />
            <CampoSelect
              label={t("machinery.maquina", "Máquina")}
              value={form.bem_id}
              onChange={(v) => mudar((f) => escolherMaquina(f, opcoes, v), ["bem_id", "maquina_servico_id", "setor_id", "area_id", "medidor_leitura"])}
              options={opcoes.maquinas.map((m) => ({ value: String(m.id), label: rotuloDoBem(m) }))}
              placeholder={t("common.escolher", "Escolher")}
              required
              readOnly={daAtividade}
              span={12}
              error={erros.bem_id}
            />
            <CampoSelect
              label={t("machinery.atividade", "Atividade")}
              value={form.maquina_servico_id}
              onChange={(v) => mudar((f) => escolherAtividade(f, opcoes, v), ["maquina_servico_id", "setor_id", "area_id"])}
              options={atividades.map((a) => ({ value: String(a.maquina_servico_id), label: nomeDaAtividade(a) }))}
              placeholder={form.bem_id && !atividades.length ? t("machinery.nenhumaAtividadeAberta", "Nenhuma atividade aberta") : t("machinery.nenhuma", "Nenhuma")}
              readOnly={daAtividade || !atividades.length}
              span={12}
              error={erros.maquina_servico_id}
            />
            <CampoSelect
              label={t("machinery.setor", "Setor")}
              value={form.setor_id}
              onChange={(v) => mudar((f) => escolherSetor(f, opcoes, v), ["setor_id", "area_id"])}
              options={doId(opcoes.setores)}
              placeholder={t("machinery.nenhum", "Nenhum")}
              readOnly={lugarTravado}
              span={6}
              error={erros.setor_id}
            />
            <CampoSelect
              label={t("machinery.area", "Área")}
              value={form.area_id}
              onChange={(v) => mudar((f) => ({ ...f, area_id: v }), ["area_id"])}
              options={doId(areas)}
              placeholder={form.setor_id ? t("machinery.nenhuma", "Nenhuma") : t("machinery.escolhaOSetor", "Escolha o setor")}
              readOnly={lugarTravado || !form.setor_id}
              span={6}
              error={erros.area_id}
            />
          </CartaoForm>

          <CartaoForm titulo={t("common.abastecimento", "Abastecimento")} testId="lancamento-cartao-abastecimento">
            {contador ? (
              <CampoNumero
                label={ROTULO_DO_MEDIDOR[tipoMedidor] ?? t("machinery.leituraDoMedidor", "Leitura do medidor")}
                value={form.medidor_leitura}
                onChange={(v) => mudar((f) => ({ ...f, medidor_leitura: v }), ["medidor_leitura"])}
                locale={/** @type {any} */ (LOCALE_ABASTECIMENTO)}
                limites={LIMITES_ABASTECIMENTO.LEITURA}
                required
                span={12}
                error={erros.medidor_leitura}
                testId="lancamento-leitura"
                onSair={conferirLeitura}
                dica={ultima ? t("machinery.ultimaLeituraEmData", "Última leitura: {{leitura}} {{unidade}} em {{data}}", { leitura: formatarLeitura(ultima.leitura), unidade: unidadeMedidor, data: formatarDiaAbastecimento(ultima.data) }) : undefined}
              />
            ) : null}
            <CampoSelect
              label={t("machinery.combustivel", "Combustível")}
              value={form.produto_id}
              onChange={(v) => mudar((f) => escolherCombustivel(f, opcoes, v), ["produto_id", "local_estoque_id", "quantidade", "lotes"])}
              options={doId(opcoes.combustiveis)}
              placeholder={t("common.escolher", "Escolher")}
              required
              span={12}
              error={erros.produto_id}
            />
            <CampoSelect
              label={t("machinery.saiuDe", "Saiu de")}
              value={form.local_estoque_id}
              onChange={(v) => mudar((f) => ({ ...f, local_estoque_id: v, lotes: null }), ["local_estoque_id", "lotes"])}
              options={doId(depositos)}
              placeholder={produto && !depositos.length ? t("machinery.nenhumDepositoTemEsteCombustivel", "Nenhum depósito tem este combustível") : t("common.escolher", "Escolher")}
              required
              readOnly={!depositos.length}
              span={12}
              error={erros.local_estoque_id}
            />
            <CampoNumero
              label={emQuilos ? t("machinery.quilosKg", "Quilos (kg)") : t("machinery.litrosL", "Litros (L)")}
              value={form.quantidade}
              onChange={(v) => mudar((f) => ({ ...f, quantidade: v }), ["quantidade", "lotes"])}
              locale={/** @type {any} */ (LOCALE_ABASTECIMENTO)}
              limites={LIMITES_ABASTECIMENTO.QUANTIDADE}
              required
              span={12}
              error={erros.quantidade}
              testId="lancamento-quantidade"
            />
            {produto?.controla_lote && form.local_estoque_id && !corrigindo ? (
              <>
                <CampoLotes
                  empresaId={empresaId}
                  produto={{ ...produto, unidade_principal_estoque: produto.unidade }}
                  localId={String(form.local_estoque_id)}
                  quantidade={quantidade.ok ? Number(quantidade.valor) : 0}
                  lotes={form.lotes}
                  confirmaVencido={form.confirmaVencido}
                  loteVencido={form.loteVencido}
                  erroLote={form.erroLote}
                  onMudar={(patch) => mudar((f) => ({ ...f, ...patch }), "lotes" in patch ? ["lotes"] : [])}
                  testId="lancamento-lotes"
                />
                <Apoio texto={erros.lotes} alerta />
              </>
            ) : null}
            <B1ChaveRow label={t("machinery.completouOTanque", "Completou o tanque")} checked={form.tanque_cheio} onChange={(v) => mudar((f) => ({ ...f, tanque_cheio: v }))} span={12} dataField="tanque_cheio" />
            {/* No computador a chave divide a linha com os campos: a explicação fica só no celular. */}
            <B1TextoDeApoio classeNoComputador="hidden">{t("machinery.usadoParaCalcularOConsumo", "Usado para calcular o consumo da máquina.")}</B1TextoDeApoio>
            <CampoTextoLongo label={t("machinery.observacao", "Observação")} value={form.observacao} onChange={(v) => mudar((f) => ({ ...f, observacao: v }), ["observacao"])} maxLength={LIMITE_OBSERVACAO} />
            <Apoio texto={erros.observacao} alerta />
          </CartaoForm>

          {mais ? (
            <CartaoForm titulo={t("studio.maisCampos", "Mais campos")} testId="lancamento-cartao-mais">
              <mais.Bloco ref={maisRef} mais={mais} registro={registro} editando solto />
            </CartaoForm>
          ) : null}
        </form>
      </div>
    </CadastroFormShell>
  );
}
