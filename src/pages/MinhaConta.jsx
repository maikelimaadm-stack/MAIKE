import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import * as CartaoUi from "@/components/ui/card";
import * as DialogoUi from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { useAuth } from "@/lib/AuthContext";
import {
  PALAVRA_DE_CONFIRMACAO,
  excluirMinhaConta,
  excluirOrganizacao,
  getSituacaoDaExclusao,
  guardarAvisoDeExclusao,
} from "@/services/contaService";

// Os componentes de `ui/` são JS sem tipos de props; aqui são usados como estão (só o tipo é aberto).
const { Card, CardContent, CardHeader, CardTitle, CardDescription } = /** @type {Record<string, any>} */ (CartaoUi);
const { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } = /** @type {Record<string, any>} */ (DialogoUi);

/**
 * Minha conta (D-PROD-512) — exigência das lojas de aplicativos.
 *
 * Aberta a QUALQUER usuário logado: não é item de menu e não passa por
 * `Permissao`. Excluir a conta anonimiza a pessoa; os lançamentos ficam na
 * fazenda como "Usuário removido". Quem é o único administrador vê a
 * explicação e não prossegue (o servidor também bloqueia, 409). O administrador
 * da fazenda ainda pode excluir a organização inteira, digitando o nome dela.
 *
 * Igual no app, no site no computador e no site no celular (R14).
 */
export default function MinhaConta() {
  const { user, logout } = useAuth();
  const { data: situacao, isLoading, isError } = useQuery(/** @type {import("@tanstack/react-query").UseQueryOptions<any>} */ ({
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

  const ultimoAdmin = situacao?.ultimo_administrador === true;
  const administrador = situacao?.administrador_fazenda === true;
  const palavraOk = palavra.trim().toLocaleUpperCase("pt-BR") === PALAVRA_DE_CONFIRMACAO;
  const nomeOk = nomeOrg.trim().length > 0;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-4" data-testid="minha-conta">
      <Card>
        <CardHeader>
          <CardTitle>Minha conta</CardTitle>
          <CardDescription>{/** @type {any} */ (user)?.full_name || "Usuário"}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">Excluir minha conta</h3>
          <p className="text-sm text-slate-600">
            Você perde o acesso, seus dados pessoais são anonimizados e os lançamentos que você fez continuam na fazenda,
            com o autor “Usuário removido”.
          </p>
          {isError ? (
            <p className="text-sm text-red-600" role="alert">Não foi possível verificar a sua conta agora. Tente novamente mais tarde.</p>
          ) : null}
          {ultimoAdmin ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800" role="alert" data-testid="aviso-ultimo-admin">
              Você é o único administrador desta organização. Antes de excluir a sua conta, transfira a administração para
              outro usuário (peça ao suporte) ou exclua a organização inteira.
            </p>
          ) : null}
          <Button
            variant="destructive"
            disabled={isLoading || isError || ultimoAdmin}
            onClick={() => setEtapa("conta-1")}
            data-testid="botao-excluir-conta"
          >
            Excluir minha conta
          </Button>
        </CardContent>
      </Card>

      {administrador ? (
        <Card>
          <CardHeader>
            <CardTitle>Excluir organização</CardTitle>
            <CardDescription>Somente o administrador da fazenda.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-slate-600">
              A organização fica inativa, todos os acessos são encerrados e todas as contas são anonimizadas. Os registros da
              fazenda não são apagados agora.
            </p>
            <Button variant="destructive" onClick={() => setEtapa("org")} data-testid="botao-excluir-organizacao">
              Excluir organização
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Dialog open={etapa === "conta-1"} onOpenChange={(aberto) => { if (!aberto) fechar(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir a sua conta?</DialogTitle>
            <DialogDescription>
              Você perderá o acesso ao sistema. Seus dados pessoais serão anonimizados. Os lançamentos que você fez ficam na
              fazenda como “Usuário removido”.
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
