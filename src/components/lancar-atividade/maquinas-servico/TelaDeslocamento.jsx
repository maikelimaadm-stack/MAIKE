import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { RodapeBotoes } from "@/components/mapa/detalhes-lote/blocos";
import { CardData, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { diaBr } from "@/components/lancar-atividade/regrasDaTela";
import { Dado } from "@/components/lancar-atividade/TelasDosItens";
import { CampoNumero } from "@/components/lancar-atividade/TelasDosItens";
import { CampoTexto, ResumoDoServico } from "./pecas";
import { horaAgora, minutosEntre, numeroDe, saidaDoDeslocamento, tempoBr, textosDoMedidorDaMaquina, TEXTO_SEM_FUNCIONARIO } from "./regrasDoServico";
import { t } from "@/lib/i18n";

/**
 * O deslocamento da máquina do serviço (artefato: Qve), um registro próprio do diário: "Abrir deslocamento" (data,
 * operador e a hora de saída; fica aberto até fechar na chegada) ou "Fechar deslocamento" (quando saiu e o tempo, e
 * a hora de chegada). A hora começa na de agora.
 *
 * Props (as mesmas do artefato):
 * - `item`: a máquina do serviço. `aberto`: o deslocamento aberto (fechar), ou `null` (abrir).
 * - `op`: as opções do serviço (pessoas). `sub`, `hoje`, `enviando`, `erro`, `onVoltar()`.
 * - `cadastro`: a máquina do cadastro (D-PROD-643: o medidor dela). Com medidor (horímetro, odômetro ou contador), o
 *   deslocamento pede a LEITURA na saída e na chegada, na unidade do cadastro; a hora vai junto, sem ser obrigatória.
 *   Sem medidor, pede a hora, como antes.
 * - `onGravar(dados)`: abrir → `{ tipo: "deslocamento", data, hora_inicio, horimetro_inicial, operador_id, operador_nome,
 *   implemento_bem_id }`; fechar → `{ fechar: true, id, horaFim, leituraFim }`.
 *
 * @param {{ item: any, aberto: any, op: import("./regrasDoServico").OpcoesDoServico, cadastro?: any, sub: string, hoje: string, enviando: boolean, erro: string|null,
 *   onGravar: (dados: Record<string, any>) => void, onVoltar: () => void }} props
 */
export default function TelaDeslocamento({ item, aberto, op, cadastro = null, sub, hoje, enviando, erro, onGravar, onVoltar }) {
  const [form, setForm] = useState(() => ({ data: hoje || "", hora: horaAgora(), leitura: "", operador_id: String(item.operador_id || ""), operador_nome: String(item.operador_nome || "") }));
  const [erros, setErros] = useState(/** @type {string[]} */ ([]));
  const mudar = (/** @type {Partial<typeof form>} */ m) => setForm((f) => ({ ...f, ...m }));
  const fechar = Boolean(aberto);
  const tipoMedidor = String(cadastro?.medidor_tipo || "").toUpperCase();
  const comMedidor = tipoMedidor === "HORIMETRO" || tipoMedidor === "ODOMETRO" || tipoMedidor === "CICLOS";
  const medidor = textosDoMedidorDaMaquina(cadastro);
  const leitura = numeroDe(form.leitura);
  const saida = fechar ? numeroDe(aberto.horimetro_inicial) : null;

  const gravar = () => {
    const faltas = [
      comMedidor ? (leitura === null ? "leitura" : fechar && saida !== null && leitura < saida ? "leitura" : "") : form.hora ? "" : "hora",
      !fechar && !form.operador_id ? "operador_id" : "",
    ].filter(Boolean);
    setErros(faltas);
    if (faltas.length) return;
    onGravar(
      fechar
        ? { fechar: true, id: aberto.id, horaFim: form.hora || null, leituraFim: comMedidor ? form.leitura : null }
        : {
            tipo: "deslocamento",
            data: form.data,
            hora_inicio: form.hora,
            horimetro_inicial: comMedidor ? form.leitura : "",
            operador_id: form.operador_id,
            operador_nome: form.operador_nome,
            implemento_bem_id: item.implemento_bem_id || "",
          },
    );
  };

  return (
    <CascaDetalhe
      titulo={fechar ? t("machinery.fecharDeslocamento", "Fechar deslocamento") : t("machinery.abrirDeslocamento", "Abrir deslocamento")}
      sub={sub}
      onVoltar={onVoltar}
      chaveTela={`desloc-${item.id}`}
      anim="empurrar"
      rodape={<RodapeBotoes itens={[{ chave: "gravar", rotulo: enviando ? t("machinery.gravando", "Gravando…") : fechar ? t("common.fechar", "Fechar") : t("machinery.abrir", "Abrir"), tom: "verde", desabilitado: enviando, onClick: gravar }]} />}
      data-testid="atividade-tela-deslocamento"
    >
      <div className="mk-atp mk-atp--form">
        {fechar ? (
          <ResumoDoServico>
            <Dado rotulo={t("machinery.saiuEm2", "Saiu em")}>
              {diaBr(aberto.data)}
              {aberto.hora_inicio ? t("machinery.as", " às {{hora_inicio}}", { hora_inicio: aberto.hora_inicio }) : ""}
            </Dado>
            {comMedidor && saida !== null ? <Dado rotulo={t("machinery.naSaida2", "{{cartao}} na saída", { cartao: medidor.cartao })}>{saidaDoDeslocamento({ horimetro_inicial: aberto.horimetro_inicial }, medidor)}</Dado> : null}
            {aberto.hora_inicio && form.hora ? <Dado rotulo={t("machinery.tempo", "Tempo")}>{tempoBr(minutosEntre(aberto.hora_inicio, form.hora))}</Dado> : null}
          </ResumoDoServico>
        ) : (
          <>
            <CardData rotulo={t("machinery.data", "Data")} value={form.data} max={hoje || undefined} onChange={(v) => mudar({ data: v })} />
            <Cartao titulo={t("machinery.operador", "Operador")}>
              <CampoEscolha
                rotulo={t("machinery.operador", "Operador")}
                obrigatorio
                valor={form.operador_id}
                opcoes={op.pessoas}
                onEscolher={(v) => mudar({ operador_id: v, operador_nome: op.pessoas.find((p) => p.id === v)?.rotulo || "" })}
                vazio={t("machinery.escolherQuemVai", "Escolher quem vai")}
                erro={erros.includes("operador_id")}
                testId="desloc-operador"
                textoVazio={t("machinery.nenhumFuncionarioNestaFazendaCadastreEmParceiros", "Nenhum funcionário nesta fazenda. Cadastre em Parceiros com o papel Funcionário.")}
                dica={t("machinery.pesquisarPessoa", "Pesquisar pessoa…")}
              />
            </Cartao>
          </>
        )}
        <Cartao titulo={fechar ? t("machinery.chegada", "Chegada") : t("machinery.saida", "Saída")}>
          {comMedidor ? (
            <CampoNumero
              rotulo={(fechar ? t("machinery.naChegada", "{{cartao}} na chegada ({{unidade}})", { cartao: medidor.cartao, unidade: medidor.unidade }) : t("machinery.naSaida", "{{cartao}} na saída ({{unidade}})", { cartao: medidor.cartao, unidade: medidor.unidade }))}
              valor={form.leitura}
              onMudar={(v) => mudar({ leitura: v })}
              erro={erros.includes("leitura")}
              testId="desloc-leitura"
            />
          ) : null}
          {comMedidor && erros.includes("leitura") ? (
            <Nota alerta>{fechar && saida !== null && leitura !== null && leitura < saida ? t("machinery.aLeituraDaChegadaNaoPodeSer", "A leitura da chegada não pode ser menor que a da saída.") : t("machinery.informeALeituraDo", "Informe a leitura do {{cartao}}.", { cartao: medidor.cartao.toLowerCase() })}</Nota>
          ) : null}
          <CampoTexto
            rotulo={
              fechar
                ? comMedidor ? t("machinery.horaDeChegadaOpcional", "Hora de chegada (opcional)") : t("machinery.horaDeChegada", "Hora de chegada")
                : comMedidor ? t("machinery.horaDeSaidaOpcional", "Hora de saída (opcional)") : t("machinery.horaDeSaida", "Hora de saída")
            }
            tipo="time"
            valor={form.hora}
            onMudar={(v) => mudar({ hora: v })}
            erro={erros.includes("hora")}
            testId="desloc-hora"
          />
          <Nota>{fechar ? t("machinery.oDeslocamentoEntraNoCustoDesteServico", "O deslocamento entra no custo deste serviço.") : t("machinery.ficaAbertoAteVoceFecharNaChegada", "Fica aberto até você fechar na chegada.")}</Nota>
        </Cartao>
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
