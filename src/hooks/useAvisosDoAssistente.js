/**
 * D-PROD-599 — Os avisos das automações no chat (o "sino").
 *
 * Lê `GET /avisos` da fazenda ao entrar, ao voltar para a aba e a cada 5 minutos com a aba visível. "Novo" é o
 * aviso mais recente que a última vez que a pessoa marcou como visto NESTE aparelho (guardado por fazenda no
 * armazenamento do navegador; nada vai ao servidor). Falha de rede ou falta de permissão: fica sem avisos, calado.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { listarAvisos } from '@/services/assistenteService';

export const INTERVALO_AVISOS_MS = 5 * 60 * 1000;
const chaveVisto = (empresaId) => `mak-ia:avisos-vistos:${empresaId}`;

const lerVisto = (empresaId) => {
  try {
    return window.localStorage?.getItem(chaveVisto(empresaId)) || '';
  } catch {
    return '';
  }
};

/**
 * Os avisos depois do instante visto. Pura.
 * @param {Array<{ createdAt: string }>} avisos @param {string} vistoAte ISO ou vazio
 */
export const avisosNovos = (avisos, vistoAte) => (vistoAte ? avisos.filter((a) => String(a.createdAt) > vistoAte) : avisos);

/**
 * @param {string|null} empresaId
 * @returns {{ avisos: Array<{ id: string, modulo: string, titulo: string, texto: string, createdAt: string }>, novos: Array<any>, marcarVistos: () => void, recarregar: () => void }}
 */
export default function useAvisosDoAssistente(empresaId) {
  const [avisos, setAvisos] = useState(/** @type {Array<any>} */ ([]));
  const [vistoAte, setVistoAte] = useState('');
  const empresaRef = useRef(empresaId);

  const recarregar = useCallback(() => {
    const empresa = empresaRef.current;
    if (!empresa) return;
    Promise.resolve()
      .then(() => listarAvisos(empresa))
      .then((r) => {
        if (empresaRef.current !== empresa) return;
        setAvisos(Array.isArray(r?.items) ? r.items.filter((a) => a && typeof a.titulo === 'string' && typeof a.createdAt === 'string') : []);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    empresaRef.current = empresaId;
    setAvisos([]);
    setVistoAte(empresaId ? lerVisto(empresaId) : '');
    if (!empresaId) return undefined;
    recarregar();
    const visivel = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const intervalo = setInterval(() => {
      if (visivel()) recarregar();
    }, INTERVALO_AVISOS_MS);
    const aoVoltar = () => {
      if (visivel()) recarregar();
    };
    document.addEventListener?.('visibilitychange', aoVoltar);
    return () => {
      clearInterval(intervalo);
      document.removeEventListener?.('visibilitychange', aoVoltar);
    };
  }, [empresaId, recarregar]);

  const marcarVistos = useCallback(() => {
    const empresa = empresaRef.current;
    const ultimo = avisos.reduce((max, a) => (String(a.createdAt) > max ? String(a.createdAt) : max), vistoAte);
    if (!empresa || !ultimo) return;
    setVistoAte(ultimo);
    try {
      window.localStorage?.setItem(chaveVisto(empresa), ultimo);
    } catch {
      // Sem armazenamento: vale só nesta sessão.
    }
  }, [avisos, vistoAte]);

  return { avisos, novos: avisosNovos(avisos, vistoAte), marcarVistos, recarregar };
}
