import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { readBrowserTelemetry } from './runtimeTelemetryProjection.js';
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
  if (existsSync(path.join(directory, 'browser-telemetry.json'))) {
    const data = readBrowserTelemetry(
      load('browser-telemetry.json', 1024 * 1024),
    );
    html +=
      '<section class="panel"><h2>Browser runtime diagnostics</h2><p>Page-target counters and supported main-document observations. These are not whole-browser/device utilization. Heap and DOM values are gauges; script/layout/style durations may overlap. Missing values and document/reset gaps are unavailable.</p><a href="browser-telemetry.json">Private runtime JSON</a>';
    if (!data)
      html +=
        '<p>Unsupported or unavailable runtime schema. Original JSON is retained.</p>';
    else {
      html += `<p>${escape(data.collector)}; ${escape(data.status)}; ${data.samples.length} samples; ${data.dropped} omitted; clock uncertainty ±${data.clockUncertaintyMs.toFixed(1)} ms.</p>`;
      if (data.provenance)
        html += `<p>${escape(data.provenance.engine)} / ${escape(data.provenance.channel)} / ${escape(data.provenance.browserVersion ?? 'Unknown version')}; Playwright ${escape(data.provenance.playwrightVersion)}; agent ${escape(data.provenance.agentVersion)}. User agent source: ${escape(data.provenance.userAgentSource)}.</p>`;
      if (data.overhead)
        html += `<p>${data.overhead.queries} collector queries; ${data.overhead.queryTotalMs.toFixed(1)} ms query wall time; ${data.overhead.missedTicks} missed ticks; ${data.overhead.queryFailures} failed queries. Instrumentation time is not subtracted from measurements.</p>`;
      const scalar = (value: number | null | undefined) =>
        value == null ? 'Unavailable' : value.toFixed(2);
      html +=
        '<details><summary>Runtime samples</summary><div style="overflow:auto;max-height:24rem"><table><thead><tr><th>Time (ms)</th><th>Segment / gap</th><th>CPU %</th><th>Task ms</th><th>Encoded bytes</th><th>Heap MiB</th><th>Nodes</th><th>Listeners</th><th>Script / layout / style ms</th></tr></thead><tbody>';
      for (const sample of data.samples.slice(0, 200))
        html += `<tr><td>${sample.ms.toFixed(1)}</td><td>${sample.segment ?? 'Unknown'} / ${escape(sample.gap ?? 'none')}</td><td>${scalar(sample.cpuPercent)}</td><td>${scalar(sample.mainThreadMs)}</td><td>${scalar(sample.receivedBytes)}</td><td>${scalar(sample.heapUsedBytes == null ? null : sample.heapUsedBytes / 1024 ** 2)}</td><td>${scalar(sample.nodes)}</td><td>${scalar(sample.listeners)}</td><td>${scalar(sample.scriptMs)} / ${scalar(sample.layoutMs)} / ${scalar(sample.styleMs)}</td></tr>`;
      html +=
        '</tbody></table></div><p>First 200 samples shown. Private JSON retains the bounded dataset.</p></details>';
      if (data.boundaries?.length)
        html += `<p>Runner boundaries: ${data.boundaries.map(boundary => `${escape(boundary.kind)}${boundary.step ? ` ${escape(boundary.step)}` : ''} at ${boundary.ms.toFixed(1)} ms`).join('; ')}.</p>`;
    }
    html += '</section>';
  }
  if (existsSync(path.join(directory, 'browser-timings.json'))) {
    const data = readBrowserTimings(load('browser-timings.json', 1024 * 1024));
    html +=
      '<section class="panel"><h2>Native browser timings</h2><p>Selected-context observations. Lab INP covers qualified main-document activation windows, not field INP. Frames/workers remain independent. Windowed blocking uses FCP to capture end or first hidden, not Lighthouse TTI. Missing or partial inputs remain unavailable.</p><a href="browser-timings.json">Timing JSON</a>';
    if (!data)
      html +=
        '<p>Unsupported or unavailable timing schema. The original JSON is retained.</p>';
    else {
      html += `<p>${escape(data.status)}; ${data.entries.length} retained entries; ${data.dropped} omitted.</p>`;
      for (const doc of data.documents)
        html += `<p>${escape(doc.id)} (${escape(doc.context ?? 'main-document')} ${escape(doc.contextId ?? '')}${doc.late ? ', installed late' : ''}): enabled ${escape(doc.enabled.join(', '))}; failed ${escape(doc.failed.join(', ')) || 'none'}; ${doc.clockMapping === 'bracketed' ? `bracketed clock mapping ±${doc.clockUncertaintyMs.toFixed(1)} ms` : 'clock mapping unavailable; document-local time only'}.</p>`;
      if (data.overhead)
        html += `<p>Collector accounting: ${data.overhead.packets} packets; ${data.overhead.observerMs.toFixed(1)} ms observer work; ${data.overhead.flushMs.toFixed(1)} ms flush wall time; ${data.overhead.flushTimeouts} incomplete flushes. Not measured page slowdown.</p>`;
      for (const doc of data.documents)
        for (const module of doc.modules ?? [])
          html += `<p>${escape(doc.id)} ${escape(module.name)}: ${escape(module.status)}; ${module.count} records/annotations; ${module.dropped} omitted.</p>`;
      for (const route of (data.routes ?? []).slice(0, 100))
        html += `<p>SPA ${escape(route.documentId)} / interaction ${route.interactionId}: ${route.candidateCount} matching candidates; ${escape(route.status)}; ${escape(route.boundary)}; observed largest paint ${route.largestPaintTime === null ? 'Unavailable' : route.largestPaintTime.toFixed(1) + ' ms'}. Not official final SPA LCP.</p>`;
      for (const summary of data.summaries)
        html += `<p>${escape(summary.documentId)} / activation ${summary.activation}: observed lab INP ${summary.observedInpMs === null ? 'Unavailable' : summary.observedInpMs.toFixed(1) + ' ms'}; windowed blocking ${summary.blockingMs === null ? 'Unavailable' : summary.blockingMs.toFixed(1) + ' ms'}; ${escape(summary.status)}.</p>`;
      html +=
        '<div style="overflow:auto;max-height:32rem"><table><thead><tr><th>Context</th><th>Entry</th><th>Document time</th><th>Duration</th><th>Scalar evidence</th></tr></thead><tbody>';
      for (const entry of data.entries.slice(0, 200))
        html += `<tr><td>${escape(entry.documentId)} / ${entry.activation}</td><td>${escape(entry.entryType)} ${escape(entry.name)}</td><td>${entry.startTime.toFixed(1)} ms</td><td>${entry.duration.toFixed(1)} ms</td><td><code>${escape(JSON.stringify({ values: entry.values, target: entry.target, rect: entry.rect, sources: entry.sources, tasks: entry.tasks, scripts: entry.scripts, paint: entry.paint, initialPaint: entry.initialPaint, profile: entry.profile, provenance: entry.provenance }))}</code></td></tr>`;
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
      if (data.ruleRevision)
        html += `<li>Rule revision ${data.ruleRevision}; stable category fingerprints. Suppressed findings remain in this private export.</li>`;
      if (data.modules)
        html += `<li>Optional module availability: ${escape(JSON.stringify(data.modules))}. DOM inventory is final-document only; cookies are final-URL only.</li>`;
      if (data.inventory)
        html += `<li>Bounded count-only inventory: ${escape(JSON.stringify(data.inventory))}</li>`;
      if (data.outcomes)
        html += `<li>Coverage outcomes: ${escape(JSON.stringify(data.outcomes))}</li>`;
      if (data.policies)
        html += `<li>Policy parse counts: ${escape(JSON.stringify(data.policies))}</li>`;
      if (data.overhead)
        html += `<li>Collector accounting (not page slowdown): ${escape(JSON.stringify(data.overhead))}</li>`;
      for (const finding of data.findings)
        html += `<li>${finding.suppressed ? 'Suppressed · ' : ''}${escape(finding.fingerprint ?? '')} · <strong>${escape(SECURITY_RULES[finding.rule].title)}</strong>: ${escape(finding.severity)}, ${escape(finding.confidence)}, navigation ${finding.navigation}, ${finding.count} observation(s). ${escape(SECURITY_RULES[finding.rule].remediation)}</li>`;
      html += '</ul>';
    }
    html += '</section>';
  }
  return html;
}
