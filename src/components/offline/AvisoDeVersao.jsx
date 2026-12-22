import React, { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import MaikeToastCard from '@/components/common/MaikeToastCard';
import { aplicarVersaoBaixada, EVENTO_APP_ATUALIZADO, EVENTO_VERSAO_BAIXADA, pegarAvisoDeAtualizacao, versaoBaixadaEsperando } from '@/lib/app/atualizacaoAutomatica';
import { EVENTO_VERSAO_NOVA_NO_SITE, versaoNovaDoSite } from '@/lib/app/versaoDoSite';
import { atualizarSiteAgora } from '@/lib/app/atualizarSiteAgora';
import { t } from '@/lib/i18n';

const ID_BAIXADA = 'maike-versao-baixada';
const ID_ATUALIZADO = 'maike-app-atualizado';
const ID_NOVA_NO_SITE = 'maike-versao-nova-no-site';
/** D-PROD-477: fechado no X, o aviso do site só volta depois deste tempo (e ao voltar para a janela). */
const LEMBRAR_DE_NOVO_MS = 30 * 60_000;

/** O mesmo cartão do sistema (o Toaster é `unstyled`), com id fixo para não empilhar. */
const mostrar = (id, tom, titulo, descricao, duracao, aoTocar = null) =>
  toast.custom(
    (t) => {
      const cartao = (
        <MaikeToastCard
          tone={tom}
          title={titulo}
          description={descricao}
          onClose={(evento) => {
            // D-PROD-477: fechar é só fechar (o X ficava dentro do cartão clicável e também atualizava).
            evento?.stopPropagation?.();
            toast.dismiss(t);
          }}
        />
      );
      if (!aoTocar) return cartao;
      return (
        <div
          role="button"
          tabIndex={0}
          data-testid="aviso-versao-atualizar"
          onClick={() => {
            toast.dismiss(t);
            aoTocar();
          }}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === 'Enter' || e.key === ' ') {
              toast.dismiss(t);
              aoTocar();
            }
          }}
        >
          {cartao}
        </div>
      );
    },
    { id, position: 'top-right', duration: duracao, unstyled: true, className: 'mg-toast-host' }
  );

/**
 * D-PROD-477 — o aviso do site: fica na tela até a pessoa decidir (não some sozinho e nunca recarrega sozinho).
 * "Atualizar agora" recarrega; o X deixa para depois.
 * @param {() => void} aoFechar
 */
const mostrarNoSite = (aoFechar) =>
  toast.custom(
    (tt) => (
      <MaikeToastCard
        tone="info"
        title={t("sync.saiuUmaVersaoNova", "Saiu uma versão nova")}
        description={t("sync.salveOQueEstiverFazendoEToque", "Salve o que estiver fazendo e toque em Atualizar agora.")}
        action={{
          label: t("sync.atualizarAgora", "Atualizar agora"),
          testId: 'aviso-versao-site-atualizar',
          onClick: () => {
            void atualizarSiteAgora();
          },
        }}
        onClose={() => {
          aoFechar();
          toast.dismiss(tt);
        }}
      />
    ),
    { id: ID_NOVA_NO_SITE, position: 'top-right', duration: Infinity, unstyled: true, className: 'mg-toast-host', onDismiss: aoFechar }
  );

/**
 * A pessoa fica sabendo da atualização.
 *
 * No app Android/iOS (D-PROD-304):
 *  - versão nova baixada: "Versão nova pronta — toque para atualizar agora (ou ela
 *    entra na próxima vez que abrir o app)"; tocar troca na hora;
 *  - ao abrir com a versão nova: "App atualizado".
 * Um aviso por versão (o mesmo id não empilha).
 *
 * No site (D-PROD-477): "Saiu uma versão nova", com "Atualizar agora". Os avisos do app e o do site nunca
 * aparecem juntos: cada um vem do mecanismo do seu lado, e só um deles é ligado (`main.jsx`).
 */
export default function AvisoDeVersao() {
  const avisadas = useRef(new Set());
  const noSite = useRef({ aberto: false, fechadoEm: 0 });

  useEffect(() => {
    const baixada = (/** @type {any} */ e) => {
      const versao = e?.detail?.versao;
      if (!versao || avisadas.current.has(versao)) return;
      avisadas.current.add(versao);
      mostrar(
        ID_BAIXADA,
        'info',
        t("sync.versaoNovaDoAppPronta", "Versão nova do app pronta"),
        t("sync.toqueAquiParaAtualizarAgoraOuEla", "Toque aqui para atualizar agora. Ou ela entra sozinha na próxima vez que abrir o app."),
        15000,
        () => {
          void aplicarVersaoBaixada();
        }
      );
    };
    const atualizado = () => {
      pegarAvisoDeAtualizacao();
      mostrar(ID_ATUALIZADO, 'success', t("sync.appAtualizado", "App atualizado"), t("sync.voceJaEstaUsandoAVersaoNova", "Você já está usando a versão nova."), 8000);
    };
    const novaNoSite = () => {
      const estado = noSite.current;
      if (estado.aberto) return;
      if (estado.fechadoEm && Date.now() - estado.fechadoEm < LEMBRAR_DE_NOVO_MS) return;
      estado.aberto = true;
      mostrarNoSite(() => {
        if (!estado.aberto) return;
        estado.aberto = false;
        estado.fechadoEm = Date.now();
      });
    };
    window.addEventListener(EVENTO_VERSAO_BAIXADA, baixada);
    window.addEventListener(EVENTO_APP_ATUALIZADO, atualizado);
    window.addEventListener(EVENTO_VERSAO_NOVA_NO_SITE, novaNoSite);
    // O aviso pode ter chegado antes desta tela montar (abertura do app, login): mostra agora.
    if (pegarAvisoDeAtualizacao()) atualizado();
    const esperando = versaoBaixadaEsperando();
    if (esperando) baixada({ detail: esperando });
    if (versaoNovaDoSite()) novaNoSite();
    return () => {
      window.removeEventListener(EVENTO_VERSAO_BAIXADA, baixada);
      window.removeEventListener(EVENTO_APP_ATUALIZADO, atualizado);
      window.removeEventListener(EVENTO_VERSAO_NOVA_NO_SITE, novaNoSite);
    };
  }, []);

  return null;
}
