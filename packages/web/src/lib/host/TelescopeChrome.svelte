<script module lang="ts">
  import { routes, CORPORATE_ORIGIN } from '../../../(app)/product/marketing/routes.ts';
  export const TELESCOPE_RUN_HREF = routes.telescopeRun;
</script>

<script lang="ts">
  import type { ComponentProps, Snippet } from 'svelte';
  import '../../../(app)/product/marketing/cbt-beta.css';
  import TelescopeBrand from './TelescopeBrand.svelte';
  import cbtLogo from '../contracts/assets/cbt.svg';
  import AccountMenu from '@corridora/design-system/components/AccountMenu.svelte';
  import MarketingHeader from '@corridora/design-system/components/MarketingHeader.svelte';
  import type { MarketingAction, MarketingLink } from '@corridora/design-system/marketing.ts';

  let {
    active, account, loginHref, registrationHref, notice, children, footer,
    homeHref = '/cbt', runHref = TELESCOPE_RUN_HREF, resultsHref = '/cbt/results', demoHref,
    publicBase = CORPORATE_ORIGIN, fullWidth = false, additionalNavigation = [],
    plannedFeaturesHref = routes.telescopePlannedFeatures,
  }: {
    active?: 'home' | 'run' | 'results' | 'demo' | 'docs' | 'plans' | 'features';
    account?: ComponentProps<typeof AccountMenu>['account'];
    loginHref?: string;
    registrationHref?: string;
    notice?: Snippet;
    children: Snippet;
    footer: Snippet;
    homeHref?: string;
    runHref?: string;
    resultsHref?: string;
    demoHref?: string;
    publicBase?: string;
    fullWidth?: boolean;
    additionalNavigation?: MarketingLink[];
    plannedFeaturesHref?: string;
  } = $props();

  const navigation = $derived([
    { label: 'Home', href: homeHref, current: active === 'home' },
    { label: 'Run Test', href: runHref, current: active === 'run' },
    { label: 'Results', href: resultsHref, current: active === 'results' },
    ...(demoHref ? [{ label: 'Demo', href: demoHref, current: active === 'demo' }] : []),
    { label: 'Pricing', href: `${publicBase}/cbt/plans`, current: active === 'plans' },
    { label: 'Docs', href: `${publicBase}/cbt/docs`, current: active === 'docs' },
    { label: 'Planned features', href: plannedFeaturesHref },
    ...additionalNavigation,
  ]);
  const actions = $derived<MarketingAction[]>(account ? [] : [
    ...(loginHref ? [{ label: 'Log in', href: loginHref }] : []),
    ...(registrationHref ? [{ label: 'Create account', href: registrationHref, tone: 'primary' as const }] : []),
  ]);
</script>

<svelte:head><link rel="icon" type="image/svg+xml" href={cbtLogo} /></svelte:head>

<div class="telescope-chrome" class:cbt-beta-screen={active === 'run' || active === 'results'}>
  <a class="skip-link" href="#telescope-content">Skip to content</a>
  <MarketingHeader brandName="Corridora" {homeHref} homeLabel="Cross Browser Test (CBT) home"
    {navigation} {actions} navigationLabel="Cross Browser Test (CBT) navigation"
    themeToggleLabel={account ? '' : 'Switch color theme'}
    mobileMenuLabel="Cross Browser Test (CBT) menu" mobileNavigationLabel="Cross Browser Test (CBT) mobile navigation">
    {#snippet brand()}<TelescopeBrand />{/snippet}
    {#snippet end()}
      {#if account}<AccountMenu {account}/>{/if}
    {/snippet}
  </MarketingHeader>
  {@render notice?.()}
  {#if active === 'demo'}
    <aside class="demo-banner" aria-label="Demo result">
      <strong>This is the Demo result.</strong>
      <span>Sample data for exploring Cross Browser Test.</span>
    </aside>
  {/if}
  <main id="telescope-content" class:full-width={fullWidth} tabindex="-1">
    {@render children()}
  </main>
  {@render footer()}
</div>

<style>
  .telescope-chrome {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    background: var(--marketing-canvas);
    color: var(--ink);
  }
  .demo-banner {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-6);
    border-block-end: 1px solid var(--line);
    background: var(--info-bg);
    color: var(--ink);
    text-align: center;
  }
  main {
    flex: 1;
    box-sizing: border-box;
    width: min(100%, 1440px);
    min-width: 0;
    margin-inline: auto;
    padding: var(--space-6);
    outline: none;
  }
  main.full-width { width: 100%; padding: 0; }
  .skip-link {
    position: fixed;
    top: var(--space-2);
    left: var(--space-2);
    z-index: 3000;
    transform: translateY(-200%);
    padding: var(--space-3);
    background: var(--surface);
    color: var(--ink);
  }
  .skip-link:focus { transform: translateY(0); }
  @media (max-width: 600px) {
    main:not(.full-width) { padding: var(--space-4); }
  }
</style>
