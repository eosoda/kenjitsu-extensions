import { AnimeParser } from '../models/animeparser.js';
import type { ClientConfig } from '../models/base.js';
import { AniBD } from '../provider/anime/anibd.js';
import { AniDB } from '../provider/anime/anidb.js';
import { Anikoto } from '../provider/anime/anikoto.js';
import { Anizone } from '../provider/anime/anizone.js';
import { AnimeHeaven } from '../provider/anime/animeheaven.js';

export const animeExtensionCapabilities = ['search', 'info', 'episodes', 'sources'] as const;

export type AnimeExtensionCapability = (typeof animeExtensionCapabilities)[number];

export interface AnimeExtensionManifest {
  id: string;
  name: string;
  language: string;
  version: string;
  isNsfw: boolean;
  source: 'native' | 'ported';
  capabilities: readonly AnimeExtensionCapability[];
}

export interface AnimeExtensionDefinition {
  manifest: AnimeExtensionManifest;
  create: (options?: ClientConfig) => AnimeParser;
}

export interface AnimeExtensionRegistryOptions extends ClientConfig {
  baseUrls?: Partial<Record<'anizone' | 'anikoto' | 'anidb' | 'anibd' | 'animeheaven', string>>;
}

export class AnimeExtensionRegistry {
  private readonly definitions = new Map<string, AnimeExtensionDefinition>();

  register(definition: AnimeExtensionDefinition): this {
    if (this.definitions.has(definition.manifest.id)) {
      throw new Error(`Anime extension already registered: ${definition.manifest.id}`);
    }

    this.definitions.set(definition.manifest.id, definition);
    return this;
  }

  list(): AnimeExtensionManifest[] {
    return [...this.definitions.values()].map(definition => ({ ...definition.manifest }));
  }

  get(id: string): AnimeExtensionDefinition | undefined {
    return this.definitions.get(id);
  }

  create(id: string, options?: ClientConfig): AnimeParser {
    const definition = this.get(id);
    if (!definition) {
      throw new Error(`Unknown anime extension: ${id}`);
    }

    return definition.create(options);
  }
}

const nativeManifest = (id: string, name: string): AnimeExtensionManifest => ({
  id,
  name,
  language: 'multi',
  version: 'builtin',
  isNsfw: false,
  source: 'native',
  capabilities: animeExtensionCapabilities,
});

export const createAnimeExtensionRegistry = (options: AnimeExtensionRegistryOptions = {}): AnimeExtensionRegistry => {
  const { baseUrls, ...clientOptions } = options;
  const registry = new AnimeExtensionRegistry();

  registry
    .register({
      manifest: nativeManifest('anizone', 'AniZone'),
      create: instanceOptions => new Anizone(baseUrls?.anizone, { ...clientOptions, ...instanceOptions }),
    })
    .register({
      manifest: nativeManifest('anikoto', 'AniKoto'),
      create: instanceOptions => new Anikoto(baseUrls?.anikoto, { ...clientOptions, ...instanceOptions }),
    })
    .register({
      manifest: nativeManifest('anidb', 'AniDB'),
      create: instanceOptions => new AniDB(baseUrls?.anidb, { ...clientOptions, ...instanceOptions }),
    })
    .register({
      manifest: nativeManifest('anibd', 'AniBD'),
      create: instanceOptions => new AniBD(baseUrls?.anibd, { ...clientOptions, ...instanceOptions }),
    })
    .register({
      manifest: nativeManifest('animeheaven', 'AnimeHeaven'),
      create: instanceOptions => new AnimeHeaven(baseUrls?.animeheaven, { ...clientOptions, ...instanceOptions }),
    });

  return registry;
};
