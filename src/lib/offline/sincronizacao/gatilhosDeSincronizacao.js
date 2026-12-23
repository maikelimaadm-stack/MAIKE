/**
 * Quando a fila vai ao servidor (D-PROD-295).
 *
 * Sem a pessoa apertar nada:
 *   - assim que a internet volta;
 *   - quando o app abre ou volta da segunda tela (retomar no celular, aba
 *     visível no navegador);
 *   - a cada minuto, enquanto houver algo esperando;
 *   - logo depois de um registro entrar na fila.
 * E pelo botão "Enviar agora" da janela "Sincronização".
 *
 * Cada passada envia a fila do motor e, em seguida, a fila antiga de entidades
 * (`syncOfflineEntityQueue`), que até aqui guardava e nunca era disparada.
 * As duas nunca rodam duas passadas ao mesmo tempo.
 */

import { App } from '@capacitor/app';
import { isAppNativo } from '@/config/runtimeConfig';
import {
  syncOfflineEntityQueue,
  contarPendenciasDaFilaDeEntidades,
  idsComCriacaoPendenteNaFilaDeEntidades,
  temEntidadeSemPortaNaFila,
} from '@/lib/offline/offlineEntityRuntime';
import { naVezDaSincronia } from './vezDaSincronia.js';
import {
  sincronizar,
  contagemDaFila,
  definirEsperaDeFora,
  EVENTO_FILA_DE_ENVIO,
  temTipoSemRegistroNaFila,
  liberarEsperaDeRede,
  aliviarAnexosAntigos,
} from './motorDeSincronizacao.js';
import { queryClientInstance } from '@/lib/query-client';
import { ehConsultaDeEstoque } from '@/lib/consultasDeEstoque';
import { EVENTO_SERVIDOR_DE_VOLTA } from '@/lib/app/servidorDeVolta';

// D-PROD-308: registro do motor que cita um cadastro criado no aparelho (cocho, lote) ainda
// na fila antiga espera essa criação chegar ao servidor — senão iria antes e seria recusado.
definirEsperaDeFora(async (valores) => {
  const pendentes = await idsComCriacaoPendenteNaFilaDeEntidades();
  if (pendentes.size === 0) return false;
  for (const v of valores) if (pendentes.has(v)) return true;
  return false;
});

const INTERVALO_MS = 60_000;

/**
 * D-PROD-319: trabalhos que rodam no fim de cada passada com internet (ex.: enviar as tarefas que ficaram no
 * armazenamento antigo do aparelho). Registrados por quem os conhece; nunca derrubam a passada.
 * @type {Set<() => Promise<unknown>>}
 */
const PASSADAS_EXTRAS = new Set();
/** @param {() => Promise<unknown>} fn */
export const registrarPassadaExtra = (fn) => {
  PASSADAS_EXTRAS.add(fn);
};

/**
 * D-PROD-387: o que mais espera a internet fora das filas (ex.: as fotos de tarefa guardadas no celular). Sem isso, a
 * foto que sobrou sozinha só subia ao abrir o app de novo. Nunca derruba a conta.
 * @type {Set<() => Promise<boolean>>}
 */
const ESPERAS_EXTRAS = new Set();
/** @param {() => Promise<boolean>} fn */
export const registrarEsperaExtra = (fn) => {
  ESPERAS_EXTRAS.add(fn);
};

let iniciado = false;
/** @type {Promise<void>|null} */
let emCurso = null;

/**
 * D-PROD-335 — quem sabe enviar cada registro precisa estar carregado ANTES da passada. Os tipos de envio do
 * cocho (lançamento, cancelamento) e do depósito (transferência e cancelamento) e as portas de cadastros como
 * Marca, Unidade, Categoria e Tipo de atividade só se registram quando o módulo deles carrega (as telas carregam
 * sob demanda, D-PROD-304). Depois de o Android fechar o app, nada disso estava carregado: a passada deixava os
 * lançamentos do cocho parados (e os cadastros travavam a fila antiga) até alguém abrir a tela de um lote.
 * Só carrega quando a fila tem algo que ninguém sabe enviar (o app continua leve na abertura).
 */
const carregarQuemEnvia = () =>
  Promise.all([
    import('@/services/suplementacaoService'),
    import('@/services/suplementacaoEstoqueService'),
    import('@/services/suplementacaoCancelamentoService'),
    // D-PROD-429: os manejos do rebanho guardados sem internet.
    import('@/services/manejoRebanhoService'),
    import('@/apis/offline').then((m) => m.carregarTodasAsPortas()),
  ]).then(() => undefined);

export const prepararTiposDeEnvio = async () => {
  try {
    const [faltaTipo, faltaPorta] = await Promise.all([temTipoSemRegistroNaFila(), temEntidadeSemPortaNaFila()]);
    if (faltaTipo || faltaPorta) await carregarQuemEnvia();
  } catch {
    // sem carregar, o item fica na fila (como antes) e a próxima passada tenta de novo
  }
};

const estaOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

/**
 * Uma passada pelas duas filas. Pedidos durante a passada recebem a mesma.
 * Nunca lança: falha de envio fica registrada no próprio item.
 */
/**
 * @param {{ jaEmVoltaDaRede?: boolean }} [opcoes] `jaEmVoltaDaRede`: a internet voltou, o app voltou à tela ou a pessoa
 *   pediu "Enviar agora" — o que esperava por falta de rede tenta já (D-PROD-337).
 */
export const sincronizarTudo = (opcoes = {}) => {
  if (opcoes.jaEmVoltaDaRede) void liberarEsperaDeRede().catch(() => 0);
  if (!emCurso) {
    // D-PROD-307: na vez — nunca junto com uma baixa de dados (`vezDaSincronia`).
    emCurso = naVezDaSincronia(async () => {
      if (!estaOnline()) return;
      if (opcoes.jaEmVoltaDaRede) await liberarEsperaDeRede().catch(() => 0);
      await prepararTiposDeEnvio();
      let segurados = 0;
      try {
        segurados = (await sincronizar())?.seguradosPorFora ?? 0;
      } catch {
        // o item guarda o motivo; a próxima passada tenta de novo
      }
      try {
        const antes = await contarPendenciasDaFilaDeEntidades();
        if (antes > 0) {
          await syncOfflineEntityQueue();
          // D-PROD-337: cadastros (tarefas, pontos, áreas…) feitos sem internet chegaram ao servidor: o mapa relê e
          // tira a marca "aguardando envio" (antes ela ficava até a pessoa atualizar o mapa).
          if ((await contarPendenciasDaFilaDeEntidades()) < antes && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('atualizar-mapa'));
          }
        }
      } catch {
        // idem
      }
      // D-PROD-308: algo do motor esperava uma criação da fila antiga (a leitura de um cocho
      // criado sem internet): com a criação enviada, ele sai nesta mesma sincronização.
      if (segurados > 0) {
        try {
          await sincronizar();
        } catch {
          // idem
        }
      }
      for (const extra of PASSADAS_EXTRAS) {
        try {
          await extra();
        } catch {
          // idem
        }
      }
    }).finally(() => {
      emCurso = null;
    });
  }
  return emCurso;
};

/**
 * Há algo esperando a internet? Só conta (sem ler payload nem foto): roda de minuto em minuto.
 * D-PROD-477: o "Atualizar agora" do site também pergunta, para enviar antes de recarregar.
 */
export const temAlgoEsperando = async () => {
  try {
    const r = await contagemDaFila();
    if (r.aguardando > 0 || (await contarPendenciasDaFilaDeEntidades()) > 0) return true;
    for (const espera of ESPERAS_EXTRAS) {
      if (await espera().catch(() => false)) return true;
    }
    return false;
  } catch {
    return false;
  }
};

/** Liga os disparos automáticos (uma vez por carga do app). */
export const iniciarSincronizacaoAutomatica = () => {
  if (iniciado || typeof window === 'undefined') return;
  iniciado = true;

  // Registro que chegou ao servidor: as telas releem o que o tipo declarou em
  // `atualiza` (o mapa escuta "atualizar-mapa").
  window.addEventListener(EVENTO_FILA_DE_ENVIO, (evento) => {
    const atualizar = /** @type {any} */ (evento)?.detail?.atualizar;
    if (Array.isArray(atualizar) && atualizar.length) {
      window.dispatchEvent(new CustomEvent('atualizar-mapa', { detail: { cacheKeys: atualizar } }));
      // Mexeu no estoque: além do mapa, as telas do Estoque, Produtos e os seletores releem (a mesma lista do salvar com internet).
      if (atualizar.includes('estoqueLotes')) void queryClientInstance.invalidateQueries({ predicate: (q) => ehConsultaDeEstoque(q.queryKey) });
    }
    // D-PROD-691: as listas das telas (bebedouros, máquinas, atividades) releem o que o tipo declarou em `consultas`.
    const consultas = /** @type {any} */ (evento)?.detail?.consultas;
    if (Array.isArray(consultas)) consultas.forEach((raiz) => void queryClientInstance.invalidateQueries({ queryKey: [raiz] }));
  });
  window.addEventListener('online', () => {
    setTimeout(() => void sincronizarTudo({ jaEmVoltaDaRede: true }), 1000);
  });
  // D-PROD-426: o servidor voltou sem o aviso `online` (a abertura não conseguiu falar com ele): o mesmo da volta da rede.
  window.addEventListener(EVENTO_SERVIDOR_DE_VOLTA, () => {
    setTimeout(() => void sincronizarTudo({ jaEmVoltaDaRede: true }), 500);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void sincronizarTudo({ jaEmVoltaDaRede: true });
  });
  if (isAppNativo()) {
    App.addListener('resume', () => {
      void sincronizarTudo({ jaEmVoltaDaRede: true });
    }).catch(() => {});
    // D-PROD-346: ao sair do app (botão de início, outra tela), o que espera envio tenta já, enquanto o Android ainda
    // deixa o app rodar. Antes só tentava ao voltar.
    App.addListener('pause', async () => {
      if (estaOnline() && (await temAlgoEsperando())) void sincronizarTudo({ jaEmVoltaDaRede: true });
    }).catch(() => {});
  }
  setInterval(async () => {
    if (estaOnline() && (await temAlgoEsperando())) void sincronizarTudo();
  }, INTERVALO_MS);

  // Abriu o app: o que esperava por falta de rede tenta já (D-PROD-337).
  setTimeout(() => void sincronizarTudo({ jaEmVoltaDaRede: true }), 3000);
  // Etapa 1c do SQLite: os itens antigos da fila com foto e áudio em `data:` ficam leves, uma vez por abertura, com ou
  // sem internet (quem sabe aliviar cada tipo é carregado antes, como na passada).
  setTimeout(() => void prepararTiposDeEnvio().then(aliviarAnexosAntigos), 4000);
};
