// Canonical public destinations and host-local marketing paths.
export const CORPORATE_ORIGIN = 'https://corridora.ai';
const FREEBIN_BASE = `${CORPORATE_ORIGIN}/freebin`;
const CBT_APP_BASE = 'https://app.corridora.ai/cbt';

export const routes = {
  // site7 served the homepage at "/"; in this workspace "/" opens the dashboard.
  home: '/site',
  product: '/product',
  pricing: '/pricing',
  docs: '/docs',
  about: '/about',
  // /blog is the in-app editor; the public reading pages use /news in this workspace.
  blog: '/news',
  blogPost: '/news/[slug]',
  signup: '/signup',
  accountSignup: 'https://app.corridora.ai/signup',
  preview: '/site#preview',
  verified: '/verified',
  walkthrough: '/walkthrough',
  // Demo goes to the in-app Ask page we rebuilt (was https://app-demo.corridora.ai).
  demo: '/investigate',
  demoThreads: '/investigate/threads',
  login: 'https://app.corridora.ai/login',
  quickStart: '/docs/start/quick-start',
  collector: '/docs/collect/collector',
  browserToBackend: '/docs/investigate/browser-to-backend',
  threads: '/product/threads',
  aiInstrumentation: '/docs/ai/instrumentation',
  threadsGuide: '/docs/investigate/threads',
  // Published destinations remain separate from the local design-system routes.
  publishedDocs: 'https://www.corridora.ai/docs',
  publishedBlog: 'https://www.corridora.ai/blog',
  llms: 'https://www.corridora.ai/llms.txt',
  freebin: FREEBIN_BASE,
  freebinGithub: 'https://github.com/corridora/freebin',
  freebinProduct: '/product/freebin',
  telescopeProduct: '/product/cbt',
  telescopeApp: CBT_APP_BASE,
  publicTerms: `${CORPORATE_ORIGIN}/terms`,
  publicPrivacy: `${CORPORATE_ORIGIN}/privacy`,
  publicContact: `${CORPORATE_ORIGIN}/contact`,
  freebinPricing: `${FREEBIN_BASE}/pricing`,
  freebinFeatures: `${FREEBIN_BASE}/#capabilities`,
  freebinDocs: `${FREEBIN_BASE}/docs`,
  freebinDemo: `${FREEBIN_BASE}/demo`,
  freebinManage: `${FREEBIN_BASE}/manage`,
  freebinAccount: `${FREEBIN_BASE}/account`,
  telescopePlans: '/cbt/plans',
  telescopeFeatures: '/cbt/features',
  telescopeDocs: '/cbt/docs',
  telescopeDemo: `${CBT_APP_BASE}/demo`,
  telescopePlannedFeatures: `${CBT_APP_BASE}/planned-features`,
  telescopeRun: `${CBT_APP_BASE}/locations`,
} as const;
