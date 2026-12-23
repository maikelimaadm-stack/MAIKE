/**
 * Catálogo do sistema — módulo Rebanho (comandos do Mapa Geral), D-PROD-597.
 *
 * Só declara os comandos que já existem no Mapa Geral: transferência de pasto, pesagem, nascimento, mudança de
 * categoria, morte e abate. Manejo e baixa são UMA rota cada, que recebe o `tipo` no corpo; aqui cada tipo vira a sua
 * operação (`corpo_fixo`), com a sua chave de permissão do Mapa Geral — a mesma que a guarda da rota lê do corpo.
 * Recibos vêm dos próprios serviços. A auditoria desses comandos grava o evento e a movimentação como `create`.
 */

import { TIPO_OPERACAO_TRANSFERENCIA } from '../../modules/rebanhoLedger/rebanhoLedgerService.js';
import { MUDANCA_CATEGORIA, NASCIMENTO, PESAGEM, TIPO_OPERACAO_REBANHO } from '../../modules/movimentacoesMapa/manejoRebanhoComandoService.js';
import { ABATE, MORTE, TIPO_OPERACAO_BAIXA } from '../../modules/movimentacoesMapa/baixaConstantes.js';
import { CAMPO_RECIBO } from '../contratoCatalogo.js';

/** @param {string} acao @param {string} chave */
const perm = (acao, chave) => ({ guarda: /** @type {[string, string]} */ (['rebanhoComandos', acao]), exige: /** @type {Array<[string, string]>} */ ([['MAPA', chave]]) });
const recibo = (tipo) => ({ tipo_operacao: tipo, campo: CAMPO_RECIBO });
const MANEJO = { metodo: 'POST', url: '/movimentacoes-mapa/comandos/manejo-rebanho' };
const BAIXA = { metodo: 'POST', url: '/movimentacoes-mapa/comandos/baixa-rebanho' };

/** @type {import('../contratoCatalogo.js').ModuloDeclarado} */
export const MODULO_REBANHO = Object.freeze({
  id: 'rebanho',
  nome: 'Rebanho',
  versao: 1,
  descricao: 'Manejo do rebanho pelo Mapa Geral: transferência de pasto, pesagem, nascimento, mudança de categoria, morte e abate.',
  dados: [
    { entidade: 'PosicaoRebanho', descricao: 'Um grupo de animais num pasto: categoria, sexo, cabeças e peso médio.' },
    { entidade: 'EventoRebanho', descricao: 'Um fato do rebanho (transferência, pesagem, nascimento, mudança, morte, abate) com a data.' },
  ],
  operacoes: [
    {
      id: 'rebanho.grupos.consultar', tipo: 'leitura', descricao: 'Os grupos de animais de agora: pasto, categoria, sexo, cabeças e peso médio.',
      rota: { metodo: 'GET', url: '/rebanho/posicoes' }, permissao: { guarda: null, exige: /** @type {Array<[string, string]>} */ ([['MAPA_GERAL', 'visualizar'], ['LOTES', 'visualizar']]) },
    },
    {
      id: 'rebanho.transferencia.confirmar', tipo: 'confirmacao', descricao: 'Move cabeças de um ou mais grupos para outro pasto (itens: posicao_id e quantidade).',
      rota: { metodo: 'POST', url: '/rebanho/comandos/transferencia' }, permissao: perm('transferir', 'mover_lotes'),
      recibo: recibo(TIPO_OPERACAO_TRANSFERENCIA), auditoria: ['create'], emite: ['rebanho.transferido'],
    },
    {
      id: 'rebanho.pesagem.confirmar', tipo: 'confirmacao', descricao: 'Registra a pesagem de grupos de um pasto (linhas com lote_id e peso_medio_kg).',
      rota: MANEJO, corpo_fixo: { tipo: PESAGEM }, permissao: perm('manejar', 'pesar_lotes'),
      recibo: recibo(TIPO_OPERACAO_REBANHO), auditoria: ['create'], emite: ['rebanho.pesado'],
    },
    {
      id: 'rebanho.nascimento.confirmar', tipo: 'confirmacao', descricao: 'Registra nascimentos num pasto (linhas com sexo, categoria da mãe e quantidade).',
      rota: MANEJO, corpo_fixo: { tipo: NASCIMENTO }, permissao: perm('manejar', 'registrar_nascimento'),
      recibo: recibo(TIPO_OPERACAO_REBANHO), auditoria: ['create'], emite: ['rebanho.nascido'],
    },
    {
      id: 'rebanho.mudanca_categoria.confirmar', tipo: 'confirmacao', descricao: 'Muda a categoria de cabeças de um grupo (linhas com lote_id, categoria atual, categoria nova e quantidade).',
      rota: MANEJO, corpo_fixo: { tipo: MUDANCA_CATEGORIA }, permissao: perm('manejar', 'mudar_categoria_lotes'),
      recibo: recibo(TIPO_OPERACAO_REBANHO), auditoria: ['create'], emite: ['rebanho.categoria_mudada'],
    },
    {
      id: 'rebanho.morte.confirmar', tipo: 'confirmacao', descricao: 'Registra morte de cabeças num pasto (linhas com categoria, quantidade e causa).',
      rota: BAIXA, corpo_fixo: { tipo: MORTE }, permissao: perm('baixar', 'registrar_morte'),
      recibo: recibo(TIPO_OPERACAO_BAIXA), auditoria: ['create'], emite: ['rebanho.morte_registrada'],
    },
    {
      id: 'rebanho.abate.confirmar', tipo: 'confirmacao', descricao: 'Registra abate de cabeças de um pasto (linhas com categoria, quantidade, pesos e destino).',
      rota: BAIXA, corpo_fixo: { tipo: ABATE }, permissao: perm('baixar', 'registrar_abate'),
      recibo: recibo(TIPO_OPERACAO_BAIXA), auditoria: ['create'], emite: ['rebanho.abate_registrado'],
    },
  ],
  // D-PROD-808: os seis gravam o mesmo registro (`EventoRebanho`); o que os separa é o tipo dele.
  // Pôr um identificador ou mudar de lote operacional também grava uma mudança de grupo, com `dados.comando`: não é de categoria.
  eventos: [
    { id: 'rebanho.transferido', descricao: 'Um grupo mudou de pasto.', entidade: 'EventoRebanho', origem: 'rebanho.transferencia.confirmar', onde: { campo: 'tipo', valor: 'TRANSFERENCIA' } },
    { id: 'rebanho.pesado', descricao: 'Um grupo foi pesado.', entidade: 'EventoRebanho', origem: 'rebanho.pesagem.confirmar', onde: { campo: 'tipo', valor: 'PESAGEM' } },
    { id: 'rebanho.nascido', descricao: 'Nasceram animais.', entidade: 'EventoRebanho', origem: 'rebanho.nascimento.confirmar', onde: { campo: 'tipo', valor: 'NASCIMENTO' } },
    { id: 'rebanho.categoria_mudada', descricao: 'Animais mudaram de categoria.', entidade: 'EventoRebanho', origem: 'rebanho.mudanca_categoria.confirmar', onde: { campo: 'tipo', valor: 'MUDANCA_CATEGORIA', sem: 'comando' } },
    { id: 'rebanho.morte_registrada', descricao: 'Animais morreram.', entidade: 'EventoRebanho', origem: 'rebanho.morte.confirmar', onde: { campo: 'tipo', valor: 'MORTE' } },
    { id: 'rebanho.abate_registrado', descricao: 'Animais foram abatidos.', entidade: 'EventoRebanho', origem: 'rebanho.abate.confirmar', onde: { campo: 'tipo', valor: 'ABATE' } },
  ],
  // D-PROD-753: como a conversa conhece este módulo. Tipo, obrigatório e limites dos campos vêm do schema da rota.
  conversa: {
    nomes: { 'pt-BR': 'Rebanho', en: 'Herd' },
    sinonimos: { 'pt-BR': ['gado', 'boi', 'vaca', 'bezerro'] },
    operacoes: {
      'rebanho.transferencia.confirmar': { nomes: { 'pt-BR': 'Transferência de pasto', en: 'Pasture transfer' }, sinonimos: { 'pt-BR': ['mudar de pasto', 'mover gado', 'transferir'] } },
      'rebanho.pesagem.confirmar': { nomes: { 'pt-BR': 'Pesagem', en: 'Weighing' }, sinonimos: { 'pt-BR': ['pesei', 'pesar'] } },
      'rebanho.nascimento.confirmar': { nomes: { 'pt-BR': 'Nascimento', en: 'Birth' }, sinonimos: { 'pt-BR': ['nasceu', 'nasceram'] } },
      'rebanho.mudanca_categoria.confirmar': { nomes: { 'pt-BR': 'Mudança de categoria', en: 'Category change' } },
      'rebanho.morte.confirmar': { nomes: { 'pt-BR': 'Morte', en: 'Death' }, sinonimos: { 'pt-BR': ['morreu', 'morreram'] } },
      'rebanho.abate.confirmar': { nomes: { 'pt-BR': 'Abate', en: 'Slaughter' }, sinonimos: { 'pt-BR': ['abati', 'abater'] } },
    },
  },
});
