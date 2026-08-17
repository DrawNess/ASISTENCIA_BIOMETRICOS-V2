import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyCookie from '@fastify/cookie';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { config } from './config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));

  await app.register(fastifyCookie);

  // El frontend Angular (otro origen en dev) manda la cookie de sesion
  app.enableCors({ origin: config.webOrigin, credentials: true });

  app.setGlobalPrefix('api/v1', { exclude: ['healthz'] });
  app.enableShutdownHooks();

  await app.listen({ port: config.port, host: '0.0.0.0' });
}

void bootstrap();
