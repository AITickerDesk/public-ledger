# AI Ticker Desk — Public Immutable Benchmark Ledger

Live dashboard: https://aitickerdesk.github.io/public-ledger

Channel: @AITickerDesk

Regular sessions · T+1 Official Open (9:30 AM ET) → T+5 Official Close (4:00 PM ET) · Locked 14:00 PT (5:00 PM ET)

Early closes use the official 1:00 PM ET close.

Verify a date at https://aitickerdesk.github.io/public-ledger/?date=YYYY-MM-DD.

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
