# Atividades — configuração que faltava (D-PROD-646)

**Fatia:** atividades, configuração · **Branch:** `claude/atividades-config` · **Tipo:** configuração (tela), sem visual e sem migração.

## O que entrou

1. **Mapa Geral, aba Atividades (C3 do plano das abas):** `src/domain/atividades/filtrosAtividadesMapa.js` (lógica pura), campos `filtroAtividade*` em `mapaGeralFiltrosStorage.js`, `filtrosDeAtividade` no `PAINEL_POR_FOCO` (só a aba Atividades), `MapaGeral.jsx`, `AtividadesNoMapa.jsx` (hook `useAtividadesDoMapa`, resumo e lista filtrada), grupo "Filtros de Atividades" em `MapaFiltrosAvancados.jsx` com o componente de seleção que já existia.
2. **Depósito do produto na máquina do serviço:** `TelaInsumos.jsx`, `TelaReceita.jsx`, `TelaAbastecimento.jsx` usam o depósito com o produto (`depositoInicialDoProduto`).
3. **Lançar etapa no Planejamento:** sem mudança no app; testes novos em `tests/smoke/processosArea.test.jsx`.

## Fora

- Visual (nomes, resumo com estilo novo, telas do histórico e da manutenção): PR de visual.
- Aba Atividades sem cópia no aparelho (offline): como antes.
- Unidade da Receita continua a de estoque.

## Testes

- `tests/smoke/mapaAtividadesFiltrosC3.test.jsx`, BARRA-14 em `mapaFocoBarraV12.test.jsx`, `depositoDoProdutoMaquinasServico.test.jsx`, `processosArea.test.jsx`; suíte smoke completa passando; gates de tipos, referências externas, imports e paridade.
