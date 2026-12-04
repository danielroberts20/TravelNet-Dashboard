# CONTEXT.md

Short context for Claude and other AI tools working in this repository. The full reference is in the TravelNet
repository's `CONTEXT.md` (system map, working agreements, production safety, privacy, testing patterns, docs system).
Read that file first; this one only repeats the rules that matter most here.

## The docs rule
Read the relevant pages of the private docs repo before changing a feature, and update them in the same piece of work.
A feature is not done until its docs PR exists and is linked to the code PR. Say which pages changed in the PR text, or
"no docs impact" with the reason. State only what you verified; mark undeployed changes "deploys pending" and replace it
with a verified stamp after checking the running system.

## Safety
- The deploy folders are bind-mounted into containers: keep them on `main`, `git pull` before a rebuild, and verify what is
  actually running.
- Never run a full test suite or a full dependency install on the production Pi; run targeted tests at low priority.
- Public repository: never commit secrets, private addresses or hostnames, real coordinates or amounts.
- Wait for "go" before building, "commit and open PR" before committing, and "merge" before merging. Check CI first.
