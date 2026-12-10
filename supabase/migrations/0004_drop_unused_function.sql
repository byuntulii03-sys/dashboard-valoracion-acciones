-- current_role_name() no se usa en la app; se elimina para reducir la superficie de la API.
-- is_admin() se mantiene expuesta a propósito: solo devuelve si el usuario actual es admin y la usan las políticas RLS.
drop function if exists public.current_role_name();
