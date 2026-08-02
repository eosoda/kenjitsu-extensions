import { portedAnimeGroup1 } from './group-1.js';
import { portedAnimeGroup2 } from './group-2.js';

export const portedAnimeConfigs = [
  ...portedAnimeGroup1,
  ...portedAnimeGroup2,
] as const;
