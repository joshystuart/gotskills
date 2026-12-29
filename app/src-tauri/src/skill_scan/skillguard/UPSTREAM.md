# Upstream skillguard port

This directory holds rules and text handling ported from [duc99nd/skillguard](https://github.com/duc99nd/skillguard), a scanner for agent skills. It is copied in, not added as a dependency; [ADR 0003](../../../../../docs/adr/0003-skill-scans-warn-and-run-in-the-backend.md) says why.

## Source version

| Field   | Value                                      |
| ------- | ------------------------------------------ |
| Package | `skillguard` 0.1.6                         |
| Commit  | `00023df9015885f529ddf1596a758fc368990534` |
| License | MIT, in [LICENSE](LICENSE)                 |

## What was taken

| Local file        | Upstream source (`src/`)                              | Holds                                                               |
| ----------------- | ----------------------------------------------------- | ------------------------------------------------------------------- |
| `normalize.rs`    | `normalize.rs`                                        | Hidden character classes, lookalike folding, the normalized text    |
| `document.rs`     | `discovery.rs`, `rules/mod.rs` (`LineIndex`)          | Reading a file, telling text from programs and other data           |
| `matches.rs`      | `model.rs`, `rules/mod.rs`                            | The rule and match types, and the limit of 50 matches for each rule |
| `unicode.rs`      | `rules/unicode.rs`                                    | SG-001 to SG-004 and SG-031 (hidden text, lookalike letters)        |
| `injection.rs`    | `rules/injection.rs`                                  | SG-005 to SG-010 (prompt injection)                                 |
| `exfiltration.rs` | `rules/exfiltration.rs`                               | SG-011 to SG-016 (credential theft)                                 |
| `execution.rs`    | `rules/execution.rs`, `rules/mcp.rs` (container rule) | SG-018 to SG-022 and SG-032 (dangerous commands)                    |
| `permissions.rs`  | `rules/mcp.rs` (`check_skill_frontmatter`)            | SG-032 for broad `allowed-tools`                                    |
| `evasion.rs`      | `rules/mod.rs`                                        | SG-029 and SG-030 (attempts to avoid a scan)                        |

`../downloads.rs` and `../kept_downloads.rs` are based on SG-017 (downloads that are run), but are mostly new. Everything else in `skill_scan/` is our own, and its rule IDs start with `GS-`.

## What was left out

- The command line, output formats and configuration.
- Folder discovery. The files come from the installer's `SkillTree`, so a scan reads exactly what an install writes.
- The MCP configuration rules (SG-023 to SG-028) and the checks on agent settings and hook files, apart from the two parts of SG-032 above. SG-030 for a configuration file that can't be parsed goes with them.
- Inline ignore comments. One is always reported and never honoured.

## What was changed

- **Wording.** Titles and explanations are rewritten for people who don't work in security. Categories, CWE numbers and remediation text are dropped, and so are upstream's `//` comments, which this repository bans.
- **One match for each rule and line.** A search moves on to the next line after a match, because the finding covers the whole line. Upstream stops after 50 raw matches, so a line with 50 copies could hide the next one.
- **At the limit of 50,** a finding's fingerprint covers the whole file.
- **Telling text from data.** Upstream goes by extension and calls any other file with a NUL byte or broken UTF-8 suspicious, which includes office documents. Here the contents decide. A file that isn't all text is data when its first line has a NUL byte, when it starts like a known format and has a NUL byte somewhere, or when more than 30% of its first 8 KB isn't text. If it isn't an archive and has a command on a line of its own, it is still text. Text with odd bytes in it is reported as badly encoded, because a shell runs a script called `logo.png` despite them. A text extension, a `#!` line or a UTF-16 mark settles it without a look: such a file is always scanned as text.
- **Data files are still searched.** They count as not scanned and are never reported as badly encoded or too large, but their readable lines are searched for commands, all the way through, because some shells run a file whatever else it holds. Up to 16 MB of readable text is searched in each. Reordered and invisible text is reported too, but not single hidden characters or lookalike letters, which are normal in translation files and in the metadata of a PDF.
- **Line numbers** after the part of a large file that is skipped count the skipped lines too. A text file of up to 2.5 MB is read in full, though it is still reported as too large.
- **Lines joined by a `\`** are read twice for downloads: with a space between them, as upstream does, and with nothing between them, as a shell does. A shell doesn't join a comment to the next line. Without the second, `cu\` above `rl` isn't seen as `curl`.
- **SG-014** matches `-d`, `-F` and `-T` in that case only. Upstream also matches `-f`, so `curl -f` with a token in a header looked like an upload.
- **SG-017** is replaced by `../downloads.rs`. Each command is its own finding and keeps its address, and `sudo -E bash`, `env X=1 sh`, `X=1 sh` and `. <(curl …)` are matched too. So are more interpreters, downloads that pass through `tee` or another filter first, and code that fetches and runs a script, such as Python's `exec` with `urlopen`. `../kept_downloads.rs` finds downloads that are kept in a file or a variable and run anywhere in the same file. None of those can be cleared by trusting an address. A download piped into Python code that only reads it as JSON is still critical. An exception for that was tried and dropped: it kept letting code through, and helped only 1 of the 240 skills below.
- **Trusted commands** in `../downloads.rs` have to be plain and stand on their own. Nothing is trusted in a file that gives `curl` or a shell another meaning. Variables, a proxy or `PATH` set on another line aren't noticed.
- **A download's fingerprint** covers the whole file when the command doesn't spell out its address, because any other line could change it. The same goes for the script check, GS-001.
- **SG-029** reports any mention of an ignore comment, without parsing it. SG-004 no longer exempts a comment that holds nothing else.
- **SG-030** covers oversized and badly encoded files. Programs are GS-005 and unreadable files are GS-007. Links out of the repository are refused by the installer.
- **SG-031** is skipped in a badly encoded file, which SG-030 already reports.
- **SG-032** for broad `allowed-tools` is medium, not high.

## Refresh process

Treat upstream as untrusted code: read it, and don't run its build, scripts or binaries.

1. **Clone it** into a new folder outside this repository, and check out the new release's commit.
2. **Read what changed** since the commit above:
   ```bash
   git diff 00023df9015885f529ddf1596a758fc368990534..<new commit> -- src/normalize.rs src/discovery.rs src/model.rs src/rules
   ```
3. **Port the changes you want,** and keep the differences listed here.
4. **Raise `SCANNER_VERSION`** in `../mod.rs`, so that every skill is scanned again.
5. **Update the version** in the first lines of every `.rs` file here and of `../downloads.rs`, and in this file. Update any difference listed here that changed.
6. **Run the tests.** `../tests.rs` has a table of sample skills, including attacks the rules are known to miss.
7. **Run the false-alarm check** below. If much more is flagged, tune the rules first.
8. **Have a person read the ported code** before it is merged.

## False-alarm check

Clone each repository outside this one, then run this for each:

```bash
SCAN_REPOSITORY=/path/to/clone cargo test --release count_flagged -- --ignored --nocapture
```

It prints how many skills have a high or critical finding, and what was found. Results for scanner version 2:

| Repository                 | Commit    | Skills  | Flagged |
| -------------------------- | --------- | ------- | ------- |
| `anthropics/skills`        | `719bc4d` | 20      | 1       |
| `huggingface/skills`       | `a369959` | 28      | 4       |
| `mattpocock/skills`        | `558baad` | 39      | 0       |
| `openai/skills`            | `49f948f` | 44      | 1       |
| `trailofbits/skills`       | `c8b8821` | 100     | 12      |
| `vercel-labs/agent-skills` | `18e8440` | 9       | 0       |
| **Total**                  |           | **240** | **18**  |

Trail of Bits publishes security skills, which quote attacks on purpose.

Version 1 flagged 17. The one more in version 2 is `libafl`, which tells the reader to save `https://apt.llvm.org/llvm.sh` with `wget` and then run it with `sudo`.

When a change is meant to flag more, also check that it flags nothing less. For version 2, about 350,000 generated commands and files were scanned by both versions. Everything version 1 flagged stayed flagged, except that data files with an unlisted extension are no longer called badly encoded, and single hidden characters in them aren't reported.

Check hostile files too, because a scan holds up its registry's sync. `../tests.rs` has a few that once took minutes.
