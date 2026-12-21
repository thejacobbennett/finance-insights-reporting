/**
 * Messages for when someone is given a part in the budget: a note to them (what they were given, with a link to the
 * app) and an access request to the team that sets up permissions. Both are drafts the signed-in person sends from
 * their own Outlook or Teams; nothing is sent from the app.
 */
import { profile } from '@/profile';
import { LEAD_GROUP, OWNER_GROUP } from '@/services/planning/appOwners';

import { scopeLabel, type LeadScope } from './leadScope';

/** Where access requests go (the Central BI owner of the app's access and security). */
export const ACCESS_REQUESTS_TO = 'owner@example.com';

/** A message ready to open in Outlook or Teams. */
export interface Draft {
  to: string;
  subject: string;
  body: string;
}

export const mailtoOfDraft = (d: Draft) => `mailto:${encodeURIComponent(d.to)}?subject=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(d.body)}`;
export const teamsOfDraft = (d: Draft) => `https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(d.to)}&message=${encodeURIComponent(`${d.subject}\n\n${d.body}`)}`;

/** What someone was given: a planning lead (with what they lead) or profit centers of a master. */
export type Grant =
  | { kind: 'lead'; person: string; scope?: LeadScope }
  | { kind: 'owner' | 'reviewer'; person: string; master: string; units: string[]; due?: string };

const appLink = (path = '/planning') => `${typeof window === 'undefined' ? '' : window.location.origin}${path}`;
const day = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const leads = (scope?: LeadScope) => (scope ? scopeLabel(scope) : 'the whole business');
const list = (xs: string[], max = 25) => [...xs.slice(0, max).map((x) => `- ${x}`), ...(xs.length > max ? [`- …and ${xs.length - max} more`] : [])];

/** The note to the person: what they were given and where to start. */
export function grantNotice(g: Grant, from: string): Draft {
  const app = profile.appName;
  if (g.kind === 'lead')
    return {
      to: g.person,
      subject: `You're a planning lead in the ${app}`,
      body: [
        `Hi,`,
        ``,
        `You've been added as a planning lead for ${leads(g.scope)} in the ${app}. Leads run the budget cycle: collect and load the inputs, build the master plans, assign profit centers, review submissions and sign off.`,
        ``,
        `Open it here: ${appLink()}`,
        `"How it works" in the top right walks through each page.`,
        ``,
        `If the app or its figures don't load yet, your access is being set up.`,
        ``,
        `Thanks,`,
        from,
      ].join('\n'),
    };
  const n = g.units.length;
  const what = `${n} profit center${n === 1 ? '' : 's'} of ${g.master}`;
  return {
    to: g.person,
    subject: g.kind === 'owner' ? `Budget: ${what} assigned to you` : `Budget: please review ${what}`,
    body: [
      `Hi,`,
      ``,
      g.kind === 'owner'
        ? `You've been assigned ${what} in the ${app}${g.due ? `, due ${day(g.due)}` : ''}:`
        : `You've been asked to review ${what} in the ${app}${g.due ? ` (submissions are due ${day(g.due)})` : ''}:`,
      ...list(g.units),
      ``,
      g.kind === 'owner'
        ? `Plan and submit them on My Profit Centers: ${appLink('/planning/contribute')}`
        : `Review them on Review & Approve: ${appLink('/planning/submitted')}`,
      ``,
      `If the app or its figures don't load yet, your access is being set up.`,
      ``,
      `Thanks,`,
      from,
    ].join('\n'),
  };
}

/**
 * Everything someone needs to use the app, as a checklist for the access team. The financials model's row-level
 * security comes from the segment security documents (ESS, SEG, ISL) and the Summit Ridge PBI Security Document.
 */
export function accessChecklist(g: Grant): string[] {
  const lead = g.kind === 'lead';
  return [
    `[ ] Add them to the Entra group ${lead ? LEAD_GROUP : OWNER_GROUP} (gives access to the app and the models).`,
    `[ ] ${profile.appName} (Fabric app, workspace CentralBI_DEV): access to the app, if not through the group.`,
    `[ ] ECC Financials Model (workspace MasterSemanticModel_LEGACY_PROD): Read.`,
    `[ ] Row-level security covering ${lead ? leads(g.scope) : 'the profit centers below'}: a row in the segment's security document (ESS, SEG or ISL Security Document on the DNAPowerBI site), or the Summit Ridge PBI Security Document for more than one segment. Without it their screens load empty.`,
    ...(lead ? [`[ ] Summit Ridge Budget Builder People model (CentralBI_DEV, for the people picker): Read, unless All Users already has it.`] : []),
  ];
}

/** The access request to the access team: who, what they were given, and the checklist. */
export function accessRequest(g: Grant, from: string): Draft {
  const role = g.kind === 'lead' ? `planning lead for ${leads(g.scope)}` : g.kind === 'owner' ? `profit center owner (${g.master})` : `reviewer (${g.master})`;
  const companies = g.kind === 'lead' && g.scope ? g.scope.companies : [];
  return {
    to: ACCESS_REQUESTS_TO,
    subject: `${profile.appName} access: ${g.person} — ${role}`,
    body: [
      `${g.person} was just made a ${role} in the ${profile.appName} and needs access set up.`,
      ``,
      ...(companies.length ? [`Companies:`, ...list(companies), ``] : []),
      ...(g.kind !== 'lead' ? [`Profit centers:`, ...list(g.units), ``] : []),
      `To set up:`,
      ...accessChecklist(g),
      ``,
      `Requested by ${from} from Planning Cycles.`,
    ].join('\n'),
  };
}
