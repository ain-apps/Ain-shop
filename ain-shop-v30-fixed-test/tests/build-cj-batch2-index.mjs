// Build all Batch 2 index assets (one per feed) into the shared web dir.
// Run: node tests/build-cj-batch2-index.mjs
// Calls tests/build-cj-feed-index.mjs per feed (same as Batch 1).
// Store labels: the shopper-facing store name; feeds sharing one CJ
// advertiser get distinct labels where the feed is a distinct storefront
// (GameFly Rentals/Sales, Puma/Cobra Golf, RSE BGMgirl/iseehair,
// Nortiv 8 / Bruno Marc / ALLSWIFT).
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const FEEDS = [
  ['cj-torras-enus-merged.json', 'Torras', 'feed-cj-torras-enus.json'],
  ['cj-torras-us-merged.json', 'Torras', 'feed-cj-torras-us.json'],
  ['cj-ugreen-us-merged.json', 'Ugreen', 'feed-cj-ugreen-us.json'],
  ['cj-ugreen-nas-merged.json', 'Ugreen', 'feed-cj-ugreen-nas.json'],
  ['cj-aurzen-merged.json', 'Aurzen', 'feed-cj-aurzen.json'],
  ['cj-horow-us-merged.json', 'HOROW', 'feed-cj-horow-us.json'],
  ['cj-homsee-merged.json', 'Homsee', 'feed-cj-homsee.json'],
  ['cj-click-grow-merged.json', 'Click & Grow', 'feed-cj-click-grow.json'],
  ['cj-aootek-merged.json', 'Aootek', 'feed-cj-aootek.json'],
  ['cj-switchbot-us-merged.json', 'SwitchBot', 'feed-cj-switchbot-us.json'],
  ['cj-mova-us-merged.json', 'MOVA', 'feed-cj-mova-us.json'],
  ['cj-xsense-us-merged.json', 'X-Sense', 'feed-cj-xsense-us.json'],
  ['cj-topoak-merged.json', 'TOPOAK', 'feed-cj-topoak.json'],
  ['cj-fufu-gaga-merged.json', 'FUFU&GAGA', 'feed-cj-fufu-gaga.json'],
  ['cj-kincmo-merged.json', 'Kincmo', 'feed-cj-kincmo.json'],
  ['cj-nortiv8-merged.json', 'Nortiv 8', 'feed-cj-nortiv8.json'],
  ['cj-bruno-marc-merged.json', 'Bruno Marc', 'feed-cj-bruno-marc.json'],
  ['cj-allswift-merged.json', 'ALLSWIFT', 'feed-cj-allswift.json'],
  ['cj-destira-merged.json', 'Destira', 'feed-cj-destira.json'],
  ['cj-watchgang-merged.json', 'Watch Gang', 'feed-cj-watchgang.json'],
  ['cj-jeulia-merged.json', 'Jeulia', 'feed-cj-jeulia.json'],
  ['cj-cashmere-merged.json', 'Cashmere Boutique', 'feed-cj-cashmere.json'],
  ['cj-durango-merged.json', 'DurangoBoots', 'feed-cj-durango.json'],
  ['cj-vy-jewelry-merged.json', 'VY Jewelry', 'feed-cj-vy-jewelry.json'],
  ['cj-fragranceshop-merged.json', 'FragranceShop', 'feed-cj-fragranceshop.json'],
  ['cj-perfumania-merged.json', 'Perfumania', 'feed-cj-perfumania.json'],
  ['cj-unice-seo-merged.json', 'UNice', 'feed-cj-unice-seo.json'],
  ['cj-amore-mall-merged.json', 'Amore Mall', 'feed-cj-amore-mall.json'],
  ['cj-unice-merged.json', 'UNice', 'feed-cj-unice.json'],
  ['cj-rse-bgmgirl-merged.json', 'RSE BGMgirl', 'feed-cj-rse-bgmgirl.json'],
  ['cj-rse-iseehair-merged.json', 'RSE iseehair', 'feed-cj-rse-iseehair.json'],
  ['cj-gamefly-rentals-merged.json', 'GameFly Rentals', 'feed-cj-gamefly-rentals.json'],
  ['cj-gamefly-sales-merged.json', 'GameFly Sales', 'feed-cj-gamefly-sales.json'],
  ['cj-diecast-merged.json', 'Diecast', 'feed-cj-diecast.json'],
  ['cj-yuplay-merged.json', 'YUPLAY', 'feed-cj-yuplay.json'],
  ['cj-bc-babycare-merged.json', 'Bc Babycare', 'feed-cj-bc-babycare.json'],
  ['cj-soccergarage-merged.json', 'SoccerGarage', 'feed-cj-soccergarage.json'],
  ['cj-puma-golf-merged.json', 'Puma Golf', 'feed-cj-puma-golf.json'],
  ['cj-cobra-golf-merged.json', 'Cobra Golf', 'feed-cj-cobra-golf.json'],
  ['cj-pinemeadow-merged.json', 'Pinemeadow Golf', 'feed-cj-pinemeadow.json'],
];
const OUT_DIR = '../../ain-shop-shared/web';
let totalBytes = 0, totalIdentities = 0;
const summary = [];
for (const [merged, store, asset] of FEEDS) {
  const out = execFileSync('node', [join(HERE, 'build-cj-feed-index.mjs'), merged, 'CJ', store, `${OUT_DIR}/${asset}`], { cwd: HERE, encoding: 'utf8' });
  const lines = out.trim().split('\n');
  const statsLine = lines.find((l) => l.startsWith('stats:'));
  const stats = JSON.parse(statsLine.slice('stats:'.length));
  const bytes = statSync(join(HERE, OUT_DIR, asset)).size;
  totalBytes += bytes; totalIdentities += stats.entries;
  summary.push({ asset, store, bytes, identities: stats.entries });
  console.log(`${asset}: ${bytes} bytes, ${stats.entries} identities`);
}
console.log(`TOTAL: ${FEEDS.length} assets, ${totalBytes} bytes, ${totalIdentities} identities`);
console.log(JSON.stringify(summary));
