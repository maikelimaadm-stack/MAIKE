import { useQuery } from "@tanstack/react-query";
import { CHAVE_DOS_RELATORIOS } from "@/domain/makStudio/chaves";
import { indicadoresQueVe, listarRelatorios } from "@/services/makRelatoriosService";
import { listarPaineis } from "@/services/makPaineisService";

/** Os painéis que ela abre nesta fazenda, e o que pode com os de todos. @param {string} empresaId */
export const usePaineis = (empresaId) => useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "paineis", empresaId], queryFn: () => listarPaineis(empresaId) });
/** @param {string} empresaId */
export const useRelatoriosDaFazenda = (empresaId) => useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "linhas", empresaId], queryFn: () => listarRelatorios(empresaId) });
/** Os indicadores que ela vê, só o nome: sem conta nenhuma. @param {string} empresaId */
export const useIndicadoresQueVe = (empresaId) => useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "indicadores-que-ve", empresaId], queryFn: () => indicadoresQueVe(empresaId) });
