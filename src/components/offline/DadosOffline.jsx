import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, AlertTriangle, WifiOff, CloudDownload, CloudUpload } from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Dialog, DialogContent as DialogContentUi } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import MobileSheet, { useCelular } from '@/components/common/MobileSheet';
import { useAuth } from '@/lib/AuthContext';
import { useEmpresaSelecionadaId } from '@/hooks/useEmpresaSelecionadaId';
import { isAppNativo } from '@/config/runtimeConfig';
import { useBootSplash } from '@/lib/bootSplashContext';
import { dadosNoFormatoAtual, estaSemInternet, situacaoDaBaixa, ultimaBaixaDosDados, ultimaSincronizacaoLeve } from '@/services/dadosOfflineService';
import { sincronizarNosDoisSentidos, deveSincronizarSozinho } from '@/services/sincronizacaoCompletaService';
import { ligarEnvioDaSessao } from '@/services/sincronizacaoService';
import { ligarAvisoDeEnvio } from '@/lib/app/avisoDeEnvio';
import { desligarAvisosDeTarefa, ligarAvisosDeTarefa } from '@/lib/app/avisoDeTarefas';
import FilaDeEnvio from '@/components/offline/FilaDeEnvio';
import { useFilaDeEnvio } from '@/hooks/useFilaDeEnvio';
import { sincronizandoAgora, useProgressoDaSincronia } from '@/components/offline/SincroniaNoTopo';
import '@/styles/mk-sincronia.css';
import { dataHoraNaTela } from '@/lib/regional/formato';
import { t } from '@/lib/i18n';

/** @type {React.ComponentType<any>} */ const DialogContent = DialogContentUi;

/** Abre a janela "Sincronização" de qualquer lugar (menu do usuário, ícone do topo). */
export const EVENTO_ABRIR_DADOS_OFFLINE = 'maike:abrir-dados-offline';
export const abrirDadosOffline = () => {
  try {
    window.dispatchEvent(new Event(EVENTO_ABRIR_DADOS_OFFLINE));
  } catch {
    // sem window: nada a abrir
  }
};


const formatarQuando = (ms) =>
  ms
    ? dataHoraNaTela(new Date(ms), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : null;

/**
 * D-PROD-380 — "há quanto tempo" da última sincronização: "agora mesmo", "há 5 min",
 * "há 3 h"; passou de um dia, a data.
 * @param {number|null} ms @param {number} [agora]
 */
export const haQuantoTempo = (ms, agora = Date.now()) => {
  if (!ms) return null;
  const minutos = Math.floor(Math.max(0, agora - ms) / 60000);
  if (minutos < 1) return t("sync.agoraMesmo", "agora mesmo");
  if (minutos < 60) return t("sync.haMin", "há {{minutos}} min", { minutos });
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return t("sync.haH", "há {{horas}} h", { horas });
  return t("sync.em", "em {{quando}}", { quando: formatarQuando(ms) });
};

/**
 * D-PROD-294 — "Baixar dados para usar sem internet".
 *
 * - A primeira baixa no app é feita pela tela de preparo (`PreparoDoApp`),
 *   antes de o sistema abrir.
 * - Depois, com internet, sincroniza sozinho por baixo a cada 6 h.
 * - D-PROD-301: virou a janela "Sincronização" (menu do usuário e ícone do
 *   topo): internet, o que espera envio, como veio cada parte da última baixa
 *   e "Sincronizar agora" (envia e baixa).
 * - D-PROD-526 (modelo C3 aprovado pelo proprietário): no celular é a folha da página com "Concluído"; no computador,
 *   a janela. Em cima, o cartão do estado com o anel da porcentagem e os três números (Para enviar · Última ·
 *   Atenção); embaixo, a fila em dois grupos (`FilaDeEnvio`). Sem botão no pé e sem as etapas do que vem do servidor:
 *   o andamento aparece no topo do app (`SincroniaNoTopo`).
 * - D-PROD-568: "Sincronizar agora" é um botão à vista, logo abaixo do cartão (antes só tocando no cartão).
 *   A janela fecha a qualquer momento; a sincronização continua por baixo.
 */
export default function DadosOffline() {
  const { isAuthenticated, clienteId, user } = useAuth();
  const empresaId = useEmpresaSelecionadaId();
  // Só pergunta depois que a tela de abertura sai (senão a janela fica por baixo dela).
  const { layoutBootReady } = useBootSplash();
  const [aberto, setAberto] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [progresso, setProgresso] = useState(/** @type {null | {titulo: string, feitas: number, total: number}} */ (null));
  const [resultado, setResultado] = useState(/** @type {null | {ok: boolean, falhas: number, em: number|null}} */ (null));
  const [ultima, setUltima] = useState(/** @type {number|null} */ (null));
  const [ultimaLeve, setUltimaLeve] = useState(/** @type {number|null} */ (null));
  const [partes, setPartes] = useState(/** @type {ReturnType<typeof situacaoDaBaixa>} */ (null));
  const [semInternet, setSemInternet] = useState(estaSemInternet);
  const emSegundoPlano = useRef(false);

  useEffect(() => {
    setUltima(isAuthenticated ? ultimaBaixaDosDados() : null);
    setUltimaLeve(isAuthenticated ? ultimaSincronizacaoLeve() : null);
    setPartes(isAuthenticated ? situacaoDaBaixa() : null);
  }, [isAuthenticated, clienteId]);

  useEffect(() => {
    const atualizar = () => setSemInternet(estaSemInternet());
    window.addEventListener('online', atualizar);
    window.addEventListener('offline', atualizar);
    return () => {
      window.removeEventListener('online', atualizar);
      window.removeEventListener('offline', atualizar);
    };
  }, []);

  // D-PROD-295: a fila de envio é desta conta nesta fazenda; sem sessão, nada vai ao servidor.
  const usuarioId = user?.id ? String(user.id) : null;
  useEffect(() => {
    ligarEnvioDaSessao(isAuthenticated && clienteId ? { clienteId, usuarioId } : null);
    // D-PROD-346: com o app fechado, o Android avisa o que ainda espera envio (APK 1.0.5 em diante).
    if (isAuthenticated && clienteId) ligarAvisoDeEnvio();
    // D-PROD-436: aviso de tarefa nova no celular (teste); sem sessão, desliga.
    if (isAuthenticated && clienteId) ligarAvisosDeTarefa();
    else void desligarAvisosDeTarefa();
    return () => ligarEnvioDaSessao(null);
  }, [isAuthenticated, clienteId, usuarioId]);

  // D-PROD-307: a baixa é uma só por vez no serviço (quem pede durante uma recebe a mesma e
  // acompanha o progresso). Aqui só a automática não se repete; a da pessoa sempre mostra.
  const baixar = useCallback(
    async (/** @type {{ silencioso?: boolean, modo?: 'tudo'|'leve' }} */ { silencioso = false, modo = 'tudo' } = {}) => {
      if (silencioso && emSegundoPlano.current) return;
      if (!silencioso) {
        setBaixando(true);
        setResultado(null);
      } else {
        emSegundoPlano.current = true;
      }
      try {
        // D-PROD-329: envia e baixa. D-PROD-380: o cartão do meio da tela só quando a pessoa pediu; a automática é
        // por baixo (a leve, só o que mudou; ou a completa, se faz muito tempo).
        const r = await sincronizarNosDoisSentidos({
          empresaId,
          modo,
          mostrar: !silencioso,
          aoAvancar: silencioso ? undefined : (p) => setProgresso({ titulo: p.titulo, feitas: p.feitas, total: p.total }),
        });
        if (r.em) {
          if (modo === 'leve') setUltimaLeve(r.em);
          else setUltima(r.em);
        }
        setPartes(situacaoDaBaixa());
        if (!silencioso) setResultado(r);
      } finally {
        if (!silencioso) {
          setBaixando(false);
          setProgresso(null);
        }
        emSegundoPlano.current = false;
      }
    },
    [empresaId]
  );
  // A automática (efeito abaixo) usa sempre a versão atual (fazenda trocada, etc.).
  const baixarRef = useRef(baixar);
  baixarRef.current = baixar;

  // D-PROD-301: "Sincronizar agora" = envia o que está no celular e baixa tudo de novo.
  // A baixa já envia antes o que está no aparelho (e mostra "Sincronizando…" desde o toque).
  const sincronizarAgora = useCallback(async () => {
    await baixar();
  }, [baixar]);

  // Abrir pelo menu.
  useEffect(() => {
    const abrir = () => {
      setResultado(null);
      setAberto(true);
    };
    window.addEventListener(EVENTO_ABRIR_DADOS_OFFLINE, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR_DADOS_OFFLINE, abrir);
  }, []);

  // Sincronização automática (D-PROD-294, D-PROD-329; D-PROD-380), já preparado e com internet,
  // SEMPRE por baixo, sem o cartão do meio da tela:
  //  - ao abrir, voltar ao app ou voltar a internet: a LEVE (envia + só o que mudou), se a última tem mais de 2 min;
  //  - com o app aberto: a leve a cada 15 min;
  //  - a COMPLETA (mapa, cadastros, telas) só quando a última completa passou de 12 h ou o formato mudou.
  // A PRIMEIRA baixa é da tela de preparo (`PreparoDoApp`), antes de o sistema abrir.
  useEffect(() => {
    if (!isAuthenticated || !clienteId || !layoutBootReady || !isAppNativo()) return undefined;
    const talvezSincronizar = (/** @type {'voltou'|'abriu'|'relogio'} */ motivo) => {
      const situacao = {
        ultima: ultimaBaixaDosDados(),
        ultimaLeve: ultimaSincronizacaoLeve(),
        agora: Date.now(),
        formatoAtual: dadosNoFormatoAtual(),
        semInternet: estaSemInternet(),
      };
      const modo = deveSincronizarSozinho(motivo, situacao);
      if (modo) baixarRef.current({ silencioso: true, modo });
    };
    const aoVoltar = () => talvezSincronizar('voltou');
    const aoMostrar = () => {
      if (document.visibilityState === 'visible') talvezSincronizar('abriu');
    };
    talvezSincronizar('abriu');
    const intervalo = window.setInterval(() => talvezSincronizar('relogio'), 15 * 60 * 1000);
    window.addEventListener('online', aoVoltar);
    document.addEventListener('visibilitychange', aoMostrar);
    return () => {
      window.clearInterval(intervalo);
      window.removeEventListener('online', aoVoltar);
      document.removeEventListener('visibilitychange', aoMostrar);
    };
  }, [isAuthenticated, clienteId, layoutBootReady]);

  if (!isAuthenticated) return null;

  return (
    <JanelaDaSincronizacao aberto={aberto} aoFechar={() => setAberto(false)}>
      <PainelDaSincronizacao
        baixando={baixando}
        progresso={progresso}
        resultado={resultado}
        ultima={ultima}
        ultimaLeve={ultimaLeve}
        partes={partes}
        semInternet={semInternet}
        aoSincronizar={() => {
          void sincronizarAgora();
        }}
      />
    </JanelaDaSincronizacao>
  );
}

/**
 * No celular, a folha da página com "Concluído" (D-PROD-521); no computador, a janela.
 * @param {{ aberto: boolean, aoFechar: () => void, children: React.ReactNode }} props
 */
function JanelaDaSincronizacao({ aberto, aoFechar, children }) {
  const celular = useCelular();
  if (celular) {
    return (
      <MobileSheet open={aberto} onClose={aoFechar} label={t("common.sincronizacao", "Sincronização")} title={t("common.sincronizacao", "Sincronização")} concluir>
        {children}
      </MobileSheet>
    );
  }
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="max-w-sm">
        <DialogPrimitive.Title className="text-lg font-semibold leading-none tracking-tight">{t("common.sincronizacao", "Sincronização")}</DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">{t("sync.oQueEsperaEnvioEASituacao", "O que espera envio e a situação dos dados no celular.")}</DialogPrimitive.Description>
        {children}
      </DialogContent>
    </Dialog>
  );
}

const RAIO = 26;
const VOLTA = 2 * Math.PI * RAIO;

/**
 * O conteúdo da tela (D-PROD-526, modelo C3).
 * @param {{
 *   baixando: boolean,
 *   progresso: null | {titulo: string, feitas: number, total: number},
 *   resultado: null | {ok: boolean, falhas: number, em: number|null},
 *   ultima: number|null,
 *   ultimaLeve: number|null,
 *   partes: ReturnType<typeof situacaoDaBaixa>,
 *   semInternet: boolean,
 *   aoSincronizar: () => void,
 * }} props
 */
function PainelDaSincronizacao({ baixando, progresso, resultado, ultima, ultimaLeve, partes, semInternet, aoSincronizar }) {
  const fila = useFilaDeEnvio();
  const p = useProgressoDaSincronia();
  const sincronizando = baixando || sincronizandoAgora(p);
  const pctDaPessoa = progresso && progresso.total > 0 ? Math.round((progresso.feitas / progresso.total) * 100) : 0;
  const percentual = sincronizandoAgora(p) ? p.percentual : pctDaPessoa;
  const naoVieram = partes ? Object.values(partes).reduce((n, parte) => n + (parte?.falhas ?? 0), 0) : 0;
  const ultimaVez = ultima ? haQuantoTempo(Math.max(ultima, ultimaLeve ?? 0)) : null;

  /** @type {{ fase: string, centro: React.ReactNode, titulo: string, frase: string, arco: number }} */
  let estado;
  if (sincronizando) {
    estado = {
      fase: 'sincronizando',
      centro: `${percentual}%`,
      titulo: t("common.sincronizando", "Sincronizando"),
      frase: t("sync.enviandoOQueVoceFezEAtualizando", "Enviando o que você fez e atualizando os dados. Pode continuar usando o app."),
      arco: percentual,
    };
  } else if (semInternet) {
    estado = {
      fase: 'sem-internet',
      centro: <WifiOff size={22} aria-hidden />,
      titulo: t("common.semInternet", "Sem internet"),
      frase: t("sync.oQueVoceFizerFicaGuardadoNo", "O que você fizer fica guardado no celular e sobe sozinho quando o sinal voltar."),
      arco: 0,
    };
  } else if (!ultima) {
    estado = {
      fase: 'sem-dados',
      centro: <CloudDownload size={22} aria-hidden />,
      titulo: t("sync.dadosAindaNaoBaixados", "Dados ainda não baixados"),
      frase: t("sync.baixeOsDadosParaUsarSemInternet", "Baixe os dados para usar sem internet."),
      arco: 0,
    };
  } else if ((resultado && !resultado.ok) || naoVieram > 0) {
    estado = {
      fase: 'incompleto',
      centro: <AlertTriangle size={22} aria-hidden />,
      titulo: t("sync.parteDosDadosNaoVeio", "Parte dos dados não veio"),
      frase: t("sync.sincronizadoMasItemNsNaoVieram", "Sincronizado {{ultimaVez}}, mas {{naoVieram}} item(ns) não vieram.", { ultimaVez, naoVieram: naoVieram || resultado?.falhas || 1 }),
      arco: 100,
    };
  } else {
    const falta = fila.aguardando + fila.atencao;
    estado = {
      fase: 'pronto',
      centro: falta > 0 ? <CloudUpload size={22} aria-hidden /> : <Check size={24} aria-hidden />,
      titulo: falta > 0 ? t("sync.faltaEnviar", "Falta enviar") : t("sync.tudoEmDia", "Tudo em dia"),
      frase: t("sync.sincronizado", "Sincronizado {{ultimaVez}}.", { ultimaVez }),
      arco: falta > 0 ? 0 : 100,
    };
  }
  const podeSincronizar = !sincronizando && !semInternet;
  const rotuloDoBotao = sincronizando
    ? t("sync.sincronizando", "Sincronizando…")
    : estado.fase === 'sem-dados'
      ? t("sync.baixarDados", "Baixar dados")
      : estado.fase === 'incompleto'
        ? t("sync.tentarDeNovo", "Tentar de novo")
        : t("sync.sincronizarAgora", "Sincronizar agora");

  return (
    // A fila é deste aparelho: tentar de novo ou excluir daqui não depende da permissão da tela que está por baixo.
    <div className="mk-sinc" data-permissao-explicita="">
      <div className="mk-sinc__cartao">
        <div
          className="mk-sinc__estado"
          data-fase={estado.fase}
          aria-live="polite"
        >
          <span className="mk-sinc__anel">
            <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
              <circle className="mk-sinc__anel-trilho" cx="32" cy="32" r={RAIO} fill="none" strokeWidth="6" />
              <circle
                className="mk-sinc__anel-arco"
                cx="32"
                cy="32"
                r={RAIO}
                fill="none"
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={VOLTA}
                strokeDashoffset={VOLTA * (1 - estado.arco / 100)}
                transform="rotate(-90 32 32)"
              />
            </svg>
            <span className="mk-sinc__anel-centro" role={sincronizando ? 'progressbar' : undefined} aria-valuemin={sincronizando ? 0 : undefined} aria-valuemax={sincronizando ? 100 : undefined} aria-valuenow={sincronizando ? percentual : undefined}>
              {estado.centro}
            </span>
          </span>
          <span className="mk-sinc__textos">
            <span className="mk-sinc__titulo" data-testid="sincronizacao-conexao">{estado.titulo}</span>
            <span className="mk-sinc__frase">{estado.frase}</span>
          </span>
        </div>
        <div className="mk-sinc__totais">
          <span className="mk-sinc__total">
            <span className="mk-sinc__total-rotulo">{t("sync.paraEnviar", "Para enviar")}</span>
            <span className="mk-sinc__total-valor">{fila.aguardando}</span>
          </span>
          <span className="mk-sinc__total">
            <span className="mk-sinc__total-rotulo">{t("sync.ultima", "Última")}</span>
            <span className="mk-sinc__total-valor" data-testid="sincronizacao-ultima">{ultimaVez ?? '—'}</span>
          </span>
          <span className="mk-sinc__total">
            <span className="mk-sinc__total-rotulo">{t("common.atencao", "Atenção")}</span>
            <span className="mk-sinc__total-valor" data-aviso={fila.atencao > 0 ? '' : undefined}>{fila.atencao}</span>
          </span>
        </div>
      </div>

      <Button
        type="button"
        className="w-full min-h-[44px]"
        disabled={!podeSincronizar}
        onClick={aoSincronizar}
        data-testid="sincronizar-agora"
      >
        {rotuloDoBotao}
      </Button>

      {resultado && !sincronizando ? (
        <p className="mk-sinc__aviso" role="status" data-ok={resultado.ok ? '' : undefined} data-falhou={resultado.ok ? undefined : ''}>
          {resultado.ok ? t("sync.prontoSincronizado", "Pronto! Sincronizado.") : t("sync.sincronizadoMasParteSNaoVieramTente", "Sincronizado, mas {{falhas}} parte(s) não vieram. Tente de novo depois.", { falhas: resultado.falhas })}
        </p>
      ) : null}

      <FilaDeEnvio />
    </div>
  );
}
