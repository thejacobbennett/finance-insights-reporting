/**
 * Persistence for plans, baselines, assumptions, results and audit.
 *
 * Deployed, everything is stored in the app's Fabric SQL database through the
 * Rayfin data service (entities in rayfin/data/). The semantic model is
 * never written. On the local dev server (`vite`) the Fabric data API isn't
 * reachable without the portal's sign-in, so plans are kept in this browser's
 * storage instead — the page says so with a banner.
 */
import { getRayfinClient } from '@/services/rayfinClient';

import type { DetailRow } from './detail';
import type { DriverSetRec, DriverUploadRec, PriceRow, ProductDef, VolumeRow } from './drivers';
import type { Assumption } from './engine';
import { pack, unpack } from './pack';
import type { Series } from './history';
import { newId, type Assignment, type AuditEntry, type Contribution, type PlanBundle, type PlanCycleRec, type PlanRecord, type PlanRoleRec, type PlanUnits } from './model';
import { parseLeadScope } from './leadScope';
import type { SignOffRec } from './signoff';
import { isTransient, withRetry } from './transient';
import type { LeafDef } from './structure';

export interface ResultRow {
  node: string;
  label: string;
  values: Series;
}

/** {@link PlanStore.getProgress}: results and payloads keyed by plan id, then node / payload name. */
export interface ProgressBundle {
  assignments: Assignment[];
  contributions: Contribution[];
  results: Map<string, Map<string, Series>>;
  data: Map<string, Map<string, unknown>>;
}

export interface PlanStore {
  /** "fabric": the Fabric SQL database; "local": this browser only (dev server). */
  readonly kind: 'fabric' | 'local';
  listPlans(): Promise<PlanRecord[]>;
  getPlan(id: string): Promise<PlanBundle>;
  createPlan(plan: PlanRecord, leaves: LeafDef[], baseline: Map<string, Series>, assumptions: Assumption[]): Promise<void>;
  updatePlan(id: string, patch: Partial<PlanRecord>): Promise<void>;
  /** Replaces a plan's frozen (total) baseline rows in place, e.g. when a master is rebuilt from newer drivers. */
  replaceBaseline(planId: string, leaves: LeafDef[], baseline: Map<string, Series>): Promise<void>;
  addAssumptions(planId: string, list: Assumption[]): Promise<void>;
  removeAssumptions(ids: string[], by: string, at: string): Promise<void>;
  saveResults(planId: string, rows: ResultRow[]): Promise<void>;
  getResults(planId: string): Promise<Map<string, Series>>;
  /**
   * What the workflow's progress needs for many masters at once, in a handful of requests (rather than ~5 per master):
   * their assignments and contributions, the result rows `nodes`, and the payloads `data` — each by plan id.
   */
  getProgress(planIds: string[], o: { nodes: string[]; data: string[] }): Promise<ProgressBundle>;
  addAudit(planId: string, entry: Omit<AuditEntry, 'id'>): Promise<void>;
  deletePlan(id: string): Promise<void>;
  /** Replaces the plan's company × profit center × GL rows (PlanDetail). */
  saveDetail(planId: string, rows: DetailRow[], progress?: (msg: string) => void): Promise<void>;
  getDetail(planId: string): Promise<DetailRow[]>;
  /** Replaces only the detail rows of plan rows starting with `nodePrefix` (one unit of a broken-out plan: "unit§"). */
  replaceDetail(planId: string, rows: DetailRow[], nodePrefix: string, progress?: (msg: string) => void): Promise<void>;
  /** Master plans: who may plan which units. */
  listAssignments(where: { planId?: string; user?: string }): Promise<Assignment[]>;
  saveAssignment(a: Assignment): Promise<void>;
  deleteAssignment(id: string): Promise<void>;
  /** Master plans: contributors' submissions. */
  listContributions(where: { planId?: string; user?: string }): Promise<Contribution[]>;
  saveContribution(c: Contribution): Promise<void>;
  /** A large payload (compressed JSON in parts), e.g. a broken-out plan's per-unit baselines ("units"). */
  saveData(planId: string, name: string, value: unknown): Promise<void>;
  getData<T>(planId: string, name: string): Promise<T | undefined>;
  /** Payloads owned by a planning cycle or the app (no plan): loads, templates, the org mapping. */
  saveCycleData(ownerId: string, name: string, value: unknown): Promise<void>;
  getCycleData<T>(ownerId: string, name: string): Promise<T | undefined>;
  /** Planning leads. */
  listRoles(): Promise<PlanRoleRec[]>;
  saveRole(r: PlanRoleRec): Promise<void>;
  deleteRole(id: string): Promise<void>;
  /** Planning cycles. */
  /** A master's roll-up sign-off history (append-only). */
  listSignOffs(planId: string): Promise<SignOffRec[]>;
  addSignOff(r: SignOffRec): Promise<void>;

  listCycles(): Promise<PlanCycleRec[]>;
  saveCycle(c: PlanCycleRec): Promise<void>;
  deleteCycle(id: string): Promise<void>;
  /** The product map (volume × price drivers). */
  listProducts(): Promise<ProductDef[]>;
  saveProducts(list: ProductDef[]): Promise<void>;
  deleteProduct(id: string): Promise<void>;
  /** Volume files and price decks: an upload with its rows; an earlier upload of the same kind, year and version is marked replaced. */
  listUploads(): Promise<DriverUploadRec[]>;
  saveUpload(u: DriverUploadRec, rows: VolumeRow[] | PriceRow[], progress?: (msg: string) => void): Promise<void>;
  getVolumeRows(uploadId: string): Promise<VolumeRow[]>;
  getPriceRows(uploadId: string): Promise<PriceRow[]>;
  deleteUpload(id: string): Promise<void>;
  /** Published volume × price pairs. */
  listDriverSets(): Promise<DriverSetRec[]>;
  saveDriverSet(s: DriverSetRec): Promise<void>;
}

// ---------------------------------------------------------------------------
// Record ↔ row mapping
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : '');
const json = <T>(v: unknown, fallback: T): T => {
  if (typeof v !== 'string' || !v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};
const opt = <T>(v: T | null | undefined): T | undefined => (v === null ? undefined : v);

export function planToRow(p: PlanRecord): Row {
  return {
    id: p.id,
    name: p.name,
    description: p.description ?? null,
    kind: p.kind,
    status: p.status,
    fiscalYear: p.fiscalYear,
    startPeriod: p.startPeriod,
    endPeriod: p.endPeriod,
    statement: p.statement,
    granularity: p.granularity,
    scopeJson: JSON.stringify(p.scope),
    scopeLabel: p.scopeLabel.slice(0, 400),
    baselineMethod: p.baselineMethod,
    baselineParams: JSON.stringify(p.baselineParams),
    actualsThrough: p.actualsThrough,
    sourcePlanId: p.sourcePlanId ?? null,
    familyId: p.familyId,
    version: p.version,
    settingsJson: JSON.stringify(p.settings),
    netIncome: p.netIncome ?? null,
    locked: p.locked,
    createdBy: p.createdBy,
    createdAt: new Date(p.createdAt),
    updatedBy: p.updatedBy,
    updatedAt: new Date(p.updatedAt),
  };
}

/** Only the changed columns of a plan, for an update. */
export function patchToRow(patch: Partial<PlanRecord>): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'id') continue;
    else if (k === 'scope') out.scopeJson = JSON.stringify(v);
    else if (k === 'settings') out.settingsJson = JSON.stringify(v);
    else if (k === 'baselineParams') out.baselineParams = JSON.stringify(v);
    else if (k === 'createdAt' || k === 'updatedAt') out[k] = new Date(v as string);
    else out[k] = v ?? null;
  }
  return out;
}

export function rowToPlan(r: Row): PlanRecord {
  return {
    id: String(r.id),
    name: String(r.name ?? ''),
    description: opt(r.description as string | null),
    kind: r.kind as PlanRecord['kind'],
    status: r.status as PlanRecord['status'],
    fiscalYear: Number(r.fiscalYear),
    startPeriod: Number(r.startPeriod),
    endPeriod: Number(r.endPeriod),
    statement: r.statement as PlanRecord['statement'],
    granularity: r.granularity as PlanRecord['granularity'],
    scope: json(r.scopeJson, { companies: [], profitCenters: [] }),
    scopeLabel: String(r.scopeLabel ?? ''),
    baselineMethod: r.baselineMethod as PlanRecord['baselineMethod'],
    baselineParams: json(r.baselineParams, {}),
    actualsThrough: Number(r.actualsThrough ?? 0),
    sourcePlanId: opt(r.sourcePlanId as string | null),
    familyId: String(r.familyId ?? r.id),
    version: Number(r.version ?? 1),
    settings: json(r.settingsJson, {}),
    netIncome: r.netIncome === null || r.netIncome === undefined ? undefined : Number(r.netIncome),
    locked: Boolean(r.locked),
    createdBy: String(r.createdBy ?? ''),
    createdAt: iso(r.createdAt),
    updatedBy: String(r.updatedBy ?? ''),
    updatedAt: iso(r.updatedAt),
  };
}

export function assumptionToRow(planId: string, a: Assumption): Row {
  return {
    id: a.id,
    plan_id: planId,
    seq: a.seq,
    kind: a.kind,
    node: a.node,
    periodsJson: JSON.stringify(a.periods),
    mode: a.mode,
    value: a.value,
    basis: a.basis,
    monthMethod: a.monthMethod ?? null,
    monthParamsJson: a.monthParams ? JSON.stringify(a.monthParams) : null,
    allocMethod: a.alloc?.method ?? null,
    allocWeightsJson: a.alloc?.weights ? JSON.stringify(a.alloc.weights) : null,
    driver: a.driver ?? null,
    label: a.label?.slice(0, 300) ?? null,
    note: a.note?.slice(0, 1000) ?? null,
    createdBy: a.createdBy,
    createdAt: new Date(a.createdAt),
    removedAt: a.removedAt ? new Date(a.removedAt) : null,
    removedBy: a.removedBy ?? null,
  };
}

export function rowToAssumption(r: Row): Assumption {
  return {
    id: String(r.id),
    seq: Number(r.seq),
    kind: r.kind as Assumption['kind'],
    node: String(r.node),
    periods: json<number[]>(r.periodsJson, []),
    mode: r.mode as Assumption['mode'],
    value: Number(r.value),
    basis: (r.basis as Assumption['basis']) ?? 'current',
    monthMethod: opt(r.monthMethod as Assumption['monthMethod'] | null),
    monthParams: r.monthParamsJson ? json(r.monthParamsJson, undefined) : undefined,
    alloc: r.allocMethod ? { method: r.allocMethod as NonNullable<Assumption['alloc']>['method'], weights: r.allocWeightsJson ? json(r.allocWeightsJson, undefined) : undefined } : undefined,
    driver: opt(r.driver as Assumption['driver'] | null),
    label: opt(r.label as string | null),
    note: opt(r.note as string | null),
    createdBy: String(r.createdBy ?? ''),
    createdAt: iso(r.createdAt),
    removedAt: r.removedAt ? iso(r.removedAt) : undefined,
    removedBy: opt(r.removedBy as string | null),
  };
}

const PLAN_FIELDS = [
  'id', 'name', 'description', 'kind', 'status', 'fiscalYear', 'startPeriod', 'endPeriod', 'statement', 'granularity', 'scopeJson', 'scopeLabel',
  'baselineMethod', 'baselineParams', 'actualsThrough', 'sourcePlanId', 'familyId', 'version', 'settingsJson', 'netIncome', 'locked',
  'createdBy', 'createdAt', 'updatedBy', 'updatedAt',
];
const BASELINE_FIELDS = ['id', 'plan_id', 'node', 'label', 'sort', 'valuesJson'];
const ASSUMPTION_FIELDS = [
  'id', 'plan_id', 'seq', 'kind', 'node', 'periodsJson', 'mode', 'value', 'basis', 'monthMethod', 'monthParamsJson', 'allocMethod',
  'allocWeightsJson', 'driver', 'label', 'note', 'createdBy', 'createdAt', 'removedAt', 'removedBy',
];
const RESULT_FIELDS = ['id', 'plan_id', 'node', 'label', 'valuesJson'];
const AUDIT_FIELDS = ['id', 'plan_id', 'action', 'detail', 'actor', 'at'];
const ASSIGNMENT_FIELDS = ['id', 'plan_id', 'userEmail', 'unitsJson', 'role', 'dueDate', 'assignedBy', 'assignedAt'];
const CONTRIBUTION_FIELDS = [
  'id',
  'plan_id',
  'unit',
  'status',
  'changeCount',
  'niBefore',
  'niAfter',
  'note',
  'submittedBy',
  'submittedAt',
  'reviewedBy',
  'reviewedAt',
  'reviewNote',
];

export const assignmentToRow = (a: Assignment): Row => ({
  id: a.id,
  plan_id: a.planId,
  userEmail: a.userEmail.trim().toLowerCase().slice(0, 200),
  unitsJson: JSON.stringify(a.units),
  role: a.role ?? null,
  dueDate: a.dueDate ? new Date(a.dueDate) : null,
  assignedBy: a.assignedBy,
  assignedAt: new Date(a.assignedAt),
});
export const rowToAssignment = (r: Row): Assignment => ({
  id: String(r.id),
  planId: String(r.plan_id),
  userEmail: String(r.userEmail ?? '').toLowerCase(),
  units: json<string[]>(r.unitsJson, []),
  role: opt(r.role as Assignment['role'] | null),
  dueDate: r.dueDate ? iso(r.dueDate) : undefined,
  assignedBy: String(r.assignedBy ?? ''),
  assignedAt: iso(r.assignedAt),
});
export const contributionToRow = (c: Contribution): Row => ({
  id: c.id,
  plan_id: c.planId,
  unit: c.unit.slice(0, 200),
  status: c.status,
  changeCount: c.changeCount,
  niBefore: c.niBefore ?? null,
  niAfter: c.niAfter ?? null,
  note: c.note?.slice(0, 1000) ?? null,
  submittedBy: c.submittedBy,
  submittedAt: new Date(c.submittedAt),
  reviewedBy: c.reviewedBy ?? null,
  reviewedAt: c.reviewedAt ? new Date(c.reviewedAt) : null,
  reviewNote: c.reviewNote?.slice(0, 1000) ?? null,
});
export const rowToContribution = (r: Row): Contribution => ({
  id: String(r.id),
  planId: String(r.plan_id),
  unit: String(r.unit ?? ''),
  status: r.status as Contribution['status'],
  changeCount: Number(r.changeCount ?? 0),
  niBefore: r.niBefore === null || r.niBefore === undefined ? undefined : Number(r.niBefore),
  niAfter: r.niAfter === null || r.niAfter === undefined ? undefined : Number(r.niAfter),
  note: opt(r.note as string | null),
  submittedBy: String(r.submittedBy ?? ''),
  submittedAt: iso(r.submittedAt),
  reviewedBy: opt(r.reviewedBy as string | null),
  reviewedAt: r.reviewedAt ? iso(r.reviewedAt) : undefined,
  reviewNote: opt(r.reviewNote as string | null),
});

const ROLE_FIELDS = ['id', 'userEmail', 'role', 'addedBy', 'addedAt', 'scope'];
const CYCLE_FIELDS = [
  'id',
  'name',
  'kind',
  'fiscalYear',
  'status',
  'driverDue',
  'submitDue',
  'signoffDue',
  'approveDue',
  'basisNote',
  'note',
  'scope',
  'createdBy',
  'createdAt',
  'updatedBy',
  'updatedAt',
];
const PRODUCT_FIELDS = ['id', 'productCode', 'productName', 'productLine', 'revenueGl', 'cogsGl', 'baseUom', 'galPerUom', 'active', 'updatedBy', 'updatedAt'];
const UPLOAD_FIELDS = ['id', 'kind', 'fiscalYear', 'versionName', 'fileName', 'rowCount', 'status', 'companies', 'uploadedBy', 'uploadedAt'];
const SET_FIELDS = ['id', 'name', 'fiscalYear', 'volumeUploadId', 'priceUploadId', 'revenue', 'cost', 'rowCount', 'status', 'note', 'publishedBy', 'publishedAt'];

const dateOrNull = (v?: string) => (v ? new Date(v) : null);
const numOrUndef = (v: unknown) => (v === null || v === undefined || v === '' ? undefined : Number(v));

export const roleToRow = (r: PlanRoleRec): Row => ({
  id: r.id,
  userEmail: r.userEmail.trim().toLowerCase().slice(0, 200),
  role: r.role,
  addedBy: r.addedBy,
  addedAt: new Date(r.addedAt),
  scope: r.role === 'lead' && r.scope ? JSON.stringify(r.scope).slice(0, 4000) : null,
});
export const rowToRole = (r: Row): PlanRoleRec => ({
  id: String(r.id),
  userEmail: String(r.userEmail ?? '').toLowerCase(),
  // Rows from before the workflow roles were all leads.
  role: (['sales', 'operations', 'approver'].includes(String(r.role)) ? String(r.role) : 'lead') as PlanRoleRec['role'],
  addedBy: String(r.addedBy ?? ''),
  addedAt: iso(r.addedAt),
  scope: parseLeadScope(r.scope),
});

export const cycleToRow = (c: PlanCycleRec): Row => ({
  id: c.id,
  name: c.name.slice(0, 120),
  kind: c.kind,
  fiscalYear: c.fiscalYear,
  status: c.status,
  driverDue: dateOrNull(c.driverDue),
  submitDue: dateOrNull(c.submitDue),
  signoffDue: dateOrNull(c.signoffDue),
  approveDue: dateOrNull(c.approveDue),
  basisNote: c.basisNote?.slice(0, 200) ?? null,
  note: c.note?.slice(0, 1000) ?? null,
  scope: c.scope ? JSON.stringify(c.scope).slice(0, 4000) : null,
  content: c.content ?? null,
  createdBy: c.createdBy,
  createdAt: new Date(c.createdAt),
  updatedBy: c.updatedBy,
  updatedAt: new Date(c.updatedAt),
});
export const rowToCycle = (r: Row): PlanCycleRec => ({
  id: String(r.id),
  name: String(r.name ?? ''),
  kind: r.kind as PlanCycleRec['kind'],
  fiscalYear: Number(r.fiscalYear),
  status: r.status as PlanCycleRec['status'],
  driverDue: r.driverDue ? iso(r.driverDue) : undefined,
  submitDue: r.submitDue ? iso(r.submitDue) : undefined,
  signoffDue: r.signoffDue ? iso(r.signoffDue) : undefined,
  approveDue: r.approveDue ? iso(r.approveDue) : undefined,
  basisNote: opt(r.basisNote as string | null),
  note: opt(r.note as string | null),
  scope: parseLeadScope(r.scope),
  content: r.content === 'expense' ? 'expense' : undefined,
  createdBy: String(r.createdBy ?? ''),
  createdAt: iso(r.createdAt),
  updatedBy: String(r.updatedBy ?? ''),
  updatedAt: iso(r.updatedAt),
});

const SIGNOFF_FIELDS = ['id', 'plan_id', 'node', 'level', 'action', 'note', 'actor', 'at'];
export const signOffToRow = (r: SignOffRec): Row => ({
  id: r.id,
  plan_id: r.planId,
  node: r.node.slice(0, 300),
  level: r.level,
  action: r.action,
  note: r.note?.slice(0, 1000) ?? null,
  actor: r.actor,
  at: new Date(r.at),
});
export const rowToSignOff = (r: Row): SignOffRec => ({
  id: String(r.id),
  planId: String(r.plan_id),
  node: String(r.node ?? ''),
  level: r.level as SignOffRec['level'],
  action: r.action as SignOffRec['action'],
  note: opt(r.note as string | null),
  actor: String(r.actor ?? ''),
  at: iso(r.at),
});

export const productToRow = (p: ProductDef): Row => ({
  id: p.id,
  productCode: p.productCode.slice(0, 40),
  productName: p.productName.slice(0, 120),
  productLine: p.productLine?.slice(0, 120) ?? null,
  revenueGl: p.revenueGl.slice(0, 20),
  cogsGl: p.cogsGl?.slice(0, 20) ?? null,
  baseUom: p.baseUom.slice(0, 10),
  galPerUom: p.galPerUom ?? null,
  active: p.active,
  updatedBy: p.updatedBy,
  updatedAt: new Date(p.updatedAt),
});
export const rowToProduct = (r: Row): ProductDef => ({
  id: String(r.id),
  productCode: String(r.productCode ?? ''),
  productName: String(r.productName ?? ''),
  productLine: opt(r.productLine as string | null),
  revenueGl: String(r.revenueGl ?? ''),
  cogsGl: opt(r.cogsGl as string | null),
  baseUom: String(r.baseUom ?? ''),
  galPerUom: numOrUndef(r.galPerUom),
  active: Boolean(r.active),
  updatedBy: String(r.updatedBy ?? ''),
  updatedAt: iso(r.updatedAt),
});

export const uploadToRow = (u: DriverUploadRec): Row => ({
  id: u.id,
  kind: u.kind,
  fiscalYear: u.fiscalYear,
  versionName: u.versionName.slice(0, 120),
  fileName: u.fileName.slice(0, 200),
  rowCount: u.rowCount,
  status: u.status,
  companies: u.companies.slice(0, 400),
  uploadedBy: u.uploadedBy,
  uploadedAt: new Date(u.uploadedAt),
});
export const rowToUpload = (r: Row): DriverUploadRec => ({
  id: String(r.id),
  kind: r.kind as DriverUploadRec['kind'],
  fiscalYear: Number(r.fiscalYear),
  versionName: String(r.versionName ?? ''),
  fileName: String(r.fileName ?? ''),
  rowCount: Number(r.rowCount ?? 0),
  status: r.status as DriverUploadRec['status'],
  companies: String(r.companies ?? ''),
  uploadedBy: String(r.uploadedBy ?? ''),
  uploadedAt: iso(r.uploadedAt),
});

export const setToRow = (s: DriverSetRec): Row => ({
  id: s.id,
  name: s.name.slice(0, 160),
  fiscalYear: s.fiscalYear,
  volumeUploadId: s.volumeUploadId,
  priceUploadId: s.priceUploadId,
  revenue: Math.round(s.revenue * 100) / 100,
  cost: s.cost === undefined ? null : Math.round(s.cost * 100) / 100,
  rowCount: s.rowCount,
  status: s.status,
  note: s.note?.slice(0, 1000) ?? null,
  publishedBy: s.publishedBy,
  publishedAt: new Date(s.publishedAt),
});
export const rowToSet = (r: Row): DriverSetRec => ({
  id: String(r.id),
  name: String(r.name ?? ''),
  fiscalYear: Number(r.fiscalYear),
  volumeUploadId: String(r.volumeUploadId),
  priceUploadId: String(r.priceUploadId),
  revenue: Number(r.revenue ?? 0),
  cost: numOrUndef(r.cost),
  rowCount: Number(r.rowCount ?? 0),
  status: r.status as DriverSetRec['status'],
  note: opt(r.note as string | null),
  publishedBy: String(r.publishedBy ?? ''),
  publishedAt: iso(r.publishedAt),
});

const PERIOD_FIELDS = ['p01', 'p02', 'p03', 'p04', 'p05', 'p06', 'p07', 'p08', 'p09', 'p10', 'p11', 'p12'];
const VOLUME_FIELDS = ['companyCode', 'profitCenter', 'productCode', 'uom', 'customerSegment', 'comment', ...PERIOD_FIELDS];
const PRICE_FIELDS = ['companyCode', 'profitCenter', 'productCode', 'uom', 'priceType', 'currency', ...PERIOD_FIELDS];

export const volumeToRow = (uploadId: string, v: VolumeRow): Row => ({
  id: newId(),
  upload_id: uploadId,
  companyCode: v.companyCode.slice(0, 10),
  profitCenter: v.profitCenter.slice(0, 20),
  productCode: v.productCode.slice(0, 40),
  uom: v.uom.slice(0, 10),
  customerSegment: v.customerSegment?.slice(0, 60) ?? null,
  comment: v.comment?.slice(0, 400) ?? null,
  ...Object.fromEntries(PERIOD_FIELDS.map((f, i) => [f, Math.round((v.values[i] ?? 0) * 1e4) / 1e4])),
});
export const rowToVolume = (r: Row): VolumeRow => ({
  companyCode: String(r.companyCode ?? ''),
  profitCenter: String(r.profitCenter ?? ''),
  productCode: String(r.productCode ?? ''),
  uom: String(r.uom ?? ''),
  customerSegment: opt(r.customerSegment as string | null),
  comment: opt(r.comment as string | null),
  values: PERIOD_FIELDS.map((f) => Number(r[f] ?? 0)),
});
export const priceToRow = (uploadId: string, p: PriceRow): Row => ({
  id: newId(),
  upload_id: uploadId,
  companyCode: p.companyCode.slice(0, 10),
  profitCenter: p.profitCenter?.slice(0, 20) || null,
  productCode: p.productCode.slice(0, 40),
  uom: p.uom.slice(0, 10),
  priceType: p.priceType,
  currency: p.currency.slice(0, 3),
  ...Object.fromEntries(PERIOD_FIELDS.map((f, i) => [f, p.values[i] === null || p.values[i] === undefined ? null : Math.round(p.values[i]! * 1e6) / 1e6])),
});
export const rowToPrice = (r: Row): PriceRow => ({
  companyCode: String(r.companyCode ?? ''),
  profitCenter: opt(r.profitCenter as string | null) || undefined,
  productCode: String(r.productCode ?? ''),
  uom: String(r.uom ?? ''),
  priceType: r.priceType as PriceRow['priceType'],
  currency: String(r.currency ?? 'USD'),
  values: PERIOD_FIELDS.map((f) => (r[f] === null || r[f] === undefined ? null : Number(r[f]))),
});
const DETAIL_FIELDS = ['companyCode', 'companyName', 'profitCenter', 'profitCenterName', 'glAccount', 'glDescription', 'node', ...PERIOD_FIELDS];

export function detailToRow(planId: string, d: DetailRow): Row {
  const cents = d.values.map((v) => Math.round(v * 100) / 100);
  return {
    id: newId(),
    plan_id: planId,
    companyCode: d.companyCode.slice(0, 10),
    companyName: d.companyName.slice(0, 120),
    profitCenter: d.profitCenter.slice(0, 20),
    profitCenterName: d.profitCenterName.slice(0, 120),
    glAccount: d.glAccount.slice(0, 20),
    glDescription: d.glDescription.slice(0, 120),
    node: d.node.slice(0, 200),
    ...Object.fromEntries(PERIOD_FIELDS.map((f, i) => [f, cents[i] ?? 0])),
    total: Math.round(cents.reduce((a, b) => a + b, 0) * 100) / 100,
  };
}

export const rowToDetail = (r: Row): DetailRow => ({
  companyCode: String(r.companyCode ?? ''),
  companyName: String(r.companyName ?? ''),
  profitCenter: String(r.profitCenter ?? ''),
  profitCenterName: String(r.profitCenterName ?? ''),
  glAccount: String(r.glAccount ?? ''),
  glDescription: String(r.glDescription ?? ''),
  node: String(r.node ?? ''),
  values: PERIOD_FIELDS.map((f) => Number(r[f] ?? 0)),
});

/**
 * Payload versions: a PlanPayload row's `part` is version × PAYLOAD_GEN + index. Rows saved before versions are
 * version 0 (part = index), so they read as before.
 */
export const PAYLOAD_GEN = 1000;

/**
 * The newest complete version of a payload's rows, in part order (undefined: none). A version counts once its part 0
 * exists — saves write it last — so a half-written newer version is passed over for the one before it.
 */
export function latestPayload(rows: Row[]): string[] | undefined {
  const byGen = new Map<number, Row[]>();
  for (const r of rows) {
    const g = Math.floor(Number(r.part) / PAYLOAD_GEN);
    const list = byGen.get(g);
    if (list) list.push(r);
    else byGen.set(g, [r]);
  }
  for (const g of [...byGen.keys()].sort((a, b) => b - a)) {
    const list = byGen.get(g)!.sort((a, b) => Number(a.part) - Number(b.part));
    if (Number(list[0].part) === g * PAYLOAD_GEN) return list.map((r) => String(r.payload ?? ''));
  }
  return undefined;
}

/** The server functions for lead-only writes (rayfin/functions/src/function_app.ts). */
type LeadFunction = 'saveRole' | 'deleteRole' | 'saveCycle' | 'deleteCycle' | 'saveAssignment' | 'deleteAssignment';

/**
 * Calls a lead-only write function, retried through a wake-up like the data API (the writes are upserts / deletes
 * by id, so a retry is safe). The function's own message ("Only planning leads can …") is passed on as is.
 */
async function leadWrite(name: LeadFunction, input: { row: Row } | { id: string }): Promise<void> {
  // Dates go as ISO text; the function turns them back into dates.
  const body = 'row' in input ? { row: Object.fromEntries(Object.entries(input.row).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])) } : input;
  const fns = getRayfinClient().functions as unknown as Record<LeadFunction, { invoke(i: unknown): Promise<unknown> }>;
  await withRetry(() => fns[name].invoke(body));
}

/** Mutations per GraphQL request when writing many rows. */
const BATCH = 100;

/** Runs `fn` over `items` with at most `n` in flight. */
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<unknown>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    })
  );
}

const bundleFrom = (plan: PlanRecord, baselines: Row[], assumptions: Row[], audit: Row[]): PlanBundle => ({
  plan,
  leaves: baselines.map((b) => ({ node: String(b.node), label: String(b.label), sort: Number(b.sort) })),
  baseline: new Map(baselines.map((b) => [String(b.node), json<number[]>(b.valuesJson, [])])),
  assumptions: assumptions.map(rowToAssumption).sort((a, b) => a.seq - b.seq || a.createdAt.localeCompare(b.createdAt)),
  audit: audit
    .map((r) => ({ id: String(r.id), action: String(r.action), detail: opt(r.detail as string | null), actor: String(r.actor), at: iso(r.at) }))
    .sort((a, b) => b.at.localeCompare(a.at)),
});

// ---------------------------------------------------------------------------
// Fabric SQL database (Rayfin data service)
// ---------------------------------------------------------------------------

type EntityName =
  | 'Plan'
  | 'PlanBaseline'
  | 'PlanAssumption'
  | 'PlanResult'
  | 'PlanAudit'
  | 'PlanData'
  | 'PlanPayload'
  | 'PlanDetail'
  | 'PlanAssignment'
  | 'PlanContribution'
  | 'PlanRole'
  | 'PlanCycle'
  | 'PlanSignOff'
  | 'ProductMap'
  | 'DriverUpload'
  | 'DriverVolume'
  | 'DriverPrice'
  | 'DriverSet'
  | 'CycleData';

/** Loosely-typed view of the generated entity clients (rows are mapped by hand above). */
interface EntityApi {
  select(fields: string[]): Query;
  findById(id: string): Promise<Row | null>;
  create(input: Row): Promise<Row>;
  update(where: { id: string }, data: Row): Promise<Row>;
  delete(where: { id: string }): Promise<Row>;
}
interface Query {
  where(c: Row): Query;
  orderBy(o: Row): Query;
  first(n: number): Query;
  after(cursor: string): Query;
  executePaginated(): Promise<{ items: Row[]; hasNextPage: boolean; endCursor?: string }>;
}

export class FabricPlanStore implements PlanStore {
  readonly kind = 'fabric' as const;

  /** The generated entity client as is (batch() needs its GraphQL client and value formatting). */
  private rawApi(name: EntityName): EntityApi {
    return (getRayfinClient().data as unknown as Record<EntityName, EntityApi>)[name];
  }

  /**
   * The entity client with every write retried through a database wake-up (reads retry in all()). Ids are made here,
   * so a create retried after its first try did land fails as a duplicate: that counts as done. A retried delete of a
   * row already gone likewise.
   */
  private api(name: EntityName): EntityApi {
    const raw = this.rawApi(name);
    const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
    return {
      select: (fields) => raw.select(fields),
      findById: (id) => withRetry(() => raw.findById(id)),
      create: (input) => withRetry(() => raw.create(input), { onRetryError: (e) => (/duplicate|primary key|unique/i.test(msg(e)) ? { value: input } : undefined) }),
      update: (where, data) => withRetry(() => raw.update(where, data)),
      delete: (where) => withRetry(() => raw.delete(where), { onRetryError: (e) => (/not found|does not exist|no item/i.test(msg(e)) ? { value: where } : undefined) }),
    };
  }

  /**
   * Many creates or deletes in few requests: up to {@link BATCH} mutations per GraphQL document (aliased m0, m1, …),
   * through the entity client's own GraphQL client and value formatting, so each is exactly what create() / delete()
   * would send. Should the service refuse a multi-mutation document, it falls back to one request per row.
   */
  private batched = true;
  private async batch(name: EntityName, ops: ({ create: Row } | { delete: string })[], progress?: (done: number) => void): Promise<void> {
    const client = this.rawApi(name) as unknown as {
      graphqlClient: { mutation(doc: string): Promise<Record<string, unknown>> };
      formatMutationInput(r: Row): string;
      formatValue(v: unknown): string;
    };
    const single = (op: { create: Row } | { delete: string }) => ('create' in op ? this.api(name).create(op.create) : this.api(name).delete({ id: op.delete }));
    const chunks: (typeof ops)[] = [];
    for (let i = 0; i < ops.length; i += BATCH) chunks.push(ops.slice(i, i + BATCH));
    let done = 0;
    const docOf = (ops2: typeof ops) =>
      `mutation {\n${ops2
        .map((op, i) => ('create' in op ? `m${i}: create${name}(item: ${client.formatMutationInput(op.create)}) { id }` : `m${i}: delete${name}(id: ${client.formatValue(op.delete)}) { id }`))
        .join('\n')}\n}`;
    /** The ops of `chunk` not yet applied. Mutations run in order, so part of a failed document may have landed; ids are made here. */
    const remaining = async (chunk: typeof ops) => {
      const ids = chunk.map((op) => ('create' in op ? String(op.create.id) : op.delete));
      const have = new Set((await this.all(name, ['id'], { id: { in: ids } })).map((r) => String(r.id)));
      return chunk.filter((op) => ('create' in op ? !have.has(String(op.create.id)) : have.has(op.delete)));
    };
    await pool(chunks, 3, async (chunk) => {
      if (this.batched) {
        let left = chunk;
        for (let attempt = 0; ; attempt++) {
          try {
            if (left.length) await client.graphqlClient.mutation(docOf(left));
            progress?.((done += chunk.length));
            return;
          } catch (e) {
            const transient = isTransient(e instanceof Error ? e.message : String(e));
            if (left.length < 2 && !transient) throw e;
            left = await remaining(left);
            // A timeout (the database waking up): try the rest as a batch again, a little later. Anything else: the
            // service may refuse multi-mutation documents, so fall back to one request per row from now on.
            if (transient && attempt < 4) {
              await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
              continue;
            }
            if (transient) throw e;
            this.batched = false;
            await pool(left, 6, single);
            progress?.((done += chunk.length));
            return;
          }
        }
      }
      await pool(chunk, 6, single);
      progress?.((done += chunk.length));
    });
  }

  /** Every matching row, page by page (lists can exceed one page). */
  private async all(name: EntityName, fields: string[], where?: Row, orderBy: Row = { id: 'asc' }, pageSize = 1000): Promise<Row[]> {
    const out: Row[] = [];
    let cursor: string | undefined;
    for (;;) {
      let q = this.api(name).select(fields);
      if (where) q = q.where(where);
      q = q.orderBy(orderBy).first(pageSize);
      if (cursor) q = q.after(cursor);
      const page = await withRetry(() => q.executePaginated());
      out.push(...page.items);
      if (!page.hasNextPage || !page.endCursor) return out;
      cursor = page.endCursor;
    }
  }

  async listPlans() {
    return (await this.all('Plan', PLAN_FIELDS, undefined, { updatedAt: 'desc' })).map(rowToPlan);
  }

  async getPlan(id: string) {
    // Not findById: it returns only the id column.
    const [row] = await this.all('Plan', PLAN_FIELDS, { id: { eq: id } });
    if (!row) throw new Error('This plan no longer exists.');
    const by = { plan_id: { eq: id } };
    const [baselines, assumptions, audit] = await Promise.all([
      this.all('PlanBaseline', BASELINE_FIELDS, by),
      this.all('PlanAssumption', ASSUMPTION_FIELDS, by, { seq: 'asc' }),
      this.all('PlanAudit', AUDIT_FIELDS, by, { at: 'desc' }),
    ]);
    const bundle = bundleFrom(rowToPlan(row), baselines, assumptions, audit);
    if (bundle.plan.settings.groupBy) bundle.units = await this.getData<PlanUnits>(id, 'units');
    return bundle;
  }

  /**
   * Writes a payload as a new version, then removes the old one (see {@link latestPayload}): parts 1… first, part 0
   * last (its arrival marks the version complete), then the older versions' rows. A save that fails part-way leaves
   * the previous version in place and readable.
   */
  private async writePayload(where: Row, base: Row, value: unknown) {
    const parts = await pack(value);
    if (parts.length >= PAYLOAD_GEN) throw new Error(`Payload ${String(base.name)} is too large (${parts.length} parts).`);
    const old = await this.all('PlanPayload', ['id', 'part'], where);
    const gen = old.reduce((m, r) => Math.max(m, Math.floor(Number(r.part) / PAYLOAD_GEN)), -1) + 1;
    const row = (i: number) => ({ id: newId(), ...base, part: gen * PAYLOAD_GEN + i, payload: parts[i] });
    await this.batch('PlanPayload', parts.slice(1).map((_, i) => ({ create: row(i + 1) })));
    await this.api('PlanPayload').create(row(0));
    if (old.length) await this.batch('PlanPayload', old.map((r) => ({ delete: String(r.id) })));
  }

  async saveData(planId: string, name: string, value: unknown) {
    await this.writePayload({ plan_id: { eq: planId }, name: { eq: name } }, { plan_id: planId, name }, value);
  }

  /**
   * Cycle / app-wide payloads live in PlanData with no plan (plan_id is optional), keyed `c:<owner id>:<name>`.
   * The dedicated CycleData table exists in the database, but the deployed GraphQL API never exposed it
   * ("The field `cycleData` does not exist on the type `Query`"), so nothing could be saved there.
   */
  private cycleKey(ownerId: string, name: string) {
    const key = `c:${ownerId}:${name}`;
    if (key.length > 60) throw new Error(`Cycle data name too long: ${name}`);
    return key;
  }

  async saveCycleData(ownerId: string, name: string, value: unknown) {
    const key = this.cycleKey(ownerId, name);
    await this.writePayload({ name: { eq: key } }, { name: key }, value);
  }

  async getCycleData<T>(ownerId: string, name: string) {
    const parts = latestPayload(await this.all('PlanPayload', ['part', 'payload'], { name: { eq: this.cycleKey(ownerId, name) } }));
    return parts ? unpack<T>(parts) : undefined;
  }

  async saveDetail(planId: string, rows: DetailRow[], progress?: (msg: string) => void) {
    const old = await this.all('PlanDetail', ['id'], { plan_id: { eq: planId } }, { id: 'asc' }, 10000);
    if (old.length) await this.batch('PlanDetail', old.map((r) => ({ delete: String(r.id) })), (n) => progress?.(`Replacing the profit center / GL detail: removed ${n.toLocaleString()} of ${old.length.toLocaleString()} old rows…`));
    await this.batch('PlanDetail', rows.map((d) => ({ create: detailToRow(planId, d) })), (n) => progress?.(`Writing the profit center / GL detail: ${n.toLocaleString()} of ${rows.length.toLocaleString()} rows…`));
  }

  async replaceDetail(planId: string, rows: DetailRow[], nodePrefix: string, progress?: (msg: string) => void) {
    const old = await this.all('PlanDetail', ['id'], { plan_id: { eq: planId }, node: { startsWith: nodePrefix } }, { id: 'asc' }, 10000);
    if (old.length) await this.batch('PlanDetail', old.map((r) => ({ delete: String(r.id) })), (n) => progress?.(`Replacing the profit center / GL detail: removed ${n.toLocaleString()} of ${old.length.toLocaleString()} old rows…`));
    await this.batch('PlanDetail', rows.map((d) => ({ create: detailToRow(planId, d) })), (n) => progress?.(`Writing the profit center / GL detail: ${n.toLocaleString()} of ${rows.length.toLocaleString()} rows…`));
  }

  private where(w: { planId?: string; user?: string }, userField: string): Row {
    return { ...(w.planId ? { plan_id: { eq: w.planId } } : {}), ...(w.user ? { [userField]: { eq: w.user.toLowerCase() } } : {}) };
  }

  async listAssignments(w: { planId?: string; user?: string }) {
    return (await this.all('PlanAssignment', ASSIGNMENT_FIELDS, this.where(w, 'userEmail'))).map(rowToAssignment);
  }

  // Roles, cycles and assignments are written by server functions that check the caller is allowed (a lead, or for
  // assignments a master owner): the data rules make these tables read-only to the browser (rayfin/functions).
  async saveAssignment(a: Assignment) {
    await leadWrite('saveAssignment', { row: assignmentToRow(a) });
  }

  async deleteAssignment(id: string) {
    await leadWrite('deleteAssignment', { id });
  }

  async listContributions(w: { planId?: string; user?: string }) {
    return (await this.all('PlanContribution', CONTRIBUTION_FIELDS, this.where(w, 'submittedBy'), { submittedAt: 'desc' })).map(rowToContribution);
  }

  async saveContribution(c: Contribution) {
    const [have] = await this.all('PlanContribution', ['id'], { id: { eq: c.id } });
    const { id, plan_id, ...rest } = contributionToRow(c);
    if (have) await this.api('PlanContribution').update({ id: String(id) }, rest);
    else await this.api('PlanContribution').create({ id, plan_id, ...rest });
  }

  /** Creates the row, or updates every other column when its id exists. */
  private async upsert(name: EntityName, row: Row) {
    const [have] = await this.all(name, ['id'], { id: { eq: row.id } });
    const { id, ...rest } = row;
    if (have) await this.api(name).update({ id: String(id) }, rest);
    else await this.api(name).create(row);
  }

  async listRoles() {
    try {
      return (await this.all('PlanRole', ROLE_FIELDS)).map(rowToRole);
    } catch (e) {
      // A backend without the newer `scope` column (not yet redeployed): every lead leads everything.
      if (!/scope/i.test(e instanceof Error ? e.message : String(e))) throw e;
      return (await this.all('PlanRole', ROLE_FIELDS.filter((f) => f !== 'scope'))).map(rowToRole);
    }
  }
  async saveRole(r: PlanRoleRec) {
    await leadWrite('saveRole', { row: roleToRow(r) });
  }
  async deleteRole(id: string) {
    await leadWrite('deleteRole', { id });
  }

  async listSignOffs(planId: string) {
    return (await this.all('PlanSignOff', SIGNOFF_FIELDS, { plan_id: { eq: planId } }, { at: 'asc' })).map(rowToSignOff);
  }
  async addSignOff(r: SignOffRec) {
    await this.api('PlanSignOff').create(signOffToRow(r));
  }

  async listCycles() {
    try {
      return (await this.all('PlanCycle', CYCLE_FIELDS, undefined, { updatedAt: 'desc' })).map(rowToCycle);
    } catch (e) {
      // A backend without the newer `scope` column: every cycle covers the whole business.
      if (!/scope/i.test(e instanceof Error ? e.message : String(e))) throw e;
      return (await this.all('PlanCycle', CYCLE_FIELDS.filter((f) => f !== 'scope'), undefined, { updatedAt: 'desc' })).map(rowToCycle);
    }
  }
  async saveCycle(c: PlanCycleRec) {
    await leadWrite('saveCycle', { row: cycleToRow(c) });
  }
  async deleteCycle(id: string) {
    await leadWrite('deleteCycle', { id });
  }

  async listProducts() {
    return (await this.all('ProductMap', PRODUCT_FIELDS, undefined, { productCode: 'asc' })).map(rowToProduct);
  }
  async saveProducts(list: ProductDef[]) {
    await pool(list, 6, (p) => this.upsert('ProductMap', productToRow(p)));
  }
  async deleteProduct(id: string) {
    await this.api('ProductMap').delete({ id });
  }

  async listUploads() {
    return (await this.all('DriverUpload', UPLOAD_FIELDS, undefined, { uploadedAt: 'desc' })).map(rowToUpload);
  }
  async saveUpload(u: DriverUploadRec, rows: VolumeRow[] | PriceRow[], progress?: (msg: string) => void) {
    const earlier = (await this.listUploads()).filter(
      (x) => x.kind === u.kind && x.fiscalYear === u.fiscalYear && x.versionName.toLowerCase() === u.versionName.toLowerCase() && x.status === 'current'
    );
    await this.api('DriverUpload').create(uploadToRow(u));
    const name: EntityName = u.kind === 'volume' ? 'DriverVolume' : 'DriverPrice';
    const toRow = (r: VolumeRow | PriceRow) => (u.kind === 'volume' ? volumeToRow(u.id, r as VolumeRow) : priceToRow(u.id, r as PriceRow));
    await this.batch(
      name,
      rows.map((r) => ({ create: toRow(r) })),
      (n) => progress?.(`Saving rows: ${n.toLocaleString()} of ${rows.length.toLocaleString()}…`)
    );
    for (const e of earlier) await this.api('DriverUpload').update({ id: e.id }, { status: 'replaced' });
  }
  async getVolumeRows(uploadId: string) {
    return (await this.all('DriverVolume', VOLUME_FIELDS, { upload_id: { eq: uploadId } }, { id: 'asc' }, 5000)).map(rowToVolume);
  }
  async getPriceRows(uploadId: string) {
    return (await this.all('DriverPrice', PRICE_FIELDS, { upload_id: { eq: uploadId } }, { id: 'asc' }, 5000)).map(rowToPrice);
  }
  async deleteUpload(id: string) {
    for (const name of ['DriverVolume', 'DriverPrice'] as EntityName[]) {
      const rows = await this.all(name, ['id'], { upload_id: { eq: id } }, { id: 'asc' }, 5000);
      await this.batch(
        name,
        rows.map((r) => ({ delete: String(r.id) }))
      );
    }
    await this.api('DriverUpload').delete({ id });
  }

  async listDriverSets() {
    return (await this.all('DriverSet', SET_FIELDS, undefined, { publishedAt: 'desc' })).map(rowToSet);
  }
  async saveDriverSet(s: DriverSetRec) {
    await this.upsert('DriverSet', setToRow(s));
  }

  async getDetail(planId: string) {
    return (await this.all('PlanDetail', DETAIL_FIELDS, { plan_id: { eq: planId } }, { id: 'asc' }, 10000)).map(rowToDetail);
  }

  async getData<T>(planId: string, name: string) {
    const parts = latestPayload(await this.all('PlanPayload', ['part', 'payload'], { plan_id: { eq: planId }, name: { eq: name } }));
    return parts ? unpack<T>(parts) : undefined;
  }

  async createPlan(plan: PlanRecord, leaves: LeafDef[], baseline: Map<string, Series>, assumptions: Assumption[]) {
    await this.api('Plan').create(planToRow(plan));
    await pool(leaves, 6, (l) =>
      this.api('PlanBaseline').create({ id: newId(), plan_id: plan.id, node: l.node, label: l.label.slice(0, 200), sort: Math.round(l.sort), valuesJson: JSON.stringify(baseline.get(l.node) ?? []) })
    );
    await this.addAssumptions(plan.id, assumptions);
  }

  async updatePlan(id: string, patch: Partial<PlanRecord>) {
    await this.api('Plan').update({ id }, patchToRow(patch));
  }

  async replaceBaseline(planId: string, leaves: LeafDef[], baseline: Map<string, Series>) {
    const old = await this.all('PlanBaseline', ['id'], { plan_id: { eq: planId } }, { id: 'asc' }, 10000);
    if (old.length) await this.batch('PlanBaseline', old.map((r) => ({ delete: String(r.id) })));
    await this.batch(
      'PlanBaseline',
      leaves.map((l) => ({ create: { id: newId(), plan_id: planId, node: l.node, label: l.label.slice(0, 200), sort: Math.round(l.sort), valuesJson: JSON.stringify(baseline.get(l.node) ?? []) } }))
    );
  }

  async addAssumptions(planId: string, list: Assumption[]) {
    await pool(list, 6, (a) => this.api('PlanAssumption').create(assumptionToRow(planId, a)));
  }

  async removeAssumptions(ids: string[], by: string, at: string) {
    await pool(ids, 6, (id) => this.api('PlanAssumption').update({ id }, { removedAt: new Date(at), removedBy: by }));
  }

  async saveResults(planId: string, rows: ResultRow[]) {
    const existing = await this.all('PlanResult', ['id', 'node'], { plan_id: { eq: planId } });
    const idOf = new Map(existing.map((r) => [String(r.node), String(r.id)]));
    const keep = new Set(rows.map((r) => r.node));
    await pool(rows, 6, (r) => {
      const data = { node: r.node, label: r.label.slice(0, 200), valuesJson: JSON.stringify(r.values.map((v) => Math.round(v * 1e6) / 1e6)) };
      const id = idOf.get(r.node);
      return id ? this.api('PlanResult').update({ id }, data) : this.api('PlanResult').create({ id: newId(), plan_id: planId, ...data });
    });
    await pool(existing.filter((r) => !keep.has(String(r.node))), 6, (r) => this.api('PlanResult').delete({ id: String(r.id) }));
  }

  async getResults(planId: string) {
    const rows = await this.all('PlanResult', RESULT_FIELDS, { plan_id: { eq: planId } });
    return new Map(rows.map((r) => [String(r.node), json<number[]>(r.valuesJson, [])]));
  }

  async getProgress(planIds: string[], o: { nodes: string[]; data: string[] }): Promise<ProgressBundle> {
    // Four queries per 50 masters (an `in` filter each), all at once.
    const chunks: string[][] = [];
    for (let i = 0; i < planIds.length; i += 50) chunks.push(planIds.slice(i, i + 50));
    const per = await Promise.all(
      chunks.map((ids) => {
        const by = { plan_id: { in: ids } };
        return Promise.all([
          this.all('PlanAssignment', ASSIGNMENT_FIELDS, by),
          this.all('PlanContribution', CONTRIBUTION_FIELDS, by, { submittedAt: 'desc' }),
          o.nodes.length ? this.all('PlanResult', RESULT_FIELDS, { ...by, node: { in: o.nodes } }) : Promise.resolve([] as Row[]),
          o.data.length ? this.all('PlanPayload', ['plan_id', 'name', 'part', 'payload'], { ...by, name: { in: o.data } }) : Promise.resolve([] as Row[]), // ordered by id (unique) so pages never skip or repeat; parts are sorted per payload below
        ]);
      })
    );
    const results = new Map<string, Map<string, Series>>();
    const parts = new Map<string, Row[]>();
    for (const [, , res, pay] of per) {
      for (const r of res) {
        const m = results.get(String(r.plan_id)) ?? new Map<string, Series>();
        m.set(String(r.node), json<number[]>(r.valuesJson, []));
        results.set(String(r.plan_id), m);
      }
      for (const r of pay) {
        const k = `${String(r.plan_id)}\u0001${String(r.name)}`;
        const list = parts.get(k);
        if (list) list.push(r);
        else parts.set(k, [r]);
      }
    }
    const data = new Map<string, Map<string, unknown>>();
    await Promise.all(
      [...parts].map(async ([k, rows]) => {
        const [planId, name] = k.split('\u0001');
        const latest = latestPayload(rows);
        if (!latest) return;
        const v = await unpack<unknown>(latest);
        const m = data.get(planId) ?? new Map<string, unknown>();
        m.set(name, v);
        data.set(planId, m);
      })
    );
    return {
      assignments: per.flatMap(([a]) => a.map(rowToAssignment)),
      contributions: per.flatMap(([, c]) => c.map(rowToContribution)),
      results,
      data,
    };
  }

  async addAudit(planId: string, e: Omit<AuditEntry, 'id'>) {
    await this.api('PlanAudit').create({ id: newId(), plan_id: planId, action: e.action, detail: e.detail?.slice(0, 1000) ?? null, actor: e.actor, at: new Date(e.at) });
  }

  async deletePlan(id: string) {
    const by = { plan_id: { eq: id } };
    for (const name of ['PlanDetail', 'PlanContribution', 'PlanAssignment', 'PlanSignOff', 'PlanResult', 'PlanAssumption', 'PlanBaseline', 'PlanAudit', 'PlanPayload'] as EntityName[]) {
      const rows = await this.all(name, ['id'], by, { id: 'asc' }, 10000);
      await this.batch(name, rows.map((r) => ({ delete: String(r.id) })));
    }
    await this.api('Plan').delete({ id });
  }
}

// ---------------------------------------------------------------------------
// Local preview (dev server only): this browser's storage
// ---------------------------------------------------------------------------

interface LocalDb {
  assignments?: Row[];
  contributions?: Row[];
  roles?: Row[];
  cycles?: Row[];
  signoffs?: Row[];
  products?: Row[];
  uploads?: Row[];
  volumes?: Row[];
  prices?: Row[];
  sets?: Row[];
  plans: Row[];
  baselines: Row[];
  assumptions: Row[];
  results: Row[];
  audit: Row[];
  data?: Row[];
}

const LOCAL_KEY = 'ecc-insights.planning.v1';

export class LocalPlanStore implements PlanStore {
  readonly kind = 'local' as const;

  private read(): LocalDb {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (raw) return JSON.parse(raw) as LocalDb;
    } catch {
      /* fall through to an empty store */
    }
    return { plans: [], baselines: [], assumptions: [], results: [], audit: [] };
  }

  private write(db: LocalDb) {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(db));
  }

  /** Dates round-trip as ISO strings, as they do from the data API. */
  private plain(r: Row): Row {
    return JSON.parse(JSON.stringify(r)) as Row;
  }

  async listPlans() {
    return this.read().plans.map(rowToPlan).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getPlan(id: string) {
    const db = this.read();
    const row = db.plans.find((p) => p.id === id);
    if (!row) throw new Error('This plan no longer exists.');
    const mine = (rs: Row[]) => rs.filter((r) => r.plan_id === id);
    const bundle = bundleFrom(rowToPlan(row), mine(db.baselines), mine(db.assumptions), mine(db.audit));
    if (bundle.plan.settings.groupBy) bundle.units = await this.getData<PlanUnits>(id, 'units');
    return bundle;
  }

  async saveData(planId: string, name: string, value: unknown) {
    const parts = await pack(value);
    const db = this.read();
    db.data = [...(db.data ?? []).filter((r) => !(r.plan_id === planId && r.name === name)), ...parts.map((payload, part) => ({ id: newId(), plan_id: planId, name, part, payload }))];
    this.write(db);
  }

  // In this browser there's no Plan relation to satisfy: kept with the plans' payloads.
  async saveCycleData(ownerId: string, name: string, value: unknown) {
    await this.saveData(ownerId, name, value);
  }

  async getCycleData<T>(ownerId: string, name: string) {
    return this.getData<T>(ownerId, name);
  }

  // Kept compressed with the plan's other large payloads (a company's detail is thousands of rows).
  async saveDetail(planId: string, rows: DetailRow[]) {
    await this.saveData(planId, 'detail', rows);
  }

  async getDetail(planId: string) {
    return (await this.getData<DetailRow[]>(planId, 'detail')) ?? [];
  }

  async replaceDetail(planId: string, rows: DetailRow[], nodePrefix: string) {
    const keep = (await this.getDetail(planId)).filter((r) => !r.node.startsWith(nodePrefix));
    await this.saveDetail(planId, [...keep, ...rows]);
  }

  async listAssignments(w: { planId?: string; user?: string }) {
    return (this.read().assignments ?? [])
      .map(rowToAssignment)
      .filter((a) => (!w.planId || a.planId === w.planId) && (!w.user || a.userEmail === w.user.toLowerCase()));
  }

  async saveAssignment(a: Assignment) {
    const db = this.read();
    db.assignments = [...(db.assignments ?? []).filter((r) => r.id !== a.id), this.plain(assignmentToRow(a))];
    this.write(db);
  }

  async deleteAssignment(id: string) {
    const db = this.read();
    db.assignments = (db.assignments ?? []).filter((r) => r.id !== id);
    this.write(db);
  }

  async listContributions(w: { planId?: string; user?: string }) {
    return (this.read().contributions ?? [])
      .map(rowToContribution)
      .filter((c) => (!w.planId || c.planId === w.planId) && (!w.user || c.submittedBy.toLowerCase() === w.user.toLowerCase()))
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  async saveContribution(c: Contribution) {
    const db = this.read();
    db.contributions = [...(db.contributions ?? []).filter((r) => r.id !== c.id), this.plain(contributionToRow(c))];
    this.write(db);
  }

  /** Replaces (by id) or adds rows of one of the local lists. */
  private put(list: 'roles' | 'cycles' | 'products' | 'sets', rows: Row[]) {
    const db = this.read();
    const ids = new Set(rows.map((r) => r.id));
    db[list] = [...(db[list] ?? []).filter((r) => !ids.has(r.id)), ...rows.map((r) => this.plain(r))];
    this.write(db);
  }
  private drop(list: 'roles' | 'cycles' | 'products' | 'sets', id: string) {
    const db = this.read();
    db[list] = (db[list] ?? []).filter((r) => r.id !== id);
    this.write(db);
  }

  async listRoles() {
    return (this.read().roles ?? []).map(rowToRole);
  }
  async saveRole(r: PlanRoleRec) {
    this.put('roles', [roleToRow(r)]);
  }
  async deleteRole(id: string) {
    this.drop('roles', id);
  }

  async listSignOffs(planId: string) {
    return (this.read().signoffs ?? [])
      .filter((r) => r.plan_id === planId)
      .map(rowToSignOff)
      .sort((a, b) => a.at.localeCompare(b.at));
  }
  async addSignOff(r: SignOffRec) {
    const db = this.read();
    db.signoffs = [...(db.signoffs ?? []), this.plain(signOffToRow(r))];
    this.write(db);
  }

  async listCycles() {
    return (this.read().cycles ?? []).map(rowToCycle).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async saveCycle(c: PlanCycleRec) {
    this.put('cycles', [cycleToRow(c)]);
  }
  async deleteCycle(id: string) {
    this.drop('cycles', id);
  }

  async listProducts() {
    return (this.read().products ?? []).map(rowToProduct).sort((a, b) => a.productCode.localeCompare(b.productCode));
  }
  async saveProducts(list: ProductDef[]) {
    this.put('products', list.map(productToRow));
  }
  async deleteProduct(id: string) {
    this.drop('products', id);
  }

  async listUploads() {
    return (this.read().uploads ?? []).map(rowToUpload).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }
  async saveUpload(u: DriverUploadRec, rows: VolumeRow[] | PriceRow[]) {
    const db = this.read();
    for (const x of db.uploads ?? [])
      if (x.kind === u.kind && Number(x.fiscalYear) === u.fiscalYear && String(x.versionName).toLowerCase() === u.versionName.toLowerCase()) x.status = 'replaced';
    db.uploads = [...(db.uploads ?? []), this.plain(uploadToRow(u))];
    if (u.kind === 'volume') db.volumes = [...(db.volumes ?? []), ...(rows as VolumeRow[]).map((r) => volumeToRow(u.id, r))];
    else db.prices = [...(db.prices ?? []), ...(rows as PriceRow[]).map((r) => priceToRow(u.id, r))];
    this.write(db);
  }
  async getVolumeRows(uploadId: string) {
    return (this.read().volumes ?? []).filter((r) => r.upload_id === uploadId).map(rowToVolume);
  }
  async getPriceRows(uploadId: string) {
    return (this.read().prices ?? []).filter((r) => r.upload_id === uploadId).map(rowToPrice);
  }
  async deleteUpload(id: string) {
    const db = this.read();
    db.uploads = (db.uploads ?? []).filter((r) => r.id !== id);
    db.volumes = (db.volumes ?? []).filter((r) => r.upload_id !== id);
    db.prices = (db.prices ?? []).filter((r) => r.upload_id !== id);
    this.write(db);
  }

  async listDriverSets() {
    return (this.read().sets ?? []).map(rowToSet).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  }
  async saveDriverSet(s: DriverSetRec) {
    this.put('sets', [setToRow(s)]);
  }

  async getData<T>(planId: string, name: string) {
    const rows = (this.read().data ?? []).filter((r) => r.plan_id === planId && r.name === name).sort((a, b) => Number(a.part) - Number(b.part));
    return rows.length ? unpack<T>(rows.map((r) => String(r.payload))) : undefined;
  }

  async createPlan(plan: PlanRecord, leaves: LeafDef[], baseline: Map<string, Series>, assumptions: Assumption[]) {
    const db = this.read();
    db.plans.push(this.plain(planToRow(plan)));
    for (const l of leaves) db.baselines.push({ id: newId(), plan_id: plan.id, node: l.node, label: l.label, sort: l.sort, valuesJson: JSON.stringify(baseline.get(l.node) ?? []) });
    for (const a of assumptions) db.assumptions.push(this.plain(assumptionToRow(plan.id, a)));
    this.write(db);
  }

  async replaceBaseline(planId: string, leaves: LeafDef[], baseline: Map<string, Series>) {
    const db = this.read();
    db.baselines = db.baselines.filter((b) => b.plan_id !== planId);
    for (const l of leaves) db.baselines.push({ id: newId(), plan_id: planId, node: l.node, label: l.label, sort: l.sort, valuesJson: JSON.stringify(baseline.get(l.node) ?? []) });
    this.write(db);
  }

  async updatePlan(id: string, patch: Partial<PlanRecord>) {
    const db = this.read();
    const i = db.plans.findIndex((p) => p.id === id);
    if (i < 0) throw new Error('This plan no longer exists.');
    db.plans[i] = this.plain(planToRow({ ...rowToPlan(db.plans[i]), ...patch }));
    this.write(db);
  }

  async addAssumptions(planId: string, list: Assumption[]) {
    const db = this.read();
    for (const a of list) db.assumptions.push(this.plain(assumptionToRow(planId, a)));
    this.write(db);
  }

  async removeAssumptions(ids: string[], by: string, at: string) {
    const db = this.read();
    for (const r of db.assumptions) if (ids.includes(String(r.id))) Object.assign(r, { removedAt: at, removedBy: by });
    this.write(db);
  }

  async saveResults(planId: string, rows: ResultRow[]) {
    const db = this.read();
    db.results = db.results.filter((r) => r.plan_id !== planId);
    for (const r of rows) db.results.push({ id: newId(), plan_id: planId, node: r.node, label: r.label, valuesJson: JSON.stringify(r.values) });
    this.write(db);
  }

  async getResults(planId: string) {
    return new Map(this.read().results.filter((r) => r.plan_id === planId).map((r) => [String(r.node), json<number[]>(r.valuesJson, [])]));
  }

  async getProgress(planIds: string[], o: { nodes: string[]; data: string[] }): Promise<ProgressBundle> {
    const ids = new Set(planIds);
    const results = new Map<string, Map<string, Series>>();
    const data = new Map<string, Map<string, unknown>>();
    for (const id of planIds) {
      const r = await this.getResults(id);
      results.set(id, new Map([...r].filter(([n]) => o.nodes.includes(n))));
      const d = new Map<string, unknown>();
      for (const name of o.data) {
        const v = await this.getData<unknown>(id, name);
        if (v !== undefined) d.set(name, v);
      }
      data.set(id, d);
    }
    return {
      assignments: (await this.listAssignments({})).filter((a) => ids.has(a.planId)),
      contributions: (await this.listContributions({})).filter((c) => ids.has(c.planId)),
      results,
      data,
    };
  }

  async addAudit(planId: string, e: Omit<AuditEntry, 'id'>) {
    const db = this.read();
    db.audit.push({ id: newId(), plan_id: planId, ...e });
    this.write(db);
  }

  async deletePlan(id: string) {
    const db = this.read();
    const keep = (rs: Row[]) => rs.filter((r) => r.plan_id !== id);
    this.write({
      ...db,
      plans: db.plans.filter((p) => p.id !== id),
      baselines: keep(db.baselines),
      assumptions: keep(db.assumptions),
      results: keep(db.results),
      audit: keep(db.audit),
      data: keep(db.data ?? []),
      assignments: keep(db.assignments ?? []),
      contributions: keep(db.contributions ?? []),
      signoffs: keep(db.signoffs ?? []),
    });
  }
}

let store: PlanStore | null = null;

/** The app's plan store: the Fabric SQL database when deployed, this browser on the dev server. */
export function getPlanStore(): PlanStore {
  if (!store) store = import.meta.env.DEV ? new LocalPlanStore() : new FabricPlanStore();
  return store;
}
