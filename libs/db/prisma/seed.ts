/**
 * Seed inicial: empresa Gemmatex + sucursales OF/LLJ + areas + turno Oficina
 * (equivalente al horario V1) + horario semanal default + tolerancias +
 * feriados fijos de Bolivia + admin desde env.
 * Idempotente: se puede correr N veces.
 */
import { PrismaClient, AmbitoTolerancia, RolUsuario } from '../generated/client';
import { hash } from '@node-rs/argon2';

const prisma = new PrismaClient();

// Paleta chart Gemmatex (docs/05 § 1)
const CHART = {
  azul: '#004ab1',
  celeste: '#29a8e0',
  verdeAgua: '#21b0a0',
  amarillo: '#f5c33b',
  naranja: '#f28c38',
  verde: '#6abf69',
  violeta: '#8b7fd4',
};

async function main() {
  const empresa = await prisma.empresa.upsert({
    where: { slug: 'gemmatex' },
    update: {},
    create: {
      nombre: 'Gemmatex',
      slug: 'gemmatex',
      timezone: 'America/La_Paz',
    },
  });

  // Turno "Oficina" — equivalente al horario global V1 (08:40/13:00/14:00/18:30)
  let turnoOficina = await prisma.turno.findFirst({
    where: { empresaId: empresa.id, nombre: 'Oficina' },
  });
  if (!turnoOficina) {
    turnoOficina = await prisma.turno.create({
      data: {
        empresaId: empresa.id,
        nombre: 'Oficina',
        bloques: {
          create: [
            { orden: 1, horaInicio: '08:40', horaFin: '13:00' },
            { orden: 2, horaInicio: '14:00', horaFin: '18:30' },
          ],
        },
      },
    });
  }

  // Horario semanal default: lunes a viernes turno Oficina
  let horarioGeneral = await prisma.horarioSemanal.findFirst({
    where: { empresaId: empresa.id, esDefault: true },
  });
  if (!horarioGeneral) {
    horarioGeneral = await prisma.horarioSemanal.create({
      data: {
        empresaId: empresa.id,
        nombre: 'Horario general',
        esDefault: true,
        dias: {
          create: [0, 1, 2, 3, 4, 5, 6].map((dia) => ({
            diaSemana: dia,
            // 0=lunes .. 4=viernes laborables; sabado/domingo descanso
            turnoId: dia <= 4 ? turnoOficina!.id : null,
          })),
        },
      },
    });
  }

  const sucursales = [
    { codigo: 'OF', nombre: 'Oficina Central', color: CHART.azul },
    { codigo: 'LLJ', nombre: 'Llojeta', color: CHART.celeste },
  ];
  for (const s of sucursales) {
    await prisma.sucursal.upsert({
      where: { empresaId_codigo: { empresaId: empresa.id, codigo: s.codigo } },
      update: {},
      create: {
        empresaId: empresa.id,
        codigo: s.codigo,
        nombre: s.nombre,
        color: s.color,
        horarioSemanalId: horarioGeneral.id,
      },
    });
  }

  // Areas de ejemplo SOLO en una instalacion nueva. Antes se hacia upsert por
  // nombre en cada arranque: si la empresa borraba "Produccion" porque no la
  // tiene, el siguiente deploy se la volvia a crear.
  const areasExistentes = await prisma.area.count({ where: { empresaId: empresa.id } });
  if (areasExistentes === 0) {
    const areas = [
      { nombre: 'Administracion', color: CHART.azul },
      { nombre: 'Produccion', color: CHART.verdeAgua },
      { nombre: 'Ventas', color: CHART.naranja },
    ];
    for (const a of areas) {
      await prisma.area.create({ data: { empresaId: empresa.id, ...a } });
    }
  }

  // Tolerancias default (V1: entrada 5, almuerzo 0, ventanas 180/90/180)
  const reglaExistente = await prisma.reglaTolerancia.findFirst({
    where: { empresaId: empresa.id, ambito: AmbitoTolerancia.empresa },
  });
  if (!reglaExistente) {
    await prisma.reglaTolerancia.create({
      data: { empresaId: empresa.id, ambito: AmbitoTolerancia.empresa },
    });
  }

  // Feriados fijos de Bolivia (los moviles se cargan desde la UI)
  const anio = new Date().getFullYear();
  const feriadosFijos: Array<[number, number, string]> = [
    [1, 1, 'Anio Nuevo'],
    [5, 1, 'Dia del Trabajo'],
    [6, 21, 'Anio Nuevo Aymara'],
    [8, 6, 'Dia de la Independencia'],
    [11, 2, 'Todos Santos'],
    [12, 25, 'Navidad'],
  ];
  for (const a of [anio, anio + 1]) {
    for (const [mes, dia, nombre] of feriadosFijos) {
      const fecha = new Date(Date.UTC(a, mes - 1, dia));
      await prisma.feriado.upsert({
        where: { empresaId_fecha: { empresaId: empresa.id, fecha } },
        update: {},
        create: { empresaId: empresa.id, fecha, nombre },
      });
    }
  }

  // Admin inicial desde env
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@gemmatex.com.bo').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  const existente = await prisma.usuario.findUnique({
    where: { empresaId_email: { empresaId: empresa.id, email: adminEmail } },
  });
  if (!existente) {
    if (!adminPassword) {
      throw new Error(
        'SEED_ADMIN_PASSWORD no definido y no existe el admin. Define la variable en .env',
      );
    }
    await prisma.usuario.create({
      data: {
        empresaId: empresa.id,
        email: adminEmail,
        passwordHash: await hash(adminPassword),
        rol: RolUsuario.admin,
        nombreCompleto: 'Administrador',
      },
    });
    console.log(`Admin creado: ${adminEmail}`);
  }

  console.log('Seed OK');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
