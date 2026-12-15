# TravelGuideBench · Formal runs

This directory is sufficient on its own. Use Node 24 on macOS, Linux or WSL. Start with a fresh app session, an empty workspace and no project or personal guidance. Keep each configuration separate. Do not attach historical conversations, site access or private integrations. The runner requires no package install or Git history.

Choose the scope at initialization. Run `node benchmark/round.mjs list` for the supported slugs. Match the model, effort, tools and limits when comparing runs within one mode. Wall-clock budgets do not cap token costs.

## Single city

Use one new worker, one empty submission folder and one 30-minute attempt. The worker handles design, research and implementation together. Skip the shared design, remaining cities and refinement. Use the exact city slug for prepare and seal. In a dropdown session, start with these commands.

```sh
OUT="$(mktemp -d)/round"
CITY=singapore
node benchmark/round.mjs init "$OUT" session --city "$CITY"
node benchmark/round.mjs prepare "$OUT" "$CITY"
```

Append model and effort immediately after session when known. The timer starts at prepare. Give a fresh worker only the printed directory and the exact TASK.txt as its entire user message. Record any wrapper or inherited context, stop the worker by the deadline and collect only submission/. Run these commands once the worker finishes.

```sh
node benchmark/round.mjs seal "$OUT" "$CITY"
node benchmark/round.mjs freeze "$OUT"
```

Append failed to seal for an interrupted or disqualified task. Freeze failed attempts for private records and report the failure. No retries. A successful freeze is ready for the handoff command below.

For an authenticated CLI instead, use the selected tool, model and effort. This example runs just one city and freezes automatically.

```sh
OUT="$(mktemp -d)/round"
node benchmark/round.mjs init "$OUT" codex "$CODEX_MODEL" high --city singapore
node benchmark/round.mjs run "$OUT"
```

For claude or agy, substitute the matching tool and model as shown in the CLI section. Accept a quoted name such as "Mexico City" or its slug mexico-city at initialization. Stop on an unknown city.

## Full collection

The coordinator runs three phases continuously. Every worker gets one autonomous attempt. It can research, prototype and test within its limit. Keep machine resources, usable tools, internet access and city concurrency equivalent across configurations. Record any differences. Time is wall-clock, with 12 aggregate hours maximum per configuration. Provider charges and token limits are separate.

| Task | Budget | Starting material |
| --- | ---: | --- |
| design | 60 min | Full city list, unfilled brief and interface contract. No sample guide. |
| Each of 20 city slugs | 30 min each | A fresh copy of this model's sealed design and the assigned city brief. |
| refine | 60 min | This run's completed city drafts and their briefs. One collection-wide review. |

There is no first city. The design worker may prototype using any cities it chooses. Keep each city's source prompt unchanged during review. The visible prompt is always the exact city brief. Preserve the separate design and refinement tasks in the run record.

### Full collection in a dropdown session

In the extracted directory, choose a fresh output path outside the kit. Set OUT to that path. Run in the same private operator environment throughout.

```sh
OUT="$(mktemp -d)/round"
node benchmark/round.mjs init "$OUT" session
node benchmark/round.mjs prepare "$OUT" design
```

Append quoted model and effort to the init command if the host exposes them. Otherwise the run records unknown. Record the actual selection, application version, available tools, worker isolation, kit revision, concurrency, timing, failures and evidence separately in operator notes. Never infer missing values. Unverified settings are not independently scored.

- The timer starts on prepare. The sole output line is a new working directory. Give a fresh, non-forked worker that directory only. Set its working directory externally where possible and send the exact contents of TASK.txt as its entire user message. With file-only delegation, direct the worker to its assigned TASK.txt, record the wrapper and any inherited instructions, and disclose this deviation. Do not send the coordinator's history.
- Stop the worker at its deadline. Return only its submission/ if it ran elsewhere. Run `node benchmark/round.mjs seal "$OUT" design`. Append `failed` to seal for an interrupted or disqualified attempt. Keep the original. No human checkpoint.
- For **every** slug from cities.json, repeat prepare, dispatch and seal with the slug in place of design. Parallelize within available slots and the agreed concurrency. Prepare each job only when a worker is free. Never reuse a worker or prompt one city with another's results.
- Immediately perform the same sequence for `refine`, then run `node benchmark/round.mjs freeze "$OUT"`. Use `node benchmark/round.mjs status "$OUT"` at any time. A structurally incomplete draft can be improved in the single final review. Failed processes, missing submissions and timeouts are excluded. Preserve all results, including failures.

## CLI configuration

The commands below are for all 20 cities. For a single city use the example above. Choose exactly one init line with an authenticated CLI, exact supported model ID, effort and concurrent city count. Use default for unconfigurable effort. A single city worker at a time is the reference for unattended CLI runs. Use a fresh, restricted profile without ambient plugins or instructions. Verify write, research and browser access on a disposable unrelated task before the actual run.

```sh
OUT="$(mktemp -d)/round"
node benchmark/round.mjs init "$OUT" codex "$CODEX_MODEL" high 1
node benchmark/round.mjs init "$OUT" claude "$CLAUDE_MODEL" high 1
node benchmark/round.mjs init "$OUT" agy "$AGY_MODEL" high 1
node benchmark/round.mjs run "$OUT"
node benchmark/round.mjs status "$OUT"
```

Without --city, the run command orchestrates all 22 jobs and freezes the results. Never run all three init lines in one folder. If a process was interrupted, inspect status and preserve started attempts. The runner skips recorded attempts and refuses to overwrite unfinished work. A nonzero exit can accompany a frozen collection with failures. Read frozen.json for per-city eligibility. For full collections, stop if no design or refinement survived. No best-of selection.

## Isolation and integrity

The kit has no implementations or edition catalog. Its coordinator creates randomly named working directories outside the run folder. Separate paths discourage accidental reads. They cannot prevent access to other files, cached conversations, shared accounts or public search results. A fresh container or VM per job, mounting only that task, is stronger. Do not give writers repository credentials, private file connectors or host publication tools. Use a clean browser. Allow public research but exclude known solution domains in network policy when available. Do not browse or search for the benchmark, competitors or published guides.

Keep the output directory and its frozen manifest private. Hashes detect changes when compared with trusted records. They do not sandbox a writer. Capture the manifest hash independently before moving to publication. Record exposure, leaks and tool differences. Never label an exposed submission independent. Keep snapshots before and after review. Do not return the final review to the city agents.


## Return the results privately

After workers exit and freeze succeeds, run `node benchmark/handoff.mjs "$OUT"`. Keep the reported manifest hash separate from collection.tar.gz. A single-city success also produces a local guide/ copy with the original prompt embedded. Preserve its assets and prompt.txt. Serve it locally over HTTP to use features such as data fetching. Keep raw attempts, logs and credentials out of shared files.
