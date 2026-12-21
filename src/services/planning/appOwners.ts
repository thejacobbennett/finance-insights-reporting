/**
 * The app's owners: the Central BI team, members of the Entra group owner@example.com. They are always planning
 * leads of everything, can't be removed as leads, and are the only ones who can name the first lead. While there are
 * no leads, everyone else is a profit center owner (no lead view, no way to make themselves one).
 *
 * Membership comes from the People model (Gold entra.groups and entra.group_membership), so it follows the group.
 * FALLBACK_OWNERS are used only while that can't be read, so the app is never left without an owner.
 */
export const APP_OWNER_GROUP = 'owner@example.com';

/** Used only when the People model can't be read. */
export const FALLBACK_OWNERS: readonly string[] = ['owner@example.com'];

/**
 * Read-only viewers: members of this Entra group (once it exists) see Home and Roll-ups, and change nothing. Someone
 * who is also a lead, a master owner or assigned profit centers gets that role instead.
 */
export const VIEWER_GROUP = 'DA-FabricApp-BudgetBuilder-Viewers';
/** The Leads and Owners Entra groups (app and model access; named in access requests). */
export const LEAD_GROUP = 'DA-FabricApp-BudgetBuilder-Leads';
export const OWNER_GROUP = 'DA-FabricApp-BudgetBuilder-Owners';

/**
 * A group's current members' sign-in names (lower case), from the People model, by the group's email or display name
 * (security groups often have no email). No rows if the group isn't in the directory data yet.
 */
export const groupMembersQuery = (group: string) => `EVALUATE
VAR g = CALCULATETABLE(VALUES(Groups[Id]), FILTER(ALL(Groups[Mail], Groups[DisplayName]), Groups[Mail] = "${group}" || Groups[DisplayName] = "${group}"))
VAR ids = CALCULATETABLE(VALUES(GroupMembership[UserId]), TREATAS(g, GroupMembership[GroupId]), GroupMembership[IsRemoved] <> TRUE())
RETURN SELECTCOLUMNS(CALCULATETABLE(People, TREATAS(ids, People[Id])), "upn", LOWER(People[UserPrincipalName]))`;

export const appOwnersQuery = () => groupMembersQuery(APP_OWNER_GROUP);

/** The members' sign-in names from a groupMembersQuery's rows. */
export const membersOf = (rows: Record<string, unknown>[] | undefined) => new Set((rows ?? []).map((r) => String(r.upn ?? '').trim().toLowerCase()).filter(Boolean));

/** The owners from the query's rows; the fallback list when there are none (not loaded, or failed). */
export function ownersOf(rows: Record<string, unknown>[] | undefined): Set<string> {
  const found = (rows ?? []).map((r) => String(r.upn ?? '').trim().toLowerCase()).filter(Boolean);
  return new Set(found.length ? found : FALLBACK_OWNERS);
}

export const isAppOwner = (upn: string | undefined, owners: Set<string>) => !!upn && owners.has(upn.trim().toLowerCase());
