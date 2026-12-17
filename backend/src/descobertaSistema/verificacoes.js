/**
 * Descoberta do sistema (D-PROD-603) — verificações dos artefatos, PURAS.
 *
 *  - `procurarDadosSensiveis`: o inventário não pode levar credencial, dado pessoal nem exemplo de produção.
 *  - `procurarImportacoesIndevidas`: só o próprio diretório, a linha de comando e os testes importam a descoberta.
 *    Nenhum arquivo do chat, das rotas ou do front pode usá-la: saber que uma função existe não dá direito de
 *    chamá-la.
 */

/** Padrões proibidos no artefato. */
export const PADROES_SENSIVEIS = Object.freeze([
  { nome: 'e-mail', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ },
  { nome: 'CPF', re: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/ },
  { nome: 'CNPJ', re: /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/ },
  { nome: 'token JWT', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./ },
  { nome: 'cabeçalho de autorização', re: /Bearer\s+[A-Za-z0-9._~+/-]{12,}/ },
  { nome: 'endereço de banco', re: /\b(postgres(ql)?|mysql|mongodb(\+srv)?|redis):\/\// },
  { nome: 'chave longa', re: /\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]{8,}/ },
  { nome: 'segredo hexadecimal', re: /\b[a-f0-9]{40,}\b/ },
  { nome: 'telefone', re: /\(\d{2}\)\s?9?\d{4}-\d{4}/ },
]);

/**
 * @param {string} texto
 * @param {{ segredos?: string[], permitidos?: string[] }} [opcoes] `permitidos`: trechos conhecidos e inofensivos
 *   (o hash da revisão do git).
 */
export const procurarDadosSensiveis = (texto, opcoes = {}) => {
  let alvo = String(texto);
  for (const p of opcoes.permitidos ?? []) if (p) alvo = alvo.split(p).join('');
  const achados = [];
  for (const { nome, re } of PADROES_SENSIVEIS) {
    const m = re.exec(alvo);
    if (m) achados.push({ tipo: nome, trecho: `${m[0].slice(0, 6)}…` });
  }
  for (const s of opcoes.segredos ?? []) if (s && alvo.includes(s)) achados.push({ tipo: 'segredo do processo', trecho: '…' });
  return achados;
};

const ESPECIFICADOR_DA_DESCOBERTA = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"][^'"]*descobertaSistema\/[^'"]*['"]/;

/** Quem pode importar a descoberta. */
export const pertenceADescoberta = (caminho) =>
  caminho.startsWith('backend/src/descobertaSistema/') ||
  caminho.startsWith('scripts/gates/gate-descoberta-sistema') ||
  caminho.startsWith('scripts/dev/descoberta-sistema') ||
  caminho.startsWith('scripts/tests/') ||
  caminho.startsWith('backend/tests/');

/**
 * @param {Array<{ caminho: string, conteudo: string }>} arquivos
 * @returns {string[]} caminhos que importam a descoberta sem poder
 */
export const procurarImportacoesIndevidas = (arquivos) =>
  arquivos.filter((a) => !pertenceADescoberta(a.caminho) && ESPECIFICADOR_DA_DESCOBERTA.test(a.conteudo)).map((a) => a.caminho).sort();
