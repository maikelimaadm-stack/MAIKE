import React, { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import DesenhoDoInicio from "./DesenhoDoInicio";
import FaixaDeEnvio, { useReleAFila } from "./FaixaDeEnvio";
import { AvisoDeTeste } from "./RegistroDoModulo";
import { useOnline } from "./UsoDoModulo";
import { atalhosNaTela, detalheDoItem, itensNaTela, numerosDeHoje, sincronizacaoEmPalavras } from "@/domain/makStudio/aplicativoNaTela";
import { CHAVE_DO_USO, podeAbrirTela, usoDoStudio } from "@/services/usoDoStudioService";
import { urlDoModuloCriado } from "@/lib/menuConfig";
import { createPageUrl } from "@/utils";
import { t } from "@/lib/i18n";

/** @typedef {import("@/services/usoDoStudioService").Disponivel} Disponivel @typedef {import("@/services/usoDoStudioService").Quem} Quem */
/** Os que já abriram direto no item escolhido por quem montou: depois da primeira vez, o Voltar e o menu trazem o início. */
const jaAbriu = new Set();

/**
 * D-PROD-812 — o início de um aplicativo do MAK Studio (`?a=<id>`): atalhos, o que falta enviar e aprovar em cada módulo e os números do dia.
 * Tudo sai do que está no aparelho: abre igual com e sem internet.
 * @param {{ aplicativo: Disponivel, disponiveis: Disponivel[], quem: Quem }} props `quem`: já com o aplicativo por onde a pessoa entrou
 */
export default function InicioDoAplicativo({ aplicativo, disponiveis, quem }) {
  const navegar = useNavigate();
  const doc = aplicativo.documento;
  const itens = useMemo(() => itensNaTela(doc, disponiveis, podeAbrirTela), [doc, disponiveis]);
  const modulos = useMemo(() => itens.flatMap((i) => (i.modulo ? [{ id: i.id, nome: i.nome, modulo: i.modulo }] : [])), [itens]);
  const online = useOnline();
  useReleAFila("inicio", online);

  const chave = [CHAVE_DO_USO, "inicio", aplicativo.id, aplicativo.versao, quem.empresa_id, quem.ambiente, quem.usuario.id, quem.hoje];
  const resumos = useQuery({
    queryKey: [...chave, modulos.map((m) => `${m.id}:${m.modulo.versao}`).join(" ")], enabled: modulos.length > 0,
    // O módulo que não deu para ler (sem internet e sem cópia) não esconde os outros.
    queryFn: async () => Object.fromEntries(await Promise.all(modulos.map(async (m) => [m.id, await usoDoStudio.resumo(m.modulo, quem).catch(() => null)]))),
  }).data ?? /** @type {Record<string, import("@/domain/makStudio/aplicativoNaTela").Resumo|null>} */ ({});
  useEffect(() => { if (online) void Promise.resolve(usoDoStudio.preparar?.({ empresa_id: quem.empresa_id, ambiente: quem.ambiente })).catch(() => {}); }, [online, quem.empresa_id, quem.ambiente]);

  const abrir = (/** @type {import("@/domain/makStudio/aplicativoNaTela").ItemNaTela} */ item, nova = false) => navegar(item.modulo
    ? `${createPageUrl(urlDoModuloCriado(item.modulo.id))}&a=${encodeURIComponent(aplicativo.id)}${quem.ambiente === "teste" ? "&teste=1" : ""}${nova ? "&lancar=1" : ""}`
    : createPageUrl(String(item.tela)));
  const primeiro = itens.find((i) => i.id === doc.tela_inicial);
  const vez = `${quem.usuario.id}:${aplicativo.id}:${quem.ambiente}`;
  const direto = Boolean(primeiro) && !jaAbriu.has(vez);
  useEffect(() => { if (direto && primeiro) abrir(primeiro); jaAbriu.add(vez); }, []);

  const prontos = modulos.flatMap((m) => { const r = resumos[m.id]; return r ? [{ ...m, r }] : []; });
  if (direto) return null;
  return (
    <CadastroWorkspace title={t("navigation.modulosCriados", "Módulos criados")} {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className="mk-studio" data-testid="inicio-do-aplicativo" data-permissao-explicita="">
        {quem.ambiente === "teste" ? <AvisoDeTeste /> : null}
        <DesenhoDoInicio
          doc={doc}
          itens={itens}
          atalhos={atalhosNaTela(doc, itens).filter((a) => !a.nova || online || usoDoStudio.politica(/** @type {Disponivel} */ (a.item.modulo), quem).criar)}
          detalhes={Object.fromEntries(prontos.map((x) => [x.id, x.r.guardada ? detalheDoItem(x.r) : t("studio.listaForaDoAparelho", "A lista ainda não está neste aparelho.")]))}
          hoje={prontos.length ? prontos.flatMap((x) => { const texto = numerosDeHoje(x.modulo, x.r, quem); return texto ? [{ id: x.id, nome: x.nome, texto }] : []; }) : null}
          faixa={prontos.length ? <FaixaDeEnvio sincronizacao={sincronizacaoEmPalavras(prontos.map((x) => x.r), online)} online={online} soWifi={prontos.some((x) => usoDoStudio.politica(x.modulo, quem).arquivos_so_wifi)} /> : null}
          abrir={abrir}
        />
      </div>
    </CadastroWorkspace>
  );
}
