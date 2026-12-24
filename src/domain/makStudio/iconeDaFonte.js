/** O desenho do assunto que uma automação ou um relatório olha: o mesmo do módulo de onde os dados vêm. */
import { ICONE_DO_MODULO } from '@/lib/icones/iconesDoSistema';

/** @type {Record<string, keyof typeof ICONE_DO_MODULO>} */
const DE = { financeiro: 'gestao-rural', estoque: 'suporte-mapa', patrimonio: 'patrimonio', rebanho: 'manejo', pecuaria: 'manejo', atividades: 'mapa', pastos: 'mapa', tarefas: 'modulos-criados' };

/** @param {string|null|undefined} fonte "financeiro.titulos" @returns {any} */
export const iconeDaFonte = (fonte) => ICONE_DO_MODULO[DE[String(fonte ?? '').split('.')[0]] ?? 'modulos-criados'].web;
