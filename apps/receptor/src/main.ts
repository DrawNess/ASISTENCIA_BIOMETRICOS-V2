import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';

const PORT = Number.parseInt(process.env.RECEPTOR_PORT ?? '8000', 10);

async function bootstrap(): Promise<void> {
  const adapter = new FastifyAdapter();

  // El biometrico manda texto plano (a veces sin Content-Type). Todo body
  // llega como Buffer crudo — el parsing es de domain/adms, no del framework.
  const fastify = adapter.getInstance();
  fastify.removeAllContentTypeParsers();
  fastify.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => {
    done(null, body);
  });

  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();

  // BIND_HOST=127.0.0.1 en despliegue bare-metal detras de nginx; 0.0.0.0 en Docker
  await app.listen({ port: PORT, host: process.env.BIND_HOST ?? '0.0.0.0' });
}

void bootstrap();
