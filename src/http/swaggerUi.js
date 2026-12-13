/** Serves the Swagger UI assets from swagger-ui-dist. */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import swaggerUiDist from 'swagger-ui-dist';

const distDir = swaggerUiDist.getAbsoluteFSPath();

const ASSETS = new Map([
  ['swagger-ui.css', 'text/css; charset=utf-8'],
  ['swagger-ui-bundle.js', 'text/javascript; charset=utf-8'],
  ['swagger-ui-standalone-preset.js', 'text/javascript; charset=utf-8'],
  ['swagger-initializer.js', 'text/javascript; charset=utf-8'],
  ['favicon-16x16.png', 'image/png'],
  ['favicon-32x32.png', 'image/png'],
  ['oauth2-redirect.html', 'text/html; charset=utf-8'],
]);

const INDEX_HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Rides Delivery Backend API</title>
    <link rel="stylesheet" href="./swagger-ui.css" />
    <link rel="icon" href="./favicon-32x32.png" sizes="32x32" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="./swagger-ui-bundle.js"></script>
    <script src="./swagger-ui-standalone-preset.js"></script>
    <script>
      window.onload = function () {
        window.ui = SwaggerUIBundle({
          url: '/api-docs.json',
          dom_id: '#swagger-ui',
          deepLinking: true,
          presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
          layout: 'StandaloneLayout',
        });
      };
    </script>
  </body>
</html>`;

export function swaggerUiHandler(req, res, next) {
  const pathname = req.path;

  if (pathname === '/' || pathname === '') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(INDEX_HTML);
    return;
  }

  const filename = pathname.replace(/^\//, '');
  const contentType = ASSETS.get(filename);
  if (!contentType) return next();

  readFile(path.join(distDir, filename))
    .then((content) => {
      res.setHeader('Content-Type', contentType);
      res.end(content);
    })
    .catch(next);
}

export default swaggerUiHandler;
