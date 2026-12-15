# OWN-244 · Prévia da Trilha do líder (v1.3)

Somente administradores autenticados do Portal podem abrir a prévia. No
Dashboard, escolha **Trilha do líder** no menu principal (abra **Menu** no
celular). Sem fragmento, inicia em **Primeiro acesso**
(0%). O botão **Prévia · dados fictícios** abre o índice dos 22 estados de líder
e 10 de DHO, inclusive os casos de indisponibilidade, alteração de curso, ajuste,
fila vazia e conclusão. Os links compartilháveis dentro do Portal usam
`/admin-preview.html#L02` ou `/admin-preview.html#DHO05`, por exemplo.

## Fronteira de acesso

- `/admin-preview.html` é apenas um shell neutro público sem as telas, textos de
  exemplo ou ilustrações. Por usar Firebase Bearer, a navegação de documento
  não transporta o token; quem abre um fragmento sem acesso vê somente esse
  shell e a negativa, nunca a tela correspondente.
- `GET /api/leadership-preview` entrega HTML/CSS e os recursos próprios da
  Trilha em um único JSON, sem arquivos publicáveis isoladamente.
  `GET /api/leadership-preview/access` revalida sem entregar conteúdo. O
  middleware existente verifica token e revogação, perfil ativo, aceite de
  Ética e depois a rota exige `role === 'admin'` lido do cadastro do Portal.
  Não há privilégio novo ou liberação baseada no cargo. A API nega visitante
  (401) e colaborador (403); caminhos extras não entregam recursos.
- Cache HTTP: `Cache-Control: private, no-store` e `Vary: Authorization`;
  conteúdo sem ETag, sem storage no navegador. O navegador oculta a prévia
  quando a aba fica em segundo plano, descarta no `pagehide` e ao perder a
  identidade, e revalida ao retornar, no foco e periodicamente enquanto visível.
- As telas, estilos, logotipo e paisagem aprovados ficam em
  `api/leadership-preview/`, não em `public/`, `/uploads/` ou um mount estático.
  A Manrope já pública do Portal coincide byte a byte com a referência.
  O ZIP, PDFs/MP4 de design, índice separado e script do protótipo não são
  entregues. Há somente um controlador novo, sem leituras de arquivos,
  integrações ou persistência, e links para áreas vigentes do Portal.
- O envio usa exclusivamente exemplos; a orientação do DHO é fixa, não um
  campo para dados reais. Aprovações, reenvios e progresso são cenários
  demonstrativos navegáveis, não estados da turma nem grants de revisão. Não
  há migrations, mutações, matrículas, uso da Sólides ou mudança no Resend.

## Verificação reproduzível

Base `e489f6dc5bd4dc2b7e5d5776d75cb23c53150690` e [CI/deploy dessa base](https://github.com/OWNERINC/portal_ownerinc/actions/runs/48599992628).
O ZIP autorizado e usado só como insumo de trabalho tem SHA-256
`B56458CDE511B32A81BFB6278E9CAD69B12D03A98DA31E7259624033327B0952`.

- `npm run verify` inclui `tests/unit/leadership-preview.test.mjs`.
  O teste monta o Express e o middleware reais com fixtures de token e SQL,
  incluindo 401/403/200, HEAD, paths alternativos, retirada de papel, rejeição
  de conta desabilitada/Ética pendente, ausência de escrita e de distribuição
  estática.
- `node tests/visual/check-leadership-preview.mjs`: defina
  `PLAYWRIGHT_MODULE_PATH` para `playwright/index.mjs`,
  `LEADERSHIP_REFERENCE_DIR` para o ZIP autorizado extraído **fora** do projeto e
  `LEADERSHIP_VISUAL_OUTPUT` para um diretório novo. Chromium compara geometria
  e estilo das 32 telas, em 1920 × 1080 e 402 × 874, com a referência;
  guarda capturas lado a lado por estado (arquivos separados) e `results.json`.
  Também testa links diretos, navegação, invalidação e cenários de envio,
  ajuste e reenvio sem arquivo. A referência é servida somente pelo loopback
  descartável do teste, nunca no runtime. O cabeçalho CSP vem do arquivo do
  Nginx; o teste não inicia o Nginx, Firebase ou o banco de produção.

**Resultado local — 15/12/2026:** `npm run verify` passou (1.350 aprovados,
5 pulados pelo harness, 0 falhas; Compose validado), `git diff --check` sem
erros. Chromium comparou 64 renderizações (32 por viewport), sem overflow
horizontal nas larguras testadas; 128 capturas pareadas e `results.json` em
`%TEMP%\opencode\own244-visual-6`. As provas de acesso e revogação usam
identidades sintéticas com middleware real. Não são uma homologação produtiva.

Após promoção pelo CoS, verificar revisão servida, headers efetivos e acesso
com uma conta administrativa, uma conta comum e uma janela sem sessão. A
produção não é alvo da validação de fixtures desta entrega.

## Piloto real (fora desta entrega)

O DHO ainda deve aprovar ficha, sequência e links de cursos, regras e fonte de
elegibilidade, turma, revisores, prazo e guarda de certificados. O piloto real
exige autorização e implementação próprias para essa política, armazenamento
privado, histórico, revogação, aprovação concorrente/idempotente e verificação
fim a fim. Administrador da prévia não é revisor do DHO.

## Correção de visibilidade no menu principal

**Causa confirmada:** os HTMLs de `dashboard.html` e `admin.html`, o CSS de
layout e os scripts `router.js` e `auth.js` servidos correspondiam à revisão
`553a40fa449f544326c733ffeeb4ad2a22d943c0` ([deploy](https://github.com/OWNERINC/portal_ownerinc/actions/runs/49629767384)).
O link existia apenas no cabeçalho interno de `admin.html`, não no menu gerado.
Com administrador de teste, ele aparecia tanto na carga direta de Admin como na
SPA após partir do Dashboard. A SPA troca `main`/topbar e preserva a sidebar.
Isso explica a falta do atalho na navegação habitual; não identifica o estado da
conta ou do navegador do operador. JS/CSS estavam sendo servidos com `no-cache`
e o endpoint, sem autenticação, retornava 401 com `private, no-store`.

O menu agora tem uma única entrada **Trilha do líder** no espaço de aprendizado
do grupo Portal, entre Notificações e Pages. Se Academy voltar ao menu, sua
posição é imediatamente acima da Trilha; Academy permaneceu oculto conforme a
decisão vigente. O item é o mesmo na sidebar desktop e na gaveta mobile.
O HTML nasce com `hidden`; apenas a validação bem-sucedida do administrador
em `/api/users/me` (consulta sem cache) o torna visível, nunca o snapshot do navegador. A revalidação
da SPA ou ao retornar à aba volta a ocultá-lo durante a consulta; se a
validação falhar, a sessão terminar ou o papel mudar, ele permanece oculto.
O botão interno duplicado do Admin foi removido. O link abre direto em L02 na
experiência v1.3; a API e as regras do piloto não foram alteradas.

`node tests/visual/check-leadership-navigation.mjs` compara o menu e o Admin
montados antes/depois em 1440 × 900 e 390 × 844. Use
`PLAYWRIGHT_MODULE_PATH` para `playwright/index.mjs`, `LEADERSHIP_NAV_OUTPUT`
para uma pasta nova e `LEADERSHIP_BASELINE_PUBLIC` para `public/` extraído com
`git archive 553a40fa449f544326c733ffeeb4ad2a22d943c0 public` fora do projeto.
O ensaio inicia no Dashboard, abre a prévia pelo atalho renderizado, retorna,
contrasta carga direta e SPA, e verifica cache de papel antigo, retirada do
papel administrativo, colaborador e visitante. O servidor da prévia é real no loopback, com
identidades fictícias; os PNGs e `results.json` são evidências locais.

**Resultado local:** 26 capturas e `results.json` em
`%TEMP%\opencode\own244-nav-final`; 64 comparações da experiência v1.3 em
`%TEMP%\opencode\own244-nav-parity`. `generate-public-shell.mjs --check` e
`npm run verify` passaram (1.351 aprovados, 5 pulados, 0 falhas).

**Roteiro pós-deploy para o CoS:**

1. Confirme o SHA do deploy e a revisão do HTML/JS servido. Em uma aba antiga,
   recarregue o documento do Dashboard uma vez: a SPA não substitui a sidebar
   da revisão anterior em navegação interna.
2. Com admin já autorizado, no desktop e no celular, abra **Trilha do líder**
   pelo Dashboard. Confirme abertura direta em 0%, aviso de dados fictícios e
   retorno pelo menu da prévia. Ao entrar no Admin por navegação interna ou
   por URL, confirme que só há a entrada do menu.
3. Com colaborador comum e visitante, confirme ausência visual do atalho e
   negativa em `/admin-preview.html#DHO05`. Em `/api/leadership-preview`,
   confira 403 com token do colaborador ou 401 sem sessão, e `private, no-store`.
   Não conceda papéis novos nem use os perfis do piloto.
