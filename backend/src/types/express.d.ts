import type { ISession } from '../models/Session.js';
import type { IUser } from '../models/User.js';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        user: IUser;
        session: ISession;
        token: string;
      };
      validatedBody?: unknown;
      validatedQuery?: unknown;
      validatedParams?: unknown;
    }
  }
}
