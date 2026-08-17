#!/bin/sh
# La api es la duena de las migrations: las aplica al arrancar (docs/08 § 6)
set -e
cd /repo/libs/db
pnpm exec prisma migrate deploy
cd /repo
pnpm run db:seed
exec node apps/api/dist/main.js
