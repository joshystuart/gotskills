# Skills

Two skills that make your agent cut its last reply down to what matters.

| Skill         | Say     | You get                              |
| ------------- | ------- | ------------------------------------ |
| [1mtl](1mtl/) | `/1mtl` | The one or two things you must know. |
| [5mtl](5mtl/) | `/5mtl` | The essentials, with a little room.  |

Install them in Got Skills by adding this repository as a registry. You can also copy a skill's folder into `~/.claude/skills/`, or into `~/.agents/skills/` for Codex and Cursor.

## Demo

A fresh Claude Code session with no history was asked "Explain how ocean rip currents work". It answered in 469 words. The session was then forked three times, each with a different follow-up:

| Follow-up                   | Words |
| --------------------------- | ----: |
| `Provide a concise summary` |   157 |
| `/5mtl`                     |    89 |
| `/1mtl`                     |    57 |

"Concise" keeps most of the outline, so the part that saves your life is buried fourth out of five:

> A rip current is a narrow, fast channel of water flowing away from shore.
>
> - **Cause:** Breaking waves push water toward the beach. That water returns seaward through the easiest path, usually a gap in a sandbar or a channel near a pier, jetty, or reef.
> - **Size and speed:** Rips are typically 10–30 m wide and move at 1–2 m/s, which is faster than most people can swim. They carry swimmers outward and don't pull them under.
> - **How to spot one:** Look for a darker, calmer gap in the waves, choppy water, a sandy plume, or foam and debris moving out to sea.
> - **If you're caught:** Stay calm and don't swim straight back against the current. Float, or swim parallel to shore until you're out of the channel, then angle back in. Wave for help if you need it.
> - **Prevention:** Swim at beaches with lifeguards and ask about conditions before you go in.

`/1mtl` drops most of the science and keeps what you need while you're caught in one:

> **Rip currents:** Water pushed ashore by waves rushes back out through a narrow channel, like a gap in a sandbar. They carry you out, not under.
>
> **If caught:**
>
> 1. Don't fight it or swim straight to shore.
> 2. Float, or swim parallel to the shore until you're out of the channel.
> 3. Wave and call for help.

The full `/5mtl` reply is in [its README](5mtl/).

To check a change to a skill, run the [evals](evals/).

<details>
<summary>The original 469-word answer</summary>

> # How Rip Currents Work
>
> A rip current is a narrow, fast channel of water flowing **away from shore**, pulling back the water that waves have pushed onto the beach.
>
> ## The basic mechanism
>
> 1. **Waves push water ashore.** As waves break, they carry water toward the beach, raising the average water level near the shoreline (called wave setup).
> 2. **That water has to go back out.** It can't pile up indefinitely, so it flows along the shore toward the lowest or deepest spots.
> 3. **It concentrates into a channel.** Where the seafloor has a gap, such as a trough or a break in a sandbar, the water funnels through and rushes seaward. That narrow, fast outflow is the rip current.
> 4. **It fades past the breakers.** Beyond the surf zone, the flow spreads out and loses strength. This part is called the "head."
>
> ## Common causes
>
> - **Gaps in sandbars** that let water escape.
> - **Structures** such as piers, jetties, and groins that deflect flow seaward.
> - **Natural features** such as headlands and reefs.
> - **Wave conditions.** Larger, steadier swells push more water in and strengthen rips. Rips can also shift with tides, and they're often stronger near low tide when water is forced through shallower channels.
>
> ## Typical characteristics
>
> - Usually **10–30 meters wide**.
> - Speeds commonly **1–2 m/s (2–4 mph)**, though they can reach about 3 m/s in extreme cases. That's faster than most people can swim.
> - They **don't pull you under**. They carry you outward, and the danger comes from panic and exhaustion.
>
> ## How to spot one
>
> - A **darker, calmer-looking gap** in the breaking waves.
> - **Choppy or rippled water** in an otherwise smooth area.
> - **Foam, seaweed, or debris** moving steadily seaward.
> - A **discolored, sandy plume** extending past the surf zone.
>
> ## What to do if you're caught
>
> 1. **Stay calm** and don't fight the current. Swimming straight back to shore against it leads to exhaustion.
> 2. **Float or tread water** to conserve energy. The rip usually weakens past the breakers.
> 3. **Swim parallel to the shore** to exit the narrow channel, then angle back toward the beach. If that's not working, float until the current weakens.
> 4. **Signal for help** by waving and calling out.
> 5. **Don't try to rescue them directly** if you're a bystander. Throw something that floats and call lifeguards or emergency services.
>
> ## Common misconceptions
>
> - **"Riptide" and "undertow" are not the same thing.** "Riptide" is often used loosely for rip currents, but true tidal currents are a different phenomenon. Rip currents also don't pull people underwater.
> - **Rip currents aren't confined to oceans.** They also occur on large lakes, such as the Great Lakes.
>
> The safest approach is to swim at beaches with lifeguards and to ask them about conditions before entering the water.

</details>

<details>
<summary>How the demo was run</summary>

```sh
SID=$(uuidgen)
claude -p --session-id "$SID" "Explain how ocean rip currents work"
claude -p --resume "$SID" --fork-session "Provide a concise summary"
claude -p --resume "$SID" --fork-session "$(tail -n 1 5mtl/SKILL.md)"
claude -p --resume "$SID" --fork-session "$(tail -n 1 1mtl/SKILL.md)"
```

The skills are sent as their prompt text, so the demo uses the versions in this folder rather than any installed copy.

</details>
