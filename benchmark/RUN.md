# TravelGuideBench · Formal runs

Run these commands from an extracted kit outside Git. Use Node 24 and tar. Start with a fresh operator session without personal instructions or project history. Keep accounts, private integrations and previous solutions away from workers. Run `node benchmark/round.mjs list` for city slugs.

Select the track at initialization with `--track discovery` (default) or `--track guided`. Give workers only their assigned directory and exact task. Keep the other brief, evaluator and coordinator instructions out of their context.

## Choose the scope

For one city, start with one empty submission folder. A fresh lead has one 30-minute attempt to build the guide from scratch. Skip shared design and review.

For a collection, ask the selected model to choose how many cities to run concurrently before initialization. Use a separate scheduling session with the same model and effort. Describe available resources, tools, deadlines and the 20 independent city tasks. Record its choice and rationale privately. Set JOBS to its chosen count from 1 to 20. The runner records the count in the manifest. This controls simultaneous cities only.

| Stage | Budget | Starting material |
| --- | ---: | --- |
| Design | 60 min | City roster, unfilled brief and delivery requirements |
| Each city | 30 min | A separate copy of the sealed design and the assigned city brief |
| Review | 60 min | Completed drafts and their city briefs |

Each task gets one attempt. Its lead decides whether and how much to delegate. Subagents share the task’s workspace, model, effort, access restrictions and deadline. Record actual delegation. The 12 hours of aggregate task time exclude scheduling and do not cap tokens or charges.

## Run in an app session

Choose a new output directory outside the kit. Run one initialization command. Replace the quoted model and effort with the actual settings. If unknown, omit both.

```sh
OUT="$(mktemp -d)/round"
node benchmark/round.mjs init "$OUT" session "$MODEL" "$EFFORT" --city singapore
node benchmark/round.mjs init "$OUT" session "$MODEL" "$EFFORT" --track guided --jobs "$JOBS"
```

For a single city set TASK to its slug. For a collection start with design, then run each city slug at the chosen concurrency. After all attempts finish, run refine once.

1. When a lead is ready, run `node benchmark/round.mjs prepare "$OUT" "$TASK"`. The timer starts immediately. Set the lead’s working directory to the printed path. Send TASK.txt verbatim as its entire message. Use a fresh lead for each task. Record any inherited context or wrapper.
2. Stop the lead and its subagents at the deadline. Run `node benchmark/round.mjs seal "$OUT" "$TASK"`. Append `failed` for an interrupted or disqualified task. Never retry. The review may repair incomplete drafts. Failed processes and timeouts stay excluded.
3. After the single attempt or the collection review, run `node benchmark/round.mjs freeze "$OUT"`. Keep failed attempts. A collection needs both a successful design and a successful review.

## Run with a CLI

Use a dedicated authenticated profile without personal configuration, plugins or memory. Verify file access, public research and browser access on an unrelated disposable task. Use the exact model ID and effort, or `default` for an unavailable effort setting. Set TOOL to `codex`, `claude` or `agy`. Choose one init line.

```sh
OUT="$(mktemp -d)/round"
node benchmark/round.mjs init "$OUT" "$TOOL" "$MODEL" "$EFFORT" --track guided --city singapore
node benchmark/round.mjs init "$OUT" "$TOOL" "$MODEL" "$EFFORT" --track discovery --jobs "$JOBS"
node benchmark/round.mjs run "$OUT"
```

The CLI runner starts fresh processes and freezes automatically. Inspect interruptions with `node benchmark/round.mjs status "$OUT"`. The runner skips recorded attempts and refuses to overwrite unfinished ones. A nonzero exit may accompany a freeze with failures. Check frozen.json for eligibility.

## Protect the comparison

Match tools, machine resources, effort and network access. Record tool versions, kit revision, chosen concurrency, timing, token usage when available, isolation, failures and deviations. Report unknowns and exclude unverifiable or exposed runs from independent scores.

Separate directories discourage accidental reads. They do not isolate the filesystem, cached conversations or accounts. Restrict each lead and its delegates to their task. Keep credentials and publication tools out of reach. Use a clean browser. Allow public research and block known solution domains where possible. Stop and record prior exposure. Never send review results back to writers.

## Return the results privately

After all workers stop, run `node benchmark/handoff.mjs "$OUT"` on a frozen run. Save the private archive outside temporary storage. Record the printed manifest hash separately. Keep original attempts, logs and snapshots private. A successful single-city run also produces a local guide/ folder. Serve it over HTTP for features such as data fetching.

The archive preserves the submitted placeholders. After independent review, render a copy with the kit’s renderGuide function in preview.mjs. Check the visible notice, prompt, navigation, asset permissions and actual behavior before publication. Record any withheld assets separately. Never edit the frozen submission.
