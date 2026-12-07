-- Internal Supabase event-trigger helper: prevent browser roles from calling it.
-- Keep the existing ddl_command_end event trigger active.
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
