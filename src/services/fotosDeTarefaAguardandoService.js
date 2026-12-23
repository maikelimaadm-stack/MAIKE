/**
 * D-PROD-324 (Tarefas, parte 3) — fotos de tarefa tiradas SEM internet: ficam guardadas no aparelho e sobem
 * sozinhas quando a internet volta.
 *
 * A tarefa (criação ou edição) vai pela fila de cadastros como sempre, sem as fotos novas. As fotos ficam no
 * IndexedDB (`pending_tarefa_images`, com `tarefa_offline_id = "tarefa:<id da tarefa>"`; o id é o do aparelho, D-PROD-319).
 * A cada passada da sincronização com internet (`registrarPassadaExtra`), para cada tarefa com fotos guardadas:
 *  1. espera a CRIAÇÃO da tarefa chegar ao servidor (ela ainda na fila → fica para a próxima passada);
 *  2. sobe cada foto uma vez (o endereço fica gravado na própria foto antes de seguir);
 *  3. junta os endereços às fotos que a tarefa já tem e grava a tarefa (pela porta de sempre: sem resposta, a
 *     edição entra na fila);
 *  4. só então apaga as fotos guardadas.
 * Uma tarefa que deu errado não impede as outras; o que falhou fica para a próxima passada.
 *
 * Cada foto guarda a conta dona (`cliente_id`), como as outras filas do aparelho: a foto de uma conta não aparece, não
 * sobe e não é excluída na outra que entra no mesmo celular. A foto de versão anterior, sem conta, fica RETIDA: aparece
 * em Sincronização como "precisa de atenção" e só a pessoa a libera ("Tentar de novo") ou exclui.
 *
 * Etapa 1b do SQLite (TESTE 42): contar, listar e conferir as fotos guardadas não lê os bytes delas (leitura "sem
 * arquivos": tipo e tamanho); os bytes só para mostrar a foto ou enviá-la. Regravar a foto (tentativas, erro, endereço
 * já enviado) não reescreve o arquivo.
 */

import { LIMITE_DAS_FOTOS_NA_TAREFA } from '@/lib/imagens/fotosDaTarefa';
import {
  deleteTarefaImageOffline,
  getAllPendingTarefaImagesSemArquivos,
  getTarefaImageOffline,
  getTarefaImagesOffline,
  getTarefaImagesOfflineSemArquivos,
  putTarefaImageOffline,
  saveTarefaImageOffline,
} from '@/components/offline/IndexedDBManager';
import { getOfflineTenant } from '@/lib/offline/offlineTenant';
import { registrarEsperaExtra, registrarPassadaExtra } from '@/lib/offline/sincronizacao/gatilhosDeSincronizacao';
import { classificarFalhaDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { idsComCriacaoPendenteNaFilaDeEntidades, idsComPendenciaNaFilaDeEntidades, listarItensDaFilaDeEntidades } from '@/lib/offline/offlineEntityRuntime';

/** D-PROD-387: as tarefas com exclusão esperando na fila. */
const idsComExclusaoNaFila = async () =>
  new Set(
    (await listarItensDaFilaDeEntidades())
      .filter((f) => f.entidade === 'LancamentoTarefa' && f.operacao === 'delete' && f.registroId)
      .map((f) => String(f.registroId))
  );
import { atualizarTarefa, enviarAnexo, registrarFotosQueSubiram } from '@/services/tarefasMapaService';
import { t } from '@/lib/i18n';

const PREFIXO = 'tarefa:';
const chaveDa = (/** @type {string} */ tarefaId) => `${PREFIXO}${tarefaId}`;

/** A foto é da conta desta sessão? (a sem conta, só depois de a pessoa liberar para esta conta) @param {any} f */
const daConta = (f) => {
  const conta = getOfflineTenant();
  if ('cliente_id' in f && (f.cliente_id ?? null) === conta) return true;
  return semConta(f) && Boolean(conta) && f.liberada_para === conta;
};
/** Guardada por uma versão anterior, sem dizer de qual conta é. @param {any} f */
const semConta = (f) => (f?.cliente_id ?? null) === null;
/** Esta conta pode ver e excluir: as dela e as sem conta (que esperam a pessoa decidir). @param {any} f */
const visivel = (f) => daConta(f) || semConta(f);

/** As fotos desta tarefa que esta conta pode ver, sem os bytes. @param {string} tarefaId */
const fotosDaTarefa = async (tarefaId) => (await getTarefaImagesOfflineSemArquivos(chaveDa(tarefaId))).filter(visivel);
/** As fotos de tarefa que esta conta pode ver, sem os bytes. */
const todasAsFotos = async () =>
  (await getAllPendingTarefaImagesSemArquivos()).filter((f) => String(f?.tarefa_offline_id ?? '').startsWith(PREFIXO) && visivel(f));

/** Evento que as telas escutam para reler a contagem de fotos guardadas. */
export const EVENTO_FOTOS_DE_TAREFA = 'maike:fotos-de-tarefa';
/** D-PROD-335: fotos de uma tarefa somadas no servidor; `detail.tarefas`: as tarefas como o servidor as devolveu. */
export const EVENTO_TAREFA_COM_FOTOS_ENVIADAS = 'maike:tarefa-com-fotos-enviadas';
const avisar = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENTO_FOTOS_DE_TAREFA));
};

/**
 * Guarda no aparelho as fotos novas de uma tarefa (sem internet).
 * @param {string} tarefaId @param {Array<{ name?: string, type?: string, arrayBuffer: () => Promise<ArrayBuffer> }>} arquivos
 */
export const guardarFotosDaTarefa = async (tarefaId, arquivos) => {
  if (!tarefaId || !Array.isArray(arquivos) || arquivos.length === 0) return 0;
  // D-PROD-338: nunca lança. A tarefa já foi gravada quando as fotos são guardadas: um erro aqui (armazenamento do
  // celular cheio, arquivo que não abre) fazia a tela mostrar "Erro ao salvar tarefa" com o formulário aberto, e
  // salvar de novo criava OUTRA tarefa. Devolve quantas couberam; quem chama avisa das que ficaram de fora.
  let guardadas = 0;
  for (const arquivo of arquivos) {
    try {
      await saveTarefaImageOffline(chaveDa(tarefaId), arquivo, getOfflineTenant());
      guardadas += 1;
    } catch {
      // a próxima pode caber (uma foto grande que não coube não impede uma pequena)
    }
  }
  if (guardadas > 0) avisar();
  return guardadas;
};

/** D-PROD-338: o aviso das fotos que não couberam no celular (a tarefa foi salva). @param {number} perdidas */
export const avisoDeFotosQueNaoCouberam = (perdidas) =>
  perdidas > 0
    ? t("activities.fotosNaoCouberamNoCelularENao", { one: "Uma foto não coube no celular e não foi guardada. A tarefa foi salva: libere espaço e adicione a foto de novo.", other: "{{count}} fotos não couberam no celular e não foi guardada. A tarefa foi salva: libere espaço e adicione a foto de novo." }, { count: perdidas })
    : null;

/**
 * As fotos guardadas da tarefa (para mostrar e abrir): `{ chave, nome, tipo, conteudo }`.
 * @param {string} tarefaId
 * @returns {Promise<Array<{ chave: number|string, nome: string, tipo: string, conteudo: ArrayBuffer }>>}
 */
export const listarFotosGuardadasDaTarefa = async (tarefaId) => {
  if (!tarefaId) return [];
  try {
    return (await getTarefaImagesOffline(chaveDa(tarefaId))).filter(visivel).map((f) => ({
      chave: f._imgId,
      nome: f.name || 'foto',
      tipo: f.type || 'image/jpeg',
      conteudo: f.buffer,
    }));
  } catch {
    return [];
  }
};

/**
 * D-PROD-330 — sobe as fotos novas na hora ou, sem rede, separa as que ficam guardadas no aparelho.
 *
 * O celular às vezes "acha" que tem internet (sinal fraco, Wi-Fi sem dados): `navigator.onLine` diz que sim e o
 * envio falha sem resposta. Antes a tarefa inteira dava erro; agora a foto que não subiu por falta de rede (e as que
 * vinham depois dela) fica guardada e sobe sozinha depois — a tarefa salva do mesmo jeito. Recusa do servidor (com
 * resposta) continua sendo erro.
 *
 * @param {Array<File|Blob>} arquivos
 * @returns {Promise<{ urls: string[], paraGuardar: Array<File|Blob> }>}
 */
export const enviarOuSepararFotos = async (arquivos) => {
  const lista = Array.isArray(arquivos) ? arquivos : [];
  if (!lista.length) return { urls: [], paraGuardar: [] };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { urls: [], paraGuardar: lista };
  /** @type {string[]} */
  const urls = [];
  for (let i = 0; i < lista.length; i += 1) {
    try {
      const { file_url } = await enviarAnexo({ file: lista[i] });
      urls.push(file_url);
    } catch (erro) {
      // D-PROD-387: sessão vencida também (a tarefa vai para a fila nesse caso): antes a tarefa inteira dava erro
      const falha = classificarFalhaDeEnvio(erro);
      if (falha === 'rede' || falha === 'sessao') return { urls, paraGuardar: lista.slice(i) };
      throw erro;
    }
  }
  return { urls, paraGuardar: [] };
};

/**
 * D-PROD-387 — a tarefa foi excluída: as fotos dela guardadas no celular saem junto (antes ficavam presas, tentando
 * subir para uma tarefa que não existe mais, até virar "precisa de atenção"). Nunca lança.
 * @param {string} tarefaId
 */
export const excluirFotosGuardadasDaTarefa = async (tarefaId) => {
  if (!tarefaId) return 0;
  let fotos = [];
  try {
    fotos = await fotosDaTarefa(tarefaId);
  } catch {
    return 0;
  }
  let saiu = 0;
  for (const f of fotos) {
    try {
      await deleteTarefaImageOffline(f._imgId);
      saiu += 1;
    } catch {
      // a próxima ainda pode sair
    }
  }
  if (saiu > 0) avisar();
  return saiu;
};

/** D-PROD-387: há fotos de tarefa guardadas no celular esperando a internet? (conta para disparar o envio) */
export const temFotosDeTarefaGuardadas = async () => {
  try {
    return (await todasAsFotos()).some(daConta);
  } catch {
    return false;
  }
};

/** Exclui do aparelho uma foto guardada (antes de ela subir). @param {number|string} chave */
export const excluirFotoGuardada = async (chave) => {
  const foto = (await getAllPendingTarefaImagesSemArquivos()).find((f) => f._imgId === chave);
  if (foto && !visivel(foto)) return;
  await deleteTarefaImageOffline(chave);
  avisar();
};

/** Quantas fotos da tarefa esperam a internet. @param {string} tarefaId */
export const fotosAguardandoDaTarefa = async (tarefaId) => {
  if (!tarefaId) return 0;
  try {
    return (await fotosDaTarefa(tarefaId)).length;
  } catch {
    return 0;
  }
};

/** A foto guardada como está AGORA no aparelho (a pessoa pode tê-la excluído). @param {string} tarefaId @param {any} foto */
const fotoAindaGuardada = async (tarefaId, foto) =>
  (await fotosDaTarefa(tarefaId)).find((f) => f._imgId === foto._imgId) ?? null;

/**
 * D-PROD-335 — sobe as fotos guardadas da tarefa e as SOMA no servidor às que ela tem (`fotos_adicionar`). Antes a
 * passada lia as fotos da tarefa na cópia do aparelho e mandava a lista inteira: cópia antiga (ou a tarefa fora da
 * cópia, como numa troca de fazenda) apagava do servidor as fotos que a tarefa já tinha.
 * Foto excluída pela pessoa enquanto a anterior subia não volta nem vai para a tarefa.
 * As fotos só saem do aparelho com a resposta do servidor.
 * @param {string} tarefaId @param {any[]} fotos @param {() => boolean} contaTrocou a sessão mudou de conta: para na hora
 */
const enviarDaTarefa = async (tarefaId, fotos, contaTrocou) => {
  /** @type {string[]} */
  const urls = [];
  /** @type {any[]} */
  const subiram = [];
  for (const foto of fotos) {
    const atual = await fotoAindaGuardada(tarefaId, foto);
    if (!atual) continue;
    if (typeof atual.url_enviada === 'string' && atual.url_enviada) {
      urls.push(atual.url_enviada);
      subiram.push(atual);
      continue;
    }
    // Só agora os bytes desta foto (a lista e a conferência vieram sem eles).
    const completa = await getTarefaImageOffline(atual._imgId);
    if (!completa) continue;
    if (contaTrocou()) return null;
    const arquivo = new File([completa.buffer], completa.name || 'foto', { type: completa.type || 'application/octet-stream' });
    const { file_url } = await enviarAnexo({ file: arquivo });
    // Excluída enquanto subia: não grava de volta (ela reapareceria) nem soma na tarefa.
    const depois = await fotoAindaGuardada(tarefaId, foto);
    if (!depois) continue;
    await putTarefaImageOffline({ ...depois, url_enviada: file_url });
    urls.push(file_url);
    subiram.push(depois);
  }
  if (!urls.length) return null;
  // D-PROD-357: as fotos sobem em partes que cabem no envio (o servidor aceita até 4 MB por tarefa enviada). Antes
  // iam todas num pedido só: muitas fotos tiradas sem internet passavam do limite, o servidor recusava e elas ficavam
  // em "precisa de atenção". Cada parte só sai do aparelho com a resposta dela.
  let atualizada = null;
  for (const parte of emPartesQueCabem(subiram, urls)) {
    if (contaTrocou()) return atualizada;
    const resposta = await atualizarTarefa(tarefaId, {
      fotos_adicionar: [...new Set(parte.urls)],
      historico_evento: 'Edição',
      historico_descricao: parte.urls.length === 1 ? "Foto tirada sem internet enviada." : `${parte.urls.length} fotos tiradas sem internet enviadas.`,
    });
    // A edição ficou na fila (sem resposta): as fotos continuam no aparelho e são somadas de novo depois (sem repetir).
    if (resposta?._isOffline) return atualizada;
    registrarFotosQueSubiram(tarefaId, parte.urls);
    for (const foto of parte.fotos) await deleteTarefaImageOffline(foto._imgId);
    atualizada = resposta ?? atualizada;
  }
  return atualizada;
};

/**
 * D-PROD-357 — divide as fotos em partes que cabem num envio (`LIMITE_DAS_FOTOS_NA_TAREFA`, com folga dentro dos 4 MB).
 * A foto maior que o limite vai sozinha (o servidor diz se aceita). A ordem se mantém.
 * @param {any[]} fotos @param {string[]} urls (mesma ordem)
 * @returns {Array<{ fotos: any[], urls: string[] }>}
 */
export const emPartesQueCabem = (fotos, urls) => {
  /** @type {Array<{ fotos: any[], urls: string[] }>} */
  const partes = [];
  let atual = { fotos: [], urls: [] };
  let tamanho = 0;
  urls.forEach((url, i) => {
    const t = String(url ?? '').length;
    if (atual.urls.length && tamanho + t > LIMITE_DAS_FOTOS_NA_TAREFA) {
      partes.push(atual);
      atual = { fotos: [], urls: [] };
      tamanho = 0;
    }
    atual.urls.push(url);
    if (fotos[i]) atual.fotos.push(fotos[i]);
    tamanho += t;
  });
  if (atual.urls.length) partes.push(atual);
  return partes;
};

/** D-PROD-328: depois de tantas falhas seguidas, a foto para de tentar sozinha e pede a pessoa (fila única). */
export const TENTATIVAS_DA_FOTO = 3;

/** @param {any} erro */
const mensagemDoErro = (erro) => String(erro?.message || erro || t("activities.naoFoiPossivelEnviarAFoto", "Não foi possível enviar a foto.")).slice(0, 300);

/**
 * D-PROD-328: guarda o erro nas fotos da tarefa (contando a tentativa). Relê do aparelho: uma foto pode ter subido
 * nesta mesma tentativa (`url_enviada`) e não pode perder isso. @param {string} tarefaId @param {any} erro
 */
const registrarFalha = async (tarefaId, erro) => {
  const em = new Date().toISOString();
  for (const guardada of await fotosDaTarefa(tarefaId).catch(() => [])) {
    if (!daConta(guardada)) continue;
    // A sem conta que o servidor recusou volta a ficar retida: pode ser de outra conta.
    const { liberada_para: _conta, ...foto } = guardada;
    await putTarefaImageOffline({ ...foto, tentativas: Number(foto.tentativas ?? 0) + 1, ultimo_erro: { mensagem: mensagemDoErro(erro), em } }).catch(() => undefined);
  }
  avisar();
};

/**
 * D-PROD-328 — as fotos de tarefa guardadas no aparelho, para a fila única da janela "Sincronização".
 * `situacao`: "esperando a tarefa" (a criação dela ainda está na fila), "aguardando" ou "atencao" (falhou
 * `TENTATIVAS_DA_FOTO` vezes: só volta com "Tentar de novo").
 * @returns {Promise<Array<{ chave: number|string, tarefaId: string, nome: string, tamanho: number, criado_em: string|null,
 *   semConta: boolean, situacao: 'esperando'|'aguardando'|'atencao', tentativas: number, motivo: string|null, ultimaTentativaEm: string|null }>>}
 */
export const listarFotosAguardandoEnvio = async () => {
  let todas = [];
  try {
    todas = await todasAsFotos();
  } catch {
    return [];
  }
  const criacoesNaFila = await idsComCriacaoPendenteNaFilaDeEntidades().catch(() => new Set());
  return todas.map((f) => {
    const tarefaId = String(f.tarefa_offline_id).slice(PREFIXO.length);
    const tentativas = Number(f.tentativas ?? 0);
    const retida = !daConta(f);
    return {
      chave: f._imgId,
      tarefaId,
      nome: f.name || 'foto',
      // Sem ler a foto: o tamanho vem do conteúdo guardado (ArrayBuffer, ou a referência ao arquivo no SQLite).
      tamanho: Number(f.buffer?.byteLength ?? 0),
      criado_em: f._offlineTimestamp ?? null,
      semConta: retida,
      situacao: retida || tentativas >= TENTATIVAS_DA_FOTO ? 'atencao' : criacoesNaFila.has(tarefaId) ? 'esperando' : 'aguardando',
      tentativas,
      motivo: retida
        ? t("sync.fotoAntigaSemContaDona", "Foto guardada por uma versão anterior do app, sem dizer de qual conta é. Se a tarefa é desta conta, toque em \"Tentar de novo\"; se não é, entre na conta dela ou exclua.")
        : (f.ultimo_erro?.mensagem ?? null),
      ultimaTentativaEm: f.ultimo_erro?.em ?? null,
    };
  });
};

/**
 * D-PROD-328 — "Tentar de novo" nas fotos de uma tarefa: zera as falhas e envia já. A foto sem conta fica liberada para
 * a conta desta sessão. @param {string} tarefaId
 */
export const tentarDeNovoFotosDaTarefa = async (tarefaId) => {
  for (const f of await fotosDaTarefa(tarefaId).catch(() => [])) {
    await putTarefaImageOffline({ ...f, tentativas: 0, ...(semConta(f) ? { liberada_para: getOfflineTenant() } : {}) });
  }
  avisar();
  return enviarFotosDeTarefasGuardadas();
};

/**
 * Sobe as fotos guardadas das tarefas que já estão no servidor.
 * @returns {Promise<{ enviadas: number, esperando: number, falharam: number }>}
 */
export const enviarFotosDeTarefasGuardadas = async () => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { enviadas: 0, esperando: 0, falharam: 0 };
  const conta = getOfflineTenant();
  const contaTrocou = () => getOfflineTenant() !== conta;
  let todas = [];
  try {
    todas = (await todasAsFotos()).filter(daConta);
  } catch {
    return { enviadas: 0, esperando: 0, falharam: 0 };
  }
  if (!todas.length) return { enviadas: 0, esperando: 0, falharam: 0 };
  /** @type {Map<string, any[]>} */
  const porTarefa = new Map();
  for (const f of todas) {
    const id = String(f.tarefa_offline_id).slice(PREFIXO.length);
    porTarefa.set(id, [...(porTarefa.get(id) ?? []), f]);
  }
  // D-PROD-335: a tarefa com criação OU edição na fila (inclusive recusada) espera: a soma das fotos não passa à
  // frente do que foi guardado antes, nem vai a uma tarefa que o servidor ainda não tem.
  const pendentesNaFila = await idsComPendenciaNaFilaDeEntidades('LancamentoTarefa').catch(() => new Set());
  // D-PROD-387: a tarefa com exclusão na fila não recebe fotos (ia somá-las a uma tarefa que está saindo)
  const excluindoNaFila = await idsComExclusaoNaFila().catch(() => new Set());
  let enviadas = 0;
  /** @type {any[]} */
  const atualizadas = [];
  let esperando = 0;
  let falharam = 0;
  for (const [tarefaId, fotos] of porTarefa) {
    // Saiu e outra conta entrou: o login de cada pedido é lido na hora; seguir mandaria a foto com o da outra.
    if (contaTrocou()) break;
    if (excluindoNaFila.has(tarefaId)) {
      await excluirFotosGuardadasDaTarefa(tarefaId);
      continue;
    }
    if (pendentesNaFila.has(tarefaId)) {
      esperando += 1;
      continue;
    }
    // D-PROD-328: a que já falhou várias vezes espera a pessoa ("Tentar de novo" na fila única).
    if (fotos.some((f) => Number(f.tentativas ?? 0) >= TENTATIVAS_DA_FOTO)) {
      falharam += 1;
      continue;
    }
    try {
      const atualizada = await enviarDaTarefa(tarefaId, fotos, contaTrocou);
      if (atualizada) {
        enviadas += 1;
        atualizadas.push(atualizada);
      }
    } catch (erro) {
      if (contaTrocou()) break;
      falharam += 1;
      // Sem internet (ou sessão vencida) não conta: só a falha com resposta do servidor conta tentativa.
      const falha = classificarFalhaDeEnvio(erro);
      if (falha !== 'rede' && falha !== 'sessao') await registrarFalha(tarefaId, erro);
    }
  }
  if (enviadas > 0) {
    avisar();
    if (typeof window !== 'undefined') {
      // D-PROD-335: a tela de detalhes aberta troca as fotos pela da tarefa atualizada (a foto não some da tela) e o
      // mapa relê as tarefas.
      window.dispatchEvent(new CustomEvent(EVENTO_TAREFA_COM_FOTOS_ENVIADAS, { detail: { tarefas: atualizadas } }));
      window.dispatchEvent(new CustomEvent('atualizar-mapa', { detail: { cacheKeys: ['tarefas'] } }));
    }
  }
  return { enviadas, esperando, falharam };
};

registrarPassadaExtra(enviarFotosDeTarefasGuardadas);
// D-PROD-387: as fotos guardadas sozinhas (sem nada na fila) também disparam a sincronização de minuto em minuto
registrarEsperaExtra(temFotosDeTarefaGuardadas);
