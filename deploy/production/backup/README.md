# Cópias de segurança de produção

[Contrato](../../../context/features/production-package-december-update.md) (fase C). Perda máxima decidida: 24 horas; recuperação: 4 horas ([decisão](../../../context/decisions/2026-12-03-production-phase-0.md)).

Os scripts são os mesmos do ambiente de testes (`deploy/staging/backup/common.sh`, `backup.sh` e `restore-test.sh` da release instalada), configurados por variáveis `C4G_BACKUP_*`. O que faz cada um e como ler os resultados está no [runbook das cópias](../../../context/runbooks/staging-backups.md).

**Limite da prova:** os scripts foram exercitados com Docker, cifra e R2 simulados (`node --test test/backup-scripts.test.cjs`). Com a configuração de produção nunca correram contra um PostgreSQL nem um R2 reais.

## O que é copiado

Todas as bases `c4g_*` de duas instâncias: o PostgreSQL da aplicação (Central e entidade) e a base do Keycloak, que tem de se chamar `c4g_keycloak`, com utilizador `c4g_keycloak`. Cada cópia é cifrada no servidor antes de sair e fica em `backups/production/` no R2.

## Preparar (uma vez)

1. Pasta `/srv/c4g-production/backup/` (`700`, root), com:
   - `backup.key`: chave de cifra nova, só da produção (`openssl rand -base64 48`, modo `600`). **Guardar uma cópia no gestor de palavras-passe antes da primeira cópia.** Sem ela nenhuma cópia se restaura.
   - `backup.conf`: a partir do [modelo](backup.conf.example), com o digest da imagem da aplicação.
   - `bin/`: `common.sh`, `backup.sh` e `restore-test.sh` copiados da release instalada.
2. `/srv/c4g-production/r2.env` (`600`, root), em linhas `NOME=valor`: `C4G_R2_ENDPOINT`, `C4G_R2_DOCUMENTS_BUCKET`, `C4G_R2_ACCESS_KEY_ID`, `C4G_R2_SECRET_ACCESS_KEY` e `C4G_BACKUP_PREFIX=backups/production/`. Sem esta última linha as cópias iam para a pasta do outro ambiente.
3. Copiar as quatro unidades desta pasta para `/etc/systemd/system/`, `systemctl daemon-reload`, e ativar os dois temporizadores com `systemctl enable --now`.

## Primeira execução e verificação

```text
systemctl start c4g-production-backup.service
journalctl -u c4g-production-backup.service -n 40 --no-pager
systemctl start c4g-production-restore-test.service
journalctl -u c4g-production-restore-test.service -n 40 --no-pager
```

A cópia termina com o estado de cada base; o teste de restauro termina com `restore-test-ok`. Medir o tempo do teste de restauro: é a base para comparar com as 4 horas.

A página Administração C4G → Cópias de segurança mostra estas cópias quando a API tem `PLATFORM_BACKUPS_RUNTIME=r2` e `C4G_BACKUP_PREFIX=backups/production/`, e usa o mesmo bucket.

## Horário

Cópia diária às 01:30 UTC; teste de restauro ao domingo às 04:30 UTC. Retenção: 14 diárias e 8 semanais.

## Por decidir

Bucket de documentos com pasta própria (preparado; a página funciona) ou bucket e token só para cópias (a API deixa de poder apagar cópias, mas a página deixa de as ver).
