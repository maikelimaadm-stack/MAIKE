/**
 * Interações — o caminho único de uma mensagem, em qualquer canal (D-PROD-753):
 *
 *   repetida? → quem é? → ainda pode? → em qual empresa? → tocou num botão? → conversa → proposta → confirmação → operação
 *
 * O motor não interpreta linguagem e não grava: quem conversa é o MAK IA, quem grava é a operação real do sistema. As duas
 * coisas entram pela `porta`, junto com o banco. Aqui não se cita módulo nem canal.
 *
 * A pessoa, a permissão e a empresa são relidas a cada mensagem E de novo no toque de confirmar: quem perdeu o acesso no
 * meio da conversa não grava.
 */
import { chaveDoTexto } from '../plataforma/importador/celulas.js';
import { ACOES, codigoDoBotao, decidir, lerCodigoDoBotao } from './confirmacao.js';
import { TEXTOS, dizer } from './textos.js';

export const VALIDADE_MINUTOS = 15;
const EMPRESA = /^mak:empresa:([A-Za-z0-9_-]{1,64})$/;

/** @typedef {import('./mensagem.js').Mensagem} Mensagem @typedef {import('./confirmacao.js').Proposta} Proposta @typedef {import('./capacidades.js').Capacidade} Capacidade */
/** @typedef {{ id: string, nome: string }} Empresa */
/** @typedef {{ pessoa: string, empresa: string|null, empresas: readonly Empresa[], idioma: string, textos?: Record<string, string> }} Acesso */
/** @typedef {{ texto: string, escolhas?: Array<{ codigo: string, titulo: string }> }} Resposta */
/**
 * O que o sistema hospedeiro entrega. Toda função que muda estado é de uma vez só (compara e grava).
 * @typedef {object} Porta
 * @property {(m: Mensagem) => Promise<boolean>} registrar guarda a mensagem; `false` = já tinha chegado
 * @property {(canal: string, conta: string, remetente: readonly string[]) => Promise<{ id: string }|null>} acharVinculo
 * @property {(m: Mensagem) => Promise<'feito'|'recusado'|'nao_e_codigo'>} tentarVincular
 * @property {(vinculoId: string) => Promise<Acesso|null>} lerAcesso conta ativa, sessão válida, empresas de agora; `null` = encerrado
 * @property {(vinculoId: string, empresaId: string) => Promise<void>} trocarEmpresa também derruba a proposta aberta
 * @property {(vinculoId: string, ligar: boolean) => Promise<void>} [mudarAvisos] a pessoa liga ou para os avisos por este canal
 * @property {(a: Acesso) => Promise<Capacidade[]>} capacidades só as que a pessoa pode, agora
 * @property {(p: { mensagem: Mensagem, acesso: Acesso, capacidades: Capacidade[], pendente: Proposta|null }) => Promise<{ texto?: string, proposta?: { operacao: string, corpo: any, linhas: string[], titulo?: string } }>} conversar
 * @property {(p: Omit<Proposta, 'id'|'versao'|'estado'>, pendente: Proposta|null) => Promise<Proposta>} guardarProposta derruba a que está sendo corrigida e devolve a nova; pedidos diferentes podem esperar juntos
 * @property {(id: string) => Promise<Proposta|null>} lerProposta
 * @property {(pessoa: string, canal: string) => Promise<Proposta|null>} propostaPendente a aberta ou em correção; `null` se nenhuma ou mais de uma (aí só o botão diz qual)
 * @property {(p: Proposta, estado: Proposta['estado']) => Promise<boolean>} mudarEstado só muda se ninguém mudou antes
 * @property {(p: Proposta, a: Acesso) => Promise<{ situacao: 'feita'|'recusada'|'incerta', texto?: string, motivo?: string }>} executar
 * @property {(m: Mensagem, r: Resposta) => Promise<void>} responder
 * @property {(m: Mensagem, erro: unknown) => Promise<void>} anotarFalha
 * @property {() => string} agora
 */

/** @param {Porta} porta */
export const criarMotor = (porta) => {
  /** @param {Mensagem} m @returns {Promise<Resposta>} */
  const tratar = async (m) => {
    const vinculo = await porta.acharVinculo(m.canal, m.conta, m.remetente);
    if (!vinculo) {
      const r = m.tipo === 'texto' ? await porta.tentarVincular(m) : 'nao_e_codigo';
      return { texto: TEXTOS[r === 'feito' ? 'vinculo_feito' : r === 'recusado' ? 'codigo_recusado' : 'sem_vinculo'] };
    }
    const acesso = await porta.lerAcesso(vinculo.id);
    if (!acesso) return { texto: TEXTOS.acesso_encerrado };
    const diz = (/** @type {string} */ c, /** @type {Record<string, string>} */ d = {}) => dizer(acesso.textos ?? {}, c, d);

    const pedida = m.escolha ? EMPRESA.exec(m.escolha) : null;
    if (pedida) {
      const empresa = acesso.empresas.find((e) => e.id === pedida[1]);
      if (!empresa) return { texto: diz('sem_permissao') };
      await porta.trocarEmpresa(vinculo.id, empresa.id);
      return { texto: diz('empresa_escolhida', { empresa: empresa.nome }) };
    }
    // Parar tem de valer sempre: antes da empresa, da proposta e da conversa.
    const avisos = m.tipo === 'texto' && porta.mudarAvisos ? ['parar_avisos', 'ligar_avisos'].find((c) => chaveDoTexto(m.texto) === chaveDoTexto(diz(c))) : null;
    if (avisos && porta.mudarAvisos) {
      await porta.mudarAvisos(vinculo.id, avisos === 'ligar_avisos');
      return { texto: diz(avisos === 'ligar_avisos' ? 'avisos_ligados' : 'avisos_parados') };
    }
    const querTrocar = m.tipo === 'texto' && acesso.empresas.length > 1 && chaveDoTexto(m.texto) === chaveDoTexto(diz('trocar_empresa'));
    if (querTrocar || !acesso.empresa || !acesso.empresas.some((e) => e.id === acesso.empresa)) {
      return acesso.empresas.length ? { texto: diz('escolha_empresa'), escolhas: acesso.empresas.map((e) => ({ codigo: `mak:empresa:${e.id}`, titulo: e.nome })) } : { texto: diz('sem_permissao') };
    }
    if (m.tipo === 'nao_suportada') return { texto: diz('nao_suportada') };
    if (m.escolha) return tocar(m.escolha, m, acesso, diz);
    const guardada = await porta.propostaPendente(acesso.pessoa, m.canal);
    const pendente = guardada?.empresa === acesso.empresa ? guardada : null;
    // Escrever a palavra do botão vale o toque. Só a palavra inteira: "ok" e "pode ser" vão para a conversa.
    const dita = m.tipo === 'texto' && pendente ? ACOES.find((a) => chaveDoTexto(m.texto) === chaveDoTexto(diz(a))) : null;
    if (dita && pendente) return tocar(codigoDoBotao(dita, pendente), m, acesso, diz);

    const capacidades = await porta.capacidades(acesso);
    const r = await porta.conversar({ mensagem: m, acesso, capacidades, pendente });
    if (!r.proposta) return { texto: r.texto?.trim() || diz('falha') };
    const c = capacidades.find((x) => x.operacao === r.proposta?.operacao);
    if (!c) return { texto: diz('sem_permissao') };
    if (!c.pronta || !c.grava) return { texto: diz('operacao_bloqueada') };
    const { operacao, corpo, linhas } = r.proposta;
    const p = await porta.guardarProposta({ pessoa: acesso.pessoa, empresa: acesso.empresa, canal: m.canal, operacao, corpo, linhas, expira_em: new Date(Date.parse(porta.agora()) + VALIDADE_MINUTOS * 60_000).toISOString() }, guardada);
    // A empresa vai escrita: na conversa não há tela mostrando em qual delas a pessoa está.
    const nome = acesso.empresas.find((e) => e.id === acesso.empresa)?.nome ?? '';
    return { texto: [diz('confira'), `${r.proposta.titulo ?? c.nome} (${nome})`, ...linhas].join('\n'), escolhas: ACOES.map((a) => ({ codigo: codigoDoBotao(a, p), titulo: diz(a) })) };
  };

  /** @param {string} codigo @param {Mensagem} m @param {Acesso} acesso @param {(c: string, d?: Record<string, string>) => string} diz @returns {Promise<Resposta>} */
  const tocar = async (codigo, m, acesso, diz) => {
    const botao = lerCodigoDoBotao(codigo);
    const p = botao ? await porta.lerProposta(botao.id) : null;
    const d = decidir(p, { acao: botao?.acao ?? '', versao: botao?.versao ?? 0, pessoa: acesso.pessoa, empresa: acesso.empresa ?? '', canal: m.canal, agora: porta.agora() });
    if (!p || !d.estado) return { texto: diz(d.codigo) };
    if (d.efeito === 'executar') {
      const c = (await porta.capacidades(acesso)).find((x) => x.operacao === p.operacao);
      if (!c?.pronta) return { texto: diz(c ? 'operacao_bloqueada' : 'sem_permissao') };
    }
    if (!(await porta.mudarEstado(p, d.estado))) return { texto: diz('ja_confirmada') };
    if (d.efeito !== 'executar') return { texto: diz(d.codigo) };
    /** @type {Awaited<ReturnType<Porta['executar']>>} */
    let r;
    // Falhou no meio: pode ter gravado. Nunca se diz "não gravou" nem se tenta de novo sozinho.
    try { r = await porta.executar(p, acesso); } catch (e) { await porta.anotarFalha(m, e); r = { situacao: 'incerta' }; }
    await porta.mudarEstado({ ...p, estado: 'executando' }, r.situacao === 'recusada' ? 'cancelada' : r.situacao);
    return { texto: r.situacao === 'feita' ? r.texto?.trim() || diz('feita') : r.situacao === 'recusada' ? diz('recusada', { motivo: r.motivo ?? '' }) : diz('resultado_incerto') };
  };

  /** Uma mensagem por vez, na ordem em que a pessoa mandou. @param {readonly Mensagem[]} mensagens */
  const receber = async (mensagens) => {
    let tratadas = 0;
    for (const m of [...mensagens].sort((a, b) => a.enviada_em.localeCompare(b.enviada_em))) {
      if (!(await porta.registrar(m))) continue;
      tratadas += 1;
      /** @type {Resposta} */
      let r;
      try { r = await tratar(m); } catch (e) { await porta.anotarFalha(m, e); r = { texto: TEXTOS.falha }; }
      await porta.responder(m, r);
    }
    return { tratadas, repetidas: mensagens.length - tratadas };
  };
  return { receber };
};
