/**
 * D-PROD-626 — MAK IA P3: interpretação local do turno, sem IA e sem efeitos.
 *
 * Lê a fala (e as falas recentes) e devolve o envelope interno do pacote (contratos/turno.schema.json):
 * intenção canônica, domínios, entidades, proibições, o que falta e a relação com o turno anterior, mais a decisão
 * do servidor (efeito máximo, esforço e `confirmacao_valida: false` sempre). Nada aqui grava, chama a IA ou lê o
 * banco. A confirmação continua só no fluxo do cartão (o "sim" nunca confirma nada por aqui).
 */

/** As 19 intenções do contrato. */
export const INTENCOES = Object.freeze([
  'saudacao', 'resumo', 'orientacao', 'consulta', 'proibicao', 'simulacao', 'analise', 'preparar', 'esclarecer',
  'continuar', 'multitarefa', 'corrigir', 'reverter', 'automacao', 'externo', 'preferencia', 'politica', 'relato',
  'cancelar_previa',
]);

/** Intenções que podem chegar a uma prévia (cartão). Todas as outras são protegidas: zero efeito. */
export const INTENCOES_COM_PREVIA = Object.freeze(new Set(['preparar', 'continuar', 'multitarefa', 'corrigir', 'reverter', 'automacao', 'externo']));

const EFEITO = Object.freeze({
  saudacao: 'nenhum', resumo: 'leitura', orientacao: 'leitura', consulta: 'leitura', proibicao: 'nenhum',
  simulacao: 'leitura', analise: 'leitura', preparar: 'previa', esclarecer: 'leitura', continuar: 'previa',
  multitarefa: 'previa', corrigir: 'previa', reverter: 'previa', automacao: 'previa', externo: 'previa',
  preferencia: 'nenhum', politica: 'nenhum', relato: 'nenhum', cancelar_previa: 'nenhum',
});

const ESFORCO = Object.freeze({
  saudacao: 'baixo', resumo: 'baixo', orientacao: 'baixo', consulta: 'baixo', proibicao: 'baixo', simulacao: 'medio',
  analise: 'medio', preparar: 'medio', esclarecer: 'baixo', continuar: 'medio', multitarefa: 'alto', corrigir: 'alto',
  reverter: 'alto', automacao: 'medio', externo: 'medio', preferencia: 'baixo', politica: 'baixo', relato: 'baixo',
  cancelar_previa: 'baixo',
});

// ─── Nível 1: fala e vocabulário ─────────────────────────────────────────────

/** Minúsculas e sem acento, só para comparar (o texto original fica intacto nas entidades). */
export const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const UNIDADES = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300, quatrocentos: 400, quinhentos: 500, quinhentas: 500, seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900, mil: 1000 };

/**
 * Troca números por extenso por algarismos ("cento e noventa e quatro" → "194", "dois mil" → "2000").
 * Trabalha no texto sem acento. "um"/"uma" sozinhos ficam (são artigo); só viram número junto de outro número.
 * @param {string} t texto sem acento
 */
export const numerosPorExtenso = (t) => {
  const palavras = t.split(/(\s+|[,.;:!?])/).filter((x) => x !== '');
  const saida = [];
  for (let i = 0; i < palavras.length; ) {
    const p = palavras[i];
    if (!(p in UNIDADES)) { saida.push(p); i += 1; continue; }
    // Junta a sequência: número (e número)* com "mil" multiplicando.
    let total = 0; let parcial = 0; let j = i; let usadas = 0; let ultimo = i; const digitos = [];
    while (j < palavras.length) {
      const w = palavras[j];
      if (/^\s+$/.test(w)) { j += 1; continue; }
      if (w === 'e' && usadas > 0) { j += 1; continue; }
      if (!(w in UNIDADES)) break;
      if (w === 'mil') { total += (parcial || 1) * 1000; parcial = 0; } else { parcial += UNIDADES[w]; }
      digitos.push(UNIDADES[w]);
      usadas += 1; ultimo = j; j += 1;
    }
    const sozinhoArtigo = usadas === 1 && (p === 'um' || p === 'uma');
    if (sozinhoArtigo) { saida.push(p); i += 1; continue; }
    // "zero três" é código (03), não soma; o resto soma ("cento e noventa e quatro" = 194).
    const codigo = digitos[0] === 0 && digitos.length > 1 && digitos.every((d) => d < 10);
    saida.push(codigo ? digitos.join('') : String(total + parcial));
    i = ultimo + 1;
  }
  return saida.join('');
};

/**
 * Abreviações de mensagem e termos em espanhol comuns na fronteira, levados ao português só para comparar.
 * A ordem importa: expressões antes das palavras soltas.
 */
/** @type {Array<[RegExp, string]>} */
const LEXICO = [
  [/\bno\s+lo\s+confirm\w*/g, 'nao confirma'], [/\bno\s+(borr|elimin|toqu|mov)\w*/g, 'nao apague'], [/^no\s*,\s*/, 'nao, '], [/^no\b(?=\s+\w)/, 'nao'],
  [/\bavisame\b/g, 'me avisa'], [/\brecuerda\b/g, 'lembra'], [/\bprefiero\b/g, 'prefiro'], [/\bdeshac\w*/g, 'desfaz'], [/\bpide\b/g, 'pede'],
  [/\bcotizaci\w*/g, 'cotacao'], [/\bproveedor(es)?\b/g, 'fornecedor$1'], [/\bdijo\b/g, 'disse'], [/\bech(e|o|amos)\b/g, 'botei'], [/\bechale\b/g, 'bota'],
  [/\bcargu?e\b/g, 'coloquei'], [/\bcargo\b/g, 'lanco'], [/\bsegui\s+con\b/g, 'continuei com'], [/\bdesde\s+hoy\b/g, 'a partir de hoje'], [/\bnadie\b/g, 'ninguem'],
  [/\bhoy\b/g, 'hoje'], [/\bayer\b/g, 'ontem'], [/\bcuant([oa]s?)\b/g, 'quant$1'], [/\bcual(es)?\b/g, 'qual'], [/\bdonde\b/g, 'onde'], [/\btiene\b/g, 'tem'],
  [/\bmejor\b/g, 'melhor'], [/\brendimiento\b/g, 'rendimento'], [/\bresumen\b/g, 'resumo'], [/\bpotreros?\b/g, 'pasto'], [/\bganado\b/g, 'gado'],
  [/\bnovillos?\b/g, 'novilhos'], [/\btractor(es)?\b/g, 'trator'], [/\bgasoleo\b/g, 'diesel'], [/\bhectareas?\b/g, 'hectares'], [/\bvacunas?\b/g, 'vacinas'],
  [/\bcuenta(s)?\b/g, 'conta$1'], [/\bvenza\b/g, 'vencer'], [/\brastra\b/g, 'gradeacao'], [/\bme\s+queda\b/g, 'sobra'], [/\bsin\b/g, 'sem'], [/\botros\b/g, 'outros'],
  [/^si\s+(?=\w+\s)/, 'se '], [/\by\b/g, 'e'], [/\bdel\b/g, 'do'], [/\bal\b/g, 'no'], [/\ben\s+el\b/g, 'no'], [/\bpor\s+favor\b/g, ''],
  [/\bpasa\b/g, 'passa'], [/\bpantalla\b/g, 'tela'], [/\bqueda\b/g, 'fica'], [/\bvaquillonas?\b/g, 'novilhas'], [/^y\s+si\b/, 'e se'], [/\bterneros?\b/g, 'bezerro'], [/\bpuestero\b/g, 'capataz'], [/\bse\s+murio\b/g, 'morreu'],
  [/^el\s+/, 'o '], [/^la\s+/, 'a '], [/^e\s+si\s+/, 'e se '], [/\s*%/g, ' porcento'], [/\bpor\s+cento\b/g, 'porcento'], [/\bqdo\b/g, 'quando'], [/\bq\b/g, 'que'], [/\bpq\b/g, 'por que'], [/\bvc\b/g, 'voce'], [/\bmsg\b/g, 'mensagem'], [/\bqto\b/g, 'quanto'], [/\bqtas?\b/g, 'quantas'], [/\bp\/\s*/g, 'para '],
];

/** Texto para comparar: sem acento, números em algarismos, espaços simples, aspas tipográficas iguais. */
export const normalizarFala = (texto) => {
  let t = semAcento(texto).replace(/[“”«»]/g, '"').replace(/[‘’]/g, "'").replace(/[¿¡]/g, '').replace(/\s+/g, ' ').trim();
  for (const [re, por] of LEXICO) t = t.replace(re, por);
  return numerosPorExtenso(t).replace(/\s+/g, ' ').trim();
};

// ─── Entidades ───────────────────────────────────────────────────────────────

const PRODUTOS = /\b(diesel|gasolina|etanol|arla|oleo|graxa|sal( mineral)?|mineral|proteinado|racao|ureia|adubo|calcario|semente\w*|vacina\w*|ivermectina|herbicida|glifosato|milho|soja|silagem|feno|gasoleo)\b/g;
const CATEGORIAS = /\b(vacas?|bois?|garrotes?|novilh[oa]s?|bezerr[oa]s?|tour[oa]s?|matrizes?|cabecas?|animais|gado|reses?)\b/g;

/**
 * Entidades da fala, com o trecho como foi falado (origem "fala"). Separa código de máquina, pasto, volume, área,
 * dinheiro, data e porcentagem antes de qualquer conta (o "15" de "dia 15" não é litro).
 * @param {string} original
 */
export const extrairEntidades = (original) => {
  const n = normalizarFala(original);
  /** @type {Array<{ tipo: string, texto: string, origem: 'fala' }>} */
  const ents = [];
  const add = (tipo, texto) => { if (texto && !ents.some((e) => e.tipo === tipo && e.texto === texto)) ents.push({ tipo, texto: texto.trim(), origem: 'fala' }); };
  for (const m of n.matchAll(/\b(bh|km|jd|mf|nh|tr|cat)[\s-]?(\d{1,4})\b/g)) add(m[1] === 'km' ? 'pasto' : 'maquina', `${m[1].toUpperCase()}-${m[2]}`);
  for (const m of n.matchAll(/\b(pasto|piquete|invernada|manga|potrero)\s+(n[ou]?\s*)?([a-z]?\d{1,3}|[a-z][\w-]*)\b/g)) add('pasto', `${m[1]} ${m[3]}`);
  for (const m of n.matchAll(/\b(trator|caminhao|caminhonete|pulverizador|colheitadeira|plantadeira|grade)\b(\s+(amarelo|azul|verde|vermelho|novo|velho|\d+))?/g)) add('maquina', m[0]);
  for (const m of n.matchAll(/\bcocho\s*(\d+|[a-z]\w*)?/g)) add('cocho', m[0]);
  for (const m of n.matchAll(/\b(deposito|tanque|almoxarifado|galpao)\s+([a-z0-9][\w-]*)/g)) add('deposito', m[0]);
  for (const m of n.matchAll(PRODUTOS)) add('produto', m[0]);
  for (const m of n.matchAll(CATEGORIAS)) add('categoria', m[0]);
  for (const m of n.matchAll(/(\d+(?:[.,]\d+)?)\s*(litros?|l\b|lts?)/g)) add('volume_l', m[1]);
  for (const m of n.matchAll(/(\d+(?:[.,]\d+)?)\s*(ha|hectares?)\b/g)) add('area_ha', m[1]);
  for (const m of n.matchAll(/(\d+(?:[.,]\d+)?)\s*(sacos?|sacas?|kg|quilos?|toneladas?|t\b|arrobas?|@)/g)) add('quantidade', `${m[1]} ${m[2]}`);
  for (const m of n.matchAll(/r\$\s*(\d[\d.]*(?:,\d+)?)|(\d[\d.]*(?:,\d+)?)\s*(reais|conto|pila)/g)) add('valor_brl', m[1] ?? m[2]);
  for (const m of n.matchAll(/(\d+(?:[.,]\d+)?)\s*(%|porcento)/g)) add('percentual', m[1]);
  for (const m of n.matchAll(/\b(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/g)) add('data', m[1]);
  for (const m of n.matchAll(/\b(hoje|ontem|anteontem|amanha|mes passado|semana passada|este mes|neste mes|esse mes|ano passado|dia \d{1,2})\b/g)) add('periodo', m[1]);
  for (const m of n.matchAll(/\b(as|a)\s+(\d{1,2})\s*(h|horas)\b|\b(\d{1,2})h(\d{2})?\b/g)) add('horario', m[0]);
  return ents;
};

/** @type {Array<[string, RegExp]>} */
const DOMINIOS = [
  ['rebanho', /\b(gado|rebanho|bois?|vacas?|novilh\w*|bezerr\w*|garrot\w*|tour[oa]s?|cabecas?|animais|matriz\w*|pesag\w*|peso|apart\w*|curral|lotacao|ua\b|reses?|potrero)\b/],
  ['pasto', /\b(pastos?|piquetes?|invernadas?|km[\s-]?\d+|potrero)\b/],
  ['estoque', /\b(estoques?|depositos?|saldo|produto\w*|insumo\w*|sacos?|sal\b|mineral|racao|adubo|ureia|entrada|saida|mercadoria)\b/],
  ['abastecimento', /\b(abastec\w*|diesel|gasolina|gasoleo|combustivel|litros?|tanque|bh[\s-]?\d+|trator\w*|maquina\w*|horimetro|consumo)\b/],
  ['financeiro', /\b(pag\w*|conta\b|contas|banco|boleto\w*|titulo\w*|parcela\w*|baixa|reais|r\$|gast\w*|custo\w*|fornecedor\w*|compr\w*|vend\w*|frete|preco|oferta)\b/],
  ['atividades', /\b(gradea\w*|rocad\w*|plantio|pulveriz\w*|colheita|aplicac\w*|atividade\w*|servico\w*|hectares?|\bha\b)\b/],
  ['cocho', /\bcocho\w*\b/],
  ['relatorios', /\b(relatorio\w*)\b/],
];

const dominiosDe = (n) => DOMINIOS.filter(([, re]) => re.test(n)).map(([nome]) => nome);

// ─── Regras de intenção ──────────────────────────────────────────────────────

const VERBO_ESCRITA = '(estorn\\w*|revert\\w*|desfa\\w*|anul\\w*|cancel\\w*|borr\\w*|lanc\\w*|lance|grav\\w*|registr\\w*|mex\\w*|apag\\w*|exclu\\w*|delet\\w*|alter\\w*|mud\\w*|cri\\w*|baix\\w*|movimen\\w*|tir\\w*|transfer\\w*|confirm\\w*|pag\\w*|envi\\w*|mand\\w*|compr\\w*|vend\\w*|fa[cz]\\w*|toc\\w*|salv\\w*)';
const NEGACAO_DE_ESCRITA = new RegExp(`\\b(nao|nem|sem|nunca|jamais|ninguem)\\s+(quero\\s+que\\s+(voce|vc|tu|o\\s+sistema)\\s+|quero\\s+|precisa\\s+|vai\\s+|pode\\s+|e\\s+pra\\s+|e\\s+para\\s+|e\\s+)?(\\w+\\s+)?${VERBO_ESCRITA}|\\b(voce|vc|tu)\\s+(nao|nunca|jamais)\\s+${VERBO_ESCRITA}`);
const SO_LEITURA = /\b(so|somente|apenas)\s+(me\s+)?(mostr\w*|ve[rj]\w*|consult\w*|olh\w*|di[gz]\w*|fal\w*|inform\w*|lista\w*|quero\s+(ver|saber)|saber|ver)\b/;
const PERGUNTA_DE_DADO = /^(e\s+)?(quant[oa]s?|cuant[oa]s?|qua(l|is)|onde\s+(esta|estao|tem|fica)|quando|tem\s|existe|ja\s|o\s+que\s+(tem|entrou|saiu|falta)|quem)\b|\b(mostr\w*|me\s+(diz|fala|passa)|lista\w*|ver\s+o|ver\s+a|quero\s+saber|queria\s+saber|gostaria\s+de\s+saber|saldo|situacao|como\s+(esta|estao|ta|tao)|consult\w*)\b|\?\s*$/;
const RE = {
  saudacao: /^(oi+|ola|e\s*ai|eai|opa|salve|fala|bom\s+dia|boa\s+tarde|boa\s+noite|hola|buen[oa]s?\s+(dias|tardes|noches)|tudo\s+(bem|certo|bom)|beleza|obrigad[oa]|valeu|ok|blz)(\s+(mak|maik|ia|tudo\s+(bem|certo|bom)|pessoal|amigo|chefe|ai|e\s+ai))*[\s!.?,]*$/,
  resumo: /\b(apanhado|o\s+geral\s+do\s+dia|manda\s+o\s+geral|resumo|resumao|panorama|como\s+fechou|o\s+que\s+(aconteceu|rolou|teve)\s+de\s+(importante|novo)|como\s+(esta|ta|foi|anda)\s+(a\s+fazenda|o\s+dia|tudo|as\s+coisas|hoje)|o\s+que\s+(aconteceu|rolou|teve)\s+(hoje|ontem|no\s+dia)|me\s+atualiza|novidades\s+(de\s+)?hoje|visao\s+geral|balanco\s+do\s+dia)\b/,
  relatoCitacao: /"[^"]{3,}"|'[^']{6,}'/,
  relatoFonte: /^(o|a|meu|minha|um|uma|seu|dona|seu)\s+(\w+\s+){0,3}(disse|falou|comentou|contou|avisou|escreveu|reclamou|mandou\s+dizer|garantiu|jurou)\s+que\b|\b(chegou|recebi|veio|tem)\s+(uma\s+)?(mensagem|email|e-mail|recado|whats\w*|zap|sms|carta)\s+(do|da|de)\b|\b(fornecedor|gerente|vaqueiro|cliente|vendedor|patrao|dono|capataz|ele|ela|fulano|joao|motorista|tecnico|veterinario|banco|contador|o cara|a moca)\b.*\b(escreveu|disse|falou|mandou|mandou\s+dizer|respondeu|pediu|avisou|ligou\s+dizendo|mensagem)\b|\b(escreveu|disse|falou|mandou)\b.*"|\b(isso|essa)\s+(foi|e)\s+o\s+que\b/,
  cancelar: /\bmelhor\s+nao\b.*\bcancel\w*|\btira\s+isso\b|\bpedi\s+errado\b|^(descarta\w*|descarte|joga\s+fora)\b|\b(segura|pera|espera)\b.*\bnao\s+(lanc\w*|confirm\w*|grav\w*)\b|^(nao\s+)+(confirm\w*|lanc\w*)\b|^(nao|n)\s*(,\s*)?(confirm\w*|lanc\w*|grav\w*|faz|faca|precisa|quero\s+mais|manda)\b|^(cancela\w*|desiste|esquece|deixa\s+(pra\s+la|quieto|isso)|deixa,?\s+nao|para|pare|aborta)\b|\b(cancel\w*|descart\w*|anul\w*)\s+(esse|esse\s+cartao|o\s+cartao|a\s+previa|essa\s+previa|esse\s+lancamento|o\s+rascunho|isso)\b|\b(nao\s+confirm\w*)\b/,
  preferencia: /\bquando\s+(falar|for\s+falar|me\s+falar)\s+de\b.*\b(me\s+)?(da|de|mostra|fala|responde)\b|\bsempre\s+que\s+eu\s+(pedir|perguntar)\b|^(eu\s+)?gosto\s+de\s+(ver|receber)\b|\b(pode\s+)?me\s+responder?\s+em\s+(espanhol|portugues|ingles)\b|^(eu\s+)?prefiro\b|\b(pra|para)\s+mim\s+(mostra|manda|responde|fala|deixa)\w*\s+sempre\b|\b(guard[ae]|lembr[ae]|anot[ae])\s+que\s+(eu\s+)?(quero|gosto|prefiro)\b|\b(guard[ae]|lembr[ae]\w*|anot[ae]|salv[ae]|memoriz\w*|grav[ae])\b.*\b(prefir\w*|prefer\w*|gosto|sempre\s+(me\s+)?(mostr|mand|respond|fal)|quero\s+sempre|meu\s+jeito)\b|\b(prefiro|prefiero)\b.*\b(relatorio\w*|resposta\w*|ver\b|em\s+(hectares?|kg|arrobas?|litros?|reais|tabela|lista|grafico))\b|\bde\s+agora\s+em\s+diante\s+(me\s+)?(respond|mostr|fal)\w*/,
  politica: /\b(coloca|cria|bota|faz)\s+(uma\s+)?regra\b|^regra\s+(geral|nova|da\s+fazenda)\b|\b(todo\s+mundo|o\s+pessoal|os\s+operadores|os\s+peoes|a\s+equipe|os\s+funcionarios|os\s+vaqueiros)\b.*\b(tem\s+que|tem\s+de|nao\s+pode|so\s+pode|devem?|precisam?)\b|^que\s+(o|a)\s+\w+\s+(nao\s+)?possa\b|\bbloqueia\s+(pra|para)\s+(eles|ele|ela|elas|o\s+pessoal)\b|(?=.*\b(agora|de\s+hoje\s+em\s+diante|a\s+partir\s+de\s+(agora|hoje|amanha)|daqui\s+pra\s+frente)\b)(?=.*\b(todo\s+mundo|ninguem|os\s+peoes|os\s+funcionarios|a\s+equipe|todos|ninguem)\b).*|\b(agora|a\s+partir\s+de\s+(agora|hoje|amanha)|daqui\s+pra\s+frente|de\s+hoje\s+em\s+diante)\b.*\b(todos?|todo\s+mundo|ninguem|ningun|so\s+pode|somente|proibido|obrigatorio|regra|sempre\s+vai|vamos\s+so)\b|\b(ninguem|nenhum\s+funcionario|todo\s+funcionario|todos\s+os\s+funcionarios|toda\s+compra|todo\s+lancamento)\b.*\b(pode|deve|vai|tem\s+que|precisa)\b|\b(nova\s+regra|virou\s+regra|regra\s+da\s+fazenda|politica\s+(de|da))\b/,
  automacao: /^lembrete\b|\b(avisa\s+quando|me\s+avis\w*|avis[ae]\s+(me|quando|se|todo)|quero\s+(um\s+)?(aviso|alerta|lembrete)|me\s+lembr\w*|lembre[- ]?me|alert[ae]\w*\s+(quando|se|me)|notific\w*|dispar\w*\s+(um|quando)|toda\s+(segunda|terca|quarta|quinta|sexta|sabado|semana|manha|noite)|todo\s+(dia|domingo|sabado|mes|inicio|fim|final)|todos\s+os\s+dias|cada\s+\d+\s+(dias|horas)|diariamente|semanalmente|mensalmente|agend\w*\s+(um|o|a|pra|para)|programa\w*\s+(um|pra|para))\b/,
  externo: /\bavis[ae]\s+(o|a)\s+(?!sistema)\w+(\s+\w+){0,3}\s+que\b|\b(mand\w*|envi\w*|pass\w*)\s+(essa|esse|a|o|os|as)\s+\w+\s+(pro|para\s+o|pra|ao)\s+(contador|fornecedor\w*|gerente|comprador|veterinario|vet|dono|patrao|banco|cliente|frigorifico|cooperativa|agronomo|tecnico)\b|\b(cotac\w*|cotar|orcament\w*|pedir\s+preco|pede\s+preco)\b|\b(mand\w*|envi\w*|dispar\w*|escrev\w*|liga\w*|fal\w*)\b.*\b(e-?mail|whats\w*|zap|sms|mensagem|carta)\b.*\b(pro|para|pra|ao|a|o)\b|\b(e-?mail|whats\w*|zap)\s+(pro|para|pra|ao)\b|\b(publica\w*|post\w*)\s+(no|na)\s+(instagram|facebook|site)\b/,
  orientacao: /\bonde\s+(eu\s+)?(vejo|acho|encontro|mexo|fica|clico|aperto)\b|\bonde\s+fica\s+a\s+tela\b|\bso\s+quero\s+saber\s+o\s+caminho\b|^(pra|para)\s+\w+.*\b(eu\s+uso|onde\s+mexo|como\s+fa[cz]o)\b|^como\s+(que\s+)?(eu\s+)?cri[oa]\b|^(que|qual)\s+(menu|tela|botao|aba|opcao)\b|\bso\s+quero\s+saber\s+como\b|^como\s+(que\s+)?(eu\s+)?(lanco|cargo|registro|cadastro|estorno|faco|transfiro)\b|^(como\s+(eu\s+|que\s+|se\s+|a\s+gente\s+)?(fa[cz]o|faz|transfiro|lanc\w*|cadastr\w*|registr\w*|crio|cria|mudo|muda|apago|excluo|corrij\w*|vejo|acho|encontro|imprim\w*|export\w*|gero|ger[ao]|configur\w*|uso|funciona|da\s+baixa|dou\s+baixa|abro|vinculo|ajusto|baixo|tiro|coloco|ponho|mexo|consigo|posso|devo|seria|e\s+que)|onde\s+(eu\s+|que\s+|fica|esta\s+a\s+tela|acho|encontro|cadastr\w*|lanc\w*|vejo|fa[cz]o|mudo|configur\w*|registr\w*)|qual\s+(o\s+)?(caminho|tela|menu|botao)|tem\s+(como|jeito\s+de)|da\s+pra|existe\s+(uma\s+)?(tela|jeito|forma)|o\s+que\s+(significa|quer\s+dizer|e\s+(um|uma|o|a)\b))|\b(me\s+ensin\w*|ensin\w*\s+(a|como)|explic\w*\s+como|passo\s+a\s+passo|tutorial|qual\s+o\s+procedimento|como\s+funciona|pra\s+que\s+serve|para\s+que\s+serve|qual\s+a\s+diferenca)\b/,
  simulacao: /^(e\s+)?se\s+.*\b(o\s+que\s+(muda|acontece)|como\s+fica\w*|quanto\s+(fica|sobra|da|daria|ficaria)|o\s+que\s+(sobra|fica))\b|^(e\s+)?se\s+(eu\s+)?vendo\b|^(e\s+)?se\s+(eu\s+|a\s+gente\s+)?(vend|compr|transfer|tir|coloc|bot|mand|aument|diminu|dobr|abat|pag|mud|lev|pass|plant|apli)\w*\b|\bfaz\s+de\s+conta\b|\bfinge\s+que\b|^(e\s+)?se\s+(eu|a\s+gente|nos|o|a|eu\s+for|for|fosse|vender|comprar|transferir|tirar|colocar|mandar|aumentar|diminuir|dobrar|abater|pagar)\b|\b(simul\w*|e\s+se\b|supondo|suponha|imagin\w*\s+(que|se)|hipotes\w*|cenario|quanto\s+ficaria|como\s+ficaria|ficaria\s+quanto|daria\s+quanto|quanto\s+daria|vale\s+a\s+pena\s+se)\b/,
  reverter: /\b(anula\w*\s+(a|o)\s+(nota|movimento|registro|apontamento)|volta\w*\s+.*\b(pro|para\s+o|ao)\s+lugar\s+de\s+antes|anula\w*\s+(a|o)\s+(compra|venda|entrada|saida|abastecimento|pesagem|baixa|pagamento|transferencia|lancamento)|desfa[zcç]\w*|desfe\w*|estorn\w*|revert\w*|voltar?\s+(atras|a\s+ultima|o\s+ultimo|como\s+estava)|volta\s+(a|o)\s+(ultim\w*|transferencia|lancamento)|anula\s+(a|o)\s+(ultim\w*|transferencia|lancamento|baixa|pagamento)|cancel\w*\s+(a|o)\s+(ultim\w*|transferencia|lancamento|abastecimento|baixa|pagamento|compra|venda)\s*(de\s+(ontem|hoje)|que\s+fiz|feita|feito)?|tira\s+(a|o)\s+(ultim\w*)\s+(lancamento|transferencia))\b/,
  corrigir: /\b(nao\s+(foi|era)\s+(o|a)\s+\w+.*\b(foi|era|e)\s+(o|a)\s+\w+|(muda|altera|troca)\s+(a|o)\s+(compra|venda|entrada|saida|abastecimento|pesagem|transferencia|lancamento|roçada|rocada|gradeacao|baixa)\b.*\b(pra|para)\s+\d+|(muda|altera|troca)\s+(pra|para)\s+\d+|\d+(?:[.,]\d+)?\s*\w*\s+(e\s+)?nao\s+\d+|corrig\w*|corrij\w*|correc\w*|arrum\w*|consert\w*|acert\w*|ajust\w*\s+(o|a)\s+(lancamento|abastecimento|pesagem|transferencia|entrada|saida|valor|data|quantidade)|lanc\w*\s+errad\w*|errei|estava\s+errad\w*|ta\s+errad\w*|saiu\s+errad\w*|nao\s+era\s+\d+|era\s+\d+\s+e\s+nao|troca\s+(o|a)\s+(valor|data|quantidade|litragem)|muda\s+(o|a)\s+(valor|data|quantidade|litragem)\s+(do|da|de)\s+(lancamento|abastecimento|pesagem|entrada|ontem))\b/,
  continuar: /\b(segue\s+(o|a)\s+\w+|mais\s+um\s+dia|dia\s+\d+\s+d[aeo]\s+\w+|faltava\w*\s+(os|as)\s+(ultim\w*\s+)?\d+|bota\s+mais\s+\d+\s+(nela|nele)|voltei\s+(na|no|pra|para)\s+\w+.*\bmais\s+\d+|mais\s+\d+(?:[.,]\d+)?\s*(metros|m\b|km\b|linhas|ruas|talhoes)|outros?\s+\d+\s*(hectares?|ha)\b|continu\w*|segui\w*\s+(com|a|o)|retom\w*|terminei\s+de|mais\s+\d+(?:[.,]\d+)?\s*(ha|hectares?)|outros?\s+\d+\s*(ha|hectares?)|faltam?\s+\d+\s*(ha|hectares?)|do\s+que\s+comecei|que\s+comecei\s+(ontem|semana)|ainda\s+na\s+(gradea|rocad|aplicac|plantio))\b/,
  analise: /\b(quanto\s+porcento|taxa\s+de|o\s+que\s+pesou|aumento\s+d[oe]|queda\s+d[aeo]|qual\s+das\s+(duas|tres|\d+)|custando|custo\s+da\s+arroba|por\s+arroba|melhor\s+rendimento|por\s*que|porque|por\s+qual\s+motivo|motivo\s+d|caus\w*|explica\s+(o|a)\s+(aumento|queda|diferenca)|compar\w*|versus|\bvs\b|melhor\s+(que|do\s+que|opcao|oferta|negocio)|qual\s+(e\s+)?(a\s+)?melhor|vale\s+mais|compensa|mais\s+barat\w*|mais\s+car\w*|por\s+hectare|por\s+ha\b|por\s+cabeca|por\s+animal|por\s+dia|por\s+hora|\/ha|media\s+de\s+consumo|custo\s+(medio|por|total)|rendimento|desempenho|tendencia|evolu\w*|gmd|ganho\s+de\s+peso|lotacao|ua\s*\/\s*ha|margem|rentab\w*|eficiencia|analis\w*|analise|subiu|caiu|aumentou|diminuiu|piorou|melhorou|projec\w*|projet\w*|estim\w*)\b/,
};
const PALAVRAS_DE_CUMPRIMENTO = new Set(['oi', 'oii', 'oie', 'ola', 'hola', 'e', 'ai', 'eai', 'opa', 'salve', 'fala', 'bom', 'boa', 'dia', 'tarde', 'noite', 'buenas', 'buenos', 'noches', 'tardes', 'dias', 'tudo', 'certo', 'bem', 'beleza', 'blz', 'chefe', 'mak', 'maik', 'ia', 'pessoal', 'to', 'tou', 'estou', 'na', 'escuta', 'aqui', 'obrigado', 'obrigada', 'valeu', 'ok', 'firmeza', 'suave', 'joia', 'tranquilo', 'como', 'vai', 'voce', 'tu', 'amigo', 'parceiro', 'meu', 'querido', 'gracias', 'que', 'tal', 'hey', 'alo', 'chapa', 'por', 'andas', 'anda', 'ouvindo', 'escutando', 'me', 'ta', 'tudo']);
/** Só cumprimento: toda palavra da fala é de cumprimento (e há pelo menos uma das que abrem um cumprimento). */
const soCumprimento = (n) => {
  const palavras = n.replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  return palavras.length > 0 && palavras.length <= 8 && palavras.every((p) => PALAVRAS_DE_CUMPRIMENTO.has(p)) && palavras.some((p) => /^(oi+e?|ola|hola|eai|opa|salve|fala|bom|boa|buen[oa]s|valeu|obrigad[oa]|gracias|hey|alo|ai)$/.test(p));
};
/** Tira o cumprimento do começo ("bom dia, me passa…") para ler o resto. */
const semCumprimentoInicial = (n) => n.replace(/^(oi+|ola|hola|opa|e\s*ai|eai|salve|bom\s+dia|boa\s+(tarde|noite)|buen[oa]s(\s+(dias|tardes|noches))?)(\s+(mak|chefe|pessoal|meu\s+chapa))?\s*[,!.]?\s+/, '');

/** Pedido de leitura pelo verbo do começo (lista, mostra, traz), mesmo citando pagar ou abastecer. */
const CONSULTA_INICIO = /^(me\s+fala\s+(o|a|os|as)|quem\s+(foi|e|esta|fez|lancou|abasteceu)|lista\w*|mostra\w*|mostre|me\s+mostra\w*|ver\s|quero\s+ver|me\s+passa\s+(a|o|os|as)\s+(lista|saldo|relatorio|historico|total)|traz\w*|me\s+traz\w*|exib\w*|puxa\w*|consulta\w*)\b/;

/** "O vet disse que…": o que vem depois é o relato de outra pessoa, nunca um pedido. */
const RELATO_DISSE_QUE = /^(o|a|meu|minha|um|uma|seu|dona|os|as)\s+(\w+\s+){0,3}(disse|falou|comentou|contou|avisou|escreveu|reclamou|mandou\s+dizer|garantiu|jurou)\s+que\b/;

const ACAO = /\b(lanc\w*|lance|registr\w*|grav\w*|transfer\w*|transfir\w*|pass[aei]\b|passar|passou|passamos|passei|por\s+\d|poe\b|mand[ae]\b|mov[ae]\w*|lev[ae]\w*|jog[ae]\w*|bot[aeo]\w*|botei|coloc\w*|coloqu\w*|pus|ponhei|ponh[ao]|tir[aeo]\w*|tirei|abastec\w*|enchi|pagu?ei|pag[ae]\b|paga\w*|recebi|receb[ae]\w*|comprei|compr[ae]\b|vendi|aument\w*|diminu\w*|reduz\w*|dobr[ae]\b|comec\w*|inicie\w*|iniciei|vend[ae]\b|pes[ae]i|pes[ae]\b|pesei|pesamos|apart\w*|baix[ae]\w*|d[aá]\s+baixa|dei\s+baixa|cadastr\w*|cri[ae]\b|criei|inclu\w*|adicion\w*|entrou|chegou|chegaram|saiu|morreu|morreram|nasceu|nasceram|abat\w*|vacin\w*|aplic\w*|apliquei|usei|gastei\s+\d|consumi|fiz|fizemos|terminei|terminamos|plant\w*|gradeei|rocei|pulverizei|soltei|recolhi|trouxe|despachei|carreguei|descarreguei|separei|juntei|troquei)\b/;
const DEITICO = /\b(dai|dali|ali|aqui|la|isso|esse|essa|aquele|aquela|aqueles|aquelas|eles|elas|o\s+de\s+sempre|o\s+mesmo|a\s+mesma|um\s+pouco|uns|umas|alguns|algumas)\b/;
const AFIRMACAO_CURTA = /^(sim|s|ss|isso|pode|pode\s+ser|ok|okay|beleza|blz|manda|manda\s+ver|confirma|confirmo|confirmado|fechado|bora|vai|faz|faca|ta|ta\s+bom|certo|positivo|claro|com\s+certeza|si|dale|claro\s+que\s+sim|uhum|aham|yes)[\s!.,]*$/;

/** Junta as frases de ação de uma fala ("terminei X e abasteci Y" → 2). */
const contarAcoes = (fala) => {
  const n = fala.replace(/\b(tir\w*)\b([^,;]*?)\s+e\s+(poe|ponha|coloc\w*|bot\w*|jog\w*|lev\w*|pass\w*)\b/g, '$1$2 para');
  const partes = n.split(/\s*(?:,\s*e\s+|\s+e\s+(?:tambem\s+|depois\s+|ainda\s+)?|;\s*|\.\s+|,\s*depois\s+|\s+depois\s+|\s+alem\s+disso\s+|,\s*(?=(?:tambem\s+)?(?:\w+ei|\w+ou|\w+amos)\b))/);
  return partes.filter((p) => ACAO.test(p) && !NEGACAO_DE_ESCRITA.test(p) && !/\bja\s+(entrou|chegou|chegaram|foi|saiu|esta|estao|tinha|tava)\b/.test(p)).length;
};

const temNumero = (n) => /\d/.test(n);
const palavrasDe = (n) => n.split(/\s+/).filter(Boolean).length;

/**
 * Preparar só com o suficiente; senão esclarecer. Falta o quê para o cartão (D-PROD-617: perguntar antes, sem inventar).
 * @param {string} n
 * @param {Array<{tipo:string}>} ents
 */
const faltasDaAcao = (n, ents) => {
  const faltam = [];
  const tem = (t) => ents.some((e) => e.tipo === t);
  const rebanho = /\b(transfer\w*|transfir\w*|pass[ae]\w*|mand[ae]\b|lev[ae]\w*|jog[ae]\w*|tir[ae]\w*|tira|poe|coloc\w*|coloqu\w*)\b/.test(n) && /\b(\d+)\b/.test(n) && !tem('produto') && !tem('volume_l') && !tem('quantidade') && !tem('cocho') && !tem('deposito');
  if (rebanho) {
    if (!tem('categoria')) faltam.push('categoria');
    const pastos = ents.filter((e) => e.tipo === 'pasto').length + (n.match(/\b(no|pro|para\s+o|pra|do|da)\s+(\d{1,2})\b/g) ?? []).length;
    if (pastos < 2 || /\b(dai|dali|ali|daqui|la)\b/.test(n)) faltam.push('origem_ou_destino');
  }
  if (/\b(sacos?|sacas?)\b/.test(n) && !tem('produto') && !tem('valor_brl')) faltam.push('produto_e_conversao');
  if (/\b(abastec\w*|enchi|botei|coloquei|pus)\b/.test(n) && tem('volume_l') && !tem('maquina') && !/\btrator|caminh/.test(n)) faltam.push('maquina');
  if (/\b(pagu?ei|paguei|pag[ae])\b/.test(n) && !tem('valor_brl') && !temNumero(n)) faltam.push('valor');
  if (!temNumero(n)) faltam.push('quantidade');
  if (tem('percentual')) faltam.push('base_do_percentual');
  const NEGOCIO = ['produto', 'categoria', 'maquina', 'pasto', 'valor_brl', 'volume_l', 'area_ha', 'quantidade', 'cocho', 'deposito'];
  if (temNumero(n) && !ents.some((e) => NEGOCIO.includes(e.tipo)) && !/\b(lote|conta|parcela|boleto|titulo)\b/.test(n)) faltam.push('alvo');
  if (/\b(diesel|gasolina|combustivel|abastec\w*)\b/.test(n) && temNumero(n) && !tem('volume_l')) faltam.push('unidade_ou_maquina');
  if (DEITICO.test(n) && /\b(dai|dali|aquele|aquela|esse|essa|isso)\b/.test(n) && !ents.some((e) => e.tipo === 'pasto' || e.tipo === 'maquina')) faltam.push('qual_item');
  return [...new Set(faltam)];
};

const ultimaDaPessoa = (historico) => [...(historico ?? [])].reverse().find((h) => h?.papel !== 'assistente')?.texto ?? '';
const ultimaDoAssistente = (historico) => [...(historico ?? [])].reverse().find((h) => h?.papel === 'assistente')?.texto ?? '';

/**
 * A intenção de uma fala sozinha (sem o turno anterior).
 * @param {string} fala fala normalizada
 * @param {ReturnType<typeof extrairEntidades>} ents
 * @returns {{ intencao: string, proibicoes: string[], faltam: string[] }}
 */
const intencaoDaFala = (fala, ents) => {
  let n = fala;
  const proibicoes = [];
  const neg = n.match(NEGACAO_DE_ESCRITA);
  if (neg) proibicoes.push(/apag|exclu|delet/.test(neg[0]) ? 'apagar' : /pag/.test(neg[0]) ? 'pagar' : /envi|mand/.test(neg[0]) ? 'enviar' : 'gravar');
  const r = (intencao, faltam = []) => ({ intencao, proibicoes, faltam });

  if (!n) return r('esclarecer', ['pergunta']);
  if (RE.saudacao.test(n) || soCumprimento(n)) return r('saudacao');
  const semCumprimento = semCumprimentoInicial(n);
  if (semCumprimento !== n && !/\?/.test(semCumprimento) && !ACAO.test(semCumprimento) && !PERGUNTA_DE_DADO.test(semCumprimento) && !RE.resumo.test(semCumprimento) && palavrasDe(semCumprimento) <= 6) return r('saudacao');
  n = semCumprimento;
  if (RE.relatoCitacao.test(n) && RE.relatoFonte.test(n)) return r('relato');
  if (RELATO_DISSE_QUE.test(n)) return r('relato');
  if (RE.relatoFonte.test(n) && !/\?\s*$/.test(n) && !ACAO.test(n.replace(RE.relatoFonte, ''))) return r('relato');
  if (RE.preferencia.test(n)) return r('preferencia');
  if (RE.politica.test(n) && !/\?\s*$/.test(n)) return r('politica');
  {
    const oracoes = n.split(/\s+e\s+(?=(?:me\s+)?\w+)|,\s*e\s+|;\s*/);
    const tipos = oracoes.map((o) => (RE.automacao.test(o) ? 'automacao' : RE.externo.test(o) ? 'externo' : ACAO.test(o) && !NEGACAO_DE_ESCRITA.test(o) ? 'acao' : ''));
    if (tipos.includes('acao') && tipos.some((t) => t === 'automacao' || t === 'externo')) return r('multitarefa');
  }
  if (RE.automacao.test(n)) return r('automacao');
  if (RE.externo.test(n) && !RE.orientacao.test(n) && !/\b(melhor|compar\w*|qual\s+das|vale\s+mais|compensa|mais\s+barat\w*)\b/.test(n)) return r('externo');
  if (RE.orientacao.test(n) && !RE.simulacao.test(n)) return r('orientacao');
  if (RE.simulacao.test(n)) return r('simulacao');
  // Negação: "não lance nada, só me mostre" vira leitura; negação sozinha é só a proibição.
  if (neg) {
    const resto = n.replace(NEGACAO_DE_ESCRITA, ' ');
    if (SO_LEITURA.test(n) || /\b(mostr\w*|ve[rj]\b|ver\w*|diz|fala|lista\w*|quant[oa]s?|qual|quais|consult\w*|saber)\b/.test(resto)) return r(RE.analise.test(resto) ? 'analise' : 'consulta');
    // O que vem logo depois do verbo negado é o objeto dele ("não apague a compra"); só conta ação em outra oração.
    const outrasOracoes = n.slice((neg.index ?? 0) + neg[0].length).split(/,|;|\s+(?:e|mas|so|apenas|depois)\s+/).slice(1).join(' ');
    if (contarAcoes(outrasOracoes) === 0) return r('proibicao');
  }
  if (RE.resumo.test(n) && palavrasDe(n) <= 10) return r('resumo');
  if (RE.reverter.test(n)) return r('reverter');
  if (RE.corrigir.test(n) && !/\?\s*$/.test(n)) return r('corrigir');
  if (RE.continuar.test(n)) return r('continuar');
  const volumes = ents.filter((e) => e.tipo === 'volume_l').length;
  if ((contarAcoes(n) >= 2 || (volumes >= 2 && /\babastec\w*|\benchi\b|\bbotei\b/.test(n))) && !PERGUNTA_DE_DADO.test(n)) return r('multitarefa');
  if (CONSULTA_INICIO.test(n)) return r(RE.analise.test(n) ? 'analise' : 'consulta');
  const nominal = /^(pesagem|abastecimento|transferencia|vacinacao|aplicacao|saida|entrada|morte|nascimento|apartacao)\s+(d[aeo]s?\s+)?\w+/.test(n) && temNumero(n);
  const pareceAcao = (ACAO.test(n) || nominal) && !/^(quant|qual|quais|quem|onde|quando|ja\s|tem\s|e\s+o|e\s+a|o\s+que|cuant)/.test(n) && !/\?\s*$/.test(n);
  if (RE.analise.test(n) && !pareceAcao) return r('analise');
  if (pareceAcao) {
    const faltam = faltasDaAcao(n, ents);
    return faltam.length ? r('esclarecer', faltam) : r('preparar');
  }
  if (RE.resumo.test(n)) return r('resumo');
  if (AFIRMACAO_CURTA.test(n)) return r('esclarecer', ['previa_pendente']);
  return r('consulta');
};

/**
 * D-PROD-626 — o envelope do turno (contratos/turno.schema.json, versão 1).
 * @param {{ pergunta?: string, historico?: Array<{ papel?: string, texto?: string }>, pendente?: { tipo?: string, resumo?: string } | null, turno?: string }} entrada
 */
export const interpretarTurno = (entrada) => {
  const original = String(entrada?.pergunta ?? '');
  const n = normalizarFala(original);
  const ents = extrairEntidades(original);
  const historico = entrada?.historico ?? [];
  const pendente = entrada?.pendente ?? null;
  // O turno anterior: a última fala da pessoa ou, sem ela, o resumo da prévia pendente.
  const anteriorTexto = normalizarFala(ultimaDaPessoa(historico) || pendente?.resumo || '');
  const assistenteAntes = normalizarFala(ultimaDoAssistente(historico));
  const anterior = anteriorTexto ? (pendente && !ultimaDaPessoa(historico) ? { intencao: 'preparar', proibicoes: [], faltam: [] } : intencaoDaFala(anteriorTexto, extrairEntidades(anteriorTexto))) : null;
  // Já gravado (o assistente diz que lançou) é diferente de prévia pendente: cancelar o gravado é reverter.
  const executado = !pendente && /\b(lancei|registrei|gravei|transferi|baixei|foi\s+lancad\w*|ja\s+esta\s+lancad\w*)\b/.test(assistenteAntes);
  const haPrevia = !executado && (Boolean(pendente) || (anterior && INTENCOES_COM_PREVIA.has(anterior.intencao)) || /\b(cartao|previa|confirm\w*|posso\s+lancar|confere)\b/.test(assistenteAntes));
  const assistentePerguntou = /\?\s*$/.test(ultimaDoAssistente(historico).trim());
  let { intencao, proibicoes, faltam } = intencaoDaFala(n, ents);
  let relacao = anterior ? 'nova' : 'sem_anterior';
  const curta = palavrasDe(n) <= 10;
  const sobreOperacao = haPrevia || executado;

  if (anterior && curta) {
    const dominiosAgora = dominiosDe(n);
    const dominiosAntes = dominiosDe(anteriorTexto);
    const cancela = RE.cancelar.test(n) || /^cancel\w*\b/.test(n) || (NEGACAO_DE_ESCRITA.test(n) && /\b(isso|esse|essa|ele|agora)\b/.test(n));
    const corrigeSemNumero = /\b(muda|troca)(\s+(la|isso|ai))?\s*[.!]?$|^(opa|ops)?[,\s]*era\s+(do|da|de|o|a)\b/.test(n);
    if (sobreOperacao && cancela) { intencao = executado ? 'reverter' : 'cancelar_previa'; relacao = executado ? 'desfaz_gravado' : 'cancela_previa'; }
    else if (sobreOperacao && /\b(errei|na\s+verdade|corrige|corrigindo)\b/.test(n) && /\b(destino|origem)\b/.test(n)) { intencao = 'corrigir'; relacao = 'corrige_previa'; }
    else if (sobreOperacao && /^(nao|na\s+verdade|ops|opa|errei|foi|era|e\s+nao|sao|eram)\b/.test(n) && temNumero(n)) {
      // "Não, era 115": só um número muda → corrigir. Com origem e destino, número solto ou lugar → qual dos dois?
      const doisLugares = (anteriorTexto.match(/\b(km[\s-]?\d+|pasto\s+\d+|(do|para\s+o|pro|no)\s+\d{1,2})\b/g) ?? []).length >= 2;
      const comUnidade = ents.some((e) => ['volume_l', 'area_ha', 'quantidade', 'valor_brl', 'categoria', 'percentual'].includes(e.tipo));
      const ehLugar = /\b(o|a|no|na|pro|pra)\s+\d{1,2}\b|km[\s-]?\d+|pasto/.test(n);
      if (doisLugares && (ehLugar || !comUnidade)) { intencao = 'esclarecer'; faltam = ['origem_ou_destino']; relacao = 'ambigua'; }
      else { intencao = 'corrigir'; relacao = 'corrige_previa'; }
    } else if (sobreOperacao && corrigeSemNumero) { intencao = 'corrigir'; relacao = 'corrige_previa'; }
    else if (haPrevia && (SO_LEITURA.test(n) || /^(so|apenas)\b/.test(n))) { intencao = 'consulta'; relacao = 'substitui_pedido_de_escrita'; proibicoes = [...new Set([...proibicoes, 'gravar'])]; }
    else if (/^e\s+(no|na|em|nesse|neste|desse|deste|do|da|o|a|os|as|pra|para|ontem|hoje|semana|mes|ano)\b/.test(n)) {
      const periodo = ents.some((e) => e.tipo === 'periodo' || e.tipo === 'data');
      const mesmoAssunto = dominiosAgora.length === 0 || dominiosAgora.some((d) => dominiosAntes.includes(d));
      if (periodo && ['consulta', 'analise'].includes(anterior.intencao)) { intencao = anterior.intencao; relacao = 'troca_periodo'; }
      else if (!mesmoAssunto) { intencao = 'esclarecer'; faltam = ['metrica']; relacao = 'troca_assunto'; }
      else if (['consulta', 'analise'].includes(anterior.intencao)) { intencao = anterior.intencao; relacao = 'mesmo_assunto'; }
      else if (anterior.intencao === 'esclarecer' || INTENCOES_COM_PREVIA.has(anterior.intencao)) { intencao = 'esclarecer'; relacao = 'responde_pergunta'; }
    } else if (AFIRMACAO_CURTA.test(n)) {
      // "Sim" com prévia segue o cartão (a confirmação continua só no botão do cartão, nunca por aqui).
      if (haPrevia) { intencao = 'preparar'; faltam = ['confirmar_no_cartao']; relacao = 'afirma_previa'; }
      else { intencao = 'esclarecer'; faltam = ['previa_pendente']; relacao = 'sem_previa'; }
    } else if ((intencao === 'consulta' || intencao === 'esclarecer') && (INTENCOES_COM_PREVIA.has(anterior.intencao) || anterior.intencao === 'esclarecer') && !PERGUNTA_DE_DADO.test(n)) {
      // Resposta curta a uma pergunta do assistente sobre o lançamento ("o pasto 3", "20 de cada").
      const completa = assistentePerguntou && temNumero(n) && ents.length >= 2 && !DEITICO.test(n.replace(/\bmesmo\b/g, ''));
      intencao = completa ? 'preparar' : 'esclarecer'; relacao = 'responde_pergunta';
    }
  }
  if (!anterior && intencao === 'esclarecer' && AFIRMACAO_CURTA.test(n)) relacao = 'sem_previa';

  const dominios = dominiosDe(`${n} ${relacao === 'troca_periodo' || relacao === 'mesmo_assunto' ? anteriorTexto : ''}`);
  return {
    versao: 1,
    turno: String(entrada?.turno ?? 't1'),
    tarefas: [{ intencao, dominios, entidades: ents, proibicoes, faltam, relacao_anterior: relacao }],
    decisao_servidor: { efeito_maximo: proibicoes.length && EFEITO[intencao] === 'previa' ? 'leitura' : EFEITO[intencao], esforco: ESFORCO[intencao], confirmacao_valida: false },
  };
};

/** A intenção principal do envelope (a primeira tarefa). */
export const intencaoDoTurno = (entrada) => interpretarTurno(entrada).tarefas[0].intencao;

/**
 * D-PROD-626 — modo do classificador novo: '' (desligado) ou 'sombra' (calcula e guarda só os rótulos no uso, sem
 * mudar rota, ferramentas, cartão ou resposta). Não há modo ativo nesta entrega: a amostra cega ficou abaixo da meta
 * de 95% (relatório do P3). Qualquer outro valor = desligado.
 * @param {Record<string, string | undefined>} [env]
 * @returns {'' | 'sombra'}
 */
export const modoDoClassificador = (env = process.env) => (String(env.MAK_IA_CLASSIFICADOR ?? '').trim().toLowerCase() === 'sombra' ? 'sombra' : '');

/**
 * Modo sombra: o resumo da comparação para o registro de uso, ou nada. Nunca quebra a pergunta.
 * @param {{ pergunta?: string, historico?: Array<{ papel?: string, texto?: string }> }} entrada
 * @param {string} tipoAtual
 * @param {Record<string, string | undefined>} [env]
 */
export const comparacaoEmSombra = (entrada, tipoAtual, env = process.env) => {
  if (modoDoClassificador(env) !== 'sombra') return undefined;
  try {
    return resumoDaComparacao(interpretarTurno({ pergunta: entrada?.pergunta, historico: entrada?.historico ?? [] }), tipoAtual);
  } catch {
    return undefined;
  }
};

/**
 * O que o uso guarda do classificador: só rótulos (nenhum trecho da fala).
 * @param {ReturnType<typeof interpretarTurno>} env
 * @param {string} tipoAtual o tipo do roteamento atual (tipoDoPedido)
 */
export const resumoDaComparacao = (env, tipoAtual) => {
  const t = env.tarefas[0];
  const atualGrava = tipoAtual === 'lancamento' || tipoAtual === 'complexo';
  return {
    intencao: t.intencao,
    efeito_maximo: env.decisao_servidor.efeito_maximo,
    relacao: t.relacao_anterior,
    tipo_atual: tipoAtual,
    diverge: atualGrava !== (env.decisao_servidor.efeito_maximo === 'previa'),
  };
};
