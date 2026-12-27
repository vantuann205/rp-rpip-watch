import type { APIRoute } from 'astro';
import rpipsData from '../data/rpips-snapshot.json';
import historyData from '../data/pdao-history.json';
import { formatParamValue } from '../lib/abi.ts';
import { PARAMETER_SPECS } from '../lib/pdao-registry.ts';
import type { PdaoHistoryFile } from '../lib/url-state.ts';

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const GET: APIRoute = () => {
  const items: Array<{ title: string; link: string; guid: string; date: string; description: string }> = [];
  const history = historyData as PdaoHistoryFile;

  for (const ev of history.events.slice(0, 20)) {
    const spec = PARAMETER_SPECS.find((p) => p.id === ev.id);
    const unit = spec?.unit ?? 'count';
    items.push({
      title: `pDAO change: ${ev.settingPath} (${formatParamValue(ev.previousRaw, unit)} -> ${formatParamValue(ev.currentRaw, unit)})`,
      link: `https://rpip.esvn.tech/?tab=pdao&q=${encodeURIComponent(ev.settingPath)}`,
      guid: `pdao-${ev.blockNumber}-${ev.id}`,
      date: new Date(ev.detectedAt).toUTCString(),
      description: `Contract namespace ${ev.contract} changed at Ethereum mainnet block #${ev.blockNumber}.`,
    });
  }

  for (const tr of rpipsData.transitions.slice(0, 30)) {
    const from = tr.fromStatus ? `${tr.fromStatus} -> ` : '';
    items.push({
      title: `RPIP-${tr.rpip}: ${from}${tr.toStatus} — ${tr.title}`,
      link: tr.commitUrl,
      guid: `rpip-${tr.rpip}-${tr.commitSha}-${tr.toStatus}`,
      date: new Date(tr.date).toUTCString(),
      description: `Commit ${tr.commitSha}: ${tr.message}`,
    });
  }

  for (const pr of rpipsData.openPrs.slice(0, 15)) {
    items.push({
      title: `Open PR #${pr.number}: ${pr.title}`,
      link: pr.url,
      guid: `pr-${pr.number}-${pr.updatedAt.slice(0, 10)}`,
      date: new Date(pr.updatedAt).toUTCString(),
      description: `Opened/updated by @${pr.author} in rocket-pool/RPIPs.`,
    });
  }

  items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>RP RPIP &amp; pDAO Watch</title>
    <link>https://rpip.esvn.tech</link>
    <description>Rocket Pool RPIP lifecycle status diffs, open PRs, and Ethereum mainnet pDAO parameter changes.</description>
    <language>en</language>
    <lastBuildDate>${new Date(rpipsData.generatedAt).toUTCString()}</lastBuildDate>
    <atom:link href="https://rpip.esvn.tech/rss.xml" rel="self" type="application/rss+xml"/>
${items
  .map(
    (item) => `    <item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <guid isPermaLink="false">${escapeXml(item.guid)}</guid>
      <pubDate>${escapeXml(item.date)}</pubDate>
      <description>${escapeXml(item.description)}</description>
    </item>`,
  )
  .join('\n')}
  </channel>
</rss>
`;

  return new Response(xml, {
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
    },
  });
};
