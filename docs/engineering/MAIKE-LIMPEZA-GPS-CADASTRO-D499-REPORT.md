# MAIKE-LIMPEZA-GPS-CADASTRO — sai o cadastro por GPS (D-PROD-499)

**Data:** 2026-12-09 · **Decisão:** D-PROD-499 · **Limpeza final da padronização do celular (D-PROD-494).**

## Missão

Retirar o cadastro por GPS, a pedido do proprietário ("hoje a gente tem o cadastro de ponto ou área direto no mapa"), e formatar a data da janela "Excluir movimentação".

## O que mudou

- Cadastro do Mapa, "Mais opções": saem "Nova área por GPS", "Novo ponto por GPS" e "Nova linha por GPS".
- Sai o desenho antigo do cadastro (13 arquivos de código e uma folha de estilo), que desde a D-PROD-408 só servia ao GPS.
- Formulários de área, ponto e linha: sem o caminho da captura.
- "Excluir movimentação": a data com hora sai como dia/mês/ano.

## Conferido

- `gate:source-closure`: todos os arquivos alcançáveis; `gate:import-integrity` sem import quebrado; `gate:types` dentro do teto.
- `npm run test:smoke`: todos passando. Os testes que só cobriam o desenho antigo saíram; os mistos ficaram com a parte viva.
- Testes novos de conferência: nenhuma aba do Cadastro do Mapa tem ação "gps"; "Nova área por GPS" não aparece em "Mais opções".

## Limite

Os roteiros de navegador ajustados (`run-geo`, `run-geo2`, `run-satelite`, `run-webgl`) foram conferidos na sintaxe; não rodam no CI.

## Próximas

O build único no Codemagic, no fim da padronização.
