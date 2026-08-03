
**kenjitsu-extensions** A lightweight Node.js scraper that extracts video sources from streaming sites.


> **Disclaimer:**
> This package is **unofficial** and has **no affiliation** with  any third-party providers. It does not host, own, or distribute content. All data remains the property of its respective owners.
-----

## AniStream self-hosted fork

This fork is consumed by the local self-hosted Kenjitsu stack. It currently contains 25 Portuguese ported extensions; the five native extensions live in the `kenjitsu` repository. Extensions whose upstream domains became unavailable were removed from the registry and remain preserved in `../extensions-source` for future domain updates.

Changes are developed in this fork, validated locally, and then merged into `main`. The official Kenjitsu repositories are never modified by the AniStream workflow.

```bash
npm install
npm run lint
npm test
npm run build
```

To review upstream changes without applying them automatically:

```bash
git fetch upstream --tags
git log --oneline HEAD..upstream/main
```


