import asyncio
import json

from websockets.asyncio.client import connect

from observations import observe, upload
from scenario import hello, picture, run


async def photograph(url, link, directory):
    async with connect(link) as socket:
        greeting = json.loads(hello())
        greeting["record"]["description"]["reports"] = ["observation"]
        await socket.send(json.dumps(greeting))
        assert json.loads(await socket.recv())["kind"] == "welcome"
        assert json.loads(await socket.recv())["kind"] == "state"
        # A binary PGM photograph larger than the old 64 KiB frame limit.
        photo = b"P5\n256 256\n255\n" + bytes(range(256)) * 256
        object_id = await upload(socket, "meadow.pgm", photo, "photo")
        seen = {"description": "Meadow", "latitude": 42, "longitude": -73}
        records = [{**seen, "objectId": object_id}, seen]
        for record in records:
            await observe(socket, record)
        while len((view := picture(url, directory))["observations"]) < 2:
            await asyncio.sleep(0.02)
        assert [
            (obj["objectId"], obj["name"], obj["size"]) for obj in view["objects"]
        ] == [(object_id, "meadow.pgm", len(photo))]
        assert [item["payload"] for item in view["observations"]] == records
        assert all(
            item["assetId"] == view["assets"][0]["assetId"]
            for item in view["observations"]
        )


def test_quadcopter_photographs_meadow():
    asyncio.run(run(photograph))


def test_invalid_observation_returns_each_reason():
    async def invalid(url, link, directory):
        async with connect(link) as socket:
            await socket.send(hello())
            await socket.recv()
            await socket.recv()
            await observe(socket, {})
            error = json.loads(await socket.recv())
            assert error["kind"] == "error"
            assert len(error["record"]["reasons"]) == 3
            await upload(socket, "empty.txt", b"", "retry")

    asyncio.run(run(invalid))
