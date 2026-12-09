# Loja do iPhone — guia para publicar o MAK Gestão (D-PROD-500)

Tudo o que a loja pede, pronto para copiar e colar no App Store Connect. Os itens marcados **[dono]** só o proprietário
pode fazer (conta da Apple); o resto já está no repositório.

## 0. O que já está pronto no app

| Item | Onde |
|---|---|
| Nome na tela: "MAK Gestão"; identificador `com.makgestao.app` | `capacitor.config.json`, `Info.plist` |
| Só iPhone (sem iPad, para não exigir fotos e testes de iPad) | `TARGETED_DEVICE_FAMILY = 1` |
| Frases das permissões (localização, câmera, fotos, microfone) | `ios/App/App/Info.plist` |
| Declaração de privacidade do aparelho | `ios/App/App/PrivacyInfo.xcprivacy` |
| Sem criptografia própria (dispensa o formulário de exportação) | `ITSAppUsesNonExemptEncryption = false` |
| Política de privacidade pública | `https://www.makgestao.com/privacidade.html` (`public/privacidade.html`) |
| Página de suporte pública | `https://www.makgestao.com/suporte.html` (`public/suporte.html`) |
| Link para as duas na tela de entrada do app | `src/components/auth/NativeLoginForm.jsx` |
| Sem cadastro aberto: as contas são criadas pelo administrador da fazenda (por isso a loja não exige o botão de excluir conta no app; a exclusão é pedida pelo suporte) | — |
| Build enviado ao TestFlight pelo Codemagic (`ios-testflight`, `mac_mini_m2`) | `codemagic.yaml` |

## 1. Informações do app [dono]

- **Nome:** MAK Gestão
- **Subtítulo (até 30):** Gestão pecuária no mapa
- **Categoria principal:** Negócios · **Secundária:** Produtividade
- **Idioma principal:** Português (Brasil)
- **URL da política de privacidade:** `https://www.makgestao.com/privacidade.html`
- **URL de suporte:** `https://www.makgestao.com/suporte.html`
- **URL de marketing (opcional):** `https://www.makgestao.com`
- **Direitos autorais:** 2026 MAK Gestão
- **Preço:** Gratuito (as fazendas contratam o serviço fora do app; o app não vende nada lá dentro)

## 2. Textos da página da loja [dono: colar]

**Texto promocional (até 170):**

> O rebanho da fazenda direto no mapa: pastos, lotes, pesagens, tarefas e estoque no celular, mesmo sem internet no campo.

**Descrição:**

> O MAK Gestão leva a gestão da fazenda para o mapa. Veja cada pasto com os lotes que estão nele, quantas cabeças, o peso médio e a lotação, e faça o manejo ali mesmo.
>
> NO MAPA
> • Pastos e áreas desenhados no mapa, com cores e nomes
> • Lotes em cada pasto: cabeças, peso e categoria
> • Pontos de suplementação, bebedouros e outros pontos da fazenda
> • Régua para medir distâncias e áreas
>
> MANEJO DO REBANHO
> • Entrada, saída, nascimento, morte e mudança de categoria
> • Pesagem e ganho de peso
> • Mover animais entre pastos e juntar lotes
> • Histórico completo de cada lote
>
> TAREFAS E ESTOQUE
> • Tarefas da equipe com fotos e comentários em áudio
> • Produtos, depósitos, entradas e saídas de estoque
> • Leitura de cocho e suplementação
>
> FEITO PARA O CAMPO
> • Funciona sem internet e envia tudo quando o sinal volta
> • Cada pessoa da equipe com o seu acesso e as suas permissões
> • Os mesmos dados no celular e no computador
>
> O acesso é liberado pelo administrador da fazenda que contrata o MAK Gestão.

**Palavras-chave (até 100, separadas por vírgula, sem espaço):**

> pecuária,gado,rebanho,fazenda,pasto,pastagem,lotes,manejo,pesagem,boi,agro,estoque,tarefas

## 3. Fotos da tela [dono: enviar]

- Tamanho exigido: **iPhone 6,9"** (1320 × 2868, em pé). A loja reduz sozinha para os iPhones menores.
- De 3 a 10 fotos. Sugestão, nesta ordem: 1) Mapa Geral com os lotes; 2) aba Tarefas do mapa; 3) Entrada de animais (lista);
  4) Estoque; 5) registro de um lote com o histórico.
- As fotos devem mostrar dados que parecem reais (a fazenda de demonstração da seção 6), sem "teste" nos nomes.
- O jeito mais simples: tirar no próprio iPhone Pro Max (o print dele já sai em 1320 × 2868). Num iPhone menor, mande os prints que eu ajusto o tamanho.

## 4. Privacidade do app (questionário da loja) [dono: responder]

- **Você ou seus parceiros coletam dados deste app?** Sim.
- **Rastreamento (tracking):** Não. O app não rastreia o usuário em outros apps ou sites e não tem anúncios.

Tipos de dados a marcar (para todos: **ligado à identidade do usuário: Sim**; **usado para rastreamento: Não**; finalidade:
**Funcionalidade do app**):

| Categoria da loja | Dado | Observação |
|---|---|---|
| Informações de contato → Nome | nome do usuário | conta de acesso |
| Identificadores → ID do usuário | nome de usuário (login) | conta de acesso |
| Localização → Localização precisa | posição no mapa | só com o app aberto, com permissão |
| Conteúdo do usuário → Fotos ou vídeos | fotos anexadas | só as escolhidas pelo usuário |
| Conteúdo do usuário → Dados de áudio | comentários em áudio nas tarefas | só os gravados pelo usuário |
| Conteúdo do usuário → Outro conteúdo do usuário | registros da fazenda (rebanho, tarefas, estoque) | — |

Não marcar: dados financeiros do usuário, saúde, contatos, histórico de navegação, histórico de pesquisa, compras,
dados de uso para publicidade, diagnóstico de terceiros.

## 5. Classificação etária [dono: responder]

Responder **Nenhum/Não** a todas as perguntas (violência, conteúdo adulto, jogos de azar, acesso livre à internet,
conteúdo gerado por usuários público, etc.). Resultado esperado: **4+**.

## 6. Conta de teste para o revisor (obrigatória)

O app só abre com login, então a loja exige um usuário e senha que funcionem, com dados de exemplo.

- Fazenda de demonstração própria para a revisão (não a de um cliente), com pastos, lotes, tarefas e estoque com nomes reais.
- Usuário só com o necessário para ver e registrar; senha forte, guardada só no App Store Connect.
- **Criar em produção pede a autorização do proprietário** (regra do projeto). Depois de autorizado: a empresa e o usuário
  são criados pelo painel do administrador, e os dados de exemplo pelo roteiro `scripts/ops/seed-demo-lotes-mapa.mjs`
  apontado para a produção.

**Notas para o revisor (colar em "Informações para a revisão do app → Notas"):**

> O MAK Gestão é um sistema de gestão pecuária usado por fazendas contratantes; as contas são criadas pelo administrador de cada fazenda, por isso não há cadastro aberto no app. Use a conta de demonstração acima: ela abre uma fazenda de exemplo com pastos, lotes, tarefas e estoque.
> Para testar: na aba Mapa, toque num pasto para ver os lotes e o manejo; as abas Pontos e Tarefas ficam no topo do mapa; Módulos e Entradas ficam na barra de baixo.
> A localização é usada só com o app aberto, para mostrar a posição no mapa. A câmera, as fotos e o microfone são usados só quando o usuário anexa uma foto ou grava um comentário numa tarefa.
> A exclusão de conta é feita pelo administrador da fazenda ou pelo suporte (https://www.makgestao.com/suporte.html).

## 7. Enviar para revisão [dono]

1. App Store Connect → Apps → MAK Gestão → aba **Distribuição** → versão **1.0**.
2. Colar os textos das seções 1 e 2; enviar as fotos da seção 3.
3. Em **Build**, escolher o build mais novo do TestFlight (o primeiro só para iPhone é o seguinte ao 1.0 (19)).
4. Preencher a conta de teste e as notas da seção 6.
5. **Privacidade do app** (seção 4) e **Classificação etária** (seção 5).
6. Em **Liberação da versão**, escolher "Manualmente" (você decide o dia em que entra na loja) ou "Automaticamente".
7. **Adicionar para revisão** → **Enviar para revisão**. A resposta costuma vir em 1 a 3 dias, por e-mail.

## 8. Recusas comuns e o que fazer

| Motivo | O que fazer |
|---|---|
| Não conseguiram entrar (2.1) | conferir a conta de teste e se a fazenda de demonstração tem dados |
| Política de privacidade (5.1.1) | os links da seção 1 e da tela de entrada já atendem |
| App "muito simples" ou "só um site" (4.2) | responder que o app usa o mapa nativo, a localização, a câmera, o microfone e funciona sem internet |
| Exclusão de conta (5.1.1(v)) | responder que não há cadastro no app; as contas são da fazenda e a exclusão é pelo suporte |
