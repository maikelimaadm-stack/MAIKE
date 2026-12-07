/**
 * Política de Privacidade do MAK Gestão (LGPD, Lei 13.709/2018).
 * Texto descreve só o que o sistema faz hoje. Marcadores PREENCHER_* vêm de infoLegal.js.
 */

import React from 'react';
import PaginaLegal, { SecaoLegal } from '@/pages/legais/PaginaLegal';
import { CNPJ, EMAIL_SUPORTE, NOME_PRODUTO, RESPONSAVEL } from '@/lib/legal/infoLegal';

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
        O responsável pelo tratamento dos dados (controlador) é <strong>{RESPONSAVEL}</strong>, CNPJ{' '}
        <strong>{CNPJ}</strong>. Para tratar de qualquer assunto sobre privacidade, escreva para{' '}
        <a className="font-medium text-[#16a34a] underline underline-offset-2" href={`mailto:${EMAIL_SUPORTE}`}>
          {EMAIL_SUPORTE}
        </a>
        .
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
        <li>Papel na fazenda (administrador ou permissões concedidas) e situação da conta.</li>
      </ul>

      <p className="pt-2 font-semibold text-slate-800">Dados operacionais da fazenda</p>
      <p>
        São os dados que os usuários cadastram para usar o sistema:
      </p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>Mapa: áreas e pastos, pontos e linhas, com suas coordenadas.</li>
        <li>Rebanho, lotes e manejos.</li>
        <li>Estoque, financeiro, bens patrimoniais e abastecimentos.</li>
        <li>Tarefas, comentários, fotos e áudios anexados a elas.</li>
        <li>
          Parceiros e dados da empresa. Podem incluir CPF ou CNPJ, telefone, e-mail e endereço da fazenda ou de
          parceiros, quando alguém os cadastra.
        </li>
      </ul>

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
      </ul>
    </SecaoLegal>

    <SecaoLegal id="aparelho" titulo="3. O que fica guardado no aparelho ou no navegador">
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          No aplicativo, uma cópia dos dados da fazenda fica no próprio aparelho, em banco de dados local (SQLite) e em
          arquivos, para você usar o sistema sem internet. Isso vale para o que já foi baixado.
        </li>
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
          <strong>Vercel:</strong> hospedagem do site e da API, no endereço {' '}
          <a className="font-medium text-[#16a34a] underline underline-offset-2" href="https://www.makgestao.com">
            www.makgestao.com
          </a>
          .
        </li>
        <li>
          <strong>Supabase Storage:</strong> armazenamento de arquivos, como os ativos do catálogo e os anexos quando esse
          armazenamento é usado.
        </li>
        <li>
          <strong>Google Maps:</strong> mapa e imagens de satélite. Ao usar o mapa, o Google recebe as requisições
          necessárias para mostrá-lo, conforme a política dele.
        </li>
        <li>
          <strong>Atualização do aplicativo:</strong> o app baixa atualizações do próprio site, em modo manual. Esse
          mecanismo não envia estatísticas de uso a serviços externos.
        </li>
      </ul>
    </SecaoLegal>

    <SecaoLegal id="retencao" titulo="6. Por quanto tempo guardamos">
      <p>
        Guardamos os dados enquanto a conta e a fazenda estiverem ativas. Depois da exclusão da conta, vale o que está
        descrito na seção 8.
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
        Para exercer esses direitos, escreva para{' '}
        <a className="font-medium text-[#16a34a] underline underline-offset-2" href={`mailto:${EMAIL_SUPORTE}`}>
          {EMAIL_SUPORTE}
        </a>
        . Você também pode apresentar reclamação à Autoridade Nacional de Proteção de Dados (ANPD).
      </p>
    </SecaoLegal>

    <SecaoLegal id="exclusao" titulo="8. Exclusão de conta">
      <p>
        O pedido de exclusão da própria conta será oferecido no aplicativo, no menu da conta. Essa função ainda está em
        preparação. Enquanto ela não estiver disponível, faça o pedido pelo e-mail{' '}
        <a className="font-medium text-[#16a34a] underline underline-offset-2" href={`mailto:${EMAIL_SUPORTE}`}>
          {EMAIL_SUPORTE}
        </a>
        .
      </p>
      <p className="font-semibold text-slate-800">O que acontece quando a conta é excluída:</p>
      <ul className="list-disc space-y-1.5 pl-5">
        <li>Nome e login são anonimizados, e a senha é invalidada. A conta deixa de ser usada para entrar.</li>
        <li>
          Os registros financeiros e de auditoria da fazenda são mantidos, sem a identificação da conta. Eles guardam o
          histórico e a prestação de contas da fazenda.
        </li>
        <li>
          Por isso, o registro da conta pode não ser apagado fisicamente: esses históricos continuam ligados a ela.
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
