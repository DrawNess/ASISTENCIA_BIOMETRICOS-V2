import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { TagModule } from 'primeng/tag';
import { ROL_LABEL, type Rol } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';

interface JefeDto {
  usuarioId: number;
  esSuplente: boolean;
  usuario: { id: number; nombreCompleto: string | null; email: string; rol: Rol };
}
interface AreaDto {
  id: number;
  nombre: string;
  color: string | null;
  jefes: JefeDto[];
  _count: { empleados: number };
}
interface Candidato {
  id: number;
  nombreCompleto: string | null;
  email: string;
  rol: Rol;
}

const PALETA = ['#004ab1', '#29a8e0', '#21b0a0', '#f5c33b', '#f28c38', '#6abf69', '#8b7fd4'];

@Component({
  selector: 'app-areas-config',
  imports: [
    ReactiveFormsModule,
    FormsModule,
    TableModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    CheckboxModule,
    TagModule,
  ],
  templateUrl: './areas-config.html',
})
export class AreasConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);

  readonly areas = signal<AreaDto[]>([]);
  readonly candidatos = signal<Candidato[]>([]);
  readonly cargando = signal(true);
  readonly paleta = PALETA;

  labelRol(rol: string): string {
    return ROL_LABEL[rol as Rol] ?? rol;
  }

  readonly modalArea = signal(false);
  readonly editandoArea = signal<AreaDto | null>(null);
  readonly modalJefes = signal<AreaDto | null>(null);
  readonly nuevoJefe = signal<number | null>(null);
  readonly nuevoSuplente = signal(false);

  readonly formArea = this.fb.nonNullable.group({
    nombre: ['', Validators.required],
    color: PALETA[0]!,
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [areas, candidatos] = await Promise.all([
        this.api.get<AreaDto[]>('/config/areas-jefes'),
        this.api.get<Candidato[]>('/config/candidatos-jefe'),
      ]);
      this.areas.set(areas);
      this.candidatos.set(candidatos);
      const abierta = this.modalJefes();
      if (abierta) this.modalJefes.set(areas.find((a) => a.id === abierta.id) ?? null);
    } finally {
      this.cargando.set(false);
    }
  }

  nuevaArea(): void {
    this.editandoArea.set(null);
    this.formArea.reset({ nombre: '', color: PALETA[0]! });
    this.modalArea.set(true);
  }

  editarArea(a: AreaDto): void {
    this.editandoArea.set(a);
    this.formArea.reset({ nombre: a.nombre, color: a.color ?? PALETA[0]! });
    this.modalArea.set(true);
  }

  /** Borra un area. El backend rechaza si todavia tiene empleados. */
  async borrarArea(a: { id: number; nombre: string }): Promise<void> {
    if (!confirm(`Borrar el area "${a.nombre}"? Esta accion no se puede deshacer.`)) return;
    try {
      await this.api.del(`/areas/${a.id}`);
      this.toast.add({ severity: 'success', summary: 'Area borrada' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'warn', summary: 'No se pudo borrar', detail: msg(e), life: 6000 });
    }
  }

  async guardarArea(): Promise<void> {
    if (this.formArea.invalid) return;
    const v = this.formArea.getRawValue();
    const a = this.editandoArea();
    try {
      if (a) await this.api.patch(`/areas/${a.id}`, v);
      else await this.api.post('/areas', v);
      this.modalArea.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  candidatosLibres(): Candidato[] {
    const area = this.modalJefes();
    const asignados = new Set(area?.jefes.map((j) => j.usuarioId));
    return this.candidatos().filter((c) => !asignados.has(c.id));
  }

  async agregarJefe(): Promise<void> {
    const area = this.modalJefes();
    const usuarioId = this.nuevoJefe();
    if (!area || !usuarioId) return;
    try {
      await this.api.post(`/config/areas/${area.id}/jefes`, {
        usuarioId,
        esSuplente: this.nuevoSuplente(),
      });
      this.nuevoJefe.set(null);
      this.nuevoSuplente.set(false);
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  async quitarJefe(usuarioId: number): Promise<void> {
    const area = this.modalJefes();
    if (!area) return;
    try {
      await this.api.del(`/config/areas/${area.id}/jefes/${usuarioId}`);
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
