# Observation thread history

Call `GET /observations/history` with a `threadId` and exactly one maker ID, either
`assetId` or `pluginId`. Thread IDs contain 1 to 128 Unicode code points. Encode each value as a query parameter. For example,
`/observations/history?assetId=a1&threadId=camera%2F1` reads thread `camera/1`.

Core returns a JSON array of full Observation records, oldest observed time first.
Equal times keep arrival order in history. The picture keeps the first arrival at the latest observed time. An unknown maker or thread returns an empty array.
Missing, empty, duplicate or conflicting selectors return HTTP 400 with an `error` string.
