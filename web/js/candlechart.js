// The candle chart of the replay and the backtest, drawn with TradingView's open-source Lightweight Charts.
import {CandlestickSeries, createChart, createSeriesMarkers, CrosshairMode, LineSeries, LineStyle} from '../vendor/lightweight-charts.mjs';
import {h} from './ui.js';

/** The chart draws on a canvas, which can't read the page's colour names. This asks the browser what they are now. */
function palette(node) {
  const probe = node.appendChild(h('i')), read = (name) => { probe.style.color = `var(--${name})`; return getComputedStyle(probe).color; };
  const colors = Object.fromEntries(['ink', 'quiet', 'line', 'sheet', 'good', 'bad', 'sky', 'brass'].map((name) => [name, read(name)]));
  probe.remove();
  return colors;
}
const faint = (color, share) => color.replace(/^rgb\((.*)\)$/, `rgba($1, ${share})`);

/** Shades the way to the target and the way to the stop, like the position tool on a trading chart. */
class Zones {
  constructor(colors) { this.colors = colors; this.zone = null; this.painted = null; }
  attached({chart, series, requestUpdate}) { Object.assign(this, {chart, series, requestUpdate}); }
  detached() { this.chart = null; }
  set(zone) { this.zone = zone; this.requestUpdate?.(); }
  paneViews() { return [{zOrder: () => 'bottom', renderer: () => ({draw: (target) => this.draw(target)})}]; }
  draw(target) {
    const {zone, chart, series} = this;
    this.painted?.();
    if (!zone || !chart) return;
    target.useBitmapCoordinateSpace(({context, horizontalPixelRatio: x, verticalPixelRatio: y}) => {
      // A trade that is still going is shaded up to the edge of the chart.
      const scale = chart.timeScale(), from = scale.timeToCoordinate(zone.from), to = zone.to === null ? scale.width() : scale.timeToCoordinate(zone.to), entry = series.priceToCoordinate(zone.entry);
      if (to === null || entry === null) return;
      const left = from ?? 0, right = Math.max(to, left + 4);
      for (const [price, color] of [[zone.target, this.colors.good], [zone.stop, this.colors.bad]]) {
        const edge = price === null ? null : series.priceToCoordinate(price);
        if (edge === null) continue;
        context.fillStyle = faint(color, 0.16);
        context.fillRect(left * x, Math.min(entry, edge) * y, (right - left) * x, Math.abs(edge - entry) * y);
      }
    });
  }
}

export function candleChart(box, {digits}) {
  const colors = palette(box), chart = createChart(box, {
    autoSize: true, layout: {background: {color: colors.sheet}, textColor: colors.quiet, fontFamily: 'Figtree, system-ui, sans-serif', fontSize: 13, attributionLogo: false},
    grid: {vertLines: {color: faint(colors.line, 0.5)}, horzLines: {color: faint(colors.line, 0.5)}}, crosshair: {mode: CrosshairMode.Normal},
    rightPriceScale: {borderColor: colors.line, scaleMargins: {top: 0.12, bottom: 0.12}}, timeScale: {borderColor: colors.line, timeVisible: true, secondsVisible: false, rightOffset: 8, barSpacing: 8, minBarSpacing: 1},
    localization: {locale: 'en-GB'},
  });
  const series = chart.addSeries(CandlestickSeries, {upColor: colors.good, downColor: colors.bad, borderVisible: false, wickUpColor: colors.good, wickDownColor: colors.bad, priceFormat: {type: 'price', precision: digits, minMove: 10 ** -digits}, priceLineColor: colors.quiet, priceLineStyle: LineStyle.Dotted});
  let keep = [];  // prices that have to stay in view
  series.applyOptions({autoscaleInfoProvider: (original) => {
    const info = original();
    if (info?.priceRange && keep.length) info.priceRange = {minValue: Math.min(info.priceRange.minValue, ...keep), maxValue: Math.max(info.priceRange.maxValue, ...keep)};
    return info;
  }});
  const markers = createSeriesMarkers(series, []), zones = new Zones(colors), lines = new Map();
  let marked = [], curves = [];
  series.attachPrimitive(zones);
  return {
    chart, colors,
    all: (bars) => series.setData(bars),
    last: (bar) => series.update(bar),
    /** Lines are {name: price}. A null price takes the line away. */
    lines(wanted) {
      keep = Object.values(wanted).filter((p) => p !== null);
      const looks = {Entry: colors.sky, Stop: colors.bad, Target: colors.good};
      for (const [title, price] of Object.entries(wanted)) {
        const old = lines.get(title);
        if (old && old.options().price === price) continue;
        if (old) { series.removePriceLine(old); lines.delete(title); }
        if (price !== null) lines.set(title, series.createPriceLine({price, title, color: looks[title], lineWidth: 1, lineStyle: title === 'Entry' ? LineStyle.Solid : LineStyle.Dashed, axisLabelVisible: true}));
      }
    },
    marks: (list) => markers.setMarkers(list.map((m) => ({time: m.time, position: m.up ? 'belowBar' : 'aboveBar', shape: m.up ? 'arrowUp' : 'arrowDown', color: m.out ? colors.ink : colors.sky, text: m.text}))),
    zone: (zone) => zones.set(zone),
    /** Shows the newest candles, about `count` of them. */
    follow(count, total) { chart.timeScale().setVisibleLogicalRange({from: total - count, to: total + Math.max(4, count * 0.08)}); },
    /** Quiet lines for levels and the trader's own lines: [{price, title, own}]. */
    levels(list) {
      for (const line of marked) series.removePriceLine(line);
      marked = list.map(({price, title, own}) => series.createPriceLine({price, title, color: own ? colors.brass : colors.quiet, lineWidth: 1, lineStyle: own ? LineStyle.Solid : LineStyle.LargeDashed, axisLabelVisible: true}));
    },
    /** One line for each moving average. They never squeeze the candles to stay in view. */
    averages(list) {
      for (const line of curves) chart.removeSeries(line);
      curves = list.map((points, i) => {
        const line = chart.addSeries(LineSeries, {color: [colors.sky, colors.brass, colors.ink][i], lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null});
        line.setData(points);
        return line;
      });
    },
    average: (i, point) => curves[i].update(point),
    /** Runs whenever the chart has been drawn again, so things laid over it can follow. */
    painted(run) { zones.painted = run; },
    yOf: (price) => series.priceToCoordinate(price),
    priceAt: (y) => series.coordinateToPrice(y),
    clicked(run) { const heard = (event) => { if (event.point) run(series.coordinateToPrice(event.point.y)); }; chart.subscribeClick(heard); },
    remove: () => chart.remove(),
  };
}
