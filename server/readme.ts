import type { Tone } from './t3kTypes.js';

/* Mirrors pipedal::tone3000::WriteTone3000Readme (src/Tone3000Tone.cpp) so PiPedal's file browser renders it the same way. */

const GEAR: Record<string, string> = {
  amp: 'Amp only',
  'amp-cab': 'Amp + Cab',
  'full-rig': 'Amp + Cab',
  pedal: 'Pedal',
  outboard: 'Outboard',
  cab: 'Cab',
  space: 'Space',
  experimental: 'Experimental',
  ir: 'IR',
};

const FORMAT: Record<string, string> = {
  nam: 'NAM',
  ir: 'IR',
  'aida-x': 'Aida X',
  'aa-snapshot': 'aa-snapshot',
  proteus: 'Proteus',
};

const SIZES: Record<string, string> = {
  standard: 'Standard',
  lite: 'Lite',
  feather: 'Feather',
  nano: 'Nano',
  custom: 'Custom',
};

const LICENSES: Record<string, { name: string; url: string; icons: string[] }> = {
  t3k: { name: 'T3K', url: 'licenses/t3k_license.html', icons: [] },
  'cc-by': { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', icons: ['cc', 'by'] },
  'cc-by-sa': { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/', icons: ['cc', 'by', 'sa'] },
  'cc-by-nc': { name: 'CC BY-NC 4.0', url: 'https://creativecommons.org/licenses/by-nc/4.0/', icons: ['cc', 'by', 'nc'] },
  'cc-by-nc-sa': {
    name: 'CC BY-NC-SA 4.0',
    url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    icons: ['cc', 'by', 'nc', 'sa'],
  },
  'cc-by-nd': { name: 'CC BY-ND 4.0', url: 'https://creativecommons.org/licenses/by-nd/4.0/', icons: ['cc', 'by', 'nd'] },
  'cc-by-nc-nd': {
    name: 'CC BY-NC-ND 4.0',
    url: 'https://creativecommons.org/licenses/by-nc-nd/4.0/',
    icons: ['cc', 'by', 'nc', 'nd'],
  },
  cco: { name: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', icons: ['cc', 'cc0'] },
};

function sanitize(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function enumText(value: string, values: Record<string, string>): string {
  return values[value] ?? value;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString('en-US');
}

function license(key: string): string {
  const info = LICENSES[key];
  if (!info) {
    return sanitize(key);
  }
  const icons = info.icons.map((icon) => `<img id='cc_img' src='img/${icon}.svg'/>`).join('');
  return `${icons}${icons ? ' ' : ''}<a href='${info.url}' target='_blank' rel='noopener noreferrer' >${sanitize(info.name)}</a>`;
}

function escapeDescription(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
    .replace(/\n\n|\n/g, (m) => (m === '\n\n' ? '\n\n' : '  \n'));
}

export function toneReadme(tone: Tone): string {
  const format = tone.format ?? tone.platform ?? '';
  const sizes = tone.sizes ?? [];
  const sizeText =
    sizes.length === 0 ? '' : sizes.length === 1 ? enumText(sizes[0], SIZES) : `[${sizes.map((s) => enumText(s, SIZES)).join(', ')}]`;
  const kind = format === 'ir' ? enumText(format, FORMAT) : `${enumText(tone.gear, GEAR)}, ${enumText(format, FORMAT)}`;

  let md =
    "<div id='tone3000_float'  >\n" +
    `    <img id='tone3000_thumbnail' src='/var/tone3000_thumbnail?id=${tone.id}' alt=''  />\n` +
    "    <div id='tone3000_float_content' >\n" +
    `        <h3 id='tone3000_title'>${sanitize(tone.title)}</h3>\n` +
    '        <div>\n' +
    "            <p id='tone3000_subtitle'>\n" +
    `${formatDate(tone.updated_at)} ${sanitize(tone.user?.username ?? '')}` +
    '            <br/>\n' +
    '            ' +
    (sizeText ? `${sizeText}, ` : '') +
    kind +
    '<br/>\n' +
    (tone.license ? `            License: ${license(tone.license)}\n` : '') +
    '        </p>\n' +
    '        </div>\n' +
    '    </div>\n' +
    '</div>\n' +
    '\n\n' +
    escapeDescription(tone.description ?? '');

  const links = [tone.url, ...(tone.links ?? [])].filter(Boolean);
  if (links.length > 0) {
    md += '\n\n## Links\n\n' + links.map((link) => `- [${link}](${link})`).join('\n') + '\n';
  }
  return md;
}
