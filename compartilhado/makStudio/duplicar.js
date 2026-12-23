/**
 * MAK Studio — um registro novo a partir de outro: o que se copia e o que começa de novo.
 *
 * Não se copia o que é daquele registro (número, foto, assinatura, posição, situação, etapa), o que o módulo preenche sozinho
 * (contas, só leitura, a data e a pessoa que têm valor inicial), o que esta pessoa não pode preencher, nem o que não serve mais
 * (opção desligada, cadastro inativo ou que o cadastro de cima não aceita).
 */

import { podeEditarCampo } from './acesso.js';
import { camposVivos, etapasDe } from './definicao.js';
import { campoAutomatico, tipoDe, vazio } from './tipos.js';

/** O que é daquele registro e não de outro. */
const SO_DAQUELE = ['arquivos', 'gps'];
const DATAS = ['data', 'data_hora', 'hora', 'periodo'];

/** O campo começa de novo, com o valor inicial dele? @param {Record<string, any>} c @param {import('./acesso.js').GruposDaPessoa} grupos */
const comecaDeNovo = (c, grupos) => campoAutomatico(c) || c.oculto === true || c.somente_leitura === true || !podeEditarCampo(c, grupos) || SO_DAQUELE.includes(String(tipoDe(c.tipo)?.base))
  || c.padrao === 'usuario_atual' || (!vazio(c.padrao) && DATAS.includes(String(tipoDe(c.tipo)?.base)));
const emLista = (/** @type {any} */ v) => (vazio(v) ? [] : Array.isArray(v) ? v : [v]);

/**
 * Os cadastros que o registro cita e que é preciso reler, por campo (`lista.campo` para o de um item).
 * @param {Record<string, any>} def @param {Record<string, any>} valores @param {import('./acesso.js').GruposDaPessoa} grupos
 * @returns {Array<{ campo_id: string, alvo: string, escolhidos: Array<{ id: string, rotulo: string }> }>}
 */
export const cadastrosCitados = (def, valores, grupos) => {
  /** @param {any[]} campos @param {any[]} linhas @param {string} onde */
  const de = (campos, linhas, onde) => campos.filter((c) => c.tipo === 'vinculo' && !comecaDeNovo(c, grupos)).flatMap((c) => {
    const todos = new Map(linhas.flatMap((v) => emLista(v?.[c.id])).map((x) => [x.id, x]));
    return todos.size ? [{ campo_id: `${onde}${c.id}`, alvo: String(c.alvo), escolhidos: [...todos.values()] }] : [];
  });
  return [...de(camposVivos(def), [valores], ''), ...camposVivos(def).filter((c) => c.tipo === 'subtabela' && !comecaDeNovo(c, grupos)).flatMap((c) => de(camposVivos(c), emLista(valores[c.id]).map((l) => l.valores), `${c.id}.`))];
};

/**
 * @param {Record<string, any>} def @param {Record<string, any>} valores os do registro de origem
 * @param {{ grupos: import('./acesso.js').GruposDaPessoa, novoId: () => string, hoje: (campoId: string, id: string) => { id: string, rotulo: string, dados?: Record<string, any>, listas?: Record<string, string[]> }|null|undefined }} o
 *   `hoje`: o cadastro como está agora; `null` = não serve mais; `undefined` = daqui não dá para saber, e quem decide é o servidor
 * @returns {{ entrada: Record<string, any>, copias: Record<string, any>, sairam: string[] }} `sairam`: os campos em que algo não serviu
 */
export const copiaDoRegistro = (def, valores, { grupos, novoId, hoje }) => {
  /** @type {Set<string>} */ const sairam = new Set();
  /** @param {any[]} campos @param {Record<string, any>} de @param {string} onde */
  const copiar = (campos, de, onde) => {
    const vinculo = (/** @type {string} */ id) => campos.find((c) => c.id === id);
    /** Os escolhidos que ainda servem. @type {Map<string, any[]>} */ const prontos = new Map();
    /** @param {Record<string, any>} c @returns {any[]} */
    const servem = (c) => {
      const ja = prontos.get(c.id);
      if (ja) return ja;
      const [origem, antes] = [c.restrito_por && vinculo(c.restrito_por.vinculo), emLista(de[c.id])];
      const deCima = origem && !vazio(de[origem.id]) ? servem(origem)[0] ?? null : undefined;
      const aceitos = deCima && hoje(`${onde}${origem.id}`, deCima.id)?.listas?.[c.restrito_por.lista];
      const ficam = deCima === null ? [] : antes.flatMap((x) => {
        const agora = hoje(`${onde}${c.id}`, x.id);
        return agora === null || (aceitos && !aceitos.includes(x.id)) ? [] : [{ id: x.id, rotulo: agora?.rotulo ?? x.rotulo }];
      });
      if (ficam.length < antes.length) sairam.add(String(c.rotulo));
      prontos.set(c.id, ficam);
      return ficam;
    };
    /** @type {Record<string, any>} */ const entrada = {};
    /** @type {Record<string, any>} */ const copias = {};
    for (const c of campos) {
      if (c.copiado_de) {
        const origem = vinculo(c.copiado_de.vinculo);
        const [escolhido] = origem && !comecaDeNovo(origem, grupos) ? servem(origem) : [];
        const agora = escolhido && hoje(`${onde}${origem.id}`, escolhido.id);
        if (escolhido) copias[c.id] = (agora ? agora.dados?.[c.copiado_de.dado] : de[c.id]) ?? null;
        continue;
      }
      if (comecaDeNovo(c, grupos)) continue;
      const v = de[c.id];
      // Vazio lá, vazio aqui: sem isto, o valor inicial do campo entraria no lugar.
      if (vazio(v)) { if (!vazio(c.padrao)) entrada[c.id] = null; continue; }
      if (c.tipo === 'vinculo') {
        const ficam = servem(c);
        entrada[c.id] = ficam.length ? (c.multiplo === true ? ficam : ficam[0]) : null;
      } else if (c.opcoes) {
        const ficam = emLista(v).filter((id) => c.opcoes.some((/** @type {any} */ o) => o.id === id && o.inativa !== true));
        if (ficam.length < emLista(v).length) sairam.add(String(c.rotulo));
        entrada[c.id] = ficam.length ? (Array.isArray(v) ? ficam : ficam[0]) : null;
      } else if (c.tipo === 'subtabela') entrada[c.id] = v.map((/** @type {any} */ l) => ({ linha_id: novoId(), valores: copiar(camposVivos(c), l.valores ?? {}, `${c.id}.`).entrada }));
      else entrada[c.id] = v;
    }
    return { entrada, copias };
  };
  const etapa = etapasDe(def)?.campo;
  return { ...copiar(camposVivos(def).filter((c) => c.id !== etapa), valores, ''), sairam: [...sairam] };
};
