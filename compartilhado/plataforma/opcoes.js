/**
 * Os nomes das opções gravadas em código (`PAGAR`, `TANQUE_CHEIO`), para o que sai do servidor já escrito: o arquivo exportado,
 * o texto do aviso e o resumo da conversa. A tela traduz os mesmos nomes no idioma dela (`src/domain/makAutomacoes/palavras.js`).
 */
const NOMES = Object.freeze(/** @type {Record<string, string>} */ ({
  PAGAR: 'A pagar', RECEBER: 'A receber', ABERTO: 'Aberto', PARCIAL: 'Parcial', QUITADO: 'Quitado', SALDO_ABERTURA: 'Saldo inicial', ENTRADA: 'Entrada', TRANSFERENCIA: 'Transferência',
  MORTE: 'Morte', ABATE: 'Abate', NASCIMENTO: 'Nascimento', PESAGEM: 'Pesagem', MUDANCA_CATEGORIA: 'Mudança de categoria', JUNCAO: 'Junção de grupos', BENFEITORIA: 'Benfeitoria',
  MAQUINA: 'Máquina', VEICULO: 'Veículo', IMPLEMENTO: 'Implemento', EQUIPAMENTO: 'Equipamento', OUTRO: 'Outro', ESTOQUE: 'Do estoque', EXTERNO: 'De fora', HORIMETRO: 'Horímetro',
  ODOMETRO: 'Odômetro', CICLOS: 'Ciclos', SEM_MEDIDOR: 'Sem medidor', LITROS_POR_HORA: 'Litros por hora', KG_POR_HORA: 'Quilos por hora', KM_POR_LITRO: 'Km por litro',
  KM_POR_KG: 'Km por quilo', TANQUE_CHEIO: 'Tanque cheio', ESTIMADO: 'Estimado', dia: 'Dia de trabalho', deslocamento: 'Deslocamento', troca_implemento: 'Troca de implemento',
  parada: 'Parada', abastecimento: 'Abastecimento', manutencao: 'Manutenção', insumos: 'Insumos', PREVENTIVA: 'Preventiva', CORRETIVA: 'Corretiva', ABERTA: 'Aberta',
  CONCLUIDA: 'Concluída', EM_DIA: 'Em dia', PROXIMO: 'Perto de vencer', VENCIDO: 'Vencido', ENTROU: 'Entrou', SAIU: 'Saiu',
  VAZIO: 'Vazio', ADEQUADO: 'Adequado', CHEIO: 'Cheio', BOA: 'Boa', REPARO: 'Precisa de reparo', QUEBRADA: 'Quebrada', NADA: 'Nada', LIMPAR: 'Limpar', CONSERTAR: 'Consertar',
  MAIS_ANIMAIS: 'Mais animais', PASTO_FRACO: 'Pasto fraco', PERDA: 'Perda', AGUA_LONGE: 'Água longe', PASTO_BOM: 'Pasto bom', COCHO_RUIM: 'Cocho ruim', GADO_SAIU: 'O gado saiu',
  COMPRA: 'Compra', VENDA: 'Venda', GASTO: 'Gasto', RECEITA: 'Receita', HORA: 'Hora', DIARIA: 'Diária', CONCLUIDO: 'Concluído', CANCELADO: 'Cancelado', RAPADO: 'Rapado', DESCANSO: 'Em descanso', PRONTO: 'Pronto', PASSOU: 'Passou do ponto',
}));
/** Os códigos com nome próprio. */
export const OPCOES_COM_NOME = Object.freeze(Object.keys(NOMES));
/** Só para mostrar: o que se guarda e se compara é o valor gravado. A opção que a pessoa escreveu fica como está. @param {unknown} v @param {{ opcoes_da_pessoa?: boolean }|null} [campo] @returns {string} */
export const nomeDaOpcao = (v, campo = null) => {
  const s = String(v ?? '');
  if (campo?.opcoes_da_pessoa) return s;
  if (Object.hasOwn(NOMES, s)) return NOMES[s];
  if (!/^[A-Z][A-Z_]{3,}$/.test(s)) return s;
  const limpo = s.replace(/_/g, ' ').toLowerCase();
  return limpo.charAt(0).toUpperCase() + limpo.slice(1);
};
