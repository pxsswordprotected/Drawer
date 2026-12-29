// Canonical page URL: highlights are saved under it and matched against it, so the same
// page reached through a share link, a sort option or an in-page anchor shows the same
// highlights. It stays a working URL (used as the "Source" link in exports).

// Tracking/attribution parameters that never change page content, on any site
const TRACKING_PARAM_PREFIXES = ['utm_', 'mc_', '_hs'];
const TRACKING_PARAMS: Record<string, true> = {
  fbclid: true,
  gclid: true,
  dclid: true,
  gbraid: true,
  wbraid: true,
  msclkid: true,
  yclid: true,
  twclid: true,
  igshid: true,
  si: true,
  ref: true,
  ref_src: true,
  ref_url: true,
  share_id: true,
};

// Per-site parameters that change sorting/attribution but not which page it is. Too
// generic to drop everywhere (`s`, `t`, `r`, `sort` mean content on other sites).
const SITE_PARAMS: [host: string, params: string[]][] = [
  ['reddit.com', ['sort', 'context', 'rdt']],
  ['x.com', ['s', 't']],
  ['substack.com', ['r', 'triedRedirect', 'showWelcomeOnShare']],
];

// Same site under another host name
const HOST_ALIASES: Record<string, string> = {
  'twitter.com': 'x.com',
  'www.twitter.com': 'x.com',
  'mobile.twitter.com': 'x.com',
  'mobile.x.com': 'x.com',
};

const onHost = (hostname: string, site: string) =>
  hostname === site || hostname.endsWith(`.${site}`);

/** Only http(s) pages can be opened from the drawer; a saved file: or about: URL is not a link to follow */
export const isWebUrl = (url: string) => /^https?:\/\//i.test(url);

/** The prefix of a local PDF's address: its fingerprint follows */
export const LOCAL_PDF_PREFIX = 'urn:pdf:';

/** True on Drawer's own PDF viewer */
export const isPdfViewerUrl = (url: URL | Location) =>
  url.protocol.endsWith('-extension:') && url.pathname === '/pdf.html';

/**
 * The address of the file a viewer URL shows: everything after `file=`, unencoded, as the redirect
 * that brought it there puts it (so it is always the last parameter).
 */
export function pdfFileOf(href: string): string | null {
  const at = /[?&]file=/.exec(href);
  return at && href.slice(at.index + at[0].length);
}

export function pageUrl(href: string = window.location.href): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return href;
  }
  if (isPdfViewerUrl(url)) {
    // Only as the first parameter: a file's own address may have one of the same name
    if (url.search.startsWith('?local=')) {
      return LOCAL_PDF_PREFIX + url.searchParams.get('local');
    }
    const file = pdfFileOf(href);
    if (file) return pageUrl(file);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return href;

  url.hostname = HOST_ALIASES[url.hostname] ?? url.hostname;
  const siteParams = SITE_PARAMS.filter(([site]) => onHost(url.hostname, site)).flatMap(
    ([, params]) => params
  );

  // Firefox content-script Xrays don't expose an iterable entries() result.
  // Keep the cache key identical to the background's, including duplicate order.
  const kept = new URLSearchParams();
  url.searchParams.forEach((value, key) => {
    if (
      !TRACKING_PARAMS[key] &&
      !siteParams.includes(key) &&
      !TRACKING_PARAM_PREFIXES.some((prefix) => key.startsWith(prefix))
    ) kept.append(key, value);
  });
  kept.sort();
  url.search = kept.toString();

  // In-page anchors point into the same page; hash routes (#/path, #!/path) are pages
  if (!url.hash.startsWith('#/') && !url.hash.startsWith('#!')) url.hash = '';

  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.replace(/\/+$/, '');
  }
  return url.toString();
}
