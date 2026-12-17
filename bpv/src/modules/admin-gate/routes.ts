import { FastifyInstance } from 'fastify';
import { registerDashboardRoutes } from './dashboard.routes';
import { registerAuthUsersRoutes } from './auth-users.routes';
import { registerAuditSettingsRoutes } from './audit-settings.routes';
import { registerGateRoutes } from './gate.routes';
import { registerBoxRoutes } from './boxes.routes';
import { registerReportsRoutes } from './reports.routes';

export async function orang4DashboardRoutes(app: FastifyInstance) {
  await registerDashboardRoutes(app);
  await registerAuthUsersRoutes(app);
  await registerAuditSettingsRoutes(app);
  await registerGateRoutes(app);
  await registerBoxRoutes(app);
  await registerReportsRoutes(app);
}
