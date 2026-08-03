import { describe, expect, it } from 'vitest';
import { AnimeExtensionRegistry, createAnimeExtensionRegistry } from '../src/registry/anime.js';

describe('anime extension registry', () => {
  it('lists all native and ported anime extensions with stable manifests', () => {
    const registry = createAnimeExtensionRegistry();
    const manifests = registry.list();

    expect(manifests.filter(manifest => manifest.source === 'native')).toEqual([
      expect.objectContaining({ id: 'anizone', source: 'native', isNsfw: false }),
      expect.objectContaining({ id: 'anikoto', source: 'native', isNsfw: false }),
      expect.objectContaining({ id: 'anidb', source: 'native', isNsfw: false }),
      expect.objectContaining({ id: 'anibd', source: 'native', isNsfw: false }),
      expect.objectContaining({ id: 'animeheaven', source: 'native', isNsfw: false }),
    ]);
    expect(manifests.filter(manifest => manifest.source === 'ported')).toHaveLength(25);
    expect(manifests.find(manifest => manifest.id === 'muitohentai')).toEqual(
      expect.objectContaining({ source: 'ported', isNsfw: true, language: 'pt-BR' }),
    );
    expect(manifests.find(manifest => manifest.id === 'animeplay')).toEqual(
      expect.objectContaining({ source: 'ported', isNsfw: false, language: 'pt-BR' }),
    );
  });

  it('creates an extension instance by provider id', () => {
    const registry = createAnimeExtensionRegistry({ baseUrls: { anizone: 'https://example.test' } });

    expect(registry.create('anizone')).toBeDefined();
    expect(registry.create('animefire')).toBeDefined();
  });

  it('rejects unknown and duplicate providers', () => {
    const registry = new AnimeExtensionRegistry();
    const definition = createAnimeExtensionRegistry().get('anizone');

    expect(definition).toBeDefined();
    registry.register(definition!);

    expect(() => registry.register(definition!)).toThrow('Anime extension already registered: anizone');
    expect(() => registry.create('missing')).toThrow('Unknown anime extension: missing');
  });
});
