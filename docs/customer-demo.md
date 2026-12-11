# Database copy walkthrough

The UI shows source conversations, a handling choice, and a destination preview. It replays verified results from six fictional support conversations; it does not move data from the browser. Example provenance is available under “About this example.”

Two rules are supported:

- `exclude`: leave out conversations with configured personal-information detections (two records copied).
- `remove`: use DataFog Core redaction before copying (six records copied).

The downloadable `ui/public/recipe/build_training_batch.py` scans with Core, prepares the full output, verifies it contains no remaining detections for the configured types, and then writes separate local LanceDB destination databases. An unknown rule or failed removal raises before destination publication. Output includes only ID, chunk index, title, and resulting text. Conversation order and speaker labels are preserved. All databases are temporary. The command-line output file is a JSON export of the chosen result.

```sh
.venv/bin/python ui/public/recipe/build_training_batch.py --demo-output ui/src/support-results.json
.venv/bin/python -m pytest tests/test_support_recipe.py -q
npm run build
npm --prefix ui run preview -- --port 4173
```

Open http://127.0.0.1:4173/. This serves the build locally without deploying.

To run a downloaded recipe:

```sh
python build_training_batch.py --policy remove
# Writes copied-conversations.json using fictional sample data.
```

The browser clears the destination and hides the download whenever the selected rule changes. The download contains only the currently applied outcome, its rule, entity configuration, source version, and synthetic-data label.

The original Geneva ingestion UDF remains available under “See the code.” It enriches source records with detection metadata; the runnable copy recipe implements the destination handling separately. Checks are limited to email, phone, SSN, and credit card detections, not every kind of sensitive company data.
