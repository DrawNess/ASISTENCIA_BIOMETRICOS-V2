# Entorno de desarrollo V2

> **Docker desde el día 1** (decisión del usuario): el proyecto se clona y
> corre igual en la PC de casa y en la PC del trabajo con un solo comando.
> Señal real de los biométricos vía mirror; simulador para no depender de
> los equipos.

---

## 1. Los dos modos de trabajar

### Modo A — Todo en Docker (PC del trabajo, o cualquier máquina limpia)

Requisito único: Docker + Docker Compose. No hace falta instalar Node.

```bash
git clone <repo> && cd ASISTENCIA_BIOMETRICO-V2
cp .env.example .env          # ajustar SEED_ADMIN_PASSWORD
docker compose up -d --build
```

Levanta: **db** (Postgres 16) → **api** (migrations + seed al arrancar) →
**receptor** (:8000, accesible desde la LAN para un biométrico real) →
**web** (Caddy en `http://localhost:8081` sirviendo Angular + proxy same-origin
a `/api` y `/iclock`).

Login de seed: `admin@gemmatex.com.bo` / la clave de `SEED_ADMIN_PASSWORD`.
Los cambios de código requieren `docker compose up -d --build` de nuevo (este
modo es para PROBAR; el desarrollo diario es el Modo B).

### Modo B — Híbrido (dev diario, con hot-reload)

Postgres en Docker, apps locales con pnpm:

```bash
docker compose up -d db
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev        # api + receptor + web en paralelo con watch (web: :4200)
```

`.env.example` versionado; `.env` gitignoreado:

```env
DATABASE_URL=postgresql://asistencia:dev@localhost:5432/asistencia
TZ_DEFAULT=America/La_Paz
SESSION_TTL_HOURS=72
COOKIE_SECURE=false          # true en prod
MIRROR_URL=                  # vacío en dev; en el NAS apunta al túnel dev
LOG_FORMAT=pretty            # json en prod
SEED_ADMIN_EMAIL=admin@gemmatex.com.bo
SEED_ADMIN_PASSWORD=cambiar-ya
```

## 2. Datos reales sin tocar producción (mirror)

Igual que V1 Forma B (la recomendada en `ENTORNO_DEV_Y_ARQUITECTURA.md`):

```
Biométricos ──► dms.gemmatex.store ──► NAS V1 (prod, intacto)
                                          └─(MIRROR_URL)─► dms-dev.gemmatex.store ──► tu PC (V2)
```

1. Túnel dev de Cloudflare en tu PC → `dms-dev.gemmatex.store` →
   `localhost:8000` (ya documentado en V1).
2. `MIRROR_URL=https://dms-dev.gemmatex.store` en el receptor del NAS.
3. El receptor V2 recibe cada push real en vivo. Prod ni se entera.

El receptor V2 también implementa `MIRROR_URL` saliente (best-effort, no
bloqueante) — servirá para staging y para el corte V1→V2.

## 3. Simulador de biométrico (desarrollar sin equipos)

`tools/fake-device` — cliente TS que habla ADMS real:

```bash
pnpm fake-device --sn FAKE001 --server http://localhost:8000 \
    --empleados 10 --marcar-ahora        # empuja marcas del día
pnpm fake-device --sn FAKE001 --dump-historico 5000
    # responde a DATA QUERY ATTLOG con paquetes de 128 (PackCnt/PackIdx/CmdId)
pnpm fake-device --sn FAKE001 --turno-nocturno   # marcas 22:00→06:00 (fase 3)
```

Simula: handshake, `getrequest` cada 10s, push realtime, dumps por chunks,
ACKs en `devicecmd`, OPERLOG con USERINFO. Es la pieza que V1 nunca tuvo y la
razón por la que tocar el receptor daba miedo. Los tests e2e lo usan
programáticamente; a mano sirve para demos (incluida la PC del trabajo, sin
biométrico a la vista).

## 4. Calidad

```bash
pnpm check        # lint (eslint) + format + typecheck + vitest unit
pnpm test:int     # Testcontainers levanta PG efímero y corre integración
pnpm test:motor   # solo libs/domain (rápido, sin DB) + fixture regresión V1
pnpm test:e2e     # api + receptor + fake-device contra compose
```

- El motor (`libs/domain/motor`) y los parsers (`libs/domain/adms`): 100% de
  cobertura — son funciones puras, no hay excusa.
- Regla de imports (lint): `libs/domain` no puede importar Nest/Prisma/Angular.
- Pre-commit opcional con `pnpm check`.

## 4b. CLI de emergencia (recuperar acceso)

Si se pierde la clave de admin o hay que crear uno desde cero, se corre dentro
del container de la api (no expone nada a la red):

```bash
# reset con clave conocida
docker exec asistencia-v2-api-1 node apps/api/dist/cli.js reset-password admin@gemmatex.com.bo nueva-clave

# reset generando una clave aleatoria (la imprime)
docker exec asistencia-v2-api-1 node apps/api/dist/cli.js reset-password admin@gemmatex.com.bo

# crear un admin nuevo
docker exec asistencia-v2-api-1 node apps/api/dist/cli.js crear-admin otro@gemmatex.com.bo su-clave "Nombre"

# ver quien es admin
docker exec asistencia-v2-api-1 node apps/api/dist/cli.js listar-admins
```

En dev local (Modo B): `DATABASE_URL=... node apps/api/dist/cli.js <comando>`.
Todo reset cierra las sesiones del usuario afectado (fuerza re-login).
En la web, un admin también puede crear usuarios y restablecer contraseñas
desde **Configuración → Usuarios**, y cualquier usuario cambia la suya con el
ícono de llave del encabezado.

## 5. Flujo git y deploy

- `master` = desplegable siempre; ramas cortas por feature; merge con
  `pnpm check` verde.
- Deploy (desde F1): imágenes Docker (`api`, `receptor`, `web`) → VPS con
  `docker compose --profile prod up -d`. El detalle (registry vs build en el
  VPS, y si se usa el post-receive tipo V1) se cierra al montar el VPS.
- Las migrations corren automáticas al arrancar `api` (Prisma Migrate deploy),
  nunca a mano en prod.
