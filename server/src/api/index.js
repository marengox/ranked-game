// Every route module, in one list. Feature modules export an array of { method, path, auth, handler } and are added here.
import { setupRoutes } from './setup.js';
import { authRoutes } from './auth.js';
import { meRoutes } from './me.js';
import { adminRoutes } from './admin.js';
import { brandingRoutes } from './branding.js';
import { aiRoutes } from './ai.js';
import { playRoutes } from './play.js';
import { playerRoutes } from './players.js';
import { seasonRoutes } from './seasons.js';
import { ruleRoutes } from './rules.js';
import { eventRoutes } from './events.js';
import { tokenRoutes } from './tokens.js';
import { systemRoutes } from './system.js';

export const routeModules = [setupRoutes, authRoutes, meRoutes, adminRoutes, brandingRoutes, aiRoutes, playRoutes, playerRoutes, seasonRoutes, ruleRoutes, eventRoutes, tokenRoutes, systemRoutes];
