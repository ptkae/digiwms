import { FastifyInstance } from 'fastify';
import { registerGatePassRoutes } from './gate-pass.routes';
import { registerGateScanRoutes } from './gate-scan.routes';

export async function registerGateRoutes(app: FastifyInstance) {
  await registerGatePassRoutes(app);
  await registerGateScanRoutes(app);
}
