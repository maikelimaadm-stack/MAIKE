import React, { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Briefcase, ChevronRight, KeyRound, Mail, MonitorSmartphone, ShieldCheck, Trash2, UserRound, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import B1Select from "@/components/cadastro/base1/B1Select";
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

/** @typedef {'perfil' | 'senha' | 'organizacao' | 'excluir'} Secao */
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
const itensExcluirOrganizacao = () => [
  t("settings.aOrganizacaoFicaInativa", "A organização fica inativa."),
  t("settings.todosOsAcessosSaoEncerrados", "Todos os acessos são encerrados."),
  t("settings.todasAsContasSaoAnonimizadas", "Todas as contas são anonimizadas."),
  t("settings.osRegistrosDaOrganizacaoNaoSaoApagados", "Os registros da organização não são apagados agora."),
];

/** D-PROD-567: o aviso antes de excluir com registros feitos neste aparelho que ainda não chegaram ao sistema. */
export const avisoDeExcluirComPendencias = (/** @type {number} */ n) =>
  t("settings.registrosFeitosNesteAparelhoAindaNaoChegaram", { one: "{{count}} registro feito neste aparelho ainda não chegou ao sistema. Se excluir agora, eles podem não chegar. Se puder, conecte-se à internet e espere enviar antes de excluir.", other: "{{count}} registros feitos neste aparelho ainda não chegaram ao sistema. Se excluir agora, eles podem não chegar. Se puder, conecte-se à internet e espere enviar antes de excluir." }, { count: n });

const CLASSE_SUCESSO = "rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800";
const CLASSE_AVISO = "rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800";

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
 *  - computador (768px ou mais): duas colunas. À esquerda, quem está na conta e as seções (Perfil, Senha e
 *    segurança, Organização — só com dono — e Excluir); à direita, a seção escolhida com os campos à vista, sem
 *    janelas. As confirmações ficam no próprio bloco.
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
  const { data: situacao, isLoading, isError, refetch } = useQuery(/** @type {import("@tanstack/react-query").UseQueryOptions<any>} */ ({
    queryKey: ["conta-situacao-exclusao"],
    queryFn: () => getSituacaoDaExclusao(),
    staleTime: 0,
  }));

  const [secao, setSecao] = useState(/** @type {Secao} */ ("perfil"));
  const [tela, setTela] = useState(/** @type {Tela | null} */ (null));

  // Exclusões: cada bloco tem a sua marcação, o seu campo e o seu erro (no computador os dois ficam à vista juntos).
  const [palavra, setPalavra] = useState("");
  const [marcouConta, setMarcouConta] = useState(false);
  const [erroConta, setErroConta] = useState(/** @type {string|null} */ (null));
  const [nomeOrg, setNomeOrg] = useState("");
  const [marcouOrg, setMarcouOrg] = useState(false);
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
    if (!dono && secao === "organizacao") setSecao("perfil");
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
  const concluir = (tipo) => {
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
      await excluirOrganizacao(nomeOrg);
      concluir("organizacao");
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

  const blocoPerfil = (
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
    <p className={CLASSE_SUCESSO} role="status" data-testid="aviso-seguranca">{avisoSeguranca}</p>
  ) : null;

  const blocoSenha = (
    <div className="mk-fm__grupo">
      <FormularioSenha
        formId={FORM_SENHA}
        titulo={celular ? null : t("settings.alterarSenha", "Alterar senha")}
        comBotao={!celular}
        enviando={enviandoSenha}
        erroServidor={erroSenha}
        onConfirmar={confirmarAlterarSenha}
      />
    </div>
  );

  const textoSair = t("settings.aSuaContaSeraDesconectadaEmTodos", "A sua conta será desconectada em todos os outros aparelhos e navegadores. Este continua conectado.");
  const erroDeSair = erroSair ? <p className="text-sm text-red-600" role="alert" data-testid="erro-sair-outros">{erroSair}</p> : null;
  const botaoConfirmarSair = (
    <Button disabled={enviandoSair} onClick={confirmarSairDosOutros} data-testid="confirmar-sair-outros">
      {enviandoSair ? t("settings.desconectando", "Desconectando…") : t("settings.sairDosOutrosAparelhos", "Sair dos outros aparelhos")}
    </Button>
  );
  // Celular: a própria tela é a confirmação. Computador: o botão mostra a confirmação ali mesmo.
  const blocoSair = (
    <div className="mk-fm__grupo">
      {celular ? (
        <div className="mk-conta__bloco">
          <p className="mk-conta__texto">{textoSair}</p>
          {erroDeSair}
          <div className={classeAcoes}>{botaoConfirmarSair}</div>
        </div>
      ) : (
        <div className="mk-conta__bloco">
          <p className="mk-conta__subtitulo">{t("settings.sairDosOutrosAparelhos", "Sair dos outros aparelhos")}</p>
          {confirmarSair ? (
            <div className="mk-conta__confirma" data-testid="confirmacao-sair-outros">
              <p className="mk-conta__texto">{textoSair}</p>
              {erroDeSair}
              <div className={classeAcoes}>
                <Button variant="outline" onClick={() => setConfirmarSair(false)} disabled={enviandoSair}>{t("common.cancelar", "Cancelar")}</Button>
                {botaoConfirmarSair}
              </div>
            </div>
          ) : (
            <div className={classeAcoes}>
              <Button
                variant="outline"
                onClick={() => { setErroSair(null); setConfirmarSair(true); }}
                data-testid="botao-sair-outros-aparelhos"
              >
                {t("settings.sairDosOutrosAparelhos", "Sair dos outros aparelhos")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );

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

  const textoTransferir = (
    <p className="mk-fm__explica">
      {t("settings.oNovoDonoPassaAResponderPela", "O novo dono passa a responder pela organização. Se a pessoa ainda não for administradora, passa a ser. Você continua administrador.")}
    </p>
  );

  const blocoTransferir = (
    <div className="mk-fm__grupo">
      <div className="mk-conta__bloco">
        {celular ? null : <p className="mk-conta__subtitulo">{t("settings.transferirPropriedade", "Transferir propriedade")}</p>}
        {candidatos.length === 0 ? (
          <p className="mk-fm__sub" data-testid="sem-candidatos">{t("settings.naoHaOutroUsuarioAtivoNestaOrganizacao", "Não há outro usuário ativo nesta organização para receber a propriedade.")}</p>
        ) : (
          <>
            <B1Select
              value={destinoId}
              onChange={(/** @type {React.ChangeEvent<HTMLSelectElement>} */ e) => { setDestinoId(e.target.value); setConfirmandoTransferencia(false); }}
              className="w-full"
              aria-label={t("settings.novoDono", "Novo dono")}
              data-testid="select-novo-dono"
              semOpcaoVazia
            >
              <option value={NENHUM_DESTINO}>{t("settings.escolhaUmUsuario", "Escolha um usuário")}</option>
              {candidatos.map((u) => (
                <option key={u.id} value={String(u.id)}>{u.nome}</option>
              ))}
            </B1Select>
            {destino && destino.papel_tenant !== PAPEL_ADMINISTRADOR ? (
              <p className={CLASSE_AVISO} role="alert" data-testid="aviso-vira-administrador">
                {tn("settings.naoEAdministradorAoReceberAPropriedade", "{{nome}} não é administrador. Ao receber a propriedade, passa a ser administrador desta organização.", { nome: destino.nome })}
              </p>
            ) : null}
            <Input
              value={nomeTransferencia}
              onChange={(e) => { setNomeTransferencia(e.target.value); setConfirmandoTransferencia(false); }}
              aria-label={t("settings.nomeDaOrganizacaoParaTransferir", "Nome da organização para transferir")}
              placeholder={nomeDaOrganizacao ?? t("settings.nomeDaOrganizacao", "Nome da organização")}
              autoComplete="off"
              data-testid="campo-nome-transferencia"
            />
            <p className="mk-conta__dica">
              {tn("settings.paraConfirmarDigiteONomeDaOrganizacao", "Para confirmar, digite o nome da organização{{valor}}.", { valor: nomeDaOrganizacao ? `: ${nomeDaOrganizacao}` : "" })}
            </p>
            {erroTransferencia ? (
              <p className="text-sm text-red-600" role="alert" data-testid="erro-transferencia">{erroTransferencia}</p>
            ) : null}
            {confirmandoTransferencia && destino ? (
              <div className="mk-conta__confirma" data-testid="confirmacao-transferencia">
                <p className="mk-conta__texto">
                  {tn("settings.transferirAPropriedadeDaOrganizacaoParaVoce", "Transferir a propriedade da organização para {{nome}}? Você deixa de ser o dono.", { nome: destino.nome })}
                </p>
                <div className={classeAcoes}>
                  <Button variant="outline" onClick={() => setConfirmandoTransferencia(false)} disabled={enviandoTransferencia}>{t("common.cancelar", "Cancelar")}</Button>
                  <Button
                    variant="destructive"
                    disabled={!transferenciaOk || enviandoTransferencia}
                    onClick={confirmarTransferencia}
                    data-testid="confirmar-transferir-propriedade"
                  >
                    {enviandoTransferencia ? t("settings.transferindo", "Transferindo…") : t("settings.confirmarTransferencia", "Confirmar transferência")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className={classeAcoes}>
                <Button
                  variant="destructive"
                  disabled={!transferenciaOk || enviandoTransferencia}
                  onClick={() => { setErroTransferencia(null); setConfirmandoTransferencia(true); }}
                  data-testid="botao-transferir-propriedade"
                >
                  {t("settings.transferirPropriedade", "Transferir propriedade")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );

  const avisoDono = ehDono ? (
    <p className={CLASSE_AVISO} role="alert" data-testid="aviso-dono">
      {t("settings.voceEODonoDestaOrganizacaoPor", "Você é o dono desta organização, por isso não exclui só a sua conta: o dono exclui a organização em \"Excluir organização\". Se quiser continuar com a organização sem você, transfira a propriedade para outro usuário e depois exclua a sua conta.")}
    </p>
  ) : null;
  // Celular: da tela "Excluir conta" o dono vai direto para "Excluir organização" (no computador ela está logo acima).
  const irParaExcluirOrganizacao = ehDono && celular && tela === "excluir-conta" ? (
    <div className={classeAcoes}>
      <Button variant="outline" onClick={() => abrirTela("excluir-organizacao")} data-testid="ir-excluir-organizacao">
        {t("settings.excluirOrganizacao", "Excluir organização")}
      </Button>
    </div>
  ) : null;
  const avisoUltimoAdmin = ultimoAdmin ? (
    <p className={CLASSE_AVISO} role="alert" data-testid="aviso-ultimo-admin">
      {t("settings.voceEOUnicoAdministradorDestaOrganizacao", "Você é o único administrador desta organização. Antes de excluir a sua conta, peça ao dono da organização para transferir a propriedade a outro usuário (que passa a ser administrador) ou para excluir a organização.")}
    </p>
  ) : null;

  const blocoExcluirOrganizacao = (
    <BlocoExclusao
      titulo={celular ? null : t("settings.excluirOrganizacao", "Excluir organização")}
      itens={itensExcluirOrganizacao()}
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
      classeAcoes={classeAcoes}
      testIdCampo="campo-nome-organizacao"
      testIdMarcar="marcar-excluir-organizacao"
      testIdConfirmar="confirmar-excluir-organizacao"
      testId="bloco-excluir-organizacao"
    />
  );

  const blocoExcluirConta = (
    <BlocoExclusao
      titulo={celular ? null : t("settings.excluirConta", "Excluir conta")}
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
      classeAcoes={classeAcoes}
      testIdCampo="campo-confirmar-conta"
      testIdMarcar="marcar-excluir-conta"
      testIdConfirmar="confirmar-excluir-conta"
      testId="bloco-excluir-conta"
    />
  );

  const alertaSituacao = isError ? (
    <p className="text-sm text-red-600" role="alert">{t("settings.naoFoiPossivelVerificarASuaConta", "Não foi possível verificar a sua conta agora. Tente novamente mais tarde.")}</p>
  ) : null;
  const avisoTransferencia = sucessoTransferencia ? (
    <p className={CLASSE_SUCESSO} role="status" data-testid="sucesso-transferencia">{sucessoTransferencia}</p>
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

  // ── Computador: duas colunas ───────────────────────────────────────────────────────────────────────────
  /** @type {{ id: Secao, nome: string, icone: React.ReactNode }[]} */
  const secoes = [{ id: "perfil", nome: t("settings.perfil", "Perfil"), icone: <UserRound /> }, { id: "senha", nome: t("settings.senhaESeguranca", "Senha e segurança"), icone: <ShieldCheck /> }];
  if (dono) secoes.push({ id: "organizacao", nome: t("settings.organizacao", "Organização"), icone: <Users /> });
  secoes.push({ id: "excluir", nome: t("common.excluir", "Excluir"), icone: <Trash2 /> });
  const secaoAberta = secoes.find((s) => s.id === secao) ?? secoes[0];

  return (
    <div className="mk-conta-rolagem">
      <div className="mk-conta-pc" data-testid="minha-conta">
        <nav className="mk-fm mk-conta mk-conta-pc__menu" aria-label={t("settings.secoesDaConta", "Seções da conta")}>
          <div className="mk-fm__quem">
            <span className="mk-fm__avatar" aria-hidden="true">{nome.charAt(0).toUpperCase()}</span>
            <span className="mk-fm__textos">
              <span className="mk-fm__quem-nome">{nome}</span>
              {email ? <span className="mk-fm__sub">{email}</span> : null}
            </span>
          </div>
          <div className="mk-fm__grupo">
            {secoes.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`mk-fm__linha${s.id === secaoAberta.id ? " is-marcado" : ""}${s.id === "excluir" ? " is-destrutivo" : ""}`}
                aria-current={s.id === secaoAberta.id ? "page" : undefined}
                onClick={() => escolherSecao(s.id)}
                data-testid={`secao-${s.id}`}
              >
                <span className="mk-fm__icone" aria-hidden="true">{s.icone}</span>
                <span className="mk-fm__textos"><span className="mk-fm__nome">{s.nome}</span></span>
              </button>
            ))}
          </div>
        </nav>

        <div className="mk-fm mk-conta mk-conta-pc__painel">
          {alertaSituacao}
          {avisoTransferencia}
          <h2 className="mk-conta-pc__titulo">{secaoAberta.nome}</h2>

          {secaoAberta.id === "perfil" ? (
            <section className="mk-fm__secao" aria-label={t("settings.perfil", "Perfil")}>{blocoPerfil}</section>
          ) : null}

          {secaoAberta.id === "senha" ? (
            <section className="mk-fm__secao" aria-label={t("settings.senhaESeguranca", "Senha e segurança")} data-testid="bloco-senha-seguranca">
              {avisoDeSeguranca}
              {blocoSenha}
              {blocoSair}
              {textoSeguranca}
            </section>
          ) : null}

          {secaoAberta.id === "organizacao" && dono ? (
            <section className="mk-fm__secao" aria-label={t("settings.organizacao", "Organização")} data-testid="bloco-dono">
              <div className="mk-fm__grupo">{linhaDono}</div>
              {ehDono ? <>{blocoTransferir}{textoTransferir}</> : null}
            </section>
          ) : null}

          {secaoAberta.id === "excluir" ? (
            <section className="mk-fm__secao" aria-label={t("common.excluir", "Excluir")}>
              {ehDono ? blocoExcluirOrganizacao : null}
              {blocoExcluirConta}
            </section>
          ) : null}
        </div>
      </div>
    </div>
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
 *   titulo: string|null,
 *   comBotao: boolean,
 *   enviando: boolean,
 *   erroServidor: string|null,
 *   onConfirmar: (dados: { senhaAtual: string, novaSenha: string, confirmacao: string }) => void,
 * }} props
 */
function FormularioSenha({ formId, titulo, comBotao, enviando, erroServidor, onConfirmar }) {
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
    <form id={formId} onSubmit={enviar} className="mk-conta__bloco" data-testid="form-alterar-senha" noValidate>
      {titulo ? <p className="mk-conta__subtitulo">{titulo}</p> : null}
      <Input
        type="password"
        value={atual}
        onChange={(e) => setAtual(e.target.value)}
        aria-label={t("settings.senhaAtual", "Senha atual")}
        placeholder={t("settings.senhaAtual", "Senha atual")}
        autoComplete="current-password"
        data-testid="campo-senha-atual"
      />
      <Input
        type="password"
        value={nova}
        onChange={(e) => setNova(e.target.value)}
        aria-label={t("settings.novaSenha", "Nova senha")}
        placeholder={t("settings.novaSenha", "Nova senha")}
        autoComplete="new-password"
        data-testid="campo-senha-nova"
      />
      <Input
        type="password"
        value={confirmacao}
        onChange={(e) => setConfirmacao(e.target.value)}
        aria-label={t("settings.confirmarNovaSenha", "Confirmar nova senha")}
        placeholder={t("settings.confirmarNovaSenha", "Confirmar nova senha")}
        autoComplete="new-password"
        data-testid="campo-senha-confirmacao"
      />
      <p className="mk-conta__dica">{tn("settings.peloMenosCaracteresDigiteANovaSenha", "Pelo menos {{SENHA_MINIMA}} caracteres. Digite a nova senha duas vezes.", { SENHA_MINIMA })}</p>
      {erro ? <p className="text-sm text-red-600" role="alert" data-testid="erro-alterar-senha">{erro}</p> : null}
      {comBotao ? (
        <div className="mk-conta__acoes">
          <Button type="submit" disabled={enviando} data-testid="confirmar-alterar-senha">
            {enviando ? t("settings.alterando", "Alterando…") : t("settings.alterarSenha", "Alterar senha")}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/**
 * Um bloco de exclusão (conta ou organização): o que acontece, "não pode ser desfeita", a marcação, o campo da
 * confirmação e o botão de perigo, desativado até a marcação e o campo estarem certos.
 *
 * @param {{
 *   titulo: string|null,
 *   avisos?: React.ReactNode,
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
 *   classeAcoes: string,
 *   testIdCampo: string,
 *   testIdMarcar: string,
 *   testIdConfirmar: string,
 *   testId: string,
 * }} props
 */
function BlocoExclusao({
  titulo,
  avisos = null,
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
  classeAcoes,
  testIdCampo,
  testIdMarcar,
  testIdConfirmar,
  testId,
}) {
  const idMarcar = useId();
  return (
    <div className="mk-fm__grupo">
      <div className="mk-conta__bloco" data-testid={testId}>
        {titulo ? <p className="mk-conta__subtitulo is-perigo">{titulo}</p> : null}
        {avisos}
        <div>
          <p className="mk-conta__rotulo">{t("settings.oQueAcontece", "O que acontece")}</p>
          <ul className="mk-conta__lista">
            {itens.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
        <p className="mk-conta__texto mk-conta__texto--forte">{t("settings.estaAcaoNaoPodeSerDesfeita", "Esta ação não pode ser desfeita.")}</p>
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
        <Input
          value={valor}
          onChange={(e) => onValor(e.target.value)}
          aria-label={rotuloCampo}
          autoComplete="off"
          disabled={enviando}
          data-testid={testIdCampo}
        />
        <p className="mk-conta__dica">{instrucao}</p>
        {erro ? <p className="text-sm text-red-600" role="alert" data-testid="erro-exclusao">{erro}</p> : null}
        <div className={classeAcoes}>
          <Button variant="destructive" disabled={!podeConfirmar} onClick={onConfirmar} data-testid={testIdConfirmar}>
            {enviandoEste ? t("settings.excluindo", "Excluindo…") : textoBotao}
          </Button>
        </div>
      </div>
    </div>
  );
}
