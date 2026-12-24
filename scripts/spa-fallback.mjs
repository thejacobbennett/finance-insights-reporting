// GitHub Pages serves 404.html for unlisted SPA paths. Publish the frequently shared sensitivity guide
// as a real directory entry as well, so opening it directly on a phone returns HTTP 200.
import { copyFileSync, mkdirSync } from 'node:fs';
copyFileSync('dist/index.html', 'dist/404.html');
mkdirSync('dist/docs/analytical-defensibility', { recursive: true });
copyFileSync('dist/index.html', 'dist/docs/analytical-defensibility/index.html');
