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

- Finding: <current behavior or question, impact, and source>
- Outcome: <required result and constraints>
- Acceptance criteria: <observable behavior or evidence that answers the question>
- Verification: <shared check name or task-specific procedure>
```

Add only the fields that affect execution, next to the task's status:

- `Kind:` defect, improvement, or investigation, if the distinction needs emphasis.
- `Priority:` level and rationale when tasks compete for attention.
- `Dependencies:` prerequisite IDs and any decision required before starting.
- `Owner:` assigned person or role and the files they own. Label proposed roles as suggestions.
- `Contract change:` current and intended behavior, affected consumers, and compatibility requirements.

As work proceeds, append results to the relevant task. Record a shared check once
and reference it from the tasks it covers.
