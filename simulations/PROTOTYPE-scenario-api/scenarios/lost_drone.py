"""Scenario 1: the plain case. Drones fly where they're told; one goes quiet."""

from sim import Sim, expect, scenario, wait


@scenario("Drones take off and fly out. One goes quiet halfway and comes back.")
async def lost_drone(sim: Sim, drones: int = 3, speed: float = 10.0, quiet_for: float = 20.0):
    fleet = [sim.drone(f"drone-{i}", speed=speed) for i in range(1, drones + 1)]
    op = sim.operator()

    # Act as an Operator, through the Core API.
    takeoffs = [await op.send(d, "takeoff") for d in fleet]
    await expect("every drone is airborne",
                 lambda: all(op.task(t).state == "done" for t in takeoffs), within=10)

    moves = [await op.send(d, "move-to", x=200, y=100 * i) for i, d in enumerate(fleet)]

    # Script what happens to the Asset.
    await wait(8)
    lost = fleet[1]
    lost.go_quiet()
    await expect(f"{lost.name} shows out of contact", lambda: not op.asset(lost).in_contact, within=15)
    await expect(f"{lost.name}'s move is not marked failed",
                 lambda: op.task(moves[1]).state == "running", within=1)

    await wait(quiet_for)
    lost.come_back()

    others = [m for i, m in enumerate(moves) if i != 1]
    await expect("the other drones arrive",
                 lambda: all(op.task(t).state == "done" for t in others), within=60)
