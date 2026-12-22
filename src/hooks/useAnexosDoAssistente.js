/**
 * D-PROD-759 — os arquivos anexados na conversa do MAK IA.
 *
 * Escolher só guarda o arquivo no servidor. A leitura (a parte paga) acontece ao mandar a mensagem. Depois de lido, o
 * documento acompanha as próximas perguntas por 15 minutos, ou até um lançamento dele ser gravado, como no WhatsApp.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { getApiErrorMessage } from '@/apis/_core/ApiError';
import { ArquivoRecusado, MAX_ARQUIVOS, formaDoArquivo, prepararArquivo } from '@/domain/assistente/anexos';
import { apagarDoAparelho, enviarArquivoDaConversa, foiFaltaDeRede, guardadosNoAparelho, guardarNoAparelho, lerArquivosDaConversa, podeAnexar, removerArquivoDaConversa } from '@/services/documentosDoAssistenteService';
import { t } from '@/lib/i18n';

const DOCUMENTO_NA_CONVERSA_MS = 15 * 60 * 1000;

/**
 * @typedef {{ chave: string, nome: string, forma: import('@/domain/assistente/anexos').FormaDoArquivo, situacao: 'enviando'|'pronto'|'guardado'|'erro',
 *   arquivo?: File|Blob, id?: string, repetido?: boolean, guardado?: number|string, mensagem?: string }} Anexo
 */

const semInternet = () => typeof navigator !== 'undefined' && navigator.onLine === false;
let contador = 0;
const novaChave = () => `anexo-${(contador += 1)}`;

/** @param {{ empresaId: string|null, ativo: boolean }} p `ativo` = painel aberto */
export default function useAnexosDoAssistente({ empresaId, ativo }) {
  const [disponivel, setDisponivel] = useState(false);
  const [itens, setItens] = useState(/** @type {Anexo[]} */ ([]));
  const [aviso, setAviso] = useState('');
  const itensRef = useRef(itens);
  const empresaRef = useRef(empresaId);
  const naConversaRef = useRef(/** @type {{ ids: string[], ate: number }} */ ({ ids: [], ate: 0 }));

  const mudar = useCallback((/** @type {(atuais: Anexo[]) => Anexo[]} */ fn) => {
    itensRef.current = fn(itensRef.current);
    setItens(itensRef.current);
  }, []);
  const mudarUm = useCallback((/** @type {string} */ chave, /** @type {Partial<Anexo>} */ m) => mudar((l) => l.map((a) => (a.chave === chave ? { ...a, ...m } : a))), [mudar]);

  /** Sobe um arquivo; sem rede, deixa no aparelho. A pessoa pode ter tirado o arquivo ou trocado de fazenda no caminho. */
  const subir = useCallback(async (/** @type {Anexo} */ anexo, /** @type {string} */ empresa) => {
    const aindaAqui = () => empresaRef.current === empresa && itensRef.current.some((a) => a.chave === anexo.chave);
    const arquivo = /** @type {File|Blob} */ (anexo.arquivo);
    const deixarNoAparelho = async () => {
      const guardado = anexo.guardado ?? (await guardarNoAparelho(empresa, arquivo, anexo.nome));
      if (!aindaAqui()) { if (guardado !== null && empresaRef.current === empresa) await apagarDoAparelho(guardado); return; }
      if (guardado === null) mudarUm(anexo.chave, { situacao: 'erro', mensagem: t('settings.anexoNaoCoube', 'Sem internet, e o arquivo não coube neste aparelho.') });
      else mudarUm(anexo.chave, { situacao: 'guardado', guardado });
    };
    if (!aindaAqui()) return undefined;
    if (semInternet()) return deixarNoAparelho();
    mudarUm(anexo.chave, { situacao: 'enviando', mensagem: undefined });
    try {
      const r = await enviarArquivoDaConversa(empresa, arquivo, anexo.nome);
      if (!aindaAqui()) { if (!r.repetido) removerArquivoDaConversa(empresa, r.id); return undefined; }
      // O mesmo papel escolhido duas vezes é um documento só no servidor: na bandeja também.
      if (itensRef.current.some((a) => a.chave !== anexo.chave && a.id === r.id)) {
        mudar((l) => l.filter((a) => a.chave !== anexo.chave));
        if (anexo.guardado !== undefined) apagarDoAparelho(anexo.guardado);
        setAviso(t('settings.anexoRepetido', 'Este arquivo já está anexado.'));
      } else mudarUm(anexo.chave, { situacao: 'pronto', id: r.id, repetido: r.repetido });
    } catch (erro) {
      if (foiFaltaDeRede(erro)) return deixarNoAparelho();
      if (aindaAqui()) mudarUm(anexo.chave, { situacao: 'erro', mensagem: getApiErrorMessage(erro, t('settings.anexoNaoFoi', 'Não consegui enviar este arquivo.')) });
    }
    return undefined;
  }, [mudar, mudarUm]);

  // Outra fazenda: outra conversa e outros papéis. O que estava guardado no aparelho fica lá, na fazenda dele.
  useEffect(() => {
    empresaRef.current = empresaId;
    naConversaRef.current = { ids: [], ate: 0 };
    mudar(() => []);
    setAviso('');
    setDisponivel(false);
    if (!empresaId) return undefined;
    let vivo = true;
    podeAnexar().then((sim) => { if (vivo && sim) setDisponivel(true); });
    return () => { vivo = false; };
  }, [empresaId, mudar]);

  // Ao abrir a conversa e quando a internet volta: os guardados reaparecem e sobem. A leitura espera a pessoa mandar.
  useEffect(() => {
    if (!ativo || !disponivel || !empresaId) return undefined;
    let vivo = true;
    const retomar = async () => {
      const guardados = await guardadosNoAparelho(empresaId);
      if (!vivo || empresaRef.current !== empresaId) return;
      const novos = guardados.filter((g) => !itensRef.current.some((a) => a.guardado === g.guardado)).map((g) => /** @type {Anexo} */ ({ chave: novaChave(), situacao: 'guardado', ...g }));
      if (novos.length) mudar((l) => [...l, ...novos].slice(0, MAX_ARQUIVOS));
      if (!semInternet()) for (const a of itensRef.current.filter((x) => x.situacao === 'guardado')) await subir(a, empresaId);
    };
    retomar();
    window.addEventListener('online', retomar);
    return () => { vivo = false; window.removeEventListener('online', retomar); };
  }, [ativo, disponivel, empresaId, mudar, subir]);

  /** @param {ArrayLike<File>|null|undefined} arquivos */
  const adicionar = async (arquivos) => {
    const empresa = empresaRef.current;
    const lista = Array.from(arquivos ?? []);
    if (!lista.length || !empresa) return;
    const cabem = lista.slice(0, Math.max(0, MAX_ARQUIVOS - itensRef.current.length));
    setAviso(cabem.length < lista.length ? t('settings.anexoTeto', 'São até {{max}} arquivos por documento.', { max: MAX_ARQUIVOS }) : '');
    const novos = cabem.map((arquivo) => ({ arquivo, anexo: /** @type {Anexo} */ ({ chave: novaChave(), nome: arquivo.name || t('settings.anexoFoto', 'foto.jpg'), forma: formaDoArquivo(arquivo) ?? 'pdf', situacao: 'enviando' }) }));
    mudar((l) => [...l, ...novos.map((n) => n.anexo)]);
    for (const { arquivo, anexo } of novos) {
      try {
        const pronto = await prepararArquivo(arquivo);
        const nome = /** @type {any} */ (pronto).name || anexo.nome;
        mudarUm(anexo.chave, { arquivo: pronto, nome });
        await subir({ ...anexo, arquivo: pronto, nome }, empresa);
      } catch (erro) {
        mudarUm(anexo.chave, { situacao: 'erro', mensagem: erro instanceof ArquivoRecusado ? erro.message : t('settings.anexoNaoAbre', 'Não consegui abrir este arquivo.') });
      }
    }
  };

  /** @param {string} chave */
  const remover = (chave) => {
    const a = itensRef.current.find((x) => x.chave === chave);
    mudar((l) => l.filter((x) => x.chave !== chave));
    setAviso('');
    if (a?.guardado !== undefined) apagarDoAparelho(a.guardado);
    // O que já estava no servidor antes pode ser a origem de um lançamento: só sai o que entrou agora.
    // Outro do mesmo tamanho ainda subindo pode ser o mesmo papel: o do servidor fica para ele.
    const outroSubindo = itensRef.current.some((x) => x.situacao === 'enviando' && x.arquivo?.size === a?.arquivo?.size);
    if (a?.id && !a.repetido && !outroSubindo && empresaRef.current) removerArquivoDaConversa(empresaRef.current, a.id);
  };

  /** O documento já lido que ainda acompanha a conversa. */
  const naConversa = () => (naConversaRef.current.ate > Date.now() ? naConversaRef.current.ids : []);

  /** Lê o que está anexado (a parte paga) e devolve os documentos da pergunta. @param {{ signal?: AbortSignal }} [opcoes] */
  const ler = async (opcoes) => {
    const agora = itensRef.current;
    const ids = agora.map((a) => String(a.id));
    await lerArquivosDaConversa(String(empresaRef.current), ids, opcoes);
    naConversaRef.current = { ids, ate: Date.now() + DOCUMENTO_NA_CONVERSA_MS };
    for (const a of agora) if (a.guardado !== undefined) apagarDoAparelho(a.guardado);
    mudar((l) => l.filter((a) => !agora.includes(a)));
    return ids;
  };

  /** Um lançamento foi gravado: o papel já cumpriu o que tinha a fazer. */
  const encerrarDocumento = () => { naConversaRef.current = { ids: [], ate: 0 }; };

  const comErro = itens.some((a) => a.situacao === 'erro');
  const esperando = itens.some((a) => a.situacao === 'guardado');
  const enviando = itens.some((a) => a.situacao === 'enviando');
  return { disponivel, itens, aviso, esperando, pronto: itens.length > 0 && !comErro && !esperando && !enviando, livre: itens.length === 0, adicionar, remover, ler, naConversa, encerrarDocumento };
}
