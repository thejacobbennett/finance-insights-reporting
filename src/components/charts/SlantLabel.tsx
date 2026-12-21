import type { SVGProps } from 'react';

import { SLANT_LINE_EM, slantLines } from './axisLabels';

/** A category name slanted under its bar, ending at (x, y); long names wrap onto lines centred on that point. */
export function SlantLabel({ label, x, y, angle = -45, ...text }: { label: string; x: number; y: number; angle?: number } & SVGProps<SVGTextElement>) {
  const lines = slantLines(label);
  return (
    <text x={x} y={y} textAnchor="end" transform={`rotate(${angle} ${x} ${y})`} {...text}>
      {lines.map((line, k) => (
        <tspan key={k} x={x} dy={`${k ? SLANT_LINE_EM : (-(lines.length - 1) * SLANT_LINE_EM) / 2}em`}>
          {line}
        </tspan>
      ))}
    </text>
  );
}
