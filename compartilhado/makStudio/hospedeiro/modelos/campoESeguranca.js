/** Modelos de campo e de segurança: visita técnica, ocorrência, controle de chuva e controle de pragas. Só dados. */
import { DATA, FILTRO, FOTOS, NUMERO, OBRIGATORIO, OBS, POSICAO, RESPONSAVEL, campo, etapas, modelo, opcoes, quando, soCom } from './pecas.js';

const AREA = campo('vinculo', 'area', 'Área ou pasto', { alvo: 'area', pesquisa: true });

export const VISITA_TECNICA = modelo({
  id: 'visita-tecnica', nome: 'Visita técnica', plural: 'Visitas técnicas', icone: 'mapa', categoria: 'operacao', palavras: ['visita tecnica', 'visitas tecnicas'], novo: 'Nova visita',
  descricao: 'A visita do agrônomo, do veterinário ou do consultor: o que foi visto, o que ele recomendou e até quando fazer.',
  titulo: 'numero tecnico',
  campos: [
    NUMERO, DATA,
    campo('vinculo', 'tecnico', 'Técnico', { alvo: 'parceiro', obrigatorio: true, pesquisa: true }),
    campo('lista', 'motivo', 'Motivo', { ...OBRIGATORIO, ...FILTRO, ...opcoes('Rotina', 'Problema na lavoura', 'Problema no rebanho', 'Compra ou venda', 'Outro') }),
    campo('texto_curto', 'qual', 'Qual motivo', { obrigatorio: true, visivel_se: quando('motivo', 'igual', 'o_outro') }),
    AREA, RESPONSAVEL,
    campo('texto_longo', 'visto', 'O que foi visto', OBRIGATORIO),
    campo('texto_longo', 'recomendacao', 'Recomendação'),
    campo('data', 'prazo', 'Fazer até', { ordenavel: true }),
    campo('situacao', 'etapa', 'Etapa', { ...FILTRO, ...opcoes('A fazer|amarelo', 'Fazendo|azul', 'Feito|verde') }),
    FOTOS, POSICAO, campo('assinatura', 'assinatura', 'Assinatura do técnico'), OBS,
  ],
  secoes: { Visita: 'numero data|tecnico responsavel|motivo qual|area', Recomendação: 'visto|recomendacao|prazo etapa', Registro: 'fotos|posicao|assinatura|obs' },
  colunas: 'numero data tecnico motivo area prazo etapa', filtros: 'data etapa motivo',
  fluxo: { etapas: etapas('etapa', 'a_fazer', 'feito') },
  regras: [['recusar', quando('prazo', 'menor', '=data'), 'O prazo não pode ser antes da visita']],
});

export const OCORRENCIA = modelo({
  id: 'ocorrencia', nome: 'Ocorrência', plural: 'Ocorrências', icone: 'administracao', categoria: 'seguranca', palavras: ['ocorrencia', 'ocorrencias'], novo: 'Nova ocorrência',
  descricao: 'Acidente, quase acidente, furto, incêndio ou animal solto: o que houve, a gravidade e o que foi feito.',
  titulo: 'numero tipo',
  campos: [
    NUMERO, DATA, campo('hora', 'hora', 'Hora', { padrao: 'agora' }),
    campo('lista', 'tipo', 'O que foi', { ...OBRIGATORIO, ...FILTRO, ...opcoes('Acidente', 'Quase acidente', 'Animal solto ou ferido', 'Máquina ou veículo', 'Furto ou invasão', 'Incêndio', 'Outro') }),
    campo('lista', 'gravidade', 'Gravidade', { ...OBRIGATORIO, ...FILTRO, ...opcoes('Baixa|verde', 'Média|amarelo', 'Alta|vermelho') }),
    campo('texto_curto', 'local', 'Onde foi', { obrigatorio: true, pesquisa: true }), AREA, RESPONSAVEL,
    campo('texto_longo', 'relato', 'O que aconteceu', OBRIGATORIO),
    campo('sim_nao', 'ferido', 'Alguém se feriu', OBRIGATORIO),
    campo('texto_longo', 'socorro', 'Como foi o atendimento', { obrigatorio: true, visivel_se: quando('ferido', 'igual', true) }),
    campo('texto_longo', 'providencia', 'O que foi feito'),
    campo('situacao', 'etapa', 'Etapa', { ...FILTRO, ...opcoes('Aberta|vermelho', 'Em análise|amarelo', 'Resolvida|verde') }),
    FOTOS, POSICAO, OBS,
  ],
  secoes: { Ocorrência: 'numero data|hora tipo|gravidade ferido|local area|responsavel', Relato: 'relato|socorro|providencia|etapa', Registro: 'fotos|posicao|obs' },
  colunas: 'numero data tipo gravidade local responsavel etapa', filtros: 'data etapa gravidade tipo',
  fluxo: { etapas: etapas('etapa', 'aberta', 'resolvida') },
  regras: [['avisar', quando('gravidade', 'igual', 'o_alta'), 'Ocorrência grave: avise o responsável agora'], soCom('resolvida', 'providencia', 'Escreva o que foi feito antes de dar como resolvida')],
});

export const CONTROLE_DE_CHUVA = modelo({
  id: 'controle-de-chuva', nome: 'Controle de chuva', plural: 'Controle de chuva', icone: 'mapa', categoria: 'operacao', palavras: ['chuva', 'chuvas', 'pluviometro', 'pluviometros'], novo: 'Lançar chuva',
  descricao: 'Quantos milímetros choveu em cada ponto, dia a dia, com o total do período.',
  titulo: 'local data',
  campos: [
    DATA, campo('texto_curto', 'local', 'Pluviômetro', { obrigatorio: true, pesquisa: true, filtro: true, ajuda: 'O nome ou o lugar do pluviômetro. Use sempre o mesmo.' }),
    campo('vinculo', 'setor', 'Setor', { alvo: 'setor' }),
    campo('decimal', 'chuva', 'Chuva (mm)', { obrigatorio: true, casas: 1, minimo: '0', maximo: '600', ordenavel: true }),
    campo('sim_nao', 'granizo', 'Teve granizo'), campo('sim_nao', 'vento', 'Teve vento forte'), RESPONSAVEL, { ...FOTOS, limite: 3 }, OBS,
  ],
  secoes: { Chuva: 'data local|chuva setor|granizo vento|responsavel', Registro: 'fotos|obs' },
  colunas: 'data local setor chuva granizo vento', filtros: 'data local', totais: 'chuva', lista: { calendario_por: 'c_data' },
  regras: [['avisar', quando('chuva', 'maior', '150'), 'Chuva acima de 150 mm: confira a medida']],
});

export const CONTROLE_DE_PRAGAS = modelo({
  id: 'controle-de-pragas', nome: 'Controle de pragas', plural: 'Controle de pragas', icone: 'manejo', categoria: 'operacao', palavras: ['praga', 'pragas'], novo: 'Nova vistoria',
  descricao: 'A praga achada em cada área, o quanto ela atacou, o que aplicar e se já foi tratada.',
  titulo: 'praga area',
  campos: [
    NUMERO, DATA, { ...AREA, obrigatorio: true }, campo('texto_curto', 'cultura', 'Cultura', { pesquisa: true }), RESPONSAVEL,
    campo('lista', 'praga', 'Praga', { ...OBRIGATORIO, ...FILTRO, ...opcoes('Lagarta', 'Percevejo', 'Cigarrinha', 'Pulgão', 'Mosca-branca', 'Formiga', 'Cupim', 'Ferrugem', 'Planta daninha', 'Outra') }),
    campo('texto_curto', 'qual', 'Qual praga', { obrigatorio: true, visivel_se: quando('praga', 'igual', 'o_outra') }),
    campo('lista', 'nivel', 'Infestação', { ...OBRIGATORIO, ...FILTRO, ...opcoes('Baixa|verde', 'Média|amarelo', 'Alta|vermelho') }),
    campo('inteiro', 'avaliadas', 'Plantas olhadas', { minimo: '1' }), campo('inteiro', 'atacadas', 'Plantas com praga', { minimo: '0' }),
    campo('formula', 'ataque', 'Plantas atacadas (%)', { casas: 1, ordenavel: true, formula: { op: 'multiplicar', args: [{ op: 'dividir', args: [{ campo: 'c_atacadas' }, { campo: 'c_avaliadas' }] }, { valor: '100' }] } }),
    campo('sim_nao', 'aplicar', 'Precisa aplicar produto', OBRIGATORIO),
    campo('vinculo', 'produto', 'Produto', { alvo: 'produto', visivel_se: quando('aplicar', 'igual', true) }),
    campo('texto_curto', 'dose', 'Dose', { visivel_se: quando('aplicar', 'igual', true), ajuda: 'Siga a receita do agrônomo.' }),
    campo('situacao', 'etapa', 'Etapa', { ...FILTRO, ...opcoes('Encontrada|vermelho', 'Em tratamento|amarelo', 'Controlada|verde') }),
    FOTOS, POSICAO, OBS,
  ],
  secoes: { Vistoria: 'numero data|area cultura|praga qual|nivel responsavel|avaliadas atacadas|ataque', Tratamento: 'aplicar|produto dose|etapa', Registro: 'fotos|posicao|obs' },
  colunas: 'numero data area praga nivel ataque produto etapa', filtros: 'data etapa praga nivel',
  fluxo: { etapas: etapas('etapa', 'encontrada', 'controlada') },
  regras: [
    ['recusar', quando('atacadas', 'maior', '=avaliadas'), 'Há mais plantas com praga do que plantas olhadas'],
    ['avisar', quando('nivel', 'igual', 'o_alta'), 'Infestação alta: avise o agrônomo'],
  ],
});
