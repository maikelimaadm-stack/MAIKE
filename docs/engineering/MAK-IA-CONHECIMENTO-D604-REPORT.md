# MAK IA — Conhecimento do produto filtrado por direitos (D-PROD-604)

**Data:** 2026-12-17 · **Base:** `main` em `391cdb5` · **Decisão:** D-PROD-604

## O que entrou (código e teste; nada implantado por esta entrega)

- **Conhecimento versionado:** 388 entradas (32 telas, 6 módulos, 67 operações, 232 campos, 33 fluxos de gravação e
  18 fluxos de negócio), geradas do
  inventário revisado, do catálogo, do menu e de rótulos revisados. Cada uma tem origem (arquivo e símbolo) e versão.
  Comando: `npm run conhecimento:produto`. O `gate:descoberta-sistema` reprova se o arquivo ficar desatualizado.
- **Filtro por direitos:** a pessoa só vê telas, operações, campos e passos que pode usar; fora disso, nem pelo id.
- **No chat:** trechos com fonte entram sozinhos só em pergunta sobre o produto; ferramenta `conhecimento_do_produto`
  para buscar ou abrir uma entrada.
- **Contexto da tela:** tela, filtros, fuso e instante vão com a pergunta como pista não confirmada; outra empresa,
  mais de 30 minutos ou futuro são descartados; nada é gravado.
- **Anotações:** guardas sem leitura 38 → 4; corpos de duas formas 2 → 0.
- **Fluxos de negócio (todos os módulos):** 18 serviços com a ordem dos passos, as regras (cada uma com a origem no
  código) e os cuidados: rebanho (apartação no curral, transferência, pesagem, mudança de categoria, nascimento,
  morte, abate, entrada de animais), estoque (compra, saída, inventário, correção), financeiro (conta, baixa,
  cancelamento), abastecimento e atividades. Pedido de lançamento que cita o serviço leva o fluxo na mensagem; passo
  que a pessoa não pode fazer aparece como de outro acesso.

## Ainda não sabe (honesto)

- Manuais e testes ainda não são fonte do conhecimento.
- Nenhuma tela publica registro aberto ou seleção ainda (o encaixe existe).
- 4 guardas de lançamentos de tarefa seguem sem descrição (frente das máquinas do serviço).
- 1 prévia continua inferida pelo caminho (`POST /bens-patrimoniais-previa-depreciacao`).
- Rótulos de 172 dos 232 campos são derivados do nome (marcados `derivado`).
- Os fluxos de negócio são só conhecimento: o chat é orientado a segui-los, mas a conferência dos cartões antes de
  propor fica com a outra frente do chat. Serviço que ainda não existe no sistema (sanidade, por exemplo) não tem fluxo.

## Riscos

- A lista de ferramentas e o prompt fixo mudaram uma vez (o cache do prompt recomeça uma vez).
- Mudou uma regra no código citado por um fluxo: o gate reprova se o trecho citado sumir do arquivo.
- Mudança no catálogo, no menu ou nos rótulos exige rodar `npm run conhecimento:produto`; o gate avisa com o comando.

## Como desfazer

Reverter o commit desta entrega. Não há migração nem dado gravado; o navegador antigo segue funcionando (o
`contexto` é opcional).
