import type { PortedAnimeConfig } from '../ported.js';

export const portedAnimeGroup3: readonly PortedAnimeConfig[] = [
  {
    id: 'animesroll',
    name: 'Animes ROLL',
    baseUrl: 'https://anroll.tv',
    family: 'dooplay',
    searchSelectors: ['div.result-item article div.thumbnail > a'],
    episodeSelectors: ['ul.episodios > li a', 'div.eplister li'],
  },
  {
    id: 'anitube',
    name: 'Anitube',
    baseUrl: 'https://www.anitube.vip',
    family: 'html',
    searchPaths: [query => `/busca.php?s=${encodeURIComponent(query)}&submit=Buscar`],
    searchSelectors: ['div.lista_de_animes div.ani_loop_item_img > a'],
    episodeSelectors: ['div.animepag_episodios_item > a'],
  },
  { id: 'betteranimeio', name: 'BetterAnimeIo', baseUrl: 'https://betteranime.io', family: 'dooplay' },
  {
    id: 'dattebayobr',
    name: 'Dattebayo BR',
    baseUrl: 'https://www.dattebayo-br.com',
    family: 'html',
    searchPaths: [query => `/busca?busca=${encodeURIComponent(query)}&page=1`],
    searchSelectors: ['div.ultimosAnimesHomeItem'],
    episodeSelectors: ['div.ultimosEpisodiosHomeItem'],
  },
  { id: 'donghuanosekai', name: 'Donghua no Sekai', baseUrl: 'https://donghuanosekai.com', family: 'html' },
];
