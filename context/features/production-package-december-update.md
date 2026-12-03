# Atualização do pacote de produção (dezembro)

Estado: In Progress — fases A, B e C em Review (03/12/2026; 23 testes do pacote e 5 das cópias aprovados, com Docker, cifra e R2 simulados; nada executado em servidor). Fases D e E por especificar. Não autoriza deploy, commit nem alterações na VPS.

Origem: o pacote em `deploy/production/` foi preparado a 15/11/2026 ([integração](production-release-integration.md)) e o staging avançou desde então. As [decisões da fase 0](../decisions/2026-12-03-production-phase-0.md) fixam o destino: entidade C4G, antes do Natal, RPO 24 h, RTO 4 h.

## Levantamento (03/12/2026)

Medido no repositório, entre `fc512b8` (último commit do pacote) e `fdbcd3f`:

- **Migrações.** Nenhuma alteração em `backend/database` desde o pacote. Central 058 e tenant 041 continuam a ser o destino certo; o instalador não muda por este motivo.
- **Recolha de portugal2030.pt.** O modelo `api.env.example` tem `OPPORTUNITY_COMPLEMENT_COLLECTION=disabled`; a decisão é `facts-and-summary`. A Central 057 já concede ao perfil de comandos de produção a leitura de `opportunity_complement_version` e a execução de `opportunity_complement_write`, por isso é só configuração. Não exige worker de recolha.
- **Adesão de entidades.** Existe no staging (`ENTITY_ADMISSION_RUNTIME=central`); o âmbito decidido a 23/11/2026 foi só staging. Com uma única entidade, a produção arranca sem adesão. Sem alteração ao pacote.
- **Retenção do chat.** O job `retention` do pacote é a retenção do histórico de e-mail (`emailTemplates/retentionWorker.js`). A retenção do chat (`src/chatRetention.js`) não tem job, ficheiro de ambiente nem login no pacote, e o instalador de produção não cria nenhum login com o papel `c4g_chat_retention_runtime`.
- **Cópias de segurança.** O pacote não tem cópias. Os scripts de `deploy/staging/backup/` têm fixos a pasta `/srv/c4g-staging`, o contentor do PostgreSQL do staging, o nome da imagem e a pasta `backups/staging/`; copiam as bases `c4g_*` de um só PostgreSQL. A página Cópias de segurança (`PLATFORM_BACKUPS_RUNTIME=r2`) não está no modelo de produção.
- **Infraestrutura.** O pacote declara como pré-requisitos o PostgreSQL, o Keycloak, o proxy e as redes `c4g-production-data` e `c4g-production-identity`, mas o repositório não tem compose nem runbook para os criar. Os equivalentes do staging só existem na VPS. O serviço do frontend (ficheiros estáticos atrás do proxy) também não está descrito.
- **Tema do Keycloak.** O instalador seleciona `loginTheme` e `accountTheme` `c4g` no realm; nenhum documento diz como as pastas `login` e `account` de `dev/keycloak/themes/c4g` chegam ao contentor. No staging a pasta `account` faltou até 03/12/2026.
- **Ensaio.** O ensaio Docker isolado continua por executar.

## Fases

- **A. Configuração decidida e documentação (esta fase).**
- **B. Infraestrutura de produção:** compose e runbook do PostgreSQL (TLS, sem porta publicada), do Keycloak (base própria, tema `login` e `account`, providers e propriedades de ativação), das redes, do proxy e do frontend. Parte dos ficheiros que o staging usa na VPS, lidos sem alterar nada.
- **C. Cópias de segurança de produção:** cópia diária da Central, do tenant e da base do Keycloak para uma pasta própria do R2, teste de restauro, temporizadores e página Cópias de segurança.
- **D. Retenção do chat em produção:** login limitado com o papel de retenção, job e temporizador.
- **E. Ensaio com Docker real:** instalação, restauro medido contra as 4 horas e regresso a uma versão anterior.

## Fase A — critérios de aceitação

- Regressão primeiro: o teste do pacote falha enquanto o modelo tiver a recolha desligada.
- `deploy/production/api.env.example` tem `OPPORTUNITY_COMPLEMENT_COLLECTION=facts-and-summary`, valor aceite pelo serviço de complemento.
- A adesão de entidades não aparece no modelo de produção (`ENTITY_ADMISSION_RUNTIME` ausente), com teste.
- O README do pacote lista o que o pacote não cobre (fases B a D) e o pré-requisito do tema com as duas pastas.
- `node --test test/production-preparation.test.cjs test/production-rehearsal.test.cjs` aprovado.

## Fase B — infraestrutura

Medido na VPS a 03/12/2026 (só leitura, nomes de variáveis sem valores): o staging tem três projetos Compose (`c4g-staging-postgres`, `c4g-staging-keycloak`, `c4g-staging-api`). PostgreSQL 18 com TLS e certificados montados, sem porta publicada, na rede `c4g-staging-data`. Keycloak 26.8.0 com `start`, base própria em PostgreSQL 17, HTTP interno publicado só em `127.0.0.1:8180`, e quatro montagens só de leitura (propriedades de ativação, dois providers, tema). Caddy no anfitrião com `auto_https off`: serve os ficheiros do frontend por release, encaminha `/api` para a API e, no login, só `/realms/<realm>` e `/resources`. O Caddyfile não envia cabeçalhos de segurança e tem um bloco provisório para `app.c4g.ai, login.c4g.ai`.

Contrato:

- `deploy/production/infrastructure/` com um compose para o PostgreSQL e outro para o Keycloak, projetos `c4g-production-postgres` e `c4g-production-keycloak`. Criam as redes `c4g-production-data` e `c4g-production-identity` que o compose da aplicação já espera, com os nomes `c4g-production-postgres` e `c4g-production-keycloak` que os modelos já usam.
- Mesmas versões principais do staging (PostgreSQL 18, Keycloak 26.8.0), imagens por digest, sem etiqueta por omissão. Limites de memória em todos os contentores (propostas por medir no ensaio).
- PostgreSQL sem porta publicada e com TLS obrigatório no arranque. Keycloak publicado só em `127.0.0.1:8190`; a consola de administração não é encaminhada pelo proxy.
- O Keycloak monta só para leitura as propriedades de ativação, os dois providers e o tema com as pastas `login` e `account`.
- Modelo de Caddyfile para `gcni.c4g.ai` e `login.c4g.ai` com `frame-ancestors`, `X-Frame-Options`, `Referrer-Policy` e `X-Content-Type-Options` como cabeçalhos HTTP (fase 2 do plano de transição).
- Nada referencia caminhos, redes, volumes, portas ou contentores do staging. Segredos só em ficheiros privados em `/srv/c4g-production`.
- Runbook com a ordem, as permissões, as verificações e o que fica por provar.

Critérios de aceitação: regressão estrutural primeiro (falha sem os ficheiros); os dois composes validam pelas regras acima; o modelo do proxy não tem o staging nem a consola de administração. Limite: nenhum destes ficheiros foi executado com Docker; a prova é o ensaio da fase E.

Confirmado na VPS a 03/12/2026: portas 8190 e 8600 livres; `POSTGRES_INITDB_ARGS` do staging copiado para o compose. Por confirmar: como o TLS chega ao Caddy com `auto_https off` (Cloudflare).

## Fase E — ensaio

Medido na VPS a 03/12/2026: sem Node no anfitrião; Docker com contexto `default`, builder `docker`, Compose 5.7.1; 12 GiB de memória disponíveis e 179 GB de disco. O executor `deploy/rehearsal/production/run.cjs` precisa de Node, por isso corre dentro de um contentor da própria imagem candidata, com o cliente Docker do anfitrião e o socket montados só nesse contentor de arranque. O executor não muda. A revisão ensaiada é a de `origin/staging-vps`, numa cópia de trabalho separada (`/srv/c4g-rehearsal/src`); o checkout do staging não é atualizado.

## Fase C — cópias de segurança

Decisão do utilizador (03/12/2026): adaptar os scripts do staging para os dois ambientes, em vez de os duplicar.

Contrato:

- `deploy/staging/backup/common.sh`, `backup.sh` e `restore-test.sh` leem o ambiente de variáveis `C4G_BACKUP_*`. Sem nenhuma definida, o comportamento é o do staging de hoje: mesma pasta, mesmo contentor, mesma imagem, mesmo ficheiro de bloqueio, mesmos comandos.
- Variáveis: `C4G_BACKUP_NAME` (nome do bloqueio), `C4G_BACKUP_ROOT` (pasta com `backup/backup.key`, `backup/work` e `r2.env`), `C4G_BACKUP_SOURCES` (lista `contentor:utilizador`), `C4G_BACKUP_IMAGE` (imagem com o cliente R2; em produção, o digest da aplicação) e `C4G_BACKUP_RESTORE_IMAGE`.
- Várias fontes: a produção copia o PostgreSQL da aplicação e a base do Keycloak, que vive noutro contentor. Cada fonte lista as suas bases `c4g_*`; o mesmo nome em duas fontes é recusado (`BACKUP_DATABASE_DUPLICATE`), uma fonte mal escrita também (`BACKUP_SOURCE_INVALID`).
- Uma base sem `audit.event` (a do Keycloak) regista zero eventos no manifesto em vez de falhar.
- Convenção de produção: a base e o utilizador do Keycloak chamam-se `c4g_keycloak`, para caberem na regra de nomes das cópias e para o papel dono ser recriado no teste de restauro.
- Produção: `deploy/production/backup/` com o modelo de configuração, quatro unidades systemd (`EnvironmentFile`) e runbook. Pasta `backups/production/` no R2, definida no `r2.env` próprio (`C4G_BACKUP_PREFIX`).
- Cópia diária e teste de restauro semanal, como no staging. O RPO de 24 horas cumpre-se com a cópia diária.

Critérios de aceitação: regressão primeiro, com `docker`, `openssl` e `flock` simulados — a execução sem variáveis emite os comandos do staging; a execução com a configuração de produção copia as bases das duas fontes, cada uma do seu contentor e utilizador, e nunca refere o staging; duplicados e fontes inválidas são recusados antes de qualquer cópia. Limite: nada disto correu contra PostgreSQL nem R2 reais; a prova real é uma execução manual no staging depois de atualizar o checkout e, para a produção, o ensaio.

Por decidir: a produção usa o bucket de documentos com uma pasta própria (como o staging, e a página Cópias de segurança funciona) ou um bucket e um token só para cópias (mais seguro, porque a API deixa de poder apagar cópias, mas a página deixa de as ver). Preparado para a primeira opção; a segunda é só outro `r2.env`.

## Perguntas em aberto

- Fase C: bucket e credenciais R2 das cópias de produção (próprios, separados dos do staging) e onde fica a base do Keycloak de produção.
- Fase D: a retenção do chat é condição de entrada do teste com a C4G, ou pode entrar depois? Os prazos de retenção vão constar da política de privacidade.

## Fase E — resultados do ensaio na VPS (03/12/2026)

Dois defeitos reais encontrados pela primeira execução com Docker, ambos corrigidos com regressão:

1. O executor passava a imagem candidata ao `FROM` como `sha256:<id>`; o BuildKit lê isso como um repositório do Docker Hub. Passa a usar uma etiqueta local temporária.
2. `tmpfs: [/tmp:size=64m,mode=1777]` é, em YAML, uma lista de dois elementos; o Docker recusa `mode=1777` como caminho. Afetava o ensaio e **todos os serviços da aplicação no compose de produção** (API, bootstrap, migrate, retention, billing-mail): nenhum arrancaria. As entradas passam a ir entre aspas.

3. Com o tmpfs corrigido o instalador correu: **39 verificações aprovadas** contra PostgreSQL 18.6 real (plano sem mutações, instalação completa, repetição, Central 058 e tenant 041, logins limitados e confinados, RLS, perfil editorial/PQ1, projeção de membros). Parou na 40.ª por uma expectativa desatualizada do próprio ensaio: desde a adesão de entidades (`deletionProjection.js`), uma entidade fora dos bindings é recusada com `PROJECTION_DELETION_TENANT_UNKNOWN` em vez de `PROJECTION_DELETION_UNCONFIRMED`. O comportamento é o pretendido e tem teste unitário (`entityAdmissionRuntime.test.js`); o ensaio, que só corre com Docker, não tinha sido atualizado. Corrigida a expectativa. As verificações seguintes ainda não correram.
