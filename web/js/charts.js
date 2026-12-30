import {day, fmt, h, month, shortDay, side, tone} from './ui.js';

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

/** The running total. `line` comes from running(), one point for each trade. */
export function equity(line, unit, height = 280) {
  if (!line.length) return empty();
  return drawn('plot', (box, width) => {
    const points = [{i: 0, sum: 0}, ...line], y = d3.scaleLinear(d3.extent(points, (t) => t.sum), [height - 28, 12]).nice();
    const {svg, left} = frame(box, width, height, y, unit.axis, `Running total, ending at ${unit.show(line.at(-1).sum)}`);
    const x = d3.scaleLinear([0, line.length], [left + 4, width - 10]);
    svg.append('path').attr('class', 'area').attr('d', d3.area().x((t) => x(t.i)).y0(y(0)).y1((t) => y(t.sum))(points));
    svg.append('path').attr('class', 'line').attr('d', d3.line().x((t) => x(t.i)).y((t) => y(t.sum))(points));
    if (width / line.length > 7) svg.selectAll('circle').data(line).join('circle').attr('cx', (t) => x(t.i)).attr('cy', (t) => y(t.sum)).attr('r', 4).style('fill', (t) => COLOR[tone(t.won)]);
    svg.append('text').attr('x', left + 4).attr('y', height - 6).text(day(line[0].date));
    if (line.length > 1) svg.append('text').attr('x', width - 4).attr('y', height - 6).attr('text-anchor', 'end').text(day(line.at(-1).date));
    hover(box, svg, width, line.map((t) => x(t.i)), (i) => `${day(line[i].date)}\n${line[i].pair} ${side(line[i].dir)}, ${line[i].outcome}\nTrade ${unit.show(unit.value(line[i]) || 0)}\nTotal ${unit.show(line[i].sum)}`);
  });
}

/** How far the running total sits below its highest point. */
export function drops(line, unit, height = 200) {
  if (!line.length) return empty();
  return drawn('plot', (box, width) => {
    const points = [{i: 0, below: 0}, ...line], y = d3.scaleLinear([Math.min(-0.01, d3.min(points, (t) => t.below)), 0], [height - 28, 12]).nice();
    const {svg, left} = frame(box, width, height, y, unit.axis, `Distance below the high point, at worst ${unit.size(d3.min(line, (t) => t.below))}`);
    const x = d3.scaleLinear([0, line.length], [left + 4, width - 10]);
    svg.append('path').attr('class', 'area down').attr('d', d3.area().x((t) => x(t.i)).y0(y(0)).y1((t) => y(t.below))(points));
    svg.append('path').attr('class', 'line down').attr('d', d3.line().x((t) => x(t.i)).y((t) => y(t.below))(points));
    hover(box, svg, width, line.map((t) => x(t.i)), (i) => `${day(line[i].date)}\n${line[i].below ? `${unit.size(line[i].below)} below the high` : 'At a new high'}`);
  });
}

function columns(items, {value, color, label, title, names, describe, limit, height = 200}) {
  if (!items.length) return empty();
  return drawn('plot', (box, width) => {
    const top = Math.max(0, d3.max(items, value), limit || 0), y = d3.scaleLinear([Math.min(0, d3.min(items, value)), top], [height - 26, 18]).nice();
    const {svg, left} = frame(box, width, height, y, label, title);
    const x = d3.scaleBand(d3.range(items.length), [left + 4, width]).padding(0.25), middle = (_, i) => x(i) + x.bandwidth() / 2;
    svg.selectAll('rect').data(items).join('rect').attr('x', (_, i) => x(i)).attr('width', x.bandwidth()).attr('rx', 2)
      .attr('y', (t) => Math.min(y(0), y(value(t)))).attr('height', (t) => Math.max(1, Math.abs(y(value(t)) - y(0)))).style('fill', color);
    if (limit) {
      svg.append('line').attr('class', 'limit').attr('x1', left).attr('x2', width).attr('y1', y(limit)).attr('y2', y(limit));
      svg.append('text').attr('x', width).attr('y', y(limit) - 5).attr('text-anchor', 'end').text(`Your limit, ${fmt.cash(limit).replace('.00', '')}`);
    }
    if (names) {
      const every = Math.ceil(48 / x.step());
      svg.append('g').selectAll('text').data(items).join('text').attr('x', middle).attr('y', height - 6).attr('text-anchor', 'middle').text((t, i) => i % every ? '' : names(t));
    } else svg.append('text').attr('x', left + 4).attr('y', height - 6).text('Oldest to newest');
    hover(box, svg, width, items.map(middle), (i) => describe(items[i]));
  });
}

export const months = (groups, unit) => columns(groups.toSorted((a, b) => a.name.localeCompare(b.name)), {
  value: (g) => g.total, color: (g) => COLOR[tone(g.total)], label: unit.axis, title: 'Result by month', names: (g) => month(g.name),
  describe: (g) => `${month(g.name)}\n${unit.show(g.total)} over ${g.n}`,
});

export const daily = (days, unit, height) => columns(days, {
  height,
  value: (d) => d.total, color: (d) => COLOR[tone(d.sign)], label: unit.axis, title: 'Result of each trading day', names: (d) => shortDay(d.date),
  describe: (d) => `${day(d.date)}\n${unit.show(d.total)} over ${d.n}`,
});

export const risks = (line, limit) => columns(line.filter((t) => t.risk !== null), {
  value: (t) => t.risk, color: (t) => limit && t.risk > limit * 1.01 ? 'var(--bad)' : 'var(--sky)', label: (v) => fmt.short(v).replace('+', ''), title: 'Dollars at risk on each trade', limit,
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
export const groupBars = (groups, unit) => bars(groups.toSorted((a, b) => b.avg - a.avg).map((g) => ({name: g.name, value: g.avg, shown: unit.show(g.avg), note: `${g.winRate}% of ${g.n}`})));

function shape(width, height, title) { return d3.create('svg').attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height).attr('role', 'img').attr('aria-label', title); }

/** A half circle split into won, even and lost. */
export function gauge(parts, title) {
  const svg = shape(116, 62, title), pie = d3.pie().sort(null).startAngle(-Math.PI / 2).endAngle(Math.PI / 2).padAngle(0.03).value((p) => p.value), arc = d3.arc().innerRadius(43).outerRadius(56).cornerRadius(3);
  const shown = parts.filter((p) => p.value);
  svg.append('g').attr('transform', 'translate(58 58)').selectAll('path').data(pie(shown.length ? shown : [{value: 1, tone: 'none'}])).join('path').attr('d', arc).style('fill', (d) => COLOR[d.data.tone] ?? 'var(--line)');
  return svg.node();
}

/** A full circle: the share won in green, the share lost in red. */
export function ring(won, lost, title) {
  const svg = shape(66, 66, title), pie = d3.pie().sort(null).padAngle(0.05).value((p) => p[0]), arc = d3.arc().innerRadius(22).outerRadius(32).cornerRadius(3), parts = [[lost, 'bad'], [won, 'good']].filter((p) => p[0]);
  svg.append('g').attr('transform', 'translate(33 33)').selectAll('path').data(pie(parts.length ? parts : [[1, 'none']])).join('path').attr('d', arc).style('fill', (d) => COLOR[d.data[1]] ?? 'var(--line)');
  return svg.node();
}

/** The sides of the score as a star. The numbers are listed beside it too. */
export function radar(parts) {
  const width = 300, height = 236, reach = 80, middle = [width / 2, height / 2], angle = (i) => 2 * Math.PI * i / parts.length - Math.PI / 2, at = (i, share) => [middle[0] + Math.cos(angle(i)) * reach * share, middle[1] + Math.sin(angle(i)) * reach * share];
  const svg = shape(width, height, parts.map((p) => `${p.name} ${p.value}`).join(', ')).attr('class', 'radar').attr('height', null).attr('width', null), ring_ = (share) => `M${parts.map((_, i) => at(i, share).join(' ')).join('L')}Z`;
  svg.selectAll('.web').data([0.25, 0.5, 0.75, 1]).join('path').attr('class', 'web').attr('d', ring_);
  svg.selectAll('.spoke').data(parts).join('line').attr('class', 'web').attr('x1', middle[0]).attr('y1', middle[1]).attr('x2', (_, i) => at(i, 1)[0]).attr('y2', (_, i) => at(i, 1)[1]);
  svg.append('path').attr('class', 'star').attr('d', `M${parts.map((p, i) => at(i, Math.max(0.03, p.value / 100)).join(' ')).join('L')}Z`);
  svg.selectAll('circle').data(parts).join('circle').attr('r', 3.5).attr('cx', (p, i) => at(i, Math.max(0.03, p.value / 100))[0]).attr('cy', (p, i) => at(i, Math.max(0.03, p.value / 100))[1]);
  svg.selectAll('text').data(parts).join('text').attr('x', (_, i) => at(i, 1.14)[0]).attr('y', (_, i) => at(i, 1.14)[1] + 4).attr('text-anchor', (_, i) => { const c = Math.cos(angle(i)); return Math.abs(c) < 0.1 ? 'middle' : c > 0 ? 'start' : 'end'; }).text((p) => p.name);
  return svg.node();
}
