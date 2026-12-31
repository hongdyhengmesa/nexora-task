import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Request, Response, NextFunction } from 'express';
import { join } from 'path';
import { mkdirSync } from 'fs';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  if (process.env.NEXORA_PRODUCTION === 'true' && !/^[a-f0-9]{64}$/i.test(process.env.MFA_ENCRYPTION_KEY || '')) {
    throw new Error('Set MFA_ENCRYPTION_KEY to a persistent 32-byte hex key');
  }
  if (process.env.RENDER === 'true' && !/^[1-3]$/.test(process.env.TRUST_PROXY_HOPS || '')) {
    throw new Error('Set TRUST_PROXY_HOPS to the verified proxy count before enabling IP blocks on Render');
  }
  const hops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (![0, 1, 2, 3].includes(hops)) throw new Error('Invalid TRUST_PROXY_HOPS');
  app.set('trust proxy', hops);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  app.enableCors({
    origin: process.env.CORS_ORIGIN?.split(',') ?? true,
    credentials: true,
  });

  if (process.env.DATABASE_ATTACHMENTS !== 'true') {
    const uploadDir = join(process.cwd(), process.env.UPLOAD_DIR || './uploads');
    mkdirSync(uploadDir, { recursive: true });
    app.useStaticAssets(uploadDir, { prefix: '/uploads' });
  }

  if (process.env.SERVE_WEB === 'true') {
    const root = join(process.cwd(), 'web');
    app.use((req: Request, res: Response, next: NextFunction) => {
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      next();
    });
    app.useStaticAssets(root);
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || /^\/(api|assets|uploads)(\/|$)/.test(req.path)) return next();
      res.sendFile(join(root, 'index.html'));
    });
  } else {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Nexora API')
      .setDescription(
        'Task assignment module: tasks, assignments, categories, attachments, permissions.',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  const port = Number(process.env.PORT) || 3000;
  await app.listen(port);
  console.log(`Nexora API listening on http://localhost:${port}/api`);
  if (process.env.SERVE_WEB !== 'true') console.log(`Swagger UI:            http://localhost:${port}/docs`);
}

bootstrap();
