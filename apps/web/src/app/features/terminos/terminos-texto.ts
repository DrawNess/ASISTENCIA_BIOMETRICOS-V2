import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { TerminosTexto as TerminosTextoDto } from '@asistencia/shared';
import { fechaLarga } from './terminos.service';

/** El texto de los términos por secciones, tal como lo sirve `GET /terminos` (ADR-084). */
@Component({
  selector: 'app-terminos-texto',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      font-size: 15px;
      line-height: 1.55;
      color: #25262b;
    }
    .tt-intro {
      margin: 12px 0 0;
    }
    h4 {
      margin: 18px 0 6px;
      font-size: 15px;
      font-weight: 900;
      color: #00123c;
    }
    p {
      margin: 0 0 8px;
    }
    ul {
      margin: 0 0 8px;
      padding-left: 20px;
    }
    li {
      margin: 0 0 4px;
    }
    table {
      border-collapse: collapse;
      width: 100%;
      margin: 6px 0 10px;
      font-size: 14px;
    }
    th,
    td {
      border: 1px solid #e8e6e1;
      padding: 6px 9px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #f1f3f8;
      color: #00123c;
    }
    .tt-pie {
      margin: 18px 0 0;
      font-size: 13px;
      color: #6e6d73;
    }
  `,
  template: `
    @if (texto(); as t) {
      <p class="tt-intro">{{ t.intro }}</p>
      @for (s of t.secciones; track s.titulo) {
        <h4>{{ s.titulo }}</h4>
        @for (p of s.parrafos ?? []; track $index) {
          <p>{{ p }}</p>
        }
        @if (s.items?.length) {
          <ul>
            @for (i of s.items; track $index) {
              <li>{{ i }}</li>
            }
          </ul>
        }
        @if (s.tabla; as tb) {
          <table>
            <thead>
              <tr>
                @for (c of tb.cabecera; track $index) {
                  <th>{{ c }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (f of tb.filas; track $index) {
                <tr>
                  @for (c of f; track $index) {
                    <td>{{ c }}</td>
                  }
                </tr>
              }
            </tbody>
          </table>
        }
      }
      <p class="tt-pie">{{ t.responsable }} · {{ t.contacto }} · Versión del {{ fechaLarga(t.version) }}</p>
    }
  `,
})
export class TerminosTexto {
  readonly texto = input.required<TerminosTextoDto | null>();
  protected readonly fechaLarga = fechaLarga;
}
