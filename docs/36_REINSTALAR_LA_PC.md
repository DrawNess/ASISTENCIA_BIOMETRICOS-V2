# 36 · Reinstalar la PC y seguir trabajando (2026-11-19)

El usuario va a cambiar de disco y reinstalar la PC de desarrollo, y quiere seguir con la misma
conversación de Claude Code. Esta guía dice qué se guarda, cómo se vuelve a armar todo y dónde quedó
el trabajo. Producción (el VPS) no cambia: sigue igual mientras tanto.

> Aquí no hay ninguna clave. Las claves están en archivos que **no** van a GitHub (`.env`, `.env.erp`,
> `key.properties`, `secretos/`, `~/.ssh`, `~/Documents/APP-ASISTENCIA/cuentas`) y se copian a mano a
> un disco externo.

## 1. Antes de formatear

1. **GitHub.** El código de la app está subido a `origin` (DrawNess/ASISTENCIA_BIOMETRICOS-V2) y al
   repositorio de respaldo (DrawNess/Biemetrico-V2-RESPALDO), en `master`. Lo del ERP lo suben las
   sesiones ERP y ERP-INTERFAZ.
2. **Copias de las bases de prueba.** Están en
   `~/Documents/APP-ASISTENCIA/respaldos-dev/`:
   - `8081-antes-de-reinstalar-20261119-1754.dump`: 34.275 marcas y 44 cuentas;
   - `8083-antes-de-reinstalar-20261119-1754.dump`: 35.872 marcas y 47 cuentas.
   Las del ERP de pruebas las hace la sesión ERP.
3. **El zip.** Todo lo que no está en GitHub y no se puede rehacer está en
   `~/Downloads/respaldo-asistencia-2026-11-19.zip`, unos 1,7 GB. Lo arma
   `~/Documents/APP-ASISTENCIA/reinstalar/hacer-zip.sh`. En su raíz van:
   - `LEEME-PRIMERO.md`: qué tiene y qué no;
   - `INSTRUCCIONES-PARA-EL-AGENTE.md`: para que un Claude Code en la PC nueva lo restaure solo;
   - `restaurar.sh`;
   - esta guía.

   **Al final**, con las sesiones de Claude cerradas, se corre `actualizar-zip.sh` (en la misma carpeta)
   para que entre la conversación completa. El zip se lleva a la PC nueva, a un disco externo o a un
   pendrive. Tiene claves: no se comparte.

   Otra forma, si hay un disco externo con espacio, es copiar todo sin zip:

   ```bash
   bash ~/Documents/APP-ASISTENCIA/reinstalar/copiar-a-disco.sh /ruta/del/disco/respaldo-pc
   ```

   Copia, sin borrar nada:
   - `~/.claude` y `~/.claude.json`: las conversaciones (esta y las de ERP, ERP-INTERFAZ y las
     demás), la memoria y la configuración de Claude Code;
   - `~/.ssh`: las llaves del VPS y de GitHub;
   - `~/Documents/APP-ASISTENCIA`: videos, respaldos de bases, cuentas, pgAdmin, la llave de
     integración, la firma del APK y los scripts;
   - `~/Projects` entero, con sus archivos ignorados y sin `node_modules` ni compilados;
   - `~/dev-tools`: la llave de firma `keys/gemmatex-asistencia.jks`, Flutter, JDK 17 y el SDK de
     Android.
4. **Revisar el disco externo** antes de formatear. Al final, el script nombra tres archivos que
   tienen que estar: la conversación, el `.env` y la llave de firma.

## 2. Después de reinstalar

1. **Mismo usuario (`drawness`) y mismas rutas.** Claude Code guarda cada conversación según la
   carpeta del proyecto: `/home/drawness/Projects/Asistencia/ASISTENCIA_BIOMETRICOS-V2`.
2. **Instalar las herramientas:**
   - git, Docker y Docker Compose;
   - Node (aquí estaba la 26.13) y pnpm 11 (con `corepack enable`);
   - Chromium, ffmpeg, poppler (`pdftoppm`), python3, rsync, unzip y zstd;
   - Claude Code.
3. **Devolver lo copiado** a su lugar. Con el zip: `bash restaurar.sh <zip>` (lo saca de la raíz del
   zip), o le pides a Claude Code «Lee ~/INSTRUCCIONES-PARA-EL-AGENTE.md y hazlo». A mano: `~/.claude`, `~/.claude.json`, `~/.ssh`,
   `~/Documents/APP-ASISTENCIA`, `~/Projects` y `~/dev-tools`. Después:

   ```bash
   chmod 700 ~/.ssh && chmod 600 ~/.ssh/*
   ```

4. **Proyecto:**

   ```bash
   cd ~/Projects/Asistencia/ASISTENCIA_BIOMETRICOS-V2
   git fetch origin && git status          # debe estar al día con origin/master
   pnpm install
   pnpm --filter @asistencia/db exec prisma generate && pnpm --filter @asistencia/db build
   pnpm --filter @asistencia/domain build && pnpm --filter @asistencia/domain test
   ```

   Si se clona de nuevo en vez de copiar, hay que traer del disco los archivos ignorados: `.env`,
   `.env.erp`, `apps/movil-v2/android/key.properties`,
   `apps/movil-v2/android/app/google-services.json` y `../secretos/`. El remoto de respaldo se
   vuelve a agregar con
   `git remote add respaldo git@github.com:DrawNess/Biemetrico-V2-RESPALDO.git`.
5. **8081** (sin ERP). Primero la base, después la copia y al final el resto:

   ```bash
   R=~/Projects/Asistencia/ASISTENCIA_BIOMETRICOS-V2
   A="docker compose -f $R/docker/compose.yml --env-file $R/.env"
   $A up -d db
   docker exec -i asistencia-v2-db-1 pg_restore -U asistencia -d asistencia --clean --if-exists --no-owner \
     < ~/Documents/APP-ASISTENCIA/respaldos-dev/8081-antes-de-reinstalar-20261119-1754.dump
   $A up -d --build
   ```

6. **8083** (con el ERP de pruebas). **Primero tiene que estar arriba el ERP de pruebas**, que lo
   arma la sesión ERP (red `erpnext_frappe_network`, `frontend-gemmatex-dev:8080`). Después, lo
   mismo que en 8081: la base sola, la copia y recién ahí la API.

   ```bash
   B="docker compose -p asistencia-erp -f $R/docker/compose.yml -f $R/docker/compose.erp.yml --env-file $R/.env.erp"
   $B up -d db
   docker exec -i asistencia-erp-db-1 pg_restore -U asistencia -d asistencia --clean --if-exists --no-owner \
     < ~/Documents/APP-ASISTENCIA/respaldos-dev/8083-antes-de-reinstalar-20261119-1754.dump
   $B up -d --build
   ```

   Que la API no arranque antes de restaurar la base. Con la integración prendida, la API vería
   una base vacía frente al ERP de pruebas y podría mandarle cosas.
7. **Comprobar:**
   - entrar a 8081 y a 8083;
   - en 8083, Integraciones sin errores y «Traer ahora» con los ajustes del ERP;
   - `ssh gemmatex@2.25.217.127` entra con la llave restaurada, solo para mirar.

## 3. Seguir la misma conversación

- Esta conversación es la sesión `d7305fdf-5971-431d-a84a-c1d0123122d6`. Se retoma así:

  ```bash
  cd ~/Projects/Asistencia/ASISTENCIA_BIOMETRICOS-V2
  claude --resume d7305fdf-5971-431d-a84a-c1d0123122d6
  ```

  Con `claude --resume` sin número se elige de la lista.
- La memoria de Claude Code vuelve con `~/.claude`:
  `projects/-home-drawness-Projects-Asistencia-ASISTENCIA-BIOMETRICOS-V2/memory/`.
- Hay que volver a abrir también las sesiones del ERP, desde `~/Projects/JEFE/erp-gemmatex`. Solo
  así funcionan otra vez los mensajes entre sesiones:
  - ERP: `claude --resume a1f74a50-4248-4ba3-8c84-15e7f71b5a68`;
  - ERP-INTERFAZ: `claude --resume 34eef0a4-9517-4e4b-8c2f-986767bf3f69`.
- El ERP de pruebas se rearma con sus zips: `~/Downloads/respaldo-erp-2026-11-19.zip`, que trae
  `INSTRUCCIONES-PARA-EL-AGENTE-ERP.md` en la raíz, y `respaldo-erp-2026-11-19-imagenes-docker.tar.zst`
  (no es un zip: se carga con `zstd -dc <archivo> | docker load`).
  Va antes que 8083.

## 4. Dónde quedó el trabajo (19/11/2026)

**En producción:**
- La app está en `e8f0b30`, desplegada el 18/11. Al correr `deploy.sh` entran:
  - `da65545`: releer los ajustes del ERP cuando la app aprende un campo nuevo;
  - `6949a78`: tildes en el aviso de la anticipación;
  - `b7bebe3`: vacaciones solo por días completos (ADR-127);
  - el medio día de cumpleaños (ADR-128): `89c6537`, `35ff7d9`, `d761c48`, `b99033f` y su
    documentación.
- La regla de vacaciones está con anticipación 0. RR.HH. pone 7 días corridos en Vacaciones →
  Reglas, o lo toma del ERP cuando se prenda la lectura de los ajustes.
- Falta «Reintentar» en Integraciones: el ERP ya tiene el género de HR-EMP-00047, 00025 y 00009.
- El permiso 56 (sin goce del 28/10, octubre ya cerrado) lo resuelve RR.HH. con contabilidad.

**ERP** (sesiones ERP y ERP-INTERFAZ):
- Vacaciones por días completos: `33205fd` y `07f6c40`, en GitHub y sin desplegar.
- Cumpleaños: `ed259b1` (la nota del catálogo), `54f2f91` (el respaldo de HRMS) y la cita del
  DS 4708 Art. 2 I c. Se suben con el sí del usuario.
- El despliegue a producción va con la autorización del usuario: primero el ERP, después la app.

**Celular:** falta una versión nueva del APK con:
- el medio día de cumpleaños;
- vacaciones solo por días completos;
- la excepción urgente.

**Pendientes más grandes:**
- La realineación en producción: lista en seco con la cuenta del usuario y después aplicar (ADR-121).
- Avisar a RR.HH. de las alertas de omisiones (ADR-125) antes de que las vea.
- La etapa 2: el organigrama y la cadena de mando desde el ERP.

**Datos de prueba que quedan:**
- En 8083: el medio día de Guisela (permiso 211, HR-LAP-2026-00160 en el ERP de pruebas) y las
  solicitudes canceladas de Jesica.
- En 8081: Guisela con los términos aceptados.
