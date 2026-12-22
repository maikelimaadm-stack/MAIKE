import React, { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Briefcase, ChevronRight, KeyRound, Mail, MonitorSmartphone, Trash2, UserRound, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import B1Select from "@/components/cadastro/base1/B1Select";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs";
import { SecaoForm } from "@/components/gestao/GestaoFormParts";
import { useMediaQuery } from "@/components/common/MobileSheet";
import { SENHA_MINIMA, validarNovaSenhaDigitada } from "@/components/usuarios/DialogoNovaSenha";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { useAuth } from "@/lib/AuthContext";
import { usePublishMobileShell } from "@/lib/mobileShellContext";
import {
  PALAVRA_DE_CONFIRMACAO,
  excluirMinhaConta,
  excluirOrganizacao,
  getSituacaoDaExclusao,
  guardarAvisoDeExclusao,
  transferirPropriedade,
} from "@/services/contaService";
import { alterarMinhaSenha, sairDosOutrosAparelhos } from "@/services/sessionService";
import { resultadoIncerto } from "@/services/usuarioAdminService";
import { pendentesAoSair } from "@/services/sairComPendencias";
import { confirmar } from "@/lib/maikeConfirmar";
import { CONSULTAS_DE_TELA } from "@/lib/tela/faixas";
import "@/styles/mk-minha-conta.css";
import { t, tn } from "@/lib/i18n";

/** Valor do campo "Novo dono" enquanto ninguém foi escolhido (não é id de usuário). */
const NENHUM_DESTINO = "__nenhum_destino__";
const PAPEL_ADMINISTRADOR = "administrador";
/** Formulário de Alterar senha: no celular o ✓ do topo o envia por este id. */
const FORM_SENHA = "form-alterar-senha";

/** @typedef {'dados' | 'organizacao' | 'excluir'} Secao guia do computador */
/** @typedef {'senha' | 'sair' | 'transferir' | 'excluir-organizacao' | 'excluir-conta'} Tela */

/** Título de cada tela do celular (vai para o topo). */
const TITULO_DA_TELA = /** @type {Record<Tela, string>} */ ({
  get senha() { return t("settings.alterarSenha", "Alterar senha"); },
  get sair() { return t("settings.sairDosOutrosAparelhos", "Sair dos outros aparelhos"); },
  get transferir() { return t("settings.transferirPropriedade", "Transferir propriedade"); },
  get "excluir-organizacao"() { return t("settings.excluirOrganizacao", "Excluir organização"); },
  get "excluir-conta"() { return t("settings.excluirConta", "Excluir conta"); },
});

const itensExcluirConta = () => [
  t("settings.vocePerdeOAcessoAoSistema", "Você perde o acesso ao sistema."),
  t("settings.seusDadosPessoaisSaoAnonimizados", "Seus dados pessoais são anonimizados."),
  t("settings.osLancamentosQueVoceFezContinuamNa", "Os lançamentos que você fez continuam na organização, com o autor “Usuário removido”."),
];
/** D-PROD-735: guardada por 30 dias (o dono pode voltar atrás) ou excluída de uma vez. */
const GUARDAR = "guardar";
const SEM_VOLTA = "sem-volta";
/** @param {boolean} guardar */
const itensExcluirOrganizacao = (guardar) => [
  t("settings.aOrganizacaoFicaInativa", "A organização fica inativa."),
  t("settings.todosOsAcessosSaoEncerrados", "Todos os acessos são encerrados."),
  ...(guardar
    ? [
        t("settings.porTrintaDiasODonoPodeRestaurar", "Por 30 dias, você pode restaurar a organização com todos os registros, entrando com o seu login e a sua senha."),
        t("settings.asContasDosOutrosNaoVoltam", "As contas dos outros usuários são anonimizadas agora e não voltam. Se restaurar, cadastre cada um de novo."),
        t("settings.depoisDosTrintaDiasNaoVolta", "Depois dos 30 dias, a organização não pode mais ser restaurada e a sua conta também é anonimizada."),
      ]
    : [
        t("settings.todasAsContasSaoAnonimizadas", "Todas as contas são anonimizadas."),
        t("settings.osRegistrosDaOrganizacaoNaoSaoApagados", "Os registros da organização não são apagados agora."),
      ]),
];

/** D-PROD-567: o aviso antes de excluir com registros feitos neste aparelho que ainda não chegaram ao sistema. */
export const avisoDeExcluirComPendencias = (/** @type {number} */ n) =>
  t("settings.registrosFeitosNesteAparelhoAindaNaoChegaram", { one: "{{count}} registro feito neste aparelho ainda não chegou ao sistema. Se excluir agora, eles podem não chegar. Se puder, conecte-se à internet e espere enviar antes de excluir.", other: "{{count}} registros feitos neste aparelho ainda não chegaram ao sistema. Se excluir agora, eles podem não chegar. Se puder, conecte-se à internet e espere enviar antes de excluir." }, { count: n });

const CLASSE_SUCESSO = "rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800";
const CLASSE_AVISO = "rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800";
const CLASSE_ERRO = "text-sm text-red-600";
/** Computador e tablet: os mesmos avisos nas cores do sistema (acompanham o tema escuro). */
const CLASSE_SUCESSO_PC = "m-0 rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] bg-[var(--ds-superficie-2)] p-3 text-[13px] text-[var(--ds-acento-texto)]";
const CLASSE_AVISO_PC = "m-0 rounded-[var(--ds-r-card)] border border-[var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] p-3 text-[13px] text-[var(--ds-aviso-texto)]";
const CLASSE_ERRO_PC = "m-0 text-[13px] text-[var(--ds-erro)]";
/** O campo Base1 sem as maiúsculas: e-mail, senha e a palavra da confirmação aparecem como foram escritos. */
const CLASSE_CAMPO_PC = B1_FIELD_CTL_CLS.replace(" uppercase", " normal-case");

/**
 * Minha conta (D-PROD-512) — exigência das lojas de aplicativos.
 *
 * Aberta a QUALQUER usuário logado: não é item de menu e não passa por
 * `Permissao`. Excluir a conta anonimiza a pessoa; os lançamentos ficam na
 * organização como "Usuário removido". Quem é o único administrador vê a
 * explicação e não prossegue (o servidor também bloqueia, 409).
 *
 * Dono da organização (passo 3 de D-PROD-512): só o dono vê "Excluir organização"
 * e "Transferir propriedade". O dono não exclui a própria conta antes de
 * transferir a propriedade ou excluir a organização (o servidor recusa com 409
 * `CONTA_DONO_NAO_EXCLUI`). D-PROD-567: a tela não deixa nem tentar — mostra o motivo e
 * leva a "Excluir organização"; antes de qualquer exclusão, confere a fila de envio.
 *
 * Senha e segurança (D-PROD-534): "Alterar senha" (a atual e a nova duas vezes) e "Sair dos outros aparelhos". Nos
 * dois casos o servidor encerra as outras sessões da conta e devolve um token novo para este aparelho, que continua
 * conectado.
 *
 * D-PROD-564 — as telas da conta:
 *  - computador e tablet (768px ou mais), D-PROD-729: as peças das telas de cadastro (`CadastroWorkspace`, guias do
 *    `Base1PanelTabs` e campos `B1Field`). "Dados e senha" tem o que é da pessoa; "Organização" (só com dono) tem o dono,
 *    a transferência e a exclusão da organização; "Excluir minha conta" fala só da conta. As confirmações ficam no
 *    próprio bloco, sem janelas.
 *  - celular: a lista em grupos da folha da conta (`mk-fm__*`, D-PROD-529). Cada linha com seta abre a sua própria
 *    tela no lugar da lista; o topo do sistema mostra ✕ (volta para a lista), o título e, só em Alterar senha, o ✓ que
 *    envia o formulário (D-PROD-467: nada de barra embaixo). As outras telas têm a ação num botão largo no corpo.
 *  - os blocos (senha, sair, transferir e as duas exclusões) são os mesmos nas duas larguras.
 *
 * Igual no app, no site no computador e no site no celular (R14).
 */
export default function MinhaConta() {
  const { user, logout } = useAuth();
  const celular = useMediaQuery(CONSULTAS_DE_TELA.celular);
  // No tablet as guias viram seções empilhadas: não há guia para abrir.
  const semGuias = useMediaQuery(CONSULTAS_DE_TELA.ateOTablet);
  const { data: situacao, isLoading, isError, refetch } = useQuery(/** @type {import("@tanstack/react-query").UseQueryOptions<any>} */ ({
    queryKey: ["conta-situacao-exclusao"],
    queryFn: () => getSituacaoDaExclusao(),
    staleTime: 0,
  }));

  const [secao, setSecao] = useState(/** @type {Secao} */ ("dados"));
  const [tela, setTela] = useState(/** @type {Tela | null} */ (null));

  // Exclusões: cada bloco tem a sua marcação, o seu campo e o seu erro (no computador os dois ficam à vista juntos).
  const [palavra, setPalavra] = useState("");
  const [marcouConta, setMarcouConta] = useState(false);
  const [erroConta, setErroConta] = useState(/** @type {string|null} */ (null));
  const [nomeOrg, setNomeOrg] = useState("");
  const [marcouOrg, setMarcouOrg] = useState(false);
  const [volta, setVolta] = useState(GUARDAR);
  const guardarOrg = volta === GUARDAR;
  const [erroOrg, setErroOrg] = useState(/** @type {string|null} */ (null));
  const [excluindo, setExcluindo] = useState(/** @type {null | 'conta' | 'organizacao'} */ (null));
  const enviando = excluindo !== null;

  const [destinoId, setDestinoId] = useState(NENHUM_DESTINO);
  const [nomeTransferencia, setNomeTransferencia] = useState("");
  const [confirmandoTransferencia, setConfirmandoTransferencia] = useState(false);
  const [enviandoTransferencia, setEnviandoTransferencia] = useState(false);
  const [erroTransferencia, setErroTransferencia] = useState(/** @type {string|null} */ (null));
  const [sucessoTransferencia, setSucessoTransferencia] = useState(/** @type {string|null} */ (null));

  // D-PROD-534 — Senha e segurança.
  const [enviandoSenha, setEnviandoSenha] = useState(false);
  const [erroSenha, setErroSenha] = useState(/** @type {string|null} */ (null));
  const [confirmarSair, setConfirmarSair] = useState(false);
  const [enviandoSair, setEnviandoSair] = useState(false);
  const [erroSair, setErroSair] = useState(/** @type {string|null} */ (null));
  const [avisoSeguranca, setAvisoSeguranca] = useState(/** @type {string|null} */ (null));

  const ehDono = situacao?.eh_dono === true;
  const dono = situacao?.dono ?? null;
  const candidatos = Array.isArray(situacao?.usuarios_candidatos) ? situacao.usuarios_candidatos : [];
  const destino = candidatos.find((u) => String(u.id) === destinoId) ?? null;
  // O aviso de "único administrador" só vale para quem não é dono.
  const ultimoAdmin = situacao?.ultimo_administrador === true && !ehDono;
  // D-PROD-567: o dono não exclui só a própria conta (o servidor recusaria com 409): a tela já diz o motivo e leva a
  // "Excluir organização"; no celular a linha abre a tela com esse motivo.
  const linhaContaBloqueada = isLoading || isError || ultimoAdmin;
  const contaBloqueada = linhaContaBloqueada || ehDono;
  const palavraOk = palavra.trim().toLocaleUpperCase("pt-BR") === PALAVRA_DE_CONFIRMACAO;
  const nomeOk = nomeOrg.trim().length > 0;
  const transferenciaOk = destino !== null && nomeTransferencia.trim().length > 0;
  const nomeDaOrganizacao = situacao?.organizacao_nome ?? null;

  const nome = /** @type {any} */ (user)?.full_name || t("settings.usuario", "Usuário");
  const email = /** @type {any} */ (user)?.email || "";
  const funcao = situacao ? (situacao.administrador_fazenda === true ? t("settings.administrador", "Administrador") : t("settings.usuario", "Usuário")) : null;

  // Sem dono (ou depois de deixar de ser dono), as seções e telas que dependem disso somem.
  useEffect(() => {
    if (!dono && secao === "organizacao") setSecao("dados");
  }, [dono, secao]);
  useEffect(() => {
    if (!ehDono && (tela === "transferir" || tela === "excluir-organizacao")) setTela(null);
  }, [ehDono, tela]);

  /** O servidor encerrou as outras sessões; sem token novo, esta também precisa entrar de novo. */
  const seguirOuEntrarDeNovo = (tokenTrocado, mensagem) => {
    if (!tokenTrocado) {
      toast.message(t("settings.entreNovamenteParaContinuar", "Entre novamente para continuar."));
      logout();
      return;
    }
    setAvisoSeguranca(mensagem);
  };

  const confirmarAlterarSenha = async (/** @type {{ senhaAtual: string, novaSenha: string, confirmacao: string }} */ dados) => {
    setEnviandoSenha(true);
    setErroSenha(null);
    setAvisoSeguranca(null);
    try {
      const { tokenTrocado } = await alterarMinhaSenha(dados);
      setEnviandoSenha(false);
      setTela(null);
      seguirOuEntrarDeNovo(tokenTrocado, "Senha alterada. Os outros aparelhos foram desconectados; este continua conectado.");
    } catch (e) {
      setErroSenha(
        resultadoIncerto(e)
          ? t("settings.naoFoiPossivelConfirmarATrocaDe", "Não foi possível confirmar a troca de senha. Se ela tiver sido aplicada, entre novamente com a nova senha.")
          : getApiErrorMessage(e, t("settings.naoFoiPossivelAlterarASenhaAgora", "Não foi possível alterar a senha agora. Tente novamente."))
      );
      setEnviandoSenha(false);
    }
  };

  const confirmarSairDosOutros = async () => {
    setEnviandoSair(true);
    setErroSair(null);
    setAvisoSeguranca(null);
    try {
      const { tokenTrocado } = await sairDosOutrosAparelhos();
      setEnviandoSair(false);
      setConfirmarSair(false);
      setTela(null);
      seguirOuEntrarDeNovo(tokenTrocado, "Os outros aparelhos foram desconectados; este continua conectado.");
    } catch (e) {
      setErroSair(getApiErrorMessage(e, t("settings.naoFoiPossivelDesconectarOsOutrosAparelhos", "Não foi possível desconectar os outros aparelhos agora. Tente novamente.")));
      setEnviandoSair(false);
    }
  };

  /**
   * D-PROD-567: antes de excluir, confere a fila de envio como o "Sair" (com internet, tenta enviar antes) e avisa se
   * há registros que ainda não chegaram ao sistema. Devolve se a pessoa segue com a exclusão.
   */
  const seguirApesarDaFila = async () => {
    const ficam = await pendentesAoSair();
    if (ficam <= 0) return true;
    return confirmar({
      titulo: t("settings.haRegistrosNaoEnviados", "Há registros não enviados"),
      descricao: avisoDeExcluirComPendencias(ficam),
      textoConfirmar: t("settings.excluirMesmoAssim", "Excluir mesmo assim"),
      perigo: true,
    });
  };

  /** Mesmo que o "Sair": limpa sessão e caches locais e cai na tela de login, com o aviso. */
  const concluir = (/** @type {'conta'|'organizacao'|'organizacao_guardada'} */ tipo) => {
    guardarAvisoDeExclusao(tipo);
    logout();
  };

  const confirmarConta = async () => {
    if (!marcouConta || !palavraOk || enviando || contaBloqueada) return;
    setExcluindo("conta");
    setErroConta(null);
    try {
      if (!(await seguirApesarDaFila())) {
        setExcluindo(null);
        return;
      }
      await excluirMinhaConta(palavra.trim());
      concluir("conta");
    } catch (e) {
      setErroConta(getApiErrorMessage(e, t("settings.naoFoiPossivelExcluirAContaAgora", "Não foi possível excluir a conta agora. Tente novamente.")));
      setExcluindo(null);
    }
  };

  const confirmarOrganizacao = async () => {
    if (!marcouOrg || !nomeOk || enviando) return;
    setExcluindo("organizacao");
    setErroOrg(null);
    try {
      if (!(await seguirApesarDaFila())) {
        setExcluindo(null);
        return;
      }
      await excluirOrganizacao(nomeOrg, { guardar30Dias: guardarOrg });
      concluir(guardarOrg ? "organizacao_guardada" : "organizacao");
    } catch (e) {
      setErroOrg(getApiErrorMessage(e, t("settings.naoFoiPossivelExcluirAOrganizacaoAgora", "Não foi possível excluir a organização agora. Tente novamente.")));
      setExcluindo(null);
    }
  };

  const confirmarTransferencia = async () => {
    setEnviandoTransferencia(true);
    setErroTransferencia(null);
    setSucessoTransferencia(null);
    try {
      const resposta = await transferirPropriedade(destinoId, nomeTransferencia.trim());
      const novoDono = resposta?.dono?.nome || t("settings.oNovoDono", "o novo dono");
      setSucessoTransferencia(
        resposta?.destino_promovido_a_administrador
          ? t("settings.aPropriedadeDaOrganizacaoFoiTransferidaPara2", "A propriedade da organização foi transferida para {{novoDono}}, que passou a ser administrador.", { novoDono })
          : t("settings.aPropriedadeDaOrganizacaoFoiTransferidaPara", "A propriedade da organização foi transferida para {{novoDono}}.", { novoDono })
      );
      setDestinoId(NENHUM_DESTINO);
      setNomeTransferencia("");
      setConfirmandoTransferencia(false);
      setEnviandoTransferencia(false);
      setTela(null);
      // Depois da troca o dono mudou: a tela relê a situação (some o bloco de dono para quem deixou de ser).
      await refetch();
    } catch (e) {
      setErroTransferencia(getApiErrorMessage(e, t("settings.naoFoiPossivelTransferirAPropriedadeAgora", "Não foi possível transferir a propriedade agora. Tente novamente.")));
      setConfirmandoTransferencia(false);
      setEnviandoTransferencia(false);
    }
  };

  /** Ao sair de uma tela do celular ou trocar de seção no computador, o que estava pela metade volta ao começo. */
  const limparPassos = () => {
    if (enviando || enviandoSenha || enviandoSair || enviandoTransferencia) return false;
    setPalavra("");
    setMarcouConta(false);
    setErroConta(null);
    setNomeOrg("");
    setMarcouOrg(false);
    setVolta(GUARDAR);
    setErroOrg(null);
    setErroSenha(null);
    setConfirmarSair(false);
    setErroSair(null);
    setConfirmandoTransferencia(false);
    setErroTransferencia(null);
    return true;
  };
  const abrirTela = (/** @type {Tela} */ qual) => {
    if (!limparPassos()) return;
    setTela(qual);
  };
  const fecharTela = () => {
    if (!limparPassos()) return;
    setTela(null);
  };
  const escolherSecao = (/** @type {Secao} */ qual) => {
    if (qual === secao || !limparPassos()) return;
    setSecao(qual);
  };

  // ── Blocos: os mesmos no computador e nas telas do celular ─────────────────────────────────────────────
  const classeAcoes = celular ? "mk-conta__acoes mk-conta__acoes--largas" : "mk-conta__acoes";
  const classeSucesso = celular ? CLASSE_SUCESSO : CLASSE_SUCESSO_PC;
  const classeAviso = celular ? CLASSE_AVISO : CLASSE_AVISO_PC;
  const classeErro = celular ? CLASSE_ERRO : CLASSE_ERRO_PC;

  const blocoPerfil = !celular ? (
    <Bloco celular={false} titulo={t("settings.seusDados", "Seus dados")}>
      <DadoFixo rotulo={t("common.nome", "Nome")} valor={nome} />
      {email ? <DadoFixo rotulo={t("settings.eMail", "E-mail")} valor={email} /> : null}
      {funcao ? <DadoFixo rotulo={t("settings.funcao", "Função")} valor={funcao} testId="funcao-na-conta" /> : null}
    </Bloco>
  ) : (
    <div className="mk-fm__grupo">
      <div className="mk-fm__linha">
        <span className="mk-fm__icone" aria-hidden="true"><UserRound /></span>
        <span className="mk-fm__textos"><span className="mk-fm__nome">{t("common.nome", "Nome")}</span></span>
        <span className="mk-fm__valor">{nome}</span>
      </div>
      {email ? (
        <div className="mk-fm__linha">
          <span className="mk-fm__icone" aria-hidden="true"><Mail /></span>
          <span className="mk-fm__textos"><span className="mk-fm__nome">{t("settings.eMail", "E-mail")}</span></span>
          <span className="mk-fm__valor">{email}</span>
        </div>
      ) : null}
      {funcao ? (
        <div className="mk-fm__linha" data-testid="funcao-na-conta">
          <span className="mk-fm__icone" aria-hidden="true"><Briefcase /></span>
          <span className="mk-fm__textos"><span className="mk-fm__nome">{t("settings.funcao", "Função")}</span></span>
          <span className="mk-fm__valor">{funcao}</span>
        </div>
      ) : null}
    </div>
  );

  const textoSeguranca = (
    <p className="mk-fm__explica">
      {t("settings.aoAlterarASenhaOuSairDos", "Ao alterar a senha ou sair dos outros aparelhos, a sua conta é desconectada em todos os outros aparelhos. Este continua conectado.")}
    </p>
  );

  const avisoDeSeguranca = avisoSeguranca ? (
    <p className={classeSucesso} role="status" data-testid="aviso-seguranca">{avisoSeguranca}</p>
  ) : null;

  const blocoSenha = (
    // Trocar de guia (computador) monta o formulário de novo: a senha digitada pela metade não fica guardada.
    <FormularioSenha
      key={secao}
      formId={FORM_SENHA}
      celular={celular}
      enviando={enviandoSenha}
      erroServidor={erroSenha}
      onConfirmar={confirmarAlterarSenha}
    />
  );

  const textoSair = t("settings.aSuaContaSeraDesconectadaEmTodos", "A sua conta será desconectada em todos os outros aparelhos e navegadores. Este continua conectado.");
  const erroDeSair = erroSair ? <p className={classeErro} role="alert" data-testid="erro-sair-outros">{erroSair}</p> : null;
  const botaoConfirmarSair = (
    <Acao celular={celular} disabled={enviandoSair} onClick={confirmarSairDosOutros} testId="confirmar-sair-outros">
      {enviandoSair ? t("settings.desconectando", "Desconectando…") : t("settings.sairDosOutrosAparelhos", "Sair dos outros aparelhos")}
    </Acao>
  );
  // Celular: a própria tela é a confirmação. Computador: o botão mostra a confirmação ali mesmo.
  const blocoSair = (
    <Bloco celular={celular} titulo={t("settings.outrosAparelhos", "Outros aparelhos")}>
      <Linha celular={celular} testId={!celular && confirmarSair ? "confirmacao-sair-outros" : undefined}>
        <p className="mk-conta__texto">{textoSair}</p>
        {erroDeSair}
        <div className={classeAcoes}>
          {celular ? botaoConfirmarSair : confirmarSair ? (
            <>
              <Acao celular={false} papel="secundario" onClick={() => setConfirmarSair(false)} disabled={enviandoSair}>{t("common.cancelar", "Cancelar")}</Acao>
              {botaoConfirmarSair}
            </>
          ) : (
            <Acao celular={false} papel="secundario" onClick={() => { setErroSair(null); setConfirmarSair(true); }} testId="botao-sair-outros-aparelhos">
              {t("settings.sairDosOutrosAparelhos", "Sair dos outros aparelhos")}
            </Acao>
          )}
        </div>
      </Linha>
    </Bloco>
  );

  const blocoDono = dono ? (
    <Bloco celular={false} titulo={t("settings.dono", "Dono")}>
      <DadoFixo
        rotulo={t("settings.donoDaOrganizacao", "Dono da organização")}
        valor={dono.nome}
        testId="dono-organizacao"
        dica={ehDono ? <p className="b1-campo-dica" data-testid="voce-e-dono">{t("settings.voceEODono", "Você é o dono")}</p> : undefined}
      />
    </Bloco>
  ) : null;
  const linhaDono = dono ? (
    <div className="mk-fm__linha">
      <span className="mk-fm__icone" aria-hidden="true"><Users /></span>
      <span className="mk-fm__textos">
        <span className="mk-fm__nome">{t("settings.donoDaOrganizacao", "Dono da organização")}</span>
        {ehDono ? <span className="mk-fm__sub" data-testid="voce-e-dono">{t("settings.voceEODono", "Você é o dono")}</span> : null}
      </span>
      <span className="mk-fm__valor" data-testid="dono-organizacao">{dono.nome}</span>
    </div>
  ) : null;

  const explicacaoDaTransferencia = t("settings.oNovoDonoPassaAResponderPela", "O novo dono passa a responder pela organização. Se a pessoa ainda não for administradora, passa a ser. Você continua administrador.");
  const textoTransferir = <p className="mk-fm__explica">{explicacaoDaTransferencia}</p>;

  const blocoTransferir = (
    <Bloco celular={celular} titulo={t("settings.transferirPropriedade", "Transferir propriedade")}>
      {candidatos.length === 0 ? (
        <Linha celular={celular}>
          <p className="mk-fm__sub" data-testid="sem-candidatos">{t("settings.naoHaOutroUsuarioAtivoNestaOrganizacao", "Não há outro usuário ativo nesta organização para receber a propriedade.")}</p>
        </Linha>
      ) : (
        <>
          {celular ? null : <Linha celular={false}><p className="mk-conta__dica">{explicacaoDaTransferencia}</p></Linha>}
          <CampoDeEscolha celular={celular} rotulo={t("settings.novoDono", "Novo dono")}>
            <B1Select
              value={destinoId}
              onChange={(/** @type {React.ChangeEvent<HTMLSelectElement>} */ e) => { setDestinoId(e.target.value); setConfirmandoTransferencia(false); }}
              className={celular ? "w-full" : CLASSE_CAMPO_PC}
              aria-label={t("settings.novoDono", "Novo dono")}
              data-testid="select-novo-dono"
              semOpcaoVazia
            >
              <option value={NENHUM_DESTINO}>{t("settings.escolhaUmUsuario", "Escolha um usuário")}</option>
              {candidatos.map((u) => (
                <option key={u.id} value={String(u.id)}>{u.nome}</option>
              ))}
            </B1Select>
          </CampoDeEscolha>
          {destino && destino.papel_tenant !== PAPEL_ADMINISTRADOR ? (
            <p className={classeAviso} role="alert" data-testid="aviso-vira-administrador">
              {tn("settings.naoEAdministradorAoReceberAPropriedade", "{{nome}} não é administrador. Ao receber a propriedade, passa a ser administrador desta organização.", { nome: destino.nome })}
            </p>
          ) : null}
          <CampoDeTexto
            celular={celular}
            rotulo={t("settings.nomeDaOrganizacao", "Nome da organização")}
            nomeAcessivel={t("settings.nomeDaOrganizacaoParaTransferir", "Nome da organização para transferir")}
            exemplo={nomeDaOrganizacao ?? t("settings.nomeDaOrganizacao", "Nome da organização")}
            valor={nomeTransferencia}
            onValor={(v) => { setNomeTransferencia(v); setConfirmandoTransferencia(false); }}
            autoComplete="off"
            testId="campo-nome-transferencia"
          />
          <Linha celular={celular}>
            <p className="mk-conta__dica">
              {tn("settings.paraConfirmarDigiteONomeDaOrganizacao", "Para confirmar, digite o nome da organização{{valor}}.", { valor: nomeDaOrganizacao ? `: ${nomeDaOrganizacao}` : "" })}
            </p>
            {erroTransferencia ? (
              <p className={classeErro} role="alert" data-testid="erro-transferencia">{erroTransferencia}</p>
            ) : null}
            {confirmandoTransferencia && destino ? (
              <div className="mk-conta__confirma" data-testid="confirmacao-transferencia">
                <p className="mk-conta__texto">
                  {tn("settings.transferirAPropriedadeDaOrganizacaoParaVoce", "Transferir a propriedade da organização para {{nome}}? Você deixa de ser o dono.", { nome: destino.nome })}
                </p>
                <div className={classeAcoes}>
                  <Acao celular={celular} papel="secundario" onClick={() => setConfirmandoTransferencia(false)} disabled={enviandoTransferencia}>{t("common.cancelar", "Cancelar")}</Acao>
                  <Acao
                    celular={celular}
                    papel={celular ? "perigo" : "principal"}
                    disabled={!transferenciaOk || enviandoTransferencia}
                    onClick={confirmarTransferencia}
                    testId="confirmar-transferir-propriedade"
                  >
                    {enviandoTransferencia ? t("settings.transferindo", "Transferindo…") : t("settings.confirmarTransferencia", "Confirmar transferência")}
                  </Acao>
                </div>
              </div>
            ) : (
              <div className={classeAcoes}>
                <Acao
                  celular={celular}
                  papel={celular ? "perigo" : "principal"}
                  disabled={!transferenciaOk || enviandoTransferencia}
                  onClick={() => { setErroTransferencia(null); setConfirmandoTransferencia(true); }}
                  testId="botao-transferir-propriedade"
                >
                  {t("settings.transferirPropriedade", "Transferir propriedade")}
                </Acao>
              </div>
            )}
          </Linha>
        </>
      )}
    </Bloco>
  );

  const avisoDono = ehDono ? (
    <p className={classeAviso} role="alert" data-testid="aviso-dono">
      {t("settings.voceEODonoDestaOrganizacaoPor", "Você é o dono desta organização, por isso não exclui só a sua conta: o dono exclui a organização em \"Excluir organização\". Se quiser continuar com a organização sem você, transfira a propriedade para outro usuário e depois exclua a sua conta.")}
    </p>
  ) : null;
  // Da exclusão da conta o dono vai direto para "Excluir organização": no celular, a tela; no computador, a guia
  // Organização (no tablet as seções ficam uma embaixo da outra, e ela está logo acima).
  const irParaExcluirOrganizacao = ehDono && (celular ? tela === "excluir-conta" : !semGuias) ? (
    <div className={classeAcoes}>
      <Acao
        celular={celular}
        papel="secundario"
        onClick={() => (celular ? abrirTela("excluir-organizacao") : escolherSecao("organizacao"))}
        testId="ir-excluir-organizacao"
      >
        {t("settings.excluirOrganizacao", "Excluir organização")}
      </Acao>
    </div>
  ) : null;
  const avisoUltimoAdmin = ultimoAdmin ? (
    <p className={classeAviso} role="alert" data-testid="aviso-ultimo-admin">
      {t("settings.voceEOUnicoAdministradorDestaOrganizacao", "Você é o único administrador desta organização. Antes de excluir a sua conta, peça ao dono da organização para transferir a propriedade a outro usuário (que passa a ser administrador) ou para excluir a organização.")}
    </p>
  ) : null;

  const blocoExcluirOrganizacao = (
    <BlocoExclusao
      celular={celular}
      titulo={t("settings.excluirOrganizacao", "Excluir organização")}
      escolha={
        <CampoDeEscolha celular={celular} rotulo={t("settings.sePrecisarVoltarAtras", "Se precisar voltar atrás")}>
          <B1Select
            value={volta}
            onChange={(/** @type {React.ChangeEvent<HTMLSelectElement>} */ e) => { setVolta(e.target.value); setMarcouOrg(false); }}
            className={celular ? "w-full" : CLASSE_CAMPO_PC}
            aria-label={t("settings.sePrecisarVoltarAtras", "Se precisar voltar atrás")}
            data-testid="select-volta-organizacao"
            disabled={enviando}
            semOpcaoVazia
          >
            <option value={GUARDAR}>{t("settings.guardarPorTrintaDias", "Guardar por 30 dias")}</option>
            <option value={SEM_VOLTA}>{t("settings.excluirAgoraSemVolta", "Excluir agora, sem volta")}</option>
          </B1Select>
        </CampoDeEscolha>
      }
      temVolta={guardarOrg}
      itens={itensExcluirOrganizacao(guardarOrg)}
      instrucao={t("settings.paraConfirmarDigiteONomeDaOrganizacao", "Para confirmar, digite o nome da organização{{valor}}.", { valor: nomeDaOrganizacao ? `: ${nomeDaOrganizacao}` : "" })}
      rotuloCampo={t("settings.nomeDaOrganizacao", "Nome da organização")}
      valor={nomeOrg}
      onValor={setNomeOrg}
      marcado={marcouOrg}
      onMarcar={setMarcouOrg}
      podeConfirmar={marcouOrg && nomeOk && !enviando}
      enviando={enviando}
      enviandoEste={excluindo === "organizacao"}
      erro={erroOrg}
      onConfirmar={confirmarOrganizacao}
      textoBotao={t("settings.excluirOrganizacao", "Excluir organização")}
      testIdCampo="campo-nome-organizacao"
      testIdMarcar="marcar-excluir-organizacao"
      testIdConfirmar="confirmar-excluir-organizacao"
      testId="bloco-excluir-organizacao"
    />
  );

  const blocoExcluirConta = (
    <BlocoExclusao
      celular={celular}
      titulo={t("settings.excluirConta", "Excluir conta")}
      avisos={<>{avisoDono}{irParaExcluirOrganizacao}{avisoUltimoAdmin}</>}
      itens={itensExcluirConta()}
      instrucao={t("settings.paraConfirmarDigite", "Para confirmar, digite {{palavra}}.", { palavra: PALAVRA_DE_CONFIRMACAO })}
      rotuloCampo={t("common.confirmacao", "Confirmação")}
      valor={palavra}
      onValor={setPalavra}
      marcado={marcouConta}
      onMarcar={setMarcouConta}
      podeConfirmar={marcouConta && palavraOk && !enviando && !contaBloqueada}
      enviando={enviando || ehDono}
      enviandoEste={excluindo === "conta"}
      erro={erroConta}
      onConfirmar={confirmarConta}
      textoBotao={t("settings.excluirConta", "Excluir conta")}
      testIdCampo="campo-confirmar-conta"
      testIdMarcar="marcar-excluir-conta"
      testIdConfirmar="confirmar-excluir-conta"
      testId="bloco-excluir-conta"
    />
  );

  const alertaSituacao = isError ? (
    <p className={classeErro} role="alert">{t("settings.naoFoiPossivelVerificarASuaConta", "Não foi possível verificar a sua conta agora. Tente novamente mais tarde.")}</p>
  ) : null;
  const avisoTransferencia = sucessoTransferencia ? (
    <p className={classeSucesso} role="status" data-testid="sucesso-transferencia">{sucessoTransferencia}</p>
  ) : null;

  // ── Celular: a tela aberta no lugar da lista ───────────────────────────────────────────────────────────
  if (celular && tela) {
    const corpo = {
      senha: <>{blocoSenha}{textoSeguranca}</>,
      sair: blocoSair,
      transferir: <><div className="mk-fm__grupo">{linhaDono}</div>{blocoTransferir}{textoTransferir}</>,
      "excluir-organizacao": blocoExcluirOrganizacao,
      "excluir-conta": blocoExcluirConta,
    }[tela];
    return (
      <div className="mk-conta-rolagem mx-auto w-full max-w-lg px-4 pt-4" data-testid="minha-conta">
        <TopoDaTela
          titulo={TITULO_DA_TELA[tela]}
          onVoltar={fecharTela}
          formId={tela === "senha" ? FORM_SENHA : undefined}
          salvando={tela === "senha" && enviandoSenha}
        />
        <div className="mk-fm mk-conta" data-testid={`tela-${tela}`}>
          {alertaSituacao}
          <section className="mk-fm__secao" aria-label={TITULO_DA_TELA[tela]}>{corpo}</section>
        </div>
      </div>
    );
  }

  // ── Celular: a lista ───────────────────────────────────────────────────────────────────────────────────
  if (celular) {
    return (
      <div className="mk-conta-rolagem mx-auto w-full max-w-lg px-4 pt-4" data-testid="minha-conta">
        <div className="mk-fm mk-conta">
          <div className="mk-fm__quem mk-fm__quem--centro">
            <span className="mk-fm__avatar" aria-hidden="true">{nome.charAt(0).toUpperCase()}</span>
            <span className="mk-fm__quem-nome">{nome}</span>
            {email ? <span className="mk-fm__sub">{email}</span> : null}
          </div>

          {alertaSituacao}
          {avisoTransferencia}

          <section className="mk-fm__secao" aria-label={t("settings.perfil", "Perfil")}>
            <div className="mk-fm__titulo">{t("settings.perfil", "Perfil")}</div>
            {blocoPerfil}
          </section>

          <section className="mk-fm__secao" aria-label={t("settings.senhaESeguranca", "Senha e segurança")} data-testid="bloco-senha-seguranca">
            <div className="mk-fm__titulo">{t("settings.senhaESeguranca", "Senha e segurança")}</div>
            {avisoDeSeguranca}
            <div className="mk-fm__grupo">
              <LinhaQueAbre icone={<KeyRound />} texto={t("settings.alterarSenha", "Alterar senha")} onClick={() => abrirTela("senha")} testId="botao-alterar-senha" />
              <LinhaQueAbre icone={<MonitorSmartphone />} texto={t("settings.sairDosOutrosAparelhos", "Sair dos outros aparelhos")} onClick={() => abrirTela("sair")} testId="botao-sair-outros-aparelhos" />
            </div>
            {textoSeguranca}
          </section>

          {dono ? (
            <section className="mk-fm__secao" aria-label={t("settings.organizacao", "Organização")} data-testid="bloco-dono">
              <div className="mk-fm__titulo">{t("settings.organizacao", "Organização")}</div>
              <div className="mk-fm__grupo">
                {linhaDono}
                {ehDono ? (
                  <LinhaQueAbre icone={<ArrowLeftRight />} texto={t("settings.transferirPropriedade", "Transferir propriedade")} onClick={() => abrirTela("transferir")} testId="linha-transferir-propriedade" />
                ) : null}
              </div>
            </section>
          ) : null}

          <section className="mk-fm__secao" aria-label={t("common.excluir", "Excluir")}>
            <div className="mk-fm__titulo">{t("common.excluir", "Excluir")}</div>
            {avisoDono}
            {avisoUltimoAdmin}
            <div className="mk-fm__grupo">
              {ehDono ? (
                <LinhaQueAbre
                  icone={<Trash2 />}
                  texto={t("settings.excluirOrganizacao", "Excluir organização")}
                  destrutivo
                  onClick={() => abrirTela("excluir-organizacao")}
                  testId="botao-excluir-organizacao"
                />
              ) : null}
              <LinhaQueAbre
                icone={<Trash2 />}
                texto={t("settings.excluirConta", "Excluir conta")}
                destrutivo
                disabled={linhaContaBloqueada}
                onClick={() => abrirTela("excluir-conta")}
                testId="botao-excluir-conta"
              />
            </div>
          </section>
        </div>
      </div>
    );
  }

  // ── Computador e tablet: as guias das telas de cadastro ────────────────────────────────────────────────
  /** @type {{ id: Secao, nome: string }[]} */
  const guias = [{ id: "dados", nome: t("settings.dadosESenha", "Dados e senha") }];
  if (dono) guias.push({ id: "organizacao", nome: t("settings.organizacao", "Organização") });
  guias.push({ id: "excluir", nome: t("settings.excluirMinhaConta", "Excluir minha conta") });
  const paineis = {
    dados: (
      <div className="mk-conta-b1__blocos" data-testid="bloco-senha-seguranca">
        {avisoDeSeguranca}
        {blocoPerfil}
        {blocoSenha}
        {blocoSair}
      </div>
    ),
    organizacao: dono ? (
      <div className="mk-conta-b1__blocos" data-testid="bloco-dono">
        {blocoDono}
        {ehDono ? <>{blocoTransferir}{blocoExcluirOrganizacao}</> : null}
      </div>
    ) : null,
    excluir: <div className="mk-conta-b1__blocos">{blocoExcluirConta}</div>,
  };

  return (
    <CadastroWorkspace title={t("common.minhaConta", "Minha conta")} pageLayout="base1-list">
      <div className="mg-shell mg-shell--fill mg-shell--join-table min-h-0 min-w-0 flex-1">
        <div className="mg-form-scroll min-h-0 flex-1 overflow-auto p-3" data-testid="minha-conta">
          <div className="mk-conta mk-conta-b1">
            {alertaSituacao}
            {avisoTransferencia}
            <Base1PanelTabs
              tabs={guias.map((g, i) => ({ id: g.id, label: `${i + 1}. ${g.nome}` }))}
              value={secao}
              onChange={(id) => escolherSecao(/** @type {Secao} */ (id))}
              renderPanel={(id) => paineis[/** @type {Secao} */ (id)] ?? null}
            />
          </div>
        </div>
      </div>
    </CadastroWorkspace>
  );
}

/**
 * Um bloco da conta. Celular: o cartão da folha (o título está no topo da tela). Computador: a grade de campos dos
 * cadastros com o título do grupo. O Enter num campo não envia nada, a não ser no formulário da senha (`onSubmit`).
 *
 * @param {{
 *   celular: boolean,
 *   titulo: string,
 *   children: React.ReactNode,
 *   testId?: string,
 *   formId?: string,
 *   onSubmit?: (evento: React.FormEvent) => void,
 * }} props
 */
function Bloco({ celular, titulo, children, testId, formId, onSubmit }) {
  if (celular) {
    return (
      <div className="mk-fm__grupo">
        {onSubmit ? (
          <form id={formId} onSubmit={onSubmit} className="mk-conta__bloco" data-testid={testId} noValidate>{children}</form>
        ) : (
          <div className="mk-conta__bloco" data-testid={testId}>{children}</div>
        )}
      </div>
    );
  }
  return (
    <form
      id={formId}
      data-densidade={DENSIDADE_BASE1}
      data-testid={testId}
      className="b1 mg-b1-form-grid b1-form-embutido grid grid-cols-12 gap-x-3 gap-y-2"
      onSubmit={onSubmit ?? ((e) => e.preventDefault())}
      aria-label={titulo}
      noValidate
    >
      <SecaoForm titulo={titulo} />
      {children}
    </form>
  );
}

/**
 * Textos e botões do bloco: no computador ocupam a linha inteira da grade; no celular seguem soltos no cartão.
 *
 * @param {{ celular: boolean, children: React.ReactNode, testId?: string }} props
 */
function Linha({ celular, children, testId }) {
  if (celular) return <>{children}</>;
  return <div className="col-span-12 flex min-w-0 flex-col gap-2.5" data-testid={testId}>{children}</div>;
}

/**
 * O botão de ação do bloco: o do celular (`Button`) ou o das telas de cadastro (`tb-btn`).
 *
 * @param {{
 *   celular: boolean,
 *   papel?: 'principal' | 'secundario' | 'perigo',
 *   tipo?: 'button' | 'submit',
 *   disabled?: boolean,
 *   onClick?: () => void,
 *   testId?: string,
 *   children: React.ReactNode,
 * }} props
 */
function Acao({ celular, papel = "principal", tipo = "button", disabled = false, onClick, testId, children }) {
  if (celular) {
    const variante = /** @type {const} */ ({ principal: "default", secundario: "outline", perigo: "destructive" })[papel];
    return <Button type={tipo} variant={variante} disabled={disabled} onClick={onClick} data-testid={testId}>{children}</Button>;
  }
  const cor = { principal: "tb-btn-green", secundario: "tb-btn-gray", perigo: "tb-btn-red" }[papel];
  return <button type={tipo} className={`tb-btn ${cor}`} disabled={disabled} onClick={onClick} data-testid={testId}>{children}</button>;
}

/**
 * Campo de texto do bloco: no computador é o campo dos cadastros, com o nome sempre à vista.
 *
 * @param {{
 *   celular: boolean,
 *   rotulo: string,
 *   nomeAcessivel?: string,
 *   exemplo?: string,
 *   valor: string,
 *   onValor: (valor: string) => void,
 *   tipo?: string,
 *   autoComplete?: string,
 *   disabled?: boolean,
 *   testId: string,
 * }} props
 */
function CampoDeTexto({ celular, rotulo, nomeAcessivel = rotulo, exemplo = rotulo, valor, onValor, tipo = "text", autoComplete = "off", disabled = false, testId }) {
  const comuns = {
    type: tipo,
    value: valor,
    onChange: (/** @type {React.ChangeEvent<HTMLInputElement>} */ e) => onValor(e.target.value),
    "aria-label": nomeAcessivel,
    autoComplete,
    disabled,
    "data-testid": testId,
  };
  if (celular) return <Input {...comuns} placeholder={exemplo} />;
  return (
    <B1Field label={rotulo} span={4} hasValue={valor.length > 0} disabled={disabled}>
      <input {...comuns} className={CLASSE_CAMPO_PC} />
    </B1Field>
  );
}

/** @param {{ celular: boolean, rotulo: string, children: React.ReactNode }} props */
function CampoDeEscolha({ celular, rotulo, children }) {
  if (celular) return <>{children}</>;
  return <B1Field label={rotulo} span={4} hasValue>{children}</B1Field>;
}

/**
 * Dado só de leitura (computador), no campo desativado dos cadastros.
 *
 * @param {{ rotulo: string, valor: string, testId?: string, dica?: React.ReactNode }} props
 */
function DadoFixo({ rotulo, valor, testId, dica }) {
  return (
    <B1Field label={rotulo} span={4} hasValue disabled dica={dica}>
      <input type="text" readOnly value={valor} title={valor} className={CLASSE_CAMPO_PC} data-testid={testId} />
    </B1Field>
  );
}

/**
 * O topo do celular enquanto uma tela da conta está aberta: ✕ (volta para a lista; o voltar do Android e o gesto da
 * borda também), o título e, quando há formulário, o ✓ que o envia. Só existe com a tela aberta: a lista não publica
 * nada.
 *
 * @param {{ titulo: string, onVoltar: () => void, formId?: string, salvando?: boolean }} props
 */
function TopoDaTela({ titulo, onVoltar, formId, salvando = false }) {
  usePublishMobileShell({ editing: true, title: titulo, onBack: onVoltar, formId, saving: salvando, permissaoExplicita: true });
  return null;
}

/**
 * Linha da lista do celular que abre uma tela (com a seta).
 *
 * @param {{ icone: React.ReactNode, texto: string, onClick: () => void, testId: string, destrutivo?: boolean, disabled?: boolean }} props
 */
function LinhaQueAbre({ icone, texto, onClick, testId, destrutivo = false, disabled = false }) {
  return (
    <button
      type="button"
      className={`mk-fm__linha${destrutivo ? " is-destrutivo" : ""}`}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
    >
      <span className="mk-fm__icone" aria-hidden="true">{icone}</span>
      <span className="mk-fm__textos"><span className="mk-fm__nome">{texto}</span></span>
      <ChevronRight className="mk-fm__seta" aria-hidden="true" />
    </button>
  );
}

/**
 * Alterar senha (D-PROD-534), no próprio bloco. As senhas vivem só nestes campos controlados, são limpas a cada envio
 * e nunca vão para estado de tela, cache, storage, toast ou log. No computador o botão "Alterar senha" fica embaixo;
 * no celular quem envia é o ✓ do topo (pelo `formId`).
 *
 * @param {{
 *   formId: string,
 *   celular: boolean,
 *   enviando: boolean,
 *   erroServidor: string|null,
 *   onConfirmar: (dados: { senhaAtual: string, novaSenha: string, confirmacao: string }) => void,
 * }} props
 */
function FormularioSenha({ formId, celular, enviando, erroServidor, onConfirmar }) {
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [erroLocal, setErroLocal] = useState(/** @type {string|null} */ (null));

  const enviar = (/** @type {React.FormEvent} */ evento) => {
    evento.preventDefault();
    if (enviando) return;
    const problema = validarNovaSenhaDigitada({ atual, nova, confirmacao, pedirAtual: true });
    if (problema) {
      setErroLocal(problema);
      return;
    }
    setErroLocal(null);
    const dados = { senhaAtual: atual, novaSenha: nova, confirmacao };
    setAtual("");
    setNova("");
    setConfirmacao("");
    onConfirmar(dados);
  };

  const erro = erroLocal || erroServidor;

  return (
    <Bloco celular={celular} titulo={t("settings.alterarSenha", "Alterar senha")} formId={formId} onSubmit={enviar} testId="form-alterar-senha">
      <CampoDeTexto celular={celular} tipo="password" rotulo={t("settings.senhaAtual", "Senha atual")} valor={atual} onValor={setAtual} autoComplete="current-password" testId="campo-senha-atual" />
      <CampoDeTexto celular={celular} tipo="password" rotulo={t("settings.novaSenha", "Nova senha")} valor={nova} onValor={setNova} autoComplete="new-password" testId="campo-senha-nova" />
      <CampoDeTexto celular={celular} tipo="password" rotulo={t("settings.confirmarNovaSenha", "Confirmar nova senha")} valor={confirmacao} onValor={setConfirmacao} autoComplete="new-password" testId="campo-senha-confirmacao" />
      <Linha celular={celular}>
        <p className="mk-conta__dica">{tn("settings.peloMenosCaracteresDigiteANovaSenha", "Pelo menos {{SENHA_MINIMA}} caracteres. Digite a nova senha duas vezes.", { SENHA_MINIMA })}</p>
        {celular ? null : <p className="mk-conta__dica">{t("settings.aoAlterarASenhaOsOutrosAparelhos", "Ao alterar a senha, a sua conta sai dos outros aparelhos. Este continua conectado.")}</p>}
        {erro ? <p className={celular ? CLASSE_ERRO : CLASSE_ERRO_PC} role="alert" data-testid="erro-alterar-senha">{erro}</p> : null}
        {celular ? null : (
          <div className="mk-conta__acoes">
            <Acao celular={false} tipo="submit" disabled={enviando} testId="confirmar-alterar-senha">
              {enviando ? t("settings.alterando", "Alterando…") : t("settings.alterarSenha", "Alterar senha")}
            </Acao>
          </div>
        )}
      </Linha>
    </Bloco>
  );
}

/**
 * Um bloco de exclusão (conta ou organização): o que acontece, "não pode ser desfeita", a marcação, o campo da
 * confirmação e o botão de perigo, desativado até a marcação e o campo estarem certos.
 *
 * @param {{
 *   celular: boolean,
 *   titulo: string,
 *   avisos?: React.ReactNode,
 *   escolha?: React.ReactNode,
 *   temVolta?: boolean,
 *   itens: string[],
 *   instrucao: string,
 *   rotuloCampo: string,
 *   valor: string,
 *   onValor: (valor: string) => void,
 *   marcado: boolean,
 *   onMarcar: (marcado: boolean) => void,
 *   podeConfirmar: boolean,
 *   enviando: boolean,
 *   enviandoEste: boolean,
 *   erro: string|null,
 *   onConfirmar: () => void,
 *   textoBotao: string,
 *   testIdCampo: string,
 *   testIdMarcar: string,
 *   testIdConfirmar: string,
 *   testId: string,
 * }} props
 */
function BlocoExclusao({
  celular,
  titulo,
  avisos = null,
  escolha = null,
  temVolta = false,
  itens,
  instrucao,
  rotuloCampo,
  valor,
  onValor,
  marcado,
  onMarcar,
  podeConfirmar,
  enviando,
  enviandoEste,
  erro,
  onConfirmar,
  textoBotao,
  testIdCampo,
  testIdMarcar,
  testIdConfirmar,
  testId,
}) {
  const idMarcar = useId();
  return (
    <Bloco celular={celular} titulo={titulo} testId={testId}>
      {escolha}
      <Linha celular={celular}>
        {avisos}
        <div>
          <p className="mk-conta__rotulo">{t("settings.oQueAcontece", "O que acontece")}</p>
          <ul className="mk-conta__lista">
            {itens.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
        {temVolta ? null : <p className="mk-conta__texto mk-conta__texto--forte">{t("settings.estaAcaoNaoPodeSerDesfeita", "Esta ação não pode ser desfeita.")}</p>}
        <div className="mk-conta__marcar">
          <Checkbox
            id={idMarcar}
            checked={marcado}
            onCheckedChange={(v) => onMarcar(v === true)}
            disabled={enviando}
            data-testid={testIdMarcar}
          />
          <label htmlFor={idMarcar}>{t("settings.entendoEQueroExcluir", "Entendo e quero excluir")}</label>
        </div>
      </Linha>
      <CampoDeTexto celular={celular} rotulo={rotuloCampo} exemplo="" valor={valor} onValor={onValor} disabled={enviando} testId={testIdCampo} />
      <Linha celular={celular}>
        <p className="mk-conta__dica">{instrucao}</p>
        {erro ? <p className={celular ? CLASSE_ERRO : CLASSE_ERRO_PC} role="alert" data-testid="erro-exclusao">{erro}</p> : null}
        <div className={celular ? "mk-conta__acoes mk-conta__acoes--largas" : "mk-conta__acoes"}>
          <Acao celular={celular} papel="perigo" disabled={!podeConfirmar} onClick={onConfirmar} testId={testIdConfirmar}>
            {enviandoEste ? t("settings.excluindo", "Excluindo…") : textoBotao}
          </Acao>
        </div>
      </Linha>
    </Bloco>
  );
}
