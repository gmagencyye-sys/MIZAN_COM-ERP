def edit(p, old, new, n=1):
    s=open(p).read(); assert s.count(old)==n,(old,s.count(old)); open(p,'w').write(s.replace(old,new))
m='src/db/migrations/0042_e4_m47_m49_durable_purge_and_site_locks.sql'
edit(m,"OR (OLD.status IN ('archived', 'purge_pending') AND NEW.status = 'purged')",
       "OR (OLD.status = 'purge_pending' AND OLD.purge_stage = 'deleting' AND NEW.status = 'purged')")
edit(m,"""CREATE FUNCTION public.fn_m47_lock_site_tree_statement()""","""-- Site trees never cross entities, so entity writers only share the global lock;
-- context-less maintenance takes it exclusively.
-- Lock order: w0a_quota -> m47_site_tree:global -> m47_site_tree:<entity> -> rows.
CREATE FUNCTION public.fn_m47_lock_site_tree()
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_ae UUID := public.fn_current_ae_id();
BEGIN
  IF v_ae IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('m47_site_tree:global', 0));
  ELSE
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('m47_site_tree:global', 0));
    PERFORM pg_advisory_xact_lock(hashtextextended('m47_site_tree:' || v_ae::text, 0));
  END IF;
END;
$$;

CREATE FUNCTION public.fn_m47_lock_site_tree_statement()""")
edit(m,"""  PERFORM pg_advisory_xact_lock(hashtextextended('m47_site_tree:global', 0));
  RETURN NULL;""","""  PERFORM public.fn_m47_lock_site_tree();
  RETURN NULL;""")
edit(m,"""CREATE POLICY p_m47_site_guard_owner ON public.sites
  FOR ALL TO mizan_owner
  USING (accounting_entity_id = public.fn_current_ae_id() OR public.fn_current_ae_id() IS NULL)
  WITH CHECK (accounting_entity_id = public.fn_current_ae_id() OR public.fn_current_ae_id() IS NULL);
""","""-- Guard triggers only read and row-lock sites (FOR SHARE needs an UPDATE policy);
-- mizan_owner can never write a site row through these policies.
CREATE POLICY p_m47_site_guard_owner_select ON public.sites
  FOR SELECT TO mizan_owner
  USING (accounting_entity_id = public.fn_current_ae_id() OR public.fn_current_ae_id() IS NULL);
CREATE POLICY p_m47_site_guard_owner_lock ON public.sites
  FOR UPDATE TO mizan_owner
  USING (accounting_entity_id = public.fn_current_ae_id() OR public.fn_current_ae_id() IS NULL)
  WITH CHECK (FALSE);
""")
edit(m,"""-- -----------------------------------------------------------------------------
-- M47: Statement-level""","""-- Retire the 0040 reclaim channel: it bypassed the durable purge lifecycle and lease token.
DO $m49_legacy_reclaim_acl$
DECLARE
  v_migration_role name := current_user;
BEGIN
  EXECUTE 'SET LOCAL ROLE mizan_owner';
  EXECUTE 'REVOKE ALL ON FUNCTION public.fn_m49_reclaim_attachment(UUID) FROM mizan_app';
  EXECUTE format('SET LOCAL ROLE %I', v_migration_role);
END
$m49_legacy_reclaim_acl$;

-- -----------------------------------------------------------------------------
-- M47: Statement-level""")
r='src/db/pg-m47-m49-repository.ts'
edit(r,'await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["m47_site_tree:global"]);',
       'await tx.query("SELECT public.fn_m47_lock_site_tree()");',3)
s=open(r).read().replace("m47_site_tree:global -> sites","m47_site_tree (global shared, entity) -> sites"); open(r,'w').write(s)
t='test-pg/e4-m47-m49-sites-attachments.pg.test.ts'
edit(t,"""      assert.equal(reclaimOwner.rows[0]?.rolbypassrls, false);
""","""      assert.equal(reclaimOwner.rows[0]?.rolbypassrls, false);
      const legacyAcl = await db.adminExec.query<{ can_execute: boolean }>(
        "SELECT has_function_privilege('mizan_app', 'public.fn_m49_reclaim_attachment(uuid)', 'EXECUTE') AS can_execute"
      );
      assert.equal(legacyAcl.rows[0]?.can_execute, false, "mizan_app must not reach the legacy reclaim function");
      const guardPolicies = await db.adminExec.query<{ cmd: string }>(
        "SELECT cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sites' AND policyname LIKE 'p_m47_site_guard_owner%' ORDER BY cmd"
      );
      assert.deepEqual(guardPolicies.rows.map((row) => row.cmd), ["SELECT", "UPDATE"]);
""")
