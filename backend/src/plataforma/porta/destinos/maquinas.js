/**
 * Importar máquinas, veículos e implementos: a operação é a do cadastro de bens. O tipo (trator, caminhonete…) tem de
 * existir; é ele que diz quais campos valem e se o medidor é obrigatório.
 */
import { chaveDoTexto, listaDeNomes } from '../../../../../compartilhado/plataforma/importador/index.js';
import { aquisicaoDoCorpo, escalaresDoCorpo } from '../../../modules/patrimonio/bemPatrimonialRegras.js';
import { garantirCatalogoPadrao } from '../../../modules/patrimonio/patrimonioCatalogoPadrao.js';
import { FAIXA_ANO_FABRICACAO, FAIXA_ANO_MODELO, MEDIDOR_OBRIGATORIO, MEDIDOR_PROIBIDO, ROTULO_NATUREZA, campoAplicavel, regraDoMedidor } from '../../../modules/patrimonio/patrimonioDominio.js';
import { TETO_DE_CADASTROS, comARegraDoCadastro, mesmo, mudarPelaTela, nomeParecido, osQueExistem, porChave } from './comum.js';
import { desfazerPelaTela } from './desfazer.js';

const DA_AQUISICAO = ['data_aquisicao', 'valor_aquisicao'];
const INTEIROS = ['ano_fabricacao', 'ano_modelo'];

/** @param {any} b */
const chaves = (b) => {
  const placa = String(b.placa ?? '').replace(/[\s-]/g, '').toUpperCase();
  const chassi = String(b.chassi ?? '').replace(/\s/g, '').toUpperCase();
  const frota = String(b.codigo_frota ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  const serie = chaveDoTexto(b.numero_serie);
  return [
    ...mesmo('frota', 'mesmo código de frota', frota), ...mesmo('placa', 'mesma placa', placa), ...mesmo('chassi', 'mesmo chassi', chassi),
    ...(serie ? [{ chave: `serie=${serie}`, nome: 'mesmo número de série', forca: /** @type {const} */ ('parecida') }] : []), ...nomeParecido(b.nome, { frota, placa, chassi, serie }),
  ];
};

/** Os campos da máquina como o cadastro os recebe, sem o tipo e sem o medidor. @param {Record<string, any>} v */
const corpoDoBem = (v) => {
  const [aquisicao, resto] = [/** @type {Record<string, any>} */ ({}), /** @type {Record<string, any>} */ ({})];
  for (const [c, x] of Object.entries(v)) if (DA_AQUISICAO.includes(c)) aquisicao[c] = x; else resto[c] = INTEIROS.includes(c) ? Number(x) : x;
  return { ...resto, ...(Object.keys(aquisicao).length ? { aquisicao } : {}) };
};

export const DESTINO_MAQUINAS = Object.freeze({
  id: 'maquinas',
  nome: 'Máquinas e veículos',
  operacao: 'cadastros.bem.criar',
  cadastro: 'bem_patrimonial',
  campos: [
    { id: 'nome', nome: 'Nome da máquina', tipo: 'texto', obrigatorio: true, maximo_de_letras: 120, sinonimos: ['Nome', 'Máquina', 'Equipamento', 'Veículo', 'Bem', 'Descrição do bem', 'Descrição', 'Identificação', 'Implemento', 'Machine', 'Name', 'Nombre', 'Máquina/Equipamento'] },
    { id: 'tipo', nome: 'Tipo', tipo: 'opcao', obrigatorio: true, sinonimos: ['Tipo de máquina', 'Tipo de bem', 'Tipo de equipamento', 'Espécie', 'Classe', 'Categoria', 'Type'] },
    { id: 'codigo_frota', nome: 'Código de frota', tipo: 'codigo', maximo_de_letras: 16, sinonimos: ['Frota', 'Nº frota', 'Número da frota', 'Prefixo', 'Patrimônio', 'Nº patrimônio', 'Código', 'Cód', 'Fleet number'] },
    { id: 'marca', nome: 'Marca', tipo: 'texto', maximo_de_letras: 80, sinonimos: ['Fabricante', 'Brand'] },
    { id: 'modelo', nome: 'Modelo', tipo: 'texto', maximo_de_letras: 80, sinonimos: ['Model'] },
    { id: 'ano_fabricacao', nome: 'Ano de fabricação', tipo: 'inteiro', minimo: String(FAIXA_ANO_FABRICACAO.min), maximo: String(FAIXA_ANO_FABRICACAO.max), sinonimos: ['Ano', 'Ano fab', 'Ano fabricação', 'Year', 'Año'] },
    { id: 'ano_modelo', nome: 'Ano do modelo', tipo: 'inteiro', minimo: String(FAIXA_ANO_MODELO.min), maximo: String(FAIXA_ANO_MODELO.max), sinonimos: ['Ano modelo', 'Ano mod'] },
    { id: 'numero_serie', nome: 'Número de série', tipo: 'codigo', maximo_de_letras: 40, sinonimos: ['Série', 'Nº série', 'Nº de série', 'Serial'] },
    { id: 'chassi', nome: 'Chassi', tipo: 'codigo', maximo_de_letras: 32, sinonimos: ['Nº chassi', 'VIN'] },
    { id: 'placa', nome: 'Placa', tipo: 'codigo', maximo_de_letras: 16, sinonimos: ['Placa do veículo', 'License plate'] },
    { id: 'placa_uf', nome: 'UF da placa', tipo: 'codigo', maximo_de_letras: 4, sinonimos: ['UF', 'Estado da placa'] },
    { id: 'renavam', nome: 'RENAVAM', tipo: 'codigo', maximo_de_letras: 16 },
    { id: 'potencia_cv', nome: 'Potência (CV)', tipo: 'decimal', casas: 4, minimo: '0', maximo: '9999999999', sinonimos: ['Potência', 'CV', 'Potência em CV'] },
    { id: 'propriedade', nome: 'Propriedade', tipo: 'opcao', sinonimos: ['Próprio ou terceiro'] },
    { id: 'medidor', nome: 'Tipo de medidor', tipo: 'opcao', sinonimos: ['Medidor', 'Controle por', 'Horímetro ou odômetro'] },
    { id: 'leitura_inicial', nome: 'Leitura do medidor', tipo: 'decimal', casas: 4, minimo: '0', maximo: '9999999999', sinonimos: ['Horímetro', 'Odômetro', 'Hodômetro', 'Horímetro atual', 'KM', 'KM atual', 'Horas', 'Leitura', 'Leitura atual', 'Leitura inicial'] },
    { id: 'data_leitura', nome: 'Data da leitura', tipo: 'data', sinonimos: ['Data do horímetro', 'Data do medidor', 'Data da última leitura'] },
    { id: 'data_aquisicao', nome: 'Data de aquisição', tipo: 'data', ate_hoje: true, sinonimos: ['Data de compra', 'Data da compra', 'Aquisição', 'Purchase date'] },
    { id: 'valor_aquisicao', nome: 'Valor de aquisição', tipo: 'dinheiro', casas: 2, minimo: '0', maximo: '99999999999999', sinonimos: ['Valor de compra', 'Valor da compra', 'Valor', 'Preço', 'Valor do bem'] },
    { id: 'custo_uso_unitario', nome: 'Custo por hora ou km', tipo: 'dinheiro', casas: 4, minimo: '0', maximo: '9999999999', sinonimos: ['Custo por hora', 'Custo hora', 'Custo por km', 'Custo de uso'] },
    { id: 'observacoes', nome: 'Observações', tipo: 'texto', maximo_de_letras: 2000, sinonimos: ['Observação', 'Obs', 'Notas', 'Notes'] },
  ],
  fora: [{ sinonimos: ['ID', 'Depreciação', 'Vida útil', 'Valor residual', 'Tanque', 'Combustível', 'Responsável'], motivo: 'este dado se preenche depois, no cadastro do bem' }],
  /** O catálogo padrão de tipos nasce no primeiro uso, como na tela de bens. @param {any} contexto */
  preparar: async (contexto) => { await garantirCatalogoPadrao(contexto); },
  /** @param {any} db @param {import('./comum.js').Onde} onde */
  listas: async (db, { clienteId }) => {
    const tipos = await db.tipoPatrimonial.findMany({ where: { cliente_id: clienteId, ativo: true, familia: { ativo: true } }, select: { id: true, nome: true, codigo: true, familia: { select: { natureza: true } } }, orderBy: { nome: 'asc' } });
    return {
      tipo: listaDeNomes(tipos.map((/** @type {any} */ t) => ({ valor: { id: t.id, natureza: t.familia.natureza }, nomes: [t.nome, t.codigo] }))),
      propriedade: listaDeNomes([{ valor: 'PROPRIO', nomes: ['Próprio', 'Própria'] }, { valor: 'TERCEIRO', nomes: ['Terceiro', 'De terceiro', 'Terceiros'] }, { valor: 'ARRENDADO', nomes: ['Arrendado', 'Arrendada', 'Alugado', 'Alugada'] }, { valor: 'CEDIDO', nomes: ['Cedido', 'Cedida'] }]),
      medidor: listaDeNomes([{ valor: 'HORIMETRO', nomes: ['Horímetro', 'Horas', 'Hora', 'H'] }, { valor: 'ODOMETRO', nomes: ['Odômetro', 'Hodômetro', 'KM', 'Quilômetros', 'Quilometragem'] }, { valor: 'CICLOS', nomes: ['Ciclos'] }, { valor: 'SEM_MEDIDOR', nomes: ['Sem medidor', 'Nenhum', 'Não tem'] }]),
    };
  },
  /** @param {any} db @param {import('./comum.js').Onde} onde */
  existentes: async (db, { clienteId, empresaId }) => porChave(
    await db.bemPatrimonial.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId }, select: { id: true, nome: true, numero: true, codigo_frota: true, placa: true, chassi: true, numero_serie: true }, take: TETO_DE_CADASTROS }),
    chaves, (b) => `nº ${b.numero}`,
  ),
  /** @param {any} db @param {import('./comum.js').Onde} onde @param {string[]} recibos */
  gravados: (db, onde, recibos) => osQueExistem(db.bemPatrimonial, onde, recibos),
  chaves,
  desfazer: desfazerPelaTela({ tabela: 'bemPatrimonial', url: '/bens-patrimoniais', tela: 'PATRIMONIO_BENS', versaoNoEndereco: true }),
  mudar: mudarPelaTela({
    url: '/bens-patrimoniais', telas: ['PATRIMONIO_BENS'], tabela: 'bemPatrimonial', nome: 'nome', identifica: ['nome', 'codigo_frota', 'placa', 'chassi'], comVersao: true,
    // A leitura do medidor tem história, e a compra é um conjunto (valor, garantia, fornecedor): nenhum dos dois se troca por cima.
    montar: ({ tipo, medidor, leitura_inicial: leitura, data_leitura: quando, data_aquisicao: compra, valor_aquisicao: valor, ...resto }) => {
      const corpo = { ...(tipo ? { tipo_id: tipo.id } : {}), ...corpoDoBem(resto) };
      const avisos = [
        ...(medidor || leitura !== undefined || quando ? ['o medidor não muda pela planilha; a leitura entra pelo diário ou pelo abastecimento'] : []),
        ...(compra !== undefined || valor !== undefined ? ['a compra não muda pela planilha; mude na ficha da máquina'] : []),
      ];
      // Como o cadastro guarda ("ABC1D23", e não "abc-1d23"): é assim que se sabe o que já está igual.
      const { valor: escalares, erros } = comARegraDoCadastro(() => escalaresDoCorpo(corpo));
      return { corpo: { ...corpo, ...escalares }, erros, avisos };
    },
  }),
  /** @param {Record<string, any>} v @param {{ hoje: string }} contexto @param {ReadonlySet<string>} [dePadrao] os que vieram de "igual para todas as linhas" */
  montar: (v, contexto, dePadrao = new Set()) => {
    const { tipo, medidor: medidorDito, leitura_inicial: leitura, data_leitura: quandoDito, ...resto } = v;
    const natureza = tipo.natureza;
    // "Horímetro" e a data ditos para todas valem para quem tem leitura; a linha sem leitura segue sem medidor.
    const semLeitura = leitura === undefined && (!medidorDito || dePadrao.has('medidor')) && (!quandoDito || dePadrao.has('data_leitura'));
    const regra = regraDoMedidor(natureza);
    const medidor = semLeitura && (medidorDito !== 'SEM_MEDIDOR' || regra === MEDIDOR_PROIBIDO) ? undefined : medidorDito;
    const quando = semLeitura ? undefined : quandoDito;
    const naoVale = (/** @type {string} */ campo) => ({ campo, mensagem: `não se aplica a "${ROTULO_NATUREZA[/** @type {keyof typeof ROTULO_NATUREZA} */ (natureza)] ?? natureza}"` });
    /** @type {Array<{ campo: string|null, mensagem: string }>} */
    const erros = Object.keys(resto).filter((c) => !campoAplicavel(natureza, c)).map(naoVale);
    const avisos = [];
    /** @type {Record<string, any>} */
    const corpo = { tipo_id: tipo.id, ...corpoDoBem(resto) };

    if (medidor || leitura !== undefined || quando) {
      if (regra === MEDIDOR_PROIBIDO) erros.push(naoVale(medidor ? 'medidor' : 'leitura_inicial'));
      else if (!medidor) erros.push({ campo: 'medidor', mensagem: 'há leitura, mas falta dizer se é horímetro ou odômetro' });
      else if (medidor === 'SEM_MEDIDOR') { if (leitura !== undefined) erros.push({ campo: 'leitura_inicial', mensagem: 'a máquina está como "sem medidor" e tem leitura' }); } else if (leitura === undefined) erros.push({ campo: 'leitura_inicial', mensagem: 'falta a leitura do medidor' });
      else if (!quando) erros.push({ campo: 'data_leitura', mensagem: 'falta a data da leitura; pode ser uma só para todas as linhas' });
      else if (quando > contexto.hoje) erros.push({ campo: 'data_leitura', mensagem: 'a data da leitura é depois de hoje' });
      if (medidor) corpo.medidor = medidor === 'SEM_MEDIDOR' ? { tipo: medidor } : { tipo: medidor, leitura_inicial: leitura, data_leitura: quando };
    } else if (regra === MEDIDOR_OBRIGATORIO) {
      corpo.medidor = { tipo: 'SEM_MEDIDOR' };
      avisos.push('sem medidor na planilha: entra como "sem medidor", e dá para trocar depois no cadastro');
    }
    const daRegra = erros.length ? [] : comARegraDoCadastro(() => { escalaresDoCorpo(corpo); aquisicaoDoCorpo(corpo.aquisicao); }).erros;
    return { corpo, erros: [...erros, ...daRegra], avisos };
  },
});
