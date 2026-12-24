---
name: glassbox-walkthrough
description: Write one Glass Box Walkthrough, a page that follows one story across several Lessons.
disable-model-invocation: true
---

# glassbox-walkthrough

Write **one Walkthrough** for Glass Box. Read `layers/glassbox/GLOSSARY.md`
first: it holds the Walkthrough contract. The steps every page shares are in
[`../glassbox-lesson/writing-pages.md`](../glassbox-lesson/writing-pages.md). Then read
[`../glassbox-lesson/owner-decisions.md`](../glassbox-lesson/owner-decisions.md)
in full: the owner's hard rules for titles and wording.

1. **Place it.** Take the story you were given, else one from the
   [topic inventory](https://github.com/feffef/terrarium/issues/1966#issuecomment-6176385964)'s
   candidate Walkthroughs; the numbered stories in
   `docs/diagrams/interactive-map/spec.md` tell many of them step
   by step. Check that story against the code: the code wins. The file is
   `layers/glassbox/content/guide/pages/walkthroughs/<slug>.md`.
2. **Pin** it (writing-pages.md).
3. **Write** it to the contract, in plain words. The lede says what happens,
   from whose side, and where it ends. A stop keeps to the glossary's stop
   length; detail a `SKILL.md` or a Lesson holds stays there. Stop text gives no 'so'/'since'/
   'because' reasons, and names the actor by tier (a Trusted user), not 'the
   owner', unless only the owner may act (ADR-0020). Each stop tells this story's part only;
   how the mechanism works stays in what its chips link (a Lesson where one
   exists), per the glossary's chip rule. Done when every stop
   is checked against its files at `revision`.
4. **Diagram** it if one earns its place (writing-pages.md).
5. **Check** it (writing-pages.md).
