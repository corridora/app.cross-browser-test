<script lang="ts">
  import { onMount } from 'svelte';
  import FeatureSection from '@corridora/design-system/components/FeatureSection.svelte';
  import MarketingHero from '@corridora/design-system/components/MarketingHero.svelte';
  import PricingTable from '@corridora/design-system/components/PricingTable.svelte';
  

  let { data }: { data: { introductoryProEnds: number | null } } = $props();
  let expiredInBrowser = $state(false);
  const introductoryPro = $derived(data.introductoryProEnds !== null && !expiredInBrowser);
  const introductoryProTitle = 'CBT Pro plans free through March 31, 2027';
  onMount(() => { expiredInBrowser = data.introductoryProEnds !== null && Date.now() >= data.introductoryProEnds; });

  const signupHref = new URL('/signup?product=cbt&redirect=%2Fcbt%2Flocations', 'https://app.corridora.ai/login').href;

  const tiers = [
    { label: 'Free', values: ['5', '25', '3 days'] },
    { label: 'Registered', values: ['25', '100', '60 days'] },
    { label: 'Pro', values: ['100', '1,000', '13 months'] },
    { label: 'Business', values: ['500', '5,000', '13 months'] },
    { label: 'Enterprise', values: ['Contact us', 'Contact us', 'Contact us'] },
  ];
</script>

<svelte:head>
  <title>Cross Browser Test (CBT) plans | Corridora</title>
  <meta name="description" content="Compare anonymous Free testing with browser and network allowances and Registered, Pro, Business, and Enterprise Cross Browser Test (CBT) plans.">
</svelte:head>

<MarketingHero
  titleLines={['Cross Browser Test (CBT) plans']}
  descriptionLines={['Anonymous Free testing includes 5 daily and 25 monthly run units, limited by browser and network. Registered and paid plans use a Corridora account and share workspace allowances across browser and API tests.']}
  breadcrumb={[{ label: 'Cross Browser Test (CBT)', href: '/cbt' }, { label: 'Plans' }]}
  actions={[
    { label: 'Create account', href: signupHref, tone: 'primary' },
    { label: 'Read the docs', href: '/cbt/docs', tone: 'secondary' },
    { label: 'See features', href: '/cbt/features', tone: 'secondary' },
  ]}
/>

{#if introductoryPro}
  <FeatureSection title={introductoryProTitle} highlight={introductoryProTitle}/>
{/if}

<FeatureSection
  id="run-allowances"
  title="Run allowances"
  footnote="Daily allowances reset at midnight UTC. Monthly allowances reset on the first day of each UTC calendar month. Retention covers saved results and artifacts. Paid retention uses calendar months. The introductory run allowance does not change Free retention."
>
  <PricingTable
    caption="Cross Browser Test (CBT) run units by Corridora plan"
    columns={['Plan', 'Daily run units', 'Monthly run units', 'Result retention']}
    rows={tiers}
  />
</FeatureSection>

<FeatureSection
  tone="sunken"
  title="How run units count"
  description={[
    'Anonymous Free tests count toward daily and monthly allowances for both this browser and its network, across all locations.',
    'Registered and paid runs count toward the allowance for the Personal or organization workspace you choose.',
    'A managed test uses one unit per first view, one per repeat view, and one for each scripted navigation in each view. Click and wait steps use no extra units.',
    'The run form shows the total before you submit. Corridora reserves the full amount when it accepts the request, including for runs that fail, are cancelled, or skip steps. Repeating a saved test reserves units for the new request.',
  ]}
/>
