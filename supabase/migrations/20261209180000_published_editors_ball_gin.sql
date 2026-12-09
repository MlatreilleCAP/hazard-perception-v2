-- Brad Ball, Eric Ball, and Justice Gin may edit published lessons
-- and stand alone videos, alongside the existing published editors.

CREATE OR REPLACE FUNCTION public.is_published_editor()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
    WHERE p.id = auth.uid()
      AND (
        public.identity_matches(coalesce(p.display_name, ''), coalesce(u.email, ''), ARRAY['steven', 'turney'])
        OR public.compact_text(split_part(coalesce(u.email, ''), '@', 1)) = 'mlatreille'
        OR public.compact_text(coalesce(p.display_name, '')) = 'mlatreille'
        OR public.identity_matches(coalesce(p.display_name, ''), coalesce(u.email, ''), ARRAY['matt', 'latreille'])
        OR public.identity_matches(coalesce(p.display_name, ''), coalesce(u.email, ''), ARRAY['latreille'])
        OR public.identity_matches(coalesce(p.display_name, ''), coalesce(u.email, ''), ARRAY['brad', 'ball'])
        OR public.identity_matches(coalesce(p.display_name, ''), coalesce(u.email, ''), ARRAY['eric', 'ball'])
        OR public.identity_matches(coalesce(p.display_name, ''), coalesce(u.email, ''), ARRAY['justice', 'gin'])
      )
  );
$$;

COMMENT ON COLUMN public.profiles.can_edit_others IS
  'When true, an author may edit unpublished activities and stand alone videos created by other people. Published content stays editable by administrators and the named published editors.';
