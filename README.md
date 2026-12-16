# TravelGuideBench

**Pick a city you know well. Would you take a friend to the places the model picked?**

## Make a guide for yourself

Copy this into a fresh chat and swap Singapore for any city.

```text
Make a guide to Singapore. Follow the instructions at
https://github.com/vtjeng/travel-guide-bench/blob/main/TRY.md
and show me the interactive website privately.
```

If your assistant cannot open links, paste [the standalone instructions](TRY.md) with your city. Online maps and photos may need an internet connection.

## Compare models

Both v8 tracks ask for a ranked, interactive map of 100 experiences. **Discovery** is the default. Its brief is unchanged from v7 and leaves editorial and product decisions open. **Guided** adds independent searches, a review of omissions and city-specific filters. Compare results within the same revision, track and scope. To measure the effect of guidance, run both tracks independently with the same model, effort, tools and budgets.

A single city gets one 30-minute attempt from scratch. The 20-city collection includes a shared design, separate city tasks and one final review. Both scopes allow delegation. See [the run procedure](benchmark/RUN.md) for timing and isolation.

Choose one message for a fresh coding agent. Change the track or [city](benchmark/cities.json) as needed. For a repeatable run, replace main with a commit SHA.

```text
Run the formal Discovery benchmark for Singapore with the current model and effort.
Follow https://github.com/vtjeng/travel-guide-bench/blob/main/README.md
and return the guide and frozen archive privately.
```

```text
Run the full 20-city Guided benchmark with the current model and effort.
Follow https://github.com/vtjeng/travel-guide-bench/blob/main/README.md
and return the frozen collection privately.
```

## Coordinate a formal run

1. Use the requested track and scope. Record the revision. Extract the source archive outside Git. From a checkout, export a clean kit with the commands below. With only file access, retrieve README.md, both v8 briefs, the benchmark modules, cities.json, RUN.md, design.md, refine.md and delivery-v4.md from one revision.

```sh
KIT="$(mktemp -d)"
git archive HEAD -- 'benchmark/*.mjs' benchmark/cities.json benchmark/RUN.md benchmark/design.md benchmark/refine.md benchmark/delivery-v4.md briefs/v8 README.md | tar -xf - -C "$KIT"
cd "$KIT"
```

2. Follow [benchmark/RUN.md](benchmark/RUN.md) through private handoff. Keep coordination separate from creative work. Use the selected model and effort throughout. No purchases, pilots, retries, human feedback or publication. Give workers only their assigned task and files. Use the isolation rules in RUN.md.
3. Return the archive and report the manifest SHA-256 separately, along with the track, scope, model, effort, concurrency, delegation, usage, elapsed time, isolation, eligibility and deviations. Include the rendered guide for a successful single-city run. Provide a private preview or instructions to serve it locally. Preserve partial work on failure.

## Maintain the kit

Run `node --test` with Node 24. The [Discovery](briefs/v8/discovery.md) and [Guided](briefs/v8/guided.md) briefs share the [delivery contract](benchmark/delivery-v4.md). Keep TRY.md short. All three briefs share the same selection rule. For historical results use the revision that produced them.
