-- Detalle: descripción larga del producto (sobre 015). Reemplaza las funciones de
-- guardar e importar para que la incluyan.

alter table productos add column if not exists detalle text not null default '';
grant insert (detalle) on table productos to authenticated;
grant update (detalle) on table productos to authenticated;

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
    insert into productos (codigo, descripcion, marca, color, material, curva, talles, precio, composicion, pares_caja, cajas, proveedor, detalle)
    values (
      v_item ->> 'codigo', v_item ->> 'descripcion', v_item ->> 'marca',
      coalesce(v_item ->> 'color', ''), coalesce(v_item ->> 'material', ''), coalesce(v_item ->> 'curva', ''),
      array(select jsonb_array_elements_text(v_item -> 'talles')), (v_item ->> 'precio')::bigint,
      nullif(v_item -> 'composicion', 'null'::jsonb), (v_item ->> 'pares_caja')::int, (v_item ->> 'cajas')::int, coalesce(v_item ->> 'proveedor', ''), coalesce(v_item ->> 'detalle', '')
    )
    on conflict (lower(marca), lower(codigo), lower(color), lower(material), lower(curva))
    do update set descripcion = excluded.descripcion, talles = excluded.talles, precio = excluded.precio,
      composicion = excluded.composicion, pares_caja = excluded.pares_caja, cajas = excluded.cajas,
      -- Un Excel sin proveedor o sin detalle no borra el que ya estaba.
      proveedor = coalesce(nullif(excluded.proveedor, ''), productos.proveedor),
      detalle = coalesce(nullif(excluded.detalle, ''), productos.detalle);
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.guardar_curvas(p_filas jsonb, p_borrar uuid[] default '{}')
returns void
language plpgsql security invoker set search_path = public as $$
declare
  f jsonb;
  v_id uuid;
begin
  if not private.es_admin() then
    raise exception 'Solo el administrador puede editar productos.' using errcode = '42501';
  end if;

  delete from productos where id = any (p_borrar);

  -- Nombre provisorio: así dos curvas pueden intercambiar su nombre.
  update productos set curva = id::text
  where id in (select (x ->> 'id')::uuid from jsonb_array_elements(p_filas) x where x ->> 'id' is not null);

  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) loop
    v_id := (f ->> 'id')::uuid;
    if v_id is null then
      insert into productos (codigo, descripcion, marca, color, material, curva, talles, precio, composicion, pares_caja, cajas, proveedor, detalle)
      values (
        f ->> 'codigo', f ->> 'descripcion', f ->> 'marca', coalesce(f ->> 'color', ''), coalesce(f ->> 'material', ''),
        coalesce(f ->> 'curva', ''), array(select jsonb_array_elements_text(f -> 'talles')), (f ->> 'precio')::bigint,
        nullif(f -> 'composicion', 'null'::jsonb), (f ->> 'pares_caja')::int, (f ->> 'cajas')::int, coalesce(f ->> 'proveedor', ''), coalesce(f ->> 'detalle', '')
      );
    else
      update productos set
        codigo = f ->> 'codigo',
        descripcion = f ->> 'descripcion',
        marca = f ->> 'marca',
        proveedor = coalesce(f ->> 'proveedor', proveedor),
        detalle = coalesce(f ->> 'detalle', detalle),
        color = coalesce(f ->> 'color', ''),
        material = coalesce(f ->> 'material', ''),
        curva = coalesce(f ->> 'curva', ''),
        talles = array(select jsonb_array_elements_text(f -> 'talles')),
        precio = (f ->> 'precio')::bigint,
        composicion = nullif(f -> 'composicion', 'null'::jsonb),
        pares_caja = (f ->> 'pares_caja')::int,
        cajas = case
          when (f ->> 'cajas')::int is not distinct from (f ->> 'cajas_antes')::int and cajas is not null then cajas
          else (f ->> 'cajas')::int
        end
      where id = v_id;
      if not found then
        raise exception 'Una curva ya no existe. Cerrá la ventana y volvé a abrir el producto.';
      end if;
    end if;
  end loop;
end;
$$;
