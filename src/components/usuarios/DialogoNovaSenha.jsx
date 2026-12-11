import React, { useEffect, useState } from "react";
import * as DialogoUi from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// O diálogo de `ui/` é JS sem tipos de props; aqui é usado como está (só o tipo é aberto).
const { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } = /** @type {Record<string, any>} */ (DialogoUi);

/** Mesma regra do cadastro de conta (o servidor revalida): 8 a 512 caracteres. */
export const SENHA_MINIMA = 8;
export const SENHA_MAXIMA = 512;

/**
 * Validação local da senha nova digitada duas vezes (D-PROD-534). O servidor confere tudo de novo.
 * @param {{ atual?: string, nova: string, confirmacao: string, pedirAtual?: boolean }} campos
 * @returns {string|null}
 */
export const validarNovaSenhaDigitada = ({ atual = "", nova, confirmacao, pedirAtual = false }) => {
  if (pedirAtual && !atual) return "Informe a senha atual.";
  if (nova.length < SENHA_MINIMA) return `A nova senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`;
  if (nova.length > SENHA_MAXIMA) return `A nova senha pode ter no máximo ${SENHA_MAXIMA} caracteres.`;
  if (nova !== confirmacao) return "A confirmação não é igual à nova senha.";
  if (pedirAtual && nova === atual) return "A nova senha precisa ser diferente da senha atual.";
  return null;
};

/**
 * Diálogo da senha nova digitada duas vezes (D-PROD-534): o administrador redefinindo a senha de alguém em Usuários
 * e a própria conta em Minha conta (com a senha atual). As senhas vivem só nos campos controlados, são limpas ao
 * fechar e a cada envio, e nunca vão para estado de tela, cache, storage, toast ou log.
 *
 * @param {{
 *   open: boolean,
 *   titulo: string,
 *   descricao: string,
 *   pedirSenhaAtual?: boolean,
 *   textoConfirmar: string,
 *   textoEnviando: string,
 *   enviando: boolean,
 *   erroServidor?: string|null,
 *   onFechar: () => void,
 *   onConfirmar: (dados: { senhaAtual: string, novaSenha: string, confirmacao: string }) => void,
 *   testId?: string,
 * }} props
 */
export default function DialogoNovaSenha({
  open,
  titulo,
  descricao,
  pedirSenhaAtual = false,
  textoConfirmar,
  textoEnviando,
  enviando,
  erroServidor = null,
  onFechar,
  onConfirmar,
  testId = "dialogo-nova-senha",
}) {
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [erroLocal, setErroLocal] = useState(/** @type {string|null} */ (null));

  useEffect(() => {
    if (!open) {
      setAtual("");
      setNova("");
      setConfirmacao("");
      setErroLocal(null);
    }
  }, [open]);

  const confirmar = (/** @type {React.FormEvent} */ evento) => {
    evento.preventDefault();
    if (enviando) return;
    const problema = validarNovaSenhaDigitada({ atual, nova, confirmacao, pedirAtual: pedirSenhaAtual });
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
    <Dialog open={open} onOpenChange={(aberto) => { if (!aberto && !enviando) onFechar(); }}>
      <DialogContent data-testid={testId}>
        <form onSubmit={confirmar} className="grid gap-3">
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
            <DialogDescription>{descricao}</DialogDescription>
          </DialogHeader>
          {pedirSenhaAtual ? (
            <Input
              type="password"
              value={atual}
              onChange={(e) => setAtual(e.target.value)}
              aria-label="Senha atual"
              placeholder="Senha atual"
              autoComplete="current-password"
              data-testid={`${testId}-atual`}
            />
          ) : null}
          <Input
            type="password"
            value={nova}
            onChange={(e) => setNova(e.target.value)}
            aria-label="Nova senha"
            placeholder="Nova senha"
            autoComplete="new-password"
            data-testid={`${testId}-nova`}
          />
          <Input
            type="password"
            value={confirmacao}
            onChange={(e) => setConfirmacao(e.target.value)}
            aria-label="Confirmar nova senha"
            placeholder="Confirmar nova senha"
            autoComplete="new-password"
            data-testid={`${testId}-confirmacao`}
          />
          <p className="text-xs text-slate-500">Pelo menos {SENHA_MINIMA} caracteres. Digite a nova senha duas vezes.</p>
          {erro ? <p className="text-sm text-red-600" role="alert" data-testid={`${testId}-erro`}>{erro}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onFechar} disabled={enviando}>Cancelar</Button>
            <Button type="submit" disabled={enviando} data-testid={`${testId}-confirmar`}>
              {enviando ? textoEnviando : textoConfirmar}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
