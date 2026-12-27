-- В рейтинге гильдий уровень создателя снова считается: из личных топов он скрыт, а гильдия играет как все.
do $do$ declare d text; begin
  select pg_get_functiondef('eltar.g_guild_top(integer)'::regprocedure) into d;
  execute replace(d, 'coalesce(sum(p.level) filter (where not ghost(p.id)), 0)', 'coalesce(sum(p.level), 0)');
end $do$;
