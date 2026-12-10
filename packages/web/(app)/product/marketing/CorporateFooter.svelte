<script lang="ts">
  import TelescopeBrand from '../../../src/lib/host/TelescopeBrand.svelte';
  import MarketingFooter from '@corridora/design-system/components/MarketingFooter.svelte';
  import { common, footer, routes } from './site7-copy.ts';
  import { liveLink } from './pages.ts';

  let { publicBase = '', productBrand = false }: { publicBase?: string; productBrand?: boolean } = $props();

  // CBT is served by the dashboard and location hosts. Corporate links must
  // continue to reach the public site from each of those origins.
  function hrefFor(href: string): string {
    if (!publicBase || !href.startsWith('/')) return href;
    const path = href === routes.home ? '/' : href.replace(/^\/news(?=\/|$)/, '/blog');
    return new URL(path, publicBase).href;
  }

  const columns = $derived([
    { heading: 'CBT', links: [
      { label: 'Home', href: routes.telescopeApp },
      { label: 'Pricing', href: hrefFor('/cbt/plans') },
      { label: 'Features', href: hrefFor('/cbt/features') },
      { label: 'Terms and Conditions', href: 'https://corridora.ai/terms' },
      { label: 'Docs', href: hrefFor('/cbt/docs') },
    ] },
    { heading: 'Freebin', links: [
      { label: 'Home', href: 'https://corridora.ai/freebin' },
      { label: 'Pricing', href: 'https://corridora.ai/freebin/pricing' },
      { label: 'Features', href: 'https://corridora.ai/freebin/#capabilities' },
      { label: 'Terms and Conditions', href: 'https://corridora.ai/terms' },
      { label: 'Docs', href: 'https://corridora.ai/freebin/docs' },
    ] },
    { heading: 'Corridora', links: [
      { label: 'Home', href: hrefFor(routes.home) },
    ] },
    { heading: 'Company', links: [
      { label: 'Blog', href: hrefFor(routes.blog) },
      { label: 'Contact us', href: 'https://corridora.ai/contact' },
    ] },
  ]);
  const bottomLink = $derived.by(() => {
    const link = liveLink({ label: footer.signupLinkLabel, href: routes.signup });
    return link ? { ...link, href: hrefFor(link.href) } : undefined;
  });
</script>

<div class="site-footer">
  <MarketingFooter brandName={productBrand ? 'CBT by Corridora' : common.brandName} homeHref={productBrand ? routes.telescopeApp : hrefFor(routes.home)} taglineLines={productBrand ? ['Built for developers.'] : footer.taglineLines} {columns}
    copyright={common.copyright.replace('{year}', String(new Date().getFullYear()))}
    bottomTagline={productBrand ? 'Browser performance testing by Corridora.' : footer.bottomTagline}
    bottomLink={productBrand ? undefined : bottomLink}
    brand={productBrand ? productLogo : undefined} />
</div>

{#snippet productLogo()}<TelescopeBrand />{/snippet}

<style>
  @media (min-width: 981px) {
    .site-footer :global(.marketing-footer-grid) {
      grid-template-columns: minmax(0, 2fr) repeat(4, minmax(0, 1fr));
    }
  }
</style>
