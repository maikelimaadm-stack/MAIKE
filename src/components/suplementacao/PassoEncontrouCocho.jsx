import React from "react";
import { Input } from "@/components/ui/input";
import LancField from "@/components/cadastro/base1/LancField";
import B1Select from "@/components/cadastro/base1/B1Select";
import { LancLoteGrade, LancLoteSegmento, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { Cartao } from "@/components/lotes/LancLotePadrao";
import { cn } from "@/lib/utils";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import {
  COCHO_PRECISA,
  DESTINO_SOBRA,
  MOTIVOS_DESCARTE,
  ROTULO_COCHO_PRECISA,
  ROTULO_MOTIVO_DESCARTE,
  VAZIO_DIAS_MAX,
  limitarContador,
  quantidadeInicialDoDestino,
} from "@/domain/suplementacao/lancamentoDoisPassos";
import { t } from "@/lib/i18n";

/**
 * O que o passo 1 guarda (texto como foi digitado; as contas e as recusas são do domínio, `validarPasso1`).
 * @typedef {{ sobraKg: string, destino: string, quantidadeDestinoKg: string, motivoDescarte: string, vazioDias: string, cochoPrecisa: string }} ValoresPasso1
 */

/** Passo 1 vazio (lançamento novo): "O cocho precisa de" abre em "Nada". @type {ValoresPasso1} */
export const PASSO1_INICIAL = Object.freeze({ sobraKg: "", destino: "", quantidadeDestinoKg: "", motivoDescarte: "", vazioDias: "0", cochoPrecisa: "NADA" });

const OPCOES_DESTINO = [
  { value: DESTINO_SOBRA.MANTER, get label() { return t("livestock.manterNoCocho", "Manter no cocho"); } },
  { value: DESTINO_SOBRA.DESCARTE, get label() { return t("livestock.descarte", "Descarte"); } },
  { value: DESTINO_SOBRA.DEVOLVER, get label() { return t("livestock.devolverAoEstoque", "Devolver ao estoque"); } },
];
const OPCOES_COCHO_PRECISA = COCHO_PRECISA.map((v) => ({ value: v, get label() { return ROTULO_COCHO_PRECISA[v]; } }));

/**
 * Contador "− e +" montado com o que o lançamento já usa: os botões das escolhas (`mk-ll__seg-op`) e o `Input`
 * dentro de um `LancField`. O campo aceita digitar (só dígitos); ao sair dele, o valor volta para dentro de
 * [min, max] (`limitarContador`, do domínio).
 * @param {{ rotulo: string, valor: string, onChange: (v: string) => void, min: number, max: number, testId?: string }} props
 */
export function ContadorDias({ rotulo, valor, onChange, min, max, testId }) {
  const n = limitarContador(valor, min, max);
  return (
    <LancField label={rotulo}>
      <div className="flex items-center gap-1">
        <button type="button" className="mk-ll__seg-op mk-lt__contador-bt" aria-label={t("livestock.diminuir", "Diminuir")} title={t("livestock.diminuir", "Diminuir")} disabled={n <= min} onClick={() => onChange(String(n - 1))}>
          −
        </button>
        <Input
          type="text"
          inputMode="numeric"
          aria-label={rotulo}
          value={valor}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 3))}
          onBlur={() => onChange(String(n))}
          className={cn(LL_CTL, "text-center")}
          data-testid={testId}
        />
        <button type="button" className="mk-ll__seg-op mk-lt__contador-bt" aria-label={t("livestock.aumentar", "Aumentar")} title={t("livestock.aumentar", "Aumentar")} disabled={n >= max} onClick={() => onChange(String(n + 1))}>
          +
        </button>
      </div>
    </LancField>
  );
}

/**
 * D-PROD-439 — PASSO 1 do lançamento do cocho: o que a pessoa ENCONTROU no cocho antes de abastecer.
 * "Sobra no cocho (kg)" (obrigatória, sempre kg); com sobra, o destino (Manter no cocho · Descarte ·
 * Devolver ao estoque) — Descarte pede a quantidade (vem com a sobra inteira) e o motivo, Devolver pede a
 * quantidade; sem sobra, "Acabou há quantos dias?" (0 = hoje; até 60). "O cocho precisa de" (Nada · Limpar ·
 * Consertar). Nada é gravado aqui: o "Continuar" do formulário confere com `validarPasso1` e avisa a recusa
 * (toast, como as demais do lançamento); o campo da recusa fica marcado (`erroCampo`).
 *
 * @param {{ valores: ValoresPasso1, onMudar: (patch: Partial<ValoresPasso1>) => void, erroCampo?: string|null }} props
 */
export default function PassoEncontrouCocho({ valores, onMudar, erroCampo = null }) {
  const sobraLida = parseDecimalPtBR(valores.sobraKg);
  const temSobra = sobraLida !== null && sobraLida > 0;
  const acabou = sobraLida === 0;

  /** A sobra mudou: a quantidade do destino que ainda era "a sobra inteira" acompanha. @param {string} texto */
  const mudarSobra = (texto) => {
    const acompanha = valores.quantidadeDestinoKg === quantidadeInicialDoDestino(valores.sobraKg);
    onMudar(acompanha ? { sobraKg: texto, quantidadeDestinoKg: quantidadeInicialDoDestino(texto) } : { sobraKg: texto });
  };
  /** Descarte/Devolver: a quantidade vem com a sobra inteira. @param {string} destino */
  const mudarDestino = (destino) => {
    if (destino === valores.destino) return;
    onMudar({ destino, quantidadeDestinoKg: destino === DESTINO_SOBRA.MANTER ? "" : quantidadeInicialDoDestino(valores.sobraKg) });
  };

  // D-PROD-451: o mesmo desenho dos lançamentos de lote — campos em cartões brancos com título.
  return (
    <>
      <Cartao titulo={t("livestock.oQueEncontrouNoCocho", "O que encontrou no cocho")} testId="suplementacao-cartao-cocho">
      <LancField label={t("livestock.sobraNoCochoKg", "Sobra no cocho (kg)")} required error={erroCampo === "sobraKg"}>
        <Input
          type="text"
          inputMode="decimal"
          aria-label={t("livestock.sobraNoCochoKg", "Sobra no cocho (kg)")}
          value={valores.sobraKg}
          onChange={(e) => mudarSobra(e.target.value)}
          className={LL_CTL}
          placeholder="0,00"
          data-testid="suplementacao-sobra"
        />
      </LancField>

      {temSobra ? (
        <LancLoteSegmento rotulo={t("livestock.destinoDaSobra", "Destino da sobra")} required opcoes={OPCOES_DESTINO} valor={valores.destino} onChange={mudarDestino} />
      ) : null}

      {temSobra && valores.destino === DESTINO_SOBRA.DESCARTE ? (
        <LancLoteGrade className="items-start">
          <LancField label={t("livestock.quantidadeDescartadaKg", "Quantidade descartada (kg)")} required error={erroCampo === "quantidadeDestinoKg"}>
            <Input
              type="text"
              inputMode="decimal"
              aria-label={t("livestock.quantidadeDescartadaKg", "Quantidade descartada (kg)")}
              value={valores.quantidadeDestinoKg}
              onChange={(e) => onMudar({ quantidadeDestinoKg: e.target.value })}
              className={LL_CTL}
            />
          </LancField>
          <LancField label={t("livestock.motivoDoDescarte", "Motivo do descarte")} required error={erroCampo === "motivoDescarte"}>
            <B1Select value={valores.motivoDescarte} onChange={(e) => onMudar({ motivoDescarte: e.target.value })} className={LL_CTL}>
              <option value="">{t("common.selecione", "Selecione")}</option>
              {MOTIVOS_DESCARTE.map((m) => (
                <option key={m} value={m}>{ROTULO_MOTIVO_DESCARTE[m]}</option>
              ))}
            </B1Select>
          </LancField>
        </LancLoteGrade>
      ) : null}

      {temSobra && valores.destino === DESTINO_SOBRA.DEVOLVER ? (
        <LancField label={t("livestock.quantidadeDevolvidaKg", "Quantidade devolvida (kg)")} required error={erroCampo === "quantidadeDestinoKg"}>
          <Input
            type="text"
            inputMode="decimal"
            aria-label={t("livestock.quantidadeDevolvidaKg", "Quantidade devolvida (kg)")}
            value={valores.quantidadeDestinoKg}
            onChange={(e) => onMudar({ quantidadeDestinoKg: e.target.value })}
            className={LL_CTL}
          />
        </LancField>
      ) : null}

      {acabou ? (
        <ContadorDias
          rotulo={t("livestock.acabouHaQuantosDias", "Acabou há quantos dias?")}
          valor={valores.vazioDias}
          onChange={(v) => onMudar({ vazioDias: v })}
          min={0}
          max={VAZIO_DIAS_MAX}
          testId="suplementacao-vazio-dias"
        />
      ) : null}
      </Cartao>

      <Cartao>
        <LancLoteSegmento rotulo={t("livestock.oCochoPrecisaDe", "O cocho precisa de")} opcoes={OPCOES_COCHO_PRECISA} valor={valores.cochoPrecisa} onChange={(v) => onMudar({ cochoPrecisa: v })} />
      </Cartao>
    </>
  );
}
