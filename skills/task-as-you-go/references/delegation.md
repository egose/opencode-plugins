# Delegating tracked work

## Plan the handoffs

- Check each `Agent ID` against the available subagents. If a requested ID is
  missing or no agent fits, report the gap. Never invent an ID or substitute
  another agent without approval.
- Honor requested order, session isolation, and reviewer independence. If a
  requirement cannot be met, report the limitation before proceeding.
- For parallel analysis, divide the investigation by question or subsystem.
  Ask each agent for inspected sources, impact, uncertainties, related tasks,
  and a way to verify the finding.
- Have one coordinator merge duplicate findings and maintain the shared file.
  Distinguish suggested assignments from work that actually ran.

For workspace setup, see the [recommended agent profiles](agent-profiles.md).
Use the IDs available in the current workspace when assigning work.

## Assign testing

For a routine fix, give the implementer the code and its regression test in
one assignment. Include the relevant test files in their scope and ask for
the checks they ran and the results. Keep that responsibility with the
implementer if you also assign a tester.

Give a separate tester a specific question to answer independently, such as
whether two components work together, an edge case is missing, or an end-to-end
flow meets the acceptance criteria. State what the tester should verify beyond
the implementer's checks. A task solely about missing coverage can go directly
to the tester.

Ask the tester to report production defects with a failing test or reproduction
steps. Route the fix back to the implementer and repeat the affected checks
before accepting the change.

## Choose what can run together

Start with an ordered list. Use waves only when a group must finish before
another group can start.

Run independent assignments in parallel when the requested order permits it
and all of these hold:

- Each assignment can proceed independently of the others' results and decisions.
- Their edits do not conflict, including changes to generated files.
- Their test and build commands can run concurrently without interfering.

Identify shared files, build outputs, and other contested resources. Sequence
the affected edits or commands. Use a shared check after a wave when it tests
how the changes work together.

## Launch assignments

Recording an assignment does not authorize a launch. Once delegation is
authorized, check that prerequisites are complete and the recorded agent is
still available. If the agent is unavailable, pause that assignment and
report the blocker.

Call `subagent` once per ready assignment:

- Set `agent` to the recorded `Agent ID` and give the task a short `description`.
- Include the task file path and IDs, scope, permitted files, exclusions,
  prerequisites, acceptance criteria, required checks, and expected evidence
  in the `prompt`. Each child starts with fresh context.
- Omit `model` so OpenCode uses the profile's configured provider, model, and
  effort variant. A profile without a model inherits the parent's selection.
  Override it only when the user explicitly requests a model or variant.
- Omit `sessionID` to start a fresh child for each assignment, even when two
  assignments use the same agent ID. Use the returned `sessionID` only for
  follow-ups on that assignment and keep it out of the task file.

## Reconcile results

The coordinator compares each report with the actual changes and verification
evidence before updating status. Record verified execution order and independent
review when they matter to the request.

End a large delegated plan with an integration review by someone other than the
main implementer. Check the combined result against the acceptance criteria,
contracts, and documentation. Confirm required integration checks and any
consumer or packaged-artifact checks. Record unresolved issues, deferred work,
and remaining risks.
