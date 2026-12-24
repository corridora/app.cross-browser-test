import { readBrowserSecurityOptions } from './captureObservations.js';
import type { BrowserSecurityOptions } from './types.js';
import { z } from 'zod';

export const CookieSchema = z
  .object({
    name: z.string(),
    value: z.string(),
    domain: z.string().optional(),
    path: z.string().optional(),
    expires: z.number().optional(),
    httpOnly: z.boolean().optional(),
    secure: z.boolean().optional(),
    sameSite: z.enum(['Strict', 'Lax', 'None']).optional(),
    url: z.string().optional(),
  })
  .passthrough();

export const CookiesSchema = z.union([z.array(CookieSchema), CookieSchema]);

export const HeadersSchema = z.record(z.string(), z.string());

export const SensitiveHeadersSchema = z
  .array(z.string().regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/))
  .max(50)
  .transform(names => [...new Set(names.map(name => name.toLowerCase()))]);

export const AuthSchema = z.object({
  username: z.string(),
  password: z.string(),
  origin: z.string().optional(),
  send: z.enum(['unauthorized', 'always']).optional(),
});

export const FirefoxPrefsSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean()]),
);

export const OverrideHostSchema = z.record(z.string(), z.string());

export const DelaySchema = z.record(z.string(), z.number());

export const StringArraySchema = z.array(z.string());

export const PositiveIntSchema = z.coerce.number().int().positive();
export const PositiveFloatSchema = z.coerce.number().positive();

/** Bounded passive observer selection; native browser feature detection remains authoritative. */
export const BrowserTimingsSchema = z.union([
  z.literal(false),
  z
    .object({
      element: z.boolean().optional(),
      event: z.boolean().optional(),
      longtask: z.boolean().optional(),
      longAnimationFrame: z.boolean().optional(),
      softNavigation: z.boolean().optional(),
      lifecycle: z.boolean().optional(),
      navigation: z.boolean().optional(),
      resource: z.boolean().optional(),
      detailedAttribution: z.boolean().optional(),
      childFrames: z.boolean().optional(),
      workers: z.boolean().optional(),
      container: z.boolean().optional(),
      selfProfiling: z.boolean().optional(),
      annotations: z
        .array(
          z
            .object({
              selector: z
                .string()
                .min(1)
                .max(256)
                .refine(
                  value =>
                    !Array.from(value).some(
                      char =>
                        char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
                    ),
                ),
              kind: z.enum(['element', 'container']),
            })
            .strict(),
        )
        .max(16)
        .optional(),
      videoSelectors: z
        .array(
          z
            .string()
            .min(1)
            .max(256)
            .refine(
              value =>
                !Array.from(value).some(
                  char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
                ),
            ),
        )
        .max(4)
        .optional(),
      eventDurationThreshold: z
        .number()
        .int()
        .min(16)
        .max(104)
        .refine(value => value % 8 === 0)
        .optional(),
    })
    .strict(),
]);

/** Strict optional passive modules; feature selections never enable active scanners. */
export const BrowserSecuritySchema = z
  .custom<boolean | BrowserSecurityOptions>(
    value => readBrowserSecurityOptions(value) !== null,
    'Use a boolean or bounded passive security selections.',
  )
  .transform(
    value =>
      readBrowserSecurityOptions(value) as boolean | BrowserSecurityOptions,
  );
