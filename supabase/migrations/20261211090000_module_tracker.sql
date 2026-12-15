-- Module Tracker: a module is a slice of a project that QA signs off as a unit, tracked from
-- testing through to deployment. QA status and deployment status are separate columns, so a
-- module that passed QA in December and ships in January keeps QA Passed while its deployment
-- status moves on. qa_module_events is the audit trail: one row per status change, with who
-- made it and when.
--
-- Backward compatible by construction. The modules array is read with
-- 'coalesce(payload->''modules'', ''[]'')' and is absent from the required-keys check, so a client
-- that predates this feature saves exactly as before. No existing table, column, or row is
-- changed, and no existing record is touched.
--
-- Apply after the QA attribution migration. Safe to run more than once.
begin;

create table if not exists public.qa_modules (
  workspace_owner uuid not null references public.qa_workspaces(user_id) on delete cascade,
  id text not null check (length(btrim(id)) between 1 and 100),
  project_id text,
  project_name_snapshot text not null default '',
  name text not null check (length(btrim(name)) > 0),
  description text not null default '',
  tester text not null default '',
  testing_start_date date,
  testing_completed_date date,
  qa_status text not null default 'Not Started'
    check (qa_status in ('Not Started', 'In Progress', 'With Issues', 'For Retesting', 'QA Passed')),
  deployment_status text not null default 'Testing Stage'
    constraint qa_modules_deployment_status_check
    check (deployment_status in ('Testing Stage', 'Testing Completed',
      'For Turnover to Implementation Team', 'End-User Orientation', 'Ready for Deployment',
      'Deployed', 'On Hold')),
  target_deployment_date date,
  actual_deployment_date date,
  remarks text not null default '',
  signed_off_by text,
  signed_off_at timestamptz,
  display_order integer not null check (display_order >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint qa_modules_testing_dates_ordered
    check (testing_completed_date is null or testing_start_date is null
      or testing_completed_date >= testing_start_date),
  foreign key (workspace_owner, project_id) references public.qa_projects(workspace_owner, id) on delete set null (project_id),
  primary key (workspace_owner, id)
);
create index if not exists qa_modules_project_idx on public.qa_modules(workspace_owner, project_id);

-- The deployment stages were renamed after an earlier draft of this migration. On a database
-- where that draft already ran, 'create table if not exists' above is a no-op, so the stages are
-- re-asserted here: every stored row moves to the stage that replaced its old name, and only then
-- is the constraint put back. On a first run these statements change nothing.
alter table public.qa_modules drop constraint if exists qa_modules_deployment_status_check;
alter table public.qa_modules alter column deployment_status set default 'Testing Stage';
update public.qa_modules set deployment_status = case deployment_status
    when 'Pending QA Clearance' then 'Testing Stage'
    when 'For Deployment Approval' then 'For Turnover to Implementation Team'
    when 'Scheduled for Deployment' then 'Ready for Deployment'
    when 'Deferred' then 'On Hold'
    else deployment_status
  end
  where deployment_status in ('Pending QA Clearance', 'For Deployment Approval',
    'Scheduled for Deployment', 'Deferred');
alter table public.qa_modules add constraint qa_modules_deployment_status_check
  check (deployment_status in ('Testing Stage', 'Testing Completed',
    'For Turnover to Implementation Team', 'End-User Orientation', 'Ready for Deployment',
    'Deployed', 'On Hold'));

create table if not exists public.qa_module_events (
  workspace_owner uuid not null references public.qa_workspaces(user_id) on delete cascade,
  module_id text not null,
  id text not null check (length(btrim(id)) between 1 and 100),
  occurred_at timestamptz not null,
  actor_name text not null default '',
  field text not null check (field in ('QA status', 'Deployment status')),
  from_value text not null default '',
  to_value text not null default '',
  display_order integer not null check (display_order >= 0),
  foreign key (workspace_owner, module_id) references public.qa_modules(workspace_owner, id) on delete cascade,
  primary key (workspace_owner, id)
);
create index if not exists qa_module_events_module_idx on public.qa_module_events(workspace_owner, module_id);

alter table public.qa_modules enable row level security;
revoke all on public.qa_modules from public, anon, authenticated;
grant select on public.qa_modules to authenticated;
alter table public.qa_module_events enable row level security;
revoke all on public.qa_module_events from public, anon, authenticated;
grant select on public.qa_module_events to authenticated;

drop policy if exists workspace_read on public.qa_modules;
create policy workspace_read on public.qa_modules for select to authenticated
  using ((select auth.uid()) = workspace_owner or workspace_owner in (
    select m.workspace_owner from public.qa_workspace_members m where m.member_id = (select auth.uid())
  ));
drop policy if exists workspace_read on public.qa_module_events;
create policy workspace_read on public.qa_module_events for select to authenticated
  using ((select auth.uid()) = workspace_owner or workspace_owner in (
    select m.workspace_owner from public.qa_workspace_members m where m.member_id = (select auth.uid())
  ));

-- The save and read RPCs gain the module entity; every other entity is unchanged.
create or replace function vexa_private.save_workspace(payload jsonb, expected_revision bigint, workspace_owner uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  current_revision bigint;
begin
  if caller is null then raise exception 'Sign in before saving.' using errcode = '42501'; end if;
  if workspace_owner is null or expected_revision is null or expected_revision < 0 then
    raise exception 'Invalid workspace owner or revision.' using errcode = '22023';
  end if;
  if workspace_owner <> caller then
    perform 1 from public.qa_workspace_members m
      where m.workspace_owner = save_workspace.workspace_owner and m.member_id = caller and m.role = 'editor' for share;
    if not found then raise exception 'Editor access is required to change QA records.' using errcode = '42501'; end if;
  end if;
  if payload is null or jsonb_typeof(payload) <> 'object'
    or not (payload ?& array['projects', 'issues', 'tests', 'modifications', 'deployments', 'activity', 'sprint', 'sprintGoal'])
    or jsonb_typeof(payload->'sprint') <> 'string'
    or jsonb_typeof(payload->'sprintGoal') <> 'string'
    or exists (select 1 from unnest(array['projects', 'issues', 'tests', 'modifications', 'deployments', 'activity']) k
      where jsonb_typeof(payload->k) <> 'array') then
    raise exception 'Invalid workspace format.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(payload->'issues') issue
    where jsonb_typeof(issue->'labels') is distinct from 'array') then
    raise exception 'Quest labels must be an array of strings.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(payload->'issues') issue
    cross join lateral jsonb_array_elements(issue->'labels') label
    where jsonb_typeof(label) <> 'string') then
    raise exception 'Quest labels must be strings.' using errcode = '22023';
  end if;
  -- A workspace saved before the Activity Calendar existed carries no calendar array at all.
  if payload ? 'calendarEvents' and jsonb_typeof(payload->'calendarEvents') <> 'array' then
    raise exception 'Invalid workspace format.' using errcode = '22023';
  end if;
  -- The same for the Module Tracker: an older client sends no modules array, and its save must
  -- still succeed. Only a malformed one is rejected.
  if payload ? 'modules' and jsonb_typeof(payload->'modules') <> 'array' then
    raise exception 'Invalid workspace format.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(payload->'modules', '[]'::jsonb)) item
    where coalesce(jsonb_typeof(item->'name'), 'null') <> 'string' or btrim(item->>'name') = '') then
    raise exception 'Every module needs a name.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(payload->'modules', '[]'::jsonb)) item
    where item ? 'history' and jsonb_typeof(item->'history') <> 'array') then
    raise exception 'Module history must be an array.' using errcode = '22023';
  end if;

  if exists (select 1 from jsonb_array_elements(payload->'tests') item
    where item ? 'developerRemarks' and jsonb_typeof(item->'developerRemarks') <> 'string') then
    raise exception 'Developer remarks must be text.' using errcode = '22023';
  end if;

  if exists (select 1 from jsonb_array_elements(payload->'tests') item
    where item ? 'attachments' and jsonb_typeof(item->'attachments') <> 'array') then
    raise exception 'Test case attachments must be an array.' using errcode = '22023';
  end if;

  -- The QA who recorded a test case or modification. It is a display snapshot, so it must be
  -- text when sent; the caller's own identity is stamped alongside it below.
  if exists (select 1 from jsonb_array_elements((payload->'tests') || (payload->'modifications')) item
    where item ? 'qa' and jsonb_typeof(item->'qa') <> 'string') then
    raise exception 'The QA name must be text.' using errcode = '22023';
  end if;

  if expected_revision = 0 then
    if caller <> workspace_owner then raise exception 'Only the owner can create a workspace.' using errcode = '42501'; end if;
    insert into public.qa_workspaces(user_id) values (workspace_owner) on conflict (user_id) do nothing;
    if not found then raise exception 'Workspace changed. Refresh and retry.' using errcode = '40001'; end if;
  end if;
  select w.revision into current_revision from public.qa_workspaces w
    where w.user_id = workspace_owner for update;
  if current_revision is null or (expected_revision <> 0 and current_revision <> expected_revision) then
    raise exception 'Workspace changed. Refresh and retry.' using errcode = '40001';
  end if;

  -- Reject explicit null/non-string statuses; older clients may omit the field.
  if exists (select 1 from jsonb_array_elements(payload->'projects') project
    where project ? 'status' and jsonb_typeof(project->'status') is distinct from 'string') then
    raise exception 'Invalid project status.' using errcode = '22023';
  end if;

  -- Upsert only changed rows; keep row creation timestamps and stable record IDs.
  insert into public.qa_projects as target(workspace_owner, id, name, department_section, developer, status, display_order)
    select workspace_owner, x.id, x."name", x."department", x."developer",
      coalesce(x."status", (select p.status from public.qa_projects p
        where p.workspace_owner = save_workspace.workspace_owner and p.id = x.id), 'Not Started'),
      (item.ordinality - 1)::integer
    from jsonb_array_elements(payload->'projects') with ordinality as item(value, ordinality)
    cross join lateral jsonb_to_record(item.value) as x("id" text, "name" text, "department" text, "developer" text, "status" text)
    on conflict on constraint qa_projects_pkey do update set
      name = excluded.name,
      department_section = excluded.department_section,
      developer = excluded.developer,
      status = excluded.status,
      display_order = excluded.display_order,
      updated_at = now()
    where (target.name, target.department_section, target.developer, target.status, target.display_order)
      is distinct from (excluded.name, excluded.department_section, excluded.developer, excluded.status, excluded.display_order);

  -- Modules follow projects so the project foreign key always resolves. A module whose project
  -- was removed keeps its stored project name, so the record still reads correctly.
  insert into public.qa_modules as target(workspace_owner, id, project_id, project_name_snapshot, name, description, tester, testing_start_date, testing_completed_date, qa_status, deployment_status, target_deployment_date, actual_deployment_date, remarks, signed_off_by, signed_off_at, display_order)
    select workspace_owner, x.id, nullif(btrim(x."projectId"), ''), x."projectName", x."name", x."description", x."tester",
      x."testingStartDate", x."testingCompletedDate", x."qaStatus",
      -- A client built before the stages were renamed sends an old name; it is stored as the
      -- stage that replaced it rather than failing the whole save on the check constraint.
      case x."deploymentStatus"
        when 'Pending QA Clearance' then 'Testing Stage'
        when 'For Deployment Approval' then 'For Turnover to Implementation Team'
        when 'Scheduled for Deployment' then 'Ready for Deployment'
        when 'Deferred' then 'On Hold'
        else x."deploymentStatus"
      end,
      x."targetDeploymentDate", x."actualDeploymentDate", x."remarks",
      nullif(btrim(coalesce(x."signedOffBy", '')), ''), x."signedOffAt",
      (item.ordinality - 1)::integer
    from jsonb_array_elements(coalesce(payload->'modules', '[]'::jsonb)) with ordinality as item(value, ordinality)
    cross join lateral jsonb_to_record(item.value) as x("id" text, "projectId" text, "projectName" text, "name" text, "description" text, "tester" text, "testingStartDate" date, "testingCompletedDate" date, "qaStatus" text, "deploymentStatus" text, "targetDeploymentDate" date, "actualDeploymentDate" date, "remarks" text, "signedOffBy" text, "signedOffAt" timestamptz)
    on conflict on constraint qa_modules_pkey do update set
      project_id = excluded.project_id,
      project_name_snapshot = excluded.project_name_snapshot,
      name = excluded.name,
      description = excluded.description,
      tester = excluded.tester,
      testing_start_date = excluded.testing_start_date,
      testing_completed_date = excluded.testing_completed_date,
      qa_status = excluded.qa_status,
      deployment_status = excluded.deployment_status,
      target_deployment_date = excluded.target_deployment_date,
      actual_deployment_date = excluded.actual_deployment_date,
      remarks = excluded.remarks,
      signed_off_by = excluded.signed_off_by,
      signed_off_at = excluded.signed_off_at,
      display_order = excluded.display_order,
      updated_at = now()
    where (target.project_id, target.project_name_snapshot, target.name, target.description, target.tester, target.testing_start_date, target.testing_completed_date, target.qa_status, target.deployment_status, target.target_deployment_date, target.actual_deployment_date, target.remarks, target.signed_off_by, target.signed_off_at, target.display_order)
      is distinct from (excluded.project_id, excluded.project_name_snapshot, excluded.name, excluded.description, excluded.tester, excluded.testing_start_date, excluded.testing_completed_date, excluded.qa_status, excluded.deployment_status, excluded.target_deployment_date, excluded.actual_deployment_date, excluded.remarks, excluded.signed_off_by, excluded.signed_off_at, excluded.display_order);

  -- The audit trail of status changes, one row per recorded change, following its module.
  insert into public.qa_module_events as target(workspace_owner, module_id, id, occurred_at, actor_name, field, from_value, to_value, display_order)
    select workspace_owner, module->>'id', x.id, x."at", coalesce(x."by", ''), x."field", coalesce(x."from", ''), coalesce(x."to", ''), (entry.ordinality - 1)::integer
    from jsonb_array_elements(coalesce(payload->'modules', '[]'::jsonb)) module
    cross join lateral jsonb_array_elements(coalesce(module->'history', '[]'::jsonb)) with ordinality as entry(value, ordinality)
    cross join lateral jsonb_to_record(entry.value) as x("id" text, "at" timestamptz, "by" text, "field" text, "from" text, "to" text)
    on conflict on constraint qa_module_events_pkey do update set
      module_id = excluded.module_id,
      occurred_at = excluded.occurred_at,
      actor_name = excluded.actor_name,
      field = excluded.field,
      from_value = excluded.from_value,
      to_value = excluded.to_value,
      display_order = excluded.display_order
    where (target.module_id, target.occurred_at, target.actor_name, target.field, target.from_value, target.to_value, target.display_order)
      is distinct from (excluded.module_id, excluded.occurred_at, excluded.actor_name, excluded.field, excluded.from_value, excluded.to_value, excluded.display_order);

  -- Inserted after projects so a linked project row already exists for the foreign key.
  -- An all-day activity sends empty time strings, which become NULL times.
  insert into public.qa_calendar_events as target(workspace_owner, id, title, kind, status, start_date, end_date, all_day, start_time, end_time, project_id, location, notes, display_order)
    select workspace_owner, x.id, x."title", x."kind", x."status", x."startDate", x."endDate", x."allDay",
      nullif(btrim(x."startTime"), '')::time, nullif(btrim(x."endTime"), '')::time,
      x."projectId", x."location", x."notes", (item.ordinality - 1)::integer
    from jsonb_array_elements(coalesce(payload->'calendarEvents', '[]'::jsonb)) with ordinality as item(value, ordinality)
    cross join lateral jsonb_to_record(item.value) as x("id" text, "title" text, "kind" text, "status" text, "startDate" date, "endDate" date, "allDay" boolean, "startTime" text, "endTime" text, "projectId" text, "location" text, "notes" text)
    on conflict on constraint qa_calendar_events_pkey do update set
      title = excluded.title,
      kind = excluded.kind,
      status = excluded.status,
      start_date = excluded.start_date,
      end_date = excluded.end_date,
      all_day = excluded.all_day,
      start_time = excluded.start_time,
      end_time = excluded.end_time,
      project_id = excluded.project_id,
      location = excluded.location,
      notes = excluded.notes,
      display_order = excluded.display_order,
      updated_at = now()
    where (target.title, target.kind, target.status, target.start_date, target.end_date, target.all_day, target.start_time, target.end_time, target.project_id, target.location, target.notes, target.display_order)
      is distinct from (excluded.title, excluded.kind, excluded.status, excluded.start_date, excluded.end_date, excluded.all_day, excluded.start_time, excluded.end_time, excluded.project_id, excluded.location, excluded.notes, excluded.display_order);

  insert into public.qa_issues as target(workspace_owner, id, title, project_id, description, status, priority, issue_type, assignee, xp, created_at, display_order)
    select workspace_owner, x.id, x."title", x."projectId", x."description", x."status", x."priority", x."type", x."assignee", x."xp", x."createdAt", (item.ordinality - 1)::integer
    from jsonb_array_elements(payload->'issues') with ordinality as item(value, ordinality)
    cross join lateral jsonb_to_record(item.value) as x("id" text, "title" text, "projectId" text, "description" text, "status" text, "priority" text, "type" text, "assignee" text, "xp" integer, "createdAt" timestamptz)
    on conflict on constraint qa_issues_pkey do update set
      title = excluded.title,
      project_id = excluded.project_id,
      description = excluded.description,
      status = excluded.status,
      priority = excluded.priority,
      issue_type = excluded.issue_type,
      assignee = excluded.assignee,
      xp = excluded.xp,
      created_at = excluded.created_at,
      display_order = excluded.display_order,
      updated_at = now()
    where (target.title, target.project_id, target.description, target.status, target.priority, target.issue_type, target.assignee, target.xp, target.created_at, target.display_order)
      is distinct from (excluded.title, excluded.project_id, excluded.description, excluded.status, excluded.priority, excluded.issue_type, excluded.assignee, excluded.xp, excluded.created_at, excluded.display_order);

  insert into public.qa_test_cases as target(workspace_owner, id, title, project_id, module, steps, expected_result, status, last_run_at, developer_remarks, qa_name, created_by, display_order)
    select workspace_owner, x.id, x."title", x."projectId", x."suite", x."steps", x."expected", x."status", x."lastRun", coalesce(x."developerRemarks", (
      select saved.developer_remarks from public.qa_test_cases saved
      where saved.workspace_owner = save_workspace.workspace_owner and saved.id = x.id), ''),
      coalesce(nullif(btrim(x."qa"), ''), ''), caller, (item.ordinality - 1)::integer
    from jsonb_array_elements(payload->'tests') with ordinality as item(value, ordinality)
    cross join lateral jsonb_to_record(item.value) as x("id" text, "title" text, "projectId" text, "suite" text, "steps" text, "expected" text, "status" text, "lastRun" timestamptz, "developerRemarks" text, "qa" text)
    on conflict on constraint qa_test_cases_pkey do update set
      title = excluded.title,
      project_id = excluded.project_id,
      module = excluded.module,
      steps = excluded.steps,
      expected_result = excluded.expected_result,
      status = excluded.status,
      last_run_at = excluded.last_run_at,
      developer_remarks = excluded.developer_remarks,
      display_order = excluded.display_order,
      updated_at = now()
    where (target.title, target.project_id, target.module, target.steps, target.expected_result, target.status, target.last_run_at, target.developer_remarks, target.display_order)
      is distinct from (excluded.title, excluded.project_id, excluded.module, excluded.steps, excluded.expected_result, excluded.status, excluded.last_run_at, excluded.developer_remarks, excluded.display_order);

  -- Attachment rows follow their test case so the composite foreign key always resolves.
  insert into public.qa_test_case_attachments as target(workspace_owner, test_case_id, id, file_name, stored_name, content_type, byte_size, stored_size, encoding, storage_path, uploaded_at, display_order)
    select workspace_owner, test->>'id', x.id, x."name", x."storedName", x."contentType", x."size", x."storedSize", x."encoding", x."path", x."uploadedAt", (attachment.ordinality - 1)::integer
    from jsonb_array_elements(payload->'tests') test
    cross join lateral jsonb_array_elements(coalesce(test->'attachments', '[]'::jsonb)) with ordinality as attachment(value, ordinality)
    cross join lateral jsonb_to_record(attachment.value) as x("id" text, "name" text, "storedName" text, "contentType" text, "size" bigint, "storedSize" bigint, "encoding" text, "path" text, "uploadedAt" timestamptz)
    on conflict on constraint qa_test_case_attachments_pkey do update set
      test_case_id = excluded.test_case_id,
      file_name = excluded.file_name,
      stored_name = excluded.stored_name,
      content_type = excluded.content_type,
      byte_size = excluded.byte_size,
      stored_size = excluded.stored_size,
      encoding = excluded.encoding,
      storage_path = excluded.storage_path,
      uploaded_at = excluded.uploaded_at,
      display_order = excluded.display_order
    where (target.test_case_id, target.file_name, target.stored_name, target.content_type, target.byte_size, target.stored_size, target.encoding, target.storage_path, target.uploaded_at, target.display_order)
      is distinct from (excluded.test_case_id, excluded.file_name, excluded.stored_name, excluded.content_type, excluded.byte_size, excluded.stored_size, excluded.encoding, excluded.storage_path, excluded.uploaded_at, excluded.display_order);

  insert into public.qa_modifications as target(workspace_owner, id, project_id, project_name_snapshot, module, description, priority, status, developer, notes, requested_on, modified_on, qa_name, created_by, display_order)
    select workspace_owner, x.id, x."projectId", x."projectName", x."module", x."description", x."priority", x."status", x."developer", x."notes",
      x."requestedAt", x."modifiedAt",
      coalesce(nullif(btrim(x."qa"), ''), ''), caller,
      (item.ordinality - 1)::integer
    from jsonb_array_elements(payload->'modifications') with ordinality as item(value, ordinality)
    cross join lateral jsonb_to_record(item.value) as x("id" text, "projectId" text, "projectName" text, "module" text, "description" text, "priority" text, "status" text, "developer" text, "notes" text, "requestedAt" date, "modifiedAt" date, "qa" text)
    on conflict on constraint qa_modifications_pkey do update set
      project_id = excluded.project_id,
      project_name_snapshot = excluded.project_name_snapshot,
      module = excluded.module,
      description = excluded.description,
      priority = excluded.priority,
      status = excluded.status,
      developer = excluded.developer,
      notes = excluded.notes,
      requested_on = excluded.requested_on,
      modified_on = excluded.modified_on,
      display_order = excluded.display_order,
      updated_at = now()
    where (target.project_id, target.project_name_snapshot, target.module, target.description, target.priority, target.status, target.developer, target.notes, target.requested_on, target.modified_on, target.display_order)
      is distinct from (excluded.project_id, excluded.project_name_snapshot, excluded.module, excluded.description, excluded.priority, excluded.status, excluded.developer, excluded.notes, excluded.requested_on, excluded.modified_on, excluded.display_order);

  -- Attachment rows follow their modification so the composite foreign key always resolves.
  insert into public.qa_modification_attachments as target(workspace_owner, modification_id, id, file_name, stored_name, content_type, byte_size, stored_size, encoding, storage_path, uploaded_at, display_order)
    select workspace_owner, modification->>'id', x.id, x."name", x."storedName", x."contentType", x."size", x."storedSize", x."encoding", x."path", x."uploadedAt", (attachment.ordinality - 1)::integer
    from jsonb_array_elements(payload->'modifications') modification
    cross join lateral jsonb_array_elements(coalesce(modification->'attachments', '[]'::jsonb)) with ordinality as attachment(value, ordinality)
    cross join lateral jsonb_to_record(attachment.value) as x("id" text, "name" text, "storedName" text, "contentType" text, "size" bigint, "storedSize" bigint, "encoding" text, "path" text, "uploadedAt" timestamptz)
    on conflict on constraint qa_modification_attachments_pkey do update set
      modification_id = excluded.modification_id,
      file_name = excluded.file_name,
      stored_name = excluded.stored_name,
      content_type = excluded.content_type,
      byte_size = excluded.byte_size,
      stored_size = excluded.stored_size,
      encoding = excluded.encoding,
      storage_path = excluded.storage_path,
      uploaded_at = excluded.uploaded_at,
      display_order = excluded.display_order
    where (target.modification_id, target.file_name, target.stored_name, target.content_type, target.byte_size, target.stored_size, target.encoding, target.storage_path, target.uploaded_at, target.display_order)
      is distinct from (excluded.modification_id, excluded.file_name, excluded.stored_name, excluded.content_type, excluded.byte_size, excluded.stored_size, excluded.encoding, excluded.storage_path, excluded.uploaded_at, excluded.display_order);

  insert into public.qa_deployments as target(workspace_owner, id, project_id, project_name_snapshot, environment, version, deployment_date, status, notes, display_order)
    select workspace_owner, x.id, x."projectId", x."projectName", x."environment", x."version", x."deploymentDate", x."status", x."notes", (item.ordinality - 1)::integer
    from jsonb_array_elements(payload->'deployments') with ordinality as item(value, ordinality)
    cross join lateral jsonb_to_record(item.value) as x("id" text, "projectId" text, "projectName" text, "environment" text, "version" text, "deploymentDate" date, "status" text, "notes" text)
    on conflict on constraint qa_deployments_pkey do update set
      project_id = excluded.project_id,
      project_name_snapshot = excluded.project_name_snapshot,
      environment = excluded.environment,
      version = excluded.version,
      deployment_date = excluded.deployment_date,
      status = excluded.status,
      notes = excluded.notes,
      display_order = excluded.display_order,
      updated_at = now()
    where (target.project_id, target.project_name_snapshot, target.environment, target.version, target.deployment_date, target.status, target.notes, target.display_order)
      is distinct from (excluded.project_id, excluded.project_name_snapshot, excluded.environment, excluded.version, excluded.deployment_date, excluded.status, excluded.notes, excluded.display_order);

  insert into public.qa_activity as target(workspace_owner, id, description, occurred_at, kind, display_order)
    select workspace_owner, x.id, x."text", x."date", x."kind", (item.ordinality - 1)::integer
    from jsonb_array_elements(payload->'activity') with ordinality as item(value, ordinality)
    cross join lateral jsonb_to_record(item.value) as x("id" text, "text" text, "date" timestamptz, "kind" text)
    on conflict on constraint qa_activity_pkey do update set
      description = excluded.description,
      occurred_at = excluded.occurred_at,
      kind = excluded.kind,
      display_order = excluded.display_order,
      updated_at = now()
    where (target.description, target.occurred_at, target.kind, target.display_order)
      is distinct from (excluded.description, excluded.occurred_at, excluded.kind, excluded.display_order);

  -- Labels are child rows, not an array/JSON column. Reject duplicate labels atomically.
  insert into public.qa_issue_labels as target(workspace_owner, issue_id, label, display_order)
    select workspace_owner, issue->>'id', label.value #>> '{}', (label.ordinality - 1)::integer
    from jsonb_array_elements(payload->'issues') issue
    cross join lateral jsonb_array_elements(issue->'labels') with ordinality as label(value, ordinality)
    on conflict on constraint qa_issue_labels_pkey do update set display_order = excluded.display_order
    where target.display_order is distinct from excluded.display_order;
  delete from public.qa_issue_labels l where l.workspace_owner = save_workspace.workspace_owner and not exists (
    select 1 from jsonb_array_elements(payload->'issues') issue
    cross join lateral jsonb_array_elements_text(issue->'labels') as labels(value)
    where issue->>'id' = l.issue_id and labels.value = l.label
  );
  delete from public.qa_issues r where r.workspace_owner = save_workspace.workspace_owner
    and not exists (select 1 from jsonb_array_elements(payload->'issues') item where item->>'id' = r.id);
  delete from public.qa_test_case_attachments a where a.workspace_owner = save_workspace.workspace_owner
    and not exists (
      select 1 from jsonb_array_elements(payload->'tests') test
      cross join lateral jsonb_array_elements(coalesce(test->'attachments', '[]'::jsonb)) item
      where item->>'id' = a.id
    );
  delete from public.qa_test_cases r where r.workspace_owner = save_workspace.workspace_owner
    and not exists (select 1 from jsonb_array_elements(payload->'tests') item where item->>'id' = r.id);
  delete from public.qa_modification_attachments a where a.workspace_owner = save_workspace.workspace_owner
    and not exists (
      select 1 from jsonb_array_elements(payload->'modifications') modification
      cross join lateral jsonb_array_elements(coalesce(modification->'attachments', '[]'::jsonb)) item
      where item->>'id' = a.id
    );
  delete from public.qa_modifications r where r.workspace_owner = save_workspace.workspace_owner
    and not exists (select 1 from jsonb_array_elements(payload->'modifications') item where item->>'id' = r.id);
  delete from public.qa_deployments r where r.workspace_owner = save_workspace.workspace_owner
    and not exists (select 1 from jsonb_array_elements(payload->'deployments') item where item->>'id' = r.id);
  delete from public.qa_activity r where r.workspace_owner = save_workspace.workspace_owner
    and not exists (select 1 from jsonb_array_elements(payload->'activity') item where item->>'id' = r.id);
  -- Only a client that sent the modules key is describing the full set of modules, so only its
  -- save removes what it left out. A client built before the Module Tracker sends no key, and its
  -- save leaves every module and its history where they are.
  if payload ? 'modules' then
    delete from public.qa_module_events e where e.workspace_owner = save_workspace.workspace_owner
      and not exists (
        select 1 from jsonb_array_elements(payload->'modules') module
        cross join lateral jsonb_array_elements(coalesce(module->'history', '[]'::jsonb)) item
        where item->>'id' = e.id
      );
    delete from public.qa_modules r where r.workspace_owner = save_workspace.workspace_owner
      and not exists (select 1 from jsonb_array_elements(payload->'modules') item where item->>'id' = r.id);
  end if;
  delete from public.qa_calendar_events r where r.workspace_owner = save_workspace.workspace_owner
    and not exists (select 1 from jsonb_array_elements(coalesce(payload->'calendarEvents', '[]'::jsonb)) item where item->>'id' = r.id);
  delete from public.qa_projects r where r.workspace_owner = save_workspace.workspace_owner
    and not exists (select 1 from jsonb_array_elements(payload->'projects') item where item->>'id' = r.id);

  update public.qa_workspaces w set sprint_name = payload->>'sprint', sprint_goal = payload->>'sprintGoal',
    revision = case when expected_revision = 0 then 1 else w.revision + 1 end, updated_at = now()
    where w.user_id = workspace_owner returning w.revision into current_revision;
  return current_revision;
end;
$$;

create or replace function public.read_qa_workspace(workspace_owner uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('revision', w.revision, 'role',
    case when w.user_id = (select auth.uid()) then 'owner' else (
      select m.role from public.qa_workspace_members m where m.workspace_owner = w.user_id and m.member_id = (select auth.uid())
    ) end, 'workspace', jsonb_build_object(
    'sprint', w.sprint_name, 'sprintGoal', w.sprint_goal,
    'calendarEvents', coalesce((
      select jsonb_agg((
        jsonb_build_object(
          'id', r.id,
          'title', r.title,
          'kind', r.kind,
          'status', r.status,
          'startDate', to_char(r.start_date, 'YYYY-MM-DD'),
          'endDate', to_char(r.end_date, 'YYYY-MM-DD'),
          'allDay', r.all_day,
          'startTime', coalesce(to_char(r.start_time, 'HH24:MI'), ''),
          'endTime', coalesce(to_char(r.end_time, 'HH24:MI'), ''),
          'projectId', coalesce(r.project_id, ''),
          'location', r.location,
          'notes', r.notes
        )
      ) order by r.display_order, r.id)
      from public.qa_calendar_events r where r.workspace_owner = w.user_id
    ), '[]'::jsonb),
    'modules', coalesce((
      select jsonb_agg((
        jsonb_build_object(
          'id', r.id,
          'projectId', coalesce(r.project_id, ''),
          'projectName', r.project_name_snapshot,
          'name', r.name,
          'description', r.description,
          'tester', r.tester,
          'testingStartDate', to_char(r.testing_start_date, 'YYYY-MM-DD'),
          'testingCompletedDate', to_char(r.testing_completed_date, 'YYYY-MM-DD'),
          'qaStatus', r.qa_status,
          'deploymentStatus', r.deployment_status,
          'targetDeploymentDate', to_char(r.target_deployment_date, 'YYYY-MM-DD'),
          'actualDeploymentDate', to_char(r.actual_deployment_date, 'YYYY-MM-DD'),
          'remarks', r.remarks,
          'history', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', e.id,
              'at', to_char(e.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
              'by', e.actor_name,
              'field', e.field,
              'from', e.from_value,
              'to', e.to_value
            ) order by e.display_order, e.id)
            from public.qa_module_events e
            where e.workspace_owner = r.workspace_owner and e.module_id = r.id
          ), '[]'::jsonb)
        )
        -- Sign-off keys only appear once QA has signed the module off.
        || (case when r.signed_off_at is null then '{}'::jsonb else jsonb_build_object(
             'signedOffBy', coalesce(r.signed_off_by, ''),
             'signedOffAt', to_char(r.signed_off_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) end)
      ) order by r.display_order, r.id)
      from public.qa_modules r where r.workspace_owner = w.user_id
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg((
        jsonb_strip_nulls(jsonb_build_object(
          'id', r.id,
          'name', r.name,
          'department', r.department_section,
          'developer', r.developer,
          'status', r.status
        ))
      ) order by r.display_order, r.id)
      from public.qa_projects r where r.workspace_owner = w.user_id
    ), '[]'::jsonb),
    'issues', coalesce((
      select jsonb_agg((
        jsonb_strip_nulls(jsonb_build_object(
          'id', r.id,
          'title', r.title,
          'projectId', r.project_id,
          'description', r.description,
          'status', r.status,
          'priority', r.priority,
          'type', r.issue_type,
          'assignee', r.assignee,
          'xp', r.xp,
          'createdAt', to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'labels', coalesce((select jsonb_agg(l.label order by l.display_order, l.label) from public.qa_issue_labels l where l.workspace_owner = r.workspace_owner and l.issue_id = r.id), '[]'::jsonb)
        ))
      ) order by r.display_order, r.id)
      from public.qa_issues r where r.workspace_owner = w.user_id
    ), '[]'::jsonb),
    'tests', coalesce((
      select jsonb_agg((
        jsonb_strip_nulls(jsonb_build_object(
          'id', r.id,
          'title', r.title,
          'projectId', r.project_id,
          'suite', r.module,
          'steps', r.steps,
          'expected', r.expected_result,
          'developerRemarks', r.developer_remarks,
          'qa', r.qa_name,
          'status', r.status,
          'attachments', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', a.id,
              'name', a.file_name,
              'storedName', a.stored_name,
              'contentType', a.content_type,
              'size', a.byte_size,
              'storedSize', a.stored_size,
              'encoding', a.encoding,
              'path', a.storage_path,
              'uploadedAt', to_char(a.uploaded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            ) order by a.display_order, a.id)
            from public.qa_test_case_attachments a
            where a.workspace_owner = r.workspace_owner and a.test_case_id = r.id
          ), '[]'::jsonb)
        )) || jsonb_build_object('lastRun', to_char(r.last_run_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      ) order by r.display_order, r.id)
      from public.qa_test_cases r where r.workspace_owner = w.user_id
    ), '[]'::jsonb),
    'modifications', coalesce((
      select jsonb_agg((
        jsonb_strip_nulls(jsonb_build_object(
          'id', r.id,
          'projectId', coalesce(r.project_id, ''),
          'projectName', r.project_name_snapshot,
          'module', r.module,
          'description', r.description,
          'priority', r.priority,
          'status', r.status,
          'developer', r.developer,
          'notes', r.notes,
          'qa', r.qa_name,
          'requestedAt', to_char(r.requested_on, 'YYYY-MM-DD'),
          'modifiedAt', to_char(r.modified_on, 'YYYY-MM-DD'),
          'attachments', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', a.id,
              'name', a.file_name,
              'storedName', a.stored_name,
              'contentType', a.content_type,
              'size', a.byte_size,
              'storedSize', a.stored_size,
              'encoding', a.encoding,
              'path', a.storage_path,
              'uploadedAt', to_char(a.uploaded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            ) order by a.display_order, a.id)
            from public.qa_modification_attachments a
            where a.workspace_owner = r.workspace_owner and a.modification_id = r.id
          ), '[]'::jsonb)
        ))
      ) order by r.display_order, r.id)
      from public.qa_modifications r where r.workspace_owner = w.user_id
    ), '[]'::jsonb),
    'deployments', coalesce((
      select jsonb_agg((
        jsonb_strip_nulls(jsonb_build_object(
          'id', r.id,
          'projectId', coalesce(r.project_id, ''),
          'projectName', r.project_name_snapshot,
          'environment', r.environment,
          'version', r.version,
          'deploymentDate', to_char(r.deployment_date, 'YYYY-MM-DD'),
          'status', r.status,
          'notes', r.notes
        ))
      ) order by r.display_order, r.id)
      from public.qa_deployments r where r.workspace_owner = w.user_id
    ), '[]'::jsonb),
    'activity', coalesce((
      select jsonb_agg((
        jsonb_strip_nulls(jsonb_build_object(
          'id', r.id,
          'text', r.description,
          'date', to_char(r.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'kind', r.kind
        ))
      ) order by r.display_order, r.id)
      from public.qa_activity r where r.workspace_owner = w.user_id
    ), '[]'::jsonb)
  )) from public.qa_workspaces w where w.user_id = workspace_owner;
$$;

notify pgrst, 'reload schema';
commit;
