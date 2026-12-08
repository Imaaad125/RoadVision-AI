# RoadVision AI frontend

Run from the existing `frontend/` directory with Node.js 22.12+ (or 20.19+ where supported by Vite).

```bash
npm ci
npm run dev
```

Vite uses port 5173 by default, which the backend's default CORS settings permit.
Set `VITE_API_BASE_URL` in `.env.local` to point at a different API and restart Vite.
The default API address is `http://127.0.0.1:8000`. For a deployed site, configure the
API to allow the site's origin and provide its public base URL when building.

Start the API from the repository root using the [backend instructions](../docs/api.md).
Prediction requires all four verified model checkpoints. The Analyzer submits
the selected image to the API. Results are held in memory for the current session.
Model Lab reads the API's live readiness and model metadata.

```bash
npm run typecheck
npm test
npm run build
```

For production hosting, configure an HTML fallback to `index.html` for client-side routes.
