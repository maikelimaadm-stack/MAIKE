import React from "react";
import { textoDeLinha } from "@/components/cadastro/base1/B1Linhas";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { diaBr, numeroBr } from "@/components/lancar-atividade/regrasDaTela";
import BotaoAdicionarMaquina from "./BotaoAdicionarMaquina";
import { TextoVazio } from "./pecas";
import { areaFeita, deslocamentoAberto, nomesDaMaquina, tipoDoRegistro, usoDoDia } from "./regrasDoServico";
import { t } from "@/lib/i18n";

// R17: os ícones vêm da biblioteca única.
const Seta = ICONE_DO_CONTROLE.seguinte.web;

/**
 * "Máquinas no serviço" (artefato: Yve), dentro da tela do serviço em andamento: cada máquina com o implemento, o
 * responsável, as horas e os dias lançados (e "Em deslocamento desde…" quando há um aberto); à direita a área feita
 * por ela (ou as horas). Cada linha abre a máquina. Com permissão, "Adicionar máquina" (ou "Adicionar outra máquina").
 *
 * Props (as mesmas do artefato):
 * - `itens`: as máquinas ativas do serviço. `diario`: o diário de todas as máquinas.
 * - `op`: as opções do serviço. `podeLancar`: mostra o botão de adicionar.
 * - `onAbrir(maquinaDoServico)`; `onAdicionar()`.
 *
 * - D-PROD-643: `titulo` (padrão "Máquinas no serviço"); "Saíram do serviço" mostra as que saíram (só leitura, com a
 *   data da saída), sem o botão de adicionar.
 *
 * @param {{ itens: any[], diario: any[], op: import("./regrasDoServico").OpcoesDoServico, podeLancar: boolean,
 *   onAbrir: (maquina: any) => void, onAdicionar: () => void, titulo?: string }} props
 */
export default function MaquinasEmAndamento({ itens, diario, op, podeLancar, onAbrir, onAdicionar, titulo = t("machinery.maquinasNoServico", "Máquinas no serviço") }) {
  return (
    <>
      <div className="mk-atp__titulo">{titulo}</div>
      {itens.length ? (
        <div className="mk-atp__lista" data-testid="atividade-andamento-maquinas">
          {itens.map((m) => {
            const { maq, imp } = nomesDaMaquina(m, op);
            const daMaquina = diario.filter((d) => String(d.maquina_servico_id) === String(m.id));
            const dias = daMaquina.filter((d) => tipoDoRegistro(d) === "dia");
            const aberto = deslocamentoAberto(daMaquina);
            const horas = dias.reduce((s, d) => s + (usoDoDia(d) || 0), 0);
            const area = dias.reduce((s, d) => s + areaFeita(d), 0);
            return (
              <button key={m.id} type="button" className="mk-atp__linha" onClick={() => onAbrir(m)} data-testid="atividade-maquina-do-servico">
                <span className="mk-atp__linha-txt">
                  <strong>{textoDeLinha(`${maq}${imp ? ` + ${imp}` : ""}`)}</strong>
                  <small>
                    {aberto ? (aberto.hora_inicio ? t("machinery.emDeslocamentoDesde", "Em deslocamento desde {{hora_inicio}} · ", { hora_inicio: aberto.hora_inicio }) : t("machinery.emDeslocamento", "Em deslocamento · ")) : ""}
                    {m.ativo === false && m.saiu_em ? t("machinery.saiuEm", "Saiu em {{saiu_em}} · ", { saiu_em: diaBr(String(m.saiu_em).slice(0, 10)) }) : ""}
                    {textoDeLinha(String(m.operador_nome || "—").toUpperCase())}
                    {horas ? ` · ${numeroBr(horas)} h` : ""}
                    {" · "}
                    {dias.length ? `${dias.length} ${dias.length === 1 ? "dia" : "dias"}` : t("machinery.semDiaLancado", "sem dia lançado")}
                  </small>
                </span>
                <span className="mk-atp__linha-val">{area ? `${numeroBr(area)} ha` : horas ? `${numeroBr(horas)} h` : "—"}</span>
                <Seta size={18} aria-hidden />
              </button>
            );
          })}
        </div>
      ) : (
        <TextoVazio>{t("machinery.nenhumaMaquinaNoServico", "Nenhuma máquina no serviço.")}</TextoVazio>
      )}
      {podeLancar ? <BotaoAdicionarMaquina onClick={onAdicionar}>{itens.length ? t("machinery.adicionarOutraMaquina", "Adicionar outra máquina") : t("machinery.adicionarMaquina", "Adicionar máquina")}</BotaoAdicionarMaquina> : null}
    </>
  );
}
