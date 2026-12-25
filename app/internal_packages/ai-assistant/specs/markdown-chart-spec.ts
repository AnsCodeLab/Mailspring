import ReactDOM from 'react-dom';
import { renderReply } from '../lib/markdown/render';
import { parseChartSpec, niceTicks } from '../lib/markdown/chart';

const spec = (o: object) => JSON.stringify(o);

const BASE = {
  title: 'Alerts per day',
  labels: ['Mon', 'Tue', 'Wed'],
  series: [{ name: 'Alerts', data: [3, 7, 2] }],
};

describe('parseChartSpec', function () {
  it('accepts each chart type', function () {
    for (const type of ['bar', 'line', 'area', 'pie']) {
      const result = parseChartSpec(spec({ ...BASE, type }));
      expect(result.ok).toBe(true);
    }
  });

  it('accepts stacked bar and stacked area with several series', function () {
    const series = [
      { name: 'A', data: [1, 2, 3] },
      { name: 'B', data: [3, 2, 1] },
    ];
    expect(parseChartSpec(spec({ ...BASE, type: 'bar', stacked: true, series })).ok).toBe(true);
    expect(parseChartSpec(spec({ ...BASE, type: 'area', stacked: true, series })).ok).toBe(true);
  });

  it('accepts numeric labels such as years and shows them as text', function () {
    const result = parseChartSpec(
      spec({ type: 'line', labels: [2024, 2025], series: [{ name: 'A', data: [1, 2] }] })
    );
    if (!result.ok) throw new Error('expected ok');
    expect(result.spec.labels).toEqual(['2024', '2025']);
  });

  it('keeps the parsed fields', function () {
    const result = parseChartSpec(spec({ ...BASE, type: 'bar', unit: 'alerts' }));
    if (!result.ok) throw new Error('expected ok');
    expect(result.spec.title).toBe('Alerts per day');
    expect(result.spec.unit).toBe('alerts');
    expect(result.spec.labels).toEqual(['Mon', 'Tue', 'Wed']);
    expect(result.spec.series[0].data).toEqual([3, 7, 2]);
  });

  it('rejects text that is not JSON', function () {
    const result = parseChartSpec('{"type":"bar", oops');
    expect(result.ok).toBe(false);
  });

  const rejects: Array<[string, object]> = [
    ['an unknown type', { ...BASE, type: 'radar' }],
    ['a missing type', { ...BASE }],
    ['data shorter than labels', { ...BASE, type: 'bar', series: [{ name: 'A', data: [1, 2] }] }],
    [
      'data longer than labels',
      { ...BASE, type: 'bar', series: [{ name: 'A', data: [1, 2, 3, 4] }] },
    ],
    ['a string in the data', { ...BASE, type: 'bar', series: [{ name: 'A', data: [1, '2', 3] }] }],
    ['null in the data', { ...BASE, type: 'bar', series: [{ name: 'A', data: [1, null, 3] }] }],
    ['no labels', { ...BASE, type: 'bar', labels: [], series: [{ name: 'A', data: [] }] }],
    ['no series', { ...BASE, type: 'bar', series: [] }],
    ['a series without a name', { ...BASE, type: 'bar', series: [{ data: [1, 2, 3] }] }],
    [
      'more than 12 series',
      {
        ...BASE,
        type: 'bar',
        series: Array.from({ length: 13 }, (_, i) => ({ name: `s${i}`, data: [1, 2, 3] })),
      },
    ],
    [
      'more than 200 points',
      {
        type: 'line',
        labels: Array.from({ length: 201 }, (_, i) => `p${i}`),
        series: [{ name: 'A', data: Array.from({ length: 201 }, () => 1) }],
      },
    ],
    [
      'a pie with two series',
      {
        ...BASE,
        type: 'pie',
        series: [
          { name: 'A', data: [1, 2, 3] },
          { name: 'B', data: [1, 2, 3] },
        ],
      },
    ],
    [
      'a pie with a negative value',
      { ...BASE, type: 'pie', series: [{ name: 'A', data: [1, -2, 3] }] },
    ],
    ['a pie that sums to zero', { ...BASE, type: 'pie', series: [{ name: 'A', data: [0, 0, 0] }] }],
    ['stacked on a line chart', { ...BASE, type: 'line', stacked: true }],
    ['stacked on a pie', { ...BASE, type: 'pie', stacked: true }],
    [
      'a stacked bar with a negative value',
      { ...BASE, type: 'bar', stacked: true, series: [{ name: 'A', data: [1, -2, 3] }] },
    ],
  ];
  for (const [name, body] of rejects) {
    it(`rejects ${name}`, function () {
      const result = parseChartSpec(spec(body));
      expect(result.ok).toBe(false);
      if (result.ok === false) expect(result.error.length).toBeGreaterThan(0);
    });
  }

  it('rejects non-finite numbers that JSON.parse cannot produce but a loose parser would', function () {
    expect(
      parseChartSpec('{"type":"bar","labels":["a"],"series":[{"name":"A","data":[1e999]}]}').ok
    ).toBe(false);
  });
});

describe('niceTicks', function () {
  it('rounds the top of the range up to a round step', function () {
    expect(niceTicks(0, 7)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(0, 1000)).toEqual([0, 200, 400, 600, 800, 1000]);
  });

  it('includes negative values', function () {
    const ticks = niceTicks(-3, 5);
    expect(ticks[0]).toBeLessThan(-3);
    expect(ticks[ticks.length - 1]).toBeGreaterThan(5);
    expect(ticks).toContain(0);
  });

  it('returns a usable axis when every value is equal', function () {
    const ticks = niceTicks(0, 0);
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks[ticks.length - 1]).toBeGreaterThan(ticks[0]);
    const flat = niceTicks(5, 5);
    expect(flat[0]).toBeLessThan(5);
    expect(flat[flat.length - 1]).toBeGreaterThan(5);
  });

  it('avoids floating point noise in tick values', function () {
    expect(niceTicks(0, 0.3)).toEqual([0, 0.1, 0.2, 0.3]);
  });
});

describe('numeric edge cases', function () {
  const FAST_MS = 500;
  const allFinite = (host: HTMLElement) => {
    const nums = Array.from(host.querySelectorAll('svg *'))
      .flatMap((el) => Array.from(el.attributes))
      .filter((a) =>
        ['x', 'y', 'cx', 'cy', 'width', 'height', 'd', 'x1', 'x2', 'y1', 'y2'].includes(a.name)
      )
      .map((a) => a.value);
    return nums.length > 0 && nums.every((v) => !/NaN|Infinity/.test(v));
  };
  const draw = (type: string, data: number[], extra: object = {}) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const labels = data.map((_, i) => `p${i}`);
    const started = Date.now();
    ReactDOM.render(
      renderReply(
        '```chart\n' +
          JSON.stringify({ type, labels, series: [{ name: 'x', data }], ...extra }) +
          '\n```'
      ),
      host
    );
    const ms = Date.now() - started;
    return { host, ms };
  };

  const cases: Array<[string, number[]]> = [
    ['values a few float steps apart', [0.3, 0.30000000000000004]],
    ['values a float step apart above 100', [100.1, 100.10000000000001]],
    ['large values a few units apart', [1766620800001, 1766620800004]],
    ['tiny values', [0.001, 0.004]],
    ['the largest accepted values', [1e15, -1e15]],
  ];
  for (const [name, data] of cases) {
    for (const type of ['line', 'area', 'bar']) {
      it(`draws ${type} charts with ${name} with finite coordinates, quickly`, function () {
        const { host, ms } = draw(type, data);
        expect(host.querySelector('svg.ai-chart-svg')).not.toBeNull();
        expect(allFinite(host)).toBe(true);
        expect(ms).toBeLessThan(FAST_MS);
        ReactDOM.unmountComponentAtNode(host);
        host.remove();
      });
    }
  }

  it('terminates niceTicks for the inputs that used to loop forever', function () {
    const started = Date.now();
    for (const [lo, hi] of [
      [0.3, 0.30000000000000004],
      [100.1, 100.10000000000001],
      [1e16, 1e16 + 2],
      [5e-324, 1e-323],
    ]) {
      const ticks = niceTicks(lo, hi);
      expect(ticks.length).toBeGreaterThan(1);
      expect(ticks.length).toBeLessThan(13);
      expect(ticks.every(Number.isFinite)).toBe(true);
      expect(ticks[0]).toBeLessThan(lo);
      expect(ticks[ticks.length - 1]).toBeGreaterThan(hi);
    }
    expect(Date.now() - started).toBeLessThan(FAST_MS);
  });

  it('keeps finite, distinct ticks for a tiny but real range', function () {
    const ticks = niceTicks(1e-80, 1.0000001e-80);
    expect(ticks.every(Number.isFinite)).toBe(true);
    expect(new Set(ticks).size).toBe(ticks.length);
  });

  it('keeps distinct ticks for a narrow range at a large offset', function () {
    const ticks = niceTicks(1766620800001, 1766620800004);
    expect(ticks).toEqual([1766620800001, 1766620800002, 1766620800003, 1766620800004]);
  });

  it('rejects values too large to scale, so a stacked sum cannot overflow', function () {
    expect(
      parseChartSpec(
        spec({
          type: 'bar',
          stacked: true,
          labels: ['a'],
          series: [
            { name: 'A', data: [1e308] },
            { name: 'B', data: [1e308] },
          ],
        })
      ).ok
    ).toBe(false);
    expect(
      parseChartSpec(spec({ type: 'line', labels: ['a'], series: [{ name: 'A', data: [1e16] }] }))
        .ok
    ).toBe(false);
  });

  it('shows small values with significant digits instead of 0', function () {
    const { host } = draw('bar', [0.001, 0.004], { unit: 'x' });
    const texts = Array.from(host.querySelectorAll('svg text')).map((t) => t.textContent);
    expect(texts).toContain('0.004');
    expect(Array.from(host.querySelectorAll('rect > title')).map((t) => t.textContent)).toEqual([
      'x, p0: 0.001 x',
      'x, p1: 0.004 x',
    ]);
    expect(host.querySelector('svg').getAttribute('aria-label')).toContain('p1 0.004');
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
  });
});

describe('axis labels and baseline', function () {
  const draw = (type: string, data: number[]) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const labels = data.map((_, i) => `p${i}`);
    ReactDOM.render(
      renderReply(
        '```chart\n' + JSON.stringify({ type, labels, series: [{ name: 'x', data }] }) + '\n```'
      ),
      host
    );
    return host;
  };
  const tickTexts = (host: HTMLElement) =>
    Array.from(host.querySelectorAll('text.ai-chart-tick')).map((t) => t.textContent);

  for (const data of [
    [100.001, 100.004],
    [0.5001, 0.5004],
    [1766620800001, 1766620800004],
  ]) {
    it(`labels every tick of a narrow range ${JSON.stringify(data)} distinctly`, function () {
      const host = draw('line', data);
      const ticks = tickTexts(host);
      expect(ticks.length).toBeGreaterThan(2);
      expect(new Set(ticks).size).toBe(ticks.length);
      expect(ticks).toContain(String(data[0]));
      expect(ticks).toContain(String(data[1]));
      ReactDOM.unmountComponentAtNode(host);
      host.remove();
    });
  }

  it('keeps ordinary labels short', function () {
    const host = draw('bar', [3, 7, 2]);
    expect(tickTexts(host)).toEqual(['0', '2', '4', '6', '8']);
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
  });

  it('tells apart tooltip values that differ in later digits', function () {
    const host = draw('line', [100.001, 100.004]);
    const tips = Array.from(host.querySelectorAll('circle > title')).map((t) => t.textContent);
    expect(tips).toEqual(['x, p0: 100.001', 'x, p1: 100.004']);
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
  });

  it('draws the axis line inside the plot when the values are far from zero', function () {
    const host = draw('line', [90, 100, 95]);
    const axis = host.querySelector('line.ai-chart-axis');
    const viewBox = host.querySelector('svg').getAttribute('viewBox').split(' ').map(Number);
    const y = Number(axis.getAttribute('y1'));
    expect(axis.getAttribute('y2')).toBe(axis.getAttribute('y1'));
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(viewBox[3]);
    const grid = Array.from(host.querySelectorAll('line.ai-chart-grid')).map((l) =>
      Number(l.getAttribute('y1'))
    );
    expect(y).toBe(Math.max(...grid));
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
  });

  it('keeps the zero line where it is when zero is in range', function () {
    const host = draw('bar', [-2, 5]);
    const axis = host.querySelector('line.ai-chart-axis');
    const grid = Array.from(host.querySelectorAll('line.ai-chart-grid')).map((l) =>
      Number(l.getAttribute('y1'))
    );
    const y = Number(axis.getAttribute('y1'));
    expect(y).toBeLessThan(Math.max(...grid));
    expect(y).toBeGreaterThan(Math.min(...grid));
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
  });
});

describe('chart rendering', function () {
  const hosts: HTMLElement[] = [];
  const mountChart = (body: object | string, opts?: { streaming?: boolean }) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const json = typeof body === 'string' ? body : spec(body);
    ReactDOM.render(renderReply('```chart\n' + json + '\n```', opts), host);
    return host;
  };

  afterEach(function () {
    while (hosts.length) {
      const host = hosts.pop();
      ReactDOM.unmountComponentAtNode(host);
      host.remove();
    }
  });

  const two = [
    { name: 'Open', data: [3, 7, 2] },
    { name: 'Closed', data: [1, 4, 6] },
  ];

  it('draws a grouped bar chart with one bar per series per label', function () {
    const host = mountChart({ ...BASE, type: 'bar', series: two });
    const svg = host.querySelector('svg.ai-chart-svg');
    expect(svg).not.toBeNull();
    expect(svg.querySelectorAll('rect.ai-chart-bar').length).toBe(6);
    expect(host.querySelector('pre')).toBeNull();
  });

  it('draws a stacked bar chart with the same number of bars', function () {
    const host = mountChart({ ...BASE, type: 'bar', stacked: true, series: two });
    expect(host.querySelectorAll('rect.ai-chart-bar').length).toBe(6);
    const bars = Array.from(host.querySelectorAll('rect.ai-chart-bar'));
    // Bars are emitted series by series; stacked, the two series share an x position per label.
    expect(bars[0].getAttribute('x')).toBe(bars[3].getAttribute('x'));
    expect(bars[0].getAttribute('x')).not.toBe(bars[1].getAttribute('x'));
  });

  it('draws one line and one point marker per value for a line chart', function () {
    const host = mountChart({ ...BASE, type: 'line', series: two });
    expect(host.querySelectorAll('path.ai-chart-line').length).toBe(2);
    expect(host.querySelectorAll('circle.ai-chart-point').length).toBe(6);
    expect(host.querySelectorAll('path.ai-chart-area').length).toBe(0);
  });

  it('draws a filled area under each line for an area chart', function () {
    const host = mountChart({ ...BASE, type: 'area', series: two });
    expect(host.querySelectorAll('path.ai-chart-area').length).toBe(2);
    expect(host.querySelectorAll('path.ai-chart-line').length).toBe(2);
  });

  it('draws one slice per non-zero value for a pie chart', function () {
    const host = mountChart({
      ...BASE,
      type: 'pie',
      series: [{ name: 'Alerts', data: [3, 0, 7] }],
    });
    expect(host.querySelectorAll('.ai-chart-slice').length).toBe(2);
  });

  it('draws a pie with a single non-zero value as a full disc', function () {
    const host = mountChart({ ...BASE, type: 'pie', series: [{ name: 'A', data: [0, 5, 0] }] });
    expect(host.querySelectorAll('.ai-chart-slice').length).toBe(1);
  });

  it('shows a legend only when there are several series, and always for a pie', function () {
    const single = mountChart({ ...BASE, type: 'bar' });
    expect(single.querySelector('.ai-chart-legend')).toBeNull();
    const several = mountChart({ ...BASE, type: 'bar', series: two });
    expect(several.querySelectorAll('.ai-chart-legend li').length).toBe(2);
    const pie = mountChart({ ...BASE, type: 'pie' });
    expect(
      Array.from(pie.querySelectorAll('.ai-chart-legend li')).map((li) => li.textContent)
    ).toEqual(['Mon', 'Tue', 'Wed']);
  });

  it('gives each data point a tooltip with series, label, value and unit', function () {
    const host = mountChart({ ...BASE, type: 'bar', unit: 'alerts' });
    const titles = Array.from(host.querySelectorAll('rect.ai-chart-bar > title')).map(
      (t) => t.textContent
    );
    expect(titles).toEqual([
      'Alerts, Mon: 3 alerts',
      'Alerts, Tue: 7 alerts',
      'Alerts, Wed: 2 alerts',
    ]);
  });

  it('shows the title, axis labels and value ticks', function () {
    const host = mountChart({ ...BASE, type: 'bar' });
    expect(host.querySelector('.ai-chart-title').textContent).toBe('Alerts per day');
    const texts = Array.from(host.querySelectorAll('svg text')).map((t) => t.textContent);
    expect(texts).toContain('Mon');
    expect(texts).toContain('Wed');
    expect(texts).toContain('0');
    expect(texts).toContain('8');
  });

  it('is an accessible image whose label summarises the data', function () {
    const host = mountChart({ ...BASE, type: 'bar' });
    const svg = host.querySelector('svg.ai-chart-svg');
    expect(svg.getAttribute('role')).toBe('img');
    const label = svg.getAttribute('aria-label');
    expect(label).toContain('Alerts per day');
    expect(label).toContain('Tue 7');
  });

  it('scales with its container through the viewBox rather than a fixed size', function () {
    const host = mountChart({ ...BASE, type: 'bar' });
    const svg = host.querySelector('svg.ai-chart-svg');
    expect(svg.getAttribute('viewBox')).toMatch(/^0 0 \d+ \d+$/);
    expect(svg.getAttribute('width')).toBeNull();
  });

  it('colours series with classes and never with inline colour values', function () {
    const host = mountChart({ ...BASE, type: 'bar', series: two });
    expect(host.querySelectorAll('.ai-chart-series-1').length).toBeGreaterThan(0);
    expect(host.querySelectorAll('.ai-chart-series-2').length).toBeGreaterThan(0);
    expect(
      host.querySelector('svg [fill^="#"], svg [stroke^="#"], svg [style*="color"]')
    ).toBeNull();
  });

  it('draws a chart with all-zero data and a single point without error', function () {
    const zeros = mountChart({
      type: 'bar',
      labels: ['a', 'b'],
      series: [{ name: 'A', data: [0, 0] }],
    });
    expect(zeros.querySelectorAll('rect.ai-chart-bar').length).toBe(2);
    const one = mountChart({ type: 'line', labels: ['a'], series: [{ name: 'A', data: [4] }] });
    expect(one.querySelectorAll('circle.ai-chart-point').length).toBe(1);
  });

  it('falls back to the code and a note when the JSON is invalid', function () {
    const host = mountChart('{"type":"bar", oops');
    expect(host.querySelector('svg')).toBeNull();
    expect(host.querySelector('pre code').textContent).toBe('{"type":"bar", oops');
    expect(host.querySelector('.ai-chart-error').textContent).toContain("Couldn't draw this chart");
  });

  it('falls back when series and labels disagree in length', function () {
    const host = mountChart({
      type: 'bar',
      labels: ['a', 'b', 'c'],
      series: [{ name: 'A', data: [1, 2] }],
    });
    expect(host.querySelector('svg')).toBeNull();
    expect(host.querySelector('pre code')).not.toBeNull();
    expect(host.querySelector('.ai-chart-error')).not.toBeNull();
  });

  it('shows a drawing placeholder, not half-parsed JSON, while the fence is still open', function () {
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    ReactDOM.render(renderReply('```chart\n{"type":"bar","lab', { streaming: true }), host);
    expect(host.querySelector('.ai-chart-pending')).not.toBeNull();
    expect(host.querySelector('svg')).toBeNull();
    expect(host.querySelector('pre')).toBeNull();
    expect(host.textContent).not.toContain('"type"');
  });

  it('draws the chart as soon as its fence closes, even while the reply is still streaming', function () {
    const host = mountChart({ ...BASE, type: 'bar' }, { streaming: true });
    expect(host.querySelector('svg.ai-chart-svg')).not.toBeNull();
    expect(host.querySelector('.ai-chart-pending')).toBeNull();
  });

  it('shows the fallback, not the placeholder, if the reply ended with the fence still open', function () {
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    ReactDOM.render(renderReply('```chart\n{"type":"bar","lab'), host);
    expect(host.querySelector('.ai-chart-pending')).toBeNull();
    expect(host.querySelector('.ai-chart-error')).not.toBeNull();
  });

  it('does not redraw a finished chart when later text streams in', function () {
    const md = '```chart\n' + spec({ ...BASE, type: 'bar' }) + '\n```\n\nNote';
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    ReactDOM.render(renderReply(md, { streaming: true }), host);
    const svg = host.querySelector('svg');
    ReactDOM.render(renderReply(md + ' that continues', { streaming: true }), host);
    expect(host.querySelector('svg')).toBe(svg);
  });
});
