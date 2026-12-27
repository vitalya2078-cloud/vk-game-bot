-- Дуэль у барьера: просроченный ход закрываем раз в минуту вместе с викториной.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    if exists (select 1 from cron.job where jobname = 'eltar-remind') then
      perform cron.alter_job((select jobid from cron.job where jobname = 'eltar-remind'),
        command => (select replace(command, 'kind = ''quiz'' and', 'kind in (''quiz'', ''gun'') and') from cron.job where jobname = 'eltar-remind'));
    end if;
  end if;
end $$;
