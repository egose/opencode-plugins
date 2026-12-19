---
name: task-as-you-go
description: Create task files, backlogs, implementation briefs, or remediation plans when requested or required by the repository. Track status, dependencies, agent assignments, acceptance criteria, and verification in existing plans, including those under docs/tasks.
license: Apache-2.0
metadata:
  author: Junmin Ahn
---

# Task as you go

Write enough for someone else to continue the work without the original conversation.

## When to change a task file

- Keep review-only and chat-only requests read-only. A request to document work
  does not authorize implementing it.
- Create a task file only when the user asks to save a task, backlog, brief,
  or plan, or when repository instructions require one.
- During authorized work on an existing plan, update the relevant tasks as the
  facts change. Preserve unrelated edits.
- For untracked implementation requests, do the work directly. Complexity alone
  never requires a new document.

## Location and privacy

Follow the user's location and naming instructions, then repository conventions.
Otherwise use `docs/tasks/YYYYMMDD-HHMMSS-short-task-name.md`. Create the
directory as needed. Generate the local timestamp with `date +%Y%m%d-%H%M%S`
at creation time and use lowercase kebab-case for the name. Keep existing
filenames on updates.

Use repository-relative paths. If a command needs an absolute checkout path,
use `'<repo-root>'` and explain how to replace it. Remove machine-specific paths,
full session IDs, and private session URLs from shared text and copied output.
Use task-local aliases when session identity matters.

## Inspect and prioritize

For a status or evidence update, check the task, its prerequisites, and the
relevant changes or results. Use the steps below for new or revised scope.

1. Read local instructions and check current changes. Establish the requested
   outcome, affected area, and important exclusions.
2. Search relevant task files and plans by outcome, path, or symbol. Update or
   link matching work. Merge symptoms that share a cause and can be verified
   together. Give independently verifiable outcomes separate tasks.
3. Inspect the relevant source, callers, tests, contracts, or documentation.
   Cite paths with symbols or test names where useful. Distinguish reported
   behavior from facts you verified. Drop disproven claims.
4. Order tasks by prerequisites, impact, and urgency. When priorities help,
   explain them briefly using the repository's scale or define the levels used.

Stop when the behavior or question, impact, scope, and verification approach
are clear. Record material gaps in coverage. When uncertainty affects the
choice of fix, write a bounded investigation or name the decision needed.

## Write the task

For a single outcome, this example shows the entire file. Use the project's
actual paths and evidence.

```markdown
# Task DOC-01: Repair the Quickstart link

Status: pending

- Finding: The Quickstart link in `README.md` points to the missing
  `docs/start.md`. The guide moved to `docs/setup.md`.
- Outcome: Update the destination and preserve the Quickstart label.
- Acceptance criteria: Quickstart opens the project setup guide on the
  current branch.
- Verification: Follow Quickstart in the README preview. Compare the destination
  and first heading with `docs/setup.md`.
```

Preserve the format of existing plans. Include priority, ownership, dependencies,
and contract changes only when they affect the work. Omit empty fields.

Match acceptance criteria to the finding:

- **Defect:** Describe the failure and corrected behavior. Cite relevant tests
  and any known coverage gap. Require a regression test that fails before the
  fix and passes afterward where feasible, or explain an alternative check.
- **Improvement:** Define a concrete benefit and behavior to preserve. Require
  measurements for performance claims.
- **Investigation:** Bound the question by paths or experiment. Require an
  evidence-backed answer and recommendation. No code change is needed to
  complete the investigation.

For each implementation task, include the behavior to test in the acceptance
criteria. The implementer writes or updates the relevant tests with the code,
runs the required checks, and reports the results, even when a separate tester
is assigned. If automated coverage is impractical, explain why and specify an
alternative check. Add a [separate tester](references/delegation.md#assign-testing)
only for a distinct verification need or an explicit requirement.

For contract changes, state the current and intended behavior and include the
affected tests, documentation, and release notes as appropriate.

For a new plan with multiple tasks or several assignments on one task, read the
[plan template](templates/task.md). Keep shared context and commands at document level.

For delegated work, record `Agent ID: <id>` for each assignment. Use the ID the
user requested. Otherwise, match the work to a description in the `subagent`
tool's catalog and copy the exact ID. Keep provider, model, and effort in the
OpenCode agent profile.

Read the [delegation guide](references/delegation.md) when planning or executing
assignments and coordinated reviews. Delegate only when authorized by the user
or applicable instructions.

## Status and dependencies

Keep IDs unique within a file. Never renumber or reuse them. For dependencies
in other files, include the repository-relative file link and task ID.
Update the existing status line as work progresses.

| Status        | When to use it                                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `pending`     | Planned, including normal waits for earlier tasks.                                                                            |
| `in_progress` | Work has started, including resolving a failed check.                                                                         |
| `blocked`     | Progress requires intervention or a required check cannot run. Record what is needed, from whom, and what remains unverified. |
| `completed`   | The outcome is delivered, all acceptance criteria are met, and required verification passed with recorded evidence.           |
| `deferred`    | Deliberately postponed. Explain why and record the remaining risk.                                                            |
| `cancelled`   | No longer needed. Record the reason.                                                                                          |

Before starting, confirm every prerequisite is `completed` and its result
supports the work. A deferred or cancelled prerequisite cannot satisfy a
dependency. Explain any decision to remove or replace a prerequisite.

### After an investigation

Record the conclusion separately from the investigation's status. Prefer to
create implementation tasks once the decision is known. For an existing
dependent task, apply the agreed decision:

- **Implement:** Proceed only if the conclusion supports this specific change,
  all other prerequisites are met, and implementation is authorized.
- **Defer:** Mark the dependent task `deferred` and record when to reconsider it.
- **Take no action:** Mark the dependent task `cancelled` and cite the conclusion.

If a maintainer still needs to decide, keep the dependent task `blocked` and
record the open question. The investigation itself can be `completed`.

## Verification and evidence

Choose checks from repository instructions, package scripts, and CI. Honor
mandatory checks and match additional checks to the change. Documentation
may need only content, link, and formatting review.

During planning, list proposed checks with working directories and prerequisites.
Run focused checks only to resolve material uncertainty. Keep actual baseline
results separate from planned verification.

During execution, append concise evidence to the task:

- What changed or what the investigation established.
- Which checks ran, where, against which revision or worktree state, and the results.
- Any failed or unavailable check, the relevant output or reason, and what remains.

Only attribute a failure to the baseline with supporting evidence. Rerun affected
checks when later edits invalidate earlier results. Preserve required checks
even when they fail or cannot run.

For example, after verifying `DOC-01`, set its status to `completed` and append
the observed result:

```markdown
- Changed: Updated the link in `README.md` to `docs/setup.md`.
- Verified: In the working tree's README preview, Quickstart opened
  `docs/setup.md` with the heading “Project setup”. The label was unchanged.
```

## Maintain the record

- **Resume or hand off:** Reread the task and inspect actual changes. Record
  remaining criteria, blockers, and the next action.
- **Discover more work:** Explain additions needed for the current outcome.
  Apply the same search and scope rules to independent follow-ups. Report
  out-of-scope findings without silently expanding the plan.
- **Start a separate objective or release:** If a new file is authorized, link
  related plans in both directions when practical.
- **Resolve or reopen:** Append the resolution without erasing the original
  finding. If acceptance criteria stop holding, reopen the task and explain
  what changed, preserving the earlier evidence.

## Before saving

- Can someone act on each task without the conversation?
- Does each finding have a source or a clearly stated question?
- Are IDs stable and dependencies resolvable, acyclic, and consistent with decisions?
- Can the proposed checks demonstrate the acceptance criteria?
- Do status, verification, and delegation claims match the evidence?
- Is the document safe to share, including copied output?

After saving, report the exact task file path, task count or grouping, blocking
decisions, checks actually run and their results, and any material limitations.
