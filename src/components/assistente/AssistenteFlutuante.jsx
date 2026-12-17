/**
 * D-PROD-230 — Assistente: botão flutuante em TODAS as telas logadas.
 * D-PROD-596 — além de consultar, prepara lançamentos: o servidor devolve um cartão com o
 * que vai ser gravado (nomes, quantidades, saldo) e só grava quando a pessoa toca em
 * Confirmar. A IA nunca grava sozinha.
 * D-PROD-598 — fala: o microfone transcreve e envia; a resposta a uma pergunta falada é lida
 * em voz alta (o cartão continua pedindo o toque no Confirmar).
 *
 * Montado uma vez no Layout (o shell só existe com sessão: login e telas públicas não
 * têm o botão). A conversa fica no estado deste componente, que vive enquanto o Layout
 * vive: navegar entre telas não apaga; recarregar a página, sim. Nada vai para o banco.
 * Celular: painel de baixo (bottom sheet), acima da navegação inferior. Desktop: painel
 * lateral à direita.
 */
import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X, Loader2, Square, Filter, FilterX, Check, CircleAlert, Mic, VolumeX, Bell } from 'lucide-react';
import { perguntarAssistenteAoVivo, confirmarLancamento } from '@/services/assistenteService';
import { getApiErrorMessage } from '@/apis/_core/ApiError';
import TextoAssistente from '@/components/assistente/TextoAssistente';
import useVozDoAssistente from '@/hooks/useVozDoAssistente';
import useAvisosDoAssistente from '@/hooks/useAvisosDoAssistente';
import { TELAS_COM_FILTRO, avisarFiltroDoAssistente, urlDoFiltro } from '@/domain/assistente/filtroTela';

/** Quantas falas anteriores vão como contexto (o servidor aceita até 10). */
export const MAX_HISTORICO = 10;

/** O que mostrar enquanto cada consulta roda. */
const STATUS_FERRAMENTA = {
  listar_pastos: 'Consultando os pastos…',
  medicoes_do_pasto: 'Consultando as medições do pasto…',
  rebanho_por_pasto: 'Consultando o rebanho por pasto…',
  resumo_rebanho: 'Consultando o rebanho…',
  leituras_cocho_recentes: 'Consultando as leituras de cocho…',
  resumo_agrupado: 'Somando os dados…',
  calcular: 'Fazendo as contas…',
  aplicar_filtro_tela: 'Montando o filtro…',
  formato_lancamento: 'Conferindo o formulário…',
  preparar_lancamento: 'Preparando o lançamento…',
  avisos_recentes: 'Lendo os avisos…',
  catalogo_do_sistema: 'Vendo o que dá para fazer…',
  consultar_sistema: 'Consultando o sistema…',
  eventos_recentes: 'Vendo o que aconteceu…',
  buscar_conhecimento: 'Procurando nos procedimentos…',
};

/** Data e hora curtas de um aviso. @param {string} iso */
const quandoDoAviso = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const PERGUNTA_DOS_AVISOS = 'Me explique os avisos novos e o que eu devo fazer.';

/** Texto do botão de cada tela filtrável. */
const ROTULO_APLICAR = { MapaGeral: 'Aplicar no Mapa', CadastroLotes: 'Ver lotes filtrados' };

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

/**
 * Cartões de lançamento válidos vindos do servidor (D-PROD-596). O `vale` volta ao
 * servidor no Confirmar; o resto é só para mostrar.
 * @param {any} acoes
 * @returns {Array<{ titulo: string, resumo: string, linhas: Array<{rotulo: string, valor: string}>, vale: string, perigoso: boolean, estado: 'pendente'|'enviando'|'lancado'|'erro'|'cancelado', mensagem?: string }>}
 */
export const lancamentosValidos = (acoes) =>
  (Array.isArray(acoes) ? acoes : [])
    .filter((a) => a && a.tipo === 'lancamento' && typeof a.vale === 'string' && a.vale.length > 10)
    .map((a) => ({
      titulo: typeof a.titulo === 'string' ? a.titulo.slice(0, 80) : 'Lançamento',
      resumo: typeof a.resumo === 'string' ? a.resumo.slice(0, 300) : '',
      linhas: (Array.isArray(a.linhas) ? a.linhas : [])
        .filter((l) => l && typeof l.rotulo === 'string' && typeof l.valor === 'string')
        .slice(0, 20)
        .map((l) => ({ rotulo: l.rotulo.slice(0, 40), valor: l.valor.slice(0, 200) })),
      vale: a.vale,
      perigoso: a.perigoso === true,
      estado: /** @type {'pendente'} */ ('pendente'),
    }))
    .slice(-3);

const SUGESTOES = ['Quais pastos estão prontos?', 'Quantas cabeças tenho hoje?', 'Lança 50 kg de ureia no galpão como saldo de implantação'];

/** Sem roteador (testes, telas fora do shell): navegação normal do navegador. @param {string} url */
const navegarPadrao = (url) => window.location.assign(url);

/**
 * @param {{ empresaId: string|null, tela?: string|null, comNavInferior?: boolean, navegar?: (url: string) => void }} props
 */
export default function AssistenteFlutuante({ empresaId, tela = null, comNavInferior = false, navegar = navegarPadrao }) {
  const [aberto, setAberto] = useState(false);
  // Lido na volta da resposta: fechado o painel, a resposta falada não toca (não haveria como calá-la).
  const abertoRef = useRef(false);
  const [falas, setFalas] = useState(/** @type {Array<{papel: 'usuario'|'assistente', texto: string, erro?: boolean, acoes?: ReturnType<typeof acoesValidas>, aplicada?: number, lancamentos?: ReturnType<typeof lancamentosValidos>}>} */ ([]));
  const [texto, setTexto] = useState('');
  const [carregando, setCarregando] = useState(false);
  // Resposta em andamento (texto que já chegou) e a consulta que está rodando.
  const [parcial, setParcial] = useState('');
  const [status, setStatus] = useState('');
  const cancelarRef = useRef(/** @type {AbortController|null} */ (null));
  const fimRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  // D-PROD-598: a frase falada vai como pergunta (marcada como voz) e a resposta é lida em voz alta.
  const enviarRef = useRef(/** @type {(p: string, o?: { porVoz?: boolean }) => void} */ (() => undefined));
  const voz = useVozDoAssistente({ aoOuvir: (frase) => enviarRef.current(frase, { porVoz: true }) });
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
    voz.pararDeOuvir();
    voz.calar();
    setFalas([]);
    setParcial('');
    setStatus('');
    setCarregando(false);
    setVerAvisos(false);
  }, [empresaId]);

  useEffect(() => {
    fimRef.current?.scrollIntoView?.({ block: 'end' });
  }, [falas, carregando, aberto, parcial, status]);

  const enviar = async (pergunta, { porVoz = false } = {}) => {
    const p = String(pergunta ?? '').trim();
    if (!p || carregando) return;
    voz.calar();
    if (!empresaId) {
      setFalas((f) => [...f, { papel: 'usuario', texto: p }, { papel: 'assistente', texto: 'Escolha uma fazenda no topo da tela para eu poder consultar.', erro: true }]);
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
    setFalas((f) => [...f, { papel: 'usuario', texto: p }]);
    setTexto('');
    setCarregando(true);
    setParcial('');
    setStatus('Pensando…');
    const empresaDaPergunta = empresaId;
    const aindaMesmaFazenda = () => empresaAtualRef.current === empresaDaPergunta;
    const cancelar = new AbortController();
    cancelarRef.current = cancelar;
    let juntou = '';
    try {
      const r = await perguntarAssistenteAoVivo(
        { empresa_id: empresaId, pergunta: p.slice(0, 1000), tela, historico, ...(porVoz ? { por_voz: true } : {}) },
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
            setStatus(STATUS_FERRAMENTA[nome] ?? 'Consultando os dados…');
          },
        },
      );
      if (aindaMesmaFazenda()) {
        const acoes = acoesValidas(r?.acoes);
        // Pedido explícito ("aplica", "mostra no mapa"): aplica já o último filtro.
        const automatica = acoes.length && acoes[acoes.length - 1].aplicar_agora ? acoes.length - 1 : undefined;
        const lancamentos = lancamentosValidos(r?.acoes);
        setFalas((f) => [...f, { papel: 'assistente', texto: r?.resposta || 'Sem resposta.', acoes, aplicada: automatica, lancamentos }]);
        if (porVoz && r?.resposta && abertoRef.current) voz.falar(r.resposta);
        if (automatica !== undefined) irPara(acoes[automatica]);
      }
    } catch (erro) {
      if (!aindaMesmaFazenda()) return;
      if (cancelar.signal.aborted) {
        // Parado por quem perguntou: fica o que já tinha chegado, marcado como interrompido.
        setFalas((f) => [...f, { papel: 'assistente', texto: juntou ? `${juntou}\n\n(resposta interrompida)` : 'Resposta interrompida.', erro: !juntou }]);
      } else {
        setFalas((f) => [...f, { papel: 'assistente', texto: getApiErrorMessage(erro, 'Não consegui consultar agora. Tente de novo.'), erro: true }]);
      }
    } finally {
      if (aindaMesmaFazenda()) {
        if (cancelarRef.current === cancelar) cancelarRef.current = null;
        setParcial('');
        setStatus('');
        setCarregando(false);
      }
    }
  };

  enviarRef.current = enviar;

  const parar = () => cancelarRef.current?.abort();

  const abrir = () => {
    abertoRef.current = true;
    setAberto(true);
    if (avisos.novos.length) setVerAvisos(true);
    avisos.recarregar();
  };

  const avisosVistos = () => {
    avisos.marcarVistos();
    setVerAvisos(false);
  };

  const fechar = () => {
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

  /** Confirmar: grava pela rota real, com a permissão de quem toca. @param {number} indiceFala @param {number} indiceCartao */
  const confirmar = async (indiceFala, indiceCartao) => {
    const cartao = falas[indiceFala]?.lancamentos?.[indiceCartao];
    if (!cartao || cartao.estado === 'enviando' || cartao.estado === 'lancado') return;
    mudarCartao(indiceFala, indiceCartao, { estado: 'enviando', mensagem: undefined });
    try {
      const r = await confirmarLancamento(cartao.vale);
      if (r?.lancado) {
        const numero = r.registro?.numero;
        mudarCartao(indiceFala, indiceCartao, { estado: 'lancado', mensagem: numero !== undefined && numero !== null && numero !== '' ? `nº ${numero}` : '' });
      } else {
        mudarCartao(indiceFala, indiceCartao, { estado: 'erro', mensagem: r?.mensagem || 'Não consegui lançar. Confira os dados e peça de novo.' });
      }
    } catch (erro) {
      mudarCartao(indiceFala, indiceCartao, { estado: 'erro', mensagem: getApiErrorMessage(erro, 'Não consegui lançar agora. Tente de novo.') });
    }
  };

  const baseBotao = comNavInferior ? 'bottom-[calc(70px+var(--mk-tabbar-fundo))]' : 'bottom-5';

  return (
    <>
      {!aberto ? (
        <button
          type="button"
          data-testid="assistente-botao"
          aria-label="Abrir o assistente"
          onClick={abrir}
          className={`ds-botao ds-botao--icone ds-botao--principal ds-botao--grande fixed right-4 md:bottom-6 md:right-6 ${baseBotao} z-[44] flex h-14 w-14 items-center justify-center rounded-full shadow-lg`}
          style={{ background: 'var(--ds-acento)', color: 'var(--ds-acento-sobre)' }}>
          <MessageCircle size={26} aria-hidden />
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
          aria-label="Assistente"
          data-testid="assistente-painel"
          className="fixed inset-x-0 bottom-0 z-[60] flex max-h-[80vh] flex-col rounded-t-[28px] border border-[color:var(--ds-borda-cartao)] bg-[color:var(--ds-superficie)] text-[color:var(--ds-texto)] [box-shadow:var(--ds-s-folha)] md:inset-x-auto md:bottom-0 md:right-0 md:top-0 md:max-h-none md:w-[400px] md:rounded-none md:border-l md:[box-shadow:var(--ds-s3)]">
          <header className="flex items-center justify-between gap-2 border-b border-[color:var(--ds-linha)] px-4 py-3">
            <div className="flex-1">
              <h2 className="text-[17px] font-semibold text-[color:var(--ds-texto)]">Assistente</h2>
              <p className="text-xs text-[color:var(--ds-texto-2)]">Consulta e prepara lançamentos. Nada é gravado sem o seu Confirmar.</p>
            </div>
            {avisos.avisos.length ? (
              <button
                type="button"
                aria-label={avisos.novos.length ? `Avisos (${avisos.novos.length} novos)` : 'Avisos'}
                aria-pressed={verAvisos}
                data-testid="assistente-avisos-abrir"
                onClick={() => setVerAvisos((v) => !v)}
                className="ds-botao ds-botao--icone ds-botao--secundario relative rounded-full p-2 text-[color:var(--ds-texto-2)]">
                <Bell size={20} aria-hidden />
                {avisos.novos.length ? <span aria-hidden className="absolute right-1 top-1 h-2 w-2 rounded-full" style={{ background: 'var(--ds-erro)' }} /> : null}
              </button>
            ) : null}
            {voz.falando ? (
              <button type="button" aria-label="Parar de falar" data-testid="assistente-calar" onClick={voz.calar} className="ds-botao ds-botao--icone ds-botao--secundario rounded-full p-2 text-[color:var(--ds-texto-2)]">
                <VolumeX size={20} aria-hidden />
              </button>
            ) : null}
            <button type="button" aria-label="Fechar o assistente" data-testid="assistente-fechar" onClick={fechar} className="ds-botao ds-botao--icone ds-botao--secundario rounded-full p-2 text-[color:var(--ds-texto-2)]">
              <X size={20} aria-hidden />
            </button>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3" data-testid="assistente-falas">
            {verAvisos && avisos.avisos.length ? (
              <div className="rounded-2xl border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie-2)] p-3" data-testid="assistente-avisos">
                <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-[color:var(--ds-texto)]">
                  <Bell size={14} aria-hidden /> {avisos.novos.length ? (avisos.novos.length === 1 ? '1 aviso novo' : `${avisos.novos.length} avisos novos`) : 'Últimos avisos'}
                </p>
                {/* Todos os que vieram (até 20), com rolagem: "Visto" só marca o que esteve na lista. */}
                <ul className="max-h-64 space-y-2 overflow-y-auto" data-testid="assistente-avisos-lista">
                  {(avisos.novos.length ? avisos.novos : avisos.avisos).map((a) => (
                    <li key={a.id} className="text-sm text-[color:var(--ds-texto)]" data-testid="assistente-aviso">
                      <p className="font-medium">{a.titulo}</p>
                      <p className="whitespace-pre-wrap text-xs text-[color:var(--ds-texto-2)]">{String(a.texto ?? '').slice(0, 240)}</p>
                      <p className="text-[11px] text-[color:var(--ds-texto-3,var(--ds-texto-2))]">{quandoDoAviso(a.createdAt)}</p>
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="assistente-avisos-perguntar"
                    onClick={() => {
                      avisosVistos();
                      enviar(PERGUNTA_DOS_AVISOS);
                    }}
                    className="ds-botao ds-botao--principal rounded-full px-3 py-1.5 text-xs font-semibold"
                    style={{ background: 'var(--ds-acento)', color: 'var(--ds-acento-sobre)' }}>
                    O que eu faço?
                  </button>
                  <button type="button" data-testid="assistente-avisos-visto" onClick={avisosVistos} className="ds-botao ds-botao--secundario rounded-full px-3 py-1.5 text-xs font-medium text-[color:var(--ds-texto-2)]">
                    Ok, visto
                  </button>
                </div>
              </div>
            ) : null}
            {falas.length === 0 ? (
              <div className="space-y-2">
                <p className="text-sm text-[color:var(--ds-texto-2)]">Pergunte sobre a fazenda ou peça um lançamento. Exemplos:</p>
                {SUGESTOES.map((s) => (
                  <button key={s} type="button" onClick={() => enviar(s)} className="block w-full rounded-2xl border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] px-3 py-2 text-left text-sm text-[color:var(--ds-texto)] hover:bg-[color:var(--ds-superficie-2)]">
                    {s}
                  </button>
                ))}
              </div>
            ) : null}
            {falas.map((f, i) => (
              <div key={i} className={`flex ${f.papel === 'usuario' ? 'justify-end' : 'justify-start'}`}>
                <div
                  data-testid={f.papel === 'usuario' ? 'assistente-fala-usuario' : 'assistente-fala-resposta'}
                  className="max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm"
                  style={
                    f.papel === 'usuario'
                      ? { background: 'var(--ds-acento)', color: 'var(--ds-acento-sobre)' }
                      : f.erro
                        ? { background: 'var(--ds-erro-fundo)', color: 'var(--ds-erro)', border: '1px solid var(--ds-erro-borda)' }
                        : { background: 'var(--ds-superficie-2)', color: 'var(--ds-texto)' }
                  }>
                  {f.papel === 'assistente' && !f.erro ? <TextoAssistente texto={f.texto} /> : f.texto}
                  {f.acoes?.length ? (
                    <div className="mt-2 space-y-2" data-testid="assistente-acoes">
                      {f.acoes.map((acao, j) =>
                        f.aplicada === j ? (
                          <div key={j} className="rounded-xl border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] px-2 py-1.5 text-xs text-[color:var(--ds-texto)]" data-testid="assistente-filtro-aplicado">
                            <p>
                              <strong>Filtro aplicado em {acao.nome_tela}:</strong> {acao.resumo}
                            </p>
                            <div className="mt-1 flex gap-2">
                              <button type="button" data-testid="assistente-filtro-reaplicar" onClick={() => aplicar(i, j)} className="inline-flex items-center gap-1 font-medium" style={{ color: 'var(--ds-acento-texto)' }}>
                                <Filter size={12} aria-hidden /> Abrir de novo
                              </button>
                              <button type="button" data-testid="assistente-filtro-limpar" onClick={() => irPara({ tela: acao.tela, filtros: {} })} className="inline-flex items-center gap-1 font-medium text-[color:var(--ds-texto-2)]">
                                <FilterX size={12} aria-hidden /> Limpar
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
                            <Filter size={14} aria-hidden /> {ROTULO_APLICAR[acao.tela] ?? `Abrir ${acao.nome_tela}`}
                          </button>
                        ),
                      )}
                    </div>
                  ) : null}
                  {f.lancamentos?.length ? (
                    <div className="mt-2 space-y-2">
                      {f.lancamentos.map((l, j) => (
                        <CartaoLancamento key={j} cartao={l} aoConfirmar={() => confirmar(i, j)} aoCancelar={() => mudarCartao(i, j, { estado: 'cancelado' })} />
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
                  className="max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm"
                  style={{ background: 'var(--ds-superficie-2)', color: 'var(--ds-texto)' }}>
                  <TextoAssistente texto={parcial} />
                  <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm align-middle" style={{ background: 'var(--ds-acento)' }} aria-hidden />
                </div>
              </div>
            ) : null}
            {carregando && !parcial ? (
              <div className="flex items-center gap-2 text-sm text-[color:var(--ds-texto-2)]" data-testid="assistente-carregando" aria-live="polite">
                <Loader2 size={16} className="animate-spin" aria-hidden /> <span data-testid="assistente-status">{status || 'Consultando os dados…'}</span>
              </div>
            ) : null}
            <div ref={fimRef} />
          </div>

          {voz.erro ? (
            <p role="status" data-testid="assistente-voz-erro" className="border-t border-[color:var(--ds-linha)] px-4 pt-2 text-xs text-[color:var(--ds-texto-2)]">
              {voz.erro}
            </p>
          ) : null}
          <form
            className="flex items-end gap-2 border-t border-[color:var(--ds-linha)] px-3 py-3 pb-[calc(12px+env(safe-area-inset-bottom))]"
            onSubmit={(e) => {
              e.preventDefault();
              enviar(texto);
            }}>
            <textarea
              data-testid="assistente-campo"
              aria-label="Sua pergunta"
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
                  enviar(texto);
                }
              }}
              placeholder={voz.ouvindo ? 'Ouvindo… pode falar' : voz.podeOuvir ? 'Escreva ou toque no microfone' : 'Escreva sua pergunta'}
              className="min-h-[44px] flex-1 resize-none rounded-[22px] border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] px-4 py-2 text-base text-[color:var(--ds-texto)]"
            />
            {carregando ? (
              <button
                type="button"
                data-testid="assistente-parar"
                aria-label="Parar a resposta"
                onClick={parar}
                className="ds-botao ds-botao--icone ds-botao--secundario flex h-11 w-11 items-center justify-center rounded-full border text-[color:var(--ds-texto)]">
                <Square size={16} aria-hidden />
              </button>
            ) : voz.ouvindo ? (
              <button
                type="button"
                data-testid="assistente-parar-de-ouvir"
                aria-label="Parar de ouvir"
                onClick={voz.pararDeOuvir}
                className="ds-botao ds-botao--icone ds-botao--perigo flex h-11 w-11 animate-pulse items-center justify-center rounded-full"
                style={{ background: 'var(--ds-erro-fundo)', color: 'var(--ds-erro)', border: '1px solid var(--ds-erro-borda)' }}>
                <Square size={16} aria-hidden />
              </button>
            ) : voz.podeOuvir && !texto.trim() ? (
              <button
                type="button"
                data-testid="assistente-microfone"
                aria-label="Falar a pergunta"
                onClick={voz.ouvir}
                className="ds-botao ds-botao--icone ds-botao--principal flex h-11 w-11 items-center justify-center rounded-full"
                style={{ background: 'var(--ds-acento)', color: 'var(--ds-acento-sobre)' }}>
                <Mic size={18} aria-hidden />
              </button>
            ) : (
              <button
                type="submit"
                data-testid="assistente-enviar"
                aria-label="Enviar"
                disabled={!texto.trim()}
                className="ds-botao ds-botao--icone ds-botao--principal flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-50"
                style={{ background: 'var(--ds-acento)', color: 'var(--ds-acento-sobre)' }}>
                <Send size={18} aria-hidden />
              </button>
            )}
          </form>
        </section>
      ) : null}
    </>
  );
}

/**
 * Cartão de um lançamento preparado: o que vai ser gravado e o Confirmar.
 * @param {{ cartao: ReturnType<typeof lancamentosValidos>[number], aoConfirmar: () => void, aoCancelar: () => void }} props
 */
function CartaoLancamento({ cartao, aoConfirmar, aoCancelar }) {
  const { titulo, resumo, linhas, perigoso, estado, mensagem } = cartao;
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
        <p data-testid="assistente-lancamento-ok" className="mt-2 inline-flex items-center gap-1 text-sm font-semibold" style={{ color: 'var(--ds-sucesso, var(--ds-acento-texto))' }}>
          <Check size={16} aria-hidden /> Lançado{mensagem ? ` ${mensagem}` : ''}
        </p>
      ) : estado === 'cancelado' ? (
        <p className="mt-2 text-xs text-[color:var(--ds-texto-2)]">Cancelado. Nada foi gravado.</p>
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
              {estado === 'enviando' ? 'Lançando…' : estado === 'erro' ? 'Tentar de novo' : 'Confirmar'}
            </button>
            <button
              type="button"
              data-testid="assistente-lancamento-cancelar"
              disabled={estado === 'enviando'}
              onClick={aoCancelar}
              className="ds-botao ds-botao--secundario rounded-full border border-[color:var(--ds-borda)] px-3 py-2 text-sm font-medium text-[color:var(--ds-texto)] disabled:opacity-60">
              Cancelar
            </button>
          </div>
        </>
      )}
    </div>
  );
}
