-- Hello Majesty is the platform/brand, never a physical stock outlet.
-- Keep the existing physical-outlet allowlist and return a clear error for this label.
do $fix$
declare
  v_def text;
  v_old text := $old$ if v_destination not in ('Central Stock','Majesty Plaza iPhone','Majesty Refill Phone','Majesty Space','Majesty Cell','Majesty Gadget','Majesty Store') then raise exception 'Lokasi tujuan tidak terdaftar'; end if;$old$;
  v_new text := $new$ if lower(v_destination)='hello majesty' then raise exception 'Hello Majesty adalah nama platform, bukan outlet tujuan mutasi'; end if;
 if v_destination not in ('Central Stock','Majesty Plaza iPhone','Majesty Refill Phone','Majesty Space','Majesty Cell','Majesty Gadget','Majesty Store') then raise exception 'Lokasi tujuan tidak terdaftar'; end if;$new$;
begin
  v_def:=pg_get_functiondef('public.hm_request_stock_transfer(uuid,text,text)'::regprocedure);
  if position(v_old in v_def)=0 then
    if position('Hello Majesty adalah nama platform, bukan outlet tujuan mutasi' in v_def)>0 then
      return;
    end if;
    raise exception 'Blok validasi tujuan mutasi tidak ditemukan';
  end if;
  execute replace(v_def,v_old,v_new);
end
$fix$;
