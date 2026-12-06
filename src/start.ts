// Global TanStack Start configuration. Request middleware here runs before every server
// route, SSR render and server function, so it is the one place every /api/* write passes.
import { createMiddleware, createStart } from '@tanstack/react-start';
import { refuseCrossSiteWrite } from './server/http';

const crossSiteWriteGuard = createMiddleware().server(
	({ request, next }) => refuseCrossSiteWrite(request) ?? next()
);

export const startInstance = createStart(() => ({ requestMiddleware: [crossSiteWriteGuard] }));
