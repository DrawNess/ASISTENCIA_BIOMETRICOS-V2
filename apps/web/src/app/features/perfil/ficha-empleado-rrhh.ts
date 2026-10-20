import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FichaTrabajador } from './ficha-trabajador';
import { CelularPersona } from '../marcas-fuera/celular-persona';

/**
 * La pestaña "Ficha" de la página de una persona (2026-10-20, ADR-079): las marcas del celular y
 * las secciones de la ficha de RR.HH. (personales, contacto, laborales, bancarios, emergencia,
 * documentos). La cabecera (foto, datos clave) la pone la página. El :id viene de la ruta
 * padre (/empleados/:id).
 */
@Component({
  selector: 'app-ficha-empleado-rrhh',
  imports: [FichaTrabajador, CelularPersona],
  template: `
    <app-ficha-trabajador [empleadoId]="empleadoId" [sinCabecera]="true">
      <!-- Las marcas de hoy, las del celular del mes y desde qué celular marca (ADR-066) -->
      <app-celular-persona despuesDeCabecera [empleadoId]="empleadoId" />
    </app-ficha-trabajador>
  `,
})
export class FichaEmpleadoRrhh {
  readonly empleadoId = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));
}
