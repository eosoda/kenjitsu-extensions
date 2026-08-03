import type { PortedAnimeConfig } from '../ported.js';

export const portedAnimeGroup2: readonly PortedAnimeConfig[] = [
  {
    id: 'animesdigital',
    name: 'Animes Digital',
    baseUrl: 'https://animesdigital.org',
    family: 'html',
    episodeSelectors: ['div.item_ep > a'],
    titleSelectors: ['.crw .dados h1', '.div_anime_names h1'],
  },
  { id: 'animesdrive', name: 'Animes Drive', baseUrl: 'https://animesdrive.online', family: 'dooplay' },
  { id: 'animesgratis', name: 'Top Animes', baseUrl: 'https://topanimes.net', family: 'dooplay' },
  { id: 'animesonlinecc', name: 'Animes Online CC', baseUrl: 'https://animesonlinecc.to', family: 'dooplay' },
  { id: 'animesonlinecloud', name: 'Animes Online Cloud', baseUrl: 'https://animesonline.cloud', family: 'dooplay' },
  {
    id: 'animesonlinevip',
    name: 'Animes Online Vip',
    baseUrl: 'https://animesonlinefhd.vip',
    family: 'html',
    searchPaths: [query => `/page/1/?s=${encodeURIComponent(query)}`, query => `/?s=${encodeURIComponent(query)}`],
    searchSelectors: ['div.videos div.video div.video-thumb a'],
    episodeSelectors: ['ul.episodios li a'],
  },
];
