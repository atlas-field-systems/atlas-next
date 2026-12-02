# Fieldlink codec D312/D313

## One-packet tail

Each cell gives share over 51 B / p95 bytes / maximum bytes / packets for the maximum. The table uses all fixtures and generated records (1256 Observations, 362 Tasks, 302 Task queues, 362 Task state reports).

D312/D313 rows are a proposed Protocol change. Historical flat IDs use the prior experiment’s Core-sequential thread IDs. Previous next best bounded retains its original area-corner and confidence rounding.

| Layout | Observation | Task | Task queue | Task state report |
| --- | ---: | ---: | ---: | ---: |
| Atlas exact baseline | 56.1% / 112 / 360 / 8 | 51.1% / 91 / 235 / 5 | 59.6% / 357 / 502 / 10 | 9.1% / 57 / 312 / 7 |
| Previous next best exact (current IDs) | 25.5% / 75 / 148 / 3 | 13.0% / 64 / 116 / 3 | 59.6% / 341 / 479 / 10 | 1.9% / 34 / 124 / 3 |
| Previous next best exact (historical flat IDs) | 14.3% / 63 / 125 / 3 | 1.4% / 36 / 88 / 2 | 0.0% / 8 / 8 / 1 | 1.4% / 20 / 110 / 3 |
| Previous next best bounded (current IDs) | 7.3% / 55 / 148 / 3 | 13.0% / 64 / 116 / 3 | 59.6% / 341 / 479 / 10 | 1.9% / 34 / 124 / 3 |
| Previous next best bounded (historical flat IDs) | 2.5% / 43 / 125 / 3 | 1.4% / 36 / 88 / 2 | 0.0% / 8 / 8 / 1 | 1.4% / 20 / 110 / 3 |
| D312/D313 exact (full pair) | 14.7% / 64 / 126 / 3 | 1.4% / 36 / 88 / 2 | 0.0% / 8 / 8 / 1 | 1.4% / 20 / 110 / 3 |
| D312/D313 exact (counter only) | 14.5% / 63 / 125 / 3 | 1.4% / 36 / 88 / 2 | 0.0% / 8 / 8 / 1 | 1.4% / 20 / 110 / 3 |
| D312/D313 bounded (full pair) | 10.8% / 63 / 126 / 3 | 1.4% / 36 / 88 / 2 | 0.0% / 8 / 8 / 1 | 1.4% / 20 / 110 / 3 |
| D312/D313 bounded (counter only) | 10.8% / 62 / 125 / 3 | 1.4% / 36 / 88 / 2 | 0.0% / 8 / 8 / 1 | 1.4% / 20 / 110 / 3 |

## Every remaining oversized record

146 records exceed 51 B in at least one D312/D313 bounded form. 146 exceed it with bounded counter only across all 4,995 records. The exact full pair has 195 misses.

Each cell gives payload bytes / packets. A dash marks a fit. The next two tables include every exact-only miss and every miss in the historical headline rows.

| Record | Fields | Free text (characters) | exact (full pair) | exact (counter only) | bounded (full pair) | bounded (counter only) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| observation #38 | human, unknown, area, 4 corners, Object ID, thread ID | 290 · Several sections of the willow fence are lying flat in the drainage swale below Orchard Road. I could see at least two broken posts from the path, but the rest of the fence disappears into deep reeds about halfway to the footbridge. The open section starts just past the green survey stake. | 126 B / 3 | 125 B / 3 | 126 B / 3 | 125 B / 3 |
| observation #185 | rf, rf-emission, range, circle, altitude, range, confidence | 225 · Two narrow signals occupied the band in alternating slots from 10:42 to 10:46. The lower trace stayed on channel, while the upper one split into three brief peaks around the end of each longer burst. No frame checksum passed. | 111 B / 3 | 111 B / 3 | 104 B / 3 | 104 B / 3 |
| taskStateReport #147 | failed, Task ID | 293 · The drive cut out near the end of the run. The controller log shows a low-voltage warning at 17:42:08, followed by a relay-open event and once-per-second retries. Battery charge still displays 41%, but the pack sags on each enable. The service panel will need a local reset before another job. | 110 B / 3 | 110 B / 3 | 110 B / 3 | 110 B / 3 |
| observation #804 | camera, unknown, point, circle, altitude, confidence, Object ID | 177 · The camera picked up several bright flecks in the same part of the spillway. They drifted apart as the surface calmed, so I cannot tell whether this is foam or loose insulation. | 105 B / 3 | 105 B / 3 | 83 B / 2 | 83 B / 2 |
| observation #874 | camera, person, bearing-range, circle, altitude, azimuth, range, Object ID, thread ID | 205 · At 14:26 a person wearing an orange vest stepped out of the workshop, waved to the crew by the gray container and walked behind the stack of empty pallets. The camera did not reacquire them after the turn. | 102 B / 2 | 101 B / 2 | 95 B / 2 | 94 B / 2 |
| observation #676 | camera, person, area, 4 corners, confidence | 122 · We saw three people at the washed-out path. One crossed the shallow side while the other two stayed on the plank approach. | 97 B / 2 | 97 B / 2 | 97 B / 2 | 97 B / 2 |
| observation #328 | thermal, person, point, circle, thread ID | 170 · The thermal image shows three upright figures in the lee of the west embankment. Their outlines separated for a few seconds before the group passed under the canvas roof. | 91 B / 2 | 90 B / 2 | 78 B / 2 | 77 B / 2 |
| observation #1185 | camera, vehicle, point, ellipse | 157 · The flood crew's blue tanker backed into bay 4 at Larch Depot. It paused twice to clear a row of empty bins, then stopped with the cab facing the main drive. | 90 B / 2 | 90 B / 2 | 77 B / 2 | 77 B / 2 |
| observation #922 | camera, vessel, area, 4 corners | 77 · A low workboat turned inside the marked lane and pulled alongside the dredge. | 88 B / 2 | 88 B / 2 | 88 B / 2 | 88 B / 2 |
| task #325 | move-to, failed, Task and Asset IDs | 180 · The route to Spruce Bench crosses a short timber bridge. The live scan found a pallet and fence panels across the deck. Two replans reached the same blockage and the job timed out. | 88 B / 2 | 88 B / 2 | 88 B / 2 | 88 B / 2 |
| observation #147 | acoustic, aircraft, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | 145 · Repeated rotor-like pulses were audible from the saddle gap while the near turbines were idle. Estimated direction moved west on the last sample. | 86 B / 2 | 85 B / 2 | 80 B / 2 | 79 B / 2 |
| observation #239 | camera, person, point, ellipse, altitude | 80 · A visitor with a yellow umbrella walked back from the kiosk to the shuttle stop. | 86 B / 2 | 86 B / 2 | 53 B / 2 | 53 B / 2 |
| observation #1023 | radar, unknown, bearing-range, circle, altitude, azimuth, range, thread ID | 153 · The return splits under heavy rain and joins again a few sweeps later. Velocity is stable but there is too little separation to count individual targets. | 85 B / 2 | 84 B / 2 | 79 B / 2 | 78 B / 2 |
| observation #348 | thermal, unknown, point, circle, confidence | 136 · Heat bands showed through breaks in the scrub below the old kiln. The warmer area became narrow again where the ditch passes into shade. | 83 B / 2 | 83 B / 2 | 70 B / 2 | 70 B / 2 |
| observation #1121 | camera, vehicle, area, 4 corners, confidence, thread ID | 34 · Green jeep turning onto Cedar Spur | 82 B / 2 | 81 B / 2 | 83 B / 2 | 82 B / 2 |
| observation #60 | camera, vehicle, area, 4 corners, confidence, thread ID | 29 · Empty flatbed near pump house | 81 B / 2 | 80 B / 2 | 82 B / 2 | 81 B / 2 |
| observation #729 | human, vehicle, point, ellipse, altitude, thread ID | 117 · The left lane of Rivet Bridge is occupied by a parked maintenance truck. A small tractor is waiting back at the turn. | 82 B / 2 | 81 B / 2 | 70 B / 2 | 69 B / 2 |
| observation #272 | thermal, unknown, point, circle, confidence, thread ID | 124 · The heat trace ran along the same fence panel for three captures. It thinned out near the post where the panel turns uphill. | 81 B / 2 | 80 B / 2 | 68 B / 2 | 67 B / 2 |
| observation #287 | thermal, vehicle, area, 4 corners, confidence, thread ID | 38 · Two engine-shaped returns on the apron | 81 B / 2 | 80 B / 2 | 81 B / 2 | 80 B / 2 |
| observation #417 | rf, rf-emission, range, circle, altitude, range, thread ID | 163 · Signal level started around -92 dBm and rose slowly across five captures. The receiver clipped on the last capture so that peak should be treated as a lower bound. | 81 B / 2 | 80 B / 2 | 79 B / 2 | 78 B / 2 |
| task #128 | move-to, failed, Task and Asset IDs | 175 · The rover got within 6 m of the requested point but could not climb the wet lip at the end of the track. It backed to the level strip beside marker P4 and ended the job there. | 81 B / 2 | 81 B / 2 | 81 B / 2 | 81 B / 2 |
| observation #524 | thermal, unknown, area, 4 corners, confidence, thread ID | 31 · Warm edge beneath the door seal | 79 B / 2 | 78 B / 2 | 80 B / 2 | 79 B / 2 |
| observation #1155 | camera, vehicle, point, circle, altitude, confidence | 118 · A white panel van came out of the covered loading dock and waited for a cyclist to clear the ramp before turning left. | 80 B / 2 | 80 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #535 | thermal, vehicle, area, 4 corners, confidence | 28 · Vehicle heat near Cedar Shed | 78 B / 2 | 78 B / 2 | 78 B / 2 | 78 B / 2 |
| observation #1171 | camera, vessel, area, 4 corners, confidence, Object ID | 32 · Two rowing shells along the quay | 77 B / 2 | 77 B / 2 | 78 B / 2 | 78 B / 2 |
| observation #342 | lidar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, Object ID, thread ID | 141 · The point cloud shows a raised strip on the inside of the bend. It gets taller toward the drain, with enough gaps that it may be loose brush. | 77 B / 2 | 76 B / 2 | 75 B / 2 | 74 B / 2 |
| observation #745 | thermal, person, area, 4 corners, altitude band, confidence | 36 · Three figures beside the clinic door | 77 B / 2 | 77 B / 2 | 75 B / 2 | 75 B / 2 |
| observation #810 | thermal, vehicle, area, 4 corners, Object ID, thread ID | 32 · Heated wheel hubs on Quarry Loop | 77 B / 2 | 76 B / 2 | 77 B / 2 | 76 B / 2 |
| observation #204 | camera, person, area, 4 corners, confidence, thread ID | 26 · Blue helmet under the tarp | 75 B / 2 | 74 B / 2 | 76 B / 2 | 75 B / 2 |
| observation #1020 | thermal, unknown, area, 4 corners, confidence | 48 · Small bright patch on the roof of the filter hut | 76 B / 2 | 76 B / 2 | 76 B / 2 | 76 B / 2 |
| observation #347 | thermal, person, area, 4 corners, thread ID | 30 · Heat outline by the sheep grid | 75 B / 2 | 74 B / 2 | 75 B / 2 | 74 B / 2 |
| observation #658 | thermal, unknown, area, 4 corners, confidence, thread ID | 34 · Unknown heat source near the flume | 75 B / 2 | 74 B / 2 | 75 B / 2 | 74 B / 2 |
| observation #1077 | camera, person, area, 4 corners, altitude band, confidence | 32 · Crew member carrying a life ring | 75 B / 2 | 75 B / 2 | 72 B / 2 | 72 B / 2 |
| observation #175 | camera, vehicle, area, 4 corners, confidence | 33 · Two cars on the weighbridge apron | 73 B / 2 | 73 B / 2 | 74 B / 2 | 74 B / 2 |
| observation #827 | camera, aircraft, area, 4 corners, confidence, thread ID | 33 · Small drone lifting from the roof | 74 B / 2 | 73 B / 2 | 74 B / 2 | 73 B / 2 |
| observation #237 | rf, rf-emission, range, circle, altitude, range, confidence | 124 · Three brief broadband bursts rose above the background. The timing matched neither our own beacon period nor the poll cycle. | 73 B / 2 | 73 B / 2 | 71 B / 2 | 71 B / 2 |
| observation #574 | human, unknown, area, 4 corners | 146 · The runoff crossed the lower parking lane after the second rain cell. It left silt around the grated drain and two of the numbered parking blocks. | 73 B / 2 | 73 B / 2 | 73 B / 2 | 73 B / 2 |
| observation #764 | thermal, person, point, circle, thread ID | 116 · Two human-sized signatures emerged from the pump room, one moving toward the ladder and one stopping at the railing. | 73 B / 2 | 72 B / 2 | 59 B / 2 | 58 B / 2 |
| observation #966 | camera, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | 102 · The aircraft crossed behind the silo, reappeared above the lane, and climbed away over the next ridge. | 73 B / 2 | 72 B / 2 | 67 B / 2 | 66 B / 2 |
| observation #1074 | thermal, person, area, 4 corners, confidence | 39 · One stationary figure under the shelter | 72 B / 2 | 72 B / 2 | 73 B / 2 | 73 B / 2 |
| observation #768 | camera, vessel, bearing-range, circle, altitude, azimuth, elevation, range | 109 · An aluminium dinghy made one pass around the empty mooring, then returned to the downstream end of Reed Dock. | 72 B / 2 | 72 B / 2 | 66 B / 2 | 66 B / 2 |
| observation #254 | thermal, person, area, 4 corners, confidence | 35 · One heat signature on the boardwalk | 71 B / 2 | 71 B / 2 | 71 B / 2 | 71 B / 2 |
| observation #529 | camera, vehicle, area, 4 corners, altitude band, confidence, thread ID | - | 71 B / 2 | 70 B / 2 | 69 B / 2 | 68 B / 2 |
| observation #551 | camera, person, area, 4 corners, thread ID | 26 · Red coat on the switchback | 71 B / 2 | 70 B / 2 | 71 B / 2 | 70 B / 2 |
| observation #1055 | thermal, vehicle, area, 4 corners, Object ID | 32 · Cooling motor at the charge rack | 71 B / 2 | 71 B / 2 | 71 B / 2 | 71 B / 2 |
| observation #1227 | human, person, point, circle, confidence | 115 · Two staff checked the trail closure board, moved it to the south entry and continued downhill toward Juniper Creek. | 71 B / 2 | 71 B / 2 | 57 B / 2 | 57 B / 2 |
| observation #251 | acoustic, unknown, bearing, circle, altitude, azimuth, thread ID | 128 · The recorder caught a brief flutter and a heavy impact below the lookout. The stream noise makes the second sound hard to place. | 70 B / 2 | 69 B / 2 | 62 B / 2 | 61 B / 2 |
| observation #517 | thermal, unknown, area, 4 corners | 25 · Hot patch under gum trees | 70 B / 2 | 70 B / 2 | 70 B / 2 | 70 B / 2 |
| observation #129 | thermal, aircraft, area, 4 corners, altitude band, confidence, thread ID | - | 69 B / 2 | 68 B / 2 | 67 B / 2 | 66 B / 2 |
| observation #1224 | thermal, vessel, area, 4 corners, confidence, Object ID, thread ID | - | 68 B / 2 | 67 B / 2 | 69 B / 2 | 68 B / 2 |
| observation #500 | camera, aircraft, area, 4 corners, confidence, Object ID, thread ID | - | 67 B / 2 | 66 B / 2 | 68 B / 2 | 67 B / 2 |
| observation #713 | thermal, vessel, area, 4 corners, altitude band, confidence, thread ID | - | 68 B / 2 | 67 B / 2 | 67 B / 2 | 66 B / 2 |
| observation #948 | camera, vessel, area, 4 corners, confidence, thread ID | - | 67 B / 2 | 66 B / 2 | 68 B / 2 | 67 B / 2 |
| observation #989 | thermal, vehicle, area, 4 corners | 28 · Hot axle on a parked trailer | 68 B / 2 | 68 B / 2 | 68 B / 2 | 68 B / 2 |
| observation #471 | human, vessel, point, circle, confidence | 124 · At the inlet there is a yellow rowing boat on the shingle, and a narrow open launch anchored just outside the orange floats. | 67 B / 2 | 67 B / 2 | 67 B / 2 | 67 B / 2 |
| observation #953 | thermal, vehicle, area, 4 corners, confidence, thread ID | - | 66 B / 2 | 65 B / 2 | 67 B / 2 | 66 B / 2 |
| observation #219 | thermal, aircraft, area, 4 corners, confidence, thread ID | - | 65 B / 2 | 64 B / 2 | 66 B / 2 | 65 B / 2 |
| observation #389 | camera, unknown, point, circle, confidence, thread ID | 87 · A shape moved between the terrace walls and disappeared below the lower retaining edge. | 66 B / 2 | 65 B / 2 | 53 B / 2 | 52 B / 2 |
| taskStateReport #210 | failed, Task ID | 169 · We lost navigation updates midway through the job. The unit stopped where it was, rejected the next control cycle and did not regain a valid fix before its 45 s timeout. | 66 B / 2 | 66 B / 2 | 66 B / 2 | 66 B / 2 |
| observation #180 | thermal, vessel, area, 4 corners, confidence, thread ID | - | 64 B / 2 | 63 B / 2 | 65 B / 2 | 64 B / 2 |
| observation #716 | camera, vehicle, area, 4 corners, altitude band, confidence, Object ID | - | 65 B / 2 | 65 B / 2 | 62 B / 2 | 62 B / 2 |
| observation #1003 | human, aircraft, area, 7 corners, thread ID | 86 · A red and white trainer passed behind Spruce Hill and reappeared south of the lookout. | 65 B / 2 | 64 B / 2 | 65 B / 2 | 64 B / 2 |
| observation #1068 | camera, person, area, 4 corners, altitude band, Object ID, thread ID | - | 65 B / 2 | 64 B / 2 | 63 B / 2 | 62 B / 2 |
| observation #249 | camera, unknown, area, 4 corners, confidence | - | 63 B / 2 | 63 B / 2 | 64 B / 2 | 64 B / 2 |
| observation #429 | thermal, aircraft, area, 4 corners, confidence, thread ID | - | 63 B / 2 | 62 B / 2 | 64 B / 2 | 63 B / 2 |
| observation #550 | camera, vehicle, area, 4 corners, altitude band, confidence, Object ID | - | 64 B / 2 | 64 B / 2 | 61 B / 2 | 61 B / 2 |
| observation #792 | acoustic, aircraft, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | 74 · The low propeller note rose for about 9 s and then faded to the northeast. | 64 B / 2 | 63 B / 2 | 58 B / 2 | 57 B / 2 |
| observation #899 | camera, aircraft, area, 4 corners, confidence, thread ID | - | 63 B / 2 | 62 B / 2 | 64 B / 2 | 63 B / 2 |
| task #214 | takeoff, failed, Task and Asset IDs | 175 · Arming completed and the motor test reached 18% throttle. Motor 4 ran slower than the other three across both retries, so the Asset returned to idle and failed the launch job. | 64 B / 2 | 64 B / 2 | 64 B / 2 | 64 B / 2 |
| observation #5 | thermal, vessel, area, 4 corners, confidence, thread ID | - | 63 B / 2 | 62 B / 2 | 63 B / 2 | 62 B / 2 |
| observation #212 | camera, unknown, area, 4 corners, confidence, thread ID | - | 62 B / 2 | 61 B / 2 | 63 B / 2 | 62 B / 2 |
| observation #268 | camera, person, area, 4 corners, confidence, thread ID | - | 62 B / 2 | 61 B / 2 | 63 B / 2 | 62 B / 2 |
| observation #271 | camera, vehicle, area, 4 corners, altitude band, confidence | - | 63 B / 2 | 63 B / 2 | 61 B / 2 | 61 B / 2 |
| observation #305 | camera, vehicle, area, 4 corners, confidence, thread ID | - | 63 B / 2 | 62 B / 2 | 63 B / 2 | 62 B / 2 |
| observation #431 | thermal, aircraft, area, 4 corners, confidence, thread ID | - | 62 B / 2 | 61 B / 2 | 63 B / 2 | 62 B / 2 |
| observation #441 | human, unknown, area, 5 corners, confidence | 101 · The trail surface is soft from marker 14 to the old stile, with standing water in the two wheel ruts. | 62 B / 2 | 62 B / 2 | 63 B / 2 | 63 B / 2 |
| observation #694 | camera, vehicle, area, 4 corners, altitude band, confidence | - | 63 B / 2 | 63 B / 2 | 61 B / 2 | 61 B / 2 |
| observation #979 | thermal, aircraft, area, 4 corners, confidence, thread ID | - | 62 B / 2 | 61 B / 2 | 63 B / 2 | 62 B / 2 |
| observation #1048 | thermal, person, area, 4 corners, confidence | - | 62 B / 2 | 62 B / 2 | 63 B / 2 | 63 B / 2 |
| observation #1237 | camera, vehicle, area, 4 corners, altitude band, confidence | - | 63 B / 2 | 63 B / 2 | 61 B / 2 | 61 B / 2 |
| observation #311 | thermal, unknown, area, 4 corners, confidence, thread ID | - | 62 B / 2 | 61 B / 2 | 62 B / 2 | 61 B / 2 |
| observation #460 | thermal, vessel, area, 4 corners, confidence, thread ID | - | 62 B / 2 | 61 B / 2 | 62 B / 2 | 61 B / 2 |
| observation #614 | camera, unknown, area, 4 corners, confidence, Object ID, thread ID | - | 62 B / 2 | 61 B / 2 | 62 B / 2 | 61 B / 2 |
| observation #823 | thermal, person, area, 4 corners, confidence, thread ID | - | 62 B / 2 | 61 B / 2 | 62 B / 2 | 61 B / 2 |
| observation #1010 | thermal, aircraft, area, 4 corners, confidence, thread ID | - | 62 B / 2 | 61 B / 2 | 62 B / 2 | 61 B / 2 |
| observation #1085 | lidar, vehicle, bearing-range, circle, altitude, azimuth, range, confidence | 99 · The scan cuts across a full-width truck body at the chain barrier. The channel to its left is open. | 62 B / 2 | 62 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #1094 | thermal, vehicle, area, 4 corners, altitude band, Object ID | - | 62 B / 2 | 62 B / 2 | 59 B / 2 | 59 B / 2 |
| observation #1137 | camera, unknown, area, 4 corners, confidence, Object ID, thread ID | - | 62 B / 2 | 61 B / 2 | 62 B / 2 | 61 B / 2 |
| observation #1162 | radar, aircraft, bearing-range, circle, altitude, azimuth, range, confidence | 108 · The return crossed two scans in the same direction before dropping below the radar view behind Harrow Ridge. | 62 B / 2 | 62 B / 2 | 59 B / 2 | 59 B / 2 |
| task #330 | move-to, failed, Task and Asset IDs | 118 · The planned road ends at an open culvert. Both approaches available on the current map cross the same damaged section. | 62 B / 2 | 62 B / 2 | 62 B / 2 | 62 B / 2 |
| observation #170 | thermal, aircraft, area, 4 corners, confidence | - | 60 B / 2 | 60 B / 2 | 61 B / 2 | 61 B / 2 |
| observation #345 | camera, unknown, area, 4 corners, confidence | - | 61 B / 2 | 61 B / 2 | 61 B / 2 | 61 B / 2 |
| observation #414 | thermal, person, area, 4 corners, confidence, thread ID | - | 60 B / 2 | 59 B / 2 | 61 B / 2 | 60 B / 2 |
| observation #485 | thermal, vehicle, area, 4 corners, confidence, Object ID | - | 61 B / 2 | 61 B / 2 | 61 B / 2 | 61 B / 2 |
| observation #758 | camera, unknown, area, 4 corners, altitude band | - | 61 B / 2 | 61 B / 2 | 59 B / 2 | 59 B / 2 |
| observation #914 | camera, person, area, 4 corners, altitude band, Object ID | - | 61 B / 2 | 61 B / 2 | 58 B / 2 | 58 B / 2 |
| observation #933 | thermal, vehicle, area, 4 corners, confidence, thread ID | - | 61 B / 2 | 60 B / 2 | 61 B / 2 | 60 B / 2 |
| observation #230 | camera, person, area, 4 corners, thread ID | - | 60 B / 2 | 59 B / 2 | 60 B / 2 | 59 B / 2 |
| observation #232 | thermal, vehicle, area, 4 corners | - | 60 B / 2 | 60 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #259 | thermal, vehicle, area, 4 corners, confidence | - | 59 B / 2 | 59 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #285 | thermal, unknown, area, 4 corners, confidence | - | 59 B / 2 | 59 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #405 | camera, vehicle, area, 4 corners, confidence | - | 59 B / 2 | 59 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #499 | thermal, person, area, 4 corners, thread ID | - | 60 B / 2 | 59 B / 2 | 60 B / 2 | 59 B / 2 |
| observation #565 | camera, aircraft, area, 4 corners, confidence | - | 59 B / 2 | 59 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #952 | thermal, unknown, area, 4 corners, confidence, thread ID | - | 60 B / 2 | 59 B / 2 | 60 B / 2 | 59 B / 2 |
| observation #1022 | thermal, vessel, area, 4 corners, confidence | - | 59 B / 2 | 59 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #1038 | thermal, unknown, area, 4 corners, confidence | - | 59 B / 2 | 59 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #1086 | thermal, person, area, 4 corners, altitude band | - | 60 B / 2 | 60 B / 2 | 58 B / 2 | 58 B / 2 |
| taskStateReport #54 | failed, Task ID | 153 · Requested work stopped when the safety relay opened. The cab switch still shows enabled, but the relay feedback on DI-4 stayed open for all three checks. | 60 B / 2 | 60 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #176 | thermal, unknown, area, 4 corners, confidence | - | 59 B / 2 | 59 B / 2 | 59 B / 2 | 59 B / 2 |
| observation #266 | camera, vehicle, area, 4 corners, confidence | - | 58 B / 2 | 58 B / 2 | 59 B / 2 | 59 B / 2 |
| observation #355 | thermal, aircraft, area, 4 corners, altitude band | - | 59 B / 2 | 59 B / 2 | 57 B / 2 | 57 B / 2 |
| observation #781 | thermal, vessel, area, 4 corners, thread ID | - | 59 B / 2 | 58 B / 2 | 59 B / 2 | 58 B / 2 |
| observation #999 | thermal, vehicle, area, 4 corners, confidence | - | 59 B / 2 | 59 B / 2 | 59 B / 2 | 59 B / 2 |
| observation #291 | camera, aircraft, area, 4 corners, confidence, Object ID | - | 58 B / 2 | 58 B / 2 | 58 B / 2 | 58 B / 2 |
| observation #313 | thermal, aircraft, area, 4 corners, confidence | - | 57 B / 2 | 57 B / 2 | 58 B / 2 | 58 B / 2 |
| observation #325 | camera, unknown, area, 4 corners, thread ID | - | 58 B / 2 | 57 B / 2 | 58 B / 2 | 57 B / 2 |
| observation #748 | camera, aircraft, area, 4 corners, confidence | - | 57 B / 2 | 57 B / 2 | 58 B / 2 | 58 B / 2 |
| observation #1175 | thermal, aircraft, area, 4 corners, confidence | - | 58 B / 2 | 58 B / 2 | 58 B / 2 | 58 B / 2 |
| taskStateReport #155 | failed, Task ID | 181 · The main screen showed enough charge to continue, but the power logger recorded three steep drops when motion started. The control board stopped accepting work after the third drop. | 58 B / 2 | 58 B / 2 | 58 B / 2 | 58 B / 2 |
| observation #118 | thermal, vehicle, area, 4 corners, thread ID | - | 57 B / 2 | 56 B / 2 | 57 B / 2 | 56 B / 2 |
| observation #501 | camera, person, area, 4 corners | - | 57 B / 2 | 57 B / 2 | 57 B / 2 | 57 B / 2 |
| observation #737 | camera, aircraft, area, 4 corners, confidence | - | 57 B / 2 | 57 B / 2 | 57 B / 2 | 57 B / 2 |
| observation #832 | camera, unknown, area, 4 corners, confidence | - | 57 B / 2 | 57 B / 2 | 57 B / 2 | 57 B / 2 |
| observation #936 | thermal, vehicle, area, 4 corners | - | 57 B / 2 | 57 B / 2 | 57 B / 2 | 57 B / 2 |
| observation #358 | camera, aircraft, area, 4 corners | - | 56 B / 2 | 56 B / 2 | 56 B / 2 | 56 B / 2 |
| observation #382 | camera, vessel, area, 4 corners, confidence | - | 56 B / 2 | 56 B / 2 | 56 B / 2 | 56 B / 2 |
| observation #416 | camera, aircraft, area, 4 corners | - | 56 B / 2 | 56 B / 2 | 56 B / 2 | 56 B / 2 |
| observation #433 | human, vessel, area, 5 corners, confidence, thread ID | 62 · The ferry cleared Heron Wharf at 09:15 with the stern ramp up. | 56 B / 2 | 55 B / 2 | 56 B / 2 | 55 B / 2 |
| observation #480 | camera, vessel, area, 4 corners, confidence | - | 56 B / 2 | 56 B / 2 | 56 B / 2 | 56 B / 2 |
| observation #630 | thermal, person, area, 4 corners, Object ID | - | 56 B / 2 | 56 B / 2 | 56 B / 2 | 56 B / 2 |
| observation #666 | camera, unknown, area, 4 corners | - | 56 B / 2 | 56 B / 2 | 56 B / 2 | 56 B / 2 |
| observation #863 | camera, aircraft, area, 4 corners, confidence | - | 56 B / 2 | 56 B / 2 | 56 B / 2 | 56 B / 2 |
| observation #868 | thermal, person, area, 4 corners, confidence | - | 56 B / 2 | 56 B / 2 | 56 B / 2 | 56 B / 2 |
| observation #887 | thermal, vessel, area, 4 corners, confidence | - | 56 B / 2 | 56 B / 2 | 56 B / 2 | 56 B / 2 |
| observation #972 | thermal, aircraft, area, 4 corners | - | 56 B / 2 | 56 B / 2 | 56 B / 2 | 56 B / 2 |
| observation #998 | thermal, vehicle, area, 4 corners, thread ID | - | 56 B / 2 | 55 B / 2 | 56 B / 2 | 55 B / 2 |
| observation #609 | camera, aircraft, area, 4 corners, confidence | - | 55 B / 2 | 55 B / 2 | 55 B / 2 | 55 B / 2 |
| observation #901 | camera, person, area, 4 corners | - | 55 B / 2 | 55 B / 2 | 55 B / 2 | 55 B / 2 |
| observation #1164 | camera, unknown, area, 4 corners | - | 55 B / 2 | 55 B / 2 | 55 B / 2 | 55 B / 2 |
| observation #22 | camera, vessel, area, 4 corners | - | 54 B / 2 | 54 B / 2 | 54 B / 2 | 54 B / 2 |
| observation #106 | thermal, person, area, 4 corners | - | 54 B / 2 | 54 B / 2 | 54 B / 2 | 54 B / 2 |
| observation #408 | radar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 45 · Ground speed fell below 5 km/h near beacon A6 | 54 B / 2 | 54 B / 2 | 52 B / 2 | 52 B / 2 |
| observation #826 | human, vessel, area, 8 corners, confidence, thread ID | 28 · Workboat on the east pontoon | 52 B / 2 | - | 53 B / 2 | 52 B / 2 |
| task #30 | return-home, failed, Task and Asset IDs | 144 · Return ended at the service layby. The dock approach was within view but the pad indicator remained red through two complete alignment attempts. | 53 B / 2 | 53 B / 2 | 53 B / 2 | 53 B / 2 |
| taskStateReport #72 | failed, Task ID | 140 · The controller entered manual after two differing heading estimates. The last automatic command was discarded and the job was marked failed. | 53 B / 2 | 53 B / 2 | 53 B / 2 | 53 B / 2 |

<details><summary>D312/D313 exact-only misses (49)</summary>

| Record | Fields | Free text (characters) | exact (full pair) | exact (counter only) | bounded (full pair) | bounded (counter only) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Thermal person, ellipse error, altitude, all optionals | thermal, person, point, ellipse, altitude, confidence, Object ID, thread ID | 61 · one person walking north along the fence line, carrying a bag | 72 B / 2 | 71 B / 2 | - | - |
| observation #709 | thermal, unknown, point, circle, altitude | 74 · The warm patch at the pipe outlet extends about 3 m along the gravel edge. | 72 B / 2 | 72 B / 2 | - | - |
| observation #714 | human, person, point, circle, altitude, confidence, thread ID | 71 · The last pair from the walking group reached the log crossing at 11:08. | 69 B / 2 | 68 B / 2 | - | - |
| observation #498 | camera, vessel, point, ellipse, altitude, confidence | 29 · Paddleboard by the swim float | 63 B / 2 | 63 B / 2 | - | - |
| observation #965 | camera, vehicle, point, ellipse, altitude, confidence | 20 · UTV beside culvert 8 | 62 B / 2 | 62 B / 2 | - | - |
| observation #1113 | radar, vehicle, point, ellipse, confidence, thread ID | 25 · Two tracks across apron D | 62 B / 2 | 61 B / 2 | - | - |
| observation #677 | lidar, unknown, point, ellipse, altitude, confidence, Object ID | 34 · Return peaks under the steel stair | 61 B / 2 | 61 B / 2 | - | - |
| observation #955 | radar, vehicle, point, circle, altitude, confidence | 37 · Vehicle-sized return east of the berm | 61 B / 2 | 61 B / 2 | - | - |
| observation #40 | camera, vehicle, point, ellipse, altitude, confidence, thread ID | - | 60 B / 2 | 59 B / 2 | - | - |
| observation #466 | thermal, unknown, point, ellipse, confidence | 33 · Warm area widening beside stack B | 60 B / 2 | 60 B / 2 | - | - |
| observation #128 | camera, vehicle, point, circle | 77 · The silver wagon stopped by Goat Bridge and its driver opened the rear hatch. | 59 B / 2 | 59 B / 2 | - | - |
| observation #139 | camera, vehicle, point, ellipse, altitude | 27 · White SUV through barrier 2 | 59 B / 2 | 59 B / 2 | - | - |
| observation #316 | thermal, person, point, circle, altitude, confidence | 47 · Thermal outline stopped at the Picnic Loop fork | 58 B / 2 | 58 B / 2 | - | - |
| observation #371 | lidar, person, point, ellipse, confidence | 39 · One narrow moving cluster in the tunnel | 58 B / 2 | 58 B / 2 | - | - |
| observation #684 | human, aircraft, point, circle, altitude | 33 · Small plane up from Grass Strip 1 | 58 B / 2 | 58 B / 2 | - | - |
| observation #766 | thermal, unknown, point, ellipse, confidence | 31 · Cool gap through the warm layer | 58 B / 2 | 58 B / 2 | - | - |
| observation #536 | camera, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | 49 · Helicopter made a broad turn over Pine Reservoir. | 57 B / 2 | 56 B / 2 | - | - |
| observation #539 | acoustic, vehicle, bearing, circle, altitude, azimuth, elevation, confidence | 71 · The beeper stopped and a low engine tone pulled toward the gravel ramp. | 57 B / 2 | 57 B / 2 | - | - |
| observation #546 | camera, vehicle, point, ellipse, confidence | 32 · Black minibus at the visitor lot | 57 B / 2 | 57 B / 2 | - | - |
| observation #838 | camera, person, point, circle, altitude, confidence | 26 · Two people unloading cones | 57 B / 2 | 57 B / 2 | - | - |
| observation #424 | lidar, unknown, point, circle, altitude | 52 · Rounded cluster sits partway into the turning apron. | 56 B / 2 | 56 B / 2 | - | - |
| observation #897 | thermal, vehicle, point, circle | 80 · A heated vehicle body moved past the tree gap and paused beside the cattle grid. | 56 B / 2 | 56 B / 2 | - | - |
| observation #1130 | camera, vehicle, bearing-range, circle, altitude, azimuth, range, thread ID | 37 · County pickup entered via Quarry Bend | 56 B / 2 | 55 B / 2 | - | - |
| observation #85 | camera, aircraft, point, ellipse, altitude | - | 55 B / 2 | 55 B / 2 | - | - |
| observation #131 | thermal, vehicle, point, circle, altitude, confidence, thread ID | 20 · Warm engine at bay 7 | 55 B / 2 | 54 B / 2 | - | - |
| observation #205 | radar, unknown, point, ellipse, confidence, thread ID | 31 · Glancing contact at outer range | 55 B / 2 | 54 B / 2 | - | - |
| observation #580 | thermal, person, point, circle, altitude, confidence, thread ID | 45 · Two spaced heat sources on the service stairs | 55 B / 2 | 54 B / 2 | - | - |
| observation #603 | camera, unknown, point, ellipse, altitude, confidence, thread ID | - | 55 B / 2 | 54 B / 2 | - | - |
| observation #655 | lidar, vehicle, point, circle, altitude, confidence, thread ID | 24 · Tall box shape in lane B | 55 B / 2 | 54 B / 2 | - | - |
| observation #1112 | camera, person, bearing-range, circle, altitude, azimuth, range, thread ID | 59 · Two site staff carrying a folded ladder above the pump shed | 55 B / 2 | 54 B / 2 | - | - |
| observation #1205 | camera, vessel, point, ellipse, altitude, confidence | - | 55 B / 2 | 55 B / 2 | - | - |
| observation #63 | radar, vessel, point, circle, altitude, confidence, thread ID | 36 · Steady contact moving up the estuary | 54 B / 2 | 53 B / 2 | - | - |
| observation #240 | lidar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | 41 · Three hard faces along the retaining edge | 54 B / 2 | 53 B / 2 | - | - |
| observation #687 | thermal, person, point, circle, altitude, thread ID | 36 · Warm figure against the culvert wall | 54 B / 2 | 53 B / 2 | - | - |
| observation #725 | lidar, unknown, point, ellipse | 38 · Broken outline at the edge of the path | 54 B / 2 | 54 B / 2 | - | - |
| observation #93 | radar, vessel, point, circle, confidence, thread ID | 34 · One vessel track past ferry marker | 53 B / 2 | 52 B / 2 | - | - |
| observation #238 | camera, vehicle, point, ellipse, altitude, confidence | - | 53 B / 2 | 53 B / 2 | - | - |
| observation #299 | camera, person, point, ellipse, Object ID | 31 · One rider pushing a bike uphill | 53 B / 2 | 53 B / 2 | - | - |
| observation #577 | lidar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 33 · Sudden step in the lower scan row | 53 B / 2 | 53 B / 2 | - | - |
| observation #593 | camera, vessel, point, ellipse, altitude, confidence, thread ID | - | 53 B / 2 | 52 B / 2 | - | - |
| observation #777 | camera, unknown, point, circle, confidence, thread ID | 28 · Something snagged on buoy W2 | 53 B / 2 | 52 B / 2 | - | - |
| observation #784 | human, aircraft, area, 7 corners, altitude band, confidence, thread ID | 35 · Yellow helicopter beyond the hangar | 53 B / 2 | 52 B / 2 | - | - |
| observation #927 | rf, rf-emission, range, circle, altitude, range | 82 · A weak carrier appeared on each sweep but was gone by the end of the 40 s capture. | 53 B / 2 | 53 B / 2 | - | - |
| observation #1177 | camera, person, bearing, circle, altitude, azimuth, elevation, confidence, Object ID, thread ID | 28 · One cyclist in the underpass | 53 B / 2 | 52 B / 2 | - | - |
| observation #229 | radar, vessel, point, ellipse, altitude | - | 52 B / 2 | 52 B / 2 | - | - |
| observation #393 | camera, unknown, point, circle, altitude | 25 · Pole leaning over Trail 4 | 52 B / 2 | 52 B / 2 | - | - |
| observation #548 | lidar, person, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | 35 · Person-sized profile below the ramp | 52 B / 2 | - | - | - |
| observation #645 | radar, aircraft, point, circle, altitude, thread ID | 36 · Light aircraft-sized return on final | 52 B / 2 | - | - | - |
| observation #1181 | camera, aircraft, point, ellipse, Object ID | 29 · Ag plane beyond the tree farm | 52 B / 2 | 52 B / 2 | - | - |

</details>

<details><summary>Baseline and previous next best misses (1102)</summary>

| Record | Fields | Free text (characters) | Atlas exact baseline | Previous next best exact (current IDs) | Previous next best exact (historical flat IDs) | Previous next best bounded (current IDs) | Previous next best bounded (historical flat IDs) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| taskQueue #161 | 30 Task IDs and one Asset ID | - | 502 B / 10 | 479 B / 10 | - | 479 B / 10 | - |
| taskQueue #130 | 29 Task IDs and one Asset ID | - | 486 B / 10 | 464 B / 10 | - | 464 B / 10 | - |
| taskQueue #294 | 29 Task IDs and one Asset ID | - | 486 B / 10 | 464 B / 10 | - | 464 B / 10 | - |
| taskQueue #180 | 28 Task IDs and one Asset ID | - | 470 B / 10 | 448 B / 9 | - | 448 B / 9 | - |
| taskQueue #292 | 28 Task IDs and one Asset ID | - | 470 B / 10 | 448 B / 9 | - | 448 B / 9 | - |
| taskQueue #298 | 28 Task IDs and one Asset ID | - | 470 B / 10 | 448 B / 9 | - | 448 B / 9 | - |
| taskQueue #282 | 26 Task IDs and one Asset ID | - | 438 B / 9 | 418 B / 9 | - | 418 B / 9 | - |
| taskQueue #201 | 25 Task IDs and one Asset ID | - | 422 B / 9 | 402 B / 8 | - | 402 B / 8 | - |
| taskQueue #223 | 25 Task IDs and one Asset ID | - | 422 B / 9 | 402 B / 8 | - | 402 B / 8 | - |
| taskQueue #78 | 24 Task IDs and one Asset ID | - | 406 B / 8 | 387 B / 8 | - | 387 B / 8 | - |
| taskQueue #36 | 23 Task IDs and one Asset ID | - | 389 B / 8 | 371 B / 8 | - | 371 B / 8 | - |
| taskQueue #109 | 23 Task IDs and one Asset ID | - | 389 B / 8 | 371 B / 8 | - | 371 B / 8 | - |
| taskQueue #43 | 22 Task IDs and one Asset ID | - | 373 B / 8 | 356 B / 7 | - | 356 B / 7 | - |
| taskQueue #153 | 22 Task IDs and one Asset ID | - | 373 B / 8 | 356 B / 7 | - | 356 B / 7 | - |
| taskQueue #257 | 22 Task IDs and one Asset ID | - | 373 B / 8 | 356 B / 7 | - | 356 B / 7 | - |
| observation #38 | human, unknown, area, 4 corners, Object ID, thread ID | 290 · Several sections of the willow fence are lying flat in the drainage swale below Orchard Road. I could see at least two broken posts from the path, but the rest of the fence disappears into deep reeds about halfway to the footbridge. The open section starts just past the green survey stake. | 360 B / 8 | 148 B / 3 | 125 B / 3 | 148 B / 3 | 125 B / 3 |
| taskQueue #166 | 21 Task IDs and one Asset ID | - | 357 B / 7 | 341 B / 7 | - | 341 B / 7 | - |
| taskQueue #57 | 20 Task IDs and one Asset ID | - | 341 B / 7 | 325 B / 7 | - | 325 B / 7 | - |
| taskQueue #222 | 20 Task IDs and one Asset ID | - | 341 B / 7 | 325 B / 7 | - | 325 B / 7 | - |
| taskQueue #94 | 19 Task IDs and one Asset ID | - | 325 B / 7 | 310 B / 7 | - | 310 B / 7 | - |
| taskStateReport #147 | failed, Task ID | 293 · The drive cut out near the end of the run. The controller log shows a low-voltage warning at 17:42:08, followed by a relay-open event and once-per-second retries. Battery charge still displays 41%, but the pack sags on each enable. The service panel will need a local reset before another job. | 312 B / 7 | 124 B / 3 | 110 B / 3 | 124 B / 3 | 110 B / 3 |
| taskQueue #148 | 18 Task IDs and one Asset ID | - | 309 B / 7 | 295 B / 6 | - | 295 B / 6 | - |
| taskQueue #157 | 18 Task IDs and one Asset ID | - | 309 B / 7 | 295 B / 6 | - | 295 B / 6 | - |
| observation #874 | camera, person, bearing-range, circle, altitude, azimuth, range, Object ID, thread ID | 205 · At 14:26 a person wearing an orange vest stepped out of the workshop, waved to the crew by the gray container and walked behind the stack of empty pallets. The camera did not reacquire them after the turn. | 282 B / 6 | 130 B / 3 | 101 B / 2 | 123 B / 3 | 94 B / 2 |
| observation #185 | rf, rf-emission, range, circle, altitude, range, confidence | 225 · Two narrow signals occupied the band in alternating slots from 10:42 to 10:46. The lower trace stayed on channel, while the upper one split into three brief peaks around the end of each longer burst. No frame checksum passed. | 267 B / 6 | 111 B / 3 | 111 B / 3 | 104 B / 3 | 104 B / 3 |
| taskQueue #118 | 15 Task IDs and one Asset ID | - | 260 B / 6 | 248 B / 5 | - | 248 B / 5 | - |
| taskQueue #243 | 15 Task IDs and one Asset ID | - | 260 B / 6 | 248 B / 5 | - | 248 B / 5 | - |
| taskQueue #256 | 15 Task IDs and one Asset ID | - | 260 B / 6 | 248 B / 5 | - | 248 B / 5 | - |
| taskQueue #288 | 15 Task IDs and one Asset ID | - | 260 B / 6 | 248 B / 5 | - | 248 B / 5 | - |
| observation #804 | camera, unknown, point, circle, altitude, confidence, Object ID | 177 · The camera picked up several bright flecks in the same part of the spillway. They drifted apart as the surface calmed, so I cannot tell whether this is foam or loose insulation. | 249 B / 5 | 120 B / 3 | 106 B / 3 | 94 B / 2 | 80 B / 2 |
| taskQueue #79 | 14 Task IDs and one Asset ID | - | 244 B / 5 | 233 B / 5 | - | 233 B / 5 | - |
| taskQueue #88 | 14 Task IDs and one Asset ID | - | 244 B / 5 | 233 B / 5 | - | 233 B / 5 | - |
| task #325 | move-to, failed, Task and Asset IDs | 180 · The route to Spruce Bench crosses a short timber bridge. The live scan found a pallet and fence panels across the deck. Two replans reached the same blockage and the job timed out. | 235 B / 5 | 116 B / 3 | 88 B / 2 | 116 B / 3 | 88 B / 2 |
| task #128 | move-to, failed, Task and Asset IDs | 175 · The rover got within 6 m of the requested point but could not climb the wet lip at the end of the track. It backed to the level strip beside marker P4 and ended the job there. | 230 B / 5 | 109 B / 3 | 81 B / 2 | 109 B / 3 | 81 B / 2 |
| taskQueue #27 | 13 Task IDs and one Asset ID | - | 228 B / 5 | 218 B / 5 | - | 218 B / 5 | - |
| observation #328 | thermal, person, point, circle, thread ID | 170 · The thermal image shows three upright figures in the lee of the west embankment. Their outlines separated for a few seconds before the group passed under the canvas roof. | 221 B / 5 | 103 B / 3 | 90 B / 2 | 90 B / 2 | 77 B / 2 |
| observation #417 | rf, rf-emission, range, circle, altitude, range, thread ID | 163 · Signal level started around -92 dBm and rose slowly across five captures. The receiver clipped on the last capture so that peak should be treated as a lower bound. | 213 B / 5 | 93 B / 2 | 79 B / 2 | 90 B / 2 | 77 B / 2 |
| taskQueue #165 | 12 Task IDs and one Asset ID | - | 212 B / 5 | 202 B / 4 | - | 202 B / 4 | - |
| task #214 | takeoff, failed, Task and Asset IDs | 175 · Arming completed and the motor test reached 18% throttle. Motor 4 ran slower than the other three across both retries, so the Asset returned to idle and failed the launch job. | 211 B / 5 | 92 B / 2 | 64 B / 2 | 92 B / 2 | 64 B / 2 |
| observation #342 | lidar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, Object ID, thread ID | 141 · The point cloud shows a raised strip on the inside of the bend. It gets taller toward the drain, with enough gaps that it may be loose brush. | 210 B / 5 | 99 B / 2 | 76 B / 2 | 96 B / 2 | 74 B / 2 |
| observation #147 | acoustic, aircraft, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | 145 · Repeated rotor-like pulses were audible from the saddle gap while the near turbines were idle. Estimated direction moved west on the last sample. | 208 B / 5 | 99 B / 2 | 85 B / 2 | 93 B / 2 | 78 B / 2 |
| observation #1023 | radar, unknown, bearing-range, circle, altitude, azimuth, range, thread ID | 153 · The return splits under heavy rain and joins again a few sweeps later. Velocity is stable but there is too little separation to count individual targets. | 206 B / 5 | 91 B / 2 | 84 B / 2 | 85 B / 2 | 78 B / 2 |
| observation #676 | camera, person, area, 4 corners, confidence | 122 · We saw three people at the washed-out path. One crossed the shallow side while the other two stayed on the plank approach. | 201 B / 4 | 97 B / 2 | 97 B / 2 | 66 B / 2 | 66 B / 2 |
| taskStateReport #155 | failed, Task ID | 181 · The main screen showed enough charge to continue, but the power logger recorded three steep drops when motion started. The control board stopped accepting work after the third drop. | 200 B / 4 | 71 B / 2 | 58 B / 2 | 71 B / 2 | 58 B / 2 |
| observation #1185 | camera, vehicle, point, ellipse | 157 · The flood crew's blue tanker backed into bay 4 at Larch Depot. It paused twice to clear a row of empty bins, then stopped with the cab facing the main drive. | 197 B / 4 | 90 B / 2 | 90 B / 2 | 77 B / 2 | 77 B / 2 |
| taskQueue #281 | 11 Task IDs and one Asset ID | - | 196 B / 4 | 187 B / 4 | - | 187 B / 4 | - |
| observation #574 | human, unknown, area, 4 corners | 146 · The runoff crossed the lower parking lane after the second rain cell. It left silt around the grated drain and two of the numbered parking blocks. | 192 B / 4 | 73 B / 2 | 73 B / 2 | 73 B / 2 | 73 B / 2 |
| task #324 | land, failed, Task and Asset IDs | 152 · The deck moved past the marked limit during final approach. The unit climbed clear, made another pass and ended the landing job above its waiting point. | 188 B / 4 | 79 B / 2 | - | 79 B / 2 | - |
| taskStateReport #210 | failed, Task ID | 169 · We lost navigation updates midway through the job. The unit stopped where it was, rejected the next control cycle and did not regain a valid fix before its 45 s timeout. | 188 B / 4 | 79 B / 2 | 66 B / 2 | 79 B / 2 | 66 B / 2 |
| task #30 | return-home, failed, Task and Asset IDs | 144 · Return ended at the service layby. The dock approach was within view but the pad indicator remained red through two complete alignment attempts. | 180 B / 4 | 81 B / 2 | 53 B / 2 | 81 B / 2 | 53 B / 2 |
| taskQueue #56 | 10 Task IDs and one Asset ID | - | 180 B / 4 | 172 B / 4 | - | 172 B / 4 | - |
| taskQueue #219 | 10 Task IDs and one Asset ID | - | 180 B / 4 | 172 B / 4 | - | 172 B / 4 | - |
| observation #251 | acoustic, unknown, bearing, circle, altitude, azimuth, thread ID | 128 · The recorder caught a brief flutter and a heavy impact below the lookout. The stream noise makes the second sound hard to place. | 177 B / 4 | 77 B / 2 | 70 B / 2 | 69 B / 2 | 62 B / 2 |
| observation #348 | thermal, unknown, point, circle, confidence | 136 · Heat bands showed through breaks in the scrub below the old kiln. The warmer area became narrow again where the ditch passes into shade. | 175 B / 4 | 83 B / 2 | 83 B / 2 | 66 B / 2 | 66 B / 2 |
| observation #272 | thermal, unknown, point, circle, confidence, thread ID | 124 · The heat trace ran along the same fence panel for three captures. It thinned out near the post where the panel turns uphill. | 173 B / 4 | 87 B / 2 | 80 B / 2 | 70 B / 2 | 63 B / 2 |
| task #330 | move-to, failed, Task and Asset IDs | 118 · The planned road ends at an open culvert. Both approaches available on the current map cross the same damaged section. | 173 B / 4 | 90 B / 2 | 62 B / 2 | 90 B / 2 | 62 B / 2 |
| taskStateReport #54 | failed, Task ID | 153 · Requested work stopped when the safety relay opened. The cab switch still shows enabled, but the relay feedback on DI-4 stayed open for all three checks. | 172 B / 4 | 73 B / 2 | 60 B / 2 | 73 B / 2 | 60 B / 2 |
| observation #729 | human, vehicle, point, ellipse, altitude, thread ID | 117 · The left lane of Rivet Bridge is occupied by a parked maintenance truck. A small tractor is waiting back at the turn. | 170 B / 4 | 88 B / 2 | 80 B / 2 | 75 B / 2 | 68 B / 2 |
| observation #1003 | human, aircraft, area, 7 corners, thread ID | 86 · A red and white trainer passed behind Spruce Hill and reappeared south of the lookout. | 169 B / 4 | 71 B / 2 | 64 B / 2 | 71 B / 2 | 64 B / 2 |
| observation #966 | camera, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | 102 · The aircraft crossed behind the silo, reappeared above the lane, and climbed away over the next ridge. | 167 B / 4 | 86 B / 2 | 73 B / 2 | 81 B / 2 | 67 B / 2 |
| observation #1155 | camera, vehicle, point, circle, altitude, confidence | 118 · A white panel van came out of the covered loading dock and waited for a cyclist to clear the ramp before turning left. | 167 B / 4 | 80 B / 2 | 80 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #237 | rf, rf-emission, range, circle, altitude, range, confidence | 124 · Three brief broadband bursts rose above the background. The timing matched neither our own beacon period nor the poll cycle. | 164 B / 4 | 73 B / 2 | 73 B / 2 | 68 B / 2 | 68 B / 2 |
| observation #764 | thermal, person, point, circle, thread ID | 116 · Two human-sized signatures emerged from the pump room, one moving toward the ladder and one stopping at the railing. | 161 B / 4 | 79 B / 2 | 72 B / 2 | 66 B / 2 | 58 B / 2 |
| observation #441 | human, unknown, area, 5 corners, confidence | 101 · The trail surface is soft from marker 14 to the old stile, with standing water in the two wheel ruts. | 159 B / 4 | 62 B / 2 | 62 B / 2 | 59 B / 2 | 59 B / 2 |
| taskStateReport #72 | failed, Task ID | 140 · The controller entered manual after two differing heading estimates. The last automatic command was discarded and the job was marked failed. | 159 B / 4 | 66 B / 2 | 53 B / 2 | 66 B / 2 | 53 B / 2 |
| observation #768 | camera, vessel, bearing-range, circle, altitude, azimuth, elevation, range | 109 · An aluminium dinghy made one pass around the empty mooring, then returned to the downstream end of Reed Dock. | 158 B / 4 | 72 B / 2 | 72 B / 2 | 66 B / 2 | 66 B / 2 |
| observation #922 | camera, vessel, area, 4 corners | 77 · A low workboat turned inside the marked lane and pulled alongside the dredge. | 153 B / 3 | 88 B / 2 | 88 B / 2 | 55 B / 2 | 55 B / 2 |
| observation #1227 | human, person, point, circle, confidence | 115 · Two staff checked the trail closure board, moved it to the south entry and continued downhill toward Juniper Creek. | 153 B / 3 | 71 B / 2 | 71 B / 2 | 57 B / 2 | 57 B / 2 |
| Thermal person, ellipse error, altitude, all optionals | thermal, person, point, ellipse, altitude, confidence, Object ID, thread ID | 61 · one person walking north along the fence line, carrying a bag | 152 B / 3 | 99 B / 2 | 70 B / 2 | 72 B / 2 | - |
| observation #1162 | radar, aircraft, bearing-range, circle, altitude, azimuth, range, confidence | 108 · The return crossed two scans in the same direction before dropping below the radar view behind Harrow Ridge. | 150 B / 3 | 62 B / 2 | 62 B / 2 | 59 B / 2 | 59 B / 2 |
| observation #471 | human, vessel, point, circle, confidence | 124 · At the inlet there is a yellow rowing boat on the shingle, and a narrow open launch anchored just outside the orange floats. | 149 B / 3 | 67 B / 2 | 67 B / 2 | 63 B / 2 | 63 B / 2 |
| observation #239 | camera, person, point, ellipse, altitude | 80 · A visitor with a yellow umbrella walked back from the kiosk to the shuttle stop. | 148 B / 3 | 86 B / 2 | 86 B / 2 | 53 B / 2 | 53 B / 2 |
| observation #389 | camera, unknown, point, circle, confidence, thread ID | 87 · A shape moved between the terrace walls and disappeared below the lower retaining edge. | 143 B / 3 | 78 B / 2 | 64 B / 2 | 60 B / 2 | - |
| observation #1085 | lidar, vehicle, bearing-range, circle, altitude, azimuth, range, confidence | 99 · The scan cuts across a full-width truck body at the chain barrier. The channel to its left is open. | 140 B / 3 | 62 B / 2 | 62 B / 2 | 60 B / 2 | 60 B / 2 |
| observation #714 | human, person, point, circle, altitude, confidence, thread ID | 71 · The last pair from the walking group reached the log crossing at 11:08. | 137 B / 3 | 77 B / 2 | 69 B / 2 | - | - |
| observation #433 | human, vessel, area, 5 corners, confidence, thread ID | 62 · The ferry cleared Heron Wharf at 09:15 with the stern ramp up. | 135 B / 3 | 68 B / 2 | 54 B / 2 | 67 B / 2 | 54 B / 2 |
| taskStateReport #268 | failed, Task ID | 116 · The unit reported an open latch after crossing the service threshold. The latch check passed on the preceding cycle. | 135 B / 3 | 57 B / 2 | - | 57 B / 2 | - |
| observation #810 | thermal, vehicle, area, 4 corners, Object ID, thread ID | 32 · Heated wheel hubs on Quarry Loop | 134 B / 3 | 99 B / 2 | 76 B / 2 | 66 B / 2 | - |
| observation #658 | thermal, unknown, area, 4 corners, confidence, thread ID | 34 · Unknown heat source near the flume | 131 B / 3 | 88 B / 2 | 75 B / 2 | 56 B / 2 | - |
| observation #751 | human, person, area, 7 corners, confidence, Object ID, thread ID | 23 · Trail marshal by cone 9 | 131 B / 3 | 73 B / 2 | - | 72 B / 2 | - |
| observation #792 | acoustic, aircraft, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | 74 · The low propeller note rose for about 9 s and then faded to the northeast. | 131 B / 3 | 70 B / 2 | 63 B / 2 | 60 B / 2 | 53 B / 2 |
| observation #1121 | camera, vehicle, area, 4 corners, confidence, thread ID | 34 · Green jeep turning onto Cedar Spur | 131 B / 3 | 94 B / 2 | 80 B / 2 | 59 B / 2 | - |
| observation #826 | human, vessel, area, 8 corners, confidence, thread ID | 28 · Workboat on the east pontoon | 130 B / 3 | 65 B / 2 | 52 B / 2 | 62 B / 2 | - |
| taskStateReport #144 | failed, Task ID | 111 · Bus A went quiet just after enable. Bus B is still readable, but the drive module accepts commands only from A. | 130 B / 3 | 59 B / 2 | - | 59 B / 2 | - |
| observation #1171 | camera, vessel, area, 4 corners, confidence, Object ID | 32 · Two rowing shells along the quay | 129 B / 3 | 90 B / 2 | 77 B / 2 | 56 B / 2 | - |
| observation #524 | thermal, unknown, area, 4 corners, confidence, thread ID | 31 · Warm edge beneath the door seal | 128 B / 3 | 92 B / 2 | 78 B / 2 | 57 B / 2 | - |
| observation #827 | camera, aircraft, area, 4 corners, confidence, thread ID | 33 · Small drone lifting from the roof | 128 B / 3 | 86 B / 2 | 73 B / 2 | 55 B / 2 | - |
| observation #182 | human, person, area, 7 corners, confidence, Object ID | 33 · Volunteer carrying the trail sign | 127 B / 3 | 61 B / 2 | - | 58 B / 2 | - |
| observation #60 | camera, vehicle, area, 4 corners, confidence, thread ID | 29 · Empty flatbed near pump house | 126 B / 3 | 93 B / 2 | 79 B / 2 | 58 B / 2 | - |
| observation #287 | thermal, vehicle, area, 4 corners, confidence, thread ID | 38 · Two engine-shaped returns on the apron | 126 B / 3 | 88 B / 2 | 81 B / 2 | 54 B / 2 | - |
| observation #709 | thermal, unknown, point, circle, altitude | 74 · The warm patch at the pipe outlet extends about 3 m along the gravel edge. | 126 B / 3 | 72 B / 2 | 72 B / 2 | - | - |
| observation #1020 | thermal, unknown, area, 4 corners, confidence | 48 · Small bright patch on the roof of the filter hut | 126 B / 3 | 76 B / 2 | 76 B / 2 | - | - |
| observation #1055 | thermal, vehicle, area, 4 corners, Object ID | 32 · Cooling motor at the charge rack | 125 B / 3 | 85 B / 2 | 71 B / 2 | 54 B / 2 | - |
| observation #347 | thermal, person, area, 4 corners, thread ID | 30 · Heat outline by the sheep grid | 123 B / 3 | 88 B / 2 | 75 B / 2 | 56 B / 2 | - |
| observation #784 | human, aircraft, area, 7 corners, altitude band, confidence, thread ID | 35 · Yellow helicopter beyond the hangar | 122 B / 3 | 59 B / 2 | 52 B / 2 | 56 B / 2 | - |
| task #347 | move-to, failed, Task and Asset IDs | 70 · The machine stopped at a bollard that was missing from the stored map. | 122 B / 3 | 70 B / 2 | - | 70 B / 2 | - |
| observation #233 | human, person, area, 5 corners, confidence, thread ID | 55 · Four people moving from the wash bay to the bus shelter | 120 B / 3 | 56 B / 2 | - | 53 B / 2 | - |
| observation #745 | thermal, person, area, 4 corners, altitude band, confidence | 36 · Three figures beside the clinic door | 120 B / 3 | 77 B / 2 | 77 B / 2 | - | - |
| observation #1074 | thermal, person, area, 4 corners, confidence | 39 · One stationary figure under the shelter | 119 B / 3 | 72 B / 2 | 72 B / 2 | - | - |
| observation #539 | acoustic, vehicle, bearing, circle, altitude, azimuth, elevation, confidence | 71 · The beeper stopped and a low engine tone pulled toward the gravel ramp. | 117 B / 3 | 57 B / 2 | 57 B / 2 | - | - |
| observation #204 | camera, person, area, 4 corners, confidence, thread ID | 26 · Blue helmet under the tarp | 116 B / 3 | 82 B / 2 | 73 B / 2 | - | - |
| observation #857 | radar, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, Object ID, thread ID | 35 · Air track descending past the ridge | 116 B / 3 | 76 B / 2 | - | 69 B / 2 | - |
| observation #927 | rf, rf-emission, range, circle, altitude, range | 82 · A weak carrier appeared on each sweep but was gone by the end of the 40 s capture. | 116 B / 3 | 53 B / 2 | 53 B / 2 | - | - |
| taskStateReport #332 | failed, Task ID | 97 · The pad was clear, but the ascent check found a wind shift and cancelled before leaving the dock. | 116 B / 3 | - | - | - | - |
| taskQueue #8 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #13 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #32 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #47 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #50 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #58 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #103 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #110 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #112 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #114 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #116 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #122 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #123 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #124 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #125 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #132 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #134 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #136 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #142 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #147 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #167 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #172 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #182 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #185 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #186 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #194 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #197 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #216 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #221 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #229 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #236 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #246 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #258 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #284 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| taskQueue #300 | 6 Task IDs and one Asset ID | - | 115 B / 3 | 110 B / 3 | - | 110 B / 3 | - |
| observation #175 | camera, vehicle, area, 4 corners, confidence | 33 · Two cars on the weighbridge apron | 114 B / 3 | 73 B / 2 | 73 B / 2 | - | - |
| observation #1077 | camera, person, area, 4 corners, altitude band, confidence | 32 · Crew member carrying a life ring | 114 B / 3 | 75 B / 2 | 75 B / 2 | - | - |
| observation #254 | thermal, person, area, 4 corners, confidence | 35 · One heat signature on the boardwalk | 113 B / 3 | 71 B / 2 | 71 B / 2 | - | - |
| observation #400 | human, aircraft, area, 7 corners, confidence | 37 · Sailplane descending over the orchard | 113 B / 3 | - | - | - | - |
| observation #128 | camera, vehicle, point, circle | 77 · The silver wagon stopped by Goat Bridge and its driver opened the rear hatch. | 112 B / 3 | 59 B / 2 | 59 B / 2 | - | - |
| observation #551 | camera, person, area, 4 corners, thread ID | 26 · Red coat on the switchback | 112 B / 3 | 77 B / 2 | 70 B / 2 | - | - |
| observation #1068 | camera, person, area, 4 corners, altitude band, Object ID, thread ID | - | 112 B / 3 | 91 B / 2 | 63 B / 2 | 59 B / 2 | - |
| observation #197 | radar, vehicle, bearing-range, circle, altitude, azimuth, range | 72 · Return paused beside the crusher and then continued along the haul road. | 111 B / 3 | - | - | - | - |
| observation #749 | human, vehicle, area, 8 corners, confidence | 26 · Minivan at Willow Junction | 111 B / 3 | - | - | - | - |
| observation #1112 | camera, person, bearing-range, circle, altitude, azimuth, range, thread ID | 59 · Two site staff carrying a folded ladder above the pump shed | 111 B / 3 | 61 B / 2 | 54 B / 2 | 55 B / 2 | - |
| observation #1163 | human, vehicle, area, 8 corners, altitude band | 25 · Red UTV by the stock gate | 111 B / 3 | - | - | - | - |
| observation #1174 | human, person, area, 7 corners, confidence | 37 · Someone waiting by the entry intercom | 111 B / 3 | - | - | - | - |
| observation #614 | camera, unknown, area, 4 corners, confidence, Object ID, thread ID | - | 110 B / 3 | 90 B / 2 | 62 B / 2 | 58 B / 2 | - |
| observation #798 | human, vehicle, area, 6 corners, confidence, thread ID | 36 · Utility truck with a lift at pole 16 | 110 B / 3 | 55 B / 2 | - | 52 B / 2 | - |
| observation #897 | thermal, vehicle, point, circle | 80 · A heated vehicle body moved past the tree gap and paused beside the cattle grid. | 110 B / 3 | 56 B / 2 | 56 B / 2 | - | - |
| observation #1177 | camera, person, bearing, circle, altitude, azimuth, elevation, confidence, Object ID, thread ID | 28 · One cyclist in the underpass | 110 B / 3 | 78 B / 2 | - | 67 B / 2 | - |
| observation #511 | human, vessel, area, 7 corners, altitude band | 32 · Punt grounded on the sand tongue | 109 B / 3 | - | - | - | - |
| observation #677 | lidar, unknown, point, ellipse, altitude, confidence, Object ID | 34 · Return peaks under the steel stair | 109 B / 3 | 75 B / 2 | 62 B / 2 | - | - |
| observation #535 | thermal, vehicle, area, 4 corners, confidence | 28 · Vehicle heat near Cedar Shed | 108 B / 3 | 78 B / 2 | 78 B / 2 | - | - |
| observation #837 | human, vehicle, area, 7 corners, confidence, thread ID | 27 · Visitor car below the steps | 108 B / 3 | 52 B / 2 | - | 52 B / 2 | - |
| observation #322 | human, vehicle, area, 3 corners, thread ID | 61 · Road crew moved the grader from the yard onto Birch Approach. | 107 B / 3 | 52 B / 2 | - | 52 B / 2 | - |
| observation #536 | camera, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | 49 · Helicopter made a broad turn over Pine Reservoir. | 106 B / 3 | 63 B / 2 | 56 B / 2 | 57 B / 2 | - |
| observation #580 | thermal, person, point, circle, altitude, confidence, thread ID | 45 · Two spaced heat sources on the service stairs | 106 B / 3 | 68 B / 2 | 54 B / 2 | - | - |
| observation #733 | human, person, area, 4 corners, confidence, thread ID | 41 · Two maintenance workers past the bollards | 106 B / 3 | 54 B / 2 | - | 54 B / 2 | - |
| observation #500 | camera, aircraft, area, 4 corners, confidence, Object ID, thread ID | - | 105 B / 3 | 87 B / 2 | 65 B / 2 | 52 B / 2 | - |
| observation #626 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, Object ID | 45 · Beacon response came in on the second antenna | 105 B / 3 | 61 B / 2 | - | 54 B / 2 | - |
| observation #1224 | thermal, vessel, area, 4 corners, confidence, Object ID, thread ID | - | 105 B / 3 | 88 B / 2 | 65 B / 2 | 52 B / 2 | - |
| observation #240 | lidar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | 41 · Three hard faces along the retaining edge | 104 B / 3 | 60 B / 2 | 52 B / 2 | - | - |
| observation #717 | human, person, area, 8 corners | 29 · Two people on the river steps | 104 B / 3 | - | - | - | - |
| observation #989 | thermal, vehicle, area, 4 corners | 28 · Hot axle on a parked trailer | 104 B / 3 | 68 B / 2 | 68 B / 2 | - | - |
| observation #719 | human, vehicle, area, 8 corners | 28 · Two trailers at Dogwood Barn | 103 B / 3 | - | - | - | - |
| observation #843 | thermal, unknown, point, circle, confidence, Object ID, thread ID | 32 · Three heat spots under the eaves | 103 B / 3 | 77 B / 2 | - | 61 B / 2 | - |
| observation #912 | human, person, area, 7 corners, confidence | 27 · First aid crew by the kiosk | 103 B / 3 | - | - | - | - |
| observation #1130 | camera, vehicle, bearing-range, circle, altitude, azimuth, range, thread ID | 37 · County pickup entered via Quarry Bend | 103 B / 3 | 69 B / 2 | 56 B / 2 | 57 B / 2 | - |
| observation #1137 | camera, unknown, area, 4 corners, confidence, Object ID, thread ID | - | 103 B / 3 | 80 B / 2 | 58 B / 2 | 52 B / 2 | - |
| observation #320 | human, vehicle, area, 7 corners, confidence, Object ID, thread ID | - | 102 B / 2 | 64 B / 2 | - | 61 B / 2 | - |
| observation #443 | radar, vessel, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | 43 · Moving surface return between buoys 4 and 5 | 102 B / 2 | 61 B / 2 | - | 55 B / 2 | - |
| taskStateReport #95 | failed, Task ID | 83 · The down camera lost the pad stripe twice and the descent ended at the hold height. | 102 B / 2 | - | - | - | - |
| observation #517 | thermal, unknown, area, 4 corners | 25 · Hot patch under gum trees | 101 B / 2 | 70 B / 2 | 70 B / 2 | - | - |
| observation #902 | human, vehicle, area, 6 corners, altitude band | 35 · Delivery lorry at the side entrance | 101 B / 2 | - | - | - | - |
| observation #548 | lidar, person, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | 35 · Person-sized profile below the ramp | 100 B / 2 | 64 B / 2 | - | 55 B / 2 | - |
| observation #713 | thermal, vessel, area, 4 corners, altitude band, confidence, thread ID | - | 100 B / 2 | 80 B / 2 | 66 B / 2 | - | - |
| observation #831 | human, vessel, area, 5 corners, altitude band, thread ID | 24 · Launch by the chain boom | 100 B / 2 | 55 B / 2 | - | 53 B / 2 | - |
| observation #508 | camera, person, point, ellipse, Object ID, thread ID | 33 · Runner in green at the footbridge | 99 B / 2 | 71 B / 2 | - | 57 B / 2 | - |
| observation #1080 | camera, aircraft, bearing, circle, altitude, azimuth, elevation, confidence, Object ID, thread ID | 25 · Quadcopter above the shed | 99 B / 2 | 69 B / 2 | - | 58 B / 2 | - |
| observation #1220 | radar, vessel, bearing-range, circle, altitude, azimuth, range, thread ID | 45 · Small craft return closing on the public ramp | 99 B / 2 | 57 B / 2 | - | 55 B / 2 | - |
| taskQueue #2 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #7 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #14 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #22 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #23 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #24 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #48 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #51 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #52 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #63 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #66 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #91 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #96 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #127 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #129 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #131 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #140 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #154 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #163 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #179 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #189 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #205 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #212 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #226 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #228 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #237 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #239 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #241 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #245 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #254 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #263 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #270 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #274 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #286 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskQueue #293 | 5 Task IDs and one Asset ID | - | 99 B / 2 | 94 B / 2 | - | 94 B / 2 | - |
| taskStateReport #105 | failed, Task ID | 80 · The flight controller refused return because home was set before GNSS had a fix. | 99 B / 2 | - | - | - | - |
| observation #424 | lidar, unknown, point, circle, altitude | 52 · Rounded cluster sits partway into the turning apron. | 98 B / 2 | 56 B / 2 | 56 B / 2 | - | - |
| observation #716 | camera, vehicle, area, 4 corners, altitude band, confidence, Object ID | - | 98 B / 2 | 79 B / 2 | 66 B / 2 | - | - |
| observation #1081 | rf, rf-emission, range, circle, altitude, range, confidence | 56 · Several narrow peaks appeared just above the filter edge | 98 B / 2 | - | - | - | - |
| observation #8 | camera, vessel, bearing, circle, altitude, azimuth, elevation, Object ID | 32 · Yellow dinghy north of the reeds | 97 B / 2 | 65 B / 2 | - | 53 B / 2 | - |
| observation #550 | camera, vehicle, area, 4 corners, altitude band, confidence, Object ID | - | 97 B / 2 | 78 B / 2 | 65 B / 2 | - | - |
| observation #865 | acoustic, vehicle, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | 35 · Reverse beeps near the loading bays | 97 B / 2 | 60 B / 2 | - | 53 B / 2 | - |
| task #268 | move-to, failed, Task and Asset IDs | 43 · Map inlet crosses the wheel clearance limit | 97 B / 2 | 67 B / 2 | - | 67 B / 2 | - |
| observation #648 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, thread ID | 37 · Steady pilot tone across three sweeps | 96 B / 2 | 60 B / 2 | - | 54 B / 2 | - |
| observation #914 | camera, person, area, 4 corners, altitude band, Object ID | - | 96 B / 2 | 75 B / 2 | 62 B / 2 | - | - |
| observation #948 | camera, vessel, area, 4 corners, confidence, thread ID | - | 96 B / 2 | 80 B / 2 | 66 B / 2 | - | - |
| observation #1010 | thermal, aircraft, area, 4 corners, confidence, thread ID | - | 96 B / 2 | 75 B / 2 | 62 B / 2 | - | - |
| taskStateReport #328 | failed, Task ID | 77 · Odometry stopped updating after the connector at the rear axle was disturbed. | 96 B / 2 | - | - | - | - |
| observation #311 | thermal, unknown, area, 4 corners, confidence, thread ID | - | 95 B / 2 | 75 B / 2 | 62 B / 2 | - | - |
| observation #316 | thermal, person, point, circle, altitude, confidence | 47 · Thermal outline stopped at the Picnic Loop fork | 95 B / 2 | 58 B / 2 | 58 B / 2 | - | - |
| observation #612 | thermal, unknown, point, circle, confidence, Object ID, thread ID | 31 · Heat streak at ditch crossing 4 | 95 B / 2 | 71 B / 2 | - | 56 B / 2 | - |
| observation #688 | rf, rf-emission, range, circle, altitude, range, confidence | 60 · Tone returned after about 30 s with a slightly higher offset | 95 B / 2 | - | - | - | - |
| observation #899 | camera, aircraft, area, 4 corners, confidence, thread ID | - | 95 B / 2 | 76 B / 2 | 62 B / 2 | - | - |
| observation #932 | lidar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | 38 · Two wide vehicle profiles in the layby | 95 B / 2 | 58 B / 2 | - | 52 B / 2 | - |
| observation #953 | thermal, vehicle, area, 4 corners, confidence, thread ID | - | 95 B / 2 | 77 B / 2 | 64 B / 2 | - | - |
| observation #1094 | thermal, vehicle, area, 4 corners, altitude band, Object ID | - | 95 B / 2 | 75 B / 2 | 62 B / 2 | - | - |
| task #95 | move-to, failed, Task and Asset IDs | 40 · Selected route passes through loose sand | 95 B / 2 | 65 B / 2 | - | 65 B / 2 | - |
| observation #5 | thermal, vessel, area, 4 corners, confidence, thread ID | - | 94 B / 2 | 75 B / 2 | 61 B / 2 | - | - |
| observation #408 | radar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 45 · Ground speed fell below 5 km/h near beacon A6 | 94 B / 2 | 54 B / 2 | 54 B / 2 | - | - |
| observation #458 | radar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | 30 · Intermittent return at sweep 3 | 94 B / 2 | 59 B / 2 | - | - | - |
| observation #485 | thermal, vehicle, area, 4 corners, confidence, Object ID | - | 94 B / 2 | 75 B / 2 | 62 B / 2 | - | - |
| observation #952 | thermal, unknown, area, 4 corners, confidence, thread ID | - | 94 B / 2 | 73 B / 2 | 59 B / 2 | - | - |
| observation #1059 | human, unknown, area, 4 corners, thread ID | 39 · Hail bank at the foot of the east steps | 94 B / 2 | - | - | - | - |
| observation #1090 | human, vessel, area, 7 corners, altitude band, confidence, thread ID | - | 94 B / 2 | - | - | - | - |
| task #133 | move-to, failed, Task and Asset IDs | 40 · Destination inside survey exclusion area | 94 B / 2 | 64 B / 2 | - | 64 B / 2 | - |
| task #219 | move-to, failed, Task and Asset IDs | 42 · Rover anchored on loose gravel near post 6 | 94 B / 2 | 67 B / 2 | - | 67 B / 2 | - |
| task #247 | move-to, failed, Task and Asset IDs | 40 · Safety scan sees traffic at the crossing | 94 B / 2 | 65 B / 2 | - | 65 B / 2 | - |
| observation #63 | radar, vessel, point, circle, altitude, confidence, thread ID | 36 · Steady contact moving up the estuary | 93 B / 2 | 61 B / 2 | 53 B / 2 | - | - |
| observation #129 | thermal, aircraft, area, 4 corners, altitude band, confidence, thread ID | - | 93 B / 2 | 75 B / 2 | 67 B / 2 | - | - |
| observation #276 | human, unknown, area, 8 corners, confidence, thread ID | - | 93 B / 2 | - | - | - | - |
| observation #291 | camera, aircraft, area, 4 corners, confidence, Object ID | - | 93 B / 2 | 73 B / 2 | 59 B / 2 | - | - |
| observation #299 | camera, person, point, ellipse, Object ID | 31 · One rider pushing a bike uphill | 93 B / 2 | 67 B / 2 | 54 B / 2 | - | - |
| observation #529 | camera, vehicle, area, 4 corners, altitude band, confidence, thread ID | - | 93 B / 2 | 76 B / 2 | 69 B / 2 | - | - |
| observation #933 | thermal, vehicle, area, 4 corners, confidence, thread ID | - | 93 B / 2 | 72 B / 2 | 59 B / 2 | - | - |
| observation #955 | radar, vehicle, point, circle, altitude, confidence | 37 · Vehicle-sized return east of the berm | 93 B / 2 | 61 B / 2 | 61 B / 2 | - | - |
| observation #1009 | camera, vessel, bearing, circle, altitude, azimuth, elevation, thread ID | 33 · Work barge near the intake screen | 93 B / 2 | 57 B / 2 | - | - | - |
| task #103 | move-to, failed, Task and Asset IDs | 38 · Planner found no approach to the point | 93 B / 2 | 61 B / 2 | - | 61 B / 2 | - |
| task #257 | move-to, failed, Task and Asset IDs | 41 · Travel limit reached at the nursery fence | 93 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| task #301 | move-to, failed, Task and Asset IDs | 41 · Waypoints resolve to different map levels | 93 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| observation #89 | lidar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | 39 · Branch-like return over the access ramp | 92 B / 2 | 52 B / 2 | - | - | - |
| observation #230 | camera, person, area, 4 corners, thread ID | - | 92 B / 2 | 73 B / 2 | 59 B / 2 | - | - |
| observation #270 | camera, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | 28 · Loose tarp by the bale stack | 92 B / 2 | 59 B / 2 | - | 54 B / 2 | - |
| observation #292 | camera, person, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | 33 · Survey worker setting up a tripod | 92 B / 2 | 59 B / 2 | - | 54 B / 2 | - |
| observation #325 | camera, unknown, area, 4 corners, thread ID | - | 92 B / 2 | 71 B / 2 | 57 B / 2 | - | - |
| observation #499 | thermal, person, area, 4 corners, thread ID | - | 92 B / 2 | 72 B / 2 | 59 B / 2 | - | - |
| observation #577 | lidar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 33 · Sudden step in the lower scan row | 92 B / 2 | 53 B / 2 | 53 B / 2 | - | - |
| observation #710 | radar, vessel, point, ellipse, confidence | 55 · Track speed dropped at the bend in the navigation lane. | 92 B / 2 | - | - | - | - |
| observation #921 | human, person, area, 8 corners, confidence, thread ID | - | 92 B / 2 | - | - | - | - |
| observation #926 | human, vehicle, area, 7 corners, confidence, Object ID | - | 92 B / 2 | - | - | - | - |
| task #81 | move-to, failed, Task and Asset IDs | 38 · Compacted snow blocked the access lane | 92 B / 2 | 64 B / 2 | - | 64 B / 2 | - |
| task #266 | move-to, failed, Task and Asset IDs | 37 · Approach grade changed after the rain | 92 B / 2 | 62 B / 2 | - | 62 B / 2 | - |
| observation #26 | human, vehicle, area, 8 corners, thread ID | - | 91 B / 2 | - | - | - | - |
| observation #100 | lidar, unknown, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | 27 · Extra ridge below marker 21 | 91 B / 2 | 62 B / 2 | - | 52 B / 2 | - |
| observation #297 | radar, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | 25 · Slow return above tower W | 91 B / 2 | 59 B / 2 | - | 52 B / 2 | - |
| observation #558 | camera, person, point, circle, altitude, confidence, thread ID | 32 · Three anglers on the stone steps | 91 B / 2 | 61 B / 2 | - | - | - |
| observation #596 | acoustic, unknown, bearing, circle, altitude, azimuth, elevation, thread ID | 32 · Repeating tick by the valve shed | 91 B / 2 | 57 B / 2 | - | - | - |
| observation #630 | thermal, person, area, 4 corners, Object ID | - | 91 B / 2 | 71 B / 2 | 57 B / 2 | - | - |
| observation #668 | lidar, unknown, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | 33 · Raised feature by the flood gauge | 91 B / 2 | 57 B / 2 | - | - | - |
| observation #687 | thermal, person, point, circle, altitude, thread ID | 36 · Warm figure against the culvert wall | 91 B / 2 | 61 B / 2 | 53 B / 2 | - | - |
| observation #977 | human, unknown, area, 4 corners, altitude band, thread ID | 32 · Wire basket beside the turnstile | 91 B / 2 | - | - | - | - |
| observation #982 | human, person, area, 7 corners, confidence, Object ID | - | 91 B / 2 | - | - | - | - |
| observation #995 | human, vessel, area, 8 corners, confidence, thread ID | - | 91 B / 2 | - | - | - | - |
| task #16 | move-to, failed, Task and Asset IDs | 36 · Stored path ends before the new ramp | 91 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| task #192 | move-to, failed, Task and Asset IDs | 39 · Moving gate crossed the travel corridor | 91 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| task #254 | move-to, failed, Task and Asset IDs | 37 · Map tile missing near the final point | 91 B / 2 | 62 B / 2 | - | 62 B / 2 | - |
| task #285 | move-to, failed, Task and Asset IDs | 37 · Unmapped trench at the route crossing | 91 B / 2 | 65 B / 2 | - | 65 B / 2 | - |
| observation #357 | human, vessel, area, 8 corners, thread ID | - | 90 B / 2 | - | - | - | - |
| observation #498 | camera, vessel, point, ellipse, altitude, confidence | 29 · Paddleboard by the swim float | 90 B / 2 | 63 B / 2 | 63 B / 2 | - | - |
| observation #775 | lidar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | 22 · Van profile near bay 1 | 90 B / 2 | 60 B / 2 | - | 52 B / 2 | - |
| observation #974 | human, aircraft, point, circle, altitude, Object ID, thread ID | 26 · Balloon above Stone Common | 90 B / 2 | 66 B / 2 | - | 62 B / 2 | - |
| observation #1113 | radar, vehicle, point, ellipse, confidence, thread ID | 25 · Two tracks across apron D | 90 B / 2 | 67 B / 2 | 60 B / 2 | - | - |
| observation #1181 | camera, aircraft, point, ellipse, Object ID | 29 · Ag plane beyond the tree farm | 90 B / 2 | 66 B / 2 | 52 B / 2 | - | - |
| observation #1243 | radar, aircraft, point, circle, confidence, Object ID, thread ID | 33 · Air contact level over the valley | 90 B / 2 | 60 B / 2 | - | 52 B / 2 | - |
| observation #69 | acoustic, aircraft, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | 26 · Prop tone above the intake | 89 B / 2 | 57 B / 2 | - | - | - |
| observation #93 | radar, vessel, point, circle, confidence, thread ID | 34 · One vessel track past ferry marker | 89 B / 2 | 64 B / 2 | - | - | - |
| observation #180 | thermal, vessel, area, 4 corners, confidence, thread ID | - | 89 B / 2 | 70 B / 2 | 62 B / 2 | - | - |
| observation #205 | radar, unknown, point, ellipse, confidence, thread ID | 31 · Glancing contact at outer range | 89 B / 2 | 61 B / 2 | 52 B / 2 | - | - |
| observation #212 | camera, unknown, area, 4 corners, confidence, thread ID | - | 89 B / 2 | 69 B / 2 | 60 B / 2 | - | - |
| observation #219 | thermal, aircraft, area, 4 corners, confidence, thread ID | - | 89 B / 2 | 71 B / 2 | 63 B / 2 | - | - |
| observation #371 | lidar, person, point, ellipse, confidence | 39 · One narrow moving cluster in the tunnel | 89 B / 2 | 58 B / 2 | 58 B / 2 | - | - |
| observation #414 | thermal, person, area, 4 corners, confidence, thread ID | - | 89 B / 2 | 67 B / 2 | 60 B / 2 | - | - |
| observation #429 | thermal, aircraft, area, 4 corners, confidence, thread ID | - | 89 B / 2 | 68 B / 2 | 61 B / 2 | - | - |
| observation #431 | thermal, aircraft, area, 4 corners, confidence, thread ID | - | 89 B / 2 | 69 B / 2 | 61 B / 2 | - | - |
| observation #444 | thermal, person, point, circle, thread ID | 44 · Body heat moving along the upper timber walk | 89 B / 2 | 56 B / 2 | - | - | - |
| observation #477 | lidar, person, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 36 · Torso-height cluster beside the wall | 89 B / 2 | - | - | - | - |
| observation #620 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, confidence, Object ID | 30 · Repeated packets on channel 18 | 89 B / 2 | 56 B / 2 | - | - | - |
| observation #669 | rf, rf-emission, range, circle, altitude, range, Object ID | 34 · Active tag replies after each poll | 89 B / 2 | 56 B / 2 | - | - | - |
| observation #681 | camera, person, bearing-range, circle, altitude, azimuth, range | 40 · One person checking the south spill gate | 89 B / 2 | - | - | - | - |
| observation #979 | thermal, aircraft, area, 4 corners, confidence, thread ID | - | 89 B / 2 | 68 B / 2 | 61 B / 2 | - | - |
| observation #1069 | acoustic, unknown, bearing, circle, altitude, azimuth, confidence, Object ID | 30 · Metal scrape toward Spillway 2 | 89 B / 2 | 61 B / 2 | - | - | - |
| task #138 | move-to, failed, Task and Asset IDs | 37 · Position fix unavailable below span 2 | 89 B / 2 | 64 B / 2 | - | 64 B / 2 | - |
| task #168 | move-to, failed, Task and Asset IDs | 35 · No map edge joins the final segment | 89 B / 2 | 65 B / 2 | - | 65 B / 2 | - |
| task #199 | move-to, failed, Task and Asset IDs | 34 · Wheel slip limit hit on the gravel | 89 B / 2 | 64 B / 2 | - | 64 B / 2 | - |
| observation #32 | rf, rf-emission, range, circle, altitude, range | 55 · Signal dropped out when the sweep turned past North Cut | 88 B / 2 | - | - | - | - |
| observation #218 | camera, person, bearing, circle, altitude, azimuth, confidence, thread ID | 34 · Person waving from the picnic deck | 88 B / 2 | 55 B / 2 | - | - | - |
| observation #268 | camera, person, area, 4 corners, confidence, thread ID | - | 88 B / 2 | 69 B / 2 | 61 B / 2 | - | - |
| observation #460 | thermal, vessel, area, 4 corners, confidence, thread ID | - | 88 B / 2 | 68 B / 2 | 61 B / 2 | - | - |
| observation #466 | thermal, unknown, point, ellipse, confidence | 33 · Warm area widening beside stack B | 88 B / 2 | 60 B / 2 | 60 B / 2 | - | - |
| task #29 | move-to, failed, Task and Asset IDs | 34 · No turnaround at the end of Spur D | 88 B / 2 | 62 B / 2 | - | 62 B / 2 | - |
| task #101 | move-to, failed, Task and Asset IDs | 34 · Lane C occupied by a parked loader | 88 B / 2 | 65 B / 2 | - | 65 B / 2 | - |
| task #152 | move-to, failed, Task and Asset IDs | 34 · Arrival tolerance expired at 3.4 m | 88 B / 2 | 64 B / 2 | - | 64 B / 2 | - |
| task #346 | move-to, failed, Task and Asset IDs | 36 · Could not clear the west cattle grid | 88 B / 2 | 62 B / 2 | - | 62 B / 2 | - |
| observation #190 | human, unknown, area, 5 corners, confidence | 28 · Shallow water over the track | 87 B / 2 | - | - | - | - |
| observation #305 | camera, vehicle, area, 4 corners, confidence, thread ID | - | 87 B / 2 | 68 B / 2 | 61 B / 2 | - | - |
| observation #590 | lidar, unknown, point, circle, confidence, thread ID | 35 · Object extends across half the path | 87 B / 2 | 59 B / 2 | - | - | - |
| observation #734 | lidar, aircraft, point, ellipse, confidence, Object ID, thread ID | - | 87 B / 2 | 77 B / 2 | - | - | - |
| observation #823 | thermal, person, area, 4 corners, confidence, thread ID | - | 87 B / 2 | 68 B / 2 | 61 B / 2 | - | - |
| task #275 | move-to, failed, Task and Asset IDs | 33 · Crossfall over limit at the drain | 87 B / 2 | 61 B / 2 | - | 61 B / 2 | - |
| task #279 | move-to, failed, Task and Asset IDs | 33 · Target point behind a locked door | 87 B / 2 | 61 B / 2 | - | 61 B / 2 | - |
| task #310 | move-to, failed, Task and Asset IDs | 35 · Turn radius exceeds available width | 87 B / 2 | 62 B / 2 | - | 62 B / 2 | - |
| observation #16 | human, vehicle, area, 7 corners, confidence, thread ID | - | 86 B / 2 | - | - | - | - |
| observation #365 | camera, vehicle, bearing, circle, altitude, azimuth, confidence, Object ID | 27 · Utility truck at marker W14 | 86 B / 2 | 61 B / 2 | - | - | - |
| observation #546 | camera, vehicle, point, ellipse, confidence | 32 · Black minibus at the visitor lot | 86 B / 2 | 57 B / 2 | 57 B / 2 | - | - |
| observation #645 | radar, aircraft, point, circle, altitude, thread ID | 36 · Light aircraft-sized return on final | 86 B / 2 | 57 B / 2 | - | - | - |
| observation #672 | lidar, vehicle, bearing-range, circle, altitude, azimuth, range, confidence | 38 · Low car outline behind the cable spool | 86 B / 2 | - | - | - | - |
| observation #715 | camera, vessel, bearing, circle, altitude, azimuth, confidence, Object ID | 34 · Long canoe at the mill race outlet | 86 B / 2 | 54 B / 2 | - | 52 B / 2 | - |
| observation #766 | thermal, unknown, point, ellipse, confidence | 31 · Cool gap through the warm layer | 86 B / 2 | 58 B / 2 | 58 B / 2 | - | - |
| observation #1157 | camera, unknown, point, circle, confidence, thread ID | 31 · Debris moving past River Stairs | 86 B / 2 | 61 B / 2 | - | - | - |
| observation #1209 | human, unknown, point, ellipse, Object ID, thread ID | 28 · Oil sheen at the dock ladder | 86 B / 2 | 63 B / 2 | - | 56 B / 2 | - |
| task #27 | move-to, failed, Task and Asset IDs | 32 · Slot between rails is too narrow | 86 B / 2 | 62 B / 2 | - | 62 B / 2 | - |
| task #229 | move-to, failed, Task and Asset IDs | 32 · Low branch blocks the upper bend | 86 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| observation #58 | acoustic, unknown, bearing, circle, altitude, azimuth, elevation, thread ID | 31 · Two sharp taps across the gully | 85 B / 2 | 53 B / 2 | - | - | - |
| observation #73 | human, vessel, area, 8 corners, confidence | - | 85 B / 2 | - | - | - | - |
| observation #372 | rf, rf-emission, range, circle, altitude, range, confidence, thread ID | 39 · Pilot shifted by 2.1 kHz between checks | 85 B / 2 | 53 B / 2 | - | - | - |
| observation #790 | camera, vessel, bearing, circle, altitude, azimuth, confidence | 44 · Rescue inflatable moving along the breakwall | 85 B / 2 | - | - | - | - |
| observation #878 | camera, person, point, circle, thread ID | 34 · Staff member beside the rain gauge | 85 B / 2 | 58 B / 2 | - | - | - |
| observation #1073 | lidar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | 32 · Low cluster on the orchard track | 85 B / 2 | - | - | - | - |
| task #17 | move-to, failed, Task and Asset IDs | 30 · Waypoint crosses the mud patch | 85 B / 2 | 64 B / 2 | - | 64 B / 2 | - |
| task #167 | move-to, failed, Task and Asset IDs | 34 · Rear encoder cannot find its index | 85 B / 2 | 58 B / 2 | - | 58 B / 2 | - |
| observation #97 | thermal, unknown, point, ellipse, confidence | 36 · Hot strip at the edge of the ballast | 84 B / 2 | - | - | - | - |
| observation #118 | thermal, vehicle, area, 4 corners, thread ID | - | 84 B / 2 | 64 B / 2 | 56 B / 2 | - | - |
| observation #134 | human, unknown, area, 3 corners, confidence, thread ID | 31 · Fence panel down at the nursery | 84 B / 2 | - | - | - | - |
| observation #139 | camera, vehicle, point, ellipse, altitude | 27 · White SUV through barrier 2 | 84 B / 2 | 59 B / 2 | 59 B / 2 | - | - |
| observation #169 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, confidence, Object ID | 25 · Beacon packet at -104 dBm | 84 B / 2 | 60 B / 2 | - | 55 B / 2 | - |
| observation #271 | camera, vehicle, area, 4 corners, altitude band, confidence | - | 84 B / 2 | 63 B / 2 | 63 B / 2 | - | - |
| observation #472 | camera, vehicle, bearing, circle, altitude, azimuth, elevation, thread ID | 32 · Dust plume behind a side-by-side | 84 B / 2 | 52 B / 2 | - | - | - |
| observation #684 | human, aircraft, point, circle, altitude | 33 · Small plane up from Grass Strip 1 | 84 B / 2 | 58 B / 2 | 58 B / 2 | - | - |
| observation #694 | camera, vehicle, area, 4 corners, altitude band, confidence | - | 84 B / 2 | 63 B / 2 | 63 B / 2 | - | - |
| observation #725 | lidar, unknown, point, ellipse | 38 · Broken outline at the edge of the path | 84 B / 2 | 54 B / 2 | 54 B / 2 | - | - |
| observation #781 | thermal, vessel, area, 4 corners, thread ID | - | 84 B / 2 | 64 B / 2 | 57 B / 2 | - | - |
| observation #807 | rf, rf-emission, bearing, circle, altitude, azimuth | 50 · Interference occupied the top of CH 6 for one scan | 84 B / 2 | - | - | - | - |
| observation #998 | thermal, vehicle, area, 4 corners, thread ID | - | 84 B / 2 | 63 B / 2 | 56 B / 2 | - | - |
| observation #1035 | camera, vessel, point, circle, altitude, confidence, Object ID | 23 · Ferry at the south slip | 84 B / 2 | 61 B / 2 | - | - | - |
| task #349 | move-to, failed, Task and Asset IDs | 30 · Too steep between pegs 5 and 6 | 84 B / 2 | 64 B / 2 | - | 64 B / 2 | - |
| observation #131 | thermal, vehicle, point, circle, altitude, confidence, thread ID | 20 · Warm engine at bay 7 | 83 B / 2 | 63 B / 2 | 54 B / 2 | - | - |
| observation #173 | camera, person, bearing, circle, altitude, azimuth, elevation, thread ID | 28 · Two kids near the canoe rack | 83 B / 2 | 52 B / 2 | - | - | - |
| observation #493 | camera, vehicle, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | 28 · Blue hatchback at Birch Gate | 83 B / 2 | 55 B / 2 | - | - | - |
| observation #655 | lidar, vehicle, point, circle, altitude, confidence, thread ID | 24 · Tall box shape in lane B | 83 B / 2 | 61 B / 2 | 54 B / 2 | - | - |
| observation #673 | radar, aircraft, bearing-range, circle, altitude, azimuth, elevation, range | 34 · Unknown airframe with steady climb | 83 B / 2 | - | - | - | - |
| observation #738 | radar, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 31 · One high track east of Box Hill | 83 B / 2 | - | - | - | - |
| observation #777 | camera, unknown, point, circle, confidence, thread ID | 28 · Something snagged on buoy W2 | 83 B / 2 | 65 B / 2 | - | - | - |
| observation #1065 | camera, vessel, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | 20 · Rowboat under span 4 | 83 B / 2 | 58 B / 2 | - | - | - |
| observation #1152 | thermal, person, point, circle, confidence, thread ID | 37 · Warm silhouette under the stair tower | 83 B / 2 | 56 B / 2 | - | - | - |
| observation #1237 | camera, vehicle, area, 4 corners, altitude band, confidence | - | 83 B / 2 | 63 B / 2 | 63 B / 2 | - | - |
| task #269 | move-to, failed, Task and Asset IDs | 29 · Route planner ran out of time | 83 B / 2 | 62 B / 2 | - | 62 B / 2 | - |
| taskQueue #4 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #9 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #21 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #25 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #26 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #42 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #53 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #60 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #65 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #68 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #71 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #72 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #74 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #86 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #87 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #90 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #102 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #117 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #128 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #138 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #143 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #144 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #149 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #158 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #184 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #188 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #193 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #206 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #214 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #220 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #230 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #250 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #265 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #271 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #277 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #280 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| taskQueue #291 | 4 Task IDs and one Asset ID | - | 83 B / 2 | 79 B / 2 | - | 79 B / 2 | - |
| observation #109 | human, person, area, 6 corners, confidence, thread ID | - | 82 B / 2 | - | - | - | - |
| observation #125 | rf, rf-emission, range, circle, altitude, range, confidence, thread ID | 30 · Intermittent tone near 150 MHz | 82 B / 2 | 55 B / 2 | - | 53 B / 2 | - |
| observation #217 | thermal, unknown, point, circle, confidence, Object ID | 27 · Three hotspots inside bay H | 82 B / 2 | 62 B / 2 | - | - | - |
| observation #364 | radar, vessel, bearing-range, circle, altitude, azimuth, range, confidence | 39 · Track drifting across the berthing lane | 82 B / 2 | - | - | - | - |
| observation #695 | acoustic, unknown, bearing, circle, altitude, azimuth, confidence, thread ID | 37 · Low rush started after the gate motor | 82 B / 2 | - | - | - | - |
| observation #838 | camera, person, point, circle, altitude, confidence | 26 · Two people unloading cones | 82 B / 2 | 57 B / 2 | 57 B / 2 | - | - |
| observation #1122 | human, vessel, area, 8 corners | - | 82 B / 2 | - | - | - | - |
| observation #1192 | camera, person, bearing-range, circle, altitude, azimuth, elevation, range | 28 · Person at the battery locker | 82 B / 2 | - | - | - | - |
| task #137 | move-to, failed, Task and Asset IDs | 30 · Front wheels sunk at Silt Bend | 82 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| task #177 | move-to, failed, Task and Asset IDs | 28 · No heartbeat on controller C | 82 B / 2 | 61 B / 2 | - | 61 B / 2 | - |
| observation #706 | thermal, person, point, circle, thread ID | 30 · Body-sized return at Lookout 5 | 81 B / 2 | 60 B / 2 | - | - | - |
| observation #746 | acoustic, unknown, bearing, circle, altitude, azimuth, confidence, thread ID | 30 · Short rumble by the stone arch | 81 B / 2 | - | - | - | - |
| observation #882 | radar, vessel, point, ellipse, confidence, thread ID | 30 · Wide radar echo off Slate Bank | 81 B / 2 | 58 B / 2 | - | - | - |
| observation #886 | camera, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 32 · Red tractor in the upper paddock | 81 B / 2 | - | - | - | - |
| observation #965 | camera, vehicle, point, ellipse, altitude, confidence | 20 · UTV beside culvert 8 | 81 B / 2 | 62 B / 2 | 62 B / 2 | - | - |
| observation #1145 | camera, aircraft, point, circle, altitude, confidence, Object ID, thread ID | - | 81 B / 2 | 71 B / 2 | - | - | - |
| observation #1146 | human, vehicle, area, 3 corners, thread ID | 34 · Forklift on the yard's paved strip | 81 B / 2 | - | - | - | - |
| Person marks an area on the map | human, vehicle, area, 4 corners | 33 · two parked trucks behind the barn | 80 B / 2 | - | - | - | - |
| observation #46 | thermal, person, point, circle, confidence | 46 · Warm figure approached the closed nursery gate | 80 B / 2 | - | - | - | - |
| observation #83 | camera, person, point, ellipse, thread ID | 31 · Three students at the trail map | 80 B / 2 | - | - | - | - |
| observation #146 | rf, rf-emission, bearing, circle, altitude, azimuth, confidence, thread ID | 28 · Telemetry pulses above noise | 80 B / 2 | 52 B / 2 | - | - | - |
| observation #170 | thermal, aircraft, area, 4 corners, confidence | - | 80 B / 2 | 60 B / 2 | 60 B / 2 | - | - |
| observation #266 | camera, vehicle, area, 4 corners, confidence | - | 80 B / 2 | 58 B / 2 | 58 B / 2 | - | - |
| observation #345 | camera, unknown, area, 4 corners, confidence | - | 80 B / 2 | 61 B / 2 | 61 B / 2 | - | - |
| observation #405 | camera, vehicle, area, 4 corners, confidence | - | 80 B / 2 | 59 B / 2 | 59 B / 2 | - | - |
| observation #565 | camera, aircraft, area, 4 corners, confidence | - | 80 B / 2 | 59 B / 2 | 59 B / 2 | - | - |
| observation #629 | radar, aircraft, point, circle, altitude, confidence, Object ID, thread ID | - | 80 B / 2 | 70 B / 2 | - | - | - |
| observation #748 | camera, aircraft, area, 4 corners, confidence | - | 80 B / 2 | 57 B / 2 | 57 B / 2 | - | - |
| observation #754 | acoustic, unknown, bearing, circle, altitude, azimuth, elevation, thread ID | 33 · Five evenly spaced bangs upstream | 80 B / 2 | - | - | - | - |
| observation #894 | lidar, person, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 27 · Upright return at bollard 5 | 80 B / 2 | - | - | - | - |
| observation #1022 | thermal, vessel, area, 4 corners, confidence | - | 80 B / 2 | 59 B / 2 | 59 B / 2 | - | - |
| observation #1038 | thermal, unknown, area, 4 corners, confidence | - | 80 B / 2 | 59 B / 2 | 59 B / 2 | - | - |
| observation #1107 | radar, unknown, point, circle, thread ID | 29 · Strong echo near the rock cut | 80 B / 2 | 57 B / 2 | - | - | - |
| observation #1129 | human, vessel, area, 6 corners, thread ID | - | 80 B / 2 | - | - | - | - |
| observation #1245 | camera, person, bearing-range, circle, altitude, azimuth, elevation, range, confidence, Object ID, thread ID | - | 80 B / 2 | 62 B / 2 | - | - | - |
| task #22 | move-to, failed, Task and Asset IDs | 29 · Curb too high at maple corner | 80 B / 2 | 61 B / 2 | - | 61 B / 2 | - |
| task #245 | move-to, failed, Task and Asset IDs | 26 · North ramp closed by cones | 80 B / 2 | 60 B / 2 | - | 60 B / 2 | - |
| task #355 | move-to, failed, Task and Asset IDs | 25 · Route marker A3 was moved | 80 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| observation #143 | thermal, unknown, point, circle | 44 · Several small hotspots along the garden wall | 79 B / 2 | - | - | - | - |
| observation #144 | camera, vehicle, bearing, circle, altitude, azimuth | 46 · Two road rollers lined up at the asphalt joint | 79 B / 2 | - | - | - | - |
| observation #249 | camera, unknown, area, 4 corners, confidence | - | 79 B / 2 | 63 B / 2 | 63 B / 2 | - | - |
| observation #259 | thermal, vehicle, area, 4 corners, confidence | - | 79 B / 2 | 59 B / 2 | 59 B / 2 | - | - |
| observation #285 | thermal, unknown, area, 4 corners, confidence | - | 79 B / 2 | 59 B / 2 | 59 B / 2 | - | - |
| observation #355 | thermal, aircraft, area, 4 corners, altitude band | - | 79 B / 2 | 59 B / 2 | 59 B / 2 | - | - |
| observation #528 | radar, aircraft, point, circle, confidence | 40 · Single track doubled back above sector K | 79 B / 2 | - | - | - | - |
| observation #603 | camera, unknown, point, ellipse, altitude, confidence, thread ID | - | 79 B / 2 | 67 B / 2 | 54 B / 2 | - | - |
| observation #758 | camera, unknown, area, 4 corners, altitude band | - | 79 B / 2 | 61 B / 2 | 61 B / 2 | - | - |
| observation #920 | camera, person, point, circle, thread ID | 35 · Small group outside the ticket shed | 79 B / 2 | - | - | - | - |
| observation #958 | rf, rf-emission, range, circle, altitude, range, confidence | 41 · One long carrier in the licence-free band | 79 B / 2 | - | - | - | - |
| observation #1048 | thermal, person, area, 4 corners, confidence | - | 79 B / 2 | 62 B / 2 | 62 B / 2 | - | - |
| observation #1086 | thermal, person, area, 4 corners, altitude band | - | 79 B / 2 | 60 B / 2 | 60 B / 2 | - | - |
| observation #1093 | human, aircraft, area, 7 corners, thread ID | - | 79 B / 2 | - | - | - | - |
| task #298 | move-to, failed, Task and Asset IDs | 27 · Control board stuck in boot | 79 B / 2 | 58 B / 2 | - | 58 B / 2 | - |
| task #331 | move-to, failed, Task and Asset IDs | 27 · Track ends at a locked gate | 79 B / 2 | 60 B / 2 | - | 60 B / 2 | - |
| taskStateReport #360 | failed, Task ID | 60 · The heading estimate reset while the drive was still active. | 79 B / 2 | - | - | - | - |
| observation #10 | human, aircraft, area, 8 corners | - | 78 B / 2 | - | - | - | - |
| observation #40 | camera, vehicle, point, ellipse, altitude, confidence, thread ID | - | 78 B / 2 | 66 B / 2 | 58 B / 2 | - | - |
| observation #91 | human, unknown, area, 8 corners, confidence | - | 78 B / 2 | - | - | - | - |
| observation #256 | rf, rf-emission, range, circle, altitude, range, confidence, thread ID | 24 · Faint burst at 462.6 MHz | 78 B / 2 | 56 B / 2 | - | - | - |
| observation #313 | thermal, aircraft, area, 4 corners, confidence | - | 78 B / 2 | 57 B / 2 | 57 B / 2 | - | - |
| observation #382 | camera, vessel, area, 4 corners, confidence | - | 78 B / 2 | 56 B / 2 | 56 B / 2 | - | - |
| observation #463 | lidar, person, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 30 · Single upright return on steps | 78 B / 2 | - | - | - | - |
| observation #519 | human, vehicle, area, 7 corners, altitude band, confidence | - | 78 B / 2 | - | - | - | - |
| observation #564 | human, vehicle, area, 8 corners | - | 78 B / 2 | - | - | - | - |
| observation #609 | camera, aircraft, area, 4 corners, confidence | - | 78 B / 2 | 55 B / 2 | 55 B / 2 | - | - |
| observation #685 | camera, vessel, point, circle, confidence | 39 · Boat with blue canopy at the fuel float | 78 B / 2 | - | - | - | - |
| observation #722 | camera, vessel, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | 21 · Kayak beside the boom | 78 B / 2 | 52 B / 2 | - | - | - |
| observation #887 | thermal, vessel, area, 4 corners, confidence | - | 78 B / 2 | 56 B / 2 | 56 B / 2 | - | - |
| observation #891 | human, vessel, area, 8 corners | - | 78 B / 2 | - | - | - | - |
| observation #917 | human, person, area, 8 corners | - | 78 B / 2 | - | - | - | - |
| observation #29 | camera, unknown, point, circle, confidence, Object ID | 27 · Thin plume by the chip pile | 77 B / 2 | 55 B / 2 | - | - | - |
| observation #176 | thermal, unknown, area, 4 corners, confidence | - | 77 B / 2 | 59 B / 2 | 59 B / 2 | - | - |
| observation #250 | radar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 29 · Two scans on the same heading | 77 B / 2 | - | - | - | - |
| observation #392 | camera, person, bearing-range, circle, altitude, azimuth, elevation, range, confidence, Object ID, thread ID | - | 77 B / 2 | 59 B / 2 | - | 57 B / 2 | - |
| observation #393 | camera, unknown, point, circle, altitude | 25 · Pole leaning over Trail 4 | 77 B / 2 | 52 B / 2 | 52 B / 2 | - | - |
| observation #480 | camera, vessel, area, 4 corners, confidence | - | 77 B / 2 | 56 B / 2 | 56 B / 2 | - | - |
| observation #753 | camera, aircraft, bearing-range, circle, altitude, azimuth, elevation, range | 30 · One jet crossing the cloud gap | 77 B / 2 | - | - | - | - |
| observation #832 | camera, unknown, area, 4 corners, confidence | - | 77 B / 2 | 57 B / 2 | 57 B / 2 | - | - |
| observation #863 | camera, aircraft, area, 4 corners, confidence | - | 77 B / 2 | 56 B / 2 | 56 B / 2 | - | - |
| observation #868 | thermal, person, area, 4 corners, confidence | - | 77 B / 2 | 56 B / 2 | 56 B / 2 | - | - |
| observation #999 | thermal, vehicle, area, 4 corners, confidence | - | 77 B / 2 | 59 B / 2 | 59 B / 2 | - | - |
| observation #1125 | radar, vessel, bearing-range, circle, altitude, azimuth, range, confidence | 30 · Surface return south of buoy 9 | 77 B / 2 | - | - | - | - |
| observation #1175 | thermal, aircraft, area, 4 corners, confidence | - | 77 B / 2 | 58 B / 2 | 58 B / 2 | - | - |
| task #84 | move-to, failed, Task and Asset IDs | 23 · Path narrowed to 0.48 m | 77 B / 2 | 62 B / 2 | - | 62 B / 2 | - |
| task #272 | move-to, failed, Task and Asset IDs | 25 · No route past timber pile | 77 B / 2 | 59 B / 2 | - | 59 B / 2 | - |
| observation #99 | camera, vessel, point, ellipse, altitude, confidence, thread ID | - | 76 B / 2 | 65 B / 2 | - | - | - |
| observation #106 | thermal, person, area, 4 corners | - | 76 B / 2 | 54 B / 2 | 54 B / 2 | - | - |
| observation #203 | lidar, unknown, point, circle, Object ID | 25 · Hard edge above the ditch | 76 B / 2 | 57 B / 2 | - | - | - |
| observation #242 | camera, vessel, point, circle, confidence, thread ID | 21 · Canoe passing buoy G3 | 76 B / 2 | 60 B / 2 | - | - | - |
| observation #243 | camera, vehicle, point, ellipse | 31 · Van with roof rack on Mill Lane | 76 B / 2 | - | - | - | - |
| observation #289 | human, vehicle, area, 7 corners, confidence | - | 76 B / 2 | - | - | - | - |
| observation #416 | camera, aircraft, area, 4 corners | - | 76 B / 2 | 56 B / 2 | 56 B / 2 | - | - |
| observation #420 | acoustic, aircraft, bearing, circle, altitude, azimuth, elevation, confidence | 28 · Faint motor above shed roofs | 76 B / 2 | - | - | - | - |
| observation #435 | camera, person, bearing, circle, altitude, azimuth | 42 · Someone reading the flood board at post S8 | 76 B / 2 | - | - | - | - |
| observation #544 | human, unknown, point, circle, thread ID | 38 · Fresh wash line below the portage sign | 76 B / 2 | - | - | - | - |
| observation #556 | lidar, unknown, point, circle, confidence, thread ID | 28 · New vertical return at 4.6 m | 76 B / 2 | 53 B / 2 | - | - | - |
| observation #593 | camera, vessel, point, ellipse, altitude, confidence, thread ID | - | 76 B / 2 | 64 B / 2 | - | - | - |
| observation #595 | lidar, person, bearing-range, circle, altitude, azimuth, range, confidence | 29 · Two narrow profiles on path C | 76 B / 2 | - | - | - | - |
| observation #607 | thermal, unknown, point, circle, thread ID | 25 · Warm line along the drain | 76 B / 2 | 53 B / 2 | - | - | - |
| observation #737 | camera, aircraft, area, 4 corners, confidence | - | 76 B / 2 | 57 B / 2 | 57 B / 2 | - | - |
| observation #1049 | human, aircraft, point, circle, altitude | 39 · Floatplane climbing away above the cove | 76 B / 2 | - | - | - | - |
| observation #1179 | camera, vehicle, point, circle, confidence | 37 · Tank trailer parked by the fill point | 76 B / 2 | - | - | - | - |
| task #31 | move-to, failed, Task and Asset IDs | 24 · GNSS corrections expired | 76 B / 2 | 59 B / 2 | - | 59 B / 2 | - |
| observation #22 | camera, vessel, area, 4 corners | - | 75 B / 2 | 54 B / 2 | 54 B / 2 | - | - |
| observation #232 | thermal, vehicle, area, 4 corners | - | 75 B / 2 | 60 B / 2 | 60 B / 2 | - | - |
| observation #358 | camera, aircraft, area, 4 corners | - | 75 B / 2 | 56 B / 2 | 56 B / 2 | - | - |
| observation #378 | camera, person, point, circle, thread ID | 30 · Person in waders at the intake | 75 B / 2 | 52 B / 2 | - | - | - |
| observation #397 | lidar, person, bearing-range, circle, altitude, azimuth, elevation, range, Object ID, thread ID | - | 75 B / 2 | 58 B / 2 | - | 56 B / 2 | - |
| observation #469 | human, vehicle, area, 7 corners, confidence | - | 75 B / 2 | - | - | - | - |
| observation #501 | camera, person, area, 4 corners | - | 75 B / 2 | 57 B / 2 | 57 B / 2 | - | - |
| observation #602 | radar, unknown, bearing-range, circle, altitude, azimuth, range | 36 · Short-lived cluster at the waterline | 75 B / 2 | - | - | - | - |
| observation #624 | camera, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 24 · Dark object under span 3 | 75 B / 2 | - | - | - | - |
| observation #666 | camera, unknown, area, 4 corners | - | 75 B / 2 | 56 B / 2 | 56 B / 2 | - | - |
| observation #797 | rf, rf-emission, range, circle, altitude, range, confidence, thread ID | 22 · Short burst at 915 MHz | 75 B / 2 | 55 B / 2 | - | - | - |
| observation #883 | radar, unknown, bearing-range, circle, altitude, azimuth, range, confidence | 27 · Merged plot at the headland | 75 B / 2 | - | - | - | - |
| observation #901 | camera, person, area, 4 corners | - | 75 B / 2 | 55 B / 2 | 55 B / 2 | - | - |
| observation #936 | thermal, vehicle, area, 4 corners | - | 75 B / 2 | 57 B / 2 | 57 B / 2 | - | - |
| observation #956 | acoustic, vehicle, bearing, circle, altitude, azimuth, elevation, confidence | 28 · Slow diesel note at the turn | 75 B / 2 | - | - | - | - |
| observation #972 | thermal, aircraft, area, 4 corners | - | 75 B / 2 | 56 B / 2 | 56 B / 2 | - | - |
| observation #1131 | radar, aircraft, point, circle, altitude, Object ID, thread ID | - | 75 B / 2 | 67 B / 2 | - | - | - |
| observation #1161 | radar, vessel, bearing-range, circle, altitude, azimuth, elevation, range | 31 · Slow target near the lock mouth | 75 B / 2 | - | - | - | - |
| observation #1164 | camera, unknown, area, 4 corners | - | 75 B / 2 | 55 B / 2 | 55 B / 2 | - | - |
| observation #1230 | acoustic, aircraft, bearing, circle, altitude, azimuth, elevation, Object ID, thread ID | - | 75 B / 2 | 60 B / 2 | - | 53 B / 2 | - |
| observation #145 | camera, vehicle, bearing, circle, altitude, azimuth | 40 · Orange utility van slowed at the washout | 74 B / 2 | - | - | - | - |
| observation #312 | thermal, person, point, circle, confidence | 37 · Person-shaped trace crossing the snow | 74 B / 2 | - | - | - | - |
| observation #341 | acoustic, vehicle, bearing, circle, altitude, azimuth | 37 · Rolling tyre noise on the bridge deck | 74 B / 2 | - | - | - | - |
| observation #385 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, confidence | 29 · Side peaks about 12 kHz apart | 74 B / 2 | - | - | - | - |
| observation #427 | human, unknown, point, ellipse, Object ID | 25 · Branches across Birch Cut | 74 B / 2 | 52 B / 2 | - | - | - |
| observation #448 | camera, aircraft, point, circle, thread ID | 23 · Glider east of Hangar 2 | 74 B / 2 | 57 B / 2 | - | - | - |
| observation #750 | rf, rf-emission, range, circle, altitude, range, thread ID | 23 · Carrier near 433.92 MHz | 74 B / 2 | 52 B / 2 | - | - | - |
| observation #839 | radar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range | 30 · Ground track near service road | 74 B / 2 | - | - | - | - |
| observation #904 | camera, person, point, circle, thread ID | 30 · Person with a net at Reed Pond | 74 B / 2 | 52 B / 2 | - | - | - |
| observation #924 | camera, unknown, point, circle, confidence, thread ID | 31 · White foam in the turnout ditch | 74 B / 2 | 53 B / 2 | - | - | - |
| observation #934 | camera, vessel, point, circle, altitude | 30 · Small launch clear of the lock | 74 B / 2 | - | - | - | - |
| observation #994 | rf, rf-emission, range, circle, altitude, range, confidence, Object ID, thread ID | - | 74 B / 2 | 61 B / 2 | - | 53 B / 2 | - |
| observation #1172 | rf, rf-emission, range, circle, altitude, range, confidence | 36 · Two bursts separated by about 240 ms | 74 B / 2 | - | - | - | - |
| taskStateReport #357 | failed, Task ID | 55 · The brake release sensor stayed low after two attempts. | 74 B / 2 | - | - | - | - |
| observation #52 | human, unknown, area, 7 corners | - | 73 B / 2 | - | - | - | - |
| observation #61 | radar, unknown, bearing-range, circle, altitude, azimuth, range, confidence, Object ID, thread ID | - | 73 B / 2 | 58 B / 2 | - | - | - |
| observation #86 | human, person, area, 7 corners, confidence | - | 73 B / 2 | - | - | - | - |
| observation #484 | human, vehicle, area, 7 corners, confidence | - | 73 B / 2 | - | - | - | - |
| observation #503 | rf, rf-emission, range, circle, altitude, range, thread ID | 25 · Two pings in the 868 band | 73 B / 2 | - | - | - | - |
| observation #611 | human, vehicle, area, 7 corners, altitude band | - | 73 B / 2 | - | - | - | - |
| observation #743 | radar, vessel, bearing-range, circle, altitude, azimuth, range | 34 · Two returns abreast in the channel | 73 B / 2 | - | - | - | - |
| observation #929 | lidar, vehicle, bearing-range, circle, altitude, azimuth, range | 34 · Cab and bed visible above the berm | 73 B / 2 | - | - | - | - |
| observation #978 | human, unknown, point, circle, thread ID | 36 · Orange fabric snagged in thorn scrub | 73 B / 2 | - | - | - | - |
| observation #987 | human, unknown, point, ellipse, confidence | 28 · Rubble under the rail bridge | 73 B / 2 | - | - | - | - |
| observation #19 | human, aircraft, area, 7 corners | - | 72 B / 2 | - | - | - | - |
| observation #107 | acoustic, aircraft, bearing, circle, altitude, azimuth | 39 · Single turbine-like pass near Flag Hill | 72 B / 2 | - | - | - | - |
| observation #135 | acoustic, vehicle, bearing, circle, altitude, azimuth | 33 · Heavy gear change behind the mill | 72 B / 2 | - | - | - | - |
| observation #388 | radar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 72 B / 2 | 55 B / 2 | - | - | - |
| observation #553 | camera, vessel, point, circle, thread ID | 28 · White tender off Willow Pier | 72 B / 2 | - | - | - | - |
| observation #703 | acoustic, aircraft, bearing, circle, altitude, azimuth, elevation, confidence | 29 · Rotor sound west of the ridge | 72 B / 2 | - | - | - | - |
| observation #853 | camera, person, point, ellipse | 26 · Runner on the towpath bend | 72 B / 2 | - | - | - | - |
| observation #1034 | camera, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, confidence, Object ID | - | 72 B / 2 | 55 B / 2 | - | - | - |
| observation #1150 | human, person, area, 5 corners, confidence, thread ID | - | 72 B / 2 | - | - | - | - |
| observation #1204 | camera, vehicle, point, ellipse | 33 · Service cart outside greenhouse 3 | 72 B / 2 | - | - | - | - |
| observation #360 | rf, rf-emission, range, circle, altitude, range, confidence | 27 · Carrier fades between scans | 71 B / 2 | - | - | - | - |
| observation #375 | human, aircraft, area, 5 corners, thread ID | - | 71 B / 2 | - | - | - | - |
| observation #461 | human, vehicle, point, circle, confidence | 33 · Green compact tractor under cover | 71 B / 2 | - | - | - | - |
| observation #659 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation | 28 · Noisy signal around 27.2 MHz | 71 B / 2 | - | - | - | - |
| observation #683 | radar, vehicle, point, circle | 36 · Broad target on conveyor access lane | 71 B / 2 | - | - | - | - |
| observation #834 | human, vehicle, area, 5 corners, thread ID | - | 71 B / 2 | - | - | - | - |
| observation #854 | radar, vehicle, point, circle, confidence, thread ID | 28 · Stop and go behind the depot | 71 B / 2 | - | - | - | - |
| observation #970 | camera, aircraft, point, circle, confidence | 33 · White fixed wing over Alder Marsh | 71 B / 2 | - | - | - | - |
| observation #1067 | lidar, unknown, bearing-range, circle, altitude, azimuth, range | 32 · Object blocks the shed threshold | 71 B / 2 | - | - | - | - |
| task #322 | land, failed, Task and Asset IDs | 36 · Landing pad occupied by another unit | 71 B / 2 | - | - | - | - |
| taskStateReport #119 | failed, Task ID | 52 · Stopped at the shelter after return lane was blocked | 71 B / 2 | - | - | - | - |
| observation #59 | camera, person, point, circle, confidence | 36 · Volunteer in orange crossing the lot | 70 B / 2 | - | - | - | - |
| observation #81 | lidar, unknown, point, circle, confidence, Object ID, thread ID | - | 70 B / 2 | 63 B / 2 | - | - | - |
| observation #283 | thermal, unknown, point, circle, confidence | 38 · Cool plume through the culvert opening | 70 B / 2 | - | - | - | - |
| observation #315 | human, person, point, ellipse, confidence | 28 · Birdwatcher on tower level 2 | 70 B / 2 | - | - | - | - |
| observation #346 | camera, vessel, bearing, circle, altitude, azimuth, elevation, Object ID | 15 · Skiff at Dock 6 | 70 B / 2 | - | - | - | - |
| observation #415 | camera, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | - | 70 B / 2 | 52 B / 2 | - | - | - |
| observation #858 | rf, rf-emission, range, circle, altitude, range, confidence | 32 · RSSI climbing at the next sample | 70 B / 2 | - | - | - | - |
| observation #907 | rf, rf-emission, range, circle, altitude, range, Object ID, thread ID | - | 70 B / 2 | 58 B / 2 | - | 52 B / 2 | - |
| observation #1032 | camera, aircraft, point, circle, confidence, Object ID, thread ID | - | 70 B / 2 | 63 B / 2 | - | - | - |
| observation #14 | rf, rf-emission, bearing, circle, altitude, azimuth, confidence | 30 · Narrow peak on the uplink band | 69 B / 2 | - | - | - | - |
| observation #90 | human, person, point, ellipse, altitude, Object ID | - | 69 B / 2 | 58 B / 2 | - | - | - |
| observation #95 | camera, vessel, bearing, circle, altitude, azimuth, elevation, confidence, Object ID, thread ID | - | 69 B / 2 | 55 B / 2 | - | - | - |
| observation #563 | human, unknown, area, 7 corners | - | 69 B / 2 | - | - | - | - |
| observation #631 | camera, person, bearing, circle, altitude, azimuth | 36 · Someone gathering flags by the track | 69 B / 2 | - | - | - | - |
| observation #940 | rf, rf-emission, range, circle, altitude, range, confidence | 30 · Weak narrow carrier seen twice | 69 B / 2 | - | - | - | - |
| task #116 | takeoff, failed, Task and Asset IDs | 34 · Insufficient thrust on hover check | 69 B / 2 | - | - | - | - |
| observation #101 | acoustic, vehicle, bearing, circle, altitude, azimuth | 29 · Engine idling below the verge | 68 B / 2 | - | - | - | - |
| observation #158 | radar, unknown, point, circle, confidence | 31 · Low signal between rows 6 and 7 | 68 B / 2 | - | - | - | - |
| observation #419 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation | 25 · Repeating burst on scan B | 68 B / 2 | - | - | - | - |
| observation #438 | acoustic, unknown, bearing, circle, altitude, azimuth, elevation, confidence | 27 · Brief clang at the roofline | 68 B / 2 | - | - | - | - |
| observation #679 | human, vessel, area, 6 corners, confidence | - | 68 B / 2 | - | - | - | - |
| observation #692 | thermal, aircraft, point, ellipse, altitude, confidence, thread ID | - | 68 B / 2 | 56 B / 2 | - | - | - |
| observation #697 | lidar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence | 22 · Scan gap at pallet row | 68 B / 2 | - | - | - | - |
| observation #793 | camera, vessel, point, circle | 33 · Barge opposite the cable crossing | 68 B / 2 | - | - | - | - |
| observation #809 | human, person, point, ellipse, confidence | 25 · One rider at Bracken Turn | 68 B / 2 | - | - | - | - |
| observation #812 | human, person, area, 6 corners, confidence | - | 68 B / 2 | - | - | - | - |
| observation #909 | camera, person, point, circle, confidence | 29 · One walker beside junction 12 | 68 B / 2 | - | - | - | - |
| observation #1071 | lidar, aircraft, bearing-range, circle, altitude, azimuth, range, Object ID, thread ID | - | 68 B / 2 | 54 B / 2 | - | - | - |
| observation #1205 | camera, vessel, point, ellipse, altitude, confidence | - | 68 B / 2 | 55 B / 2 | 55 B / 2 | - | - |
| observation #1222 | thermal, unknown, point, ellipse, confidence, thread ID | - | 68 B / 2 | 58 B / 2 | - | - | - |
| observation #1226 | thermal, person, point, circle, confidence | 29 · Single warm outline at ramp 2 | 68 B / 2 | - | - | - | - |
| observation #51 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, confidence, Object ID, thread ID | - | 67 B / 2 | 53 B / 2 | - | - | - |
| observation #85 | camera, aircraft, point, ellipse, altitude | - | 67 B / 2 | 55 B / 2 | 55 B / 2 | - | - |
| observation #98 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, thread ID | 20 · Beacon burst on CH 3 | 67 B / 2 | - | - | - | - |
| observation #137 | thermal, vehicle, point, circle | 32 · Warm front end in loading lane 3 | 67 B / 2 | - | - | - | - |
| observation #193 | lidar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 67 B / 2 | - | - | - | - |
| observation #275 | camera, aircraft, point, circle, thread ID | 21 · Floatplane on the bay | 67 B / 2 | - | - | - | - |
| observation #682 | rf, rf-emission, range, circle, altitude, range | 33 · Short digital frames near 903 MHz | 67 B / 2 | - | - | - | - |
| observation #773 | thermal, unknown, point, ellipse, thread ID | - | 67 B / 2 | 56 B / 2 | - | - | - |
| observation #774 | camera, vehicle, point, circle, confidence | 30 · Tow rig hooked to a grey sedan | 67 B / 2 | - | - | - | - |
| observation #943 | human, unknown, point, circle | 32 · Old cable visible in the washout | 67 B / 2 | - | - | - | - |
| observation #1004 | lidar, unknown, point, circle, confidence | 28 · Irregular face near stake 28 | 67 B / 2 | - | - | - | - |
| observation #1108 | lidar, vehicle, bearing-range, circle, altitude, azimuth, range | 28 · Loader-sized outline at ramp | 67 B / 2 | - | - | - | - |
| observation #1217 | radar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence, Object ID | - | 67 B / 2 | - | - | - | - |
| task #193 | land, failed, Task and Asset IDs | 32 · Touchdown switch never confirmed | 67 B / 2 | - | - | - | - |
| Queue of three Tasks | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| observation #6 | human, unknown, point, circle | 45 · Debris patch from the slip to the drain mouth | 66 B / 2 | - | - | - | - |
| observation #108 | camera, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, confidence, Object ID | - | 66 B / 2 | - | - | - | - |
| observation #187 | radar, vessel, bearing-range, circle, altitude, azimuth, range, confidence, Object ID | - | 66 B / 2 | - | - | - | - |
| observation #229 | radar, vessel, point, ellipse, altitude | - | 66 B / 2 | 52 B / 2 | 52 B / 2 | - | - |
| observation #390 | rf, rf-emission, range, circle, altitude, range | 26 · Last burst 4 dB over floor | 66 B / 2 | - | - | - | - |
| observation #566 | human, person, point, circle, altitude | 39 · Group of six on the lower stair landing | 66 B / 2 | - | - | - | - |
| observation #962 | radar, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, Object ID, thread ID | - | 66 B / 2 | 52 B / 2 | - | - | - |
| observation #985 | camera, vessel, bearing, circle, altitude, azimuth, elevation, confidence | 25 · Pontoon tied at Lake Pier | 66 B / 2 | - | - | - | - |
| observation #1213 | camera, vehicle, point, circle | 31 · Yellow loader on the gravel pad | 66 B / 2 | - | - | - | - |
| task #15 | takeoff, failed, Task and Asset IDs | 31 · Takeoff height setting rejected | 66 B / 2 | - | - | - | - |
| task #123 | land, failed, Task and Asset IDs | 31 · Rangefinder saturated under 1 m | 66 B / 2 | - | - | - | - |
| task #161 | takeoff, failed, Task and Asset IDs | 31 · Motor 2 current above arm limit | 66 B / 2 | - | - | - | - |
| taskQueue #3 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #6 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #15 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #46 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #49 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #54 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #67 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #81 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #95 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #97 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #104 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #107 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #120 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #121 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #137 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #159 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #162 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #171 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #174 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #176 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #177 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #178 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #190 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #195 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #198 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #203 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #215 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #224 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #231 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #232 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #233 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #234 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #238 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #248 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #249 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #264 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #266 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #272 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #295 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| taskQueue #296 | 3 Task IDs and one Asset ID | - | 66 B / 2 | 63 B / 2 | - | 63 B / 2 | - |
| Failed Task with reason | return-home, failed, Task and Asset IDs | 30 · battery below return threshold | 65 B / 2 | - | - | - | - |
| observation #67 | human, vessel, point, circle, confidence | 42 · Three hire canoes tied to the nursery dock | 65 B / 2 | - | - | - | - |
| observation #140 | camera, vessel, bearing-range, circle, altitude, azimuth, range | 26 · White hull off Heron Point | 65 B / 2 | - | - | - | - |
| observation #238 | camera, vehicle, point, ellipse, altitude, confidence | - | 65 B / 2 | 53 B / 2 | 53 B / 2 | - | - |
| observation #295 | acoustic, unknown, bearing, circle, altitude, azimuth, Object ID, thread ID | - | 65 B / 2 | 53 B / 2 | - | - | - |
| observation #434 | camera, vehicle, point, circle, altitude, confidence, Object ID | - | 65 B / 2 | 56 B / 2 | - | - | - |
| observation #568 | rf, rf-emission, range, circle, altitude, range, confidence | 26 · Wideband spike on sweep 11 | 65 B / 2 | - | - | - | - |
| observation #786 | thermal, unknown, point, circle | 30 · Bright return in the wood pile | 65 B / 2 | - | - | - | - |
| observation #1187 | camera, person, bearing, circle, altitude, azimuth, Object ID, thread ID | - | 65 B / 2 | 53 B / 2 | - | - | - |
| Failed with reason | failed, Task ID | 45 · obstacle in path, could not find a way around | 64 B / 2 | - | - | - | - |
| observation #27 | camera, aircraft, point, circle, altitude, confidence, thread ID | - | 64 B / 2 | 54 B / 2 | - | - | - |
| observation #34 | human, person, area, 6 corners | - | 64 B / 2 | - | - | - | - |
| observation #79 | lidar, unknown, point, ellipse, altitude, thread ID | - | 64 B / 2 | 54 B / 2 | - | - | - |
| observation #94 | lidar, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | - | 64 B / 2 | - | - | - | - |
| observation #201 | radar, aircraft, point, ellipse, confidence, thread ID | - | 64 B / 2 | 55 B / 2 | - | - | - |
| observation #309 | human, vessel, point, ellipse, confidence | 27 · Ferry loading at Slate Pier | 64 B / 2 | - | - | - | - |
| observation #404 | thermal, person, point, circle, altitude, confidence, thread ID | - | 64 B / 2 | 54 B / 2 | - | - | - |
| observation #497 | radar, vessel, point, ellipse, confidence, thread ID | - | 64 B / 2 | 55 B / 2 | - | - | - |
| observation #625 | camera, person, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 64 B / 2 | - | - | - | - |
| observation #636 | acoustic, aircraft, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | - | 64 B / 2 | - | - | - | - |
| observation #691 | camera, person, point, circle, altitude, confidence, thread ID | - | 64 B / 2 | 53 B / 2 | - | - | - |
| observation #855 | acoustic, unknown, bearing, circle, altitude, azimuth | 30 · Crack followed by gravel noise | 64 B / 2 | - | - | - | - |
| observation #1028 | camera, unknown, point, circle, thread ID | 26 · New splash near the intake | 64 B / 2 | - | - | - | - |
| observation #1052 | lidar, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | - | 64 B / 2 | - | - | - | - |
| observation #1079 | camera, aircraft, point, circle, altitude, confidence, thread ID | - | 64 B / 2 | 52 B / 2 | - | - | - |
| observation #1138 | camera, vessel, point, ellipse, confidence, thread ID | - | 64 B / 2 | 55 B / 2 | - | - | - |
| observation #1140 | radar, vehicle, point, circle, altitude, confidence, thread ID | - | 64 B / 2 | 55 B / 2 | - | - | - |
| observation #1158 | thermal, person, point, circle | 29 · Two warm figures in the alley | 64 B / 2 | - | - | - | - |
| observation #1234 | camera, vessel, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 64 B / 2 | - | - | - | - |
| task #211 | return-home, failed, Task and Asset IDs | 29 · Return track closed at gate J | 64 B / 2 | - | - | - | - |
| observation #7 | lidar, vessel, bearing-range, circle, altitude, azimuth, range, confidence, Object ID | - | 63 B / 2 | - | - | - | - |
| observation #209 | lidar, vessel, point, circle, altitude, confidence, thread ID | - | 63 B / 2 | 53 B / 2 | - | - | - |
| observation #220 | lidar, unknown, point, circle, altitude, confidence, thread ID | - | 63 B / 2 | 53 B / 2 | - | - | - |
| observation #222 | human, unknown, point, circle, altitude, confidence, Object ID, thread ID | - | 63 B / 2 | 53 B / 2 | - | - | - |
| observation #248 | camera, vehicle, point, circle, confidence | 26 · Bus stopped at Elm Shelter | 63 B / 2 | - | - | - | - |
| observation #264 | radar, unknown, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 63 B / 2 | - | - | - | - |
| observation #300 | lidar, unknown, point, ellipse, confidence, thread ID | - | 63 B / 2 | 54 B / 2 | - | - | - |
| observation #324 | camera, vehicle, bearing, circle, altitude, azimuth, Object ID, thread ID | - | 63 B / 2 | 52 B / 2 | - | - | - |
| observation #370 | camera, aircraft, point, circle, altitude, confidence, Object ID | - | 63 B / 2 | 52 B / 2 | - | - | - |
| observation #436 | acoustic, aircraft, bearing, circle, altitude, azimuth, Object ID, thread ID | - | 63 B / 2 | 52 B / 2 | - | - | - |
| observation #474 | lidar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 63 B / 2 | - | - | - | - |
| observation #533 | lidar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | - | 63 B / 2 | - | - | - | - |
| observation #541 | camera, person, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | - | 63 B / 2 | - | - | - | - |
| observation #627 | acoustic, vehicle, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | - | 63 B / 2 | - | - | - | - |
| observation #641 | camera, vehicle, point, circle, confidence, Object ID, thread ID | - | 63 B / 2 | 56 B / 2 | - | - | - |
| observation #662 | lidar, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | - | 63 B / 2 | - | - | - | - |
| observation #1014 | acoustic, vehicle, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | - | 63 B / 2 | - | - | - | - |
| observation #1044 | radar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence, Object ID | - | 63 B / 2 | - | - | - | - |
| observation #1142 | human, person, area, 6 corners | - | 63 B / 2 | - | - | - | - |
| observation #1149 | human, vessel, area, 6 corners | - | 63 B / 2 | - | - | - | - |
| observation #1195 | camera, unknown, point, circle, altitude, confidence, thread ID | - | 63 B / 2 | 54 B / 2 | - | - | - |
| observation #1201 | human, vehicle, point, circle, confidence | 40 · Blue SUV and trailer in the drop-off bay | 63 B / 2 | - | - | - | - |
| observation #1218 | human, vessel, point, circle, thread ID | 26 · Two sailboats at Alder Bay | 63 B / 2 | - | - | - | - |
| observation #1235 | human, unknown, area, 6 corners | - | 63 B / 2 | - | - | - | - |
| task #126 | takeoff, failed, Task and Asset IDs | 28 · Arm request timed out at 5 s | 63 B / 2 | - | - | - | - |
| observation #156 | camera, aircraft, bearing, circle, altitude, azimuth, elevation | 23 · Red helicopter on pad B | 62 B / 2 | - | - | - | - |
| observation #221 | camera, person, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 62 B / 2 | - | - | - | - |
| observation #288 | lidar, unknown, point, circle, confidence | 28 · Lower scan obscured by brush | 62 B / 2 | - | - | - | - |
| observation #304 | radar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 62 B / 2 | - | - | - | - |
| observation #368 | human, person, point, circle | 41 · Garden crew taking a break near the bench | 62 B / 2 | - | - | - | - |
| observation #545 | lidar, unknown, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 62 B / 2 | - | - | - | - |
| observation #667 | camera, aircraft, point, circle | 27 · Towplane tracking the ridge | 62 B / 2 | - | - | - | - |
| observation #712 | rf, rf-emission, range, circle, altitude, range, Object ID, thread ID | - | 62 B / 2 | - | - | - | - |
| observation #783 | thermal, person, point, ellipse, altitude | - | 62 B / 2 | - | - | - | - |
| observation #1189 | radar, vessel, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 62 B / 2 | - | - | - | - |
| observation #1190 | radar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | - | 62 B / 2 | - | - | - | - |
| observation #1216 | human, aircraft, area, 4 corners, thread ID | - | 62 B / 2 | - | - | - | - |
| observation #68 | lidar, person, point, circle, confidence, Object ID, thread ID | - | 61 B / 2 | 55 B / 2 | - | - | - |
| observation #72 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | - | 61 B / 2 | - | - | - | - |
| observation #117 | human, vessel, point, circle, confidence | 27 · Small tug idling at dock 11 | 61 B / 2 | - | - | - | - |
| observation #198 | lidar, vessel, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 61 B / 2 | - | - | - | - |
| observation #202 | thermal, aircraft, point, circle, altitude, thread ID | - | 61 B / 2 | 52 B / 2 | - | - | - |
| observation #518 | camera, vessel, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 61 B / 2 | - | - | - | - |
| observation #618 | camera, vessel, point, circle, altitude, Object ID | - | 61 B / 2 | - | - | - | - |
| observation #698 | rf, rf-emission, range, circle, altitude, range | 23 · Tone 6 kHz above centre | 61 B / 2 | - | - | - | - |
| observation #815 | camera, vessel, point, circle, altitude, thread ID | - | 61 B / 2 | 53 B / 2 | - | - | - |
| taskStateReport #49 | failed, Task ID | 42 · Energy estimate under reserve for home leg | 61 B / 2 | - | - | - | - |
| observation #18 | human, person, area, 4 corners, thread ID | - | 60 B / 2 | - | - | - | - |
| observation #122 | acoustic, vehicle, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | - | 60 B / 2 | - | - | - | - |
| observation #326 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | - | 60 B / 2 | - | - | - | - |
| observation #327 | camera, vessel, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 60 B / 2 | - | - | - | - |
| observation #374 | radar, vehicle, point, circle, altitude, confidence, thread ID | - | 60 B / 2 | 52 B / 2 | - | - | - |
| observation #451 | lidar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 60 B / 2 | - | - | - | - |
| observation #509 | lidar, vessel, point, circle, altitude, Object ID | - | 60 B / 2 | 52 B / 2 | - | - | - |
| observation #560 | radar, vehicle, point, circle, altitude, thread ID | - | 60 B / 2 | - | - | - | - |
| observation #572 | lidar, person, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 60 B / 2 | - | - | - | - |
| observation #606 | human, vehicle, area, 6 corners | - | 60 B / 2 | - | - | - | - |
| observation #643 | camera, vehicle, bearing, circle, altitude, azimuth, confidence | 24 · Van reversing into bay C | 60 B / 2 | - | - | - | - |
| observation #890 | thermal, unknown, point, ellipse, thread ID | - | 60 B / 2 | 52 B / 2 | - | - | - |
| observation #925 | human, vehicle, point, circle, thread ID | 30 · Grey sedan waiting at the fork | 60 B / 2 | - | - | - | - |
| observation #1039 | human, unknown, point, circle, confidence, thread ID | 25 · Plastic drum in the brook | 60 B / 2 | - | - | - | - |
| observation #1159 | human, vehicle, area, 6 corners, confidence | - | 60 B / 2 | - | - | - | - |
| observation #1241 | radar, vehicle, point, circle | 25 · Slow mover at the hairpin | 60 B / 2 | - | - | - | - |
| observation #123 | thermal, vehicle, point, circle | 30 · Warm cab by the aggregate bins | 59 B / 2 | - | - | - | - |
| observation #191 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #195 | camera, person, point, circle, Object ID, thread ID | - | 59 B / 2 | 52 B / 2 | - | - | - |
| observation #261 | camera, vessel, bearing-range, circle, altitude, azimuth, range, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #338 | radar, unknown, bearing-range, circle, altitude, azimuth, range, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #395 | camera, person, bearing-range, circle, altitude, azimuth, range, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #407 | thermal, vessel, point, ellipse, confidence, thread ID | - | 59 B / 2 | 52 B / 2 | - | - | - |
| observation #481 | lidar, person, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #487 | radar, unknown, point, circle, Object ID, thread ID | - | 59 B / 2 | 54 B / 2 | - | - | - |
| observation #494 | human, vehicle, point, circle, confidence | 37 · Three cars stopped below Cypress Rise | 59 B / 2 | - | - | - | - |
| observation #506 | radar, vessel, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #543 | thermal, unknown, point, ellipse, altitude, confidence | - | 59 B / 2 | - | - | - | - |
| observation #570 | camera, vessel, bearing-range, circle, altitude, azimuth, range, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #661 | thermal, vessel, point, circle, Object ID, thread ID | - | 59 B / 2 | 55 B / 2 | - | - | - |
| observation #665 | camera, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #727 | camera, unknown, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #755 | human, person, point, circle, altitude | 27 · Three walkers at Sedge Gate | 59 B / 2 | - | - | - | - |
| observation #788 | thermal, vehicle, point, ellipse, confidence, Object ID | - | 59 B / 2 | 52 B / 2 | - | - | - |
| observation #842 | camera, vessel, point, circle, altitude, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #928 | lidar, vehicle, point, circle, confidence | 27 · Truck profile beside bin 14 | 59 B / 2 | - | - | - | - |
| observation #967 | human, aircraft, area, 4 corners, confidence, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #1000 | camera, person, point, circle, Object ID, thread ID | - | 59 B / 2 | 55 B / 2 | - | - | - |
| observation #1019 | radar, vessel, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #1024 | camera, vessel, point, ellipse, thread ID | - | 59 B / 2 | 52 B / 2 | - | - | - |
| observation #1061 | camera, person, point, circle, altitude, confidence, Object ID | - | 59 B / 2 | 52 B / 2 | - | - | - |
| observation #1128 | camera, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence | - | 59 B / 2 | - | - | - | - |
| observation #1153 | radar, vehicle, bearing-range, circle, altitude, azimuth, range, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #1166 | camera, person, bearing, circle, altitude, azimuth, confidence, thread ID | - | 59 B / 2 | - | - | - | - |
| observation #1208 | radar, vessel, bearing-range, circle, altitude, azimuth, range, Object ID | - | 59 B / 2 | - | - | - | - |
| observation #54 | camera, person, bearing-range, circle, altitude, azimuth, elevation, range, Object ID | - | 58 B / 2 | - | - | - | - |
| observation #88 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, thread ID | - | 58 B / 2 | - | - | - | - |
| observation #206 | camera, vessel, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 58 B / 2 | - | - | - | - |
| observation #207 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, thread ID | - | 58 B / 2 | - | - | - | - |
| observation #724 | thermal, vessel, point, ellipse, confidence, thread ID | - | 58 B / 2 | - | - | - | - |
| observation #876 | human, unknown, point, ellipse, altitude, confidence | - | 58 B / 2 | - | - | - | - |
| observation #937 | camera, vessel, point, ellipse, altitude, confidence | - | 58 B / 2 | - | - | - | - |
| observation #946 | thermal, unknown, point, circle, altitude, confidence, thread ID | - | 58 B / 2 | - | - | - | - |
| taskStateReport #190 | failed, Task ID | 39 · Trip reset needs the maintenance switch | 58 B / 2 | - | - | - | - |
| taskStateReport #289 | failed, Task ID | 39 · Odometer showed movement with brake set | 58 B / 2 | - | - | - | - |
| observation #214 | camera, vessel, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | - | 57 B / 2 | - | - | - | - |
| observation #281 | human, vehicle, area, 6 corners | - | 57 B / 2 | - | - | - | - |
| observation #350 | human, aircraft, area, 4 corners, confidence, thread ID | - | 57 B / 2 | - | - | - | - |
| observation #366 | radar, unknown, bearing-range, circle, altitude, azimuth, range, confidence, Object ID | - | 57 B / 2 | - | - | - | - |
| observation #384 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, confidence, Object ID | - | 57 B / 2 | - | - | - | - |
| observation #445 | radar, vehicle, point, ellipse, confidence, thread ID | - | 57 B / 2 | - | - | - | - |
| observation #513 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, confidence, Object ID | - | 57 B / 2 | - | - | - | - |
| observation #571 | thermal, unknown, point, circle, confidence | 23 · Heat spot above tank 12 | 57 B / 2 | - | - | - | - |
| observation #721 | camera, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence | - | 57 B / 2 | - | - | - | - |
| observation #726 | camera, vehicle, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 57 B / 2 | - | - | - | - |
| observation #923 | camera, aircraft, bearing, circle, altitude, azimuth, confidence, thread ID | - | 57 B / 2 | - | - | - | - |
| observation #1006 | camera, vehicle, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 57 B / 2 | - | - | - | - |
| observation #1013 | human, vehicle, point, circle, altitude, confidence, thread ID | - | 57 B / 2 | - | - | - | - |
| observation #1047 | human, unknown, area, 5 corners, confidence | - | 57 B / 2 | - | - | - | - |
| observation #1060 | rf, rf-emission, bearing, circle, altitude, azimuth, confidence, thread ID | - | 57 B / 2 | - | - | - | - |
| task #44 | return-home, failed, Task and Asset IDs | 22 · Dock rejects alignment | 57 B / 2 | - | - | - | - |
| taskStateReport #310 | failed, Task ID | 38 · Steering limit switch remained engaged | 57 B / 2 | - | - | - | - |
| observation #110 | radar, aircraft, point, circle, confidence, Object ID, thread ID | - | 56 B / 2 | - | - | - | - |
| observation #531 | camera, vessel, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | - | 56 B / 2 | - | - | - | - |
| observation #637 | human, vehicle, area, 3 corners, confidence, thread ID | - | 56 B / 2 | - | - | - | - |
| observation #651 | lidar, vessel, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 56 B / 2 | - | - | - | - |
| observation #657 | lidar, vehicle, point, ellipse, altitude | - | 56 B / 2 | - | - | - | - |
| observation #689 | camera, aircraft, point, circle, altitude, confidence, thread ID | - | 56 B / 2 | - | - | - | - |
| observation #794 | human, person, point, circle, altitude | 24 · Worker on the footbridge | 56 B / 2 | - | - | - | - |
| observation #800 | radar, unknown, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 56 B / 2 | - | - | - | - |
| observation #852 | thermal, person, point, circle, altitude, thread ID | - | 56 B / 2 | - | - | - | - |
| observation #913 | lidar, vessel, point, ellipse, altitude | - | 56 B / 2 | - | - | - | - |
| observation #1002 | acoustic, vehicle, bearing, circle, altitude, azimuth, confidence, thread ID | - | 56 B / 2 | - | - | - | - |
| observation #1064 | lidar, vehicle, bearing-range, circle, altitude, azimuth, range, confidence, Object ID | - | 56 B / 2 | - | - | - | - |
| observation #1095 | lidar, vehicle, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 56 B / 2 | - | - | - | - |
| observation #1141 | human, person, point, circle, thread ID | 26 · Caretaker at the seed shed | 56 B / 2 | - | - | - | - |
| observation #1143 | rf, rf-emission, range, circle, altitude, range, confidence, Object ID | - | 56 B / 2 | - | - | - | - |
| observation #1147 | thermal, vehicle, point, circle, altitude, confidence, thread ID | - | 56 B / 2 | - | - | - | - |
| observation #1183 | rf, rf-emission, range, circle, altitude, range, confidence, Object ID | - | 56 B / 2 | - | - | - | - |
| task #215 | land, failed, Task and Asset IDs | 21 · Descent radar invalid | 56 B / 2 | - | - | - | - |
| taskStateReport #14 | failed, Task ID | 37 · Home path crosses a flooded underpass | 56 B / 2 | - | - | - | - |
| taskStateReport #19 | failed, Task ID | 37 · Start button did not clear local stop | 56 B / 2 | - | - | - | - |
| observation #31 | camera, aircraft, bearing, circle, altitude, azimuth, confidence, Object ID | - | 55 B / 2 | - | - | - | - |
| observation #45 | thermal, unknown, point, ellipse, confidence | - | 55 B / 2 | - | - | - | - |
| observation #56 | thermal, person, point, circle, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #132 | camera, person, bearing-range, circle, altitude, azimuth, range, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #141 | camera, aircraft, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #162 | camera, vehicle, point, ellipse, Object ID | - | 55 B / 2 | - | - | - | - |
| observation #284 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, confidence, Object ID | - | 55 B / 2 | - | - | - | - |
| observation #286 | thermal, vessel, point, circle, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #319 | camera, vehicle, point, circle, altitude, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #323 | camera, vehicle, point, circle, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #459 | thermal, vehicle, point, circle, altitude, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #538 | radar, vehicle, bearing-range, circle, altitude, azimuth, range, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #599 | radar, vessel, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #621 | lidar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #634 | lidar, person, point, circle, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #705 | rf, rf-emission, bearing, circle, altitude, azimuth, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #767 | radar, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #821 | thermal, unknown, point, circle, altitude, Object ID | - | 55 B / 2 | - | - | - | - |
| observation #885 | camera, aircraft, bearing, circle, altitude, azimuth, confidence, Object ID | - | 55 B / 2 | - | - | - | - |
| observation #905 | radar, aircraft, point, ellipse, altitude | - | 55 B / 2 | - | - | - | - |
| observation #981 | camera, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, confidence | - | 55 B / 2 | - | - | - | - |
| observation #993 | human, aircraft, area, 5 corners, confidence | - | 55 B / 2 | - | - | - | - |
| observation #1007 | camera, vessel, point, circle, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #1029 | lidar, person, bearing-range, circle, altitude, azimuth, elevation, range, confidence | - | 55 B / 2 | - | - | - | - |
| observation #1051 | radar, vessel, bearing-range, circle, altitude, azimuth, range, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #1072 | acoustic, unknown, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #1102 | lidar, aircraft, point, circle, altitude, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| observation #1123 | human, unknown, area, 5 corners | - | 55 B / 2 | - | - | - | - |
| observation #1168 | camera, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, confidence | - | 55 B / 2 | - | - | - | - |
| observation #1219 | radar, vessel, bearing-range, circle, altitude, azimuth, elevation, range, confidence, thread ID | - | 55 B / 2 | - | - | - | - |
| taskStateReport #115 | failed, Task ID | 36 · Four consecutive nav updates missing | 55 B / 2 | - | - | - | - |
| taskStateReport #140 | failed, Task ID | 36 · Thermal limit latched after cooldown | 55 B / 2 | - | - | - | - |
| observation #3 | rf, rf-emission, range, circle, altitude, range, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #21 | rf, rf-emission, range, circle, altitude, range, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #130 | thermal, vessel, point, ellipse, confidence | - | 54 B / 2 | - | - | - | - |
| observation #148 | lidar, unknown, point, circle, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #181 | rf, rf-emission, bearing, circle, altitude, azimuth, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #200 | lidar, vehicle, point, circle, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #399 | radar, aircraft, bearing-range, circle, altitude, azimuth, range, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #473 | thermal, unknown, point, circle, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #486 | human, aircraft, area, 3 corners, confidence, Object ID | - | 54 B / 2 | - | - | - | - |
| observation #505 | lidar, aircraft, point, circle, confidence, Object ID | - | 54 B / 2 | - | - | - | - |
| observation #584 | thermal, vehicle, point, circle, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #628 | camera, aircraft, point, ellipse, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #633 | camera, vessel, bearing-range, circle, altitude, azimuth, elevation, range, confidence | - | 54 B / 2 | - | - | - | - |
| observation #814 | thermal, vessel, point, ellipse, altitude, confidence | - | 54 B / 2 | - | - | - | - |
| observation #850 | camera, vehicle, point, circle, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #862 | human, unknown, point, circle, confidence, Object ID, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #888 | camera, person, bearing, circle, altitude, azimuth, Object ID | - | 54 B / 2 | - | - | - | - |
| observation #893 | lidar, unknown, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #898 | lidar, aircraft, point, circle, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #900 | lidar, unknown, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #915 | acoustic, vehicle, bearing, circle, altitude, azimuth, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #938 | radar, unknown, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #941 | lidar, person, point, circle, altitude, confidence | - | 54 B / 2 | - | - | - | - |
| observation #959 | acoustic, vehicle, bearing, circle, altitude, azimuth, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #975 | camera, unknown, point, circle, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #984 | camera, vehicle, point, ellipse, confidence, thread ID | - | 54 B / 2 | - | - | - | - |
| observation #1111 | thermal, unknown, point, circle, altitude, thread ID | - | 54 B / 2 | - | - | - | - |
| task #7 | move-to, running, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #14 | move-to, done, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #23 | move-to, done, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #32 | move-to, pending, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #63 | move-to, running, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #64 | move-to, cancelled, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #65 | move-to, pending, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #73 | move-to, cancelled, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #105 | move-to, done, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #121 | move-to, queued, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #140 | move-to, queued, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #143 | move-to, done, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #156 | move-to, done, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #174 | move-to, cancelled, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #176 | move-to, queued, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #179 | move-to, queued, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #243 | move-to, queued, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #246 | move-to, pending, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #248 | move-to, done, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #250 | move-to, running, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #261 | move-to, queued, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #281 | move-to, running, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #287 | move-to, running, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #288 | move-to, pending, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #289 | move-to, done, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #315 | move-to, queued, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #318 | move-to, cancelled, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #323 | move-to, cancelled, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #340 | move-to, pending, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| task #348 | move-to, running, Task and Asset IDs | - | 54 B / 2 | - | - | - | - |
| taskStateReport #28 | failed, Task ID | 35 · Clearance sensor sees tarp overhead | 54 B / 2 | - | - | - | - |
| taskStateReport #293 | failed, Task ID | 35 · Fuse monitor reports channel B open | 54 B / 2 | - | - | - | - |
| taskStateReport #339 | failed, Task ID | 35 · Power limit active after cell fault | 54 B / 2 | - | - | - | - |
| Move-to Task from a map click | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| observation #39 | camera, unknown, point, ellipse, confidence | - | 53 B / 2 | - | - | - | - |
| observation #96 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #168 | camera, aircraft, bearing, circle, altitude, azimuth, elevation, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #241 | lidar, unknown, point, circle, altitude, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #269 | camera, unknown, point, circle, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #321 | thermal, unknown, point, circle, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #387 | rf, rf-emission, range, circle, altitude, range, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #401 | radar, unknown, point, ellipse, confidence | - | 53 B / 2 | - | - | - | - |
| observation #439 | radar, unknown, bearing-range, circle, altitude, azimuth, elevation, range, confidence | - | 53 B / 2 | - | - | - | - |
| observation #449 | radar, vehicle, point, circle, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #507 | lidar, person, bearing-range, circle, altitude, azimuth, range, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #547 | rf, rf-emission, range, circle, altitude, range, confidence, Object ID | - | 53 B / 2 | - | - | - | - |
| observation #579 | radar, unknown, bearing-range, circle, altitude, azimuth, range, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #638 | radar, unknown, point, ellipse, confidence | - | 53 B / 2 | - | - | - | - |
| observation #650 | acoustic, aircraft, bearing, circle, altitude, azimuth, elevation, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #660 | rf, rf-emission, range, circle, altitude, range, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #711 | rf, rf-emission, range, circle, altitude, range, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #720 | lidar, vessel, point, ellipse, confidence | - | 53 B / 2 | - | - | - | - |
| observation #735 | lidar, vehicle, bearing-range, circle, altitude, azimuth, range, Object ID | - | 53 B / 2 | - | - | - | - |
| observation #776 | human, unknown, area, 5 corners, altitude band | - | 53 B / 2 | - | - | - | - |
| observation #829 | human, vessel, point, circle, altitude, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #841 | acoustic, vehicle, bearing, circle, altitude, azimuth, confidence, Object ID | - | 53 B / 2 | - | - | - | - |
| observation #846 | camera, unknown, point, circle, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #851 | rf, rf-emission, bearing, circle, altitude, azimuth, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #895 | human, aircraft, point, ellipse, Object ID | - | 53 B / 2 | - | - | - | - |
| observation #896 | rf, rf-emission, bearing, circle, altitude, azimuth, confidence, Object ID | - | 53 B / 2 | - | - | - | - |
| observation #949 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #957 | acoustic, vehicle, bearing, circle, altitude, azimuth, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #1001 | rf, rf-emission, bearing, circle, altitude, azimuth, elevation, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #1018 | acoustic, vehicle, bearing, circle, altitude, azimuth, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #1042 | rf, rf-emission, range, circle, altitude, range, thread ID | - | 53 B / 2 | - | - | - | - |
| observation #1132 | camera, vessel, point, circle, altitude, confidence | - | 53 B / 2 | - | - | - | - |
| observation #1215 | camera, vehicle, bearing, circle, altitude, azimuth, elevation, confidence, thread ID | - | 53 B / 2 | - | - | - | - |
| task #1 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #3 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #10 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #13 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #24 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #25 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #26 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #33 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #35 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #39 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #40 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #41 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #43 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #47 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #62 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #80 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #87 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #90 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #92 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #100 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #104 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #106 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #107 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #111 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #113 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #122 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #130 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #132 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #134 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #136 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #139 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #145 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #146 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #150 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #151 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #154 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #160 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #169 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #172 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #173 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #175 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #178 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #180 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #182 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #184 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #187 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #189 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #191 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #196 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #201 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #203 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #204 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #208 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #213 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #216 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #218 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #220 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #223 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #225 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #226 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #230 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #240 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #242 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #249 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #251 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #252 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #253 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #255 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #258 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #262 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #263 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #270 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #274 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #283 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #284 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #290 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #291 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #304 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #307 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #311 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #313 | move-to, cancelled, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #314 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #316 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #319 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #326 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #329 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #332 | move-to, running, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #333 | move-to, done, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #336 | move-to, pending, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #338 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #344 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #345 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| task #357 | move-to, queued, Task and Asset IDs | - | 53 B / 2 | - | - | - | - |
| taskStateReport #114 | failed, Task ID | 34 · Supply dropped during motor enable | 53 B / 2 | - | - | - | - |
| taskStateReport #162 | failed, Task ID | 34 · Arming blocked by compass variance | 53 B / 2 | - | - | - | - |
| taskStateReport #216 | failed, Task ID | 34 · Runway marker covered by equipment | 53 B / 2 | - | - | - | - |
| observation #66 | human, aircraft, point, circle, thread ID | 14 · Drone at pad D | 52 B / 2 | - | - | - | - |
| observation #163 | camera, unknown, point, circle, confidence, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #211 | radar, vessel, point, circle, altitude, confidence, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #340 | camera, unknown, bearing, circle, altitude, azimuth, elevation, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #391 | human, person, point, ellipse, confidence, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #403 | thermal, unknown, point, circle, altitude, confidence | - | 52 B / 2 | - | - | - | - |
| observation #413 | lidar, unknown, bearing-range, circle, altitude, azimuth, range, confidence | - | 52 B / 2 | - | - | - | - |
| observation #475 | lidar, person, point, circle, confidence, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #478 | camera, aircraft, point, circle, confidence, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #562 | radar, vehicle, bearing-range, circle, altitude, azimuth, elevation, range, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #600 | radar, vessel, bearing-range, circle, altitude, azimuth, elevation, range, confidence | - | 52 B / 2 | - | - | - | - |
| observation #604 | radar, vehicle, point, circle, altitude, confidence | - | 52 B / 2 | - | - | - | - |
| observation #632 | camera, aircraft, bearing-range, circle, altitude, azimuth, elevation, range, confidence | - | 52 B / 2 | - | - | - | - |
| observation #674 | camera, vehicle, bearing-range, circle, altitude, azimuth, elevation, range | - | 52 B / 2 | - | - | - | - |
| observation #742 | lidar, aircraft, point, circle, confidence, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #803 | camera, unknown, bearing, circle, altitude, azimuth, elevation, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #910 | human, aircraft, area, 5 corners, confidence | - | 52 B / 2 | - | - | - | - |
| observation #1056 | lidar, vehicle, bearing-range, circle, altitude, azimuth, range, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #1075 | camera, aircraft, point, circle, confidence, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #1199 | rf, rf-emission, range, circle, altitude, range, confidence, thread ID | - | 52 B / 2 | - | - | - | - |
| observation #1233 | lidar, vehicle, point, ellipse, altitude, confidence | - | 52 B / 2 | - | - | - | - |
| task #6 | move-to, pending, Task and Asset IDs | - | 52 B / 2 | - | - | - | - |
| task #109 | move-to, cancelled, Task and Asset IDs | - | 52 B / 2 | - | - | - | - |
| task #159 | move-to, pending, Task and Asset IDs | - | 52 B / 2 | - | - | - | - |
| taskStateReport #142 | failed, Task ID | 33 · Home waypoint shifted after reset | 52 B / 2 | - | - | - | - |
| taskStateReport #157 | failed, Task ID | 33 · Firmware reports actuator lockout | 52 B / 2 | - | - | - | - |
| taskStateReport #295 | failed, Task ID | 33 · Local stop button still depressed | 52 B / 2 | - | - | - | - |
| taskStateReport #319 | failed, Task ID | 33 · Position uncertainty exceeds 18 m | 52 B / 2 | - | - | - | - |

</details>

## Description length at the packet limit

For each shape and fidelity, both thread forms use the generated Observation at the median encoded size with empty text in the full-pair form. The fixture keeps its geometry, timestamp, confidence and IDs. Each probe uses a different original note from the fixture’s sensor and carries the note’s detected kind.

The limit is the median longest fitting prefix before the first miss across the five longest fresh notes for that sensor, counted in Unicode characters. The range shows the smallest and largest measured limits. “None” means even empty text misses. “≥” marks a note that fit in full. These limits describe the measured fixtures and note prefixes. The bare misses column shows how many generated records still exceed one packet with their description removed.

| Shape | Wire form | Reference Observation | Bare B | Typical characters | Range across notes | Bare misses / sample |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| point circle | exact (full pair) | observation #613 · camera | 30 | 53 | 47–69 | 0/395 |
| point circle | exact (counter only) | observation #613 · camera | 30 | 53 | 47–69 | 0/395 |
| point circle | bounded (full pair) | observation #403 · thermal | 18 | 86 | ≥80–90 | 0/395 |
| point circle | bounded (counter only) | observation #403 · thermal | 18 | 86 | ≥80–90 | 0/395 |
| point ellipse | exact (full pair) | observation #1027 · camera | 41 | 29 | 23–32 | 8/112 |
| point ellipse | exact (counter only) | observation #1027 · camera | 41 | 29 | 23–32 | 8/112 |
| point ellipse | bounded (full pair) | observation #85 · camera | 21 | 80 | 66–90 | 0/112 |
| point ellipse | bounded (counter only) | observation #85 · camera | 21 | 80 | 66–90 | 0/112 |
| bearing | exact (full pair) | observation #1187 · camera | 28 | 63 | 53–73 | 0/215 |
| bearing | exact (counter only) | observation #1187 · camera | 27 | 66 | 53–77 | 0/215 |
| bearing | bounded (full pair) | observation #346 · camera | 23 | 74 | 61–85 | 0/215 |
| bearing | bounded (counter only) | observation #346 · camera | 23 | 74 | 61–85 | 0/215 |
| bearing-range | exact (full pair) | observation #294 · lidar | 32 | 45 | ≥39–61 | 0/224 |
| bearing-range | exact (counter only) | observation #294 · lidar | 32 | 45 | ≥39–61 | 0/224 |
| bearing-range | bounded (full pair) | observation #1220 · radar | 26 | 64 | ≥45–81 | 0/224 |
| bearing-range | bounded (counter only) | observation #1220 · radar | 25 | 69 | ≥45–83 | 0/224 |
| range | exact (full pair) | observation #425 · rf | 26 | 67 | ≥60–72 | 0/97 |
| range | exact (counter only) | observation #425 · rf | 26 | 67 | ≥60–72 | 0/97 |
| range | bounded (full pair) | observation #534 · rf | 23 | 75 | ≥60–78 | 0/97 |
| range | bounded (counter only) | observation #534 · rf | 22 | 77 | ≥60–81 | 0/97 |
| area | exact (full pair) | observation #106 · thermal | 54 | none | none | 104/207 |
| area | exact (counter only) | observation #106 · thermal | 54 | none | none | 104/207 |
| area | bounded (full pair) | observation #106 · thermal | 54 | none | none | 104/207 |
| area | bounded (counter only) | observation #106 · thermal | 54 | none | none | 104/207 |
| area on 5-decimal grid | exact (full pair) | observation #52 · human | 29 | 60 | 49–63 | 0/103 |
| area on 5-decimal grid | exact (counter only) | observation #52 · human | 29 | 60 | 49–63 | 0/103 |
| area on 5-decimal grid | bounded (full pair) | observation #52 · human | 29 | 60 | 49–63 | 0/103 |
| area on 5-decimal grid | bounded (counter only) | observation #52 · human | 29 | 60 | 49–63 | 0/103 |
| area off grid | exact (full pair) | observation #347 · thermal | 60 | none | none | 104/104 |
| area off grid | exact (counter only) | observation #347 · thermal | 59 | none | none | 104/104 |
| area off grid | bounded (full pair) | observation #232 · thermal | 60 | none | none | 104/104 |
| area off grid | bounded (counter only) | observation #232 · thermal | 60 | none | none | 104/104 |

## Non-consecutive Task ID issuance

All queue rows use the same 300 generated queues and keep their original order. The corpus allocates IDs while walking each queue, so as-issued Task IDs are consecutive by construction. The other scenarios change the numeric IDs while preserving the same queues. Queue compression work is local to each record. The shortest-form encoder chooses among absolute varints, signed gaps, consecutive runs and offsets from the minimum ID.

| Issuance scenario | Encoding | Share over / p95 B / max B / packets |
| --- | ---: | ---: |
| as issued | Absolute varints | 3.3% / 46 / 64 / 2 |
| as issued | Queue signed gaps | 0.0% / 9 / 10 / 1 |
| as issued | Queue runs | 0.0% / 8 / 8 / 1 |
| as issued | Queue shortest form | 0.0% / 8 / 8 / 1 |
| 4-way interleaved, reversed | Absolute varints | 3.3% / 46 / 64 / 2 |
| 4-way interleaved, reversed | Queue signed gaps | 0.0% / 24 / 32 / 1 |
| 4-way interleaved, reversed | Queue runs | 4.0% / 49 / 68 / 2 |
| 4-way interleaved, reversed | Queue shortest form | 0.0% / 24 / 32 / 1 |
| 20-bit dispersed | Absolute varints | 7.0% / 68 / 95 / 2 |
| 20-bit dispersed | Queue signed gaps | 10.7% / 108 / 153 / 3 |
| 20-bit dispersed | Queue runs | 7.7% / 71 / 99 / 2 |
| 20-bit dispersed | Queue shortest form | 7.0% / 62 / 84 / 2 |
| late contiguous | Absolute varints | 10.7% / 112 / 157 / 4 |
| late contiguous | Queue signed gaps | 0.0% / 15 / 16 / 1 |
| late contiguous | Queue runs | 0.0% / 14 / 14 / 1 |
| late contiguous | Queue shortest form | 0.0% / 14 / 14 / 1 |

<details><summary>Queue stress misses using the shortest form</summary>

| Issuance scenario | Record | Task IDs | Bytes | Packets |
| --- | ---: | ---: | ---: | ---: |
| 20-bit dispersed | taskQueue #36 | 23 | 67 | 2 |
| 20-bit dispersed | taskQueue #43 | 22 | 64 | 2 |
| 20-bit dispersed | taskQueue #57 | 20 | 59 | 2 |
| 20-bit dispersed | taskQueue #78 | 24 | 68 | 2 |
| 20-bit dispersed | taskQueue #94 | 19 | 56 | 2 |
| 20-bit dispersed | taskQueue #109 | 23 | 67 | 2 |
| 20-bit dispersed | taskQueue #130 | 29 | 82 | 2 |
| 20-bit dispersed | taskQueue #148 | 18 | 54 | 2 |
| 20-bit dispersed | taskQueue #153 | 22 | 64 | 2 |
| 20-bit dispersed | taskQueue #157 | 18 | 53 | 2 |
| 20-bit dispersed | taskQueue #161 | 30 | 84 | 2 |
| 20-bit dispersed | taskQueue #166 | 21 | 62 | 2 |
| 20-bit dispersed | taskQueue #180 | 28 | 79 | 2 |
| 20-bit dispersed | taskQueue #201 | 25 | 72 | 2 |
| 20-bit dispersed | taskQueue #222 | 20 | 58 | 2 |
| 20-bit dispersed | taskQueue #223 | 25 | 72 | 2 |
| 20-bit dispersed | taskQueue #257 | 22 | 64 | 2 |
| 20-bit dispersed | taskQueue #282 | 26 | 74 | 2 |
| 20-bit dispersed | taskQueue #292 | 28 | 79 | 2 |
| 20-bit dispersed | taskQueue #294 | 29 | 82 | 2 |
| 20-bit dispersed | taskQueue #298 | 28 | 79 | 2 |

</details>

## ID model and measured precision

Proposed Protocol change (D312, D313). Core issues the short uint32 Asset, Task and Object IDs. It also gives each Observation maker a unique short identity. A maker allocates its own thread counter and keeps the same counter for every Observation in that thread. Keep the counter across reconnects and maker restarts for the run. Specify exhaustion before adopting uint32. A Plugin maker needs an equally unique Core-issued maker ID across the same identity space.

The full pair carries unsigned varints for the maker and counter and decodes from the record alone. Counter only carries the counter and requires reliable Fieldlink sender attribution to the originating maker within the run. Relays and multi-maker streams need the full pair unless the record’s sender identity still identifies its origin. Object IDs, Task IDs and Asset IDs on their respective records remain explicit.

The corpus models 24 Asset makers with one-byte maker IDs and starting counters of 0, 120, 500, 16380. Threaded records use one-, two- and three-byte counters 176 / 228 / 94 times. Larger maker IDs increase full-pair size by the maker varint width. Edge checks include 1–5 byte values, independent makers using the same counter, and a missing or mismatched sender.

D311 permits position and scalar centre rounding by at most 1/16 of the decoded bound. The decoded error can grow by at most 20% and must still enclose the original position or interval. D314 permits circular orientation change up to 0.125° when the rotated, enlarged ellipse still contains the original. Corners, altitude bands, confidence and all unbudgeted values stay exact in the proposed rows.

Worst observed shifts were 2.0208 m horizontal (conservative bound), 1 m altitude, 4 m range, 0.5° azimuth, 0.12394° elevation and 0.12324° ellipse orientation. The largest error-growth factor was 1.197×.

## Corpus and reproduction

This rerun fixes corpus realism. It uses 320 fresh descriptions across 1,250 generated Observations and 153 fresh reasons across generated failed Tasks and Task state reports. Each fresh string appears once. The prior hand-written fixtures remain comparison cases. Notes match the sensor and detected kind. Reasons match the Command when one is present.

Generated text lengths (min / median / p95 / max characters) are 14 / 32 / 122 / 290 for descriptions and 17 / 31 / 152 / 293 for failure reasons. The mix is synthetic. These are corpus maxima. The Protocol permits longer text and larger areas.

The MASC text models and fitted layout tables are frozen. The legacy zstd comparator is rebuilt from the unchanged separate training seed. The new evaluation text and held-out references stay outside training. Every headline row uses the same example set.

Run npm ci and npm run eval here with Node 24 and zstd. The run checked 689,310 round trips across legacy baselines, prior ablations and proposed methods, plus 1,475 edge checks. 0 round trips failed. The evaluator restores current Protocol IDs only to validate decoding against the source fixtures.

<details><summary>Other record types</summary>

Same tail metrics, using all fixtures and generated records.

| Layout | position | battery | contact | camera | command | cancel | registration | assetDescription | setting |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Atlas exact baseline | 0.0% / 20 / 32 / 1 | 0.0% / 4 / 4 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 34 / 34 / 1 | 0.0% / 21 / 21 / 1 | 0.0% / 18 / 18 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Previous next best exact (current IDs) | 0.0% / 15 / 33 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 27 / 28 / 1 | 0.0% / 18 / 19 / 1 | 0.0% / 17 / 17 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Previous next best exact (historical flat IDs) | 0.0% / 15 / 33 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 27 / 28 / 1 | 0.0% / 18 / 19 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Previous next best bounded (current IDs) | 0.0% / 15 / 33 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 27 / 28 / 1 | 0.0% / 18 / 19 / 1 | 0.0% / 17 / 17 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| Previous next best bounded (historical flat IDs) | 0.0% / 15 / 33 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 27 / 28 / 1 | 0.0% / 18 / 19 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| D312/D313 exact (full pair) | 0.0% / 15 / 33 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 27 / 28 / 1 | 0.0% / 18 / 19 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| D312/D313 exact (counter only) | 0.0% / 15 / 33 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 27 / 28 / 1 | 0.0% / 18 / 19 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| D312/D313 bounded (full pair) | 0.0% / 15 / 33 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 27 / 28 / 1 | 0.0% / 18 / 19 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |
| D312/D313 bounded (counter only) | 0.0% / 15 / 33 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 2 / 2 / 1 | 0.0% / 27 / 28 / 1 | 0.0% / 18 / 19 / 1 | 0.0% / 3 / 3 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 6 / 6 / 1 | 0.0% / 2 / 2 / 1 |

</details>
