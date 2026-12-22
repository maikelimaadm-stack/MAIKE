import React from "react";
import AutocompleteGenerico from "@/components/financeiro/AutocompleteGenerico";
import { categoriaOficialDaCategoriaManejo } from "@/domain/lotes/categoriaOficialDerivada";
import { MAX_LINHAS_DA_ENTRADA, linhaVazia } from "@/domain/lotes/linhasDaEntrada";
import IconeLotePreview from "./IconeLotePreview.jsx";
import B1Select from "@/components/cadastro/base1/B1Select";
import { useCelular } from "@/components/common/MobileSheet";
import { B1Apoio, B1Linha, B1LinhaAcao, B1LinhaTexto, B1LinhaValor, B1LinhasGrupo, textoDeLinha } from "@/components/cadastro/base1/B1Linhas";
import { numeroNaTela } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

const SEXOS = Object.freeze([
  { id: "Macho", get nome() { return t("livestock.macho2", "MACHO"); } },
  { id: "Fêmea", get nome() { return t("livestock.femea2", "FÊMEA"); } },
  { id: "Misto", get nome() { return t("livestock.misto", "MISTO"); } },
]);

// D-PROD-555: as células com a cor, a linha e o raio do design system (antes cinza-azulado fixo, 24px e canto de 1,5px).
const CELULA = "h-[var(--ds-h-compacto)] w-full rounded-[var(--ds-r-check)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] px-2 text-xs text-[var(--ds-texto)] outline-none focus:border-[var(--ds-acento)]";
const CELULA_ERRO = "border-[var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)]";
const CELULA_LEITURA = "bg-[var(--ds-superficie-2)] cursor-default";
const TITULO = "px-1 pb-2 text-[var(--ds-t-rotulo)] font-semibold text-[var(--ds-texto-2)]";

/** @param {unknown} v */
const fmt = (v) => (v === null || v === undefined || v === "" ? "—" : typeof v === "number" ? numeroNaTela(v) : String(v));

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
    <p className="px-1 pt-2 text-[var(--ds-t-mini)] text-[var(--ds-texto-3)]">{t("livestock.asCategoriasDaEntradaNaoMudamPela", "As categorias da entrada não mudam pela edição.")}</p>
  ) : (
    <div className="flex items-center gap-2 px-1 pt-2">
      <button
        type="button"
        onClick={() => onChange([...lista, linhaVazia()])}
        disabled={lista.length >= MAX_LINHAS_DA_ENTRADA}
        className="ds-botao ds-botao--secundario h-8 rounded-[var(--ds-r-pill)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] px-3 max-md:px-4 text-xs text-[var(--ds-texto)] hover:bg-[var(--ds-superficie-2)] disabled:opacity-40"
      >
        {t("livestock.incluirCategoria2", "+ Incluir categoria")}
      </button>
      <span className="text-[var(--ds-t-mini)] text-[var(--ds-texto-3)]">
        {tn("livestock.deCategorias", "{{nLista}} de {{MAX_LINHAS_DA_ENTRADA}} categorias", { nLista: lista.length, MAX_LINHAS_DA_ENTRADA })}
      </span>
    </div>
  );

  const colunas = [
    // D-PROD-435: uma escolha só — a categoria do cadastro; a oficial vem dela, por trás.
    t("common.categoria", "Categoria"),
    t("livestock.sexo", "Sexo"),
    t("livestock.cabecas", "Cabeças"),
    t("livestock.pesoChegadaKg", "Peso chegada (kg)"),
    ...(compra ? [t("livestock.pesoNaOrigemKg", "Peso na origem (kg)")] : []),
    t("livestock.raca", "Raça"),
    t("livestock.idadeMediaMeses", "Idade média (meses)"),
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
            createNewLabel={t("livestock.novaCategoriaDeManejo", "Nova categoria de manejo")}
            placeholder={t("livestock.buscarCategoria", "Buscar categoria...")}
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
          aria-label={t("livestock.sexoDaLinha", "Sexo da linha {{n}}", { n })}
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
          aria-label={t("livestock.cabecasDaLinha", "Cabeças da linha {{n}}", { n })}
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
          aria-label={t("livestock.pesoDeChegadaDaLinha", "Peso de chegada da linha {{n}}", { n })}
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
          aria-label={t("livestock.pesoNaOrigemDaLinha", "Peso na origem da linha {{n}}", { n })}
          aria-invalid={comErro(i, "peso_origem_medio_kg")}
          value={l.peso_origem_medio_kg ?? ""}
          onChange={(e) => mudar(i, { peso_origem_medio_kg: e.target.value })}
          className={`${CELULA} tabular-nums ${comErro(i, "peso_origem_medio_kg") ? CELULA_ERRO : ""}`}
        />
      ) : null,
      raca: (
        <input
          aria-label={t("livestock.racaDaLinha", "Raça da linha {{n}}", { n })}
          value={l.raca ?? ""}
          onChange={(e) => mudar(i, { raca: e.target.value.toUpperCase() })}
          className={`${CELULA} uppercase`}
        />
      ),
      idade: (
        <input
          type="text"
          inputMode="numeric"
          aria-label={t("livestock.idadeMediaDaLinha", "Idade média da linha {{n}}", { n })}
          aria-invalid={comErro(i, "idade_media_meses")}
          value={l.idade_media_meses ?? ""}
          onChange={(e) => mudar(i, { idade_media_meses: e.target.value })}
          className={`${CELULA} tabular-nums ${comErro(i, "idade_media_meses") ? CELULA_ERRO : ""}`}
        />
      ),
      tirar: (
        <button
          type="button"
          aria-label={t("livestock.tirarALinha", "Tirar a linha {{n}}", { n })}
          title={t("livestock.tirarEstaCategoria", "Tirar esta categoria")}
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
    categoria: fmt(l.categoria_manejo_nome || mostrarGravado(l.categoria, "categoria")),
    sexo: fmt(mostrarGravado(l.sexo)),
    cabecas: fmt(l.cabecas),
    peso: fmt(l.peso_medio_kg),
    pesoOrigem: compra ? fmt(l.peso_origem_medio_kg) : null,
    raca: fmt(l.raca),
    idade: fmt(l.idade_media_meses),
  });

  // D-PROD-568 (item 10): no celular, a tabela de 720 px escondia Raça, Idade e o "Tirar" fora da tela (a barra de
  // rolagem some no iPhone). Lá, cada linha vira um cartão empilhado; no computador, a tabela continua.
  // MODELO BASE1 DO CELULAR: cada categoria é um cartão do modelo (`B1LinhasGrupo`) com as linhas únicas (`B1Linha`).
  // "Tirar" fica no título do cartão; "Incluir categoria" é a linha de ação do modelo.
  if (celular) {
    const tituloDe = (/** @type {number} */ i) => (lista.length > 1 ? t("livestock.animaisDaEntradaCategoria", "Animais da entrada · categoria {{i}}", { i: i + 1 }) : t("livestock.animaisDaEntrada", "Animais da entrada"));
    return (
      <section data-testid="linhas-da-entrada" aria-label={t("livestock.animaisDaEntradaUmaLinhaPorCategoria", "Animais da entrada (uma linha por categoria)")}>
        {lista.map((l, i) => {
          const chave = l.chave ?? l.ordem ?? i;
          if (somenteLeitura) {
            const v = valoresDaLinha(l);
            return (
              <B1LinhasGrupo key={chave} titulo={tituloDe(i)} testId="linha-da-entrada">
                <B1LinhaValor rotulo={t("common.categoria", "Categoria")} valor={textoDeLinha(String(v.categoria))} />
                <B1LinhaValor rotulo={t("livestock.sexo", "Sexo")} valor={textoDeLinha(String(v.sexo))} />
                <B1LinhaValor rotulo={t("livestock.cabecas", "Cabeças")} valor={v.cabecas} />
                <B1LinhaValor rotulo={t("livestock.pesoChegadaKg", "Peso chegada (kg)")} valor={v.peso} />
                {compra ? <B1LinhaValor rotulo={t("livestock.pesoNaOrigemKg", "Peso na origem (kg)")} valor={v.pesoOrigem} /> : null}
                <B1LinhaValor rotulo={t("livestock.raca", "Raça")} valor={textoDeLinha(String(v.raca))} />
                <B1LinhaValor rotulo={t("livestock.idadeMediaMeses", "Idade média (meses)")} valor={v.idade} />
              </B1LinhasGrupo>
            );
          }
          const cm = categoriasManejo.find((c) => c.id === l.categoria_manejo_id);
          const sexoDaCategoria = Boolean(cm?.sexo);
          const n = i + 1;
          return (
            <B1LinhasGrupo
              key={chave}
              titulo={tituloDe(i)}
              testId="linha-da-entrada"
              data-field={`linhas.${i}`}
              acao={lista.length > 1 ? { rotulo: t("livestock.tirar", "Tirar"), tom: "erro", ariaLabel: t("livestock.tirarALinha", "Tirar a linha {{n}}", { n }), onClick: () => onChange(lista.filter((_, j) => j !== i)) } : null}
            >
              <B1Linha rotulo={t("common.categoria", "Categoria")} obrigatorio erro={comErro(i, "categoria_manejo_id")} nota={mostrarIcone && cm ? <IconeLotePreview categoria={cm} /> : null}>
                <AutocompleteGenerico
                  items={categoriasManejo}
                  value={l.categoria_manejo_id}
                  onChange={(id) => escolherCategoria(i, id)}
                  onCreateNew={onCriarCategoria ? (nome) => onCriarCategoria(nome, i) : undefined}
                  createNewLabel={t("livestock.novaCategoriaDeManejo", "Nova categoria de manejo")}
                  placeholder={t("common.escolher", "Escolher")}
                  displayField="nome"
                  searchFields={["nome", "sigla", "sexo", "especie"]}
                />
              </B1Linha>
              {/* O sexo vem da categoria de manejo; sem sexo na categoria, a pessoa escolhe. */}
              <B1Linha rotulo={t("livestock.sexo", "Sexo")} erro={comErro(i, "sexo")} className={sexoDaCategoria ? "is-leitura" : ""}>
                <B1Select aria-label={t("livestock.sexoDaLinha", "Sexo da linha {{n}}", { n })} value={l.sexo || ""} disabled={sexoDaCategoria} onChange={(e) => mudar(i, { sexo: e.target.value })}>
                  <option value="">—</option>
                  {SEXOS.map((sx) => (
                    <option key={sx.id} value={sx.id}>
                      {sx.nome}
                    </option>
                  ))}
                </B1Select>
              </B1Linha>
              <B1LinhaTexto rotulo={t("livestock.cabecas", "Cabeças")} modo="numeric" valor={String(l.cabecas ?? "")} onMudar={(v) => mudar(i, { cabecas: v })} erro={comErro(i, "cabecas")} aria-label={t("livestock.cabecasDaLinha", "Cabeças da linha {{n}}", { n })} placeholder="0" />
              <B1LinhaTexto rotulo={t("livestock.pesoChegadaKg", "Peso chegada (kg)")} modo="decimal" valor={String(l.peso_medio_kg ?? "")} onMudar={(v) => mudar(i, { peso_medio_kg: v })} erro={comErro(i, "peso_medio_kg")} aria-label={t("livestock.pesoDeChegadaDaLinha", "Peso de chegada da linha {{n}}", { n })} placeholder="0,00" />
              {compra ? (
                <B1LinhaTexto rotulo={t("livestock.pesoNaOrigemKg", "Peso na origem (kg)")} modo="decimal" valor={String(l.peso_origem_medio_kg ?? "")} onMudar={(v) => mudar(i, { peso_origem_medio_kg: v })} erro={comErro(i, "peso_origem_medio_kg")} aria-label={t("livestock.pesoNaOrigemDaLinha", "Peso na origem da linha {{n}}", { n })} placeholder="0,00" />
              ) : null}
              <B1LinhaTexto rotulo={t("livestock.raca", "Raça")} valor={String(l.raca ?? "")} onMudar={(v) => mudar(i, { raca: v.toUpperCase() })} aria-label={t("livestock.racaDaLinha", "Raça da linha {{n}}", { n })} placeholder={t("livestock.raca", "Raça")} />
              <B1LinhaTexto rotulo={t("livestock.idadeMediaMeses", "Idade média (meses)")} modo="numeric" valor={String(l.idade_media_meses ?? "")} onMudar={(v) => mudar(i, { idade_media_meses: v })} erro={comErro(i, "idade_media_meses")} aria-label={t("livestock.idadeMediaDaLinha", "Idade média da linha {{n}}", { n })} placeholder="0" />
            </B1LinhasGrupo>
          );
        })}
        {somenteLeitura ? (
          <B1Apoio>{t("livestock.asCategoriasDaEntradaNaoMudamPela", "As categorias da entrada não mudam pela edição.")}</B1Apoio>
        ) : (
          <B1LinhasGrupo>
            <B1LinhaAcao rotulo={t("livestock.incluirCategoria", "Incluir categoria")} aoTocar={() => onChange([...lista, linhaVazia()])} desabilitado={lista.length >= MAX_LINHAS_DA_ENTRADA} nota={t("livestock.deCategorias2", "{{quantas}} de {{maximo}} categorias", { quantas: lista.length, maximo: MAX_LINHAS_DA_ENTRADA })} />
          </B1LinhasGrupo>
        )}
      </section>
    );
  }

  return (
    <section className="b1-grupo" data-testid="linhas-da-entrada" aria-label={t("livestock.animaisDaEntradaUmaLinhaPorCategoria", "Animais da entrada (uma linha por categoria)")}>
      <div className={TITULO}>{t("livestock.animaisDaEntradaUmaLinhaPorCategoria", "Animais da entrada (uma linha por categoria)")}</div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-separate border-spacing-x-1 border-spacing-y-0.5 text-xs" role="table">
          <thead>
            <tr>
              {colunas.map((c) => (
                <th key={c} scope="col" className="px-1 text-left text-[var(--ds-t-mini)] font-normal text-[var(--ds-texto-2)]">
                  {c}
                </th>
              ))}
              {somenteLeitura ? null : <th scope="col" className="w-[28px]" aria-label={t("livestock.tirarLinha", "Tirar linha")} />}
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
