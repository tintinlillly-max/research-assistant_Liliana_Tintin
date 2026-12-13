-- Optional. Run this after schema.sql if you want the placeholder class list.
-- These are not real students. Delete them when you add your own.

insert into public.students (name, level, parent_contact, consent_status)
select
  'Student ' || lpad(n::text, 2, '0'),
  case when n <= 8 then 'A2' else 'B1' end,
  'Placeholder — add parent contact later',
  case when n <= 10 then 'signed' else 'pending' end
from generate_series(1, 15) as n
where not exists (select 1 from public.students);
