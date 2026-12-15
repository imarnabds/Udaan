import { Router } from 'express';
import {
  changePasswordController,
  getCsrfTokenController,
  loginController,
  logoutController,
  meController,
  socketTokenController,
} from '../controllers/authController.js';
import { authenticate, requirePasswordChanged } from '../middleware/authMiddleware.js';
import { createLoginRateLimiter } from '../middleware/rateLimiters.js';
import { validateRequest } from '../middleware/validate.js';
import { changePasswordSchema, loginSchema } from '../validators/authValidator.js';

export function createAuthRouter(loginRateLimitMax = 10): Router {
  const router = Router();
  const loginLimiter = createLoginRateLimiter(loginRateLimitMax);

  router.get('/csrf-token', getCsrfTokenController);
  router.post('/login', loginLimiter, validateRequest({ body: loginSchema }), loginController);
  router.post('/logout', logoutController);
  router.get('/me', authenticate, meController);
  router.get('/socket-token', authenticate, requirePasswordChanged, socketTokenController);
  router.post(
    '/change-password',
    authenticate,
    validateRequest({ body: changePasswordSchema }),
    changePasswordController,
  );

  return router;
}
