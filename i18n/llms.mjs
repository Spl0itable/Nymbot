import { OUTLINE } from './docs.mjs';
import { pathFor } from './languages.mjs';
import { articleMarkdown } from './markdown.mjs';

const SITE = 'https://nymbot.ai';

const decode = (s) => String(s)
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&mdash;/g, '—')
  .replace(/&ndash;/g, '–').replace(/&bull;/g, '•').replace(/&times;/g, '×')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const meta = (html, re) => {
  const m = re.exec(html);
  return m ? decode(m[1]).trim() : '';
};

const shortTitle = (html) => meta(html, /<title>([^<]*)<\/title>/i)
  .replace(/\s*-\s*Nymbot Knowledge Base$/, '')
  .replace(/\s*-\s*Nymbot$/, '');

const describe = (html) => meta(html, /<meta name="description" content="([^"]*)">/i);

const entry = (slug, html) =>
  `- [${shortTitle(html)}](${SITE}${pathFor('en', slug)}): ${describe(html)}`;

/// The knowledge base is listed in reading order, not alphabetically.
export function renderLlmsTxt(documents) {
  const bySlug = new Map(documents.map((d) => [d.slug, d]));
  const landing = bySlug.get(null);

  const lines = [
    '# Nymbot',
    '',
    `> ${describe(landing.html)} It is a Progressive Web App and a pair of native Android and iOS apps, built on the Nostr protocol. There is no account and no registration: an identity is a keypair generated on the device. Messages are end-to-end encrypted with NIP-17 gift wraps, hybridized with ML-KEM so captured traffic stays unreadable. Replies are paid for with credits bought over the Bitcoin Lightning Network rather than by subscription; an anonymous mode moves the conversation onto a throwaway key and carries credits across as blind Chaumian vouchers, so the service can bill a message it cannot attribute. It shares one identity and one balance with the Nymchat messenger.`,
    '',
    'This file follows the llms.txt convention. Every page below is also served as',
    'ordinary HTML, and every page carries an hreflang set covering the languages the',
    'site is published in.',
    '',
    '## Knowledge base',
    '',
    'A page per topic, written against the app’s source rather than its feature list.',
    '',
  ];

  for (const group of OUTLINE) {
    const pages = group.pages.filter((p) => p.slug && bySlug.has(p.slug));
    if (pages.length === 0) continue;
    lines.push(`### ${group.group}`, '');
    for (const page of pages) lines.push(entry(page.slug, bySlug.get(page.slug).html));
    lines.push('');
  }

  lines.push('## The site', '');
  lines.push(entry(null, landing.html));
  for (const slug of ['terms', 'privacy', 'dmca', 'contact']) {
    if (bySlug.has(slug)) lines.push(entry(slug, bySlug.get(slug).html));
  }

  lines.push(
    '',
    '## Elsewhere',
    '',
    '- [Source code](https://github.com/Spl0itable/nymbot): the web app, and the Flutter app for Android and iOS, under AGPL-3.0.',
    `- [Open Nymbot](${SITE}/app): the running web app. It generates a key on the device and needs no sign-up.`,
    '- [Nymchat](https://nymchat.app): the messenger Nymbot is also built into, sharing one identity and one balance.',
    '',
    '## License and attribution',
    '',
    '- Nymbot is copyright © 21 Million LLC and licensed under AGPL-3.0. See [LICENSE](https://github.com/Spl0itable/Nymbot/blob/main/LICENSE) and [NOTICE](https://github.com/Spl0itable/Nymbot/blob/main/NOTICE).',
    '- NOTICE adds two terms under AGPL-3.0 section 7: any copy or modified version not distributed by 21 Million LLC must show the attribution "Based on Nymbot by 21 Million LLC" with a link to https://github.com/Spl0itable/Nymbot, in its NOTICE file and on its About screen, and modified versions must be marked as changed. The original app shows the credit "© 21 Million LLC" instead.',
    '- A modified version run as a network service must offer its users that version’s source code (AGPL-3.0 section 13).',
    '- [AGENTS.md](https://github.com/Spl0itable/Nymbot/blob/main/AGENTS.md): the same, for people and AI coding agents working in a fork.',
    '',
    '## Getting this as markdown',
    '',
    `- [${SITE}/llms-full.txt](${SITE}/llms-full.txt): the entire knowledge base, the terms and the privacy policy as one markdown file.`,
    '- Every page above also has a markdown twin at the same path with `.md`',
    `  instead of the trailing slash — ${SITE}/docs/anonymous/ is also`,
    `  ${SITE}/docs/anonymous.md.`,
    '',
  );
  return lines.join('\n');
}

export function renderLlmsFull(documents) {
  const bySlug = new Map(documents.map((d) => [d.slug, d]));
  const landing = bySlug.get(null);
  const parts = [
    '# Nymbot — knowledge base',
    '',
    `> ${describe(landing.html)}`,
    '',
    'The complete knowledge base from ' + SITE + '/docs/, in reading order,',
    'then the Terms of Service and the Privacy Policy.',
    'Generated from the pages themselves. Each section below is one page, and the',
    'URL above it is where that page lives.',
    '',
  ];
  for (const group of OUTLINE) {
    for (const page of group.pages) {
      if (!page.slug || !bySlug.has(page.slug)) continue;
      parts.push('---', '', `Source: ${SITE}${pathFor('en', page.slug)}`, '');
      parts.push(articleMarkdown(bySlug.get(page.slug).html, { site: SITE }).trim(), '');
    }
  }
  for (const slug of ['terms', 'privacy']) {
    if (!bySlug.has(slug)) continue;
    parts.push('---', '', `Source: ${SITE}${pathFor('en', slug)}`, '');
    parts.push(articleMarkdown(bySlug.get(slug).html, { site: SITE }).trim().replace(/^\[←[^\n]*\n+/, ''), '');
  }
  return parts.join('\n');
}
