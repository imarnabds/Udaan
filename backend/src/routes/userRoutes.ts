import { Router } from 'express';
import { z } from 'zod';
import {
  createUserRequestController,
  getAvailableIposController,
  getUserApplicationByIdController,
  getUserApplicationSensitiveController,
  getUserDashboardController,
  getUserIposController,
  listUserApplicationsController,
  listUserNotificationsController,
  listUserRequestsController,
  markAllNotificationsReadController,
  markNotificationReadController,
} from '../controllers/userController.js';
import { authenticate, requirePasswordChanged } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validate.js';
import {
  listNotificationsQuerySchema,
  listUserApplicationsQuerySchema,
} from '../validators/applicationValidator.js';
import { objectIdSchema } from '../validators/common.js';
import {
  createIpoRequestSchema,
  listUserRequestsQuerySchema,
} from '../validators/requestValidator.js';

const idParamsSchema = z.object({ id: objectIdSchema });
const dashboardQuerySchema = z.object({
  ipoId: objectIdSchema.optional(),
});

export function createUserRouter(): Router {
  const router = Router();

  router.use(authenticate, requirePasswordChanged);

  router.get(
    '/dashboard',
    validateRequest({ query: dashboardQuerySchema }),
    getUserDashboardController,
  );
  router.get('/available-ipos', getAvailableIposController);
  router.get(
    '/requests',
    validateRequest({ query: listUserRequestsQuerySchema }),
    listUserRequestsController,
  );
  router.post(
    '/requests',
    validateRequest({ body: createIpoRequestSchema }),
    createUserRequestController,
  );
  router.get('/ipos', getUserIposController);
  router.get(
    '/applications',
    validateRequest({ query: listUserApplicationsQuerySchema }),
    listUserApplicationsController,
  );
  router.get(
    '/applications/:id',
    validateRequest({ params: idParamsSchema }),
    getUserApplicationByIdController,
  );
  router.get(
    '/applications/:id/sensitive',
    validateRequest({ params: idParamsSchema }),
    getUserApplicationSensitiveController,
  );
  router.get(
    '/notifications',
    validateRequest({ query: listNotificationsQuerySchema }),
    listUserNotificationsController,
  );
  router.patch('/notifications/read-all', markAllNotificationsReadController);
  router.patch(
    '/notifications/:id/read',
    validateRequest({ params: idParamsSchema }),
    markNotificationReadController,
  );

  return router;
}
