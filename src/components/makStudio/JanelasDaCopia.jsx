import React, { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import JanelaDoNome from "./JanelaDoNome";
import { Linha, Linhas, Nota } from "./PecasDoStudio";
import { CHAVE_DO_STUDIO } from "./useMesaDoStudio";
import { CHAVE_DO_USO, CHAVES_DOS_MONTADORES } from "@/domain/makStudio/chaves";
import { copiaDe, nomeDoArquivoDoModulo, recusaDoArquivo, sobrasEmPalavras } from "@/domain/makStudio/copiaNaTela";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { bytesDoBlob } from "@/lib/arquivos/conteudoBinario";
import { baixarArquivo } from "@/lib/baixarArquivo";
import { filtroDoSeletorDeArquivo } from "@/lib/nativo/seletorDeArquivoIos";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { avisar } from "@/lib/maikeConfirmar";
import { notifySuccess } from "@/lib/maikeNotify";
import { abrirConjunto, fraseDaRecusa, guardarRascunho, listarDoStudio } from "@/services/makStudioService";
import { t } from "@/lib/i18n";
import { LETRAS_DO_ARQUIVO, comNomeNovo, lerArquivo, ligarAosDaqui, nomeLivre, paraArquivo, pecasDaCopia } from "../../../compartilhado/makStudio/copia.js";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { camposVivos } from "../../../compartilhado/makStudio/definicao.js";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";

/** @typedef {import("@/domain/makStudio/listaDoStudio").LinhaDoStudio} LinhaDoStudio @typedef {(fazer: (c: any) => any, copia?: boolean) => void} Comecar */
const naoAbriu = (/** @type {unknown} */ e) => fraseDaRecusa(e, t("studio.naoDeuParaAbrir", "Não foi possível abrir. Confira a internet e tente de novo."));
/** O módulo e o aplicativo dele, como estão no rascunho. @param {LinhaDoStudio} linha */
const gravadasDa = async (linha) => (await abrirConjunto(linha)).pecas.map((p) => ({ chave: p.chave, id: String(p.definicao.id), documento: p.definicao.rascunho }));
/** O que já existe, da mesma leitura da lista. */
export const useListaDoStudio = () => useQuery({ queryKey: [CHAVE_DO_STUDIO, "definicoes"], queryFn: listarDoStudio });

/** @param {{ aoFechar: () => void, form: string, rotulo: string, parado?: boolean }} props */
const Rodape = ({ aoFechar, form, rotulo, parado = false }) => (
  <>
    <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={parado}>{t("common.cancelar", "Cancelar")}</button>
    <button type="submit" form={form} className="tb-btn tb-btn-green" disabled={parado}>{rotulo}</button>
  </>
);
const Grade = (/** @type {{ children: React.ReactNode }} */ { children }) => <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>{children}</div>;
const NENHUM = "#nenhum";
const pedeNome = () => t("studio.digaONomeDoModulo", "Diga o nome.");

/** Um módulo novo igual a um que já existe. @param {{ linha: LinhaDoStudio, comecar: Comecar, aoFechar: () => void }} props */
export function JanelaDaCopia({ linha, comecar, aoFechar }) {
  const nomes = (useListaDoStudio().data?.linhas ?? []).map((l) => l.nome);
  const [nome, setNome] = useState(() => nomeLivre(copiaDe(linha.nome), nomes));
  const [erro, setErro] = useState("");
  const [lendo, setLendo] = useState(false);
  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    if (!nome.trim()) { setErro(pedeNome()); return; }
    setLendo(true);
    try {
      const pecas = pecasDaCopia(await gravadasDa(linha), nome.trim());
      comecar((c) => c.doModelo({ id: null, pecas }), true);
    } catch (x) { setErro(naoAbriu(x)); setLendo(false); }
  };
  return (
    <B1Janela aberto onFechar={aoFechar} podeFechar={!lendo} titulo={t("studio.duplicarNome", "Duplicar {{nome}}", { nome: linha.nome })} testId="studio-janela-copia" rodape={<Rodape aoFechar={aoFechar} form="studio-copia" rotulo={t("common.duplicar", "Duplicar")} parado={lendo} />}>
      <form id="studio-copia" onSubmit={enviar} noValidate>
        <Grade><CampoTexto label={t("studio.nomeDaCopia", "Nome da cópia")} value={nome} onChange={setNome} required keepCase maxLength={LIMITES.nome} span={12} error={erro || undefined} testId="studio-copia-nome" /></Grade>
        <Nota>{t("studio.copiaNota", "A cópia leva os campos, as regras, a lista e o aplicativo. Os registros, as versões e quem tem acesso ficam no original.")}</Nota>
      </form>
    </B1Janela>
  );
}

/** Traz um módulo guardado em arquivo. Nada é gravado aqui: o que entra é uma proposta, como um modelo pronto. @param {{ comecar: Comecar, aoFechar: () => void }} props */
export function JanelaDoArquivo({ comecar, aoFechar }) {
  const entrada = useRef(/** @type {HTMLInputElement|null} */ (null));
  const existe = useListaDoStudio().data;
  const [lido, setLido] = useState(/** @type {import("../../../compartilhado/makStudio/copia.js").Lido|null} */ (null));
  const [nome, setNome] = useState("");
  const [escolhas, setEscolhas] = useState(/** @type {Record<string, string>} */ ({}));
  const [erro, setErro] = useState("");
  const ler = async (/** @type {React.ChangeEvent<HTMLInputElement>} */ e) => {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    const r = arquivo.size > LETRAS_DO_ARQUIVO * 3 ? /** @type {const} */ ({ ok: false, codigo: "grande", mensagem: "" }) : lerArquivo(await bytesDoBlob(arquivo).then((b) => new TextDecoder().decode(b), () => ""), { catalogo: CATALOGO_DO_MAIKE });
    if (r.ok !== true) { setLido(null); setErro(recusaDoArquivo(r)); return; }
    setErro("");
    setLido(r.lido);
    setEscolhas({});
    setNome(nomeLivre(String(r.lido.pecas.find((p) => p.documento.tipo === "modulo")?.documento.nome ?? ""), (existe?.linhas ?? []).map((l) => l.nome)));
  };
  const enviar = (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    if (!lido) { entrada.current?.click(); return; }
    if (!nome.trim()) { setErro(pedeNome()); return; }
    const pecas = comNomeNovo(ligarAosDaqui(lido, escolhas).pecas, nome.trim());
    comecar((c) => c.doModelo({ id: null, pecas }), true);
  };
  const def = lido?.pecas.find((p) => p.documento.tipo === "modulo")?.documento;
  const naoVem = lido ? sobrasEmPalavras([...lido.sobras, ...ligarAosDaqui(lido, escolhas).sobras]) : [];
  const vem = def ? [
    t("studio.vemCampos", { one: "{{count}} campo", other: "{{count}} campos" }, { count: camposVivos(def).length }),
    def.regras?.length ? t("studio.vemRegras", { one: "{{count}} regra", other: "{{count}} regras" }, { count: def.regras.length }) : "",
    def.fluxo?.etapas ? t("studio.asEtapas", "as etapas do processo") : "", def.fluxo?.aprovacao ? t("studio.aAprovacao", "a aprovação") : "", lido && lido.pecas.length > 1 ? t("studio.oAplicativo", "o aplicativo") : "",
  ].filter(Boolean).join(", ") : "";
  return (
    <B1Janela aberto onFechar={aoFechar} titulo={t("studio.trazerDeArquivo", "Trazer de um arquivo")} testId="studio-janela-arquivo" rodape={<Rodape aoFechar={aoFechar} form="studio-arquivo" rotulo={lido ? t("studio.trazer", "Trazer") : t("studio.escolherArquivo", "Escolher arquivo")} />}>
      <form id="studio-arquivo" onSubmit={enviar} noValidate>
        {lido ? (
          <>
            <Grade>
              <CampoTexto label={t("common.nome", "Nome")} value={nome} onChange={setNome} required keepCase maxLength={LIMITES.nome} span={12} testId="studio-arquivo-nome" />
              {lido.fora.map((f) => (
                <CampoSelect
                  key={f.chave} span={12} value={escolhas[f.chave] || NENHUM} onChange={(v) => setEscolhas((x) => ({ ...x, [f.chave]: v === NENHUM ? "" : v }))}
                  label={f.nome ? t("studio.queModuloE", "Que módulo daqui é \"{{nome}}\"?", { nome: f.nome }) : t("studio.queModuloEEsse", "Este módulo se liga a outro. Qual é ele aqui?")}
                  dica={t("studio.semEscolhaSai", "Sem um módulo escolhido, o campo que se ligava a ele não vem.")}
                  options={[{ value: NENHUM, label: t("studio.nenhumDeles", "Nenhum") }, ...(existe?.modulos ?? []).map((m) => ({ value: m.id, label: m.nome }))]}
                />
              ))}
            </Grade>
            <Nota>{t("studio.vaoEntrar", "Vão entrar: {{lista}}. Só entra em uso quando você tocar em Usar agora.", { lista: vem })}</Nota>
            {naoVem.length ? <><Nota>{t("studio.naoVem", "Não vem:")}</Nota><Linhas>{naoVem.map((x) => <Linha key={x} nome={x} />)}</Linhas></> : null}
            {lido.problemas.length ? <Nota>{t("studio.arquivoComPendencias", { one: "Falta {{count}} coisa para publicar. Depois de trazer, a tela mostra o que é.", other: "Faltam {{count}} coisas para publicar. Depois de trazer, a tela mostra quais são." }, { count: lido.problemas.length })}</Nota> : null}
          </>
        ) : <Nota>{t("studio.trazerDeArquivoNota", "Escolha o arquivo que foi guardado no MAK Studio de outra conta. Você confere tudo antes de entrar.")}</Nota>}
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
      <input ref={entrada} type="file" accept={filtroDoSeletorDeArquivo(".json,application/json")} hidden onChange={(e) => void ler(e)} aria-label={t("studio.escolherArquivo", "Escolher arquivo")} data-testid="studio-arquivo" />
    </B1Janela>
  );
}

/** Guarda a montagem num arquivo. Só no site: o aplicativo do aparelho não entrega arquivo (D-PROD-567). @param {LinhaDoStudio} linha @param {ReadonlyArray<{ id: string, nome: string }>} modulos */
export const guardarEmArquivo = async (linha, modulos) => {
  try {
    const { texto, sobras } = paraArquivo(await gravadasDa(linha), new Map(modulos.map((m) => [m.id, m])));
    baixarArquivo(nomeDoArquivoDoModulo(linha.nome), "application/json", texto);
    const ficou = sobrasEmPalavras(sobras);
    const nota = t("studio.arquivoGuardadoNota", "Vai só a montagem, sem registros. Os textos vão como você escreveu: confira se não há nome de ninguém neles.");
    if (ficou.length) await avisar(t("studio.arquivoGuardado", "Módulo guardado no arquivo"), `${nota} ${t("studio.naoFoi", "Não foi:")} ${ficou.join(" ")}`);
    else notifySuccess(t("studio.arquivoGuardado", "Módulo guardado no arquivo"), nota);
  } catch (e) { await avisar(t("studio.naoDeuParaGuardarArquivo", "Não deu para guardar no arquivo"), naoAbriu(e)); }
};

/** O nome, a categoria e o ícone, direto da lista. @param {{ linha: LinhaDoStudio, aoFechar: () => void }} props */
export function JanelaDaIdentidade({ linha, aoFechar }) {
  const cliente = useQueryClient();
  const empresaId = useEmpresaSelecionadaId();
  const [guardando, setGuardando] = useState(false);
  const operacao = useRef({ de: "", codigo: "" });
  const aberto = useQuery({ queryKey: [CHAVE_DO_STUDIO, "conjunto", linha.id, linha.aplicativo_id], queryFn: () => abrirConjunto(linha), retry: false, refetchOnWindowFocus: false });
  const [mostrou, setMostrou] = useState(false);
  // Abre com o que está no servidor agora; a releitura que vem com o salvar não troca a janela pelo "Carregando".
  const conjunto = mostrou || !aberto.isFetching ? aberto.data : undefined;
  if (conjunto && !mostrou) setMostrou(true);
  const doc = (/** @type {string} */ chave) => conjunto?.pecas.find((p) => p.chave === chave)?.definicao.rascunho ?? null;
  const mudarJuntos = async (/** @type {ReadonlyArray<readonly [string, any[]]>} */ partes) => {
    const pecas = partes.flatMap(([chave, alteracoes]) => (conjunto?.pecas ?? []).filter((p) => p.chave === chave).map((p) => ({ chave, id: p.definicao.id, versao: p.definicao.versao, documento: p.definicao.rascunho, alteracoes })));
    const de = JSON.stringify(pecas.map(({ documento: _d, ...p }) => p));
    if (operacao.current.de !== de) operacao.current = { de, codigo: novoIdDoAparelho() };
    setGuardando(true);
    try {
      await guardarRascunho({ operacao: operacao.current.codigo, empresaId, pecas });
      if (linha.situacao !== "rascunho") notifySuccess(t("studio.salvoFaltaPublicar", "Salvo"), t("studio.valeDepoisDePublicar", "Para valer para todos, teste e publique."));
      return null;
    } catch (e) {
      return fraseDaRecusa(e, t("studio.naoDeuParaGuardar", "Não deu para guardar agora. Confira a internet e tente de novo."));
    } finally {
      await Promise.all([[CHAVE_DO_STUDIO], [CHAVE_DO_USO], ...CHAVES_DOS_MONTADORES].map((queryKey) => cliente.invalidateQueries({ queryKey })));
      setGuardando(false);
    }
  };
  if (!conjunto) return <B1Janela aberto onFechar={aoFechar} titulo={linha.nome} testId="studio-janela-nome"><Nota>{aberto.error && !aberto.isFetching ? naoAbriu(aberto.error) : t("common.carregando", "Carregando…")}</Nota></B1Janela>;
  return <JanelaDoNome mesa={/** @type {any} */ ({ modulo: doc("modulo"), aplicativo: doc("aplicativo"), guardando, mudarJuntos })} aoFechar={aoFechar} />;
}
