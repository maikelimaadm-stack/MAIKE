/**
 * Catálogo do sistema — módulo Máquinas e veículos (D-PROD-752).
 *
 * Só consultas. Cadastrar a máquina continua em `cadastros.bem.criar`. O diário e a entrada da máquina no serviço ficam de
 * fora até a rota permitir: o corpo não recebe a empresa (ela vem do serviço). O código `bem_patrimonial` é do Abastecimento.
 */

import { leitura } from '../contratoCatalogo.js';

/** @param {[string, string] | null} guarda @param {Array<[string, string]>} exige */
const perm = (guarda, exige) => ({ guarda, exige });
const verBens = perm(['patrimonioBens', 'ver'], [['PATRIMONIO_BENS', 'visualizar']]);
const verAtividade = perm(['lancarAtividade', 'ver'], [['LANCAR_ATIVIDADE', 'visualizar']]);

/** @type {import('../contratoCatalogo.js').ModuloDeclarado} */
export const MODULO_MAQUINAS = Object.freeze({
  id: 'maquinas',
  nome: 'Máquinas e veículos',
  versao: 1,
  descricao: 'As máquinas, veículos e implementos da fazenda, em que serviço cada um está e o diário de trabalho.',
  dados: [
    { entidade: 'BemPatrimonial', descricao: 'Máquina, veículo, implemento ou outro bem: nome, frota, tipo, medidor e situação.' },
    { entidade: 'MaquinaServico', descricao: 'Uma máquina dentro de um serviço, com o implemento e o operador.' },
    { entidade: 'DiarioMaquina', descricao: 'Um registro do dia da máquina: horas, medidor, área feita, parada, calda ou abastecimento.' },
  ],
  operacoes: [
    leitura('maquinas.consultar', 'Lista máquinas, veículos e implementos, com id. Aceita busca por nome (q), tipo_id e ativo.', '/bens-patrimoniais', verBens),
    leitura('maquinas.detalhar', 'Uma máquina ou bem, com todos os dados do cadastro.', '/bens-patrimoniais/:id', verBens),
    // D-PROD-871: a mesma lista do campo Responsável na tela, só com quem está ativo.
    leitura('maquinas.responsaveis.consultar', 'Usuários que podem ser o responsavel_usuario_id de uma máquina ou manutenção; busca em q.', '/bens-patrimoniais-opcoes/responsaveis', verBens),
    leitura('maquinas.em_servico.consultar', 'Máquinas nos serviços em andamento, com implemento e operador.', '/processos-area/maquinas-servico', verAtividade),
    leitura('maquinas.diario.consultar', 'O diário das máquinas num serviço (servico_id ou maquina_servico_id): horas, medidor, área feita e paradas.', '/processos-area/diario-maquina', verAtividade),
  ],
  eventos: [],
  // D-PROD-753: como a conversa conhece este módulo. Tipo, obrigatório e limites dos campos vêm do schema da rota.
  conversa: {
    nomes: { 'pt-BR': 'Máquinas', en: 'Machines' },
    sinonimos: { 'pt-BR': ['trator', 'caminhão'] },
    operacoes: {},
  },
});
