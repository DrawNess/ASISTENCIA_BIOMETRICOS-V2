/**
 * CLI de emergencia. Se corre dentro del container de la api:
 *   docker exec asistencia-v2-api-1 node apps/api/dist/cli.js <comando>
 *
 * Comandos:
 *   reset-password <email> [password]   Fija contrasena (o genera una y la imprime)
 *   crear-admin <email> <password> [nombre]
 *   listar-admins
 *
 * No necesita levantar Nest: usa Prisma + argon2 directo.
 */
import { randomBytes } from 'node:crypto';
import { hash as argonHash } from '@node-rs/argon2';
import { getPrisma } from '@asistencia/db';

function passwordAleatoria(): string {
  // legible: base64url sin caracteres confusos, 16 chars
  return randomBytes(12).toString('base64url').replace(/[-_]/g, '').slice(0, 16);
}

async function main(): Promise<void> {
  const [comando, ...args] = process.argv.slice(2);
  const db = getPrisma();

  switch (comando) {
    case 'reset-password': {
      const email = (args[0] ?? '').toLowerCase();
      if (!email) throw new Error('Uso: reset-password <email> [password]');
      const password = args[1] ?? passwordAleatoria();
      const usuario = await db.usuario.findFirst({ where: { email } });
      if (!usuario) throw new Error(`No existe un usuario con email ${email}`);
      await db.usuario.update({
        where: { id: usuario.id },
        data: { passwordHash: await argonHash(password) },
      });
      await db.sesion.deleteMany({ where: { usuarioId: usuario.id } });
      console.log(`Contrasena actualizada para ${email}`);
      if (!args[1]) console.log(`Nueva contrasena: ${password}`);
      break;
    }

    case 'crear-admin': {
      const email = (args[0] ?? '').toLowerCase();
      const password = args[1];
      if (!email || !password) throw new Error('Uso: crear-admin <email> <password> [nombre]');
      const empresa = await db.empresa.findFirst({ orderBy: { id: 'asc' } });
      if (!empresa) throw new Error('No hay empresa seed en la base');
      const existente = await db.usuario.findFirst({ where: { empresaId: empresa.id, email } });
      if (existente) throw new Error(`Ya existe ${email}`);
      await db.usuario.create({
        data: {
          empresaId: empresa.id,
          email,
          passwordHash: await argonHash(password),
          rol: 'admin',
          nombreCompleto: args[2] ?? 'Administrador',
        },
      });
      console.log(`Admin creado: ${email}`);
      break;
    }

    case 'listar-admins': {
      const admins = await db.usuario.findMany({
        where: { rol: 'admin' },
        select: { email: true, activo: true, ultimoLogin: true },
        orderBy: { email: 'asc' },
      });
      for (const a of admins) {
        console.log(`${a.activo ? '[activo]  ' : '[inactivo]'} ${a.email}`);
      }
      if (admins.length === 0) console.log('No hay administradores.');
      break;
    }

    default:
      console.log('Comandos: reset-password | crear-admin | listar-admins');
      process.exitCode = 1;
  }

  await db.$disconnect();
}

void main().catch((e) => {
  console.error(`Error: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
