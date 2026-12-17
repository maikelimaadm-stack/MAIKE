import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { LancLoteRodape } from "@/components/lotes/LancamentoLoteUi";
import { B1LinhaAviso, B1LinhaEscolha, B1LinhasGrupo, B1LinhasTela } from "@/components/cadastro/base1/B1Linhas";
import { TEXTO_SEM_FUNCIONARIO } from "./regrasDoServico";

/**
 * "Adicionar máquina" ao serviço (artefato: Bve), nas linhas do modelo Base1: a máquina, o implemento (opcional) e o
 * responsável. O ✓ do topo ("Adicionar") grava. Se a máquina já está em outro serviço, o aviso diz qual (pode
 * adicionar assim mesmo). "Colocar depois" fecha sem colocar (quando o serviço ainda não tem máquina).
 *
 * Props (as mesmas do artefato):
 * - `sub`: o subtítulo ("Setor · Pasto"). `op`: as opções do serviço (maquinas, implementos, pessoas).
 * - `enviando`: gravando. `onConfirmar({ bem_id, implemento_bem_id, operador_id, operador_nome })`.
 * - `onVoltar()`. `onDepois()` ou `null` (sem o link "Colocar depois").
 * - `emUso`: `Map` do id da máquina → o nome do serviço onde ela já está.
 *
 * @param {{ sub: string, op: import("./regrasDoServico").OpcoesDoServico, enviando?: boolean, onConfirmar: (dados: { bem_id: string, implemento_bem_id: string,
 *   operador_id: string, operador_nome: string }) => void, onVoltar: () => void, onDepois?: (() => void) | null, emUso?: Map<string, string> }} props
 */
export default function TelaAdicionarMaquina({ sub, op, enviando = false, onConfirmar, onVoltar, onDepois = null, emUso = new Map() }) {
  const [form, setForm] = useState({ bem_id: "", implemento_bem_id: "", operador_id: "", operador_nome: "" });
  const [erros, setErros] = useState(/** @type {string[]} */ ([]));
  const limparErro = (/** @type {string} */ campo) => setErros((e) => e.filter((x) => x !== campo));

  const confirmar = () => {
    const faltas = [form.bem_id ? "" : "bem", form.operador_id ? "" : "operador"].filter(Boolean);
    setErros(faltas);
    if (!faltas.length) onConfirmar(form);
  };

  const outroServico = form.bem_id ? emUso.get(form.bem_id) : null;

  return (
    <CascaDetalhe titulo="Adicionar máquina" sub={sub} onVoltar={onVoltar} chaveTela="escalar-maquina" anim="empurrar" data-testid="atividade-tela-maquina-andamento">
      <B1LinhasTela salvar={<LancLoteRodape onCancelar={onVoltar} textoAcao="Adicionar" textoEnviando="Gravando…" enviando={Boolean(enviando)} tipoAcao="button" onAcao={confirmar} />}>
        <B1LinhasGrupo>
          <B1LinhaEscolha
            rotulo="Máquina"
            obrigatorio
            valor={form.bem_id}
            opcoes={op.maquinas}
            onEscolher={(v) => {
              setForm((f) => ({ ...f, bem_id: v }));
              limparErro("bem");
            }}
            erro={erros.includes("bem")}
            testId="andamento-maquina"
            textoVazio="Nenhuma máquina ativa"
          />
          <B1LinhaEscolha
            rotulo="Implemento"
            valor={form.implemento_bem_id}
            opcoes={op.implementos}
            onEscolher={(v) => setForm((f) => ({ ...f, implemento_bem_id: v }))}
            vazio="Nenhum"
            testId="andamento-implemento"
          />
          <B1LinhaEscolha
            rotulo="Responsável"
            obrigatorio
            valor={form.operador_id}
            opcoes={op.pessoas}
            onEscolher={(v) => {
              setForm((f) => ({ ...f, operador_id: v, operador_nome: op.pessoas.find((p) => p.id === v)?.rotulo || "" }));
              limparErro("operador");
            }}
            erro={erros.includes("operador")}
            testId="andamento-responsavel"
            textoVazio={TEXTO_SEM_FUNCIONARIO}
          />
        </B1LinhasGrupo>
        {op.pessoas.length ? null : <B1LinhaAviso>{TEXTO_SEM_FUNCIONARIO}</B1LinhaAviso>}
        {outroServico ? <B1LinhaAviso>Esta máquina já está em {outroServico}. Pode adicionar assim mesmo.</B1LinhaAviso> : null}
        {onDepois ? (
          <button type="button" className="mk-atp__link" onClick={onDepois} data-testid="andamento-maquina-depois">
            Colocar depois
          </button>
        ) : null}
      </B1LinhasTela>
    </CascaDetalhe>
  );
}
