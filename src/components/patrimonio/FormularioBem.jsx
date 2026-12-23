import React, { useEffect, useMemo, useRef, useState } from "react";
import { DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { useQueryClient } from "@tanstack/react-query";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroRapidoSheet from "@/components/common/CadastroRapidoSheet";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { formatarDia, hojeNoFuso } from "@/lib/diaCivil";
import { formatarNumero } from "@/lib/dinheiroDecimal";
import { lerErroGestao } from "@/lib/gestaoErros";
import { mensagemErroPatrimonio } from "@/lib/patrimonioErros";
import { AvisoGestao, CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoNumero, EscolhaSegmentada } from "@/components/financeiroGestao/CamposLancamento";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import MedidorBem from "@/components/patrimonio/MedidorBem";
import TanquesBem from "@/components/patrimonio/TanquesBem";
import AquisicaoDepreciacaoBem from "@/components/patrimonio/AquisicaoDepreciacaoBem";
import FormularioTipo, { OPCOES_TIPO_DE_BEM } from "@/components/patrimonio/FormularioTipo";
import { listarOpcoesBem } from "@/services/bemPatrimonialService";
import { RECURSOS_CATALOGO, buscarCatalogoPorNome, criarCatalogo } from "@/services/patrimonioCatalogoService";
import { PROPRIEDADES, ROTULO_PROPRIEDADE, UFS, campoAplicavel, capacidadesDaNatureza, ehMedidorContador, ehNatureza } from "@/lib/patrimonioDominio";
import { B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import {
  ABAS_BEM,
  CHAVE_OPCOES_PATRIMONIO,
  LIMITES_BEM,
  LIMITES_CAPACIDADE,
  LOCALE_BEM,
  OPCOES_UNIDADE_CAPACIDADE,
  OPCOES_USA_PRODUTO,
  abaDoCampo,
  estadoInicialDoBem,
  formaDoEstado,
  medidorCorrigivel,
  mostraLeituraAtual,
  rotuloDoCentro,
  usaCustoDeUso,
  validarBem,
} from "@/components/patrimonio/bemFormulario";
import { simboloDaEmpresa } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

export const FORMULARIO_BEM_ID = "formulario-bem-patrimonial-base1";
/** A guia dos campos criados no MAK Studio. */
const ABA_MAIS = "mais";
const FORMULARIO_TIPO_RAPIDO_ID = "formulario-tipo-rapido-bem";

/** D-PROD-202: unidade do "Custo por hora/km" pelo medidor do bem (snapshot na linha de máquina da atividade). */
const SUFIXO_DO_CUSTO = /** @type {Record<string, string>} */ ({ HORIMETRO: "/h", ODOMETRO: "/km", CICLOS: "/ciclo" });

/** @typedef {import('./bemFormulario').EstadoBem} EstadoBem */
/** @typedef {import('./TanquesBem').ProdutoRecusado} ProdutoRecusado */

/**
 * Ações de catálogo dentro do Bem (`acoesDeCatalogoNoBem`, D-PROD-162).
 * @typedef {{ criarCatalogo: boolean, produtosDoTanque: boolean }} AcoesCatalogoDoBem
 */

/** @param {any} o */
const referenciaDaOpcao = (o) => (o ? { id: String(o.id), rotulo: String(o.nome ?? "") } : null);

/** Texto digitado na busca → nome inicial do cadastro rápido (como digitado; o campo só exibe em maiúsculas). @param {string} busca */
const nomeInicial = (busca) => String(busca ?? "").trim();

/**
 * "+ Novo tipo" do formulário do Bem (D-PROD-169, D-PROD-95): o cadastro
 * rápido abre por cima, com o Tipo de bem do bem (travado) e o Nome. O POST vai
 * com `{natureza, nome}`: o servidor põe o tipo na família padrão do Tipo de
 * bem e gera o código (P-05). Criou → o tipo fica escolhido no bem. 409 de nome
 * repetido → "Já existe…" com "Usar o existente" (procura o homônimo ATIVO do
 * mesmo Tipo de bem).
 *
 * Fica FORA do `<form>` do bem: o evento de envio do formulário rápido (num
 * portal) não pode chegar ao `onSubmit` do bem.
 *
 * @param {{
 *   pedido: { nome: string, natureza: string } | null,
 *   onFechar: () => void,
 *   onEscolher: (opcao: any) => void,
 * }} props
 */
function CadastroRapidoTipoBem({ pedido, onFechar, onEscolher }) {
  const queryClient = useQueryClient();
  const [salvando, setSalvando] = useState(false);
  const [duplicado, setDuplicado] = useState(/** @type {{ nome: string } | null} */ (null));
  const [procurando, setProcurando] = useState(false);

  const fechar = () => {
    if (salvando || procurando) return;
    setDuplicado(null);
    onFechar();
  };

  /** @param {{ natureza: string, nome: string, salto_maximo_medidor?: string|null }} dados */
  const salvar = async (dados) => {
    if (!pedido || salvando) return;
    setSalvando(true);
    setDuplicado(null);
    try {
      const criado = await criarCatalogo(RECURSOS_CATALOGO.TIPOS, {
        natureza: pedido.natureza,
        nome: dados.nome,
        salto_maximo_medidor: dados.salto_maximo_medidor ?? null,
      });
      await queryClient.invalidateQueries({ queryKey: CHAVE_OPCOES_PATRIMONIO });
      notifySuccess(t("common.sucesso", "Sucesso"), t("inventory.tipoCriado", "Tipo criado"));
      onEscolher(criado);
      onFechar();
    } catch (erro) {
      if (lerErroGestao(erro).code === "PATRIMONIO_NOME_DUPLICADO") setDuplicado({ nome: String(dados.nome ?? "") });
      else notifyWarning(t("common.atencao", "Atenção"), mensagemErroPatrimonio(erro, t("inventory.naoFoiPossivelSalvarOTipo", "Não foi possível salvar o tipo.")));
    } finally {
      setSalvando(false);
    }
  };

  const usarExistente = async () => {
    if (!pedido || !duplicado || procurando) return;
    setProcurando(true);
    try {
      const existente = await buscarCatalogoPorNome(RECURSOS_CATALOGO.TIPOS, duplicado.nome, { natureza: pedido.natureza });
      if (!existente) {
        notifyWarning(t("common.atencao", "Atenção"), t("inventory.oTipoComEsteNomeEstaInativo", "O tipo com este nome está inativo (ou não está disponível): reative em “⋯ › Gerenciar tipos” ou use outro nome."));
        return;
      }
      setDuplicado(null);
      onEscolher(existente);
      onFechar();
    } catch (erro) {
      notifyWarning(t("common.atencao", "Atenção"), mensagemErroPatrimonio(erro, t("inventory.naoFoiPossivelProcurarOTipoExistente", "Não foi possível procurar o tipo existente.")));
    } finally {
      setProcurando(false);
    }
  };

  return (
    <CadastroRapidoSheet open={Boolean(pedido)} onClose={fechar} title={t("inventory.novoTipo", "Novo tipo")} formId={FORMULARIO_TIPO_RAPIDO_ID} saving={salvando || procurando}>
      {pedido ? (
        <div data-testid="bem-tipo-rapido">
          <FormularioTipo formId={FORMULARIO_TIPO_RAPIDO_ID} naturezaFixa={pedido.natureza} initialData={{ nome: pedido.nome }} onSubmit={salvar} />
          {duplicado ? (
            <div className="px-3 pb-3">
              <AvisoGestao testId="bem-catalogo-duplicado">
                <p>{t("inventory.jaExisteUmTipoComEsteNome", "Já existe um tipo com este nome neste Tipo de bem. Nada foi gravado.")}</p>
                <button type="button" className="ds-botao ds-botao--secundario mt-1 min-h-8 rounded-full border border-[var(--ds-aviso-borda)] bg-[var(--ds-superficie)] px-3 max-md:px-4 font-medium [@media(pointer:coarse)]:min-h-11" onClick={usarExistente} disabled={procurando}>
                  {procurando ? t("inventory.procurando", "Procurando…") : t("inventory.usarOExistente", "Usar o existente")}
                </button>
              </AvisoGestao>
            </div>
          ) : null}
        </div>
      ) : null}
    </CadastroRapidoSheet>
  );
}

/**
 * Formulário do Bem Patrimonial (D-PROD-157; D-PROD-162; D-PROD-169), com abas Base1:
 *  - Identificação: propriedade, responsáveis e características (os campos de
 *    placa, chassi, série, potência, construção e compatibilidade aparecem só
 *    para o Tipo de bem que os admite — §2). D-PROD-169: Área e Localização
 *    saíram da tela (o que já estiver gravado nelas fica como está);
 *  - Operação (medidor e, para máquinas, veículos e equipamentos, os tanques
 *    com os Produtos aceitos); Aquisição e depreciação (com a prévia).
 *
 * D-PROD-169: o bem tem duas escolhas — o "Tipo de bem" (a natureza, lista
 * fixa) e o "Tipo" (cadastro do usuário, só os tipos ativos do Tipo de bem).
 * Sem família na tela. O "+ Novo tipo" (quem cadastra OU edita bem:
 * `criarCatalogo`) cria no Tipo de bem do bem e o tipo criado fica escolhido.
 * O Tipo de bem não muda depois de gravado (na edição fica travado); trocar o
 * Tipo de bem de um bem novo limpa o tipo.
 *
 * Sem chave "Ativo": inativar/reativar é ação própria da tela. O envio entrega
 * a FORMA do corpo (`formaDeEdicaoDoBem`); a tela decide POST ou PATCH mínimo.
 * `produtoRecusado` = o Produto aceito que o servidor recusou no último envio
 * (422 `TANQUE_PRODUTO_INVALIDO`): a aba Operação o mostra marcado.
 *
 * @param {{
 *   detalhe?: any,
 *   duplicarDe?: any,
 *   empresaId: string|null,
 *   fuso?: string|null,
 *   readOnly?: boolean,
 *   onSubmit: (forma: Record<string, any>) => void,
 *   acoesCatalogo?: AcoesCatalogoDoBem,
 *   produtoRecusado?: ProdutoRecusado|null,
 *   onRetirarRecusado?: () => void,
 *   mais?: import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null,
 * }} props `mais`: os campos criados no MAK Studio (D-PROD-774)
 */
export default function FormularioBem({
  detalhe = null,
  duplicarDe = null,
  empresaId,
  fuso = null,
  readOnly = false,
  onSubmit,
  acoesCatalogo = { criarCatalogo: false, produtosDoTanque: false },
  produtoRecusado = null,
  onRetirarRecusado = undefined,
  mais = null,
}) {
  const editando = Boolean(detalhe?.id);
  const [form, setForm] = useState(() => estadoInicialDoBem(editando ? detalhe : duplicarDe, { duplicar: !editando && Boolean(duplicarDe) }));
  const [aba, setAba] = useState(/** @type {string} */ (produtoRecusado ? ABAS_BEM.OPERACAO : ABAS_BEM.IDENTIFICACAO));
  const [erros, setErros] = useState(/** @type {Record<string, string>} */ ({}));
  const [cadastroRapido, setCadastroRapido] = useState(/** @type {{ nome: string, natureza: string } | null} */ (null));
  const maisRef = useRef(/** @type {import("@/components/makStudio/maisCampos").ControleDoBloco|null} */ (null));
  // A cópia leva os campos criados, como leva os outros; sem o id, o bloco sabe que o bem ainda vai nascer.
  const registroDoBloco = useMemo(() => (editando ? detalhe : duplicarDe ? { extras: duplicarDe.extras } : null), [editando, detalhe, duplicarDe]);
  const podeCriarCatalogo = !readOnly && acoesCatalogo.criarCatalogo === true;

  // O servidor recusou um Produto aceito (422): a aba dos tanques mostra qual.
  useEffect(() => {
    if (produtoRecusado) setAba(ABAS_BEM.OPERACAO);
  }, [produtoRecusado]);

  // Consulta (somente leitura): o formulário espelha o detalhe. Um detalhe relido
  // sem versão nova do bem (ex.: o tipo dele renomeado em "⋯ › Gerenciar tipos",
  // D-PROD-169) atualiza a tela sem remontar — a aba aberta continua. Na edição
  // o digitado nunca é trocado.
  const detalheMostrado = useRef(detalhe);
  useEffect(() => {
    if (!readOnly || !editando || detalhe === detalheMostrado.current) return;
    detalheMostrado.current = detalhe;
    setForm(estadoInicialDoBem(detalhe, { duplicar: false }));
  }, [detalhe, readOnly, editando]);

  const natureza = ehNatureza(form.natureza) ? form.natureza : null;
  const cap = capacidadesDaNatureza(natureza);
  const aplica = (/** @type {string} */ campo) => campoAplicavel(natureza, campo);
  // "Hoje" da leitura do medidor = dia da FAZENDA (o servidor valida no fuso da empresa); sem fuso, o do navegador.
  const hoje = hojeNoFuso(fuso);
  const medidorOriginal = editando ? (detalhe.medidor ?? null) : null;
  // D-PROD-159 (X2): leitura registrada por abastecimento confirmado = piso do medidor.
  const medidorOperacional = editando ? (detalhe.medidor_operacional ?? null) : null;
  const contexto = { editando, medidorOriginal, hoje, medidorOperacional };
  const tipoDoMedidorFixo = editando && ehMedidorContador(medidorOriginal?.tipo) && !medidorCorrigivel(medidorOriginal, medidorOperacional);

  /** Tira o erro da chave e das chaves de dentro dela (`medidor` → `medidor.tipo`). @param {string} chave */
  const limparErro = (chave) =>
    setErros((atual) => {
      const restantes = Object.keys(atual).filter((k) => k !== chave && !k.startsWith(`${chave}.`));
      if (restantes.length === Object.keys(atual).length) return atual;
      return Object.fromEntries(restantes.map((k) => [k, atual[k]]));
    });

  /** @template {keyof EstadoBem} K @param {K} campo @param {EstadoBem[K]} valor */
  const set = (campo, valor) => {
    setForm((prev) => ({ ...prev, [campo]: valor }));
    limparErro(String(campo));
  };

  /** Tipo de bem: só num bem novo (gravado, ele não muda); trocar limpa o tipo. @param {string} valor */
  const escolherNatureza = (valor) => {
    if (editando || readOnly) return;
    setForm((prev) => (prev.natureza === valor ? prev : { ...prev, natureza: valor, tipo: null }));
    limparErro("natureza");
    limparErro("tipo");
  };

  const escolherTipo = (opcao) => set("tipo", referenciaDaOpcao(opcao));

  /** "+ Novo tipo": no Tipo de bem escolhido no bem. @param {string} busca */
  const pedirNovoTipo = (busca) => {
    if (!natureza) return;
    setCadastroRapido({ nome: nomeInicial(busca), natureza });
  };
  /** O tipo criado (ou o existente escolhido) fica escolhido no bem. @param {any} opcao */
  const escolherDoCadastroRapido = (opcao) => {
    if (!opcao || typeof opcao !== "object" || !opcao.id) return;
    escolherTipo(opcao);
  };

  const escolherPropriedade = (valor) => {
    setForm((prev) => ({ ...prev, propriedade: valor, proprietario: valor === "PROPRIO" ? null : prev.proprietario }));
    limparErro("propriedade");
    limparErro("depreciacao.depreciavel");
  };

  /** @param {Partial<EstadoBem['medidor']>} mudanca */
  const alterarMedidor = (mudanca) => {
    setForm((prev) => ({ ...prev, medidor: { ...prev.medidor, ...mudanca } }));
    limparErro("medidor");
  };
  /** @param {(atual: EstadoBem['tanques']) => EstadoBem['tanques']} atualizar */
  const alterarTanques = (atualizar) => setForm((prev) => ({ ...prev, tanques: atualizar(prev.tanques) }));
  /** @param {Partial<EstadoBem['aquisicao']>} mudanca */
  const alterarAquisicao = (mudanca) => {
    setForm((prev) => ({ ...prev, aquisicao: { ...prev.aquisicao, ...mudanca } }));
    for (const campo of Object.keys(mudanca)) limparErro(`aquisicao.${campo}`);
    limparErro("depreciacao.data_inicio_depreciacao");
    limparErro("depreciacao.valor_residual");
  };
  /** @param {Partial<EstadoBem['depreciacao']>} mudanca */
  const alterarDepreciacao = (mudanca) => {
    setForm((prev) => ({ ...prev, depreciacao: { ...prev.depreciacao, ...mudanca } }));
    for (const campo of Object.keys(mudanca)) limparErro(`depreciacao.${campo}`);
    if ("vidaUnidade" in mudanca) limparErro("depreciacao.vida");
    if ("depreciavel" in mudanca && !mudanca.depreciavel) limparErro("depreciacao");
  };
  /** @param {Record<string, string>} novos */
  const marcarErros = (novos) => setErros((atual) => ({ ...atual, ...novos }));

  const enviar = (ev) => {
    ev.preventDefault();
    if (readOnly) return;
    const novos = validarBem(form, contexto);
    const chaves = Object.keys(novos);
    // O que falta nos campos criados já fica vermelho lá; o conjunto só vai no envio se algo mudou.
    const doStudio = maisRef.current ? maisRef.current.conferir() : {};
    if (chaves.length || !doStudio) {
      setErros(novos);
      setAba(chaves.length ? abaDoCampo(chaves[0]) : ABA_MAIS);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.reviseOsCamposDestacados", "Revise os campos destacados."));
      return;
    }
    onSubmit({ ...formaDoEstado(form, contexto), ...doStudio });
  };

  /** @type {Array<{ id: string, label: string }>} */
  const abas = [
    { id: ABAS_BEM.IDENTIFICACAO, label: t("inventory.identificacao", "Identificação") },
    { id: ABAS_BEM.PROPRIEDADE, label: t("inventory.propriedadeEResponsaveis", "Propriedade e responsáveis") },
    { id: ABAS_BEM.CARACTERISTICAS, label: t("inventory.caracteristicas", "Características") },
  ];
  if (cap && cap.medidor !== "PROIBIDO") abas.push({ id: ABAS_BEM.OPERACAO, label: t("inventory.operacao", "Operação") });
  abas.push({ id: ABAS_BEM.AQUISICAO, label: t("inventory.aquisicaoEDepreciacao", "Aquisição e depreciação") });
  if (mais) abas.push({ id: ABA_MAIS, label: t("studio.maisCampos", "Mais campos") });
  const numeradas = abas.map((a, i) => ({ ...a, label: `${i + 1}. ${a.label}` }));

  /** Seletor de opções da EMPRESA (responsável, parceiro, centro de custo). */
  const seletorDaEmpresa = (/** @type {{ rotulo: string, testId: string, recurso: 'responsaveis'|'parceiros'|'centros-custo', campo: 'responsavel'|'proprietario'|'centro_custo', span: number }} */ s) => (
    <SeletorPaginadoGestao
      rotulo={s.rotulo}
      testId={s.testId}
      chave={["patrimonio", s.recurso, empresaId]}
      buscar={({ q, cursor, limit }) => listarOpcoesBem(s.recurso, empresaId, { q, cursor, limit })}
      value={form[s.campo]}
      onChange={(o) => set(s.campo, s.recurso === "centros-custo" && o ? { id: String(o.id), rotulo: rotuloDoCentro(o) } : referenciaDaOpcao(o))}
      readOnly={readOnly}
      permitirLimpar
      textoVazio={t("inventory.nenhum", "— Nenhum —")}
      span={s.span}
    />
  );

  const identificacao = () => (
    <div className="mg-b1-form-grid col-span-12 grid grid-cols-12 gap-x-3 gap-y-2" data-testid="bem-identificacao">
      {readOnly && editando ? (
        <CampoTexto
          label={t("inventory.nPatrimonial", "Nº patrimonial")}
          span={2}
          value={String(detalhe.numero ?? "")}
          onChange={() => {}}
          readOnly
          placeholder={t("inventory.geradoAoSalvar", "Gerado ao salvar")}
        />
      ) : null}
      <CampoTexto label={t("common.nome", "Nome")} required span={6} value={form.nome} onChange={(v) => set("nome", v)} readOnly={readOnly} maxLength={120} error={erros.nome} placeholder={t("inventory.exTratorTp02", "Ex.: Trator TP-02")} />
      <CampoTexto
        label={t("inventory.codigoDeFrota", "Código de frota")}
        span={editando ? 2 : 4}
        value={form.codigo_frota}
        onChange={(v) => set("codigo_frota", v)}
        readOnly={readOnly}
        maxLength={16}
        error={erros.codigo_frota}
        placeholder={t("inventory.exTp02", "Ex.: TP-02")}
      />
      {editando ? <CampoTexto label={t("common.situacao", "Situação")} span={2} value={detalhe.ativo === false ? t("common.inativo", "Inativo") : t("common.ativo", "Ativo")} onChange={() => {}} readOnly /> : null}
      <CampoSelect
        label={t("inventory.tipoDeBem", "Tipo de bem")}
        value={form.natureza}
        onChange={escolherNatureza}
        options={OPCOES_TIPO_DE_BEM}
        placeholder={t("inventory.escolhaOTipoDeBem", "— Escolha o tipo de bem —")}
        readOnly={readOnly || editando}
        required
        error={erros.natureza || undefined}
        span={4}
      />
      <SeletorPaginadoGestao
        rotulo={t("inventory.tipo", "Tipo")}
        testId="bem-seletor-tipo"
        chave={["patrimonio", "tipos", natureza]}
        buscar={({ q, cursor, limit }) => listarOpcoesBem("tipos", null, { q, cursor, limit, natureza })}
        value={form.tipo}
        onChange={escolherTipo}
        readOnly={readOnly}
        bloqueadoMotivo={natureza ? null : t("inventory.escolhaOTipoDeBemPrimeiro", "Escolha o tipo de bem primeiro")}
        obrigatorio
        textoVazio={t("inventory.escolhaOTipo", "— Escolha o tipo —")}
        erro={erros.tipo || undefined}
        span={8}
        onCriarNovo={podeCriarCatalogo && natureza ? pedirNovoTipo : undefined}
        rotuloCriarNovo={t("inventory.novoTipo", "Novo tipo")}
      />
      {!natureza && !readOnly ? (
        <div className="col-span-12">
          <AvisoGestao tone="blue" testId="bem-escolha-tipo-de-bem">
            {t("inventory.escolhaOTipoDeBemBenfeitoriaMaquina", "Escolha o tipo de bem (benfeitoria, máquina, veículo…): ele define as abas e os campos do bem e não muda depois de gravado. Depois escolha o tipo (ou crie um em “+ Novo tipo”).")}
          </AvisoGestao>
        </div>
      ) : null}
      {form.natureza === "IMPLEMENTO" ? (
        <div className="b1-form-embutido col-span-12 grid grid-cols-12 gap-x-3 gap-y-2 rounded-lg !rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] p-3" data-testid="bem-produto">
          <EscolhaSegmentada
            rotulo={t("inventory.levaProdutoVenenoAdubo", "Leva produto (veneno, adubo)?")}
            opcoes={OPCOES_USA_PRODUTO}
            value={form.usa_produto}
            onChange={(v) => set("usa_produto", /** @type {'SIM'|'NAO'} */ (v))}
            readOnly={readOnly}
            testId="bem-usa-produto"
          />
          {form.usa_produto === "SIM" ? (
            <>
              <CampoNumero
                label={t("inventory.quantoCabeNoTanque", "Quanto cabe no tanque")}
                required
                value={form.capacidade}
                onChange={(v) => set("capacidade", v)}
                locale={LOCALE_BEM}
                limites={LIMITES_CAPACIDADE}
                span={6}
                readOnly={readOnly}
                error={erros.capacidade || null}
                testId="bem-capacidade"
              />
              <EscolhaSegmentada
                rotulo={t("inventory.medida", "Medida")}
                opcoes={OPCOES_UNIDADE_CAPACIDADE}
                value={form.capacidade_unidade}
                onChange={(v) => set("capacidade_unidade", v)}
                readOnly={readOnly}
                span={6}
                testId="bem-capacidade-unidade"
              />
              <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]" data-testid="bem-produto-dica">
                {t("inventory.noLancamentoOProdutoEContadoPor", "No lançamento, o produto é contado por implemento cheio (tanque cheio).")}
              </B1TextoDeApoio>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const propriedade = () => (
    <div className="mg-b1-form-grid col-span-12 grid grid-cols-12 gap-x-3 gap-y-2" data-testid="bem-propriedade">
      <CampoSelect
        label={t("inventory.propriedade", "Propriedade")}
        value={form.propriedade}
        onChange={escolherPropriedade}
        options={PROPRIEDADES.map((p) => ({ value: p, label: ROTULO_PROPRIEDADE[p] }))}
        readOnly={readOnly}
        required
        span={4}
      />
      {form.propriedade !== "PROPRIO"
        ? seletorDaEmpresa({ rotulo: t("inventory.proprietario", "Proprietário"), testId: "bem-seletor-proprietario", recurso: "parceiros", campo: "proprietario", span: 8 })
        : null}
      {seletorDaEmpresa({ rotulo: t("inventory.responsavel", "Responsável"), testId: "bem-seletor-responsavel", recurso: "responsaveis", campo: "responsavel", span: form.propriedade !== "PROPRIO" ? 6 : 4 })}
      {seletorDaEmpresa({ rotulo: t("inventory.centroDeCusto", "Centro de custo"), testId: "bem-seletor-centro-custo", recurso: "centros-custo", campo: "centro_custo", span: form.propriedade !== "PROPRIO" ? 6 : 4 })}
    </div>
  );

  const caracteristicas = () => (
    <div className="mg-b1-form-grid col-span-12 grid grid-cols-12 gap-x-3 gap-y-2" data-testid="bem-caracteristicas">
      <CampoTexto label={t("inventory.marca", "Marca")} span={4} value={form.marca} onChange={(v) => set("marca", v)} readOnly={readOnly} maxLength={80} />
      <CampoTexto label={t("inventory.modelo", "Modelo")} span={4} value={form.modelo} onChange={(v) => set("modelo", v)} readOnly={readOnly} maxLength={80} />
      <CampoTexto
        label={t("inventory.anoDeFabricacao", "Ano de fabricação")}
        span={2}
        value={form.ano_fabricacao}
        onChange={(v) => set("ano_fabricacao", v)}
        readOnly={readOnly}
        inputMode="numeric"
        maxLength={4}
        error={erros.ano_fabricacao}
      />
      <CampoTexto
        label={t("inventory.anoDoModelo", "Ano do modelo")}
        span={2}
        value={form.ano_modelo}
        onChange={(v) => set("ano_modelo", v)}
        readOnly={readOnly}
        inputMode="numeric"
        maxLength={4}
        error={erros.ano_modelo}
      />
      {aplica("numero_serie") ? (
        <CampoTexto label={t("inventory.numeroDeSerie", "Número de série")} span={4} value={form.numero_serie} onChange={(v) => set("numero_serie", v)} readOnly={readOnly} maxLength={40} />
      ) : null}
      {aplica("chassi") ? (
        <CampoTexto label={t("inventory.chassi", "Chassi")} span={4} value={form.chassi} onChange={(v) => set("chassi", v)} readOnly={readOnly} maxLength={17} error={erros.chassi} />
      ) : null}
      {aplica("potencia_cv") ? (
        <CampoNumero
          label={t("inventory.potencia", "Potência")}
          sufixo="cv"
          value={form.potencia_cv}
          onChange={(v) => set("potencia_cv", v)}
          locale={LOCALE_BEM}
          limites={LIMITES_BEM.MEDIDA}
          readOnly={readOnly}
          span={4}
          error={erros.potencia_cv || null}
          testId="bem-potencia"
        />
      ) : null}
      {aplica("placa") ? (
        <>
          <CampoTexto label={t("inventory.placa", "Placa")} span={4} value={form.placa} onChange={(v) => set("placa", v)} readOnly={readOnly} maxLength={8} error={erros.placa} placeholder={t("inventory.abc1d23", "ABC1D23")} />
          <CampoSelect
            label={t("inventory.ufDaPlaca", "UF da placa")}
            value={form.placa_uf}
            onChange={(v) => set("placa_uf", v)}
            options={UFS.map((uf) => ({ value: uf, label: uf }))}
            placeholder="—"
            readOnly={readOnly}
            span={2}
          />
          <CampoTexto
            label={t("inventory.renavam", "Renavam")}
            span={4}
            value={form.renavam}
            onChange={(v) => set("renavam", v)}
            readOnly={readOnly}
            inputMode="numeric"
            maxLength={11}
            error={erros.renavam}
          />
        </>
      ) : null}
      {aplica("material") ? (
        <>
          <CampoTexto label={t("inventory.material", "Material")} span={8} value={form.material} onChange={(v) => set("material", v)} readOnly={readOnly} maxLength={80} placeholder={t("inventory.exMadeiraAlvenaria", "Ex.: Madeira, alvenaria")} />
          <CampoTexto
            label={t("inventory.anoDeConclusao", "Ano de conclusão")}
            span={4}
            value={form.ano_conclusao}
            onChange={(v) => set("ano_conclusao", v)}
            readOnly={readOnly}
            inputMode="numeric"
            maxLength={4}
            error={erros.ano_conclusao}
          />
        </>
      ) : null}
      {aplica("compatibilidade") ? (
        <CampoTexto
          label={t("inventory.compatibilidade", "Compatibilidade")}
          span={12}
          value={form.compatibilidade}
          onChange={(v) => set("compatibilidade", v)}
          readOnly={readOnly}
          maxLength={255}
          placeholder={t("inventory.exTratoresAcimaDe75Cv", "Ex.: Tratores acima de 75 CV")}
        />
      ) : null}
      <CampoTextoLongo label={t("inventory.especificacoes", "Especificações")} value={form.especificacoes} onChange={(v) => set("especificacoes", v)} readOnly={readOnly} maxLength={1000} />
      <CampoTextoLongo label={t("common.observacoes", "Observações")} value={form.observacoes} onChange={(v) => set("observacoes", v)} readOnly={readOnly} maxLength={2000} />
    </div>
  );

  const operacao = () => (
    <div className="mg-b1-form-grid col-span-12 grid grid-cols-12 gap-x-3 gap-y-2">
      <MedidorBem
        medidor={form.medidor}
        onChange={alterarMedidor}
        regra={cap?.medidor === "OBRIGATORIO" ? "OBRIGATORIO" : "OPCIONAL"}
        comLeituraAtual={mostraLeituraAtual(form, contexto)}
        tipoFixo={tipoDoMedidorFixo}
        readOnly={readOnly}
        erros={erros}
        hoje={hoje}
        motivoFixo={
          medidorOperacional
            ? t("inventory.haLeituraRegistradaPorOTipoE", "Há leitura registrada por {{origem}}: o tipo e a leitura inicial não mudam, e um ajuste não pode ser menor que {{leitura}} nem anterior a {{data}}.", {
                origem: medidorOperacional.origem === "ATIVIDADE" ? t("inventory.lancamentoDeAtividade", "lançamento de atividade") : t("inventory.abastecimento", "abastecimento"),
                leitura: formatarNumero(String(medidorOperacional.leitura ?? ""), { casasMin: 0, casasMax: 4 }),
                data: formatarDia(medidorOperacional.data, LOCALE_BEM),
              })
            : null
        }
      />
      {usaCustoDeUso(natureza) ? (
        <CampoNumero
          label={t("inventory.custoPorHoraKm", "Custo por hora/km")}
          sufixo={`${simboloDaEmpresa()}${SUFIXO_DO_CUSTO[form.medidor.tipo] ?? ""}`}
          value={form.custo_uso_unitario}
          onChange={(v) => set("custo_uso_unitario", v)}
          locale={LOCALE_BEM}
          limites={LIMITES_BEM.MEDIDA}
          readOnly={readOnly}
          span={4}
          error={erros.custo_uso_unitario || null}
          testId="bem-custo-uso"
        />
      ) : null}
      {cap?.tanques ? (
        <TanquesBem
            tanques={form.tanques}
            onChange={alterarTanques}
            readOnly={readOnly}
            erros={erros}
            limparErro={limparErro}
            empresaId={empresaId}
            podeListarProdutos={acoesCatalogo.produtosDoTanque === true}
            recusa={produtoRecusado}
            onRetirarRecusado={onRetirarRecusado}
          />
      ) : null}
    </div>
  );

  const renderAba = (/** @type {string} */ id) => {
    if (id === ABA_MAIS) return mais ? <mais.Bloco ref={maisRef} mais={mais} registro={registroDoBloco} editando={!readOnly} /> : null;
    if (id === ABAS_BEM.PROPRIEDADE) return propriedade();
    if (id === ABAS_BEM.CARACTERISTICAS) return caracteristicas();
    if (id === ABAS_BEM.OPERACAO) return operacao();
    if (id === ABAS_BEM.AQUISICAO) {
      return (
        <AquisicaoDepreciacaoBem
          estado={form}
          alterarAquisicao={alterarAquisicao}
          alterarDepreciacao={alterarDepreciacao}
          marcarErros={marcarErros}
          readOnly={readOnly}
          erros={erros}
          empresaId={empresaId}
          previaGravada={editando ? (detalhe.depreciacao?.previa ?? null) : null}
          hoje={hoje}
        />
      );
    }
    return identificacao();
  };

  return (
    <CadastroFormShell embedded title={editando ? t("inventory.editarBemPatrimonial", "Editar bem patrimonial") : t("inventory.novoBemPatrimonial", "Novo bem patrimonial")}>
      <div className="mg-b1-record-form">
        <form id={FORMULARIO_BEM_ID} onSubmit={enviar} className="b1 w-full min-h-0" noValidate data-testid="b1-form" data-densidade={DENSIDADE_BASE1}>
          <Base1PanelTabs
            tabs={numeradas}
            value={aba}
            onChange={setAba}
            preferenceKey="bem_patrimonial_form_panels_v1"
            animationKey={detalhe?.id ?? "novo"}
            renderPanel={renderAba}
          />
        </form>
      </div>
      <CadastroRapidoTipoBem pedido={cadastroRapido} onFechar={() => setCadastroRapido(null)} onEscolher={escolherDoCadastroRapido} />
    </CadastroFormShell>
  );
}
