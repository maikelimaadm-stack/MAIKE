/**
 * D-PROD-650 — a central de configurações (Sistema, etapa 3): o registro das categorias.
 *
 * Uma categoria só aparece quando tem algo que já funciona para quem a abre (nada de controle fictício). Cada uma
 * tem um id estável (o endereço usa ele: `/configuracoes?categoria=aparencia`), o rótulo, o ícone da biblioteca
 * única e quem a vê. Novas categorias entram aqui, sem mexer na tela.
 *
 * Linhas: `ir` (tela do app), `pagina` (página pública), `acao` (o que a tela faz: abrir a sincronização, trocar
 * o tema ou o idioma) e `info` (só informa).
 *
 * @typedef {{ id: string, titulo: string, sub?: string, tipo: string, destino?: string, marcado?: boolean }} LinhaDeConfiguracao
 * @typedef {{ id: string, rotulo: string, acao: string, descricao: string, soAdministrador?: boolean, linhas: (ctx: ContextoDasConfiguracoes) => LinhaDeConfiguracao[] }} CategoriaDeConfiguracao
 * @typedef {{ administrador: boolean, temaPreferencia: string, idioma?: string, naoEnviados: number, versao: string|null, online?: boolean,
 *   naoEnviadosNoAparelho?: number, estadoSincronizacao?: { estado: string, texto: string, quantos: number } | null }} ContextoDasConfiguracoes
 */

import { OPCOES_DO_TEMA, PAGINAS_DE_AJUDA } from "@/lib/conta/menuDaConta";
import { podeApagarCopias } from "@/lib/offline/apagarCopiasDoAparelho";
import { IDIOMAS } from "@/lib/i18n/idiomas";
import { t } from "@/lib/i18n";

/** @type {readonly CategoriaDeConfiguracao[]} */
export const CATEGORIAS_DE_CONFIGURACAO = Object.freeze([
  {
    id: "conta",
    get rotulo() { return t("settings.conta", "Conta"); },
    acao: "conta",
    get descricao() { return t("settings.perfilSenhaAparelhosConectadosEExclusaoDa", "Perfil, senha, aparelhos conectados e exclusão da conta."); },
    linhas: () => [{ id: "minha-conta", titulo: t("settings.minhaConta", "Minha conta"), sub: t("settings.perfilSenhaESeguranca", "Perfil, senha e segurança"), tipo: "ir", destino: "MinhaConta" }],
  },
  {
    id: "aparencia",
    get rotulo() { return t("settings.aparencia", "Aparência"); },
    acao: "tema",
    get descricao() { return t("settings.temaDesteAparelhoSistemaAcompanhaOModo", "Tema deste aparelho. Sistema acompanha o modo claro ou escuro do aparelho."); },
    linhas: (ctx) => [
      ...OPCOES_DO_TEMA.map((o) => ({ id: `tema:${o.valor}`, titulo: o.rotulo, tipo: /** @type {const} */ ("acao"), marcado: ctx.temaPreferencia === o.valor })),
      { id: "movimento", titulo: t("settings.movimento", "Movimento"), sub: t("settings.reduzirMovimentoSegueAConfiguracaoDoAparelho", "Reduzir movimento segue a configuração do aparelho."), tipo: "info" },
    ],
  },
  {
    // D-PROD-710: o idioma é da pessoa, neste aparelho. Moeda, valores e fuso são da empresa e não mudam com ele.
    id: "regiao",
    get rotulo() { return t("settings.idiomaERegiao", "Idioma e região"); },
    acao: "idioma",
    get descricao() {
      return t("settings.explicaIdioma", "O idioma muda só o texto das telas, para você. Moeda, valores e datas dos registros não mudam. A tradução está em andamento: o que ainda não foi traduzido aparece em português.");
    },
    linhas: (ctx) => IDIOMAS.map((i) => ({ id: `idioma:${i.id}`, titulo: i.nome, tipo: /** @type {const} */ ("acao"), marcado: (ctx.idioma ?? "pt-BR") === i.id })),
  },
  {
    id: "sincronizacao",
    get rotulo() { return t("settings.sincronizacaoEOffline", "Sincronização e offline"); },
    acao: "sincronizar",
    get descricao() { return t("settings.registrosFeitosSemInternetEDadosGuardados", "Registros feitos sem internet e dados guardados no aparelho."); },
    linhas: (ctx) => {
      // D-PROD-655: o estado único da sincronização (`estadoDaSincronizacao`) e "Apagar cópias do aparelho".
      const apagar = podeApagarCopias({ online: ctx.online !== false, naoEnviados: ctx.naoEnviadosNoAparelho ?? ctx.naoEnviados });
      return [
        {
          id: "sincronizacao",
          titulo: t("settings.sincronizacao", "Sincronização"),
          sub: ctx.estadoSincronizacao
            ? `${ctx.estadoSincronizacao.texto}${ctx.estadoSincronizacao.quantos > 0 ? ` (${ctx.estadoSincronizacao.quantos})` : ""}`
            : ctx.naoEnviados > 0 ? t("settings.totalAguardandoEnvio", "{{total}} aguardando envio", { total: ctx.naoEnviados }) : t("settings.tudoEnviado", "Tudo enviado"),
          tipo: "acao",
        },
        {
          id: "apagar-copias",
          titulo: t("settings.apagarCopiasDoAparelho", "Apagar cópias do aparelho"),
          sub: apagar.motivo ?? t("settings.liberaEspaco", "Libera espaço. Os dados são baixados de novo; a fila de envio não é tocada."),
          tipo: apagar.pode ? "acao" : "info",
        },
      ];
    },
  },
  {
    id: "fazenda",
    get rotulo() { return t("settings.fazenda", "Fazenda"); },
    acao: "trocarEmpresa",
    get descricao() { return t("settings.ajustesDaEmpresaAtivaValemParaTodos", "Ajustes da empresa ativa. Valem para todos os usuários."); },
    soAdministrador: true,
    linhas: () => [
      { id: "rebanho-icones", titulo: t("settings.rebanhoNoMapaEIcones", "Rebanho no mapa e ícones"), sub: t("settings.organizacaoDoRebanhoEIconesDoMapa", "Organização do rebanho e ícones do Mapa Geral"), tipo: "ir", destino: "ConfiguracoesGerais" },
      { id: "empresa", titulo: t("settings.cadastroEFusoHorario", "Cadastro e fuso horário"), sub: t("settings.dadosDaEmpresaEOFusoQue", "Dados da empresa e o fuso que define o dia da fazenda"), tipo: "ir", destino: "Empresa" },
    ],
  },
  {
    // D-PROD-652: a administração da organização num acesso só, com as telas que já existem.
    id: "administracao",
    get rotulo() { return t("settings.administracao", "Administração"); },
    acao: "administracao",
    get descricao() { return t("settings.quemEntraNoSistemaEOQue", "Quem entra no sistema e o que cada um pode fazer. Valem para todas as empresas da organização."); },
    soAdministrador: true,
    linhas: () => [
      { id: "usuarios", titulo: t("settings.usuarios", "Usuários"), sub: t("settings.contasDeAcessoAtivarEDesativarRedefinir", "Contas de acesso, ativar e desativar, redefinir senha"), tipo: "ir", destino: "Usuarios" },
      { id: "permissoes", titulo: t("settings.permissoes", "Permissões"), sub: t("settings.oQueCadaUsuarioVeEFaz", "O que cada usuário vê e faz, tela por tela"), tipo: "ir", destino: "Permissoes" },
    ],
  },
  {
    id: "ajuda",
    get rotulo() { return t("settings.ajudaESuporte", "Ajuda e suporte"); },
    acao: "ajuda",
    get descricao() { return t("settings.suporteTermosEPrivacidade", "Suporte, termos e privacidade."); },
    linhas: (ctx) => [
      // D-PROD-653: o relato vira um e-mail que a pessoa revisa e envia pelo app de e-mail dela.
      { id: "relatar-problema", titulo: t("settings.relatarUmProblema", "Relatar um problema"), sub: t("settings.montaOEMailParaOSuporte", "Monta o e-mail para o suporte, com o que você escolher incluir"), tipo: "acao" },
      ...PAGINAS_DE_AJUDA.map((p) => ({ id: `legal:${p.id}`, titulo: p.titulo, tipo: /** @type {const} */ ("pagina"), destino: p.id })),
      ...(ctx.versao ? [{ id: "versao", titulo: t("settings.sobreOMaike", "Sobre o MAIKE"), sub: ctx.versao, tipo: /** @type {const} */ ("info") }] : []),
    ],
  },
]);

/**
 * As categorias que esta pessoa vê, com as linhas montadas. Categoria sem linha não aparece.
 * @param {ContextoDasConfiguracoes} ctx
 * @returns {{ categoria: CategoriaDeConfiguracao, linhas: LinhaDeConfiguracao[] }[]}
 */
export function categoriasVisiveis(ctx) {
  return CATEGORIAS_DE_CONFIGURACAO.filter((c) => !c.soAdministrador || ctx.administrador)
    .map((categoria) => ({ categoria, linhas: categoria.linhas(ctx) }))
    .filter((c) => c.linhas.length > 0);
}

/**
 * A categoria pedida no endereço, se existe e a pessoa a vê; senão `null` (a tela abre no começo).
 * @param {string|null|undefined} pedida
 * @param {{ categoria: CategoriaDeConfiguracao }[]} visiveis
 * @returns {string|null}
 */
export function categoriaPedida(pedida, visiveis) {
  if (!pedida) return null;
  return visiveis.some((v) => v.categoria.id === pedida) ? pedida : null;
}
