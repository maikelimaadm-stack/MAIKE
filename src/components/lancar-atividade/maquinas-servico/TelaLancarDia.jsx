import React, { useState } from "react";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { RodapeBotoes } from "@/components/mapa/detalhes-lote/blocos";
import { CardData, CardObservacoes, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { CampoNumero, LinhaDaChave } from "@/components/lancar-atividade/TelasDosItens";
import { numeroBr, numeroNoCampo } from "@/components/lancar-atividade/regrasDaTela";
import { useLeiturasDasMaquinas } from "@/components/processos-area/SecoesRecursos";
import { lerLeituraDaMaquina } from "@/services/tarefaCadastroService";
import { CampoTexto } from "./pecas";
import { numeroDe, textosDoMedidorDaMaquina, TEXTO_SEM_FUNCIONARIO } from "./regrasDoServico";
import { t, tn } from "@/lib/i18n";

/**
 * "Lançar o dia" da máquina do serviço (artefato: Wve): a data, o operador, o medidor (opcional: a leitura inicial
 * já vem com a vigente da máquina na data; sem a final, o dia grava sem horas), a área feita hoje (obrigatória, a não ser que
 * tenha parado), a parada ou problema (chave + o que aconteceu) e as observações. "Gravar o dia" grava (no diálogo,
 * é o ✓ do topo).
 *
 * Props (as mesmas do artefato):
 * - `item`: a máquina do serviço. `ultimoFinal`: a maior leitura final já lançada neste serviço (ou `null`): vale enquanto
 *   a vigente da máquina, que conta também o que ela fez fora dele, não chega (ou sem internet).
 * - `falta`: os hectares que faltam do pasto neste serviço (ou `null`).
 * - `op`: as opções do serviço (pessoas). `cadastro`: a máquina do cadastro (o tipo do medidor).
 * - `sub`, `hoje`, `enviando`, `erro`, `onVoltar()` e `onGravar({ data, operador_id, operador_nome, horimetro_inicial,
 *   horimetro_final, area_feita, parou, motivo_parada, observacao, tipo: "dia", implemento_bem_id })`.
 *
 * @param {{ item: any, ultimoFinal: number|null, falta: number|null, op: import("./regrasDoServico").OpcoesDoServico, cadastro: any, sub: string,
 *   hoje: string, enviando: boolean, erro: string|null, onGravar: (dados: Record<string, any>) => void, onVoltar: () => void }} props
 */
export default function TelaLancarDia({ item, ultimoFinal, falta, op, cadastro, sub, hoje, enviando, erro, onGravar, onVoltar }) {
  const medidor = textosDoMedidorDaMaquina(cadastro);
  const [form, setForm] = useState({
    data: hoje || "",
    operador_id: String(item.operador_id || ""),
    operador_nome: String(item.operador_nome || ""),
    // Nula enquanto a pessoa não mexe: vale a sugerida.
    horimetro_inicial: /** @type {string|null} */ (null),
    horimetro_final: "",
    area_feita: "",
    parou: false,
    motivo_parada: "",
    observacao: "",
  });
  const [erros, setErros] = useState(/** @type {string[]} */ ([]));
  // Mudar um campo tira o erro dele.
  const mudar = (/** @type {Partial<typeof form>} */ m) => {
    setForm((f) => ({ ...f, ...m }));
    setErros((e) => e.filter((campo) => !(campo in m)));
  };
  const vigente = useLeiturasDasMaquinas({ bemIds: [String(item.bem_id || "")], data: form.data, lerLeitura: lerLeituraDaMaquina }).get(String(item.bem_id || ""))?.info;
  const sugerida = vigente ? numeroDe(vigente.leitura_inicial ? Number(vigente.leitura_inicial.leitura) : null) : ultimoFinal;
  const textoInicial = form.horimetro_inicial ?? (sugerida !== null ? numeroNoCampo(sugerida) : "");
  const inicial = numeroDe(textoInicial);
  const final = numeroDe(form.horimetro_final);
  const uso = inicial !== null && final !== null && final > inicial ? final - inicial : null;

  const gravar = () => {
    const area = numeroDe(form.area_feita);
    const faltas = [
      form.data ? "" : "data",
      form.operador_id ? "" : "operador_id",
      final !== null && inicial !== null && final <= inicial ? "horimetro_final" : "",
      form.parou && !form.motivo_parada.trim() ? "motivo_parada" : "",
      !form.parou && !(area !== null && area > 0) ? "area_feita" : "",
    ].filter(Boolean);
    setErros(faltas);
    if (faltas.length) return;
    onGravar({ ...form, horimetro_inicial: textoInicial, tipo: "dia", implemento_bem_id: item.implemento_bem_id || "" });
  };

  return (
    <CascaDetalhe
      titulo={t("common.lancarODia", "Lançar o dia")}
      sub={sub}
      onVoltar={onVoltar}
      chaveTela={`lancar-dia-${item.id}`}
      anim="empurrar"
      rodape={<RodapeBotoes itens={[{ chave: "gravar", rotulo: enviando ? t("machinery.gravando", "Gravando…") : t("machinery.gravarODia", "Gravar o dia"), tom: "verde", desabilitado: enviando, onClick: gravar }]} />}
      data-testid="atividade-tela-lancar-dia"
    >
      <div className="mk-atp mk-atp--form mk-atp--dia">
        <CardData rotulo={t("machinery.data", "Data")} value={form.data} max={hoje || undefined} onChange={(v) => mudar({ data: v })} />
        <Cartao titulo={t("machinery.operador", "Operador")}>
          <CampoEscolha
            rotulo={t("machinery.operador", "Operador")}
            obrigatorio
            valor={form.operador_id}
            opcoes={op.pessoas}
            onEscolher={(v) => mudar({ operador_id: v, operador_nome: op.pessoas.find((p) => p.id === v)?.rotulo || "" })}
            vazio={t("machinery.escolherQuemOperou", "Escolher quem operou")}
            erro={erros.includes("operador_id")}
            testId="dia-operador"
            textoVazio={t("machinery.nenhumFuncionarioNestaFazendaCadastreEmParceiros", "Nenhum funcionário nesta fazenda. Cadastre em Parceiros com o papel Funcionário.")}
            dica={t("machinery.pesquisarPessoa", "Pesquisar pessoa…")}
          />
        </Cartao>
        <Cartao
          titulo={
            <>
              {medidor.cartao} <span className="mk-ati-sa__opcional">{t("machinery.opcional2", "opcional")}</span>
            </>
          }
        >
          <CampoNumero rotulo={medidor.inicial} valor={textoInicial} onMudar={(v) => mudar({ horimetro_inicial: v })} testId="dia-inicial" />
          <CampoNumero
            rotulo={medidor.final}
            placeholder={t("machinery.opcional", "Opcional")}
            valor={form.horimetro_final}
            onMudar={(v) => mudar({ horimetro_final: v })}
            erro={erros.includes("horimetro_final")}
            testId="dia-final"
          />
          {erros.includes("horimetro_final") ? (
            <Nota alerta>{t("machinery.aLeituraFinalTemQueSerMaior", "A leitura final tem que ser maior que a inicial.")}</Nota>
          ) : uso !== null ? (
            <Nota>
              {numeroBr(Math.round(uso * 10) / 10)} {medidor.unidade} · {medidor.uso.toLowerCase()}
            </Nota>
          ) : (
            <Nota>{tn("machinery.semALeituraFinalODiaGrava", "Sem a leitura final, o dia grava sem {{valor}} (ex.: a máquina quebrou).", { valor: medidor.unidade === "h" ? t("machinery.horas", "horas") : medidor.unidade })}</Nota>
          )}
        </Cartao>
        <Cartao titulo={t("machinery.areaFeitaHoje", "Área feita hoje")}>
          <CampoNumero rotulo={t("machinery.areaFeitaHa", "Área feita (ha)")} placeholder="0" valor={form.area_feita} onMudar={(v) => mudar({ area_feita: v })} erro={erros.includes("area_feita")} testId="dia-area" />
          {erros.includes("area_feita") ? (
            <Nota alerta>{t("machinery.informeAAreaFeitaOuMarqueQue", "Informe a área feita, ou marque que parou.")}</Nota>
          ) : falta !== null ? (
            <Nota>{tn("machinery.faltamHaDoPastoNesteServico", "Faltam {{falta}} ha do pasto neste serviço.", { falta: numeroBr(falta) })}</Nota>
          ) : null}
        </Cartao>
        <Cartao titulo={t("common.paradaOuProblema", "Parada ou problema")}>
          <LinhaDaChave nome={t("machinery.parouOuDeuProblema", "Parou ou deu problema")} nota={t("machinery.quebraChuvaFaltaDeProduto", "Quebra, chuva, falta de produto…")}>
            <ToggleSwitch checked={form.parou} onChange={(v) => mudar({ parou: Boolean(v) })} ariaLabel={t("machinery.parouOuDeuProblema", "Parou ou deu problema")} />
          </LinhaDaChave>
          {form.parou ? (
            <CampoTexto
              rotulo={t("machinery.oQueAconteceu", "O que aconteceu")}
              valor={form.motivo_parada}
              onMudar={(v) => mudar({ motivo_parada: v })}
              erro={erros.includes("motivo_parada")}
              testId="dia-motivo-parada"
              placeholder={t("machinery.exQuebrouAMangueira", "Ex.: quebrou a mangueira")}
            />
          ) : null}
        </Cartao>
        <CardObservacoes value={form.observacao} onChange={(v) => mudar({ observacao: v })} />
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
