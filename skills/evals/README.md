# Evals

Checks that `/1mtl` and `/5mtl` keep what matters, stay short, and don't sign off with "Rest easy."

```sh
npm run eval:skills
```

For each question in [topics.json](topics.json), Claude Code answers once. That session is then forked and sent each skill's prompt. Every reply gets:

- **Words**, and how they compare to the original answer.
- **Quality** from 1 to 5. A judge model compares the reply to the original answer.
- **Sign-off**, if the judge finds a line that isn't about the question, or the last paragraph mentions peace, dying or goodbye.

Answers are cached in your temp folder, so every run compares skills on the same answers. Each reply and its score is saved there too.

## Options

| Option                 | Does                                                 |
| ---------------------- | ---------------------------------------------------- |
| `path/to/SKILL.md`     | Test these skills instead of 1mtl and 5mtl           |
| `--runs <n>`           | Replies per topic for each skill (default 2)         |
| `--concise`            | Add "Provide a concise summary" as a baseline        |
| `--model <name>`       | Model that answers (default: Claude Code's)          |
| `--judge-model <name>` | Model that scores (default `sonnet`)                 |
| `--fresh`              | Ask the questions again instead of using cached ones |

To try a new prompt, save it as a `.md` file and run `npm run eval:skills -- skills/1mtl my-prompt.md`.

## Results

The original prompt ended with "so that I can die in peace", and every reply said goodbye. Adding "Give me just those parts, with no sign-off." fixed that, and quality went up:

| Prompt          | Replies | Avg words | Sign-offs | Quality |
| --------------- | ------: | --------: | --------: | ------: |
| 1mtl, before    |      12 |        72 |        12 |    3.83 |
| 1mtl, after     |      18 |        81 |         0 |    4.72 |
| 5mtl, before    |      12 |        78 |        12 |    3.67 |
| 5mtl, after     |      18 |        84 |         0 |    4.44 |
| Concise summary |      12 |       145 |         2 |    4.83 |

The concise baseline's two sign-offs were offers of more help, such as "If you share the code, I can help pinpoint the leak."

Dropping "so that I can die in peace" also stopped most sign-offs, but quality fell to 4.42 for both skills.
