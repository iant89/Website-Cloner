// Asset classification (spec §24): Content-Type, URL extension, file signature,
// parser detection.
export const AssetType = {
  HTML: 'HTML', CSS: 'CSS', JAVASCRIPT: 'JAVASCRIPT', IMAGE: 'IMAGE', SVG: 'SVG',
  FONT: 'FONT', VIDEO: 'VIDEO', AUDIO: 'AUDIO', JSON: 'JSON', XML: 'XML',
  WASM: 'WASM', DOCUMENT: 'DOCUMENT', OTHER: 'OTHER',
};

const EXT_MAP = {
  html: 'HTML', htm: 'HTML', xhtml: 'HTML',
  css: 'CSS',
  js: 'JAVASCRIPT', mjs: 'JAVASCRIPT', cjs: 'JAVASCRIPT',
  png: 'IMAGE', jpg: 'IMAGE', jpeg: 'IMAGE', gif: 'IMAGE', webp: 'IMAGE', avif: 'IMAGE', ico: 'IMAGE', bmp: 'IMAGE', tif: 'IMAGE', tiff: 'IMAGE',
  svg: 'SVG',
  woff: 'FONT', woff2: 'FONT', ttf: 'FONT', otf: 'FONT', eot: 'FONT',
  mp4: 'VIDEO', webm: 'VIDEO', mov: 'VIDEO', mkv: 'VIDEO',
  mp3: 'AUDIO', wav: 'AUDIO', ogg: 'AUDIO', flac: 'AUDIO', m4a: 'AUDIO',
  json: 'JSON', map: 'JSON',
  xml: 'XML',
  wasm: 'WASM',
  pdf: 'DOCUMENT', doc: 'DOCUMENT', docx: 'DOCUMENT', xls: 'DOCUMENT', xlsx: 'DOCUMENT', ppt: 'DOCUMENT', pptx: 'DOCUMENT', txt: 'DOCUMENT', csv: 'DOCUMENT', md: 'DOCUMENT', zip: 'DOCUMENT',
};

const CT_MAP = [
  [/text\/html/, 'HTML'],
  [/text\/css/, 'CSS'],
  [/javascript|ecmascript/, 'JAVASCRIPT'],
  [/image\/svg\+xml/, 'SVG'],
  [/image\//, 'IMAGE'],
  [/font\/|application\/font|application\/x-font/, 'FONT'],
  [/video\//, 'VIDEO'],
  [/audio\//, 'AUDIO'],
  [/application\/json|\+json/, 'JSON'],
  [/application\/xml|text\/xml|\+xml/, 'XML'],
  [/application\/wasm/, 'WASM'],
  [/application\/pdf|application\/msword|application\/officedocument|text\/plain/, 'DOCUMENT'],
];

export function classifyAsset(url, contentType = '', bodyPrefix = null) {
  const ct = (contentType || '').split(';')[0].trim().toLowerCase();
  for (const [re, type] of CT_MAP) if (re.test(ct)) return type;
  // File signature sniffing (never trust Content-Type alone — spec §95)
  if (bodyPrefix && bodyPrefix.length >= 4) {
    const b = bodyPrefix;
    if (b[0] === 0x00 && b[1] === 0x61 && b[2] === 0x73 && b[3] === 0x6d) return 'WASM';
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'IMAGE';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'IMAGE';
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'IMAGE';
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return 'IMAGE'; // RIFF (webp/wav)
    if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'DOCUMENT'; // %PDF
    const head = b.toString('utf8', 0, Math.min(b.length, 512)).trimStart().toLowerCase();
    if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'SVG';
    if (head.startsWith('<!doctype html') || head.startsWith('<html')) return 'HTML';
  }
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    const ext = pathname.split('.').pop();
    if (EXT_MAP[ext]) return EXT_MAP[ext];
  } catch { /* ignore */ }
  return 'OTHER';
}

export function isPageType(type) { return type === AssetType.HTML; }
export function isTextType(type) {
  return ['HTML', 'CSS', 'JAVASCRIPT', 'SVG', 'JSON', 'XML'].includes(type);
}
