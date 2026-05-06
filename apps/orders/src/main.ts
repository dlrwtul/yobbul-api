import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { OrdersModule } from './orders.module';
import { AllExceptionsFilter } from '@app/common';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(OrdersModule);
  app.setGlobalPrefix('api/v1', {
    exclude: ['health'],
  });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  const port = process.env.PORT ?? 3002;
  await app.listen(port);
  Logger.log(`orders-service running on :${port}`, 'Bootstrap');
}

void bootstrap();
