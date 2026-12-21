/**
 * D-PROD-650 — a central de configurações (Sistema, etapa 3): o registro das categorias.
 *
 * Uma categoria só aparece quando tem algo que já funciona para quem a abre (nada de controle fictício). Cada uma
 * tem um id estável (o endereço usa ele: `/configuracoes?categoria=aparencia`), o rótulo, o ícone da biblioteca
 * única e quem a vê. Novas categorias entram aqui, sem mexer na tela.
 *
 * Linhas: `ir` (tela do app), `pagina` (página pública), `acao` (o que a tela faz: abrir a sincronização, trocar
 * o tema) e `info` (só informa).
 *
 * @typedef {{ id: string, titulo: string, sub?: string, tipo: string, destino?: string, marcado?: boolean }} LinhaDeConfiguracao
 * @typedef {{ id: string, rotulo: string, acao: string, descricao: string, soAdministrador?: boolean, linhas: (ctx: ContextoDasConfiguracoes) => LinhaDeConfiguracao[] }} CategoriaDeConfiguracao
 * @typedef {{ administrador: boolean, temaPreferencia: string, naoEnviados: number, versao: string|null, online?: boolean,
 *   naoEnviadosNoAparelho?: number, estadoSincronizacao?: { estado: string, texto: string, quantos: number } | null }} ContextoDasConfiguracoes
 */

import { OPCOES_DO_TEMA, PAGINAS_DE_AJUDA } from "@/lib/conta/menuDaConta";
import { podeApagarCopias } from "@/lib/offline/apagarCopiasDoAparelho";

/** @type {readonly CategoriaDeConfiguracao[]} */
export const CATEGORIAS_DE_CONFIGURACAO = Object.freeze([
  {
    id: "conta",
    rotulo: "Conta",
    acao: "conta",
    descricao: "Perfil, senha, aparelhos conectados e exclusão da conta.",
    linhas: () => [{ id: "minha-conta", titulo: "Minha conta", sub: "Perfil, senha e segurança", tipo: "ir", destino: "MinhaConta" }],
  },
  {
    id: "aparencia",
    rotulo: "Aparência",
    acao: "tema",
    descricao: "Tema deste aparelho. Sistema acompanha o modo claro ou escuro do aparelho.",
    linhas: (ctx) => [
      ...OPCOES_DO_TEMA.map((o) => ({ id: `tema:${o.valor}`, titulo: o.rotulo, tipo: /** @type {const} */ ("acao"), marcado: ctx.temaPreferencia === o.valor })),
      { id: "movimento", titulo: "Movimento", sub: "Reduzir movimento segue a configuração do aparelho.", tipo: "info" },
    ],
  },
  {
    id: "sincronizacao",
    rotulo: "Sincronização e offline",
    acao: "sincronizar",
    descricao: "Registros feitos sem internet e dados guardados no aparelho.",
    linhas: (ctx) => {
      // D-PROD-655: o estado único da sincronização (`estadoDaSincronizacao`) e "Apagar cópias do aparelho".
      const apagar = podeApagarCopias({ online: ctx.online !== false, naoEnviados: ctx.naoEnviadosNoAparelho ?? ctx.naoEnviados });
      return [
        {
          id: "sincronizacao",
          titulo: "Sincronização",
          sub: ctx.estadoSincronizacao
            ? `${ctx.estadoSincronizacao.texto}${ctx.estadoSincronizacao.quantos > 0 ? ` (${ctx.estadoSincronizacao.quantos})` : ""}`
            : ctx.naoEnviados > 0 ? `${ctx.naoEnviados} aguardando envio` : "Tudo enviado",
          tipo: "acao",
        },
        {
          id: "apagar-copias",
          titulo: "Apagar cópias do aparelho",
          sub: apagar.motivo ?? "Libera espaço. Os dados são baixados de novo; a fila de envio não é tocada.",
          tipo: apagar.pode ? "acao" : "info",
        },
      ];
    },
  },
  {
    id: "fazenda",
    rotulo: "Fazenda",
    acao: "trocarEmpresa",
    descricao: "Ajustes da empresa ativa. Valem para todos os usuários.",
    soAdministrador: true,
    linhas: () => [
      { id: "rebanho-icones", titulo: "Rebanho no mapa e ícones", sub: "Organização do rebanho e ícones do Mapa Geral", tipo: "ir", destino: "ConfiguracoesGerais" },
      { id: "empresa", titulo: "Cadastro e fuso horário", sub: "Dados da empresa e o fuso que define o dia da fazenda", tipo: "ir", destino: "Empresa" },
    ],
  },
  {
    // D-PROD-652: a administração da organização num acesso só, com as telas que já existem.
    id: "administracao",
    rotulo: "Administração",
    acao: "administracao",
    descricao: "Quem entra no sistema e o que cada um pode fazer. Valem para todas as empresas da organização.",
    soAdministrador: true,
    linhas: () => [
      { id: "usuarios", titulo: "Usuários", sub: "Contas de acesso, ativar e desativar, redefinir senha", tipo: "ir", destino: "Usuarios" },
      { id: "permissoes", titulo: "Permissões", sub: "O que cada usuário vê e faz, tela por tela", tipo: "ir", destino: "Permissoes" },
    ],
  },
  {
    id: "ajuda",
    rotulo: "Ajuda e suporte",
    acao: "ajuda",
    descricao: "Suporte, termos e privacidade.",
    linhas: (ctx) => [
      // D-PROD-653: o relato vira um e-mail que a pessoa revisa e envia pelo app de e-mail dela.
      { id: "relatar-problema", titulo: "Relatar um problema", sub: "Monta o e-mail para o suporte, com o que você escolher incluir", tipo: "acao" },
      ...PAGINAS_DE_AJUDA.map((p) => ({ id: `legal:${p.id}`, titulo: p.titulo, tipo: /** @type {const} */ ("pagina"), destino: p.id })),
      ...(ctx.versao ? [{ id: "versao", titulo: "Sobre o MAIKE", sub: ctx.versao, tipo: /** @type {const} */ ("info") }] : []),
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
