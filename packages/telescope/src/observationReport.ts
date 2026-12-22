import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  readBrowserTimings,
  readBrowserSecurityAudit,
  SECURITY_RULES,
} from './captureObservations.js';
const escape = (value: unknown) =>
  String(value).replace(
    /[&<>"']/g,
    character =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ]!,
  );
/** Render private exported diagnostics as inert HTML, using the same definitions as hosted reports. */
export function renderObservationReport(directory: string): string {
  const load = (name: string, limit: number): unknown => {
    const file = path.join(directory, name);
    try {
      return statSync(file).size <= limit
        ? JSON.parse(readFileSync(file, 'utf8'))
        : null;
    } catch {
      return null;
    }
  };
  let html = '';
  if (existsSync(path.join(directory, 'browser-timings.json'))) {
    const data = readBrowserTimings(load('browser-timings.json', 1024 * 1024));
    html +=
      '<section class="panel"><h2>Native browser timings</h2><p>Main-document observations. Lab INP covers the retained document, not field INP. Windowed blocking uses FCP to capture end or first hidden, not Lighthouse TTI. Missing or partial inputs remain unavailable.</p><a href="browser-timings.json">Timing JSON</a>';
    if (!data)
      html +=
        '<p>Unsupported or unavailable timing schema. The original JSON is retained.</p>';
    else {
      html += `<p>${escape(data.status)}; ${data.entries.length} retained entries; ${data.dropped} omitted.</p>`;
      for (const doc of data.documents)
        html += `<p>${escape(doc.id)}: enabled ${escape(doc.enabled.join(', '))}; failed ${escape(doc.failed.join(', ')) || 'none'}; ${doc.clockMapping === 'bracketed' ? `bracketed clock mapping ±${doc.clockUncertaintyMs.toFixed(1)} ms` : 'clock mapping unavailable; document-local time only'}.</p>`;
      for (const summary of data.summaries)
        html += `<p>${escape(summary.documentId)} / activation ${summary.activation}: observed lab INP ${summary.observedInpMs === null ? 'Unavailable' : summary.observedInpMs.toFixed(1) + ' ms'}; windowed blocking ${summary.blockingMs === null ? 'Unavailable' : summary.blockingMs.toFixed(1) + ' ms'}; ${escape(summary.status)}.</p>`;
      html +=
        '<div style="overflow:auto;max-height:32rem"><table><thead><tr><th>Context</th><th>Entry</th><th>Document time</th><th>Duration</th><th>Scalar evidence</th></tr></thead><tbody>';
      for (const entry of data.entries.slice(0, 200))
        html += `<tr><td>${escape(entry.documentId)} / ${entry.activation}</td><td>${escape(entry.entryType)} ${escape(entry.name)}</td><td>${entry.startTime.toFixed(1)} ms</td><td>${entry.duration.toFixed(1)} ms</td><td><code>${escape(JSON.stringify(entry.values))}</code></td></tr>`;
      html +=
        '</tbody></table></div><p>Up to 200 rows shown; the bounded JSON retains the complete dataset. Setup/custom-metric annotations qualify document scores.</p>';
    }
    html += '</section>';
  }
  if (existsSync(path.join(directory, 'security-audit.json'))) {
    const data = readBrowserSecurityAudit(
      load('security-audit.json', 128 * 1024),
    );
    html +=
      '<section class="panel"><h2>Browser security checks</h2><p>Passive review of observed policies and accepted cookie attributes. No attack payloads or additional requests. Findings do not prove exploitability; no findings do not prove security. Cookie values, raw policies and URLs are excluded.</p><a href="security-audit.json">Security JSON</a>';
    if (!data)
      html +=
        '<p>Unsupported or unavailable security schema. The original JSON is retained.</p>';
    else {
      html += `<p>${escape(data.status)}; ${data.navigations} navigation requests; ${data.requests} observed requests; ${data.cookieCount} cookies at the final URL; ${data.dropped} observations omitted.</p><ul>`;
      for (const finding of data.findings)
        html += `<li><strong>${escape(SECURITY_RULES[finding.rule].title)}</strong>: ${escape(finding.severity)}, ${escape(finding.confidence)}, navigation ${finding.navigation}, ${finding.count} observation(s). ${escape(SECURITY_RULES[finding.rule].remediation)}</li>`;
      html += '</ul>';
    }
    html += '</section>';
  }
  return html;
}
