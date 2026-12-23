
import React from "react";
import { useQuery } from "@tanstack/react-query";
import { listEmpresas } from "@/services/empresaService";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { useCelular } from "@/components/common/MobileSheet";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { estoqueAbaixoDoMinimo, formatarEstoqueDoProduto, unidadeDeEstoqueDoProduto } from "@/lib/produtoEstoqueExibicao";
import { dataNaTela, horaNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/**
 * Ficha do produto (para ver e imprimir). D-PROD-568 (R16): a janela do sistema (B1Janela, tela cheia no celular), com o
 * ✕ no topo e o Imprimir no rodapé (só onde imprimir funciona); as cores pelos tokens do tema (vale no tema escuro).
 * @param {{ produto: any, open: boolean, onClose: () => void, empresa?: any, mais?: import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null }} props `mais`: os campos criados no MAK Studio
 */
export default function FichaProduto({ produto, open, onClose, empresa: empresaProp = null, mais = null }) {
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const celular = useCelular();

  // Carrega a empresa selecionada para o cabeçalho (fallback quando não vem por prop)
  const { data: empresaCarregada } = useQuery({
    queryKey: ["empresa-ficha-produto", empresaSelecionadaId],
    queryFn: async () => {
      const empresas = await listEmpresas();
      return empresas.find((e) => e.id === empresaSelecionadaId) || null;
    },
    enabled: !!empresaSelecionadaId && !empresaProp && open,
  });

  const empresa = empresaProp || empresaCarregada || null;

  if (!produto) return null;

  const doStudio = mais?.preenchidos(produto) ?? [];

  const handlePrint = () => {
    window.print();
  };

  // D-PROD-567: alerta só com mínimo cadastrado e saldo abaixo dele; o estoque na unidade de ESTOQUE (D-PROD-371) e com
  // até 4 casas. Preços e margem saíram (os preços saíram do cadastro, D-PROD-288).
  const estoqueAbaixoMinimo = estoqueAbaixoDoMinimo(produto);
  const unidadeDoEstoque = unidadeDeEstoqueDoProduto(produto);

  return (
    <B1Janela
      aberto={open}
      onFechar={onClose}
      titulo={t("inventory.fichaDoProduto", "Ficha do produto")}
      testId="ficha-produto"
      className={celular ? "b1-janela--tela-cheia" : ""}
      contentProps={{ className: celular ? "b1-janela__camada--tela-cheia" : "" }}
      rodape={
        podeImprimirEExportar() ? (
          <button type="button" className="tb-btn tb-btn-green min-h-11 print:hidden" onClick={handlePrint}>
            {t("common.imprimir", "Imprimir")}
          </button>
        ) : null
      }
    >
      <div id="ficha-content" className="min-h-0 flex-1 overflow-auto p-2 md:p-6">
        <style dangerouslySetInnerHTML={{__html: `
          @media print {
            @page {
              size: A4;
              margin: 0.5cm;
            }
            body * {
              visibility: hidden;
            }
            #ficha-content,
            #ficha-content * {
              visibility: visible;
            }
            #ficha-content {
              position: absolute;
              left: 0;
              top: 0;
              width: 100%;
            }
            .page-footer {
              position: fixed;
              bottom: 0;
              left: 0;
              right: 0;
              height: 20px;
              font-size: 9px;
              display: flex;
              justify-content: space-between;
              padding: 0 0.5cm;
            }
          }
        `}} />
        
        {/* Cabeçalho */}
        <div className="flex items-start justify-between border-b-2 border-[var(--ds-texto)] pb-4 mb-6">
          {empresa?.logotipo_url ? (
            <img
              src={empresa.logotipo_url}
              alt={empresa.apelido || empresa.nome || t("inventory.logo2", "Logo")}
              className="h-16 print:h-20 object-contain"
            />
          ) : (
            <div />
          )}
          <div className="text-right">
            <h1 className="text-2xl font-bold">{empresa?.nome || empresa?.apelido || t("inventory.empresa", "Empresa")}</h1>
            {empresa?.apelido && empresa.apelido !== empresa.nome && (
              <p className="text-sm">{empresa.apelido}</p>
            )}
            {empresa?.endereco && (
              <p className="text-xs">
                {empresa.endereco}
                {empresa?.cidade && empresa?.estado ? `, ${empresa.cidade} - ${empresa.estado}` : ""}
              </p>
            )}
          </div>
        </div>

        <div className="mb-6">
          <h2 className="text-xl font-bold text-center">{t("inventory.fichaDeProduto", "FICHA DE PRODUTO")}</h2>
        </div>

        {/* Nome do Produto */}
        <div className="mb-6">
          <p className="text-xs text-[var(--ds-texto-2)] uppercase">{t("inventory.nomeDoProduto", "Nome do Produto")}</p>
          <p className="font-bold text-2xl border-b-2 border-[var(--ds-linha)]">{produto.nome_produto}</p>
        </div>

        {/* Códigos e Categoria */}
        <div className="grid grid-cols-3 gap-4 mb-6">
          <div>
            <p className="text-xs text-[var(--ds-texto-2)] uppercase">{t("inventory.codigoInterno", "Código Interno")}</p>
            <p className="font-semibold border-b border-[var(--ds-linha)]">{produto.codigo_interno || '-'}</p>
          </div>
          <div>
            <p className="text-xs text-[var(--ds-texto-2)] uppercase">{t("inventory.codigoDeBarras", "Código de Barras")}</p>
            <p className="font-semibold font-mono border-b border-[var(--ds-linha)]">{produto.codigo_barras || '-'}</p>
          </div>
          <div>
            <p className="text-xs text-[var(--ds-texto-2)] uppercase">{t("common.categoria", "Categoria")}</p>
            <p className="font-semibold border-b border-[var(--ds-linha)]">{produto.categoria || '-'}</p>
          </div>
        </div>

        {/* Descrição */}
        {produto.descricao && (
          <div className="mb-6">
            <p className="text-xs text-[var(--ds-texto-2)] uppercase">{t("inventory.descricao", "Descrição")}</p>
            <p className="border border-[var(--ds-linha)] p-3 rounded min-h-[60px]">{produto.descricao}</p>
          </div>
        )}

        {/* Unidade */}
        <div className="grid grid-cols-4 gap-4 mb-6">
          <div>
            <p className="text-xs text-[var(--ds-texto-2)] uppercase">{t("common.unidade", "Unidade")}</p>
            <p className="font-bold text-lg border-b border-[var(--ds-linha)]">{produto.unidade_medida}</p>
          </div>
        </div>

        {/* Estoque */}
        <div className="grid grid-cols-2 gap-4 mb-6">
          <div className={estoqueAbaixoMinimo ? 'bg-[var(--ds-aviso-fundo)] p-3 rounded' : ''}>
            <p className="text-xs text-[var(--ds-texto-2)] uppercase">{t("inventory.estoqueAtual2", "Estoque Atual")}</p>
            <p className={`font-bold text-2xl ${estoqueAbaixoMinimo ? 'text-[var(--ds-aviso-texto)]' : 'text-[var(--ds-texto)]'}`}>
              {formatarEstoqueDoProduto(produto.estoque_atual)} {unidadeDoEstoque}
            </p>
            {estoqueAbaixoMinimo && (
              <p className="text-xs text-[var(--ds-aviso-texto)] font-semibold mt-1">{t("inventory.estoqueAbaixoDoMinimo", "Estoque abaixo do mínimo")}</p>
            )}
          </div>
          <div>
            <p className="text-xs text-[var(--ds-texto-2)] uppercase">{t("inventory.estoqueMinimo", "Estoque Mínimo")}</p>
            <p className="font-bold text-2xl">{formatarEstoqueDoProduto(produto.estoque_minimo)} {unidadeDoEstoque}</p>
          </div>
        </div>

        {/* Observações */}
        {produto.observacoes && (
          <div className="mb-6">
            <p className="text-xs text-[var(--ds-texto-2)] uppercase">{t("common.observacoes", "Observações")}</p>
            <p className="border border-[var(--ds-linha)] p-3 rounded min-h-[60px]">{produto.observacoes}</p>
          </div>
        )}

        {/* D-PROD-749: o que a pessoa criou no MAK Studio e preencheu neste produto */}
        {doStudio.length ? (
          <div className="grid grid-cols-3 gap-4 mb-6" data-testid="ficha-mais-campos">
            {doStudio.map((c) => (
              <div key={c.id}>
                <p className="text-xs text-[var(--ds-texto-2)] uppercase">{c.rotulo}</p>
                <p className="font-semibold border-b border-[var(--ds-linha)]">{c.texto}</p>
              </div>
            ))}
          </div>
        ) : null}

        {/* Rodapé customizado */}
        <div className="page-footer hidden print:flex">
          <span>{t("inventory.pagina1De1", "Página 1 de 1")}</span>
          <span>{t("inventory.impressoEmAs", "Impresso em: {{data}} às {{hora}}", { data: dataNaTela(new Date(), { day: "2-digit", month: "2-digit", year: "numeric" }), hora: horaNaTela(new Date(), { hour: "2-digit", minute: "2-digit" }) })}</span>
        </div>
      </div>
    </B1Janela>
  );
}
