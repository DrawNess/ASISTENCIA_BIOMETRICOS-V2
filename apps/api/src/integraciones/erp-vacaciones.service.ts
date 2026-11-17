import { ConflictException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  asignacionVacacionErp,
  mesTexto,
  deBajaEnErp,
  HASTA_ASIGNACION_ERP,
  huellaAsignacion,
  PROBLEMAS_VACACION_ERP,
  TIPO_VACACION_ERP,
  type AsignacionVacacionErp,
  type FichaVacacionErp,
  type ProblemaVacacionErp,
} from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { VacacionesService } from '../vacaciones/vacaciones.service';
import { config } from '../config';
import { CLAVE_AJUSTE_ERP, erpConfigurado, leerAjusteErp } from './ajuste-erp';
import { ErpnextCliente, ErrorDelErp } from './erpnext.cliente';

const CADA_MS = 10 * 60_000;
const ESPERAS_MIN = [1, 5, 15, 60];

interface Deseada {
  erpEmpleado: string;
  nombre: string;
  asignacion: AsignacionVacacionErp | null;
  problema: ProblemaVacacionErp | null;
}

interface Fila {
  erpEmpleado: string;
  erpAsignacion: string | null;
  huella: string | null;
  desde: Date | null;
  estado: string;
}

type Accion =
  | { tipo: 'crear'; d: Deseada & { asignacion: AsignacionVacacionErp } }
  | { tipo: 'actualizar'; d: Deseada & { asignacion: AsignacionVacacionErp }; f: Fila }
  | { tipo: 'recrear'; d: Deseada & { asignacion: AsignacionVacacionErp }; f: Fila }
  | { tipo: 'anular'; f: Fila }
  | { tipo: 'revisar'; d: Deseada };

/**
 * El saldo de vacaciones al ERP (fase 4b, ADR-056), como cuenta corriente.
 * Cada 10 minutos, con la integracion y la opcion prendidas:
 * 1. Deja listo el tipo "Vacación" (con saldo negativo permitido: el saldo
 *    lo lleva la app).
 * 2. Por cada persona del ERP vinculada calcula su asignacion (ganados +
 *    ajustes de la app, desde la fecha de ingreso) y la compara con
 *    `erp_vacacion`: crea la que falta, cambia los dias de la que cambio
 *    (el ERP lo permite en una asignacion confirmada), y la anula si la
 *    persona ya no esta vinculada o no tiene nada.
 * Las licencias de la fase 4a consumen la asignacion: el saldo del ERP es el
 * de la app. "Comparar saldos" lo verifica persona por persona.
 */
@Injectable()
export class ErpVacacionesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  private enCurso = false;
  private fallos = 0;
  private usuarioErp: string | null = null;
  private readonly estado: { pausaHasta: Date | null; ultimoError: string | null; ultimaVuelta: Date | null } = {
    pausaHasta: null,
    ultimoError: null,
    ultimaVuelta: null,
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly vacaciones: VacacionesService,
  ) {}

  onModuleInit(): void {
    if (!erpConfigurado()) return;
    this.primera = setTimeout(() => void this.tick(), 150_000);
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.primera) clearTimeout(this.primera);
    if (this.temporizador) clearInterval(this.temporizador);
  }

  async tick(): Promise<void> {
    if (this.enCurso || (this.estado.pausaHasta && this.estado.pausaHasta > new Date())) return;
    this.enCurso = true;
    try {
      const ajustes = await this.prisma.client.ajuste.findMany({ where: { clave: CLAVE_AJUSTE_ERP }, select: { empresaId: true } });
      for (const { empresaId } of ajustes) {
        const a = await leerAjusteErp(this.prisma, empresaId);
        if (!a.activa) continue;
        // Los canjes de los acuerdos (ADR-112) van al libro aunque no se manden los saldos, y antes
        // de calcular la asignacion: asi tambien la bajan (el finiquito del ERP la usa).
        await this.canjes(empresaId).catch((e: Error) => this.log.warn(`No se pudieron traer los canjes de vacaciones del ERP: ${e.message}`));
        if (!a.vacaciones) continue;
        const compania = a.compania || config.erp.compania;
        if (!compania) continue;
        await this.sincronizar(empresaId, compania);
      }
      this.fallos = 0;
      this.estado.pausaHasta = null;
      this.estado.ultimoError = null;
    } catch (e) {
      this.fallos++;
      const espera = ESPERAS_MIN[Math.min(this.fallos, ESPERAS_MIN.length) - 1]!;
      this.estado.pausaHasta = new Date(Date.now() + espera * 60_000);
      this.estado.ultimoError = (e as Error).message.slice(0, 300);
      this.log.warn(`Saldos de vacaciones al ERP en pausa ${espera} min: ${(e as Error).message}`);
    } finally {
      this.estado.ultimaVuelta = new Date();
      this.enCurso = false;
    }
  }

  /**
   * Los dias de vacacion cambiados por descuentos en los acuerdos del ERP (ADR-112): cada
   * acuerdo "Vigente" es un ajuste que resta en el libro, con el acuerdo como referencia. Si el
   * acuerdo cambia de dias o de persona, se rehace; si deja de estar vigente (Anulado,
   * Desactualizado, Rechazado) o ya no aparece, se quita. Un ERP sin el metodo: nada.
   */
  async canjes(empresaId: number): Promise<{ creados: number; quitados: number } | null> {
    const lista = await this.erp.canjesDeVacaciones();
    if (!lista) return null;
    const vinculos = await this.prisma.client.erpVinculo.findMany({
      where: { empresaId, erpEmpleado: { not: null } },
      select: { empleadoId: true, erpEmpleado: true },
    });
    const empleadoDe = new Map(vinculos.map((v) => [v.erpEmpleado!, v.empleadoId]));
    const vigentes = new Map<string, { empleadoId: number; dias: number; mes: string }>();
    for (const c of lista) {
      const dias = Math.round(Number(c.days) * 10) / 10;
      const empleadoId = empleadoDe.get(c.employee);
      if (c.status !== 'Vigente' || !(dias > 0) || !empleadoId || !c.agreement) continue;
      vigentes.set(c.agreement, { empleadoId, dias, mes: String(c.month ?? '') });
    }
    const guardados = await this.prisma.client.vacacionAjuste.findMany({ where: { empresaId, tipo: 'canje_descuento' } });
    let quitados = 0;
    for (const g of guardados) {
      const v = g.referencia ? vigentes.get(g.referencia) : undefined;
      if (v && v.empleadoId === g.empleadoId && Number(g.dias) === -v.dias) {
        vigentes.delete(g.referencia!);
        continue;
      }
      await this.prisma.client.vacacionAjuste.delete({ where: { id: g.id } });
      await this.auditarCanje(empresaId, 'vacaciones.canje_quitar', g.id, { empleadoId: g.empleadoId, dias: Number(g.dias), acuerdo: g.referencia });
      quitados++;
    }
    for (const [acuerdo, v] of vigentes) {
      const mes = /^\d{4}-\d{2}$/.test(v.mes) ? mesTexto(v.mes) : v.mes;
      const ajuste = await this.prisma.client.vacacionAjuste.create({
        data: {
          empresaId,
          empleadoId: v.empleadoId,
          gestion: null,
          dias: -v.dias,
          tipo: 'canje_descuento',
          motivo: `Cambiados por descuentos${mes ? ` de ${mes}` : ''} (acuerdo ${acuerdo})`.slice(0, 300),
          referencia: acuerdo,
          usuarioId: null,
        },
      });
      await this.auditarCanje(empresaId, 'vacaciones.canje', ajuste.id, { empleadoId: v.empleadoId, dias: -v.dias, acuerdo });
    }
    if (vigentes.size || quitados) this.log.log(`Canjes de vacaciones del ERP: ${vigentes.size} nuevos o cambiados, ${quitados} quitados`);
    return { creados: vigentes.size, quitados };
  }

  private auditarCanje(empresaId: number, accion: string, id: number, detalle: Record<string, unknown>) {
    return this.prisma.client.auditoria.create({
      data: { empresaId, usuarioId: null, accion, entidad: 'vacacion_ajuste', entidadId: String(id), despues: JSON.parse(JSON.stringify(detalle)) },
    });
  }

  private async sincronizar(empresaId: number, compania: string): Promise<void> {
    await this.tipoListo();
    this.usuarioErp ??= await this.erp.usuarioConectado();
    const { acciones } = await this.planificar(empresaId, await this.deBaja(compania));
    let hechas = 0;
    for (const a of acciones) {
      if (a.tipo === 'revisar') {
        await this.guardar(empresaId, a.d.erpEmpleado, {
          estado: 'revisar',
          ultimoError: PROBLEMAS_VACACION_ERP[a.d.problema!],
        });
        continue;
      }
      try {
        if (a.tipo === 'anular') {
          if (a.f.erpAsignacion) await this.erp.anular('Leave Allocation', a.f.erpAsignacion, a.f.erpEmpleado);
          await this.prisma.client.erpVacacion.delete({ where: { empresaId_erpEmpleado: { empresaId, erpEmpleado: a.f.erpEmpleado } } });
        } else if (a.tipo === 'actualizar') {
          await this.erp.actualizar('Leave Allocation', a.f.erpAsignacion!, { new_leaves_allocated: a.d.asignacion.dias }, a.d.erpEmpleado);
          await this.guardar(empresaId, a.d.erpEmpleado, this.enviada(a.f.erpAsignacion!, a.d.asignacion));
        } else {
          if (a.tipo === 'recrear' && a.f.erpAsignacion) await this.erp.anular('Leave Allocation', a.f.erpAsignacion, a.f.erpEmpleado);
          const nombre = await this.crearUna(compania, a.d);
          await this.guardar(empresaId, a.d.erpEmpleado, this.enviada(nombre, a.d.asignacion));
        }
        hechas++;
      } catch (e) {
        if (!(e instanceof ErrorDelErp && e.permanente)) throw e;
        await this.guardar(empresaId, a.tipo === 'anular' ? a.f.erpEmpleado : a.d.erpEmpleado, {
          estado: 'error',
          ultimoError: limpiar(e.message),
        });
      }
    }
    if (hechas) this.log.log(`Saldos de vacaciones al ERP: ${hechas} asignaciones creadas, cambiadas o anuladas`);
  }

  /** El tipo "Vacación" existe y permite saldo negativo (lo mismo que deja la fase 4a). */
  private async tipoListo(): Promise<void> {
    const deseado = { is_lwp: 0, allow_negative: 1, include_holiday: 0 };
    const [x] = await this.erp.lista<{ name: string; is_lwp: number; allow_negative: number; include_holiday: number }>(
      'Leave Type',
      ['name', 'is_lwp', 'allow_negative', 'include_holiday'],
      [['name', '=', TIPO_VACACION_ERP]],
      1,
    );
    if (!x) await this.erp.crear('Leave Type', { leave_type_name: TIPO_VACACION_ERP, max_leaves_allowed: 0, ...deseado });
    else if (x.is_lwp !== 0 || x.allow_negative !== 1 || x.include_holiday !== 0) {
      await this.erp.actualizar('Leave Type', TIPO_VACACION_ERP, deseado);
    }
  }

  /**
   * Crea la asignacion. Si el ERP ya tiene una de "Vacación" que se pisa con
   * el periodo: si la creo la app con las mismas fechas (una respuesta que se
   * perdio) se adopta; si la cargo otro, es error y RRHH decide.
   */
  private async crearUna(compania: string, d: Deseada & { asignacion: AsignacionVacacionErp }): Promise<string> {
    const a = d.asignacion;
    const existentes = await this.erp.lista<{ name: string; owner: string; from_date: string; to_date: string }>(
      'Leave Allocation',
      ['name', 'owner', 'from_date', 'to_date'],
      [
        ['employee', '=', d.erpEmpleado],
        ['leave_type', '=', TIPO_VACACION_ERP],
        ['docstatus', '=', 1],
        ['to_date', '>=', a.desde],
      ],
    );
    const nuestra = existentes.find((x) => x.owner === this.usuarioErp && x.from_date === a.desde && x.to_date === HASTA_ASIGNACION_ERP);
    if (nuestra) {
      await this.erp.actualizar('Leave Allocation', nuestra.name, { new_leaves_allocated: a.dias });
      return nuestra.name;
    }
    if (existentes.length) {
      throw new ErrorDelErp(
        `Ya hay una asignacion de ${TIPO_VACACION_ERP} en el ERP (${existentes.map((x) => x.name).join(', ')}) cargada a mano: hay que anularla alla o dejarla fuera`,
        409,
        true,
      );
    }
    return this.erp.crear('Leave Allocation', {
      employee: d.erpEmpleado,
      company: compania,
      leave_type: TIPO_VACACION_ERP,
      from_date: a.desde,
      to_date: HASTA_ASIGNACION_ERP,
      new_leaves_allocated: a.dias,
      docstatus: 1,
    });
  }

  private enviada(nombre: string, a: AsignacionVacacionErp) {
    return { erpAsignacion: nombre, desde: new Date(`${a.desde}T00:00:00Z`), dias: a.dias, huella: huellaAsignacion(a), estado: 'enviada', ultimoError: null };
  }

  private guardar(
    empresaId: number,
    erpEmpleado: string,
    datos: { erpAsignacion?: string | null; desde?: Date; dias?: number; huella?: string; estado: string; ultimoError: string | null },
  ) {
    return this.prisma.client.erpVacacion.upsert({
      where: { empresaId_erpEmpleado: { empresaId, erpEmpleado } },
      create: { empresaId, erpEmpleado, ...datos, actualizada: new Date() },
      update: { ...datos, actualizada: new Date() },
    });
  }

  /** Lo que tiene que tener cada persona del ERP, segun las fichas vinculadas. */
  private async deseadas(empresaId: number): Promise<Map<string, Deseada>> {
    const vinculos = await this.prisma.client.erpVinculo.findMany({
      where: { empresaId, erpEmpleado: { not: null } },
      select: { empleadoId: true, erpEmpleado: true, erpNombre: true, empleado: { select: { nombre: true } } },
    });
    const resumenes = await this.vacaciones.resumenes(
      empresaId,
      vinculos.map((v) => v.empleadoId),
    );
    const porPersona = new Map<string, { nombre: string; fichas: FichaVacacionErp[] }>();
    for (const v of vinculos) {
      const r = resumenes.get(v.empleadoId);
      const p = porPersona.get(v.erpEmpleado!) ?? { nombre: v.erpNombre?.trim() || v.empleado.nombre, fichas: [] };
      p.fichas.push({
        empleadoId: v.empleadoId,
        fechaIngreso: r?.fechaIngreso ?? null,
        ganados: r?.ganados ?? 0,
        ajustes: r?.ajustes ?? 0,
        tomados: r?.tomados ?? 0,
      });
      porPersona.set(v.erpEmpleado!, p);
    }
    const salida = new Map<string, Deseada>();
    for (const [erpEmpleado, p] of porPersona) {
      salida.set(erpEmpleado, { erpEmpleado, nombre: p.nombre, ...asignacionVacacionErp(p.fichas) });
    }
    return salida;
  }

  /** Las personas dadas de baja en el ERP: su asignacion queda como esta, con el saldo a la salida. */
  private async deBaja(compania: string): Promise<Set<string>> {
    const personas = await this.erp.empleados(compania);
    return new Set(personas.filter((p) => deBajaEnErp(p.status)).map((p) => p.name));
  }

  /** Para el resumen: las bajas segun el ERP. Si no responde, el resumen sale igual, sin descontarlas. */
  private async deBajaDe(empresaId: number): Promise<Set<string>> {
    const a = await leerAjusteErp(this.prisma, empresaId);
    const compania = a.compania || config.erp.compania;
    if (!compania) return new Set();
    try {
      return await this.deBaja(compania);
    } catch {
      return new Set();
    }
  }

  /**
   * Las asignaciones deseadas contra lo que ya se mando. Las de las bajas no se tocan.
   * `propuestas`: planifica contra esas filas en lugar de las guardadas (realinear, en seco).
   */
  async planificar(empresaId: number, deBaja: ReadonlySet<string> = new Set(), propuestas?: Fila[]) {
    const [deseadas, filas] = await Promise.all([
      this.deseadas(empresaId),
      propuestas
        ? Promise.resolve(propuestas)
        : this.prisma.client.erpVacacion.findMany({
            where: { empresaId },
            select: { erpEmpleado: true, erpAsignacion: true, huella: true, desde: true, estado: true },
          }),
    ]);
    const filaDe = new Map(filas.map((f) => [f.erpEmpleado, f as Fila]));
    const acciones: Accion[] = [];
    let bajas = 0;
    for (const d of deseadas.values()) {
      if (deBaja.has(d.erpEmpleado)) {
        bajas++;
        continue;
      }
      const f = filaDe.get(d.erpEmpleado);
      // Un error queda hasta "Reintentar": no se insiste solo con lo mismo.
      if (f?.estado === 'error') continue;
      if (d.problema) {
        if (f?.estado !== 'revisar') acciones.push({ tipo: 'revisar', d });
        continue;
      }
      if (!d.asignacion) {
        // Ya no tiene nada (por ejemplo, se borro su unico ajuste): se anula lo mandado.
        if (f) acciones.push({ tipo: 'anular', f });
        continue;
      }
      const conAsignacion = d as Deseada & { asignacion: AsignacionVacacionErp };
      if (!f?.erpAsignacion) acciones.push({ tipo: 'crear', d: conAsignacion });
      else if (f.huella !== huellaAsignacion(d.asignacion)) {
        const mismaFecha = f.desde?.toISOString().slice(0, 10) === d.asignacion.desde;
        acciones.push({ tipo: mismaFecha ? 'actualizar' : 'recrear', d: conAsignacion, f });
      }
    }
    // Personas que ya no estan vinculadas: se anula lo que se les mando.
    for (const f of filas) if (!deseadas.has(f.erpEmpleado) && f.estado !== 'error') acciones.push({ tipo: 'anular', f });
    const cuenta = (t: Accion['tipo']) => acciones.filter((a) => a.tipo === t).length;
    return {
      acciones,
      deseadas,
      plan: {
        personas: deseadas.size,
        conSaldo: [...deseadas.values()].filter((d) => d.asignacion).length,
        porMandar: cuenta('crear'),
        porCambiar: cuenta('actualizar') + cuenta('recrear'),
        porAnular: cuenta('anular'),
        deBaja: bajas,
      },
    };
  }

  /**
   * Realinear con el ERP (ADR-121). Lo guardado de cada persona pasa a ser la
   * asignacion de "Vacación" que ESA persona tiene hoy en el ERP, con sus dias y su
   * inicio, sin importar el nombre del documento que la app tenia anotado. Despues el
   * trabajador de siempre deja en el ERP los dias de la app. Con `aplicar` en falso
   * solo lee y devuelve lo que cambiaria.
   */
  async realinear(empresaId: number, compania: string, aplicar: boolean) {
    if (this.enCurso) throw new ConflictException('Los saldos de vacaciones se están mandando ahora: prueba en un momento');
    this.enCurso = true;
    try {
      const usuario = (this.usuarioErp ??= await this.erp.usuarioConectado());
      const [enErp, actuales, vinculos, deBaja, deseadas] = await Promise.all([
        this.erp.todos<{ name: string; employee: string; from_date: string; new_leaves_allocated: number; owner: string }>(
          'Leave Allocation',
          ['name', 'employee', 'from_date', 'new_leaves_allocated', 'owner'],
          [
            ['leave_type', '=', TIPO_VACACION_ERP],
            ['docstatus', '=', 1],
          ],
        ),
        this.prisma.client.erpVacacion.findMany({ where: { empresaId } }),
        this.prisma.client.erpVinculo.findMany({ where: { empresaId, erpEmpleado: { not: null } }, select: { erpEmpleado: true } }),
        this.deBaja(compania),
        this.deseadas(empresaId),
      ]);
      const vinculadas = new Set(vinculos.map((v) => v.erpEmpleado!));
      const delErp = new Map<string, typeof enErp>();
      let ajenas = 0;
      for (const x of enErp) {
        if (!vinculadas.has(x.employee)) continue;
        // Una cargada a mano no es de la app: no se adopta (al crear, la app avisa que ya hay una).
        if (x.owner !== usuario) {
          ajenas++;
          continue;
        }
        delErp.set(x.employee, [...(delErp.get(x.employee) ?? []), x]);
      }
      const actualDe = new Map(actuales.map((f) => [f.erpEmpleado, f]));
      const propuestas: Array<Fila & { dias: number }> = [];
      let otroDocumento = 0;
      for (const [empleado, docs] of delErp) {
        const quiere = deseadas.get(empleado)?.asignacion?.desde;
        const doc = docs.find((x) => x.from_date === quiere) ?? [...docs].sort((a, b) => b.from_date.localeCompare(a.from_date))[0]!;
        const dias = Number(doc.new_leaves_allocated);
        propuestas.push({
          erpEmpleado: empleado,
          erpAsignacion: doc.name,
          desde: new Date(`${doc.from_date}T00:00:00Z`),
          dias,
          huella: huellaAsignacion({ desde: doc.from_date, dias }),
          estado: 'enviada',
        });
        if (actualDe.get(empleado)?.erpAsignacion !== doc.name) otroDocumento++;
      }
      const propuestaDe = new Map(propuestas.map((p) => [p.erpEmpleado, p]));
      const { acciones, plan } = await this.planificar(empresaId, deBaja, propuestas);
      const fecha = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
      const cambios = acciones.map((a) => {
        if (a.tipo === 'anular') return { que: 'anular', persona: a.f.erpEmpleado, nombre: null, documento: a.f.erpAsignacion, erp: null, app: null };
        const p = propuestaDe.get(a.d.erpEmpleado);
        const erp = p ? { desde: fecha(p.desde), dias: p.dias } : null;
        const base = { persona: a.d.erpEmpleado, nombre: a.d.nombre, documento: p?.erpAsignacion ?? null, erp };
        if (a.tipo === 'revisar') return { que: 'revisar', ...base, app: null, motivo: PROBLEMAS_VACACION_ERP[a.d.problema!] };
        const app = { desde: a.d.asignacion.desde, dias: a.d.asignacion.dias };
        return { que: a.tipo === 'crear' ? 'crear' : a.tipo === 'actualizar' ? 'cambiar_dias' : 'inicio_distinto', ...base, app };
      });
      if (aplicar) {
        await this.prisma.client.$transaction([
          this.prisma.client.erpVacacion.deleteMany({ where: { empresaId } }),
          this.prisma.client.erpVacacion.createMany({
            data: propuestas.map((p) => ({
              empresaId,
              erpEmpleado: p.erpEmpleado,
              erpAsignacion: p.erpAsignacion,
              desde: p.desde,
              dias: p.dias,
              huella: p.huella,
              estado: 'enviada',
              ultimoError: null,
            })),
          }),
        ]);
        this.estado.pausaHasta = null;
      }
      // Asignaciones de la app que sobran: otra de la misma persona, o de alguien que ya no tiene saldo en la app.
      const usadas = new Set(propuestas.map((p) => p.erpAsignacion));
      const quiereAnular = new Set(acciones.filter((a) => a.tipo === 'anular').map((a) => (a.tipo === 'anular' ? a.f.erpAsignacion : null)));
      const sobrantes = [...delErp.values()]
        .flat()
        .filter((x) => !usadas.has(x.name) && !quiereAnular.has(x.name))
        .map((x) => ({ nombre: x.name, persona: x.employee, desde: x.from_date, dias: Number(x.new_leaves_allocated) }));
      return {
        sobrantes,
        enLaApp: actuales.length,
        enElErp: enErp.length,
        delErpCargadasAMano: ajenas,
        emparejadas: propuestas.length,
        apuntabanAOtroDocumento: otroDocumento,
        sinAsignacionEnElErp: actuales.filter((f) => f.erpAsignacion && !delErp.has(f.erpEmpleado)).length,
        plan,
        cambios,
      };
    } finally {
      this.enCurso = false;
    }
  }

  /** Anula en el ERP las asignaciones de "Vacación" que se decidio quitar (ADR-121): solo las de la app. */
  async anularSobrantes(empresaId: number, nombres: string[]) {
    const r = { anuladas: 0, saltadas: [] as Array<{ nombre: string; motivo: string }> };
    if (!nombres.length) return r;
    if (this.enCurso) throw new ConflictException('Los saldos de vacaciones se están mandando ahora: prueba en un momento');
    this.enCurso = true;
    try {
      const usuario = (this.usuarioErp ??= await this.erp.usuarioConectado());
      const anotadas = new Set(
        (await this.prisma.client.erpVacacion.findMany({ where: { empresaId, erpAsignacion: { in: nombres } }, select: { erpAsignacion: true } })).map((x) => x.erpAsignacion),
      );
      const docs = await this.erp.lista<{ name: string; employee: string; owner: string; docstatus: number }>(
        'Leave Allocation',
        ['name', 'employee', 'owner', 'docstatus'],
        [['name', 'in', nombres]],
        nombres.length,
      );
      for (const nombre of nombres) {
        const x = docs.find((d) => d.name === nombre);
        if (!x || x.docstatus === 2) r.saltadas.push({ nombre, motivo: 'ya no está vigente en el ERP' });
        else if (x.owner !== usuario) r.saltadas.push({ nombre, motivo: 'no la creó la app: no se toca' });
        else if (anotadas.has(nombre)) r.saltadas.push({ nombre, motivo: 'la app la tiene anotada' });
        else {
          try {
            await this.erp.anular('Leave Allocation', x.name, x.employee);
            r.anuladas++;
          } catch (e) {
            r.saltadas.push({ nombre, motivo: limpiar((e as Error).message) });
          }
        }
      }
      return r;
    } finally {
      this.enCurso = false;
    }
  }

  /** Para la pantalla: el plan, lo que esta en el ERP y los problemas por motivo. */
  async resumen(empresaId: number) {
    const [{ plan }, porEstado, motivos] = await Promise.all([
      this.deBajaDe(empresaId).then((bajas) => this.planificar(empresaId, bajas)),
      this.prisma.client.erpVacacion.groupBy({ by: ['estado'], where: { empresaId }, _count: { _all: true } }),
      this.prisma.client.erpVacacion.groupBy({
        by: ['estado', 'ultimoError'],
        where: { empresaId, estado: { in: ['error', 'revisar'] } },
        _count: { _all: true },
        orderBy: { _count: { erpEmpleado: 'desc' } },
        take: 20,
      }),
    ]);
    const cuenta = (e: string) => porEstado.find((x) => x.estado === e)?._count._all ?? 0;
    return {
      plan,
      enErp: cuenta('enviada'),
      revisar: cuenta('revisar'),
      errores: cuenta('error'),
      motivos: motivos.map((m) => ({ estado: m.estado, motivo: m.ultimoError, cantidad: m._count._all })),
      trabajador: {
        enCurso: this.enCurso,
        pausaHasta: this.estado.pausaHasta,
        ultimoError: this.estado.ultimoError,
        ultimaVuelta: this.estado.ultimaVuelta,
      },
    };
  }

  /**
   * El saldo de la app contra el del ERP, persona por persona (las que ya
   * tienen su asignacion alla). Una diferencia avisa que algo no coincide:
   * una licencia que no llego, o dias que el ERP cuenta distinto.
   */
  async comparar(empresaId: number, hoy: string) {
    const [deseadas, filas] = await Promise.all([
      this.deseadas(empresaId),
      this.prisma.client.erpVacacion.findMany({ where: { empresaId, estado: 'enviada' }, select: { erpEmpleado: true } }),
    ]);
    const salida: Array<{ erpEmpleado: string; nombre: string; app: number; erp: number | null; diferencia: number | null; error?: string }> = [];
    const cola = filas.map((f) => f.erpEmpleado);
    const trabajar = async () => {
      for (let e = cola.shift(); e; e = cola.shift()) {
        const d = deseadas.get(e);
        if (!d?.asignacion) continue;
        try {
          const erp = Math.round((await this.erp.saldoLicencia(e, TIPO_VACACION_ERP, hoy)) * 100) / 100;
          salida.push({ erpEmpleado: e, nombre: d.nombre, app: d.asignacion.saldo, erp, diferencia: Math.round((erp - d.asignacion.saldo) * 100) / 100 });
        } catch (err) {
          salida.push({ erpEmpleado: e, nombre: d.nombre, app: d.asignacion.saldo, erp: null, diferencia: null, error: limpiar((err as Error).message) });
        }
      }
    };
    await Promise.all([trabajar(), trabajar(), trabajar(), trabajar()]);
    salida.sort((a, b) => Math.abs(b.diferencia ?? 999) - Math.abs(a.diferencia ?? 999) || a.nombre.localeCompare(b.nombre));
    return {
      personas: salida.length,
      iguales: salida.filter((x) => x.diferencia === 0).length,
      distintas: salida.filter((x) => x.diferencia !== 0).length,
      detalle: salida,
    };
  }

  async reintentar(empresaId: number): Promise<number> {
    const r = await this.prisma.client.erpVacacion.deleteMany({ where: { empresaId, estado: { in: ['error', 'revisar'] } } });
    this.estado.pausaHasta = null;
    void this.tick();
    return r.count;
  }
}

function limpiar(mensaje: string): string {
  return mensaje.replace(/^Error:\s*/, '').slice(0, 500);
}
