-- The failing test-case result is renamed from Failed to Error. Deployment Tracker keeps its own
-- Failed status. Deploy the app together with this migration: older app builds still send
-- 'Failed' for test cases, which the new checks reject. Safe to run more than once.
begin;

alter table public.qa_test_cases drop constraint if exists qa_test_cases_status_check;
alter table public.qa_test_cases drop constraint if exists qa_test_cases_check;

update public.qa_test_cases set status = 'Error' where status = 'Failed';

alter table public.qa_test_cases add constraint qa_test_cases_status_check
  check (status in ('Passed', 'Error', 'Not Applicable', 'Not Tested'));
alter table public.qa_test_cases add constraint qa_test_cases_check
  check ((status in ('Passed', 'Error') and last_run_at is not null)
    or (status in ('Not Applicable', 'Not Tested') and last_run_at is null));

commit;
