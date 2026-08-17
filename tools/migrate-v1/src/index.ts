/**
 * Migracion de datos V1 (asistencia.db SQLite) -> V2 (Postgres via Prisma).
 * Ver docs/07_MIGRACION_DESDE_V1.md. IDEMPOTENTE: re-ejecutable sin duplicar.
 *
 * Uso:
 *   DATABASE_URL=... pnpm --filter @asistencia/migrate-v1 start -- \
 *     --sqlite /ruta/asistencia.db [--map usuarios.json] [--empresa gemmatex]
 *
 * usuarios.json: { "admin": { "email": "sistemas@gemmatex.com.bo", "rol": "admin" }, ... }
 * Usuarios V1 sin mapeo se omiten (se listan al final).
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { TZDate } from '@date-fns/tz';
import { getPrisma, RolUsuario } from '@asistencia/db';

const TZ = 'America/La_Paz';

interface MapaUsuario {
  email: string;
  rol: 'trabajador' | 'jefe_area' | 'rrhh' | 'admin';
}

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function localAUtc(punchTime: string): Date {
  const [fecha = '', hora = ''] = punchTime.split(' ');
  const [y = 0, mo = 1, d = 1] = fecha.split('-').map(Number);
  const [h = 0, mi = 0, s = 0] = hora.split(':').map(Number);
  return new Date(new TZDate(y, mo - 1, d, h, mi, s, TZ).getTime());
}

function localNaive(punchTime: string): Date {
  return new Date(`${punchTime.replace(' ', 'T')}Z`);
}

/** 'LLJ-5' -> {codigo:'LLJ', pin:'5'}; '5' -> {codigo:'OF', pin:'5'} */
function separarPin(pinV1: string, sucursalCol: string | null): { codigo: string; pin: string } {
  const guion = pinV1.indexOf('-');
  if (guion > 0) return { codigo: pinV1.slice(0, guion), pin: pinV1.slice(guion + 1) };
  return { codigo: sucursalCol && sucursalCol !== '' ? sucursalCol : 'OF', pin: pinV1 };
}

async function main(): Promise<void> {
  const sqlitePath = arg('--sqlite');
  if (!sqlitePath) throw new Error('Falta --sqlite /ruta/asistencia.db');
  const empresaSlug = arg('--empresa') ?? 'gemmatex';
  const mapaPath = arg('--map');
  const mapaUsuarios: Record<string, MapaUsuario> = mapaPath
    ? JSON.parse(readFileSync(mapaPath, 'utf-8'))
    : {};

  const v1 = new DatabaseSync(sqlitePath, { readOnly: true });
  const db = getPrisma();
  const q = <T>(sql: string): T[] => v1.prepare(sql).all() as T[];

  const empresa = await db.empresa.findUniqueOrThrow({ where: { slug: empresaSlug } });
  console.log(`Empresa destino: ${empresa.nombre} (#${empresa.id})`);

  // ---- 1. Sucursales (desde codigos de dispositivos y empleados) ----
  const dispositivosV1 = q<{
    sn: string;
    codigo: string | null;
    primera_vez: string | null;
    ultima_vez: string | null;
  }>('SELECT sn, codigo, primera_vez, ultima_vez FROM dispositivos');
  const empleadosV1 = q<{
    pin: string;
    nombre: string;
    activo: number;
    observaciones: string | null;
    area_id: number | null;
    pin_real: string | null;
    sucursal: string | null;
  }>('SELECT pin, nombre, activo, observaciones, area_id, pin_real, sucursal FROM empleados');

  const codigos = new Set<string>(['OF']);
  for (const d of dispositivosV1) if (d.codigo) codigos.add(d.codigo);
  for (const e of empleadosV1) codigos.add(separarPin(e.pin, e.sucursal).codigo);

  const sucursalPorCodigo = new Map<string, number>();
  for (const codigo of codigos) {
    const s = await db.sucursal.upsert({
      where: { empresaId_codigo: { empresaId: empresa.id, codigo } },
      update: {},
      create: {
        empresaId: empresa.id,
        codigo,
        nombre: codigo === 'OF' ? 'Oficina Central' : codigo,
      },
    });
    sucursalPorCodigo.set(codigo, s.id);
  }

  // ---- 2. Areas ----
  const areasV1 = q<{ id: number; nombre: string; color: string | null }>(
    'SELECT id, nombre, color FROM areas',
  );
  const areaIdV1aV2 = new Map<number, number>();
  for (const a of areasV1) {
    const area = await db.area.upsert({
      where: { empresaId_nombre: { empresaId: empresa.id, nombre: a.nombre } },
      update: { color: a.color },
      create: { empresaId: empresa.id, nombre: a.nombre, color: a.color },
    });
    areaIdV1aV2.set(a.id, area.id);
  }

  // ---- 3. Dispositivos ----
  const dispositivoPorSn = new Map<string, number>();
  for (const d of dispositivosV1) {
    const codigo = d.codigo && d.codigo !== '' ? d.codigo : 'OF';
    const disp = await db.dispositivo.upsert({
      where: { sn: d.sn },
      update: { sucursalId: sucursalPorCodigo.get(codigo) },
      create: {
        empresaId: empresa.id,
        sucursalId: sucursalPorCodigo.get(codigo)!,
        sn: d.sn,
        primeraVez: d.primera_vez ? localAUtc(d.primera_vez) : new Date(),
        ultimaVez: d.ultima_vez ? localAUtc(d.ultima_vez) : null,
        estado: 'offline',
      },
    });
    dispositivoPorSn.set(d.sn, disp.id);
  }

  // ---- 4. Empleados (des-namespacing LLJ-5) ----
  const empleadoPorPinV1 = new Map<string, number>();
  for (const e of empleadosV1) {
    const { codigo, pin } = separarPin(e.pin, e.sucursal);
    const emp = await db.empleado.upsert({
      where: {
        empresaId_sucursalId_pin: {
          empresaId: empresa.id,
          sucursalId: sucursalPorCodigo.get(codigo)!,
          pin,
        },
      },
      update: {
        nombre: e.nombre,
        activo: e.activo === 1,
        observaciones: e.observaciones,
        areaId: e.area_id != null ? areaIdV1aV2.get(e.area_id) : undefined,
      },
      create: {
        empresaId: empresa.id,
        sucursalId: sucursalPorCodigo.get(codigo)!,
        pin,
        nombre: e.nombre,
        activo: e.activo === 1,
        observaciones: e.observaciones,
        areaId: e.area_id != null ? (areaIdV1aV2.get(e.area_id) ?? null) : null,
      },
    });
    empleadoPorPinV1.set(e.pin, emp.id);
  }

  // ---- 5. Horario global V1 -> turnos + horario semanal default ----
  const horariosGlob = q<{
    dia_semana: number;
    entrada: string | null;
    salida_almuerzo: string | null;
    entrada_almuerzo: string | null;
    salida: string | null;
    laborable: number;
  }>('SELECT * FROM horarios_globales');

  const turnoPorFirma = new Map<string, number>();
  const turnoDe = async (h: (typeof horariosGlob)[number]): Promise<number | null> => {
    if (!h.laborable || !h.entrada || !h.salida) return null;
    const bloques =
      h.salida_almuerzo && h.entrada_almuerzo
        ? [
            { orden: 1, horaInicio: h.entrada, horaFin: h.salida_almuerzo },
            { orden: 2, horaInicio: h.entrada_almuerzo, horaFin: h.salida },
          ]
        : [{ orden: 1, horaInicio: h.entrada, horaFin: h.salida }];
    const firma = JSON.stringify(bloques);
    const previo = turnoPorFirma.get(firma);
    if (previo) return previo;
    const nombre =
      bloques.length === 2
        ? `Migrado ${h.entrada}-${h.salida}`
        : `Migrado corrido ${h.entrada}-${h.salida}`;
    let turno = await db.turno.findFirst({ where: { empresaId: empresa.id, nombre } });
    if (!turno) {
      turno = await db.turno.create({
        data: { empresaId: empresa.id, nombre, bloques: { create: bloques } },
      });
    }
    turnoPorFirma.set(firma, turno.id);
    return turno.id;
  };

  let horarioV1 = await db.horarioSemanal.findFirst({
    where: { empresaId: empresa.id, nombre: 'Horario V1 (migrado)' },
  });
  if (!horarioV1) {
    horarioV1 = await db.horarioSemanal.create({
      data: { empresaId: empresa.id, nombre: 'Horario V1 (migrado)' },
    });
    for (const h of horariosGlob) {
      await db.horarioSemanalDia.create({
        data: {
          horarioId: horarioV1.id,
          diaSemana: h.dia_semana - 1, // V1: 1=lunes ISO -> V2: 0=lunes
          turnoId: await turnoDe(h),
        },
      });
    }
    // el horario migrado pasa a ser el default de la empresa
    await db.horarioSemanal.updateMany({
      where: { empresaId: empresa.id, esDefault: true },
      data: { esDefault: false },
    });
    await db.horarioSemanal.update({ where: { id: horarioV1.id }, data: { esDefault: true } });
  }

  // ---- 6. Overrides por empleado (horarios_empleado, merge V1) ----
  const overrides = q<{
    pin: string;
    dia_semana: number;
    entrada: string | null;
    salida_almuerzo: string | null;
    entrada_almuerzo: string | null;
    salida: string | null;
    laborable: number | null;
  }>('SELECT * FROM horarios_empleado');
  const porPin = new Map<string, typeof overrides>();
  for (const o of overrides) {
    const lista = porPin.get(o.pin) ?? [];
    lista.push(o);
    porPin.set(o.pin, lista);
  }
  for (const [pinV1, lista] of porPin) {
    const empleadoId = empleadoPorPinV1.get(pinV1);
    if (!empleadoId) continue;
    const yaTiene = await db.empleadoHorario.findFirst({ where: { empleadoId } });
    if (yaTiene) continue;
    const nombre = `Personal ${pinV1} (migrado)`;
    const personal = await db.horarioSemanal.create({
      data: { empresaId: empresa.id, nombre },
    });
    for (const g of horariosGlob) {
      const o = lista.find((x) => x.dia_semana === g.dia_semana);
      const merged = {
        dia_semana: g.dia_semana,
        entrada: o?.entrada ?? g.entrada,
        salida_almuerzo: o?.salida_almuerzo ?? g.salida_almuerzo,
        entrada_almuerzo: o?.entrada_almuerzo ?? g.entrada_almuerzo,
        salida: o?.salida ?? g.salida,
        laborable: o?.laborable ?? g.laborable,
      };
      await db.horarioSemanalDia.create({
        data: {
          horarioId: personal.id,
          diaSemana: g.dia_semana - 1,
          turnoId: await turnoDe(merged),
        },
      });
    }
    await db.empleadoHorario.create({
      data: { empleadoId, desde: new Date('2000-01-01T00:00:00Z'), horarioId: personal.id },
    });
  }

  // ---- 7. Tolerancias y feriados ----
  const ajustes = new Map(
    q<{ clave: string; valor: string }>('SELECT clave, valor FROM ajustes').map((a) => [
      a.clave,
      a.valor,
    ]),
  );
  await db.reglaTolerancia.updateMany({
    where: { empresaId: empresa.id, ambito: 'empresa', vigenteDesde: null },
    data: {
      entradaMin: Number(ajustes.get('tolerancia_min') ?? 5),
      almuerzoMin: Number(ajustes.get('tolerancia_almuerzo_min') ?? 0),
      ventanaEntradaMin: Number(ajustes.get('ventana_entrada_min') ?? 180),
      ventanaAlmuerzoMin: Number(ajustes.get('ventana_almuerzo_min') ?? 90),
      ventanaSalidaMin: Number(ajustes.get('ventana_salida_min') ?? 180),
    },
  });
  for (const t of q<{ desde: string; hasta: string; tolerancia_min: number }>(
    'SELECT desde, hasta, tolerancia_min FROM tolerancias_especiales',
  )) {
    const existe = await db.reglaTolerancia.findFirst({
      where: {
        empresaId: empresa.id,
        ambito: 'empresa',
        vigenteDesde: new Date(`${t.desde}T00:00:00Z`),
        vigenteHasta: new Date(`${t.hasta}T00:00:00Z`),
      },
    });
    if (!existe) {
      await db.reglaTolerancia.create({
        data: {
          empresaId: empresa.id,
          ambito: 'empresa',
          vigenteDesde: new Date(`${t.desde}T00:00:00Z`),
          vigenteHasta: new Date(`${t.hasta}T00:00:00Z`),
          entradaMin: t.tolerancia_min,
        },
      });
    }
  }
  for (const f of q<{ fecha: string; nombre: string }>('SELECT fecha, nombre FROM feriados')) {
    await db.feriado.upsert({
      where: {
        empresaId_fecha: { empresaId: empresa.id, fecha: new Date(`${f.fecha}T00:00:00Z`) },
      },
      update: {},
      create: { empresaId: empresa.id, fecha: new Date(`${f.fecha}T00:00:00Z`), nombre: f.nombre },
    });
  }

  // ---- 8. Usuarios (username -> email por mapeo) ----
  const usuariosV1 = q<{
    username: string;
    password_hash: string;
    rol: string;
    nombre_completo: string | null;
    activo: number;
    can_edit_marks: number;
  }>('SELECT username, password_hash, rol, nombre_completo, activo, can_edit_marks FROM usuarios');
  const sinMapa: string[] = [];
  for (const u of usuariosV1) {
    const mapa = mapaUsuarios[u.username];
    if (!mapa) {
      sinMapa.push(u.username);
      continue;
    }
    await db.usuario.upsert({
      where: { empresaId_email: { empresaId: empresa.id, email: mapa.email.toLowerCase() } },
      update: {},
      create: {
        empresaId: empresa.id,
        email: mapa.email.toLowerCase(),
        passwordHash: u.password_hash, // scrypt V1: verificacion dual + re-hash al primer login
        rol: mapa.rol as RolUsuario,
        nombreCompleto: u.nombre_completo,
        activo: u.activo === 1,
        canEditMarks: u.can_edit_marks === 1,
      },
    });
  }

  // ---- 9. Marcaciones (lo grande, en lotes) ----
  const marcasV1 = q<{
    sn: string;
    pin: string;
    punch_time: string;
    status: string | null;
    verify: string | null;
    raw: string | null;
  }>('SELECT sn, pin, punch_time, status, verify, raw FROM marcaciones');
  let insertadas = 0;
  const LOTE = 1000;
  for (let i = 0; i < marcasV1.length; i += LOTE) {
    const lote = marcasV1.slice(i, i + LOTE).map((m) => {
      const esManual = m.sn === 'MANUAL';
      const { pin } = separarPin(m.pin, null);
      return {
        empresaId: empresa.id,
        dispositivoId: esManual ? null : (dispositivoPorSn.get(m.sn) ?? null),
        empleadoId: empleadoPorPinV1.get(m.pin) ?? null,
        pinRaw: pin,
        punchTime: localAUtc(m.punch_time),
        punchLocal: localNaive(m.punch_time),
        status: m.status != null && m.status !== '' ? Number(m.status) : null,
        verify: m.verify != null && m.verify !== '' ? Number(m.verify) : null,
        origen: esManual ? ('manual' as const) : ('biometrico' as const),
        raw: m.raw,
      };
    });
    const r = await db.marcacion.createMany({ data: lote, skipDuplicates: true });
    insertadas += r.count;
    process.stdout.write(
      `\r  marcaciones: ${Math.min(i + LOTE, marcasV1.length)}/${marcasV1.length} (nuevas ${insertadas})`,
    );
  }
  console.log();

  // ---- Validacion ----
  console.log('\n=== VALIDACION (V1 -> V2) ===');
  const cuenta = async (tabla: string, v2: number) => {
    const v1c = (v1.prepare(`SELECT COUNT(*) c FROM ${tabla}`).get() as { c: number }).c;
    console.log(
      `  ${tabla.padEnd(16)} V1=${String(v1c).padEnd(8)} V2=${v2} ${v1c === v2 ? 'OK' : '(revisar)'}`,
    );
  };
  await cuenta('marcaciones', await db.marcacion.count({ where: { empresaId: empresa.id } }));
  await cuenta(
    'empleados',
    await db.empleado.count({
      where: { empresaId: empresa.id, NOT: { nombre: { startsWith: 'ID ' } } },
    }),
  );
  await cuenta(
    'dispositivos',
    await db.dispositivo.count({
      where: { empresaId: empresa.id, NOT: { sn: { startsWith: 'FAKE' } } },
    }),
  );
  await cuenta('feriados', await db.feriado.count({ where: { empresaId: empresa.id } }));
  if (sinMapa.length > 0) {
    console.log(`  AVISO usuarios sin mapeo (agregar a usuarios.json): ${sinMapa.join(', ')}`);
  }
  console.log(
    '\nMigracion OK. Siguiente: comparar un reporte V1 vs V2 del mismo periodo (doc 07 § 3).',
  );

  await db.$disconnect();
  v1.close();
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
