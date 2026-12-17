import { FastifyInstance } from 'fastify';
import { registerPosSalesRoutes } from './pos-sales.routes';
import { registerPosReturnsRoutes } from './pos-returns.routes';

export async function orang3PosRoutes(app: FastifyInstance) {
  await registerPosSalesRoutes(app);
  await registerPosReturnsRoutes(app);
}
