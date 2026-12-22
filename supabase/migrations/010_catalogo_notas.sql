-- ═══════════════════════════════════════════════════════════════════════════
-- 010_catalogo_notas.sql — Catálogo de productos y notas de pedido
--
--   productos ─┬─< notas_pedido_items >─┬─ notas_pedido >── clientes
--   producto_imagenes (foto por marca + código + color)
--
-- Las "notas de pedido" son el pedido armado desde el catálogo (talles y
-- cantidades), con su PDF. NO son la tabla `pedidos` (foto + lectura por OpenAI):
-- por ahora son módulos separados y las notas no suman en Reportes.
--
-- MÓDULO DE PRUEBA: por ahora SOLO EL ADMIN lo usa (ve y carga productos,
-- fotos y notas, aprueba y pone descuento). Para abrirlo al resto basta con
-- cambiar los dos helpers de abajo (`usa_catalogo` y `carga_notas`) y volver
-- a correr este archivo; el resto de las reglas ya está pensado para eso:
--   · productos y fotos: los ve quien usa el catálogo; los carga SOLO el admin.
--   · notas: cargan los de `carga_notas`; un vendedor ve y edita solo las suyas,
--     el supervisor ve todas sin escribir, y solo el admin aprueba, devuelve y
--     pone descuento. Un pedido aprobado no lo modifica nadie.
--   · Nadie escribe en notas ni en sus líneas con un insert/update directo: todo
--     pasa por funciones `security definer` que validan adentro.
--   · Para descartar la prueba: drop table notas_pedido_items, notas_pedido,
--     contador_notas, producto_imagenes, productos cascade; y borrar el bucket.
-- ═══════════════════════════════════════════════════════════════════════════

-- Helpers ------------------------------------------------------------------

-- ¿Participa del catálogo? HOY solo el admin (prueba). Para abrirlo: cambiar por
--   private.esta_activo() and not private.es_cobrador()
create or replace function private.usa_catalogo()
returns boolean
language sql stable security definer set search_path = public as $$
  select private.es_admin()
$$;

-- ¿Puede cargar notas? HOY solo el admin (prueba). Para abrirlo, admin y vendedor:
--   coalesce((select rol in ('admin', 'vendedor') and activo from usuarios where id = (select auth.uid())), false)
create or replace function private.carga_notas()
returns boolean
language sql stable security definer set search_path = public as $$
  select private.es_admin()
$$;

revoke execute on function private.usa_catalogo() from public, anon;
revoke execute on function private.carga_notas() from public, anon;
grant execute on function private.usa_catalogo() to authenticated;
grant execute on function private.carga_notas() to authenticated;

-- Productos ----------------------------------------------------------------

-- Un producto es código + color + material dentro de una marca: el precio
-- depende del material, y los talles comparten precio.
create table if not exists productos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null check (length(trim(codigo)) > 0),
  descripcion text not null check (length(trim(descripcion)) > 0),
  marca text not null check (length(trim(marca)) > 0),
  color text not null default '',
  material text not null default '',
  talles text[] not null check (cardinality(talles) > 0),
  precio bigint not null check (precio >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists productos_clave_idx
  on productos (lower(marca), lower(codigo), lower(color), lower(material));

drop trigger if exists productos_updated_at on productos;
create trigger productos_updated_at
  before update on productos
  for each row execute function public.set_updated_at();

-- Foto por modelo y color (la comparten los materiales del mismo color). La
-- clave va en minúsculas y sin espacios en los bordes. La imagen vive en el
-- bucket público `catalogo`.
create table if not exists producto_imagenes (
  marca text not null,
  codigo text not null,
  color text not null,
  imagen_path text not null,
  primary key (marca, codigo, color),
  check (marca = lower(btrim(marca)) and codigo = lower(btrim(codigo)) and color = lower(btrim(color)))
);

alter table productos enable row level security;
alter table producto_imagenes enable row level security;

drop policy if exists "Ver productos" on productos;
create policy "Ver productos" on productos for select to authenticated
  using (private.usa_catalogo());
drop policy if exists "Admin crea productos" on productos;
create policy "Admin crea productos" on productos for insert to authenticated
  with check (private.es_admin());
drop policy if exists "Admin edita productos" on productos;
create policy "Admin edita productos" on productos for update to authenticated
  using (private.es_admin()) with check (private.es_admin());
drop policy if exists "Admin borra productos" on productos;
create policy "Admin borra productos" on productos for delete to authenticated
  using (private.es_admin());

drop policy if exists "Ver fotos de productos" on producto_imagenes;
create policy "Ver fotos de productos" on producto_imagenes for select to authenticated
  using (private.usa_catalogo());
drop policy if exists "Admin crea fotos de productos" on producto_imagenes;
create policy "Admin crea fotos de productos" on producto_imagenes for insert to authenticated
  with check (private.es_admin());
drop policy if exists "Admin edita fotos de productos" on producto_imagenes;
create policy "Admin edita fotos de productos" on producto_imagenes for update to authenticated
  using (private.es_admin()) with check (private.es_admin());
drop policy if exists "Admin borra fotos de productos" on producto_imagenes;
create policy "Admin borra fotos de productos" on producto_imagenes for delete to authenticated
  using (private.es_admin());

revoke all on table productos from anon, authenticated;
revoke all on table producto_imagenes from anon, authenticated;
grant select on table productos to authenticated;
grant insert (codigo, descripcion, marca, color, material, talles, precio) on table productos to authenticated;
grant update (codigo, descripcion, marca, color, material, talles, precio) on table productos to authenticated;
grant delete on table productos to authenticated;
grant select, insert, update, delete on table producto_imagenes to authenticated;

-- Alta o actualización en bloque (importación desde Excel): todo o nada. Va por
-- una función porque `on conflict` sobre un índice con lower() no se puede
-- pedir desde supabase-js.
create or replace function public.importar_productos(p jsonb)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_item jsonb;
  v_talles text[];
  n integer := 0;
begin
  if not private.es_admin() then
    raise exception 'Solo el administrador puede importar productos.' using errcode = '42501';
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    v_talles := array(select jsonb_array_elements_text(v_item -> 'talles'));
    insert into productos (codigo, descripcion, marca, color, material, talles, precio)
    values (
      v_item ->> 'codigo', v_item ->> 'descripcion', v_item ->> 'marca',
      coalesce(v_item ->> 'color', ''), coalesce(v_item ->> 'material', ''),
      v_talles, (v_item ->> 'precio')::bigint
    )
    on conflict (lower(marca), lower(codigo), lower(color), lower(material))
    do update set descripcion = excluded.descripcion, talles = excluded.talles, precio = excluded.precio;
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke execute on function public.importar_productos(jsonb) from public, anon;
grant execute on function public.importar_productos(jsonb) to authenticated;

-- Storage: bucket `catalogo` --------------------------------------------
-- PÚBLICO en lectura (se muestran muchas fotos juntas y las URLs firmadas
-- serían una por foto). Escribe solo el admin.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalogo', 'catalogo', true, 2 * 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Admin sube fotos del catalogo" on storage.objects;
create policy "Admin sube fotos del catalogo" on storage.objects for insert to authenticated
  with check (bucket_id = 'catalogo' and private.es_admin());
drop policy if exists "Admin borra fotos del catalogo" on storage.objects;
create policy "Admin borra fotos del catalogo" on storage.objects for delete to authenticated
  using (bucket_id = 'catalogo' and private.es_admin());

-- Notas de pedido ----------------------------------------------------------

-- Contador correlativo: avanza en la misma transacción que el alta, así un
-- guardado fallido no consume número (una secuencia saltea valores). Borrar una
-- nota sí deja el hueco. Sin policies ni grants: solo lo toca el trigger.
create table if not exists contador_notas (
  unico boolean primary key default true check (unico),
  ultimo integer not null
);
insert into contador_notas (ultimo) select 0 where not exists (select 1 from contador_notas);
alter table contador_notas enable row level security;
revoke all on table contador_notas from anon, authenticated;

create table if not exists notas_pedido (
  id uuid primary key default gen_random_uuid(),
  numero integer not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  usuario_id uuid references usuarios (id) on delete set null,
  cliente_id uuid references clientes (id) on delete set null,
  -- Foto del cliente al guardar (como en `pedidos`).
  cliente_nombre text not null check (length(trim(cliente_nombre)) > 0),
  cliente_codigo text,
  ruc text not null default '',
  direccion text not null default '',
  ciudad text not null default '',
  fecha date not null,
  entrega text not null default '',
  forma_pago text not null default '',
  vendedor text not null default '',
  marca text not null check (length(trim(marca)) > 0),
  obs text not null default '' check (char_length(obs) <= 300),

  total_pares integer not null default 0,
  subtotal bigint not null default 0,
  -- Porcentaje sobre el subtotal. Solo lo pone el admin.
  descuento numeric(5, 2) not null default 0 check (descuento between 0 and 100),
  total bigint not null default 0,

  -- borrador → enviado → aprobado. Aprobado no se modifica ni se borra.
  estado text not null default 'borrador' check (estado in ('borrador', 'enviado', 'aprobado')),
  aprobado_at timestamptz,

  idempotency_key uuid unique
);

create index if not exists notas_pedido_usuario_idx on notas_pedido (usuario_id);
create index if not exists notas_pedido_cliente_idx on notas_pedido (cliente_id);
create index if not exists notas_pedido_fecha_idx on notas_pedido (numero desc);

drop trigger if exists notas_pedido_updated_at on notas_pedido;
create trigger notas_pedido_updated_at
  before update on notas_pedido
  for each row execute function public.set_updated_at();

-- Cada línea guarda una FOTO del producto: cambiar el precio o borrar el
-- producto no reescribe los pedidos ya hechos.
create table if not exists notas_pedido_items (
  id uuid primary key default gen_random_uuid(),
  nota_id uuid not null references notas_pedido (id) on delete cascade,
  orden integer not null,
  producto_id uuid references productos (id) on delete set null,
  codigo text not null,
  descripcion text not null,
  color text not null default '',
  material text not null default '',
  precio bigint not null check (precio >= 0),
  -- [{"talle": "34", "cantidad": 1}, ...] solo talles con cantidad > 0
  cantidades jsonb not null,
  pares integer not null check (pares > 0)
);

create index if not exists notas_pedido_items_nota_idx on notas_pedido_items (nota_id, orden);
create index if not exists notas_pedido_items_producto_idx on notas_pedido_items (producto_id);

-- Triggers ---------------------------------------------------------------

create or replace function public.numerar_nota_pedido()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update contador_notas set ultimo = ultimo + 1 where unico returning ultimo into new.numero;
  return new;
end;
$$;

drop trigger if exists notas_pedido_numerar on notas_pedido;
create trigger notas_pedido_numerar
  before insert on notas_pedido
  for each row execute function public.numerar_nota_pedido();

create or replace function public.proteger_nota_aprobada()
returns trigger language plpgsql as $$
begin
  if old.estado = 'aprobado' then
    raise exception 'El pedido está aprobado y no se puede modificar.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists notas_pedido_aprobada on notas_pedido;
create trigger notas_pedido_aprobada
  before update or delete on notas_pedido
  for each row execute function public.proteger_nota_aprobada();

create or replace function public.proteger_items_aprobados()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_nota uuid;
begin
  -- Borrar un producto del catálogo deja `producto_id` en null: eso sí se permite.
  if tg_op = 'UPDATE' and new.producto_id is null
     and (to_jsonb(new) - 'producto_id') = (to_jsonb(old) - 'producto_id') then
    return new;
  end if;
  if tg_op = 'DELETE' then
    v_nota := old.nota_id;
  else
    v_nota := new.nota_id;
  end if;
  if exists (select 1 from notas_pedido where id = v_nota and estado = 'aprobado') then
    raise exception 'El pedido está aprobado y no se puede modificar.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists notas_pedido_items_aprobados on notas_pedido_items;
create trigger notas_pedido_items_aprobados
  before insert or update or delete on notas_pedido_items
  for each row execute function public.proteger_items_aprobados();

revoke execute on function public.numerar_nota_pedido() from public, anon, authenticated;
revoke execute on function public.proteger_nota_aprobada() from public, anon, authenticated;
revoke execute on function public.proteger_items_aprobados() from public, anon, authenticated;

-- RLS y grants -------------------------------------------------------------

alter table notas_pedido enable row level security;
alter table notas_pedido_items enable row level security;

drop policy if exists "Ver notas" on notas_pedido;
create policy "Ver notas" on notas_pedido for select to authenticated
  using (private.usa_catalogo() and (private.ve_todo() or usuario_id = (select auth.uid())));

-- Borrar: el admin cualquiera y el vendedor las suyas; si está aprobada, el trigger lo impide.
drop policy if exists "Borrar notas" on notas_pedido;
create policy "Borrar notas" on notas_pedido for delete to authenticated
  using (private.carga_notas() and (private.es_admin() or usuario_id = (select auth.uid())));

-- Las líneas se ven si se ve la nota (la subconsulta ya pasa por su RLS).
drop policy if exists "Ver lineas de notas" on notas_pedido_items;
create policy "Ver lineas de notas" on notas_pedido_items for select to authenticated
  using (exists (select 1 from notas_pedido n where n.id = nota_id));

revoke all on table notas_pedido from anon, authenticated;
revoke all on table notas_pedido_items from anon, authenticated;
grant select, delete on table notas_pedido to authenticated;
grant select on table notas_pedido_items to authenticated;

-- Funciones ----------------------------------------------------------------

-- Alta y edición en una sola transacción; los totales los calcula la base.
--
-- Del navegador solo se toma el cliente, la cabecera y, por línea, el
-- producto y las cantidades. Código, descripción y precio salen de la base: si
-- la nota ya tenía ese producto conserva SU precio de entonces; si no, el
-- precio vigente del catálogo. El descuento solo lo cambia el admin.
--
-- Idempotente por `p_idempotency_key` (un reintento tras un corte de red
-- devuelve la nota ya guardada, sin duplicar ni consumir otro número).
create or replace function public.guardar_nota_pedido(
  p jsonb,
  p_id uuid default null,
  p_idempotency_key uuid default null
)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := (select auth.uid());
  v_id uuid := p_id;
  v_nota notas_pedido%rowtype;
  v_cli clientes%rowtype;
  v_prod productos%rowtype;
  v_old notas_pedido_items%rowtype;
  v_item jsonb;
  v_pid uuid;
  v_cant jsonb;
  v_pares integer;
  v_n integer := 0;
  v_filas jsonb := '[]'::jsonb;
  v_descuento numeric := 0;
  v_subtotal bigint;
begin
  if not private.carga_notas() then
    raise exception 'No tenés permiso para cargar pedidos.' using errcode = '42501';
  end if;
  if coalesce(jsonb_typeof(p -> 'items'), '') <> 'array' or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'El pedido no tiene productos.';
  end if;

  select * into v_cli from clientes where id = nullif(p ->> 'cliente_id', '')::uuid;
  if not found then
    raise exception 'Elegí un cliente de la lista.' using errcode = '23502';
  end if;
  if nullif(trim(p ->> 'marca'), '') is null then
    raise exception 'Falta la marca.';
  end if;

  if v_id is null and p_idempotency_key is not null then
    select id into v_id from notas_pedido where idempotency_key = p_idempotency_key;
    if found then
      return v_id;
    end if;
  end if;

  if v_id is not null then
    select * into v_nota from notas_pedido where id = v_id for update;
    if not found then
      raise exception 'El pedido ya no existe.';
    end if;
    if not (private.es_admin() or v_nota.usuario_id = uid) then
      raise exception 'No tenés permiso para modificar este pedido.' using errcode = '42501';
    end if;
    v_descuento := v_nota.descuento;
  end if;
  if private.es_admin() and p ? 'descuento' then
    v_descuento := coalesce((p ->> 'descuento')::numeric, 0);
  end if;
  if v_descuento < 0 or v_descuento > 100 then
    raise exception 'El descuento tiene que estar entre 0 y 100.';
  end if;

  -- Resolver las líneas ANTES de tocar nada (las viejas siguen ahí para consultarlas).
  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    v_n := v_n + 1;
    v_pid := nullif(v_item ->> 'producto_id', '')::uuid;
    v_old := null;
    if v_id is not null then
      select * into v_old from notas_pedido_items
      where nota_id = v_id
        and ((v_pid is not null and producto_id = v_pid)
          or (v_pid is null and producto_id is null
              and codigo = v_item ->> 'codigo'
              and color = coalesce(v_item ->> 'color', '')
              and material = coalesce(v_item ->> 'material', '')))
      limit 1;
    end if;

    -- Solo talles con cantidad entera mayor a cero.
    select coalesce(jsonb_agg(jsonb_build_object('talle', btrim(c ->> 'talle'), 'cantidad', (c ->> 'cantidad')::int)), '[]'::jsonb),
           coalesce(sum((c ->> 'cantidad')::int), 0)
      into v_cant, v_pares
      from jsonb_array_elements(coalesce(v_item -> 'cantidades', '[]'::jsonb)) c
      where (c ->> 'cantidad')::int > 0 and nullif(btrim(c ->> 'talle'), '') is not null;
    if v_pares <= 0 then
      raise exception 'Una línea del pedido no tiene cantidades.';
    end if;

    if v_old.id is not null then
      v_filas := v_filas || jsonb_build_object(
        'producto_id', v_old.producto_id, 'codigo', v_old.codigo, 'descripcion', v_old.descripcion,
        'color', v_old.color, 'material', v_old.material, 'precio', v_old.precio,
        'cantidades', v_cant, 'pares', v_pares, 'orden', v_n);
    elsif v_pid is not null then
      select * into v_prod from productos where id = v_pid;
      if not found then
        raise exception 'Un producto ya no está en el catálogo: quitalo del pedido.';
      end if;
      v_filas := v_filas || jsonb_build_object(
        'producto_id', v_prod.id, 'codigo', v_prod.codigo, 'descripcion', v_prod.descripcion,
        'color', v_prod.color, 'material', v_prod.material, 'precio', v_prod.precio,
        'cantidades', v_cant, 'pares', v_pares, 'orden', v_n);
    else
      raise exception 'Producto no válido.';
    end if;
  end loop;

  if v_id is null then
    insert into notas_pedido (usuario_id, cliente_id, cliente_nombre, fecha, marca, idempotency_key)
    values (uid, v_cli.id, v_cli.razon_social, (p ->> 'fecha')::date, trim(p ->> 'marca'), p_idempotency_key)
    returning id into v_id;
  end if;

  -- Primero la cabecera: si la nota está aprobada, el trigger corta acá.
  update notas_pedido set
    cliente_id = v_cli.id,
    cliente_nombre = v_cli.razon_social,
    cliente_codigo = v_cli.codigo,
    ruc = coalesce(trim(p ->> 'ruc'), ''),
    direccion = coalesce(trim(p ->> 'direccion'), ''),
    ciudad = coalesce(nullif(trim(p ->> 'ciudad'), ''), v_cli.ciudad, ''),
    fecha = (p ->> 'fecha')::date,
    entrega = coalesce(trim(p ->> 'entrega'), ''),
    forma_pago = coalesce(trim(p ->> 'forma_pago'), ''),
    vendedor = coalesce(trim(p ->> 'vendedor'), ''),
    marca = trim(p ->> 'marca'),
    obs = coalesce(trim(p ->> 'obs'), ''),
    descuento = v_descuento
  where id = v_id;

  delete from notas_pedido_items where nota_id = v_id;

  insert into notas_pedido_items
    (nota_id, orden, producto_id, codigo, descripcion, color, material, precio, cantidades, pares)
  select v_id, (f ->> 'orden')::int, nullif(f ->> 'producto_id', '')::uuid, f ->> 'codigo', f ->> 'descripcion',
         f ->> 'color', f ->> 'material', (f ->> 'precio')::bigint, f -> 'cantidades', (f ->> 'pares')::int
  from jsonb_array_elements(v_filas) f;

  select sum(pares * precio) into v_subtotal from notas_pedido_items where nota_id = v_id;

  update notas_pedido set
    total_pares = (select sum(pares) from notas_pedido_items where nota_id = v_id),
    subtotal = v_subtotal,
    total = v_subtotal - round(v_subtotal * descuento / 100)
  where id = v_id;

  return v_id;
end;
$$;

create or replace function public.enviar_nota_pedido(p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.carga_notas() then
    raise exception 'No tenés permiso para enviar pedidos.' using errcode = '42501';
  end if;
  update notas_pedido set estado = 'enviado'
  where id = p_id and estado = 'borrador'
    and (private.es_admin() or usuario_id = (select auth.uid()));
  if not found then
    raise exception 'Solo se puede enviar un pedido propio en borrador.';
  end if;
end;
$$;

create or replace function public.devolver_nota_pedido(p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.es_admin() then
    raise exception 'Solo el administrador puede devolver un pedido.' using errcode = '42501';
  end if;
  update notas_pedido set estado = 'borrador' where id = p_id and estado = 'enviado';
  if not found then
    raise exception 'Solo se puede devolver un pedido enviado.';
  end if;
end;
$$;

-- Aprobar fija el descuento definitivo en el mismo paso.
create or replace function public.aprobar_nota_pedido(p_id uuid, p_descuento numeric)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.es_admin() then
    raise exception 'Solo el administrador puede aprobar un pedido.' using errcode = '42501';
  end if;
  if p_descuento is null or p_descuento < 0 or p_descuento > 100 then
    raise exception 'El descuento tiene que estar entre 0 y 100.';
  end if;
  update notas_pedido set
    estado = 'aprobado',
    aprobado_at = now(),
    descuento = round(p_descuento, 2),
    total = subtotal - round(subtotal * round(p_descuento, 2) / 100)
  where id = p_id and estado <> 'aprobado';
  if not found then
    raise exception 'El pedido no existe o ya está aprobado.';
  end if;
end;
$$;

revoke execute on function public.guardar_nota_pedido(jsonb, uuid, uuid) from public, anon;
revoke execute on function public.enviar_nota_pedido(uuid) from public, anon;
revoke execute on function public.devolver_nota_pedido(uuid) from public, anon;
revoke execute on function public.aprobar_nota_pedido(uuid, numeric) from public, anon;
grant execute on function public.guardar_nota_pedido(jsonb, uuid, uuid) to authenticated;
grant execute on function public.enviar_nota_pedido(uuid) to authenticated;
grant execute on function public.devolver_nota_pedido(uuid) to authenticated;
grant execute on function public.aprobar_nota_pedido(uuid, numeric) to authenticated;
