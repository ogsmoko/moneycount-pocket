import React, {useEffect, useRef} from 'react';
import {useInView, useMotionValue, useReducedMotion, useSpring} from 'motion/react';

const format = new Intl.NumberFormat('ru-BY', {maximumFractionDigits: 2});

// Magic UI Number Ticker, with local currency formatting and reduced motion.
export function NumberTicker({value, startValue = value}) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const previous = reduced ? value : startValue;
  const motionValue = useMotionValue(previous);
  const springValue = useSpring(motionValue, {damping: 36, stiffness: 230});
  const visible = useInView(ref, {once: true});

  useEffect(() => springValue.on('change', latest => {
    if (ref.current) ref.current.textContent = format.format(latest);
  }), [springValue]);

  useEffect(() => {
    if (reduced) springValue.jump(value);
    else if (visible) motionValue.set(value);
  }, [motionValue, reduced, springValue, value, visible]);

  return <span className="number-ticker">
    <span className="visually-hidden">{format.format(value)}</span>
    <span aria-hidden="true" ref={ref}>{format.format(previous)}</span>
  </span>;
}

// Magic UI Animated Circular Progress Bar, rendered with a CSS conic gradient.
export function AnimatedCircularProgressBar({value, max, label = 'Использование лимитов', unit = 'от лимитов'}) {
  const percent = Math.round(value / max * 100);
  return <div className="allocation-ring" role="progressbar" aria-label={label}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(percent, 100)}
    aria-valuetext={`${percent}% ${unit}`} style={{'--ring-value': Math.min(percent, 100) + '%'}}>
    <strong aria-hidden="true">{percent}%</strong>
  </div>;
}
