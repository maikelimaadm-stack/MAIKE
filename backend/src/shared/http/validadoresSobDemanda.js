/**
 * Validadores das rotas montados no PRIMEIRO USO (programa de engenharia, PR 1).
 *
 * O Fastify compila o schema de TODAS as rotas em `app.ready()`, antes de atender a primeira requisição: mais de 600
 * validadores, perto da metade da partida fria do servidor. Uma tela usa poucas dezenas. Aqui a fábrica de validadores
 * do próprio Fastify é embrulhada: cada validador guarda o schema e só compila quando a rota recebe a primeira
 * requisição. O compilador, as opções do AJV (`removeAdditional: false`), os erros e o 400 são os MESMOS.
 *
 * - A compilação é síncrona: duas primeiras requisições simultâneas não compilam a mesma rota duas vezes.
 * - Schema inválido não derruba mais a partida: a rota dele responderia 500 no primeiro uso. Quem pega o defeito antes
 *   é `backend/tests/validadoresSobDemanda.test.mjs`, que monta todos (`validadoresNaPartida: true`).
 * - Schema de cabeçalho não é aceito: com fábrica própria o Fastify deixa de passar os nomes para minúsculas e a
 *   validação falharia calada. Nenhuma rota usa; se uma passar a usar, a partida quebra com a frase abaixo.
 */

import { createRequire } from 'node:module';

const requireDaqui = createRequire(import.meta.url);

/** A fábrica que o Fastify usa por padrão, resolvida a partir DELE: a mesma versão, sem dependência nova. */
const fabricaDoFastify = () => createRequire(requireDaqui.resolve('fastify'))('@fastify/ajv-compiler')();

/**
 * A fábrica, ou `null` se o pacote não for achado onde o servidor roda (empacotamento diferente): o servidor então sobe
 * com o padrão do Fastify, mais devagar e com a mesma validação, em vez de não subir.
 */
const fabricaOuNada = () => {
  try {
    return fabricaDoFastify();
  } catch {
    return null;
  }
};

/**
 * @param {{ naPartida?: boolean }} [opcoes] `naPartida`: compila tudo já (os testes conferem todos os schemas)
 * @returns {any} a opção `schemaController` do Fastify
 */
export const validadoresSobDemanda = ({ naPartida = false } = {}) => {
  const fabrica = fabricaOuNada();
  if (!fabrica) return undefined;
  return {
    compilersFactory: {
      buildValidator: (/** @type {any} */ externos, /** @type {any} */ opcoesDoAjv) => {
        const compilar = fabrica(externos, opcoesDoAjv);
        return (/** @type {{ schema: unknown, method?: string, url?: string, httpPart?: string }} */ rota) => {
          if (rota.httpPart === 'headers') {
            throw new Error(`schema de cabeçalho em ${rota.method} ${rota.url}: confira o cabeçalho na rota (ver validadoresSobDemanda.js)`);
          }
          if (naPartida) return compilar(rota);
          /** @type {any} */
          let validador = null;
          const validar = (/** @type {unknown} */ dado, /** @type {unknown} */ ondeEsta) => {
            validador ??= compilar(rota);
            const ok = validador(dado, ondeEsta);
            validar.errors = validador.errors;
            return ok;
          };
          /** @type {any} */
          validar.errors = null;
          // O Fastify só diz ao validador onde o dado mora (para o AJV poder converter o próprio valor raiz) quando vê
          // esta marca, que todo validador do AJV tem.
          validar.schemaEnv = true;
          return validar;
        };
      },
    },
  };
};
