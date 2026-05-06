import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import * as http from 'http';
import type { IncomingMessage, ServerResponse } from 'http';
import type { Request, Response, NextFunction } from 'express';
import { GatewayModule } from './gateway.module';

interface Route {
  prefix: RegExp;
  target: string;
  label: string;
}

const ROUTES: Route[] = [
  {
    // Admin dashboard routes — must be checked before /api/v1/auth
    prefix: /^\/api\/v1\/admin/,
    target: process.env.AUTH_URL ?? 'http://localhost:3001',
    label: 'admin',
  },
  {
    prefix: /^\/api\/v1\/auth/,
    target: process.env.AUTH_URL ?? 'http://localhost:3001',
    label: 'auth',
  },
  {
    prefix: /^\/api\/v1\/orders/,
    target: process.env.ORDERS_URL ?? 'http://localhost:3002',
    label: 'orders',
  },
  {
    prefix: /^\/api\/v1\/payments/,
    target: process.env.PAYMENTS_URL ?? 'http://localhost:3004',
    label: 'payments',
  },
  {
    prefix: /^\/api\/v1\/notifications/,
    target: process.env.NOTIFICATIONS_URL ?? 'http://localhost:3005',
    label: 'notifications',
  },
  {
    prefix: /^\/api\/v1\/drivers/,
    target: process.env.DRIVERS_URL ?? 'http://localhost:3006',
    label: 'drivers',
  },
  {
    prefix: /^\/api\/v1\/chat/,
    target: process.env.CHAT_URL ?? 'http://localhost:3008',
    label: 'chat',
  },
];

function proxyRequest(req: Request, res: Response, route: Route): void {
  const targetUrl = new URL(route.target);
  const port = Number(targetUrl.port) || 80;

  // Strip hop-by-hop headers before forwarding
  const forwardHeaders = { ...req.headers };
  for (const h of ['connection', 'keep-alive', 'proxy-authorization', 'te', 'trailers', 'upgrade']) {
    delete forwardHeaders[h];
  }
  forwardHeaders['host'] = `${targetUrl.hostname}:${port}`;
  forwardHeaders['x-forwarded-for'] = req.socket.remoteAddress ?? '';
  forwardHeaders['x-forwarded-host'] = req.headers.host ?? '';
  forwardHeaders['x-forwarded-proto'] = 'http';

  const options: http.RequestOptions = {
    hostname: targetUrl.hostname,
    port,
    path: req.url,
    method: req.method,
    headers: forwardHeaders,
  };

  const proxyReq = http.request(options, (proxyRes: IncomingMessage) => {
    // Strip hop-by-hop headers from upstream response
    const responseHeaders = { ...proxyRes.headers };
    delete responseHeaders['transfer-encoding'];
    delete responseHeaders['connection'];

    res.writeHead(proxyRes.statusCode ?? 502, responseHeaders);
    proxyRes.pipe(res, { end: true });
  });

  proxyReq.on('error', (err: Error) => {
    Logger.error(`[${route.label}] ${err.message}`, 'Proxy');
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ statusCode: 502, message: 'Service unavailable', service: route.label }));
    }
  });

  proxyReq.on('timeout', () => {
    proxyReq.destroy();
    if (!res.headersSent) {
      res.writeHead(504, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ statusCode: 504, message: 'Gateway timeout', service: route.label }));
    }
  });

  req.pipe(proxyReq, { end: true });
}

async function bootstrap(): Promise<void> {
  // Disable body parsing — the gateway streams raw request bodies to upstream
  const app = await NestFactory.create(GatewayModule, { bodyParser: false, logger: ['error', 'warn', 'log'] });

  const corsOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://localhost:3000')
    .split(',')
    .map((o) => o.trim());

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  // Health check — must be registered before the proxy catch-all
  app.use('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'gateway', routes: ROUTES.map((r) => r.label) });
  });

  // Proxy catch-all
  app.use((req: Request, res: Response, next: NextFunction) => {
    const route = ROUTES.find((r) => r.prefix.test(req.url ?? ''));
    if (!route) {
      next();
      return;
    }
    proxyRequest(req, res, route);
  });

  // 404 for unmatched routes
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ statusCode: 404, message: 'Route not found in gateway' });
  });

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  Logger.log(`gateway running on :${port}`, 'Bootstrap');
  Logger.log(
    `routes: ${ROUTES.map((r) => `${r.label} → ${r.target}`).join(' | ')}`,
    'Gateway',
  );
}

void bootstrap();
