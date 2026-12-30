import {el, fmt, day, month, side, tone} from './format.js';

const d3 = window.d3;
const COLOR = {good: 'var(--good)', bad: 'var(--bad)', '': 'var(--flat)'};

function hover(box, svg, width, xs, describe) {
  const tip = box.appendChild(el('div', {className: 'tip', hidden: true}));
  svg.on('pointermove pointerdown', (event) => {
    const x = d3.pointer(event, svg.node())[0];
    const i = d3.leastIndex(xs, (a, b) => Math.abs(a - x) - Math.abs(b - x));
    tip.hidden = false;
    tip.textContent = describe(i);
    tip.style.left = `${Math.max(0, Math.min(width - tip.offsetWidth, xs[i] + 12))}px`;
  }).on('pointerleave', () => { tip.hidden = true; });
}

function frame(box, height, y, label, title) {
  box.replaceChildren();
  const width = box.clientWidth;
  const svg = d3.select(box).append('svg').attr('width', width).attr('height', height).attr('role', 'img').attr('aria-label', title);
  const ticks = y.ticks(5), g = svg.append('g');
  const text = g.selectAll('text').data(ticks).join('text').attr('y', (d) => y(d) + 4).text(label);
  const left = Math.ceil(d3.max(text.nodes(), (n) => n.getComputedTextLength())) + 10;
  text.attr('x', left - 10).attr('text-anchor', 'end');
  g.selectAll('line').data(ticks).join('line').attr('x1', left).attr('x2', width).attr('y1', y).attr('y2', y).attr('class', (d) => d === 0 ? 'zero' : 'grid');
  return {svg, width, left};
}

const empty = (box) => box.replaceChildren(el('p', {className: 'sub', textContent: 'No closed trades here yet.'}));

export function equity(box, line) {
  if (!line.length) return empty(box);
  const points = [{i: 0, total: 0}, ...line], height = 280;
  const y = d3.scaleLinear(d3.extent(points, (t) => t.total), [height - 28, 12]).nice();
  const {svg, width, left} = frame(box, height, y, (v) => `${v}R`, `Running total in R, ending at ${fmt.r(line.at(-1).total)}`);
  const x = d3.scaleLinear([0, line.length], [left + 4, width - 10]);
  svg.append('path').attr('class', 'area').attr('d', d3.area().x((t) => x(t.i)).y0(y(0)).y1((t) => y(t.total))(points));
  svg.append('path').attr('class', 'line').attr('d', d3.line().x((t) => x(t.i)).y((t) => y(t.total))(points));
  svg.selectAll('circle').data(line).join('circle').attr('cx', (t) => x(t.i)).attr('cy', (t) => y(t.total)).attr('r', 4).style('fill', (t) => COLOR[tone(t.r)]);
  svg.append('text').attr('x', left + 4).attr('y', height - 6).text(day(line[0].date));
  if (line.length > 1) svg.append('text').attr('x', width - 4).attr('y', height - 6).attr('text-anchor', 'end').text(day(line.at(-1).date));
  hover(box, svg, width, line.map((t) => x(t.i)), (i) => `${day(line[i].date)}\n${line[i].pair} ${side(line[i].dir)}, ${line[i].outcome}\nTrade ${fmt.r(line[i].r)}\nTotal ${fmt.r(line[i].total)}`);
}

function columns(box, items, {value, color, label, title, names, describe}) {
  if (!items.length) return empty(box);
  const height = 200, y = d3.scaleLinear([Math.min(0, d3.min(items, value)), Math.max(0, d3.max(items, value))], [height - 26, 18]).nice();
  const {svg, width, left} = frame(box, height, y, label, title);
  const x = d3.scaleBand(d3.range(items.length), [left + 4, width]).padding(0.25), middle = (_, i) => x(i) + x.bandwidth() / 2;
  svg.selectAll('rect').data(items).join('rect').attr('x', (_, i) => x(i)).attr('width', x.bandwidth()).attr('rx', 2)
    .attr('y', (t) => Math.min(y(0), y(value(t)))).attr('height', (t) => Math.max(1, Math.abs(y(value(t)) - y(0)))).style('fill', (t) => color(t));
  if (names) {
    const every = Math.ceil(48 / x.step());
    svg.append('g').selectAll('text').data(items).join('text').attr('x', middle).attr('y', height - 6).attr('text-anchor', 'middle').text((t, i) => i % every ? '' : names(t));
  } else svg.append('text').attr('x', left + 4).attr('y', height - 6).text('Oldest to newest');
  hover(box, svg, width, items.map(middle), (i) => describe(items[i]));
}

export const months = (box, groups) => columns(box, groups.toSorted((a, b) => a.name.localeCompare(b.name)), {
  value: (g) => g.total, color: (g) => COLOR[tone(g.total)], label: (v) => `${v}R`, title: 'Total R by month', names: (g) => month(g.name),
  describe: (g) => `${month(g.name)}\n${fmt.r(g.total)} over ${g.n} ${g.n === 1 ? 'trade' : 'trades'}`,
});

export const risks = (box, line) => columns(box, line.filter((t) => t.risk !== null), {
  value: (t) => t.risk, color: () => 'var(--accent)', label: (v) => `$${v}`, title: 'Dollars at risk on each closed trade',
  describe: (t) => `${day(t.date)}\n${t.pair}\nRisk ${fmt.risk(t.risk)}`,
});

export function bars(box, groups) {
  if (!groups.length) return empty(box);
  const low = Math.min(0, ...groups.map((g) => g.avg)), high = Math.max(0.01, ...groups.map((g) => g.avg));
  const at = (v) => 100 * (v - low) / (high - low);
  box.replaceChildren(...groups.toSorted((a, b) => b.avg - a.avg).map((g) => {
    const fill = el('i'), zero = el('u'), from = at(Math.min(0, g.avg));
    fill.style.left = `${from}%`;
    fill.style.width = `${Math.max(0.8, at(Math.max(0, g.avg)) - from)}%`;
    fill.style.background = COLOR[tone(g.avg)];
    zero.style.left = `${at(0)}%`;
    return el('div', {className: 'bar'}, el('span', {textContent: g.name}), el('span', {className: 'track'}, fill, zero),
      el('span', {className: `num ${tone(g.avg)}`, textContent: fmt.r(g.avg)}), el('span', {className: 'num sub', textContent: `${g.winRate}% of ${g.n}`}));
  }));
}
