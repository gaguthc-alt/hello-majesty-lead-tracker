do $$ declare d text; begin
 d:=pg_get_functiondef('public.set_team_role_assignment(uuid,text,text,text,uuid,boolean,text)'::regprocedure);
 d:=replace(d,'b.active=true','b.operational_status=''ACTIVE''');
 execute d;
end $$;