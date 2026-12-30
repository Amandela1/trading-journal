import {day, fmt, h, month, side, tone} from './ui.js';

const d3 = window.d3;
const COLOR = {good: 'var(--good)', bad: 'var(--bad)', '': 'var(--flat)'};

/** Draws once the box is on the page, and again when its width changes. */
function drawn(className, draw) {
  const box = h(`div.${className}`);
  let width = 0;
  new ResizeObserver(() => {
    if (box.clientWidth === width || !box.clientWidth) return;
    width = box.clientWidth;
    box.replaceChildren();
    draw(box, width);
  }).observe(box);
  return box;
}

function hover(box, svg, width, xs, describe) {
  const tip = box.appendChild(h('div.tip', {hidden: true}));
  svg.on('pointermove pointerdown', (event) => {
    const x = d3.pointer(event, svg.node())[0], i = d3.leastIndex(xs, (a, b) => Math.abs(a - x) - Math.abs(b - x));
    tip.hidden = false;
    tip.textContent = describe(i);
    tip.style.left = `${Math.max(0, Math.min(width - tip.offsetWidth, xs[i] + 12))}px`;
  }).on('pointerleave', () => { tip.hidden = true; });
}

function frame(box, width, height, y, label, title) {
  const svg = d3.select(box).append('svg').attr('width', width).attr('height', height).attr('role', 'img').attr('aria-label', title);
  const ticks = y.ticks(5), g = svg.append('g');
  const text = g.selectAll('text').data(ticks).join('text').attr('y', (d) => y(d) + 4).text(label);
  const left = Math.ceil(d3.max(text.nodes(), (n) => n.getComputedTextLength())) + 10;
  text.attr('x', left - 10).attr('text-anchor', 'end');
  g.selectAll('line').data(ticks).join('line').attr('x1', left).attr('x2', width).attr('y1', y).attr('y2', y).attr('class', (d) => d === 0 ? 'zero' : 'grid');
  return {svg, left};
}

const empty = () => h('p.quiet', 'Nothing to show here yet.');

/** key is "total" for R or "money" for dollars. */
export function equity(line, key = 'total') {
  if (!line.length) return empty();
  const value = (t) => t[key], show = key === 'total' ? fmt.r : fmt.usd, height = 280;
  return drawn('plot', (box, width) => {
    const points = [{i: 0, total: 0, money: 0}, ...line], y = d3.scaleLinear(d3.extent(points, value), [height - 28, 12]).nice();
    const {svg, left} = frame(box, width, height, y, (v) => key === 'total' ? `${v}R` : `$${v}`, `Running total, ending at ${show(value(line.at(-1)))}`);
    const x = d3.scaleLinear([0, line.length], [left + 4, width - 10]);
    svg.append('path').attr('class', 'area').attr('d', d3.area().x((t) => x(t.i)).y0(y(0)).y1((t) => y(value(t)))(points));
    svg.append('path').attr('class', 'line').attr('d', d3.line().x((t) => x(t.i)).y((t) => y(value(t)))(points));
    if (width / line.length > 7) svg.selectAll('circle').data(line).join('circle').attr('cx', (t) => x(t.i)).attr('cy', (t) => y(value(t))).attr('r', 4).style('fill', (t) => COLOR[tone(t.r)]);
    svg.append('text').attr('x', left + 4).attr('y', height - 6).text(day(line[0].date));
    if (line.length > 1) svg.append('text').attr('x', width - 4).attr('y', height - 6).attr('text-anchor', 'end').text(day(line.at(-1).date));
    hover(box, svg, width, line.map((t) => x(t.i)), (i) => `${day(line[i].date)}\n${line[i].pair} ${side(line[i].dir)}, ${line[i].outcome}\nTrade ${key === 'total' ? fmt.r(line[i].r) : fmt.usd(line[i].pnl || 0)}\nTotal ${show(value(line[i]))}`);
  });
}

function columns(items, {value, color, label, title, names, describe, limit}) {
  if (!items.length) return empty();
  const height = 200;
  return drawn('plot', (box, width) => {
    const top = Math.max(0, d3.max(items, value), limit || 0), y = d3.scaleLinear([Math.min(0, d3.min(items, value)), top], [height - 26, 18]).nice();
    const {svg, left} = frame(box, width, height, y, label, title);
    const x = d3.scaleBand(d3.range(items.length), [left + 4, width]).padding(0.25), middle = (_, i) => x(i) + x.bandwidth() / 2;
    svg.selectAll('rect').data(items).join('rect').attr('x', (_, i) => x(i)).attr('width', x.bandwidth()).attr('rx', 2)
      .attr('y', (t) => Math.min(y(0), y(value(t)))).attr('height', (t) => Math.max(1, Math.abs(y(value(t)) - y(0)))).style('fill', color);
    if (limit) {
      svg.append('line').attr('class', 'limit').attr('x1', left).attr('x2', width).attr('y1', y(limit)).attr('y2', y(limit));
      svg.append('text').attr('x', width).attr('y', y(limit) - 5).attr('text-anchor', 'end').text(`Your limit, $${limit}`);
    }
    if (names) {
      const every = Math.ceil(48 / x.step());
      svg.append('g').selectAll('text').data(items).join('text').attr('x', middle).attr('y', height - 6).attr('text-anchor', 'middle').text((t, i) => i % every ? '' : names(t));
    } else svg.append('text').attr('x', left + 4).attr('y', height - 6).text('Oldest to newest');
    hover(box, svg, width, items.map(middle), (i) => describe(items[i]));
  });
}

export const months = (groups) => columns(groups.toSorted((a, b) => a.name.localeCompare(b.name)), {
  value: (g) => g.total, color: (g) => COLOR[tone(g.total)], label: (v) => `${v}R`, title: 'Total R by month', names: (g) => month(g.name),
  describe: (g) => `${month(g.name)}\n${fmt.r(g.total)} over ${g.n}`,
});

export const risks = (line, limit) => columns(line.filter((t) => t.risk !== null), {
  value: (t) => t.risk, color: (t) => limit && t.risk > limit * 1.01 ? 'var(--bad)' : 'var(--sky)', label: (v) => `$${v}`, title: 'Dollars at risk on each trade', limit,
  describe: (t) => `${day(t.date)}\n${t.pair}\nRisk ${fmt.cash(t.risk)}`,
});

/** One row for each group: a bar from zero, the main number and a note. */
export function bars(rows) {
  if (!rows.length) return empty();
  const low = Math.min(0, ...rows.map((g) => g.value)), high = Math.max(0.01, ...rows.map((g) => g.value)), at = (v) => 100 * (v - low) / (high - low);
  return h('div.bars', rows.map((g) => {
    const from = at(Math.min(0, g.value));
    return h('div.bar', h('span', g.name),
      h('span.track', h('i', {style: {left: `${from}%`, width: `${Math.max(0.8, at(Math.max(0, g.value)) - from)}%`, background: COLOR[g.tone ?? tone(g.value)]}}), h('u', {style: {left: `${at(0)}%`}})),
      h(`b.${tone(g.value) || 'even'}`, g.shown ?? fmt.r(g.value)), h('small', g.note || ''));
  }));
}
export const groupBars = (groups) => bars(groups.toSorted((a, b) => b.avg - a.avg).map((g) => ({name: g.name, value: g.avg, note: `${g.winRate}% of ${g.n}`})));
