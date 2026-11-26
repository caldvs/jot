/**
 * A note's markdown as HTML, for reading on the phone: headings, lists and checkboxes, quotes, code,
 * bold/italic, web links and pictures. Everything is escaped first, and only http(s) and mailto links are kept.
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** An image path as written in the note: HTML-escaped by now, and maybe %-encoded (spaces as %20). */
const unescape = (p: string) => {
  const raw = p.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  try {
    return decodeURI(raw);
  } catch {
    return raw;
  }
};

function inline(s: string, image: (path: string) => string) {
  return esc(s)
    .replace(/!\[([^\]]*)\]\((?:&lt;)?(?:\.\.\/)*(attachments\/[^)]+?)(?:&gt;)?\)/g, (_, alt, p) => `<img alt="${alt}" src="${esc(image(unescape(p)))}" loading="lazy">`)
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/(^|\s)(#[\p{L}\d][\p{L}\d/_-]*)/gu, '$1<span class="m-tag">$2</span>')
    .replace(/(^|[\s(])@([\p{L}][\p{L}\d._-]*)/gu, '$1<span class="m-at">@$2</span>');
}

export function markdownHtml(md: string, image: (path: string) => string): string {
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let code = false;
  const close = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const raw of md.replace(/<!-- todo:[\w-]+ --> ?/g, '').split(/\r?\n/)) {
    if (/^\s*```/.test(raw)) {
      close();
      out.push(code ? '</code></pre>' : '<pre><code>');
      code = !code;
      continue;
    }
    if (code) {
      out.push(`${esc(raw)}\n`);
      continue;
    }
    const line = raw.trimEnd();
    let m: RegExpExecArray | null;
    if (!line.trim()) close();
    else if ((m = /^(#{1,4})\s+(.*)$/.exec(line))) {
      close();
      out.push(`<h${m[1].length + 1}>${inline(m[2], image)}</h${m[1].length + 1}>`);
    } else if ((m = /^(\s*)[-*+]\s+\[([ xX/])\]\s?(.*)$/.exec(line))) {
      if (list !== 'ul') (close(), out.push('<ul class="m-tasks">'), (list = 'ul'));
      const done = m[2] !== ' ';
      out.push(`<li class="${done ? 'done' : ''}" style="margin-left:${m[1].length * 8}px"><span class="m-box${done ? ' on' : ''}"></span><span>${inline(m[3], image)}</span></li>`);
    } else if ((m = /^(\s*)[-*+]\s+(.*)$/.exec(line))) {
      if (list !== 'ul') (close(), out.push('<ul>'), (list = 'ul'));
      out.push(`<li style="margin-left:${m[1].length * 8}px">${inline(m[2], image)}</li>`);
    } else if ((m = /^(\s*)\d+[.)]\s+(.*)$/.exec(line))) {
      if (list !== 'ol') (close(), out.push('<ol>'), (list = 'ol'));
      out.push(`<li>${inline(m[2], image)}</li>`);
    } else if ((m = /^>\s?(.*)$/.exec(line))) {
      close();
      out.push(`<blockquote>${inline(m[1], image)}</blockquote>`);
    } else if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      close();
      out.push('<hr>');
    } else {
      close();
      out.push(`<p>${inline(line, image)}</p>`);
    }
  }
  close();
  if (code) out.push('</code></pre>');
  return out.join('');
}
