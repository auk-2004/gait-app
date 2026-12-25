# Gait Check: phone web app (research prototype)

Gait screening from walking videos that runs **entirely on the phone**: MediaPipe pose detection, the gait features and the random forest all run in the browser. No server, nothing uploaded, works offline after the first use.

It is a JavaScript port of the lightweight pipeline of the CS F366 project *Human Action Recognition for Classification and Severity Grading in Parkinson's Disease* (BITS Pilani, 2026; Ayesha Umar Khan and Manya Varshney, supervised by Prof. Yashvardhan Sharma). On the same pose sequences it gives the same features and scores as the Python version.

**Not a medical device. It cannot diagnose Parkinson's disease.**

| Path | Contents |
|---|---|
| `index.html`, `css/`, `js/` | the app (`gait.js`: features and model; `pose.js`: MediaPipe; `charts.js`, `store.js`, `npy.js`, `app.js`) |
| `models/model.json` | the trained random forest, exported from `pdgait_model.joblib` |
| `models/reference_default.json` | healthy reference of the Martínez recording setup |
| `vendor/tasks-vision/` | MediaPipe Tasks Vision 1.2.3 (JavaScript and WebAssembly) |
| `sw.js`, `manifest.webmanifest`, `icons/` | offline support and "install to home screen" |
| `tools/export_model.py` | re-export the model after retraining |
| `tools/python_score.py` | check the app against the Python pipeline on the same `.npy` files |

See `PHONE_APP_GUIDE.md` for publishing it with GitHub Pages and using it.
