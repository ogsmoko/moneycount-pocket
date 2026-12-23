import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';

const format = new Intl.NumberFormat('ru-BY', {maximumFractionDigits: 2});
const money = value => format.format(value / 100);
const tones = ['violet', 'mint', 'peach', 'blue', 'rose'];

function Switch({label, items, active, choose}) {
  return <div className="segmented" role="group" aria-label={label}>
    {items.map((item, index) => <button key={item} type="button" aria-pressed={index === active}
      onClick={() => choose(index)}>{item}</button>)}
  </div>;
}

function Bars({days}) {
  const [selected, choose] = useState(null);
  const current = days.find(item => item.id === selected) || days.at(-1);
  const max = Math.max(1, ...days.map(item => item.amount));
  return <>
    <div className="trend-value"><strong>{money(current.amount)} BYN</strong><small>{current.label}</small></div>
    <div className="trend-bars" aria-label="Расходы за семь дней">
      {days.map(item => <button key={item.id} type="button" aria-pressed={item.id === current.id}
        aria-label={item.label + ', ' + money(item.amount) + ' BYN'} onClick={() => choose(item.id)}>
        <span className="trend-rail"><span className="trend-fill" style={{'--fill': item.amount / max * 100 + '%'}} /></span>
        <small>{item.short}</small>
      </button>)}
    </div>
  </>;
}

function Breakdown({items}) {
  if (!items.length) return <p className="empty">В этом периоде пока нет расходов.</p>;
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  const displayed = items.slice(0, 5);
  const rest = total - displayed.reduce((sum, item) => sum + item.amount, 0);
  const categories = rest > 0 ? [...displayed, {id: 'remaining', label: 'Остальные', amount: rest}] : displayed;
  return <>
    <div className="category-strip" aria-hidden="true">
      {categories.map((item, index) => <span key={item.id} className={'tone-' + tones[index % tones.length]}
        style={{flexGrow: item.amount / total * 100}} />)}
    </div>
    <ul className="category-legend">
      {categories.map((item, index) => <li key={item.id}><span className={'swatch tone-' + tones[index % tones.length]} />
        <span>{item.label}</span><strong>{money(item.amount)} BYN</strong></li>)}
    </ul>
  </>;
}

function Spending({spending}) {
  const [mode, choose] = useState(0);
  return <section className="card spending-card">
    <div className="section-head"><h2>Расходы</h2></div>
    <Switch label="Вид графика расходов" items={['7 дней', 'Категории']} active={mode} choose={choose} />
    <div className="chart-view" key={mode}>{mode ? <Breakdown items={spending.categories} /> : <Bars days={spending.days} />}</div>
  </section>;
}

function Forecast({forecast}) {
  const [time, choose] = useState(0);
  const point = forecast.checkpoints[time];
  const title = scenario => scenario.difference < 0
    ? 'Не хватает ' + money(-scenario.difference) + ' BYN'
    : 'После взноса ' + money(scenario.difference) + ' BYN';
  return <>
    <div className="target-line"><span>Первоначальный взнос</span><strong>{money(forecast.target)} BYN</strong></div>
    <Switch label="Дата прогноза" items={['До зарплаты', 'С зарплатой']} active={time} choose={choose} />
    <div className="scenarios" key={time}>
      <small className="muted">К {point.label}</small>
      {point.scenarios.map((scenario, index) => <div className="scenario" key={index}>
        <div><strong>{index ? 'Вернуть весь долг' : 'Вернуть минимум 70%'}</strong>
          <small>Осталось вернуть {money(scenario.payment)} BYN</small></div>
        <strong className="scenario-amount">{money(scenario.available)} BYN</strong>
        <progress className={scenario.difference < 0 ? 'progress' : 'progress funded'} aria-label={title(scenario)}
          value={Math.max(0, Math.min(scenario.available, forecast.target))} max={forecast.target || 1} />
        <small>{title(scenario)}</small>
      </div>)}
    </div>
    {point.optional > 0 && <p className="caption muted">При других ожидаемых поступлениях ещё {money(point.optional)} BYN.</p>}
  </>;
}

const mounted = new Map();

export function mountDashboard({period, spending, forecast}) {
  const panels = [
    ['spending-chart', spending && <Spending key={period} spending={spending} />],
    ['forecast-chart', forecast && <Forecast key={period} forecast={forecast} />],
  ];
  for (const [id, element] of panels) {
    const node = document.getElementById(id);
    const current = mounted.get(id);
    if (current && current.node !== node) {
      current.root.unmount();
      mounted.delete(id);
    }
    if (node && element) {
      if (!mounted.has(id)) mounted.set(id, {node, root: createRoot(node)});
      mounted.get(id).root.render(element);
    }
  }
}
