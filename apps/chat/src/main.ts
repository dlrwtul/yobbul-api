import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ChatModule } from './chat.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(ChatModule);
  app.setGlobalPrefix('api/v1', {
    exclude: ['health'],
  });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  await app.listen(process.env.PORT ?? 3008);
}
void bootstrap();
