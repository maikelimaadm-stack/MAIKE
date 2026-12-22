/**
 * D-PROD-647 — regras da troca de empresa (fazenda), sem React, para o `Layout` e os testes.
 *
 * O que a troca garante:
 * - registro aberto com alterações: pergunta antes (descartar o que não foi salvo é decisão da pessoa);
 * - registro aberto: fecha, para a tela não ficar mostrando um registro da fazenda anterior;
 * - leituras guardadas em memória com a empresa anterior na chave saem da memória (voltar para ela relê);
 * - registros na fila de envio NÃO mudam: cada um guarda a própria `empresa_id` desde a gravação
 *   (`offlineEntityRuntime.js`) e segue para a fazenda em que foi feito. A pessoa só é avisada de que existem.
 */

import { CHAVE_EMPRESA_SELECIONADA } from '@/lib/empresa/empresaSelecionada';
import { t } from '@/lib/i18n';

/**
 * @typedef {{ titulo: string, descricao: string, textoConfirmar: string, perigo: boolean }} PedidoDeTroca
 * @param {{ registroAberto: boolean, registroEmEdicao: boolean, naoEnviados: number }} p
 * @returns {{ confirmar: PedidoDeTroca|null, fecharRegistro: boolean, aviso: string|null }}
 */
export function planoDaTrocaDeEmpresa({ registroAberto, registroEmEdicao, naoEnviados }) {
  const pendentes = Number.isFinite(naoEnviados) && naoEnviados > 0 ? Math.trunc(naoEnviados) : 0;
  return {
    confirmar: registroEmEdicao
      ? {
          titulo: t("settings.trocarDeEmpresa", "Trocar de empresa?"),
          descricao: t("settings.oRegistroAbertoTemAlteracoesQueAinda", "O registro aberto tem alterações que ainda não foram salvas. Ao trocar de empresa, elas são descartadas."),
          textoConfirmar: t("settings.trocarEDescartar", "Trocar e descartar"),
          perigo: true,
        }
      : null,
    fecharRegistro: Boolean(registroAberto),
    aviso: pendentes
      ? t("settings.registrosAguardamEnvioESeguemParaA", { one: "1 registro aguarda envio e segue para a empresa em que foi feito.", other: "{{count}} registros aguardam envio e seguem para a empresa em que foram feitos." }, { count: pendentes })
      : null,
  };
}

/**
 * A chave da consulta cita a empresa? (em qualquer posição, também dentro de objeto de filtro)
 * @param {unknown} parte
 * @param {string} empresaId
 * @returns {boolean}
 */
const citaEmpresa = (parte, empresaId) => {
  if (parte == null) return false;
  if (typeof parte === 'string' || typeof parte === 'number') return String(parte) === empresaId;
  if (Array.isArray(parte)) return parte.some((p) => citaEmpresa(p, empresaId));
  if (typeof parte === 'object') return Object.values(parte).some((v) => citaEmpresa(v, empresaId));
  return false;
};

/**
 * Tira da memória as leituras paradas (sem tela usando) que têm a empresa anterior na chave. As que estão em uso
 * mudam de chave sozinhas com a empresa nova (`useEmpresaSelecionadaId`) e não são tocadas aqui.
 * @param {{ removeQueries: (filtro: { type: 'inactive', predicate: (q: { queryKey: readonly unknown[] }) => boolean }) => void } | null | undefined} queryClient
 * @param {string|null|undefined} empresaAnterior
 * @returns {void}
 */
export function esquecerLeiturasDaEmpresa(queryClient, empresaAnterior) {
  if (!queryClient || !empresaAnterior) return;
  const id = String(empresaAnterior);
  queryClient.removeQueries({ type: 'inactive', predicate: (q) => citaEmpresa(q.queryKey, id) });
}

/**
 * Evento `storage` de outra aba que trocou a empresa ativa: devolve o aviso, ou `null` se não for uma troca.
 * @param {{ key?: string|null, oldValue?: string|null, newValue?: string|null } | null | undefined} evento
 * @returns {string|null}
 */
export function avisoDeTrocaEmOutraAba(evento) {
  if (!evento || evento.key !== CHAVE_EMPRESA_SELECIONADA) return null;
  if (!evento.newValue || !evento.oldValue || evento.newValue === evento.oldValue) return null;
  return t("settings.aEmpresaFoiTrocadaEmOutraAba", "A empresa foi trocada em outra aba e esta aba passou a mostrar a mesma empresa.");
}
