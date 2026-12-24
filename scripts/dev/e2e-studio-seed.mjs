#!/usr/bin/env node
/**
 * Semente da prova final do MAK Studio (`e2e-studio-real.mjs`): a fazenda pronta para usar os módulos criados. Reaproveita a do
 * abastecimento (dono, duas fazendas, depósitos, fornecedor) e põe, pela API REAL: diesel comprado a R$ 5,00, um trator com
 * horímetro e plano de revisão a cada 250 horas, uma caminhonete com placa, um motorista e um funcionário sem permissão nenhuma.
 * SÓ roda contra PostgreSQL local.
 */
import { comprarPelaP3, criarProdutoPelaApi, definirPerfilFinanceiro, semearBancoBase, somarDias, tiposPorCodigo } from './e2e-abastecimentos-seed.mjs';

const exigir = (r, status, oque) => { if (r.status !== status) throw new Error(`${oque}: HTTP ${r.status} ${JSON.stringify(r.corpo).slice(0, 400)}`); return r.corpo; };

/** @param {{ rotulo?: string, api: (token: string, metodo: string, caminho: string, corpo?: unknown) => Promise<{ status: number, corpo: any }>, login: (cred: any) => Promise<string> }} o */
export const semearStudioE2E = async ({ rotulo, api: chamar, login }) => {
  const s = await semearBancoBase({ rotulo });
  const token = await login(s.credenciais);
  const api = (metodo, caminho, corpo) => chamar(token, metodo, `/api/native${caminho}`, corpo);
  await definirPerfilFinanceiro(s, api);
  const diesel = await criarProdutoPelaApi(s, api, { nome: 'DIESEL S10', codigo: 'DS10', unidade: 'L', local: s.local });
  const madeira = await criarProdutoPelaApi(s, api, { nome: 'TORA DE EUCALIPTO', codigo: 'TORA', unidade: 'KG', local: s.localKg });
  await comprarPelaP3(s, api, { produto_id: diesel.id, local_id: s.local.id, unidade: 'L', quantidade: '500.0000', custo: '5.0000', dia: somarDias(s.hoje, -40), documento: 'NF-DIESEL-1' });
  const tipos = await tiposPorCodigo(api);
  const bem = async (corpo, oque) => exigir(await api('POST', '/bens-patrimoniais', { empresa_id: s.empresa.id, ...corpo }), 201, oque);
  const trator = await bem({
    nome: 'Trator TP-02', natureza: 'MAQUINA', tipo_id: tipos.TRATOR_PNEUS.id, codigo_frota: 'TP-02', marca: 'Valtra', modelo: 'A950', medidor: { tipo: 'HORIMETRO', leitura_inicial: '1000', data_leitura: somarDias(s.hoje, -10) },
    tanques: [{ identificador: 'Tanque principal', capacidade_litros: '400', produto_ids: [diesel.id] }],
  }, 'trator');
  const caminhao = await bem({ nome: 'Caminhão CM-01', natureza: 'VEICULO', tipo_id: tipos.CAMINHONETE.id, codigo_frota: 'CM-01', placa: 'QCA1B23', medidor: { tipo: 'ODOMETRO', leitura_inicial: '45300', data_leitura: somarDias(s.hoje, -10) } }, 'caminhão');
  exigir(await api('POST', '/planos-manutencao-bem', { empresa_id: s.empresa.id, bem_id: trator.id, nome: 'Revisão de 250 horas', intervalo_medidor: '250', ultima_leitura: '1000', ultima_data: somarDias(s.hoje, -10) }), 201, 'plano de revisão');
  const { getPrismaClient } = await import('../../backend/src/database/prismaClient.js');
  const prisma = getPrismaClient();
  const daFazenda = { cliente_id: s.cliente_id, empresa_id: s.empresa.id };
  const setor = await prisma.setor.create({ data: { ...daFazenda, numero_setor: '1', nome: 'Sede' } });
  const pasto = await prisma.areaPastagem.create({ data: { ...daFazenda, setor_id: setor.id, setor_nome: setor.nome, numero_area: '1', nome: 'Pasto da Sede', tamanho_hectares: 10 } });
  const motorista = await prisma.fornecedor.create({ data: { ...daFazenda, numero_cadastro: '102', tipo_pessoa: 'Física', nome: 'JOÃO PEREIRA', tipos: ['fornecedor'] } });
  return { ...s, prisma, pasto, motorista, token, diesel, madeira, trator, caminhao };
};
