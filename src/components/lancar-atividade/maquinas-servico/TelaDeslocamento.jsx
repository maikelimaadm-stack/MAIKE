import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { RodapeBotoes } from "@/components/mapa/detalhes-lote/blocos";
import { CardData, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { diaBr } from "@/components/lancar-atividade/regrasDaTela";
import { Dado } from "@/components/lancar-atividade/TelasDosItens";
import { CampoTexto, ResumoDoServico } from "./pecas";
import { horaAgora, minutosEntre, tempoBr, TEXTO_SEM_FUNCIONARIO } from "./regrasDoServico";

/**
 * O deslocamento da máquina do serviço (artefato: Qve), um registro próprio do diário: "Abrir deslocamento" (data,
 * operador e a hora de saída; fica aberto até fechar na chegada) ou "Fechar deslocamento" (quando saiu e o tempo, e
 * a hora de chegada). A hora começa na de agora.
 *
 * Props (as mesmas do artefato):
 * - `item`: a máquina do serviço. `aberto`: o deslocamento aberto (fechar), ou `null` (abrir).
 * - `op`: as opções do serviço (pessoas). `sub`, `hoje`, `enviando`, `erro`, `onVoltar()`.
 * - `onGravar(dados)`: abrir → `{ tipo: "deslocamento", data, hora_inicio, operador_id, operador_nome,
 *   implemento_bem_id }`; fechar → `{ fechar: true, id, horaFim }`.
 *
 * @param {{ item: any, aberto: any, op: import("./regrasDoServico").OpcoesDoServico, sub: string, hoje: string, enviando: boolean, erro: string|null,
 *   onGravar: (dados: Record<string, any>) => void, onVoltar: () => void }} props
 */
export default function TelaDeslocamento({ item, aberto, op, sub, hoje, enviando, erro, onGravar, onVoltar }) {
  const [form, setForm] = useState(() => ({ data: hoje || "", hora: horaAgora(), operador_id: String(item.operador_id || ""), operador_nome: String(item.operador_nome || "") }));
  const [erros, setErros] = useState(/** @type {string[]} */ ([]));
  const mudar = (/** @type {Partial<typeof form>} */ m) => setForm((f) => ({ ...f, ...m }));
  const fechar = Boolean(aberto);

  const gravar = () => {
    const faltas = [form.hora ? "" : "hora", !fechar && !form.operador_id ? "operador_id" : ""].filter(Boolean);
    setErros(faltas);
    if (faltas.length) return;
    onGravar(
      fechar
        ? { fechar: true, id: aberto.id, horaFim: form.hora }
        : { tipo: "deslocamento", data: form.data, hora_inicio: form.hora, operador_id: form.operador_id, operador_nome: form.operador_nome, implemento_bem_id: item.implemento_bem_id || "" },
    );
  };

  return (
    <CascaDetalhe
      titulo={fechar ? "Fechar deslocamento" : "Abrir deslocamento"}
      sub={sub}
      onVoltar={onVoltar}
      chaveTela={`desloc-${item.id}`}
      anim="empurrar"
      rodape={<RodapeBotoes itens={[{ chave: "gravar", rotulo: enviando ? "Gravando…" : fechar ? "Fechar" : "Abrir", tom: "verde", desabilitado: enviando, onClick: gravar }]} />}
      data-testid="atividade-tela-deslocamento"
    >
      <div className="mk-atp mk-atp--form">
        {fechar ? (
          <ResumoDoServico>
            <Dado rotulo="Saiu em">
              {diaBr(aberto.data)} às {aberto.hora_inicio}
            </Dado>
            <Dado rotulo="Tempo">{tempoBr(minutosEntre(aberto.hora_inicio, form.hora))}</Dado>
          </ResumoDoServico>
        ) : (
          <>
            <CardData rotulo="Data" value={form.data} max={hoje || undefined} onChange={(v) => mudar({ data: v })} />
            <Cartao titulo="Operador">
              <CampoEscolha
                rotulo="Operador"
                obrigatorio
                valor={form.operador_id}
                opcoes={op.pessoas}
                onEscolher={(v) => mudar({ operador_id: v, operador_nome: op.pessoas.find((p) => p.id === v)?.rotulo || "" })}
                vazio="Escolher quem vai"
                erro={erros.includes("operador_id")}
                testId="desloc-operador"
                textoVazio={TEXTO_SEM_FUNCIONARIO}
                dica="Pesquisar pessoa…"
              />
            </Cartao>
          </>
        )}
        <Cartao titulo={fechar ? "Chegada" : "Saída"}>
          <CampoTexto rotulo={fechar ? "Hora de chegada" : "Hora de saída"} tipo="time" valor={form.hora} onMudar={(v) => mudar({ hora: v })} erro={erros.includes("hora")} testId="desloc-hora" />
          <Nota>{fechar ? "O tempo de deslocamento entra no custo deste serviço." : "Fica aberto até você fechar na chegada."}</Nota>
        </Cartao>
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
