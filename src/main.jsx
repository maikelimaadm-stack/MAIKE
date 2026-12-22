import React from 'react'
import { ligarInteracoesAdaptativas } from '@/lib/designSystem/interacoesAdaptativas'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import '@/index.css'
import '@/styles/ios-nativo.css'
import { iniciarTema } from '@/lib/tema'
import { iniciarContratos } from '@/lib/preferencias/contratos'
import { iniciarIdioma } from '@/lib/i18n'
import '@/lib/installToastsDoSistema'
import '@/lib/installDeleteDialogInterceptor'
import { iniciarAtualizacaoAutomatica } from '@/lib/app/atualizacaoAutomatica'
import { iniciarConferenciaDeVersaoDoSite } from '@/lib/app/versaoDoSite'
import { ligarErrosDoApp } from '@/lib/app/errosDoApp'
import { pedirArmazenamentoPersistente } from '@/lib/offline/armazenamentoPersistente'
import { isAppNativo, isBuildDeProducao } from '@/config/runtimeConfig'
import { marcarTempoDeAbertura } from '@/lib/app/temposDeAbertura'
import { armazenamentoPronto } from '@/lib/armazenamento/armazenamentoPronto'
import { prenderTela } from '@/lib/app/telaPresa'
import { ligarAlturaDaTela } from '@/lib/app/alturaDaTela'
import { ligarVoltarAndroidDs } from '@/lib/designSystem/adaptadores'
import { App as AppNativo } from '@capacitor/app'
import { ligarComportamentoNativoIos } from '@/lib/nativo/comportamentoNativoIos'
import { enderecoEhDoMapa, precarregarMapaGeral } from '@/lib/app/precargaDoMapa'

// D-PROD-701: abriu direto no mapa: o código dele começa a vir junto com o resto, antes da sessão.
if (enderecoEhDoMapa(window.location.pathname)) void precarregarMapaGeral()

// D-PROD-690: o erro que aparece no aparelho chega ao registro do servidor (primeiro, para pegar o que vier depois).
ligarErrosDoApp()
// D-PROD-462: tema claro/escuro (o index.html já pôs o data-tema; aqui passa a seguir o aparelho).
iniciarTema()
// D-PROD-651: contratos de aparência no <html> (densidade, tamanho do texto, contraste, movimento, conexão).
iniciarContratos()
const desligarInteracoesDs = ligarInteracoesAdaptativas()

const desenhar = () => ReactDOM.createRoot(document.getElementById('root')).render(
  // <React.StrictMode>
  <App />
  // </React.StrictMode>,
)
// D-PROD-710: em português desenha na hora; em outro idioma espera o catálogo (no app ele já está no pacote), no
// máximo 3 s. Se passar disso, abre em português e troca quando o catálogo chegar.
const idiomaPronto = iniciarIdioma()
if (idiomaPronto) void Promise.race([idiomaPronto, new Promise((ok) => { setTimeout(ok, 3000) })]).finally(desenhar)
else desenhar()

// D-PROD-422: a raiz da página nunca fica rolada (o teclado ou um formulário empurrando a tela para cima tirava o
// cabeçalho do lugar e, no app, o mapa do Google sumia atrás da página).
prenderTela()
// D-PROD-422: a altura da tela medida pelo app (a unidade `dvh` do navegador vinha errada em alguns celulares).
ligarAlturaDaTela()

// D-PROD-294: app Android/iOS — avisa que este pacote abriu e confere versão nova.
iniciarAtualizacaoAutomatica()
// D-PROD-477: o site não tem pacote para baixar; ele confere se saiu versão nova publicada e avisa a pessoa.
if (!isAppNativo()) iniciarConferenciaDeVersaoDoSite()

// D-PROD-427: no app, o voltar do Android fecha o que está aberto e volta um passo; no Mapa Geral, manda o app para o fundo.
if (isAppNativo()) ligarVoltarAndroidDs({ App: AppNativo })

// iOS: seletor de data nativo e hápticos leves (fora do iOS não faz nada).
ligarComportamentoNativoIos()

// PWA (Microsoft Store/instalar pelo navegador): só no site. O service worker apenas mostra a página "sem internet"
// ao abrir sem conexão; não guarda o app (a versão nova do site vem da conferência acima). No app nativo não se registra.
if (!isAppNativo() && isBuildDeProducao() && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  });
}

// SQLite no app: o banco do aparelho começa a abrir já, junto com a tela (no site responde na hora, sem fazer nada).
// Assim o mapa não espera a abertura do banco quando pergunta o que está na fila.
marcarTempoDeAbertura('inicio')
void armazenamentoPronto().then(() => marcarTempoDeAbertura('banco'))

// No app, a letra dos nomes dos pastos e o código do mapa começam a carregar já, enquanto a sessão é conferida:
// quando a tela do mapa abre, não espera por eles.
if (isAppNativo()) {
  void import('@/lib/maplibre/nomesNoMapa.js').then((m) => m.esperarFonteDosNomes()).catch(() => {})
  void import('@/components/mapa/MapaGoogleNativo.jsx').catch(() => {})
}
// D-PROD-343: o que foi feito sem internet não é apagado pelo sistema quando o celular fica sem espaço.
void pedirArmazenamentoPersistente()

if (import.meta.hot) {
  import.meta.hot.dispose(desligarInteracoesDs)
  import.meta.hot.on('vite:beforeUpdate', () => {
    window.parent?.postMessage({ type: 'sandbox:beforeUpdate' }, '*');
  });
  import.meta.hot.on('vite:afterUpdate', () => {
    window.parent?.postMessage({ type: 'sandbox:afterUpdate' }, '*');
  });
}