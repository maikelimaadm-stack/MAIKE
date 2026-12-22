/**
 * pages.config.js — registro de páginas do produto.
 *
 * Escopo do produto: Pecuária — Mapa Geral + Manejo.
 * A lista abaixo é validada por `npm run gate:product-scope` contra
 * `config/mapa-manejo-scope.json`. Adicionar página fora do manifesto reprova o gate.
 */
import './styles/estilosDoPacoteInicial.js';
import __Layout from './Layout.jsx';
import { componenteSobDemanda, paginaSobDemanda } from './lib/paginaSobDemanda.jsx';

// D-PROD-304: as telas carregam quando abertas — o app abre mais rápido e usa menos memória.
// D-PROD-701: o Mapa Geral também saiu do pacote inicial (era metade dele). Ele vem logo depois da primeira pintura, sem
// ninguém pedir (`lib/app/precargaDoMapa.js`), ou na hora quando o endereço já é o do mapa. Sem o "Carregando…".
const MapaGeral = componenteSobDemanda(() => import('./pages/MapaGeral'));
// D-PROD-504: Início, a primeira aba e a tela em que o app abre (o Mapa Geral segue a superfície primária).
const Inicio = paginaSobDemanda(() => import('./pages/Inicio'));
const MapaCadastro = paginaSobDemanda(() => import('./pages/MapaCadastro'));
const CadastroLotes = paginaSobDemanda(() => import('./pages/CadastroLotes'));
const CadastroSetores = paginaSobDemanda(() => import('./pages/CadastroSetores'));
const CategoriasManejo = paginaSobDemanda(() => import('./pages/CategoriasManejo'));
const Bebedouros = paginaSobDemanda(() => import('./pages/Bebedouros'));
const Produtos = paginaSobDemanda(() => import('./pages/Produtos'));
const Categorias = paginaSobDemanda(() => import('./pages/Categorias'));
const Marcas = paginaSobDemanda(() => import('./pages/Marcas'));
const UnidadesMedida = paginaSobDemanda(() => import('./pages/UnidadesMedida'));
const LocaisEstoque = paginaSobDemanda(() => import('./pages/LocaisEstoque'));
const Estoque = paginaSobDemanda(() => import('./pages/Estoque'));
const TiposTarefa = paginaSobDemanda(() => import('./pages/TiposTarefa'));
// ATIVIDADES-A: Tipos de Atividade voltou com cadastro novo.
const TiposAtividade = paginaSobDemanda(() => import('./pages/TiposAtividade'));
// ATIVIDADES-B: Modelos de processo (as etapas de um serviço).
const ModelosProcesso = paginaSobDemanda(() => import('./pages/ModelosProcesso'));
// ATIVIDADES-C: Processos (o modelo aplicado nas áreas).
const ProcessosArea = paginaSobDemanda(() => import('./pages/ProcessosArea'));
// D-PROD-540: Atividades (as lançadas de todos os pastos e "+ Nova").
const LancarAtividade = paginaSobDemanda(() => import('./pages/LancarAtividade'));
const Estacoes = paginaSobDemanda(() => import('./pages/Estacoes'));
const Culturas = paginaSobDemanda(() => import('./pages/Culturas'));
const CurvasGanho = paginaSobDemanda(() => import('./pages/CurvasGanho'));
const Formulacoes = paginaSobDemanda(() => import('./pages/Formulacoes'));
const GruposAtividades = paginaSobDemanda(() => import('./pages/GruposAtividades'));
const Empresa = paginaSobDemanda(() => import('./pages/Empresa'));
const Usuarios = paginaSobDemanda(() => import('./pages/Usuarios'));
const Permissoes = paginaSobDemanda(() => import('./pages/Permissoes'));
const MakStudio = paginaSobDemanda(() => import('./pages/MakStudio'));
const ModuloCriado = paginaSobDemanda(() => import('./pages/ModuloCriado'));
const ConfiguracoesGerais = paginaSobDemanda(() => import('./pages/ConfiguracoesGerais'));
// D-PROD-512: Minha conta (excluir a própria conta ou a organização) — qualquer usuário logado, fora do menu.
const MinhaConta = paginaSobDemanda(() => import('./pages/MinhaConta'));
// D-PROD-650: Configurações — a central, para qualquer usuário logado, fora do menu (abre pelo menu da conta).
const Configuracoes = paginaSobDemanda(() => import('./pages/Configuracoes'));
// D-PROD-735: Lixeira — o que foi excluído e ainda pode voltar.
const Lixeira = paginaSobDemanda(() => import('./pages/Lixeira'));
const Parceiros = paginaSobDemanda(() => import('./pages/Parceiros'));
const CentrosCusto = paginaSobDemanda(() => import('./pages/CentrosCusto'));
const CentrosResultado = paginaSobDemanda(() => import('./pages/CentrosResultado'));
const NaturezasFinanceiras = paginaSobDemanda(() => import('./pages/NaturezasFinanceiras'));
const LancamentosFinanceiros = paginaSobDemanda(() => import('./pages/LancamentosFinanceiros'));
const BensPatrimoniais = paginaSobDemanda(() => import('./pages/BensPatrimoniais'));
const Abastecimentos = paginaSobDemanda(() => import('./pages/Abastecimentos'));


// Páginas legais públicas (/privacidade, /termos, /suporte) NÃO entram aqui: ficam em
// src/pages/legais e são rotas manuais em config/mapa-manejo-scope.json (allowedManualRoutes).

export const PAGES = {
    "Inicio": Inicio,
    "MapaGeral": MapaGeral,
    "MapaCadastro": MapaCadastro,
    "CadastroLotes": CadastroLotes,
    "CadastroSetores": CadastroSetores,
    "CategoriasManejo": CategoriasManejo,
    "Bebedouros": Bebedouros,
    "Produtos": Produtos,
    "Categorias": Categorias,
    "Marcas": Marcas,
    "UnidadesMedida": UnidadesMedida,
    "LocaisEstoque": LocaisEstoque,
    "Estoque": Estoque,
    "TiposTarefa": TiposTarefa,
    "TiposAtividade": TiposAtividade,
    "ModelosProcesso": ModelosProcesso,
    "ProcessosArea": ProcessosArea,
    "LancarAtividade": LancarAtividade,
    "Estacoes": Estacoes,
    "Culturas": Culturas,
    "CurvasGanho": CurvasGanho,
    "Formulacoes": Formulacoes,
    "GruposAtividades": GruposAtividades,
    "Empresa": Empresa,
    "Usuarios": Usuarios,
    "Permissoes": Permissoes,
    "MakStudio": MakStudio,
    "ModuloCriado": ModuloCriado,
    "ConfiguracoesGerais": ConfiguracoesGerais,
    "Lixeira": Lixeira,
    "MinhaConta": MinhaConta,
    "Configuracoes": Configuracoes,
    "Parceiros": Parceiros,
    "CentrosCusto": CentrosCusto,
    "CentrosResultado": CentrosResultado,
    "NaturezasFinanceiras": NaturezasFinanceiras,
    "LancamentosFinanceiros": LancamentosFinanceiros,
    "BensPatrimoniais": BensPatrimoniais,
    "Abastecimentos": Abastecimentos,
};

export const pagesConfig = {
    mainPage: "MapaGeral",
    openingPage: "Inicio",
    Pages: PAGES,
    Layout: __Layout,
};
