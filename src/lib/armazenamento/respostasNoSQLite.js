/**
 * SQLite no app — etapa 1b: as respostas guardadas (D-PROD-294) na tabela própria `respostas`.
 *
 * Cada operação é UM trabalho curto do banco, que só move o necessário pela ponte:
 *  - gravar: um comando que compara `pedido_em` nas colunas (D-PROD-343) — o corpo guardado não é lido;
 *  - listar os caminhos do tenant: só a coluna `caminho`;
 *  - poda e saída da conta: comandos sobre as colunas, sem ler corpo nenhum.
 * A memória e a gravação por trás ficam em `respostasOffline.js`.
 */
import { naFilaDoBanco } from './bancoSQLite.js';
import { GRAVAR_RESPOSTA_SE_VENCE, linhaDaResposta, registroDaLinhaDeResposta } from './tabelasProprias.js';

/**
 * A resposta guardada, ou undefined.
 * @param {string} tenant @param {string} caminho
 */
export const lerRespostaNoSQLite = async (tenant, caminho) => {
  const linhas = await naFilaDoBanco(
    (ex) => ex.consultar('SELECT tenant, caminho, em, pedido_em, marca, formato, corpo FROM respostas WHERE tenant = ? AND caminho = ?', [tenant, caminho]),
    { nome: 'ler resposta guardada' },
  );
  return linhas.length ? registroDaLinhaDeResposta(linhas[0]) : undefined;
};

/**
 * Só a hora do pedido da resposta guardada (sem o corpo), ou null — para decidir se a nova vence sem ler o corpo.
 * @param {string} tenant @param {string} caminho @returns {Promise<number|null>}
 */
export const pedidoGuardadoNoSQLite = async (tenant, caminho) => {
  const linhas = await naFilaDoBanco((ex) => ex.consultar('SELECT pedido_em FROM respostas WHERE tenant = ? AND caminho = ?', [tenant, caminho]), {
    nome: 'hora do pedido guardado',
  });
  const v = linhas[0]?.pedido_em;
  return v === null || v === undefined ? null : Number(v);
};

/**
 * Grava a resposta se ela vence a guardada (pedido mais recente). `aindaVale` é conferido no MESMO trabalho do banco,
 * logo antes de escrever: o que foi esquecido (saída da conta) enquanto esperava a vez não é gravado.
 * @param {Record<string, any>} registro @param {() => boolean} aindaVale @param {{prioridade?: 'alta'|'baixa'}} [opcoes]
 * @returns {Promise<boolean>} se o comando rodou (quem vence, o próprio comando decide no banco)
 */
export const gravarRespostaNoSQLite = (registro, aindaVale, opcoes = {}) =>
  naFilaDoBanco(
    async (ex) => {
      if (!aindaVale()) return false;
      await ex.rodar(GRAVAR_RESPOSTA_SE_VENCE, linhaDaResposta(registro));
      return true;
    },
    { prioridade: opcoes.prioridade ?? 'baixa', nome: 'gravar resposta guardada' },
  );

/** Só os caminhos guardados do tenant (sem os corpos). @param {string} tenant @returns {Promise<string[]>} */
export const caminhosGuardadosNoSQLite = async (tenant) =>
  (await naFilaDoBanco((ex) => ex.consultar('SELECT caminho FROM respostas WHERE tenant = ?', [tenant]), { nome: 'caminhos guardados' })).map((l) =>
    String(l.caminho),
  );

/** @param {string} tenant @param {string} caminho */
export const apagarRespostaNoSQLite = (tenant, caminho) =>
  naFilaDoBanco((ex) => ex.rodar('DELETE FROM respostas WHERE tenant = ? AND caminho = ?', [tenant, caminho]), { nome: 'apagar resposta guardada' });

/** Saída da conta: apaga as respostas do tenant (um comando). @param {string} tenant */
export const apagarRespostasDoTenantNoSQLite = (tenant) =>
  naFilaDoBanco((ex) => ex.rodar('DELETE FROM respostas WHERE tenant = ?', [tenant]), { nome: 'apagar respostas do tenant' });

/**
 * Acima do teto, as mais antigas (por `em`) saem. Devolve as chaves `tenant|caminho` que saíram.
 * @param {number} limite @returns {Promise<string[]>}
 */
export const podarRespostasNoSQLite = (limite) =>
  naFilaDoBanco(
    async (ex) => {
      const total = Number((await ex.consultar('SELECT COUNT(*) AS n FROM respostas'))[0]?.n ?? 0);
      if (total <= limite) return [];
      const sair = await ex.consultar('SELECT rowid AS linha, tenant, caminho FROM respostas ORDER BY em LIMIT ?', [total - limite]);
      for (let i = 0; i < sair.length; i += 100) {
        const bloco = sair.slice(i, i + 100);
        await ex.rodar(`DELETE FROM respostas WHERE rowid IN (${bloco.map(() => '?').join(', ')})`, bloco.map((l) => l.linha));
      }
      return sair.map((l) => `${l.tenant}|${l.caminho}`);
    },
    { prioridade: 'baixa', nome: 'poda das respostas guardadas' },
  );

/** Quantas respostas estão guardadas. */
export const contarRespostasNoSQLite = async () =>
  Number((await naFilaDoBanco((ex) => ex.consultar('SELECT COUNT(*) AS n FROM respostas')))[0]?.n ?? 0);

/** Migração do IndexedDB: começa a cópia (a tabela fica vazia). */
export const comecarCopiaDasRespostas = () => naFilaDoBanco((ex) => ex.rodar('DELETE FROM respostas'), { nome: 'cópia das respostas' });

/**
 * Migração do IndexedDB: uma fatia de respostas, numa transação.
 * @param {Record<string, any>[]} registros
 */
export const acrescentarRespostas = (registros) =>
  naFilaDoBanco(
    (ex) =>
      ex.transacao(async () => {
        for (const r of registros) {
          const separador = String(r.chave ?? '').indexOf('|');
          const tenant = typeof r.tenant === 'string' && r.tenant ? r.tenant : String(r.chave).slice(0, Math.max(separador, 0));
          const caminho = typeof r.caminho === 'string' && r.caminho ? r.caminho : String(r.chave).slice(separador + 1);
          await ex.rodar(GRAVAR_RESPOSTA_SE_VENCE, linhaDaResposta({ ...r, tenant, caminho }));
        }
      }),
    { nome: 'cópia das respostas' },
  );
