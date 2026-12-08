# RoadVision AI — Research Assets

This package contains original experimental figures
and source metrics produced during the research phase.

## Integration

1. Inspect research-manifest.json.
2. Review each figure and verify its model version,
   evaluation split and metric definitions.
3. Copy approved files from research/ into:
   frontend/public/research/
4. Add a typed research asset catalog.
5. Integrate figures into the Model Lab page.
6. Add descriptive captions and accessible alt text.
7. Use lazy loading for large scientific figures.
8. Provide expandable full-resolution image views.
9. Preserve existing chart values only when supported
   by the corresponding source metrics.
10. Keep source_metrics/ outside the public web folder.
11. Review redistribution rights before public hosting.

Do not fabricate predictions, confusion matrices,
experimental results or metric values.

Do not modify backend files, model checkpoints,
inference code or research notebooks.

Run frontend build, TypeScript checks, frontend tests
and Python regression tests.

Review changes before committing or pushing.
