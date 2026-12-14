import React from "react";
import AutocompleteGenerico from "@/components/financeiro/AutocompleteGenerico";
import { categoriaOficialDaCategoriaManejo } from "@/domain/lotes/categoriaOficialDerivada";
import { MAX_LINHAS_DA_ENTRADA, linhaVazia } from "@/domain/lotes/linhasDaEntrada";
import IconeLotePreview from "./IconeLotePreview.jsx";
import B1Select from "@/components/cadastro/base1/B1Select";
import { useCelular } from "@/components/common/MobileSheet";

const SEXOS = Object.freeze([
  { id: "Macho", nome: "MACHO" },
  { id: "Fêmea", nome: "FÊMEA" },
  { id: "Misto", nome: "MISTO" },
]);

// D-PROD-555: as células com a cor, a linha e o raio do design system (antes cinza-azulado fixo, 24px e canto de 1,5px).
const CELULA = "h-[var(--ds-h-compacto)] w-full rounded-[var(--ds-r-check)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] px-2 text-xs text-[var(--ds-texto)] outline-none focus:border-[var(--ds-acento)]";
const CELULA_ERRO = "border-[var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)]";
const CELULA_LEITURA = "bg-[var(--ds-superficie-2)] cursor-default";
const TITULO = "px-1 pb-2 text-[var(--ds-t-rotulo)] font-semibold text-[var(--ds-texto-2)]";

/** @param {unknown} v */
const fmt = (v) => (v === null || v === undefined || v === "" ? "—" : typeof v === "number" ? v.toLocaleString("pt-BR") : String(v));

/**
 * Um campo do cartão da linha no celular: o rótulo pequeno em cima e o campo embaixo.
 * @param {{ rotulo: string, largo?: boolean, children?: React.ReactNode }} p
 */
function CampoDoCartao({ rotulo, largo = false, children }) {
  return (
    <div className={`mk-entrada__campo${largo ? " mk-entrada__campo--largo" : ""}`}>
      <span className="mk-entrada__rot">{rotulo}</span>
      {children}
    </div>
  );
}

/**
 * As LINHAS da entrada de animais (rebanho por pasto × categoria, etapa 2): uma por categoria — categoria de
 * manejo (a categoria oficial e o sexo vêm dela; sem sexo na categoria, a pessoa escolhe), cabeças, peso de
 * chegada, peso na origem (só na compra), raça e idade média. Botões para incluir (até 30) e tirar (fica ao
 * menos uma). Em `somenteLeitura` (entrada já gravada: o servidor não edita linhas) mostra a tabela sem campos.
 *
 * @param {{
 *   linhas: Array<Record<string, any>>,
 *   onChange?: (linhas: Array<Record<string, any>>) => void,
 *   categoriasManejo?: Array<Record<string, any>>,
 *   compra?: boolean,
 *   somenteLeitura?: boolean,
 *   erros?: Array<{ indice: number, campos: string[] }>,
 *   onCriarCategoria?: (nome: string, indice: number) => void,
 *   mostrarIcone?: boolean,
 * }} props
 */
export default function LinhasDaEntrada({
  linhas,
  onChange = () => {},
  categoriasManejo = [],
  compra = false,
  somenteLeitura = false,
  erros = [],
  onCriarCategoria = undefined,
  mostrarIcone = false,
}) {
  const celular = useCelular();
  const lista = Array.isArray(linhas) ? linhas : [];
  /** @param {number} i @param {string} campo */
  const comErro = (i, campo) => erros.some((e) => e.indice === i && e.campos.includes(campo));

  /** @param {number} i @param {Record<string, any>} patch */
  const mudar = (i, patch) => onChange(lista.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  /** @param {number} i @param {string} id */
  const escolherCategoria = (i, id) => {
    const cm = categoriasManejo.find((c) => c.id === id);
    mudar(i, {
      categoria_manejo_id: id || "",
      // Como no cadastro de sempre: a categoria oficial é DERIVADA de sexo + faixa de idade; sem faixa, o nome.
      categoria: cm ? categoriaOficialDaCategoriaManejo(cm) || cm.nome || "" : "",
      categoria_manejo_nome: cm?.nome || "",
      ...(cm?.sexo ? { sexo: cm.sexo } : {}),
    });
  };

  const rodape = somenteLeitura ? (
    <p className="px-1 pt-2 text-[var(--ds-t-mini)] text-[var(--ds-texto-3)]">As categorias da entrada não mudam pela edição.</p>
  ) : (
    <div className="flex items-center gap-2 px-1 pt-2">
      <button
        type="button"
        onClick={() => onChange([...lista, linhaVazia()])}
        disabled={lista.length >= MAX_LINHAS_DA_ENTRADA}
        className="ds-botao ds-botao--secundario h-8 rounded-[var(--ds-r-pill)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] px-3 max-md:px-4 text-xs text-[var(--ds-texto)] hover:bg-[var(--ds-superficie-2)] disabled:opacity-40"
      >
        + Incluir categoria
      </button>
      <span className="text-[var(--ds-t-mini)] text-[var(--ds-texto-3)]">
        {lista.length} de {MAX_LINHAS_DA_ENTRADA} categorias
      </span>
    </div>
  );

  const colunas = [
    // D-PROD-435: uma escolha só — a categoria do cadastro; a oficial vem dela, por trás.
    "Categoria",
    "Sexo",
    "Cabeças",
    "Peso chegada (kg)",
    ...(compra ? ["Peso na origem (kg)"] : []),
    "Raça",
    "Idade média (meses)",
  ];

  /**
   * Os campos de uma linha editável, um por coluna. A tabela (computador) e o cartão (celular) usam os mesmos.
   * @param {Record<string, any>} l @param {number} i
   */
  const camposDaLinha = (l, i) => {
    const cm = categoriasManejo.find((c) => c.id === l.categoria_manejo_id);
    const sexoDaCategoria = Boolean(cm?.sexo);
    const n = i + 1;
    return {
      categoria: (
        <>
          <div className={`flex min-h-[var(--ds-h-compacto)] items-center rounded-[var(--ds-r-check)] border bg-[var(--ds-superficie)] ${comErro(i, "categoria_manejo_id") ? CELULA_ERRO : "border-[var(--ds-borda)]"}`}>
          <AutocompleteGenerico
            items={categoriasManejo}
            value={l.categoria_manejo_id}
            onChange={(id) => escolherCategoria(i, id)}
            onCreateNew={onCriarCategoria ? (nome) => onCriarCategoria(nome, i) : undefined}
            createNewLabel="Nova categoria de manejo"
            placeholder="BUSCAR CATEGORIA..."
            displayField="nome"
            searchFields={["nome", "sigla", "sexo", "especie"]}
            className="w-full"
            inputClassName="border-0 shadow-none focus-visible:ring-0 bg-transparent h-[22px] text-xs px-2"
          />
          </div>
          {/* D-PROD-191: o animal da categoria de manejo escolhida, vindo do código. */}
          {mostrarIcone ? <IconeLotePreview categoria={cm ?? null} /> : null}
        </>
      ),
      sexo: (
        // O sexo vem da categoria de manejo; sem sexo na categoria, a pessoa escolhe.
        <B1Select
          aria-label={`Sexo da linha ${n}`}
          value={l.sexo || ""}
          disabled={sexoDaCategoria}
          onChange={(e) => mudar(i, { sexo: e.target.value })}
          className={`${CELULA} ${comErro(i, "sexo") ? CELULA_ERRO : ""} ${sexoDaCategoria ? CELULA_LEITURA : ""}`}
        >
          <option value="">—</option>
          {SEXOS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.nome}
            </option>
          ))}
        </B1Select>
      ),
      cabecas: (
        <input
          type="text"
          inputMode="numeric"
          aria-label={`Cabeças da linha ${n}`}
          aria-invalid={comErro(i, "cabecas")}
          value={l.cabecas ?? ""}
          onChange={(e) => mudar(i, { cabecas: e.target.value })}
          className={`${CELULA} tabular-nums ${comErro(i, "cabecas") ? CELULA_ERRO : ""}`}
        />
      ),
      peso: (
        <input
          type="text"
          inputMode="decimal"
          aria-label={`Peso de chegada da linha ${n}`}
          aria-invalid={comErro(i, "peso_medio_kg")}
          value={l.peso_medio_kg ?? ""}
          onChange={(e) => mudar(i, { peso_medio_kg: e.target.value })}
          className={`${CELULA} tabular-nums ${comErro(i, "peso_medio_kg") ? CELULA_ERRO : ""}`}
        />
      ),
      pesoOrigem: compra ? (
        <input
          type="text"
          inputMode="decimal"
          aria-label={`Peso na origem da linha ${n}`}
          aria-invalid={comErro(i, "peso_origem_medio_kg")}
          value={l.peso_origem_medio_kg ?? ""}
          onChange={(e) => mudar(i, { peso_origem_medio_kg: e.target.value })}
          className={`${CELULA} tabular-nums ${comErro(i, "peso_origem_medio_kg") ? CELULA_ERRO : ""}`}
        />
      ) : null,
      raca: (
        <input
          aria-label={`Raça da linha ${n}`}
          value={l.raca ?? ""}
          onChange={(e) => mudar(i, { raca: e.target.value.toUpperCase() })}
          className={`${CELULA} uppercase`}
        />
      ),
      idade: (
        <input
          type="text"
          inputMode="numeric"
          aria-label={`Idade média da linha ${n}`}
          aria-invalid={comErro(i, "idade_media_meses")}
          value={l.idade_media_meses ?? ""}
          onChange={(e) => mudar(i, { idade_media_meses: e.target.value })}
          className={`${CELULA} tabular-nums ${comErro(i, "idade_media_meses") ? CELULA_ERRO : ""}`}
        />
      ),
      tirar: (
        <button
          type="button"
          aria-label={`Tirar a linha ${n}`}
          title="Tirar esta categoria"
          disabled={lista.length <= 1}
          onClick={() => onChange(lista.filter((_, j) => j !== i))}
          className="h-[var(--ds-h-compacto)] w-[var(--ds-h-compacto)] rounded-[var(--ds-r-pill)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] text-[var(--ds-texto-2)] hover:bg-[var(--ds-superficie-2)] disabled:opacity-40"
        >
          −
        </button>
      ),
    };
  };

  /** Os valores de uma linha já gravada (sem campos). @param {Record<string, any>} l */
  const valoresDaLinha = (l) => ({
    categoria: fmt(l.categoria_manejo_nome || l.categoria),
    sexo: fmt(l.sexo),
    cabecas: fmt(l.cabecas),
    peso: fmt(l.peso_medio_kg),
    pesoOrigem: compra ? fmt(l.peso_origem_medio_kg) : null,
    raca: fmt(l.raca),
    idade: fmt(l.idade_media_meses),
  });

  // D-PROD-568 (item 10): no celular, a tabela de 720 px escondia Raça, Idade e o "Tirar" fora da tela (a barra de
  // rolagem some no iPhone). Lá, cada linha vira um cartão empilhado; no computador, a tabela continua.
  if (celular) {
    return (
      <section className="b1-grupo" data-testid="linhas-da-entrada" aria-label="Animais da entrada (uma linha por categoria)">
        <div className={TITULO}>Animais da entrada (uma linha por categoria)</div>
        <ol className="mk-entrada__cartoes">
          {lista.map((l, i) => {
            const c = somenteLeitura ? valoresDaLinha(l) : camposDaLinha(l, i);
            const editavel = /** @type {any} */ (c);
            return (
              <li key={l.chave ?? l.ordem ?? i} className="mk-entrada__cartao" data-testid="linha-da-entrada" data-field={somenteLeitura ? undefined : `linhas.${i}`}>
                <div className="mk-entrada__cab">
                  <CampoDoCartao rotulo="Categoria" largo>{c.categoria}</CampoDoCartao>
                  {somenteLeitura ? null : <span className="mk-entrada__tirar">{editavel.tirar}</span>}
                </div>
                <div className="mk-entrada__par">
                  <CampoDoCartao rotulo="Sexo">{c.sexo}</CampoDoCartao>
                  <CampoDoCartao rotulo="Cabeças">{c.cabecas}</CampoDoCartao>
                </div>
                <div className="mk-entrada__par">
                  <CampoDoCartao rotulo="Peso chegada (kg)">{c.peso}</CampoDoCartao>
                  {compra ? <CampoDoCartao rotulo="Peso na origem (kg)">{c.pesoOrigem}</CampoDoCartao> : null}
                </div>
                <div className="mk-entrada__par">
                  <CampoDoCartao rotulo="Raça">{c.raca}</CampoDoCartao>
                  <CampoDoCartao rotulo="Idade média (meses)">{c.idade}</CampoDoCartao>
                </div>
              </li>
            );
          })}
        </ol>
        {rodape}
      </section>
    );
  }

  return (
    <section className="b1-grupo" data-testid="linhas-da-entrada" aria-label="Animais da entrada (uma linha por categoria)">
      <div className={TITULO}>Animais da entrada (uma linha por categoria)</div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-separate border-spacing-x-1 border-spacing-y-0.5 text-xs" role="table">
          <thead>
            <tr>
              {colunas.map((c) => (
                <th key={c} scope="col" className="px-1 text-left text-[var(--ds-t-mini)] font-normal text-[var(--ds-texto-2)]">
                  {c}
                </th>
              ))}
              {somenteLeitura ? null : <th scope="col" className="w-[28px]" aria-label="Tirar linha" />}
            </tr>
          </thead>
          <tbody>
            {lista.map((l, i) => {
              if (somenteLeitura) {
                const v = valoresDaLinha(l);
                return (
                  <tr key={l.chave ?? l.ordem ?? i} data-testid="linha-da-entrada">
                    <td className="px-1">{v.categoria}</td>
                    <td className="px-1">{v.sexo}</td>
                    <td className="px-1 tabular-nums">{v.cabecas}</td>
                    <td className="px-1 tabular-nums">{v.peso}</td>
                    {compra ? <td className="px-1 tabular-nums">{v.pesoOrigem}</td> : null}
                    <td className="px-1">{v.raca}</td>
                    <td className="px-1 tabular-nums">{v.idade}</td>
                  </tr>
                );
              }
              const c = camposDaLinha(l, i);
              return (
                <tr key={l.chave ?? i} data-testid="linha-da-entrada" data-field={`linhas.${i}`}>
                  <td className="min-w-[170px] align-top">{c.categoria}</td>
                  <td>{c.sexo}</td>
                  <td>{c.cabecas}</td>
                  <td>{c.peso}</td>
                  {compra ? <td>{c.pesoOrigem}</td> : null}
                  <td>{c.raca}</td>
                  <td>{c.idade}</td>
                  <td>{c.tirar}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rodape}
    </section>
  );
}
