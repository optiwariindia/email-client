import DOMPurify from 'dompurify';

export interface SanitizedEmailHtml {
  srcDoc: string;
  blockedRemoteImages: number;
}

export function buildSandboxedEmailHtml(
  rawHtml: string,
  options: { allowRemoteImages: boolean; darkMode: boolean }
): SanitizedEmailHtml {
  let blockedRemoteImages = 0;

  const cleanBody = DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'button', 'meta', 'base'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'srcdoc', 'formaction'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  });

  // Parse sanitized fragment in an inert DOMParser document to strip remote tracking pixels if blocked
  const parser = new DOMParser();
  const doc = parser.parseFromString(cleanBody, 'text/html');

  doc.querySelectorAll('a[href]').forEach((anchor) => {
    const href = (anchor.getAttribute('href') || '').trim();
    if (!/^https?:|^mailto:/i.test(href)) {
      anchor.removeAttribute('href');
    } else {
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
    }
  });

  if (!options.allowRemoteImages) {
    doc.querySelectorAll('img[src]').forEach((img) => {
      const src = (img.getAttribute('src') || '').trim();
      if (/^https?:/i.test(src)) {
        blockedRemoteImages += 1;
        img.removeAttribute('src');
        img.setAttribute('alt', img.getAttribute('alt') || 'Remote image blocked');
        img.setAttribute(
          'style',
          'display:inline-block;padding:4px 8px;border:1px dashed #94a3b8;border-radius:4px;font-size:12px;color:#64748b;'
        );
      }
    });
  }

  const cspImg = options.allowRemoteImages ? 'https: http: data:' : 'data:';
  const textColor = options.darkMode ? '#ECEEF2' : '#111318';
  const bgColor = options.darkMode ? '#0D0F12' : '#FFFFFF';
  const linkColor = options.darkMode ? '#60A5FA' : '#1D4ED8';
  const codeBg = options.darkMode ? '#1A1E26' : '#F3F4F6';

  const srcDoc = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspImg}; style-src 'unsafe-inline'; font-src data:;" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    background: ${bgColor};
    color: ${textColor};
    font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-size: 15px;
    line-height: 1.65;
    word-break: break-word;
  }
  a { color: ${linkColor}; text-decoration: underline; }
  pre, code {
    font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
    background: ${codeBg};
    border-radius: 4px;
  }
  pre { padding: 12px 14px; overflow-x: auto; font-size: 13px; }
  code { padding: 2px 5px; font-size: 13px; }
  blockquote {
    margin: 12px 0;
    padding-left: 14px;
    border-left: 2px solid rgba(139, 146, 162, 0.35);
    opacity: 0.85;
  }
  img { max-width: 100%; height: auto; }
</style>
</head>
<body>${doc.body.innerHTML}</body>
</html>`;

  return { srcDoc, blockedRemoteImages };
}
