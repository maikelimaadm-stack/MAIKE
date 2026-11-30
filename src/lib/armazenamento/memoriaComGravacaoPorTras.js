/**
 * SQLite no app — cópias das leituras do servidor na MEMÓRIA, gravadas no banco POR TRÁS.
 *
 * Para o que é só cópia do servidor (as respostas guardadas e as listas do mapa): a tela lê da memória na hora, e a
 * gravação no banco vai depois, na vez baixa, sem a tela esperar. Várias gravações da mesma chave antes da vez dela
 * viram UMA (a mais nova). Se o app fechar antes, perde-se só a cópia mais nova de uma leitura (o banco continua com a
 * anterior, inteira): na próxima vez ela é baixada de novo. Nada que o usuário gravou passa por aqui.
 *
 * Esquecer uma chave (apagar, sair da conta) cancela a gravação dela que ainda não aconteceu: `gravar` recebe
 * `aindaVale()` e confere DENTRO do trabalho do banco, antes de escrever — uma gravação que já estava na fila do banco
 * não volta depois de o registro ter sido apagado.
 *
 * Quem lê da memória recebe o MESMO objeto que os outros: não pode mudá-lo (é só leitura).
 */

/**
 * @template R, C
 * @param {{
 *   limite: number,
 *   gravar: (chave: string, registro: R, aindaVale: () => boolean, contexto: C|undefined) => Promise<unknown>,
 *   nome: string,
 * }} opcoes `limite`: quantas chaves ficam na memória (as menos usadas saem primeiro)
 */
export const criarMemoriaComGravacaoPorTras = ({ limite, gravar, nome }) => {
  /** @type {Map<string, R>} chave → registro (a ordem do Map é a do uso: o primeiro é o mais antigo) */
  const memoria = new Map();
  /** @type {Map<string, {registro: R, contexto: C|undefined}>} chave → o que espera gravar por trás */
  const paraGravar = new Map();
  /** @type {Map<string, {ficha: object, registro: R}>} chave → gravação já tirada de `paraGravar`, ainda não feita */
  const emVoo = new Map();
  /** @type {Promise<void>|null} */
  let rodando = null;

  const lembrar = (/** @type {string} */ chave, /** @type {R} */ registro) => {
    memoria.delete(chave);
    memoria.set(chave, registro);
    while (memoria.size > limite) memoria.delete(/** @type {string} */ (memoria.keys().next().value));
  };

  const esquecer = (/** @type {string} */ chave) => {
    memoria.delete(chave);
    paraGravar.delete(chave);
    emVoo.delete(chave);
  };

  const rodar = () => {
    if (rodando) return rodando;
    rodando = (async () => {
      while (paraGravar.size) {
        const [chave, { registro, contexto }] = /** @type {[string, {registro: R, contexto: C|undefined}]} */ (paraGravar.entries().next().value);
        paraGravar.delete(chave);
        const ficha = {};
        emVoo.set(chave, { ficha, registro });
        try {
          await gravar(chave, registro, () => emVoo.get(chave)?.ficha === ficha, contexto);
        } catch (erro) {
          console.warn(`[armazenamento] cópia de ${nome} não gravada por trás (a tela continua com a da memória):`, erro);
        } finally {
          if (emVoo.get(chave)?.ficha === ficha) emVoo.delete(chave);
        }
      }
    })().finally(() => {
      rodando = null;
    });
    return rodando;
  };

  return {
    /** O registro na memória (o mais novo, inclusive o que ainda espera gravar), ou undefined. @param {string} chave */
    ler: (chave) => {
      const pendente = paraGravar.get(chave);
      const registro = pendente ? pendente.registro : memoria.get(chave);
      if (registro !== undefined) lembrar(chave, registro);
      return registro;
    },
    /** Guarda o que veio do banco (só se nada mais novo chegou enquanto ele era lido). @param {string} chave @param {R} registro */
    lembrarDoBanco: (chave, registro) => {
      if (paraGravar.has(chave) || memoria.has(chave)) return /** @type {R} */ (paraGravar.get(chave)?.registro ?? memoria.get(chave));
      lembrar(chave, registro);
      return registro;
    },
    /** Põe na memória já e agenda a gravação por trás. @param {string} chave @param {R} registro @param {C} [contexto] */
    agendar: (chave, registro, contexto) => {
      lembrar(chave, registro);
      paraGravar.delete(chave);
      paraGravar.set(chave, { registro, contexto });
      void rodar();
    },
    esquecer,
    /** Esquece (e cancela a gravação de) cada chave cujo registro bate. @param {(registro: R, chave: string) => boolean} bate */
    esquecerSe: (bate) => {
      const chaves = new Set();
      for (const [chave, registro] of memoria) if (bate(registro, chave)) chaves.add(chave);
      for (const [chave, { registro }] of paraGravar) if (bate(registro, chave)) chaves.add(chave);
      for (const [chave, { registro }] of emVoo) if (bate(registro, chave)) chaves.add(chave);
      chaves.forEach(esquecer);
    },
    /** Esquece tudo (e cancela as gravações que faltam). */
    esquecerTudo: () => {
      memoria.clear();
      paraGravar.clear();
      emVoo.clear();
    },
    /** Os registros que ainda esperam gravar (ainda não estão no banco). */
    pendentes: () => [...paraGravar.values()].map((p) => p.registro),
    /** Espera as gravações por trás terminarem (teste, e quem precisa do banco em dia). */
    esperar: async () => {
      while (paraGravar.size || rodando) await rodar();
    },
  };
};
