import React, { useState } from 'react';
import { CloudUpload, AlertTriangle, Loader2, ChevronDown, Trash2, RotateCcw } from 'lucide-react';
import { useFilaDeEnvio } from '@/hooks/useFilaDeEnvio';
import { enviarAgora, tentarEnviarDeNovo, descartarRegistroNaoEnviado, dependentesDoRegistro } from '@/services/sincronizacaoService';
import { confirmar } from '@/lib/maikeConfirmar';
import { notifyError } from '@/lib/maikeNotify';
import { dataHoraNaTela, dataNaTela, horaNaTela } from '@/lib/regional/formato';

const quando = (iso) => {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime()) || d.getTime() === 0) return '—';
  return dataHoraNaTela(d, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

/** D-PROD-526 — a coluna da hora: "08:12" se foi hoje; senão o dia, "10/12". */
export const horaDoItem = (iso, agora = new Date()) => {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime()) || d.getTime() === 0) return '—';
  const hoje = d.toDateString() === agora.toDateString();
  return hoje
    ? horaNaTela(d, { hour: '2-digit', minute: '2-digit' })
    : dataNaTela(d, { day: '2-digit', month: '2-digit' });
};

/** O que a pessoa lê na situação de cada item. */
// D-PROD-496: as ações da linha usam a família de botões do celular.
const ACAO = 'ds-botao mk-sinc__acao';

const SITUACAO = {
  aguardando: 'Aguardando envio',
  confirmando: 'Enviado — esperando a confirmação do sistema',
  esperando: 'Esperando outro registro subir antes',
  atencao: 'Precisa de atenção',
};

/** A etiqueta curta à direita da linha (D-PROD-526). */
const ETIQUETA = { aguardando: 'Na fila', confirmando: 'Confirmando', esperando: 'Esperando' };

/**
 * D-PROD-295 / D-PROD-328 — "Envio": a FILA ÚNICA do que foi feito sem internet e ainda não chegou ao sistema,
 * dentro da tela "Sincronização" (D-PROD-301). Tudo entra aqui — cochos e depósitos, cadastros, tarefas e fotos.
 *
 * D-PROD-526 (modelo C3): em dois grupos que abrem e fecham, "Precisa de atenção" e "Aguardando envio". Cada linha
 * mostra a hora, o que é e a situação; tocar na linha abre o que aconteceu e as ações:
 *  - "Tentar de novo": envia já (e tira a recusa, se houver);
 *  - "Excluir": a pessoa decide que ele não vai ao sistema (pede confirmação, com o aviso do que acontece).
 * "Enviar agora" fica no grupo "Aguardando envio". Nada fica preso sem saída.
 */
export default function FilaDeEnvio() {
  const fila = useFilaDeEnvio();
  const [ocupado, setOcupado] = useState(false);
  const [aberto, setAberto] = useState(/** @type {string|null} */ (null));
  const [fechados, setFechados] = useState(/** @type {string[]} */ ([]));

  if (fila.aguardando === 0 && fila.atencao === 0) {
    return <p className="mk-sinc__vazio">Tudo enviado: nenhum registro esperando.</p>;
  }

  /** Uma falha nunca fica muda: a pessoa vê o aviso e a fila é relida. */
  const executar = async (acao) => {
    setOcupado(true);
    try {
      await acao();
    } catch {
      notifyError('Não foi possível concluir agora', 'Tente de novo em instantes. O registro continua guardado neste celular.');
    } finally {
      setOcupado(false);
      fila.recarregar();
    }
  };

  const excluir = async (item) => {
    // D-PROD-311: só o último da sequência sai — com um registro posterior que depende deste,
    // a pessoa exclui primeiro o mais recente.
    let dependentes;
    try {
      dependentes = await dependentesDoRegistro(item.id);
    } catch {
      notifyError('Não foi possível excluir agora', 'Tente de novo em instantes. O registro continua guardado neste celular.');
      return;
    }
    if (dependentes.length) {
      notifyError('Exclua primeiro o mais recente', `Este registro tem outro depois dele que depende dele. Exclua antes: ${dependentes.map((d) => d.rotulo).join('; ')}.`);
      return;
    }
    const ok = await confirmar({
      titulo: 'Excluir este registro?',
      descricao: `"${item.rotulo}" não vai chegar ao sistema.${item.avisoAoExcluir ? ` ${item.avisoAoExcluir}` : ''} Isso não pode ser desfeito.`,
      textoConfirmar: 'Excluir',
      perigo: true,
    });
    if (ok) await executar(() => descartarRegistroNaoEnviado(item.id));
  };

  const atencao = fila.itens.filter((i) => i.estado === 'atencao');
  const aguardando = fila.itens.filter((i) => i.estado !== 'atencao');
  // Enviando agora: o primeiro da fila que ainda não subiu.
  const primeiroNaFila = fila.enviando ? aguardando.find((i) => i.estado === 'aguardando')?.id : undefined;

  /** @param {any} item */
  const linha = (item) => {
    const mostrando = aberto === item.id;
    const emAtencao = item.estado === 'atencao';
    const enviando = item.id === primeiroNaFila;
    const sub = emAtencao ? item.motivo || SITUACAO.atencao : SITUACAO[item.estado] ?? item.estado;
    return (
      <li key={item.id} className="mk-sinc__item" data-estado={item.estado} data-mk-fila-item={item.origem}>
        <button
          type="button"
          className="mk-sinc__linha"
          aria-expanded={mostrando}
          aria-label={`${item.rotulo}: ${SITUACAO[item.estado] ?? item.estado}. ${mostrando ? 'Fechar detalhes' : 'Ver detalhes'}`}
          onClick={() => setAberto(mostrando ? null : item.id)}
        >
          <span className="mk-sinc__hora">{horaDoItem(item.criado_em)}</span>
          <span className="mk-sinc__item-textos">
            <span className="mk-sinc__item-nome">{item.rotulo}</span>
            <span className="mk-sinc__item-sub">{sub}</span>
          </span>
          {emAtencao ? null : enviando ? (
            <span className="mk-sinc__chip" data-tipo="enviando">
              <Loader2 size={12} className="animate-spin" aria-hidden />
              Enviando
            </span>
          ) : (
            <span className="mk-sinc__chip" data-tipo={item.estado}>
              {item.estado === 'confirmando' ? <Loader2 size={12} className="animate-spin" aria-hidden /> : null}
              {ETIQUETA[item.estado] ?? SITUACAO[item.estado] ?? item.estado}
            </span>
          )}
        </button>

        {mostrando && (
          <>
            <dl className="mk-sinc__detalhes" aria-label={`Detalhes de ${item.rotulo}`}>
              <dt>Situação</dt>
              <dd>{SITUACAO[item.estado] ?? item.estado}</dd>
              <dt>Feito em</dt>
              <dd>{quando(item.criado_em)}</dd>
              <dt>Tentativas com erro</dt>
              <dd>{item.tentativas || 0}</dd>
              {item.ultimaTentativaEm && (
                <>
                  <dt>Última tentativa</dt>
                  <dd>{quando(item.ultimaTentativaEm)}</dd>
                </>
              )}
              {item.motivo && (
                <>
                  <dt>O que aconteceu</dt>
                  <dd>{item.motivo}</dd>
                </>
              )}
              {item.detalhes.map((d) => (
                <React.Fragment key={d.rotulo}>
                  <dt>{d.rotulo}</dt>
                  <dd>{d.valor}</dd>
                </React.Fragment>
              ))}
            </dl>
            <div className="mk-sinc__acoes">
              <button type="button" className={`${ACAO} ds-botao--perigo`} data-perigo="" disabled={ocupado} onClick={() => excluir(item)}>
                <Trash2 size={14} aria-hidden />
                Excluir
              </button>
              {item.podeTentar && (
                <button type="button" className={`${ACAO} ds-botao--secundario`} data-principal="" disabled={ocupado || fila.enviando} onClick={() => executar(() => tentarEnviarDeNovo(item.id))}>
                  <RotateCcw size={14} aria-hidden />
                  Tentar de novo
                </button>
              )}
            </div>
          </>
        )}
      </li>
    );
  };

  /**
   * @param {{ id: 'atencao'|'aguardando', nome: string, itens: any[], conta: number, icone: React.ReactNode, acao?: React.ReactNode }} g
   */
  const grupo = ({ id, nome, itens, conta, icone, acao = null }) => {
    const aberta = !fechados.includes(id);
    return (
      <section key={id} className="mk-sinc__cartao mk-sinc__grupo" data-grupo={id}>
        <div className="mk-sinc__grupo-topo">
          <button
            type="button"
            className="mk-sinc__grupo-abre"
            aria-expanded={aberta}
            onClick={() => setFechados(aberta ? [...fechados, id] : fechados.filter((f) => f !== id))}
          >
            <span className="mk-sinc__grupo-icone" aria-hidden>{icone}</span>
            <span className="mk-sinc__grupo-nome">{nome}</span>
            <span className="mk-sinc__grupo-conta">{conta}</span>
            <ChevronDown size={18} className="mk-sinc__grupo-seta" aria-hidden />
          </button>
          {acao}
        </div>
        {aberta && itens.length > 0 && (
          <ul className="mk-sinc__lista" aria-label={nome}>
            {itens.map(linha)}
          </ul>
        )}
      </section>
    );
  };

  return (
    <>
      {fila.atencao > 0 &&
        grupo({ id: 'atencao', nome: 'Precisa de atenção', itens: atencao, conta: fila.atencao, icone: <AlertTriangle size={15} /> })}
      {(fila.aguardando > 0 || aguardando.length > 0) &&
        grupo({
          id: 'aguardando',
          nome: 'Aguardando envio',
          itens: aguardando,
          conta: Math.max(fila.aguardando, aguardando.length),
          icone: <CloudUpload size={15} />,
          acao: (
            <button type="button" className="mk-sinc__enviar" disabled={ocupado || fila.enviando} onClick={() => executar(enviarAgora)}>
              {fila.enviando ? 'Enviando…' : 'Enviar agora'}
            </button>
          ),
        })}
    </>
  );
}
