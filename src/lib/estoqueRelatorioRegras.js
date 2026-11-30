/**
 * D-PROD-386 — regras puras do relatório "Estoque atual": números no padrão brasileiro, o cabeçalho da empresa e as
 * linhas da planilha (Excel). Os números chegam do servidor como texto decimal com ponto ("1234.5000").
 */

/** @param {unknown} texto */
const numero = (texto) => {
  const n = Number(texto);
  return Number.isFinite(n) ? n : 0;
};

/** Quantidade: até 4 casas, sem zeros à direita ("4.250", "6,5"). @param {unknown} texto */
export const formatarSaldo = (texto) => numero(texto).toLocaleString('pt-BR', { maximumFractionDigits: 4 });

/** Valor com 2 casas, sem o símbolo ("13.515,00"): o "(R$)" fica no título da coluna. @param {unknown} texto */
export const formatarValor = (texto) => numero(texto).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Valor com o símbolo ("R$ 13.515,00"), para subtotal e total. @param {unknown} texto */
export const formatarReais = (texto) => numero(texto).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** "1 produto" / "4 produtos". @param {number} n */
export const textoProdutos = (n) => `${n} ${n === 1 ? 'produto' : 'produtos'}`;

/** "1 categoria" / "5 categorias". @param {number} n */
export const textoCategorias = (n) => `${n} ${n === 1 ? 'categoria' : 'categorias'}`;

/** Data e hora no fuso do aparelho ("30/11/2026 às 10:42"); sem data válida, vazio. @param {string|null|undefined} iso */
export const formatarDataHora = (iso) => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const dia = d.toLocaleDateString('pt-BR');
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${dia} às ${hora}`;
};

/** Só a data ("30/11/2026"). @param {string|null|undefined} iso */
export const formatarData = (iso) => {
  const d = iso ? new Date(iso) : null;
  return !d || Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
};

/**
 * Cabeçalho da empresa, no desenho do MAKGESTÃO que o proprietário mostrou: o NOME em destaque (maiúsculas), a fazenda
 * (apelido) embaixo, e o endereço com a cidade e a UF ("GLEBA RICARDO FRANCO SN - ZONA RURAL, VILA BELA-MT"). Sem
 * nome, a fazenda vira o destaque; linhas vazias somem.
 * @param {{ nome?: string|null, apelido?: string|null, endereco?: string|null, cidade?: string|null, estado?: string|null } | null | undefined} empresa
 */
export const cabecalhoDaEmpresa = (empresa) => {
  const t = (/** @type {unknown} */ v) => String(v ?? '').trim();
  const nome = t(empresa?.nome);
  const apelido = t(empresa?.apelido);
  const cidadeUf = [t(empresa?.cidade), t(empresa?.estado)].filter(Boolean).join('-');
  const endereco = [t(empresa?.endereco), cidadeUf].filter(Boolean).join(', ');
  const titulo = (nome || apelido || 'Empresa').toUpperCase();
  const fazenda = nome && apelido && apelido.toUpperCase() !== titulo ? apelido : '';
  return { titulo, fazenda, endereco };
};

/** Colunas da planilha (Excel). */
export const COLUNAS_PLANILHA = Object.freeze([
  { id: 'categoria', label: 'Categoria' },
  { id: 'codigo', label: 'Código' },
  { id: 'produto', label: 'Produto' },
  { id: 'unidade', label: 'Un.' },
  { id: 'saldo', label: 'Saldo' },
  { id: 'custo_medio', label: 'Custo médio (R$)' },
  { id: 'valor', label: 'Valor (R$)' },
]);

/**
 * Linhas da planilha: cada produto, depois o subtotal da categoria, e o total geral no fim. Os números no padrão
 * brasileiro (vírgula decimal), que o Excel em português lê como número.
 * @param {{ categorias: any[], total: any }} relatorio
 */
export const linhasDaPlanilha = (relatorio) => {
  /** @type {Record<string, string>[]} */
  const linhas = [];
  for (const g of relatorio?.categorias ?? []) {
    for (const i of g.itens ?? []) {
      linhas.push({
        categoria: g.categoria,
        codigo: String(i.codigo ?? ''),
        produto: String(i.nome ?? ''),
        unidade: String(i.unidade ?? ''),
        saldo: formatarSaldo(i.saldo),
        custo_medio: formatarValor(i.custo_medio),
        valor: formatarValor(i.valor),
      });
    }
    linhas.push({ categoria: g.categoria, codigo: '', produto: `Subtotal ${g.categoria}`, unidade: '', saldo: '', custo_medio: '', valor: formatarValor(g.valor) });
  }
  const t = relatorio?.total ?? {};
  linhas.push({ categoria: '', codigo: '', produto: `Total geral (${textoProdutos(Number(t.produtos) || 0)})`, unidade: '', saldo: '', custo_medio: '', valor: formatarValor(t.valor) });
  return linhas;
};
