import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Briefcase, ChevronRight, KeyRound, Mail, MonitorSmartphone, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import * as DialogoUi from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import B1Select from "@/components/cadastro/base1/B1Select";
import DialogoNovaSenha from "@/components/usuarios/DialogoNovaSenha";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { useAuth } from "@/lib/AuthContext";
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

// O diálogo de `ui/` é JS sem tipos de props; aqui é usado como está (só o tipo é aberto).
const { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } = /** @type {Record<string, any>} */ (DialogoUi);

/** Valor do campo "Novo dono" enquanto ninguém foi escolhido (não é id de usuário). */
const NENHUM_DESTINO = "__nenhum_destino__";
const PAPEL_ADMINISTRADOR = "administrador";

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
 * `CONTA_DONO_NAO_EXCLUI`, e a tela mostra a mensagem dele).
 *
 * Senha e segurança (D-PROD-534): "Alterar senha" (a atual e a nova duas vezes) e "Sair dos outros aparelhos". Nos
 * dois casos o servidor encerra as outras sessões da conta e devolve um token novo para este aparelho, que continua
 * conectado.
 *
 * Igual no app, no site no computador e no site no celular (R14). D-PROD-529: no modelo A, a lista em grupos da
 * folha da conta (as mesmas peças `mk-fm__*`).
 */
export default function MinhaConta() {
  const { user, logout } = useAuth();
  const { data: situacao, isLoading, isError, refetch } = useQuery(/** @type {import("@tanstack/react-query").UseQueryOptions<any>} */ ({
    queryKey: ["conta-situacao-exclusao"],
    queryFn: () => getSituacaoDaExclusao(),
    staleTime: 0,
  }));

  // etapa: null | 'conta-1' | 'conta-2' | 'org'
  const [etapa, setEtapa] = useState(/** @type {null | 'conta-1' | 'conta-2' | 'org'} */ (null));
  const [palavra, setPalavra] = useState("");
  const [nomeOrg, setNomeOrg] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(/** @type {string|null} */ (null));

  const [destinoId, setDestinoId] = useState(NENHUM_DESTINO);
  const [nomeTransferencia, setNomeTransferencia] = useState("");
  const [enviandoTransferencia, setEnviandoTransferencia] = useState(false);
  const [erroTransferencia, setErroTransferencia] = useState(/** @type {string|null} */ (null));
  const [sucessoTransferencia, setSucessoTransferencia] = useState(/** @type {string|null} */ (null));

  // D-PROD-534 — Senha e segurança.
  const [dialogoSenha, setDialogoSenha] = useState(false);
  const [enviandoSenha, setEnviandoSenha] = useState(false);
  const [erroSenha, setErroSenha] = useState(/** @type {string|null} */ (null));
  const [confirmarSair, setConfirmarSair] = useState(false);
  const [enviandoSair, setEnviandoSair] = useState(false);
  const [erroSair, setErroSair] = useState(/** @type {string|null} */ (null));
  const [avisoSeguranca, setAvisoSeguranca] = useState(/** @type {string|null} */ (null));

  /** O servidor encerrou as outras sessões; sem token novo, esta também precisa entrar de novo. */
  const seguirOuEntrarDeNovo = (tokenTrocado, mensagem) => {
    if (!tokenTrocado) {
      toast.message("Entre novamente para continuar.");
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
      setDialogoSenha(false);
      seguirOuEntrarDeNovo(tokenTrocado, "Senha alterada. Os outros aparelhos foram desconectados; este continua conectado.");
    } catch (e) {
      setErroSenha(
        resultadoIncerto(e)
          ? "Não foi possível confirmar a troca de senha. Se ela tiver sido aplicada, entre novamente com a nova senha."
          : getApiErrorMessage(e, "Não foi possível alterar a senha agora. Tente novamente.")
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
      seguirOuEntrarDeNovo(tokenTrocado, "Os outros aparelhos foram desconectados; este continua conectado.");
    } catch (e) {
      setErroSair(getApiErrorMessage(e, "Não foi possível desconectar os outros aparelhos agora. Tente novamente."));
      setEnviandoSair(false);
    }
  };

  const fechar = () => {
    if (enviando) return;
    setEtapa(null);
    setPalavra("");
    setNomeOrg("");
    setErro(null);
  };

  /** Mesmo que o "Sair": limpa sessão e caches locais e cai na tela de login, com o aviso. */
  const concluir = (tipo) => {
    guardarAvisoDeExclusao(tipo);
    logout();
  };

  const confirmarConta = async () => {
    setEnviando(true);
    setErro(null);
    try {
      await excluirMinhaConta(palavra.trim());
      concluir("conta");
    } catch (e) {
      setErro(getApiErrorMessage(e, "Não foi possível excluir a conta agora. Tente novamente."));
      setEnviando(false);
    }
  };

  const confirmarOrganizacao = async () => {
    setEnviando(true);
    setErro(null);
    try {
      await excluirOrganizacao(nomeOrg);
      concluir("organizacao");
    } catch (e) {
      setErro(getApiErrorMessage(e, "Não foi possível excluir a organização agora. Tente novamente."));
      setEnviando(false);
    }
  };

  const confirmarTransferencia = async () => {
    setEnviandoTransferencia(true);
    setErroTransferencia(null);
    setSucessoTransferencia(null);
    try {
      const resposta = await transferirPropriedade(destinoId, nomeTransferencia.trim());
      const novoDono = resposta?.dono?.nome || "o novo dono";
      setSucessoTransferencia(
        resposta?.destino_promovido_a_administrador
          ? `A propriedade da organização foi transferida para ${novoDono}. Ele passou a ser administrador.`
          : `A propriedade da organização foi transferida para ${novoDono}.`
      );
      setDestinoId(NENHUM_DESTINO);
      setNomeTransferencia("");
      setEnviandoTransferencia(false);
      // Depois da troca o dono mudou: a tela relê a situação (some o bloco de dono para quem deixou de ser).
      await refetch();
    } catch (e) {
      setErroTransferencia(getApiErrorMessage(e, "Não foi possível transferir a propriedade agora. Tente novamente."));
      setEnviandoTransferencia(false);
    }
  };

  const ehDono = situacao?.eh_dono === true;
  const dono = situacao?.dono ?? null;
  const candidatos = Array.isArray(situacao?.usuarios_candidatos) ? situacao.usuarios_candidatos : [];
  const destino = candidatos.find((u) => String(u.id) === destinoId) ?? null;
  // O dono é avisado pelo 409 do servidor (mensagem do dono); o aviso de "único administrador" só vale para quem não é dono.
  const ultimoAdmin = situacao?.ultimo_administrador === true && !ehDono;
  const palavraOk = palavra.trim().toLocaleUpperCase("pt-BR") === PALAVRA_DE_CONFIRMACAO;
  const nomeOk = nomeOrg.trim().length > 0;
  const transferenciaOk = destino !== null && nomeTransferencia.trim().length > 0;

  const nome = /** @type {any} */ (user)?.full_name || "Usuário";
  const email = /** @type {any} */ (user)?.email || "";
  const funcao = situacao ? (situacao.administrador_fazenda === true ? "Administrador" : "Usuário") : null;

  // D-PROD-529 (modelo A final): a mesma lista em grupos da folha da conta, com os ícones só no desenho. Em cima, no
  // meio, quem está na conta; depois o Perfil, a Organização (dono e, só para o dono, transferir propriedade) e, por
  // último, as exclusões em vermelho num cartão só, com o que acontece escrito embaixo.
  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-4" data-testid="minha-conta">
      <div className="mk-fm mk-conta">
        <div className="mk-fm__quem mk-fm__quem--centro">
          <span className="mk-fm__avatar" aria-hidden="true">{nome.charAt(0).toUpperCase()}</span>
          <span className="mk-fm__quem-nome">{nome}</span>
          {email ? <span className="mk-fm__sub">{email}</span> : null}
        </div>

        {sucessoTransferencia ? (
          <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" role="status" data-testid="sucesso-transferencia">
            {sucessoTransferencia}
          </p>
        ) : null}

        <section className="mk-fm__secao" aria-label="Perfil">
          <div className="mk-fm__titulo">Perfil</div>
          <div className="mk-fm__grupo">
            <div className="mk-fm__linha">
              <span className="mk-fm__icone" aria-hidden="true"><UserRound /></span>
              <span className="mk-fm__textos"><span className="mk-fm__nome">Nome</span></span>
              <span className="mk-fm__valor">{nome}</span>
            </div>
            {email ? (
              <div className="mk-fm__linha">
                <span className="mk-fm__icone" aria-hidden="true"><Mail /></span>
                <span className="mk-fm__textos"><span className="mk-fm__nome">E-mail</span></span>
                <span className="mk-fm__valor">{email}</span>
              </div>
            ) : null}
            {funcao ? (
              <div className="mk-fm__linha" data-testid="funcao-na-conta">
                <span className="mk-fm__icone" aria-hidden="true"><Briefcase /></span>
                <span className="mk-fm__textos"><span className="mk-fm__nome">Função</span></span>
                <span className="mk-fm__valor">{funcao}</span>
              </div>
            ) : null}
          </div>
        </section>

        <section className="mk-fm__secao" aria-label="Senha e segurança" data-testid="bloco-senha-seguranca">
          <div className="mk-fm__titulo">Senha e segurança</div>
          {avisoSeguranca ? (
            <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" role="status" data-testid="aviso-seguranca">
              {avisoSeguranca}
            </p>
          ) : null}
          <div className="mk-fm__grupo">
            <button
              type="button"
              className="mk-fm__linha"
              onClick={() => { setErroSenha(null); setDialogoSenha(true); }}
              data-testid="botao-alterar-senha"
            >
              <span className="mk-fm__icone" aria-hidden="true"><KeyRound /></span>
              <span className="mk-fm__textos"><span className="mk-fm__nome">Alterar senha</span></span>
              <ChevronRight className="mk-fm__seta" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="mk-fm__linha"
              onClick={() => { setErroSair(null); setConfirmarSair(true); }}
              data-testid="botao-sair-outros-aparelhos"
            >
              <span className="mk-fm__icone" aria-hidden="true"><MonitorSmartphone /></span>
              <span className="mk-fm__textos"><span className="mk-fm__nome">Sair dos outros aparelhos</span></span>
              <ChevronRight className="mk-fm__seta" aria-hidden="true" />
            </button>
          </div>
          <p className="mk-fm__explica">
            Ao alterar a senha ou sair dos outros aparelhos, a sua conta é desconectada em todos os outros aparelhos. Este
            continua conectado.
          </p>
        </section>

        {dono ? (
          <section className="mk-fm__secao" aria-label="Organização" data-testid="bloco-dono">
            <div className="mk-fm__titulo">Organização</div>
            <div className="mk-fm__grupo">
              <div className="mk-fm__linha">
                <span className="mk-fm__textos">
                  <span className="mk-fm__nome">Dono da organização</span>
                  {ehDono ? <span className="mk-fm__sub" data-testid="voce-e-dono">Você é o dono</span> : null}
                </span>
                <span className="mk-fm__valor" data-testid="dono-organizacao">{dono.nome}</span>
              </div>
              {ehDono ? (
                <>
                  <div className="mk-fm__linha">
                    <span className="mk-fm__icone" aria-hidden="true"><ArrowLeftRight /></span>
                    <span className="mk-fm__textos"><span className="mk-fm__nome">Transferir propriedade</span></span>
                  </div>
                  {candidatos.length === 0 ? (
                    <div className="mk-fm__form">
                      <p className="mk-fm__sub" data-testid="sem-candidatos">Não há outro usuário ativo nesta organização para receber a propriedade.</p>
                    </div>
                  ) : (
                    <div className="mk-fm__form">
                      <B1Select
                        value={destinoId}
                        onChange={(/** @type {React.ChangeEvent<HTMLSelectElement>} */ e) => setDestinoId(e.target.value)}
                        className="w-full"
                        aria-label="Novo dono"
                        data-testid="select-novo-dono"
                        semOpcaoVazia
                      >
                        <option value={NENHUM_DESTINO}>Escolha um usuário</option>
                        {candidatos.map((u) => (
                          <option key={u.id} value={String(u.id)}>{u.nome}</option>
                        ))}
                      </B1Select>
                      {destino && destino.papel_tenant !== PAPEL_ADMINISTRADOR ? (
                        <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800" role="alert" data-testid="aviso-vira-administrador">
                          {destino.nome} não é administrador. Ao receber a propriedade, passa a ser administrador desta organização.
                        </p>
                      ) : null}
                      <Input
                        value={nomeTransferencia}
                        onChange={(e) => setNomeTransferencia(e.target.value)}
                        aria-label="Nome da organização para transferir"
                        placeholder={situacao?.organizacao_nome ?? "Nome da organização"}
                        autoComplete="off"
                        data-testid="campo-nome-transferencia"
                      />
                      <p className="text-xs text-slate-500">
                        Para confirmar, digite o nome da organização{situacao?.organizacao_nome ? `: ${situacao.organizacao_nome}` : ""}.
                      </p>
                      {erroTransferencia ? (
                        <p className="text-sm text-red-600" role="alert" data-testid="erro-transferencia">{erroTransferencia}</p>
                      ) : null}
                      <Button
                        disabled={!transferenciaOk || enviandoTransferencia}
                        onClick={confirmarTransferencia}
                        data-testid="botao-transferir-propriedade"
                      >
                        {enviandoTransferencia ? "Transferindo…" : "Transferir propriedade"}
                      </Button>
                    </div>
                  )}
                </>
              ) : null}
            </div>
            {ehDono ? (
              <p className="mk-fm__explica">
                O novo dono passa a responder pela organização. Se ele ainda não for administrador, passa a ser administrador.
                Você continua administrador.
              </p>
            ) : null}
          </section>
        ) : null}

        <section className="mk-fm__secao" aria-label="Excluir">
          {isError ? (
            <p className="text-sm text-red-600" role="alert">Não foi possível verificar a sua conta agora. Tente novamente mais tarde.</p>
          ) : null}
          {ehDono ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800" role="alert" data-testid="aviso-dono">
              Você é o dono desta organização. Antes de excluir a sua conta, transfira a propriedade para outro usuário ou
              exclua a organização.
            </p>
          ) : null}
          {ultimoAdmin ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800" role="alert" data-testid="aviso-ultimo-admin">
              Você é o único administrador desta organização. Antes de excluir a sua conta, transfira a administração para
              outro usuário (peça ao suporte) ou exclua a organização inteira.
            </p>
          ) : null}
          <div className="mk-fm__grupo">
            {ehDono ? (
              <button
                type="button"
                className="mk-fm__linha is-destrutivo"
                onClick={() => setEtapa("org")}
                data-testid="botao-excluir-organizacao"
              >
                <span className="mk-fm__icone" aria-hidden="true"><Trash2 /></span>
                <span className="mk-fm__textos"><span className="mk-fm__nome">Excluir organização</span></span>
              </button>
            ) : null}
            <button
              type="button"
              className="mk-fm__linha is-destrutivo"
              disabled={isLoading || isError || ultimoAdmin}
              onClick={() => setEtapa("conta-1")}
              data-testid="botao-excluir-conta"
            >
              <span className="mk-fm__icone" aria-hidden="true"><Trash2 /></span>
              <span className="mk-fm__textos"><span className="mk-fm__nome">Excluir minha conta</span></span>
            </button>
          </div>
          {ehDono ? (
            <p className="mk-fm__explica">
              Excluir a organização: ela fica inativa, todos os acessos são encerrados e todas as contas são anonimizadas. Os
              registros da organização não são apagados agora.
            </p>
          ) : null}
          <p className="mk-fm__explica">
            Excluir a sua conta: você perde o acesso, seus dados pessoais são anonimizados e os lançamentos que você fez
            continuam na organização, com o autor “Usuário removido”.
          </p>
        </section>
      </div>

      <DialogoNovaSenha
        open={dialogoSenha}
        titulo="Alterar senha"
        descricao="Digite a senha atual e a nova senha duas vezes. Os outros aparelhos serão desconectados."
        pedirSenhaAtual
        textoConfirmar="Alterar senha"
        textoEnviando="Alterando…"
        enviando={enviandoSenha}
        erroServidor={erroSenha}
        onFechar={() => { if (!enviandoSenha) setDialogoSenha(false); }}
        onConfirmar={confirmarAlterarSenha}
        testId="dialogo-alterar-senha"
      />

      <Dialog open={confirmarSair} onOpenChange={(aberto) => { if (!aberto && !enviandoSair) setConfirmarSair(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sair dos outros aparelhos?</DialogTitle>
            <DialogDescription>
              A sua conta será desconectada em todos os outros aparelhos e navegadores. Este continua conectado.
            </DialogDescription>
          </DialogHeader>
          {erroSair ? <p className="text-sm text-red-600" role="alert" data-testid="erro-sair-outros">{erroSair}</p> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmarSair(false)} disabled={enviandoSair}>Cancelar</Button>
            <Button disabled={enviandoSair} onClick={confirmarSairDosOutros} data-testid="confirmar-sair-outros">
              {enviandoSair ? "Desconectando…" : "Sair dos outros aparelhos"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={etapa === "conta-1"} onOpenChange={(aberto) => { if (!aberto) fechar(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir a sua conta?</DialogTitle>
            <DialogDescription>
              Você perderá o acesso ao sistema. Seus dados pessoais serão anonimizados. Os lançamentos que você fez ficam na
              organização como “Usuário removido”.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={fechar}>Cancelar</Button>
            <Button variant="destructive" onClick={() => setEtapa("conta-2")} data-testid="continuar-excluir-conta">Continuar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={etapa === "conta-2"} onOpenChange={(aberto) => { if (!aberto) fechar(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirme a exclusão</DialogTitle>
            <DialogDescription>Esta ação não pode ser desfeita. Digite {PALAVRA_DE_CONFIRMACAO} para confirmar.</DialogDescription>
          </DialogHeader>
          <Input value={palavra} onChange={(e) => setPalavra(e.target.value)} aria-label="Confirmação" autoComplete="off" data-testid="campo-confirmar-conta" />
          {erro ? <p className="text-sm text-red-600" role="alert" data-testid="erro-exclusao">{erro}</p> : null}
          <DialogFooter>
            <Button variant="outline" onClick={fechar} disabled={enviando}>Cancelar</Button>
            <Button variant="destructive" disabled={!palavraOk || enviando} onClick={confirmarConta} data-testid="confirmar-excluir-conta">
              {enviando ? "Excluindo…" : "Excluir minha conta"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={etapa === "org"} onOpenChange={(aberto) => { if (!aberto) fechar(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir a organização?</DialogTitle>
            <DialogDescription>
              Todos os usuários perdem o acesso e as contas são anonimizadas. Esta ação não pode ser desfeita. Para confirmar,
              digite o nome da organização{situacao?.organizacao_nome ? `: ${situacao.organizacao_nome}` : ""}.
            </DialogDescription>
          </DialogHeader>
          <Input value={nomeOrg} onChange={(e) => setNomeOrg(e.target.value)} aria-label="Nome da organização" autoComplete="off" data-testid="campo-nome-organizacao" />
          {erro ? <p className="text-sm text-red-600" role="alert" data-testid="erro-exclusao">{erro}</p> : null}
          <DialogFooter>
            <Button variant="outline" onClick={fechar} disabled={enviando}>Cancelar</Button>
            <Button variant="destructive" disabled={!nomeOk || enviando} onClick={confirmarOrganizacao} data-testid="confirmar-excluir-organizacao">
              {enviando ? "Excluindo…" : "Excluir organização"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
