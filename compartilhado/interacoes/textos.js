/** Interações — textos de reserva em português. Cada idioma entrega o próprio dicionário com as mesmas chaves (D-PROD-753). */
export const TEXTOS = Object.freeze({
  sem_vinculo: 'Este número ainda não está ligado a uma conta. No sistema, abra Minha conta, peça o código do WhatsApp e envie aqui.',
  codigo_recusado: 'Este código não vale mais. Peça outro em Minha conta.',
  vinculo_feito: 'Pronto, este número está ligado à sua conta.',
  acesso_encerrado: 'O acesso desta conta pelo WhatsApp está encerrado. Para voltar, abra Minha conta no sistema e peça outro código.',
  escolha_empresa: 'Em qual empresa?',
  empresa_escolhida: 'Certo. Daqui em diante, os registros vão para {empresa}. Para mudar, escreva "Trocar empresa".', trocar_empresa: 'Trocar empresa',
  avisos_titulo: '*Avisos do sistema*', avisos_mais: 'E mais {quantos} em Avisos, no sistema.', avisos_como_parar: 'Para não receber mais por aqui, escreva "Parar avisos".',
  parar_avisos: 'Parar avisos', ligar_avisos: 'Ligar avisos',
  avisos_parados: 'Certo, não mando mais avisos por aqui. Eles continuam em Avisos, no sistema.', avisos_ligados: 'Certo, os avisos do sistema também vão chegar por aqui. Para parar, escreva "Parar avisos".',
  nao_suportada: 'Ainda não consigo ler esse tipo de mensagem. Envie em texto, foto, PDF, planilha ou áudio.',
  operacao_bloqueada: 'Isso ainda não pode ser feito pela conversa. Use a tela do sistema.',
  sem_permissao: 'Você não tem permissão para fazer isso.',
  confira: 'Confira antes de gravar:',
  confirmar: 'Confirmar', corrigir: 'Corrigir', cancelar: 'Cancelar',
  feita: 'Gravado.', cancelada: 'Cancelado. Nada foi gravado.', diga_a_correcao: 'O que preciso corrigir?',
  proposta_nao_encontrada: 'Não achei esse pedido. Escreva de novo o que você quer registrar.',
  proposta_de_outra_empresa: 'Esse pedido era de outra empresa. Nada foi gravado.',
  proposta_antiga: 'Esse pedido foi trocado por um mais novo. Use os botões da última mensagem.',
  proposta_vencida: 'Esse pedido venceu. Escreva de novo e eu preparo outro.',
  ja_confirmada: 'Esse pedido já foi confirmado. Não gravei de novo.', ja_cancelada: 'Esse pedido já estava cancelado.',
  resultado_incerto: 'Não consegui saber se o registro foi gravado. Confira na tela antes de repetir.',
  recusada: 'O sistema não aceitou: {motivo}', falha: 'Não consegui responder agora. Nada foi gravado.',
});
/** @param {Record<string, string>} textos @param {string} codigo @param {Record<string, string>} [dados] */
export const dizer = (textos, codigo, dados = {}) => (textos[codigo] ?? TEXTOS[/** @type {keyof typeof TEXTOS} */ (codigo)] ?? TEXTOS.falha).replace(/\{(\w+)\}/g, (_, k) => dados[k] ?? '');
