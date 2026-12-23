/*
 * GUIA DE EDIÇÃO — CADASTRO DE ÍCONES: uploads e URLs salvos, por tipo/categoria. Não é a geometria dinâmica do cocho/depósito.
 * O LOTE não é cadastrado aqui (D-PROD-191): o desenho dele vem do código, pela chave sexo + faixa de idade
 * da Categoria de Manejo (src/assets/icones/lotes). Cadastros antigos do tipo "Lote" ficam no banco, sem uso,
 * e a lista não os mostra.
 * Índice completo: docs/design/GUIA-MAPA-E-ICONES.md
 */

import { PRIORIDADES_TAREFA } from "@/lib/tarefas/prioridade";
import { svgIconeTarefa } from "@/assets/icones/tarefas";
import React, { useState } from "react";
import {
  ICONES_QUERY_KEY,
  listarIconesAtivos,
  criarIcone,
  atualizarIcone,
  desativarIcone,
} from "@/services/configuracaoIconeService";
import { enviarArquivo } from "@/services/arquivoService";
import { redimensionarParaIcone } from "@/lib/imagens/redimensionarIcone";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Image } from "lucide-react";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { COCHO_DESCOBERTO_SVG } from "@/assets/icones/cocho-descoberto";
import AvisoDeLeitura from "@/components/cadastro/base1/AvisoDeLeitura";
import { confirmarExclusao } from "@/lib/maikeConfirmar";
import { useEmpresaAtiva } from "@/hooks/useEmpresaAtiva";
import { criarSemDuplicar } from "@/lib/offline/tentativaDeCriacao";
import { useTentativaDeCriacao } from "@/hooks/useTentativaDeCriacao";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

/** Ações padrão com o ícone da biblioteca única (R17): Editar é o lápis de todo o sistema. */
const IconeNovo = ICONE_DA_ACAO.novo.web;
const IconeEditar = ICONE_DA_ACAO.editar.web;
const IconeExcluir = ICONE_DA_ACAO.excluir.web;
const IconeImportar = ICONE_DA_ACAO.importar.web;

const TIPOS_ENTIDADE = [
  { value: "Ponto", get label() { return t("settings.pontoDeReferencia", "Ponto de Referência"); } },
  { value: "Area", get label() { return t("settings.areaPoligono", "Área/Polígono"); } },
  { value: "Linha", get label() { return t("settings.linhaEstrada", "Linha/Estrada"); } },
  { value: "Prioridade Tarefa", get label() { return t("settings.prioridadeDeTarefa", "Prioridade de Tarefa"); } },
  { value: "Icone Menu Mobile", get label() { return t("settings.iconeMenuMobile", "Ícone Menu Mobile"); } }
];

const CATEGORIAS_SUGERIDAS = {
  "Ponto": ["Cocho", "Bebedouro", "Aguada", "Balança", "Curral", "Tronco", "Armazém", "Depósito", "Casa Sede", "Retiro", "Saleiro"],
  "Area": ["Pasto", "Lavoura", "Reserva Legal", "APP", "Curral", "Sede", "Talhão", "Piquete"],
  "Linha": ["Estrada", "Cerca", "Cerca Elétrica", "Rio", "Córrego", "Divisa"],
  "Prioridade Tarefa": PRIORIDADES_TAREFA,
  "Icone Menu Mobile": ["Dashboard", "Mapa Geral Manejo", "Lançamentos Tarefas", "Lançamento Pesagens"]
};

/** A prioridade da tarefa tem tradução própria ("Média" não é a do aproveitamento). @param {string} tipo @returns {"prioridade" | undefined} */
const assuntoDoTipo = (tipo) => (tipo === "Prioridade Tarefa" ? "prioridade" : undefined);

/** Só os tipos oferecidos entram na lista (D-PROD-191: linha antiga de "Lote" fica de fora). */
const TIPOS_OFERECIDOS = new Set(TIPOS_ENTIDADE.map((tipo) => tipo.value));

/**
 * Valor do Select de categoria: só uma das opções dele, nunca o texto livre (D-PROD-192).
 *
 * O Select do Radix 2.x mantém um select nativo oculto (`SelectBubbleInput`) e, a cada troca de
 * valor, grava o valor nele e dispara `change`. Texto que não é opção ("MEU PONTO", ou "COCHO" no
 * lugar de "Cocho") não existe nesse select oculto, que responde "" — e o `onValueChange` apagava a
 * categoria digitada no campo "OU DIGITE UMA NOVA CATEGORIA". Por isso o Select recebe a
 * sugestão igual ao texto sem diferença de maiúsculas (a categoria é salva em maiúsculas), ou
 * "" quando o texto é novo. O campo de texto continua com o que foi digitado.
 *
 * @param {string} tipo
 * @param {string} categoria
 * @returns {string}
 */
const sugestaoDaCategoria = (tipo, categoria) => {
  const texto = (categoria || "").toUpperCase();
  return CATEGORIAS_SUGERIDAS[tipo]?.find((sugestao) => sugestao.toUpperCase() === texto) ?? "";
};

const CORES_PADRAO = [
  "#10b981", "#3b82f6", "#f59e0b", "#ef4444", "#8b5cf6",
  "#ec4899", "#06b6d4", "#84cc16", "#f97316", "#6366f1"
];

export default function GerenciadorIcones() {
  const empresaSelecionadaId = useEmpresaAtiva();
  const [showDialog, setShowDialog] = useState(false);
  const [editingIcone, setEditingIcone] = useState(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [formData, setFormData] = useState({
    tipo_entidade: "",
    categoria: "",
    icone_url: "",
    sub_icone_url: "",
    cor_padrao: CORES_PADRAO[0],
    descricao: ""
  });

  const queryClient = useQueryClient();

  const consulta = useQuery({
    queryKey: ICONES_QUERY_KEY,
    queryFn: () => listarIconesAtivos(),
    initialData: [],
  });
  const icones = consulta.data ?? [];
  // Sem nada lido, a falha não é "nenhum ícone": diz que não leu.
  const semLeitura = consulta.isError && icones.length === 0;

  const tentativa = useTentativaDeCriacao(showDialog);
  const createIconeMutation = useMutation({
    /** @param {Record<string, any>} data */
    mutationFn: (data) => criarSemDuplicar(tentativa, data, (id) => criarIcone({ ...data, id }), (criado) => atualizarIcone(criado.id, data)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ICONES_QUERY_KEY });
      resetForm();
      toast.success(t("settings.iconeCadastrado", "✅ Ícone cadastrado!"));
    },
    // Sem isto a falha era silenciosa e o cadastro parecia "não salvar" (D-PROD-79).
    onError: (error) => toast.error(getApiErrorMessage(error, t("settings.naoFoiPossivelCadastrarOIcone", "Não foi possível cadastrar o ícone.")))
  });

  const updateIconeMutation = useMutation({
    /** @param {{ id: string, data: Record<string, any> }} v */
    mutationFn: ({ id, data }) => atualizarIcone(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ICONES_QUERY_KEY });
      resetForm();
      toast.success(t("settings.iconeAtualizado", "✅ Ícone atualizado!"));
    },
    // Sem isto a falha era silenciosa e o cadastro parecia "não salvar" (D-PROD-79).
    onError: (error) => toast.error(getApiErrorMessage(error, t("settings.naoFoiPossivelAtualizarOIcone", "Não foi possível atualizar o ícone.")))
  });

  const deleteIconeMutation = useMutation({
    mutationFn: (id) => desativarIcone(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ICONES_QUERY_KEY });
      toast.success(t("settings.iconeRemovido", "✅ Ícone removido!"));
    },
    // Sem isto a falha era silenciosa e o cadastro parecia "não salvar" (D-PROD-79).
    onError: (error) => toast.error(getApiErrorMessage(error, t("settings.naoFoiPossivelRemoverOIcone", "Não foi possível remover o ícone.")))
  });

  const resetForm = () => {
    setShowDialog(false);
    setEditingIcone(null);
    setFormData({
      tipo_entidade: "",
      categoria: "",
      icone_url: "",
      sub_icone_url: "",
      cor_padrao: CORES_PADRAO[0],
      descricao: ""
    });
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingFile(true);
    try {
      const file_url = await enviarArquivo(await redimensionarParaIcone(file));
      setFormData((atual) => ({ ...atual, icone_url: file_url }));
      toast.success(t("settings.imagemCarregada", "✅ Imagem carregada!"));
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("settings.naoFoiPossivelCarregarAImagem", "Não foi possível carregar a imagem.")));
    } finally {
      setUploadingFile(false);
    }
  };

  const usarCochoModelo = async () => {
    setUploadingFile(true);
    try {
      const arquivo = new File([COCHO_DESCOBERTO_SVG], "cocho-descoberto.svg", { type: "image/svg+xml" });
      const url = await enviarArquivo(arquivo);
      setFormData((anterior) => ({ ...anterior, icone_url: url }));
      toast.success(t("settings.modeloCarregadoSalveOCadastroParaAplicar", "Modelo carregado. Salve o cadastro para aplicar."));
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("settings.naoFoiPossivelCarregarOModeloDe2", "Não foi possível carregar o modelo de cocho.")));
    } finally {
      setUploadingFile(false);
    }
  };

  const usarTarefaModelo = async () => {
    setUploadingFile(true);
    try {
      const arquivo = new File([svgIconeTarefa(formData.categoria)], "tarefa-prioridade.svg", { type: "image/svg+xml" });
      const url = await enviarArquivo(arquivo);
      setFormData((anterior) => ({ ...anterior, icone_url: url }));
      toast.success(t("settings.modeloCarregadoSalveOCadastroParaAplicar", "Modelo carregado. Salve o cadastro para aplicar."));
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("settings.naoFoiPossivelCarregarOModeloDe", "Não foi possível carregar o modelo de tarefa.")));
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    
    if (!formData.tipo_entidade || !formData.categoria) {
      toast.error(t("settings.preenchaTipoECategoria", "Preencha tipo e categoria!"));
      return;
    }

    const dataToSave = {
      ...formData,
      categoria: formData.categoria.toUpperCase()
    };

    if (editingIcone) {
      updateIconeMutation.mutate({ id: editingIcone.id, data: dataToSave });
    } else {
      createIconeMutation.mutate(dataToSave);
    }
  };

  const handleEdit = (icone) => {
    setEditingIcone(icone);
    setFormData({
      tipo_entidade: icone.tipo_entidade,
      categoria: icone.categoria,
      icone_url: icone.icone_url || "",
      sub_icone_url: icone.sub_icone_url || "",
      cor_padrao: icone.cor_padrao || CORES_PADRAO[0],
      descricao: icone.descricao || ""
    });
    setShowDialog(true);
  };

  const iconesOferecidos = icones.filter((icone) => TIPOS_OFERECIDOS.has(icone.tipo_entidade));
  const iconesPorTipo = iconesOferecidos.reduce((acc, icone) => {
    if (!acc[icone.tipo_entidade]) acc[icone.tipo_entidade] = [];
    acc[icone.tipo_entidade].push(icone);
    return acc;
  }, {});

  // D-PROD-555: os ícones ficam numa lista agrupada (um cartão por tipo, linhas finas), nas cores do tema;
  // "Novo Ícone" é o botão principal em pílula e as ações da linha são botões redondos.
  return (
    <>
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 className="flex min-w-0 items-center gap-2 text-[17px] font-semibold text-[color:var(--ds-texto)]">
          <Image className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          <span className="truncate">{t("settings.gerenciamentoDeIcones", "Gerenciamento de Ícones")}</span>
        </h2>
        <Button
          onClick={() => setShowDialog(true)}
          size="sm"
          className="h-9 shrink-0 gap-1.5 rounded-full px-4 text-[13px] font-semibold"
        >
          <IconeNovo className="w-4 h-4" />
          {t("settings.novoIcone", "Novo Ícone")}
        </Button>
      </div>

      {semLeitura ? (
        <AvisoDeLeitura aoTentar={() => consulta.refetch()}>
          {t("settings.naoFoiPossivelCarregarOsIcones", "Não foi possível carregar os ícones. Verifique sua conexão e tente novamente.")}
        </AvisoDeLeitura>
      ) : null}

      {!semLeitura && TIPOS_ENTIDADE.map(tipo => {
        const iconesDoTipo = iconesPorTipo[tipo.value] || [];

        return (
          <section key={tipo.value} className="mk-fm__secao" aria-label={tipo.label}>
            <div className="mk-fm__titulo">{tipo.label} ({iconesDoTipo.length})</div>
            <div className="mk-fm__grupo">
              {iconesDoTipo.length === 0 ? (
                <div className="mk-fm__linha" style={{ cursor: "default" }}>
                  <span className="mk-fm__textos">
                    <span className="mk-fm__sub">{t("settings.nenhumIconeCadastrado", "Nenhum ícone cadastrado")}</span>
                  </span>
                </div>
              ) : (
                iconesDoTipo.map(icone => (
                  <div key={icone.id} className="mk-fm__linha" style={{ cursor: "default" }}>
                    <span className="mk-fm__icone" aria-hidden="true">
                      {icone.icone_url ? (
                        <img src={icone.icone_url} alt={mostrarGravado(icone.categoria, assuntoDoTipo(icone.tipo_entidade))} className="h-[26px] w-[26px] object-contain" />
                      ) : (
                        <span
                          className="flex h-[26px] w-[26px] items-center justify-center rounded-full text-[10px] font-bold text-white"
                          style={{ backgroundColor: icone.cor_padrao || CORES_PADRAO[0] }}
                        >
                          {mostrarGravado(icone.categoria, assuntoDoTipo(icone.tipo_entidade)).substring(0, 2)}
                        </span>
                      )}
                    </span>
                    <span className="mk-fm__textos">
                      <span className="mk-fm__nome">{mostrarGravado(icone.categoria, assuntoDoTipo(icone.tipo_entidade))}</span>
                      {icone.descricao && (
                        <span className="mk-fm__sub truncate">{icone.descricao}</span>
                      )}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleEdit(icone)}
                      aria-label={t("settings.editarIcone2", "Editar ícone {{categoria}}", { categoria: mostrarGravado(icone.categoria, assuntoDoTipo(icone.tipo_entidade)) })}
                      className="ds-botao--icone h-8 w-8 shrink-0 rounded-full text-[color:var(--ds-texto-2)]"
                    >
                      <IconeEditar className="w-4 h-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={async () => {
                        if (await confirmarExclusao(t("settings.removerIcone2", "Remover ícone {{categoria}}?", { categoria: mostrarGravado(icone.categoria, assuntoDoTipo(icone.tipo_entidade)) }), { textoConfirmar: t("common.remover", "Remover") })) {
                          deleteIconeMutation.mutate(icone.id);
                        }
                      }}
                      aria-label={t("settings.removerIcone", "Remover ícone {{categoria}}", { categoria: mostrarGravado(icone.categoria, assuntoDoTipo(icone.tipo_entidade)) })}
                      className="ds-botao--perigo ds-botao--icone h-8 w-8 shrink-0 rounded-full text-[color:var(--ds-erro)]"
                    >
                      <IconeExcluir className="w-4 h-4" />
                    </Button>
                  </div>
                ))
              )}
            </div>
          </section>
        );
      })}

      {!semLeitura && iconesOferecidos.length === 0 && (
        <div className="py-8 text-center text-[color:var(--ds-texto-2)]">
          <Image className="w-10 h-10 mx-auto mb-3 opacity-50" aria-hidden="true" />
          <p className="text-sm">{t("settings.nenhumIconeCadastrado", "Nenhum ícone cadastrado")}</p>
          <p className="text-xs">{t("settings.cliqueEmNovoIconeParaComecar", "Clique em \"Novo Ícone\" para começar")}</p>
        </div>
      )}

      <Dialog open={showDialog} onOpenChange={(open) => { if (!open) resetForm(); setShowDialog(open); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">
              {editingIcone ? t("settings.editarIcone", "Editar Ícone") : t("settings.cadastrarNovoIcone", "Cadastrar Novo Ícone")}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("settings.tipoDeEntidade", "Tipo de Entidade *")}</Label>
              <Select
                value={formData.tipo_entidade}
                onValueChange={(v) => setFormData((atual) => ({ ...atual, tipo_entidade: v, categoria: "" }))}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder={t("settings.selecioneOTipo", "Selecione o tipo")} />
                </SelectTrigger>
                <SelectContent>
                  {TIPOS_ENTIDADE.map(tipo => (
                    <SelectItem key={tipo.value} value={tipo.value} className="text-xs">
                      {tipo.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {formData.tipo_entidade && (
              <div className="space-y-1">
                <Label className="text-xs">{t("settings.categoria", "Categoria *")}</Label>
                <Select
                  value={sugestaoDaCategoria(formData.tipo_entidade, formData.categoria)}
                  onValueChange={(v) => setFormData((atual) => ({ ...atual, categoria: v }))}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder={t("settings.selecioneACategoria", "Selecione a categoria")} />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIAS_SUGERIDAS[formData.tipo_entidade]?.map(cat => (
                      <SelectItem key={cat} value={cat} className="text-xs">
                        {mostrarGravado(cat, assuntoDoTipo(formData.tipo_entidade))}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={formData.categoria}
                  onChange={(e) => setFormData((atual) => ({ ...atual, categoria: e.target.value }))}
                  placeholder={t("settings.ouDigiteUmaNovaCategoria", "Ou digite uma nova categoria")}
                  className="h-8 text-xs uppercase mt-1"
                />
              </div>
            )}

            <>
              <div className="space-y-1">
                <Label className="text-xs">{t("settings.iconePrincipalMapa", "Ícone Principal (Mapa)")}</Label>
                <p className="text-xs text-[color:var(--ds-texto-2)]">{t("settings.imagensOuSvgVetorialEstaticoSvgAte", "Imagens ou SVG vetorial estático (SVG até 512 KB).")}</p>
                {formData.tipo_entidade === "Ponto" && formData.categoria.trim().toUpperCase() === "COCHO" && (
                  <Button type="button" variant="outline" size="sm" disabled={uploadingFile} onClick={usarCochoModelo}>
                    {t("settings.usarModeloDeCochoSvg", "Usar modelo de cocho SVG")}
                  </Button>
                )}
                {formData.tipo_entidade === "Prioridade Tarefa" && formData.categoria && (
                  <Button type="button" variant="outline" size="sm" disabled={uploadingFile} onClick={usarTarefaModelo}>
                    {t("settings.usarModeloDeTarefaSvg", "Usar modelo de tarefa SVG")}
                  </Button>
                )}
                <div className="flex gap-2">
                  <Input
                    type="file"
                    accept="image/*"
                    onChange={handleFileUpload}
                    className="h-8 text-xs"
                    disabled={uploadingFile}
                  />
                  {uploadingFile && (
                    <div className="text-xs text-[color:var(--ds-texto-2)] flex items-center">
                      <IconeImportar className="w-3 h-3 mr-1 animate-pulse" />
                      {t("settings.enviando", "Enviando...")}
                    </div>
                  )}
                </div>
                {formData.icone_url && (
                  <div className="flex items-center gap-2 mt-2">
                    <img src={formData.icone_url} alt={t("settings.preview", "Preview")} className="w-10 h-10 object-contain border border-[color:var(--ds-borda)] rounded-xl" />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setFormData((atual) => ({ ...atual, icone_url: "" }))}
                      className="h-8 text-xs"
                    >
                      {t("common.remover", "Remover")}
                    </Button>
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <Label className="text-xs">{t("settings.subIconeInformacoesDetalhes", "Sub Ícone (Informações/Detalhes)")}</Label>
                <p className="text-xs text-[color:var(--ds-texto-2)]">{t("settings.imagensOuSvgVetorialEstaticoSvgAte", "Imagens ou SVG vetorial estático (SVG até 512 KB).")}</p>
                {formData.tipo_entidade === "Ponto" && formData.categoria.trim().toUpperCase() === "COCHO" && (
                  <Button type="button" variant="outline" size="sm" disabled={uploadingFile} onClick={usarCochoModelo}>
                    {t("settings.usarModeloDeCochoSvg", "Usar modelo de cocho SVG")}
                  </Button>
                )}
                <div className="flex gap-2">
                  <Input
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setUploadingFile(true);
                      try {
                        const file_url = await enviarArquivo(await redimensionarParaIcone(file));
                        setFormData((atual) => ({ ...atual, sub_icone_url: file_url }));
                        toast.success(t("settings.subIconeCarregado", "✅ Sub ícone carregado!"));
                      } catch (error) {
                        toast.error(getApiErrorMessage(error, t("settings.naoFoiPossivelCarregarOSubIcone", "Não foi possível carregar o sub ícone.")));
                      } finally {
                        setUploadingFile(false);
                      }
                    }}
                    className="h-8 text-xs"
                    disabled={uploadingFile}
                  />
                </div>
                {formData.sub_icone_url && (
                  <div className="flex items-center gap-2 mt-2">
                    <img src={formData.sub_icone_url} alt={t("settings.previewSub", "Preview Sub")} className="w-10 h-10 object-contain border border-[color:var(--ds-borda)] rounded-xl" />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setFormData((atual) => ({ ...atual, sub_icone_url: "" }))}
                      className="h-8 text-xs"
                    >
                      {t("common.remover", "Remover")}
                    </Button>
                  </div>
                )}
              </div>
            </>

            <div className="space-y-1">
              <Label className="text-xs">{t("settings.corPadrao", "Cor Padrão")}</Label>
              <div className="flex gap-2 items-center">
                <Input
                  type="color"
                  value={formData.cor_padrao}
                  onChange={(e) => setFormData((atual) => ({ ...atual, cor_padrao: e.target.value }))}
                  className="h-8 w-20"
                />
                <div className="grid grid-cols-5 gap-1 flex-1">
                  {CORES_PADRAO.map(cor => (
                    <button
                      key={cor}
                      type="button"
                      onClick={() => setFormData((atual) => ({ ...atual, cor_padrao: cor }))}
                      className={`w-full h-7 rounded border-2 transition-all ${formData.cor_padrao === cor ? 'border-[color:var(--ds-texto)] scale-110' : 'border-[color:var(--ds-borda)]'}`}
                      style={{ backgroundColor: cor }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">{t("settings.descricao", "Descrição")}</Label>
              <Textarea
                value={formData.descricao}
                onChange={(e) => setFormData((atual) => ({ ...atual, descricao: e.target.value }))}
                placeholder={t("settings.descricaoDaCategoria", "Descrição da categoria...")}
                className="text-xs uppercase"
                rows={2}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button type="button" variant="outline" onClick={resetForm} size="sm" className="h-9 rounded-full px-4 text-[13px]">
                {t("common.cancelar", "Cancelar")}
              </Button>
              <Button type="submit" size="sm" className="h-9 rounded-full px-4 text-[13px] font-semibold">
                {t("common.salvar", "Salvar")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
