import asyncio
import ssl

from operator_client import Operator
from scenario import core, gateway
from scenarios._tasks import expect_state, task
from simulated_asset import simulated_asset


def test_large_full_state_across_reconnect(tmp_path):
    async def scenario():
        async with core(tmp_path) as url, gateway(tmp_path, url) as link:
            operator = Operator(
                url, ssl.create_default_context(cafile=tmp_path / "cert.pem")
            )
            # Each failure fits in one Core request. Together the reasons alone
            # exceed one MiB in every subsequent full state.
            async with simulated_asset(
                link, refuse={"takeoff": "x" * 530_000}
            ) as client:
                (asset,) = (await operator.picture())["assets"]
                asset_id = asset["assetId"]
                reason_bytes = 0
                for _ in range(2):
                    path = await task(operator, asset_id, {"name": "takeoff"})
                    await expect_state(operator, path, "failed")

                    result = await operator.request(path)
                    assert isinstance(result, dict)
                    reason_bytes += len(result["task"]["reason"].encode())
                assert reason_bytes > 2**20

                async def request_pause(value):
                    await operator.request(
                        f"/assets/{asset_id}/settings",
                        {"name": "pause", "value": value},
                    )

                async def expect_pause(value):
                    def reported(picture):
                        (current,) = picture["assets"]
                        return (
                            current["inContact"]
                            and current["reports"]["settings"]["pause"] is value
                        )

                    await operator.expect(
                        f"Asset reports pause {value}", reported, timeout=5
                    )

                await request_pause(True)
                await expect_pause(True)
                await client.disconnect()
                await operator.expect(
                    "Asset lost contact",
                    lambda p: not p["assets"][0]["inContact"],
                    timeout=5,
                )
                await request_pause(False)
                await client.reconnect()
                await expect_pause(False)

    asyncio.run(asyncio.wait_for(scenario(), 30))
