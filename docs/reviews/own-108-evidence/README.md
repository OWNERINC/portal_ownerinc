# OWN-108 · modelos de envio único · v8

Entrega local de 10/12/2026, base `7edd1f88fa32`. Dados fictícios. Nenhum
destinatário real, SMTP externo, deploy ou alteração das seis pranchetas.

| Modelo | Portal desktop / celular | E-mail completo em 600 / 375 px | SMTP loopback |
| --- | --- | --- | --- |
| Comunicado interno | [1366](announcement-1366.png) / [390](announcement-390.png) | [600](announcement-mail-600.png) / [375](announcement-mail-375.png) | [MIME](announcement.eml) |
| Oportunidades | [1366](opportunities-1366.png) / [390](opportunities-390.png) | [600](opportunities-mail-600.png) / [375](opportunities-mail-375.png) | [MIME](opportunities.eml) |
| Lembrete com prazo | [1366](deadline-1366.png) / [390](deadline-390.png) | [600](deadline-mail-600.png) / [375](deadline-mail-375.png) | [MIME](deadline.eml) |
| Texto simples | [1366](plain-1366.png) / [390](plain-390.png) | Sem HTML nem imagem | [MIME](plain.eml) |

**Origem da imagem:** `public/assets/conecta/logo.svg` é idêntico ao SVG do
worktree de referência (SHA-256 `a28c65181dd377403f2417bc473b65155a620a9d7dea338661f57632a93c8f28`).
`api/once-email/logo-conecta.png` é a cópia do derivado oficial de
`../conecta-validacao-own249/docs/design/email-conecta/` (SHA-256
`66adada4f3e3c02db6398712d2de5c47af19b64bf4f1d899b010c097ca2636e4`).
Layout conferido contra as medidas dos nós da página Pencil **E-mails · Presets
de avisos**, não contra a prévia HTML histórica. Sem fonte remota; o cliente usa
Manrope quando disponível e a pilha de fallback nos demais casos.

**Como reproduzir:** instale os lockfiles da raiz, `api/` e `cron/`. Com Node
24, defina `PGLITE_MODULE_PATH` para o `dist/index.js` de PGlite (usado 0.5.16),
`PLAYWRIGHT_MODULE_PATH` para o `index.mjs` de Playwright (1.65.0), `CHROME_PATH`
para Chromium/Chrome (157 no ensaio), e `ONCE_BROWSER_CHECK=true`.
Opcionalmente aponte `ONCE_VISUAL_OUTPUT` para uma pasta nova. Não use `.env`
real. Execute `node --test tests/unit/one-time-reminders.test.mjs` e `npm run verify`.

O navegador usa o Portal e as rotas reais, a política CSP do Nginx e identidade
sintética. Requisições externas são interceptadas sem sair da máquina. O teste
confere logo, largura e conteúdo no iframe antes de confirmar. O worker usa
Nodemailer e captura em `127.0.0.1`. O teste decodifica cada MIME e compara o
HTML, texto e bytes do PNG com a prévia. O único ajuste no HTML comparado é
`data:image/png` na prévia versus `cid:` na mensagem. O lembrete não sai antes
da data de envio no banco; avançamos apenas a linha sintética para testar a
tentativa vencida, sem mudar o relógio. O prazo no corpo continua intacto.

**Banco nativo:** `scripts/test-migrations.mjs` passou em `bootstrap` e `upgrade`
num cluster novo e exclusivo de PostgreSQL 16.10 em loopback, encerrado após
o ensaio. As credenciais eram efêmeras. O gate exige banco vazio, marcador
do cluster e `MIGRATION_TEST_DISPOSABLE=true`: não apontar para banco compartilhado.
Com papéis de API/cron e sessões independentes, tanto o legado como o comunicado
reutilizaram o mesmo pedido em confirmações concorrentes; o segundo worker não
obteve o lock e houve só uma tentativa. O gate de migrações usa transporte em
memória; a prova de MIME é o ensaio de loopback acima.

**Limites:** o ensaio não comprova entrega em inbox, pintura do Gmail/Outlook,
carregamento em cada cliente de e-mail, autenticação Firebase real ou execução
de imagens Docker em produção. Três verificações não relacionadas são omitidas
na suíte Windows: `flock` e symlink de Linux, e referência externa de Pages
(`PAGES_REFERENCE_DIR` ausente). Compose foi validado sem subir serviços.

**Resultado final:** `npm run verify` com os gates SQL e de navegador ativados:
1.349 testes, 1.346 aprovados, 3 omitidos, nenhuma falha. Sintaxe, checagem
de segredos e `docker compose config --quiet` passaram. O npm foi invocado
com `--prefix` apontando para este worktree: a descoberta automática no
workspace pai encontra nomes de pacotes duplicados.

### Correção de recuperação — PR #110

No [job Linux 149174283150](https://github.com/OWNERINC/portal_ownerinc/actions/runs/48552887233/job/149174283150),
o dump pré-042 não conhecia a tabela auxiliar da primeira 045. O `pg_restore`
tentava remover `reminders_pkey`, ainda referenciada pela FK dessa tabela.
A 045 não publicada agora só acrescenta `reminders.once_email_preset` e um
`CHECK` na própria tabela. Não há cleanup novo, `CASCADE` novo nem mudança no receiver.

| Gate local (Windows, PostgreSQL/pg_dump/pg_restore 16.10, somente loopback) | Resultado |
| --- | --- |
| `node scripts/test-pages-recovery.mjs` | Passou primeiro com o ensaio original da PR e novamente com o cenário adicional. Dump real pré-045 com mensal e envio único legado, upgrade, inserção de um preset e restore ordinário. Schema completo igual à referência restaurada, ledger com timestamps e linhas idênticos. Re-upgrade acrescentou apenas o snapshot nulo às linhas restauradas. |
| `npm run test:migrations` (`bootstrap` e `upgrade`, bancos vazios separados) | Ambos passaram. `UPDATE once_email_preset` recusado para API e cron (SQLSTATE `42501`); os updates necessários ao fluxo, o replay e o lock concorrente funcionaram. |
| `npm run test:migration-readiness` | Passou em banco vazio separado, sem depender de relações editoriais. |
| `node --test tests/unit/{api-routes,one-time-reminders,pages-recovery}.test.mjs` (ou informe os três arquivos explicitamente) | 39/39 passaram com o ensaio Chromium e SMTP local ativo. Consultas, inclusive de gestor, e respostas das mutações não serializam snapshots privados. |
| `npm run verify` | 1.346 aprovados, 3 omissões descritas acima, zero falhas. |

Para reproduzir os gates nativos, use os passos de `.github/workflows/ci.yml`
em cluster PG16 **novo e autorizado**, `NODE_ENV=test`,
`MIGRATION_TEST_DISPOSABLE=true`, `MIGRATION_TEST_CLUSTER_ID` conferido no cluster,
URLs loopback com porta explícita e senhas efêmeras. O ensaio de recovery exige
o banco vazio `portal_test_pages_recovery`, Bash e `PG_DUMP_PATH` /
`PG_RESTORE_PATH` para os clientes 16. Não use `MIGRATION_TEST_SETUP` nesse
ensaio; para `test:migrations` use `bootstrap` ou `upgrade`. Os testes via
PGlite/Chromium usam as variáveis descritas acima. Não reutilizar bancos reais.

Na primeira execução do bootstrap do patch, uma asserção ainda esperava
`UPDATE` da tabela inteira para o cron. Ela agora verifica os updates de coluna
necessários e nega alteração do preset. Os ensaios completos subsequentes
passaram. Estes resultados são locais: não substituem o novo CI Linux, o
build/scan das imagens ou a decisão de deploy. Nenhuma mensagem externa foi enviada.

**Reversão:** consulte [ordem de rollout e pausa](../../architecture/data-flow.md#modo-de-envio-único-own-249).
O primeiro passo é desativar só a flag de novos modelos. Não reverta o worker
enquanto houver modelos confirmados na fila.
