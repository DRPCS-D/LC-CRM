-- Una foto por material (sobre 010). El catálogo muestra una tarjeta por código,
-- color y MATERIAL, y cada una puede tener su foto. La clave suma `material`;
-- la app usa como respaldo la de otro material del mismo color mientras no haya
-- propia. Los archivos del bucket no se tocan: varias filas pueden compartir uno.

alter table producto_imagenes add column if not exists material text not null default ''
  check (material = lower(btrim(material)));

alter table producto_imagenes drop constraint if exists producto_imagenes_pkey;
alter table producto_imagenes add primary key (marca, codigo, color, material);

-- Las fotos cargadas hasta ahora eran del color entero: cada material recibe la suya.
insert into producto_imagenes (marca, codigo, color, material, imagen_path)
select distinct i.marca, i.codigo, i.color, lower(btrim(p.material)), i.imagen_path
from producto_imagenes i
join productos p
  on lower(btrim(p.marca)) = i.marca and lower(btrim(p.codigo)) = i.codigo and lower(btrim(p.color)) = i.color
where i.material = '' and btrim(p.material) <> ''
on conflict do nothing;

delete from producto_imagenes i
where i.material = ''
  and exists (
    select 1 from producto_imagenes m
    where m.marca = i.marca and m.codigo = i.codigo and m.color = i.color and m.material <> ''
  )
  -- Si hay un producto sin material, la fila '' es la suya.
  and not exists (
    select 1 from productos p
    where lower(btrim(p.marca)) = i.marca and lower(btrim(p.codigo)) = i.codigo
      and lower(btrim(p.color)) = i.color and btrim(p.material) = ''
  );
