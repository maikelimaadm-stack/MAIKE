import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import B1Select from "@/components/cadastro/base1/B1Select";
import { BOTAO_TOQUE } from "@/components/processos-area/opcoesProcessoArea";

const BOTAO = `tb-btn ${BOTAO_TOQUE}`;

/**
 * ATIVIDADES-G1 (D-PROD-510) — "Sem planejamento", primeiro passo: o pasto e o tipo de atividade. Depois disso abre o
 * MESMO formulário de lançar (produtos, máquina, mão de obra, data e quantidade), sem etapa nem planejamento.
 * `areaIdInicial` deixa o pasto já escolhido (ex.: lançar a partir do mapa, no pasto aberto): o campo Pasto some e
 * a pessoa escolhe só o tipo (o pasto vem de `areaNome`, mesmo antes de a lista de pastos carregar).
 *
 * @param {{ aberto: boolean, areas: any[], tipos: any[], areaIdInicial?: string|null, areaNome?: string|null, onFechar: () => void, onContinuar: (escolha: {area: any, tipo: any}) => void }} props
 */
export default function DialogoEscolherAvulsa({ aberto, areas, tipos, areaIdInicial = null, areaNome = null, onFechar, onContinuar }) {
  const [areaId, setAreaId] = useState(String(areaIdInicial ?? ""));
  const [tipoId, setTipoId] = useState("");
  const [faltando, setFaltando] = useState(/** @type {string[]} */ ([]));

  const continuar = () => {
    const area = areas.find((a) => String(a.id) === areaId) ?? (areaIdInicial && areaId === String(areaIdInicial) ? { id: areaId, nome: areaNome } : undefined);
    const tipo = tipos.find((t) => String(t.id) === tipoId);
    const falta = [];
    if (!area) falta.push("area");
    if (!tipo) falta.push("tipo");
    setFaltando(falta);
    if (falta.length) return;
    onContinuar({ area, tipo });
  };

  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      titulo="Sem planejamento"
      descricao={
        areaIdInicial && areaNome
          ? `Pasto ${String(areaNome).toUpperCase()}. Escolha o tipo de atividade; depois você lança a quantidade, os produtos, a máquina e a mão de obra.`
          : "Escolha o pasto e o tipo de atividade. Depois você lança a quantidade, os produtos, a máquina e a mão de obra."
      }
      testId="dialogo-escolher-avulsa"
      rodape={
        <>
          <button type="button" className={BOTAO} onClick={onFechar}>
            Voltar
          </button>
          <button type="button" className={`${BOTAO} tb-btn-green`} onClick={continuar} data-testid="lancar-avulsa-continuar">
            Continuar
          </button>
        </>
      }
    >
      <div className="grid grid-cols-12 gap-3">
        {areaIdInicial ? null : (
          <B1Field label="Pasto" required span={12} hasValue={Boolean(areaId)} error={faltando.includes("area") ? "Escolha o pasto" : undefined}>
            <B1Select value={areaId} onChange={(e) => setAreaId(e.target.value)} className={B1_FIELD_CTL_CLS} aria-label="Pasto" pesquisa="sempre" maiusculas data-testid="lancar-avulsa-pasto">
              <option value="">SELECIONE</option>
              {areas.map((a) => (
                <option key={a.id} value={String(a.id)}>
                  {String(a.nome || "").toUpperCase()}
                </option>
              ))}
            </B1Select>
          </B1Field>
        )}
        <B1Field label="Tipo de atividade" required span={12} hasValue={Boolean(tipoId)} error={faltando.includes("tipo") ? "Escolha o tipo" : undefined}>
          <B1Select value={tipoId} onChange={(e) => setTipoId(e.target.value)} className={B1_FIELD_CTL_CLS} aria-label="Tipo de atividade" pesquisa="sempre" maiusculas data-testid="lancar-avulsa-tipo">
            <option value="">SELECIONE</option>
            {tipos.map((t) => (
              <option key={t.id} value={String(t.id)}>
                {String(t.nome || "").toUpperCase()}
              </option>
            ))}
          </B1Select>
        </B1Field>
      </div>
    </B1Janela>
  );
}
