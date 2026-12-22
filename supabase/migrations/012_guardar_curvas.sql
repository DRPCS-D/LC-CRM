-- Guardar un producto con todas sus curvas de una vez (sobre 011).
--
-- En la tabla cada curva sigue siendo una fila de `productos`; en la pantalla es
-- un solo producto. Esta función crea, cambia y borra sus filas en una sola
-- transacción: o queda todo, o no cambia nada. Corre con los permisos de quien
-- la llama (la RLS y los grants de `productos` siguen mandando).
--
--   p_filas:  una por curva. Con "id" se actualiza, sin "id" se crea.
--             "cajas_antes" = las cajas que mostraba la pantalla: si no se
--             tocaron, se respeta el stock actual (un pedido pudo moverlo).
--   p_borrar: curvas quitadas.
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
      insert into productos (codigo, descripcion, marca, color, material, curva, talles, precio, composicion, pares_caja, cajas)
      values (
        f ->> 'codigo', f ->> 'descripcion', f ->> 'marca', coalesce(f ->> 'color', ''), coalesce(f ->> 'material', ''),
        coalesce(f ->> 'curva', ''), array(select jsonb_array_elements_text(f -> 'talles')), (f ->> 'precio')::bigint,
        nullif(f -> 'composicion', 'null'::jsonb), (f ->> 'pares_caja')::int, (f ->> 'cajas')::int
      );
    else
      update productos set
        codigo = f ->> 'codigo',
        descripcion = f ->> 'descripcion',
        marca = f ->> 'marca',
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

revoke execute on function public.guardar_curvas(jsonb, uuid[]) from public, anon;
grant execute on function public.guardar_curvas(jsonb, uuid[]) to authenticated;
