import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyCookie from '@fastify/cookie';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { config } from './config';

async function bootstrap(): Promise<void> {
  // bodyLimit alto para las fotos de anuncios (base64, comprimidas en cliente)
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ bodyLimit: 15 * 1024 * 1024 }),
    { bufferLogs: true },
  );
  app.useLogger(app.get(Logger));

  await app.register(fastifyCookie);

  // El frontend Angular (otro origen en dev) manda la cookie de sesion
  app.enableCors({ origin: config.webOrigin, credentials: true });

  app.setGlobalPrefix('api/v1', { exclude: ['healthz'] });
  app.enableShutdownHooks();

  // BIND_HOST=127.0.0.1 en despliegue bare-metal detras de nginx; 0.0.0.0 en Docker
  await app.listen({ port: config.port, host: process.env.BIND_HOST ?? '0.0.0.0' });
}

void bootstrap();
