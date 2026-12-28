/**
 * Runtime database-role guard.
 *
 * Both the authenticated session role and effective role are roots. Membership
 * edges are traversed regardless of INHERIT so a role that can be reached with
 * SET ROLE is not treated as safe merely because privileges are not inherited.
 */
export interface RuntimeRoleQuery {
  query<Row = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[]
  ): Promise<{ readonly rows: readonly Row[] }>;
}

export async function assertSafeRuntimeRole(db: RuntimeRoleQuery): Promise<void> {
  const result = await db.query<{ unsafe: boolean; unsafe_roles: string[] | null }>(`
    WITH RECURSIVE reachable_roles(oid) AS (
      SELECT r.oid
        FROM pg_catalog.pg_roles r
       WHERE r.rolname IN (session_user, current_user)
      UNION
      SELECT membership.roleid
        FROM reachable_roles reachable
        JOIN pg_catalog.pg_auth_members membership
          ON membership.member = reachable.oid
    )
    SELECT
      COALESCE(bool_or(
        role.rolsuper
        OR role.rolbypassrls
        OR role.rolname IN ('neon_superuser', 'mizan_owner')
      ), false) AS unsafe,
      array_agg(role.rolname ORDER BY role.rolname) FILTER (
        WHERE role.rolsuper
           OR role.rolbypassrls
           OR role.rolname IN ('neon_superuser', 'mizan_owner')
      ) AS unsafe_roles
    FROM reachable_roles reachable
    JOIN pg_catalog.pg_roles role ON role.oid = reachable.oid
  `);
  if (result.rows[0]?.unsafe === true) {
    throw new Error("UNSAFE_DATABASE_ROLE");
  }
}
