import { createDecipheriv } from 'node:crypto';
import * as cheerio from 'cheerio';
import type { ClientConfig } from '../../models/base.js';
import { AnimeParser } from '../../models/animeparser.js';
import { detect, unpack } from '../../utils/unpacker.js';
import type {
  IAnimeInfoResponse,
  IBaseAnime,
  IBaseAnimeInfo,
  IBaseAnimeEpisodes,
} from '../../types/anime.js';
import type {
  IBase,
  IBaseEpisodes,
  IBaseMediaInfo,
  IResponse,
  ISourceBaseResponse,
  IVideoSource,
} from '../../types/base.js';

export type PortedAnimeFamily = 'animestream' | 'dooplay' | 'html';

export interface PortedAnimeConfig {
  id: string;
  name: string;
  baseUrl: string;
  family: PortedAnimeFamily;
  isNsfw?: boolean;
  searchPaths?: readonly ((query: string) => string)[];
  searchSelectors?: readonly string[];
  episodeSelectors?: readonly string[];
  titleSelectors?: readonly string[];
  sourceExtractor?: 'anikyuu' | 'animeito';
}

interface EpisodePayload {
  url?: string;
  page?: string;
  number?: number;
  title?: string;
  post?: string;
  type?: string;
  nume?: string;
}

interface PlaybackPayload {
  iv: string;
  payload: string;
  key_parts: string[];
  version?: string | number;
}

const VIDEO_URL = /https?:\/\/[^\s"'\\<>]+?(?:(?:\.(?:m3u8|mp4|mpd))(?:[?#][^\s"'\\<>]*)?|(?:[?&](?:mime|type|format)=video%2F|video\/)(?:m3u8|mp4|mpd)[^\s"'\\<>]*)/gi;
const EMBED_URL = /https?:\/\/[^\s"'\\<>]+/gi;
const EXCLUDED_PATH = /(?:\/wp-json|\/wp-admin|\/feed|\/tag\/|\/genre|\/genero|\/categoria|\/page\/\d|\/login|\/register|\/contato|\/sobre|\/terms|\/privacy)/i;
const NAVIGATION_PATH = /^\/(?:home|anime|animes|doramas|episodios|buscar|busca|search|generos?)\/?$/i;
const NAVIGATION_TITLE = /^(?:home|anime|animes|assistir animes online.*|animes legendados.*|buscar|pesquisa|search)$/i;

type CheerioRoot = cheerio.CheerioAPI | cheerio.Cheerio<any>;

const selectFrom = (root: CheerioRoot, selector: string): cheerio.Cheerio<any> =>
  typeof root === 'function' ? root(selector) : root.find(selector);

const textOf = (root: CheerioRoot, selectors: readonly string[]): string | null => {
  for (const selector of selectors) {
    const value = selectFrom(root, selector).first().text().trim();
    if (value) return value;
  }
  return null;
};

const attributeOf = (root: CheerioRoot, selectors: readonly string[], attributes: readonly string[]): string | null => {
  for (const selector of selectors) {
    const element = selectFrom(root, selector).first();
    for (const attribute of attributes) {
      const value = element.attr(attribute)?.trim();
      if (value) return value;
    }
  }
  return null;
};

const absoluteUrl = (value: string | undefined, baseUrl: string): string | null => {
  if (!value) return null;
  const normalized = value.trim().replace(/\\\//g, '/');
  if (!normalized || normalized.startsWith('#') || /^(?:data|javascript|mailto|tel):/i.test(normalized)) return null;
  try {
    return new URL(normalized, baseUrl).toString();
  } catch {
    return null;
  }
};

const normalizePath = (value: string, baseUrl: string): string => {
  const url = absoluteUrl(value, baseUrl);
  if (!url) return value;
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
};

const slug = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

const encodePayload = (payload: EpisodePayload): string =>
  Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');

const decodePayload = (value: string): EpisodePayload | null => {
  try {
    return JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as EpisodePayload;
  } catch {
    return null;
  }
};

const parseNumber = (value: string): number | null => {
  const match = value.match(/(?:epis[oó]dio|episode|ep\.?|x)\s*[-.:#/_]?\s*(\d+(?:\.\d+)?)/i);
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isFinite(number) ? number : null;
};

const parseNumericAttribute = (value: string | undefined): number | null => {
  if (!value || !/^\s*\d+(?:\.\d+)?\s*$/.test(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const extractJsonArray = (value: string, start: number): string | null => {
  const opening = value.indexOf('[', start);
  if (opening < 0) return null;

  let depth = 0;
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let index = opening; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (character === '\\') {
        escaped = true;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '[') depth += 1;
    if (character === ']') {
      depth -= 1;
      if (depth === 0) return value.slice(opening, index + 1);
    }
  }
  return null;
};

const qualityOf = (url: string): string | undefined => {
  const match = url.match(/(\d{3,4}p)/i);
  return match?.[1];
};

const isMediaUrl = (url: string): boolean =>
  /(?:\.(?:m3u8|mp4|mpd)(?:$|[?#])|[?&](?:mime|type|format)=video(?:%2f|\/)(?:m3u8|mp4|mpd))/i.test(url);

const sourceFromUrl = (url: string) => ({
  url,
  isM3u8: /\.m3u8(?:$|[?#])/i.test(url),
  type: /\.m3u8(?:$|[?#])/i.test(url) || /[?&](?:mime|type|format)=video(?:%2f|\/)m3u8/i.test(url)
    ? 'hls'
    : /\.mpd(?:$|[?#])/i.test(url) || /[?&](?:mime|type|format)=video(?:%2f|\/)mpd/i.test(url)
      ? 'dash'
      : 'mp4',
  quality: qualityOf(url),
});

const unique = <T>(items: T[], key: (item: T) => string): T[] => {
  const seen = new Set<string>();
  return items.filter(item => {
    const value = key(item);
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
};

/**
 * HTML adapter for the AnYomi Portuguese source modules.
 *
 * The upstream project is Kotlin/Android. This adapter keeps the source
 * boundary in TypeScript and intentionally stores only opaque episode
 * descriptors; resolved media URLs are fetched on demand and never returned
 * as persistent catalog data.
 */
export class PortedAnimeParser extends AnimeParser {
  private readonly config: PortedAnimeConfig;

  constructor(config: PortedAnimeConfig, baseUrl = config.baseUrl, options: ClientConfig = {}) {
    super(baseUrl, options);
    this.config = { ...config, baseUrl };
    this.baseUrl = baseUrl;
  }

  override async search(query: string): Promise<IResponse<IBase[] | []>> {
    if (!query.trim()) return { data: [], error: this.formatHttpError(400), status: 400 };

    try {
      for (const path of this.searchPaths(query)) {
        const response = await this.client.fetch(path, { method: 'GET' });
        if (!response.ok) continue;
        const items = this.parseSearch(await response.text());
        if (items.length) return { data: items };
      }
      return { data: [], error: 'No results found', status: 404 };
    } catch (error) {
      return { data: [], error: error instanceof Error ? error.message : 'Unknown error', status: 500 };
    }
  }

  override async fetchAnimeInfo(id: string): Promise<IAnimeInfoResponse<IBaseMediaInfo | null>> {
    if (!id) return { data: null, providerEpisodes: [], error: this.formatHttpError(400), status: 400 };

    try {
      const url = absoluteUrl(id, this.baseUrl);
      if (!url) return { data: null, providerEpisodes: [], error: 'Invalid anime id', status: 400 };
      const response = await this.client.fetch(url, { method: 'GET' });
      if (!response.ok) {
        return { data: null, providerEpisodes: [], error: response.statusText, status: response.status };
      }
      return this.parseInfo(await response.text(), url);
    } catch (error) {
      return {
        data: null,
        providerEpisodes: [],
        error: error instanceof Error ? error.message : 'Unknown error',
        status: 500,
      };
    }
  }

  override async fetchSources(episodeId: string): Promise<ISourceBaseResponse<IVideoSource | null>> {
    if (!episodeId) {
      return { headers: { Referer: null }, data: null, error: 'Missing required params: episodeId', status: 400 };
    }

    try {
      const payload = decodePayload(episodeId) ?? { url: episodeId };
      const pageUrl = absoluteUrl(payload.page ?? payload.url, this.baseUrl) ?? this.baseUrl;
      let targetUrl = absoluteUrl(payload.url, this.baseUrl);
      let sources: ReturnType<typeof sourceFromUrl>[] = [];

      if (this.config.family === 'dooplay' && payload.post && payload.nume) {
        const embedUrl = await this.fetchDooPlayEmbed(payload.post, payload.nume, payload.type, pageUrl);
        targetUrl = embedUrl ?? targetUrl;
      }

      if (!targetUrl) return { headers: { Referer: pageUrl }, data: null, error: 'Episode URL not found', status: 404 };

      const visited = new Set<string>();
      if (this.config.family === 'dooplay' && !(payload.post && payload.nume)) {
        sources = await this.resolveDooPlayPage(targetUrl, pageUrl, visited);
      }
      if (!sources.length) {
        sources = await this.resolveMedia(targetUrl, pageUrl, visited, 0);
      }
      const distinctSources = unique(sources, source => source.url ?? '');
      if (!distinctSources.length) {
        return { headers: { Referer: pageUrl }, data: null, error: 'No valid sources found', status: 404 };
      }

      return { headers: { Referer: pageUrl }, data: { sources: distinctSources } };
    } catch (error) {
      return {
        headers: { Referer: null },
        data: null,
        error: error instanceof Error ? error.message : 'Unknown error',
        status: 500,
      };
    }
  }

  private searchPaths(query: string): string[] {
    if (this.config.searchPaths) {
      return this.config.searchPaths.map(path => absoluteUrl(path(query), this.baseUrl)).filter((path): path is string => Boolean(path));
    }

    const encoded = encodeURIComponent(query.trim());
    const searchSlug = slug(query);
    switch (this.config.family) {
      case 'animestream':
        return [`${this.baseUrl}/search?keyword=${encoded}`, `${this.baseUrl}/?s=${encoded}`];
      case 'dooplay':
        return [`${this.baseUrl}/?s=${encoded}`, `${this.baseUrl}/search/${searchSlug}`];
      default:
        return [`${this.baseUrl}/?s=${encoded}`, `${this.baseUrl}/search?q=${encoded}`, `${this.baseUrl}/buscar?keyword=${encoded}`];
    }
  }

  private parseSearch(html: string): IBase[] {
    const $ = cheerio.load(html);
    const selectors = this.config.searchSelectors ?? [
      '.result-item',
      '.item',
      'article',
      '.anime-card',
      '.anime-item',
      '.ultimosAnimesHomeItem',
    ];
    const results: IBase[] = [];
    const baseOrigin = new URL(this.baseUrl).origin;

    for (const selector of selectors) {
      $(selector).each((_, element) => {
        const root = $(element);
        const anchor = root.is('a[href]') ? root : root.find('a[href]').first();
        const href = anchor.attr('href');
        const url = absoluteUrl(href, this.baseUrl);
        if (!url || new URL(url).origin !== baseOrigin) return;

        const title =
          textOf(root, [
            'h1',
            'h2',
            'h3',
            'h4',
            '.title',
            '.name',
            '.animeTitle',
            '.tt',
            '.ultimosAnimesHomeItemInfosNome',
            '.rl_nome_anime',
            '.pagina-titulo h1',
          ]) ??
          anchor.attr('title')?.trim() ??
          attributeOf(root, ['img'], ['title', 'alt']) ??
          anchor.text().trim();
        const pathname = new URL(url).pathname;
        if (!title || title.length < 2 || EXCLUDED_PATH.test(pathname) || NAVIGATION_PATH.test(pathname) || NAVIGATION_TITLE.test(title)) return;

        const poster = attributeOf(root, ['img'], ['data-src', 'data-lazy-src', 'data-original', 'src']);
        results.push({ id: normalizePath(url, this.baseUrl), name: title, romaji: title, posterImage: absoluteUrl(poster ?? undefined, url) });
      });
      if (results.length >= 20) break;
    }

    return unique(results, item => String(item.id));
  }

  private parseInfo(html: string, pageUrl: string): IAnimeInfoResponse<IBaseAnimeInfo | null> {
    const $ = cheerio.load(html);
    const title = textOf($, this.config.titleSelectors ?? [
      'h1',
      '.sheader .data > h1',
      '.div_anime_names h1',
      '.rl_nome_anime',
      '.infotitle',
      'meta[property="og:title"]',
    ]) ?? new URL(pageUrl).pathname.split('/').filter(Boolean).at(-1) ?? this.config.name;
    const poster = attributeOf($, [
      '.sheader .poster img',
      '.divDivAnimeInfo .sub_animepage_img img',
      '.poster img',
      '.infoimg img',
      'meta[property="og:image"]',
    ], ['data-src', 'data-lazy-src', 'data-original', 'src', 'content']);
    const synopsis = textOf($, ['.sinopse', '.divSinopse', '.infodes', '#info .wp-content', '.description', 'meta[property="og:description"]']);
    const genres = unique(
      [
        ...$('.sgeneros a, .spanGeneros, .genre a, .genres a, .infotags a, .rl_anime_meta a').map((_, element) => $(element).text().trim()).get(),
      ].filter(Boolean),
      value => value,
    );
    const status = textOf($, ['.status', '.playon', '.animeInfo:contains(Status)', '.rl_anime_meta:contains(Status)']);
    const year = textOf($, ['.year', '.infoyear', '.animeInfo:contains(Ano)']);
    const episodes = this.parseEpisodes($, pageUrl);
    const info: IBaseAnimeInfo = {
      id: normalizePath(pageUrl, this.baseUrl),
      name: title,
      romaji: title,
      type: textOf($, ['.type', '.animeInfo:contains(Tipo)']) ?? 'TV',
      releaseDate: year,
      synopsis,
      posterImage: absoluteUrl(poster ?? undefined, pageUrl),
      genres,
      status,
      totalEpisodes: episodes.length || null,
    };

    if (!episodes.length) {
      return { data: info, providerEpisodes: [] };
    }
    return { data: info, providerEpisodes: episodes };
  }

  private parseEpisodes($: cheerio.CheerioAPI, pageUrl: string): IBaseAnimeEpisodes[] {
    const embeddedEpisodes = this.parseEmbeddedEpisodes($, pageUrl);
    if (embeddedEpisodes.length) return embeddedEpisodes;

    const selectors = this.config.episodeSelectors ?? [
      'div.div_video_list > a',
      'div.item_ep > a',
      '.rl_anime_episodios article',
      'div.eplister li',
      '.episodios li',
      '.episodes a',
      'a[href*="episodio"]',
      '.episode-card',
      'a[href*="episode"]',
      'li[data-nume]',
    ];
    const episodes: IBaseAnimeEpisodes[] = [];
    for (const selector of selectors) {
      $(selector).each((_, element) => {
        const root = $(element);
        const anchor = root.is('a[href]') ? root : root.find('a[href]').first();
        const href = anchor.attr('href') ?? root.attr('data-url') ?? root.attr('data-href');
        const number =
          [
            root.attr('data-episode-number'),
            root.attr('data-episode'),
            root.attr('data-number'),
            root.attr('data-ep'),
          ]
            .map(parseNumericAttribute)
            .find((value): value is number => value !== null) ??
          [
            href,
            root.attr('title'),
            root.attr('aria-label'),
            anchor.attr('title'),
            anchor.attr('aria-label'),
            textOf(root, ['.epl-num', '.ep-num', '.episode-number', '.episode-num']),
            root.text(),
          ]
            .filter(Boolean)
            .map(value => parseNumericAttribute(String(value).trim()) ?? parseNumber(String(value)))
            .find((value): value is number => value !== null) ??
          null;
        const title =
          root.find('.title, .episodiotitle, .epl-title, .ep-title, .episode-title, h3, h4').first().text().trim() ||
          root.attr('data-episode-title')?.trim() ||
          attributeOf(root, ['img'], ['alt', 'title']) ||
          root.attr('title')?.trim() ||
          root.text().trim() ||
          null;
        const post = root.attr('data-post');
        const nume = root.attr('data-nume');
        const looksLikeEpisode =
          number !== null ||
          Boolean(post && nume) ||
          /(?:epis[oó]dio|episode)(?:[-_/][^/]*\d|\s+\d)/i.test(href ?? '');
        if (!looksLikeEpisode) return;

        const payload: EpisodePayload = {
          url: href ? absoluteUrl(href, pageUrl) ?? undefined : undefined,
          page: pageUrl,
          number: number ?? undefined,
          title: title ?? undefined,
          post: post || undefined,
          type: root.attr('data-type') || undefined,
          nume: nume || undefined,
        };
        const episodeId = encodePayload(payload);
        episodes.push({ episodeId, episodeNumber: number, title, hasSub: true, hasDub: /dub/i.test(root.text()) });
      });
      if (episodes.length >= 1 && (this.config.episodeSelectors || episodes.length >= 100)) break;
    }
    return unique(episodes.sort((a, b) => (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0)), episode => episode.episodeId ?? '');
  }

  private parseEmbeddedEpisodes($: cheerio.CheerioAPI, pageUrl: string): IBaseAnimeEpisodes[] {
    const scripts = $('script')
      .map((_, element) => $(element).html() || $(element).text())
      .get();

    for (const script of scripts) {
      const marker = /\b(?:const|let|var)\s+allEpisodes\s*=\s*/i.exec(script);
      if (!marker || marker.index == null) continue;
      const json = extractJsonArray(script, marker.index + marker[0].length);
      if (!json) continue;

      try {
        const rows = JSON.parse(json) as Array<Record<string, unknown>>;
        const episodes = rows
          .map((row) => {
            const number = parseNumericAttribute(String(row.episodio ?? row.episodeNumber ?? row.number ?? ''));
            if (number == null) return null;
            const href = typeof row.link === 'string' ? row.link : undefined;
            const episodeUrl = href ? absoluteUrl(href, pageUrl) : null;
            const title = typeof row.episode_name === 'string' && row.episode_name.trim()
              ? row.episode_name.trim()
              : `Episódio ${number}`;
            const payload: EpisodePayload = {
              url: episodeUrl ?? undefined,
              page: pageUrl,
              number,
              title,
            };
            return {
              episodeId: encodePayload(payload),
              episodeNumber: number,
              title,
              hasSub: true,
              hasDub: String(row.audio ?? '').toLowerCase().includes('ptbr') || String(row.audio ?? '').toLowerCase().includes('dub'),
            } satisfies IBaseAnimeEpisodes;
          })
          .filter((episode): episode is NonNullable<typeof episode> => Boolean(episode));
        if (episodes.length) return unique(episodes, episode => episode.episodeId ?? '');
      } catch {
        // Embedded episode payloads are provider-specific; continue with HTML selectors.
      }
    }
    return [];
  }

  private extractEmbedUrl(text: string): string | null {
    const decoded = text.replace(/\\u002F/g, '/').replace(/\\\//g, '/');
    const match = decoded.match(/(?:embed_url|embed|iframe|file|src)["'\s:=]+(["']?)(https?:\/\/[^"'\s,}]+)\1/i);
    return match?.[2] ?? decoded.match(EMBED_URL)?.[0] ?? null;
  }

  private async fetchDooPlayEmbed(post: string, nume: string, type = 'movie', referer = this.baseUrl): Promise<string | null> {
    const apiResponse = await this.client.fetch(`${this.baseUrl}/wp-json/dooplayer/v2/${post}/${type}/${nume}`, {
      method: 'GET',
      headers: { Referer: referer },
    });
    if (apiResponse.ok) {
      const embedUrl = this.extractEmbedUrl(await apiResponse.text());
      if (embedUrl) return embedUrl;
    }

    const form = new URLSearchParams({ action: 'doo_player_ajax', post, nume, type });
    const playerResponse = await this.client.fetch(`${this.baseUrl}/wp-admin/admin-ajax.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: referer },
      body: form.toString(),
    });
    return playerResponse.ok ? this.extractEmbedUrl(await playerResponse.text()) : null;
  }

  private async resolveDooPlayPage(url: string, referer: string, visited: Set<string>): Promise<ReturnType<typeof sourceFromUrl>[]> {
    const response = await this.client.fetch(url, { method: 'GET', headers: { Referer: referer } });
    if (!response.ok) return [];
    const html = await response.text();
    const $ = cheerio.load(html);
    const players = $('ul#playeroptionsul li[data-post][data-nume]');
    const results: ReturnType<typeof sourceFromUrl>[] = [];

    for (const element of players.toArray()) {
      const player = $(element);
      const embedUrl = await this.fetchDooPlayEmbed(
        player.attr('data-post')!,
        player.attr('data-nume')!,
        player.attr('data-type') || 'movie',
        url,
      );
      if (embedUrl) results.push(...(await this.resolveMedia(embedUrl, url, visited, 0)));
    }

    const placeholders = $('.player-placeholder[data-src]')
      .map((_, element) => $(element).attr('data-src'))
      .get()
      .map(value => absoluteUrl(value, url))
      .filter((value): value is string => Boolean(value));
    for (const placeholder of placeholders.slice(0, 3)) {
      results.push(...(await this.resolveMedia(placeholder, url, visited, 0)));
    }
    return results;
  }

  private async resolveMedia(url: string, referer: string, visited: Set<string>, depth: number): Promise<ReturnType<typeof sourceFromUrl>[]> {
    if (depth > 2 || visited.has(url)) return [];
    visited.add(url);

    if (isMediaUrl(url)) return [sourceFromUrl(url)];

    if (/blogger\.com/i.test(url)) {
      return this.resolveBloggerSource(url, referer);
    }
    if (this.config.sourceExtractor === 'anikyuu' && /(byselapuix\.com|strmup\.to|filemoon)/i.test(url)) {
      return this.resolveAnikyuuSource(url, referer);
    }
    if (this.config.sourceExtractor === 'animeito' && /anidrive\.click/i.test(url)) {
      return this.resolveAnimeItoSource(url, referer);
    }

    const response = await this.client.fetch(url, {
      method: 'GET',
      headers: { Referer: referer, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
    });
    if (!response.ok) return [];
    const html = await response.text();
    const $ = cheerio.load(html);
    const directUrls = this.extractVideoUrls(html, $).map(value => absoluteUrl(value, url)).filter((value): value is string => Boolean(value));
    const sources = directUrls.map(sourceFromUrl);
    if (sources.length) return sources;

    const videoEndpoints = $('video[data-video-src]')
      .map((_, element) => $(element).attr('data-video-src'))
      .get()
      .map(value => absoluteUrl(value, url))
      .filter((value): value is string => Boolean(value));
    for (const endpoint of unique(videoEndpoints, value => value)) {
      if (visited.has(endpoint)) continue;
      visited.add(endpoint);
      const endpointResponse = await this.client.fetch(endpoint, { method: 'GET', headers: { Referer: url } });
      if (!endpointResponse.ok) continue;
      const endpointText = await endpointResponse.text();
      const endpointSources = this.extractVideoUrls(endpointText, cheerio.load(endpointText))
        .map(value => absoluteUrl(value, endpoint))
        .filter((value): value is string => Boolean(value))
        .map(sourceFromUrl);
      if (endpointSources.length) return endpointSources;
    }

    const frames = $('iframe[src], iframe[data-litespeed-src], iframe[data-src], video[src], video source[src], embed[src]')
      .map((_, element) => {
        const node = $(element);
        return node.attr('src') ?? node.attr('data-litespeed-src') ?? node.attr('data-src');
      })
      .get()
      .map(value => absoluteUrl(value, url))
      .filter((value): value is string => Boolean(value));
    const decodedMarkup = html
      .replace(/\\u([0-9a-f]{4})/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)))
      .replace(/\\\//g, '/');
    const embeddedFrames = [...decodedMarkup.matchAll(/(?:["'](?:url|src|file|embed_url)["']\s*[:=]\s*["'])(https?:\/\/[^"']+)/gi)]
      .map(match => absoluteUrl(match[1], url))
      .filter((value): value is string => Boolean(value));
    frames.push(...embeddedFrames);
    for (const encodedFrame of $('[value]').map((_, element) => $(element).attr('value')).get()) {
      try {
        const decoded = Buffer.from(encodedFrame, 'base64').toString('utf8');
        const embeddedUrl = decoded.match(EMBED_URL)?.[0];
        if (embeddedUrl) {
          const resolved = absoluteUrl(embeddedUrl, url);
          if (resolved) frames.push(resolved);
        }
      } catch {
        // Not every value attribute is base64 encoded media markup.
      }
    }
    const nested = await Promise.all(unique([...embeddedFrames, ...frames], frame => frame).slice(0, 5).map(frame => this.resolveMedia(frame, url, visited, depth + 1)));
    return nested.flat();
  }

  private async resolveAnikyuuSource(url: string, referer: string): Promise<ReturnType<typeof sourceFromUrl>[]> {
    if (/strmup\.to/i.test(url)) {
      const code = new URL(url).pathname.split('/').filter(Boolean).at(-1);
      if (!code) return [];
      const response = await this.client.fetch(`https://strmup.to/ajax/stream?filecode=${encodeURIComponent(code)}`, {
        method: 'GET',
        headers: { Referer: referer },
      });
      if (!response.ok) return [];
      const urls = this.extractVideoUrls(await response.text(), cheerio.load(''));
      return urls.map(sourceFromUrl);
    }

    if (/filemoon/i.test(url)) return [];

    const parsed = new URL(url);
    const code = parsed.pathname.match(/\/(?:e|embed)\/([^/?#]+)/i)?.[1] ?? parsed.pathname.split('/').filter(Boolean).at(-1);
    if (!code) return [];

    const detailsResponse = await this.client.fetch(`${parsed.origin}/api/videos/${encodeURIComponent(code)}/details`, {
      method: 'GET',
      headers: { Referer: referer, Accept: 'application/json,*/*;q=0.8' },
    });
    if (!detailsResponse.ok) return [];

    const details = (await detailsResponse.json().catch(() => null)) as { embed_frame_url?: string } | null;
    const embedUrl = details?.embed_frame_url;
    const playbackOrigin = embedUrl ? new URL(embedUrl).origin : parsed.origin;
    const parentUrl = this.encodeUrlPath(url);
    const playbackHeaders = {
      Referer: embedUrl ?? url,
      'X-Embed-Origin': new URL(this.baseUrl).host,
      'X-Embed-Parent': parentUrl,
      'X-Embed-Referer': this.baseUrl,
      Accept: '*/*',
      'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache',
    };

    const playbackResponse = await this.client.fetch(`${playbackOrigin}/api/videos/${encodeURIComponent(code)}/`, {
      method: 'GET',
      headers: playbackHeaders,
    });
    if (!playbackResponse.ok) return [];
    const body = (await playbackResponse.json().catch(() => null)) as { playback?: PlaybackPayload } | null;
    if (!body?.playback) return [];

    try {
      const decrypted = this.decryptPlayback(body.playback);
      const sourceUrls = Array.isArray(decrypted.sources)
        ? decrypted.sources.map(source => source.url).filter((value): value is string => typeof value === 'string')
        : [];
      return sourceUrls.map(sourceFromUrl).filter(source => isMediaUrl(source.url));
    } catch {
      return [];
    }
  }

  private async resolveAnimeItoSource(url: string, referer: string): Promise<ReturnType<typeof sourceFromUrl>[]> {
    const response = await this.client.fetch(url, { method: 'GET', headers: { Referer: referer } });
    if (!response.ok) return [];
    const html = await response.text();
    const scripts = [html, ...this.decodeAnimeItoScripts(html)];
    const urls = unique(
      scripts.flatMap(script => this.extractVideoUrls(script, cheerio.load(script))),
      value => value,
    )
      .map(value => absoluteUrl(value, url))
      .filter((value): value is string => Boolean(value));
    return urls.map(sourceFromUrl).filter(source => isMediaUrl(source.url));
  }

  private async resolveBloggerSource(url: string, referer: string): Promise<ReturnType<typeof sourceFromUrl>[]> {
    const response = await this.client.fetch(url, { method: 'GET', headers: { Referer: referer } });
    if (!response.ok) return [];
    const body = await response.text();
    const direct = this.extractVideoUrls(body, cheerio.load(body));
    if (direct.length) return direct.map(sourceFromUrl);

    const token = new URL(url).searchParams.get('token');
    const fSid = body.match(/FdrFJe\\?":\\?"([^"\\]+)/i)?.[1];
    const build = body.match(/cfb2h\\?":\\?"([^"\\]+)/i)?.[1];
    if (!token || !fSid || !build) return [];

    const reqid = Math.floor(Date.now() / 1000) % 86400;
    const rpcUrl = new URL('https://www.blogger.com/_/BloggerVideoPlayerUi/data/batchexecute');
    rpcUrl.search = new URLSearchParams({
      rpcids: 'WcwnYd',
      'source-path': '/video.g',
      'f.sid': fSid,
      bl: build,
      hl: 'en-US',
      _reqid: String(reqid),
      rt: 'c',
    }).toString();
    const rpcBody = new URLSearchParams({
      'f.req': JSON.stringify([[['WcwnYd', JSON.stringify([token, '', 0]), null, 'generic']]]),
    });
    const rpcResponse = await this.client.fetch(rpcUrl, {
      method: 'POST',
      headers: {
        Referer: 'https://www.blogger.com/',
        Accept: '*/*',
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'X-Same-Domain': '1',
      },
      body: rpcBody.toString(),
    });
    if (!rpcResponse.ok) return [];
    return this.extractVideoUrls(await rpcResponse.text(), cheerio.load('')).map(sourceFromUrl);
  }

  private decodeAnimeItoScripts(html: string): string[] {
    const decoded: string[] = [];
    const functionMatch = html.match(/function\s+(_[A-Za-z0-9]+)\([^)]*\)\{/);
    if (functionMatch) {
      const functionName = functionMatch[1];
      const callStart = html.indexOf(`}${functionName}(`, functionMatch.index ?? 0);
      if (callStart >= 0) {
        const call = html.slice(callStart + 1);
        const args = call.match(new RegExp(`${functionName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\((\\[[\\s\\S]*?\\]),\\s*(\\[[\\s\\S]*?\\]),\\s*(["'])([^"']+)\\3\\)`));
        if (args) {
          try {
            const chunks = JSON.parse(args[1]) as string[];
            const indexes = JSON.parse(args[2]) as number[];
            const key = Buffer.from(args[4], 'base64');
            const encrypted = Buffer.from(indexes.map(index => chunks[index]).join(''), 'base64');
            const plaintext = Buffer.alloc(encrypted.length);
            for (let index = 0; index < encrypted.length; index += 1) plaintext[index] = encrypted[index] ^ key[index % key.length];
            decoded.push(plaintext.toString('utf8'));
          } catch {
            // The player rotates its obfuscation format; keep the regular parser available.
          }
        }
      }
    }

    for (const match of html.matchAll(/AnimeiTo\.Run\s*\(([^)]*)\)/gi)) {
      const encoded = match[1].replace(/["'\s+]/g, '').replace(/[^A-Za-z0-9+/=_-]/g, '');
      try {
        const script = Buffer.from(encoded, 'base64').toString('utf8');
        decoded.push(detect(script) ? unpack(script) : script);
      } catch {
        // Ignore malformed legacy player payloads.
      }
    }
    return decoded;
  }

  private encodeUrlPath(value: string): string {
    const parsed = new URL(value);
    const pathname = parsed.pathname
      .split('/')
      .map(segment => (segment ? encodeURIComponent(decodeURIComponent(segment)) : ''))
      .join('/');
    return `${parsed.origin}${pathname}${parsed.search}${parsed.hash}`;
  }

  private decryptPlayback(playback: PlaybackPayload): { sources?: Array<{ url?: string }> } {
    const decode = (value: string): Buffer => Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4), 'base64');
    const parts = Array.isArray(playback.key_parts) ? playback.key_parts : [];
    const version = Number(playback.version);
    const ordered = Number.isInteger(version) && version >= 1 && version <= 20
      ? [version, 31 - version].filter(index => index >= 1 && index <= parts.length).map(index => parts[index - 1]).filter(Boolean)
      : [];
    const candidates = [ordered, parts].filter(candidate => candidate.length);
    const encrypted = decode(playback.payload);
    const iv = decode(playback.iv);

    for (const candidate of candidates) {
      const key = Buffer.concat(candidate.map(decode));
      if (![16, 24, 32].includes(key.length)) continue;
      try {
        const decipher = createDecipheriv(`aes-${key.length * 8}-gcm`, key, iv) as ReturnType<typeof createDecipheriv> & {
          setAuthTag(tag: Buffer): void;
        };
        decipher.setAuthTag(encrypted.subarray(-16));
        const plaintext = Buffer.concat([decipher.update(encrypted.subarray(0, -16)), decipher.final()]).toString('utf8');
        return JSON.parse(plaintext) as { sources?: Array<{ url?: string }> };
      } catch {
        // Try the next compatible key ordering.
      }
    }
    throw new Error('Unable to decrypt playback payload');
  }

  private extractVideoUrls(html: string, $: cheerio.CheerioAPI): string[] {
    const values: string[] = [];
    $('video source[src], video[src], source[src], a[href], [data-video-src], [data-src], [data-litespeed-src]').each((_, element) => {
      const node = $(element);
      values.push(
        node.attr('src') ??
          node.attr('href') ??
          node.attr('data-video-src') ??
          node.attr('data-src') ??
          node.attr('data-litespeed-src') ??
          '',
      );
    });
    values.push(...(html.match(VIDEO_URL) ?? []));

    let decoded = html;
    for (let round = 0; round < 2; round += 1) {
      decoded = decoded
        .replace(/\\\\u([0-9a-f]{4})/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)))
        .replace(/\\u([0-9a-f]{4})/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)))
        .replace(/\\\\\//g, '/')
        .replace(/\\\//g, '/');
    }
    decoded = decoded.replace(/&amp;/g, '&');
    values.push(...(decoded.match(VIDEO_URL) ?? []));

    return unique(
      values
        .map(value => value.replace(/^['"]|['"]$/g, '').trim())
        .filter(value => /(?:m3u8|mp4|mpd)/i.test(value)),
      value => value,
    );
  }
}
