# AI Ticker Desk — Public Immutable Benchmark Ledger

Live dashboard: https://aitickerdesk.github.io/public-ledger

Channel: @AITickerDesk

## Verify a session's locked picks

1. Download `picks_commit.json`, `picks_commit.sha256`, and the optional `.ots` attachment.
2. In that date's directory, run these commands:
   ```bash
   cd data/episodes/YYYY-MM-DD
   shasum -a 256 -c picks_commit.sha256
   ots verify picks_commit.sha256.ots
   ```
3. Compare the full SHA-256 with the date's `manifest.json` and `calls.json`.
   SHA-256 checks integrity. Timestamp evidence depends on the actual OTS verification result.
   The settlement and display files can change as outcomes arrive. The locked picks stay fixed.

Research, AI model benchmarking, and entertainment only. Not financial advice.
