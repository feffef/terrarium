<script setup lang="ts">
useHead({
  bodyAttrs: { class: 'tf-page' },
  script: [{ key: 'tf-theme', innerHTML: tinkerfundThemeBootScript, tagPosition: 'head' }],
})
</script>

<template>
  <div class="shell">
    <a class="skip tf-noprint" href="#tf-main">Skip to content</a>
    <div class="demo tf-noprint" role="note">
      <div class="tf-wrap">
        <span>Demo shop — nothing here is real</span>
        <TinkerfundShellResetDemo divider />
        <span aria-hidden="true">·</span>
        <NuxtLink to="/" class="tf-link">← Back to the Terrarium</NuxtLink>
      </div>
    </div>
    <!-- A page with its own header is a focused flow: no footer either (#1367). -->
    <slot name="header"><TinkerfundShellHeader /></slot>
    <main id="tf-main" class="tf-wrap main">
      <slot />
    </main>
    <TinkerfundShellFooter v-if="!$slots.header" />
  </div>
</template>

<style scoped>
.shell { min-height: 100vh; display: flex; flex-direction: column; }
.main { flex: 1; width: 100%; box-sizing: border-box; padding-top: 28px; }
.demo { border-bottom: var(--tf-hairline); background: var(--tf-bg); color: var(--tf-muted); font-size: 13px; }
.demo .tf-wrap { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; padding-block: 5px; }
@media (max-width: 520px) {
  .demo .tf-wrap { gap: 2px 14px; }
  /* :deep reaches the divider inside ResetDemo too. */
  .demo .tf-wrap :deep(span[aria-hidden]) { display: none; }
  .demo .tf-wrap > span:first-child { flex-basis: 100%; text-align: center; }
}
.demo .tf-link { padding-block: 3px; margin-block: -3px; }
.skip {
  position: absolute;
  left: 8px;
  top: -40px;
  z-index: 20;
  padding: 8px 12px;
  border-radius: var(--tf-radius);
  background: var(--tf-ink);
  color: var(--tf-surface);
}
.skip:focus { top: 8px; }
</style>
