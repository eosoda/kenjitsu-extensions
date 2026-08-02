import type { PortedAnimeConfig } from '../ported.js';

export const portedAnimeGroup1: readonly PortedAnimeConfig[] = [
  { id: 'anikyuu', name: 'Anikyuu', baseUrl: 'https://anikyuu.to', family: 'animestream', sourceExtractor: 'anikyuu' },
  {
    id: 'animefire',
    name: 'Anime Fire',
    baseUrl: 'https://animefire.io',
    family: 'html',
    searchPaths: [query => `/pesquisar/${encodeURIComponent(query.trim().toLowerCase()).replace(/%20/g, '-')}/1`],
    searchSelectors: ['article.cardUltimosEps > a'],
    episodeSelectors: ['div.div_video_list > a'],
  },
  { id: 'animeito', name: 'Animeito', baseUrl: 'https://animesonline.io', family: 'animestream', sourceExtractor: 'animeito' },
  { id: 'animeplay', name: 'Anime Play', baseUrl: 'https://animeplay.cloud', family: 'dooplay' },
  { id: 'animeplayer', name: 'AnimePlayer', baseUrl: 'https://animeplayer.com.br', family: 'dooplay' },
  { id: 'animeq', name: 'AnimeQ', baseUrl: 'https://animeq.net', family: 'dooplay' },
  { id: 'animesbr', name: 'Animes BR', baseUrl: 'https://animesbr.tv', family: 'dooplay' },
  { id: 'animescx', name: 'Animes CX', baseUrl: 'https://animescx.com.br', family: 'html' },
];
