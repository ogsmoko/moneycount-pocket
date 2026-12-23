import React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import * as ProgressPrimitive from '@radix-ui/react-progress';
import * as CollapsiblePrimitive from '@radix-ui/react-collapsible';

// shadcn/ui Radix registry components, styled with the app's CSS.
export function Tabs({className, ...props}) {
  return <TabsPrimitive.Root data-slot="tabs" className={className} {...props} />;
}
export function TabsList(props) {
  return <TabsPrimitive.List data-slot="tabs-list" className="segmented" {...props} />;
}
export function TabsTrigger(props) {
  return <TabsPrimitive.Trigger data-slot="tabs-trigger" {...props} />;
}
export function TabsContent(props) {
  return <TabsPrimitive.Content data-slot="tabs-content" {...props} />;
}
export function Progress({value, max, className = '', ...props}) {
  const percent = max > 0 ? Math.max(0, Math.min(value / max * 100, 100)) : 0;
  return <ProgressPrimitive.Root data-slot="progress" value={Math.min(max, Math.max(0, value))} max={max}
    className={'meter ' + className} {...props}>
    <ProgressPrimitive.Indicator data-slot="progress-indicator" className="meter-fill"
      style={{transform: `translateX(-${100 - percent}%)`}} />
  </ProgressPrimitive.Root>;
}
export function Collapsible({title, className, children}) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" className={className}>
    <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" className="collapse-trigger">
      {title}<span aria-hidden="true" className="collapse-chevron">⌄</span>
    </CollapsiblePrimitive.Trigger>
    <CollapsiblePrimitive.Content data-slot="collapsible-content" className="collapse-content">{children}</CollapsiblePrimitive.Content>
  </CollapsiblePrimitive.Root>;
}
export function Card({className = '', ...props}) {
  return <section data-slot="card" className={'card ' + className} {...props} />;
}
export function Badge({className, ...props}) {
  return <span data-slot="badge" className={className} {...props} />;
}
