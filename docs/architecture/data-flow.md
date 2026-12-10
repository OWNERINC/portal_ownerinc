# Fluxo de Dados

## Requisição autenticada

1. O usuário autentica no Firebase pelo frontend.
2. `public/js/auth.js` inclui o token Bearer na requisição.
3. A API valida o token pelo Firebase Admin, incluindo revogação; email verificado não é requisito de admissão.
4. A API carrega o perfil previamente admitido no PostgreSQL e exige conta ativa e habilitação externa concluída. Identidade Firebase sem perfil admitido não ganha acesso.
5. A rota aplica a permissão necessária; só depois valida o payload de domínio e
   consulta ou altera o banco.

## Cadastro pendente

1. O visitante informa nome, email, senha e confirmação da senha em “Cadastre-se”. O navegador compara as senhas e envia somente `{name,email,password}` para `/api/auth/register`; a API aplica validação estrita e rate limit. Senha tem de 8 a 128 unidades UTF-16 e exige pelo menos uma letra maiúscula Unicode, sem exigir números ou símbolos. Não sofre trim ou normalização. O formulário controla a validação no envio e mostra erro textual antes de limpar as senhas, inclusive quando os demais campos falham na validação nativa.
   O cadastro permite por padrão 300 tentativas/IP/hora, configuráveis, sem cota
   global padrão. Se as duas operações do gate compartilhado estiverem ocupadas,
   a rota pode aguardar em memória por até 10 segundos (máximo 100 aguardando),
   antes de adquirir conexão ou chamar Firebase; desconexão durante a espera
   cancela a entrada. Configurações e limites em
   [Tráfego de cadastro](../operations/registration-traffic.md).
2. A API cria a identidade Firebase com a senha escolhida, `disabled:true` e `emailVerified:false`, e uma linha `pending_registrations` na transação PostgreSQL. Não gera nem envia confirmação de email. Senha não é persistida em SQL, fila, auditoria, logs ou storage do navegador; os campos são limpos após tentativa ou abandono.
3. Falhas compensam apenas a identidade criada pela operação e, se a exclusão externa não for segura ou falhar, gravam `firebase_cleanup_queue` para retry. Cadastro, convites/importações e workers compartilham locks transacionais por email/UID; o cleanup verifica referências antes de apagar. Commit ambíguo descarta a conexão sem apagar uma identidade potencialmente admitida.
4. A resposta pública permanece HTTP 202 `{status:"accepted",state:"received"}` e orienta aguardar aprovação. Repetição nunca troca senha, nome, idade ou decisão anterior e não adota identidade órfã por email. Se uma solicitação pendente perdeu a identidade, a recuperação sob locks reconstrói somente essa identidade e atualiza apenas o UID, preservando os metadados. A lista administrativa mostra “Pendente de aprovação”, sem consultar verificação Firebase por item.
5. A aprovação exige cargo ativo e `contract_type`; PJ persiste `is_pj=true` com dia de nota de 1 a 31, enquanto CLT persiste `is_pj=false` e `pj_due_day=NULL`. O usuário nasce como `viewer`, marca a habilitação externa como pendente e o helper de enable bloqueia a linha local, decide o estado ativo e atualiza o Firebase na mesma seção crítica; falhas ou commit ambíguos mantêm o marcador para retry/reconciliação sem reativar contas localmente desativadas. A rejeição registra auditoria e remove a identidade, mantendo-a desabilitada e sujeita à retenção/retry se a remoção externa falhar.
6. Email é identificador de login, não prova de posse da caixa postal: o administrador deve conferir identidade e endereço informado antes de aprovar. Após habilitação, o funcionário entra com a senha escolhida, sem exigir ou falsificar `emailVerified:true`. O aceite obrigatório do Código de Ética permanece: conta aprovada sem aceite é encaminhada ao termo e só acessa as demais APIs após aceitá-lo; `/api/users/me` é apenas bootstrap.
7. “Esqueci minha senha” usa `/api/auth/password-reset`: atende admitidos ativos mesmo não verificados e solicitações antigas ainda pendentes/desabilitadas, com UID/email correspondentes e sem usuário admitido/cleanup. O endpoint antigo `/api/auth/registration-password` permanece compatível para pendentes; não há tela separada. Recuperação não aprova, habilita ou reativa contas, e respostas não revelam existência. Aplicação real dos links em identidades disabled depende de homologação do Firebase, sem habilitação antecipada para contornar o provedor.

Evidências e limites da validação local: [cadastro com senha e aprovação](../reviews/2026-11-11-registration-without-email-verification.md). Essa validação não comprova publicação em produção.

## Convite e importação administrativa

1. Um operador autorizado do DHO cria o usuário pelo convite administrativo, com cargo ativo, contrato validado e sem senha fornecida pela administração; o e-mail de convite orienta a criação da primeira senha.
2. A identidade e o usuário local são compensados em falhas de SMTP, PostgreSQL ou commit ambíguo. Uma identidade Firebase reutilizada de outro fluxo não é apagada; a fila de limpeza só remove identidades criadas pela operação quando não houver referência local e o worker tiver adquirido o lock compartilhado.
3. A importação CSV valida preview e confirmação com o mesmo normalizador de contrato, sempre cria `viewer` sem permissões privilegiadas e registra cada linha no job durável. O job só pode ser consultado/reprocessado pelo operador que o criou ou por superadmin; IDs inválidos retornam 400, jobs expirados retornam 410 e jobs de terceiros não são revelados. Após reload, a UI consulta o ID persistido por usuário autenticado e limpa referências 404/410. Commit ambíguo mantém a linha `processing`, registra `last_error`, persiste o UID conhecido e reconcilia por UID/e-mail sem apagar identidade reutilizada; UID com cleanup pendente não consome tentativa nem vira `failed`.

## Consultas administrativas

1. Usuários, cargos e auditoria têm estados independentes de filtro/página no
   frontend, serializados na URL como `users_*`, `titles_*` e `audit_*`.
   `page.history`/`page.location` preservam o router e restauram os controles e
   dados por Voltar/Avançar na mesma aba. Aplicar ou limpar volta à primeira
   página apenas daquela seção.
2. O helper `admin-list-state.js` valida os campos e traduz a URL de interface
   para os parâmetros da API: usuários (`q`, `role`, `state`, `job_title_id`),
   cargos (`q`, `active`, `all=true`) e auditoria (`action`, `from`, `to`). As
   tabelas usam `limit=50`/`offset`; os prefixos da interface não chegam ao backend.
3. A API repete autorização e validação, combina os filtros com parâmetros SQL,
   trata `%`, `_` e barra invertida como texto literal nas buscas e calcula o
   total com o mesmo predicado antes da paginação. A resposta continua sendo
   uma lista, com `X-Total-Count` para a UI.
4. Cada tabela tem sua geração de requisição. Durante loading, ações antigas
   saem da tabela; uma resposta tardia, inclusive de erro, não sobrescreve a
   consulta mais recente. Recuperação de página removida é limitada, sem loop
   indefinido quando a coleção encolhe novamente.
5. O catálogo de opções de cargos é independente da tabela: carrega todas as
   páginas de 100, deduplica e só disponibiliza o conjunto quando completo.
   Falha exige retry, sem abrir formulário com conjunto parcial. Convite e
   aprovação oferecem cargos ativos; a edição conserva seu vínculo inativo
   existente e explica a restrição de acesso derivado. Gravações reconciliam os
   rótulos e opções sem aplicar o filtro visual da tabela ao catálogo.
6. Auditoria filtra `action` por igualdade e datas civis reais no fuso
   `America/Sao_Paulo`: início inclusivo e limite superior exclusivo no início
   do dia seguinte a `to`. Período invertido é inválido. `actor_name` vem de
   `LEFT JOIN` com o usuário atual, não de um snapshot histórico; a UI usa
   “Sistema ou conta removida” quando não há nome, mantém o código técnico da ação e
   formata o horário no mesmo fuso. Essa leitura não grava novos dados pessoais
   no ledger.

## Lembretes

### Modo de envio único (OWN-249)

**Modelos de e-mail (OWN-108).** Em rollout, aplique a migration aditiva
`045_reminder_email_presets` e as permissões do provisionamento; atualize **todas**
as instâncias da API e do worker antes de habilitar `ONE_TIME_EMAIL_PRESETS_ENABLED=true`.
Essa flag não agenda nem envia: o envio único ainda exige a flag anterior.
Clientes antigos omitem `template` e conservam o token, o hash da operação e o
texto anteriores. Cliente novo com API antiga não oferece os modelos. Não
habilite escrita nova enquanto um consumidor antigo puder processar a fila.

Com modelos ativos, inclusive no modo explícito `plain`, o navegador cria a
chave **antes** da prévia. A API deriva o ID final da chave e do gestor, sem
gravar na prévia. Assunto/corpo, audiência, agendamento, modelo, prazo, destino e
conteúdo renderizado participam da confirmação. O mesmo `INSERT` grava o aviso
e a coluna opcional `reminders.once_email_preset` (JSONB v1, `NULL` no legado).
Os papéis de runtime não podem atualizar essa coluna. A API usa uma lista
explícita de campos públicos tanto em consultas/`RETURNING` como na resposta,
inclusive para o gestor. O restore de um dump anterior substitui `reminders`
sem dependência externa ou limpeza especial; reaplicar a migration não faz backfill.
O cron lê a versão congelada, monta um único MIME com alternativas texto/HTML
e PNG relacionado por CID. O texto legado não ganha HTML. A prévia usa o mesmo
renderizador: apenas a referência da imagem muda para a cópia do PNG no navegador.
Sem HTML livre, fonte remota nem URL de botão informada pelo operador.

**Reversão:** desative a flag dos modelos na API para voltar a criar em texto
simples. O worker novo continua honrando snapshots confirmados, inclusive
agendados. Antes de reverter o binário do cron, mantenha-o atualizado até
concluir ou cancelar todos os modelos pendentes e reconciliar os em processamento.
Se necessário pause o envio único pela flag anterior nos dois processos. Não
reinstale a API antiga que serializava `SELECT *` sobre a base com snapshots
(inclusive históricos); mantenha a API com projeção fechada para operar em texto.
Não recrie pedidos, não apague o ledger e não remova a migration.

Requer a migration `044_one_time_notifications`. A flag
`ONE_TIME_NOTIFICATIONS_ENABLED=true` em **API e cron** habilita criação e consumo.
O padrão é desligado; não alterar produção para validar. Para pausar, aplicar
`false` nos dois processos e aguardar o encerramento das tentativas em curso.
O cancelamento de um pedido ainda pendente continua disponível; manter o histórico
e reconciliar pedidos vencidos antes de reativar, pois serão processados.
Não reverter o schema nem interromper o mensal, os convites ou a recuperação de senha.

O gestor busca pessoas/cargos em `GET /api/reminders/once/options?q=...`.
`POST /api/reminders/once/preview` resolve a união de UIDs e cargos ativos de
`users.job_title_id`. A confirmação vincula gestor, conteúdo, horário e audiência.
`POST /api/reminders/once` repete a resolução e grava, com auditoria, a lista
confirmada, a referência de cargo quando necessária e o hash do endereço.
A mesma chave UUID por gestor identifica o mesmo pedido, inclusive após timeout;
usar a mesma chave para outro conteúdo falha. O colaborador não recebe o mapa
de destinatários ou a chave do pedido nas respostas de leitura. Lista, detalhe e
Dashboard também conferem o endereço e, para seleção só por cargo, o cargo atual.

A linha `reminders` é a fila durável: de `pending` passa a `cancelled` ou
`processing`, sob lock da mesma linha. Na segunda transição, o worker insere
o ledger individual em `notifications_log` uma única vez. O lock consultivo de
sessão separa este consumo do mensal. Após revalidar a conta, endereço e cargo,
o claim `sending` é confirmado no banco **antes** do SMTP. Sem confirmação do SMTP
ou do banco, a recuperação não envia de novo: registra a incerteza. O fechamento
`completed` não implica leitura nem sucesso de cada destinatário. Expirar o
histórico individual não recria a fila.

**Verificação local:** `node --test tests/unit/one-time-reminders.test.mjs`.
Com `PGLITE_MODULE_PATH` apontando para `@electric-sql/pglite/dist/index.js`
local, o teste executa também a migration, API e worker em banco em memória;
sem esse motor o cenário SQL é marcado como omitido. Usar somente fixtures,
sem credenciais externas.

Com `ONCE_BROWSER_CHECK=true` e `PLAYWRIGHT_MODULE_PATH` local, o mesmo ensaio
monta a página real em Chromium, confirma na interface e confere o envelope em
SMTP loopback. `CHROME_PATH` pode indicar um executável já instalado.
O gate `npm run test:migrations` também verifica repetição concorrente em
sessões PostgreSQL 16 independentes, com os papéis de API/cron e captura
em memória; executá-lo exclusivamente no cluster descartável autorizado.

### Fluxo mensal (preservado)

1. O cron executa diariamente às 08:00 no fuso de São Paulo e usa chaves de
   data civil, sem depender do fuso do processo ou do navegador.
2. O serviço seleciona lembretes ativos para a data corrente e não faz
   catch-up de uma ocorrência anterior ao instante de criação do lembrete.
3. Os destinatários são resolvidos a partir dos usuários no PostgreSQL; a API
   rejeita audiência vazia, UID fora do formato Firebase e canais que a UI não
   oferece (`whatsapp`/`both`).
4. Cada ocorrência é reivindicada uma vez em `notifications_log`; a tentativa
   fica em `sending` antes do SMTP e o `attempt_count` é incrementado pelo
   próprio ledger. Códigos SMTP transitórios conhecidos podem voltar a
   `pending`; códigos permanentes encerram a ocorrência.
5. Antes do envio, o cron relê o destinatário e mantém sua linha bloqueada com
   `FOR UPDATE` dentro da transação. A seleção e o recheck aplicam os mesmos
   gates de autenticação (`permissions.accountDisabled` booleano/string e
   `firebase_enable_pending`). Conta removida/desativada, sem e-mail ou fora da
   audiência corrente encerra a ocorrência como `skipped` sem envio; o snapshot
   bloqueado é o usado no email e o motivo específico fica no ledger.
6. O Resend SMTP envia o email com um link absoluto para a âncora pública do
   lembrete, derivada de um UUID validado. O histórico administrativo expõe
   lembrete, destinatário, motivo e tentativas com paginação.
7. `GET /api/reminders/:id` aplica autenticação, `active` e audiência. A página
   de lembretes lê o fragmento, busca esse detalhe
   autoritativo e o renderiza/focaliza sem alterar ou duplicar a página atual.
8. `heartbeat_at` mede liveness; `last_error`/`last_success_at` representam o
   resultado da execução do worker, enquanto os contadores e o ledger
   representam o resultado de entrega, incluindo falhas isoladas. O healthcheck
   distingue execução `running` de uma execução concluída sem erro e só envia
   recovery depois de um `last_success_at` posterior ao início.
9. Falhas do transporte/classificação SMTP podem atualizar a ocorrência como
   `failed` ou `pending`; um resultado SMTP sem evidência de aceite é ambíguo e
   propaga como erro operacional. Falhas de SQL, lock, configuração de URL ou
   finalização propagam como erro de execução e não atualizam
   `last_success_at`. Se o processo cair depois de `sending`, a ocorrência vencida é encerrada
   como `failed` com resultado desconhecido e não é reenviada. O reaper encerra
   `sending` ou `pending` órfãos causados por remoção do lembrete ou destinatário
   como `skipped`, com motivo específico, antes de aplicar o timeout genérico, e
   soma essas recuperações aos contadores da execução. Isso evita duplicidade
   quando o SMTP já aceitou a mensagem, mas não prova entrega absoluta: um outbox
   ou idempotência do provedor seria necessário para essa garantia e não faz parte
   desta arquitetura.

## Domínios mantidos e CMS histórico

1. Knowledge, Benefits, Reminders e Academy consultam apenas suas próprias
   tabelas e rotas. Seus transportes não chamam `/api/cms`; seus harnesses
   rejeitam SQL para `cms_documents`, `cms_revisions`, `cms_assets` e o lock
   `7193029`, além de exigirem uma chamada positiva ao domínio sob teste.
2. A edição comum de Knowledge aceita somente `title`, `category` e `content`; campos PDF legados
   retornam `401` sem autenticação, `403` sem `manageKnowledge` e `400`, para o
   gestor autenticado, após autenticação e autorização, mas antes de SQL,
   transação ou auditoria. Descrições usam texto simples seguro. Documentos
   convertidos usam descritor próprio `document` e rotas autenticadas sob
   `/api/knowledge/:id/document`, com pacotes privados em
   `UPLOAD_DIR/knowledge-private/<sha256>`. Só o importador operacional pode
   vincular descritores; o Código reutiliza `/api/ethics`.
3. Benefits e Reminders projetam `description`/`instructions` próprias; a
   delivery sem reminder mantém `content_url = null`. Academy usa a hierarquia
   `academy` → `academy_modules` → `academy_lessons`, locks de linha, audiência
   por cargo, mídia própria e progresso por UID/media version.
4. As migrations e tabelas CMS permanecem no repositório para preservar dados,
   uploads, documentos, revisões, assets e bytes históricos. Não há runtime
   editorial remanescente; os testes de ausência e os contratos históricos apenas
   impedem que os quatro domínios mantidos voltem a depender dele.
5. Alterações e exclusões nos domínios mantidos não removem nem atualizam
   `cms_documents`, `cms_revisions` ou `cms_assets`. Fixtures de rollback e
   exclusão verificam as linhas históricas, bytes e linhas não relacionadas.

## Evidência e ambiente

Os fluxos acima descrevem o código. Testes com doubles de transporte/banco não
comprovam persistência SQL, envio SMTP ou autorização de um serviço externo.
A homologação com Chromium, API e PostgreSQL locais usa fixtures controladas;
seus resultados e o aceite por lote estão no
[registro da sessão principal](../reviews/2026-09-29-portal-corrections-acceptance.md).
Isso não equivale a implantação em produção, entrega de e-mail ao destinatário,
publicação de conteúdo oficial ou validação em dispositivo físico.

## Uploads

1. O usuário autenticado envia uma imagem para `/api/upload/photo`.
2. A API grava o arquivo no volume `uploads_data`.
3. A URL relativa é armazenada no perfil.
4. O Nginx encaminha `/uploads/` para a API.

## Sólides DP/Ponto

1. O dashboard consulta `/api/solides/me/status`; a rota responde 404 quando o
   estágio ou o UID não permitem descobrir a integração.
2. A API resolve o UID autenticado em `solides_employee_links`; o navegador
   nunca informa o `employeeId` consultado.
3. A API chama somente hosts HTTPS configurados para Employer e Punch com o
   token Basic mantido no servidor.
4. As respostas são normalizadas por allowlist antes de chegar ao frontend;
   CPF, PIS, PIN, fotos, localização e payloads brutos são descartados.
5. A página Minha Jornada apresenta dados read-only e mantém link de
   contingência para a aplicação oficial.
6. O estágio padrão `off` não exige token e mantém todas as ferramentas ocultas.
