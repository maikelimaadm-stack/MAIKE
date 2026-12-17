import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { CardData, CardObservacoes, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { CampoNumero } from "@/components/lancar-atividade/TelasDosItens";
import { CampoTexto, rodapeDeGravar } from "./pecas";
import { TIPOS_DE_MANUTENCAO } from "./regrasDoServico";

/**
 * "Manutenção" da máquina do serviço (artefato: Fve): a data, o tipo (corretiva ou preventiva), o que foi feito, as
 * horas parada e o custo (os dois opcionais) e as observações. "Lançar" grava.
 *
 * Props (as mesmas do artefato): `item` (a máquina do serviço), `op` (não usado na tela; vem do painel), `sub`, `hoje`,
 * `enviando`, `erro`, `onVoltar()` e `onGravar({ data, tipo_manutencao, descricao, horas_parada, custo, observacao,
 * tipo: "manutencao", operador_id, operador_nome, implemento_bem_id })`.
 *
 * @param {{ item: any, op?: import("./regrasDoServico").OpcoesDoServico, sub: string, hoje: string, enviando: boolean, erro: string|null,
 *   onGravar: (dados: Record<string, any>) => void, onVoltar: () => void }} props
 */
export default function TelaManutencao({ item, sub, hoje, enviando, erro, onGravar, onVoltar }) {
  const [form, setForm] = useState({ data: hoje || "", tipo_manutencao: "", descricao: "", horas_parada: "", custo: "", observacao: "" });
  const [erros, setErros] = useState(/** @type {string[]} */ ([]));
  const mudar = (/** @type {Partial<typeof form>} */ m) => setForm((f) => ({ ...f, ...m }));

  const gravar = () => {
    const faltas = [form.tipo_manutencao ? "" : "tipo", form.descricao.trim() ? "" : "descricao"].filter(Boolean);
    setErros(faltas);
    if (faltas.length) return;
    onGravar({ ...form, tipo: "manutencao", operador_id: item.operador_id, operador_nome: item.operador_nome, implemento_bem_id: item.implemento_bem_id || "" });
  };

  return (
    <CascaDetalhe titulo="Manutenção" sub={sub} onVoltar={onVoltar} chaveTela={`manut-${item.id}`} anim="empurrar" rodape={rodapeDeGravar({ rotulo: "Lançar", enviando, onClick: gravar })} data-testid="atividade-tela-manutencao">
      <div className="mk-atp mk-atp--form">
        <CardData rotulo="Data" value={form.data} max={hoje || undefined} onChange={(v) => mudar({ data: v })} />
        <Cartao titulo="Manutenção">
          <CampoEscolha
            rotulo="Tipo"
            obrigatorio
            valor={form.tipo_manutencao}
            opcoes={[...TIPOS_DE_MANUTENCAO]}
            onEscolher={(v) => mudar({ tipo_manutencao: v })}
            vazio="Escolher"
            erro={erros.includes("tipo")}
            testId="manut-tipo"
            semPesquisa
          />
          <CampoTexto
            rotulo="O que foi feito"
            valor={form.descricao}
            onMudar={(v) => mudar({ descricao: v })}
            erro={erros.includes("descricao")}
            testId="manut-descricao"
            placeholder="Ex.: troca da mangueira do hidráulico"
          />
          <CampoNumero rotulo="Horas parada (opcional)" valor={form.horas_parada} onMudar={(v) => mudar({ horas_parada: v })} testId="manut-horas" />
          <CampoNumero rotulo="Custo em R$ (opcional)" valor={form.custo} onMudar={(v) => mudar({ custo: v })} testId="manut-custo" />
        </Cartao>
        <CardObservacoes value={form.observacao} onChange={(v) => mudar({ observacao: v })} />
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
