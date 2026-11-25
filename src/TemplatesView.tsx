/**
 * The Templates page: every template, yours and the ones Jot comes with, to add to, edit and delete.
 * Changes save as you type, to templates/ in the Jot folder (see templates.ts). Editing a built-in
 * makes it your version, which can be reset; deleting one hides it, and they can all be brought back.
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import * as Icon from './icons';
import { MarkdownEditor } from './MarkdownEditor';
import { useOfferUndo } from './Undo';
import type { Data } from './store';
import {
  canSaveTemplates,
  createTemplate,
  deleteTemplate,
  groupTemplates,
  hiddenBuiltIns,
  isEdited,
  originalOf,
  resetTemplate,
  restoreBuiltIns,
  updateTemplate,
  useTemplates,
  type Template,
} from './templates';

export function TemplatesView({ data, setData }: { data: Data; setData: Dispatch<SetStateAction<Data>> }) {
  const templates = useTemplates();
  const [openId, setOpenId] = useState<string | null>(() => templates[0]?.id ?? null);
  useEffect(() => {
    const onOpen = (e: Event) => setOpenId((e as CustomEvent<string>).detail);
    window.addEventListener('jot:open-template', onOpen);
    return () => window.removeEventListener('jot:open-template', onOpen);
  }, []);
  const open = templates.find((t) => t.id === openId) ?? null;
  const offerUndo = useOfferUndo();
  const hiddenCount = hiddenBuiltIns().length;

  // A template that's renamed gets a new id: meetings using it follow.
  const moved = (from: string, to: string) => {
    if (from !== to) setData((d) => ({ ...d, notes: d.notes.map((n) => (n.template === from ? { ...n, template: to } : n)) }));
    setOpenId(to);
  };
  const [fresh, setFresh] = useState<string | null>(null);
  const add = async () => {
    const id = await createTemplate();
    setFresh(id);
    setOpenId(id);
  };
  const remove = async (t: Template) => {
    const rest = templates.filter((x) => x.id !== t.id);
    const undo = await deleteTemplate(t);
    setOpenId(rest[Math.max(0, templates.indexOf(t) - 1)]?.id ?? null);
    offerUndo(`Deleted the “${t.name}” template`, async () => {
      await undo();
      setOpenId(t.id);
    });
  };

  return (
    <div className="people-split tpls-page">
      <div className="people-list">
        <header className="page-head small">
          <h1>Templates</h1>
          {canSaveTemplates && (
            <button type="button" className="icon-btn" title="New template" onClick={add}>
              <Icon.Plus width={16} height={16} />
            </button>
          )}
        </header>
        {groupTemplates(templates).map(([group, list]) => (
          <div key={group} className="tpls-group">
            <div className="tpls-head">{group}</div>
            {list.map((t) => (
              <button key={t.id} type="button" className={t.id === openId ? 'person-row on' : 'person-row'} onClick={() => setOpenId(t.id)}>
                <span className="tpls-name">{t.name}</span>
                {isEdited(t) && <span className="tpls-badge">Edited</span>}
              </button>
            ))}
          </div>
        ))}
        {hiddenCount > 0 && canSaveTemplates && (
          <button type="button" className="tpls-restore" onClick={() => restoreBuiltIns()}>
            Bring back {hiddenCount} deleted built-in {hiddenCount === 1 ? 'template' : 'templates'}
          </button>
        )}
      </div>
      {open ? <TemplateEditor key={open.id} t={open} fresh={open.id === fresh} data={data} onMoved={moved} onDelete={() => remove(open)} /> : <div className="tpls-empty">No templates. Add one with +.</div>}
    </div>
  );
}

function TemplateEditor({ t, fresh, data, onMoved, onDelete }: { t: Template; fresh: boolean; data: Data; onMoved: (from: string, to: string) => void; onDelete: () => void }) {
  const [name, setName] = useState(t.name);
  const [group, setGroup] = useState(t.group);
  const [body, setBody] = useState(t.body);
  const groups = [...new Set(useTemplates().map((x) => x.group))];
  const usedBy = data.notes.filter((n) => n.template === t.id && n.entries);
  const readOnly = !canSaveTemplates;

  // Text and group save a moment after you stop typing; the name when you leave its field
  // (renaming moves the file, so not on every key).
  const latest = useRef({ t, body, group });
  latest.current = { t, body, group };
  const timer = useRef<number>();
  /** Typed but not saved yet. */
  const pending = useRef<{ body?: string; group?: string } | null>(null);
  const flush = () => {
    window.clearTimeout(timer.current);
    const patch = pending.current;
    pending.current = null;
    return patch ? updateTemplate(latest.current.t, patch) : undefined;
  };
  const saveSoon = (patch: { body?: string; group?: string }) => {
    pending.current = { ...pending.current, ...patch };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 400);
  };
  // Leaving with a save still waiting: save it now (and only then).
  useEffect(() => () => void flush(), []);
  // Back to Jot's own: the fields show it again (the text editor starts over with it).
  const [rev, setRev] = useState(0);
  const reset = async () => {
    const o = originalOf(t.id);
    if (!o) return;
    window.clearTimeout(timer.current);
    pending.current = null;
    await resetTemplate(t);
    setName(o.name);
    setGroup(o.group);
    setBody(o.body);
    setRev((r) => r + 1);
  };
  const rename = async () => {
    const n = name.trim();
    if (!n) return setName(t.name);
    if (n === t.name) return;
    window.clearTimeout(timer.current);
    pending.current = null;
    onMoved(t.id, await updateTemplate(t, { name: n, body, group }));
  };

  return (
    <div className="tpls-editor">
      <div className="editor-bar">
        <span className="tpls-kind">
          {t.builtIn ? (isEdited(t) ? 'Built in · edited by you' : 'Comes with Jot') : 'Yours'}
          {isEdited(t) && !readOnly && (
            <button type="button" className="tpls-link" onClick={reset}>
              Reset to original
            </button>
          )}
        </span>
        <span className="editor-actions">
          {!readOnly && (
            <button type="button" className="icon-btn" title={t.builtIn ? 'Delete this template (it can be brought back)' : 'Delete template'} onClick={onDelete}>
              <Icon.Trash />
            </button>
          )}
        </span>
      </div>
      <div className="editor-scroll">
        <input
          className="note-title"
          value={name}
          readOnly={readOnly}
          placeholder="Template name"
          aria-label="Template name"
          autoFocus={fresh}
          onFocus={(e) => fresh && e.currentTarget.select()}
          onChange={(e) => setName(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
        />
        <div className="tpls-meta">
          <label>
            <span>Group</span>
            <input
              list="tpl-groups"
              value={group}
              readOnly={readOnly}
              onChange={(e) => {
                setGroup(e.target.value);
                if (e.target.value.trim()) saveSoon({ group: e.target.value, body });
              }}
            />
            <datalist id="tpl-groups">
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </label>
          <span className="tpls-used">
            {usedBy.length ? `Used by ${usedBy.map((n) => n.title.trim() || 'Untitled').join(', ')}` : 'Not used by any meeting yet'}
          </span>
        </div>
        <p className="tpls-tip">
          <code>{'{cursor}'}</code> is where typing starts · <code>{'{date}'}</code> becomes the date
          {readOnly && ' · Templates can be changed when Jot has a folder'}
        </p>
        <MarkdownEditor
          key={rev}
          className="tpls-body"
          value={body}
          label="Template text"
          placeholder="## A heading&#10;- a prompt"
          onChange={(v) => {
            if (readOnly) return;
            setBody(v);
            saveSoon({ body: v, group });
          }}
        />
      </div>
    </div>
  );
}
