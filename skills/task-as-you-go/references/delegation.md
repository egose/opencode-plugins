# Delegating tracked work

## Plan the handoffs

- Honor requested order, session isolation, and reviewer independence. If a
  requirement cannot be met, report the limitation before proceeding.
- Give each agent the task file and IDs, scope, files they may change, and any
  exclusions. Point to the prerequisites, acceptance criteria, required checks,
  and evidence expected in the report.
- For parallel analysis, divide the investigation by question or subsystem.
  Ask each agent for inspected sources, impact, uncertainties, related tasks,
  and a way to verify the finding.
- Have one coordinator merge duplicate findings and maintain the shared file.
  Distinguish suggested assignments from work that actually ran.

## Choose what can run together

Start with an ordered list. Use waves only when a group must finish before
another group can start. Keep regression tests with their fixes where practical.

Tasks can run in parallel when all of these hold:

- Each task can proceed independently of the other's results and decisions.
- Their edits do not conflict, including changes to generated files.
- Their test and build commands can run concurrently without interfering.

Identify shared files, build outputs, and other contested resources. Sequence
the affected edits or commands. Use a shared check after a wave when it tests
how the changes work together.

## Reconcile results

The coordinator compares each report with the actual changes and verification
evidence before updating status. Record verified execution order and independent
review when they matter to the request.

End a large delegated plan with an integration review by someone other than the
main implementer. Check the combined result against the acceptance criteria,
contracts, and documentation. Confirm required integration checks and any
consumer or packaged-artifact checks. Record unresolved issues, deferred work,
and remaining risks.
