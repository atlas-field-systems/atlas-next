"""Run the first Command Interface inspection slice against a real local stack."""

import asyncio
import json
import os
import sys
import tempfile
from contextlib import AsyncExitStack
from pathlib import Path

INTERFACE = Path(__file__).resolve().parents[1]
ROOT = INTERFACE.parent
SIMULATIONS = ROOT / "simulations"
sys.path.insert(0, str(SIMULATIONS))

from scenario import core, gateway, observation_timestamp, point_observation
from scenarios.observation_forms import sample_forms
from scenarios.observation_thread import report_thread
from simulated_asset import simulated_asset


async def main() -> None:
    with tempfile.TemporaryDirectory(prefix="atlas-interface-demo-") as temporary:
        async with AsyncExitStack() as stack:
            directory = Path(temporary)
            core_url = await stack.enter_async_context(core(directory))
            gateway_url = await stack.enter_async_context(gateway(directory, core_url))

            locations = [
                ("rover", 41.9948, -72.9940, 0),
                ("sensor", 42.0000, -73.0000, 0),
                ("quadcopter", 41.9982, -72.9916, 400),
                ("fixed-wing", 42.0011, -72.9958, 450),
            ]
            for kind, latitude, longitude, altitude in locations:
                asset = await stack.enter_async_context(
                    simulated_asset(
                        gateway_url,
                        asset_type=kind,
                        link_identity="demo-" + kind,
                        camera=kind in ("quadcopter", "fixed-wing"),
                    )
                )
                asset.position = (latitude, longitude, altitude)
                await asset.report_position()
                if kind == "sensor":
                    forms = sample_forms(asset)
                    survey = json.loads(
                        (INTERFACE / "testing/fixtures/weather-survey.json").read_text()
                    )
                    area = forms[-1]
                    area["corners"] = [
                        {"latitude": lat, "longitude": lon}
                        for lat, lon in [
                            (41.9949, -72.999),
                            (41.9955, -72.9976),
                            (41.9942, -72.9971),
                        ]
                    ]
                    samples = [
                        {
                            "measurement": forms[0],
                            "sensor": "other",
                            "description": "Weather station",
                        },
                        {
                            "measurement": area,
                            "sensor": "camera",
                            "description": "Meadow survey",
                        },
                        *[
                            {
                                key: row[key]
                                for key in ("description", "sensor", "measurement")
                            }
                            for row in survey
                            if row["description"] != "Cloud bank"
                        ],
                    ]
                    for sample in samples:
                        await asset.observe(
                            {
                                **sample,
                                "observedAt": observation_timestamp(),
                                "detectedKind": "unknown",
                            }
                        )
                    await report_thread(asset)
                    asset.position = (latitude, longitude, altitude)
                if kind in ("quadcopter", "fixed-wing"):
                    quad = kind == "quadcopter"
                    await asset.report_camera(
                        bearing=80 if quad else 260,
                        elevation=-50 if quad else -35,
                        fov_x=64 if quad else 44,
                        fov_y=42 if quad else 28,
                    )
                    observer = asset.observer_position()
                    observer["latitude"] -= 0.0007
                    observer["longitude"] += -0.0008 if quad else 0.0008
                    direction = {
                        "observer": observer,
                        "azimuth": {"value": 76 if quad else 254, "error": 7},
                        "elevation": {"value": -42 if quad else -31, "error": 4},
                    }
                    readings = [
                        (
                            "Meadow trail from the quadcopter"
                            if quad
                            else "Tree line from the fixed wing",
                            {
                                "type": "bearing-range",
                                **direction,
                                "range": {
                                    "value": 170 if quad else 240,
                                    "error": 25 if quad else 40,
                                },
                            },
                        )
                    ]
                    if not quad:
                        readings.append(
                            (
                                "Unranged sighting from the fixed wing",
                                {
                                    "type": "bearing",
                                    **direction,
                                    "azimuth": {"value": 294, "error": 7},
                                },
                            )
                        )
                    for description, measurement in readings:
                        await asset.observe(
                            {
                                "observedAt": observation_timestamp(),
                                "detectedKind": "unknown",
                                "sensor": "camera",
                                "description": description,
                                "measurement": measurement,
                            }
                        )
                if kind == "quadcopter":
                    meadow = point_observation(
                        "Meadow", latitude + 0.0006, longitude, "camera"
                    )
                    photo = b"P5\n256 256\n255\n" + bytes(range(256)) * 256
                    meadow["objectId"] = await asset.upload("meadow.pgm", photo)
                    await asset.observe(meadow)

            env = {
                **os.environ,
                "ATLAS_CORE_URL": core_url,
                "ATLAS_CORE_CA": str(directory / "cert.pem"),
                "ATLAS_SIMULATION": "1",
            }
            vite = await asyncio.create_subprocess_exec(
                "node",
                ROOT / "node_modules/vite/bin/vite.js",
                "--host",
                "127.0.0.1",
                "--port",
                os.getenv("ATLAS_INTERFACE_PORT", "0"),
                "--strictPort",
                "--bypass-lock",
                cwd=INTERFACE,
                env=env,
            )
            try:
                if await vite.wait():
                    raise RuntimeError("The interface development server exited")
            finally:
                if vite.returncode is None:
                    vite.terminate()
                    await vite.wait()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
