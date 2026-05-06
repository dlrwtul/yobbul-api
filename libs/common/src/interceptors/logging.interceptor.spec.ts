import { ExecutionContext, CallHandler } from '@nestjs/common';
import { of } from 'rxjs';
import { LoggingInterceptor } from './logging.interceptor';

const mockContext = (): ExecutionContext =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ method: 'GET', url: '/api/v1/health' }),
    }),
  }) as unknown as ExecutionContext;

const mockHandler = (): CallHandler => ({ handle: () => of('response') });

describe('LoggingInterceptor', () => {
  it('passes through the response unchanged', (done) => {
    const interceptor = new LoggingInterceptor();
    interceptor.intercept(mockContext(), mockHandler()).subscribe({
      next: (val) => {
        expect(val).toBe('response');
        done();
      },
    });
  });
});
