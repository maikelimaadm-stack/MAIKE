import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { MAXIMO_DE_GRUPOS, grupoNovo, retirarGrupo } from "@/domain/makStudio/campoCompleto";
import { confirmar } from "@/lib/maikeConfirmar";
import { t } from "@/lib/i18n";
import { createPageUrl } from "@/utils";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { camposVivos } from "../../../compartilhado/makStudio/definicao.js";

/** O nome de um grupo, novo ou que já existe. @param {{ def: Record<string, any>, grupo: { id: string, nome: string }|null, salvando: boolean, salvar: (alteracoes: any[]) => Promise<string|null>, aoFechar: () => void }} props */
function JanelaDoGrupo({ def, grupo, salvando, salvar, aoFechar }) {
  const [nome, setNome] = useState(grupo?.nome ?? "");
  const [erro, setErro] = useState("");
  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    if (grupo && nome.trim() === grupo.nome) { aoFechar(); return; }
    const r = grupoNovo(grupo ? { ...def, grupos_acesso: def.grupos_acesso.filter((/** @type {any} */ g) => g.id !== grupo.id) } : def, nome);
    const problema = "problema" in r ? r.problema : await salvar([{ op: "definir_grupo", item: grupo ? { ...grupo, nome: r.item.nome } : r.item }]);
    if (problema) setErro(problema); else aoFechar();
  };
  return (
    <B1Janela
      aberto onFechar={aoFechar} podeFechar={!salvando} testId="studio-janela-grupo"
      titulo={grupo ? t("studio.renomearGrupo", "Renomear grupo") : t("studio.novoGrupo", "Novo grupo")}
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={salvando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="studio-grupo" className="tb-btn tb-btn-green" disabled={salvando}>{salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      <form id="studio-grupo" onSubmit={enviar} noValidate>
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
          <CampoTexto label={t("studio.nomeDoGrupo", "Nome do grupo")} value={nome} onChange={setNome} required keepCase maxLength={LIMITES.nome} span={12} error={erro || undefined} testId="studio-grupo-nome" />
        </div>
      </form>
    </B1Janela>
  );
}

/**
 * Os grupos de acesso: cada um esconde os campos dele de quem não o tem. Quem dá o grupo a cada pessoa é a tela Permissões.
 * @param {{ def: Record<string, any>, guardando: boolean, salvar: (alteracoes: any[]) => Promise<string|null>, mudar: (alteracoes: any[]) => Promise<void> }} props `mudar`: avisa sozinho quando não dá
 */
export default function QuemVeOsCampos({ def, guardando, salvar, mudar }) {
  const navegar = useNavigate();
  const [janela, setJanela] = useState(/** @type {null|{ grupo: { id: string, nome: string }|null }} */ (null));
  const grupos = /** @type {Array<{ id: string, nome: string }>} */ (def.grupos_acesso ?? []);
  const camposDo = (/** @type {string} */ id) => camposVivos(def).filter((c) => c.grupo_acesso === id).map((c) => String(c.rotulo));
  const retirar = async (/** @type {{ id: string, nome: string }} */ g) => {
    const campos = camposDo(g.id);
    const ok = await confirmar({
      titulo: t("studio.retirarGrupo", "Retirar o grupo {{grupo}}?", { grupo: g.nome }), textoConfirmar: t("studio.retirar", "Retirar"), perigo: true,
      descricao: campos.length ? t("studio.retirarGrupoNota", "Quando a mudança entrar em uso, todos os que usam o módulo passam a ver: {{campos}}. Para manter algum restrito, troque antes o grupo dele.", { campos: campos.join(", ") }) : t("studio.retirarGrupoVazio", "Nenhum campo usa este grupo."),
    });
    if (ok) await mudar(retirarGrupo(def, g.id));
  };
  return (
    <Cartao
      titulo={t("studio.quemVeOsRestritos", "Quem vê os campos restritos")}
      testId="studio-grupos"
      acao={(
        <div className="mk-studio__cab-acoes">
          {grupos.length ? <Botao rotulo={t("studio.abrirPermissoes", "Abrir Permissões")} onClick={() => navegar(createPageUrl("Permissoes"))} /> : null}
          <Botao comMais rotulo={t("studio.novoGrupo", "Novo grupo")} onClick={() => setJanela({ grupo: null })} disabled={guardando || grupos.length >= MAXIMO_DE_GRUPOS} />
        </div>
      )}
    >
      <Nota>{grupos.length ? t("studio.gruposNota", "Quem não tem o grupo não vê os campos dele. Em Permissões, diga quem vê e quem altera os campos de cada grupo.") : t("studio.semGrupos", "Todos os que usam veem todos os campos. Crie um grupo para esconder alguns, como preço e custo.")}</Nota>
      {grupos.length ? (
        <Linhas>
          {grupos.map((g) => (
            <Linha
              key={g.id} testId={`studio-grupo-${g.id}`} nome={g.nome} detalhe={camposDo(g.id).join(", ") || t("studio.grupoSemCampos", "Nenhum campo ainda. Em um campo, escolha este grupo em Quem vê.")}
              rotuloDoMenu={t("studio.opcoesDoGrupo", "Opções do grupo {{grupo}}", { grupo: g.nome })}
              itens={[
                { id: "renomear", titulo: t("studio.renomear", "Renomear"), simbolo: "pencil", desativado: guardando, fazer: () => setJanela({ grupo: g }) },
                { id: "retirar", titulo: t("studio.retirar", "Retirar"), simbolo: "trash", destrutivo: true, desativado: guardando, fazer: () => void retirar(g) },
              ]}
            />
          ))}
        </Linhas>
      ) : null}
      {janela ? <JanelaDoGrupo def={def} grupo={janela.grupo} salvando={guardando} salvar={salvar} aoFechar={() => setJanela(null)} /> : null}
    </Cartao>
  );
}
