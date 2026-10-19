import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** La cuenta de servicio de Firebase: el JSON que baja la consola (Configuracion del proyecto → Cuentas de servicio). */
interface CuentaServicio {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface MensajePush {
  titulo: string;
  cuerpo: string;
  /** Lo que la app lee al tocar la notificacion (ruta, plantilla, id). Solo texto. */
  datos?: Record<string, string>;
}

export type ResultadoEnvio = { ok: true } | { ok: false; codigo: 'token_invalido' | 'error'; detalle: string };

/** El canal de Android donde caen los avisos (la app lo crea con ese id). */
export const CANAL_ANDROID = 'avisos';

/**
 * Firebase Cloud Messaging (API HTTP v1) sin librerias (ADR-077): un JWT
 * firmado con la clave de la cuenta de servicio se cambia por un token de
 * acceso de Google (dura una hora) y con el se manda cada mensaje al token
 * del celular.
 */
export class ClienteFcm {
  private acceso: { valor: string; vence: number } | null = null;

  private constructor(private readonly cuenta: CuentaServicio) {}

  static desdeArchivo(ruta: string): ClienteFcm {
    const c = JSON.parse(readFileSync(ruta, 'utf8')) as CuentaServicio;
    if (!c.project_id || !c.client_email || !c.private_key) {
      throw new Error('La credencial de Firebase no tiene project_id, client_email o private_key');
    }
    return new ClienteFcm(c);
  }

  get proyecto(): string {
    return this.cuenta.project_id;
  }

  async enviar(token: string, m: MensajePush): Promise<ResultadoEnvio> {
    const acceso = await this.tokenDeAcceso();
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${this.cuenta.project_id}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${acceso}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: m.titulo, body: m.cuerpo },
          data: m.datos ?? {},
          android: { priority: 'high', notification: { channel_id: CANAL_ANDROID, color: '#0b4db5', sound: 'default' } },
        },
      }),
    });
    if (r.ok) return { ok: true };
    const texto = await r.text();
    // 404 UNREGISTERED (o 400 por el token): el celular ya no tiene la app, o cambio el token.
    const invalido = r.status === 404 || /UNREGISTERED|registration token/i.test(texto);
    return { ok: false, codigo: invalido ? 'token_invalido' : 'error', detalle: `${r.status} ${texto.slice(0, 300)}` };
  }

  private async tokenDeAcceso(): Promise<string> {
    if (this.acceso && this.acceso.vence > Date.now() + 60_000) return this.acceso.valor;
    const ahora = Math.floor(Date.now() / 1000);
    const uri = this.cuenta.token_uri ?? 'https://oauth2.googleapis.com/token';
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const sinFirmar = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
      iss: this.cuenta.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: uri,
      iat: ahora,
      exp: ahora + 3600,
    })}`;
    const firma = createSign('RSA-SHA256').update(sinFirmar).sign(this.cuenta.private_key, 'base64url');
    const r = await fetch(uri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${sinFirmar}.${firma}` }),
    });
    if (!r.ok) throw new Error(`Google no dio el token de acceso: ${r.status} ${(await r.text()).slice(0, 200)}`);
    const j = (await r.json()) as { access_token: string; expires_in: number };
    this.acceso = { valor: j.access_token, vence: Date.now() + j.expires_in * 1000 };
    return j.access_token;
  }
}
