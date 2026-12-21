/**
 * Recorded query results ("fixtures") for the static build: the dev proxy saves each result under this key while
 * the app is clicked through (DAX_RECORD_DIR, see dev/daxDevProxy.ts), and the static build reads them back
 * (src/services/staticData.ts). Pure, so both the Node proxy and the browser can import it.
 */

/** FNV-1a 64-bit of the text, as 16 hex digits: stable across runtimes, no crypto API needed. */
function fnv1a64(text: string): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (const byte of new TextEncoder().encode(text)) {
    h ^= BigInt(byte);
    h = (h * prime) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

/** The fixture file for one query, relative to the fixtures folder: `<model>/<hash>.json`. */
export const fixturePath = (model: string, query: string) => `${model}/${fnv1a64(query)}.json`;
