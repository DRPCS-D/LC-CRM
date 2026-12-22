-- Numerar una nota fallaba en Supabase: PostgREST corre con `safeupdate`, que
-- rechaza un UPDATE sin WHERE aunque esté dentro de una función. El contador
-- tiene una sola fila (`unico`).
create or replace function public.numerar_nota_pedido()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update contador_notas set ultimo = ultimo + 1 where unico returning ultimo into new.numero;
  return new;
end;
$$;
