import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import type { TerminosAceptacionDto, TerminosTexto as TerminosTextoDto } from '@asistencia/shared';
import { TerminosService, type VideoDatos, fechaHora, fechaLarga } from './terminos.service';
import { TerminosTexto } from './terminos-texto';

/**
 * La tarjeta "Términos y privacidad" del perfil (ADR-084): en Mi perfil lo
 * propio; en la página de la persona, para RR.HH. (`fichas.gestionar`), si ya
 * aceptó y cuándo. Desde aquí se releen los términos y se ve el video.
 */
@Component({
  selector: 'app-terminos-card',
  imports: [DialogModule, ButtonModule, TerminosTexto],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
    }
    .tc-estado {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      margin-top: 10px;
      font-size: 13.5px;
      line-height: 1.45;
    }
    .tc-ico {
      flex: none;
      width: 26px;
      height: 26px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-size: 12px;
    }
    .tc-ok {
      background: #dff3e5;
      color: #1f7a3a;
    }
    .tc-falta {
      background: #fff1bf;
      color: #8a6b00;
    }
    .tc-gris {
      background: #eceef3;
      color: #6e6d73;
    }
    .tc-estado b {
      color: #00123c;
    }
    .tc-estado span {
      color: #6e6d73;
    }
    .tc-links {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      margin-top: 12px;
    }
    .tc-video {
      display: block;
      width: 100%;
      max-width: 360px;
      aspect-ratio: 9 / 16;
      margin: 0 auto;
      border-radius: 12px;
      background: #000;
    }
  `,
  template: `
    @if (!oculto()) {
      <section class="fa-card">
        <h3>Términos y privacidad</h3>
        @if (estado(); as e) {
          <div class="tc-estado">
            @if (e.aceptacion; as a) {
              <i class="tc-ico tc-ok pi pi-check"></i>
              <div>
                <b>Aceptados</b><br />
                <span>{{ fechaHora(a.aceptado) }} · desde {{ a.cliente === 'movil' ? 'la app' : 'la web' }}<br />Versión del {{ fechaLarga(a.version) }}</span>
              </div>
            } @else if (!e.conCuenta) {
              <i class="tc-ico tc-gris pi pi-user"></i>
              <div>
                <b>Sin cuenta todavía</b><br />
                <span>Los aceptará cuando tenga usuario y entre por primera vez.</span>
              </div>
            } @else {
              <i class="tc-ico tc-falta pi pi-clock"></i>
              <div>
                <b>{{ propio() ? 'Todavía no los aceptas' : 'Todavía no los acepta' }}</b><br />
                <span>{{ propio() ? 'Te aparecerán al entrar a la web o a la app.' : 'Le aparecerán la próxima vez que entre a la web o a la app.' }}</span>
              </div>
            }
          </div>
        } @else {
          <p class="fa-nota">Cargando…</p>
        }
        <div class="tc-links">
          <button type="button" class="fa-lnk" (click)="leer()"><i class="pi pi-file"></i> Leer los términos</button>
          @if (video()) {
            <button type="button" class="fa-lnk" (click)="verVideo.set(true)"><i class="pi pi-play"></i> Ver el video</button>
          }
        </div>
      </section>

      <p-dialog header="Términos de uso y aviso de privacidad" [visible]="leyendo()" (visibleChange)="leyendo.set($event)" [modal]="true" [draggable]="false" appendTo="body" [style]="{ width: '60rem', maxWidth: '96vw' }">
        @if (texto(); as t) {
          <app-terminos-texto [texto]="t" />
        } @else {
          <p class="text-gx-muted text-sm">Cargando…</p>
        }
        <ng-template #footer>
          <p-button label="Cerrar" severity="secondary" [text]="true" (onClick)="leyendo.set(false)" />
        </ng-template>
      </p-dialog>

      @if (video(); as v) {
        <p-dialog header="Antes de empezar" [visible]="verVideo()" (visibleChange)="verVideo.set($event)" [modal]="true" [draggable]="false" appendTo="body" [style]="{ width: '30rem', maxWidth: '96vw' }">
          @if (verVideo()) {
            <video class="tc-video" controls autoplay playsinline [src]="v.src" [attr.poster]="v.poster"></video>
          }
        </p-dialog>
      }
    }
  `,
})
export class TerminosCard {
  private readonly terminos = inject(TerminosService);

  /** La persona que mira RR.HH.; sin esto, es lo propio. */
  readonly empleadoId = input<number | null>(null);
  readonly propio = computed(() => this.empleadoId() === null);

  readonly estado = signal<{ aceptacion: TerminosAceptacionDto | null; conCuenta: boolean } | null>(null);
  readonly oculto = signal(false);
  readonly texto = signal<TerminosTextoDto | null>(null);
  readonly leyendo = signal(false);
  readonly verVideo = signal(false);
  readonly video = signal<VideoDatos | null>(null);
  protected readonly fechaHora = fechaHora;
  protected readonly fechaLarga = fechaLarga;

  constructor() {
    effect(() => {
      const id = this.empleadoId();
      untracked(() => void this.cargar(id));
    });
  }

  private async cargar(empleadoId: number | null): Promise<void> {
    this.estado.set(null);
    this.oculto.set(false);
    try {
      if (empleadoId === null) {
        const r = await this.terminos.estado();
        this.texto.set(r.texto);
        this.estado.set({ aceptacion: r.aceptacion, conCuenta: true });
      } else {
        const r = await this.terminos.dePersona(empleadoId);
        this.estado.set({ aceptacion: r.aceptacion, conCuenta: r.conCuenta });
      }
    } catch {
      // Sin permiso (un jefe mirando la página de la persona): la tarjeta no va.
      this.oculto.set(true);
      return;
    }
    void this.terminos.videoDatos().then((v) => this.video.set(v));
  }

  async leer(): Promise<void> {
    this.leyendo.set(true);
    if (this.texto()) return;
    try {
      this.texto.set((await this.terminos.estado()).texto);
    } catch {
      this.leyendo.set(false);
    }
  }
}
