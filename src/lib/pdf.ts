/**
 * A minimal PDF writer: pages that each hold one JPEG image, with a line of Helvetica text above it
 * (title, filters, page number). Enough for a page snapshot without a PDF library.
 */

export interface PdfPage {
  /** JPEG bytes and the image's pixel size. */
  jpeg: Uint8Array;
  width: number;
  height: number;
  /** Where the image sits on the page, in points from the bottom-left. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Text lines: [x, y, size, bold, text] in points. */
  text: [number, number, number, boolean, string][];
}

/** Text the standard Helvetica font can show (WinAnsi): typographic characters become plain ones. */
function pdfText(s: string): string {
  const plain = s
    .replace(/[–—−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[·•›]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\x20-\x7E]/g, '');
  return plain.replace(/([\\()])/g, '\\$1');
}

/** The PDF file for `pages` (page size in points). */
export function buildPdf(pages: PdfPage[], pageW: number, pageH: number): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (c: string | Uint8Array) => {
    const b = typeof c === 'string' ? enc.encode(c) : c;
    chunks.push(b);
    length += b.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    body();
    push('\nendobj\n');
  };

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  // 1 catalog, 2 pages, 3 Helvetica, 4 Helvetica-Bold, then per page: page, contents, image.
  const first = 5;
  const kids = pages.map((_, i) => `${first + i * 3} 0 R`).join(' ');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`));
  obj(3, () => push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));
  obj(4, () => push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'));
  pages.forEach((p, i) => {
    const n = first + i * 3;
    obj(n, () =>
      push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Im${i} ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`
      )
    );
    const ops = [
      'q',
      `${p.w.toFixed(2)} 0 0 ${p.h.toFixed(2)} ${p.x.toFixed(2)} ${p.y.toFixed(2)} cm`,
      `/Im${i} Do`,
      'Q',
      ...p.text.map(([x, y, size, bold, t]) => `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${pdfText(t)}) Tj ET`),
    ].join('\n');
    const stream = enc.encode(ops);
    obj(n + 1, () => {
      push(`<< /Length ${stream.length} >>\nstream\n`);
      push(stream);
      push('\nendstream');
    });
    obj(n + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push('\nendstream');
    });
  });
  const count = first + pages.length * 3;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}
