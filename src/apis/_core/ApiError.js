import { mensagemValidacaoSegura } from './validationUserMessage.js';
import { dataNaTela, horaNaTela } from '../../lib/regional/formato.js';

/**
 * Erro estável da fronteira de dados (P1.1, D-PROD-18).
 *
 * A UI trata erro por **código**, nunca por texto nem pelo formato do provider.
 * Quando a Base44 sair (P7), o provider muda e os códigos ficam.
 *
 * Segurança: `message` é sempre uma frase pública **do catálogo** — o
 * construtor não aceita texto do chamador (R2-B3). O erro original vive em
 * `cause`, definido como **não enumerável** — não aparece em `Object.keys` nem
 * em `JSON.stringify`, mesmo quando é um objeto simples com `Authorization`,
 * `config` ou `response` dentro. Atribuir `this.cause = x` criaria propriedade
 * enumerável e vazaria tudo isso no primeiro `JSON.stringify(erro)` de um log.
 *
 * Nenhum token, chave ou payload entra na mensagem.
 */

/** Códigos estáveis. Só entram aqui os que têm uso real. */
export const API_ERROR_CODES = Object.freeze({
  OPERATION_FAILED: 'API_OPERATION_FAILED',
  INVALID_ARGUMENT: 'API_INVALID_ARGUMENT',
  PROVIDER_UNAVAILABLE: 'API_PROVIDER_UNAVAILABLE',
  EMPRESA_NAME_CONFLICT: 'EMPRESA_NAME_CONFLICT',

  // P1.2 — Mapa
  MAPA_DELETE_BLOCKED: 'MAPA_DELETE_BLOCKED',
  MAPA_PARTIAL_OPERATION: 'MAPA_PARTIAL_OPERATION',

  // P1.3 — Manejo. Só entram códigos com uso real e teste.
  LOTE_DELETE_BLOCKED: 'LOTE_DELETE_BLOCKED',
  LOTE_EXCLUIDO: 'LOTE_EXCLUIDO',
  LOTE_UPDATE_BLOCKED: 'LOTE_UPDATE_BLOCKED',
  LOTE_NATIVE_FIELD_PROTECTED: 'LOTE_NATIVE_FIELD_PROTECTED',
  LOTE_FIELD_HAS_DATA: 'LOTE_FIELD_HAS_DATA',
  LOTE_OPTION_SOURCE_UNSUPPORTED: 'LOTE_OPTION_SOURCE_UNSUPPORTED',
  // `SETOR_DELETE_BLOCKED` foi REMOVIDO na P4.1 (D-PROD-25). Ele significava
  // "existem registros vinculados", e o único caminho que o lançava —
  // `excluirSetor` — deixou de consultar vínculo: a exclusão de setor está
  // fechada enquanto os dependentes não forem nativos, e a recusa tem código
  // próprio (`SETOR_DELETE_UNAVAILABLE`). Mantê-lo catalogado seria repetir o
  // caso `PRODUTO_PARTIAL_IMPORT` da P1.4-R1: código sem consumidor é promessa
  // sem contrato. Ele volta quando a P4.2 reabrir a exclusão de verdade.
  CATEGORIA_HAS_CHILDREN: 'CATEGORIA_HAS_CHILDREN',
  CATEGORIA_PARTIAL_DELETE: 'CATEGORIA_PARTIAL_DELETE',
  CATEGORIA_MANEJO_DELETE_BLOCKED: 'CATEGORIA_MANEJO_DELETE_BLOCKED',
  ANEXO_ENTITY_UNSUPPORTED: 'ANEXO_ENTITY_UNSUPPORTED',

  // P1.4 — Suporte e administração. Mesmo critério: só código com consumidor e
  // teste reais entra aqui — e, desde a P1.4-R1, isso é **provado** por teste:
  // `PRODUTO_PARTIAL_IMPORT` estava catalogado sem nenhum chamador em `src/`
  // (a importação já devolvia `{importados, falhas, total}`) e foi removido.
  PRODUTO_NAME_CONFLICT: 'PRODUTO_NAME_CONFLICT',
  PRODUTO_DELETE_BLOCKED: 'PRODUTO_DELETE_BLOCKED',
  MARCA_NAME_CONFLICT: 'MARCA_NAME_CONFLICT',
  UNIDADE_MEDIDA_DELETE_BLOCKED: 'UNIDADE_MEDIDA_DELETE_BLOCKED',
  LOCAL_ESTOQUE_DELETE_BLOCKED: 'LOCAL_ESTOQUE_DELETE_BLOCKED',
  LOCAL_ESTOQUE_PARTIAL_OPERATION: 'LOCAL_ESTOQUE_PARTIAL_OPERATION',
  GRUPO_ATIVIDADE_DELETE_BLOCKED: 'GRUPO_ATIVIDADE_DELETE_BLOCKED',
  TIPO_TAREFA_DELETE_BLOCKED: 'TIPO_TAREFA_DELETE_BLOCKED',
  PERMISSAO_SELF_DELETE_BLOCKED: 'PERMISSAO_SELF_DELETE_BLOCKED',
  OFFLINE_ENTITY_UNSUPPORTED: 'OFFLINE_ENTITY_UNSUPPORTED',
  OFFLINE_DELETE_FORBIDDEN: 'OFFLINE_DELETE_FORBIDDEN',
  OFFLINE_DELETE_QUARANTINED: 'OFFLINE_DELETE_QUARANTINED',

  // P4.0 — os oito códigos do contrato ModeloBase1 Pecuário.
  //
  // Eles são o vocabulário de erro do backend nativo, declarado em
  // `config/modelobase1-pecuario.json` → `errorCodes`. O contrato marcava
  // `addedToFrontendCatalogInPhase = "P3"`, mas a P3 não podia tocar `src/` e
  // registrou a divergência em vez de alterar o contrato para escondê-la. A
  // P4.0 fecha essa dívida, agora que existe consumidor real: o cliente HTTP
  // nativo traduz o `code` da resposta para um destes.
  //
  // O SSOT continua sendo o JSON do contrato. Isto é catálogo de **mensagem
  // pública**, não segunda fonte de verdade sobre os códigos.
  TENANT_CONTEXT_REQUIRED: 'TENANT_CONTEXT_REQUIRED',
  TENANT_SCOPE_VIOLATION: 'TENANT_SCOPE_VIOLATION',
  SEQUENCE_SCOPE_INVALID: 'SEQUENCE_SCOPE_INVALID',
  SEQUENCE_CONFLICT: 'SEQUENCE_CONFLICT',
  ATTACHMENT_INVALID: 'ATTACHMENT_INVALID',
  ATTACHMENT_OWNER_INVALID: 'ATTACHMENT_OWNER_INVALID',
  AUDIT_WRITE_FAILED: 'AUDIT_WRITE_FAILED',
  CONCURRENCY_CONFLICT: 'CONCURRENCY_CONFLICT',

  // Login nativo. Entra agora, e só agora, porque a P4.0 cria o consumidor
  // real — a mesma regra que removeu `PRODUTO_PARTIAL_IMPORT` na P1.4-R1.
  //
  // Os demais códigos backend-only (`REQUEST_VALIDATION_FAILED`,
  // `REQUEST_REJECTED`, `INTERNAL_ERROR`) **não** viram código público: eles
  // descrevem o que o servidor achou da requisição, e para a UI isso já é
  // `API_INVALID_ARGUMENT` ou `API_OPERATION_FAILED`. Catalogá-los seria
  // vocabulário sem significado próprio na tela.
  AUTH_INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',

  // P4.1 — Setor nativo (D-PROD-25). Dois códigos, com origens opostas.
  //
  // `SETOR_NOT_FOUND` vem do backend: o id não identifica setor deste tenant.
  // Atravessa preservado porque a tela pode agir sobre ele — a lista está
  // velha, recarregar resolve — e isso é diferente de "a operação falhou".
  //
  // `SETOR_DELETE_UNAVAILABLE` nasce e morre no frontend: nenhuma requisição é
  // feita. Ele não existe no backend porque a rota de exclusão não existe.
  SETOR_NOT_FOUND: 'SETOR_NOT_FOUND',
  SETOR_DELETE_UNAVAILABLE: 'SETOR_DELETE_UNAVAILABLE',

  // P4.4-Marcas — cadastro nativo (D-PROD-42).
  MARCA_NOT_FOUND: 'MARCA_NOT_FOUND',

  // P4.5 — UnidadeMedida nativa (D-PROD-44).
  UNIDADE_MEDIDA_NOT_FOUND: 'UNIDADE_MEDIDA_NOT_FOUND',
  UNIDADE_MEDIDA_SIGLA_CONFLICT: 'UNIDADE_MEDIDA_SIGLA_CONFLICT',

  // P5.0 — GrupoAtividade e TipoTarefa nativos (D-PROD-45).
  GRUPO_ATIVIDADE_NOT_FOUND: 'GRUPO_ATIVIDADE_NOT_FOUND',
  GRUPO_ATIVIDADE_NAME_CONFLICT: 'GRUPO_ATIVIDADE_NAME_CONFLICT',
  TIPO_TAREFA_NOT_FOUND: 'TIPO_TAREFA_NOT_FOUND',
  TIPO_TAREFA_NAME_CONFLICT: 'TIPO_TAREFA_NAME_CONFLICT',

  // ATIVIDADES-A — cadastro de Tipo de atividade (recomeço depois da D-PROD-383).
  TIPO_ATIVIDADE_NOT_FOUND: 'TIPO_ATIVIDADE_NOT_FOUND',
  TIPO_ATIVIDADE_NAME_CONFLICT: 'TIPO_ATIVIDADE_NAME_CONFLICT',
  // Em uso (tipo de tarefa com "Gera atividade" ou etapa de modelo de processo): não sai; inative.
  TIPO_ATIVIDADE_DELETE_BLOCKED: 'TIPO_ATIVIDADE_DELETE_BLOCKED',
  // Regra recusada: `details.field` diz qual campo e `details.reason`, por quê (texto por motivo).
  TIPO_ATIVIDADE_INVALIDO: 'TIPO_ATIVIDADE_INVALIDO',

  // ATIVIDADES-B — cadastro de Modelo de processo (a receita de um serviço em etapas).
  MODELO_PROCESSO_NOT_FOUND: 'MODELO_PROCESSO_NOT_FOUND',
  MODELO_PROCESSO_NAME_CONFLICT: 'MODELO_PROCESSO_NAME_CONFLICT',
  // Regra recusada: `details` traz `field`, `reason` e `etapa` (número da etapa); a frase do servidor já diz a etapa.
  MODELO_PROCESSO_INVALIDO: 'MODELO_PROCESSO_INVALIDO',
  // ATIVIDADES-C — o modelo já foi aplicado em área: não sai; inative.
  MODELO_PROCESSO_DELETE_BLOCKED: 'MODELO_PROCESSO_DELETE_BLOCKED',

  // ATIVIDADES-C — Processo na área (o modelo aplicado num pasto, com a data de início). A frase do servidor diz
  // QUAL área ou QUAL etapa; a tela mostra essa frase.
  PROCESSO_AREA_NOT_FOUND: 'PROCESSO_AREA_NOT_FOUND',
  PROCESSO_AREA_INVALIDO: 'PROCESSO_AREA_INVALIDO',
  // Só 1 processo ABERTO por área: `details` diz qual processo está aberto.
  PROCESSO_AREA_ABERTO_CONFLITO: 'PROCESSO_AREA_ABERTO_CONFLITO',
  // A área com processo (aberto ou cancelado) não é desativada.
  AREA_PASTAGEM_DELETE_BLOCKED: 'AREA_PASTAGEM_DELETE_BLOCKED',
  // ATIVIDADES-D — o processo com lançamento não é excluído (409); a frase do servidor diz por quê.
  PROCESSO_AREA_DELETE_BLOCKED: 'PROCESSO_AREA_DELETE_BLOCKED',
  // ATIVIDADES-D — o lançamento (apontamento do dia) de uma etapa do processo não foi encontrado (404).
  APONTAMENTO_ATIVIDADE_NOT_FOUND: 'APONTAMENTO_ATIVIDADE_NOT_FOUND',

  // Lançamento de Atividades (D-PROD-200): a ATIVIDADE (cabeçalho aberto) e o
  // APONTAMENTO do dia/turno. A tela age sobre cada um: relê (não encontrado,
  // status, versão velha) ou diz o campo recusado (referência, exigência do
  // tipo, data, motivo). `details.field`/`details.reason` dizem qual e por quê.
  ATIVIDADE_NOT_FOUND: 'ATIVIDADE_NOT_FOUND',
  // MAIKE-ENTREGA3 (D-PROD-276) — a reforma de pastagem (o agrupador) não é desta fazenda.
  PLANEJAMENTO_NOT_FOUND: 'PLANEJAMENTO_NOT_FOUND',
  ATIVIDADE_APONTAMENTO_NOT_FOUND: 'ATIVIDADE_APONTAMENTO_NOT_FOUND',
  // D-PROD-249 — várias áreas por atividade: a área não é desta atividade (relê) e a área com lançamento não sai.
  ATIVIDADE_AREA_NOT_FOUND: 'ATIVIDADE_AREA_NOT_FOUND',
  ATIVIDADE_AREA_COM_LANCAMENTOS: 'ATIVIDADE_AREA_COM_LANCAMENTOS',
  // D-PROD-267 — a atividade aberta da operação na área está parada há mais de 30 dias: o registro pergunta.
  ATIVIDADE_SERVICO_PARADO: 'ATIVIDADE_SERVICO_PARADO',
  ATIVIDADE_REFERENCIA_INVALIDA: 'ATIVIDADE_REFERENCIA_INVALIDA',
  ATIVIDADE_EXIGIDA_PELO_TIPO: 'ATIVIDADE_EXIGIDA_PELO_TIPO',
  ATIVIDADE_DATA_INVALIDA: 'ATIVIDADE_DATA_INVALIDA',
  ATIVIDADE_STATUS_INVALIDO: 'ATIVIDADE_STATUS_INVALIDO',
  ATIVIDADE_VERSAO_CONFLITO: 'ATIVIDADE_VERSAO_CONFLITO',
  // D-PROD-316 — Etapa 3 da sincronização: o lote ou o cocho mudou depois que a pessoa o abriu (versão do registro).
  REGISTRO_VERSAO_CONFLITO: 'REGISTRO_VERSAO_CONFLITO',
  ATIVIDADE_MOTIVO_INVALIDO: 'ATIVIDADE_MOTIVO_INVALIDO',
  // Exclusão de cadastro (tipo, grupo, área, setor, unidade, tarefa, bem, centro…) barrada por uma atividade.
  ATIVIDADE_VINCULADA: 'ATIVIDADE_VINCULADA',
  // D-PROD-202 (Fatia 3) — linhas de produto e de máquina do apontamento: linha não encontrada (relê), recusada
  // (`details.field`/`reason`), salto do medidor que pede justificativa, estorno exato bloqueado (explicação do motor)
  // e data do apontamento travada com linha confirmada.
  ATIVIDADE_LINHA_NOT_FOUND: 'ATIVIDADE_LINHA_NOT_FOUND',
  ATIVIDADE_LINHA_INVALIDA: 'ATIVIDADE_LINHA_INVALIDA',
  ATIVIDADE_SALTO_MEDIDOR: 'ATIVIDADE_SALTO_MEDIDOR',
  ATIVIDADE_ESTORNO_BLOQUEADO: 'ATIVIDADE_ESTORNO_BLOQUEADO',
  ATIVIDADE_DATA_COM_LINHAS: 'ATIVIDADE_DATA_COM_LINHAS',
  // D-PROD-188 — Estações da fazenda.
  ESTACAO_NOT_FOUND: 'ESTACAO_NOT_FOUND',
  ESTACAO_NAME_CONFLICT: 'ESTACAO_NAME_CONFLICT',
  ESTACAO_PERIODO_SOBREPOSTO: 'ESTACAO_PERIODO_SOBREPOSTO',
  CULTURA_NOT_FOUND: 'CULTURA_NOT_FOUND',
  CULTURA_NAME_CONFLICT: 'CULTURA_NAME_CONFLICT',
  CULTURA_CODIGO_CONFLICT: 'CULTURA_CODIGO_CONFLICT',
  CULTURA_EM_USO: 'CULTURA_EM_USO',
  // D-PROD-207 — Serviços da fazenda (o funcionário é papel do parceiro desde a D-PROD-208).
  SERVICO_NOT_FOUND: 'SERVICO_NOT_FOUND',
  SERVICO_REFERENCIA_INVALIDA: 'SERVICO_REFERENCIA_INVALIDA',
  // D-PROD-189 — Curvas de Ganho de Peso.
  CURVA_GANHO_NOT_FOUND: 'CURVA_GANHO_NOT_FOUND',
  CURVA_GANHO_NAME_CONFLICT: 'CURVA_GANHO_NAME_CONFLICT',
  // D-PROD-195 — curva ligada a categoria de manejo não se exclui (details.categorias = quantas).
  CURVA_GANHO_EM_USO: 'CURVA_GANHO_EM_USO',
  // D-PROD-203 — Formulações de suplemento (details.lancamentos no EM_USO).
  FORMULACAO_NOT_FOUND: 'FORMULACAO_NOT_FOUND',
  FORMULACAO_NAME_CONFLICT: 'FORMULACAO_NAME_CONFLICT',
  FORMULACAO_EM_USO: 'FORMULACAO_EM_USO',
  // D-PROD-205 — Leitura de cocho.
  LEITURA_COCHO_NOT_FOUND: 'LEITURA_COCHO_NOT_FOUND',
  // D-PROD-219 — Medição de Forragem.
  MEDICAO_FORRAGEM_NOT_FOUND: 'MEDICAO_FORRAGEM_NOT_FOUND',
  // D-PROD-230 — Assistente só de leitura.
  ASSISTENTE_NAO_CONFIGURADO: 'ASSISTENTE_NAO_CONFIGURADO',
  ASSISTENTE_INDISPONIVEL: 'ASSISTENTE_INDISPONIVEL',
  // D-PROD-587 — limites de uso do assistente.
  ASSISTENTE_LIMITE_DIARIO: 'ASSISTENTE_LIMITE_DIARIO',
  ASSISTENTE_TETO_MENSAL: 'ASSISTENTE_TETO_MENSAL',
  // D-PROD-605 — voz natural do MAK IA.
  ASSISTENTE_VOZ_NAO_CONFIGURADA: 'ASSISTENTE_VOZ_NAO_CONFIGURADA',
  ASSISTENTE_VOZ_INDISPONIVEL: 'ASSISTENTE_VOZ_INDISPONIVEL',
  // D-PROD-590 — etiquetas QR/NFC.
  ETIQUETA_NAO_ENCONTRADA: 'ETIQUETA_NAO_ENCONTRADA',
  // D-PROD-591 — automações do MAK IA.
  AUTOMACAO_NOT_FOUND: 'AUTOMACAO_NOT_FOUND',
  // D-PROD-592 — base de conhecimento e anotações do MAK IA.
  CONHECIMENTO_NOT_FOUND: 'CONHECIMENTO_NOT_FOUND',
  MEMORIA_NOT_FOUND: 'MEMORIA_NOT_FOUND',

  // P6.0 — administração de contas nativas (D-PROD-34).
  USUARIO_NOT_FOUND: 'USUARIO_NOT_FOUND',
  USUARIO_LOGIN_DUPLICADO: 'USUARIO_LOGIN_DUPLICADO',
  USUARIO_SELF_DEACTIVATE: 'USUARIO_SELF_DEACTIVATE',

  // PR145-R4 — autoridade do administrador da fazenda (D-PROD-71).
  TENANT_ADMIN_REQUIRED: 'TENANT_ADMIN_REQUIRED',
  // Permissões por tela/ação e do Mapa Geral, decididas no servidor.
  ACAO_NAO_PERMITIDA: 'ACAO_NAO_PERMITIDA',
  USUARIO_SENHA_ATUAL_INVALIDA: 'USUARIO_SENHA_ATUAL_INVALIDA',
  USUARIO_INATIVO: 'USUARIO_INATIVO',
  // D-PROD-512 — exclusão de conta e de organização.
  CONTA_CONFIRMACAO_INVALIDA: 'CONTA_CONFIRMACAO_INVALIDA',
  CONTA_ORGANIZACAO_NOME_INVALIDO: 'CONTA_ORGANIZACAO_NOME_INVALIDO',
  CONTA_ULTIMO_ADMINISTRADOR: 'CONTA_ULTIMO_ADMINISTRADOR',
  CONTA_APENAS_DONO: 'CONTA_APENAS_DONO',
  CONTA_DONO_NAO_EXCLUI: 'CONTA_DONO_NAO_EXCLUI',
  CONTA_DESTINO_INVALIDO: 'CONTA_DESTINO_INVALIDO',
  ADMIN_CLIENTE_EXCLUIDO: 'ADMIN_CLIENTE_EXCLUIDO',

  // D-PROD-90 — importação de áreas por arquivo. A tela age sobre cada um:
  // pendência por item (nada gravado), limite do lote, chave de retentativa
  // reaproveitada com outro conteúdo ou ainda em processamento, empresa que
  // deixou de existir neste tenant.
  AREA_IMPORT_VALIDATION_FAILED: 'AREA_IMPORT_VALIDATION_FAILED',
  AREA_IMPORT_LIMIT_EXCEEDED: 'AREA_IMPORT_LIMIT_EXCEEDED',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  IDEMPOTENCY_IN_PROGRESS: 'IDEMPOTENCY_IN_PROGRESS',
  EMPRESA_NOT_FOUND: 'EMPRESA_NOT_FOUND',
  // D-PROD-137 (EMP-01) — exclusão de empresa recusada: há registros dela
  // (`details.vinculos`). A tela Empresa mostra o bloqueio; nada foi apagado.
  EMPRESA_COM_VINCULOS: 'EMPRESA_COM_VINCULOS',
});

/** Mensagem pública por código. Nunca inclui dado do provider. */
const MENSAGENS = Object.freeze({
  [API_ERROR_CODES.OPERATION_FAILED]: 'Não foi possível concluir a operação.',
  [API_ERROR_CODES.INVALID_ARGUMENT]: 'Dados inválidos para a operação.',
  [API_ERROR_CODES.PROVIDER_UNAVAILABLE]: 'Serviço de dados indisponível no momento.',
  [API_ERROR_CODES.EMPRESA_NAME_CONFLICT]: 'Já existe uma empresa cadastrada com este nome.',
  [API_ERROR_CODES.MAPA_DELETE_BLOCKED]: 'Não é possível excluir: existem registros vinculados.',
  [API_ERROR_CODES.MAPA_PARTIAL_OPERATION]: 'A operação foi concluída apenas em parte. Confira os dados antes de repetir.',
  [API_ERROR_CODES.LOTE_DELETE_BLOCKED]: 'Não é possível excluir o lote: existem registros vinculados.',
  [API_ERROR_CODES.LOTE_EXCLUIDO]: 'Este lote foi excluído do cadastro e não recebe novos registros.',
  [API_ERROR_CODES.LOTE_UPDATE_BLOCKED]: 'Não é possível editar o lote: ele já tem movimentação, manejo ou registro depois da entrada.',
  [API_ERROR_CODES.LOTE_NATIVE_FIELD_PROTECTED]: 'Esta lista é nativa do sistema e não pode ser excluída.',
  [API_ERROR_CODES.LOTE_FIELD_HAS_DATA]: 'Este campo já possui dados em lotes cadastrados e não pode ser excluído com segurança.',
  [API_ERROR_CODES.LOTE_OPTION_SOURCE_UNSUPPORTED]: 'Este cadastro não está disponível como fonte de opções.',
  [API_ERROR_CODES.CATEGORIA_HAS_CHILDREN]: 'Não é possível excluir: existem subcategorias vinculadas.',
  [API_ERROR_CODES.CATEGORIA_PARTIAL_DELETE]: 'Parte das categorias não pôde ser excluída. Confira a lista antes de repetir.',
  [API_ERROR_CODES.CATEGORIA_MANEJO_DELETE_BLOCKED]: 'Não é possível excluir a categoria de manejo: existem registros vinculados.',
  [API_ERROR_CODES.ANEXO_ENTITY_UNSUPPORTED]: 'Anexos não estão disponíveis para este cadastro.',
  [API_ERROR_CODES.PRODUTO_NAME_CONFLICT]: 'Já existe um produto cadastrado com este nome nesta empresa.',
  [API_ERROR_CODES.PRODUTO_DELETE_BLOCKED]: 'Não é possível excluir o produto: existem registros vinculados.',
  [API_ERROR_CODES.MARCA_NAME_CONFLICT]: 'Já existe uma marca cadastrada com este nome nesta empresa.',
  [API_ERROR_CODES.UNIDADE_MEDIDA_DELETE_BLOCKED]: 'Não é possível excluir a unidade de medida: existem registros vinculados.',
  [API_ERROR_CODES.LOCAL_ESTOQUE_DELETE_BLOCKED]: 'Não é possível excluir o local de estoque: existem registros vinculados.',
  [API_ERROR_CODES.LOCAL_ESTOQUE_PARTIAL_OPERATION]: 'A operação foi concluída apenas em parte. Confira os dados antes de repetir.',
  [API_ERROR_CODES.GRUPO_ATIVIDADE_DELETE_BLOCKED]: 'Não é possível excluir o grupo de atividades: existem registros vinculados.',
  [API_ERROR_CODES.TIPO_TAREFA_DELETE_BLOCKED]: 'Não é possível excluir o tipo de tarefa: existem registros vinculados.',
  [API_ERROR_CODES.PERMISSAO_SELF_DELETE_BLOCKED]: 'Você não pode remover as suas próprias permissões.',
  [API_ERROR_CODES.OFFLINE_ENTITY_UNSUPPORTED]: 'Há registros offline de um cadastro que o aplicativo não sabe sincronizar.',
  [API_ERROR_CODES.OFFLINE_DELETE_FORBIDDEN]: 'Exclusão só com conexão: nada foi enviado nem guardado para depois.',
  [API_ERROR_CODES.OFFLINE_DELETE_QUARANTINED]: 'Há exclusão feita sem conexão por versão anterior do aplicativo, retida por segurança: ela não foi enviada.',

  // P4.0 — mensagens públicas dos códigos do contrato.
  //
  // Escritas **aqui**, em português de produto. O backend manda um `message`
  // junto do `code`, e o cliente HTTP nativo o descarta de propósito: mensagem
  // de servidor costuma carregar caminho, id interno ou fragmento de query, e
  // exibi-la seria vazar detalhe de implementação com aparência de texto
  // confiável. O `code` é o contrato; o texto é nosso.
  [API_ERROR_CODES.TENANT_CONTEXT_REQUIRED]: 'Sua sessão expirou. Entre novamente para continuar.',
  [API_ERROR_CODES.TENANT_SCOPE_VIOLATION]: 'Você não tem acesso a este registro.',
  [API_ERROR_CODES.SEQUENCE_SCOPE_INVALID]: 'Não foi possível gerar o número deste cadastro.',
  [API_ERROR_CODES.SEQUENCE_CONFLICT]: 'Não foi possível reservar o número. Tente novamente.',
  [API_ERROR_CODES.ATTACHMENT_INVALID]: 'Arquivo inválido: verifique o tipo, o tamanho e o nome.',
  [API_ERROR_CODES.ATTACHMENT_OWNER_INVALID]: 'O registro deste anexo não foi encontrado.',
  [API_ERROR_CODES.AUDIT_WRITE_FAILED]: 'Não foi possível registrar a operação com segurança. Nada foi salvo.',
  [API_ERROR_CODES.CONCURRENCY_CONFLICT]: 'Este registro foi alterado por outra pessoa. Recarregue e tente novamente.',
  [API_ERROR_CODES.AUTH_INVALID_CREDENTIALS]: 'Usuário ou senha inválidos.',

  // P4.1 — Setor nativo.
  [API_ERROR_CODES.SETOR_NOT_FOUND]: 'Este setor não foi encontrado. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.SETOR_DELETE_UNAVAILABLE]:
    'A exclusão de setores está indisponível enquanto o cadastro é migrado. Nenhum dado foi alterado.',
  [API_ERROR_CODES.MARCA_NOT_FOUND]: 'Esta marca não foi encontrada. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.UNIDADE_MEDIDA_NOT_FOUND]:
    'Esta unidade de medida não foi encontrada. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.UNIDADE_MEDIDA_SIGLA_CONFLICT]: 'Já existe uma unidade cadastrada com esta sigla.',
  [API_ERROR_CODES.GRUPO_ATIVIDADE_NOT_FOUND]:
    'Este grupo de atividades não foi encontrado. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.GRUPO_ATIVIDADE_NAME_CONFLICT]: 'Já existe um grupo cadastrado com este nome.',
  [API_ERROR_CODES.TIPO_TAREFA_NOT_FOUND]:
    'Este tipo de tarefa não foi encontrado. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.TIPO_TAREFA_NAME_CONFLICT]: 'Já existe um tipo cadastrado com este nome neste grupo.',
  [API_ERROR_CODES.TIPO_ATIVIDADE_NOT_FOUND]:
    'Este tipo de atividade não foi encontrado. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.TIPO_ATIVIDADE_NAME_CONFLICT]:
    'Já existe um tipo de atividade com este nome neste grupo.',
  [API_ERROR_CODES.TIPO_ATIVIDADE_DELETE_BLOCKED]:
    'Este tipo de atividade está em uso (tipo de tarefa ou modelo de processo) e não pode ser excluído. Inative-o em vez de excluir.',
  [API_ERROR_CODES.TIPO_ATIVIDADE_INVALIDO]: 'O tipo de atividade foi recusado. Nada foi gravado.',
  [API_ERROR_CODES.MODELO_PROCESSO_NOT_FOUND]:
    'Este modelo de processo não foi encontrado. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.MODELO_PROCESSO_NAME_CONFLICT]: 'Já existe modelo de processo com este nome.',
  [API_ERROR_CODES.MODELO_PROCESSO_INVALIDO]: 'O modelo de processo foi recusado. Confira as etapas. Nada foi gravado.',
  [API_ERROR_CODES.MODELO_PROCESSO_DELETE_BLOCKED]:
    'Este modelo de processo já foi aplicado em área e não pode ser excluído. Inative-o em vez de excluir.',
  [API_ERROR_CODES.PROCESSO_AREA_NOT_FOUND]:
    'Este planejamento não foi encontrado. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.PROCESSO_AREA_INVALIDO]: 'O planejamento foi recusado. Confira o modelo e as áreas. Nada foi gravado.',
  [API_ERROR_CODES.PROCESSO_AREA_ABERTO_CONFLITO]:
    'Uma das áreas já tem planejamento aberto. Cancele ou exclua o planejamento antes. Nada foi gravado.',
  [API_ERROR_CODES.AREA_PASTAGEM_DELETE_BLOCKED]:
    'Esta área tem planejamento e não pode ser excluída. Exclua o planejamento antes.',
  [API_ERROR_CODES.PROCESSO_AREA_DELETE_BLOCKED]:
    'Este planejamento tem lançamento e não pode ser excluído. Exclua os lançamentos ou cancele o planejamento.',
  [API_ERROR_CODES.APONTAMENTO_ATIVIDADE_NOT_FOUND]:
    'Este lançamento não foi encontrado. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.ATIVIDADE_NOT_FOUND]:
    'Esta atividade não foi encontrada nesta fazenda. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.PLANEJAMENTO_NOT_FOUND]:
    'Esta reforma não foi encontrada nesta fazenda. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.ATIVIDADE_APONTAMENTO_NOT_FOUND]:
    'Este apontamento não foi encontrado nesta atividade. Atualize os apontamentos e tente novamente.',
  [API_ERROR_CODES.ATIVIDADE_AREA_NOT_FOUND]: 'Esta área não está mais nesta atividade. Atualize a atividade e tente de novo.',
  [API_ERROR_CODES.ATIVIDADE_AREA_COM_LANCAMENTOS]:
    'Esta área já tem lançamento e não pode sair da atividade (nada com custo é apagado). Conclua a área. Nada foi apagado.',
  [API_ERROR_CODES.ATIVIDADE_SERVICO_PARADO]:
    'Este serviço está parado há mais de 30 dias. Diga se o lançamento é continuação dele ou um serviço novo. Nada foi gravado.',
  [API_ERROR_CODES.ATIVIDADE_REFERENCIA_INVALIDA]:
    'Um dos cadastros escolhidos (tipo, área, máquina, tarefa ou operador) não pode ser usado: não existe, está inativo, é de outra fazenda ou o grupo do tipo está inativo. Nada foi gravado.',
  [API_ERROR_CODES.ATIVIDADE_EXIGIDA_PELO_TIPO]:
    'O tipo de atividade exige um dado que não foi informado (área, safra, máquina ou, para concluir, produção nos apontamentos). Nada foi gravado.',
  [API_ERROR_CODES.ATIVIDADE_DATA_INVALIDA]:
    'A data foi recusada: ela não pode ser futura, anterior ao início da atividade nem inexistente, e o fim previsto não pode ser antes do início. Nada foi gravado.',
  [API_ERROR_CODES.ATIVIDADE_STATUS_INVALIDO]:
    'Esta ação não é permitida no status atual: só a atividade aberta aceita edição, conclusão, cancelamento e apontamentos, e só a concluída é reaberta. Nada foi alterado.',
  [API_ERROR_CODES.REGISTRO_VERSAO_CONFLITO]:
    'Este registro foi alterado por outra pessoa depois que você o abriu. Abra de novo, confira e refaça a alteração. Nada foi gravado.',
  [API_ERROR_CODES.ATIVIDADE_VERSAO_CONFLITO]:
    'Este registro foi alterado por outra pessoa desde que você o abriu. Recarregue e tente de novo. Nada foi gravado.',
  [API_ERROR_CODES.ATIVIDADE_MOTIVO_INVALIDO]:
    'Informe o motivo com pelo menos 3 e no máximo 500 caracteres. Nada foi alterado.',
  [API_ERROR_CODES.ATIVIDADE_VINCULADA]:
    'Não é possível excluir: há atividades ou apontamentos de atividade vinculados a este cadastro. Inative-o em vez de excluir. Nada foi apagado.',
  [API_ERROR_CODES.ATIVIDADE_LINHA_NOT_FOUND]:
    'Esta linha não foi encontrada neste apontamento. Os apontamentos serão relidos. Nada foi alterado.',
  [API_ERROR_CODES.ATIVIDADE_LINHA_INVALIDA]:
    'A linha de produto ou de máquina foi recusada: confira o produto, o local, a quantidade, a máquina, o implemento e as leituras. Nada foi gravado.',
  [API_ERROR_CODES.ATIVIDADE_SALTO_MEDIDOR]:
    'O uso da máquina passa do teto de salto do medidor: informe a justificativa (3 a 500 caracteres) e envie de novo. Nada foi gravado.',
  [API_ERROR_CODES.ATIVIDADE_ESTORNO_BLOQUEADO]:
    'A exclusão do produto não é segura agora (o lote de origem já foi consumido, transferido ou mudou). Nada foi alterado.',
  [API_ERROR_CODES.ATIVIDADE_DATA_COM_LINHAS]:
    'A data do apontamento não muda com linha de produto ou de máquina confirmada: cancele o apontamento e lance de novo. Nada foi gravado.',
  [API_ERROR_CODES.CULTURA_NOT_FOUND]: 'Esta cultura não foi encontrada. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.CULTURA_NAME_CONFLICT]: 'Já existe uma cultura com este nome nesta fazenda.',
  [API_ERROR_CODES.CULTURA_CODIGO_CONFLICT]: 'Já existe uma cultura com este código nesta fazenda.',
  [API_ERROR_CODES.CULTURA_EM_USO]: 'Esta cultura está ligada a áreas do mapa. Troque a cultura dessas áreas ou inative a cultura.',
  [API_ERROR_CODES.ESTACAO_NOT_FOUND]: 'Esta estação não foi encontrada. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.ESTACAO_NAME_CONFLICT]: 'Já existe uma estação com este nome nesta fazenda.',
  [API_ERROR_CODES.ESTACAO_PERIODO_SOBREPOSTO]:
    'O período se sobrepõe a outra estação ativa desta fazenda. Ajuste as datas ou inative a outra estação.',
  [API_ERROR_CODES.SERVICO_NOT_FOUND]: 'Este serviço não foi encontrado nesta fazenda. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.SERVICO_REFERENCIA_INVALIDA]:
    'A unidade de medida ou o centro de custo escolhido não está disponível (inativo ou de outra fazenda). Escolha outro.',
  [API_ERROR_CODES.CURVA_GANHO_NOT_FOUND]: 'Esta curva de ganho não foi encontrada. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.CURVA_GANHO_NAME_CONFLICT]: 'Já existe uma curva de ganho com este nome nesta fazenda.',
  [API_ERROR_CODES.CURVA_GANHO_EM_USO]:
    'Esta curva está ligada a categoria(s) de manejo e não pode ser excluída.',
  [API_ERROR_CODES.FORMULACAO_NOT_FOUND]: 'Esta formulação não foi encontrada. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.FORMULACAO_NAME_CONFLICT]: 'Já existe uma formulação com este nome nesta fazenda.',
  [API_ERROR_CODES.FORMULACAO_EM_USO]:
    'Esta formulação já foi usada em lançamento(s) de suplementação e não pode ser excluída. Inative-a.',
  [API_ERROR_CODES.LEITURA_COCHO_NOT_FOUND]: 'Esta leitura de cocho não foi encontrada. Atualize o mapa e tente novamente.',
  [API_ERROR_CODES.MEDICAO_FORRAGEM_NOT_FOUND]: 'Esta medição de forragem não foi encontrada. Atualize o mapa e tente novamente.',
  [API_ERROR_CODES.ASSISTENTE_NAO_CONFIGURADO]: 'O assistente ainda não está configurado. Falta cadastrar a chave da API no servidor.',
  [API_ERROR_CODES.ASSISTENTE_INDISPONIVEL]: 'O assistente não respondeu agora. Tente de novo em instantes.',
  [API_ERROR_CODES.ASSISTENTE_LIMITE_DIARIO]: 'Você chegou ao limite de perguntas ao assistente por hoje. Tente de novo amanhã.',
  [API_ERROR_CODES.ASSISTENTE_TETO_MENSAL]: 'O assistente chegou ao limite de uso da conta neste mês. Fale com o administrador.',
  [API_ERROR_CODES.ASSISTENTE_VOZ_NAO_CONFIGURADA]: 'A voz natural do assistente não está configurada. A resposta é lida com a voz do aparelho.',
  [API_ERROR_CODES.ASSISTENTE_VOZ_INDISPONIVEL]: 'A voz natural do assistente não respondeu agora. A resposta é lida com a voz do aparelho.',
  [API_ERROR_CODES.ETIQUETA_NAO_ENCONTRADA]: 'Esta etiqueta não abre nada para você nesta empresa.',
  [API_ERROR_CODES.AUTOMACAO_NOT_FOUND]: 'Esta automação não foi encontrada. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.CONHECIMENTO_NOT_FOUND]: 'Este documento não foi encontrado. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.MEMORIA_NOT_FOUND]: 'Esta anotação não foi encontrada. Atualize a lista e tente novamente.',

  [API_ERROR_CODES.USUARIO_NOT_FOUND]: 'Este usuário não foi encontrado. Atualize a lista e tente novamente.',
  [API_ERROR_CODES.USUARIO_LOGIN_DUPLICADO]: 'Já existe um usuário com este login neste cliente.',
  [API_ERROR_CODES.USUARIO_SELF_DEACTIVATE]: 'Você não pode desativar a sua própria conta.',
  [API_ERROR_CODES.ACAO_NAO_PERMITIDA]:
    'Você não tem permissão para esta ação. Nada foi gravado. Peça ao administrador da fazenda para liberar em Usuários.',
  [API_ERROR_CODES.TENANT_ADMIN_REQUIRED]:
    'Somente o administrador da fazenda pode fazer isso. Peça ao administrador da sua fazenda.',
  [API_ERROR_CODES.USUARIO_SENHA_ATUAL_INVALIDA]: 'Para trocar a sua senha, informe a senha atual correta.',
  [API_ERROR_CODES.USUARIO_INATIVO]: 'Esta conta está desativada.',
  [API_ERROR_CODES.CONTA_CONFIRMACAO_INVALIDA]: 'Digite EXCLUIR para confirmar. Nada foi alterado.',
  [API_ERROR_CODES.CONTA_ORGANIZACAO_NOME_INVALIDO]: 'O nome digitado não confere com o nome da organização. Nada foi alterado.',
  [API_ERROR_CODES.CONTA_ULTIMO_ADMINISTRADOR]:
    'Você é o único administrador desta organização. Antes de excluir a sua conta, peça ao dono da organização para transferir a propriedade a outro usuário (que passa a ser administrador) ou para excluir a organização.',
  [API_ERROR_CODES.CONTA_APENAS_DONO]: 'Só o dono da organização pode fazer isso. Nada foi alterado.',
  // Mesmo texto do servidor (`MENSAGEM_DONO_NAO_EXCLUI_CONTA`).
  [API_ERROR_CODES.CONTA_DONO_NAO_EXCLUI]:
    'Você é o dono da organização. Transfira a propriedade para outro usuário ou exclua a organização antes de excluir sua conta.',
  [API_ERROR_CODES.CONTA_DESTINO_INVALIDO]: 'Escolha outro usuário ativo da organização para receber a propriedade. Nada foi alterado.',
  [API_ERROR_CODES.ADMIN_CLIENTE_EXCLUIDO]: 'Esta organização foi excluída pelo dono da organização e não pode ser reativada.',
  [API_ERROR_CODES.AREA_IMPORT_VALIDATION_FAILED]: 'Há áreas com pendência. Nenhuma área foi gravada.',
  [API_ERROR_CODES.AREA_IMPORT_LIMIT_EXCEEDED]: 'Importação acima do limite. Divida o arquivo em partes menores.',
  [API_ERROR_CODES.IDEMPOTENCY_CONFLICT]: 'Esta confirmação já foi usada com outro conteúdo. Confira a lista de áreas.',
  [API_ERROR_CODES.IDEMPOTENCY_IN_PROGRESS]: 'A importação ainda está sendo processada. Aguarde e confira a lista de áreas.',
  [API_ERROR_CODES.EMPRESA_NOT_FOUND]: 'Empresa não encontrada. Selecione a empresa novamente.',
  [API_ERROR_CODES.EMPRESA_COM_VINCULOS]:
    'Não é possível excluir a empresa: existem registros vinculados a ela (setores, áreas, lotes, produtos, tarefas…). Nada foi apagado.',
});

/**
 * ATIVIDADES-A — texto de `TIPO_ATIVIDADE_INVALIDO` por campo (`details.field`) e motivo (`details.reason`), as
 * mesmas frases do servidor. Vocabulário fechado: nada do servidor é ecoado (motivo desconhecido fica com a frase geral).
 * @type {Readonly<Record<string, Readonly<Record<string, string>>>>}
 */
const MENSAGENS_TIPO_ATIVIDADE_INVALIDO = Object.freeze({
  dias_carencia: Object.freeze({
    obrigatorio: 'Com carência, informe os dias (de 1 a 365). Nada foi gravado.',
    fora_da_faixa: 'Os dias de carência vão de 1 a 365. Nada foi gravado.',
  }),
  grupo_atividade_id: Object.freeze({
    inativo: 'O grupo está inativo: escolha um grupo ativo. Nada foi gravado.',
  }),
  tipo_atividade_id: Object.freeze({
    inativo: 'O tipo de atividade está inativo: escolha um tipo de atividade ativo. Nada foi gravado.',
  }),
});

/** D-PROD-316: o nome do registro na mensagem do conflito de versão, pela entidade. */
const ROTULO_DA_ENTIDADE = Object.freeze({ Lote: 'Este lote', PontoSuplementacao: 'Este cocho' });

/**
 * D-PROD-316 — conflito de versão com quem alterou e quando ("Este lote foi alterado por Maria em 12/11/2026 14:30 …").
 * Sem os detalhes, a mensagem do catálogo.
 * @param {ApiError} erro
 * @returns {string|null}
 */
const mensagemDoConflitoDeVersao = (erro) => {
  if (erro.code !== API_ERROR_CODES.REGISTRO_VERSAO_CONFLITO) return null;
  const d = /** @type {Record<string, unknown>} */ (erro.details ?? {});
  const rotulo = typeof d.entidade === 'string' && Object.prototype.hasOwnProperty.call(ROTULO_DA_ENTIDADE, d.entidade)
    ? ROTULO_DA_ENTIDADE[/** @type {keyof typeof ROTULO_DA_ENTIDADE} */ (d.entidade)]
    : 'Este registro';
  const nome = typeof d.alterado_por_nome === 'string' && d.alterado_por_nome.trim() ? d.alterado_por_nome.trim() : null;
  const instante = typeof d.alterado_em === 'string' && !Number.isNaN(Date.parse(d.alterado_em)) ? new Date(d.alterado_em) : null;
  const quando = instante
    ? ` em ${dataNaTela(instante)} ${horaNaTela(instante, { hour: '2-digit', minute: '2-digit' })}`
    : '';
  const quem = nome ? ` por ${nome}` : ' por outra pessoa';
  return `${rotulo} foi alterado${quem}${quando}, depois que você o abriu. Abra de novo, confira e refaça a alteração. Nada foi gravado.`;
};

/**
 * Texto da recusa de regra do tipo de atividade, ou `null` se o erro não é ela.
 * @param {ApiError} erro
 * @returns {string|null}
 */
const mensagemDoTipoAtividadeInvalido = (erro) => {
  const codigo = API_ERROR_CODES.TIPO_ATIVIDADE_INVALIDO;
  if (erro.code !== codigo) return null;
  const detalhes = /** @type {{ field?: unknown, reason?: unknown }} */ (erro.details ?? {});
  const field = typeof detalhes.field === 'string' ? detalhes.field : '';
  const reason = typeof detalhes.reason === 'string' ? detalhes.reason : '';
  const doCampo = Object.prototype.hasOwnProperty.call(MENSAGENS_TIPO_ATIVIDADE_INVALIDO, field)
    ? MENSAGENS_TIPO_ATIVIDADE_INVALIDO[field]
    : null;
  if (doCampo && Object.prototype.hasOwnProperty.call(doCampo, reason)) return doCampo[reason];
  return MENSAGENS[codigo];
};

/** Tamanho máximo da frase do servidor que a tela mostra (recusa do modelo de processo e do tipo de atividade em uso). */
const MAX_FRASE_DO_SERVIDOR = 300;

/**
 * ATIVIDADES-B — a frase do servidor, arrumada para a tela, ou `null` quando não serve. Só para os códigos que a
 * escolhem abaixo: texto de uma linha, curto e sem marcação; o "nada foi gravado" do fim vira frase própria.
 * @param {ApiError} erro
 * @returns {string|null}
 */
const fraseDoServidor = (erro) => {
  const bruta = /** @type {any} */ (erro).cause?.message;
  const frase = typeof bruta === 'string' ? bruta.trim() : '';
  if (!frase || frase.length > MAX_FRASE_DO_SERVIDOR || /[\r\n<>]/.test(frase)) return null;
  const nadaGravado = /[;.,]?\s*nada foi gravado\.?$/i.test(frase);
  const corpo = frase.replace(/[;.,]?\s*nada foi gravado\.?$/i, '').replace(/[;.,\s]+$/, '');
  if (!corpo) return null;
  const comMaiuscula = corpo.charAt(0).toUpperCase() + corpo.slice(1);
  return nadaGravado ? `${comMaiuscula}. Nada foi gravado.` : `${comMaiuscula}.`;
};

/**
 * ATIVIDADES-B — texto da recusa do modelo de processo, ou `null` se o erro não é ela.
 *
 * Como a recusa da ação da tarefa (`tarefaAcoesNativePort`), esta mostra a frase do servidor: ela já diz a etapa e o
 * que trocar ("etapa 3: o tipo de atividade está inativo: troque a etapa; nada foi gravado") e o catálogo do app não
 * teria como dizer qual etapa. Sem frase que sirva, o número da etapa (`details.etapa`) com a frase do app, ou a geral.
 * @param {ApiError} erro
 * @returns {string|null}
 */
const mensagemDoModeloProcessoInvalido = (erro) => {
  const codigo = API_ERROR_CODES.MODELO_PROCESSO_INVALIDO;
  if (erro.code !== codigo) return null;
  const doServidor = fraseDoServidor(erro);
  if (doServidor) return /nada foi gravado/i.test(doServidor) ? doServidor : `${doServidor} Nada foi gravado.`;
  const etapa = Number(/** @type {any} */ (erro.details ?? {}).etapa);
  if (Number.isInteger(etapa) && etapa > 0) {
    return `A etapa ${etapa} foi recusada: confira o tipo de atividade e os dias. Nada foi gravado.`;
  }
  return MENSAGENS[codigo];
};

/**
 * ATIVIDADES-B — o tipo de atividade em uso: o servidor diz onde ("é etapa de modelo de processo"); a guarda do
 * aparelho (sem frase do servidor) fica com a frase do catálogo.
 * @param {ApiError} erro
 * @returns {string|null}
 */
const mensagemDoTipoAtividadeEmUso = (erro) => {
  if (erro.code !== API_ERROR_CODES.TIPO_ATIVIDADE_DELETE_BLOCKED) return null;
  return fraseDoServidor(erro) ?? MENSAGENS[API_ERROR_CODES.TIPO_ATIVIDADE_DELETE_BLOCKED];
};

/**
 * ATIVIDADES-C — códigos cuja frase do servidor a tela mostra (ela diz QUAL área, QUAL etapa ou QUAL processo
 * aberto). Sem frase que sirva, fica a do catálogo.
 */
/** @type {ReadonlyArray<string>} */
const CODIGOS_COM_FRASE_DO_SERVIDOR = Object.freeze([
  API_ERROR_CODES.PROCESSO_AREA_INVALIDO,
  API_ERROR_CODES.PROCESSO_AREA_ABERTO_CONFLITO,
  API_ERROR_CODES.MODELO_PROCESSO_DELETE_BLOCKED,
  API_ERROR_CODES.AREA_PASTAGEM_DELETE_BLOCKED,
  // ATIVIDADES-D — a frase diz QUAL etapa e quanto falta ("etapa 3: a soma em ha passa da área trabalhada …").
  API_ERROR_CODES.PROCESSO_AREA_DELETE_BLOCKED,
  API_ERROR_CODES.APONTAMENTO_ATIVIDADE_NOT_FOUND,
  // D-PROD-702 — a frase diz o que usa a categoria de manejo e manda inativar.
  API_ERROR_CODES.CATEGORIA_MANEJO_DELETE_BLOCKED,
]);

/**
 * ATIVIDADES-C — texto do Processo na área (e dos bloqueios que ele criou), ou `null` se o erro não é deles.
 * @param {ApiError} erro
 * @returns {string|null}
 */
const mensagemDoProcessoArea = (erro) => {
  if (!CODIGOS_COM_FRASE_DO_SERVIDOR.includes(erro.code)) return null;
  return fraseDoServidor(erro) ?? MENSAGENS[erro.code];
};

/** Falha transitória vale retentativa; erro de argumento e conflito, não. */
const RETRYABLE = Object.freeze({
  [API_ERROR_CODES.PROVIDER_UNAVAILABLE]: true,
});

/** Última linha de defesa quando o código não está catalogado. */
const MENSAGEM_PADRAO = 'Não foi possível concluir a operação.';

export class ApiError extends Error {
  /**
   * A mensagem pública vem **só do catálogo**, indexada pelo código.
   *
   * A versão anterior aceitava `info.message` e usava `info.message || catálogo`.
   * Isso tornava falsa a única garantia que a UI tinha: qualquer chamador podia
   * escrever `new ApiError(code, { message: erroCruDoProvider.message })` e a
   * mensagem — com URL, query string ou cabeçalho dentro — ia direto para o
   * toast, agora carimbada como confiável por ser `ApiError` (R2-B3).
   *
   * `message` recebido é **ignorado**, não recusado: lançar aqui transformaria
   * um vazamento de texto em quebra de fluxo de erro em produção, e o objetivo
   * é o contrário. O contexto do chamador continua inteiro em `cause` e
   * `details`, que a UI nunca exibe.
   *
   * Mensagem parametrizada, se um dia houver necessidade real, entra como
   * código próprio com formatador público — nunca como texto livre.
   *
   * @param {string} code um valor de {@link API_ERROR_CODES}
   * @param {{operation?: string, resource?: string, cause?: unknown, details?: object}} [info]
   */
  constructor(code, info = {}) {
    super(MENSAGENS[code] || MENSAGEM_PADRAO);
    this.name = 'ApiError';
    this.code = code;
    this.operation = info.operation ?? null;
    this.resource = info.resource ?? null;
    this.retryable = RETRYABLE[code] === true;
    /** Contexto seguro (ids, nomes de campo). Nunca payload inteiro. */
    this.details = info.details ?? null;
    if (info.cause !== undefined) {
      // Acessível para diagnóstico, invisível para serialização.
      Object.defineProperty(this, 'cause', {
        value: info.cause,
        enumerable: false,
        configurable: true,
        writable: false,
      });
    }
  }
}

/** É um {@link ApiError}? */
export const isApiError = (erro) => erro instanceof ApiError;

/**
 * Mensagem pronta para a UI.
 *
 * **Só `ApiError` tem mensagem exibível.** Qualquer outra coisa — `Error` do
 * provider, string solta, objeto, `null` — cai no fallback público.
 *
 * A versão anterior devolvia `erro.message` de um `Error` desconhecido. Isso
 * colocava texto não normalizado direto no toast: mensagem de SDK costuma
 * carregar URL com query string, cabeçalho ou trecho de payload. Erro que não
 * passou pela normalização não tem mensagem pública — tem fallback.
 *
 * Nunca devolve `undefined`, string vazia ou só espaço (QLT-P11-04).
 *
 * @param {unknown} erro
 * @param {string} [fallback]
 * @returns {string}
 */
export const getApiErrorMessage = (erro, fallback = MENSAGEM_PADRAO) => {
  const seguro = typeof fallback === 'string' && fallback.trim() ? fallback.trim() : MENSAGEM_PADRAO;
  if (isApiError(erro)) {
    if (erro.code === API_ERROR_CODES.INVALID_ARGUMENT && erro.details) {
      const especifica = mensagemValidacaoSegura(erro.details);
      if (especifica) return especifica;
    }
    const tipoAtividade = mensagemDoTipoAtividadeInvalido(erro);
    if (tipoAtividade) return tipoAtividade;
    const modeloProcesso = mensagemDoModeloProcessoInvalido(erro);
    if (modeloProcesso) return modeloProcesso;
    const tipoEmUso = mensagemDoTipoAtividadeEmUso(erro);
    if (tipoEmUso) return tipoEmUso;
    const processoArea = mensagemDoProcessoArea(erro);
    if (processoArea) return processoArea;
    const conflito = mensagemDoConflitoDeVersao(erro);
    if (conflito) return conflito;
    if (typeof erro.message === 'string' && erro.message.trim()) {
      return erro.message;
    }
  }
  return seguro;
};

/**
 * O erro tem este código?
 * @param {unknown} erro
 * @param {string} code
 */
export const hasApiErrorCode = (erro, code) => isApiError(erro) && erro.code === code;
