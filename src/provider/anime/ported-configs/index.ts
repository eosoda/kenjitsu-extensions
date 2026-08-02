import { portedAnimeGroup1 } from './group-1.js';
import { portedAnimeGroup2 } from './group-2.js';
import { portedAnimeGroup3 } from './group-3.js';

export const portedAnimeConfigs = [
  ...portedAnimeGroup1,
  ...portedAnimeGroup2,
  ...portedAnimeGroup3,
] as const;
