# Abertura rápida e botão voltar do Android (D-PROD-426 e D-PROD-427)

**Data:** 2026-12-02 · **Decisões:** [D-PROD-426 e D-PROD-427](./DECISIONS.md)

## Pedido

Depois do TESTE 66, o proprietário pediu:

1. otimizar ao máximo a abertura do sistema, com e sem internet: lisa, sem ruído e rápida;
2. que o APK novo use o botão (ou gesto) voltar do telefone, pelo Capacitor.

As duas vão na mesma PR porque ele pediu as duas no mesmo APK de teste.

## Parte 1 — abertura rápida (D-PROD-426)

### O que foi medido

- **No celular (selo de tempos do canal de teste):** o mapa aparecia em cerca de 2,1 s, mas a confirmação do servidor só chegava em 36 s. O primeiro contato falhava rápido (0,7 s) e a nova tentativa esperava o aviso de rede do aparelho, que demorava.
- **No site, com o processador 4× mais lento:**
  - leituras repetidas na abertura: `/auth/contexto` 3×, `/permissoes` 2×, `/areas-pastagem` 2×;
  - o trecho mais caro era o cálculo do ponto do nome de cada pasto (`pontoEFolga`).
- **No pacote (pelo mapa do código):** a biblioteca do mapa do site era 1 MB dos 2,5 MB do pacote inicial. O mapa do Google, que é o que o celular usa, não usa nada dela. Mesmo assim, o celular lia e preparava esse código a cada abertura.

### O que mudou

| Item | Antes | Depois |
|---|---|---|
| JS do pacote inicial | 2,56 MB | **1,48 MB** (−42%) |
| CSS do pacote inicial | 585 KB | **515 KB** |
| Leituras iguais ao mesmo tempo | uma ida à rede para cada pedido | **uma ida só**; cada um recebe a sua cópia |
| `/auth/contexto` | a cada pedido | a sessão e o login perguntam sempre; o resto reaproveita a resposta por 15 s |
| Ponto do nome do pasto | recalculado a cada desenho | **calculado uma vez** por forma do pasto |
| Servidor de volta depois de uma falha | esperava o aviso de rede | tenta de novo em **3, 8, 15 e 30 s**; ao responder, o mapa, o cache e a sincronização são avisados na hora |

Arquivos:

- `src/lib/maplibre/carregarMapLibre.js` (novo): `carregarMapLibre`, `mapLibreCarregada` e o gancho `useMapLibrePronta`.
  - `lifecycle.js` e `sateliteGuardado.js` usam a biblioteca já carregada.
  - As sete telas com esse mapa esperam o gancho: desenho, seleção de depósito, seleção de áreas, ponto da tarefa, prévia da importação, captura por GPS e o Mapa Geral. O Mapa Geral só carrega a biblioteca com o mapa do Google desligado.
- `src/apis/_core/nativeHttpClient.js`: divide a mesma leitura pedida ao mesmo tempo. Vale só para GET sem corpo e sem `signal`, com a mesma credencial, o mesmo caminho e o mesmo limite.
- `src/apis/session/nativeSessionApi.js`: `obterContexto({ reaproveitar })`. Sair da sessão esquece a confirmação guardada.
- `src/lib/maplibre/mapaGeralRender.js`: `pontoEFolga` guarda o resultado por forma do pasto (até 4.000 formas; depois recomeça).
- `src/lib/app/servidorDeVolta.js` (novo) e `src/lib/AuthContext.jsx`: novas tentativas e o aviso `maike:servidor-de-volta`.
  - Quem escuta o aviso: o cache do mapa (`mapaCacheService`), a sincronização (`gatilhosDeSincronizacao`) e a atualização do Mapa Geral.

### Sem internet

Nada muda no que é guardado. O app abre do que está guardado como antes, só que com menos código para preparar.

Quando a internet volta, o app não espera mais o aviso de rede do aparelho: o servidor é procurado de novo em segundos.

### O que ficou de fora

O desenho dos ícones dos marcadores e o CSS restante ficam como estão: o ganho seria pequeno para o risco.

## Parte 2 — botão voltar do Android (D-PROD-427)

### Problema

O voltar do celular fazia o que o navegador interno faz: saía da página ou fechava o app, mesmo com uma janela, folha ou menu aberto por cima.

### Como ficou

`src/lib/app/botaoVoltar.js` liga o botão voltar uma vez, só no app (`src/main.jsx`), pelo plugin `@capacitor/app`, que já estava no app. Cada toque anda **um passo para trás**:

1. **Uma camada aberta por cima** (janela, folha, menu, lista de opções): fecha a última aberta, ou volta um nível se ela tem telas empilhadas.
   - Se a camada registrou o próprio voltar, roda a ação dela.
   - Se não registrou, recebe um Esc, que todas as janelas do sistema já entendem como fechar ou voltar.
   - Se não reagir ao Esc em 300 ms, o botão Voltar, Fechar, Cancelar ou Descartar dela é tocado.
2. **Nenhuma camada aberta:** o passo da tela, do último registrado ao primeiro. Exemplos:
   - sair do modo de mover lotes;
   - o editor do mapa voltando um passo;
   - a tela voltando para os módulos (o mesmo ‹ do cabeçalho);
   - a lista de módulos voltando um nível ou fechando.
3. **Nada disso** (o Mapa Geral sem nada aberto): o app vai para o fundo, como o botão de início. Ele não fecha e volta na hora.

Registros explícitos:

- `MobileSheet`: a folha de baixo;
- `MobileModulesView`: a lista de módulos;
- `Layout`: o ‹ do cabeçalho;
- `EditorNoMapa`: o passo, a janela e a folha do editor;
- Mapa Geral: o modo de mover lotes.

## Testes

- `tests/smoke/aberturaRapidaD426.test.js`:
  - AR1: a biblioteca carrega sob demanda, uma vez;
  - AR2: nenhum arquivo importa a biblioteca direto;
  - AR3: a leitura dividida;
  - AR4: `/auth/contexto`;
  - AR5: o ponto do nome guardado;
  - AR6: o aviso de servidor de volta.
- `tests/smoke/botaoVoltarD427.test.jsx`:
  - BV1: nada aberto, o app vai para o fundo;
  - BV2: a ordem dos passos da tela;
  - BV3: janela do sistema por cima;
  - BV4: camada com voltar próprio;
  - BV5: a camada de cima;
  - BV6: o botão Fechar quando o Esc não basta;
  - BV7: a folha do celular;
  - BV8: liga o botão uma vez e, no fim, minimiza.
- Os testes do mapa do site carregam a biblioteca antes de criar o mapa.

## Entrega

Só frontend, sem migration e sem mudança no servidor.

- **APK instalado e site:** a mudança chega pela atualização automática.
- **APK de teste novo:** sai com as duas partes, como o proprietário pediu.
- **Falta:** a confirmação no celular do proprietário. O que conferir:
  - o tempo do selo de abertura;
  - abrir o app sem internet e ligar a internet depois;
  - o voltar com uma folha aberta, dentro de um módulo, no editor do mapa e no Mapa Geral sem nada aberto.
