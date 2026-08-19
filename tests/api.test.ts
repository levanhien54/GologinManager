import { describe, it, expect } from 'vitest';
import { profileRouter } from '../src/backend/routes/profile.routes';
import { proxyRouter } from '../src/backend/routes/proxy.routes';
import { syncRouter } from '../src/backend/routes/sync.routes';
import { userRouter } from '../src/backend/routes/user.routes';

interface RouteLayer {
  route?: { path?: unknown };
}

function routePaths(router: { stack: unknown[] }): string[] {
  return router.stack.flatMap((layer) => {
    const path = (layer as RouteLayer).route?.path;
    return typeof path === 'string' ? [path] : [];
  });
}

describe('Express API Gateway Route Definitions', () => {
  it('should initialize profileRouter with required routes', () => {
    expect(profileRouter).toBeDefined();
    const paths = routePaths(profileRouter);

    expect(paths).toContain('/');
    expect(paths).toContain('/:id');
    expect(paths).toContain('/:id/start-session');
    expect(paths).toContain('/:id/heartbeat');
    expect(paths).toContain('/:id/stop-session');
    expect(paths).toContain('/:id/abort-session');
    expect(paths).toContain('/batch-start');
    expect(paths).toContain('/batch-stop');
  });

  it('should initialize proxyRouter with required routes', () => {
    expect(proxyRouter).toBeDefined();
    const paths = routePaths(proxyRouter);

    expect(paths).toContain('/');
    expect(paths).toContain('/:id/check');
    expect(paths).toContain('/check-all');
  });

  it('should initialize syncRouter with pull and push routes', () => {
    expect(syncRouter).toBeDefined();
    const paths = routePaths(syncRouter);

    expect(paths).toContain('/pull');
    expect(paths).toContain('/push/:id');
  });

  it('should initialize userRouter with CRUD routes', () => {
    expect(userRouter).toBeDefined();
    const paths = routePaths(userRouter);

    expect(paths).toContain('/');
    expect(paths).toContain('/:id');
  });
});
