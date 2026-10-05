import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { SelectModule } from 'primeng/select';
import { AuthService } from '../../core/auth.service';
import { ApiService, type EmpleadoDto } from '../../core/api.service';
import { TIPOS_PERMISO, type CadenaDto, type PermisoDto } from './permiso-modelo';
import {
  NOMBRE_TIPO,
  diaCorto,
  diasCorridos,
  estiloTipo,
  fotoEmpleado,
  mesLargo,
  rangoFechas,
} from './permiso-vista';
import {
  dias as fmtDias,
  iniciales,
  type DetalleVacacionDto,
  type PreviaDto,
} from '../vacaciones/vacaciones-modelo';

/** Tipos que descuentan del saldo de vacacion (ADR-022). */
const TIPOS_VACACION = ['vacacion', 'a_cuenta_vacacion'];

/** Los mismos tipos de siempre, en el orden de la maqueta. */
const ORDEN_TIPO = Object.keys(NOMBRE_TIPO);

/** La línea de cada tarjeta de tipo: qué descuenta (maqueta-permiso-nuevo.html). */
const EXPLICACION: Record<string, string> = {
  permiso_goce: 'No descuenta vacaciones ni sueldo',
  permiso_sin_goce: 'Se descuenta del sueldo',
  licencia_medica: 'No descuenta vacaciones',
  otro: 'No descuenta vacaciones',
};

/** GET /agenda/ausencias: permisos aprobados de mi gente (solo jefe y RRHH tienen esa capa). */
interface AusenciaDto {
  meta: { permisoId: number; empleadoId: number; nombre: string; area: string | null; desde: string; hasta: string };
}

/** Un día del calendario del paso 3. */
interface DiaCal {
  fecha: string;
  dia: number;
  finde: boolean;
  hoy: boolean;
  elegido: boolean;
  inicio: boolean;
  fin: boolean;
  otraAusencia: boolean;
}

/**
 * Nueva solicitud v2 (maqueta-permiso-nuevo.html): cuatro pasos y un resumen
 * al costado. Pagina y no modal porque el texto importa — RRHH lo imprime
 * como respaldo — y un modal invita a escribir dos lineas apuradas.
 *
 * Mismo formulario, mismas validaciones y el mismo POST /permisos de antes.
 * La API guarda un rango (desde-hasta) y un solo "medio día": el calendario
 * elige un rango (primer toque desde, segundo hasta) y no días sueltos.
 */
@Component({
  selector: 'app-permiso-nuevo',
  imports: [RouterLink, ReactiveFormsModule, SelectModule],
  templateUrl: './permiso-nuevo.html',
})
export class PermisoNuevo implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly tipos = TIPOS_PERMISO;
  /** Que haria esta solicitud con el saldo de vacacion (solo tipos que descuentan). */
  readonly previa = signal<PreviaDto | null>(null);
  readonly calculandoPrevia = signal(false);
  readonly fmtDias = fmtDias;
  readonly cadena = signal<CadenaDto | null>(null);
  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly enviando = signal(false);
  readonly cargando = signal(true);
  /** Saldo de vacaciones de la persona elegida, para la tarjeta de tipo (antes de elegir fechas). */
  readonly saldo = signal<number | null>(null);
  /** Permisos aprobados de la gente del que pide (solo jefe/RRHH tienen esa capa). */
  readonly ausencias = signal<AusenciaDto[]>([]);
  readonly sinFoto = signal<ReadonlySet<number>>(new Set());
  /** Mes que muestra el calendario (año, mes 0-11). */
  readonly mes = signal(mesDe(new Date()));

  /** rrhh/admin pueden registrar el permiso por otra persona. */
  readonly esGestor = computed(() => this.auth.tiene('permisos.gestionar'));

  // Controles explicitos: el rango es un array y la forma de tupla del
  // FormBuilder lo confunde con [valor, validadores].
  readonly form = this.fb.group({
    empleadoId: this.fb.control<number | null>(null),
    tipo: this.fb.nonNullable.control('permiso_goce', Validators.required),
    rango: this.fb.control<Date[] | null>(null, Validators.required),
    medioDia: this.fb.nonNullable.control(false),
    motivo: this.fb.nonNullable.control('', [Validators.required, Validators.minLength(3)]),
    // Registro de RRHH (ADR-060): el documento que autorizo la vacacion.
    documento: this.fb.nonNullable.control<'formulario' | 'cronica' | 'otro'>('formulario'),
    documentoDetalle: this.fb.nonNullable.control(''),
  });

  readonly documentos = [
    { value: 'formulario', label: 'Formulario de solicitud de vacaciones' },
    { value: 'cronica', label: 'Crónica laboral' },
    { value: 'otro', label: 'Otro documento' },
  ];

  /** El formulario como señal: el resumen se actualiza con cada cambio. */
  readonly valor = signal(this.form.getRawValue());
  readonly valido = signal(false);

  /** Quien recibe la etapa 1. Sin jefe de area, arranca directo en RRHH. */
  readonly primerDestino = computed(() => {
    const c = this.cadena();
    if (!c) return null;
    const titular = c.jefes.find((j) => !j.esSuplente) ?? c.jefes[0] ?? null;
    if (!titular) return null;
    // Si el que aprueba es el jefe de un area de arriba, se dice cual.
    return {
      quien: titular,
      etapa: c.etapa ?? (c.apruebaVia ? `Jefe de ${c.apruebaVia.nombre}` : 'Jefe de area'),
    };
  });

  /**
   * Alta directa: RRHH registrando a otra persona. La API la crea ya aprobada
   * (caso V1), sin pasar por la cadena; el resumen lo dice en vez de "Le va a llegar a".
   */
  readonly altaDirecta = computed(() => {
    const id = this.valor().empleadoId;
    return this.esGestor() && !!id && id !== this.auth.usuario()?.empleadoId;
  });

  readonly esVacacion = computed(() => TIPOS_VACACION.includes(this.valor().tipo));

  /**
   * RRHH registra una vacacion de otra persona (ADR-060): una que ya se tomo
   * o que ya autorizo en papel. Queda aprobada, con su documento, y el saldo
   * no la frena (es un hecho); lo que diria la previa queda como aviso.
   */
  readonly registro = computed(() => this.altaDirecta() && this.esVacacion());

  /** La solicitud no se puede enviar si el saldo la frena; un registro de RRHH, solo si no hay dias habiles. */
  readonly bloqueada = computed(() => {
    const p = this.previa();
    if (this.registro()) return !!p?.aplica && (p.dias ?? 0) === 0;
    return (p?.bloqueos?.length ?? 0) > 0;
  });

  /** Paso 1: la persona elegida (o uno mismo), con su área. */
  readonly persona = computed(() => {
    const id = this.valor().empleadoId;
    if (id) {
      const e = this.empleados().find((x) => x.id === id);
      if (e) return { id: e.id, nombre: e.nombre, area: e.area?.nombre ?? null, yo: false };
    }
    const c = this.cadena();
    return c?.empleado
      ? { id: c.empleado.id, nombre: c.empleado.nombre, area: c.area?.nombre ?? null, yo: true }
      : null;
  });

  /** Paso 2: los tipos con su ícono y qué descuentan (opciones del desplegable). */
  readonly tarjetas = computed(() => {
    const saldo = this.saldo();
    const tuyo = !this.valor().empleadoId;
    const cuanto = saldo !== null ? ` (${fmtDias(saldo)} días)` : '';
    const orden = (v: string) => (ORDEN_TIPO.indexOf(v) + 1 || 99);
    return [...this.tipos].sort((x, y) => orden(x.value) - orden(y.value)).map((t) => {
      let linea = EXPLICACION[t.value] ?? '';
      if (t.value === 'vacacion') linea = `Descuenta de ${tuyo ? 'tu' : 'su'} saldo${cuanto}`;
      if (t.value === 'a_cuenta_vacacion') {
        linea = `Se descuenta de ${tuyo ? 'tus' : 'sus'} vacaciones${cuanto}`;
      }
      const e = estiloTipo(t.value);
      return { value: t.value, label: NOMBRE_TIPO[t.value] ?? t.label, icono: e.icono, fondo: e.fondo, color: e.color, linea };
    });
  });

  readonly tipoElegido = computed(() => this.tarjetas().find((t) => t.value === this.valor().tipo) ?? null);

  /** Los días elegidos: [desde, hasta] en texto ISO. */
  readonly elegidos = computed(() => {
    const r = this.valor().rango;
    const desde = r?.[0] ? iso(r[0]) : null;
    const hasta = r?.[1] ? iso(r[1]) : desde;
    return desde && hasta ? { desde, hasta } : null;
  });

  /** Quién más del área de la persona tiene un permiso aprobado (sin contarla a ella). */
  readonly otrasAusencias = computed(() => {
    const p = this.persona();
    if (!p) return [];
    return this.ausencias()
      .map((x) => x.meta)
      .filter((o) => o.empleadoId !== p.id && (!p.area || o.area === p.area));
  });

  /** Paso 3: el mes con los días elegidos y un punto donde falta alguien del área. */
  readonly calendario = computed(() => {
    const { a, m } = this.mes();
    const sel = this.elegidos();
    const otros = this.otrasAusencias();
    const hoy = iso(new Date());
    const vacios = (new Date(a, m, 1).getDay() + 6) % 7;
    const ultimo = new Date(a, m + 1, 0).getDate();
    const dias: DiaCal[] = [];
    for (let d = 1; d <= ultimo; d++) {
      const f = iso(new Date(a, m, d));
      const dow = new Date(a, m, d).getDay();
      const elegido = !!sel && f >= sel.desde && f <= sel.hasta;
      dias.push({
        fecha: f,
        dia: d,
        finde: dow === 0 || dow === 6,
        hoy: f === hoy,
        elegido,
        inicio: elegido && f === sel?.desde,
        fin: elegido && f === sel?.hasta,
        otraAusencia: otros.some((o) => f >= o.desde && f <= o.hasta),
      });
    }
    return { titulo: mesLargo(a, m), vacios: Array.from({ length: vacios }), dias };
  });

  /** Las ausencias que caen en los días elegidos, para el aviso del resumen. */
  readonly ausentesEnFechas = computed(() => {
    const sel = this.elegidos();
    if (!sel) return [];
    return this.otrasAusencias()
      .filter((o) => o.desde <= sel.hasta && o.hasta >= sel.desde)
      .map((o) => {
        const d = o.desde > sel.desde ? o.desde : sel.desde;
        const h = o.hasta < sel.hasta ? o.hasta : sel.hasta;
        return {
          id: o.permisoId,
          nombre: o.nombre,
          cuando: d === h ? `el ${diaCorto(d).toLowerCase()}` : `del ${rangoFechas(d, h)}`,
        };
      });
  });

  /** Con días en el medio, las etiquetas dicen "Desde" y "Hasta" (se elige un rango, no días sueltos). */
  readonly rangoLargo = computed(() => {
    const s = this.elegidos();
    return !!s && diasCorridos(s.desde, s.hasta, false) > 2;
  });

  /** Resumen: "Lun 6 oct", "Lun 6 y Mar 7 oct" o "6 – 18 sep 2026". */
  readonly diasTexto = computed(() => {
    const sel = this.elegidos();
    if (!sel) return null;
    if (sel.desde === sel.hasta) return diaCorto(sel.desde);
    if (diasCorridos(sel.desde, sel.hasta, false) === 2) {
      const [a, b] = [diaCorto(sel.desde), diaCorto(sel.hasta)];
      // "Lun 6 oct" + "Mar 7 oct" -> "Lun 6 y Mar 7 oct" si es el mismo mes
      return a.slice(-3) === b.slice(-3) ? `${a.slice(0, -4)} y ${b}` : `${a} y ${b}`;
    }
    return rangoFechas(sel.desde, sel.hasta);
  });

  /** Total: días corridos; medio día vale 0,5 solo si es un día (igual que el saldo). */
  readonly total = computed(() => {
    const sel = this.elegidos();
    if (!sel) return null;
    const n = diasCorridos(sel.desde, sel.hasta, this.valor().medioDia);
    return { texto: fmtDias(n), unidad: n === 0.5 ? 'día (medio día)' : n === 1 ? 'día' : 'días' };
  });

  readonly tipoNombre = computed(() => {
    const v = this.valor().tipo;
    return NOMBRE_TIPO[v] ?? this.tipos.find((t) => t.value === v)?.label ?? v;
  });

  readonly largoMotivo = computed(() => this.valor().motivo.trim().length);

  readonly puedeEnviar = computed(() => this.valido() && !this.bloqueada() && !this.enviando());

  readonly diaCorto = diaCorto;
  readonly iniciales = iniciales;
  readonly foto = fotoEmpleado;

  async ngOnInit(): Promise<void> {
    // Desde "Vacaciones" se llega con el tipo (y, para RRHH, la persona) ya elegidos.
    const qp = this.route.snapshot.queryParamMap;
    const tipo = qp.get('tipo');
    if (tipo && TIPOS_PERMISO.some((t) => t.value === tipo)) this.form.controls.tipo.setValue(tipo);
    const empleadoId = Number(qp.get('empleadoId'));
    if (empleadoId && this.esGestor()) this.form.controls.empleadoId.setValue(empleadoId);
    this.sincronizar();

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.sincronizar());
    // Cada cambio de tipo, fechas, medio dia o persona recalcula la previa.
    this.form.valueChanges
      .pipe(debounceTime(250), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => void this.actualizarPrevia());

    try {
      const tareas: Promise<unknown>[] = [this.cargarCadena()];
      if (this.esGestor()) {
        tareas.push(this.api.get<EmpleadoDto[]>('/empleados').then((e) => this.empleados.set(e)));
      }
      await Promise.all(tareas);
    } finally {
      this.cargando.set(false);
    }
    void this.cargarSaldo();
    void this.cargarAusencias();
  }

  private sincronizar(): void {
    this.valor.set(this.form.getRawValue());
    this.valido.set(this.form.valid);
  }

  /** Al cambiar de empleado (caso gestor), la cadena, el saldo y las ausencias cambian con el. */
  async cambiarPersona(): Promise<void> {
    await this.cargarCadena();
    void this.cargarSaldo();
    void this.cargarAusencias();
  }

  async cargarCadena(): Promise<void> {
    const empleadoId = this.form.controls.empleadoId.value;
    this.cadena.set(
      await this.api.get<CadenaDto>('/permisos/cadena', empleadoId ? { empleadoId } : undefined),
    );
  }

  /** El saldo de la persona: el propio, o el de otra si RRHH la eligió (los endpoints de Vacaciones). */
  private async cargarSaldo(): Promise<void> {
    const empleadoId = this.form.controls.empleadoId.value;
    try {
      const d = empleadoId
        ? await this.api.get<DetalleVacacionDto>(`/vacaciones/${empleadoId}`)
        : await this.api.get<{ vinculado: boolean } & DetalleVacacionDto>('/vacaciones/mias');
      this.saldo.set('vinculado' in d && !d.vinculado ? null : d.resumen.saldo);
    } catch {
      this.saldo.set(null);
    }
  }

  /** Permisos aprobados del mes visible (la capa del jefe en la agenda); un trabajador no la tiene. */
  private async cargarAusencias(): Promise<void> {
    const { a, m } = this.mes();
    const desde = iso(new Date(a, m, 1));
    const hasta = iso(new Date(a, m + 1, 0));
    this.ausencias.set(
      await this.api.get<AusenciaDto[]>('/agenda/ausencias', { desde, hasta }).catch(() => []),
    );
  }

  /** Pide al backend los dias habiles, el saldo resultante y los avisos. */
  async actualizarPrevia(): Promise<void> {
    const v = this.form.getRawValue();
    const desde = v.rango?.[0];
    if (!TIPOS_VACACION.includes(v.tipo) || !desde) {
      this.previa.set(null);
      return;
    }
    const hasta = v.rango?.[1] ?? desde;
    this.calculandoPrevia.set(true);
    try {
      this.previa.set(
        await this.api.get<PreviaDto>('/vacaciones/previa', {
          tipo: v.tipo,
          desde: iso(desde),
          hasta: iso(hasta),
          medioDia: v.medioDia ? '1' : '0',
          ...(this.esGestor() && v.empleadoId ? { empleadoId: v.empleadoId } : {}),
        }),
      );
    } catch {
      this.previa.set(null);
    } finally {
      this.calculandoPrevia.set(false);
    }
  }

  moverMes(delta: number): void {
    this.mes.update(({ a, m }) => mesDe(new Date(a, m + delta, 1)));
    void this.cargarAusencias();
  }

  /**
   * Elegir días: el primer toque marca el día, el segundo cierra el rango
   * (hacia adelante o hacia atrás) y un tercero empieza de nuevo. Tocar el
   * único día elegido lo quita.
   */
  elegirDia(f: string): void {
    const c = this.form.controls.rango;
    const actual = c.value;
    const dia = desdeIso(f);
    if (!actual?.[0] || actual[1]) {
      c.setValue([dia]);
    } else {
      const desde = iso(actual[0]);
      if (f === desde) c.setValue(null);
      else c.setValue(f > desde ? [actual[0], dia] : [dia, actual[0]]);
    }
    c.markAsTouched();
  }

  /** Quitar "desde" deja solo el último día; quitar "hasta", solo el primero. */
  quitar(cual: 'desde' | 'hasta'): void {
    const sel = this.elegidos();
    const c = this.form.controls.rango;
    c.markAsTouched();
    if (!sel || sel.desde === sel.hasta) {
      c.setValue(null);
      return;
    }
    c.setValue([desdeIso(cual === 'desde' ? sel.hasta : sel.desde)]);
  }

  elegirTipo(valor: string): void {
    this.form.controls.tipo.setValue(valor);
  }

  sinFotoDe(id: number): void {
    this.sinFoto.update((s) => new Set(s).add(id));
  }

  nombre(u: { nombreCompleto: string | null; email: string }): string {
    return u.nombreCompleto?.trim() || u.email;
  }

  inicialesDe(u: { nombreCompleto: string | null; email: string }): string {
    const partes = this.nombre(u)
      .split(/[\s.@]+/)
      .filter(Boolean);
    return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
  }

  async enviar(): Promise<void> {
    if (this.bloqueada()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const rango = v.rango ?? [];
    const desde = rango[0];
    if (!desde) return;
    const hasta = rango[1] ?? desde;

    this.enviando.set(true);
    try {
      const creado = await this.api.post<PermisoDto>('/permisos', {
        tipo: v.tipo,
        fechaDesde: iso(desde),
        fechaHasta: iso(hasta),
        medioDia: v.medioDia,
        motivo: v.motivo.trim(),
        ...(this.esGestor() && v.empleadoId ? { empleadoId: v.empleadoId } : {}),
        ...(this.registro()
          ? { documento: v.documento, ...(v.documentoDetalle.trim() ? { documentoDetalle: v.documentoDetalle.trim() } : {}) }
          : {}),
      });
      this.toast.add({
        severity: 'success',
        summary: this.registro() ? 'Vacación registrada' : 'Solicitud enviada',
        detail: 'Podes seguir su avance desde acá',
      });
      await this.router.navigate(['/permisos', creado.id]);
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({
        severity: 'error',
        summary: 'No se pudo enviar',
        detail: msg ?? 'Revisá los datos e intentá de nuevo',
      });
    } finally {
      this.enviando.set(false);
    }
  }
}

function mesDe(d: Date): { a: number; m: number } {
  return { a: d.getFullYear(), m: d.getMonth() };
}

/** Fecha local sin desplazar por zona horaria (el rango es de calendario). */
function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function desdeIso(f: string): Date {
  return new Date(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10)));
}
