# MAK Studio: correções das quatro abas, parte das telas (D-PROD-778)

**Branch:** `claude/studio-abas-tela` · **Data:** 2026-12-23 · Sem migração. Botões, tabelas e campos continuam no mesmo estilo.

## O que mudou para quem usa

| Onde | Antes | Agora |
|---|---|---|
| Automações e relatórios | Outra pessoa ou a conversa mudava o mesmo item, e o que estava sendo montado sumia ou não dava mais para salvar | O montado fica, a tela avisa, e dá para ficar com a sua ou carregar a atual |
| Automações e relatórios | Trocar de fazenda no meio perdia tudo sem perguntar | Pergunta antes |
| Automações e relatórios | O período valia por uma data que a tela não dizia | O rótulo diz qual é, e dá para escolher outra |
| Automações | "Avisar" para "Deixar pronto" e de volta apagava o aviso | O aviso volta como estava |
| Automações | Sem internet na lista, a publicada aparecia como rascunho e podia ser religada sem querer | A tela diz que não sabe, e publicar espera |
| Automações | "Contas que vencem em 3 dias" deixava de fora o terceiro dia | Inclui |
| Relatórios | Escolher de novo a mesma lista apagava as colunas | Não muda nada |
| Relatórios e indicadores | Valor estimado, moeda misturada e registro sem valor não apareciam | Uma nota curta diz |
| Relatórios | "Total no fim" não fazia nada numa lista simples | Soma o que se soma |
| Importar | Erro ao gravar parecia "todas as linhas entraram" | Volta para Conferir, com o motivo |
| Importar | Data e número iguais para todas não eram conferidos ao digitar | Campo de data do sistema, e número no formato da fazenda |
| Importar | Toda recusa mandava conferir a internet | Mostra o motivo |

## Conferido

- Testes novos em cada correção; os das telas falham no código de antes.
- Servidor contra PostgreSQL de verdade nas partes tocadas.

## Fica de fora

- Os motivos que o servidor escreve chegam em português em qualquer idioma.
- Os campos criados pelo Studio em importar planilha e nos relatórios vêm na parte seguinte.
