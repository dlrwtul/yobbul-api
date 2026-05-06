import { Reflector } from '@nestjs/core';
import { ExecutionContext } from '@nestjs/common';
import { RolesGuard } from './roles.guard';
import { ROLES_KEY } from '../decorators/roles.decorator';

const mockReflector = (roles: string[] | undefined) => ({
  getAllAndOverride: jest.fn().mockReturnValue(roles),
});

const mockContext = (userRoles: string[] | undefined): ExecutionContext =>
  ({
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({
      getRequest: () => ({ user: userRoles !== undefined ? { roles: userRoles } : undefined }),
    }),
  }) as unknown as ExecutionContext;

describe('RolesGuard', () => {
  it('allows access when no roles are required', () => {
    const guard = new RolesGuard(mockReflector(undefined) as unknown as Reflector);
    expect(guard.canActivate(mockContext([]))).toBe(true);
  });

  it('allows access when required roles array is empty', () => {
    const guard = new RolesGuard(mockReflector([]) as unknown as Reflector);
    expect(guard.canActivate(mockContext([]))).toBe(true);
  });

  it('denies access when user has no roles', () => {
    const guard = new RolesGuard(mockReflector(['admin']) as unknown as Reflector);
    expect(guard.canActivate(mockContext(undefined))).toBe(false);
  });

  it('denies access when user roles do not match', () => {
    const guard = new RolesGuard(mockReflector(['admin']) as unknown as Reflector);
    expect(guard.canActivate(mockContext(['client']))).toBe(false);
  });

  it('allows access when user has required role', () => {
    const guard = new RolesGuard(mockReflector(['admin']) as unknown as Reflector);
    expect(guard.canActivate(mockContext(['admin', 'client']))).toBe(true);
  });

  it('uses ROLES_KEY constant', () => {
    expect(ROLES_KEY).toBe('roles');
  });
});
