---
name: task-file-cleanup
description: Review or clean up committed task files, implementation plans, and remediation backlogs. Use when reconciling stale records with evidence, consolidating duplicates, archiving completed work, or removing obsolete task documents.
license: Apache-2.0
metadata:
  author: Junmin Ahn
---

# Task file cleanup

Keep unfinished work discoverable and preserve the evidence behind past decisions.

## Scope and shared rules

- Work only in the requested repositories. Ask if the target is unclear. Keep each repository's
  conventions, evidence, and report separate.
- Keep reviews read-only. A cleanup request authorizes focused document edits. Product changes
  require separate authorization.
- Read local instructions and archive conventions. Check the worktree and preserve concurrent edits.

Use [task-as-you-go](../task-as-you-go/SKILL.md) for task creation and updates, status,
dependencies, verification evidence, paths, and privacy. Read it if absent from context.
If unavailable, follow local conventions and flag unresolved decisions. Keep routine cleanup
reports in the response. Apply the companion's creation rules to any follow-up tasks.

## Inventory

Start with Git-tracked files in established task locations, usually `docs/tasks/`, and any
specified backlog or archive paths. Exclude unrelated, generated, and vendored documents unless
requested. For a large backlog, bound the review by objective, directory, or date range.

- Record the file, task ID, original status, evidence, proposed action, and reason for each candidate.
- Use the companion's [six statuses](../task-as-you-go/SKILL.md#status-and-dependencies).
  Preserve ambiguous legacy labels such as `active` when the evidence cannot distinguish
  `pending` from `in_progress`. Keep cleanup actions separate from task status.
- Locate inbound references in tasks, indexes, roadmaps, and documentation before proposing moves
  or removal. Consult focused Git history when intent matters. Age alone never justifies deletion.

## Reconcile each task

- Compare the original criteria and completion notes with relevant code, tests, docs, and history.
  Trace renamed or replaced files. Stop when the evidence supports a cleanup decision.
- Distinguish historical reports, current observations, and checks run now. Require evidence of
  the outcome and required verification before changing status to `completed`. If historical
  evidence is missing, preserve the record and note the uncertainty.
- Reopen only when a still-applicable criterion demonstrably fails. If an intentional change
  superseded the requirement, link the decision that explains it.
- Check that each prerequisite supplied the result its dependents need. A `deferred` or `cancelled`
  prerequisite remains unsatisfied. Explain any removal or replacement of a dependency.
- Preserve an investigation's conclusion even when no code changed. Apply the companion's
  [investigation rules](../task-as-you-go/SKILL.md#after-an-investigation) to dependent work.
  Distinguish an agreed decision to implement, defer, or take no action from a recommendation
  awaiting approval. In the latter case, dependent implementation stays `blocked`.

## Choose the smallest useful action

| Action      | When and how                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep        | Default for useful history and ongoing work. Preserve existing formats, including short tasks.                                                    |
| Amend       | Correct status, links, or evidence. Preserve the original finding and append a dated correction.                                                  |
| Consolidate | Compare requirements and acceptance criteria. For duplicates, choose one record, preserve dependencies and evidence, and link superseded records. |
| Archive     | Move completed or superseded history only under an established or agreed archive policy.                                                          |
| Remove      | Confirm deletion is authorized and the document is redundant or disposable. Preserve unique information elsewhere first.                          |

Keep mixed-status files intact unless splitting preserves all task IDs, history, dependencies,
and unfinished work. Link both parts to each other. If preservation is outside scope, retain the
source and report the decision needed. Never assume untracked or modified files are disposable.

## Apply focused changes

Preserve task IDs and creation timestamps. Every cross-document task reference needs a
repository-relative file link and task ID. Repair inbound links, anchors, indexes, and dependencies
after a move, consolidation, or removal. Leave a forwarding record for known external links.

For substantive decisions, generate the actual review date and append a short note. Omit unused
fields and leave unchanged files unstamped.

```markdown
Review: YYYY-MM-DD

- Action: <decision and reason>
- Evidence: <source, test, commit, or replacement task>
- Verification: <checks run and results, or reason skipped>
- Remaining work: <task reference or unresolved question>
```

Apply the companion's privacy rules to reviewed excerpts and reports. Preserve the meaning of
redacted evidence. Redaction leaves Git history intact. Report confirmed credential exposures
separately; ordinary cleanup excludes credential rotation and session deletion. Do not commit,
push, or rewrite history without an explicit request.

## Verify and report

- Review the diff for unintended edits, lost evidence, and unfinished work. Confirm each move,
  merge, or removal has a documented reason and that shared text is safe to publish.
- Check changed links and anchors, dependency outcomes, and task identities. Ensure changes
  introduce no dependency cycles.
- Run mandatory repository checks and applicable Markdown or link checks. Run focused product
  checks only to resolve material uncertainty about a task's status.

Report coverage and unreviewed areas, file decisions and reasons, outstanding work, checks run
with their working directories and results, and limitations. Separate applied changes from proposals.
