import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { emptyWorkspace, PROJECT_STATUSES, type Workspace } from "./model";
import { listSharedWorkspaces, parseCloudSnapshot, readTeamCalendarWorkspace, relationalBackend, workspaceForSave } from "./relational-workspace";

const A = "10000000-0000-4000-8000-000000000001";
const B = "10000000-0000-4000-8000-000000000002";
const C = "10000000-0000-4000-8000-000000000003";
const migration = readFileSync(
  new URL("../../supabase/migrations/20261031143252_relational_workspace.sql", import.meta.url),
  "utf8",
);
const hardeningMigration = readFileSync(
  new URL("../../supabase/migrations/20261031143409_harden_rls_auto_enable.sql", import.meta.url),
  "utf8",
);
const modificationDatesMigration = readFileSync(
  new URL(
    "../../supabase/migrations/20261101045702_modification_listing_dates.sql",
    import.meta.url,
  ),
  "utf8",
);
const completedStatusMigration = readFileSync(
  new URL("../../supabase/migrations/20261101070000_rename_done_to_completed.sql", import.meta.url),
  "utf8",
);
const editableDatesMigration = readFileSync(
  new URL(
    "../../supabase/migrations/20261101063000_editable_modification_dates.sql",
    import.meta.url,
  ),
  "utf8",
);
const activityCalendarMigration = readFileSync(
  new URL("../../supabase/migrations/20261107145451_activity_calendar.sql", import.meta.url),
  "utf8",
);
const attachmentsMigration = readFileSync(
  new URL("../../supabase/migrations/20261108090000_modification_attachments.sql", import.meta.url),
  "utf8",
);
const projectStatusMigration = readFileSync(
  new URL("../../supabase/migrations/20261108100247_project_status.sql", import.meta.url),
  "utf8",
);
const developerAccessMigration = readFileSync(
  new URL("../../supabase/migrations/20261117080132_developer_access_and_test_remarks.sql", import.meta.url),
  "utf8",
);
const testAttachmentsMigration = readFileSync(
  new URL("../../supabase/migrations/20261117173000_test_case_attachments.sql", import.meta.url),
  "utf8",
);
const errorStatusMigration = readFileSync(
  new URL("../../supabase/migrations/20261201090000_rename_failed_test_status_to_error.sql", import.meta.url),
  "utf8",
);
const ownerNamesMigration = readFileSync(
  new URL("../../supabase/migrations/20261125090000_workspace_owner_names.sql", import.meta.url),
  "utf8",
);
const moduleTrackerMigration = readFileSync(
  new URL("../../supabase/migrations/20261211090000_module_tracker.sql", import.meta.url),
  "utf8",
);
const qaAttributionMigration = readFileSync(
  new URL("../../supabase/migrations/20261204090000_record_qa_attribution.sql", import.meta.url),
  "utf8",
);

function fixture(): Workspace {
  return {
    ...emptyWorkspace(),
    projects: [{ id: "project-1", name: "Portal", department: "IT / QA", developer: "Ana", status: "Not Started" }],
    issues: [
      {
        id: "VXA-001",
        title: "Portal",
        projectId: "project-1",
        description: "Fix login",
        status: "Backlog",
        priority: "High",
        type: "Bug",
        assignee: "Ana",
        xp: 100,
        labels: ["login", "regression"],
        createdAt: "2026-10-31T01:02:03.004Z",
      },
    ],
    tests: [
      {
        id: "TC-001",
        title: "Portal",
        projectId: "project-1",
        suite: "Login",
        steps: "Open portal\nSign in",
        expected: "Dashboard is visible",
        status: "Not Tested",
        lastRun: null,
        attachments: [
          {
            id: "test-file-1",
            name: "evidence.png",
            storedName: "evidence.webp",
            contentType: "image/webp",
            size: 310000,
            storedSize: 44100,
            encoding: "webp",
            path: `${A}/TC-001/test-file-1`,
            uploadedAt: "2026-11-17T09:15:00.000Z",
          },
        ],
      },
    ],
    modifications: [
      {
        id: "change-1",
        projectId: "project-1",
        projectName: "Portal",
        module: "Login",
        description: "Update validation",
        priority: "Medium",
        status: "In progress",
        developer: "Ana",
        notes: "",
        attachments: [
          {
            id: "file-1",
            name: "login-error.png",
            storedName: "login-error.webp",
            contentType: "image/webp",
            size: 482000,
            storedSize: 61240,
            encoding: "webp",
            path: `${A}/change-1/file-1`,
            uploadedAt: "2026-11-08T02:30:00.000Z",
          },
        ],
      },
    ],
    deployments: [
      {
        id: "deploy-1",
        projectId: "project-1",
        projectName: "Portal",
        environment: "Staging",
        version: "1.0.0",
        deploymentDate: "2026-10-31",
        status: "Planned",
        notes: "Release rehearsal",
      },
    ],
    activity: [
      { id: "event-1", text: "Created quest", date: "2026-10-31T01:02:03.004Z", kind: "issue" },
    ],
    calendarEvents: [
      {
        id: "activity-1",
        title: "Sprint planning",
        kind: "Meeting",
        status: "Scheduled",
        startDate: "2026-11-02",
        endDate: "2026-11-02",
        allDay: false,
        startTime: "09:00",
        endTime: "10:30",
        projectId: "project-1",
        location: "Teams",
        notes: "Review the backlog",
      },
      {
        id: "activity-2",
        title: "Regression window",
        kind: "Testing",
        status: "Completed",
        startDate: "2026-11-05",
        endDate: "2026-11-07",
        allDay: true,
        startTime: "",
        endTime: "",
        projectId: "",
        location: "",
        notes: "",
      },
    ],
  };
}

describe("relational workspace database", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create schema auth;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$
        select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid;
      $$;
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
      $$;
      grant usage on schema public, auth to anon, authenticated;
      insert into auth.users values ('${A}'), ('${B}'), ('${C}');
    `);
    await db.exec(migration);
    await db.exec(hardeningMigration);
    await db.exec(modificationDatesMigration);
    await db.exec(editableDatesMigration);
    await db.exec(completedStatusMigration);
    await db.exec(activityCalendarMigration);
    // Model the managed Storage tables so the real migration's bucket/policy branch runs too.
    await db.exec(`
      create schema storage;
      create table storage.buckets (
        id text primary key, name text not null, public boolean not null default false,
        file_size_limit bigint
      );
      create table storage.objects (
        bucket_id text not null references storage.buckets(id), name text not null,
        primary key (bucket_id, name)
      );
      create function storage.foldername(name text) returns text[] language sql immutable as $$
        select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1];
      $$;
      alter table storage.objects enable row level security;
      grant usage on schema storage to anon, authenticated;
      grant select, insert, delete on storage.objects to authenticated;
    `);
    await db.exec(attachmentsMigration);
    await db.exec(projectStatusMigration);
    await db.exec(developerAccessMigration);
    await db.exec(testAttachmentsMigration);
    await db.exec(ownerNamesMigration);
    await db.exec(errorStatusMigration);
    await db.exec(qaAttributionMigration);
    await db.exec(moduleTrackerMigration);
  }, 30000);
  afterAll(async () => {
    await db?.close();
  });
  beforeEach(async () => {
    await db.exec("reset role; truncate storage.objects; truncate public.qa_workspaces cascade;");
  });

  async function as<T>(id: string | null, action: () => Promise<T>, role = "authenticated") {
    await db.exec(`set role ${role}`);
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify(id ? { sub: id, email: `${id}@example.test` } : {}),
    ]);
    try {
      return await action();
    } finally {
      await db.exec("reset role");
    }
  }
  async function save(id: string, workspace = fixture(), revision = 0, owner = id) {
    return as(id, async () => {
      const result = await db.query<{ revision: number }>(
        "select public.save_qa_workspace($1::jsonb, $2::bigint, $3::uuid) as revision",
        [JSON.stringify(workspaceForSave(workspace)), revision, owner],
      );
      return Number(result.rows[0].revision);
    });
  }
  async function read(id: string, owner = id) {
    return as(id, async () => {
      const result = await db.query<{ snapshot: unknown }>(
        "select public.read_qa_workspace($1::uuid) as snapshot",
        [owner],
      );
      return result.rows[0].snapshot;
    });
  }
  async function invite(role = "editor") {
    return as(
      A,
      async () =>
        (await db.query<{ code: string }>("select public.create_qa_workspace_invite($1) as code", [role]))
          .rows[0].code,
    );
  }
  async function join(id: string, code: string) {
    return as(id, () => db.query("select public.join_qa_workspace($1::uuid)", [code]));
  }

  const setRole = (caller: string, member: string, role: string) => as(caller, () => db.query(
    "select public.set_qa_workspace_member_role($1::uuid, $2)", [member, role],
  ));
  const saveRemarks = (caller: string, payload: unknown, revision: number, owner = A) => as(caller, async () => {
    const result = await db.query<{ revision: number }>(
      "select public.save_qa_developer_remarks($1::jsonb, $2, $3::uuid) as revision", [JSON.stringify(payload), revision, owner],
    );
    return Number(result.rows[0].revision);
  });

  it("grants Developer membership from an invite without allowing rejoin escalation", async () => {
    await save(A);
    await join(B, await invite("developer"));
    expect(await read(B, A)).toMatchObject({ role: "developer" });
    await join(B, await invite("editor"));
    expect(await read(B, A)).toMatchObject({ role: "developer" });
    await join(C, await invite());
    expect(await read(C, A)).toMatchObject({ role: "editor" });
    expect(await read(A)).toMatchObject({ role: "owner" });
  });

  it("lets developers save only remarks, keeping every other record and field intact", async () => {
    await save(A);
    await join(B, await invite("developer"));
    const before = parseCloudSnapshot(await read(B, A), false).workspace;
    expect(await saveRemarks(B, [{ id: "TC-001", developerRemarks: "Fixed validation\nPlease retest" }], 1)).toBe(2);
    const after = parseCloudSnapshot(await read(A), true).workspace;
    expect(after).toEqual({ ...before, tests: [{ ...before.tests[0], developerRemarks: "Fixed validation\nPlease retest" }] });
    await expect(save(B, after, 2, A)).rejects.toThrow(/Editor access/);
    await expect(as(B, () => db.query("update public.qa_test_cases set developer_remarks = 'bypass' where workspace_owner = $1", [A]))).rejects.toThrow();
    await expect(saveRemarks(B, [{ id: "TC-001", developerRemarks: "Stale" }], 1)).rejects.toMatchObject({ code: "40001" });
    await saveRemarks(B, [{ id: "TC-001", developerRemarks: "" }], 2);
    expect(parseCloudSnapshot(await read(A), true).workspace.tests[0].developerRemarks).toBe("");
  });

  it("rejects malformed, cross-workspace and protected-field remark payloads atomically", async () => {
    await save(A);
    const other = fixture();
    other.tests[0].id = "TC-OTHER";
    await save(C, other);
    await join(B, await invite("developer"));
    const invalid = [
      null, {}, [{ id: "TC-001", developerRemarks: null }], [{ id: "TC-001", developerRemarks: 1 }],
      [{ id: "TC-001", developerRemarks: "Changed", status: "Passed" }],
      [{ id: "TC-001", developerRemarks: "Valid" }, { id: "TC-OTHER", developerRemarks: "Cross workspace" }],
      [{ id: "TC-001", developerRemarks: "A" }, { id: "TC-001", developerRemarks: "B" }],
      [{ developerRemarks: "No ID" }], ["invalid"],
    ];
    for (const payload of invalid) await expect(saveRemarks(B, payload, 1)).rejects.toBeTruthy();
    expect(parseCloudSnapshot(await read(A), true)).toMatchObject({ revision: 1, workspace: { tests: [{ developerRemarks: "", status: "Not Tested" }] } });
    await expect(saveRemarks(C, [{ id: "TC-001", developerRemarks: "Unauthorized" }], 1)).rejects.toMatchObject({ code: "42501" });
    await expect(as(null, () => db.query("select public.save_qa_developer_remarks('[]', 1, $1::uuid)", [A]), "anon")).rejects.toThrow();
  });

  it("allows attachment previews but rejects Developer uploads and deletes", async () => {
    await save(A);
    await join(B, await invite("developer"));
    const path = `${A}/change-1/file-1`;
    await as(A, () => db.query("insert into storage.objects values ('modification-attachments', $1)", [path]));
    const visible = await as(B, () => db.query("select * from storage.objects where name = $1", [path]));
    expect(visible.rows).toHaveLength(1);
    await expect(as(B, () => db.query("insert into storage.objects values ('modification-attachments', $1)", [`${A}/change-1/new`]))).rejects.toThrow();
    await as(B, () => db.query("delete from storage.objects where name = $1", [path]));
    expect((await db.query("select * from storage.objects where name = $1", [path])).rows).toHaveLength(1);
  });

  it("restricts role changes to the owner and enforces changes without changing the revision", async () => {
    await save(A);
    await join(B, await invite("developer"));
    await join(C, await invite("editor"));
    await expect(setRole(B, B, "editor")).rejects.toMatchObject({ code: "42501" });
    await expect(setRole(C, B, "editor")).rejects.toMatchObject({ code: "42501" });
    await expect(setRole(A, B, "owner")).rejects.toThrow();
    await expect(as(B, () => db.query("update public.qa_workspace_members set role = 'editor' where member_id = $1", [B]))).rejects.toThrow();
    await setRole(A, B, "editor");
    expect(await read(B, A)).toMatchObject({ role: "editor", revision: 1 });
    await save(B, fixture(), 1, A);
    await setRole(A, B, "developer");
    await expect(save(B, fixture(), 2, A)).rejects.toMatchObject({ code: "42501" });
    expect(await read(B, A)).toMatchObject({ role: "developer", revision: 2 });
    await as(A, () => db.query("delete from public.qa_workspace_members where member_id = $1", [B]));
    expect(await read(B, A)).toBeNull();
    await expect(saveRemarks(B, [], 2)).rejects.toMatchObject({ code: "42501" });
  });

  it("round-trips modules with their history and keeps older clients saving", async () => {
    const workspace = fixture();
    workspace.modules = [
      {
        id: "module-1",
        projectId: "project-1",
        projectName: "Portal",
        name: "Sales Order",
        description: "Order capture",
        tester: "QA - Jessica",
        testingStartDate: "2026-12-01",
        testingCompletedDate: "2026-12-10",
        qaStatus: "QA Passed",
        deploymentStatus: "Ready for Deployment",
        targetDeploymentDate: "2027-01-15",
        actualDeploymentDate: null,
        remarks: "Ships with the January release",
        signedOffBy: "QA - Jessica",
        signedOffAt: "2026-12-10T02:00:00.000Z",
        history: [
          { id: "event-1", at: "2026-12-10T02:00:00.000Z", by: "QA - Jessica", field: "QA status", from: "For Retesting", to: "QA Passed" },
        ],
      },
    ];
    await save(A, workspace);

    const stored = parseCloudSnapshot(await read(A), true).workspace;
    expect(stored.modules?.[0]).toMatchObject({
      name: "Sales Order",
      qaStatus: "QA Passed",
      deploymentStatus: "Ready for Deployment",
      targetDeploymentDate: "2027-01-15",
      actualDeploymentDate: null,
      signedOffBy: "QA - Jessica",
    });
    expect(stored.modules?.[0].history).toHaveLength(1);

    // A client that predates the Module Tracker sends no modules key at all; its save must work
    // and must not be read as "delete every module".
    const older = { ...workspace };
    delete older.modules;
    await save(A, older, 1);
    expect(parseCloudSnapshot(await read(A), true).workspace.modules).toMatchObject([
      { id: "module-1", name: "Sales Order", history: [{ id: "event-1" }] },
    ]);

    // A client built before the deployment stages were renamed sends an old name. It is stored as
    // the stage that replaced it instead of failing the save on the check constraint.
    workspace.modules![0].deploymentStatus = "Scheduled for Deployment" as never;
    await save(A, workspace, 2);
    expect(parseCloudSnapshot(await read(A), true).workspace.modules?.[0]).toMatchObject({
      deploymentStatus: "Ready for Deployment",
    });

    workspace.modules![0].name = "   ";
    await expect(save(A, workspace, 3)).rejects.toThrow(/module needs a name/);
    expect(parseCloudSnapshot(await read(A), true).revision).toBe(3);
  });

  it("round-trips remarks and preserves them when an older editor omits the field", async () => {
    const workspace = fixture();
    workspace.tests[0].developerRemarks = "Developer notes";
    await save(A, workspace);
    delete workspace.tests[0].developerRemarks;
    workspace.tests[0].expected = "Updated QA expectation";
    await save(A, workspace, 1);
    expect(parseCloudSnapshot(await read(A), true).workspace.tests[0]).toMatchObject({ developerRemarks: "Developer notes", expected: "Updated QA expectation" });
    workspace.tests[0].developerRemarks = 123 as never;
    await expect(save(A, workspace, 2)).rejects.toThrow(/remarks must be text/);
    expect(parseCloudSnapshot(await read(A), true).revision).toBe(2);
  });

  it("round-trips every project status through revision-checked saves", async () => {
    const workspace = fixture();
    let revision = 0;
    for (const status of PROJECT_STATUSES) {
      workspace.projects![0].status = status;
      revision = await save(A, workspace, revision);
      expect(parseCloudSnapshot(await read(A), true).workspace.projects![0].status).toBe(status);
    }
  });

  it("defaults old projects and preserves status when an older client omits it", async () => {
    const workspace = fixture();
    delete workspace.projects![0].status;
    expect(workspaceForSave(workspace).projects[0].status).toBe("Not Started");
    await save(A, workspace);
    expect(parseCloudSnapshot(await read(A), true).workspace.projects![0].status).toBe("Not Started");
    workspace.projects![0].status = "In Development";
    await save(A, workspace, 1);
    const payload = workspaceForSave(workspace);
    const { status: _status, ...legacyProject } = payload.projects[0];
    await as(A, () => db.query("select public.save_qa_workspace($1::jsonb, 2, $2::uuid)", [
      JSON.stringify({ ...payload, projects: [{ ...legacyProject, name: "Renamed" }] }), A,
    ]));
    expect(parseCloudSnapshot(await read(A), true).workspace.projects![0]).toMatchObject({
      name: "Renamed", status: "In Development",
    });
  });

  it("rejects invalid project statuses and rolls back the entire save", async () => {
    await save(A);
    for (const status of ["Invalid", null, 123]) {
      const payload = workspaceForSave(fixture());
      await expect(as(A, () => db.query("select public.save_qa_workspace($1::jsonb, 1, $2::uuid)", [
        JSON.stringify({ ...payload, projects: [{ ...payload.projects[0], name: "Must roll back", status }] }), A,
      ]))).rejects.toBeTruthy();
      const saved = parseCloudSnapshot(await read(A), true);
      expect(saved.revision).toBe(1);
      expect(saved.workspace.projects![0]).toMatchObject({ name: "Portal", status: "Not Started" });
    }
  });

  it("provisions the private attachment bucket and all three Storage policies", async () => {
    expect((await db.query("select * from storage.buckets where id = 'modification-attachments'")).rows).toEqual([
      { id: "modification-attachments", name: "modification-attachments", public: false, file_size_limit: 10485760 },
    ]);
    const policies = await db.query<{ cmd: string }>(
      "select cmd from pg_policies where schemaname = 'storage' and tablename = 'objects' order by cmd",
    );
    expect(policies.rows.map((policy) => policy.cmd)).toEqual(["DELETE", "INSERT", "SELECT"]);
  });

  it("permits owners and members to attach files while isolating unrelated workspaces", async () => {
    await save(A);
    const insert = (user: string, path: string) => as(user, () => db.query(
      "insert into storage.objects(bucket_id, name) values ('modification-attachments', $1)", [path],
    ));
    const ownerPath = `${A}/change-1/owner-file`;
    await insert(A, ownerPath);
    await expect(insert(B, `${A}/change-1/forbidden`)).rejects.toMatchObject({ code: "42501" });
    expect((await as(B, () => db.query("select * from storage.objects"))).rows).toEqual([]);
    await expect(as(null, () => db.query("select * from storage.objects"), "anon")).rejects.toMatchObject({ code: "42501" });

    await join(B, await invite());
    const memberPath = `${A}/change-1/member-file`;
    await insert(B, memberPath);
    expect((await as(B, () => db.query("select name from storage.objects order by name"))).rows).toHaveLength(2);
    await expect(insert(B, `${C}/change-1/forbidden`)).rejects.toMatchObject({ code: "42501" });
    expect((await as(C, () => db.query("delete from storage.objects returning name"))).rows).toEqual([]);
    expect((await as(B, () => db.query("delete from storage.objects returning name"))).rows).toHaveLength(2);
  });

  it("has no JSON columns, enables RLS everywhere, and keeps definer code private", async () => {
    const jsonColumns =
      await db.query(`select table_name, column_name from information_schema.columns
      where table_schema = 'public' and data_type in ('json', 'jsonb')`);
    expect(jsonColumns.rows).toEqual([]);
    const tables = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'",
    );
    expect(tables.rows).toHaveLength(15);
    expect(tables.rows.every((t) => t.relrowsecurity)).toBe(true);
    expect(
      (
        await db.query(`select proname from pg_proc
      where pronamespace = 'public'::regnamespace and prosecdef`)
      ).rows,
    ).toEqual([]);
    const missingIndexes = await db.query(`select c.conname from pg_constraint c
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace and not exists (
        select 1 from pg_index i where i.indrelid = c.conrelid and i.indisvalid
        and (i.indkey::smallint[])[0:cardinality(c.conkey)-1] @> c.conkey
      )`);
    expect(missingIndexes.rows).toEqual([]);
  });

  it("revokes client execution of the optional platform RLS event-trigger helper", async () => {
    await db.exec(`create function public.rls_auto_enable() returns event_trigger
      language plpgsql security definer set search_path = '' as $$ begin return; end; $$;
      grant execute on function public.rls_auto_enable() to public, anon, authenticated;`);
    try {
      await db.exec(hardeningMigration);
      expect(
        (
          await db.query(`select
        has_function_privilege('anon', 'public.rls_auto_enable()', 'execute') as anon,
        has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute') as authenticated
      `)
        ).rows,
      ).toEqual([{ anon: false, authenticated: false }]);
    } finally {
      await db.exec("drop function public.rls_auto_enable()");
    }
  });

  it("round-trips all entities, labels, null test timestamps, dates, and row order", async () => {
    const workspace = fixture();
    workspace.projects!.unshift({
      id: "project-2",
      name: "Second",
      department: "Ops",
      developer: "Ben",
    });
    expect(await read(A)).toBeNull();
    expect(await save(A, workspace)).toBe(1);
    expect(parseCloudSnapshot(await read(A), true)).toMatchObject({ workspace, revision: 1 });
    expect(
      (await db.query("select label from public.qa_issue_labels order by display_order")).rows,
    ).toEqual([{ label: "login" }, { label: "regression" }]);
    workspace.tests[0] = {
      ...workspace.tests[0],
      status: "Passed",
      lastRun: "2026-10-31T01:05:00.000Z",
    };
    expect(await save(A, workspace, 1)).toBe(2);
    expect(parseCloudSnapshot(await read(A), true)).toMatchObject({ workspace, revision: 2 });
  });

  it("stores Completed and rejects the former Done status", async () => {
    const workspace = fixture();
    workspace.issues[0].status = "Completed";
    workspace.modifications![0].status = "Completed";
    await save(A, workspace);
    const saved = parseCloudSnapshot(await read(A), true).workspace;
    expect(saved.issues[0].status).toBe("Completed");
    expect(saved.modifications![0].status).toBe("Completed");
    const legacy = structuredClone(workspace) as unknown as { issues: { status: string }[] };
    legacy.issues[0].status = "Done";
    await expect(save(A, legacy as unknown as Workspace, 1)).rejects.toThrow(
      /qa_issues_status_check/,
    );
  });

  it("stores the Error test result, converts saved Failed results, and rejects Failed", async () => {
    const workspace = fixture();
    workspace.tests[0] = { ...workspace.tests[0], status: "Error", lastRun: "2026-12-01T01:00:00.000Z" };
    await save(A, workspace);
    expect(parseCloudSnapshot(await read(A), true).workspace.tests[0].status).toBe("Error");
    const legacy = structuredClone(workspace) as unknown as { tests: { status: string }[] };
    legacy.tests[0].status = "Failed";
    await expect(save(A, legacy as unknown as Workspace, 1)).rejects.toThrow(/qa_test_cases_(status_)?check/);
    // A database still holding Failed results converts them when the migration runs again.
    await db.exec(`
      alter table public.qa_test_cases drop constraint qa_test_cases_status_check;
      alter table public.qa_test_cases drop constraint qa_test_cases_check;
      update public.qa_test_cases set status = 'Failed';
    `);
    await db.exec(errorStatusMigration);
    expect(parseCloudSnapshot(await read(A), true).workspace.tests[0].status).toBe("Error");
  });

  it("stores the dates people enter, leaves missing ones empty, and keeps them ordered", async () => {
    const workspace = fixture();
    await save(A, workspace);
    const empty = parseCloudSnapshot(await read(A), true).workspace.modifications![0];
    expect(empty.requestedAt).toBeUndefined();
    expect(empty.modifiedAt).toBeUndefined();
    workspace.modifications![0] = {
      ...workspace.modifications![0],
      requestedAt: "2026-10-28",
      modifiedAt: "2026-11-01",
    };
    await save(A, workspace, 1);
    expect(parseCloudSnapshot(await read(A), true).workspace.modifications![0]).toMatchObject({
      requestedAt: "2026-10-28",
      modifiedAt: "2026-11-01",
    });
    workspace.modifications![0].modifiedAt = "2026-10-27";
    await expect(save(A, workspace, 2)).rejects.toThrow(/qa_modifications_dates_ordered/);
    expect(parseCloudSnapshot(await read(A), true)).toMatchObject({ revision: 2 });
  });

  it("stores calendar activities as Manila dates and times, and enforces their ranges", async () => {
    const workspace = fixture();
    await save(A, workspace);
    const saved = parseCloudSnapshot(await read(A), true).workspace.calendarEvents!;
    // Wall-clock times are stored as typed, never shifted into or out of an instant.
    expect(saved[0]).toMatchObject({ startTime: "09:00", endTime: "10:30", allDay: false });
    // An all-day activity keeps empty time strings rather than dropping the fields.
    expect(saved[1]).toMatchObject({ allDay: true, startTime: "", endTime: "", projectId: "" });
    expect(
      (
        await db.query<{ start_time: unknown }>(
          "select start_time from public.qa_calendar_events where id = 'activity-2'",
        )
      ).rows[0].start_time,
    ).toBeNull();
    // Deleting one activity leaves the other untouched.
    workspace.calendarEvents = [workspace.calendarEvents![1]];
    expect(await save(A, workspace, 1)).toBe(2);
    expect(parseCloudSnapshot(await read(A), true).workspace.calendarEvents).toEqual(
      workspace.calendarEvents,
    );
    for (const invalid of [
      { ...fixture().calendarEvents![0], endDate: "2026-11-01" },
      { ...fixture().calendarEvents![0], endTime: "08:00" },
      { ...fixture().calendarEvents![0], allDay: true },
      { ...fixture().calendarEvents![0], kind: "Invalid" as never },
    ]) {
      const broken = fixture();
      broken.calendarEvents = [invalid];
      await expect(save(A, broken, 2)).rejects.toMatchObject({ code: "23514" });
    }
    // Every rejected save rolled back, so the stored revision never advanced.
    expect(parseCloudSnapshot(await read(A), true).revision).toBe(2);
  });

  it("round-trips test case attachments and clears them with their record", async () => {
    const workspace = fixture();
    await save(A, workspace);
    expect(parseCloudSnapshot(await read(A), true).workspace.tests[0].attachments).toEqual(
      workspace.tests[0].attachments,
    );

    // Detaching leaves the test case in place with no files.
    const detached = {
      ...workspace,
      tests: [{ ...workspace.tests[0], attachments: [] }],
    };
    await save(A, detached, 1);
    expect(parseCloudSnapshot(await read(A), true).workspace.tests[0].attachments).toEqual([]);
    expect((await db.query("select count(*)::int as n from public.qa_test_case_attachments")).rows[0]).toEqual({ n: 0 });

    // Deleting the record cascades its rows away.
    await save(A, workspace, 2);
    expect((await db.query("select count(*)::int as n from public.qa_test_case_attachments")).rows[0]).toEqual({ n: 1 });
    await save(A, { ...workspace, tests: [] }, 3);
    expect((await db.query("select count(*)::int as n from public.qa_test_case_attachments")).rows[0]).toEqual({ n: 0 });
  });

  it("round-trips attachment metadata, detaches one file, and clears them with their record", async () => {
    const workspace = fixture();
    await save(A, workspace);
    expect(parseCloudSnapshot(await read(A), true).workspace.modifications![0].attachments).toEqual(
      workspace.modifications![0].attachments,
    );
    // A second file on the same record keeps both, in order.
    const second = {
      ...workspace.modifications![0].attachments![0],
      id: "file-2",
      name: "trace.log",
      storedName: "trace.log",
      contentType: "application/gzip",
      encoding: "gzip" as const,
      path: `${A}/change-1/file-2`,
    };
    workspace.modifications![0].attachments = [
      workspace.modifications![0].attachments![0],
      second,
    ];
    await save(A, workspace, 1);
    expect(
      parseCloudSnapshot(await read(A), true).workspace.modifications![0].attachments,
    ).toHaveLength(2);
    // Detaching one file removes only its row.
    workspace.modifications![0].attachments = [second];
    await save(A, workspace, 2);
    expect(parseCloudSnapshot(await read(A), true).workspace.modifications![0].attachments).toEqual([
      second,
    ]);
    // A record with no attachments reads back as an empty list, never a missing field.
    workspace.modifications![0].attachments = [];
    await save(A, workspace, 3);
    expect(parseCloudSnapshot(await read(A), true).workspace.modifications![0].attachments).toEqual(
      [],
    );
    // Deleting the modification cascades its attachment rows away.
    workspace.modifications![0].attachments = [second];
    await save(A, workspace, 4);
    workspace.modifications = [];
    await save(A, workspace, 5);
    expect((await db.query("select * from public.qa_modification_attachments")).rows).toEqual([]);
    // An unknown encoding is rejected by the check constraint, rolling the whole save back.
    const broken = fixture();
    broken.modifications![0].attachments![0].encoding = "rar" as never;
    await expect(save(A, broken, 6)).rejects.toMatchObject({ code: "23514" });
    expect(parseCloudSnapshot(await read(A), true).revision).toBe(6);
  });

  it("updates and deletes rows, retains creation timestamps, and preserves history after project deletion", async () => {
    const workspace = fixture();
    await save(A, workspace);
    const before = (await db.query("select created_at, updated_at from public.qa_projects")).rows;
    await save(A, workspace, 1);
    expect((await db.query("select created_at, updated_at from public.qa_projects")).rows).toEqual(
      before,
    );
    workspace.projects = [];
    workspace.issues[0].labels = ["regression"];
    await save(A, workspace, 2);
    const saved = parseCloudSnapshot(await read(A), true).workspace;
    expect(saved.projects).toEqual([]);
    expect(saved.issues[0]).toMatchObject({ title: "Portal", labels: ["regression"] });
    expect(saved.issues[0].projectId).toBeUndefined();
    expect(saved.tests[0].projectId).toBeUndefined();
    expect(saved.deployments![0]).toMatchObject({ projectId: "", projectName: "Portal" });
    expect(saved.modifications![0]).toMatchObject({ projectId: "", projectName: "Portal" });
    expect(saved.calendarEvents![0]).toMatchObject({ title: "Sprint planning", projectId: "" });
    await save(A, emptyWorkspace(), 3);
    expect((await db.query("select * from public.qa_issue_labels")).rows).toEqual([]);
    expect(parseCloudSnapshot(await read(A), true).workspace).toEqual(emptyWorkspace());
  });

  it("rejects stale revisions and atomically rolls back a failed late-table write", async () => {
    await save(A);
    await expect(save(A, fixture(), 0)).rejects.toMatchObject({ code: "40001" });
    await expect(save(A, fixture(), 5)).rejects.toMatchObject({ code: "40001" });
    const broken = fixture();
    broken.projects![0].name = "Must roll back";
    broken.deployments![0].status = "Invalid" as never;
    await expect(save(A, broken, 1)).rejects.toMatchObject({ code: "23514" });
    expect(parseCloudSnapshot(await read(A), true)).toMatchObject({
      workspace: fixture(),
      revision: 1,
    });
    await expect(save(B, broken)).rejects.toMatchObject({ code: "23514" });
    expect(await read(B)).toBeNull();
  });

  it("rejects cross-workspace foreign keys and invalid test execution states", async () => {
    const other = fixture();
    other.projects![0].id = "private-project";
    other.issues = [];
    other.tests = [];
    other.modifications = [];
    other.deployments = [];
    other.calendarEvents = [];
    await save(B, other);
    await save(A);
    const badLink = workspaceForSave(fixture());
    badLink.issues[0].projectId = "private-project";
    await expect(
      as(A, () =>
        db.query("select public.save_qa_workspace($1::jsonb, 1, $2::uuid)", [
          JSON.stringify(badLink),
          A,
        ]),
      ),
    ).rejects.toMatchObject({ code: "23503" });
    const invalidTest = fixture();
    invalidTest.tests[0].status = "Passed";
    await expect(save(A, invalidTest, 1)).rejects.toMatchObject({ code: "23514" });
    expect(parseCloudSnapshot(await read(A), true).revision).toBe(1);
  });

  it("denies anonymous access, unrelated accounts, and direct writes even by the owner", async () => {
    await save(A);
    expect(await read(B, A)).toBeNull();
    await expect(save(B, fixture(), 1, A)).rejects.toMatchObject({ code: "42501" });
    await expect(
      as(null, () => db.query("select * from public.qa_projects"), "anon"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      as(null, () => db.query("select public.read_qa_workspace($1::uuid)", [A]), "anon"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      as(A, () => db.query("update public.qa_projects set name = 'Bypass'")),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      as(B, () =>
        db.query(
          "insert into public.qa_workspace_members(workspace_owner, member_id, member_email) values ($1, $2, 'fake')",
          [A, B],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      as(null, () =>
        db.query("select public.save_qa_workspace($1::jsonb, 1, $2::uuid)", [
          JSON.stringify(workspaceForSave(fixture())),
          A,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("rejects incomplete snapshots and malformed labels without deleting saved records", async () => {
    await save(A);
    const payload = workspaceForSave(fixture());
    const { projects: _projects, ...incomplete } = payload;
    for (const invalid of [
      incomplete,
      { ...payload, issues: [{ ...payload.issues[0], labels: [123] }] },
      { ...payload, issues: [{ ...payload.issues[0], labels: null }] },
    ]) {
      await expect(
        as(A, () =>
          db.query("select public.save_qa_workspace($1::jsonb, 1, $2::uuid)", [
            JSON.stringify(invalid),
            A,
          ]),
        ),
      ).rejects.toMatchObject({ code: "22023" });
    }
    expect(parseCloudSnapshot(await read(A), true)).toMatchObject({
      workspace: fixture(),
      revision: 1,
    });
  });

  it("allows invited members to edit and removes access immediately after removal", async () => {
    await save(A);
    await join(B, await invite());
    expect(parseCloudSnapshot(await read(B, A), false).workspace).toMatchObject(fixture());
    expect(await read(C, A)).toBeNull();
    const changed = fixture();
    changed.projects![0].department = "Team QA";
    expect(await save(B, changed, 1, A)).toBe(2);
    await expect(
      as(B, () => db.query("select public.create_qa_workspace_invite()")),
    ).rejects.toThrow("Save your workspace");
    expect((await as(B, () => db.query("select * from public.qa_workspace_invites"))).rows).toEqual(
      [],
    );
    await as(A, () =>
      db.query("delete from public.qa_workspace_members where member_id = $1::uuid", [B]),
    );
    expect(await read(B, A)).toBeNull();
    await expect(save(B, changed, 2, A)).rejects.toMatchObject({ code: "42501" });
    await save(B, emptyWorkspace());
    expect(parseCloudSnapshot(await read(B), true).workspace).toEqual(emptyWorkspace());
  });

  it("records the QA who created a test case or modification and never rewrites it", async () => {
    const authored = fixture();
    authored.tests[0].qa = "Jessica Libre";
    authored.modifications![0].qa = "Jessica Libre";
    expect(await save(A, authored)).toBe(1);
    const stored = parseCloudSnapshot(await read(A), true).workspace;
    expect(stored.tests[0].qa).toBe("Jessica Libre");
    expect(stored.modifications![0].qa).toBe("Jessica Libre");
    // The name is a display snapshot; the caller's own identity is stamped from auth.uid().
    const identities = async () =>
      (
        await as(A, () =>
          db.query<{ created_by: string | null }>(`
            select created_by from public.qa_test_cases
            union all select created_by from public.qa_modifications`),
        )
      ).rows.map((row) => row.created_by);
    expect(await identities()).toEqual([A, A]);

    // A teammate editing the record keeps the original attribution, whatever they send.
    await join(B, await invite());
    const claimed = parseCloudSnapshot(await read(B, A), false).workspace;
    claimed.tests[0].qa = "Kerekn";
    claimed.tests[0].suite = "Sign in";
    claimed.modifications![0].qa = "Kerekn";
    expect(await save(B, claimed, 1, A)).toBe(2);
    const after = parseCloudSnapshot(await read(B, A), false).workspace;
    expect(after.tests[0].suite).toBe("Sign in");
    expect(after.tests[0].qa).toBe("Jessica Libre");
    expect(after.modifications![0].qa).toBe("Jessica Libre");
    expect(await identities()).toEqual([A, A]);

    // Records saved without a QA stay blank rather than being attributed by guesswork.
    expect(await save(B, fixture(), 2, A)).toBe(3);
    const blank = parseCloudSnapshot(await read(A), true).workspace;
    expect(blank.tests[0].qa).toBe("Jessica Libre");
    await expect(
      save(A, { ...fixture(), tests: [{ ...fixture().tests[0], id: "TC-002", qa: 7 as never }] }, 3),
    ).rejects.toThrow("QA name must be text");
  });

  it("names joined workspaces after their owner, only for current members", async () => {
    const names = (id: string | null, role?: string) =>
      as(id, async () => (await db.query("select * from public.list_qa_workspace_names()")).rows, role);
    await db.query("update auth.users set email = 'ana@example.test' where id = $1", [A]);
    await save(A);
    await join(B, await invite());
    expect(await names(B)).toEqual([{ workspace_owner: A, owner_name: "ana" }]);
    await db.query(`update auth.users set raw_user_meta_data = '{"full_name":" Ana Cruz "}' where id = $1`, [A]);
    expect(await names(B)).toEqual([{ workspace_owner: A, owner_name: "Ana Cruz" }]);
    expect(await names(A)).toEqual([]);
    expect(await names(C)).toEqual([]);
    await expect(names(null, "anon")).rejects.toMatchObject({ code: "42501" });
    await as(A, () => db.query("delete from public.qa_workspace_members where member_id = $1", [B]));
    expect(await names(B)).toEqual([]);
  });

  it("rotates, expires, and disables invite codes without removing existing members", async () => {
    await save(A);
    const first = await invite();
    await join(B, first);
    const second = await invite();
    expect(second).not.toBe(first);
    await expect(join(C, first)).rejects.toThrow("invalid or expired");
    await db.exec(
      "update public.qa_workspace_invites set created_at = now() - interval '8 days', expires_at = now() - interval '1 day'",
    );
    await expect(join(C, second)).rejects.toThrow("invalid or expired");
    const third = await invite();
    await as(A, () => db.query("delete from public.qa_workspace_invites"));
    await expect(join(C, third)).rejects.toThrow("invalid or expired");
    expect(parseCloudSnapshot(await read(B, A), false).revision).toBe(1);
  });

  it("cascades account deletion through owned records and memberships", async () => {
    await save(A);
    await join(B, await invite());
    await db.query("delete from auth.users where id = $1", [A]);
    expect((await db.query("select * from public.qa_workspaces")).rows).toEqual([]);
    expect((await db.query("select * from public.qa_workspace_members")).rows).toEqual([]);
    expect((await db.query("select * from public.qa_issues")).rows).toEqual([]);
    expect((await db.query("select * from public.qa_issue_labels")).rows).toEqual([]);
    await db.query("insert into auth.users values ($1)", [A]);
  });
});

describe("relational transport", () => {
  it("resolves the same oldest shared calendar for an owner and Editor with overlapping teams", async () => {
    const resolutions: URL[] = [];
    const client = createClient("https://vexa.example", "sb_publishable_test", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: async (input) => {
          const url = new URL(String(input));
          const member = url.searchParams.get("member_id");
          const owner = url.searchParams.get("workspace_owner");
          if (url.pathname.endsWith("/qa_workspace_members")) {
            const existing = owner === `eq.${A}` || member === `eq.${C}`
              ? [{ workspace_owner: A }]
              : owner === `eq.${C}` ? [{ workspace_owner: C }] : [];
            return Response.json(existing);
          }
          resolutions.push(url);
          return Response.json([{ user_id: A }]);
        },
      },
    });

    await expect(readTeamCalendarWorkspace(client, A, "Ana")).resolves.toMatchObject({ owner: A });
    await expect(readTeamCalendarWorkspace(client, C, "Cy")).resolves.toMatchObject({ owner: A });
    await expect(readTeamCalendarWorkspace(client, B, "Ben")).resolves.toEqual({ owner: B, label: "Ben" });
    expect(resolutions.map((url) => url.searchParams.get("user_id"))).toEqual([
      `in.(${A})`,
      `in.(${A},${C})`,
    ]);
    expect(resolutions[1].searchParams.get("order")).toBe("created_at.asc,user_id.asc");
    expect(resolutions[1].searchParams.get("limit")).toBe("1");
  });

  it("labels joined workspaces by owner name and falls back when names are unavailable", async () => {
    const labels = async (names: () => Response) => {
      const client = createClient("https://vexa.example", "sb_publishable_test", {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: {
          fetch: async (input) =>
            String(input).includes("/rpc/list_qa_workspace_names")
              ? names()
              : Response.json([{ workspace_owner: A }]),
        },
      });
      return (await listSharedWorkspaces(client, B)).map(({ label }) => label);
    };
    expect(await labels(() => Response.json([{ workspace_owner: A, owner_name: "Ana" }]))).toEqual(["QA-ANA"]);
    expect(await labels(() => Response.json([{ workspace_owner: A, owner_name: null }]))).toEqual(["Team workspace 10000000"]);
    expect(await labels(() => Response.json({ code: "PGRST202", message: "missing" }, { status: 404 }))).toEqual(["Team workspace 10000000"]);
  });

  function backendWithResponse(data: unknown, status = 200, userId = A) {
    const requests: { url: string; body: Record<string, unknown> }[] = [];
    const roles: string[] = [];
    const client = createClient("https://vexa.example", "sb_publishable_test", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: async (url, init) => {
          requests.push({ url: String(url), body: JSON.parse(String(init?.body)) });
          return new Response(JSON.stringify(data), {
            status,
            headers: { "Content-Type": "application/json" },
          });
        },
      },
    });
    return { backend: relationalBackend(client, A, userId, (role) => roles.push(role)), requests, roles, respond: (next: unknown) => { data = next; } };
  }

  it("uses the remarks-only RPC for developers and refreshes roles even at the same revision", async () => {
    const transport = backendWithResponse({ workspace: fixture(), revision: 2, role: "developer" }, 200, B);
    await transport.backend.read();
    expect(transport.roles).toEqual(["developer"]);
    transport.respond(3);
    await transport.backend.save(fixture(), 2);
    expect(transport.requests[1]).toEqual({
      url: "https://vexa.example/rest/v1/rpc/save_qa_developer_remarks",
      body: { payload: [{ id: "TC-001", developerRemarks: "" }], expected_revision: 2, workspace_owner: A },
    });
    transport.respond({ workspace: fixture(), revision: 3, role: "editor" });
    await transport.backend.read();
    transport.respond({ workspace: fixture(), revision: 3, role: "developer" });
    await transport.backend.read();
    expect(transport.roles).toEqual(["developer", "editor", "developer"]);
  });

  it("fails closed when a shared workspace role cannot be verified", async () => {
    for (const role of [undefined, "owner", "invalid"]) {
      const transport = backendWithResponse({ workspace: fixture(), revision: 1, role }, 200, B);
      await expect(transport.backend.read()).rejects.toThrow(/verify workspace permissions/);
    }
  });

  it("calls the relational read/save RPCs through the real Supabase HTTP client", async () => {
    const reader = backendWithResponse({ workspace: fixture(), revision: 2 });
    expect(await reader.backend.read()).toEqual({ workspace: fixture(), revision: 2 });
    expect(reader.requests).toEqual([
      {
        url: "https://vexa.example/rest/v1/rpc/read_qa_workspace",
        body: { workspace_owner: A },
      },
    ]);
    const writer = backendWithResponse(3);
    expect(await writer.backend.save(fixture(), 2)).toBe(3);
    expect(writer.requests).toEqual([
      {
        url: "https://vexa.example/rest/v1/rpc/save_qa_workspace",
        body: { payload: workspaceForSave(fixture()), expected_revision: 2, workspace_owner: A },
      },
    ]);
  });

  it("preserves conflict SQLSTATE and only treats transient read errors as retryable", async () => {
    const conflict = backendWithResponse({ code: "40001", message: "Workspace changed" }, 409);
    await expect(conflict.backend.save(fixture(), 2)).rejects.toMatchObject({ code: "40001" });
    const unavailable = backendWithResponse({ message: "Service unavailable" }, 503);
    await expect(unavailable.backend.read()).rejects.toMatchObject({ retryable: true });
    const denied = backendWithResponse({ code: "42501", message: "Access denied" }, 403);
    await expect(denied.backend.read()).rejects.toMatchObject({ retryable: false });
    const invalidRevision = backendWithResponse(null);
    await expect(invalidRevision.backend.save(fixture(), 2)).rejects.toThrow(
      "invalid save revision",
    );
  });

  it("folds legacy department/section fields and removes dangling references without changing local records", () => {
    const workspace = fixture();
    workspace.projects![0].department = "IT";
    workspace.projects![0].section = "QA";
    workspace.issues[0].projectId = "deleted";
    workspace.issues[0].labels = ["login", "", " login ", "regression"];
    const payload = workspaceForSave(workspace);
    expect(payload.projects[0].department).toBe("IT / QA");
    expect(payload.projects[0]).not.toHaveProperty("section");
    expect(payload.issues[0].projectId).toBeNull();
    expect(payload.issues[0].labels).toEqual(["login", "regression"]);
    expect(workspace.projects![0].section).toBe("QA");
    expect(workspace.issues[0].projectId).toBe("deleted");
  });
  it("distinguishes a missing personal workspace from revoked shared access and invalid responses", () => {
    expect(parseCloudSnapshot(null, true)).toEqual({ workspace: emptyWorkspace(), revision: 0 });
    expect(() => parseCloudSnapshot(null, false)).toThrow("access was removed");
    expect(() =>
      parseCloudSnapshot({ workspace: emptyWorkspace(), revision: "bad" }, true),
    ).toThrow("unsupported format");
    expect(() => parseCloudSnapshot({ workspace: {}, revision: 1 }, true)).toThrow(
      "unsupported format",
    );
  });
});
