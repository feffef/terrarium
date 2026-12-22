<script setup lang="ts">
definePageMeta({ viewTransition: true })

const route = useRoute()
const { space, link, campaignLink } = useTinkerfundSpace()
const money = useTinkerfundMoney()
const { zoneName, paymentLabel, status, error, loaded, pledges, catalog, clock, promotions } = await useTinkerfundCart()

const refs = computed(() => String(route.query.refs ?? '').split(',').filter(Boolean))
const receipts = computed(() =>
  refs.value.flatMap((ref) => {
    const pledge = pledges.value.find((p) => p.ref === ref)
    const entry = pledge && catalog.value[pledge.campaign]
    if (!pledge || !entry) return []
    return [{
      ...tinkerfundReceipt(pledge, entry),
      zone: zoneName(pledge.zone),
      payment: paymentLabel(pledge.payment),
      endsAt: resolveTinkerfundOffset(entry.campaign.end, clock.value.now),
      note: tinkerfundBundleNote(pledge, promotions.value),
    }]
  }))
const total = computed(() => tinkerfundSum(receipts.value.map((r) => r.total)))

useSeoMeta(tinkerfundSeo({ kind: 'private', space, title: 'Pledge confirmed' }))
</script>

<template>
  <TinkerfundShell>
    <div class="done">
      <h1 v-if="!loaded" class="tf-h1">Opening your receipt…</h1>
      <section v-else-if="!receipts.length" class="tf-empty tf-panel">
        <h1 class="tf-h1">No Pledge to show</h1>
        <p>This receipt belongs to a tab that has since closed, or to a demo that was reset.</p>
        <p class="actions">
          <NuxtLink class="tf-btn primary" :to="link()">Back to the shop</NuxtLink>
          <NuxtLink class="tf-btn" :to="link('/account')">See your Pledges</NuxtLink>
        </p>
      </section>

      <template v-else>
        <header class="intro">
          <p class="tf-label">Confirmation · nothing has been charged</p>
          <h1 class="tf-h1">{{ receipts.length === 1 ? 'Your Pledge is in' : `Your ${receipts.length} Pledges are in` }}</h1>
          <p class="lead">Paid with {{ receipts[0]!.payment }}, which is to say not at all. Each Campaign is charged separately, and only if it is funded.</p>
        </header>
        <TinkerfundPledgeSummary
          v-for="r in receipts"
          :key="r.ref"
          :pledge="r"
          :zone="r.zone"
          :reference="r.ref"
          :ends-at="r.endsAt"
          :note="r.note"
        />
        <p v-if="receipts.length > 1" class="grand">Total across your Pledges <b>{{ money(total) }}</b></p>
        <p class="actions">
          <NuxtLink class="tf-btn primary" :to="link('/discover')">Keep browsing</NuxtLink>
          <NuxtLink class="tf-btn" :to="campaignLink(receipts[0]!.campaign)">See {{ receipts[0]!.title }}</NuxtLink>
        </p>
      </template>
    </div>
    <ContentLoadErrorDialog :status="status" :error="error" />
  </TinkerfundShell>
</template>

<style scoped>
.done { display: grid; gap: 16px; max-width: 760px; }
.intro { display: grid; gap: 8px; }
.intro > * { margin: 0; }
.lead { color: var(--tf-muted); }
.grand { display: flex; justify-content: space-between; margin: 0; padding: 12px 16px; border-top: var(--tf-hairline); }
.grand b { font: 600 18px/1.2 var(--tf-mono); }
.actions { display: flex; flex-wrap: wrap; gap: 10px; margin: 0; }
</style>
