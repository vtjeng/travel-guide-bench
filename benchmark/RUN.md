# TravelGuideBench · Formal runs

Run these commands from an extracted kit outside Git. Use Node 24 and tar. Start with a fresh operator session without personal instructions or project history. Keep accounts, private integrations and previous solutions away from workers. Run `node benchmark/round.mjs list` for city slugs.

Select the track at initialization with `--track discovery` (default) or `--track guided`. Give workers only their assigned directory and exact task. Keep the other brief, evaluator and coordinator instructions out of their context.

## Who runs the benchmark?

The coordinator is the agent you ask to run the benchmark, or you if you run the commands yourself. The coordinator chooses the requested tool, model, effort, track and scope, starts the runner and returns the files. It never writes, judges or improves the guides. The coordinator may use a different tool from the model under test.

Prefer the CLI workflow. For example, one agent in Codex can run Node to launch fresh Claude CLI workers, or an agent in Claude can launch Codex CLI workers. The selected CLI needs its own authentication. The Node runner sends each lead only its task in a fresh directory. It enforces the timers, collects submissions and writes the JSON records. Each lead may delegate within its task.

Use the app session workflow only when the coordinator can provide independent sessions without inherited history. A subagent that inherits this conversation cannot serve as a fresh lead.

## Choose the scope

For one city, start with one empty submission folder. A fresh lead has one 30-minute attempt to build the guide from scratch. Skip shared design and review.

For a collection, the selected model chooses how many of the 20 cities to run concurrently. The runner records its decision. This count limits simultaneous cities only. It does not cap subagents.

| Stage | Budget | Starting material |
| --- | ---: | --- |
| Design | 60 min | City roster, unfilled brief and delivery requirements |
| Each city | 30 min | A separate copy of the sealed design and the assigned city brief |
| Review | 60 min | Completed drafts and their city briefs |

Each task gets one attempt. Its lead decides whether and how much to delegate. Subagents share the task’s workspace, model, effort, access restrictions and deadline. Record actual delegation. The 12 hours of aggregate task time exclude scheduling and do not cap tokens or charges.

## Run with a CLI

Use a dedicated authenticated profile without personal configuration, plugins or memory. Verify file access, public research and browser access on an unrelated disposable task. Use the exact model ID and effort, or `default` for an unavailable effort setting. Set TOOL to `codex`, `claude` or `agy`. Set MODEL and EFFORT to the requested values. Choose one init line, then run the remaining commands. For a collection, init makes one scheduling call to the selected CLI before the timed tasks unless an external scheduler supplies the model’s decision with --jobs and --jobs-reason. This call may incur charges. It uses a fresh workspace, requests only a count and rationale, and stops on an invalid answer. A single city skips scheduling.

For Codex CLI, set CODEX_HOME to a dedicated benchmark profile and sign in there before initialization. Keep that profile and the private session records available through freeze. The runner uses those records to count delegated work. Do not use your everyday profile.

For Claude Code, sign in with the account you intend to use. The runner disables personal settings, auto memory, skills, session persistence and external MCP servers. The CLI still needs authentication. Managed policies can apply.

For agy, use a fresh private home for each run. The commands below ask agy to store its sign-in token in a file inside that home. Use this option only if local file storage is acceptable. Keep the directory private, outside the kit and run folder. Keep TRAVEL_GUIDE_AGY_HOME set through handoff.

```sh
export TRAVEL_GUIDE_AGY_HOME="$(mktemp -d)"
HOME="$TRAVEL_GUIDE_AGY_HOME" AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy login
```

The runner requests the same file storage for every agy command. It checks the profile for saved conversations, custom guidance, plugins and MCP servers. Each invocation starts a new project in the same dedicated home. Check for cross-task exposure before including results in an independent comparison. Sign out after the run with `HOME="$TRAVEL_GUIDE_AGY_HOME" AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy logout`.

```sh
OUT="$(mktemp -d)/round"
node benchmark/round.mjs init "$OUT" "$TOOL" "$MODEL" "$EFFORT" --track guided --city singapore
node benchmark/round.mjs init "$OUT" "$TOOL" "$MODEL" "$EFFORT" --track discovery
node benchmark/round.mjs run "$OUT"
node benchmark/handoff.mjs "$OUT"
```

The CLI runner starts fresh processes and freezes automatically. Each timed CLI task gets its own temporary preview on 127.0.0.1. Check that the worker can open a local URL in a clean browser before starting. The runner grants no extra shell or browser permissions. Inspect interruptions with `node benchmark/round.mjs status "$OUT"`. The runner skips recorded attempts and refuses to overwrite unfinished ones. A nonzero exit may accompany a freeze with failures. Check frozen.json for eligibility.

## Run in an app session

For a collection, first ask a fresh session of the selected model at the same effort to choose city concurrency. Describe the machine, tools, tasks and deadlines. Set JOBS to the chosen count from 1 to 20 and REASON to its brief, non-sensitive rationale.

Choose a new output directory outside the kit. Run one initialization command. Replace the quoted model and effort with the actual settings. If unknown, omit both.

```sh
OUT="$(mktemp -d)/round"
node benchmark/round.mjs init "$OUT" session "$MODEL" "$EFFORT" --city singapore
node benchmark/round.mjs init "$OUT" session "$MODEL" "$EFFORT" --track guided --jobs "$JOBS" --jobs-reason "$REASON"
```

For a single city set TASK to its slug. For a collection start with design, then run each city slug at the chosen concurrency. After all attempts finish, run refine once.

1. When a lead is ready, run `node benchmark/round.mjs prepare "$OUT" "$TASK"`. The timer starts immediately. Set the lead’s working directory to the printed path. Send TASK.txt verbatim as its entire message. Use a fresh lead for each task. Record any inherited context or wrapper.
2. Stop the lead and its subagents at the deadline. Run `node benchmark/round.mjs seal "$OUT" "$TASK"`. Append `failed` for an interrupted or disqualified task. Never retry. The review may repair incomplete drafts. Failed processes and timeouts stay excluded.
3. After the single attempt or the collection review, run `node benchmark/round.mjs freeze "$OUT"`. Keep failed attempts. A collection needs both a successful design and a successful review.

## Run records

The runner writes round.json at initialization, start.json and result.json for each task, then frozen.json and three private reports at freeze. Each report identifies the frozen manifest by SHA-256.

- concurrency.json records the city count chosen, the scheduling rationale if supplied, machine capacity and peak simultaneous city tasks.
- timing.json records each task’s budget, timestamps, elapsed time, result and hashes.
- usage.json counts timed work. It excludes scheduling, preflight and cache reads from the main total. Output includes reasoning. The runner counts Codex sessions and their descendants, Claude’s per-model totals including cache writes, or agy’s final usage per task. A missing or invalid record makes the total unavailable. A null subagent count means the CLI did not supply a verified count.

Return the three reports privately alongside the archive. Keep them out of the frozen submissions. Do not send raw logs, session files or credentials. The publisher records its own decisions in publication.json and any photo interventions in photo-review.json.

## Protect the comparison

Match tools, machine resources, effort and network access. Record tool versions, kit revision, chosen concurrency, timing, token usage when available, isolation, failures and deviations. Report unknowns and exclude unverifiable or exposed runs from independent scores.

Separate directories discourage accidental reads. They do not isolate the filesystem, cached conversations or accounts. Restrict each lead and its delegates to their task. Keep credentials and publication tools out of reach. Use a clean browser. Allow public research and block known solution domains where possible. Stop and record prior exposure. Never send review results back to writers.

## Return the results privately

After all workers stop, run `node benchmark/handoff.mjs "$OUT"` once on the frozen run. The CLI example includes this step. Save the private archive outside temporary storage. Record the printed manifest hash separately. Keep original attempts, logs and snapshots private. A successful single-city run also produces a local guide/ folder. Serve it over HTTP for features such as data fetching.

The archive preserves the submitted placeholders. After independent review, render a copy with the kit’s renderGuide function in preview.mjs. Check the visible notice, prompt, navigation, asset permissions and actual behavior before publication. Record any withheld assets separately. Never edit the frozen submission.
