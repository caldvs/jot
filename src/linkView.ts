/**
 * Links in a note. A bare address shows short — the site's mark, its name and a bit of the path — or,
 * for tools like GitHub, Figma or Linear, as a chip naming the thing ("acme/jot #42"). The text keeps the
 * address as typed; putting the cursor on it shows it in full to edit.
 *
 * Opening: a chip opens with a click; a short link or [words](address) with ⌘-click (a plain click puts
 * the cursor in, to edit). Hovering any link shows its full address with Open, Copy and Edit.
 * Pasting an address over selected words links those words.
 */
import { EditorSelection } from '@codemirror/state';
import { EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import { linkInfo, openLink, type Link } from './links';

const mark = (l: Link) => {
  const m = document.createElement('span');
  m.className = 'md-fav';
  m.style.background = l.mark.color;
  m.textContent = l.mark.letter;
  return m;
};

/** A bare address, drawn short or as a chip. */
export class LinkWidget extends WidgetType {
  constructor(readonly url: string) {
    super();
  }
  eq(o: LinkWidget) {
    return o.url === this.url;
  }
  toDOM() {
    const l = linkInfo(this.url);
    const el = document.createElement('span');
    el.dataset.url = this.url;
    if (!l) {
      el.className = 'md-link';
      el.textContent = this.url;
      return el;
    }
    if (l.chip) {
      el.className = 'md-chip';
      el.append(mark(l), l.chip.name);
      if (l.chip.detail) {
        const d = document.createElement('span');
        d.className = 'md-chip-detail';
        d.textContent = l.chip.detail;
        el.append(d);
      }
      return el;
    }
    el.className = 'md-url';
    const path = document.createElement('span');
    path.className = 'md-url-path';
    path.textContent = l.path;
    el.append(mark(l), l.host, path);
    return el;
  }
  ignoreEvent() {
    // The editor sees everything on the link: hovering shows the card, clicks open it or put the cursor by it.
    return false;
  }
}

const linkAt = (view: EditorView, target: EventTarget | null) => {
  const el = (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-url]');
  return el && view.contentDOM.contains(el) ? el : null;
};

/** The hover card: one per page, moved to whichever link you're over. */
class Card {
  el = document.createElement('div');
  url = '';
  anchor: HTMLElement | null = null;
  view: EditorView | null = null;
  showTimer = 0;
  hideTimer = 0;

  constructor() {
    this.el.className = 'link-card';
    this.el.setAttribute('role', 'dialog');
    this.el.addEventListener('mouseenter', () => window.clearTimeout(this.hideTimer));
    this.el.addEventListener('mouseleave', () => this.hideSoon());
    this.el.addEventListener('mousedown', (e) => e.preventDefault());
    this.el.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'open') openLink(this.url);
      if (act === 'copy') void navigator.clipboard?.writeText(this.url);
      if (act === 'edit' && this.view && this.anchor) editAt(this.view, this.anchor);
      if (act) this.hide();
    });
  }

  showFor(view: EditorView, anchor: HTMLElement) {
    window.clearTimeout(this.hideTimer);
    if (this.anchor === anchor && this.el.isConnected) return;
    window.clearTimeout(this.showTimer);
    this.showTimer = window.setTimeout(() => this.place(view, anchor), this.el.isConnected ? 0 : 450);
  }

  place(view: EditorView, anchor: HTMLElement) {
    if (!anchor.isConnected) return;
    this.view = view;
    this.anchor = anchor;
    this.url = anchor.dataset.url ?? '';
    const l = linkInfo(this.url);
    const chip = anchor.classList.contains('md-chip');
    this.el.innerHTML = '';
    const top = document.createElement('div');
    top.className = 'link-card-url';
    top.textContent = this.url;
    top.title = this.url;
    const acts = document.createElement('div');
    acts.className = 'link-card-acts';
    for (const [act, label] of [
      ['open', 'Open ↗'],
      ['copy', 'Copy'],
      ['edit', 'Edit'],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.act = act;
      b.textContent = label;
      if (act === 'open') b.className = 'primary';
      acts.append(b);
    }
    const hint = document.createElement('div');
    hint.className = 'link-card-hint';
    hint.textContent = chip ? 'Click to open' : '⌘-click to open';
    if (l?.chip) {
      const site = document.createElement('div');
      site.className = 'link-card-site';
      site.textContent = l.site;
      this.el.append(site);
    }
    this.el.append(top, acts, hint);
    document.body.append(this.el);
    const r = anchor.getBoundingClientRect();
    const w = this.el.offsetWidth;
    const h = this.el.offsetHeight;
    const below = r.bottom + 6 + h < window.innerHeight;
    this.el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
    this.el.style.top = `${below ? r.bottom + 6 : r.top - 6 - h}px`;
  }

  hideSoon() {
    window.clearTimeout(this.showTimer);
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => this.hide(), 200);
  }

  hide() {
    window.clearTimeout(this.showTimer);
    window.clearTimeout(this.hideTimer);
    this.el.remove();
    this.anchor = null;
  }
}
let card: Card | null = null;
const theCard = () => (card ??= new Card());

/** Puts the cursor at the end of a link, which shows its address to edit. */
function editAt(view: EditorView, el: HTMLElement) {
  let pos: number;
  try {
    pos = view.posAtDOM(el, el.childNodes.length);
  } catch {
    return;
  }
  view.focus();
  view.dispatch({ selection: EditorSelection.cursor(pos), scrollIntoView: true });
}

const ONE_URL = /^\s*(https?:\/\/[^\s<>]+)\s*$/;

export const linkHandling = [
  EditorView.domEventHandlers({
    mousedown(e, view) {
      const el = linkAt(view, e.target);
      if (!el || e.button !== 0) return false;
      const chip = el.classList.contains('md-chip');
      if (!(e.metaKey || e.ctrlKey || chip) || e.shiftKey || e.altKey) return false;
      e.preventDefault();
      theCard().hide();
      openLink(el.dataset.url!);
      return true;
    },
    mouseover(e, view) {
      const el = linkAt(view, e.target);
      if (el) theCard().showFor(view, el);
      return false;
    },
    mouseout(e, view) {
      const el = linkAt(view, e.target);
      if (el && !el.contains(e.relatedTarget as Node)) theCard().hideSoon();
      return false;
    },
    keydown() {
      card?.hide();
      return false;
    },
    // An address pasted over some words (on one line) links them: "[words](address)".
    paste(e, view) {
      const text = e.clipboardData?.getData('text/plain') ?? '';
      const url = ONE_URL.exec(text)?.[1];
      const sel = view.state.selection.main;
      if (!url || sel.empty || e.clipboardData?.files.length) return false;
      const words = view.state.sliceDoc(sel.from, sel.to);
      if (/\n/.test(words) || ONE_URL.test(words) || /^\[.*\]\(.*\)$/.test(words)) return false;
      e.preventDefault();
      const link = `[${words.replace(/[[\]]/g, '\\$&')}](${url})`;
      view.dispatch({ changes: { from: sel.from, to: sel.to, insert: link }, selection: EditorSelection.cursor(sel.from + link.length), userEvent: 'input.paste' });
      return true;
    },
  }),
  ViewPlugin.fromClass(
    class {
      constructor(readonly view: EditorView) {}
      destroy() {
        if (card?.view === this.view) card.hide();
      }
    },
  ),
];
