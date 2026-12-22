/**
 * D-PROD-759 — o WhatsApp do MAK IA em Minha conta: o número ligado, os avisos dele e o código para ligar.
 *
 * O código vive só aqui, enquanto a tela está aberta. Com um código na tela, a lista é relida a cada 5 segundos: assim que
 * a mensagem chega pelo WhatsApp, o número aparece ligado sem ninguém recarregar.
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { getApiErrorMessage } from '@/apis/_core/ApiError';
import { desligarNumeroDoWhatsapp, escolherAvisosDoWhatsapp, getWhatsappDaConta, pedirCodigoDoWhatsapp } from '@/services/whatsappDaContaService';
import { t } from '@/lib/i18n';

const CHAVE = ['conta-whatsapp'];

export default function useWhatsappDaConta() {
  const cliente = useQueryClient();
  const [codigo, setCodigo] = useState(/** @type {{ texto: string, venceEm: number }|null} */ (null));
  const [falta, setFalta] = useState(0);
  const [fazendo, setFazendo] = useState(/** @type {null|'codigo'|'desligar'|'avisos'} */ (null));
  const [erro, setErro] = useState(/** @type {string|null} */ (null));
  const [sucesso, setSucesso] = useState(/** @type {string|null} */ (null));
  const antesRef = useRef(/** @type {Set<string>} */ (new Set()));
  const vivo = Boolean(codigo) && falta > 0;
  const { data } = useQuery(/** @type {import('@tanstack/react-query').UseQueryOptions<Awaited<ReturnType<typeof getWhatsappDaConta>>>} */ ({
    queryKey: CHAVE,
    queryFn: () => getWhatsappDaConta(),
    staleTime: 0,
    refetchInterval: vivo ? 5000 : false,
  }));
  const vinculos = Array.isArray(data?.vinculos) ? data.vinculos : [];

  useEffect(() => {
    if (!codigo) return undefined;
    const contar = () => setFalta(Math.max(0, Math.ceil((codigo.venceEm - Date.now()) / 1000)));
    contar();
    const relogio = setInterval(contar, 1000);
    return () => clearInterval(relogio);
  }, [codigo]);

  // O número novo chegou: o código já foi usado e sai da tela.
  const ids = vinculos.map((v) => v.id).join();
  useEffect(() => {
    if (!codigo || !ids || ids.split(',').every((id) => antesRef.current.has(id))) return;
    setCodigo(null);
    setSucesso(t('settings.whatsappNumeroLigado', 'Número ligado. Pode conversar com o MAK IA pelo WhatsApp.'));
  }, [ids, codigo]);

  /** @param {'codigo'|'desligar'|'avisos'} qual @param {() => Promise<void>} acao @param {string} falhou */
  const fazer = async (qual, acao, falhou) => {
    if (fazendo) return false;
    setFazendo(qual);
    setErro(null);
    setSucesso(null);
    try {
      await acao();
      return true;
    } catch (e) {
      setErro(getApiErrorMessage(e, falhou));
      return false;
    } finally {
      setFazendo(null);
    }
  };
  const reler = () => cliente.invalidateQueries({ queryKey: CHAVE });

  return {
    /** O servidor respondeu (com erro ou sem rede a guia não aparece). */
    respondeu: Boolean(data),
    /** Um WhatsApp de verdade atende esta pessoa. No simulado o código não teria para onde ir. */
    disponivel: data?.ligado === true && data.simulado !== true,
    numeroDoCanal: data?.numero_do_canal ?? null,
    vinculos, codigo, falta, fazendo, erro, sucesso,
    pedirCodigo: () => fazer('codigo', async () => {
      antesRef.current = new Set(vinculos.map((v) => v.id));
      const r = await pedirCodigoDoWhatsapp();
      setFalta(r.vale_segundos);
      setCodigo({ texto: r.codigo, venceEm: Date.now() + r.vale_segundos * 1000 });
    }, t('settings.whatsappSemCodigo', 'Não consegui gerar o código agora. Tente de novo.')),
    desligar: (/** @type {string} */ id) => fazer('desligar', async () => {
      await desligarNumeroDoWhatsapp(id);
      await reler();
      setSucesso(t('settings.whatsappDesligado', 'Número desligado. Ele não conversa mais com o MAK IA.'));
    }, t('settings.whatsappNaoDesligou', 'Não consegui desligar agora. Tente de novo.')),
    escolherAvisos: (/** @type {string} */ id, /** @type {'nenhum'|'criticos'|'todos'} */ avisos) => fazer('avisos', async () => {
      await escolherAvisosDoWhatsapp(id, avisos);
      await reler();
    }, t('settings.whatsappAvisosNaoSalvos', 'Não consegui salvar a escolha dos avisos. Tente de novo.')),
    limpar: () => { setErro(null); setSucesso(null); setCodigo(null); },
  };
}
