<script lang="ts">
  import TelescopeBrand from '../../../src/lib/host/TelescopeBrand.svelte';
  import MarketingFooter from '@corridora/design-system/components/MarketingFooter.svelte';
  import { common, footer } from './site7-copy.ts';
  import { routes } from './routes.ts';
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
      { label: 'Pricing', href: hrefFor(routes.telescopePlans) },
      { label: 'Features', href: hrefFor(routes.telescopeFeatures) },
      { label: 'Terms and Conditions', href: routes.publicTerms },
      { label: 'Docs', href: hrefFor(routes.telescopeDocs) },
    ] },
    { heading: 'Freebin', links: [
      { label: 'Home', href: routes.freebin },
      { label: 'Pricing', href: routes.freebinPricing },
      { label: 'Features', href: routes.freebinFeatures },
      { label: 'Terms and Conditions', href: routes.publicTerms },
      { label: 'Docs', href: routes.freebinDocs },
    ] },
    { heading: 'Corridora', links: [
      { label: 'Home', href: hrefFor(routes.home) },
    ] },
    { heading: 'Company', links: [
      { label: 'Blog', href: hrefFor(routes.blog) },
      { label: 'Contact us', href: routes.publicContact },
      { label: 'Privacy Policy', href: routes.publicPrivacy },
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
