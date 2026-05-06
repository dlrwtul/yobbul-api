import { HttpException, HttpStatus, ArgumentsHost } from '@nestjs/common';
import { AllExceptionsFilter } from './http-exception.filter';

const mockResponse = () => {
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
  return res;
};

const mockRequest = (method = 'GET', url = '/test') => ({ method, url });

const mockHost = (req: object, res: object): ArgumentsHost =>
  ({
    switchToHttp: () => ({
      getResponse: () => res,
      getRequest: () => req,
    }),
  }) as unknown as ArgumentsHost;

describe('AllExceptionsFilter', () => {
  let filter: AllExceptionsFilter;

  beforeEach(() => {
    filter = new AllExceptionsFilter();
  });

  it('handles HttpException with correct status', () => {
    const res = mockResponse();
    const req = mockRequest();
    filter.catch(new HttpException('Not found', HttpStatus.NOT_FOUND), mockHost(req, res));
    expect(res.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, statusCode: 404 }),
    );
  });

  it('handles unknown errors as 500', () => {
    const res = mockResponse();
    const req = mockRequest();
    filter.catch(new Error('Unexpected crash'), mockHost(req, res));
    expect(res.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, statusCode: 500 }),
    );
  });

  it('includes path and timestamp in response', () => {
    const res = mockResponse();
    filter.catch(new HttpException('Bad request', 400), mockHost(mockRequest('POST', '/api/v1/orders'), res));
    const payload = (res.json as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
    expect(payload.path).toBe('/api/v1/orders');
    expect(typeof payload.timestamp).toBe('string');
  });
});
