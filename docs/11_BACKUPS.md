# Backups de la base

> La base `asistencia` guarda TODO: marcaciones, permisos, agenda, anuncios
> con sus fotos. Un solo dump se lleva el sistema completo.

## Como funciona

`tools/backup/backup-db.sh` hace un `pg_dump -Fc` (formato custom comprimido)
de la base `asistencia` a `backups/asistencia_FECHA_HORA.dump`, verifica que el
dump sea legible (`pg_restore -l`) y borra los que tengan mas de 14 dias.

El mismo script sirve en los dos entornos:

- **Dev (Postgres en Docker)**: si el contenedor `asistencia-v2-db-1` esta
  corriendo, corre `pg_dump` adentro del contenedor.
- **VPS (Postgres bare-metal)**: sin contenedor, usa el `pg_dump` del sistema
  contra `DATABASE_URL` del `.env`.

Config opcional por variables de entorno (o `.env`):

| Variable            | Default               |                                  |
| ------------------- | --------------------- | -------------------------------- |
| `BACKUP_DIR`        | `./backups`           | a donde van los dumps            |
| `RETENCION_DIAS`    | `14`                  | cuantos dias se conservan        |
| `BACKUP_CONTENEDOR` | `asistencia-v2-db-1`  | nombre del contenedor de la base |

## Programarlo (VPS)

Una sola vez, en el VPS:

```bash
bash tools/backup/instalar-cron.sh
```

Agrega al crontab del usuario un backup diario a las **02:30** con log en
`backups/backup.log`. Es idempotente: correrlo de nuevo no duplica la entrada.

Probarlo a mano cuando quieras:

```bash
bash tools/backup/backup-db.sh
tail backups/backup.log
```

## Restaurar

```bash
# a una base nueva (recomendado para revisar antes de pisar nada)
psql -U asistencia -d postgres -c "CREATE DATABASE asistencia_restaurada"
pg_restore -U asistencia -d asistencia_restaurada --no-owner backups/asistencia_XXXX.dump

# pisar la base actual (solo en recuperacion real; parar la api antes)
pg_restore -U asistencia -d asistencia --clean --if-exists --no-owner backups/asistencia_XXXX.dump
```

En dev, anteponiendo `docker exec -i asistencia-v2-db-1` y pasando el dump por
stdin:

```bash
docker exec -i asistencia-v2-db-1 pg_restore -U asistencia -d asistencia_restaurada --no-owner < backups/asistencia_XXXX.dump
```

La restauracion se probo punta a punta (2026-08-23): dump de dev restaurado a
una base temporal con conteos identicos en todas las tablas (26k marcaciones,
fotos de anuncios incluidas).

## Pendiente (anotado)

- Copia fuera del VPS (rsync al NAS o a un bucket): hoy los dumps viven en el
  mismo disco que la base. Es el siguiente paso natural.
