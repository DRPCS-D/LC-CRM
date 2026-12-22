-- Curvas de talles y stock de cajas para el catálogo (sobre 010).
--
-- Cada producto es de uno de estos tipos:
--   · CURVA CERRADA (`composicion` con datos): la caja viene armada, p. ej.
--     34/1 35/2 36/3. Tiene stock en cajas (`cajas` = disponibles).
--   · CURVA LIBRE con total (`composicion` null, `pares_caja` con dato): el
--     cliente arma la caja y tiene que sumar exactamente ese total. Sin stock.
--   · Sin curva (las dos null): pares sueltos por talle, como en 010.
-- Un mismo modelo/color/material puede tener varias curvas (`curva` = su nombre).
--
-- STOCK: se reserva al ENVIAR el pedido (o al aprobarlo desde borrador) y se
-- libera al devolverlo, eliminarlo o editarlo. Un borrador no reserva.
--
-- Si alguna vez se vuelve a correr 010, hay que correr este archivo después.

alter table productos add column if not exists curva text not null default '';
alter table productos add column if not exists composicion jsonb;
alter table productos add column if not exists pares_caja integer check (pares_caja > 0);
alter table productos add column if not exists cajas integer check (cajas >= 0);

alter table notas_pedido_items add column if not exists curva text not null default '';
alter table notas_pedido_items add column if not exists composicion jsonb;
alter table notas_pedido_items add column if not exists cajas integer check (cajas > 0);
-- Cajas que esta línea tiene descontadas del stock ahora mismo.
alter table notas_pedido_items add column if not exists reservadas integer not null default 0;

drop index if exists productos_clave_idx;
create unique index productos_clave_idx
  on productos (lower(marca), lower(codigo), lower(color), lower(material), lower(curva));

grant insert (curva, composicion, pares_caja, cajas) on table productos to authenticated;
grant update (curva, composicion, pares_caja, cajas) on table productos to authenticated;

-- Helpers ------------------------------------------------------------------

-- Deja solo los talles con cantidad entera mayor a cero, en el orden recibido.
create or replace function private.limpiar_talles(p jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('talle', btrim(c ->> 'talle'), 'cantidad', (c ->> 'cantidad')::int) order by o), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality as x(c, o)
  where (c ->> 'cantidad')::int > 0 and nullif(btrim(c ->> 'talle'), '') is not null
$$;

create or replace function private.pares_de(p jsonb)
returns integer language sql immutable set search_path = public as $$
  select coalesce(sum((c ->> 'cantidad')::int), 0)::int from jsonb_array_elements(coalesce(p, '[]'::jsonb)) c
$$;

-- En una curva cerrada los talles y el total por caja salen de la composición.
create or replace function public.normalizar_curva()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.composicion is not null then
    new.composicion := private.limpiar_talles(new.composicion);
    if jsonb_array_length(new.composicion) = 0 then
      raise exception 'La curva cerrada de % no tiene talles con cantidad.', new.codigo;
    end if;
    if new.cajas is null then
      raise exception 'Falta la cantidad de cajas de %.', new.codigo;
    end if;
    new.talles := array(select c ->> 'talle' from jsonb_array_elements(new.composicion) c);
    new.pares_caja := private.pares_de(new.composicion);
  else
    new.cajas := null;
  end if;
  return new;
end;
$$;

drop trigger if exists productos_curva on productos;
create trigger productos_curva
  before insert or update on productos
  for each row execute function public.normalizar_curva();

-- El trigger corre con los permisos de quien escribe (el admin desde la app).
grant execute on function private.limpiar_talles(jsonb) to authenticated;
grant execute on function private.pares_de(jsonb) to authenticated;
revoke execute on function public.normalizar_curva() from public, anon, authenticated;

-- Stock ---------------------------------------------------------------------

create or replace function private.reservar_stock(p_nota uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_prod productos%rowtype;
begin
  for r in
    select producto_id, sum(cajas)::int as n from notas_pedido_items
    where nota_id = p_nota and cajas is not null and reservadas = 0 and producto_id is not null
    group by producto_id order by producto_id
  loop
    select * into v_prod from productos where id = r.producto_id for update;
    continue when v_prod.cajas is null;  -- curva libre: sin stock
    if v_prod.cajas < r.n then
      raise exception 'No hay stock suficiente de % %: se piden % cajas y quedan %.',
        v_prod.codigo, concat_ws(' ', nullif(v_prod.color, ''), nullif(v_prod.material, ''), nullif(v_prod.curva, '')), r.n, v_prod.cajas;
    end if;
    update productos set cajas = cajas - r.n where id = r.producto_id;
    update notas_pedido_items set reservadas = cajas where nota_id = p_nota and producto_id = r.producto_id;
  end loop;
end;
$$;

create or replace function private.liberar_stock(p_nota uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update productos p set cajas = p.cajas + r.n
  from (
    select producto_id, sum(reservadas)::int as n from notas_pedido_items
    where nota_id = p_nota and reservadas > 0 and producto_id is not null
    group by producto_id
  ) r
  where p.id = r.producto_id and p.cajas is not null;
  update notas_pedido_items set reservadas = 0 where nota_id = p_nota and reservadas > 0;
end;
$$;

revoke execute on function private.reservar_stock(uuid) from public, anon, authenticated;
revoke execute on function private.liberar_stock(uuid) from public, anon, authenticated;

-- Eliminar un pedido enviado devuelve sus cajas (las líneas todavía existen acá).
create or replace function public.liberar_stock_al_borrar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.estado = 'enviado' then
    perform private.liberar_stock(old.id);
  end if;
  return old;
end;
$$;

drop trigger if exists notas_pedido_stock on notas_pedido;
create trigger notas_pedido_stock
  before delete on notas_pedido
  for each row execute function public.liberar_stock_al_borrar();

revoke execute on function public.liberar_stock_al_borrar() from public, anon, authenticated;

-- Importación ---------------------------------------------------------------

-- Las cajas del archivo REEMPLAZAN el stock disponible.
create or replace function public.importar_productos(p jsonb)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_item jsonb;
  n integer := 0;
begin
  if not private.es_admin() then
    raise exception 'Solo el administrador puede importar productos.' using errcode = '42501';
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    insert into productos (codigo, descripcion, marca, color, material, curva, talles, precio, composicion, pares_caja, cajas)
    values (
      v_item ->> 'codigo', v_item ->> 'descripcion', v_item ->> 'marca',
      coalesce(v_item ->> 'color', ''), coalesce(v_item ->> 'material', ''), coalesce(v_item ->> 'curva', ''),
      array(select jsonb_array_elements_text(v_item -> 'talles')), (v_item ->> 'precio')::bigint,
      nullif(v_item -> 'composicion', 'null'::jsonb), (v_item ->> 'pares_caja')::int, (v_item ->> 'cajas')::int
    )
    on conflict (lower(marca), lower(codigo), lower(color), lower(material), lower(curva))
    do update set descripcion = excluded.descripcion, talles = excluded.talles, precio = excluded.precio,
      composicion = excluded.composicion, pares_caja = excluded.pares_caja, cajas = excluded.cajas;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Notas ----------------------------------------------------------------------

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
  v_cajas integer;
  v_comp jsonb;
  v_base jsonb;
  v_cerrada boolean;
  v_usa_cajas boolean;
  v_limite integer;
  v_curva text;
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
    -- Editar un pedido ya enviado: se libera su reserva y se vuelve a reservar al final.
    if v_nota.estado = 'enviado' then
      perform private.liberar_stock(v_id);
    end if;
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
              and material = coalesce(v_item ->> 'material', '')
              and curva = coalesce(v_item ->> 'curva', '')))
      limit 1;
    end if;

    v_prod := null;
    if v_pid is not null then
      select * into v_prod from productos where id = v_pid;
    end if;
    if v_old.id is null and v_prod.id is null then
      if v_pid is null then
        raise exception 'Producto no válido.';
      end if;
      raise exception 'Un producto ya no está en el catálogo: quitalo del pedido.';
    end if;

    -- ¿Va por cajas? Una línea ya guardada conserva su forma; una nueva, la del producto.
    v_cajas := nullif(v_item ->> 'cajas', '')::integer;
    v_usa_cajas := case when v_old.id is not null then v_old.cajas is not null
                        else v_prod.composicion is not null or v_prod.pares_caja is not null end;
    -- Cerrada (o producto borrado): la composición no la puede tocar el navegador.
    v_cerrada := v_prod.composicion is not null or v_prod.id is null;
    v_limite := v_prod.pares_caja;
    v_curva := coalesce(v_old.curva, v_prod.curva, '');
    v_comp := null;

    if v_usa_cajas and v_cerrada then
      v_comp := coalesce(v_old.composicion, v_prod.composicion);
    elsif v_usa_cajas then
      v_comp := private.limpiar_talles(v_item -> 'composicion');
      -- Si es la misma caja ya guardada no se revalida (el límite pudo cambiar).
      if v_old.composicion is distinct from v_comp then
        if v_limite is not null and private.pares_de(v_comp) <> v_limite then
          raise exception 'Cada caja de % tiene que sumar % pares.', v_prod.codigo, v_limite;
        end if;
        if exists (select 1 from jsonb_array_elements(v_comp) c where not (c ->> 'talle') = any (v_prod.talles)) then
          raise exception 'El producto % no tiene uno de los talles elegidos.', v_prod.codigo;
        end if;
      end if;
    end if;

    if v_comp is not null then
      if coalesce(v_cajas, 0) <= 0 then
        raise exception 'Falta la cantidad de cajas.';
      end if;
      select coalesce(jsonb_agg(jsonb_build_object('talle', c ->> 'talle', 'cantidad', (c ->> 'cantidad')::int * v_cajas) order by o), '[]'::jsonb)
        into v_cant
        from jsonb_array_elements(v_comp) with ordinality as x(c, o);
    else
      v_cajas := null;
      v_cant := private.limpiar_talles(v_item -> 'cantidades');
    end if;
    v_pares := private.pares_de(v_cant);
    if v_pares <= 0 then
      raise exception 'Una línea del pedido no tiene cantidades.';
    end if;

    -- Código, descripción y precio: los de la línea ya guardada o los del catálogo.
    v_filas := v_filas || jsonb_build_object(
      'producto_id', case when v_old.id is not null then v_old.producto_id else v_prod.id end,
      'codigo', coalesce(v_old.codigo, v_prod.codigo),
      'descripcion', coalesce(v_old.descripcion, v_prod.descripcion),
      'color', coalesce(v_old.color, v_prod.color),
      'material', coalesce(v_old.material, v_prod.material),
      'precio', coalesce(v_old.precio, v_prod.precio),
      'curva', v_curva, 'composicion', v_comp, 'cajas', v_cajas,
      'cantidades', v_cant, 'pares', v_pares, 'orden', v_n);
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
    (nota_id, orden, producto_id, codigo, descripcion, color, material, precio, cantidades, pares, curva, composicion, cajas)
  select v_id, (f ->> 'orden')::int, nullif(f ->> 'producto_id', '')::uuid, f ->> 'codigo', f ->> 'descripcion',
         f ->> 'color', f ->> 'material', (f ->> 'precio')::bigint, f -> 'cantidades', (f ->> 'pares')::int,
         f ->> 'curva', nullif(f -> 'composicion', 'null'::jsonb), (f ->> 'cajas')::int
  from jsonb_array_elements(v_filas) f;

  select sum(pares * precio) into v_subtotal from notas_pedido_items where nota_id = v_id;

  update notas_pedido set
    total_pares = (select sum(pares) from notas_pedido_items where nota_id = v_id),
    subtotal = v_subtotal,
    total = v_subtotal - round(v_subtotal * descuento / 100)
  where id = v_id;

  if (select estado from notas_pedido where id = v_id) = 'enviado' then
    perform private.reservar_stock(v_id);
  end if;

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
  perform private.reservar_stock(p_id);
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
  perform private.liberar_stock(p_id);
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
  -- Un borrador aprobado directo todavía no había reservado. Va antes de marcarlo
  -- aprobado: después sus líneas ya no se pueden tocar.
  if exists (select 1 from notas_pedido where id = p_id and estado = 'borrador' for update) then
    perform private.reservar_stock(p_id);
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
