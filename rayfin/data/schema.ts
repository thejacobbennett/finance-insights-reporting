import type { Plan } from './Plan.js';
import type { PlanAssumption } from './PlanAssumption.js';
import type { PlanAudit } from './PlanAudit.js';
import type { PlanBaseline } from './PlanBaseline.js';
import type { PlanData } from './PlanData.js';
import type { PlanAssignment } from './PlanAssignment.js';
import type { PlanContribution } from './PlanContribution.js';
import type { PlanDetail } from './PlanDetail.js';
import type { PlanResult } from './PlanResult.js';
import type { PlanRole } from './PlanRole.js';
import type { PlanCycle } from './PlanCycle.js';
import type { PlanSignOff } from './PlanSignOff.js';
import type { ProductMap } from './ProductMap.js';
import type { DriverUpload } from './DriverUpload.js';
import type { DriverVolume } from './DriverVolume.js';
import type { DriverPrice } from './DriverPrice.js';
import type { DriverSet } from './DriverSet.js';
import type { CycleData } from './CycleData.js';
import type { PlanPayload } from './PlanPayload.js';

/**
 * Planning data layer (a Fabric SQL database through the Rayfin data
 * service). Actuals stay in the semantic model and are never written.
 */
export type AppSchema = {
  Plan: Plan;
  PlanBaseline: PlanBaseline;
  PlanAssumption: PlanAssumption;
  PlanResult: PlanResult;
  PlanAudit: PlanAudit;
  PlanData: PlanData;
  PlanDetail: PlanDetail;
  PlanAssignment: PlanAssignment;
  PlanContribution: PlanContribution;
  PlanRole: PlanRole;
  PlanCycle: PlanCycle;
  PlanSignOff: PlanSignOff;
  ProductMap: ProductMap;
  DriverUpload: DriverUpload;
  DriverVolume: DriverVolume;
  DriverPrice: DriverPrice;
  DriverSet: DriverSet;
  CycleData: CycleData;
  PlanPayload: PlanPayload;
};

/** Older name of {@link AppSchema}, still used by the auth services. */
export type BlankAppSchema = AppSchema;

export const schema = [];
