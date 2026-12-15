# TravelGuideBench

**Pick a city you know well. Would you take a friend to the places the model picked?**

TravelGuideBench asks an AI to be a travel editor and build a map you could use on the street. You can judge the choices and the experience for yourself.

## Try your city

Copy this into a fresh chat and replace Singapore with **any city in the world**. You get all 100 picks on an interactive map. No installation, checkout or benchmark runner required.

```text
Run TravelGuideBench for Singapore. Follow the brief at
https://github.com/vtjeng/travel-guide-bench/blob/main/TRY.md

Build all 100 recommendations and show me the interactive website right here as a private ChatGPT Site, a Claude Artifact or your platform’s live preview.
```

If your assistant can’t open the link, paste the [plain-text brief](https://raw.githubusercontent.com/vtjeng/travel-guide-bench/main/TRY.md) into the chat with your city name. If live preview is unavailable, the brief asks for a downloadable HTML file. The map and photos may need an internet connection.

Try the same city in another model. Which pick surprised you? Which would you cut? Can you find something nearby without losing your place?

## Formal benchmark

Use the instructions below only for a formal run. The [casual brief](TRY.md) stands alone. Both versions ask for the same editorial judgment, map interactions and 100 recommendations per city. Formal runs use a fixed roster, timed workers and a frozen submission for review.

### One city

**One city, all 100 recommendations, one attempt.** One worker gets 30 minutes to design, research, build and test a complete interactive guide from scratch. It skips the other 19 cities, the shared design and the collection review. This reduces the amount of work without reducing the editorial challenge. Actual token use and cost depend on the model and tools.

Pick a [city](benchmark/cities.json) you know. Select the model and effort in a fresh coding agent session, copy this prompt and swap in your city. The agent can fetch the public kit. You need no local checkout.

```text
Run the formal single-city TravelGuideBench for Singapore with all 100 recommendations. Use the current model and effort. Follow https://github.com/vtjeng/travel-guide-bench/blob/main/README.md and return the working guide and frozen archive privately.
```

### All 20 cities

Each model creates one shared design, researches the 20 cities independently and reviews its own collection once. No city gets priority.

```text
Run the full 20-city TravelGuideBench using the current model and effort. Follow https://github.com/vtjeng/travel-guide-bench/blob/main/README.md and return the frozen collection privately.
```

Use the same kit revision, mode, tools and resource limits when comparing models. For a repeatable comparison replace main in the link with a specific commit SHA. Keep one-city results separate from collections.

## Coordinator instructions for formal runs only

1. Honor the requested scope. Never expand a one-city request into a collection. Use only this kit. Avoid project history, private accounts, previous work, published solutions and personal memory. Record exposure and exclude affected work from independent scores.
2. Record the kit revision. Use the extracted source archive outside Git. For a checkout, export the committed files as shown below. With file access alone, retrieve README.md, briefs/v6.md and the nine current files under benchmark/ (use delivery-v3.md and skip archived delivery-v2.md) at one revision, preserving paths and bytes. Node 24 and tar suffice for orchestration. No package install is required.

```sh
KIT="$(mktemp -d)"
git rev-parse HEAD
git archive HEAD -- benchmark/*.mjs benchmark/cities.json benchmark/RUN.md benchmark/design.md benchmark/refine.md benchmark/delivery-v3.md briefs/v6.md README.md | tar -xf - -C "$KIT"
cd "$KIT"
```

3. Follow [benchmark/RUN.md](benchmark/RUN.md) through freeze without approvals, pilots, retries or human feedback. Use the selected model and effort. Never substitute another configuration or purchase services. Record unknowns and deviations. Keep the coordinator separate from creative work. Use one fresh worker per task with no inherited messages. Prefer isolated workers with only public research, development and browser tools.
4. After freeze, close the workers and run the following command with OUT set to the run directory.

```sh
node benchmark/handoff.mjs "$OUT"
```

Return the archive privately. For a single city, also return the rendered guide folder as a downloadable bundle. After freeze, open that unchanged copy in an isolated private preview when available. Otherwise include local viewing instructions. Keep the frozen submission separate from the preview.

Report the frozen.json SHA-256 separately along with the revision, model, effort, elapsed time, isolation, eligibility counts, failures and deviations. Save returned files outside temporary storage. Keep original attempts and logs private. Preserve partial work on failure. Never commit outputs, upload to this repository, publish a guide or seek a deployment destination.

Google Maps links should open the actual listing or named starting point. Document any necessary pin-only exceptions. The exact city task is [brief v6](briefs/v6.md). The [delivery contract](benchmark/delivery-v3.md) describes the separate integration requirements.
