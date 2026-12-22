/**
 * D-PROD-649 — o menu da conta descrito uma vez só (Sistema, etapa 2).
 *
 * Antes a folha do celular (`itensDaConta`) e o menu do avatar no computador (`userMenu`) eram escritos à mão, cada
 * um no seu lugar, e já mostravam coisas diferentes. Agora os dois (e o iPhone, que usa a folha da página) saem deste
 * descritor: o celular o passa para a `FolhaDeMenu`; o computador desenha a parte da pessoa
 * (`menuDaContaNoComputador`, D-PROD-729) com `MenuDaContaSuspenso`.
 *
 * O formato é o da `FolhaDeMenu` (grupos com `filhos`), com dois campos a mais que só o computador lê: `acao` (o ícone,
 * da biblioteca única) e `testId`.
 *
 * @typedef {{ id: string, titulo: string, filhos?: ItemDaConta[], [campo: string]: any }} ItemDaConta
 */

import { sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

export const OPCOES_DO_TEMA = Object.freeze([
  { valor: "sistema", get rotulo() { return t("settings.sistema", "Sistema"); } },
  { valor: "claro", get rotulo() { return t("settings.claro", "Claro"); } },
  { valor: "escuro", get rotulo() { return t("settings.escuro", "Escuro"); } },
]);

/** As páginas públicas do grupo Ajuda, na ordem. */
export const PAGINAS_DE_AJUDA = Object.freeze([
  { id: "privacidade", get titulo() { return t("settings.politicaDePrivacidade", "Política de Privacidade"); }, acao: "privacidade" },
  { id: "termos", get titulo() { return t("settings.termosDeUso", "Termos de Uso"); }, acao: "verRegistro" },
  { id: "suporte", get titulo() { return t("settings.suporte", "Suporte"); }, acao: "ajuda" },
]);

/**
 * @param {{
 *   nome?: string|null, email?: string|null,
 *   empresas?: Array<{ id: string, nome?: string, apelido?: string }>,
 *   empresaSelecionada?: string|null, empresaNome?: string,
 *   naoEnviados?: number, temaPreferencia?: string,
 * }} p
 * @returns {ItemDaConta[]}
 */
export function montarMenuDaConta({ nome, email, empresas = [], empresaSelecionada = null, empresaNome = "", naoEnviados = 0, temaPreferencia = "sistema" }) {
  const listaDeEmpresas = (Array.isArray(empresas) ? empresas : []).filter((e) => e && e.id);
  const rotuloDoTema = OPCOES_DO_TEMA.find((o) => o.valor === temaPreferencia)?.rotulo;
  const inicial = (nome || "").charAt(0).toUpperCase() || "U";
  return [
    {
      id: "grupo-perfil",
      titulo: "",
      emLinha: true,
      filhos: [{
        id: "minha-conta",
        titulo: nome || t("settings.minhaConta", "Minha conta"),
        subtitulo: t("settings.minhaContaEOrganizacao", "Minha conta e organização"),
        avatar: inicial,
        email: email || "",
        abre: true,
        acao: "conta",
        testId: "conta-minha-conta",
      }],
    },
    {
      // D-PROD-650: a central de configurações, logo abaixo do perfil (o rebanho no mapa e os ícones ficam em Administração › Mapa e ícones).
      id: "grupo-configuracoes",
      titulo: "",
      emLinha: true,
      filhos: [{
        id: "central-de-configuracoes",
        titulo: t("settings.configuracoes", "Configurações"),
        simbolo: sfDaAcao("configurar"),
        acao: "configurar",
        testId: "conta-configuracoes",
        abre: true,
      }],
    },
    ...(listaDeEmpresas.length > 0
      ? [{
          id: "grupo-empresa",
          titulo: "",
          emLinha: true,
          filhos: [{
            id: "empresa",
            titulo: t("settings.trocarEmpresa", "Trocar empresa"),
            simbolo: sfDaAcao("trocarEmpresa"),
            acao: "trocarEmpresa",
            testId: "conta-trocar-empresa",
            valor: empresaNome,
            suspenso: {
              titulo: t("settings.trocarEmpresa", "Trocar empresa"),
              tipo: "marcar",
              testId: "submenu-empresas",
              opcoes: listaDeEmpresas.map((empresa) => ({ id: `empresa:${empresa.id}`, rotulo: empresa.apelido || empresa.nome || "" })),
              marcado: empresaSelecionada ? `empresa:${empresaSelecionada}` : null,
            },
          }],
        }]
      : []),
    {
      id: "grupo-sistema",
      titulo: t("settings.sistema", "Sistema"),
      emLinha: true,
      filhos: [
        {
          id: "sincronizacao",
          titulo: t("settings.sincronizacao", "Sincronização"),
          simbolo: sfDaAcao("sincronizar"),
          acao: "sincronizar",
          testId: "conta-sincronizacao",
          valor: naoEnviados > 0 ? t("settings.totalAguardandoEnvio", "{{total}} aguardando envio", { total: naoEnviados }) : undefined,
          abre: true,
        },
        {
          id: "tema",
          titulo: t("settings.tema", "Tema"),
          simbolo: sfDaAcao("tema"),
          acao: "tema",
          testId: "conta-tema",
          valor: rotuloDoTema,
          suspenso: {
            titulo: t("settings.tema", "Tema"),
            tipo: "escolher",
            testId: "seletor-tema",
            opcoes: OPCOES_DO_TEMA.map((o) => ({ id: `tema:${o.valor}`, rotulo: o.rotulo })),
            marcado: `tema:${temaPreferencia}`,
          },
        },
      ],
    },
    {
      id: "grupo-ajuda",
      titulo: t("settings.ajuda", "Ajuda"),
      emLinha: true,
      testId: "conta-ajuda",
      // D-PROD-537: abrem a página pública no navegador interno do sistema, por cima da folha, que fica aberta.
      filhos: PAGINAS_DE_AJUDA.map((p) => ({
        id: `legal:${p.id}`,
        titulo: p.titulo,
        simbolo: sfDaAcao(/** @type {any} */ (p.acao)),
        acao: p.acao,
        testId: `ajuda-${p.id}`,
        abre: true,
        ficaAberta: true,
      })),
    },
    { id: "grupo-sair", titulo: "", emLinha: true, filhos: [{ id: "sair", titulo: t("settings.sair", "Sair"), destrutivo: true, centro: true, acao: "sair" }] },
  ];
}

/**
 * D-PROD-729 — o menu do nome no computador e no tablet: só o que é da pessoa (Minha conta, Configurações, Ajuda e
 * suporte, Sair). A empresa se troca no topo (`SeletorDeEmpresa`), que ali está sempre à vista; a sincronização, o tema
 * e as páginas de ajuda ficam em Configurações. No celular a folha da Conta continua com tudo, no mesmo descritor.
 * @param {ItemDaConta[]} grupos o que `montarMenuDaConta` devolve
 * @returns {ItemDaConta[]}
 */
export function menuDaContaNoComputador(grupos) {
  const grupo = (/** @type {string} */ id) => grupos.filter((g) => g.id === id);
  return [
    ...grupo("grupo-perfil"),
    ...grupo("grupo-configuracoes"),
    {
      id: "grupo-ajuda",
      titulo: "",
      filhos: [{
        id: "ajuda-e-suporte",
        titulo: t("settings.ajudaESuporte", "Ajuda e suporte"),
        simbolo: sfDaAcao("ajuda"),
        acao: "ajuda",
        testId: "conta-ajuda",
        abre: true,
      }],
    },
    ...grupo("grupo-sair"),
  ];
}

/**
 * O que fazer com a escolha, pelo id (o mesmo no celular, no iPhone e no computador). Em `configuracoes`, o `valor` é
 * a categoria em que a tela abre.
 * @param {string} id
 * @returns {{ tipo: "minha-conta"|"configuracoes"|"sincronizacao"|"sair"|"tema"|"empresa"|"pagina"|"nada", valor?: string }}
 */
export function acaoDaEscolha(id) {
  if (id === "central-de-configuracoes") return { tipo: "configuracoes" };
  if (id === "ajuda-e-suporte") return { tipo: "configuracoes", valor: "ajuda" };
  if (id === "minha-conta" || id === "sincronizacao" || id === "sair") return { tipo: id };
  if (id.startsWith("tema:")) return { tipo: "tema", valor: id.slice(5) };
  if (id.startsWith("empresa:")) return { tipo: "empresa", valor: id.slice(8) };
  if (id.startsWith("legal:")) return { tipo: "pagina", valor: id.slice(6) };
  return { tipo: "nada" };
}

/**
 * O texto da versão no rodapé: "Versão 1.0.10 · abc1234" no app, "Versão abc1234" no site. Sem nada: `null`.
 * @param {{ apk?: string|null, pacote?: string|null } | null | undefined} versao
 * @returns {string|null}
 */
export function rotuloDaVersao(versao) {
  if (!versao || (!versao.apk && !versao.pacote)) return null;
  // No site não há versão de aplicativo: só o pacote publicado (o commit).
  if (!versao.apk) return t("settings.versaoNumero", "Versão {{numero}}", { numero: String(versao.pacote).slice(0, 7) });
  return t("settings.versaoNumero", "Versão {{numero}}", { numero: `${versao.apk}${versao.pacote ? ` · ${String(versao.pacote).slice(0, 7)}` : ""}` });
}
