# Multi-task plan template

Use one document per objective. Replace the placeholders, omit unused fields,
and repeat the task section for each independently verifiable outcome.

```markdown
# <Objective>

<Expected result, scope, and important exclusions.>

## Shared context

- Evidence: <inspected paths, findings, and material limits on coverage>
- Baseline: <checks actually run and results, if available>
- Checks: <named commands or review procedures, working directories, prerequisites>
- Done when: <observable result across tasks>

## Task AREA-01: <Action>

Status: pending

Agent ID: <exact subagent ID for delegated work>

- Finding: <current behavior or question, impact, and source>
- Outcome: <required result and constraints>
- Acceptance criteria: <observable outcome and required test coverage, or evidence that answers the question>
- Verification: <tests and checks the assignee must run, or a shared check name>
```

Omit `Agent ID:` for work handled directly. Keep a routine fix and its
regression test in one assignment. For multiple assignments on one task,
replace the single field with one row per assignment. For example, pagination
may need an independent API check beyond the implementer's unit tests. Use
these IDs only if available:

```markdown
| Assignment                                              | Agent ID      | Start when                 |
| ------------------------------------------------------- | ------------- | -------------------------- |
| Add pagination and unit tests for empty and final pages | `implementer` | Prerequisites are complete |
| Test for skipped or duplicate IDs across API requests   | `tester`      | Implementation checks pass |
| Review the API contract and test results                | `reviewer`    | API checks pass            |
```

Add other fields next to the task's status only when they affect execution:

- `Kind:` defect, improvement, or investigation, if the distinction needs emphasis.
- `Priority:` level and rationale when tasks compete for attention.
- `Dependencies:` prerequisite IDs and any decision required before starting.
- `Owner:` assigned person or role and the files they own. Label proposed roles as suggestions.
- `Contract change:` current and intended behavior, affected consumers, and compatibility requirements.

As work proceeds, append results to the relevant task. Record a shared check once
and reference it from the tasks it covers.
