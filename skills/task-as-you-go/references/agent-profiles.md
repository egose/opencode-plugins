# Recommended agent profiles

Keep the primary agent responsible for the task file, dependencies, and final
acceptance. OpenCode includes `explore` and `general`. The other four profiles
are optional; configure the ones you need in your workspace. Loading the skill
alone leaves your agent catalog unchanged.

| Agent ID      | Typical assignment                              | Model capability                 | Suggested effort |
| ------------- | ----------------------------------------------- | -------------------------------- | ---------------- |
| `explore`     | Locate code, callers, and existing tests        | Fast, accurate tool use          | Low              |
| `architect`   | Compare designs and compatibility constraints   | Reasoning across components      | High             |
| `implementer` | Implement changes, write tests, and run checks  | Code editing and debugging       | Medium           |
| `tester`      | Verify edge cases and integration independently | Test design and failure analysis | Medium           |
| `reviewer`    | Check contracts and identify regressions        | Code review and reasoning        | High             |
| `general`     | Research a question or prepare documentation    | General instruction following    | Medium           |

For a small fix, the implementer can handle the change and regression test
alone. See [Assign testing](delegation.md#assign-testing) for when to add a
tester and the [task template](../templates/task.md) for a worked example.

## Choose a model for each role

Use `/models` in the target workspace to find available chat models. Compare
candidates on the same tasks from your project. For example, measure time to
locate the correct files for `explore`, the share of changes that pass checks
on the first attempt for `implementer`, or known regressions caught and false
positives reported for `reviewer`.

The `model` lines below are commented out so you can use the profiles before
choosing models. Replace each placeholder with an exact `provider/model` ID
and uncomment the line. Keep `#low`, `#medium`, or `#high` only if the model
supports that [variant](https://opencode.ai/docs/models#variants). Otherwise,
choose a supported variant or omit the suffix. An agent without a configured
model inherits the parent session's selection.

## Example opencode.jsonc

Merge the entries you want into [agents](https://opencode.ai/docs/agents) in
your project or global configuration. The primary agent sees each available
subagent's ID and description. Use that ID in the task file, for example
`Agent ID: implementer`. The model and effort stay in the workspace configuration.

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "agents": {
    "explore": {
      // "model": "<provider>/<fast-model>#low",
    },
    "architect": {
      "mode": "subagent",
      // "model": "<provider>/<reasoning-model>#high",
      "description": "Compare designs, trace dependencies, and recommend an implementation approach.",
      "system": "Cite the relevant code, explain trade-offs, and identify compatibility constraints. Leave files unchanged.",
      "permissions": [
        { "action": "edit", "resource": "*", "effect": "deny" },
        { "action": "shell", "resource": "*", "effect": "deny" },
        { "action": "subagent", "resource": "*", "effect": "deny" },
      ],
    },
    "implementer": {
      "mode": "subagent",
      // "model": "<provider>/<coding-model>#medium",
      "description": "Implement features, fixes, and refactors with their tests.",
      "system": "Stay within scope. Write or update tests with the change, run the relevant checks, and report the results even when a tester is assigned.",
      "permissions": [{ "action": "subagent", "resource": "*", "effect": "deny" }],
    },
    "tester": {
      "mode": "subagent",
      // "model": "<provider>/<test-design-model>#medium",
      "description": "Verify acceptance criteria independently and add missing edge-case or integration coverage.",
      "system": "Edit only assigned tests. Run them and report results. Send production defects to the coordinator with a failing test or reproduction steps.",
      "permissions": [{ "action": "subagent", "resource": "*", "effect": "deny" }],
    },
    "reviewer": {
      "mode": "subagent",
      // "model": "<provider>/<code-review-model>#high",
      "description": "Review completed changes for correctness, regressions, and gaps in test coverage.",
      "system": "Check the supplied changes against the acceptance criteria. Report findings by severity with file and line references. Leave files unchanged.",
      "permissions": [
        { "action": "edit", "resource": "*", "effect": "deny" },
        { "action": "shell", "resource": "*", "effect": "deny" },
        { "action": "subagent", "resource": "*", "effect": "deny" },
      ],
    },
    "general": {
      // "model": "<provider>/<general-purpose-model>#medium",
      "description": "Handle research, documentation, and multi-step work outside the specialist roles.",
    },
  },
}
```

The example denies shell access to `architect` and `reviewer`. Include the
relevant diff or changed paths and verification results in the review prompt.
