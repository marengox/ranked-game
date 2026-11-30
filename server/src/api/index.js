// Every route module, in one list. Feature modules export an array of { method, path, auth, handler } and are added here.
import { setupRoutes } from './setup.js';
import { authRoutes } from './auth.js';
import { meRoutes } from './me.js';
import { adminRoutes } from './admin.js';
import { playRoutes } from './play.js';

export const routeModules = [setupRoutes, authRoutes, meRoutes, adminRoutes, playRoutes];
