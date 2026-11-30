-- ═══════════════════════════════════════════════════════════════════════════
-- 009_muro_equipo.sql — El Muro pasa a ser de admin, supervisor y vendedor
--
-- Todos ven las visitas con foto de todo el equipo, dan me gusta y comentan.
-- El cobrador no entra, pero sus visitas con foto si aparecen.
--
-- No se amplia la RLS de `informes` ni de `usuarios`: si no, la lista y el mapa
-- de un vendedor pasarian a mostrar lo ajeno. El Muro lee por funciones
-- `security definer` que devuelven solo lo que se publica.
-- ═══════════════════════════════════════════════════════════════════════════

-- ¿Quien llama participa del Muro? Cuenta activa y que no sea cobrador.
create or replace function private.usa_muro()
returns boolean
language sql stable security definer set search_path = public as $$
  select private.esta_activo() and not private.es_cobrador()
$$;

-- ¿Ese informe esta publicado en el Muro? (tiene foto)
create or replace function private.en_muro(p_informe_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from informes where id = p_informe_id and imagen_path is not null)
$$;

-- ¿Ese archivo es la foto de una visita publicada?
create or replace function private.foto_en_muro(p_nombre text)
returns boolean
language sql stable security definer set search_path = public as $$
  select p_nombre like '%/informes/%'
    and exists (select 1 from informes where imagen_path = p_nombre)
$$;

revoke execute on function private.usa_muro() from public, anon;
revoke execute on function private.en_muro(uuid) from public, anon;
revoke execute on function private.foto_en_muro(text) from public, anon;
grant execute on function private.usa_muro() to authenticated;
grant execute on function private.en_muro(uuid) to authenticated;
grant execute on function private.foto_en_muro(text) to authenticated;

-- Lectura ---------------------------------------------------------------
-- Para quien no participa devuelven una lista vacia.

create or replace function public.muro_publicaciones()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'created_at', i.created_at, 'cliente_nombre', i.cliente_nombre, 'ciudad', i.ciudad,
      'comentario', i.comentario, 'lat', i.lat, 'lng', i.lng, 'imagen_path', i.imagen_path,
      'usuario_id', i.usuario_id, 'legacy_usuario', i.legacy_usuario,
      'usuario', case when u.id is null then null else
        jsonb_build_object('username', u.username, 'nombre', u.nombre, 'foto_path', u.foto_path, 'rol', u.rol) end
    ) order by i.created_at desc, i.id), '[]'::jsonb)
  from informes i
  left join usuarios u on u.id = i.usuario_id
  where private.usa_muro() and i.imagen_path is not null
$$;

create or replace function public.muro_likes()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'informe_id', l.informe_id, 'usuario_id', l.usuario_id, 'created_at', l.created_at,
      'usuario', jsonb_build_object('username', u.username, 'nombre', u.nombre, 'foto_path', u.foto_path, 'rol', u.rol)
    ) order by l.created_at), '[]'::jsonb)
  from informe_likes l
  join usuarios u on u.id = l.usuario_id
  where private.usa_muro()
$$;

create or replace function public.muro_comentarios()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'informe_id', c.informe_id, 'usuario_id', c.usuario_id, 'texto', c.texto, 'created_at', c.created_at,
      'usuario', jsonb_build_object('username', u.username, 'nombre', u.nombre, 'foto_path', u.foto_path, 'rol', u.rol)
    ) order by c.created_at, c.id), '[]'::jsonb)
  from informe_comentarios c
  join usuarios u on u.id = c.usuario_id
  where private.usa_muro()
$$;

revoke execute on function public.muro_publicaciones() from public, anon;
revoke execute on function public.muro_likes() from public, anon;
revoke execute on function public.muro_comentarios() from public, anon;
grant execute on function public.muro_publicaciones() to authenticated;
grant execute on function public.muro_likes() to authenticated;
grant execute on function public.muro_comentarios() to authenticated;

-- Me gusta y comentarios ------------------------------------------------

drop policy if exists "Admin ve likes" on informe_likes;
drop policy if exists "Admin da like" on informe_likes;
drop policy if exists "Admin quita su like" on informe_likes;
drop policy if exists "Ver likes" on informe_likes;
create policy "Ver likes" on informe_likes for select to authenticated
  using (private.usa_muro());
drop policy if exists "Dar like" on informe_likes;
create policy "Dar like" on informe_likes for insert to authenticated
  with check (private.usa_muro() and usuario_id = (select auth.uid()) and private.en_muro(informe_id));
drop policy if exists "Quitar su like" on informe_likes;
create policy "Quitar su like" on informe_likes for delete to authenticated
  using (private.usa_muro() and usuario_id = (select auth.uid()));

drop policy if exists "Admin ve comentarios" on informe_comentarios;
drop policy if exists "Admin comenta" on informe_comentarios;
drop policy if exists "Admin borra su comentario" on informe_comentarios;
drop policy if exists "Ver comentarios" on informe_comentarios;
create policy "Ver comentarios" on informe_comentarios for select to authenticated
  using (private.usa_muro());
drop policy if exists "Comentar" on informe_comentarios;
create policy "Comentar" on informe_comentarios for insert to authenticated
  with check (private.usa_muro() and usuario_id = (select auth.uid()) and private.en_muro(informe_id));
-- Cada uno borra el suyo; el admin, cualquiera (moderacion).
drop policy if exists "Borrar comentarios" on informe_comentarios;
create policy "Borrar comentarios" on informe_comentarios for delete to authenticated
  using (private.es_admin() or (private.usa_muro() and usuario_id = (select auth.uid())));

-- Storage: ver tambien las fotos de visita publicadas -------------------

drop policy if exists "Ver fotos de pedidos" on storage.objects;
create policy "Ver fotos de pedidos" on storage.objects for select to authenticated
  using (
    bucket_id = 'pedidos'
    and private.esta_activo()
    and (
      private.ve_todo()
      or owner = (select auth.uid())
      or exists (
        select 1 from public.pedidos p
        where p.imagen_path = storage.objects.name and p.usuario_id = (select auth.uid())
      )
      or exists (
        select 1 from public.informes i
        where i.imagen_path = storage.objects.name and i.usuario_id = (select auth.uid())
      )
      or (private.usa_muro() and private.foto_en_muro(storage.objects.name))
    )
  );
