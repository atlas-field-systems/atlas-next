# Observation thread history

Call `GET /observations/history` with a `threadId` and exactly one maker ID, either
`assetId` or `pluginId`. Encode each value as a query parameter. For example,
`/observations/history?assetId=a1&threadId=camera%2F1` reads thread `camera/1`.

Core returns a JSON array of full Observation records, oldest observed time first.
Equal times keep arrival order. An unknown maker or thread returns an empty array.
Missing, empty, duplicate or conflicting selectors return HTTP 400 with an `error` string.

When you have an Observation from the picture or event log, call
`GET /observations/{observationId}/history` with its Core-issued ID. This returns
the same ordered history for any thread ID length. An unthreaded Observation
returns an empty array. An unknown Observation ID returns HTTP 404.
