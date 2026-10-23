import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import type { TerminosTexto as TerminosTextoDto } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Avatar } from '../../core/avatar';
import { EncuadreFoto } from '../anuncios/encuadre-foto';
import { cargarImagen, recortarConEncuadre } from '../perfil/ficha-trabajador';
import { TerminosService, type VideoDatos } from './terminos.service';
import { TerminosTexto } from './terminos-texto';

type Paso = 1 | 2 | 3;

/**
 * "Antes de empezar" (ADR-084): al primer ingreso, un diálogo que no se cierra
 * hasta aceptar. Tres pasos: qué hace la app con tus datos (y el video, si
 * descargas/app.json lo nombra), los términos completos (hay que llegar al
 * final y marcar la casilla) y la foto de perfil (se puede dejar para después).
 * Una sola vez por persona: si ya aceptó en la app, aquí no aparece.
 */
@Component({
  selector: 'app-terminos-dialogo',
  imports: [FormsModule, DialogModule, ButtonModule, CheckboxModule, TerminosTexto, Avatar, EncuadreFoto],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .td-pasos {
      display: flex;
      gap: 14px;
      align-items: center;
      margin: 0 0 18px;
      padding: 14px 18px;
      border-radius: 14px;
      background: #f4f6fb;
      font-size: 15px;
      font-weight: 800;
      color: #6e6d73;
    }
    .td-pasos span {
      display: flex;
      align-items: center;
      gap: 10px;
      white-space: nowrap;
    }
    .td-n {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-style: normal;
      font-size: 14px;
      background: #e3e6ee;
      color: #6e6d73;
    }
    .td-on {
      color: #00123c;
    }
    .td-on .td-n {
      background: #0b4db5;
      color: #fff;
    }
    .td-ok .td-n {
      background: #dff3e5;
      color: #1f7a3a;
    }
    .td-sep {
      flex: 1;
      height: 2px;
      border-radius: 1px;
      background: #dfe3ec;
    }
    .td-intro {
      margin: 0 0 16px;
      font-size: 16px;
      line-height: 1.5;
    }
    /* paso 1: tres puntos a cada lado y el video en el centro; sin video, los seis en dos columnas */
    .td-p1 {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      gap: 44px;
      align-items: center;
    }
    .td-p1-solo {
      grid-template-columns: 1fr 1fr;
    }
    .td-lista {
      display: grid;
      grid-template-columns: 1fr;
      gap: 26px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .td-lista li {
      display: flex;
      gap: 14px;
      align-items: flex-start;
      font-size: 15px;
      line-height: 1.5;
      color: #25262b;
    }
    .td-lista li > i {
      flex: none;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: #e3edff;
      color: #0b4db5;
      display: grid;
      place-items: center;
      font-size: 17px;
      margin-top: 1px;
    }
    .td-lista b {
      display: block;
      color: #00123c;
      font-weight: 900;
    }
    .td-video {
      display: block;
      height: min(600px, 64vh);
      width: auto;
      aspect-ratio: 9 / 16;
      border-radius: 18px;
      background: #00123c;
    }
    .td-caja {
      height: 26rem;
      overflow: auto;
      border: 1px solid #e8e6e1;
      border-radius: 12px;
      padding: 4px 18px 14px;
      background: #fafaf8;
    }
    .td-pista {
      margin: 12px 0 0;
      display: flex;
      gap: 6px;
      align-items: center;
      font-size: 14px;
      color: #6e6d73;
    }
    .td-pista-ok {
      color: #1f7a3a;
    }
    .td-acepta {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 12px 0 0;
      font-size: 14px;
      cursor: pointer;
    }
    .td-foto {
      display: grid;
      grid-template-columns: 240px 1fr;
      gap: 40px;
      align-items: center;
    }
    .td-foto-hoy {
      text-align: center;
    }
    .td-foto-hoy p {
      margin: 10px 0 0;
      font-size: 13px;
    }
    .td-foto-texto {
      margin: 0;
      font-size: 15px;
      line-height: 1.5;
      color: #25262b;
    }
    /* las dos tarjetas son cuadradas, como las fotos que muestran; se achican en pantallas bajas */
    .td-ej {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, min(400px, 50vh)));
      gap: 20px;
      margin-top: 18px;
    }
    .td-ej > div {
      aspect-ratio: 1;
      border-radius: 16px;
      padding: 20px;
      border: 1px solid #e8e6e1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      font-size: 14.5px;
      line-height: 1.45;
      text-align: center;
    }
    .td-ej-ok {
      border-color: #bfe3c9 !important;
      background: #f2fbf4;
    }
    .td-ej-no {
      border-color: #f3c8c8 !important;
      background: #fff5f5;
    }
    .td-ej b {
      font-size: 15px;
      margin-top: 4px;
    }
    .td-ej-ok b {
      color: #1f7a3a;
    }
    .td-ej-no b {
      color: #b03030;
    }
    /* los ejemplos son fotos: cuadradas, como el archivo que subes; redonda se ve después, en el avatar */
    .td-cara {
      display: block;
      width: 190px;
      height: 190px;
      border-radius: 14px;
      position: relative;
      overflow: hidden;
    }
    .td-ej-ok .td-cara {
      background: #dfe7f3;
    }
    .td-ej-no .td-cara {
      background: #3a2d4a;
    }
    .td-cara::before {
      content: '';
      position: absolute;
      left: 50%;
      top: 18%;
      width: 68px;
      height: 68px;
      border-radius: 50%;
      background: #c7a07a;
      transform: translateX(-50%);
    }
    .td-cara::after {
      content: '';
      position: absolute;
      left: 50%;
      top: 60%;
      width: 142px;
      height: 115px;
      border-radius: 50% 50% 0 0;
      background: #2a4a8a;
      transform: translateX(-50%);
    }
    .td-ej-no .td-cara::before {
      transform: translateX(-50%) rotate(-18deg) translate(-42px, 12px);
      width: 56px;
      height: 56px;
    }
    .td-ej-no .td-cara::after {
      background: #c0392b;
      transform: translateX(-50%) rotate(-18deg) translate(-42px, 12px);
      width: 116px;
    }
    .td-error {
      color: #b03030;
    }
    .td-lnk {
      border: 0;
      background: none;
      padding: 0;
      font: inherit;
      font-weight: 800;
      color: #0b4db5;
      cursor: pointer;
    }
    @media (max-width: 900px) {
      .td-p1,
      .td-lista,
      .td-foto,
      .td-ej {
        grid-template-columns: 1fr;
      }
      .td-ej > div {
        aspect-ratio: auto;
      }
      .td-pasos {
        gap: 8px;
        padding: 10px 12px;
        font-size: 13px;
      }
      .td-video {
        height: auto;
        width: 100%;
        max-width: 260px;
        margin: 0 auto;
        margin: 0 auto;
      }
      .td-caja {
        height: 20rem;
      }
    }
  `,
  template: `
    <p-dialog
      header="Antes de empezar"
      [visible]="visible()"
      [modal]="true"
      [closable]="false"
      [closeOnEscape]="false"
      [draggable]="false"
      [style]="{ width: '88rem', maxWidth: '96vw' }"
    >
      <div class="td-pasos" aria-label="Pasos">
        @for (p of pasosLista(); track p.n) {
          <span [class.td-on]="paso() === p.n" [class.td-ok]="paso() > p.n">
            <i class="td-n">
              @if (paso() > p.n) {
                <i class="pi pi-check" style="font-size: 13px"></i>
              } @else {
                {{ p.n }}
              }
            </i>
            {{ p.t }}
          </span>
          @if (!$last) {
            <i class="td-sep"></i>
          }
        }
      </div>

      @switch (paso()) {
        @case (1) {
          <p class="text-gx-muted td-intro">
            Antes de usar Gemmatex Asistencia, mira qué hace con tus datos, en el celular y en la web, y qué no. Después lees y aceptas los términos. Es una sola vez.
          </p>
          <div class="td-p1" [class.td-p1-solo]="!video()">
            <ul class="td-lista">
              <li><i class="pi pi-map-marker"></i><div><b>Tu ubicación, solo al marcar</b>Nunca en segundo plano ni con la app cerrada. Sirve para que tu jefe acepte tu marca.</div></li>
              <li><i class="pi pi-camera"></i><div><b>La foto al marcar afuera</b>La ven tú y quien revisa tu marca. Se borra a los 90 días.</div></li>
              <li><i class="pi pi-shield"></i><div><b>Tu huella no sale del celular</b>La verifica tu celular. La app no la recibe ni la guarda.</div></li>
            </ul>
            @if (video(); as v) {
              <video class="td-video" controls playsinline preload="metadata" [src]="v.src" [attr.poster]="v.poster"></video>
            }
            <ul class="td-lista">
              <li><i class="pi pi-bell"></i><div><b>Notificaciones</b>Aprobaciones, anuncios y recordatorios. Las puedes apagar.</div></li>
              <li><i class="pi pi-ban"></i><div><b>Lo que no tocamos</b>Tus contactos, mensajes, llamadas, el micrófono ni tus fotos.</div></li>
              <li><i class="pi pi-users"></i><div><b>Quién ve tus datos</b>Tú, tu jefe y RR.HH. A la planilla, para pagarte. Fuera de la empresa, nadie.</div></li>
            </ul>
          </div>
        }
        @case (2) {
          <p class="text-gx-muted td-intro">Lee los términos de uso y el aviso de privacidad hasta el final y acéptalos. Después los encuentras en Mi perfil.</p>
          <div #caja class="td-caja" (scroll)="revisarFinal()">
            @if (texto(); as t) {
              <app-terminos-texto [texto]="t" />
            } @else if (errorTexto(); as e) {
              <p class="td-error">{{ e }} <button type="button" class="td-lnk" (click)="cargarTexto()">Reintentar</button></p>
            } @else {
              <p class="text-gx-muted">Cargando…</p>
            }
          </div>
          <p class="td-pista" [class.td-pista-ok]="llegoAlFinal()">
            <i class="pi" [class.pi-arrow-down]="!llegoAlFinal()" [class.pi-check-circle]="llegoAlFinal()"></i>
            {{ llegoAlFinal() ? 'Llegaste al final. Marca la casilla para aceptar.' : 'Lee hasta el final para poder aceptar.' }}
          </p>
          <label class="td-acepta">
            <p-checkbox [ngModel]="acepta()" (ngModelChange)="acepta.set($event)" [binary]="true" [disabled]="!llegoAlFinal()" inputId="td-acepta" />
            <span>Leí y acepto los términos de uso y el aviso de privacidad.</span>
          </label>
        }
        @case (3) {
          <p class="text-gx-muted td-intro">Listo, gracias. Un paso más: tu foto de perfil. La ven tus compañeros en los anuncios, en el equipo y en tu credencial.</p>
          <div class="td-foto">
            <div class="td-foto-hoy">
              <app-avatar [nombre]="nombre()" [fotoUrl]="auth.usuario()?.fotoUrl" [tam]="200" />
              <p class="text-gx-muted">{{ auth.usuario()?.fotoUrl ? 'Así te ven hoy.' : 'Así te ven hoy: solo tus iniciales.' }}</p>
            </div>
            <div>
              <p class="td-foto-texto">Una foto tuya, reciente, de frente y con la cara visible, con estilo profesional o corporativo. RR.HH. puede pedirte cambiarla si no cumple con esto.</p>
              <div class="td-ej">
                <div class="td-ej-ok"><i class="td-cara"></i><b><i class="pi pi-check"></i> Así sí</b>De frente, cara visible, fondo sencillo, con luz.</div>
                <div class="td-ej-no"><i class="td-cara"></i><b><i class="pi pi-times"></i> Así no</b>Selfie de fiesta, lentes oscuros, de lejos o con más personas.</div>
              </div>
            </div>
          </div>
          <input #archivo type="file" accept="image/jpeg,image/png,image/webp" class="hidden" aria-label="Subir mi foto" (change)="elegirFoto($event)" />
        }
      }

      <ng-template #footer>
        @switch (paso()) {
          @case (1) {
            <p-button label="Siguiente: los términos" icon="pi pi-arrow-right" (onClick)="irA(2)" />
          }
          @case (2) {
            <p-button label="Atrás" severity="secondary" [text]="true" (onClick)="irA(1)" />
            <p-button label="Acepto y continuar" icon="pi pi-check" [disabled]="!puedeAceptar()" [loading]="aceptando()" (onClick)="aceptar()" />
          }
          @case (3) {
            <p-button label="Después, desde Mi perfil" severity="secondary" [text]="true" (onClick)="cerrar()" />
            <p-button label="Subir mi foto" icon="pi pi-camera" [loading]="subiendoFoto()" (onClick)="elegirArchivo()" />
          }
        }
      </ng-template>
    </p-dialog>

    <!-- El encuadre de la foto, igual que en Mi perfil -->
    <p-dialog header="Encuadrar la foto" [visible]="encuadrando() !== null" (visibleChange)="!$event && cancelarEncuadre()" [modal]="true" [draggable]="false" appendTo="body" [style]="{ width: '26rem', maxWidth: '94vw' }">
      @if (encuadrando(); as en) {
        <p class="text-gx-muted mb-3 text-sm">Arrastra la foto para centrar la cara y acércala si hace falta. Así se va a ver en la barra, el Inicio y el tablón.</p>
        <app-encuadre-foto [src]="en.src" [(valor)]="valorEncuadre" [cuadrado]="true" />
      }
      <ng-template #footer>
        <p-button label="Cancelar" severity="secondary" [text]="true" (onClick)="cancelarEncuadre()" />
        <p-button label="Usar esta foto" icon="pi pi-check" [loading]="subiendoFoto()" (onClick)="aplicarEncuadre()" />
      </ng-template>
    </p-dialog>
  `,
})
export class TerminosDialogo {
  protected readonly auth = inject(AuthService);
  private readonly terminos = inject(TerminosService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly visible = signal(false);
  readonly paso = signal<Paso>(1);
  readonly texto = signal<TerminosTextoDto | null>(null);
  readonly errorTexto = signal<string | null>(null);
  readonly llegoAlFinal = signal(false);
  readonly acepta = signal(false);
  readonly aceptando = signal(false);
  readonly video = signal<VideoDatos | null>(null);
  /** Una cuenta sin empleado (solo staff) no tiene foto de perfil: dos pasos. */
  readonly conFoto = computed(() => this.auth.usuario()?.empleadoId != null);
  readonly pasosLista = computed(() => {
    const pasos = [
      { n: 1 as Paso, t: 'Qué hace la app' },
      { n: 2 as Paso, t: 'Los términos' },
    ];
    return this.conFoto() ? [...pasos, { n: 3 as Paso, t: 'Tu foto' }] : pasos;
  });
  readonly nombre = computed(() => this.auth.usuario()?.nombreCompleto || this.auth.usuario()?.email || '');
  private readonly caja = viewChild<ElementRef<HTMLDivElement>>('caja');
  private readonly archivo = viewChild<ElementRef<HTMLInputElement>>('archivo');

  constructor() {
    // Al entrar (o al restaurar la sesión) con los términos pendientes, se abre solo.
    effect(() => {
      // Primero la clave (ADR-093), después los términos.
      if (this.auth.usuario()?.terminosPendientes && !this.auth.usuario()?.debeCambiarClave && !this.visible()) this.abrir();
    });
  }

  private abrir(): void {
    this.paso.set(1);
    this.llegoAlFinal.set(false);
    this.acepta.set(false);
    this.visible.set(true);
    void this.cargarTexto();
    void this.terminos.videoDatos().then((v) => this.video.set(v));
  }

  async cargarTexto(): Promise<void> {
    this.errorTexto.set(null);
    this.texto.set(null);
    try {
      const r = await this.terminos.estado();
      this.texto.set(r.texto);
      setTimeout(() => this.revisarFinal(), 60);
    } catch {
      this.errorTexto.set('No se pudo cargar el texto.');
    }
  }

  irA(p: Paso): void {
    this.paso.set(p);
    if (p === 2) setTimeout(() => this.revisarFinal(), 60);
  }

  /** Llegó al final del recuadro (o el texto entra entero sin desplazar). */
  revisarFinal(): void {
    if (this.llegoAlFinal()) return;
    const el = this.caja()?.nativeElement;
    if (!el || !this.texto()) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 8) this.llegoAlFinal.set(true);
  }

  puedeAceptar(): boolean {
    return this.llegoAlFinal() && this.acepta() && !!this.texto();
  }

  async aceptar(): Promise<void> {
    const t = this.texto();
    if (!t || !this.puedeAceptar() || this.aceptando()) return;
    this.aceptando.set(true);
    try {
      await this.terminos.aceptar(t.version);
      this.auth.usuario.update((u) => (u ? { ...u, terminosPendientes: false } : u));
      if (this.conFoto()) this.paso.set(3);
      else this.cerrar();
    } catch (e) {
      const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
      this.toast.add({ severity: 'error', summary: 'No se pudo registrar la aceptación', detail: detalle });
      // Cambió el texto mientras leía: se vuelve a leer el vigente.
      if (e instanceof HttpErrorResponse && e.status === 403) {
        this.llegoAlFinal.set(false);
        this.acepta.set(false);
        void this.cargarTexto();
      }
    } finally {
      this.aceptando.set(false);
    }
  }

  cerrar(): void {
    this.visible.set(false);
  }

  elegirArchivo(): void {
    this.archivo()?.nativeElement.click();
  }

  // ---- la foto, con encuadre (lo mismo que en Mi perfil) ----
  readonly subiendoFoto = signal(false);
  readonly encuadrando = signal<{ src: string; imagen: HTMLImageElement } | null>(null);
  valorEncuadre = { x: 0, y: 0, zoom: 1 };

  async elegirFoto(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo) return;
    try {
      const imagen = await cargarImagen(archivo);
      this.valorEncuadre = { x: 0, y: 0, zoom: 1 };
      this.encuadrando.set({ src: imagen.src, imagen });
    } catch {
      this.toast.add({ severity: 'error', summary: 'No se pudo leer la imagen' });
    }
  }

  cancelarEncuadre(): void {
    this.encuadrando.set(null);
  }

  async aplicarEncuadre(): Promise<void> {
    const en = this.encuadrando();
    if (!en || this.subiendoFoto()) return;
    this.subiendoFoto.set(true);
    try {
      const dataUrl = recortarConEncuadre(en.imagen, this.valorEncuadre, 512);
      const r = await this.api.put<{ fotoUrl: string }>('/mi-ficha/foto', { mime: 'image/jpeg', base64: dataUrl.split(',')[1] ?? '' });
      this.auth.usuario.update((u) => (u ? { ...u, fotoUrl: r.fotoUrl } : u));
      this.encuadrando.set(null);
      this.toast.add({ severity: 'success', summary: 'Foto actualizada', detail: 'Ya se ve en la barra, el Inicio y el tablón.' });
      this.cerrar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo subir la foto', detail: e instanceof HttpErrorResponse ? e.error?.message : undefined });
    } finally {
      this.subiendoFoto.set(false);
    }
  }
}
