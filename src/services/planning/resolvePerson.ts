/**
 * People: turn what someone typed (a name, an email or a UPN) into the sign-in name (UPN) the app stores, show stored
 * people by name and email, and suggest people while typing (like Outlook / Teams).
 *
 * Why UPN: everything that says "this is you" compares against the signed-in name, which is the Entra user principal
 * name, and "View as" sends the stored name to Power BI as `impersonatedUserName`, which row-level security matches
 * on the UPN. At Summit Ridge most people's email differs from their UPN (jacob.bennett@… vs jbennett@…).
 *
 * Source: the "people" connector, the Summit Ridge Budget Builder People semantic model (Direct Lake over Gold entra.users,
 * see semantic-models/). The enabled members (~6,000) are loaded once per page load and searched in the browser.
 * When that model can't be read, Microsoft Graph is tried (needs User.ReadBasic.All with admin consent); failing
 * both, the typed value is kept (`verified: false`) so adding people never gets blocked, and the caller says so.
 */
import { runDax } from '@/services/financials/runDax';
import { getMsal } from '@/services/insights/msal';

export type Resolved = {
  /** What to store: the UPN when found, else the typed address (lower-cased). */
  upn: string;
  /** Found in the directory. */
  verified: boolean;
  /** The directory has nobody with that address (as opposed to: couldn't check). */
  notFound?: boolean;
  displayName?: string;
};

export type PersonInfo = { displayName?: string; mail?: string; /** Their actual sign-in name, when known. */ upn?: string; company?: string };
export type PersonHit = { upn: string; displayName?: string; mail?: string; jobTitle?: string; department?: string; company?: string };

// ---- The directory (people model): small queries, answered by the model ----

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
/** A DAX string literal. */
const lit = (s: string) => `"${s.replace(/"/g, '""')}"`;
const COLS = `"upn", People[UserPrincipalName], "name", People[DisplayName], "mail", People[Mail], "title", People[JobTitle], "dept", People[Department], "company", People[CompanyName]`;
const ACTIVE = `People[AccountEnabled] && People[UserType] = "Member" && NOT ISBLANK(People[UserPrincipalName])`;

const toHit = (r: Record<string, unknown>): PersonHit | undefined => {
  const upn = str(r.upn)?.toLowerCase();
  return upn && !upn.includes('#ext#')
    ? { upn, displayName: str(r.name), mail: str(r.mail)?.toLowerCase(), jobTitle: str(r.title), department: str(r.dept), company: str(r.company) }
    : undefined;
};

// ---- Remembered people (browser storage), so names show at once on later visits ----

const STORE_KEY = 'bb.people.v1';
const STORE_DAYS = 7;
type Stored = Record<string, { p: PersonInfo | null; at: number }>;

function readStore(): Stored {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Stored;
    const cutoff = Date.now() - STORE_DAYS * 864e5;
    return Object.fromEntries(Object.entries(s).filter(([, v]) => v.at > cutoff));
  } catch {
    return {};
  }
}
const stored = readStore();
function remember(key: string, p: PersonInfo | null) {
  stored[key] = { p, at: Date.now() };
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(stored));
  } catch {
    /* storage full / blocked: memory only */
  }
}

/** What's already known about a stored name, without asking: undefined = not known yet. */
export function cachedPerson(key: string): PersonInfo | null | undefined {
  return stored[key.trim().toLowerCase()]?.p;
}

const infoOf = (x: PersonHit): PersonInfo => ({ displayName: x.displayName, mail: x.mail, upn: x.upn, company: x.company });

/**
 * Everyone a page shows, in one query (by UPN or email), so the whole table fills in together. Already-known people
 * are skipped; the answers are remembered for later visits.
 */
export async function prefetchPeople(keys: string[]): Promise<void> {
  const want = [...new Set(keys.map((k) => k.trim().toLowerCase()).filter(Boolean))].filter((k) => !(k in stored));
  const want2 = want.filter((k) => !info.has(k));
  if (!want2.length) return;
  const set = `{${want2.map(lit).join(', ')}}`;
  const batch = (async () => {
    try {
      const rows = await runDax(`EVALUATE SELECTCOLUMNS(FILTER(People, LOWER(People[UserPrincipalName]) IN ${set} || LOWER(People[Mail]) IN ${set}), ${COLS})`, 'people');
      directoryError = undefined;
      const hits = rows.map(toHit).filter((x): x is PersonHit => !!x);
      for (const k of want2) {
        const x = hits.find((h) => h.upn === k) ?? hits.find((h) => h.mail === k);
        remember(k, x ? infoOf(x) : null);
      }
    } catch (e) {
      failed(e);
    }
  })();
  // Lookups made while the batch runs wait for it; if it failed, they ask on their own.
  for (const k of want2)
    info.set(
      k,
      batch.then(() => {
        if (k in stored) return stored[k].p;
        info.delete(k);
        return lookupPerson(k);
      })
    );
  await batch;
}

let warmed: Promise<unknown> | undefined;
/**
 * Wake the people connector (its backing function starts cold): a tiny query, once per page load, sent when a
 * person field is focused so the first real search doesn't wait for the start-up.
 */
export function warmPeople(): void {
  warmed ??= runDax('EVALUATE ROW("ok", 1)', 'people').catch(() => {
    warmed = undefined;
  });
}

/** Start loading a page's people now (safe to call on every render: known and in-flight people are skipped). */
export function preloadPeople(keys: string[]): void {
  void prefetchPeople(keys);
}

/** The last reason the people model couldn't be read (shown on hover where names are missing). */
export let directoryError: string | undefined;

/** One person by UPN or email: undefined = nobody; throws when the model can't be read. */
async function findOne(key: string): Promise<PersonHit | undefined> {
  const k = lit(key.toLowerCase());
  const rows = await runDax(`EVALUATE TOPN(1, SELECTCOLUMNS(FILTER(People, LOWER(People[UserPrincipalName]) = ${k} || LOWER(People[Mail]) = ${k}), ${COLS}), [upn])`, 'people');
  directoryError = undefined;
  return rows.map(toHit).find(Boolean);
}

/** Up to `top` active people where every typed word starts their name, a word of it, their email or their UPN. */
async function findMany(words: string[], top: number): Promise<PersonHit[]> {
  const cond = words
    .map((w) => {
      const v = lit(w);
      return `(LEFT(LOWER(People[DisplayName]), ${w.length}) = ${v} || CONTAINSSTRING(LOWER(People[DisplayName]), " " & ${v}) || LEFT(LOWER(People[Mail]), ${w.length}) = ${v} || CONTAINSSTRING(LOWER(People[Mail]), "." & ${v}) || LEFT(LOWER(People[UserPrincipalName]), ${w.length}) = ${v})`;
    })
    .join(' && ');
  const rows = await runDax(`EVALUATE TOPN(${top}, SELECTCOLUMNS(FILTER(People, ${ACTIVE} && ${cond}), ${COLS}), [name], ASC)`, 'people');
  directoryError = undefined;
  return rows.map(toHit).filter((x): x is PersonHit => !!x).sort((a, b) => (a.displayName ?? a.upn).localeCompare(b.displayName ?? b.upn));
}

const failed = (e: unknown) => {
  directoryError = e instanceof Error ? e.message : String(e);
  console.warn('People directory unavailable:', directoryError);
};

// ---- Graph fallback ----

const SCOPES = ['User.ReadBasic.All'];

async function token(): Promise<string | null> {
  try {
    const app = await getMsal();
    const account = app.getAllAccounts()[0];
    try {
      if (account) return (await app.acquireTokenSilent({ scopes: SCOPES, account })).accessToken;
    } catch {
      /* fall through */
    }
    return (await app.ssoSilent({ scopes: SCOPES })).accessToken;
  } catch {
    return null;
  }
}

async function graph<T>(path: string): Promise<T | null> {
  const t = await token();
  if (!t) return null;
  const r = await fetch(`https://graph.microsoft.com/v1.0/${path}`, { headers: { Authorization: `Bearer ${t}`, ConsistencyLevel: 'eventual' } });
  return r.ok ? ((await r.json()) as T) : null;
}

type GraphUser = { userPrincipalName?: string; displayName?: string; mail?: string | null; jobTitle?: string | null };

// ---- Public ----

const resolved = new Map<string, Resolved>();

/** What someone typed (UPN or email) → the UPN to store. Never throws. */
export async function resolvePerson(input: string): Promise<Resolved> {
  const typed = input.trim().toLowerCase();
  const hit = resolved.get(typed);
  if (hit) return hit;
  try {
    const p = await findOne(typed);
    const r: Resolved = p ? { upn: p.upn, verified: true, displayName: p.displayName } : { upn: typed, verified: false, notFound: true };
    resolved.set(typed, r);
    return r;
  } catch (e) {
    failed(e);
  }
  try {
    const q = typed.replace(/'/g, "''");
    const u =
      (await graph<GraphUser>(`users/${encodeURIComponent(typed)}?$select=userPrincipalName,displayName`)) ??
      (await graph<{ value?: GraphUser[] }>(`users?$filter=${encodeURIComponent(`mail eq '${q}' or proxyAddresses/any(p:p eq 'smtp:${q}')`)}&$count=true&$select=userPrincipalName,displayName`))?.value?.[0];
    if (u?.userPrincipalName) {
      const r: Resolved = { upn: u.userPrincipalName.toLowerCase(), verified: true, displayName: u.displayName };
      resolved.set(typed, r);
      return r;
    }
  } catch {
    /* fall through */
  }
  return { upn: typed, verified: false };
}

const info = new Map<string, Promise<PersonInfo | null>>();

/** Name and email for a stored UPN (or an older entry stored as an email); null when nobody matches / no directory. */
export function lookupPerson(upn: string): Promise<PersonInfo | null> {
  const key = upn.trim().toLowerCase();
  if (key in stored) return Promise.resolve(stored[key].p);
  let p = info.get(key);
  if (!p) {
    p = (async () => {
      try {
        const x = await findOne(key);
        const found = x ? infoOf(x) : null;
        remember(key, found);
        return found;
      } catch (e) {
        failed(e);
        // Not remembered: the next render asks again (e.g. once sign-in has finished).
        info.delete(key);
      }
      const u = await graph<GraphUser>(`users/${encodeURIComponent(key)}?$select=displayName,mail,userPrincipalName`).catch(() => null);
      return u ? { displayName: u.displayName || undefined, mail: u.mail?.toLowerCase() || undefined, upn: u.userPrincipalName?.toLowerCase() } : null;
    })();
    info.set(key, p);
  }
  return p;
}

/** Suggestions while typing: every word typed must start a word of the person's name, email or UPN. */
export async function searchPeople(text: string, top = 100): Promise<PersonHit[]> {
  const words = text.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (!words.length || text.trim().length < 2) return [];
  try {
    return await findMany(words, top);
  } catch (e) {
    failed(e);
  }
  const q = text.trim().replace(/["\\]/g, '');
  const search = ['displayName', 'mail', 'userPrincipalName'].map((f) => `"${f}:${q}"`).join(' OR ');
  const r = await graph<{ value?: GraphUser[] }>(
    `users?$search=${encodeURIComponent(search)}&$filter=accountEnabled eq true&$count=true&$top=${top}&$select=userPrincipalName,displayName,mail,jobTitle`
  ).catch(() => null);
  return (r?.value ?? [])
    .filter((u) => u.userPrincipalName && !u.userPrincipalName.includes('#EXT#'))
    .map((u) => ({ upn: u.userPrincipalName!.toLowerCase(), displayName: u.displayName, mail: u.mail?.toLowerCase() ?? undefined, jobTitle: u.jobTitle ?? undefined }));
}

/** A short note for the UI after adding someone, or undefined when nothing needs saying. */
export function resolveNote(typed: string, r: Resolved): string | undefined {
  const t = typed.trim().toLowerCase();
  if (r.verified) return r.upn !== t ? `${r.displayName ?? t} signs in as ${r.upn}: saved as ${r.upn}.` : undefined;
  if (r.notFound) return `Nobody in the directory has the address ${t}. Saved as typed; check it's the address they sign in with.`;
  return `Couldn't check ${t} against the directory, so it was saved as typed. If their sign-in name (UPN) is different, use that instead.`;
}
