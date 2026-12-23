import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { confirmarExclusao } from "@/lib/maikeConfirmar";
import { notifyError, notifyInfo } from "@/lib/maikeNotify";
import { listarParceirosPagina } from "@/services/parceiroService";
import { todasAsPaginas } from "@/lib/todasAsPaginas";
import { corpoDaCorrecaoDaManutencao } from "@/services/manutencaoBemService";
import TelaManutencoesDoBem, { TelaManutencaoDoBem } from "./TelaManutencoesDoBem";
import TelaLancarManutencaoBem from "./TelaLancarManutencaoBem";
import TelaConcluirManutencao from "./TelaConcluirManutencao";
import TelaPlanoManutencao from "./TelaPlanoManutencao";
import { RAIZ_DO_BEM, useManutencaoDoBem } from "./useManutencaoDoBem";
import { MENSAGEM_DA_RECUSA, dadosDaManutencao, formDaManutencao, nomesDaManutencao } from "./regrasDaManutencao";
import { useTentativaDeCriacao } from "@/hooks/useTentativaDeCriacao";
import { t } from "@/lib/i18n";

/**
 * @typedef {{ nome: "lista" } | { nome: "lancar" } | { nome: "detalhe", id: string } | { nome: "corrigir", id: string, versao?: string } | { nome: "concluir", id: string } | { nome: "plano", id: string|null }} TelaDaManutencao
 */

/**
 * A mensagem de uma recusa do servidor: a frase conhecida pelo motivo, ou a do próprio servidor.
 * @param {unknown} e @param {string} padrao
 */
const mensagemDoErro = (e, padrao) => {
  const motivo = /** @type {any} */ (e)?.details?.reason;
  return /** @type {any} */ (MENSAGEM_DA_RECUSA)[String(motivo || "")] || getApiErrorMessage(e, padrao);
};

/**
 * As oficinas (parceiros ativos da fazenda). Sem permissão de ver Parceiros ou sem rede, `null`: o campo não aparece e
 * a manutenção vai sem oficina (a gravada na correção continua, porque só o que muda é enviado).
 * @param {string} fazenda @returns {Array<{ id: string, rotulo: string, detalhe: string|null }> | null}
 */
function useOficinas(fazenda) {
  const q = useQuery({
    queryKey: [...RAIZ_DO_BEM, "oficinas", fazenda],
    queryFn: () => todasAsPaginas((cursor) => listarParceirosPagina(fazenda, { limit: 100, ativo: true, cursor })),
    enabled: Boolean(fazenda),
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  if (q.isError || !Array.isArray(q.data)) return null;
  return q.data.map((p) => ({ id: String(p.id), rotulo: String(p.nome || p.razao_social || "").toUpperCase(), detalhe: p.cidade ? String(p.cidade) : null }));
}

/**
 * D-PROD-644 — a MANUTENÇÃO DO BEM inteira, numa pilha de telas: a lista (planos e manutenções) → lançar, o detalhe →
 * corrigir / concluir / excluir, e o plano (novo, alterar, excluir). Abre do serviço (a máquina do serviço: a
 * manutenção leva `maquina_servico_id`) e do cadastro do bem no Patrimônio. Tela cheia no celular e no app, diálogo no
 * computador: quem chama decide a casca (o painel do pasto ou o `LancLoteDialogo`).
 *
 * @param {{ bem: { id: string, nome?: string, medidor_tipo?: string|null, medidor_unidade?: string|null }, fazenda: string, hoje: string,
 *   produtos: any[], depositos: any[], permissoes: import("./TelaManutencoesDoBem").PermissoesDaManutencao, maquinaServicoId?: string|null,
 *   sub?: string, onVoltar: () => void, onHistorico?: (() => void) | null, telaInicial?: TelaDaManutencao }} props
 */
export default function ManutencaoDoBem({ bem, fazenda, hoje, produtos, depositos, permissoes, maquinaServicoId = null, sub = "", onVoltar, onHistorico = null, telaInicial = { nome: "lista" } }) {
  const [tela, setTela] = useState(/** @type {TelaDaManutencao} */ (telaInicial));
  const [erro, setErro] = useState(/** @type {string|null} */ (null));
  const dados = useManutencaoDoBem(fazenda, bem.id, bem.nome ?? null, hoje);
  const oficinas = useOficinas(fazenda);
  const tentativa = useTentativaDeCriacao(tela);
  const subDaTela = sub || String(bem?.nome || "").toUpperCase();

  const ir = (/** @type {TelaDaManutencao} */ t) => {
    setErro(null);
    setTela(t);
  };
  const registroDe = (/** @type {string} */ id) => dados.manutencoes.find((m) => String(m.id) === String(id)) || null;
  const planoDe = (/** @type {string|null} */ id) => (id ? dados.planos.find((p) => String(p.id) === String(id)) || null : null);

  if (tela.nome === "lancar") {
    return (
      <TelaLancarManutencaoBem
        bem={bem}
        planos={dados.planos}
        produtos={produtos}
        depositos={depositos}
        oficinas={oficinas}
        hoje={hoje}
        sub={subDaTela}
        enviando={dados.lancar.isPending}
        erro={erro}
        onVoltar={() => ir({ nome: "lista" })}
        onGravar={(d) =>
          dados.lancar.mutate(
            { ...d, maquina_servico_id: maquinaServicoId, tela: nomesDaManutencao(d, { planos: dados.planos, oficinas, produtos, depositos }) },
            { onSuccess: () => ir({ nome: "lista" }), onError: (e) => setErro(mensagemDoErro(e, t("machinery.naoFoiPossivelLancarAManutencao", "Não foi possível lançar a manutenção."))) },
          )
        }
      />
    );
  }

  if (tela.nome === "plano") {
    const plano = planoDe(tela.id);
    return (
      <TelaPlanoManutencao
        plano={plano}
        bem={bem}
        hoje={hoje}
        sub={subDaTela}
        enviando={dados.criarPlano.isPending || dados.alterarPlano.isPending || dados.excluirPlano.isPending}
        erro={erro}
        onVoltar={() => ir({ nome: "lista" })}
        onGravar={(form) => {
          if (plano && !permissoes.editar) return;
          const fim = { onSuccess: () => ir({ nome: "lista" }), onError: (/** @type {unknown} */ e) => setErro(mensagemDoErro(e, t("machinery.naoFoiPossivelGravarOPlano", "Não foi possível gravar o plano."))) };
          if (plano) dados.alterarPlano.mutate({ id: String(plano.id), dados: form }, fim);
          else dados.criarPlano.mutate({ dados: form, tentativa }, fim);
        }}
        onExcluir={
          plano && permissoes.excluir
            ? async () => {
                const ok = await confirmarExclusao(t("machinery.asManutencoesQueCumpriramOPlanoContinuam", "As manutenções que cumpriram o plano continuam."), { titulo: t("machinery.excluirOPlanoDePreventiva", "Excluir o plano de preventiva?"), textoConfirmar: t("common.excluir", "Excluir") });
                if (ok) dados.excluirPlano.mutate(String(plano.id), { onSuccess: () => ir({ nome: "lista" }), onError: (e) => setErro(mensagemDoErro(e, t("machinery.naoFoiPossivelExcluirOPlano", "Não foi possível excluir o plano."))) });
              }
            : null
        }
      />
    );
  }

  const registro = "id" in tela && tela.id ? registroDe(String(tela.id)) : null;

  if (tela.nome === "corrigir" && registro) {
    return (
      <TelaLancarManutencaoBem
        registro={registro}
        bem={bem}
        planos={dados.planos}
        produtos={produtos}
        depositos={depositos}
        oficinas={oficinas}
        hoje={hoje}
        sub={subDaTela}
        enviando={dados.corrigir.isPending}
        erro={erro}
        onVoltar={() => ir({ nome: "detalhe", id: String(registro.id) })}
        onGravar={(_d, form) => {
          const campos = corpoDaCorrecaoDaManutencao(dadosDaManutencao(formDaManutencao(registro, hoje)), dadosDaManutencao(form));
          if (!Object.keys(campos).length) {
            notifyInfo(t("machinery.semAlteracoes", "Sem alterações"), t("machinery.nadaFoiAlterado", "Nada foi alterado."));
            ir({ nome: "detalhe", id: String(registro.id) });
            return;
          }
          dados.corrigir.mutate(
            // D-PROD-702: a versão de quando a tela abriu; se outra pessoa corrigiu no meio, o servidor recusa e avisa.
            { id: String(registro.id), campos: tela.versao ? { ...campos, versao_esperada: tela.versao } : campos },
            { onSuccess: () => ir({ nome: "detalhe", id: String(registro.id) }), onError: (e) => setErro(mensagemDoErro(e, t("machinery.naoFoiPossivelCorrigirAManutencao", "Não foi possível corrigir a manutenção."))) },
          );
        }}
      />
    );
  }

  if (tela.nome === "concluir" && registro) {
    return (
      <TelaConcluirManutencao
        registro={registro}
        bem={bem}
        hoje={hoje}
        sub={subDaTela}
        enviando={dados.concluir.isPending}
        erro={erro}
        onVoltar={() => ir({ nome: "detalhe", id: String(registro.id) })}
        onGravar={(form) =>
          dados.concluir.mutate(
            { id: String(registro.id), dados: form },
            { onSuccess: () => ir({ nome: "detalhe", id: String(registro.id) }), onError: (e) => setErro(mensagemDoErro(e, t("machinery.naoFoiPossivelConcluirAManutencao", "Não foi possível concluir a manutenção."))) },
          )
        }
      />
    );
  }

  if (tela.nome === "detalhe" && registro) {
    return (
      <TelaManutencaoDoBem
        registro={registro}
        bem={bem}
        permissoes={permissoes}
        sub={subDaTela}
        excluindo={dados.excluir.isPending}
        onVoltar={() => ir({ nome: "lista" })}
        onCorrigir={() => ir({ nome: "corrigir", id: String(registro.id), versao: registro.updatedAt })}
        onConcluir={() => ir({ nome: "concluir", id: String(registro.id) })}
        onExcluir={async () => {
          const ok = await confirmarExclusao(registro._aguardando ? t("machinery.elaAindaNaoSubiuSaiSoDeste", "Ela ainda não subiu: sai só deste aparelho.") : t("machinery.asPecasVoltamAoEstoqueAManutencao", "As peças voltam ao estoque. A manutenção sai do histórico da máquina."), { titulo: t("machinery.excluirAManutencao", "Excluir a manutenção?"), textoConfirmar: t("common.excluir", "Excluir") });
          if (!ok) return;
          dados.excluir.mutate(String(registro.id), {
            onSuccess: () => ir({ nome: "lista" }),
            onError: (e) => notifyError(t("machinery.naoFoiPossivelExcluir", "Não foi possível excluir"), mensagemDoErro(e, t("machinery.tenteDeNovo", "Tente de novo."))),
          });
        }}
      />
    );
  }

  return (
    <TelaManutencoesDoBem
      bem={bem}
      manutencoes={dados.manutencoes}
      planos={dados.planos}
      carregando={dados.carregando}
      erroDeLeitura={dados.erroDeLeitura ? mensagemDoErro(dados.erroDeLeitura, t("machinery.naoFoiPossivelLerAsManutencoes", "Não foi possível ler as manutenções.")) : null}
      permissoes={permissoes}
      sub={subDaTela}
      onVoltar={onVoltar}
      onLancar={() => ir({ nome: "lancar" })}
      onAbrir={(m) => ir({ nome: "detalhe", id: String(m.id) })}
      onNovoPlano={() => ir({ nome: "plano", id: null })}
      onAbrirPlano={(p) => ir({ nome: "plano", id: String(p.id) })}
      onHistorico={onHistorico}
    />
  );
}
