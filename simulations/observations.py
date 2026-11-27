import json

from websockets.asyncio.client import ClientConnection


async def upload(socket: ClientConnection, name: str, data: bytes, ref: str) -> str:
    await socket.send(
        json.dumps(
            {"kind": "object", "record": {"name": name, "size": len(data), "ref": ref}}
        )
    )
    await socket.send(data)
    reply = json.loads(await socket.recv())
    if reply["kind"] != "objectStored" or reply["record"]["ref"] != ref:
        raise ValueError(f"Unexpected Object response: {reply}")
    return reply["record"]["objectId"]


async def observe(socket: ClientConnection, record: dict[str, str | float]):
    await socket.send(json.dumps({"kind": "observation", "record": record}))
