import { Router } from 'express';
import { z } from 'zod';
import {
  createApplicationController,
  getAdminApplicationSensitiveController,
  listAdminApplicationsController,
  listAuditLogsController,
  softDeleteApplicationController,
  updateApplicationController,
} from '../controllers/adminApplicationController.js';
import {
  createIpoController,
  listIposController,
  publishIpoController,
  updateIpoController,
} from '../controllers/adminIpoController.js';
import {
  approveRequestController,
  getAdminRequestByIdController,
  getApprovedIposForUserController,
  listAdminRequestsController,
  rejectRequestController,
} from '../controllers/adminRequestController.js';
import {
  createUserController,
  getAdminDashboardController,
  getUserSummaryController,
  listUsersController,
  resetUserPasswordController,
  updateUserController,
  updateUserStatusController,
} from '../controllers/adminUserController.js';
import {
  authenticate,
  requirePasswordChanged,
  requireRole,
} from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createApplicationSchema,
  listAdminApplicationsQuerySchema,
  listAuditLogsQuerySchema,
  updateApplicationSchema,
} from '../validators/applicationValidator.js';
import { objectIdSchema } from '../validators/common.js';
import {
  createIpoSchema,
  listIposQuerySchema,
  publishIpoSchema,
  updateIpoSchema,
} from '../validators/ipoValidator.js';
import {
  listAdminRequestsQuerySchema,
  rejectIpoRequestSchema,
} from '../validators/requestValidator.js';
import {
  createUserSchema,
  listUsersQuerySchema,
  resetUserPasswordSchema,
  updateUserSchema,
  updateUserStatusSchema,
} from '../validators/userValidator.js';

const idParamsSchema = z.object({ id: objectIdSchema });

export function createAdminRouter(): Router {
  const router = Router();

  router.use(authenticate, requirePasswordChanged, requireRole('ADMIN'));

  router.get('/dashboard', getAdminDashboardController);

  // User Management
  router.get('/users', validateRequest({ query: listUsersQuerySchema }), listUsersController);
  router.get(
    '/users/:id/summary',
    validateRequest({ params: idParamsSchema }),
    getUserSummaryController,
  );
  router.get(
    '/users/:id/approved-ipos',
    validateRequest({ params: idParamsSchema }),
    getApprovedIposForUserController,
  );
  router.post('/users', validateRequest({ body: createUserSchema }), createUserController);
  router.patch(
    '/users/:id',
    validateRequest({ params: idParamsSchema, body: updateUserSchema }),
    updateUserController,
  );
  router.patch(
    '/users/:id/status',
    validateRequest({ params: idParamsSchema, body: updateUserStatusSchema }),
    updateUserStatusController,
  );
  router.patch(
    '/users/:id/reset-password',
    validateRequest({ params: idParamsSchema, body: resetUserPasswordSchema }),
    resetUserPasswordController,
  );

  // IPO Management
  router.get('/ipos', validateRequest({ query: listIposQuerySchema }), listIposController);
  router.post('/ipos', validateRequest({ body: createIpoSchema }), createIpoController);
  router.patch(
    '/ipos/:id',
    validateRequest({ params: idParamsSchema, body: updateIpoSchema }),
    updateIpoController,
  );
  router.patch(
    '/ipos/:id/publish',
    validateRequest({ params: idParamsSchema, body: publishIpoSchema }),
    publishIpoController,
  );

  // IPO Requests Management
  router.get(
    '/requests',
    validateRequest({ query: listAdminRequestsQuerySchema }),
    listAdminRequestsController,
  );
  router.get(
    '/requests/:id',
    validateRequest({ params: idParamsSchema }),
    getAdminRequestByIdController,
  );
  router.patch(
    '/requests/:id/approve',
    validateRequest({ params: idParamsSchema }),
    approveRequestController,
  );
  router.patch(
    '/requests/:id/reject',
    validateRequest({ params: idParamsSchema, body: rejectIpoRequestSchema }),
    rejectRequestController,
  );

  // Applicant / Application Management
  router.get(
    '/applications',
    validateRequest({ query: listAdminApplicationsQuerySchema }),
    listAdminApplicationsController,
  );
  router.get(
    '/applications/:id/sensitive',
    validateRequest({ params: idParamsSchema }),
    getAdminApplicationSensitiveController,
  );
  router.post(
    '/applications',
    validateRequest({ body: createApplicationSchema }),
    createApplicationController,
  );
  router.patch(
    '/applications/:id',
    validateRequest({ params: idParamsSchema, body: updateApplicationSchema }),
    updateApplicationController,
  );
  router.delete(
    '/applications/:id',
    validateRequest({ params: idParamsSchema }),
    softDeleteApplicationController,
  );

  // Audit Logs
  router.get(
    '/audit-logs',
    validateRequest({ query: listAuditLogsQuerySchema }),
    listAuditLogsController,
  );

  return router;
}
