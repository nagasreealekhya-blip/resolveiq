"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { api } from "../lib/api";
import { Modal } from "./ui";
import { NAV } from "./Sidebar";

type Item = { key: string; label: string; hint?: string; href: string; group: string };

/**
 * Global search / command palette (Ctrl+K or Cmd+K).
 *
 * Data search reuses the existing permission-scoped endpoints (incident list and
 * knowledge base), so the palette can never show a record the caller could not
 * open normally - there is no second authorization path to get wrong.
 */
export default function CommandPalette({ user }: { user: any }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const [remote, setRemote] = useState<{ incidents: any[]; articles: any[] }>({ incidents: [], articles: [] });
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(o => !o); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    setQ(""); setIdx(0); setRemote({ incidents: [], articles: [] });
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [open]);

  // Debounced data search, only from the endpoints that already enforce access.
  useEffect(() => {
    if (q.trim().length < 2) { setRemote({ incidents: [], articles: [] }); return; }
    const t = setTimeout(async () => {
      const [inc, kb] = await Promise.all([
        api(`/incidents?search=${encodeURIComponent(q)}&limit=5`).catch(() => null),
        api(`/knowledge-base?search=${encodeURIComponent(q)}&limit=5`).catch(() => null),
      ]);
      setRemote({ incidents: inc?.data ?? [], articles: kb?.data ?? [] });
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const items: Item[] = useMemo(() => {
    const query = q.trim().toLowerCase();
    const pages = NAV
      .filter((n: any) => (!n.roles || n.roles.some((r: string) => user?.roles?.includes(r))) && (!query || n.label.toLowerCase().includes(query)))
      .slice(0, query ? 6 : 8)
      .map((n: any) => ({ key: "page:" + n.href, label: n.label, group: "Pages", href: n.href }));
    const incidents = remote.incidents.map((i: any) => ({ key: "inc:" + i.id, label: i.title, hint: `${i.status} · ${i.priority}`, group: "Incidents", href: `/incidents/${i.id}` }));
    const articles = remote.articles.map((a: any) => ({ key: "kb:" + a.id, label: a.title, hint: a.status, group: "Knowledge", href: `/knowledge-base/${a.id}` }));
    return [...pages, ...incidents, ...articles];
  }, [q, remote, user]);

  useEffect(() => { setIdx(0); }, [q, remote]);

  const go = (it?: Item) => { if (!it) return; setOpen(false); router.push(it.href); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setIdx(i => Math.min(items.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIdx(i => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); go(items[idx]); }
  };

  const selected = items[idx]?.key;
  return <>
    <button type="button" onClick={() => setOpen(true)}
      className="flex items-center gap-2 rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
      aria-keyshortcuts="Control+K Meta+K">
      <Search size={16} aria-hidden="true" />
      {/* Always present for the accessible name; the icon is decorative. */}
      <span>Search</span>
      <kbd className="hidden sm:inline rounded bg-slate-200 dark:bg-slate-700 px-1.5 text-xs">Ctrl K</kbd>
    </button>
    <Modal open={open} onClose={() => setOpen(false)} title="Search">
      <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKeyDown}
        placeholder="Search pages, incidents, knowledge…" aria-label="Search"
        role="combobox" aria-expanded="true" aria-controls="palette-results"
        aria-activedescendant={selected ? `palette-${selected}` : undefined}
        className="w-full" />
      <ul id="palette-results" role="listbox" aria-label="Search results" className="mt-2 max-h-80 overflow-y-auto">
        {items.map((it, i) => {
          const header = i === 0 || items[i - 1].group !== it.group ? it.group : null;
          return <li key={it.key}>
            {header && <div className="px-2 pt-2 text-xs font-semibold uppercase text-slate-500">{header}</div>}
            <div id={`palette-${it.key}`} role="option" aria-selected={i === idx} onMouseEnter={() => setIdx(i)} onClick={() => go(it)}
              className={`cursor-pointer rounded px-2 py-1.5 text-sm ${i === idx ? "bg-indigo-600 text-white" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}>
              {it.label}{it.hint && <span className={`ml-2 text-xs ${i === idx ? "text-indigo-100" : "text-slate-500"}`}>{it.hint}</span>}
            </div>
          </li>;
        })}
        {!items.length && <li className="px-2 py-3 text-sm text-slate-500">No results</li>}
      </ul>
    </Modal>
  </>;
}
