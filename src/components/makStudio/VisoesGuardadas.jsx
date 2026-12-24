import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { MenuDaLinha } from "./PecasDoStudio";
import { useEnvioUnico } from "./useEnvioUnico";
import { CHAVE_DO_USO, alterarVisao, apagarVisao, criarVisao, visoesGuardadas } from "@/services/usoDoStudioService";
import { confirmarExclusao } from "@/lib/maikeConfirmar";
import { notifySuccess } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";

/** @typedef {import("../../../compartilhado/makStudio/servico/visoes.js").Visao} Visao @typedef {import("../../../compartilhado/makStudio/visoesGuardadas.js").DadosDaVisao} DadosDaVisao */

/**
 * As visões guardadas de um módulo. Sem internet, sem a tabela no servidor ou se ele não responder, não há nenhuma, e a lista segue como é.
 * @param {{ modulo: import("@/services/usoDoStudioService").Disponivel, quem: import("@/services/usoDoStudioService").Quem, online: boolean, naTela: () => DadosDaVisao, aoAbrir: (dados: DadosDaVisao, fora: number) => void }} o
 *   `naTela`: a lista como está agora
 */
export function useVisoesGuardadas({ modulo, quem, online, naTela, aoAbrir }) {
  const cliente = useQueryClient();
  const onde = useMemo(() => ({ modulo_id: modulo.id, empresa_id: quem.empresa_id, ambiente: quem.ambiente }), [modulo.id, quem.empresa_id, quem.ambiente]);
  const chave = useMemo(() => [CHAVE_DO_USO, "visoes", ...Object.values(onde)], [onde]);
  const { data } = useQuery({ queryKey: chave, queryFn: () => visoesGuardadas(onde), enabled: online, staleTime: 60_000, retry: false });
  const { enviando, enviar } = useEnvioUnico(modulo.documento);
  const [aberta, setAberta] = useState(/** @type {string|null} */ (null));
  const [janela, setJanela] = useState(/** @type {Visao|"nova"|null} */ (null));
  const recarregar = () => cliente.invalidateQueries({ queryKey: chave });
  const naoGuardou = t("studio.naoGuardouAVisao", "A visão não foi guardada");
  return {
    visoes: data?.visoes ?? [], disponivel: online && data?.disponivel === true, paraTodos: data?.para_todos === true, aberta, janela, setJanela, enviando,
    soltar: () => setAberta(null),
    abrir: (/** @type {Visao} */ v) => { setAberta(v.id); aoAbrir(v.dados, v.fora); },
    comoOModulo: () => { setAberta(null); aoAbrir({}, 0); },
    /** @param {{ nome: string, de_todos: boolean }} o */
    guardar: async ({ nome, de_todos }) => {
      const r = janela === "nova" ? await enviar(naoGuardou, { ...onde, nome, de_todos, dados: naTela() }, criarVisao)
        : janela && await enviar(naoGuardou, { ...onde, id: janela.id, versao: janela.versao, nome }, alterarVisao);
      if (!r) return;
      if (janela === "nova") { setAberta(r.visao?.id ?? null); notifySuccess(t("studio.visaoGuardada", "Visão guardada")); }
      setJanela(null);
      await recarregar();
    },
    atualizar: async (/** @type {Visao} */ v) => {
      if (!(await enviar(naoGuardou, { ...onde, id: v.id, versao: v.versao, dados: naTela() }, alterarVisao))) { await recarregar(); return; }
      notifySuccess(t("studio.visaoAtualizada", "Visão atualizada"));
      await recarregar();
    },
    apagar: async (/** @type {Visao} */ v) => {
      const descricao = v.de_todos ? t("studio.apagarVisaoDeTodos", "Ela some para todos que usam este módulo. Os registros não mudam.") : t("studio.apagarVisaoSua", "Os registros não mudam.");
      if (!(await confirmarExclusao(descricao, { titulo: t("studio.apagarVisao", "Apagar a visão {{nome}}?", { nome: v.nome }), textoConfirmar: t("studio.apagar", "Apagar") }))) return;
      if (await enviar(t("studio.naoApagou", "Não foi apagado"), { ...onde, id: v.id, versao: v.versao }, apagarVisao)) setAberta(null);
      await recarregar();
    },
  };
}

/** As visões guardadas, a um toque; com uma aberta, o menu do que dá para fazer com ela. @param {{ guardadas: ReturnType<typeof useVisoesGuardadas> }} props */
export function BarraDasVisoesGuardadas({ guardadas: g }) {
  if (!g.disponivel || !g.visoes.length) return null;
  const v = g.visoes.find((x) => x.id === g.aberta) ?? null;
  return (
    <div className="flex items-center gap-2" style={{ marginBottom: 8 }} data-testid="uso-visoes-guardadas">
      <div className="mk-studio__abas" style={{ flex: "0 1 auto", minWidth: 0 }} role="tablist" aria-label={t("studio.visoesGuardadas", "Visões guardadas")}>
        {g.visoes.map((x) => <button key={x.id} type="button" role="tab" aria-selected={x === v} title={x.de_todos ? t("studio.visaoDeTodos", "De todos que usam o módulo") : t("studio.visaoSua", "Só sua")} onClick={() => g.abrir(x)}>{x.nome}</button>)}
      </div>
      <MenuDaLinha
        rotulo={t("studio.opcoesDasVisoes", "Opções das visões")}
        itens={[
          ...(v?.pode_mudar ? [
            { id: "atualizar", titulo: t("studio.atualizarVisao", "Atualizar com o que está na tela"), desativado: g.enviando, fazer: () => void g.atualizar(v) },
            { id: "renomear", titulo: t("studio.renomear", "Renomear"), fazer: () => g.setJanela(v) },
          ] : []),
          { id: "nova", titulo: t("studio.guardarVisao", "Guardar esta visão"), fazer: () => g.setJanela("nova") },
          { id: "modulo", titulo: t("studio.comoOModuloAbre", "Ver como o módulo abre"), fazer: g.comoOModulo },
          ...(v?.pode_mudar ? [{ id: "apagar", titulo: t("studio.apagar", "Apagar"), destrutivo: true, desativado: g.enviando, fazer: () => void g.apagar(v) }] : []),
        ]}
      />
    </div>
  );
}

/** O nome da visão e, numa nova, para quem ela é. @param {{ guardadas: ReturnType<typeof useVisoesGuardadas> }} props */
export function JanelaDaVisao({ guardadas: g }) {
  const nova = g.janela === "nova";
  const [nome, setNome] = useState(g.janela && g.janela !== "nova" ? g.janela.nome : "");
  const [deTodos, setDeTodos] = useState(false);
  const [erro, setErro] = useState("");
  const enviar = (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    if (!nome.trim()) { setErro(t("studio.digaONomeDaVisao", "Diga o nome da visão.")); return; }
    void g.guardar({ nome: nome.trim(), de_todos: deTodos });
  };
  return (
    <B1Janela
      aberto onFechar={() => g.setJanela(null)} podeFechar={!g.enviando} testId="uso-janela-visao"
      titulo={nova ? t("studio.guardarVisao", "Guardar esta visão") : t("studio.renomear", "Renomear")}
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={() => g.setJanela(null)} disabled={g.enviando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="uso-visao" className="tb-btn tb-btn-green" disabled={g.enviando}>{g.enviando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      <form id="uso-visao" onSubmit={enviar} noValidate>
        {nova ? <p className="mk-studio__nota">{t("studio.oQueAVisaoGuarda", "Guarda a busca, os filtros, a ordem, as colunas e a forma de ver como estão agora.")}</p> : null}
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
          <CampoTexto label={t("common.nome", "Nome")} value={nome} onChange={setNome} required keepCase maxLength={LIMITES.nomeDaVisao} span={12} testId="uso-visao-nome" />
          {nova && g.paraTodos ? <B1ChaveRow label={t("studio.visaoParaTodos", "Para todos que usam este módulo")} checked={deTodos} span={12} onChange={setDeTodos} /> : null}
        </div>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
