import { useMemo, useState } from 'react';

import type { HierarchyScope } from '@/services/financials/dax';

import { SlicerHeader } from './SlicerHeader';

export interface TreeNode {
  label: string;
  /** Leaf values under this node (the value the filter applies). */
  leaves: string[];
  children: TreeNode[];
}

/** Builds a tree from rows of [level1, level2, …, leaf]. */
export function buildTree(rows: string[][]): TreeNode[] {
  const root: TreeNode = { label: '', leaves: [], children: [] };
  for (const path of rows) {
    let node = root;
    node.leaves.push(path[path.length - 1]);
    for (const part of path) {
      let next = node.children.find((c) => c.label === part);
      if (!next) node.children.push((next = { label: part, leaves: [], children: [] }));
      next.leaves.push(path[path.length - 1]);
      node = next;
    }
  }
  return root.children;
}

/**
 * Expresses a leaf selection the way Power BI's hierarchy slicer filters:
 * fully selected branches collapse to their node, and the filter uses the
 * columns down to the deepest level that is actually selected. A whole
 * segment therefore filters Segment; mixing a segment with a
 * single company from elsewhere filters at company level.
 */
export function toScope(tree: TreeNode[], selected: string[], columns: string[]): HierarchyScope | undefined {
  if (!selected.length) return undefined;
  const sel = new Set(selected);
  // Everything selected is "Select all": no filter, as in Power BI.
  if (tree.every((n) => n.leaves.every((l) => sel.has(l)))) return { columns: [], tuples: [], all: true };
  // Topmost fully selected nodes, with their tree nodes for expansion below.
  const collapsed: { path: string[]; node: TreeNode }[] = [];
  const walk = (nodes: TreeNode[], path: string[]) => {
    for (const n of nodes) {
      const count = n.leaves.filter((l) => sel.has(l)).length;
      if (!count) continue;
      const p = [...path, n.label];
      if (count === n.leaves.length) collapsed.push({ path: p, node: n });
      else walk(n.children, p);
    }
  };
  walk(tree, []);
  // Filter at the deepest selected level; shallower picks expand to their
  // descendants at that level (one segment + one company elsewhere → company-level tuples).
  const depth = Math.max(...collapsed.map((c) => c.path.length));
  const expand = (node: TreeNode, path: string[]): string[][] =>
    path.length === depth ? [path] : node.children.flatMap((c) => expand(c, [...path, c.label]));
  return { columns: columns.slice(0, depth), tuples: collapsed.flatMap((c) => expand(c.node, c.path)) };
}

interface Props {
  title: string;
  /** Search box placeholder, e.g. "Search companies". */
  searchLabel?: string;
  tree: TreeNode[];
  /** Selected leaves; empty means no filter. */
  selected: string[];
  onChange: (leaves: string[]) => void;
  loading?: boolean;
  /** Levels open on first render, e.g. 1 shows the second level (default 0). */
  defaultExpandDepth?: number;
  /** A short tag beside a leaf (keyed by leaf value), e.g. "Open" on a company whose month isn't closed. Branches show how many leaves under them are tagged. */
  marks?: Map<string, LeafMark>;
  /** Hover text for a leaf's row (keyed by leaf value), e.g. a company's last closed period. */
  hints?: Map<string, string>;
  /** Hover text for a branch (segment, profit center group…) from the leaves under it; undefined shows none. */
  branchHint?: (label: string, leaves: string[]) => string | undefined;
  /** Leaves tied to another slicer's selection (e.g. companies the selected profit centers post to): tinted rows, without filtering. */
  related?: Set<string>;
  /** Hover text added to related rows. */
  relatedHint?: string;
  /** The list couldn't be loaded: shown in place of the list, with a Retry button when `onRetry` is given. */
  error?: Error;
  onRetry?: () => void;
  /** Shown when the list loaded but is empty, e.g. "No companies with postings this fiscal year". */
  emptyText?: string;
}

export interface LeafMark {
  text: string;
  /** Hover text. */
  title: string;
  color: string;
}

/** Open branches per slicer (keyed by title) for the session. */
const TREE_STATE = new Map<string, { open: Set<string>; initiallyOpen: Set<string> | null }>();

/** Indent per level; every row reserves the same chevron slot so checkboxes line up by level. */
const INDENT = 16;

type CheckState = 'none' | 'some' | 'all';

/**
 * Hierarchy slicer that behaves like a Power BI slicer: a click selects just
 * that item (clicking the only selected item clears it), Ctrl/⌘-click adds or
 * removes items, and "Select all" toggles everything. Branch expansion only
 * changes when the user clicks a chevron, so the list never jumps around.
 */
export function TreeSlicer({ title, searchLabel = 'Search', tree, selected, onChange, loading, defaultExpandDepth = 0, marks, hints, branchHint, related, relatedHint, error, onRetry, emptyText }: Props) {
  const [search, setSearch] = useState('');
  // Explicit user choices; everything else falls back to `initiallyOpen`. Both persist per slicer
  // for the session, so a branch opened on one page is still open on the next.
  const saved = TREE_STATE.get(title);
  const [open, setOpenState] = useState<Set<string>>(() => saved?.open ?? new Set());
  // Every branch starts collapsed; only branches the user opens (this session) stay open.
  const initiallyOpen = saved?.initiallyOpen ?? null;
  const setOpen = (f: (o: Set<string>) => Set<string>) =>
    setOpenState((o) => {
      const next = f(o);
      TREE_STATE.set(title, { open: next, initiallyOpen: TREE_STATE.get(title)?.initiallyOpen ?? null });
      return next;
    });

  const sel = useMemo(() => new Set(selected), [selected]);
  const allLeaves = useMemo(() => tree.flatMap((n) => n.leaves), [tree]);


  const q = search.trim().toLowerCase();
  const matches = (n: TreeNode): boolean => !q || n.label.toLowerCase().includes(q) || n.children.some(matches);

  const state = (n: TreeNode): CheckState => {
    const count = n.leaves.filter((l) => sel.has(l)).length;
    return count === 0 ? 'none' : count === n.leaves.length ? 'all' : 'some';
  };

  const select = (leaves: string[], additive: boolean) => {
    if (additive) {
      const next = new Set(sel);
      const all = leaves.every((l) => next.has(l));
      leaves.forEach((l) => (all ? next.delete(l) : next.add(l)));
      onChange([...next]);
      return;
    }
    // Plain click: select exactly this item; clicking the sole selection clears it.
    const same = leaves.length === sel.size && leaves.every((l) => sel.has(l));
    onChange(same ? [] : [...new Set(leaves)]);
  };

  const allState: CheckState = selected.length === 0 ? 'none' : allLeaves.every((l) => sel.has(l)) ? 'all' : 'some';

  const isExpanded = (key: string, depth: number) =>
    open.has(key) ? true : open.has(`!${key}`) ? false : depth < defaultExpandDepth || !!initiallyOpen?.has(key);

  const render = (nodes: TreeNode[], depth: number, parentKey: string): React.ReactNode =>
    nodes.filter(matches).map((n) => {
      const key = `${parentKey}/${n.label}`;
      const expanded = (!!q && n.children.length > 0) || isExpanded(key, depth);
      const flip = () =>
        setOpen((o) => {
          const x = new Set(o);
          x.delete(expanded ? key : `!${key}`);
          x.add(expanded ? `!${key}` : key);
          return x;
        });
      const hint = !n.children.length ? hints?.get(n.leaves[0]) : branchHint?.(n.label, n.leaves);
      const relatedCount = related ? n.leaves.filter((l) => related.has(l)).length : 0;
      return (
        <li key={key}>
          <Row
            depth={depth}
            title={relatedCount ? [hint ?? n.label, n.children.length ? `${relatedHint} (${relatedCount} of ${n.leaves.length})` : relatedHint].filter(Boolean).join('\n') : hint}
            highlight={!n.children.length && state(n) === 'all'}
            related={relatedCount > 0}
            chevron={
              n.children.length > 0 && (
                <button
                  type="button"
                  aria-label={`${expanded ? 'Collapse' : 'Expand'} ${n.label}`}
                  aria-expanded={expanded}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={flip}
                  className="w-5 h-5 grid place-items-center rounded text-muted hover:bg-line hover:text-ink"
                >
                  <Chevron open={expanded} />
                </button>
              )
            }
          >
            <Check state={state(n)} onSelect={(additive) => select(n.leaves, additive)} label={n.label} />
            {marks && <Mark node={n} marks={marks} />}
          </Row>
          {expanded && n.children.length > 0 && <ul>{render(n.children, depth + 1, key)}</ul>}
        </li>
      );
    });

  return (
    <section className="min-w-0" aria-label={searchLabel}>
      <SlicerHeader loading={loading} note={selected.length ? `${selected.length} selected` : 'All'}>
        {title}
      </SlicerHeader>
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={searchLabel}
        aria-label={searchLabel}
        className="mt-1.5 w-full rounded-md border border-line bg-soft px-2 py-1 text-xs outline-none placeholder:text-gray-400 focus:border-gray-400 focus:bg-white"
      />
      {/* Keep the current list on screen while it reloads, so the sidebar doesn't collapse and jump. */}
      <div className={`mt-1 text-xs transition-opacity ${loading && tree.length ? 'opacity-60' : ''}`}>
        {loading && !tree.length ? (
          <div className="h-10" />
        ) : error && !tree.length ? (
          <p role="alert" title={error.message} className="px-1 py-1.5 text-[11px] leading-snug text-neg">
            Couldn’t load this list.{' '}
            {onRetry && (
              <button type="button" onClick={onRetry} className="underline font-semibold">
                Retry
              </button>
            )}
          </p>
        ) : !tree.length && emptyText ? (
          <p className="px-1 py-1.5 text-[11px] leading-snug text-muted">{emptyText}</p>
        ) : (
          <>
            <Row depth={0}>
              <Check state={allState} onSelect={() => onChange(allState === 'all' ? [] : allLeaves)} label="Select all" />
            </Row>
            <ul>{render(tree, 0, '')}</ul>
          </>
        )}
      </div>
    </section>
  );
}

/** [indent][20px chevron slot][checkbox + label] — identical geometry on every row. */
function Row({
  depth,
  chevron,
  highlight,
  related,
  title,
  children,
}: {
  depth: number;
  title?: string;
  chevron?: React.ReactNode;
  /** Selected leaf: Summit Ridge-yellow row. */
  highlight?: boolean;
  /** Tied to another slicer's selection: soft blue tint with a left bar (selection still wins). */
  related?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      title={title}
      className={`flex items-center min-h-6 pr-1.5 rounded ${
        highlight ? 'bg-brand-soft font-semibold' : related ? 'bg-related-soft shadow-[inset_2px_0_0_var(--color-related)]' : 'hover:bg-soft'
      }`}
      style={{ paddingLeft: depth * INDENT }}
    >
      <span className="w-5 h-5 shrink-0 grid place-items-center">{chevron}</span>
      {children}
    </div>
  );
}

/** A leaf's tag ("Open"), or on a branch the number of tagged leaves under it ("2 open"). */
function Mark({ node, marks }: { node: TreeNode; marks: Map<string, LeafMark> }) {
  if (!node.children.length) {
    const m = marks.get(node.leaves[0]);
    if (!m) return null;
    return (
      <span
        title={m.title}
        className="ml-auto pl-1.5 shrink-0 self-start mt-0.5 rounded-full border px-1.5 text-[9.5px] font-semibold leading-[14px]"
        style={{ color: m.color, borderColor: m.color }}
      >
        {m.text}
      </span>
    );
  }
  const tagged = node.leaves.map((l) => marks.get(l)).filter((m): m is LeafMark => !!m);
  if (!tagged.length) return null;
  return (
    <span title={`${tagged.length} of ${node.leaves.length}: ${tagged[0].title}`} className="ml-auto pl-1.5 shrink-0 text-[9.5px] font-semibold" style={{ color: tagged[0].color }}>
      {tagged.length} {tagged[0].text.toLowerCase()}
    </span>
  );
}

/** Fixed-size chevron that rotates rather than swapping glyphs, so rows never shift. */
function Chevron({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 12 12" className={`w-3 h-3 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} aria-hidden>
      <path d="M4 2.5 7.5 6 4 9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Power BI-style slicer checkbox: a plain click selects only this item and
 * Ctrl/⌘-click toggles it within the selection (keyboard: Space/Enter, with
 * Ctrl for multi-select). Not a native checkbox, and mouse clicks don't move
 * focus, so selecting never scrolls the sidebar.
 */
function Check({ state, onSelect, label }: { state: CheckState; onSelect: (additive: boolean) => void; label: string }) {
  return (
    <div
      role="checkbox"
      aria-checked={state === 'all' ? true : state === 'some' ? 'mixed' : false}
      tabIndex={0}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => onSelect(e.ctrlKey || e.metaKey)}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          onSelect(e.ctrlKey || e.metaKey);
        }
      }}
      className="flex items-start gap-2 cursor-pointer min-w-0 leading-4 py-0.5 select-none outline-none rounded-sm focus-visible:ring-1 focus-visible:ring-ink"
    >
      <span
        aria-hidden
        className={`w-3.5 h-3.5 shrink-0 grid place-items-center rounded-[3px] border ${
          state === 'none' ? 'border-gray-400 bg-white' : 'border-ink bg-ink'
        }`}
      >
        {state === 'all' && (
          <svg viewBox="0 0 10 10" className="w-2.5 h-2.5">
            <path d="M2 5.2 4.2 7.3 8 2.8" fill="none" stroke="white" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        {state === 'some' && <span className="w-1.5 h-0.5 bg-white" />}
      </span>
      <span className="break-words">{label}</span>
    </div>
  );
}
