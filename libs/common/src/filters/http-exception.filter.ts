import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    if (status >= 500) {
      this.logger.error(
        `${request.method} ${request.url}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    // Preserve extra fields from the exception body (e.g. retryAfter)
    const exceptionBody =
      exception instanceof HttpException ? exception.getResponse() : null;

    const baseBody: Record<string, unknown> = {
      success: false,
      statusCode: status,
      message:
        exception instanceof HttpException
          ? exception.message
          : 'Internal server error',
      path: request.url,
      timestamp: new Date().toISOString(),
    };

    const body =
      exceptionBody && typeof exceptionBody === 'object'
        ? { ...baseBody, ...(exceptionBody as Record<string, unknown>), ...baseBody }
        : baseBody;

    response.status(status).json(body);
  }
}
