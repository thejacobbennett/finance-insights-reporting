import { Fragment, type ReactNode } from 'react';

/** Inline **bold**, *italic* and `code`. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g).map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**')) return <b key={i}>{p.slice(2, -2)}</b>;
    if (p.startsWith('`') && p.endsWith('`')) return <code key={i} className="bg-gray-100 px-1 rounded text-[11px]">{p.slice(1, -1)}</code>;
    if (p.length > 2 && p.startsWith('*') && p.endsWith('*')) return <i key={i}>{p.slice(1, -1)}</i>;
    return <Fragment key={i}>{p}</Fragment>;
  });
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/**
 * Renders the subset of markdown the data agent answers in: headings,
 * bullet / numbered lists, tables and paragraphs. Text only — no HTML is
 * ever injected.
 */
export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push(<hr key={i} className="my-2 border-gray-200" />);
      i++;
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) {
      out.push(
        <p key={i} className={`font-semibold text-gray-900 ${h[1].length <= 2 ? 'text-sm mt-3' : 'text-[12.5px] mt-2'}`}>
          {inline(h[2])}
        </p>
      );
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const block: string[] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) block.push(lines[i++]);
      const [head, ...rest] = block;
      const body = rest.filter((r) => !/^\s*\|?\s*:?-{2,}/.test(r));
      out.push(
        <div key={i} className="overflow-x-auto my-1.5">
          <table className="text-[11px] border-collapse tabular-nums">
            <thead>
              <tr className="bg-[#53565A] text-white">
                {cells(head).map((c, k) => (
                  <th key={k} className="px-2 py-1 text-left font-semibold">{inline(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, k) => (
                <tr key={k} className="border-b border-gray-100">
                  {cells(r).map((c, j) => (
                    <td key={j} className="px-2 py-0.5">{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }
    const list = line.match(/^\s*([-*•]|\d+[.)])\s+/);
    if (list) {
      const ordered = /\d/.test(list[1]);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
      const Tag = ordered ? 'ol' : 'ul';
      out.push(
        <Tag key={i} className={`${ordered ? 'list-decimal' : 'list-disc'} pl-5 space-y-0.5 my-1`}>
          {items.map((it, k) => (
            <li key={k}>{inline(it)}</li>
          ))}
        </Tag>
      );
      continue;
    }
    out.push(
      <p key={i} className="my-1">
        {inline(line)}
      </p>
    );
    i++;
  }
  return <div className="text-xs leading-relaxed text-gray-800">{out}</div>;
}
