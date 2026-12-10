-- Permite cargas de mantenimiento desde el SQL Editor (rol postgres).
-- Desde la API (PostgREST) current_user es 'authenticated', así que la regla de admin se mantiene.
create or replace function public.assert_admin()
returns void language plpgsql stable set search_path = ''
as $$
begin
  if current_user in ('postgres','supabase_admin') then return; end if;
  if not public.is_admin() then
    raise exception 'Permiso denegado: solo un administrador puede modificar datos.' using errcode = '42501';
  end if;
end $$;
create extension if not exists pg_net with schema extensions;
