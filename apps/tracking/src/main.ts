import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { TrackingModule } from './tracking.module';
import { AllExceptionsFilter } from '@app/common';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(TrackingModule);
  app.setGlobalPrefix('api/v1', {
    exclude: ['health'],
  });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  const port = process.env.PORT ?? 3003;
  await app.listen(port);
  Logger.log(`tracking-service running on :${port} (WebSocket: /tracking)`, 'Bootstrap');
}

void bootstrap();
