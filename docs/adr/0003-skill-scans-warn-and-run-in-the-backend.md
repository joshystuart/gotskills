# Skill Scans warn about known dangers, and run in the backend

A skill is instructions and scripts that an agent follows with the user's own access, and a registry can change one at any time. So the backend scans every skill after each sync, on this computer and without network access, and shows each Finding. A Skill Scan looks for known signs of danger. It never says that a skill is safe.

**The rules are copied in, not a dependency.** They come from skillguard, which fits well but was days old when we chose it, has one author, and brings command-line code we don't need. A scanner that updated itself would be a way into every user's computer. The port, its licence and how to refresh it are in `app/src-tauri/src/skill_scan/skillguard/`.

**Findings warn, they don't certify.** Rules match patterns, not meaning, so a politely worded attack gets through. When we tested nine scanners without AI, none caught one. A tick or the word "safe" would make people less careful, so an empty result reads "No known problems found" and names the files that weren't scanned.

**The backend owns the result.** It reads the same resolved file list that an install writes, under the same lock as the sync, so what was scanned is what gets installed. The renderer only shows what it is given. Decisions that depend on a scan belong in the backend too, where an out-of-date screen can't get around them.

**The backend holds a Flagged Skill back.** Install, update, repair, replace and Auto Update share one path, and it refuses a skill with a high or critical Finding the user hasn't accepted, before anything is written. It scans the files again at that moment, under the same lock as the copy, because a saved result is about a content hash, and what Git wrote to disk can differ from that. Accepting names the Findings the user was shown, so one that arrived in the meantime still holds the skill back. Accepting covers one skill; trusting an installer's address covers every skill, so it is a separate choice and off by default.

**It can be turned off.** Some people only use registries they control, and false alarms on their own skills are noise. Scanning is on until the user turns it off, and an unreadable setting counts as on.

## Considered options

- **Adding skillguard as a dependency, or running it as a separate program.** Less code here, but its updates would reach users unread, and running a program means shipping or installing one.
- **An online reputation service.** It would tell a third party which private registries people use, and wouldn't work offline.
- **AI review.** The likely answer to reworded attacks, but it needs a model, costs money and sends skills elsewhere. It deserves its own decision.
- **Checking the scripts that skills download.** A copy checked now says nothing about what the address serves later. Commands that download and run something are reported with their address instead, and a short list of Trusted Installers is reported as low.

## Consequences

Rules only improve when we refresh the port, and each change raises the scanner version so that every skill is scanned again. Trust in installers is applied when a result is read, not saved in it, so changing the list needs no new scan. Each Finding has a fingerprint made from its rule, file and matched text, so it can be recognised in a later version of the skill. Accepted Findings are saved by fingerprint, so changing how a fingerprint is made asks users to accept again.
