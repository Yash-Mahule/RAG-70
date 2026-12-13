/**
 * Auth routes (single-role MVP authentication).
 */
import { Router } from 'express';
import { asyncHandler } from '../../common/async-handler.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authRateLimiter } from '../../middleware/rate-limit.js';
import * as controller from './auth.controller.js';

export function authRoutes(): Router {
  const router = Router();
  const limiter = authRateLimiter();

  router.post('/auth/register', limiter, asyncHandler(controller.register));
  router.post('/auth/login', limiter, asyncHandler(controller.login));
  router.post('/auth/refresh', limiter, asyncHandler(controller.refresh));

  router.post('/auth/logout', authenticate(), asyncHandler(controller.logout));
  router.get('/auth/me', authenticate(), asyncHandler(controller.me));
  router.post('/auth/change-password', authenticate(), asyncHandler(controller.changePassword));

  return router;
}

/** `/users/me` mirrors `/auth/me` for self profile reads/updates. */
export function userRoutes(): Router {
  const router = Router();

  router.get('/users/me', authenticate(), asyncHandler(controller.me));
  router.patch('/users/me', authenticate(), asyncHandler(controller.updateMe));

  return router;
}
