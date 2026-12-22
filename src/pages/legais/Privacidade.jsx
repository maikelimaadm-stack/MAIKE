/**
 * Política de Privacidade do MAK Gestão (LGPD, Lei 13.709/2018).
 * Texto descreve só o que o sistema faz hoje. Dados do responsável vêm de infoLegal.js.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import PaginaLegal, { EmailSuporte, SecaoLegal, ValorLegal } from '@/pages/legais/PaginaLegal';
import { NOME_PRODUTO, RESPONSAVEL } from '@/lib/legal/infoLegal';

const L = 'font-medium text-[#16a34a] underline underline-offset-2';

/** @param {{ autenticado: boolean }} props */
const Privacidade = ({ autenticado }) => (
  <PaginaLegal atual="privacidade" titulo="Política de Privacidade" autenticado={autenticado}>
    <p>
      Esta política explica quais dados pessoais o {NOME_PRODUTO} trata, para que servem, com quem são compartilhados e
      quais são os seus direitos, conforme a Lei Geral de Proteção de Dados Pessoais (LGPD, Lei 13.709/2018). Está
      escrita em linguagem simples de propósito.
    </p>

    <SecaoLegal id="responsavel" titulo="1. Quem é o responsável">
      <p>
        O responsável pelo tratamento dos dados (controlador) é o responsável pelo {NOME_PRODUTO},{' '}
        <ValorLegal valor={RESPONSAVEL} />. O encarregado pelo tratamento de dados pessoais (DPO) atende pelo canal{' '}
        <EmailSuporte />. Para tratar de qualquer assunto sobre privacidade, escreva para esse e-mail.
      </p>
    </SecaoLegal>

    <SecaoLegal id="dados" titulo="2. Quais dados tratamos">
      <p className="font-semibold text-slate-800">Dados da conta</p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>Nome.</li>
        <li>
          Login de acesso. É o usuário usado para entrar. A tela de entrada pode mostrar esse login também como
          e-mail, mas o cadastro de usuário não tem campo de e-mail separado.
        </li>
        <li>Senha, guardada apenas como hash (uma forma codificada, irreversível). A senha nunca é guardada em texto puro.</li>
        <li>Papel na fazenda (usuário ou administrador) e situação da conta (ativa ou não).</li>
        <li>Datas de criação e de alteração da conta.</li>
      </ul>

      <p className="pt-2 font-semibold text-slate-800">Dados da fazenda cadastrados pelos usuários</p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>Mapa: áreas, pastos, pontos e linhas, com suas coordenadas.</li>
        <li>Rebanho, lotes e manejos.</li>
        <li>Estoque, financeiro, patrimônio e abastecimentos.</li>
        <li>Atividades e tarefas, com comentários, fotos e áudios anexados.</li>
        <li>
          Parceiros, fornecedores e dados da empresa. Podem incluir CPF ou CNPJ, telefone, e-mail e endereço, quando
          alguém os cadastra.
        </li>
      </ul>

      <p className="pt-2 font-semibold text-slate-800">Registro de auditoria</p>
      <p>
        O sistema registra quem fez o quê e quando, com os dados anteriores e os novos do registro alterado. Isso serve
        para o histórico e a prestação de contas da fazenda.
      </p>

      <p className="pt-2 font-semibold text-slate-800">Permissões do aparelho</p>
      <p>Essas permissões são pedidas somente quando você usa a função correspondente:</p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          <strong>Localização:</strong> para mostrar a sua posição no mapa.
        </li>
        <li>
          <strong>Câmera e galeria de fotos:</strong> para anexar foto em formulários e comentários de tarefas.
        </li>
        <li>
          <strong>Microfone:</strong> para gravar áudio em comentários de tarefas.
        </li>
        <li>
          <strong>Notificações (Android):</strong> para dois avisos mostrados pelo próprio aparelho: registros
          aguardando envio e &quot;Nova tarefa para você&quot;. Para o aviso de tarefa, com &quot;Manter conectado&quot;,
          o app consulta o servidor do {NOME_PRODUTO} de tempos em tempos (a cada 15 minutos, mesmo com o app fechado, e
          a cada minuto com o app aberto) para saber se há tarefa nova com você como responsável. Sair da conta desliga
          essa consulta. Não usamos notificações enviadas por servidor (push).
        </li>
      </ul>

      <p className="pt-2 font-semibold text-slate-800">O que não fazemos</p>
      <p>
        O {NOME_PRODUTO} não tem ferramenta própria de análise de uso nem de publicidade. O mapa do app pode enviar ao
        fornecedor do mapa dados técnicos de falhas, de desempenho e um identificador técnico do aparelho, conforme a
        política dele. Não usamos cookies de publicidade e não rastreamos você entre aplicativos e sites de outras
        empresas.
      </p>
    </SecaoLegal>

    <SecaoLegal id="aparelho" titulo="3. O que fica guardado no aparelho ou no navegador">
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          Uma cópia dos dados da fazenda fica no próprio aparelho, em banco de dados local (SQLite) e em arquivos, para
          você usar o sistema sem internet. Isso vale para o que já foi baixado.
        </li>
        <li>Preferências de tela, como o tema.</li>
        <li>
          A sessão de entrada: no aplicativo, a sessão fica guardada no aparelho. No site, ela fica guardada quando você
          escolhe &quot;Manter conectado&quot;.
        </li>
        <li>
          A senha digitada não é guardada pelo sistema. O que pode ser lembrado é o login e a escolha de &quot;Manter
          conectado&quot;, para a próxima entrada.
        </li>
      </ul>
    </SecaoLegal>

    <SecaoLegal id="finalidade" titulo="4. Para que usamos os dados">
      <p>
        Usamos os dados para prestar o serviço: criar e manter sua conta, mostrar e registrar as informações da fazenda,
        permitir o trabalho sem internet e manter o histórico da operação. A base legal é a execução do contrato de uso
        do serviço (art. 7º, V, da LGPD) e, quando for o caso, o cumprimento de obrigação legal.
      </p>
    </SecaoLegal>

    <SecaoLegal id="operadores" titulo="5. Quem trata os dados em nosso nome">
      <p>Os dados são compartilhados somente com os fornecedores abaixo, na medida necessária para o funcionamento do serviço:</p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          <strong>Vercel:</strong> hospedagem do site e da API, no endereço{' '}
          <a className={L} href="https://www.makgestao.com">
            www.makgestao.com
          </a>
          .
        </li>
        <li>
          <strong>Supabase:</strong> banco de dados (PostgreSQL) e armazenamento de arquivos, como fotos e áudios.
        </li>
        <li>
          <strong>Google Maps:</strong> mapa e imagens de satélite. Ao usar o mapa, o Google recebe as requisições
          necessárias para mostrá-lo, conforme a política dele.
        </li>
        <li>
          <strong>MapTiler e OpenFreeMap / OpenStreetMap:</strong> imagens de satélite e mapa base do outro modo de mapa.
          Esses serviços recebem as requisições necessárias para mostrar as imagens.
        </li>
        <li>
          <strong>Anthropic (assistente de IA):</strong> quando o assistente de IA estiver disponível, a pergunta
          digitada e os dados da fazenda consultados para responder são enviados à Anthropic (Claude) pelo nosso
          servidor. O assistente fica desligado por padrão e não está disponível no iPhone.
        </li>
        <li>
          <strong>Apple e Google:</strong> distribuição dos aplicativos pelas lojas (App Store e Google Play).
        </li>
      </ul>
      <p>
        <strong>Transferência internacional:</strong> alguns desses fornecedores, como Vercel, Google e Anthropic, podem
        processar dados fora do Brasil. Nesses casos, o tratamento segue as regras da LGPD para transferência
        internacional.
      </p>
    </SecaoLegal>

    <SecaoLegal id="retencao" titulo="6. Por quanto tempo guardamos">
      <p>
        Guardamos os dados enquanto a conta e a organização estiverem ativas. Depois da exclusão da conta, vale o que está
        descrito na seção 8. Depois da exclusão da organização, os dados dela ficam guardados, sem acesso de ninguém,
        até o dono da organização pedir pelo canal de suporte que sejam apagados; a partir do pedido, são apagados em
        até 30 dias.
      </p>
      <p>
        O que é excluído dentro do sistema, como um cadastro ou um lançamento, vai para a lixeira da organização, com o
        nome de quem excluiu. Por 30 dias, quem tem permissão para excluir aquele tipo de registro pode vê-lo e
        restaurá-lo. Depois desse prazo, ele não pode mais ser restaurado pelo sistema.
      </p>
    </SecaoLegal>

    <SecaoLegal id="direitos" titulo="7. Seus direitos como titular">
      <p>A LGPD garante ao titular, entre outros direitos (art. 18):</p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>confirmar se tratamos os seus dados e acessá-los;</li>
        <li>corrigir dados incompletos, inexatos ou desatualizados;</li>
        <li>pedir a anonimização, o bloqueio ou a eliminação de dados desnecessários ou tratados em desacordo com a lei;</li>
        <li>pedir a portabilidade dos dados a outro fornecedor;</li>
        <li>saber com quem os dados foram compartilhados;</li>
        <li>revogar o consentimento, quando ele for a base do tratamento.</li>
      </ul>
      <p>
        Para exercer esses direitos, escreva para <EmailSuporte />. Os pedidos feitos por e-mail são atendidos em até 15
        dias. Você também pode apresentar reclamação à Autoridade Nacional de Proteção de Dados (ANPD).
      </p>
    </SecaoLegal>

    <SecaoLegal id="exclusao" titulo="8. Exclusão de conta">
      <p>
        Qualquer usuário, mesmo sem nenhuma permissão no sistema, pode excluir a própria conta e, com isso, sai da
        organização. Excluir a organização inteira só pode ser feito pelo dono da organização. O passo a passo está na
        página{' '}
        <Link className={L} to="/excluir-conta">
          Excluir conta
        </Link>
        . O pedido também pode ser feito pelo e-mail <EmailSuporte />.
      </p>
      <p className="font-semibold text-slate-800">O que acontece quando a conta é excluída:</p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          Na hora, nome, login e senha (hash) da conta são apagados ou anonimizados. A conta deixa de servir para entrar.
        </li>
        <li>O vínculo com a organização termina.</li>
        <li>
          Os registros (rebanho, mapa, estoque, financeiro, tarefas e outros) pertencem à organização e
          continuam com ela.
        </li>
        <li>
          Lançamentos financeiros e registros de auditoria são mantidos sem a identificação da pessoa, inclusive por
          exigência legal e fiscal e para o histórico da organização.
        </li>
      </ul>
      <p className="font-semibold text-slate-800">O que acontece quando a organização é excluída:</p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>Na hora, a organização fica inativa, todos os acessos são encerrados e ninguém mais entra nela.</li>
        <li>
          O dono escolhe entre guardar a organização por 30 dias, para poder voltar atrás, ou excluir na hora, sem volta.
        </li>
        <li>
          Na hora, os dados pessoais das contas da organização são apagados ou anonimizados. Se a organização ficar
          guardada, a conta do dono é a única mantida, bloqueada, só para ele poder restaurar; no fim dos 30 dias, os
          dados pessoais dela também são apagados ou anonimizados.
        </li>
        <li>
          Para apagar definitivamente os dados da organização, o dono da organização pede pelo canal de suporte,{' '}
          <EmailSuporte />. Os dados são apagados em até 30 dias.
        </li>
      </ul>
    </SecaoLegal>

    <SecaoLegal id="alteracoes" titulo="9. Alterações desta política">
      <p>
        Esta política pode ser atualizada. A data de vigência no topo da página indica a versão em vigor. Quando houver
        mudança relevante, a nova versão será publicada nesta página.
      </p>
    </SecaoLegal>
  </PaginaLegal>
);

export default Privacidade;
