# O painel no papel (D-PROD-860)

Fatia: MAK Studio, relatórios · branch `claude/imprimir-painel`

## Para quem usa

- Em Painéis, o menu "Mais opções" ganhou **Imprimir**, no painel montado e no pronto de cada lista. Também serve para guardar em PDF, pela janela do navegador.
- O relatório impresso leva os indicadores e o gráfico, além da tabela.
- Quem usa o tema escuro recebia toda folha do sistema com fundo preto. Agora o papel é sempre claro.

## Por dentro

- `src/lib/folhaImpressa.js`: a única peça que abre a impressão, para as folhas de cadastro, de estoque e de registro do Studio.
- `src/components/makRelatorios/FolhaDoPainel.jsx`: o painel dentro da folha padrão. Usa os números que a tela já tem; não pede nada de novo ao servidor.

## Conferência

- `makMeuPainelD857.test.jsx` e `makRelatoriosTelaD738.test.jsx`: painel montado, painel pronto, relatório com gráfico, tema que volta no fim.
- Foto `mak-painel-papel`, nos dois temas.
