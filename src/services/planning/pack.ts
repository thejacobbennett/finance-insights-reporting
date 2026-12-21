/**
 * Large JSON payloads for PlanData rows: gzip (where the browser offers
 * CompressionStream) and base64, split into parts that fit the column
 * (4,000 characters). Prefix "z:" = gzip, "j:" = plain JSON.
 */
export const PART_SIZE = 3900;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(data);
      c.close();
    },
  });
  const res = new Response(source.pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>));
  return new Uint8Array(await res.arrayBuffer());
}

export async function pack(value: unknown): Promise<string[]> {
  const json = JSON.stringify(value);
  let text: string;
  if (typeof CompressionStream !== 'undefined') text = `z:${toBase64(await pipe(new TextEncoder().encode(json), new CompressionStream('gzip')))}`;
  else text = `j:${json}`;
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += PART_SIZE) parts.push(text.slice(i, i + PART_SIZE));
  return parts.length ? parts : [''];
}

export async function unpack<T>(parts: string[]): Promise<T | undefined> {
  const text = parts.join('');
  if (!text) return undefined;
  if (text.startsWith('j:')) return JSON.parse(text.slice(2)) as T;
  if (text.startsWith('z:')) {
    const bytes = await pipe(fromBase64(text.slice(2)), new DecompressionStream('gzip'));
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  }
  return JSON.parse(text) as T;
}
