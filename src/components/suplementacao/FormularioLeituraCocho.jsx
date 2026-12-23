import React, { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import B1Select from "@/components/cadastro/base1/B1Select";
import { LancLoteForm, LancLoteSegmento, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { registrarLeituraCocho } from "@/services/leituraCochoService";
import { getMapaCachedData, refreshMapaCacheEntry, updateMapaCachedData } from "@/services/mapaCacheService";
import { lerDigitado } from "@/domain/numeroPtBR";
import { leiturasDoPonto } from "@/domain/suplementacao/leituraCocho";
import { COCHO_PRECISA, ROTULO_COCHO_PRECISA } from "@/domain/suplementacao/lancamentoDoisPassos";
import { selecionarUltimoEventoDoPonto } from "@/domain/suplementacao/nivelSuplementacao";
import {
  ROTULO_MOTIVO,
  avaliarLeitura,
  esperadoNaLeitura,
  estruturaDaLeitura,
  leituraEhPontoMedido,
  passagensDosTrechos,
  validarLeitura,
} from "@/domain/suplementacao/leituraComoAjuste";
import { diaEMesNaTela, numeroNaTela } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

const OPCOES_COCHO_PRECISA = COCHO_PRECISA.map((v) => ({ value: v, get label() { return ROTULO_COCHO_PRECISA[v]; } }));

/** @param {unknown} v */
const diaDe = (v) => String(v ?? "").slice(0, 10);
/** @param {unknown} v */
const numeroOuNulo = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** "273,6" (1 casa). @param {number} kg */
const kg1 = (kg) => numeroNaTela(kg, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** 'AAAA-MM-DD' → 'DD/MM'. @param {string} dia */
const diaMes = (dia) => diaEMesNaTela(dia.slice(8, 10), dia.slice(5, 7));

/**
 * @typedef {{ baseKg: number, inicio: string, saldoPonto: { dia: string, kg: number } | null, passagens: any[] }} CicloDaLeitura
 */

/**
 * D-PROD-441 — o ciclo ABERTO do cocho em que a leitura do `dia` cai, como o servidor o procura
 * (`cicloAbertoComPassagens`): o último evento do cocho (não cancelado), sem fechamento, começado até o dia e que já
 * anda pelas passagens (`ritmo_trechos`). Sem isso → null (a leitura salva só a sobra). Os dados vêm do evento que o
 * app já tem em cache: a base (fornecido + sobra que ficou), o início, o `saldo_ponto` e os trechos de ritmo.
 * @param {{ ponto: any, eventos: any[] }} p
 * @returns {{ evento: any, ciclo: CicloDaLeitura } | null}
 */
const cicloAbertoDoCocho = ({ ponto, eventos }) => {
  const evento = selecionarUltimoEventoDoPonto(ponto, (Array.isArray(eventos) ? eventos : []).filter((e) => e?.situacao !== "cancelado"));
  if (!evento || (evento.dias_periodo !== null && evento.dias_periodo !== undefined)) return null;
  const inicio = diaDe(evento.data_lancamento);
  const trechos = evento.ritmo_trechos;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !Array.isArray(trechos) || !trechos.length) return null;
  const baseKg = Math.max(0, numeroOuNulo(evento.quantidade_total_kg) ?? 0) + Math.max(0, numeroOuNulo(evento.sobra_kg) ?? 0);
  const pontoKg = numeroOuNulo(evento.saldo_ponto?.kg);
  const pontoDia = diaDe(evento.saldo_ponto?.dia);
  return {
    evento,
    ciclo: {
      baseKg,
      inicio,
      saldoPonto: pontoKg !== null && /^\d{4}-\d{2}-\d{2}$/.test(pontoDia) ? { dia: pontoDia, kg: pontoKg } : null,
      passagens: passagensDosTrechos(trechos),
    },
  };
};

/**
 * O último ponto medido até o `dia`: o `saldo_ponto` do evento ou a leitura do cocho FORA da tolerância
 * (`leituraEhPontoMedido`) que o aparelho já tem e o evento em cache ainda não reflete (aguardando envio, ou o evento
 * não foi relido); vence a do dia mais recente (empate: a leitura). Nada até o dia → null (a conta parte da base).
 * A do DIA do abastecimento não conta, como no servidor (`leiturasDoCiclo`): só pela data não se sabe se foi antes dele.
 * @param {{ ciclo: CicloDaLeitura, leituras: any[], pontoId: unknown, dia: string }} p
 * @returns {{ dia: string, kg: number } | null}
 */
const pontoMedidoAte = ({ ciclo, leituras, pontoId, dia }) => {
  const doEvento = ciclo.saldoPonto && ciclo.saldoPonto.dia <= dia ? ciclo.saldoPonto : null;
  const leitura = leiturasDoPonto(leituras, pontoId).find((l) => {
    const d = diaDe(l.data_leitura);
    return d > ciclo.inicio && d <= dia && leituraEhPontoMedido(l);
  });
  const daLeitura = leitura ? { dia: diaDe(leitura.data_leitura), kg: Number(leitura.sobra_estimada_kg) } : null;
  if (!daLeitura) return doEvento;
  if (!doEvento) return daLeitura;
  return daLeitura.dia >= doEvento.dia ? daLeitura : doEvento;
};

/**
 * D-PROD-205 — Leitura de cocho: o que se viu no cocho num dia. NÃO movimenta estoque. Funciona sem rede: a
 * leitura fica no aparelho ("aguardando envio") e vai ao servidor quando a conexão voltar (motor de
 * sincronização, D-PROD-296).
 *
 * D-PROD-441 (fatia 5) — a leitura é um AJUSTE da conta do cocho. A pessoa informa só a data, COMO ESTÁ A SOBRA (kg,
 * obrigatória, com a dica "esperado ~X kg"), O QUE O COCHO PRECISA (Nada · Limpar · Consertar, o mesmo controle do
 * passo 1 do lançamento) e a observação. Escore, acesso e estrutura saem da tela: o escore e a estrutura vêm da
 * conta (`avaliarLeitura`, `estruturaDaLeitura`); o acesso não é mais enviado. Fora da tolerância (15% da base do
 * ciclo aberto) aparece "Motivo da diferença" (obrigatório, com a lista do lado certo) e a sobra vira o novo ponto
 * medido do nível. Com ritmo, a linha "Dá para N dias · volte até DD/MM". Sem ciclo aberto que ande pelas passagens,
 * salva só a sobra (sem esperado nem motivo; escore VAZIO com sobra 0, senão ADEQUADO).
 *
 * @param {{ ponto: any, hoje: string, onCancel: () => void, onSaved?: (leitura: any) => void }} props
 *   `hoje`: dia civil da fazenda (AAAA-MM-DD), padrão e teto da data.
 */
export default function FormularioLeituraCocho({ ponto, hoje, onCancel, onSaved }) {
  const [form, setForm] = useState({ data_leitura: hoje, sobra: "", cocho_precisa: "NADA", motivo: "", observacoes: "" });
  const [salvando, setSalvando] = useState(false);
  const [erroCampo, setErroCampo] = useState(/** @type {string|null} */ (null));
  const [dadosDoCocho, setDadosDoCocho] = useState(/** @type {{ eventos: any[], leituras: any[] } | null} */ (null));
  const carregando = useRef(/** @type {Promise<{ eventos: any[], leituras: any[] }> | null} */ (null));
  const muda = (campo) => (valor) => {
    setForm((f) => ({ ...f, [campo]: valor }));
    if (erroCampo) setErroCampo(null);
  };

  // O evento aberto do cocho e as leituras, do cache do mapa (funciona sem internet).
  useEffect(() => {
    let vivo = true;
    const empresaId = ponto?.empresa_id;
    const ler = (/** @type {string} */ chave) => getMapaCachedData(chave, empresaId).then((l) => (Array.isArray(l) ? l : [])).catch(() => []);
    carregando.current = Promise.all([ler("eventosSuplementacao"), ler("leiturasCocho")]).then(([eventos, leituras]) => ({ eventos, leituras }));
    carregando.current.then((d) => {
      if (vivo) setDadosDoCocho(d);
    });
    return () => {
      vivo = false;
    };
  }, [ponto?.empresa_id]);

  /**
   * A conta da leitura com o que está na tela.
   * @param {{ eventos: any[], leituras: any[] } | null} dados
   */
  const contaDaLeitura = (dados) => {
    const dia = form.data_leitura;
    const textoSobra = String(form.sobra ?? "").trim();
    const sobraKg = textoSobra ? lerDigitado(textoSobra) : null;
    const aberto = dados ? cicloAbertoDoCocho({ ponto, eventos: dados.eventos }) : null;
    const ciclo = aberto && dia && dia >= aberto.ciclo.inicio ? aberto.ciclo : null;
    const esperado = ciclo
      ? esperadoNaLeitura({
          baseKg: ciclo.baseKg,
          inicio: ciclo.inicio,
          pontoMedido: pontoMedidoAte({ ciclo, leituras: dados?.leituras ?? [], pontoId: ponto?.id, dia }),
          passagens: ciclo.passagens,
          dia,
        })
      : { esperadoKg: null, ritmoKgDia: null };
    const avaliacao = avaliarLeitura({
      sobraKg,
      esperadoKg: esperado.esperadoKg,
      baseKg: ciclo ? ciclo.baseKg : null,
      ritmoKgDia: esperado.ritmoKgDia,
      dia,
    });
    // O motivo escolhido só vale se for da lista desta diferença (a diferença mudou de lado → escolher de novo).
    const motivo = avaliacao.motivoObrigatorio && avaliacao.motivos.includes(form.motivo) ? form.motivo : "";
    return { textoSobra, sobraKg, ciclo, esperado, avaliacao, motivo };
  };

  const conta = contaDaLeitura(dadosDoCocho);

  const enviar = async (e) => {
    e?.preventDefault?.();
    if (salvando) return;
    const dados = dadosDoCocho ?? (await carregando.current) ?? null;
    const { textoSobra, sobraKg, ciclo, esperado, avaliacao, motivo } = dadosDoCocho ? conta : contaDaLeitura(dados);
    const recusa = validarLeitura({
      // O campo é texto em pt-BR ("12,5"): vai o número lido; o texto que não é número vai como está (recusado).
      sobraKg: textoSobra === "" ? "" : sobraKg ?? textoSobra,
      dia: form.data_leitura,
      hoje,
      cochoPrecisa: form.cocho_precisa,
      motivo,
      avaliacao,
    });
    if (!recusa.ok) {
      const { campo, mensagem } = /** @type {{ campo: string, mensagem: string }} */ (recusa);
      setErroCampo(campo);
      notifyWarning(t("common.atencao", "Atenção"), mensagem);
      return;
    }
    setSalvando(true);
    try {
      const corpo = {
        empresa_id: ponto.empresa_id,
        ponto_suplementacao_id: ponto.id,
        data_leitura: form.data_leitura,
        escore: avaliacao.escore,
        estrutura: estruturaDaLeitura(form.cocho_precisa),
        observacoes: form.observacoes.trim() || null,
        sobra_estimada_kg: sobraKg,
        sobra_esperada_kg: esperado.esperadoKg,
        desvio_percentual: avaliacao.desvioPercentual,
        motivo_desvio: avaliacao.motivoObrigatorio ? motivo : null,
        cocho_precisa: form.cocho_precisa,
      };
      // D-PROD-296: pelo motor de sincronização — sem internet fica no aparelho
      // ("aguardando envio") e sobe sozinha depois, sem duplicar.
      const { leitura, aguardandoEnvio } = await registrarLeituraCocho(corpo, { rotulo: t("livestock.leitura3", "Leitura · {{nome_ponto}}", { nome_ponto: ponto.nome_ponto ?? t("livestock.cocho2", "cocho") }) });
      /** @type {Record<string, any>} */
      const registro = { ...corpo, ...(leitura || {}) };
      await updateMapaCachedData("leiturasCocho", ponto.empresa_id, (itens) => [registro, ...(itens || []).filter((i) => i.id !== registro.id)]);
      if (!aguardandoEnvio) {
        refreshMapaCacheEntry("leiturasCocho", ponto.empresa_id, { force: true }).catch(() => {});
        // D-PROD-441: no ciclo aberto, a leitura mexe no evento (ponto medido, passagens em dia; no pasto vazio, o
        // reajuste da fatia 4): o mapa relê o evento e as linhas do cocho. Aguardando envio, o motor avisa ao subir.
        if (ciclo && typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("atualizar-mapa", { detail: { cacheKeys: ["eventosSuplementacao", "suplementacaoLote"] } }));
        }
      }
      notifySuccess(t("livestock.leituraRegistrada", "Leitura registrada"));
      onSaved?.(registro);
    } catch (erro) {
      notifyError(t("livestock.erroAoRegistrarALeitura", "Erro ao registrar a leitura"), getApiErrorMessage(erro));
    } finally {
      setSalvando(false);
    }
  };

  const { esperado, avaliacao, motivo } = conta;

  return (
    <LancLoteForm onSubmit={enviar} data-testid="form-leitura-cocho">
      {/* D-PROD-451: o mesmo desenho dos lançamentos de lote — campos em cartões brancos. */}
      <Cartao testId="leitura-cartao-sobra">
      <LancField label={t("livestock.dataDaLeitura", "Data da Leitura")} required error={erroCampo === "data_leitura"}>
        <B1DatePicker
          value={form.data_leitura}
          max={hoje || undefined}
          onChange={muda("data_leitura")}
          className={LL_CTL}
          required
        />
      </LancField>
      <div className="flex min-w-0 flex-col gap-1">
        <LancField label={t("livestock.comoEstaASobraKg", "Como está a sobra (kg)")} required error={erroCampo === "sobra_estimada_kg"}>
          <Input
            type="text"
            inputMode="decimal"
            aria-label={t("livestock.comoEstaASobraKg", "Como está a sobra (kg)")}
            value={form.sobra}
            onChange={(e) => muda("sobra")(e.target.value)}
            className={LL_CTL}
            placeholder="0,00"
            data-testid="leitura-sobra"
          />
        </LancField>
        {esperado.esperadoKg !== null ? (
          <Nota data-testid="leitura-esperado">{tn("livestock.esperadoKg", "esperado ~{{esperadoKg}} kg", { esperadoKg: kg1(esperado.esperadoKg) })}</Nota>
        ) : null}
      </div>
      {avaliacao.daParaDias !== null && avaliacao.volteAte ? (
        <Nota data-testid="leitura-da-para">
          {tn("livestock.daParaDiasVolteAte", { one: "Dá para {{count}} dia · volte até {{volteAte}}", other: "Dá para {{count}} dias · volte até {{volteAte}}" }, { count: avaliacao.daParaDias, volteAte: diaMes(avaliacao.volteAte) })}
        </Nota>
      ) : null}
      {avaliacao.motivoObrigatorio ? (
        <LancField label={t("livestock.motivoDaDiferenca", "Motivo da diferença")} required error={erroCampo === "motivo_desvio"}>
          <B1Select value={motivo} onChange={(e) => muda("motivo")(e.target.value)} className={LL_CTL} data-testid="leitura-motivo">
            <option value="">{t("common.selecione", "Selecione")}</option>
            {avaliacao.motivos.map((m) => (
              <option key={m} value={m}>{ROTULO_MOTIVO[m] ?? m}</option>
            ))}
          </B1Select>
        </LancField>
      ) : null}
      </Cartao>
      <Cartao>
        <LancLoteSegmento rotulo={t("livestock.oCochoPrecisaDe", "O cocho precisa de")} name="cocho_precisa" opcoes={OPCOES_COCHO_PRECISA} valor={form.cocho_precisa} onChange={muda("cocho_precisa")} />
      </Cartao>
      <Cartao>
      <LancField label={t("livestock.observacao", "Observação")}>
        <textarea
          value={form.observacoes}
          maxLength={2000}
          rows={2}
          onChange={(e) => muda("observacoes")(e.target.value)}
          className="w-full resize-y bg-transparent px-2 py-1 text-xs outline-none"
        />
      </LancField>
      <Nota>{t("livestock.aLeituraNaoMexeNoEstoqueSo", "A leitura não mexe no estoque: só registra o que se viu no cocho.")}</Nota>
      </Cartao>
      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={salvando} textoAcao={t("livestock.registrarLeitura", "Registrar Leitura")} textoEnviando={t("livestock.salvando", "Salvando...")} enviando={salvando} />
    </LancLoteForm>
  );
}
