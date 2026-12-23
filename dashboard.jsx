import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Badge, Card, Collapsible, Progress, Tabs, TabsContent, TabsList, TabsTrigger} from './ui.jsx';
import {AnimatedCircularProgressBar, NumberTicker} from './magic.jsx';

const format = new Intl.NumberFormat('ru-BY', {maximumFractionDigits: 2});
const money = value => format.format(value / 100);
const tones = ['violet', 'mint', 'peach', 'blue', 'rose'];

function SegmentedTabs({label, items}) {
  return <Tabs defaultValue={items[0].id}>
    <TabsList aria-label={label}>
      {items.map(item => <TabsTrigger key={item.id} value={item.id}>{item.label}</TabsTrigger>)}
    </TabsList>
    {items.map(item => <TabsContent key={item.id} value={item.id} className={item.className}>{item.content}</TabsContent>)}
  </Tabs>;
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
  return <Card className="spending-card">
    <div className="section-head"><h2>Расходы</h2></div>
    <SegmentedTabs label="Вид графика расходов" items={[
      {id: 'days', label: '7 дней', className: 'chart-view', content: <Bars days={spending.days} />},
      {id: 'categories', label: 'Категории', className: 'chart-view', content: <Breakdown items={spending.categories} />},
    ]} />
  </Card>;
}

function Scenarios({point, target}) {
  const title = scenario => scenario.difference < 0
    ? 'Не хватает ' + money(-scenario.difference) + ' BYN'
    : 'После взноса ' + money(scenario.difference) + ' BYN';
  return <>
    <div className="scenarios">
      <small className="muted">К {point.label}</small>
      {point.scenarios.map((scenario, index) => <div className="scenario" key={index}>
        <div><strong>{index ? 'Вернуть весь долг' : 'Вернуть минимум 70%'}</strong>
          <small>Осталось вернуть {money(scenario.payment)} BYN</small></div>
        <strong className="scenario-amount">{money(scenario.available)} BYN</strong>
        <Progress className={scenario.difference < 0 ? '' : 'funded'} aria-label={title(scenario)}
          value={scenario.available} max={target || 1} />
        <small>{title(scenario)}</small>
      </div>)}
    </div>
    {point.optional > 0 && <p className="caption muted">При других ожидаемых поступлениях ещё {money(point.optional)} BYN.</p>}
  </>;
}

function Forecast({forecast}) {
  return <Card className="project-card">
    <div className="section-head"><h2>{forecast.title}</h2></div>
    <div className="target-line"><span>Первоначальный взнос</span><strong>{money(forecast.target)} BYN</strong></div>
    <SegmentedTabs label="Дата прогноза" items={forecast.checkpoints.map((point, index) => ({
      id: point.date, label: index ? 'С зарплатой' : 'До зарплаты',
      content: <Scenarios point={point} target={forecast.target} />,
    }))} />
    <Collapsible title="Сроки оформления и допущения" className="disclosure">
      <ol className="timeline">{forecast.milestones.map(step => <li key={step.name}>
        <strong>{step.name}</strong><small>{step.note}</small>
      </li>)}</ol>
      <p className="caption muted">{forecast.note}</p>
    </Collapsible>
  </Card>;
}

function Balance({value, previous}) {
  return value === null ? '—' : <><NumberTicker value={value / 100} startValue={previous / 100} /> <span className="balance-currency">BYN</span></>;
}
function Wallet({cash, label}) {
  return <Collapsible title={'Карта и наличные · ' + label} className="wallet-details">
    {cash.map(item => <div className="row" key={item.id}>
      <span className="row-main"><strong>{item.name}</strong></span>
      <span className="row-value">{money(item.amount)}<small>{item.currency}</small></span>
    </div>)}
  </Collapsible>;
}
function Allocation({used, cap}) {
  return <>
    <AnimatedCircularProgressBar value={used} max={cap} />
    <small>По лимитам использовано<br /><strong>{money(used)} из {money(cap)} BYN</strong></small>
  </>;
}

function MiniBars({days}) {
  const max = Math.max(1, ...days.map(item => item.amount));
  return <div className="snapshot-bars" aria-hidden="true">
    {days.map(item => <span key={item.id} style={{'--fill': item.amount / max * 100 + '%'}} />)}
  </div>;
}

function OverviewSnapshot({snapshot, forecast, previous}) {
  const {balance, balanceLabel, usd, spent, days, goal} = snapshot;
  const payday = forecast?.checkpoints.at(-1);
  const arrow = <span className="snapshot-arrow" aria-hidden="true">↗</span>;
  return <div className="snapshot-grid">
    <Card className="snapshot-balance">
      <a href="#plan" className="snapshot-link">
        <h2>{balanceLabel}</h2>
        <strong className="snapshot-value"><Balance value={balance} previous={previous} /></strong>
        {usd > 0 && <Badge className="snapshot-usd">+ {money(usd)} USD</Badge>}
        {balance === null && <small>Указать в бюджете</small>}
        <span className="visually-hidden">Открыть бюджет</span>{arrow}
      </a>
    </Card>
    <Card className="snapshot-spend">
      <a href="#spending" className="snapshot-link">
        <h2>Расходы за период</h2>
        <strong className="snapshot-value">{money(spent)} <span>BYN</span></strong>
        <MiniBars days={days} />
        {arrow}
      </a>
    </Card>
    <Card className="snapshot-goal">
      <a href={forecast ? '#project' : '#plan'} className="snapshot-link">
        <h2>Участок</h2>
        {goal ? <>
          <strong className="snapshot-value">{money(goal.saved)} <span>из {money(goal.target)} BYN</span></strong>
          <small>Отложено на взнос</small>
          {goal.target > 0 && <AnimatedCircularProgressBar value={Math.max(0, goal.saved)} max={goal.target}
            label="Накоплено на участок" unit="от взноса" />}
        </> : <small>Цель по взносу можно добавить в бюджете</small>}
        {payday && <div className="snapshot-forecast">
          <small>Прогноз к {payday.label}</small><strong>{money(payday.scenarios[0].available)} BYN</strong>
        </div>}
        {arrow}
      </a>
    </Card>
  </div>;
}

const mounted = new Map();
let previousBalance = null;

export function mountDashboard({period, spending, forecast, snapshot, wallet, allocation}) {
  const previous = previousBalance?.period === period ? previousBalance.value : snapshot?.balance;
  if (snapshot) previousBalance = {period, value: snapshot.balance};
  const panels = [
    ['snapshot-dashboard', snapshot && <OverviewSnapshot key={period} snapshot={snapshot} forecast={forecast}
      previous={previous ?? snapshot.balance} />],
    ['spending-chart', spending && <Spending key={period} spending={spending} />],
    ['forecast-chart', forecast && <Forecast key={period} forecast={forecast} />],
    ['wallet-details', wallet && <Wallet {...wallet} />],
    ['plan-allocation', allocation && <Allocation {...allocation} />],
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
