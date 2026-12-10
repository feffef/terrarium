import { describe, expect, it } from 'vitest'
import { addedLines } from '../../scripts/changed.ts'

const diff = `diff --git a/layers/glassbox/content/guide/pages/a.md b/layers/glassbox/content/guide/pages/a.md
--- a/layers/glassbox/content/guide/pages/a.md
+++ b/layers/glassbox/content/guide/pages/a.md
@@ -3,2 +3,2 @@
-old one
-old two
+new one
+new two
@@ -10 +10,0 @@
-gone
diff --git a/layers/glassbox/content/guide/pages/b.md b/layers/glassbox/content/guide/pages/b.md
--- /dev/null
+++ b/layers/glassbox/content/guide/pages/b.md
@@ -0,0 +1 @@
+fresh
`

describe('addedLines', () => {
  it('lists each added line with its path and new line number', () => {
    expect(addedLines(diff)).toEqual([
      'layers/glassbox/content/guide/pages/a.md:3: new one',
      'layers/glassbox/content/guide/pages/a.md:4: new two',
      'layers/glassbox/content/guide/pages/b.md:1: fresh',
    ])
  })

  it('is empty for a diff that only removes', () => {
    expect(addedLines('--- a/x\n+++ b/x\n@@ -1 +0,0 @@\n-gone\n')).toEqual([])
  })

  it('keeps an added line that starts with "++ "', () => {
    expect(addedLines('+++ b/x.md\n@@ -1 +1 @@\n-a\n+++ b\n')).toEqual(['x.md:1: ++ b'])
  })
})
