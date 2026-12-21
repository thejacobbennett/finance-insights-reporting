import type { Plugin } from 'vite';

/**
 * Scales every pixel font size in the app's CSS by one setting, `--ui-font-scale` (main.css).
 *
 * Most text is sized in fixed pixels (`text-[12.5px]`, ~860 places), which a root font size can't reach. This
 * rewrites each `font-size: Npx` the CSS pipeline produces (Tailwind's output included) to
 * `calc(N * var(--ui-font-scale, 1) * 1px)`, so changing the variable resizes all of it. Rem-based sizes follow
 * the root font size, which main.css scales by the same variable.
 */
export function fontScale(): Plugin {
  const rewrite = (code: string) => code.replace(/font-size:\s*(\d+(?:\.\d+)?)px/g, (_m, n: string) => `font-size:calc(${n} * var(--ui-font-scale, 1) * 1px)`);
  return {
    name: 'ui-font-scale',
    enforce: 'post',
    transform(code, id) {
      // CSS modules as served (dev: a JS module holding the CSS text) and as built.
      if (!/\.css($|\?)/.test(id)) return null;
      return { code: rewrite(code), map: null };
    },
    generateBundle(_opts, bundle) {
      // Belt and braces: any CSS asset emitted without passing through transform.
      for (const f of Object.values(bundle)) if (f.type === 'asset' && f.fileName.endsWith('.css') && typeof f.source === 'string') f.source = rewrite(f.source);
    },
  };
}
