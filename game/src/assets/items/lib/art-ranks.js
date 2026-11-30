// Shared helpers for the rank-reward items (bronze-buckle .. challenger-radiance). Pure; the registry reads only top-level
// files, so this folder is free for helpers.
import { TIER } from '../../icons/index.js';

// Rank colours as the rewards echo them: Wood (brown), Iron (grey), Bronze, Silver, Gold, Platinum (teal), Diamond (blue), Challenger (red).
export const RANK = Object.freeze({ wood: TIER[0], iron: TIER[1], bronze: TIER[2], silver: TIER[3], gold: TIER[4], platinum: TIER[5], diamond: TIER[6], challenger: TIER[7] });
