/**
 * MAK IA — qual provedor de IA responde o chat (D-PROD-624, P1 do plano com a OpenAI).
 *
 * Um provedor por vez, nunca os dois na mesma pergunta e sem troca automática quando um falha:
 *   - `legado`    o caminho de hoje (assistenteService.js), sem mudança nenhuma;
 *   - `openai`    o caminho novo de texto (Responses API), só conversa, sem dados da fazenda e sem lançamentos;
 *   - `desligado` o chat responde "não configurado" e nenhuma IA é chamada.
 *
 * `MAK_IA_PROVIDER` vazio ou ausente mantém o legado (o que roda hoje). O caminho novo só liga com
 * `MAK_IA_PROVIDER=openai` E `MAK_IA_OPENAI_ENABLED=true`; qualquer outro valor desliga (falha fechada).
 * As flags só restringem: nenhuma delas dá permissão a ninguém.
 *
 * Nada aqui lê a chave em si além de saber se ela existe; o valor nunca sai do servidor nem vai para log.
 */

/** @typedef {'legado' | 'openai' | 'desligado'} Provedor */

/** @param {Record<string, string | undefined>} env @param {string} nome */
const texto = (env, nome) => String(env[nome] ?? '').trim();

/**
 * @param {Record<string, string | undefined>} [env]
 * @param {string} [usuarioId] quem pergunta; fora do piloto (quando há piloto) vai pelo legado
 * @returns {Provedor}
 */
export const provedorEmUso = (env = process.env, usuarioId = undefined) => {
  const valor = texto(env, 'MAK_IA_PROVIDER').toLowerCase();
  if (valor === '' || valor === 'legado') return 'legado';
  if (valor === 'openai') {
    if (texto(env, 'MAK_IA_OPENAI_ENABLED').toLowerCase() !== 'true') return 'desligado';
    // D-PROD-634 (P11): com MAK_IA_OPENAI_PILOTO preenchido, só essas pessoas (ids) vão pela OpenAI; as outras seguem
    // no legado, sem mudança. Vazio = todas.
    const piloto = pilotoOpenAI(env);
    if (piloto.size && usuarioId !== undefined && !piloto.has(String(usuarioId))) return 'legado';
    return 'openai';
  }
  return 'desligado';
};

/** D-PROD-634: ids das pessoas do piloto da OpenAI (`MAK_IA_OPENAI_PILOTO`, separados por vírgula). */
export const pilotoOpenAI = (env = process.env) =>
  new Set(
    texto(env, 'MAK_IA_OPENAI_PILOTO')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  );

/** Id de modelo aceito: letras minúsculas, números, ponto, hífen e dois-pontos (sem espaço nem barra). */
const MODELO_VALIDO = /^[a-z0-9][a-z0-9.:-]{1,80}$/;

/**
 * Preço confirmado (dólar por milhão de tokens) de cada modelo de texto, por versão da tabela.
 * Começa vazia de propósito: preço desconhecido BLOQUEIA a chamada paga (nunca vira custo zero).
 * O proprietário confirma o preço no painel do projeto e o servidor recebe em `MAK_IA_TEXT_PRICE`.
 * @type {Readonly<Record<string, {entrada: number, cache: number, saida: number}>>}
 */
export const PRECOS_OPENAI_POR_MILHAO = Object.freeze({});
export const VERSAO_PRECOS_OPENAI = '2026-12-18-vazia';

/**
 * `MAK_IA_TEXT_PRICE` = "entrada,cache,saida" em dólar por milhão de tokens (ex.: "0.25,0.025,2").
 * Inválido ou ausente → null (bloqueia).
 * @param {string} bruto
 */
export const lerPreco = (bruto) => {
  const partes = String(bruto ?? '').split(',').map((p) => p.trim());
  if (partes.length !== 3 || partes.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const [entrada, cache, saida] = partes.map(Number);
  if (!(entrada > 0 && saida > 0 && cache >= 0 && cache <= entrada)) return null;
  return { entrada, cache, saida };
};

/**
 * Configuração do caminho novo. Nunca devolve a chave: só se ela existe.
 * `faltando` lista o que impede a chamada (nomes das variáveis, sem valores).
 * @param {Record<string, string | undefined>} [env]
 */
export const configOpenAI = (env = process.env) => {
  const modelo = texto(env, 'MAK_IA_TEXT_MODEL');
  const modeloOk = MODELO_VALIDO.test(modelo);
  const preco = (modeloOk && PRECOS_OPENAI_POR_MILHAO[modelo]) || lerPreco(texto(env, 'MAK_IA_TEXT_PRICE'));
  const temChave = texto(env, 'OPENAI_API_KEY') !== '';
  /** @type {string[]} */
  const faltando = [];
  if (!temChave) faltando.push('OPENAI_API_KEY');
  if (!modeloOk) faltando.push('MAK_IA_TEXT_MODEL');
  if (!preco) faltando.push('MAK_IA_TEXT_PRICE');
  return {
    modelo: modeloOk ? modelo : null,
    preco,
    versaoPreco: modeloOk && PRECOS_OPENAI_POR_MILHAO[modelo] ? VERSAO_PRECOS_OPENAI : 'ambiente',
    temChave,
    faltando,
    // D-PROD-625 (P2): ferramentas de LEITURA só com MAK_IA_OPENAI_LEITURA=true.
    ferramentas: texto(env, 'MAK_IA_OPENAI_LEITURA') === 'true',
    // Modelo de raciocínio com store false: pede o raciocínio cifrado para devolver na rodada seguinte.
    raciocinio: texto(env, 'MAK_IA_OPENAI_RACIOCINIO') === 'true',
    // D-PROD-628 (P5): preparar lançamento (cartão com Confirmar) só com a leitura ligada E MAK_IA_WRITE_ENABLED=true.
    // A IA só prepara; quem grava é a pessoa, pela rota de confirmação da tela (nunca uma ferramenta da IA).
    escrita: texto(env, 'MAK_IA_OPENAI_LEITURA') === 'true' && texto(env, 'MAK_IA_WRITE_ENABLED') === 'true',
  };
};

/**
 * Estado para diagnóstico (sem segredo): provedor, capacidade e o que falta.
 * @param {Record<string, string | undefined>} [env]
 */
export const estadoDoProvedor = (env = process.env) => {
  const provedor = provedorEmUso(env);
  if (provedor !== 'openai') return { provedor, pronto: provedor === 'legado', faltando: [] };
  const c = configOpenAI(env);
  return { provedor, pronto: c.faltando.length === 0, faltando: c.faltando, modelo: c.modelo, capacidades: c.escrita ? ['texto', 'leitura', 'previa'] : c.ferramentas ? ['texto', 'leitura'] : ['texto'] };
};
