# Triage Labels

*Seeded from `.agents/skills/setup-matt-pocock-skills/triage-labels.md`. The
labels match the installed Skill's default 1:1; the `ready-for-human` meaning and
the notes below are repo-specific. A changed right-hand column is a deliberate divergence: don't
re-sync it.*

Skills name five canonical triage roles. This table maps each to the label
string used in this repo's tracker; when a skill mentions a role (e.g. "apply
the AFK-ready triage label"), use that string.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Needs a person: a judgment call, a decision or a human merge |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

> **Who sets the state.** Only triage sets `ready-for-agent` and
> `ready-for-human`: `triage`, `auto-triage`, `clear-backlog` and the guest
> pipeline. The one exception: `harvest` files its `Seedling:` issues as
> `ready-for-human`, since a Trusted user's green light is what they wait for.
> Nobody else files a `Seedling:`, whoever asked.
> Every other Skill, installed Skills included, files its issues
> `needs-triage`, however settled they look (`to-spec` and `to-tickets` say
> `ready-for-agent`; don't apply it), except a spec on hold, which carries no
> label (`issue-tracker.md`, Specs).

> **Area labels.** `area:<tenant>`, `area:homepage` and `area:platform` say
> which part an issue or PR is about. The `auto-triage` sweep sets them on
> issues and wayfinder maps, `harvest` on its Seedlings, and
> `.github/workflows/pr-area-label.yml` on PRs from the paths they touch.

> **Requester-trust gate.** A Public issue reaches `ready-for-agent` only
> after a Trusted user approves it (ADR-0020), except in the guest pipeline
> (ADR-0023). What the `auto-triage` sweep may label: ADR-0022.
