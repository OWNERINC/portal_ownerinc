# Portal Ownerinc

Portal interno da Ownerinc para perfis, base de conhecimento, Academy (catálogo e
jornada de aprendizagem interna) e notificações. O catálogo de benefícios permanece
disponível como rota futura, fora da navegação inicial.

## Arquitetura

- `public/`: aplicação web estática e integração com Firebase Auth.
- A navegação entre áreas mantém o shell no mesmo documento, com montagem e
  descarte explícitos por página; links diretos e histórico continuam usando as
  URLs `.html`; Pages também aceita `/conteudos/<alias>` com o mesmo shell e API
  autenticada. Contrato em [Arquitetura](docs/architecture/overview.md#navegação-persistente-do-frontend).
- `public/autocard.html`: página canônica do AutoCard dentro do shell do Portal;
  `/autocard/` permanece como redirect compatível para bookmarks antigos.
- `public/cards-pos.html` e `public/cards-pos/`: página e módulo isolado dos
  Cards Pós, separado do AutoCard.
- `public/`: páginas estáticas das áreas mantidas pelo Portal; a antiga URL
  `/announcements.html` não é mais uma página do produto e responde 404
  controlado.
- `public/pages.html` e `public/page-editor.html`: módulo independente de páginas
  por modelo/blocos, com comunicado, composição em uma/duas colunas, presets,
  texto rico, destaque, botão, separador e mídias privadas (imagem, GIF, MP3 e MP4).
  Inclui um modelo Owner News sintético, não oficial, com cinco seções. Rascunho
  e publicação por cargo permanecem separados; edição/publicação exigem capacidades
   administrativas. Desenvolver o módulo não concede acesso ou publica conteúdo real.
   O Editor V2 usa workspace dedicado, estrutura de seções e propriedades contextuais;
    no celular, as propriedades ficam em painel inferior. Salvar continua explícito.
   A correção de referência acrescenta o formato v3, Guia interno, padrões de página,
   galeria/FAQ/YouTube por consentimento, histórico global, categoria e alias interno.
   Novas revisões v3 exigem `PAGES_V3_WRITES_ENABLED=true` (padrão desligado).
   Concluir edição apenas fecha o painel. Evidência local, limitações e gates de
   rollout estão na [matriz de referência](docs/reviews/2026-11-11-pages-reference-fidelity.md);
   esse registro não representa deploy nem aceite final das seis pranchas.
- O runtime atual não inclui CMS, Owner News histórico, editor editorial legado, enquetes ou
  Payload CMS. Migrations, tabelas, uploads e documentos editoriais antigos
  permanecem preservados como histórico sem consumidores executáveis. O novo
  módulo de páginas não reativa esses contratos. Seu piloto sintético é apenas
  uma receita dos mesmos blocos genéricos, sem importar edições históricas.
- `api/`: API Express, autorização e persistência PostgreSQL.
- A [prévia da Trilha do líder](docs/reviews/2026-12-15-leadership-admin-preview.md)
  entrega os recursos apenas a administradores autenticados. Os botões abrem
  os quatro cursos da Escola de Pessoas Sólides;
  progresso e certificados da prévia continuam fictícios. Não ativa o piloto
  nem altera matrículas.
- `cron/`: processamento diário de notificações mensais e, quando habilitado, fila de envios únicos a cada minuto.
- `firebase-emulator/`: imagem do Auth Emulator usada apenas no perfil local.
- `nginx/`: publicação do frontend e proxy de `/api` e `/uploads`.
- `docs/`: decisões de produto, arquitetura e operação.
- `scripts/`: verificações locais reproduzíveis.
- `tests/`: checks automatizados sem serviços externos.

O Portal e o Ownerinc Brain são produtos e repositórios separados.
`ownerinc-novo-agente/` também não faz parte deste projeto.

## Desenvolvimento local

1. Copie os valores necessários de `.env.example` para `.env`.
2. Execute `docker compose --profile local up -d --build`.
3. Crie o primeiro administrador conforme o guia de desenvolvimento local.
4. Acesse `http://localhost:8080`.
5. Encerre com `docker compose --profile local down`.

Consulte [`docs/operations/local-development.md`](docs/operations/local-development.md)
para executar serviços individualmente.

## Verificação

Execute:

```sh
npm run verify
```

O comando valida sintaxe JavaScript, testes, scripts shell, configuração do
Compose quando Docker estiver disponível e possíveis segredos versionados.

## Contratos de UI e prevenção de quebras

Os scripts das páginas podem atender seções com estruturas diferentes. Um
helper compartilhado não deve assumir que todo container opcional existe no
HTML.

- Antes de chamar `clear`, `replaceChildren`, `focus`, `hidden` ou alterar
  atributos de um elemento encontrado por ID, valide se o elemento existe.
- Se uma tabela não possui paginação, o loader deve limpar o container de
  paginação somente quando ele estiver presente; não crie IDs derivados sem
  adicionar o elemento correspondente à página.
- Estados de carregamento, vazio e erro devem funcionar mesmo quando uma
  seção opcional foi omitida. A ausência de uma seção não pode interromper a
  montagem das demais abas ou cards.
- Toda correção desse tipo deve incluir uma invariante ou teste de regressão
  que cubra a página sem o elemento opcional.
- Antes de commit, execute `npm run verify` e confirme também `git diff --check`.

## Documentação

- [Manual de administradores e operadores — Markdown](docs/operations/manual-operadores.md)
  · [PDF com sumário clicável](docs/operations/manual-operadores.pdf)
  (edição 18/11/2026, release candidata `feat/portal-welcome`; não atesta deploy).
  Para regenerar localmente, instale PyMuPDF e fonttools e execute
  `python scripts/build-operator-manual.py --inspection-dir <diretorio-novo>`.
  O gerador confere texto, limites e navegação e salva PNGs para inspeção visual.
- [Brief do produto](docs/product/brief.md)
- [Escopo](docs/product/scope.md)
- [Inventário da implementação funcional](docs/product/feature-inventory.md)
- [Deck executivo da implementação](docs/decks/portal-ownerinc-implementacao.html)
- [Roadmap](docs/product/roadmap.md)
- [Roadmap da integração Sólides](docs/product/solides-roadmap.md)
- [Privacidade e retenção](docs/product/privacy-retention.md)
- [Aceite obrigatório do Código de Ética](docs/product/ethics-acceptance.md)
- [Arquitetura](docs/architecture/overview.md)
- [Auditoria da plataforma](docs/reviews/2026-07-20-platform-audit.md)
- [Auditoria de UI/UX](docs/design/2026-07-20-ui-ux-audit.md)
- [Redesign Conecta V3.5 e evidências](docs/reviews/2026-11-08-conecta-redesign.md)
- [Prévia visual local do Conecta](tests/visual/README.md)
- [Relatório de implementação](docs/reports/2026-07-20-roadmap-implementation.md)
- [Fluxo de dados](docs/architecture/data-flow.md)
- [Histórico da importação privada da Owner News](docs/operations/owner-news-import.md)
  (fluxo removido do runtime; mantido apenas como registro)
- [Arquitetura do Portal sem editorial](docs/architecture/portal-without-editorial.md)
- [Páginas do Conecta: contratos e verificação local](docs/architecture/pages.md)
- [Deploy](docs/operations/deployment.md)
- [Checklist de release V1](docs/operations/v1-release-checklist.md)
- [Status final da V1](docs/operations/2026-08-12-v1-final-status.md)
- [Handoff](docs/session/README.md)
- [Manual editorial da Academy](docs/operations/academy-content.md)
- [Matriz de aceite da Academy](docs/reviews/2026-09-30-academy-acceptance.md)
