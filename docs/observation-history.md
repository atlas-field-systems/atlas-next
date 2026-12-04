# Observation thread history

Call `GET /observations/history` with a `threadId` and exactly one maker ID, either
`assetId` or `pluginId`. In Protocol 0.0.4, a thread ID has the maker's ID when
the thread started, a dot, and the maker's counter. For example,
`/observations/history?assetId=A1&threadId=A1.1` reads thread `A1.1` for Asset `A1`.
If the Asset continues that thread in a new Run as `A2`, use `assetId=A2`
and keep `threadId=A1.1` to read the samples from the new Run.

Core returns a JSON array of full Observation records, oldest observed time first.
Equal times keep arrival order in history. The picture keeps the first arrival at the latest observed time. An unknown maker or thread returns an empty array.
Missing, empty, duplicate or conflicting selectors return HTTP 400 with an `error` string.
