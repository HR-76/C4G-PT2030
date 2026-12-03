# Infraestrutura de produção

PostgreSQL, Keycloak e proxy de que o [pacote da aplicação](../README.md) depende. [Contrato](../../../context/features/production-package-december-update.md).

**Limite da prova:** nenhum destes ficheiros foi executado com Docker. A validação feita é estrutural (`node --test test/production-preparation.test.cjs`). O conjunto nunca foi executado num servidor; a primeira execução é o ensaio, não a produção.

Não reutilizar pastas, redes, volumes, contas, certificados nem palavras-passe do ambiente de testes. Todos os segredos ficam em ficheiros privados em `/srv/c4g-production`, com cópia no gestor de palavras-passe do operador ([decisão](../../../context/decisions/2026-12-03-production-phase-0.md)).

## Ordem

1. PostgreSQL (cria a rede `c4g-production-data`).
2. Keycloak (cria a rede `c4g-production-identity`).
3. Realm, clientes e conta do primeiro administrador ([pacote de runtime](../../../context/runbooks/production-runtime-bundle.md)).
4. Instalador e aplicação ([README do pacote](../README.md)).
5. Proxy.

O compose da aplicação declara as duas redes como externas: só arranca depois dos passos 1 e 2.

## Ficheiros privados a preparar

| Caminho | Conteúdo | Permissões |
| --- | --- | --- |
| `/srv/c4g-production/infrastructure.env` | Os três digests de imagem ([modelo](infrastructure.env.example)) | `600`, root |
| `/srv/c4g-production/postgres/postgres.env` | `POSTGRES_PASSWORD` | `600`, root |
| `/srv/c4g-production/postgres/certs/` | `ca.pem`, `server.pem`, `server.key` | pasta `750`; ver abaixo |
| `/srv/c4g-production/keycloak/keycloak-db.env` | `POSTGRES_DB=c4g_keycloak`, `POSTGRES_USER=c4g_keycloak` (nomes exigidos pelas [cópias de segurança](../backup/README.md)), `POSTGRES_PASSWORD` | `600`, root |
| `/srv/c4g-production/keycloak/keycloak.env` | `KC_DB=postgres`, `KC_DB_URL` (anfitrião `keycloak-db`), `KC_DB_USERNAME`, `KC_DB_PASSWORD`, `KC_HOSTNAME=https://login.c4g.ai`, `KC_HTTP_ENABLED=true`, `KC_PROXY_HEADERS=xforwarded`, `KC_BOOTSTRAP_ADMIN_USERNAME`, `KC_BOOTSTRAP_ADMIN_PASSWORD` | `600`, root |
| `/srv/c4g-production/keycloak/c4g-activation.properties` | Realm, cliente, ponte e segredo da ativação | legível pelo UID 1000 |
| `/srv/c4g-production/keycloak/providers/` | `c4g-manual-activation.jar`, `c4g-email-templates.jar`, construídos da release | leitura para todos |
| `/srv/c4g-production/keycloak/themes/c4g/` | Cópia de `dev/keycloak/themes/c4g` da release | leitura para todos |

Os ficheiros de ambiente são lidos em bruto: cada linha é `NOME=valor`, sem aspas, espaços nem comentário a seguir ao valor.

### Certificados do PostgreSQL

A aplicação liga com `sslmode=verify-full` ao nome `c4g-production-postgres`. O certificado do servidor tem de ter esse nome como nome alternativo (SAN) e ser emitido por uma autoridade própria da produção, cujo `ca.pem` a aplicação monta. O PostgreSQL recusa arrancar se o `server.key` for legível por outros: tem de pertencer ao utilizador do servidor dentro do contentor (UID 999 na imagem oficial, a confirmar com o digest escolhido) e ter modo `600`.

### Tema

A pasta do tema tem de conter as duas subpastas, `themes/c4g/login` e `themes/c4g/account`. Sem a segunda, a consola da conta aparece com a marca do Keycloak.

## Arranque

```text
docker compose --env-file /srv/c4g-production/infrastructure.env -f deploy/production/infrastructure/postgres.compose.yaml config --quiet
docker compose --env-file /srv/c4g-production/infrastructure.env -f deploy/production/infrastructure/postgres.compose.yaml up -d
docker compose --env-file /srv/c4g-production/infrastructure.env -f deploy/production/infrastructure/keycloak.compose.yaml config --quiet
docker compose --env-file /srv/c4g-production/infrastructure.env -f deploy/production/infrastructure/keycloak.compose.yaml up -d
```

Nunca correr `config` sem `--quiet`: a saída inclui os valores dos ficheiros de ambiente.

O PostgreSQL arranca vazio. A base Central, a base da entidade e os logins limitados são criados pelo instalador, que precisa do identificador de sistema da instância (`expectedSystemIdentifier`): lê-se com `select system_identifier from pg_control_system()`.

## Verificações

- PostgreSQL saudável e sem porta no anfitrião: `docker ps` mostra `5432/tcp` sem endereço à frente.
- TLS ativo: `show ssl` devolve `on`.
- Keycloak só em loopback: `127.0.0.1:8190`. De fora da máquina, a porta 8190 não responde.
- Tema: `/realms/<realm>/account/` refere `c4g-account.css` e esse ficheiro responde 200.
- Consola de administração: `https://login.c4g.ai/admin/` responde 404.

## Proxy

O [modelo](Caddyfile.example) acrescenta `gcni.c4g.ai` e `login.c4g.ai` ao Caddy do anfitrião. Antes de o aplicar:

- retirar `login.c4g.ai` de qualquer bloco provisório existente, porque um nome só pode estar num bloco;
- copiar o frontend construído da release para `/srv/c4g-production-web/releases/<RELEASE_ID>`;
- validar com `caddy validate --config /etc/caddy/Caddyfile` e recarregar com `systemctl reload caddy`.

A administração do Keycloak faz-se por túnel SSH para `127.0.0.1:8190` ou com o `kcadm` dentro do contentor; nunca pelo domínio público.

Confirmado na VPS a 03/12/2026: as portas 8190 e 8600 estão livres, e o PostgreSQL nasce com a mesma codificação e ordenação do ambiente de testes (`POSTGRES_INITDB_ARGS` no compose).

## Por confirmar antes de aplicar

- Como o TLS chega ao proxy (o Caddy do anfitrião tem `auto_https off`): os dois domínios novos precisam do mesmo tratamento no fornecedor de DNS.
- Limites de memória (4 GiB para o PostgreSQL, 2 GiB para o Keycloak, 512 MiB para a sua base): propostas, por medir no ensaio.
- Cópias de segurança das duas instâncias: preparadas em [backup/](../backup/README.md), por executar.
