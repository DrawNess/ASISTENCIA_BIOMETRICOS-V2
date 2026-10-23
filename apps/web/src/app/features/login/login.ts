import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { MessageModule } from 'primeng/message';
import { destinoSeguro } from '../../core/auth.guard';
import { AuthService } from '../../core/auth.service';
import { Avatar } from '../../core/avatar';
import { cuentasRecientes, olvidarCuenta, recordarCuenta, sincronizarFotoCuenta, type CuentaReciente } from '../../core/cuentas-recientes';

/**
 * Login. Si desde este navegador ya se entró con alguna cuenta, primero se
 * ofrece elegirla (y escribir solo la contraseña), como al cambiar de cuenta
 * en cualquier servicio (2026-10-19); "Usar otra cuenta" muestra el
 * formulario completo.
 */
@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, ButtonModule, InputTextModule, PasswordModule, MessageModule, Avatar],
  templateUrl: './login.html',
  styleUrl: './login.css',
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly ruta = inject(ActivatedRoute);
  private readonly fb = inject(FormBuilder);

  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);

  /** Las cuentas usadas en este navegador; con alguna, se empieza eligiendo. */
  readonly cuentas = signal<CuentaReciente[]>(cuentasRecientes());
  readonly eligiendo = signal(this.cuentas().length > 0);
  /** La cuenta elegida de la lista: se muestra en vez del campo de correo. */
  readonly elegida = signal<CuentaReciente | null>(null);

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  elegir(c: CuentaReciente): void {
    this.form.patchValue({ email: c.email, password: '' });
    this.elegida.set(c);
    this.eligiendo.set(false);
    this.error.set(null);
    setTimeout(() => (document.querySelector('.auth-form-card input[type=password]') as HTMLInputElement | null)?.focus());
  }

  otraCuenta(): void {
    this.form.patchValue({ email: '', password: '' });
    this.elegida.set(null);
    this.eligiendo.set(false);
    this.error.set(null);
    setTimeout(() => (document.querySelector('.auth-form-card input[type=email]') as HTMLInputElement | null)?.focus());
  }

  volverAElegir(): void {
    this.elegida.set(null);
    this.eligiendo.set(true);
  }

  olvidar(c: CuentaReciente, evento: Event): void {
    evento.stopPropagation();
    const lista = olvidarCuenta(c.email);
    this.cuentas.set(lista);
    if (lista.length === 0) this.otraCuenta();
  }

  /** "JHAMMIL NESTOR CALLE" → "Jhammil Nestor Calle". */
  nombreDe(c: CuentaReciente): string {
    const n = c.nombre || c.email.split('@')[0] || '';
    return n
      .split(/\s+/)
      .map((p) => (p === p.toUpperCase() ? p.charAt(0) + p.slice(1).toLocaleLowerCase('es') : p))
      .join(' ');
  }

  async entrar(): Promise<void> {
    if (this.form.invalid || this.cargando()) {
      this.form.markAllAsTouched();
      return;
    }
    this.cargando.set(true);
    this.error.set(null);
    try {
      const u = await this.auth.login(this.form.getRawValue());
      recordarCuenta({ email: u.email, nombre: u.nombreCompleto });
      // La miniatura de la foto para la próxima vez que elija cuenta; no frena la entrada.
      void sincronizarFotoCuenta(u);
      await this.router.navigateByUrl(destinoSeguro(this.ruta.snapshot.queryParamMap.get('returnUrl')));
    } catch (e) {
      const mensaje = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'No se pudo iniciar sesión. Intenta de nuevo.';
      this.error.set(mensaje);
    } finally {
      this.cargando.set(false);
    }
  }
}
