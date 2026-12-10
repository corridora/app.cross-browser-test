import { routes } from './routes.ts';
// Public navigation and footer copy used by CBT.

export { routes } from './routes.ts';

export const common = {
  brandName: 'Corridora',
  pageLabels: { home: 'Home', product: 'Product', pricing: 'Pricing', docs: 'Docs', about: 'About Us', blog: 'Blog' },
  actions: { signupLabel: 'Get Started', demoLabel: 'Check out the demo', loginLabel: 'Login' },
  overviewLinkLabel: 'Overview',
  documentationLabel: 'Documentation',
  quickStartLinkLabel: 'Quick start',
  footerCompanyHeading: 'Company',
  docsLinkLabel: 'Explore Docs',
  allArticlesFilterLabel: 'All articles',
  breadcrumbAriaLabel: 'Breadcrumb',
  copyright: '© {year} Corridora',
} as const;

export const footer = {
  taglineLines: ['Full stack OpenTelemetry'],
  resourcesHeading: 'Build with Corridora',
  setupLinkLabel: 'AI-assisted setup',
  aiDocsLinkLabel: 'Docs for assistants',
  bottomTagline: 'Full stack OpenTelemetry troubleshooting.',
  signupLinkLabel: 'Get Started',
} as const;

export const productFeatures = [
  {
    slug: 'signals', title: 'Signals', headline: 'System insights for you and your agent.', icon: 'activity',
    description: 'Query traces, logs, metrics, and operational changes across applications and infrastructure.',
    note: 'Recorded identifiers connect traces and logs. Metrics and nearby events add perspective; proximity alone does not establish a cause.',
    source: '/docs/explore/telemetry',
  },
  {
    slug: 'browser-experience', title: 'Browser Experience', headline: 'Follow the customer symptom into the stack.', icon: 'browser',
    description: 'Investigate slow experiences with browser sessions and request timing, then follow the request into the backend.',
    note: 'Browser-to-backend correlation requires instrumentation and trace-context propagation. Optional capture and feature access determine the available session data.',
    source: '/docs/investigate/browser-to-backend',
  },
  {
    slug: 'mcp', title: 'MCP', headline: 'Give your agent the details to investigate.', icon: 'bot',
    description: 'Ask questions in chat with an agent connected through Model Context Protocol (MCP). Query telemetry, review findings, and work through the next check.',
    note: 'Your agent helps investigate. You review the evidence, choose the action, and verify recovery. Threads retain saved observations and references; underlying telemetry remains subject to retention.',
    source: '/docs/investigate/threads',
  },
  {
    slug: 'opentelemetry', title: 'OpenTelemetry Collection', headline: 'A common language across your stack.', icon: 'collector',
    description: 'Send supported signals from existing instrumentation. Give people and agents consistent data while keeping your current monitoring tools.',
    note: 'Setup recipes describe their runtime and signal scope. Follow each guide’s verification steps for the signals your application produces.',
    source: '/docs/collect/collector',
  },
  {
    slug: 'threads', title: 'Threads', headline: 'Keep everyone in the loop.', icon: 'message-square',
    description: 'Save useful findings from chat, share progress, and give the next teammate enough background to continue.',
    note: 'Threads save view context, notes, and identifiers. They do not archive every underlying telemetry record. Sharing and collaboration depend on plan access.',
    source: '/docs/investigate/threads',
  },
] as const;

export const pageTitle = (title: string) => '{title} — Corridora'.replace('{title}', title);
