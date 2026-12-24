/**
 * D-PROD-230 — Assistente: botão flutuante em TODAS as telas logadas.
 * D-PROD-596 — além de consultar, prepara lançamentos: o servidor devolve um cartão com o
 * que vai ser gravado (nomes, quantidades, saldo) e só grava quando a pessoa toca em
 * Confirmar. A IA nunca grava sozinha.
 * D-PROD-598 — fala: o microfone transcreve e envia; a resposta a uma pergunta falada é lida
 * em voz alta (o cartão continua pedindo o toque no Confirmar).
 *
 * D-PROD-601 — chat rápido e claro: a prévia mostra só o texto da etapa atual (não emenda o "vou consultar" com a
 * resposta), a rolagem é só da lista (não mexe na página por trás) e uma resposta que não chega em 75 s é encerrada
 * com aviso, em vez de deixar a tela esperando. Voz: segurar o microfone grava como áudio do WhatsApp (solta e
 * envia); o modo conversa ouve de novo sozinho depois de responder, dá para interromper falando, "tchau" encerra e
 * "confirma"/"cancela" respondem ao cartão que está esperando (o Confirmar continua valendo, agora também falado).
 *
 * Montado uma vez no Layout (o shell só existe com sessão: login e telas públicas não
 * têm o botão). A conversa fica no estado deste componente, que vive enquanto o Layout
 * vive: navegar entre telas não apaga; recarregar a página, sim. Nada vai para o banco.
 * Celular: painel de baixo (bottom sheet), acima da navegação inferior. Desktop: painel
 * lateral à direita.
 *
 * D-PROD-609 — visual do MAK IA: a esfera de barrinhas verdes (EsferaMakIA) é a cara do assistente no botão, no
 * cabeçalho, no "Pensando…" e na barra de conversa por voz, que virou a pílula do desenho aprovado (esfera,
 * "MAK IA · estado", a fala e o Encerrar redondo). Só visual: o comportamento não mudou.
 *
 * D-PROD-613 — conversa por voz dentro do sistema, como no desenho aprovado: no modo conversa o painel some
 * (sem cabeçalho, sem fundo e sem a lista inteira) e só flutuam sobre a tela aberta a última resposta, com os
 * cartões a confirmar, e a pílula. A tela de trás continua visível e tocável. Só visual.
 *
 * D-PROD-759 — o clipe: foto, PDF ou planilha vai junto com a mensagem. Só aparece para quem está no piloto de documentos.
 */
import React, { useContext, useEffect, useRef, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { Send, X, Loader2, Square, Filter, FilterX, Check, CircleAlert, Mic, VolumeX, Bell, AudioLines } from 'lucide-react';
import { perguntarAssistenteAoVivo, confirmarLancamento, cancelarLancamento, carregarConversa } from '@/services/assistenteService';
import { getApiErrorMessage } from '@/apis/_core/ApiError';
import { CHAVE_DAS_AUTOMACOES, CHAVE_DOS_RELATORIOS } from '@/domain/makStudio/chaves';
import TextoAssistente from '@/components/assistente/TextoAssistente';
import EsferaMakIA from '@/components/assistente/EsferaMakIA';
import useConversaAoVivo from '@/hooks/useConversaAoVivo';
import useVozDoAssistente, { ehIOS, palavrasDe } from '@/hooks/useVozDoAssistente';
import useAnexosDoAssistente from '@/hooks/useAnexosDoAssistente';
import { ArquivosDaFala, BandejaDeAnexos, BotaoDeAnexar } from '@/components/assistente/AnexosDoAssistente';
import useAvisosDoAssistente from '@/hooks/useAvisosDoAssistente';
import { avisarPainelDoChat, conversaDaTela, registrarPainelDoChat, valeDaTela } from '@/domain/assistente/conversaDaTela';
import { TELAS_COM_FILTRO, avisarFiltroDoAssistente, urlDoFiltro } from '@/domain/assistente/filtroTela';
import { CONSULTAS_DE_TELA } from '@/lib/tela/faixas';
import { ehConsultaDoStudio, noStudioValido, urlNoStudio } from '@/domain/assistente/noStudio';
import { dataHoraNaTela } from '@/lib/regional/formato';
import { t, tn } from '@/lib/i18n';

/** Quantas falas anteriores vão como contexto (o servidor aceita até 10). */
export const MAX_HISTORICO = 10;

/** Resposta que não chega neste prazo é encerrada com aviso (o servidor desiste em ~50 s). */
export const PRAZO_RESPOSTA_MS = 75000;
export const MENSAGEM_DEMOROU = 'Demorou demais para responder. Tente de novo.';

/** O que mostrar enquanto cada consulta roda (curto e sem termo técnico). */
const STATUS_FERRAMENTA = {
  get listar_pastos() { return t("settings.vendoOsPastos", "Vendo os pastos…"); },
  get medicoes_do_pasto() { return t("settings.vendoAsMedicoes", "Vendo as medições…"); },
  get rebanho_por_pasto() { return t("settings.vendoORebanho", "Vendo o rebanho…"); },
  get resumo_rebanho() { return t("settings.vendoORebanho", "Vendo o rebanho…"); },
  get leituras_cocho_recentes() { return t("settings.vendoOCocho", "Vendo o cocho…"); },
  get resumo_agrupado() { return t("settings.somando", "Somando…"); },
  get calcular() { return t("settings.fazendoAsContas", "Fazendo as contas…"); },
  get aplicar_filtro_tela() { return t("settings.montandoOFiltro", "Montando o filtro…"); },
  get formato_lancamento() { return t("settings.preparando", "Preparando…"); },
  get preparar_lancamento() { return t("settings.preparandoOLancamento", "Preparando o lançamento…"); },
  get avisos_recentes() { return t("settings.lendoOsAvisos", "Lendo os avisos…"); },
  get catalogo_do_sistema() { return t("settings.pensando", "Pensando…"); },
  get consultar_sistema() { return t("settings.buscandoOsDados", "Buscando os dados…"); },
  get eventos_recentes() { return t("settings.vendoAsNovidades", "Vendo as novidades…"); },
  get buscar_conhecimento() { return t("settings.procurandoNosProcedimentos", "Procurando nos procedimentos…"); },
};

/**
 * Comando falado que o próprio chat resolve: encerrar a conversa ou responder ao cartão que espera.
 * Só a frase inteira conta ("confirma", "pode lançar"), nunca uma palavra no meio de uma pergunta.
 * @param {string} frase @returns {'tchau'|'confirma'|'confirma_excluir'|'cancela'|null}
 */
export const comandoDeVoz = (frase) => {
  const t = palavrasDe(frase).filter((p) => !['mak', 'por', 'favor', 'ai', 'entao', 'ok', 'tá', 'ta'].includes(p)).join(' ');
  if (/^(tchau( tchau)?|ate mais|ate logo|ate depois|encerrar|encerra|sair|desliga|desligar|pode parar|chega|obrigado tchau|valeu tchau)$/.test(t)) return 'tchau';
  // D-PROD-638: excluir/cancelar só com a frase de exclusão; um "confirma" comum não apaga nada.
  if (/^(sim )?(confirma|confirmo|confirmar|pode) (excluir|exclusao|apagar|cancelar|cancelamento)$/.test(t)) return 'confirma_excluir';
  if (/^(sim )?(confirma|confirmar|confirmo|pode confirmar|pode lancar|lanca|isso confirma|confirma sim|sim confirma|pode gravar|grava)$/.test(t)) return 'confirma';
  if (/^(cancela|cancelar|nao lanca|nao confirma|deixa pra la|esquece|nao)$/.test(t)) return 'cancela';
  return null;
};

/** Data e hora curtas de um aviso. @param {string} iso */
const quandoDoAviso = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return dataHoraNaTela(d, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const perguntaDosAvisos = () => t("settings.meExpliqueOsAvisosNovos", "Me explique os avisos novos e o que eu devo fazer.");

/** Texto do botão de cada tela filtrável. */
const ROTULO_APLICAR = { get MapaGeral() { return t("settings.aplicarNoMapa", "Aplicar no Mapa"); }, get CadastroLotes() { return t("settings.verLotesFiltrados", "Ver lotes filtrados"); } };

/**
 * Ações de filtro válidas vindas do servidor (o resto é ignorado).
 * @param {any} acoes
 * @returns {Array<{ tela: string, filtros: Record<string, any>, resumo: string, aplicar_agora: boolean, nome_tela: string }>}
 */
const acoesValidas = (acoes) =>
  (Array.isArray(acoes) ? acoes : [])
    .filter((a) => a && a.tipo === 'filtro_tela' && TELAS_COM_FILTRO.includes(a.tela))
    .map((a) => ({
      tela: a.tela,
      filtros: a.filtros && typeof a.filtros === 'object' ? a.filtros : {},
      resumo: typeof a.resumo === 'string' ? a.resumo.slice(0, 300) : '',
      aplicar_agora: a.aplicar_agora === true,
      nome_tela: typeof a.nome_tela === 'string' ? a.nome_tela : a.tela,
    }))
    .slice(-3);

/** O servidor encadeia até 12 cartões numa resposta (`MAX_PASSOS_ENCADEADOS`): esconder um seria pedir o Confirmar sem mostrar. */
const MAX_CARTOES = 12;

/**
 * Cartões de lançamento válidos vindos do servidor (D-PROD-596). O `vale` volta ao
 * servidor no Confirmar; o resto é só para mostrar.
 * @param {any} acoes
 * @returns {Array<{ titulo: string, resumo: string, linhas: Array<{rotulo: string, valor: string}>, vale: string, perigoso: boolean, chamada?: string, feito?: string, estado: 'pendente'|'enviando'|'lancado'|'erro'|'cancelado', mensagem?: string, noStudio?: import('@/domain/assistente/noStudio').NoStudio }>}
 */
export const lancamentosValidos = (acoes) =>
  (Array.isArray(acoes) ? acoes : [])
    .filter((a) => a && a.tipo === 'lancamento' && typeof a.vale === 'string' && a.vale.length > 10)
    .map((a) => ({
      titulo: typeof a.titulo === 'string' ? a.titulo.slice(0, 80) : t("settings.lancamento", "Lançamento"),
      resumo: typeof a.resumo === 'string' ? a.resumo.slice(0, 300) : '',
      linhas: (Array.isArray(a.linhas) ? a.linhas : [])
        .filter((l) => l && typeof l.rotulo === 'string' && typeof l.valor === 'string')
        .slice(0, 400) // D-PROD-754: o servidor já recusa cartão maior; aqui nada é cortado.
        .map((l) => ({ rotulo: l.rotulo.slice(0, 40), valor: l.valor.slice(0, 200) })),
      vale: a.vale,
      perigoso: a.perigoso === true,
      // D-PROD-743: cartão da tela aberta (MAK Studio) traz a frase de cima e o que dizer depois do Confirmar.
      ...(valeDaTela(a.vale) ? { chamada: String(a.chamada ?? ''), feito: String(a.feito ?? '') } : {}),
      estado: /** @type {'pendente'} */ ('pendente'),
    }))
    .slice(-MAX_CARTOES);

/**
 * D-PROD-623 — as falas guardadas no servidor, no formato da lista do chat. Cartão com vale volta pendente (o servidor
 * só devolve vale que ainda vale); cartão já lançado volta como lançado, com o número. Nada muda no desenho.
 * @param {any} mensagens
 */
export const falasDoServidor = (mensagens) =>
  (Array.isArray(mensagens) ? mensagens : [])
    .filter((f) => f && (f.papel === 'usuario' || f.papel === 'assistente') && typeof f.texto === 'string' && f.texto.trim())
    .slice(-20)
    .map((f) => {
      const cartoes = Array.isArray(f.cartoes) ? f.cartoes.filter((c) => c && c.tipo === 'lancamento') : [];
      const lancamentos = cartoes
        .map((c) => {
          if (c.estado !== 'lancado') return lancamentosValidos([c])[0];
          const [cartao] = lancamentosValidos([{ ...c, vale: 'cartao-ja-lancado' }]);
          return { ...cartao, vale: '', estado: /** @type {'lancado'} */ ('lancado'), mensagem: typeof c.mensagem === 'string' ? c.mensagem.slice(0, 80) : '', noStudio: noStudioValido(c.no_studio) };
        })
        .filter(Boolean)
        .slice(-MAX_CARTOES);
      return { papel: f.papel, texto: f.texto, ...(lancamentos.length ? { lancamentos } : {}) };
    });

const sugestoes = () => conversaDaTela()?.sugestoes() ?? [
  t("settings.bomDiaComoEstaAFazenda", "Bom dia! Como está a fazenda?"),
  t("settings.quantasCabecasTenhoHoje", "Quantas cabeças tenho hoje?"),
  t("settings.cadastraOFornecedorAgroSilva", "Cadastra o fornecedor Agro Silva"),
  t("settings.lanca50KgDeUreiaNoGalpao", "Lança 50 kg de ureia no galpão como saldo de implantação"),
];

/** O pedido de quem manda só o arquivo, sem escrever nada. */
const pedidoDoDocumento = () => t("settings.mandeiEsteDocumento", "Mandei este documento. Diga o que é e prepare o lançamento dele; o que faltar ou estiver em dúvida, me pergunte.");

/** Sem roteador (testes, telas fora do shell): navegação normal do navegador. @param {string} url */
const navegarPadrao = (url) => window.location.assign(url);

/**
 * @param {{ empresaId: string|null, tela?: string|null, comNavInferior?: boolean, navegar?: (url: string) => void, noStudio?: boolean }} props `noStudio`: quem abre o MAK Studio abre também o relatório de um aviso
 */
export default function AssistenteFlutuante({ empresaId, tela = null, comNavInferior = false, navegar = navegarPadrao, noStudio: podeStudio = false }) {
  const [aberto, setAberto] = useState(false);
  // Fora do app (testes) pode não haver cliente de consultas.
  const consultas = useContext(QueryClientContext);
  // Lido na volta da resposta: fechado o painel, a resposta falada não toca (não haveria como calá-la).
  const abertoRef = useRef(false);
  const [falas, setFalas] = useState(/** @type {Array<{papel: 'usuario'|'assistente', texto: string, erro?: boolean, doCartao?: boolean, acoes?: ReturnType<typeof acoesValidas>, aplicada?: number, lancamentos?: ReturnType<typeof lancamentosValidos>, arquivos?: Array<{ nome: string, forma: import('@/domain/assistente/anexos').FormaDoArquivo }>, soArquivo?: boolean}>} */ ([]));
  const [texto, setTexto] = useState('');
  const [carregando, setCarregando] = useState(false);
  // Resposta em andamento (texto que já chegou) e a consulta que está rodando.
  const [parcial, setParcial] = useState('');
  const [status, setStatus] = useState('');
  const cancelarRef = useRef(/** @type {AbortController|null} */ (null));
  // A lista rola sozinha só se a pessoa já estava no fim (e nunca mexe na página por trás).
  const listaRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const grudadoRef = useRef(true);
  // D-PROD-598/601: a frase falada vai como pergunta (marcada como voz) e a resposta é lida em voz alta.
  const ouvidoRef = useRef(/** @type {(frase: string) => void} */ (() => undefined));
  const naoOuvidoRef = useRef(/** @type {(codigo: string) => void} */ (() => undefined));
  const voz = useVozDoAssistente({ aoOuvir: (frase) => ouvidoRef.current(frase), aoNaoOuvir: (codigo) => naoOuvidoRef.current(codigo) });
  const vozRef = useRef(voz);
  vozRef.current = voz;
  // Modo conversa: ouve de novo sozinho depois de responder.
  const [conversa, setConversa] = useState(false);
  // D-PROD-639: conversa ao vivo (Realtime) para quem está no piloto; os outros seguem com a conversa em turnos.
  const aoVivo = useConversaAoVivo({ empresaId: empresaId ?? null, ativo: aberto });
  // D-PROD-759: foto, PDF e planilha, para quem está no piloto.
  const anexos = useAnexosDoAssistente({ empresaId: empresaId ?? null, ativo: aberto });
  const conversaRef = useRef(false);
  const [pausada, setPausada] = useState(false);
  const silenciosRef = useRef(0);
  // Segurar o microfone = gravar como áudio do WhatsApp.
  // 'gravando' enquanto segura; 'enviando' depois de soltar, até a escuta entregar (o botão fica no lugar para o
  // clique que vem junto com o soltar não cair em outro botão).
  const [segurando, setSegurando] = useState(/** @type {null|'gravando'|'enviando'} */ (null));
  const seguraRef = useRef({ relogio: /** @type {ReturnType<typeof setTimeout>|null} */ (null), ativo: false, ignorarClique: false, soltouEm: 0 });
  useEffect(() => {
    if (!voz.ouvindo && segurando === 'enviando') setSegurando(null);
  }, [voz.ouvindo, segurando]);
  // D-PROD-599: avisos das automações (o sino). Ao abrir com aviso novo, eles aparecem no topo.
  const avisos = useAvisosDoAssistente(empresaId);
  const [verAvisos, setVerAvisos] = useState(false);

  // A conversa é de UMA fazenda: trocar a fazenda no topo começa outra, e uma resposta
  // ainda em andamento da fazenda anterior é descartada.
  const empresaAtualRef = useRef(empresaId);
  useEffect(() => {
    empresaAtualRef.current = empresaId;
    cancelarRef.current?.abort();
    cancelarRef.current = null;
    conversaRef.current = false;
    setConversa(false);
    setPausada(false);
    voz.pararDeOuvir();
    voz.calar();
    setFalas([]);
    setParcial('');
    setStatus('');
    setCarregando(false);
    setVerAvisos(false);
  }, [empresaId]);

  useEffect(() => {
    const el = listaRef.current;
    if (el && grudadoRef.current) el.scrollTop = el.scrollHeight;
  }, [falas, carregando, aberto, parcial, status]);

  const enviar = async (pergunta, { porVoz = false } = {}) => {
    const comArquivos = !anexos.livre;
    const escrito = String(pergunta ?? '').trim();
    const p = escrito || (comArquivos ? pedidoDoDocumento() : '');
    if (!p || carregando) return;
    // Ainda subindo, ou sem internet: a frase (falada também) espera no campo.
    if (comArquivos && !anexos.pronto) {
      setTexto(escrito);
      return;
    }
    voz.calar();
    if (!empresaId) {
      setFalas((f) => [...f, { papel: 'usuario', texto: p }, { papel: 'assistente', texto: t("settings.escolhaUmaFazendaNoTopoDaTela", "Escolha uma fazenda no topo da tela para eu poder consultar."), erro: true }]);
      setTexto('');
      return;
    }
    // O que a pessoa fez nos cartões vai junto, para a IA não preparar de novo o que já foi lançado.
    const notaDosCartoes = (/** @type {any} */ f) =>
      (f.lancamentos ?? [])
        .map((l) => (l.estado === 'lancado' ? `\n(${l.titulo}: confirmado e lançado${l.mensagem ? ` ${l.mensagem}` : ''}.)` : l.estado === 'cancelado' ? `\n(${l.titulo}: cancelado pela pessoa.)` : ''))
        .join('');
    const historico = falas
      .filter((f) => !f.erro)
      .slice(-MAX_HISTORICO)
      .map((f) => ({ papel: f.papel, texto: `${f.texto}${notaDosCartoes(f)}`.slice(0, 4000) }));
    grudadoRef.current = true;
    const arquivos = anexos.itens.map(({ nome, forma }) => ({ nome, forma }));
    setFalas((f) => [...f, { papel: 'usuario', texto: p, ...(comArquivos ? { arquivos, soArquivo: !escrito } : {}) }]);
    setTexto('');
    setCarregando(true);
    setParcial('');
    setStatus(comArquivos ? t("settings.lendoODocumento", "Lendo o documento…") : t("settings.pensando", "Pensando…"));
    const empresaDaPergunta = empresaId;
    const aindaMesmaFazenda = () => empresaAtualRef.current === empresaDaPergunta;
    const cancelar = new AbortController();
    cancelarRef.current = cancelar;
    let juntou = '';
    let estourou = false;
    // O prazo da resposta só começa depois de ler o documento, que tem o prazo dele.
    const contarPrazo = () => setTimeout(() => {
      estourou = true;
      cancelar.abort();
    }, PRAZO_RESPOSTA_MS);
    let leu = !comArquivos;
    let relogio = comArquivos ? undefined : contarPrazo();
    try {
      let documentos = anexos.naConversa();
      if (comArquivos) {
        documentos = await anexos.ler({ signal: cancelar.signal });
        if (!aindaMesmaFazenda()) return;
        leu = true;
        relogio = contarPrazo();
        setStatus(t("settings.pensando", "Pensando…"));
      }
      const r = await perguntarAssistenteAoVivo(
        { empresa_id: empresaId, pergunta: p.slice(0, 1000), tela, historico, ...(porVoz ? { por_voz: true } : {}), ...(documentos.length ? { documentos } : {}) },
        {
          signal: cancelar.signal,
          aoTexto: (pedaco) => {
            if (!aindaMesmaFazenda() || cancelar.signal.aborted) return;
            juntou += pedaco;
            setParcial(juntou);
            setStatus('');
          },
          aoFerramenta: (nome) => {
            if (!aindaMesmaFazenda() || cancelar.signal.aborted) return;
            // O texto antes de uma consulta ("vou ver…") não é a resposta: a prévia recomeça.
            juntou = '';
            setParcial('');
            setStatus(STATUS_FERRAMENTA[nome] ?? t("settings.buscandoOsDados", "Buscando os dados…"));
          },
        },
      );
      if (aindaMesmaFazenda()) {
        const acoes = acoesValidas(r?.acoes);
        // Pedido explícito ("aplica", "mostra no mapa"): aplica já o último filtro.
        const automatica = acoes.length && acoes[acoes.length - 1].aplicar_agora ? acoes.length - 1 : undefined;
        const lancamentos = lancamentosValidos(r?.acoes);
        // D-PROD-743: a proposta da tela é uma só; o cartão anterior dela sai quando o novo chega.
        const semOAnterior = (/** @type {typeof falas} */ f) =>
          lancamentos.some((l) => valeDaTela(l.vale)) ? f.map((x) => (x.lancamentos ? { ...x, lancamentos: x.lancamentos.filter((l) => !valeDaTela(l.vale) || l.estado === 'lancado' || l.estado === 'cancelado') } : x)) : f;
        setFalas((f) => [...semOAnterior(f), { papel: 'assistente', texto: r?.resposta || t("settings.semResposta", "Sem resposta."), acoes, aplicada: automatica, lancamentos }]);
        if (porVoz && r?.resposta && abertoRef.current) falarEDepoisOuvir(r.resposta);
        if (automatica !== undefined) irPara(acoes[automatica]);
      }
    } catch (erro) {
      if (!aindaMesmaFazenda()) return;
      // Não leu: os arquivos continuam na bandeja e o texto volta para o campo.
      if (!leu) setTexto(escrito);
      if (estourou) {
        setFalas((f) => [...f, { papel: 'assistente', texto: t("settings.demorouDemaisParaResponderTenteDeNovo", "Demorou demais para responder. Tente de novo."), erro: true }]);
        if (porVoz && abertoRef.current) falarEDepoisOuvir(MENSAGEM_DEMOROU);
      } else if (cancelar.signal.aborted) {
        // Parado por quem perguntou: fica o que já tinha chegado, marcado como interrompido.
        setFalas((f) => [...f, { papel: 'assistente', texto: juntou ? t("settings.respostaInterrompida2", "{{juntou}}\n\n(resposta interrompida)", { juntou }) : t("settings.respostaInterrompida", "Resposta interrompida."), erro: !juntou }]);
      } else {
        const mensagem = getApiErrorMessage(erro, t("settings.naoConseguiConsultarAgoraTenteDeNovo", "Não consegui consultar agora. Tente de novo."));
        setFalas((f) => [...f, { papel: 'assistente', texto: mensagem, erro: true }]);
        if (porVoz && abertoRef.current) falarEDepoisOuvir(mensagem);
      }
    } finally {
      clearTimeout(relogio);
      if (aindaMesmaFazenda()) {
        if (cancelarRef.current === cancelar) cancelarRef.current = null;
        setParcial('');
        setStatus('');
        setCarregando(false);
      }
    }
  };

  /** Lê a resposta; no modo conversa, ouve também enquanto fala (para dar para interromper) e depois. */
  const falarEDepoisOuvir = async (/** @type {string} */ textoFalado) => {
    silenciosRef.current = 0;
    if (conversaRef.current) {
      setPausada(false);
    }
    // D-PROD-637: no iPhone, abrir o microfone enquanto a resposta toca corta o som (o iOS troca o áudio para gravação)
    // e o microfone ouve a própria resposta. Lá, só volta a ouvir depois que a fala acaba.
    if (conversaRef.current && !ehIOS()) {
      setTimeout(() => {
        if (conversaRef.current && abertoRef.current) vozRef.current.ouvir({ manterFala: true });
      }, 400);
    }
    await vozRef.current.falar(textoFalado);
    if (conversaRef.current && abertoRef.current) vozRef.current.ouvir({ manterFala: true });
  };

  /** O cartão que está esperando o Confirmar na última resposta (só se for um). */
  const cartaoEsperando = () => {
    for (let i = falas.length - 1; i >= 0; i -= 1) {
      if (falas[i].papel !== 'assistente' || falas[i].doCartao) continue;
      const pendentes = (falas[i].lancamentos ?? []).map((l, j) => ({ l, j })).filter(({ l }) => l.estado === 'pendente' || l.estado === 'erro');
      return pendentes.length === 1 ? { i, j: pendentes[0].j } : null;
    }
    return null;
  };

  /**
   * D-PROD-638: "confirma", "confirma excluir" ou "cancela", falado OU escrito, responde ao cartão que espera.
   * Cartão de exclusão/cancelamento só aceita "confirma excluir". Devolve true quando a frase foi usada aqui.
   * @param {string} frase @param {boolean} porVoz
   */
  const responderAoCartao = (frase, porVoz) => {
    const comando = comandoDeVoz(frase);
    if (comando !== 'confirma' && comando !== 'confirma_excluir' && comando !== 'cancela') return false;
    const alvo = cartaoEsperando();
    if (!alvo) return false;
    const cartao = falas[alvo.i]?.lancamentos?.[alvo.j];
    const dizer = (t) => {
      setFalas((f) => [...f, { papel: 'assistente', texto: t, doCartao: true }]);
      if (porVoz) falarEDepoisOuvir(t);
    };
    setFalas((f) => [...f, { papel: 'usuario', texto: frase }]);
    setTexto('');
    if (comando === 'cancela') {
      cancelarCartao(alvo.i, alvo.j);
      dizer(t("settings.canceladoNadaFoiGravado", "Cancelado. Nada foi gravado."));
      return true;
    }
    if (cartao?.perigoso && comando !== 'confirma_excluir') {
      dizer(t("settings.paraExcluirConfiraOCartaoEDiga", 'Para excluir, confira o cartão e diga ou escreva "confirma excluir".'));
      return true;
    }
    confirmar(alvo.i, alvo.j).then((r) => {
      if (!r.lancado) return dizer(r.mensagem);
      if (cartao?.feito) return dizer(`${cartao.feito}.`);
      const complemento = r.mensagem ? ` ${r.mensagem.replace('nº', 'número')}` : '';
      return dizer(cartao?.perigoso ? t("settings.prontoFeito", "Pronto, feito{{complemento}}.", { complemento }) : t("settings.prontoLancado", "Pronto, lançado{{complemento}}.", { complemento }));
    });
    return true;
  };

  /** Frase falada (microfone, segurar ou conversa). */
  ouvidoRef.current = (frase) => {
    silenciosRef.current = 0;
    setPausada(false);
    const comando = comandoDeVoz(frase);
    if (comando === 'tchau' && conversaRef.current) {
      sairDaConversa(true);
      return;
    }
    if (responderAoCartao(frase, true)) return;
    enviar(frase, { porVoz: true });
  };

  /** A escuta acabou sem frase: no modo conversa, ouve de novo (até 2 silêncios seguidos) e depois pausa. */
  naoOuvidoRef.current = (codigo) => {
    if (!conversaRef.current) return;
    if (['not-allowed', 'service-not-allowed', 'sem_permissao', 'indisponivel', 'falhou'].includes(codigo)) {
      sairDaConversa(false);
      return;
    }
    if (codigo !== 'eco') silenciosRef.current += 1;
    if (silenciosRef.current > 2) {
      setPausada(true);
      return;
    }
    setTimeout(() => {
      if (conversaRef.current && abertoRef.current && !cancelarRef.current) vozRef.current.ouvir({ manterFala: true });
    }, 300);
  };

  const entrarNaConversa = () => {
    if (aoVivo.disponivel) {
      voz.calar();
      voz.pararDeOuvir();
      aoVivo.iniciar();
      return;
    }
    conversaRef.current = true;
    silenciosRef.current = 0;
    setConversa(true);
    setPausada(false);
    voz.limparErro();
    voz.ouvir();
  };

  /** @param {boolean} despedir fala "Até mais." ao sair (saiu falando "tchau") */
  const sairDaConversa = (despedir) => {
    conversaRef.current = false;
    setConversa(false);
    setPausada(false);
    vozRef.current.pararDeOuvir();
    if (despedir) vozRef.current.falar('Até mais.');
    else vozRef.current.calar();
  };

  /** Toque no botão grande do modo conversa. */
  const tocarNaConversa = () => {
    if (carregando) return;
    if (voz.ouvindo && !voz.falando) {
      voz.terminarDeOuvir();
      return;
    }
    silenciosRef.current = 0;
    setPausada(false);
    // Falando: cala e ouve.
    voz.calar();
    voz.pararDeOuvir();
    setTimeout(() => vozRef.current.ouvir(), 50);
  };

  // Microfone: toque = ouve até parar de falar; segurar = grava enquanto segura e envia ao soltar.
  const microfoneApertado = (/** @type {React.PointerEvent<HTMLButtonElement>} */ e) => {
    if (e.button !== undefined && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* sem captura: segue igual */
    }
    const s = seguraRef.current;
    if (s.relogio) clearTimeout(s.relogio);
    s.relogio = setTimeout(() => {
      s.relogio = null;
      s.ativo = true;
      setSegurando('gravando');
      vozRef.current.ouvir({ segurando: true });
    }, 300);
  };
  const microfoneSolto = () => {
    const s = seguraRef.current;
    if (s.relogio) {
      clearTimeout(s.relogio);
      s.relogio = null;
    }
    if (!s.ativo) return;
    s.ativo = false;
    s.ignorarClique = true;
    s.soltouEm = Date.now();
    setSegurando('enviando');
    vozRef.current.terminarDeOuvir();
  };
  const microfoneCancelado = () => {
    const s = seguraRef.current;
    if (s.relogio) {
      clearTimeout(s.relogio);
      s.relogio = null;
    }
    if (!s.ativo) return;
    s.ativo = false;
    s.ignorarClique = true;
    setSegurando(null);
    vozRef.current.pararDeOuvir();
  };
  const microfoneTocado = () => {
    if (seguraRef.current.ignorarClique) {
      seguraRef.current.ignorarClique = false;
      return;
    }
    voz.ouvir();
  };

  // O clique que vem logo depois de soltar o microfone não pode cair no "Parar" da resposta que acabou de começar.
  const parar = () => {
    if (Date.now() - seguraRef.current.soltouEm < 600) return;
    cancelarRef.current?.abort();
  };

  const abrir = () => {
    abertoRef.current = true;
    setAberto(true);
    // D-PROD-623: com a lista vazia, traz a conversa guardada no servidor (só online; falha é ignorada).
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    // D-PROD-743: aberto pela tela que tem conversa própria (MAK Studio), começa com os exemplos dela.
    if (!falas.length && empresaId && online && !conversaDaTela()) {
      const empresaDaConversa = empresaId;
      Promise.resolve()
        .then(() => carregarConversa(empresaDaConversa))
        .then((r) => {
          if (empresaAtualRef.current !== empresaDaConversa) return;
          const guardadas = falasDoServidor(r?.mensagens);
          if (guardadas.length) setFalas((atuais) => (atuais.length ? atuais : guardadas));
        })
        .catch(() => {});
    }
    if (avisos.novos.length) setVerAvisos(true);
    avisos.recarregar();
  };

  const abrirRef = useRef(abrir);
  abrirRef.current = abrir;
  useEffect(() => registrarPainelDoChat({ abrir: () => abrirRef.current() }), []);
  useEffect(() => avisarPainelDoChat(aberto && !conversa), [aberto, conversa]);

  const avisosVistos = () => {
    avisos.marcarVistos();
    setVerAvisos(false);
  };

  const fechar = () => {
    conversaRef.current = false;
    setConversa(false);
    setPausada(false);
    voz.pararDeOuvir();
    voz.calar();
    abertoRef.current = false;
    setAberto(false);
  };

  /** Abre a tela com o filtro (ou sem filtro nenhum, para limpar). @param {{ tela: string, filtros: Record<string, any> }} acao */
  const irPara = (acao) => {
    navegar(urlDoFiltro(acao));
    // A tela pode já estar aberta: avisa depois que a URL mudou.
    setTimeout(avisarFiltroDoAssistente, 0);
  };

  /** D-PROD-781: no celular o painel cobre a tela; sai da frente do que acabou de abrir. @param {import('@/domain/assistente/noStudio').NoStudio} noStudio */
  const abrirNoStudio = (noStudio) => {
    navegar(urlNoStudio(noStudio));
    if (globalThis.matchMedia?.(CONSULTAS_DE_TELA.celular)?.matches) fechar();
  };

  /** @param {number} indiceFala @param {number} indiceAcao */
  const aplicar = (indiceFala, indiceAcao) => {
    const acao = falas[indiceFala]?.acoes?.[indiceAcao];
    if (!acao) return;
    setFalas((f) => f.map((fala, i) => (i === indiceFala ? { ...fala, aplicada: indiceAcao } : fala)));
    irPara(acao);
  };

  /** @param {number} indiceFala @param {number} indiceCartao @param {Record<string, any>} mudanca */
  const mudarCartao = (indiceFala, indiceCartao, mudanca) =>
    setFalas((f) =>
      f.map((fala, i) => (i === indiceFala ? { ...fala, lancamentos: fala.lancamentos?.map((l, j) => (j === indiceCartao ? { ...l, ...mudanca } : l)) } : fala)),
    );

  /** D-PROD-628: Cancelar some com o cartão aqui e avisa o servidor (outra aba não confirma mais). @param {number} indiceFala @param {number} indiceCartao */
  const cancelarCartao = (indiceFala, indiceCartao) => {
    const cartao = falas[indiceFala]?.lancamentos?.[indiceCartao];
    mudarCartao(indiceFala, indiceCartao, { estado: 'cancelado' });
    if (cartao?.vale) cancelarLancamento(cartao.vale);
  };

  /** Confirmar: grava pela rota real, com a permissão de quem toca. @param {number} indiceFala @param {number} indiceCartao */
  const confirmar = async (indiceFala, indiceCartao) => {
    const cartao = falas[indiceFala]?.lancamentos?.[indiceCartao];
    if (!cartao || cartao.estado === 'enviando' || cartao.estado === 'lancado') return { lancado: false, mensagem: t("settings.esseJaFoi", "Esse já foi.") };
    mudarCartao(indiceFala, indiceCartao, { estado: 'enviando', mensagem: undefined });
    try {
      const r = await confirmarLancamento(cartao.vale);
      if (r?.lancado) {
        // O que a conversa criou ou mudou aparece na tela aberta, sem sair e voltar: automação e relatório sempre, o resto do Studio quando o cartão é dele.
        for (const chave of [CHAVE_DAS_AUTOMACOES, CHAVE_DOS_RELATORIOS]) void consultas?.invalidateQueries({ queryKey: [chave] });
        const numero = r.registro?.numero;
        const mensagem = numero !== undefined && numero !== null && numero !== '' ? `nº ${numero}` : '';
        const noStudio = noStudioValido(r.no_studio);
        mudarCartao(indiceFala, indiceCartao, { estado: 'lancado', mensagem, noStudio });
        if (noStudio) void consultas?.invalidateQueries({ predicate: ehConsultaDoStudio });
        anexos.encerrarDocumento();
        return { lancado: true, mensagem };
      }
      const mensagem = r?.mensagem || t("settings.naoConseguiLancarConfiraOsDadosE", "Não consegui lançar. Confira os dados e peça de novo.");
      mudarCartao(indiceFala, indiceCartao, { estado: 'erro', mensagem });
      return { lancado: false, mensagem };
    } catch (erro) {
      const mensagem = getApiErrorMessage(erro, t("settings.naoConseguiLancarAgoraTenteDeNovo", "Não consegui lançar agora. Tente de novo."));
      mudarCartao(indiceFala, indiceCartao, { estado: 'erro', mensagem });
      return { lancado: false, mensagem };
    }
  };

  const estadoEsfera = carregando ? 'pensando' : voz.falando ? 'falando' : voz.ouvindo ? 'ouvindo' : 'esperando';
  const baseBotao = comNavInferior ? 'bottom-[calc(70px+var(--mk-tabbar-fundo))]' : 'bottom-5';
  // D-PROD-613: na conversa por voz o painel some e só flutuam, sobre a tela do sistema, a última
  // resposta (com os cartões a confirmar) e a pílula, como no desenho aprovado.
  const ultimaResposta = falas.findLastIndex((f) => f.papel === 'assistente');
  const classePainel = conversa
    ? 'pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex max-h-[85vh] flex-col justify-end gap-2 px-3 text-[color:var(--ds-texto)] md:left-auto md:right-6 md:w-[420px]'
    : 'fixed inset-x-0 bottom-0 z-[60] flex max-h-[80vh] flex-col rounded-t-[28px] border border-[color:var(--ds-borda-cartao)] bg-[color:var(--ds-superficie)] text-[color:var(--ds-texto)] [box-shadow:var(--ds-s-folha)] md:inset-x-auto md:bottom-0 md:right-0 md:top-0 md:max-h-none md:w-[400px] md:rounded-none md:border-l md:[box-shadow:var(--ds-s3)]';

  return (
    <>
      {!aberto ? (
        <button
          type="button"
          data-testid="assistente-botao"
          aria-label={t("settings.abrirOAssistente", "Abrir o assistente")}
          onClick={abrir}
          className={`mk-ia-botao ds-botao ds-botao--icone ds-botao--grande fixed right-4 md:bottom-6 md:right-6 ${baseBotao} z-[44] flex h-14 w-14 items-center justify-center rounded-full border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] shadow-lg`}>
          <EsferaMakIA estado="esperando" tamanho={52} testId="assistente-esfera-botao" />
          {avisos.novos.length ? (
            <span
              data-testid="assistente-avisos-contagem"
              aria-label={`${avisos.novos.length} ${avisos.novos.length === 1 ? 'aviso novo' : 'avisos novos'}`}
              className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold"
              style={{ background: 'var(--ds-erro)', color: '#fff' }}>
              {avisos.novos.length > 9 ? '9+' : avisos.novos.length}
            </span>
          ) : null}
        </button>
      ) : null}

      {aberto ? (
        <section
          role="dialog"
          aria-label={t("settings.assistente", "Assistente")}
          data-testid="assistente-painel"
          data-modo={conversa ? 'conversa' : 'painel'}
          className={classePainel}>
          <header className={`${conversa ? 'hidden' : 'flex'} items-center justify-between gap-2 border-b border-[color:var(--ds-linha)] px-4 py-3`}>
            <EsferaMakIA estado={estadoEsfera} tamanho={40} testId="assistente-esfera" />
            <div className="min-w-0 flex-1">
              <h2 className="text-[17px] font-semibold text-[color:var(--ds-texto)]">MAK IA</h2>
              <p className="text-xs text-[color:var(--ds-texto-2)]">{t("settings.pergunteLanceOuCadastreNadaEGravado", "Pergunte, lance ou cadastre. Nada é gravado sem o seu Confirmar.")}</p>
            </div>
            {avisos.avisos.length ? (
              <button
                type="button"
                aria-label={avisos.novos.length ? t("settings.avisosNovos2", "Avisos ({{nNovos}} novos)", { nNovos: avisos.novos.length }) : t("settings.avisos", "Avisos")}
                aria-pressed={verAvisos}
                data-testid="assistente-avisos-abrir"
                onClick={() => setVerAvisos((v) => !v)}
                className="ds-botao ds-botao--icone ds-botao--secundario relative rounded-full p-2 text-[color:var(--ds-texto-2)]">
                <Bell size={20} aria-hidden />
                {avisos.novos.length ? <span aria-hidden className="absolute right-1 top-1 h-2 w-2 rounded-full" style={{ background: 'var(--ds-erro)' }} /> : null}
              </button>
            ) : null}
            {voz.falando ? (
              <button type="button" aria-label={t("settings.pararDeFalar", "Parar de falar")} data-testid="assistente-calar" onClick={voz.calar} className="ds-botao ds-botao--icone ds-botao--secundario inline-flex items-center justify-center rounded-full p-2 text-[color:var(--ds-texto-2)]">
                <VolumeX size={20} aria-hidden />
              </button>
            ) : null}
            <button type="button" aria-label={t("settings.fecharOAssistente", "Fechar o assistente")} data-testid="assistente-fechar" onClick={fechar} className="ds-botao ds-botao--icone ds-botao--secundario inline-flex items-center justify-center rounded-full p-2 text-[color:var(--ds-texto-2)]">
              <X size={20} aria-hidden />
            </button>
          </header>

          <div
            ref={listaRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              grudadoRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
            className={conversa ? 'pointer-events-auto max-h-[50vh] space-y-2 overflow-y-auto overscroll-contain' : 'flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3'}
            data-testid="assistente-falas">
            {verAvisos && avisos.avisos.length && !conversa ? (
              <div className="rounded-2xl border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie-2)] p-3" data-testid="assistente-avisos">
                <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-[color:var(--ds-texto)]">
                  <Bell size={14} aria-hidden /> {avisos.novos.length ? (avisos.novos.length === 1 ? t("settings.n1AvisoNovo", "1 aviso novo") : t("settings.avisosNovos", "{{nNovos}} avisos novos", { nNovos: avisos.novos.length })) : t("settings.ultimosAvisos", "Últimos avisos")}
                </p>
                {/* Todos os que vieram (até 20), com rolagem: "Visto" só marca o que esteve na lista. */}
                <ul className="max-h-64 space-y-2 overflow-y-auto" data-testid="assistente-avisos-lista">
                  {(avisos.novos.length ? avisos.novos : avisos.avisos).map((a) => (
                    <li key={a.id} className="text-sm text-[color:var(--ds-texto)]" data-testid="assistente-aviso">
                      <p className="font-medium">{a.titulo}</p>
                      <p className="whitespace-pre-wrap text-xs text-[color:var(--ds-texto-2)]">{String(a.texto ?? '').slice(0, 240)}</p>
                      <p className="text-[11px] text-[color:var(--ds-texto-3,var(--ds-texto-2))]">{quandoDoAviso(a.createdAt)}</p>
                      {podeStudio && noStudioValido(a.no_studio) ? (
                        <button type="button" data-testid="assistente-aviso-abrir" aria-label={`${t("reports.abrirRelatorio", "Abrir o relatório")}: ${a.titulo}`} onClick={() => abrirNoStudio(/** @type {any} */ (noStudioValido(a.no_studio)))} className="text-xs font-semibold text-[color:var(--ds-acento-texto)]">
                          {t("reports.abrirRelatorio", "Abrir o relatório")}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="assistente-avisos-perguntar"
                    onClick={() => {
                      avisosVistos();
                      enviar(perguntaDosAvisos());
                    }}
                    className="ds-botao ds-botao--principal rounded-full px-3 py-1.5 text-xs font-semibold"
                    style={{ background: 'var(--ds-acento)', color: 'var(--ds-acento-sobre)' }}>
                    {t("settings.oQueEuFaco", "O que eu faço?")}
                  </button>
                  <button type="button" data-testid="assistente-avisos-visto" onClick={avisosVistos} className="ds-botao ds-botao--secundario rounded-full px-3 py-1.5 text-xs font-medium text-[color:var(--ds-texto-2)]">
                    {t("settings.okVisto", "Ok, visto")}
                  </button>
                </div>
              </div>
            ) : null}
            {falas.length === 0 && !conversa ? (
              <div className="space-y-2">
                <p className="text-sm text-[color:var(--ds-texto-2)]">
                  {t("settings.escrevaSegureOMicrofoneParaMandarAudio", "Escreva, segure o microfone para mandar áudio ou toque em")} <AudioLines size={13} className="inline align-[-2px]" aria-hidden /> {t("settings.paraConversarExemplos", "para conversar. Exemplos:")}
                </p>
                {conversaDaTela()?.nota ? <p className="text-sm text-[color:var(--ds-texto-2)]" data-testid="assistente-nota-da-tela">{conversaDaTela()?.nota?.()}</p> : null}
                {sugestoes().map((s) => (
                  <button key={s} type="button" onClick={() => enviar(s)} className="block w-full rounded-2xl border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] px-3 py-2 text-left text-sm text-[color:var(--ds-texto)] hover:bg-[color:var(--ds-superficie-2)]">
                    {s}
                  </button>
                ))}
              </div>
            ) : null}
            {falas.map((f, i) => (
              <div key={i} className={`${conversa && i !== ultimaResposta ? 'hidden' : 'flex'} ${f.papel === 'usuario' ? 'justify-end' : 'justify-start'}`}>
                <div
                  data-testid={f.papel === 'usuario' ? 'assistente-fala-usuario' : 'assistente-fala-resposta'}
                  className={
                    conversa
                      ? 'w-full whitespace-pre-wrap rounded-[22px] border border-[color:var(--ds-borda)] px-4 py-3 text-sm [box-shadow:var(--ds-s3)]'
                      : 'max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm'
                  }
                  style={
                    f.papel === 'usuario'
                      ? { background: 'var(--ds-acento)', color: 'var(--ds-acento-sobre)' }
                      : f.erro
                        ? { background: 'var(--ds-erro-fundo)', color: 'var(--ds-erro)', border: '1px solid var(--ds-erro-borda)' }
                        : { background: conversa ? 'var(--ds-superficie)' : 'var(--ds-superficie-2)', color: 'var(--ds-texto)' }
                  }>
                  {f.arquivos?.length ? <ArquivosDaFala arquivos={f.arquivos} /> : null}
                  {f.papel === 'assistente' && !f.erro ? <TextoAssistente texto={f.texto} /> : f.soArquivo ? null : f.arquivos?.length ? <span className="mt-2 block px-1">{f.texto}</span> : f.texto}
                  {f.acoes?.length ? (
                    <div className="mt-2 space-y-2" data-testid="assistente-acoes">
                      {f.acoes.map((acao, j) =>
                        f.aplicada === j ? (
                          <div key={j} className="rounded-xl border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] px-2 py-1.5 text-xs text-[color:var(--ds-texto)]" data-testid="assistente-filtro-aplicado">
                            <p>
                              <strong>{tn("settings.filtroAplicadoEm", "Filtro aplicado em {{nome_tela}}:", { nome_tela: acao.nome_tela })}</strong> {acao.resumo}
                            </p>
                            <div className="mt-1 flex gap-2">
                              <button type="button" data-testid="assistente-filtro-reaplicar" onClick={() => aplicar(i, j)} className="inline-flex items-center gap-1 font-medium" style={{ color: 'var(--ds-acento-texto)' }}>
                                <Filter size={12} aria-hidden /> {t("settings.abrirDeNovo", "Abrir de novo")}
                              </button>
                              <button type="button" data-testid="assistente-filtro-limpar" onClick={() => irPara({ tela: acao.tela, filtros: {} })} className="inline-flex items-center gap-1 font-medium text-[color:var(--ds-texto-2)]">
                                <FilterX size={12} aria-hidden /> {t("common.limpar", "Limpar")}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            key={j}
                            type="button"
                            data-testid="assistente-aplicar-filtro"
                            onClick={() => aplicar(i, j)}
                            title={acao.resumo}
                            className="ds-botao ds-botao--principal flex w-full items-center justify-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold"
                            style={{ background: 'var(--ds-acento)', color: 'var(--ds-acento-sobre)' }}>
                            <Filter size={14} aria-hidden /> {ROTULO_APLICAR[acao.tela] ?? t("settings.abrir", "Abrir {{nome_tela}}", { nome_tela: acao.nome_tela })}
                          </button>
                        ),
                      )}
                    </div>
                  ) : null}
                  {f.lancamentos?.length ? (
                    <div className="mt-2 space-y-2">
                      {f.lancamentos.map((l, j) => (
                        <React.Fragment key={j}>
                          {l.chamada && l.estado !== 'lancado' && l.estado !== 'cancelado' ? <p>{l.chamada}</p> : null}
                          <CartaoLancamento cartao={l} aoConfirmar={() => confirmar(i, j)} aoCancelar={() => cancelarCartao(i, j)} aoAbrir={abrirNoStudio} />
                        </React.Fragment>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {carregando && parcial ? (
              <div className="flex justify-start">
                <div
                  data-testid="assistente-fala-parcial"
                  aria-live="polite"
                  className={
                    conversa
                      ? 'w-full whitespace-pre-wrap rounded-[22px] border border-[color:var(--ds-borda)] px-4 py-3 text-sm [box-shadow:var(--ds-s3)]'
                      : 'max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm'
                  }
                  style={{ background: conversa ? 'var(--ds-superficie)' : 'var(--ds-superficie-2)', color: 'var(--ds-texto)' }}>
                  <TextoAssistente texto={parcial} />
                  <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm align-middle" style={{ background: 'var(--ds-acento)' }} aria-hidden />
                </div>
              </div>
            ) : null}
            {carregando && !parcial ? (
              <div className={`${conversa ? 'hidden' : 'flex'} justify-start`} data-testid="assistente-carregando" aria-live="polite">
                <div className="inline-flex items-center gap-2 rounded-2xl px-3 py-2 text-sm text-[color:var(--ds-texto-2)]" style={{ background: 'var(--ds-superficie-2)' }}>
                  <EsferaMakIA estado="pensando" tamanho={24} /> <span data-testid="assistente-status">{status || t("settings.pensando", "Pensando…")}</span>
                </div>
              </div>
            ) : null}
          </div>

          {voz.erro ? (
            <p
              role="status"
              data-testid="assistente-voz-erro"
              className={
                conversa
                  ? 'pointer-events-auto rounded-2xl border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] px-3 py-2 text-xs text-[color:var(--ds-texto-2)] [box-shadow:var(--ds-s3)]'
                  : 'border-t border-[color:var(--ds-linha)] px-4 pt-2 text-xs text-[color:var(--ds-texto-2)]'
              }>
              {voz.erro}
            </p>
          ) : null}
          {segurando === 'gravando' ? (
            <p role="status" data-testid="assistente-gravando" className="flex items-center gap-2 border-t border-[color:var(--ds-linha)] px-4 pt-2 text-xs font-medium" style={{ color: 'var(--ds-erro)' }}>
              <span className="h-2 w-2 animate-pulse rounded-full" style={{ background: 'var(--ds-erro)' }} aria-hidden /> {t("settings.gravandoSolteParaEnviar", "Gravando… solte para enviar")}
            </p>
          ) : null}
          {aoVivo.erro && !aoVivo.ativa ? (
            <p role="status" data-testid="assistente-ao-vivo-aviso" className="border-t border-[color:var(--ds-linha)] px-4 pt-2 text-xs text-[color:var(--ds-texto-2)]">
              {aoVivo.erro}
            </p>
          ) : null}
          {aoVivo.ativa ? (
            <div className="pointer-events-auto px-3 pb-[calc(12px+env(safe-area-inset-bottom))] pt-2">
              <div
                data-testid="assistente-ao-vivo"
                className="flex h-16 items-center gap-2.5 rounded-full border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] pl-2 pr-2 [box-shadow:var(--ds-s3)]">
                <EsferaMakIA estado={aoVivo.estado === 'falando' ? 'falando' : aoVivo.estado === 'conectando' ? 'pensando' : 'ouvindo'} tamanho={52} testId="assistente-esfera-ao-vivo" />
                <span className="flex min-w-0 flex-1 flex-col" aria-live="polite">
                  <span className="text-[11px] font-medium text-[color:var(--ds-texto-2)]">{t("settings.makIaAoVivo", "MAK IA · ao vivo")}</span>
                  <span data-testid="assistente-ao-vivo-estado" className="text-sm font-semibold text-[color:var(--ds-texto)]">
                    {aoVivo.estado === 'conectando' ? t("settings.conectando", "Conectando…") : aoVivo.estado === 'falando' ? t("settings.falandoFaleParaInterromper", "Falando… fale para interromper") : t("settings.podeFalar", "Pode falar")}
                  </span>
                  <span className="truncate text-xs text-[color:var(--ds-texto-2)]">{t("settings.fechaSozinhaSeFicarParada", "Fecha sozinha se ficar parada.")}</span>
                </span>
                <button
                  type="button"
                  data-testid="assistente-ao-vivo-sair"
                  aria-label={t("settings.encerrarConversaAoVivo", "Encerrar conversa ao vivo")}
                  onClick={aoVivo.encerrar}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                  style={{ background: 'var(--ds-texto)', color: 'var(--ds-superficie)' }}>
                  <X size={18} strokeWidth={2.4} aria-hidden />
                </button>
              </div>
            </div>
          ) : conversa ? (
            <div className="pointer-events-auto pb-[calc(12px+env(safe-area-inset-bottom))]">
              <div
                data-testid="assistente-conversa"
                className="flex h-16 items-center gap-2.5 rounded-full border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] pl-2 pr-2 [box-shadow:var(--ds-s3)]">
                <button
                  type="button"
                  data-testid="assistente-conversa-botao"
                  aria-label={voz.falando ? t("settings.interromperEFalar", "Interromper e falar") : voz.ouvindo ? t("settings.enviarAgora", "Enviar agora") : t("settings.falar", "Falar")}
                  onClick={tocarNaConversa}
                  className="flex h-14 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-transparent text-left">
                  <EsferaMakIA estado={estadoEsfera} tamanho={52} testId="assistente-esfera-conversa" />
                  <span className="flex min-w-0 flex-col" aria-live="polite">
                    <span className="text-[11px] font-medium text-[color:var(--ds-texto-2)]">MAK IA</span>
                    <span data-testid="assistente-conversa-estado" className="text-sm font-semibold text-[color:var(--ds-texto)]">
                      {carregando ? status || t("settings.pensando", "Pensando…") : voz.falando ? t("settings.falandoFaleParaInterromper", "Falando… fale para interromper") : voz.ouvindo ? t("settings.ouvindoPodeFalar", "Ouvindo… pode falar") : pausada ? t("settings.toqueParaFalar", "Toque para falar") : t("settings.podeFalar", "Pode falar")}
                    </span>
                    <span className="truncate text-xs text-[color:var(--ds-texto-2)]">{voz.ouvindo && voz.parcial ? voz.parcial : t("settings.digaTchauParaSair", "Diga \"tchau\" para sair.")}</span>
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="assistente-conversa-mic"
                  aria-label={voz.falando ? t("settings.interromperEFalar", "Interromper e falar") : voz.ouvindo ? t("settings.enviarAgora", "Enviar agora") : t("settings.falar", "Falar")}
                  onClick={tocarNaConversa}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] text-[color:var(--ds-texto)]">
                  {voz.falando ? <AudioLines size={20} aria-hidden /> : <Mic size={20} aria-hidden />}
                </button>
                <button
                  type="button"
                  data-testid="assistente-conversa-sair"
                  aria-label={t("settings.encerrarConversa", "Encerrar conversa")}
                  onClick={() => sairDaConversa(false)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                  style={{ background: 'var(--ds-texto)', color: 'var(--ds-superficie)' }}>
                  <X size={18} strokeWidth={2.4} aria-hidden />
                </button>
              </div>
            </div>
          ) : (
          <>
          {!carregando ? <BandejaDeAnexos itens={anexos.itens} aviso={anexos.aviso} esperando={anexos.esperando} aoRemover={anexos.remover} /> : null}
          <form
            className="flex items-end gap-2 border-t border-[color:var(--ds-linha)] px-3 py-3 pb-[calc(12px+env(safe-area-inset-bottom))]"
            onSubmit={(e) => {
              e.preventDefault();
              if (!carregando && anexos.livre && responderAoCartao(texto, false)) return;
              enviar(texto);
            }}>
            {anexos.disponivel ? <BotaoDeAnexar aoEscolher={anexos.adicionar} desativado={carregando || voz.ouvindo} /> : null}
            <textarea
              data-testid="assistente-campo"
              aria-label={t("settings.suaPergunta", "Sua pergunta")}
              rows={1}
              maxLength={1000}
              value={voz.ouvindo ? voz.parcial : texto}
              readOnly={voz.ouvindo}
              onChange={(e) => {
                setTexto(e.target.value);
                if (voz.erro) voz.limparErro();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (!carregando && anexos.livre && responderAoCartao(texto, false)) return;
                  enviar(texto);
                }
              }}
              placeholder={voz.ouvindo ? t("settings.ouvindoPodeFalar", "Ouvindo… pode falar") : voz.podeOuvir && !anexos.disponivel ? t("settings.escrevaOuToqueNoMicrofone", "Escreva ou toque no microfone") : t("settings.escrevaSuaPergunta", "Escreva sua pergunta")}
              className="min-h-[44px] min-w-0 flex-1 resize-none rounded-[22px] border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] px-4 py-2 text-base text-[color:var(--ds-texto)]"
            />
            {carregando ? (
              <button
                type="button"
                data-testid="assistente-parar"
                aria-label={t("settings.pararAResposta", "Parar a resposta")}
                onClick={parar}
                className="ds-botao ds-botao--icone ds-botao--secundario flex h-11 w-11 items-center justify-center rounded-full border text-[color:var(--ds-texto)]">
                <Square size={16} aria-hidden />
              </button>
            ) : voz.ouvindo && !segurando ? (
              <button
                type="button"
                data-testid="assistente-parar-de-ouvir"
                aria-label={t("settings.pararDeOuvir", "Parar de ouvir")}
                onClick={voz.pararDeOuvir}
                className="ds-botao ds-botao--icone ds-botao--perigo flex h-11 w-11 animate-pulse items-center justify-center rounded-full"
                style={{ background: 'var(--ds-erro-fundo)', color: 'var(--ds-erro)', border: '1px solid var(--ds-erro-borda)' }}>
                <Square size={16} aria-hidden />
              </button>
            ) : voz.podeOuvir && !texto.trim() && anexos.livre ? (
              <>
                {(voz.podeFalar || aoVivo.disponivel) && !segurando ? (
                  <button
                    type="button"
                    data-testid="assistente-conversar"
                    aria-label={t("settings.conversarAoVivo", "Conversar ao vivo")}
                    title={t("settings.conversarAoVivo", "Conversar ao vivo")}
                    onClick={entrarNaConversa}
                    className="ds-botao ds-botao--icone ds-botao--secundario flex h-11 w-11 items-center justify-center rounded-full border text-[color:var(--ds-texto)]">
                    <AudioLines size={18} aria-hidden />
                  </button>
                ) : null}
                <button
                  type="button"
                  data-testid="assistente-microfone"
                  aria-label={t("settings.falarAPerguntaSegureParaGravar", "Falar a pergunta (segure para gravar)")}
                  title={t("settings.toqueParaFalarOuSegureParaGravar", "Toque para falar ou segure para gravar")}
                  onClick={microfoneTocado}
                  onPointerDown={microfoneApertado}
                  onPointerUp={microfoneSolto}
                  onPointerCancel={microfoneCancelado}
                  onContextMenu={(e) => e.preventDefault()}
                  className={`ds-botao ds-botao--icone ds-botao--principal flex h-11 w-11 touch-none select-none items-center justify-center rounded-full [-webkit-touch-callout:none] ${segurando ? 'scale-110 animate-pulse' : ''}`}
                  style={segurando ? { background: 'var(--ds-erro)', color: '#fff' } : { background: 'var(--ds-acento)', color: 'var(--ds-acento-sobre)' }}>
                  <Mic size={18} aria-hidden />
                </button>
              </>
            ) : (
              <button
                type="submit"
                data-testid="assistente-enviar"
                aria-label={t("settings.enviar", "Enviar")}
                disabled={anexos.livre ? !texto.trim() : !anexos.pronto}
                className="ds-botao ds-botao--icone ds-botao--principal flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-50"
                style={{ background: 'var(--ds-acento)', color: 'var(--ds-acento-sobre)' }}>
                <Send size={18} aria-hidden />
              </button>
            )}
          </form>
          </>
          )}
        </section>
      ) : null}
    </>
  );
}

/**
 * Cartão de um lançamento preparado: o que vai ser gravado e o Confirmar.
 * @param {{ cartao: ReturnType<typeof lancamentosValidos>[number], aoConfirmar: () => void, aoCancelar: () => void, aoAbrir: (o: import('@/domain/assistente/noStudio').NoStudio) => void }} props
 */
function CartaoLancamento({ cartao, aoConfirmar, aoCancelar, aoAbrir }) {
  const { titulo, resumo, linhas, perigoso, estado, mensagem, feito, noStudio } = cartao;
  return (
    <div data-testid="assistente-lancamento" data-estado={estado} className="rounded-2xl border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] px-3 py-2.5 text-[color:var(--ds-texto)]">
      <p className="text-sm font-semibold">{titulo}</p>
      {resumo ? <p className="mt-0.5 text-xs text-[color:var(--ds-texto-2)]">{resumo}</p> : null}
      {linhas.length ? (
        <dl className="mt-2 divide-y divide-[color:var(--ds-linha)] text-xs">
          {linhas.map((l, k) => (
            <div key={k} className="flex justify-between gap-3 py-1">
              <dt className="shrink-0 text-[color:var(--ds-texto-2)]">{l.rotulo}</dt>
              <dd className="text-right">{l.valor}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {estado === 'lancado' ? (
        <>
        <p data-testid="assistente-lancamento-ok" className="mt-2 flex items-center gap-1 text-sm font-semibold" style={{ color: 'var(--ds-sucesso, var(--ds-acento-texto))' }}>
          <Check size={16} aria-hidden /> {feito || (noStudio && noStudio.tipo !== 'registro' ? t("settings.salvoNoMakStudio", "Salvo no MAK Studio") : null) || tn("settings.lancado", "Lançado{{valor}}", { valor: mensagem ? ` ${mensagem}` : '' })}
        </p>
        {noStudio ? (
          <button
            type="button"
            data-testid="assistente-abrir-no-studio"
            onClick={() => aoAbrir(noStudio)}
            className="ds-botao ds-botao--secundario mt-2 flex w-full items-center justify-center gap-1.5 rounded-full border border-[color:var(--ds-borda)] px-3 py-2 text-sm font-semibold text-[color:var(--ds-texto)]">
            {noStudio.tipo === 'registro' ? t("settings.verOsLancamentos", "Ver os lançamentos") : t("settings.abrirNoMakStudio", "Abrir no MAK Studio")}
          </button>
        ) : null}
        </>
      ) : estado === 'cancelado' ? (
        <p className="mt-2 text-xs text-[color:var(--ds-texto-2)]">{t("settings.canceladoNadaFoiGravado", "Cancelado. Nada foi gravado.")}</p>
      ) : (
        <>
          {estado === 'erro' ? (
            <p data-testid="assistente-lancamento-erro" role="alert" className="mt-2 flex items-start gap-1 text-xs" style={{ color: 'var(--ds-erro)' }}>
              <CircleAlert size={14} className="mt-px shrink-0" aria-hidden /> {mensagem}
            </p>
          ) : null}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              data-testid="assistente-lancamento-confirmar"
              disabled={estado === 'enviando'}
              onClick={aoConfirmar}
              className={`ds-botao ${perigoso ? 'ds-botao--perigo' : 'ds-botao--principal'} flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold disabled:opacity-60`}
              style={perigoso ? { background: 'var(--ds-erro-fundo)', color: 'var(--ds-erro)', border: '1px solid var(--ds-erro-borda)' } : { background: 'var(--ds-acento)', color: 'var(--ds-acento-sobre)' }}>
              {estado === 'enviando' ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Check size={14} aria-hidden />}
              {estado === 'enviando' ? (perigoso ? t("settings.excluindo", "Excluindo…") : feito ? t("common.salvando", "Salvando…") : t("settings.lancando", "Lançando…")) : estado === 'erro' ? t("settings.tentarDeNovo", "Tentar de novo") : perigoso ? t("common.confirmarExclusao", "Confirmar exclusão") : t("common.confirmar", "Confirmar")}
            </button>
            <button
              type="button"
              data-testid="assistente-lancamento-cancelar"
              disabled={estado === 'enviando'}
              onClick={aoCancelar}
              className="ds-botao ds-botao--secundario rounded-full border border-[color:var(--ds-borda)] px-3 py-2 text-sm font-medium text-[color:var(--ds-texto)] disabled:opacity-60">
              {t("common.cancelar", "Cancelar")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
