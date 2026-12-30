import { harMediaAxis } from '@corridora/design-system/har-media';
import type { WaterfallChart } from '@corridora/waterfall';
import './media-waterfall.css';

/**
 * The published chart labels time from request one. The media component seeks
 * from the start of the clip. Keep its request scale and label that scale in
 * clip time, including after the chart rebuilds its grid on resize or filtering.
 */
export function mediaRuler(root: HTMLElement, aligned: boolean[]) {
  const clocks = new WeakMap<
    WaterfallChart,
    { offset: number; duration: number; interval: number }
  >();

  function refresh() {
    root.querySelectorAll('.waterfall-scroll').forEach((view, index) => {
      const chart = view.querySelector<WaterfallChart>('waterfall-chart');
      if (!aligned[index] || !chart?.har) return;
      const ticks = chart.querySelectorAll<HTMLElement>('.wf-tick');
      let clock = clocks.get(chart);
      if (!clock) {
        const { durationMs, offsetMs } = harMediaAxis(chart.har);
        if (!offsetMs || durationMs <= 0) return;
        const interval = ticks.length
          ? Math.round((parseFloat(ticks[0].style.left) * durationMs) / 100)
          : 0;
        clock = { offset: offsetMs, duration: durationMs, interval };
        clocks.set(chart, clock);
      }
      const { offset, duration, interval } = clock;
      const grid = chart.querySelectorAll<HTMLElement>('.wf-grid-line');
      // Retain the chart's tick spacing, starting on a whole interval in clip time.
      ticks.forEach((tick, i) => {
        const ms = (Math.round(offset / interval) + i + 1) * interval;
        const left = ((ms - offset) / duration) * 100;
        tick.hidden = left >= 100;
        tick.style.left = `${left}%`;
        const label = `${ms / 1000}s`;
        if (tick.textContent !== label) tick.textContent = label;
        if (grid[i]) {
          grid[i].hidden = tick.hidden;
          grid[i].style.left = tick.style.left;
        }
      });
      for (const line of chart.querySelectorAll<HTMLElement>('.wf-event-line')) {
        const ms = offset + (parseFloat(line.style.left) * duration) / 100;
        line.dataset.label = `${line.dataset.name} ${Math.round(ms)} ms`;
      }
    });
  }

  function hover(event: MouseEvent) {
    const chart =
      event.target instanceof Element
        ? event.target.closest<WaterfallChart>('waterfall-chart')
        : null;
    if (!chart) return;
    const clock = clocks.get(chart);
    const scrubber = chart.querySelector<HTMLElement>('.wf-scrubber--visible');
    if (!clock || !scrubber?.firstElementChild) return;
    const ms = clock.offset + (parseFloat(scrubber.style.left) * clock.duration) / 100;
    scrubber.firstElementChild.textContent = `${Math.round(ms)} ms`;
  }

  const changes = new MutationObserver(records => {
    // Ignore playback and hover text changes. Only watch the chart's structural updates.
    if (
      records.some(
        ({ target }) =>
          target instanceof Element &&
          target.matches(
            'waterfall-chart, .har-waterfall, .wf-ruler, .wf-grid-overlay, .wf-events-overlay',
          ),
      )
    )
      refresh();
  });
  changes.observe(root, { childList: true, subtree: true });
  root.addEventListener('mousemove', hover);
  refresh();
  return {
    update(next: boolean[]) {
      aligned = next;
      refresh();
    },
    destroy() {
      changes.disconnect();
      root.removeEventListener('mousemove', hover);
    },
  };
}
