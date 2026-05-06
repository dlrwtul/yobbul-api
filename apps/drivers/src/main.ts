import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { DriversModule } from './drivers.module';
import { AllExceptionsFilter } from '@app/common';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(DriversModule);
  app.setGlobalPrefix('api/v1', {
    exclude: ['health'],
  });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  const port = process.env.PORT ?? 3006;
  await app.listen(port);
  Logger.log(`drivers-service running on :${port}`, 'Bootstrap');
}

void bootstrap();
