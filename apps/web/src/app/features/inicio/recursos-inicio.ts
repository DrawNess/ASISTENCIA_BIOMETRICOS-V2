import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import {
  etiquetaCategoria,
  tamanoLegible,
  type DocumentoDto,
} from '../configuracion/documentos-config';

/**
 * Recursos del costado: los documentos que me tocan (ADR-030) y los accesos
 * que no estan ya en la pantalla, cada uno con su caja de color.
 */
@Component({
  selector: 'app-recursos-inicio',
  imports: [RouterLink],
  templateUrl: './recursos-inicio.html',
  host: { style: 'display: contents' },
})
export class RecursosInicio implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  /** Manuales, politicas y formularios que me tocan (ADR-030). */
  private readonly documentos = signal<DocumentoDto[]>([]);
  readonly puedoSubirDocs = computed(() => this.auth.tiene('documentos.gestionar'));

  ngOnInit(): void {
    void this.api
      .get<DocumentoDto[]>('/documentos')
      .then((d) => this.documentos.set(d))
      .catch(() => undefined);
  }

  readonly recursos = computed(() => {
    const colorDoc: Record<string, { color: string; icono: string }> = {
      reglamento: { color: 'amarillo', icono: 'pi pi-verified' },
      politica: { color: 'amarillo', icono: 'pi pi-shield' },
      procedimiento: { color: 'naranja', icono: 'pi pi-list-check' },
      manual: { color: 'naranja', icono: 'pi pi-book' },
      formulario: { color: 'azul', icono: 'pi pi-file-edit' },
      otro: { color: 'azul', icono: 'pi pi-file' },
    };
    const docs = this.documentos().map((d) => ({
      clave: `doc-${d.id}`,
      texto: d.titulo,
      detalle: `${etiquetaCategoria(d.categoria)} · PDF · ${tamanoLegible(d.tamano)}`,
      href: `/api/v1/documentos/${d.id}/archivo` as string | null,
      ruta: null as string | null,
      params: null as Record<string, number> | null,
      ...(colorDoc[d.categoria] ?? colorDoc['otro']!),
    }));
    const accesos: Array<{
      clave: string;
      texto: string;
      detalle: string;
      href: string | null;
      ruta: string | null;
      params?: Record<string, number> | null;
      color: string;
      icono: string;
    }> = [];
    if (this.auth.tiene('configuracion.gestionar'))
      accesos.push({
        clave: 'organigrama',
        texto: 'Organigrama',
        detalle: 'Áreas, cargos y quién reporta a quién',
        href: null,
        ruta: '/configuracion',
        color: 'azul',
        icono: 'pi pi-sitemap',
      });
    // ?celular=1: la agenda abre directo el enlace para suscribirse desde el telefono
    accesos.push({
      clave: 'celular',
      texto: 'Agenda en mi celular',
      detalle: 'Tu agenda en el calendario del teléfono',
      href: null,
      ruta: '/agenda',
      params: { celular: 1 },
      color: 'verde',
      icono: 'pi pi-mobile',
    });
    if (this.auth.tiene('reportes.ver'))
      accesos.push({
        clave: 'reportes',
        texto: 'Reportes de mi equipo',
        detalle: 'Asistencia de tu equipo',
        href: null,
        ruta: '/reportes',
        color: 'violeta',
        icono: 'pi pi-chart-bar',
      });
    // El jefe de area no tiene Reportes: su gente, mes a mes, esta en el Timesheet (ADR-086)
    else if (this.auth.tiene('reportes.equipo'))
      accesos.push({
        clave: 'reportes',
        texto: 'Timesheet de mi equipo',
        detalle: 'El mes de tu gente, día por día',
        href: null,
        ruta: '/timesheet',
        color: 'violeta',
        icono: 'pi pi-calendar',
      });
    accesos.push({
      clave: 'ficha',
      texto: 'Mi ficha',
      detalle: 'Tus datos personales y de contacto',
      href: null,
      ruta: '/mi-perfil',
      color: 'azul',
      icono: 'pi pi-id-card',
    });
    return [...docs, ...accesos];
  });
}
