import { ExecutionContext, CallHandler } from '@nestjs/common';
import { of } from 'rxjs';
import { TransformInterceptor } from './transform.interceptor';

const mockContext = (): ExecutionContext => ({} as ExecutionContext);
const mockHandler = (data: unknown): CallHandler => ({ handle: () => of(data) });

describe('TransformInterceptor', () => {
  it('wraps response in { success: true, data }', (done) => {
    const interceptor = new TransformInterceptor();
    interceptor.intercept(mockContext(), mockHandler({ id: '1' })).subscribe({
      next: (val) => {
        expect(val).toEqual({ success: true, data: { id: '1' } });
        done();
      },
    });
  });

  it('wraps null response', (done) => {
    const interceptor = new TransformInterceptor();
    interceptor.intercept(mockContext(), mockHandler(null)).subscribe({
      next: (val) => {
        expect(val).toEqual({ success: true, data: null });
        done();
      },
    });
  });
});
